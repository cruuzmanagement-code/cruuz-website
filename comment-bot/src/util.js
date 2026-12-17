// Shared helpers for the comment bot.

const encoder = new TextEncoder();

/** Lower-case, comma-separated keyword list from config. */
export function keywordList(env) {
  return String(env.KEYWORDS || 'sampler')
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * True when the comment contains one of the keywords as a whole word,
 * in any case. "SAMPLER", "sampler please!" and "Sampler 🙏" all match;
 * "samplers" and "#samplerpack" do not.
 */
export function matchesKeyword(text, keywords) {
  if (!text) return false;
  const lower = String(text).toLowerCase();
  return keywords.some((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}_@])${escaped}($|[^\\p{L}\\p{N}_])`, 'u').test(lower);
  });
}

/** Fills {url} in a message template. */
export function fillTemplate(template, env) {
  return String(template || '')
    .replace(/\\n/g, '\n')
    .replaceAll('{url}', env.SAMPLER_URL || 'https://cruuzmanagement.com/free');
}

export function isDryRun(env) {
  return String(env.DRY_RUN).toLowerCase() === 'true';
}

/** Constant-time string comparison. */
export function safeEqual(a, b) {
  a = String(a ?? '');
  b = String(b ?? '');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacSha256Hex(secret, body) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, typeof body === 'string' ? encoder.encode(body) : body);
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DONE_TTL = 60 * 60 * 24 * 60; // remember handled comments for 60 days

/**
 * Claims a comment so it is answered only once. Returns false when it was
 * already handled (or is being handled by a parallel delivery).
 */
export async function claimComment(env, platform, commentId) {
  const key = `done:${platform}:${commentId}`;
  if (await env.BOT_STATE.get(key)) return false;
  await env.BOT_STATE.put(key, new Date().toISOString(), { expirationTtl: DONE_TTL });
  return true;
}

/** Lets a comment be retried after a failed send. */
export async function releaseComment(env, platform, commentId) {
  await env.BOT_STATE.delete(`done:${platform}:${commentId}`);
}

export function log(event, data = {}) {
  console.log(JSON.stringify({ event, ...data }));
}

export function html(body, status = 200) {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>Cruuz comment bot</title><body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;line-height:1.5">${body}</body>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Checks the ?key= admin key that protects the connect pages. */
export function hasAdminKey(url, env) {
  return Boolean(env.ADMIN_KEY) && safeEqual(url.searchParams.get('key'), env.ADMIN_KEY);
}
