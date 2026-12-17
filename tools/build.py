"""Static site generator for cruuzmanagement.com.

Run from the repo root:  python3 -I tools/build.py
Writes plain HTML into the repo root (Cloudflare Pages serves it as-is, no build step).
Checkout links come from tools/checkout.json: one {"slug": "https://..."} map per provider
("polar", "whop") plus "primary". Buy buttons point at /buy/<slug>; the Pages Function in
functions/buy/[slug].js reads the same file and sends the buyer to the active provider (see README, "Switching checkout").
Products without a link show a disabled button.
"""
import json, os, sys, html, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from products import PRODUCTS, BUNDLES, SITE, by_slug

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHECKOUT = {}
_cf = os.path.join(ROOT, "tools", "checkout.json")
if os.path.exists(_cf):
    CHECKOUT = json.load(open(_cf))
PROVIDERS = ("polar", "whop")
LINKS = {k: {s: u for s, u in (CHECKOUT.get(k) or {}).items() if u} for k in PROVIDERS}
PRIMARY = CHECKOUT.get("primary", "polar")
assert PRIMARY in PROVIDERS, f"checkout.json primary must be one of {PROVIDERS}"
# Whop is the backup checkout. Its wording appears on the site only once it has links.
WHOP = bool(LINKS["whop"])
PREVIEW_NOTE = CHECKOUT.get("_mode") == "sandbox"
EMAIL = "info@cruuzmanagement.com"
SOCIAL = [("Facebook", "https://www.facebook.com/share/19KiCjYfx2/", '<path d="M14 8h3V4h-3c-2.8 0-5 2.2-5 5v2H7v4h2v7h4v-7h3l1-4h-4V9c0-.6.4-1 1-1z" fill="currentColor"/>'),
          ("Instagram", "https://www.instagram.com/cruuz.management/", '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/>'),
          ("TikTok", "https://www.tiktok.com/@cruuz.management", '<path d="M16 3c.4 2.4 1.9 4 4.5 4.2v3.4c-1.7 0-3.2-.5-4.5-1.4V15a6 6 0 1 1-6-6h.5v3.5H10A2.5 2.5 0 1 0 12.5 15V3z" fill="currentColor"/>'),
          ("YouTube", "https://www.youtube.com/@cruuz.management", '<path d="M22 8.2c-.2-1.6-1-2.7-2.6-2.9C17.2 5 12 5 12 5s-5.2 0-7.4.3C3 5.5 2.2 6.6 2 8.2 1.8 9.5 1.8 12 1.8 12s0 2.5.2 3.8c.2 1.6 1 2.7 2.6 2.9 2.2.3 7.4.3 7.4.3s5.2 0 7.4-.3c1.6-.2 2.4-1.3 2.6-2.9.2-1.3.2-3.8.2-3.8s0-2.5-.2-3.8zM10 15.2V8.8l5.5 3.2z" fill="currentColor"/>')]
PAY_LINE = ("Payments and delivery are handled by Polar, or by Whop if Polar is unavailable." if WHOP
            else "Payments and delivery are handled by our reseller, Polar.")
WHOP_TERMS = ("<p>If Polar's checkout is unavailable, your order may instead be processed by Whop, Inc. (Whop), which takes payment, "
              "collects any sales tax or VAT due, issues your receipt and delivers your files. Your receipt shows which company processed it, "
              "and Whop's <a href=\"https://whop.com/tos/\" rel=\"noopener\">terms</a> and <a href=\"https://whop.com/privacy/\" rel=\"noopener\">privacy policy</a> "
              "then apply to your purchase.</p>" if WHOP else "")
PORTAL = "https://sandbox.polar.sh/cruuz-management/portal" if CHECKOUT.get("_mode") == "sandbox" else "https://polar.sh/cruuz-management/portal"


def social_links(cls="social"):
    return f'<ul class="{cls}" aria-label="Cruuz Management on social media">' + "".join(
        f'<li><a href="{u}" rel="noopener me" aria-label="{n}"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">{p}</svg></a></li>' for n, u, p in SOCIAL) + "</ul>"
UPDATED = "11 December 2026"
YEAR = 2026
e = html.escape

ICON = {
 "check": '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 "file": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
 "grid": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
 "pen": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
 "shield": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
 "download": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
 "book": '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>',
}

NAV = [("Shop", "/shop/"), ("Bundles", "/bundles/"), ("Free sampler", "/free/"), ("About", "/about/"), ("FAQ", "/faq/"), ("Contact", "/contact/")]


def money(n):
    return f"${n:,.0f}" if float(n).is_integer() else f"${n:,.2f}"


def bundle_value(b):
    return sum(by_slug(s)["price"] for s in b["items"])


def has_checkout(slug):
    return any(slug in LINKS[k] for k in PROVIDERS)


def buy_button(slug, label, cls="btn btn--block"):
    if has_checkout(slug):
        return f'<a class="{cls}" href="/buy/{e(slug)}" rel="nofollow">{ICON["download"]} {e(label)}</a>'
    return f'<span class="{cls}" role="link" aria-disabled="true">Checkout opening soon</span>'



def layout(path, title, description, body, og_image="/assets/img/og-default.jpg", jsonld=None, noindex=False, current=None):
    canonical = SITE + path
    nav = "".join(
        f'<a href="{href}"{" aria-current=\"page\"" if current == href else ""}>{e(t)}</a>' for t, href in NAV)
    ld = ""
    if jsonld:
        for block in (jsonld if isinstance(jsonld, list) else [jsonld]):
            ld += f'<script type="application/ld+json">{json.dumps(block, separators=(",", ":"))}</script>\n'
    banner = ('<div class="banner">Preview site. Checkout runs in test mode and no real payments are taken.</div>'
              if PREVIEW_NOTE else "")
    full_title = title if title.endswith("Cruuz Management") else f"{title} | Cruuz Management"
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(full_title)}</title>
<meta name="description" content="{e(description)}">
<link rel="canonical" href="{canonical}">
{'<meta name="robots" content="noindex">' if noindex else ''}
<meta name="theme-color" content="#006B60">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/lato-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/lato-latin-900-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/css/site.css?v=5">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Cruuz Management">
<meta property="og:title" content="{e(full_title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{SITE}{og_image}">
<meta property="og:locale" content="en_US">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{e(full_title)}: preview of Cruuz Management vending business tools">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{e(full_title)}">
<meta name="twitter:description" content="{e(description)}">
<meta name="twitter:image" content="{SITE}{og_image}">
<meta name="twitter:image:alt" content="{e(full_title)}: preview of Cruuz Management vending business tools">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no">
{ld}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
{banner}
  <div class="wrap">
    <a class="brand" href="/" aria-label="Cruuz Management home">
      <img src="/assets/img/logo-light.svg" alt="" width="40" height="40">
      <span class="brand-text"><b>CRUUZ</b><span>MANAGEMENT</span></span>
    </a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-nav">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Menu</button>
    <nav id="site-nav" class="nav" aria-label="Main">
      {nav}
      <a class="btn" href="/bundles/#complete-collection">Get the collection</a>
    </nav>
  </div>
</header>
<main id="main">
{body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div>
        <a class="brand" href="/" aria-label="Cruuz Management home">
          <img src="/assets/img/logo-dark.svg" alt="" width="40" height="40">
          <span class="brand-text"><b>CRUUZ</b><span>MANAGEMENT</span></span>
        </a>
        <p class="mt16 mw30">Practical guides, calculators and trackers for vending machine owners. Simplify. Systemize. Scale.</p>
        {social_links()}
      </div>
      <div><h2>Shop</h2><ul>
        <li><a href="/shop/">All products</a></li><li><a href="/bundles/">Bundles</a></li>
        <li><a href="/free/">Free sampler</a></li><li><a href="/products/profit-calculator/">Profit Calculator</a></li></ul></div>
      <div><h2>Help</h2><ul>
        <li><a href="/faq/">FAQ</a></li><li><a href="/contact/">Contact</a></li>
        <li><a href="/legal/refunds/">Refund policy</a></li><li><a href="/about/">About</a></li></ul></div>
      <div><h2>Legal</h2><ul>
        <li><a href="/legal/terms/">Terms of sale</a></li><li><a href="/legal/license/">Product licence</a></li>
        <li><a href="/legal/privacy/">Privacy policy</a></li><li><a href="/legal/disclaimer/">Disclaimer</a></li></ul></div>
    </div>
    <div class="footer-bottom">
      <span>&copy; {YEAR} Cruuz Management. All rights reserved.</span>
      <span>{PAY_LINE}</span>
    </div>
  </div>
</footer>
<script src="/assets/js/site.js?v=3" defer></script>
</body>
</html>
"""


def write(path, content):
    out = os.path.join(ROOT, path.strip("/"), "index.html") if path.endswith("/") else os.path.join(ROOT, path.strip("/"))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        f.write(content)
    PAGES.append(path)


PAGES = []


def product_card(p, heading="h3"):
    fmt = "Printable + fillable PDF" + (" + Excel" if p["xlsx"] else "")
    return f"""<article class="card" data-category="{e(p['category'])}">
  <div class="card-img"><img src="/assets/img/products/{p['slug']}/card.webp" alt="Pages from the {e(p['name'])}" width="600" height="450" loading="lazy"></div>
  <div class="card-body">
    <div class="badges"><span class="tag">{e(p['category'])}</span>{'<span class="tag tag--ink">Flagship</span>' if p.get('flagship') else ''}</div>
    <{heading}><a href="/products/{p['slug']}/">{e(p['short'])}</a></{heading}>
    <p>{e(p['tagline'])}</p>
    <div class="card-meta"><span class="price">{money(p['price'])}</span><span class="small muted">{p['pages']} pages &middot; {fmt.replace('Printable + fillable PDF','PDF')}</span></div>
  </div>
</article>"""


ORG_LD = {"@context": "https://schema.org", "@type": "Organization", "name": "Cruuz Management",
          "url": SITE, "logo": SITE + "/assets/img/logo-light.svg", "email": EMAIL,
          "slogan": "Simplify. Systemize. Scale.", "sameAs": [u for _, u, _ in SOCIAL]}

TOTAL_PAGES = sum(p["pages"] for p in PRODUCTS)
TOTAL_FIELDS = sum(p["fields"] for p in PRODUCTS)
TOTAL_XLSX = sum(1 for p in PRODUCTS if p["xlsx"])


# ---------------- Home ----------------
def home():
    cards = "".join(product_card(p) for p in PRODUCTS[:6])
    complete = next(b for b in BUNDLES if b["slug"] == "complete-collection")
    body = f"""
<section class="hero">
  <div class="wrap">
    <div>
      <span class="eyebrow">Vending business tools</span>
      <h1>Start smarter. Operate better.</h1>
      <p class="lead">Practical guides, calculators and trackers designed for vending machine owners. Plan your startup budget, win locations, and keep clean records of every restock, route, repair and cash collection.</p>
      <div class="btn-row">
        <a class="btn" href="/shop/">Explore the collection</a>
        <a class="btn btn--ghost" href="/free/">Get the free sampler</a>
      </div>
      <ul class="trust">
        <li>{ICON['check']} Instant download</li>
        <li>{ICON['check']} Printable and fillable PDFs</li>
        <li>{ICON['check']} Excel workbooks with dashboards</li>
      </ul>
    </div>
    <div class="hero-art"><img src="/assets/img/products/starter-operations-kit/mockup.webp" alt="Pages from the Vending Machine Business Starter and Operations Kit" width="1200" height="900" fetchpriority="high"></div>
  </div>
</section>

<section class="section section--white" aria-labelledby="stats-h">
  <div class="wrap">
    <h2 id="stats-h" class="sr-only">The collection at a glance</h2>
    <ul class="stats">
      <li><b data-count="9">9</b><span>focused products for vending operators</span></li>
      <li><b data-count="{TOTAL_PAGES}">{TOTAL_PAGES}</b><span>worksheet pages, printable and fillable</span></li>
      <li><b data-count="{TOTAL_FIELDS}">{TOTAL_FIELDS:,}</b><span>fillable form fields to type into</span></li>
      <li><b data-count="{TOTAL_XLSX}">{TOTAL_XLSX}</b><span>Excel workbooks with live dashboards</span></li>
    </ul>
  </div>
</section>

<section class="section" aria-labelledby="who-h">
  <div class="wrap">
    <div class="section-head"><span class="eyebrow">Who it's for</span><h2 id="who-h">Built for the two moments that matter most</h2></div>
    <div class="grid grid--2">
      <div class="feature"><div class="icon">{ICON['book']}</div><h3>You're starting out</h3><p>Estimate what it really costs to start, compare machines, find and pitch your first locations, and launch with a plan instead of guesswork.</p>
        <p class="mt16"><a href="/bundles/#launch-bundle">See the Launch Bundle</a></p></div>
      <div class="feature"><div class="icon">{ICON['grid']}</div><h3>You're already operating</h3><p>Organize restocking, routes, maintenance and cash collection, and see what each machine and product actually earns after every cost.</p>
        <p class="mt16"><a href="/bundles/#operations-bundle">See the Operations Bundle</a></p></div>
    </div>
  </div>
</section>

<section class="section section--white" aria-labelledby="shop-h">
  <div class="wrap">
    <div class="section-head"><span class="eyebrow">Shop</span><h2 id="shop-h">Pick the tool for the job</h2><p class="lead">Every product includes a printable PDF and a fillable PDF. Most also include an Excel workbook.</p></div>
    <div class="grid grid--3">{cards}</div>
    <p class="mt32"><a class="btn btn--ghost" href="/shop/">View all 9 products</a></p>
  </div>
</section>

<section class="section" aria-labelledby="how-h">
  <div class="wrap">
    <div class="section-head"><span class="eyebrow">How it works</span><h2 id="how-h">From checkout to organized in minutes</h2></div>
    <ol class="steps">
      <li><h3>Choose</h3><p>Pick a single tool or save with a bundle. Each page lists exactly what's inside.</p></li>
      <li><h3>Check out securely</h3><p>{"Pay by card through our payment partner, Polar or Whop." if WHOP else "Pay by card through Polar, our payment partner."} No account needed.</p></li>
      <li><h3>Download instantly</h3><p>Your files are ready right after payment, and the link is emailed to you too.</p></li>
      <li><h3>Print, type or calculate</h3><p>Print the PDF, fill it in on screen, or enter your numbers in Excel.</p></li>
    </ol>
  </div>
</section>

<section class="section section--white" aria-labelledby="formats-h">
  <div class="wrap">
    <div class="section-head"><span class="eyebrow">What you get</span><h2 id="formats-h">Three formats, one consistent system</h2></div>
    <div class="grid grid--3">
      <div class="feature"><div class="icon">{ICON['file']}</div><h3>Printable PDF</h3><p>US Letter pages with clear sections and generous writing space. Print once or reprint the pages you use most.</p></div>
      <div class="feature"><div class="icon">{ICON['pen']}</div><h3>Fillable PDF</h3><p>Type directly into aligned fields and tick real checkboxes in Adobe Acrobat Reader, then save your progress.</p></div>
      <div class="feature"><div class="icon">{ICON['grid']}</div><h3>Excel workbook</h3><p>White cells for your inputs, mint cells for formulas, and a dashboard with charts. Works in Excel and can be opened in Google Sheets.</p></div>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="cta">
      <div><h2>Get all nine products for {money(complete['price'])}</h2><p>The Complete Collection is worth {money(bundle_value(complete))} when bought separately.</p></div>
      <a class="btn btn--light" href="/bundles/#complete-collection">See the Complete Collection</a>
    </div>
  </div>
</section>
"""
    write("/", layout("/", "Cruuz Management | Vending Business Templates, Calculators and Trackers",
                      "Printable and fillable vending machine business templates: startup cost and profit calculators, location pitch kit, restock, route, maintenance and cash collection logs.",
                      body, jsonld=[ORG_LD, {"@context": "https://schema.org", "@type": "WebSite", "name": "Cruuz Management", "url": SITE}]))


# ---------------- Shop ----------------
def shop():
    cats = []
    for p in PRODUCTS:
        if p["category"] not in cats:
            cats.append(p["category"])
    buttons = '<button type="button" data-cat="all" aria-pressed="true">All</button>' + "".join(
        f'<button type="button" data-cat="{e(c)}" aria-pressed="false">{e(c)}</button>' for c in cats)
    cards = "".join(product_card(p, "h2") for p in PRODUCTS)
    body = f"""
<section class="page-head"><div class="wrap"><span class="eyebrow">Shop</span><h1>Vending business tools</h1>
<p class="lead">Nine focused products. Every one includes printable and fillable PDFs, and seven include an Excel workbook.</p></div></section>
<section class="section"><div class="wrap">
  <div class="filters" role="group" aria-label="Filter products by category">{buttons}</div>
  <p id="filter-status" class="sr-only" aria-live="polite"></p>
  <div class="grid grid--3">{cards}</div>
  <div class="cta mt64"><div><h2>Need more than one?</h2><p>Bundles save up to {max(round(100 - b['price'] * 100 / bundle_value(b)) for b in BUNDLES)}% compared with buying separately.</p></div>
  <a class="btn btn--light" href="/bundles/">Compare bundles</a></div>
</div></section>"""
    items = [{"@type": "ListItem", "position": i + 1, "url": f"{SITE}/products/{p['slug']}/", "name": p["name"]} for i, p in enumerate(PRODUCTS)]
    write("/shop/", layout("/shop/", "Shop vending business templates and calculators",
                           "Shop printable and fillable vending machine business templates, calculators and trackers. Instant download.",
                           body, current="/shop/", jsonld={"@context": "https://schema.org", "@type": "ItemList", "itemListElement": items}))


# ---------------- Product pages ----------------
def product(p):
    imgs = [f"/assets/img/products/{p['slug']}/page-{i}.webp" for i in range(4)]
    titles = PAGE_TITLES.get(p["slug"], [])
    alts = [f"Cover of the {p['name']}"] + [f"Sample page: {titles[n - 1] if titles else 'interior page'}" for n in p["preview_pages"]]
    thumbs = "".join(
        f'<li><button type="button" data-src="{src}" data-alt="{e(alt)}"{" aria-current=\"true\"" if i == 0 else ""} aria-label="Show {e(alt)}"><img src="{src}" alt="" width="850" height="1100" loading="lazy"></button></li>'
        for i, (src, alt) in enumerate(zip(imgs, alts)))
    fmt = ["Printable PDF (US Letter)", "Fillable PDF (AcroForm)"] + (["Excel workbook (.xlsx)"] if p["xlsx"] else [])
    includes = "".join(f"<li>{e(x)}</li>" for x in p["includes"])
    page_list = "".join(f"<li>{e(t)}</li>" for t in titles[1:]) if titles else ""
    in_bundles = [b for b in BUNDLES if p["slug"] in b["items"] and b["slug"] != "complete-collection"]
    bundle_links = ", ".join(f'<a href="/bundles/#{b["slug"]}">{e(b["name"])}</a>' for b in in_bundles)
    figs = "".join(f'<figure><img src="{src}" alt="{e(alt)}" width="850" height="1100" loading="lazy"><figcaption>{e(alt.replace("Sample page: ", ""))}</figcaption></figure>' for src, alt in zip(imgs, alts))
    related = [x for x in PRODUCTS if x["category"] == p["category"] and x["slug"] != p["slug"]][:3]
    if len(related) < 3:
        related += [x for x in PRODUCTS if x not in related and x["slug"] != p["slug"]][:3 - len(related)]
    body = f"""
<div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/shop/">Shop</a></li><li aria-current="page">{e(p['short'])}</li></ol></nav>
  <div class="pdp">
    <div>
      <div class="gallery-main"><img id="gallery-main" src="{imgs[0]}" alt="{e(alts[0])}" width="850" height="1100" fetchpriority="high"></div>
      <ul class="thumbs" aria-label="Product images">{thumbs}</ul>
    </div>
    <div class="buybox">
      <div class="badges"><span class="tag">{e(p['category'])}</span>{'<span class="tag tag--ink">Flagship</span>' if p.get('flagship') else ''}</div>
      <h1>{e(p['name'])}</h1>
      <p class="lead">{e(p['tagline'])}</p>
      <p class="price">{money(p['price'])} <span class="small muted fw400">USD, one-time</span></p>
      {buy_button(p['slug'], 'Buy now and download')}
      <p class="small muted mt12">{"Secure checkout. Instant download, no account needed." if WHOP else "Secure checkout by Polar. Instant download, no account needed."}</p>
      <dl class="specs">
        <dt>Pages</dt><dd>{p['pages']} pages in each PDF edition</dd>
        <dt>Fillable fields</dt><dd>{p['fields']:,}</dd>
        <dt>Formats</dt><dd>{', '.join(fmt)}</dd>
        {f"<dt>Workbook</dt><dd>{p['sheets']} sheets including a dashboard</dd>" if p['xlsx'] else ''}
        <dt>Best for</dt><dd>{e(p['best_for'])}</dd>
      </dl>
      {f'<p class="small">Also in the {bundle_links} and the <a href="/bundles/#complete-collection">Complete Collection</a>.</p>' if in_bundles else '<p class="small">Also in the <a href="/bundles/#complete-collection">Complete Collection</a>.</p>'}
    </div>
  </div>
</div>
<section class="section section--white" aria-labelledby="why-h"><div class="wrap">
  <div class="grid grid--2 ai-start">
    <div><span class="eyebrow">Why it helps</span><h2 id="why-h">The problem it solves</h2><p class="lead">{e(p['problem'])}</p></div>
    <div><h2 class="fs-15">What's inside</h2><ul class="checklist">{includes}</ul></div>
  </div>
</div></section>
<section class="section" aria-labelledby="pv-h"><div class="wrap">
  <div class="section-head"><span class="eyebrow">Real pages</span><h2 id="pv-h">Look inside</h2><p class="lead">These are actual pages from the fillable edition, not illustrations.</p></div>
  <div class="preview-grid">{figs}</div>
</div></section>
{f'''<section class="section section--white" aria-labelledby="pl-h"><div class="wrap"><div class="section-head"><h2 id="pl-h">Every page in this product</h2></div><ol class="page-list">{page_list}</ol></div></section>''' if page_list else ''}
<section class="section" aria-labelledby="comp-h"><div class="wrap">
  <div class="grid grid--2">
    <div><h2 id="comp-h" class="fs-15">Compatibility</h2>
      <ul class="checklist">
        <li>Fillable PDF: Adobe Acrobat Reader (free) on Windows or Mac is recommended. Browser and phone PDF viewers may not save form entries.</li>
        <li>Printable PDF: any printer, US Letter at actual size, or scale to fit A4.</li>
        {'<li>Workbook: Microsoft Excel. It can also be uploaded to Google Sheets; check charts after converting.</li>' if p['xlsx'] else ''}
        <li>Use one currency throughout. Amounts are not tied to any country.</li>
      </ul></div>
    <div class="note"><h2 class="fs-125">Good to know</h2><p>This is a planning and recordkeeping tool, not legal, tax, accounting or financial advice. Results depend on your own locations, prices and costs. Check local requirements before you buy equipment or sign agreements.</p>
      <p class="m0"><a href="/faq/">Read the FAQ</a> or <a href="/legal/refunds/">see our refund policy</a>.</p></div>
  </div>
</div></section>
<section class="section section--white" aria-labelledby="rel-h"><div class="wrap">
  <div class="section-head"><h2 id="rel-h">Pairs well with</h2></div>
  <div class="grid grid--3">{''.join(product_card(r) for r in related)}</div>
</div></section>"""
    ld = {"@context": "https://schema.org", "@type": "Product", "name": p["name"], "description": p["tagline"],
          "image": [SITE + f"/assets/img/products/{p['slug']}/mockup.webp"] + [SITE + i for i in imgs],
          "sku": "CRUUZ-" + p["num"], "brand": {"@type": "Brand", "name": "Cruuz Management"},
          "offers": {"@type": "Offer", "price": f"{p['price']:.2f}", "priceCurrency": "USD",
                     "availability": "https://schema.org/InStock", "url": f"{SITE}/products/{p['slug']}/"}}
    crumbs = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
        {"@type": "ListItem", "position": 2, "name": "Shop", "item": SITE + "/shop/"},
        {"@type": "ListItem", "position": 3, "name": p["short"], "item": f"{SITE}/products/{p['slug']}/"}]}
    write(f"/products/{p['slug']}/", layout(f"/products/{p['slug']}/", p["name"],
          f"{p['tagline']} {p['pages']}-page printable and fillable PDF" + (" with Excel workbook" if p["xlsx"] else "") + ". Instant download.",
          body, og_image=f"/assets/img/products/{p['slug']}/og.jpg", jsonld=[ld, crumbs], current="/shop/"))


# ---------------- Bundles ----------------
def bundles():
    blocks = ""
    for b in BUNDLES:
        val = bundle_value(b)
        items = "".join(f'<li><a href="/products/{s}/">{e(by_slug(s)["name"])}</a> <span class="small">({money(by_slug(s)["price"])})</span></li>' for s in b["items"])
        pages = sum(by_slug(s)["pages"] for s in b["items"])
        blocks += f"""<article id="{b['slug']}" class="bundle{' bundle--featured' if b.get('featured') else ''} mb24">
  <div>{'<span class="tag tag--ink">Best value</span>' if b.get('featured') else ''}
    <h2 class="mt8">{e(b['name'])}</h2><p class="muted">{e(b['tagline'])}</p>
    <p class="small"><b>{len(b['items'])} products</b> &middot; {pages} pages per PDF edition</p>
    <ul>{items}</ul></div>
  <div class="buy"><span class="price">{money(b['price'])}<s>{money(val)}</s></span>
    <span class="save">Save {money(val - b['price'])} ({round(100 - b['price'] * 100 / val)}%)</span>
    {buy_button(b['slug'], 'Buy bundle')}</div>
</article>"""
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">Bundles</span><h1>Save with a bundle</h1>
<p class="lead">Grouped around the jobs vending operators actually do. You get every file from each product in the bundle in one download.</p></div></section>
<section class="section"><div class="wrap">{blocks}
<p class="small muted">Already bought a product and want a bundle? <a href="/contact/">Contact us</a> and we'll help.</p></div></section>"""
    write("/bundles/", layout("/bundles/", "Vending business template bundles",
                              "Save on vending business template bundles: Launch Bundle, Operations Bundle, Profit and Cash Bundle, and the Complete Collection.",
                              body, og_image="/assets/img/products/starter-operations-kit/og.jpg", current="/bundles/"))


# ---------------- Free sampler ----------------
def free():
    btn = (f'<a class="btn" href="/buy/free-sampler" rel="nofollow">{ICON["download"]} Get the free sampler</a>' if has_checkout("free-sampler")
           else '<span class="btn" role="link" aria-disabled="true">Free sampler opening soon</span>')
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">Free resource</span><h1>Free vending business sampler</h1>
<p class="lead">Try real pages from the collection before you buy. Print them, fill them in, and see if the format works for you.</p></div></section>
<section class="section"><div class="wrap"><div class="grid grid--2 ai-center">
  <div><img src="/assets/img/products/startup-cost-calculator/mockup.webp" alt="Sample pages from the Startup Cost Calculator" width="1200" height="900" loading="lazy" class="r16"></div>
  <div><h2>What's in the sampler</h2>
  <ul class="checklist"><li>One-time startup cost worksheet</li><li>Location go or no-go decision sheet</li><li>Machine monthly profit snapshot</li><li>Par level planner for restocking</li></ul>
  {btn}
  <p class="small muted mt12">Checkout is $0. We ask for your email so we can send the download link. We'll only email you about your download unless you choose to hear more.</p></div>
</div></div></section>"""
    write("/free/", layout("/free/", "Free vending business sampler",
                           "Download free sample pages from the Cruuz Management vending business collection: startup costs, location decision, profit snapshot and par levels.",
                           body, current="/free/"))


# ---------------- About ----------------
def about():
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">About</span><h1>Practical tools for vending entrepreneurs</h1></div></section>
<section class="section"><div class="wrap prose">
<p class="lead">Cruuz Management makes professionally designed digital tools that help vending machine owners start, manage and grow their businesses.</p>
<h2>What we make</h2>
<p>Guides, calculators, trackers and fillable forms for the real work of vending: budgeting a startup, finding and pitching locations, restocking, planning routes, keeping machines running and accounting for every dollar collected.</p>
<h2>How we build them</h2>
<ul>
<li><b>Useful first.</b> Every page has a job. We lead with the problem a tool solves, not the page count.</li>
<li><b>Tested on the real files.</b> Every product is put through the same checks before it goes on sale. <a href="#testing">See how we test</a>.</li>
<li><b>Honest.</b> Our tools help you organize decisions and records. They don't promise income, and we don't publish made-up reviews or earnings.</li>
<li><b>Sourced.</b> Where a page relies on outside guidance, the source is listed in the product's source library so you can check it yourself.</li>
</ul>
<h2 id="testing">How we test</h2>
<p>We don't test a demo version. We test the exact files you download, by running them through realistic mock businesses before release.</p>
<ul class="stats stats--compact">
<li><b data-count="56">56</b><span>business scenarios run through the seven workbooks</span></li>
<li><b data-count="159409">159,409</b><span>sample entries typed into the workbooks</span></li>
<li><b data-count="34104">34,104</b><span>formula results re-checked by a second calculation engine, with an exact match</span></li>
<li><b data-count="8116">8,116</b><span>PDF form fields filled, saved and reopened without losing an entry</span></li>
</ul>
<p>The scenarios range from a brand-new, empty workbook and an all-zero month to three typical operators with a year of entries, a workbook filled to its full row capacity, a large multi-machine operator with amounts a thousand times higher, and a messy month with a third of the numbers missing. Across all of them, not one formula returned an error.</p>
<p>For the Profit Calculator, we also recalculated the headline figures (sales after refunds, product cost, operating profit and record count) directly from the raw entries in every scenario and confirmed the dashboard matched. We also render every page to check that fields and checkboxes line up with the design.</p>
<h2>Who we are</h2>
<p>Cruuz Management is an independent business based in Jamaica, serving English-speaking vending operators worldwide. We are not a vending machine manufacturer, retailer or operator, and we don't sell equipment or locations.</p>
<p>Questions or ideas for a tool you need? <a href="/contact/">Get in touch</a>.</p>
</div></section>"""
    write("/about/", layout("/about/", "About Cruuz Management",
                            "Cruuz Management makes practical, tested digital tools for vending machine entrepreneurs.", body, current="/about/", jsonld=ORG_LD))


FAQ = [
 ("How do I get my files?", "Right after payment you'll see a download page, and " + ("the payment company (Polar or Whop)" if WHOP else "Polar") + " emails you a receipt with a link to your downloads. Save the files to your computer so you always have a copy."),
 ("I lost my download. How do I get it again?", "Open the order portal linked on our Contact page and sign in with the email you used at checkout. You can download your files again at any time."),
 ("Do I need an account?", "No. You only need an email address at checkout so we can send your receipt and download link."),
 ("What software do I need?", "For the fillable PDF, use Adobe Acrobat Reader (free) on Windows or Mac. Browser and phone viewers may not save your entries. The printable PDF works with any printer. Workbooks are made for Microsoft Excel and can be uploaded to Google Sheets, where you should check charts after converting."),
 ("What's the difference between the printable and fillable PDFs?", "They have the same pages. The printable edition is for writing by hand. The fillable edition has text fields and checkboxes you can type into and save."),
 ("Do the PDFs calculate totals for me?", "No. The PDF worksheets are for entering and reviewing information. Calculations are in the Excel workbooks, where white cells are inputs and mint cells contain formulas."),
 ("What paper size are the PDFs?", "US Letter (8.5 by 11 inches). To print on A4, choose \"Fit\" or \"Scale to printable area\" in your print settings."),
 ("Can I use them outside the United States?", "Yes. The tools work in any currency. Some pages refer to US agencies such as the SBA or IRS as examples; always check the rules where you operate."),
 ("Will these tell me how much money I'll make?", "No. They help you plan and record your own numbers. Results depend on your locations, products, prices and costs, and we don't guarantee any income."),
 ("Can I share the files with my team or resell them?", "You can use them in your own vending business, including with your employees. You can't resell, share publicly or redistribute them. See the product licence for details."),
 ("What if a file doesn't work?", "Email us with your order details. We'll fix the problem or send a replacement, and if we can't, we'll refund you. See our refund policy."),
 ("Who handles payment?", "Polar (polar.sh) is our online reseller and merchant of record. It processes your payment securely, handles sales tax or VAT where it applies, and delivers your files." + (" If Polar is unavailable, checkout is run by Whop (whop.com) instead, which processes your payment, collects any sales tax or VAT due and delivers your files. Your receipt shows which one you paid." if WHOP else "") + " We never see your card details."),
 ("Can I upgrade from a single product to a bundle?", "Contact us with your order details and we'll help you upgrade."),
]


def faq():
    items = "".join(f'<details><summary>{e(q)}</summary><div class="answer"><p>{e(a)}</p></div></details>' for q, a in FAQ)
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in FAQ]}
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">FAQ</span><h1>Frequently asked questions</h1>
<p class="lead">Can't find your answer? <a href="/contact/">Contact us</a>.</p></div></section>
<section class="section"><div class="wrap faq mw820">{items}</div></section>"""
    write("/faq/", layout("/faq/", "FAQ", "Answers about downloads, file formats, software, printing, licensing, refunds and payment.", body, current="/faq/", jsonld=ld))


def contact():
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">Contact</span><h1>We're here to help</h1>
<p class="lead">For order help, file problems or product questions, email us and we'll reply within two business days.</p></div></section>
<section class="section"><div class="wrap"><div class="grid grid--2 ai-start">
  <div class="feature"><h2 class="fs-15">Email</h2>
    <p><a href="mailto:{EMAIL}" class="fs-125 fw700">{EMAIL}</a></p>
    <p>For an order, please include the email address you used at checkout and the product name. Never send card details by email.</p></div>
  <div class="feature"><h2 class="fs-15">Quick help</h2>
    <ul class="checklist m0">
      <li><a href="/faq/">How do I download my files?</a></li>
      <li><a href="/faq/">Which software opens the fillable PDF?</a></li>
      <li><a href="/legal/refunds/">Refund policy</a></li>
      <li>Lost your download? <a href="{PORTAL}" rel="noopener">Open your order portal</a> and sign in with your checkout email, or search your inbox for the Polar receipt.{' If your receipt came from Whop, <a href="https://whop.com/" rel="noopener">sign in at whop.com</a> with your checkout email to download again.' if WHOP else ''}</li>
    </ul></div>
</div>
  <div class="feature mt32"><h2 class="fs-15">Follow along</h2><p>Free vending tips, product demos and updates.</p>{social_links("social social--light")}</div>
</div></section>"""
    write("/contact/", layout("/contact/", "Contact", "Contact Cruuz Management for order help, file problems or product questions.", body, current="/contact/"))


def legal(slug, title, desc, inner):
    body = f"""<section class="page-head"><div class="wrap"><span class="eyebrow">Legal</span><h1>{e(title)}</h1><p class="muted m0">Last updated {UPDATED}</p></div></section>
<section class="section section--white"><div class="wrap prose">{inner}</div></section>"""
    write(f"/legal/{slug}/", layout(f"/legal/{slug}/", title, desc, body))


def legal_pages():
    legal("terms", "Terms of sale", "Terms that apply when you buy digital products from Cruuz Management.", f"""
<p>These terms apply when you buy a digital product from Cruuz Management ("we", "us") through cruuzmanagement.com.</p>
<h2>Who sells to you</h2>
<p>Our order process is conducted by our online reseller and merchant of record, Polar Software, Inc. (Polar). Polar processes payments, handles applicable sales tax or VAT, issues your receipt and delivers your files. Polar's own <a href="https://polar.sh/legal/checkout-buyer-terms" rel="noopener">buyer terms</a> and <a href="https://polar.sh/legal/privacy" rel="noopener">privacy policy</a> also apply to your purchase.</p>{WHOP_TERMS}
<h2>What you buy</h2>
<p>You buy a licence to download and use digital files, described on each product page. Prices are shown in US dollars. Taxes may be added at checkout depending on where you live. Nothing physical is shipped.</p>
<h2>Delivery</h2>
<p>Files are available to download immediately after payment, and a link is emailed to you. Please download and keep a copy. If you have trouble, <a href="/contact/">contact us</a>.</p>
<h2>Use of the products</h2>
<p>Your use is covered by our <a href="/legal/license/">product licence</a>. The products are planning and recordkeeping tools, not professional advice. Please read our <a href="/legal/disclaimer/">disclaimer</a>.</p>
<h2>Refunds</h2>
<p>See our <a href="/legal/refunds/">refund policy</a>. Nothing in these terms limits any rights you have under consumer law where you live.</p>
<h2>Liability</h2>
<p>To the extent the law allows, our total liability for any claim relating to a product is limited to the amount you paid for it, and we are not liable for indirect or consequential losses, including lost profits or business decisions made using the products.</p>
<h2>Changes</h2>
<p>We may update these terms. The version in effect when you buy applies to that purchase.</p>
<h2>Contact</h2>
<p>Cruuz Management, Jamaica. Email <a href="mailto:{EMAIL}">{EMAIL}</a>.</p>""")

    legal("refunds", "Refund policy", "Refund policy for Cruuz Management digital products.", f"""
<p>Because our products are digital files that are available immediately, we don't offer refunds simply for a change of mind once files have been downloaded. We do stand behind what we sell.</p>
<h2>When we'll refund or replace</h2>
<ul>
<li>A file is damaged, won't open in the supported software, or is missing from your download.</li>
<li>The product is materially different from its description on our website.</li>
<li>You were charged twice for the same order.</li>
</ul>
<p>Contact us within <b>14 days</b> of purchase. We'll first try to fix the problem or send a corrected file. If we can't, we'll refund you in full.</p>
<h2>How to ask</h2>
<p>Email <a href="mailto:{EMAIL}">{EMAIL}</a> with the email address used at checkout, the product name and a short description of the problem (a screenshot helps). Approved refunds are issued through {"the company that processed your payment (Polar or Whop)" if WHOP else "Polar"} to your original payment method. Your bank may take 5 to 10 business days to show it.</p>
<p>In rare cases, Polar may issue a refund directly to prevent a payment dispute or chargeback.</p>
<h2>Your legal rights</h2>
<p>This policy doesn't affect any rights you have under the consumer laws of your country.</p>""")

    legal("license", "Product licence", "What you can and can't do with Cruuz Management digital products.", """
<p>When you buy a Cruuz Management product, you get a non-exclusive, non-transferable licence to use it as described here. We keep the copyright.</p>
<h2>You can</h2>
<ul>
<li>Use the files for your own vending business, including at more than one location.</li>
<li>Print as many copies as you need for your business.</li>
<li>Let your employees or contractors use them for your business.</li>
<li>Edit your own copies, for example adding your business name or extra rows.</li>
<li>Show filled-in pages to your lender, accountant or host locations when doing business.</li>
</ul>
<h2>You can't</h2>
<ul>
<li>Resell, share, give away or upload the files (edited or not) for others to download.</li>
<li>Use them to create products or templates for sale.</li>
<li>Remove copyright notices from the files.</li>
<li>Claim the designs as your own work.</li>
</ul>
<p>If you'd like to use the products for a team, course or organization, <a href="/contact/">ask us</a> about a wider licence.</p>""")

    legal("privacy", "Privacy policy", "How Cruuz Management handles personal information.", f"""
<p>This policy explains what personal information we collect through cruuzmanagement.com and how we use it. We keep it to the minimum needed to sell and support our products.</p>
<h2>Information we receive</h2>
<ul>
<li><b>Purchases.</b> Checkout is run by Polar{", or by Whop if Polar is unavailable" if WHOP else ""}. {"Whichever runs your checkout" if WHOP else "Polar"} collects your name, email, billing country and payment details. We receive your name, email, country and order details so we can support your order. We never receive your full card details.</li>
<li><b>Free sampler.</b> If you claim the free sampler, {"the checkout provider" if WHOP else "Polar"} collects your email address so the download can be sent to you.</li>
<li><b>Emails you send us.</b> We keep your messages so we can reply and keep a record of support.</li>
<li><b>Website analytics.</b> We use Cloudflare Web Analytics, which counts page views without cookies and without tracking you across sites.</li>
</ul>
<h2>How we use it</h2>
<ul>
<li>To deliver your products, answer questions and handle refunds.</li>
<li>To keep business and tax records as required by law.</li>
<li>To send you practical vending business tips, and occasionally an offer, only if you tick the optional tips box at checkout or when getting the free sampler. The series is a few emails over about ten days, sent from {EMAIL}. Every email has a one-click unsubscribe link.</li>
</ul>
<p>We don't sell your personal information.</p>
<h2>Who we share it with</h2>
<p>Service providers that help us run the business: Polar (payments and delivery),{" Whop (backup payments and delivery)," if WHOP else ""} Cloudflare (website hosting, analytics and the small service that records orders and sends opted-in tips emails), Zoho (business email and accounting). Each processes data only to provide its service to us.</p>
<h2>How long we keep it</h2>
<p>Order records are kept for as long as tax and accounting rules require (usually up to 7 years). Support emails are kept for up to 3 years after our last contact with you.</p>
<h2>Your choices and rights</h2>
<p>You can ask to see, correct or delete the personal information we hold about you, or object to its use, by emailing <a href="mailto:{EMAIL}">{EMAIL}</a>. Depending on where you live, laws such as Jamaica's Data Protection Act, the GDPR or US state laws may give you additional rights. We'll respond within 30 days.</p>
<h2>Security</h2>
<p>Payments are handled by {"Polar or Whop" if WHOP else "Polar"} on secure, PCI-compliant infrastructure. Our site is served over HTTPS.</p>
<h2>Changes and contact</h2>
<p>We'll update this page if our practices change. Questions: <a href="mailto:{EMAIL}">{EMAIL}</a>.</p>""")

    legal("disclaimer", "Product disclaimer", "Important information about using Cruuz Management planning tools.", """
<p>Cruuz Management products are planning, organization and recordkeeping tools for vending machine businesses.</p>
<ul>
<li><b>Not professional advice.</b> They are not legal, tax, accounting, financial, investment, insurance or technical repair advice. Speak to a qualified professional about your situation.</li>
<li><b>No guaranteed results.</b> Any figures, examples or calculations are for illustration or depend on the numbers you enter. We don't promise any level of sales, profit or return.</li>
<li><b>Check local rules.</b> Licences, permits, taxes, food safety, health and electrical requirements vary by country, state and city. References to US agencies are examples, not rules that apply everywhere.</li>
<li><b>Get current quotes.</b> Equipment, product and service costs change. Use real quotes from suppliers when you plan.</li>
<li><b>Check your entries.</b> Spreadsheet results are only as accurate as the inputs. Review formulas and totals before relying on them.</li>
</ul>""")


def not_found():
    body = """<section class="section"><div class="wrap center narrow-center">
<span class="eyebrow">Error 404</span><h1>We couldn't find that page</h1>
<p class="lead center">The page may have moved. Try the shop or head back home.</p>
<div class="btn-row jc-center"><a class="btn" href="/shop/">Browse the shop</a><a class="btn btn--ghost" href="/">Home</a></div></div></section>"""
    content = layout("/404.html", "Page not found", "Page not found.", body, noindex=True)
    with open(os.path.join(ROOT, "404.html"), "w") as f:
        f.write(content)


def seo_files():
    today = datetime.date(2026, 12, 11).isoformat()
    urls = "".join(f"<url><loc>{SITE}{p}</loc><lastmod>{today}</lastmod></url>" for p in PAGES)
    open(os.path.join(ROOT, "sitemap.xml"), "w").write(
        f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n')
    open(os.path.join(ROOT, "robots.txt"), "w").write(f"User-agent: *\nAllow: /\nDisallow: /tools/\n\nSitemap: {SITE}/sitemap.xml\n")


PAGE_TITLES = {}
_pt = os.path.join(ROOT, "tools", "page_titles.json")
if os.path.exists(_pt):
    PAGE_TITLES = json.load(open(_pt))

if __name__ == "__main__":
    home(); shop()
    for p in PRODUCTS:
        product(p)
    bundles(); free(); about(); faq(); contact(); legal_pages(); not_found(); seo_files()
    print(f"built {len(PAGES)} pages")
