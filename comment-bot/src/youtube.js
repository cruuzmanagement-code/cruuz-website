// YouTube: no DMs exist, so the bot replies publicly under keyword comments.
// Runs on a schedule (see [triggers] in wrangler.toml) because YouTube has no comment webhooks.

import {
  claimComment,
  escapeHtml,
  fillTemplate,
  hasAdminKey,
  html,
  isDryRun,
  keywordList,
  log,
  matchesKeyword,
  randomToken,
  releaseComment,
} from './util.js';

const API = 'https://www.googleapis.com/youtube/v3';
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const FIRST_RUN_LOOKBACK_MS = 24 * 60 * 60 * 1000; // on the very first run, answer the last 24 hours
const MAX_PAGES = 3; // up to 300 newest comments per run

async function accessToken(env) {
  const refresh = (await env.BOT_STATE.get('yt:refresh_token')) || env.YOUTUBE_REFRESH_TOKEN;
  if (!refresh) return null;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: refresh,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`YouTube token refresh failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function ytFetch(token, path, init = {}) {
  const res = await fetch(`${API}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`YouTube ${path.split('?')[0]} failed (${res.status}): ${JSON.stringify(data.error || data)}`);
  return data;
}

/**
 * Picks the comments to answer from commentThreads.list items, newest first.
 * Stops at the first comment at or before the cursor. Exported for tests.
 */
export function pickComments(items, { cursor, channelId, keywords }) {
  const picked = [];
  let reachedCursor = false;
  for (const item of items) {
    const top = item.snippet?.topLevelComment;
    const s = top?.snippet;
    if (!top || !s) continue;
    if (cursor && s.publishedAt <= cursor) {
      reachedCursor = true;
      break;
    }
    if (s.authorChannelId?.value === channelId) continue; // our own comment
    if (!matchesKeyword(s.textOriginal || s.textDisplay, keywords)) continue;
    picked.push({ commentId: top.id, videoId: s.videoId, author: s.authorDisplayName, publishedAt: s.publishedAt });
  }
  return { picked, reachedCursor };
}

export async function runYouTube(env) {
  if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) return { skipped: 'not configured' };
  const channelId = (await env.BOT_STATE.get('yt:channel_id')) || env.YOUTUBE_CHANNEL_ID;
  const token = await accessToken(env);
  if (!token || !channelId) return { skipped: 'not connected' };

  const keywords = keywordList(env);
  const startedAt = new Date().toISOString();
  const cursor =
    (await env.BOT_STATE.get('yt:cursor')) || new Date(Date.now() - FIRST_RUN_LOOKBACK_MS).toISOString();

  const toAnswer = [];
  let newest = cursor;
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({
      part: 'snippet',
      allThreadsRelatedToChannelId: channelId,
      order: 'time',
      maxResults: '100',
      textFormat: 'plainText',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await ytFetch(token, `commentThreads?${params}`);
    const items = data.items || [];
    for (const item of items) {
      const p = item.snippet?.topLevelComment?.snippet?.publishedAt;
      if (p && p > newest) newest = p;
    }
    const { picked, reachedCursor } = pickComments(items, { cursor, channelId, keywords });
    toAnswer.push(...picked);
    if (reachedCursor || !data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const text = fillTemplate(env.YOUTUBE_REPLY_TEXT, env);
  let sent = 0;
  let failed = 0;
  // Oldest first, so replies go out in the order people commented.
  for (const c of toAnswer.reverse()) {
    if (!(await claimComment(env, 'youtube', c.commentId))) continue;
    if (isDryRun(env)) {
      log('dry_run', { platform: 'youtube', commentId: c.commentId, text });
      continue;
    }
    try {
      await ytFetch(token, 'comments?part=snippet', {
        method: 'POST',
        body: JSON.stringify({ snippet: { parentId: c.commentId, textOriginal: text } }),
      });
      sent++;
      log('youtube_reply_sent', { commentId: c.commentId, videoId: c.videoId });
    } catch (err) {
      failed++;
      log('youtube_reply_failed', { commentId: c.commentId, error: String(err.message || err) });
      await releaseComment(env, 'youtube', c.commentId);
    }
  }

  // Only move the cursor forward when nothing failed, so failures are retried next run.
  if (failed === 0) await env.BOT_STATE.put('yt:cursor', newest > cursor ? newest : cursor);
  await env.BOT_STATE.put('yt:last_run', startedAt);
  return { found: toAnswer.length, sent, failed };
}

// ---------- One-click connect: sign in with Google, store a refresh token ----------

function redirectUri(url) {
  return `${url.origin}/youtube/callback`;
}

export async function startConnect(url, env) {
  if (!hasAdminKey(url, env)) return html('<h1>Not allowed</h1><p>Open this page with your admin key.</p>', 403);
  if (!env.YOUTUBE_CLIENT_ID) return html('<h1>Missing YOUTUBE_CLIENT_ID</h1><p>Add your Google OAuth client id in the Worker settings first.</p>', 500);
  const state = randomToken();
  await env.BOT_STATE.put(`oauth:yt:${state}`, '1', { expirationTtl: 600 });
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', env.YOUTUBE_CLIENT_ID);
  auth.searchParams.set('redirect_uri', redirectUri(url));
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', SCOPE);
  auth.searchParams.set('access_type', 'offline');
  auth.searchParams.set('prompt', 'consent');
  auth.searchParams.set('state', state);
  return Response.redirect(auth.toString(), 302);
}

export async function finishConnect(url, env) {
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code');
  if (!code || !(await env.BOT_STATE.get(`oauth:yt:${state}`))) {
    return html('<h1>Sign-in expired</h1><p>Start again from the connect link.</p>', 400);
  }
  await env.BOT_STATE.delete(`oauth:yt:${state}`);
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.YOUTUBE_CLIENT_ID,
        client_secret: env.YOUTUBE_CLIENT_SECRET,
        redirect_uri: redirectUri(url),
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await res.json();
    if (!res.ok || !tokens.refresh_token) throw new Error(`Google didn't return a refresh token: ${JSON.stringify(tokens)}`);
    const me = await ytFetch(tokens.access_token, 'channels?part=snippet&mine=true');
    const channel = me.items?.[0];
    if (!channel) throw new Error('No YouTube channel on that Google account. Sign in with the account (or brand account) that owns the channel.');
    await Promise.all([
      env.BOT_STATE.put('yt:refresh_token', tokens.refresh_token),
      env.BOT_STATE.put('yt:channel_id', channel.id),
      env.BOT_STATE.put('yt:channel_title', channel.snippet?.title || ''),
      // Start fresh: answer comments from the last 24 hours onward.
      env.BOT_STATE.delete('yt:cursor'),
    ]);
    log('youtube_connected', { channelId: channel.id });
    return html(`<h1>Connected ✅</h1><p>YouTube channel: <b>${escapeHtml(channel.snippet?.title)}</b></p><p>The bot checks for new comments every 10 minutes. You can close this tab.</p>`);
  } catch (err) {
    log('youtube_connect_failed', { error: String(err.message || err) });
    return html(`<h1>Couldn't connect</h1><p>${escapeHtml(err.message || err)}</p>`, 500);
  }
}
