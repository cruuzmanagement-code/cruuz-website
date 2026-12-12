import assert from 'node:assert/strict';
import worker from '../worker.js';
const store = new Map();
const KV = { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) };
const env = { SYNC_KV: KV, ZOHO_CLIENT_ID: 'cid', ZOHO_CLIENT_SECRET: 'sec', ZOHO_ORG_ID: '927730462', POLAR_MODE: 'sandbox' };
let orgs = [{ organization_id: '927730462' }];
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.endsWith('/oauth/v2/token')) return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', api_domain: 'https://www.zohoapis.com' }));
  if (u.includes('/books/v3/organizations')) return new Response(JSON.stringify({ organizations: orgs }));
  throw new Error('unexpected ' + u);
};
const go = (p) => worker.fetch(new Request('https://polar-zoho-sync.cruuzmanagement.workers.dev' + p), env);
let r = await go('/status'); assert.equal((await r.json()).zoho_connected, false);
r = await go('/zoho/connect'); assert.equal(r.status, 302);
const loc = new URL(r.headers.get('location')); const state = loc.searchParams.get('state');
assert.equal(loc.host, 'accounts.zoho.com'); assert.equal(loc.searchParams.get('redirect_uri'), 'https://polar-zoho-sync.cruuzmanagement.workers.dev/zoho/callback');
r = await go('/zoho/callback?code=c&state=forged'); assert.equal(r.status, 400);
r = await go(`/zoho/callback?code=c&state=${state}&accounts-server=https://evil.example`); assert.equal(r.status, 400);
r = await go('/zoho/connect'); const s2 = new URL(r.headers.get('location')).searchParams.get('state');
orgs = [{ organization_id: '1' }];
r = await go(`/zoho/callback?code=c&state=${s2}&accounts-server=https://accounts.zoho.com`); assert.equal(r.status, 400); assert.ok((await r.text()).includes('Wrong Zoho account'));
orgs = [{ organization_id: '927730462' }];
r = await go('/zoho/connect'); const s3 = new URL(r.headers.get('location')).searchParams.get('state');
r = await go(`/zoho/callback?code=c&state=${s3}&accounts-server=https://accounts.zoho.com`); assert.equal(r.status, 200);
assert.equal(store.get('zoho_refresh_token'), 'rt'); assert.equal(store.get('zoho_api_domain'), 'www.zohoapis.com');
r = await go(`/zoho/callback?code=c&state=${s3}`); assert.equal(r.status, 400); // state single-use
r = await go('/zoho/connect'); assert.equal(r.status, 200); // already connected, no re-link
r = await go('/status'); assert.equal((await r.json()).zoho_connected, true);
r = await worker.fetch(new Request('https://x/polar/webhook', { method: 'POST', body: '{}' }), env); assert.equal(r.status, 403);
console.log('oauth flow: 12 checks passed');
