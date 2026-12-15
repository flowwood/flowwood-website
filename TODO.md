# TODO

## Orders

`functions/api/order/[[path]].js` takes orders (see CLAUDE.md → Orders). Tested against a local D1 and a mocked Mollie;
not yet against Mollie itself.

- [ ] Move production to Cloudflare Pages on `flowwood.be` first: GitHub Pages does not run `functions/`, so it can
      never take an order (checkout there shows the "couldn't place your order" message with phone and email).
- [ ] Mollie account (live + test API keys, Bancontact, cards, iDEAL enabled; payouts and company verification done).
      Pages secret `MOLLIE_API_KEY`: the `test_…` key on preview, the `live_…` key on production.
- [ ] Bind D1 `flowwood` as `DB` on the Pages project and apply `0002_orders.sql` and `0003_rate_limit.sql` remotely.
- [ ] Verify `flowwood.be` in Resend (SPF/DKIM) so `website@flowwood.be` can send; `RESEND_API_KEY` on the project.
- [ ] Test end to end on a preview deploy with the Mollie test key: paid, failed, canceled, expired, sold out mid-checkout,
      both emails.
- [ ] The customer now gets only Odoo's invoice email (terms printed on the invoice). Check the withdrawal form is
      covered (durable medium).
- [ ] An order whose Function dies between reserving stock and creating the payment stays `pending` with stock held.
      Rare; release such orders (pending, no `payment`, older than an hour) by hand or from a scheduled Worker.
- [ ] Refunds: credit note in Odoo and refund in Mollie are separate; the return brings stock back through the webhook.
- [ ] Turnstile on checkout if bots start reserving stock; today the order POST has the Origin check and 10 per IP per
      10 minutes.

## Odoo go-live

- [ ] Odoo Online on the Custom plan (JSON-2 API and custom fields); Belgian company, nl_BE + en_US, prices tax included,
      a company email address (Odoo sends the invoices from it; mind the daily email limit of the plan).
- [ ] API key of an existing user (no extra seat). Repo secrets ODOO_URL, ODOO_DB, ODOO_API_KEY, ODOO_WEBHOOK_URL; Pages
      secrets ODOO_URL, ODOO_DB, ODOO_API_KEY, ODOO_WEBHOOK_TOKEN, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_REPO (the App
      needs Actions: write).
- [ ] Apply `0004_orders_odoo.sql` remotely, then `node build/odoo-seed.mjs --env <prod env file> --import <dir>/content`
      after `git archive 35f2acc content | tar -x -C <dir>` (products from the last git layout). Then set real stock in Odoo.
- [ ] Test on a preview deploy: product edit → rebuild; stock change → D1; paid Mollie test order → sale order, paid
      invoice, invoice email.

## Stock

- [ ] Every product event from Odoo triggers a rebuild (a bulk edit sends dozens); `cancel-in-progress` keeps one build,
      but each event still asks GitHub for a token. Debounce in D1 if this gets noisy.
- [ ] Pages show the stock of the last build; only crossing 0 rebuilds. The order Function still refuses an oversell.
- [ ] Carts above stock: a visitor who already holds more than is left keeps the excess (only "+" is disabled).
      Clamp or flag those lines in the cart and at checkout.
- [ ] Carts holding a product or finish that no longer exists (taken offline in Odoo, or a finish code changed):
      `catalog.product(id)` returns undefined and `price()`/`lineKey()` fail on it. Drop such lines and say so.
- [ ] Stock is per product, across every finish and size, custom sizes included (Odoo counts per variant; the site sums).
      Decide whether sized products need stock per finish or per size.
- [ ] A custom size is booked in Odoo on the finish's first height variant, with the size in the line description.
- [ ] "You may also like" follows shop order: Odoo's optional products keep no order of their own.
- [ ] Give the build its own read-only D1 token instead of the deploy token.

## Abuse protection

`functions/_lib/guard.js` checks the Origin, a Turnstile token and a per-IP limit in D1 (`migrations/0003_rate_limit.sql`).

- [ ] Turnstile widget (dashboard → Turnstile → Add widget, managed, hostnames flowwood.be and flowwood-website.pages.dev):
      put its site key in `site.json → turnstileSiteKey` (now the always-pass test key) and its secret in the Pages
      secret `TURNSTILE_SECRET_KEY` (production and preview). Without the secret every form post is refused.
- [ ] Bind the `flowwood` D1 database as `DB` to the Pages project (Settings → Bindings) and apply the migrations
      remotely; without the binding the per-IP limit is skipped.
- [ ] Once production runs on Cloudflare Pages with the custom domain: WAF rate limiting rule on the `flowwood.be` zone
      (Security → WAF → Rate limiting rules): `(http.request.uri.path wildcard "/api/*" and http.request.method eq "POST"
      and http.request.uri.path ne "/api/order/webhook")`, by IP, 5 requests per 10 seconds, block for 10 seconds
      (the Free plan limits; on Pro: 10 per minute, block 10 minutes). It does not apply to `*.pages.dev`.
