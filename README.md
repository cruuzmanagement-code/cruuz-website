# cruuzmanagement.com — vending business digital product storefront

Plain static HTML/CSS/JS served by Cloudflare Pages (no build step on the host).

- `tools/products.py` — catalogue: products, prices, bundles (single source of truth)
- `tools/build.py` — generates every page into the repo root. Run `python3 -I tools/build.py` after any change and commit the output.
- `tools/make_previews.py` — renders real page previews and mockups from the product PDFs (product files are NOT stored in this repo).
- `tools/checkout.json` — Polar checkout link per product/bundle slug (`"_mode": "sandbox"` shows the preview banner).
- `_headers` — security and caching headers for Cloudflare Pages.
- `_redirects` — sends addresses from the old agency site to their new pages (Cloudflare Pages).

The previous web-design agency site is preserved on branch `archive/agency-site-2026`.
