# cruuzmanagement.com — vending business digital product storefront

Plain static HTML/CSS/JS served by Cloudflare Pages (no build step on the host).

- `tools/products.py` — catalogue: products, prices, bundles (single source of truth)
- `tools/build.py` — generates every page into the repo root. Run `python3 -I tools/build.py` after any change and commit the output.
- `tools/make_previews.py` — renders real page previews and mockups from the product PDFs (product files are NOT stored in this repo).
- `tools/checkout.json` — checkout link per product/bundle slug for each provider (`polar`, `whop`), plus `primary` (`"_mode": "sandbox"` shows the preview banner).
- `functions/buy/[slug].js` — Pages Function behind every Buy button (`/buy/<slug>`): sends the buyer to the active provider's link.
- `_headers` — security and caching headers for Cloudflare Pages.

The previous web-design agency site is preserved on branch `archive/agency-site-2026`.

## Switching checkout (Polar main, Whop backup)

Every Buy button links to `/buy/<slug>`. The Pages Function sends the buyer to the link for the **active provider**:

1. KV namespace `cruuz-checkout-switch` (bound to the Pages project as `CHECKOUT_KV`), key `provider`: `polar` or `whop`.
2. If that is missing: the `CHECKOUT_PROVIDER` environment variable, then `primary` in `tools/checkout.json`.

**To switch:** Cloudflare dashboard → Storage & Databases → Workers KV → `cruuz-checkout-switch` → key `provider` → edit to `whop` (or back to `polar`). It takes effect within about a minute, with no rebuild. Preview and production share this key.

If the active provider has no link for a product, the other provider's link is used, so a product that hasn't been copied to Whop yet still sells through Polar.

`GET /buy/_status` returns the active provider and how many links each provider has (for the site health check). Each redirect also carries an `X-Checkout-Provider` header.

**Adding Whop:** put each Whop checkout link in the `whop` map of `tools/checkout.json` and rebuild. Once Whop has at least one link, the footer, FAQ, terms, refund, privacy and contact pages mention Whop as the backup checkout; until then they say Polar only.
