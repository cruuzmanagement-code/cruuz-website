// Checkout switch (Cloudflare Pages Function).
//
// Every Buy button on the site links to /buy/<slug>. This sends the buyer on to the
// checkout link for that product at the active payment provider.
//
// Active provider, first match wins:
//   1. KV key "provider" in the namespace bound as CHECKOUT_KV ("polar" or "whop").
//      Change it in the Cloudflare dashboard to switch; it takes effect within a minute,
//      with no rebuild or deploy.
//   2. Environment variable CHECKOUT_PROVIDER.
//   3. "primary" in tools/checkout.json.
// If the active provider has no link for a product, the other provider's link is used,
// so a half-copied backup store never leaves a dead Buy button.
//
// GET /buy/_status returns the active provider and how many links each one has, for
// the site health check.
import config from '../../tools/checkout.json';

const PROVIDERS = ['polar', 'whop'];
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export async function activeProvider(env) {
  let value = null;
  try {
    if (env.CHECKOUT_KV) value = await env.CHECKOUT_KV.get('provider', { cacheTtl: 30 });
  } catch (err) {
    console.error('checkout switch: KV read failed', err?.message || err);
  }
  value = String(value || env.CHECKOUT_PROVIDER || config.primary || 'polar').trim().toLowerCase();
  return PROVIDERS.includes(value) ? value : 'polar';
}

export function checkoutUrl(slug, active, cfg = config) {
  for (const provider of [active, ...PROVIDERS.filter((p) => p !== active)]) {
    const url = cfg[provider]?.[slug];
    if (url) return { provider, url };
  }
  return null;
}

export async function onRequestGet({ params, env }) {
  const slug = String(params.slug || '');
  const active = await activeProvider(env);

  if (slug === '_status') {
    const links = Object.fromEntries(PROVIDERS.map((p) => [p, Object.values(config[p] || {}).filter(Boolean).length]));
    return Response.json({ active, primary: config.primary || 'polar', mode: config._mode || 'production', links }, { headers: NO_STORE });
  }

  const target = checkoutUrl(slug, active);
  if (!target) return new Response(null, { status: 302, headers: { ...NO_STORE, Location: '/shop/' } });
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: target.url, 'X-Checkout-Provider': target.provider } });
}
