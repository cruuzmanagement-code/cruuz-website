// Instagram and Facebook: a DM (Meta "private reply") to anyone who comments a keyword.

import {
  claimComment,
  escapeHtml,
  fillTemplate,
  hasAdminKey,
  hmacSha256Hex,
  html,
  isDryRun,
  keywordList,
  log,
  matchesKeyword,
  randomToken,
  releaseComment,
  safeEqual,
} from './util.js';

const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_metadata',
  'pages_manage_engagement',
  'pages_messaging',
  'instagram_basic',
  'instagram_manage_comments',
  'instagram_manage_messages',
  'business_management',
];

function graph(env, path) {
  return `https://graph.facebook.com/${env.GRAPH_API_VERSION || 'v23.0'}/${path}`;
}

/** Page token and ids, from the connect flow (KV) or from secrets/vars. */
export async function metaSettings(env) {
  const [token, pageId, igId] = await Promise.all([
    env.BOT_STATE.get('meta:page_token'),
    env.BOT_STATE.get('meta:page_id'),
    env.BOT_STATE.get('meta:ig_user_id'),
  ]);
  return {
    token: token || env.META_PAGE_ACCESS_TOKEN || '',
    pageId: pageId || env.META_PAGE_ID || '',
    igUserId: igId || env.META_IG_USER_ID || '',
  };
}

async function graphPost(env, path, token, body) {
  const res = await fetch(graph(env, path), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(`Graph ${path} failed (${res.status}): ${JSON.stringify(data.error || data)}`);
  }
  return data;
}

/** Webhook verification handshake (GET). */
export function verifyWebhook(url, env) {
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  if (mode === 'subscribe' && env.META_VERIFY_TOKEN && safeEqual(token, env.META_VERIFY_TOKEN)) {
    return new Response(challenge || '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function validSignature(request, rawBody, env) {
  const header = request.headers.get('x-hub-signature-256') || '';
  if (!env.META_APP_SECRET || !header.startsWith('sha256=')) return false;
  const expected = await hmacSha256Hex(env.META_APP_SECRET, rawBody);
  return safeEqual(header.slice(7), expected);
}

/**
 * Turns a webhook payload into a list of keyword comments to answer.
 * Each item: { platform, commentId, text, fromId, fromName }.
 */
export function extractComments(payload, settings) {
  const out = [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  if (payload?.object === 'instagram') {
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        if (change.field !== 'comments' || !change.value) continue;
        const v = change.value;
        const fromId = v.from?.id;
        // Skip our own comments and replies, so the bot never answers itself.
        if (!v.id || fromId === entry.id || (settings.igUserId && fromId === settings.igUserId)) continue;
        out.push({ platform: 'instagram', commentId: v.id, text: v.text || '', fromId, fromName: v.from?.username || '' });
      }
    }
  }

  if (payload?.object === 'page') {
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const v = change.value;
        if (change.field !== 'feed' || !v || v.item !== 'comment' || v.verb !== 'add') continue;
        const fromId = v.from?.id;
        if (!v.comment_id || fromId === entry.id || (settings.pageId && fromId === settings.pageId)) continue;
        out.push({ platform: 'facebook', commentId: v.comment_id, text: v.message || '', fromId, fromName: v.from?.name || '' });
      }
    }
  }
  return out;
}

/** Sends the DM and the optional public "check your DMs" reply. */
async function answerComment(env, settings, c) {
  const dm = fillTemplate(env.DM_TEXT, env);
  const publicReply = fillTemplate(env.META_PUBLIC_REPLY_TEXT, env);
  // Instagram private replies go through the IG account id; Facebook through the Page id.
  const sender = c.platform === 'instagram' ? settings.igUserId || settings.pageId : settings.pageId;

  if (isDryRun(env)) {
    log('dry_run', { platform: c.platform, commentId: c.commentId, dm, publicReply });
    return;
  }

  await graphPost(env, `${sender}/messages`, settings.token, {
    recipient: { comment_id: c.commentId },
    message: { text: dm },
  });
  log('dm_sent', { platform: c.platform, commentId: c.commentId });

  if (publicReply) {
    const path = c.platform === 'instagram' ? `${c.commentId}/replies` : `${c.commentId}/comments`;
    try {
      await graphPost(env, path, settings.token, { message: publicReply });
    } catch (err) {
      // The DM already went out; a missing public reply is not worth a retry.
      log('public_reply_failed', { platform: c.platform, commentId: c.commentId, error: String(err.message || err) });
    }
  }
}

/** Handles one webhook delivery. Exported for tests. */
export async function processPayload(env, payload) {
  const settings = await metaSettings(env);
  const keywords = keywordList(env);
  const results = [];

  for (const c of extractComments(payload, settings)) {
    if (!matchesKeyword(c.text, keywords)) continue;
    if (!settings.token || !settings.pageId) {
      log('meta_not_connected', { platform: c.platform, commentId: c.commentId });
      continue;
    }
    if (!(await claimComment(env, c.platform, c.commentId))) {
      log('already_handled', { platform: c.platform, commentId: c.commentId });
      continue;
    }
    try {
      await answerComment(env, settings, c);
      results.push({ ...c, ok: true });
    } catch (err) {
      log('dm_failed', { platform: c.platform, commentId: c.commentId, error: String(err.message || err) });
      await releaseComment(env, c.platform, c.commentId);
      results.push({ ...c, ok: false });
    }
  }
  return results;
}

export async function handleWebhook(request, env, ctx) {
  const raw = await request.text();
  if (!(await validSignature(request, raw, env))) {
    log('bad_signature');
    return new Response('Bad signature', { status: 401 });
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }
  // Meta wants a fast 200; do the work after responding.
  ctx.waitUntil(processPayload(env, payload).catch((err) => log('webhook_error', { error: String(err) })));
  return new Response('OK', { status: 200 });
}

// ---------- One-click connect: sign in with Facebook, store a Page token ----------

function redirectUri(url) {
  return `${url.origin}/meta/callback`;
}

export async function startConnect(url, env) {
  if (!hasAdminKey(url, env)) return html('<h1>Not allowed</h1><p>Open this page with your admin key.</p>', 403);
  if (!env.META_APP_ID) return html('<h1>Missing META_APP_ID</h1><p>Add your Meta app id in the Worker settings first.</p>', 500);
  const state = randomToken();
  await env.BOT_STATE.put(`oauth:meta:${state}`, '1', { expirationTtl: 600 });
  const dialog = new URL(`https://www.facebook.com/${env.GRAPH_API_VERSION || 'v23.0'}/dialog/oauth`);
  dialog.searchParams.set('client_id', env.META_APP_ID);
  dialog.searchParams.set('redirect_uri', redirectUri(url));
  dialog.searchParams.set('state', state);
  dialog.searchParams.set('scope', SCOPES.join(','));
  return Response.redirect(dialog.toString(), 302);
}

async function graphGet(env, path, params) {
  const u = new URL(graph(env, path));
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Graph ${path} failed: ${JSON.stringify(data.error || data)}`);
  return data;
}

export async function finishConnect(url, env) {
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code');
  if (!code || !(await env.BOT_STATE.get(`oauth:meta:${state}`))) {
    return html('<h1>Sign-in expired</h1><p>Start again from the connect link.</p>', 400);
  }
  await env.BOT_STATE.delete(`oauth:meta:${state}`);

  try {
    const short = await graphGet(env, 'oauth/access_token', {
      client_id: env.META_APP_ID,
      client_secret: env.META_APP_SECRET,
      redirect_uri: redirectUri(url),
      code,
    });
    // A long-lived user token gives a Page token that does not expire.
    const long = await graphGet(env, 'oauth/access_token', {
      grant_type: 'fb_exchange_token',
      client_id: env.META_APP_ID,
      client_secret: env.META_APP_SECRET,
      fb_exchange_token: short.access_token,
    });
    const pages = await graphGet(env, 'me/accounts', {
      fields: 'id,name,access_token,instagram_business_account{id,username}',
      access_token: long.access_token,
    });
    const list = pages.data || [];
    const page = list.find((p) => p.id === env.META_PAGE_ID) || list[0];
    if (!page) return html('<h1>No Facebook Page found</h1><p>Sign in again and tick your Cruuz Page when Facebook asks which Pages to share.</p>', 400);

    const ig = page.instagram_business_account;
    await Promise.all([
      env.BOT_STATE.put('meta:page_token', page.access_token),
      env.BOT_STATE.put('meta:page_id', page.id),
      env.BOT_STATE.put('meta:page_name', page.name || ''),
      ig ? env.BOT_STATE.put('meta:ig_user_id', ig.id) : env.BOT_STATE.delete('meta:ig_user_id'),
      ig ? env.BOT_STATE.put('meta:ig_username', ig.username || '') : env.BOT_STATE.delete('meta:ig_username'),
    ]);

    // Subscribe the Page to this app so Facebook comments (and Instagram events) reach the webhook.
    await graphPost(env, `${page.id}/subscribed_apps?subscribed_fields=feed`, page.access_token, {});

    log('meta_connected', { pageId: page.id, igUserId: ig?.id || null });
    return html(
      `<h1>Connected ✅</h1><p>Facebook Page: <b>${escapeHtml(page.name)}</b></p>` +
        (ig
          ? `<p>Instagram: <b>@${escapeHtml(ig.username)}</b></p>`
          : '<p>⚠️ No Instagram account is linked to this Page. Link your Instagram professional account to the Page in Instagram settings, then connect again.</p>') +
        '<p>You can close this tab.</p>',
    );
  } catch (err) {
    log('meta_connect_failed', { error: String(err.message || err) });
    return html(`<h1>Couldn't connect</h1><p>${escapeHtml(err.message || err)}</p>`, 500);
  }
}
