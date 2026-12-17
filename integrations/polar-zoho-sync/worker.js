// Polar / Whop -> Zoho Books sale sync (Cloudflare Worker, no dependencies).
//
// Polar (main checkout) and Whop (backup checkout, see whop.js) send a signed webhook for
// each order. This worker records it in Zoho Books:
//   order.paid      -> invoice (one line per product, JMD at the day's USD rate)
//                      + payment into "Polar Balance" + expense for the Polar fee
//   order.refunded  -> credit note + refund out of "Polar Balance"
// Free orders (US$0) are skipped. Every record carries the Polar order id in its
// reference, which is also how repeat deliveries are detected and ignored.

import { onOrder, sendDue, unsubscribe, zohoMailer } from './nurture.js';
import { handleWhopEvent } from './whop.js';

const FX_SOURCES = [
  async () => { const r = await fetch('https://open.er-api.com/v6/latest/USD'); const j = await r.json(); return j?.rates?.JMD; },
  async () => { const r = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json'); const j = await r.json(); return j?.usd?.jmd; },
];

export default {
  // Hourly: send any tips emails that are due.
  async scheduled(controller, env, ctx) {
    const zoho = makeZoho(env);
    ctx.waitUntil(sendDue(env, zohoMailer(env, zoho.accessToken), env.WORKER_ORIGIN || 'https://polar-zoho-sync.cruuzmanagement.workers.dev').then((r) => console.log('tips', JSON.stringify(r))));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') return new Response('Cruuz Management store sync is running.');
    if (request.method === 'GET' && url.pathname === '/zoho/connect') return zohoConnect(url, env);
    if (request.method === 'GET' && url.pathname === '/unsubscribe') return unsubscribe(url, env);
    if (request.method === 'GET' && url.pathname === '/zoho/callback') return zohoCallback(url, env);
    if (request.method === 'GET' && url.pathname === '/status') return Response.json({ zoho_connected: !!(await refreshToken(env)), mode: env.POLAR_MODE, whop: env.WHOP_WEBHOOK_SECRET ? (env.WHOP_MODE || 'production') : 'not set up' });
    const hooks = {
      '/polar/webhook': { secret: env.POLAR_WEBHOOK_SECRET, handle: handleEvent },
      '/whop/webhook': { secret: env.WHOP_WEBHOOK_SECRET, handle: handleWhopEvent },
    };
    const hook = hooks[url.pathname];
    if (request.method !== 'POST' || !hook) return new Response('Not found', { status: 404 });

    const body = await request.text();
    if (!(await verifyPolarSignature(request.headers, body, hook.secret))) {
      return new Response('Invalid signature', { status: 403 });
    }
    const event = JSON.parse(body);
    try {
      const result = await hook.handle(event, env, makeZoho(env));
      return Response.json(result);
    } catch (err) {
      // A non-2xx makes Polar or Whop retry the delivery later.
      console.error('sync failed', url.pathname, event?.type, event?.data?.id, err?.stack || String(err));
      return new Response('Sync failed: ' + (err?.message || err), { status: 500 });
    }
  },
};

// ---------- Webhook signature (Standard Webhooks; Polar and Whop both use it) ----------
export async function verifyPolarSignature(headers, body, secret, nowSec = Math.floor(Date.now() / 1000)) {
  const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sigs = headers.get('webhook-signature');
  if (!id || !ts || !sigs || !secret) return false;
  if (Math.abs(nowSec - Number(ts)) > 300) return false;
  secret = secret.trim();
  // Polar's SDK and Whop (ws_ secrets) sign with the UTF-8 bytes of the secret as shown;
  // plain Standard Webhooks uses the base64-decoded part after "whsec_". Accept either.
  const keys = [new TextEncoder().encode(secret)];
  if (secret.startsWith('whsec_')) { try { keys.push(Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0))); } catch {} }
  const given = sigs.split(' ').filter((s) => s.startsWith('v1,')).map((s) => s.slice(3));
  for (const raw of keys) {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`));
    const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
    if (given.some((g) => timingSafeEqual(g, expected))) return true;
  }
  return false;
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- Event handling ----------
export async function handleEvent(event, env, zoho, fx = usdToJmd) {
  const order = event?.data;
  if (!order?.id) return { skipped: 'no order' };
  if (event.type === 'order.paid') {
    const tips = await onOrder(order, env).catch((e) => { console.error('tips opt-in failed', e?.message); return null; });
    const r = await recordSale(order, env, zoho, fx);
    return tips ? { ...r, tips } : r;
  }
  // Polar often fills in its fee a moment after payment, in an order.updated event.
  if (event.type === 'order.updated' && order.paid) return recordSale(order, env, zoho, fx);
  if (event.type === 'order.refunded') return recordRefund(order, env, zoho, fx);
  return { skipped: event.type };
}

// Per-provider settings. Orders passed in are Polar-shaped (whop.js converts Whop payments).
const PROVIDER_CFG = {
  polar: (env) => ({
    label: 'Polar',
    balance: env.ZOHO_POLAR_BALANCE_ACCOUNT_ID,
    feeAccount: env.ZOHO_FEE_ACCOUNT_ID,
    productMap: JSON.parse(env.PRODUCT_MAP || '{}'), // Polar product id -> Zoho item id
    mode: env.POLAR_MODE || 'production',
  }),
  whop: (env) => ({
    label: 'Whop',
    balance: env.ZOHO_WHOP_BALANCE_ACCOUNT_ID,
    feeAccount: env.ZOHO_WHOP_FEE_ACCOUNT_ID || env.ZOHO_FEE_ACCOUNT_ID,
    productMap: JSON.parse(env.WHOP_PRODUCT_MAP || '{}'), // Whop product id -> Zoho item id
    mode: env.WHOP_MODE || 'production',
  }),
};
const cfg = (env, provider = 'polar') => {
  const c = { customerId: env.ZOHO_CUSTOMER_ID, key: provider, ...PROVIDER_CFG[provider](env) };
  if (!c.balance) throw new Error(`Zoho balance account for ${c.label} is not set`);
  return c;
};
const money = (n) => Math.round(n * 100) / 100;
const usd = (cents) => (cents / 100).toFixed(2);
const day = (iso) => (iso || new Date().toISOString()).slice(0, 10);

export async function recordSale(order, env, zoho, fx, provider = 'polar') {
  const c = cfg(env, provider);
  const net = order.net_amount ?? order.subtotal_amount ?? 0; // excludes tax collected by the provider
  if (!net) return { skipped: 'free order' };
  const ref = `${c.key}:${order.id}`;
  const existing = await zoho.get('/invoices', { reference_number: ref });
  const dup = (existing.invoices || []).find((i) => i.reference_number === ref);
  if (dup) {
    const expense_id = await recordFee(order, env, zoho, fx, provider);
    return expense_id ? { recorded: 'fee', invoice_id: dup.invoice_id, expense_id } : { skipped: 'already recorded', invoice_id: dup.invoice_id };
  }

  const rate = await fx();
  const date = day(order.created_at);
  const jmd = money((net / 100) * rate);
  const itemId = c.productMap[order.product_id || order.product?.id];
  const name = order.product?.name || order.items?.[0]?.label || 'Digital product';
  const discount = order.discount_amount ? `, discount US$${usd(order.discount_amount)}` : '';
  const line = { rate: jmd, quantity: 1, description: `${name}. US$${usd(net)} at ${rate} JMD/USD${discount}.` };
  if (itemId) line.item_id = itemId; else line.name = name;

  const inv = await zoho.post('/invoices', {
    customer_id: c.customerId,
    date,
    reference_number: ref,
    line_items: [line],
    notes: `${c.label} ${c.mode} order ${order.invoice_number || order.id}. Net US$${usd(net)}, tax collected and remitted by ${c.label} US$${usd(order.tax_amount || 0)}. Rate ${rate} JMD per USD.`,
  });
  const invoice = inv.invoice;
  await zoho.post(`/invoices/${invoice.invoice_id}/status/sent`, {});
  await zoho.post('/customerpayments', {
    customer_id: c.customerId,
    payment_mode: c.label,
    amount: invoice.total,
    date,
    reference_number: ref,
    account_id: c.balance,
    invoices: [{ invoice_id: invoice.invoice_id, amount_applied: invoice.total }],
    description: `${c.label} order ${order.invoice_number || order.id}`,
  });
  const expense_id = await recordFee(order, env, zoho, async () => rate, provider);
  return { recorded: 'sale', invoice_id: invoice.invoice_id, total_jmd: invoice.total, expense_id };
}

// Fee expense, once per order (marker kept in KV because the Zoho sign-in cannot read expenses).
async function recordFee(order, env, zoho, fx, provider = 'polar') {
  const c = cfg(env, provider);
  if (!order.platform_fee_amount) return null;
  const key = `fee:${order.id}`;
  if (env.SYNC_KV && (await env.SYNC_KV.get(key))) return null;
  const rate = await fx();
  const exp = await zoho.post('/expenses', {
    account_id: c.feeAccount,
    paid_through_account_id: c.balance,
    date: day(order.created_at),
    amount: money((order.platform_fee_amount / 100) * rate),
    reference_number: `${c.key}:${order.id}`,
    description: `${c.label} fee US$${usd(order.platform_fee_amount)} on order ${order.invoice_number || order.id}`.slice(0, 100),
  });
  const id = exp.expense?.expense_id || 'done';
  if (env.SYNC_KV) await env.SYNC_KV.put(key, id);
  return id;
}

export async function recordRefund(order, env, zoho, fx, provider = 'polar') {
  const c = cfg(env, provider);
  const refundedCents = order.refunded_amount || 0;
  if (!refundedCents) return { skipped: 'nothing refunded' };
  // One credit note per refund total, so a repeat delivery or a later partial refund
  // only books the difference.
  const prefix = `r:${order.id}:`; // Zoho caps credit note references at 50 characters
  const notes = await zoho.get('/creditnotes', { reference_number_startswith: prefix });
  const booked = (notes.creditnotes || []).filter((n) => (n.reference_number || '').startsWith(prefix))
    .reduce((m, n) => Math.max(m, Number(n.reference_number.slice(prefix.length)) || 0), 0);
  const delta = refundedCents - booked;
  if (delta <= 0) return { skipped: 'refund already recorded' };

  const rate = await fx();
  const date = day(order.modified_at || new Date().toISOString());
  const jmd = money((delta / 100) * rate);
  const itemId = c.productMap[order.product_id || order.product?.id];
  const name = order.product?.name || 'Digital product';
  const line = { rate: jmd, quantity: 1, description: `Refund of ${name}. US$${usd(delta)} at ${rate} JMD/USD.` };
  if (itemId) line.item_id = itemId; else line.name = name;

  const cn = await zoho.post('/creditnotes', {
    customer_id: c.customerId,
    date,
    reference_number: `${prefix}${refundedCents}`,
    line_items: [line],
    notes: `Refund on ${c.label} ${c.mode} order ${order.invoice_number || order.id}. ${c.label} keeps its original fee.`,
  });
  const note = cn.creditnote;
  await zoho.post(`/creditnotes/${note.creditnote_id}/refunds`, {
    date,
    refund_mode: c.label,
    amount: note.total,
    from_account_id: c.balance,
    reference_number: `${c.key}:${order.id}`,
    description: `Refund via ${c.label} US$${usd(delta)}`,
  });
  return { recorded: 'refund', creditnote_id: note.creditnote_id, total_jmd: note.total };
}

// ---------- Exchange rate ----------
let fxCache = null;
export async function usdToJmd() {
  if (fxCache && Date.now() - fxCache.at < 6 * 3600 * 1000) return fxCache.rate;
  for (const src of FX_SOURCES) {
    try { const r = Number(await src()); if (r > 50 && r < 1000) { fxCache = { rate: money(r), at: Date.now() }; return fxCache.rate; } } catch {}
  }
  throw new Error('No USD to JMD exchange rate available');
}

// ---------- Zoho sign-in (one time) ----------
// Scopes are limited to what the sync writes and reads.
const ZOHO_SCOPES = 'ZohoBooks.invoices.CREATE,ZohoBooks.invoices.READ,ZohoBooks.invoices.UPDATE,ZohoBooks.customerpayments.CREATE,ZohoBooks.expenses.CREATE,ZohoBooks.creditnotes.CREATE,ZohoBooks.creditnotes.READ,ZohoBooks.settings.READ,ZohoMail.messages.CREATE,ZohoMail.accounts.READ';
const page = (title, msg, status = 200) => new Response(`<!doctype html><meta name=viewport content="width=device-width"><title>${title}</title><body style="font-family:system-ui;max-width:560px;margin:15vh auto;padding:0 20px"><h1>${title}</h1><p>${msg}</p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
async function refreshToken(env) {
  if (env.ZOHO_REFRESH_TOKEN) return env.ZOHO_REFRESH_TOKEN;
  return env.SYNC_KV ? (await env.SYNC_KV.get('zoho_refresh_token')) : null;
}
async function zohoConnect(url, env) {
  if (!url.searchParams.has('reconnect') && (await refreshToken(env))) return page('Already connected', 'Zoho is already connected. Nothing to do.');
  const state = crypto.randomUUID();
  await env.SYNC_KV.put('oauth_state:' + state, '1', { expirationTtl: 600 });
  const q = new URLSearchParams({ scope: ZOHO_SCOPES, client_id: env.ZOHO_CLIENT_ID, response_type: 'code', access_type: 'offline', prompt: 'consent', redirect_uri: `${url.origin}/zoho/callback`, state });
  return Response.redirect(`https://${env.ZOHO_ACCOUNTS_DOMAIN || 'accounts.zoho.com'}/oauth/v2/auth?${q}`, 302);
}
async function zohoCallback(url, env) {
  const state = url.searchParams.get('state'), code = url.searchParams.get('code');
  if (!state || !(await env.SYNC_KV.get('oauth_state:' + state))) return page('Link expired', 'Please open the connect link again.', 400);
  await env.SYNC_KV.delete('oauth_state:' + state);
  if (!code) return page('Not connected', 'Zoho did not approve the request: ' + (url.searchParams.get('error') || 'no code'), 400);
  let server = url.searchParams.get('accounts-server') || `https://${env.ZOHO_ACCOUNTS_DOMAIN || 'accounts.zoho.com'}`;
  if (!/^https:\/\/accounts\.zoho(cloud)?\.[a-z.]+$/.test(server)) return page('Not connected', 'Unexpected Zoho server.', 400);
  const r = await fetch(`${server}/oauth/v2/token`, { method: 'POST', body: new URLSearchParams({ code, client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET, redirect_uri: `${url.origin}/zoho/callback`, grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) return page('Not connected', 'Zoho did not return a refresh token (' + (j.error || r.status) + ').', 400);
  // Check this login can reach the Cruuz Management books before saving it.
  const api = (j.api_domain || 'https://www.zohoapis.com').replace(/^https:\/\//, '');
  const orgs = await (await fetch(`https://${api}/books/v3/organizations`, { headers: { Authorization: `Zoho-oauthtoken ${j.access_token}` } })).json();
  if (!(orgs.organizations || []).some((o) => o.organization_id === env.ZOHO_ORG_ID)) return page('Wrong Zoho account', 'This Zoho login cannot see the Cruuz Management books. Sign in with the account that owns them and try again.', 400);
  await env.SYNC_KV.put('zoho_refresh_token', j.refresh_token);
  await env.SYNC_KV.put('zoho_accounts_server', server);
  await env.SYNC_KV.put('zoho_api_domain', api);
  return page('Zoho Books connected', 'Store sales will be recorded in Zoho Books, and tips emails can be sent from your Zoho Mail. You can close this tab.');
}

// ---------- Zoho Books client ----------
let tokenCache = null;
export function makeZoho(env) {
  const kv = (k) => (env.SYNC_KV ? env.SYNC_KV.get(k) : null);
  async function apiBase() { return `https://${(await kv('zoho_api_domain')) || env.ZOHO_API_DOMAIN || 'www.zohoapis.com'}/books/v3`; }
  async function token() {
    const rt = await refreshToken(env);
    if (!rt) throw new Error('Zoho Books is not connected yet');
    if (tokenCache && tokenCache.rt === rt && Date.now() < tokenCache.exp) return tokenCache.value;
    const server = (await kv('zoho_accounts_server')) || `https://${env.ZOHO_ACCOUNTS_DOMAIN || 'accounts.zoho.com'}`;
    const body = new URLSearchParams({ refresh_token: rt, client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET, grant_type: 'refresh_token' });
    const r = await fetch(`${server}/oauth/v2/token`, { method: 'POST', body });
    const j = await r.json();
    if (!j.access_token) throw new Error('Zoho token refresh failed: ' + (j.error || r.status));
    tokenCache = { rt, value: j.access_token, exp: Date.now() + ((j.expires_in || 3600) - 300) * 1000 };
    return tokenCache.value;
  }
  async function call(method, path, params, body) {
    const q = new URLSearchParams({ organization_id: env.ZOHO_ORG_ID, ...(params || {}) });
    const r = await fetch(`${await apiBase()}${path}?${q}`, {
      method,
      headers: { Authorization: `Zoho-oauthtoken ${await token()}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || (j.code !== undefined && j.code !== 0)) throw new Error(`Zoho ${method} ${path}: ${j.message || r.status}`);
    return j;
  }
  return { get: (p, q) => call('GET', p, q), post: (p, b) => call('POST', p, null, b), accessToken: token };
}
