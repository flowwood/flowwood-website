# TODO

## Orders

`functions/api/order/[[path]].js` takes orders (see CLAUDE.md → Orders). Tested against the local Odoo with a stubbed Mollie
(paid, expired, oversold); not yet against Mollie itself.

- [ ] Move production to Cloudflare Pages on `flowwood.be` first: GitHub Pages does not run `functions/`, so it can
      never take an order (checkout there shows the "couldn't place your order" message with phone and email).
- [ ] Mollie account (live + test API keys, Bancontact, cards, iDEAL enabled; payouts and company verification done).
      Pages secret `MOLLIE_API_KEY`: the `test_…` key on preview, the `live_…` key on production.
- [ ] Let Odoo send from `flowwood.be` (outgoing domain, SPF/DKIM) instead of its own `odoo.com` address; mind the daily email limit.
- [ ] Test end to end on a preview deploy with the Mollie test key: paid, failed, canceled, expired, sold out mid-checkout,
      both emails.
- [ ] The customer now gets only Odoo's invoice email without the terms: the seed prints them only with
      `--terms`, and then on every invoice of the company. Check how the terms and the withdrawal form reach the customer
      (durable medium).
- [ ] Refunds: credit note in Odoo and refund in Mollie are separate; the return brings stock back in Odoo.
- [ ] Every started checkout holds its stock (a confirmed sale order) until Mollie reports the payment paid, failed,
      canceled or expired; bank transfer can take days. Limit the payment methods, or shorten the hold, if that blocks sales.
- [ ] Turnstile on checkout if bots start holding stock; today the order POST has only the Origin check and the WAF rule.
- [ ] Mollie webhook and the nightly run can fulfil the same order at once (Odoo has no compare-and-set over the API);
      every step checks Odoo first, so a clash is unlikely but could create a second invoice. Watch the first weeks.

## Business orders

- [ ] Fill in Flowwood's own VAT number and address on the company in Odoo: invoices must show them.
- [ ] Register Flowwood on Peppol in Odoo (Accounting → Settings): e-invoices between Belgian companies are mandatory since
      January 2026. Until then Odoo only emails the PDF.
- [ ] Have the accountant confirm the 0% rule for NL and LU (our own team delivers and places: keep proof of transport) and
      file the intra-Community listing.
- [ ] Keep Odoo's tax rounding on "globally" (the Belgian default): per line, a 0% order with several lines can miss its
      total by a cent and be refused.
- [ ] Have the business lines in the terms reviewed.

## Odoo go-live

- [ ] Odoo Online on the Custom plan (JSON-2 API and custom fields); Belgian company, nl_NL + en_US active, default
      sale tax 21% (it may stay price-excluded: the seed makes its own price-included copy for the shop), a company
      email address (Odoo sends the invoices from it; mind the daily email limit of the plan).
- [ ] API key of an existing user (no extra seat). Repo secrets ODOO_URL, ODOO_DB, ODOO_API_KEY, ORDER_NIGHTLY_URL
      (`https://<site>/api/order/nightly?token=<ODOO_WEBHOOK_TOKEN>`); Pages
      secrets ODOO_URL, ODOO_DB, ODOO_API_KEY, ODOO_WEBHOOK_TOKEN, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_REPO (the App
      needs Actions: write).
- [ ] `node build/odoo-seed.mjs --env .odoo.env --import <dir>/content --stock <stock.json>` after
      `git archive 35f2acc content | tar -x -C <dir>` (products from the last git layout); `stock.json` is `{ "<product>": n }`,
      exported once from the old D1 table (`SELECT product, quantity FROM stock`). Then check the stock in Odoo.
- [ ] Remove the D1 database `flowwood` and its `DB` binding from the Pages project once production runs on this branch,
      and drop the D1 permission from the deploy token.
- [ ] Test on a preview deploy: product edit → rebuild; stock change in Odoo → shown on the next page load; paid Mollie
      test order → confirmed sale order, paid invoice, invoice email.

## Stock

- [ ] Every product event from Odoo triggers a rebuild (a bulk edit sends dozens); `cancel-in-progress` keeps one build,
      but each event still asks GitHub for a token.
- [ ] `/api/stock` asks Odoo on every page view outside the 15-second edge cache (the cache only works on the custom
      domain, not `*.pages.dev`). Fine for a small shop; watch Odoo's response time.
- [ ] Carts above stock: a visitor who already holds more than is left keeps the excess (only "+" is disabled).
      Clamp or flag those lines in the cart and at checkout.
- [ ] Carts holding a product or finish that no longer exists (taken offline in Odoo, or a finish code changed):
      `catalog.product(id)` returns undefined and `price()`/`lineKey()` fail on it. Drop such lines and say so.
- [ ] Stock is shown per product, summed over Odoo's variants, but Odoo reserves per variant: a sized product with 5 in
      smoked oak 40 cm shows 5 left, yet an order for walnut 60 cm is refused at payment. Show stock per finish and size,
      or keep sized products made to order (not storable).
- [ ] A custom size is booked in Odoo on the finish's first height variant, with the size in the line description, so
      for a storable sized product it holds a piece of that variant's stock.
- [ ] "You may also like" follows shop order: Odoo's optional products keep no order of their own.

## Abuse protection

`functions/_lib/guard.js` checks the Origin and a Turnstile token; per-IP limits are a Cloudflare WAF rule, not code.

- [ ] Turnstile widget (dashboard → Turnstile → Add widget, managed, hostnames flowwood.be and flowwood-website.pages.dev):
      put its site key in `site.json → turnstileSiteKey` (now the always-pass test key) and its secret in the Pages
      secret `TURNSTILE_SECRET_KEY` (production and preview). Without the secret every form post is refused.
- [ ] Once production runs on Cloudflare Pages with the custom domain (until then nothing limits requests per IP): WAF rate limiting rule on the `flowwood.be` zone
      (Security → WAF → Rate limiting rules): `(http.request.uri.path wildcard "/api/*" and http.request.method eq "POST"
      and http.request.uri.path ne "/api/order/webhook")`, by IP, 5 requests per 10 seconds, block for 10 seconds
      (the Free plan limits; on Pro: 10 per minute, block 10 minutes). It does not apply to `*.pages.dev`.
