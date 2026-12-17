// Cruuz comment-to-sampler bot (Cloudflare Worker).
//
// Instagram + Facebook: someone comments a keyword (default "sampler") and gets
// a DM with the free sampler link, plus a short public "check your DMs" reply.
// YouTube: the bot replies under the comment with the link (YouTube has no DMs).

import * as meta from './meta.js';
import * as youtube from './youtube.js';
import { escapeHtml, hasAdminKey, html, log } from './util.js';

async function status(url, env) {
  if (!hasAdminKey(url, env)) {
    return html('<h1>Cruuz comment bot</h1><p>Running.</p>');
  }
  const get = (k) => env.BOT_STATE.get(k);
  const [pageName, igUser, pageToken, ytTitle, ytLast] = await Promise.all([
    get('meta:page_name'),
    get('meta:ig_username'),
    get('meta:page_token'),
    get('yt:channel_title'),
    get('yt:last_run'),
  ]);
  const key = encodeURIComponent(url.searchParams.get('key'));
  const row = (label, value, link) =>
    `<tr><td style="padding:6px 12px 6px 0">${label}</td><td>${value}</td><td style="padding-left:12px">${link}</td></tr>`;
  return html(
    `<h1>Cruuz comment bot</h1>
     <p>Keywords: <b>${escapeHtml(env.KEYWORDS)}</b> → ${escapeHtml(env.SAMPLER_URL)}${env.DRY_RUN === 'true' ? ' <b>(dry run: nothing is sent)</b>' : ''}</p>
     <table>
       ${row('Facebook', pageToken || env.META_PAGE_ACCESS_TOKEN ? `✅ ${escapeHtml(pageName || 'connected')}` : '❌ not connected', `<a href="/meta/connect?key=${key}">Connect Facebook + Instagram</a>`)}
       ${row('Instagram', igUser ? `✅ @${escapeHtml(igUser)}` : '❌ not connected', '')}
       ${row('YouTube', ytTitle ? `✅ ${escapeHtml(ytTitle)}` : '❌ not connected', `<a href="/youtube/connect?key=${key}">Connect YouTube</a>`)}
       ${row('Last YouTube check', escapeHtml(ytLast || 'never'), `<a href="/youtube/run?key=${key}">Check now</a>`)}
     </table>`,
  );
}

function privacy(env) {
  return html(
    `<h1>Privacy policy: Cruuz comment bot</h1>
     <p>This tool is operated by Cruuz Management for its own Instagram, Facebook and YouTube accounts.</p>
     <p>When someone comments a keyword on one of our posts, the tool reads that comment and sends the commenter a link to our free sampler, either as a direct message (Instagram, Facebook) or as a reply to the comment (YouTube).</p>
     <p>We store only the comment's id, for up to 60 days, so that nobody receives the same message twice. We don't store names, messages or any other personal data, and we don't share or sell anything.</p>
     <p>To ask us to delete anything, message us on any of our accounts or visit ${escapeHtml(env.SAMPLER_URL ? new URL(env.SAMPLER_URL).origin : 'https://cruuzmanagement.com')}.</p>`,
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname === '/webhooks/meta') {
        if (request.method === 'GET') return meta.verifyWebhook(url, env);
        if (request.method === 'POST') return meta.handleWebhook(request, env, ctx);
        return new Response('Method not allowed', { status: 405 });
      }
      if (pathname === '/meta/connect') return meta.startConnect(url, env);
      if (pathname === '/meta/callback') return meta.finishConnect(url, env);
      if (pathname === '/youtube/connect') return youtube.startConnect(url, env);
      if (pathname === '/youtube/callback') return youtube.finishConnect(url, env);
      if (pathname === '/youtube/run') {
        if (!hasAdminKey(url, env)) return html('<h1>Not allowed</h1>', 403);
        const result = await youtube.runYouTube(env);
        return html(`<h1>YouTube check done</h1><pre>${escapeHtml(JSON.stringify(result, null, 2))}</pre>`);
      }
      if (pathname === '/privacy') return privacy(env);
      if (pathname === '/') return status(url, env);
      return new Response('Not found', { status: 404 });
    } catch (err) {
      log('unhandled', { path: pathname, error: String(err.stack || err) });
      return new Response('Something went wrong', { status: 500 });
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      youtube
        .runYouTube(env)
        .then((r) => log('youtube_run', r))
        .catch((err) => log('youtube_run_failed', { error: String(err.message || err) })),
    );
  },
};
