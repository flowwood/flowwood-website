# Flowwood website

Production implementation of the Flowwood shop, served by GitHub Pages at
https://flowwood.github.io/flowwood-website/ (built and deployed by `.github/workflows/pages.yml` on every
push to `main`). The same push also deploys the dev environment on Cloudflare Pages at
https://flowwood-website.pages.dev (`.github/workflows/cloudflare.yml`, project `flowwood-website`), which runs
`functions/` and honours `_headers`. Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` live in the repo;
locally the same values sit in the gitignored `.cloudflare.env`.

## Principles (in priority order)

1. **Speed is mandatory.** First paint needs no JS and no data fetch. Every change is judged by what it
   costs on the critical path.
2. **YAGNI.** Build only what a page uses today. Before adding a module, block, helper or token, look
   for an existing one and extend it. Keep together what belongs together. No one-function files.
3. **Lean.** Plain HTML, CSS, JavaScript and Web Components. No runtime dependencies, no framework,
   no bundler. `npm` has zero dependencies. Node is used only at build time.
4. **No comments.** Names and small functions carry the meaning. When code seems to need a comment,
   decompose it first: extract a named function or constant, rename, or split the step. Never record
   history in code (what it was, what changed, what was fixed or removed, what an earlier version did). Git
   holds the history, and this file holds the architecture. `npm run check` fails on comments in
   `src/` and `build/`. The build's HTML markers (`<!--fonts-->`, `<!--head-->`) are placeholders,
   not comments.

## How it works

```
Odoo products + content/*.json ──► build/build.mjs ──► dist/{locale}/{slug}/index.html   (prerendered, CSS inlined)
Odoo product change ──► automation rule webhook ──► /api/odoo/webhook ──► workflow_dispatch (rebuild)
                   (GitHub Actions: `npm run check` with BASE_PATH, then deploy `dist/` to Pages)
browser:  HTML paints → app.js upgrades <fw-*> elements on demand → router takes over navigation
          stock: GET /api/stock (live from Odoo)      checkout: POST /api/order (sale order in Odoo, Mollie)
```

* **Prerender at build time.** Page templates turn the JSON into finished HTML for every
  locale × page. Web components only *enhance* that HTML with behaviour; they never render the first
  view, except for the cart grid, the checkout order summary, the order status and the custom-size dialog, whose content depends on client state, and stock, which is never baked.
* **Odoo is the back office and the only database.** Products, stock, orders, customers and invoices live in Odoo; the
  site has no database of its own (Odoo Online, Custom
  plan: the JSON-2 API and custom fields need it; locally Odoo 20 Community from `docker-compose.odoo.yml`). No custom
  Python in Odoo: only configuration records (custom `x_fw_*` fields, a "Website" tab on the product form, automation
  rules), all written by `build/odoo-seed.mjs`. `src/js/odoo.js` holds the JSON-2 client and every Odoo name the site
  relies on (`FIELDS`, `ORDER_FIELDS`, `ATTRIBUTES`, `CODES`). Credentials: `ODOO_URL`, `ODOO_DB`, `ODOO_API_KEY` (`.cloudflare.env` for
  the build, `.dev.vars` for Functions, repo and Pages secrets in production).
* **Products.** `build/products.mjs` reads every product template with `x_fw_online` (shop order = `sequence`, id =
  internal reference `default_code`), maps it to the shape `model.json` describes and validates it, so a bad edit in Odoo
  fails the build instead of the page. Finishes are the "Afwerking" attribute (stable id = `x_fw_code` on the value, swatch
  = its colour), heights the "Hoogte" attribute (surcharge = price extra, must be index × step), related products the
  optional products, home hero / "new in the collection" the `x_fw_home_hero`/`x_fw_home_new` flags, `stocked` the
  template's `is_storable`. Images are downloaded
  into `.cache/products/` and shipped under `/media/products/`. Without Odoo credentials the build fails.
* **Rebuild.** Odoo automation rules post product changes to `functions/api/odoo/webhook.js` (`?token=ODOO_WEBHOOK_TOKEN`),
  which answers 202 and starts `pages.yml` and `cloudflare.yml` through the GitHub App (`functions/_lib/github.js`). Stock
  changes rebuild nothing.
* **Stock.** Odoo holds it and pages fetch it; the Odoo key never reaches the browser. `/api/stock` (`functions/api/stock.js`)
  answers `{ stock: { <product>: n } }`: Odoo's free quantity (on hand minus reserved) of every online storable template,
  summed over its variants, cached 15 s at the edge. The build bakes only `stocked: true` (from `is_storable`); without it
  a product is made to order. In the browser `stock` in `src/js/store.js` fetches once per 30 s and fires `stock:change`;
  `stock.of(product)` is `undefined` while loading, `null` for made to order (or when the call failed: the checkout still
  guards), else the number. Stocked "add" buttons render disabled until it arrives; `<fw-cart-control data-stocked>` caps
  the cart per product, and `<fw-product-card>` shows "n in stock" only when 3 or fewer are left (`LOW_STOCK`). A sold-out product cannot be added; in the cart its tile
  is greyed with a "sold out" banner and a remove action, and it leaves the subtotal. At checkout it is greyed in the
  summary and left out of the total; paying while it is in the cart, or a 409 from `/api/order`, shows a notice under the
  pay button that removes the sold-out lines in one go.
* **Orders.** `<fw-checkout>` posts the cart keys and form values to `/api/order` (`functions/api/order/[[path]].js`),
  which is the authority: it re-prices every line from `dist/data/catalog.json` (the browser catalog, written by the build
  and bundled into the Function) and validates the details against `site.limits` and the delivery countries. It then
  creates the customer and a sale order in Odoo (`functions/_lib/odoo-order.js`; `client_order_ref` = order id, the order
  as JSON in `x_fw_order`, `x_fw_status` = `pending`) and confirms it: Odoo reserves the stock (delivery type reserves at
  confirmation; concurrent orders serialise on the stock rows). Any stocked, not custom-sized line that Odoo could not
  reserve in full cancels the order and answers 409 with what is left. Otherwise it creates a Mollie payment
  (`x_fw_payment`) and the browser goes to Mollie's checkout. Mollie returns the visitor to the `order` page (`<fw-order>`
  polls `/api/order/<id>`, clears the paid lines from the cart) and calls `/api/order/webhook`; both read the payment from
  Mollie and set `x_fw_status` to paid, or cancel the sale order (releasing the stock; cancelled orders stay in Odoo). The
  Mollie webhook (on localhost the status poll) then fulfils a paid order: emails the shop once (`x_fw_notified`, sent by Odoo)
  and invoices it once (`x_fw_done`): posted invoice, payment in the Mollie journal, and Odoo emails the
  invoice to the customer (one email: Odoo's invoice template, restyled by `odoo-documents.mjs`; the invoice gets the short
  order number as reference and shows prices incl. VAT). Every Odoo step checks Odoo first, so a retry never duplicates; on failure the webhook answers
  500 and Mollie retries. `POST /api/order/nightly` with `Authorization: Bearer <ODOO_NIGHTLY_TOKEN>`
  (`.github/workflows/odoo-sync.yml`, secret `ODOO_NIGHTLY_TOKEN`) rechecks pending orders older than a day and retries
  paid ones not yet notified or invoiced, at most `NIGHTLY_MAX_ORDERS` per run.
* **Business orders.** The toggle at the top of the checkout shows prices excluding VAT, the VAT and the total.
  `src/js/vat.js` holds the rules for browser and Functions: number check (BE, NL, LU), `withoutVat()` and
  `isIntraCommunity()`. Product prices stay VAT-inclusive; the net amount is always the rounded net of the whole total, which
  is what Odoo computes too. A VAT number of another EU country that VIES confirms, delivered outside Belgium, pays 0%; every
  other business order pays 21%. `/api/vat` (`functions/api/vat.js`, `functions/_lib/vies.js`) asks VIES for the company and
  its address; "busy" is `unavailable`, never `invalid`, and neither blocks an order. The browser sends `vatExempt` only when
  it showed 0%; `/api/order` asks VIES again and answers 409 `vat` when it cannot confirm, so nobody pays a total they did not
  see. In Odoo the order gets a company partner (found by VAT number and name) with the person as contact, the company's default sale tax
  or the intra-Community goods tax, its fiscal position and `tax_excluded` documents. Odoo adds Peppol to the invoice
  email itself once the company is registered there.
* **Abuse.** `functions/_lib/guard.js`: same-origin check and Turnstile on the contact form; per-IP limits are a Cloudflare
  WAF rule on the zone (see TODO.md), not code.
* **Routing.** Every URL is a real file: `/{locale}/{slug}/`, with slugs localised in
  `content/site.json` (`/nl/winkel/`, `/en/shop/`). `src/js/router.js` makes it feel like a SPA: it
  intercepts same-origin links, prefetches on hover, focus or touch, swaps `<body>` in place
  (inside a View Transition when the browser supports one), updates `<head>`, and calls
  `pushState`. Any failure falls back to a normal navigation.
* **Base path.** The site can live in a subfolder (GitHub Pages serves it under `/flowwood-website/`).
  The build reads `BASE_PATH` and `SITE_ORIGIN` from the environment (the workflow takes both from the
  Pages settings; empty locally). Files in `dist/` stay at the root; every public URL gets the base:
  `i18n.url()`, hashed asset URLs, import-map keys, the root redirect and the service-worker list. Browser
  code never writes a root-absolute path: it resolves against its own module
  (`new URL('../data/catalog.js', import.meta.url)`) or imports relatively.
* **Languages.** Locale is the first path segment. Every page links its counterparts with
  `hreflang`. The language switch is plain links to the same route in the other locale. `/` redirects
  to the locale of the last page the visitor saw (localStorage `fw:locale`, set on every page, so both
  the language switch and a typed `/en/…` count), and to the default `nl` on a first visit.
* **Speed, McMaster style.** Inline per-page critical CSS (blocks in `LAZY_CSS_BLOCKS`, like the closed custom-size
  dialog, ship as a hashed stylesheet linked in `<body>` right before the block), self-hosted variable fonts (preloaded,
  `wght` axis trimmed to the weights the CSS uses, with metric-matched local fallback faces),
  LCP image preload with `fetchpriority=high`, explicit `width`/`height` on every image, `loading=lazy`
  below the fold, native ES modules with content-hashed names and an inline import map (only modules the
  browser runs), data modules (`/data/catalog.js`, `/data/site.<locale>.js`) prefetched at idle, a service
  worker (registered as `sw.js?locale=<locale>`, plus `&save-data` under Save-Data) that precaches the hashed JS,
  CSS, data and fonts (one unversioned cache-first cache, so a deploy fetches only what changed and prunes the rest;
  media is cached on first use; `/api/` bypasses it) and, unless Save-Data, the visitor's locale's home, shop, cart,
  checkout and 404 (offline fallback); every other page is cached on visit. Pages live in a cache named after the
  hashed asset set and are served stale-while-revalidate (revalidated with `cache: 'no-cache'`, stored without query
  string): a deploy that changes any hashed asset drops it, because a stale page would reference pruned assets.
  The router prefetches on hover, focus or touch, modulepreloads the next page's modules, keeps the last 10
  prefetched pages, and on touch screens (not on Save-Data or 2G) prefetches the visible menu-bar links at idle.
  Immutable cache headers (`_headers`, honoured by Cloudflare Pages; GitHub Pages ignores it).

## Layout

```
model.json         THE product model (JSON Schema): the shape build/products.mjs maps every Odoo product to and validates
docker-compose.odoo.yml  local Odoo 20 + Postgres on http://localhost:8069
content/
  site.json        locales, routes (localised slugs), UI strings, page copy, the FAQ (`faq`: contact page + FAQPage
                   structured data, numbers filled from catalog.json) and the projects (`projects`: id = stable key, `slug` per
                   locale, story in three steps, images[0] is the cover; one page per project under /{locale}/projecten|projects/{slug}/)
  catalog.json     custom-size pricing, delivery, collections (products are referenced by id)
  media/           site images, referenced by URI (/media/…) from site.json
  schema/          JSON Schemas for site.json and catalog.json: editor hints ($schema in each JSON) and enforced by the
                   build (src/js/schema.js)
src/
  css/base.css     THE base: tokens (+ per-view layout tokens), reset, typography and the shared primitives:
                     .button (--primary --outline --paper --small --icon)  .link  .eyebrow  .figure (prices)
                     .product-name  .marker (accent underline for aria-pressed/aria-current)  .media (image frame)
                     .swatch  .stepper  .popover + .popover-trigger  .hit (44px touch area on coarse pointers)
                     .rail (sideways scroller, hidden scrollbar)  .signature + __mark (founder signature)  .visually-hidden
  js/              shared modules. Isomorphic ones (build + browser) have no DOM/Node APIs.
    bem.js         isomorphic: attribute helper for class/id/data-component (see Naming)
    i18n.js        isomorphic: t(), html() (escaped copy with markup filled into its placeholders), money(), url() for a locale
    fragments.js   isomorphic: markup shared by several blocks (breadcrumb, signature, contact links, footer-link href)
    catalog.js     isomorphic: pricing, cart line keys, option labels
    vat.js         isomorphic: VAT rate, VAT number check, net amounts, intra-Community rule
    schema.js      isomorphic: JSON Schema validator (the subset content/schema uses), run by the build
    odoo.js        isomorphic: Odoo JSON-2 client and the Odoo names the site relies on (build and functions)
    store.js       browser: cart (localStorage, cross-tab), saved checkout details (opt-in) + in-memory product configuration
    router.js      browser: link interception, prefetch, body swap, history, view transitions
    app.js         browser entry: component autoloader, router start, SW registration
    element.js     browser: FwElement base class for all components
  components/<block>/
    <block>.template.js   render(data, ctx) → HTML string (isomorphic)
    <block>.css           block-specific CSS only (optional)
    <block>.js            custom element <fw-block> (optional, only if it has behaviour)
  components/field/   shared form field (label, hint, input/select/textarea, error) and the required-field note, nested
                      in contact and checkout; FwElement.validates() wires its aria-invalid/aria-describedby
  components/address/ <fw-address>: one checkout address (shipping, billing) with Photon suggestions and the Nominatim check
  pages/<page>.js  composes blocks for a page: { route, render(ctx), meta?, current?, lcp?, customSize?, blocks?, items? }
                   (items({ catalog, site }) → one page per item id under the route: products, projects)
  layout.js        the HTML document shell
  sw.js            service-worker source (build injects version, page list and hashed asset list)
  fonts/           self-hosted woff2 (variable)
build/
  build.mjs        prerender, hash, import map, inline CSS, SW, _headers, root redirect, sitemap.xml, robots.txt, llms.txt
                   (`SITE_INDEX=false`, set for the Cloudflare dev copy: robots.txt disallows all, _headers adds X-Robots-Tag noindex)
  products.mjs     reads products from Odoo, maps them to model.json and validates them (`make validate-products`)
  odoo-seed.mjs    Odoo configuration as code, safe to rerun: custom fields and views, delivery product, Mollie journal,
                   website order fields on sale.order, automation rule webhooks (ODOO_WEBHOOK_URL), and the sale tax
                   "21% incl. website": a price-included copy of the company's default 21% sale tax, the only sale tax on the
                   delivery product and every imported product (shop prices include VAT, the company default excludes it).
                   `--terms` also prints the shop's terms on every invoice of the company. `--env <file>` picks the
                   credentials (default `.dev.vars`; the real Odoo is in the gitignored `.odoo.env`).
                   `--import <dir>` also loads products from a content folder of the old git layout (one-time migration:
                   `git archive 35f2acc content`), with `--stock <file.json>` (`{ "<product>": n }`) their stock.
                   It also applies the customer documents from `odoo-documents.mjs` and sets the languages' dates to day first
  odoo-documents.mjs  the customer's invoice email and invoice PDF in the site's design: an email layout (`flowwood.mail_layout`)
                   and the invoice email template's subject, sender, reply-to and body; a document layout for every PDF
                   (`flowwood.external_layout`, fonts from Google Fonts) and a "Paid" status on the invoice. Colours and fonts
                   come from `base.css`, copy from `site.json → ui.invoiceEmail`, one set per language, picked by the
                   customer's language in Odoo
  check.mjs        validates dist/: ids, data-component, BEM, hreflang, budgets
  shared.mjs       what build.mjs and check.mjs share: ROOT, DIST, BASE, walk(), the inline-code pattern and cspHash()
  serve.mjs        dev server on 127.0.0.1 with rebuild-on-change; forwards /api/* to functions.mjs
  functions.mjs    local Pages Functions runtime for `npm run dev` (127.0.0.1:8788, restarted by `node --watch`): routes
                   `functions/` like Cloudflare, env from `.dev.vars` (Odoo is the local Docker Odoo);
                   `SHOP_EMAIL` overrides the shop's address for order and contact emails (testing)
  dom-audit.js     browser-side audit of the live DOM (paste into Playwright evaluate)
functions/
  api/vat.js       POST { vat }: company name and address from VIES (see Business orders). No env.
  api/stock.js     GET: live stock from Odoo (see Stock). Env: ODOO_*.
  api/odoo/webhook.js  Odoo automation rules post here (see Rebuild). Env: ODOO_WEBHOOK_TOKEN,
                   GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY (PKCS#8), GITHUB_REPO; without the GitHub App it only logs.
  api/order/[[path]].js  orders (Cloudflare Pages only, see Orders): POST /api/order, GET /api/order/<id>, POST
                   /api/order/webhook (Mollie), POST /api/order/nightly. Env: ODOO_*, MOLLIE_API_KEY, SHOP_EMAIL (optional),
                   ODOO_NIGHTLY_TOKEN (nightly).
  api/contact.js   Cloudflare Pages Function (not run by GitHub Pages): the contact form posts here; it saves a lead in
                   Odoo CRM, lets Odoo email site.contact.email and 303-redirects back to #contact__status--sent, --failed,
                   --unverified or --invalid (shown with :target,
                   so the form works without JS; <fw-contact> posts with fetch instead and keeps the text on failure). Env: ODOO_*, TURNSTILE_SECRET_KEY, SHOP_EMAIL (optional).
```

## Naming: BEM everywhere

* **Blocks** = component folders = custom-element suffix: `components/product-card/` → `<fw-product-card>`.
  Kebab-case, lowercase.
* **Classes:** `block`, `block__element`, `block--modifier`, `block__element--modifier`. Styling only
  through classes, never ids or tags inside components.
* **Every element** in `<body>` has an `id` and a `data-component` attribute:
  * `data-component="<block>"`: the block that owns the element (nested blocks use their own name).
  * `id` = `block`, `block__element`, with `--instance` appended when the block repeats:
    `product-card--home-monolith`, `product-card__title--home-monolith`,
    `product-card__swatch--home-monolith-smoked-oak`. Ids must be unique per page.
  * Always generate these with `bem()` from `src/js/bem.js`, never by hand:
    ```js
    const b = bem('product-card', `home-${p.id}`);
    `<article ${b()}><h3 ${b('title')}>…</h3><button ${b('swatch', { key: f.id, mods: { active } })}>`
    ```
* JSON keys: camelCase. Ids in JSON (product, finish, collection, route): kebab-case.

## Responsive: desktop, tablet, mobile

Every block is designed and verified at three viewports. A change is not done until all three hold.

| view    | range         | verify at    | intent |
|---------|---------------|--------------|--------|
| desktop | ≥ 1200px      | 1440 × 900   | the reference design |
| tablet  | 768 – 1199px  | 834 × 1112   | same structure, narrower sidebar (`--sidebar-w`), 2-column grids |
| mobile  | ≤ 767px       | 390 × 844    | single column, no sidebar column, content stacked, thumb-reachable controls |

* Breakpoints are written as `@media (max-width: 1199px)` (tablet and down) and
  `@media (max-width: 767px)` (mobile), after the block's desktop rules. Custom properties can't be
  used in media queries, so these two numbers are the contract.
* Prefer fluid `clamp()` and intrinsic grids (`auto-fit`, `minmax`) over extra breakpoints. Use a
  container query only when a block's own width is what matters (cart grid, cart banner).
* Layout tokens (`--sidebar-w`, `--gutter`, `--gutter-bar`) are redefined per view in `base.css`.
  Blocks pick them up and never re-declare their own.
* Touch: on `(pointer: coarse)` every control has a ≥ 44 × 44px hit area: add the `.hit` primitive
  (or size it up in a coarse rule) rather than hand-rolling a pseudo-element. Nothing is reachable only by hover: hover effects are an extra,
  and the same information or action is always available without hover.
* No horizontal page scroll at any width ≥ 320px. Rails that scroll sideways (nav, shop filter) use the `.rail`
  primitive (`overflow-x: auto`, hidden scrollbar).
* The `responsive-auditor` agent checks all three views with screenshots and the overflow probe.

## Content (JSON)

* Translatable values are `{ "en": "…", "nl": "…" }`. The build fails if a locale is missing.
* **Products follow `model.json`.** It is the contract between Odoo and the templates: every product-specific fact on a
  product page, card, cart line and shop entry comes from a model field (or is derived from one, like dimensions from
  `sizing`). Only shop-wide policy (delivery, returns, custom-size ranges) lives in `catalog.json`. A new product-specific
  fact means a new optional field in `model.json`, a field in Odoo (`FIELDS` in `src/js/odoo.js`, created by
  `build/odoo-seed.mjs`), the mapping in `build/products.mjs`, then the template reads it.
* Product images come from Odoo (main photo = the product image, plus `x_fw_alt_image`/`x_fw_hero_image`, each with a
  focal point `x_fw_*_position` like "50% 60%"). The build resolves them to `{ src, width, height, position }` (size read
  from the file: WebP, JPEG, PNG; a main photo above 1600px is fetched at 1024px, another photo above 1600px fails the build).
* Project photos are committed as `content/media/project-<id>-<n>.webp`: at most 1440px, upright (apply the camera's
  EXIF rotation before encoding) and under the 60 KB gzip image budget, each with an 800px-wide variant
  `project-<id>-<n>-800w.webp` (`cwebp -q 75 -m 6 -sharp_yuv -resize 800 0`). The build finds any `<file>-<width>w.<ext>`
  next to a media image and emits `srcset` (and `imagesrcset` on the LCP preload); the template passes `sizes`.
  Byte-identical media files ship once.
* Other images (`site.json`): `{ "src": "/media/<file>", "position": "50% 60%" }`; the build reads `width`/`height`
  from the file and content-hashes it. An absolute `https` URI is used as is and needs `width`/`height` in the JSON.
* `content/site.json` and `content/catalog.json` stay in canonical form (`JSON.stringify(…, null, 2)` + newline);
  `npm run check` fails otherwise, so a CMS save only diffs what changed.
* Prices are numbers in EUR. Formatting happens in `i18n.money()`.
* UI strings live in `site.json → ui`, grouped per block. Use `{name}` placeholders.

## Writing a component

1. Check `src/css/base.css`, `src/js/*` and the existing blocks for what you need. Reuse or extend first.
2. Template first: semantic HTML that works without JS. Use `bem()` for every element.
3. CSS only for what is specific to the block; tokens from `base.css` (`var(--…)`), no raw colours.
4. Behaviour (if any) in `<fw-block>` extending `FwElement`: event delegation on the host,
   `this.signal` for listeners (auto-cleaned on disconnect), no global state outside `store.js`.
5. Strings via `ctx.t()` (build) or `i18n` from the page data (browser). Never hard-code copy.
6. Design and check desktop, tablet and mobile (see Responsive).
7. `npm run check` must pass, and the live DOM must pass `build/dom-audit.js`.

## Commands

* `npm run build`: build to `dist/` (`BASE_PATH=/flowwood-website npm run build` to build for the Pages subfolder)
* `npm run dev`: build, serve on http://localhost:8080 and rebuild on change, with the Functions running locally
  (see `build/functions.mjs`). For a full order roundtrip put a Mollie test key in `.dev.vars` (`MOLLIE_API_KEY=test_…`):
  checkout goes to Mollie's test checkout, where you pick the outcome, and back to the order page, which reads the
  status from Mollie (Mollie cannot reach a localhost webhook, so the Function leaves it out there).
* Local Odoo: `docker compose -f docker-compose.odoo.yml up -d`, then http://localhost:8069 (admin/admin, database
  `flowwood`); it needs the languages nl_NL and en_US (`ODOO_LANG`) active and a default sale tax of 21%.
  `node build/odoo-seed.mjs` (re)applies the configuration; with `ODOO_WEBHOOK_URL` in `.dev.vars` pointing to
  `http://host.docker.internal:8788/api/odoo/webhook?token=…`, product changes in Odoo reach the local webhook while
  `npm run dev` runs. Stock and orders always go to the local Odoo.
* `npm run check`: build and validate the output
* `make validate-products`: check every Odoo product against `model.json` (all problems at once, no build)
* `make check`: `make validate-products`, then `npm run check`

## Agents

`.claude/agents/` holds the quality team: `reuse-antagonist` (challenges duplication and YAGNI),
`component-builder` (builds blocks the house way), `product-steward` (adds products and migrates
`model.json` across every product file), `performance-auditor`, `responsive-auditor`
(desktop/tablet/mobile), `conformance-validator`.
Run the antagonist before adding anything new, and the validator before calling work done.
