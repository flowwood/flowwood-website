import site from '../../../content/site.json' with { type: 'json' };
import catalogData from '../../../dist/data/catalog.json' with { type: 'json' };
import { createCatalog, describe, sum } from '../../../src/js/catalog.js';
import { createI18n } from '../../../src/js/i18n.js';
import { ORDER_FIELDS } from '../../../src/js/odoo.js';
import { isIntraCommunity, parseVat, withoutVat } from '../../../src/js/vat.js';
import { EMAIL, bearerToken, json, oneLine, sameOrigin, sameSecret, severalLines } from '../../_lib/guard.js';
import { cancelOrder, connect, emailShop, findOrder, htmlOf, invoiceOnce, orderNumber, ordersWhere, placeOrder, updateOrder } from '../../_lib/odoo-order.js';
import { lookupVat } from '../../_lib/vies.js';

const MOLLIE = 'https://api.mollie.com/v2/payments';
const MOLLIE_TIMEOUT_MS = 15_000;
const MAX_LINES = 30;
const MAX_QTY = 20;
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAYMENT_ID = /^tr_\w+$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MOLLIE_LOCALES = { nl: 'nl_BE', en: 'en_GB' };
const CLOSED = ['failed', 'canceled', 'expired'];
const STALE_HOURS = 24;
const NIGHTLY_MAX_ORDERS = 10;

const catalog = createCatalog(catalogData);
const { delivery } = catalogData;
const postcodeOf = new Map(delivery.countries.map((c) => [c.code, new RegExp(`^(?:${c.postcode})$`, 'v')]));

const originOf = (request) => new URL(request.url).origin;

function readCustomer(details) {
  const invalid = [];
  const take = (name, { limit = name, optional = false, valid = () => true, value = oneLine(details[name]) } = {}) => {
    if ((!value && !optional) || value.length > (site.limits[limit] ?? Infinity) || (value && !valid(value))) invalid.push(name);
    return value;
  };
  const company = details.business === true ? { name: take('company'), vat: parseVat(take('vat', { valid: parseVat }))?.full } : null;
  const address = (prefix, contactName) => {
    const country = take(`${prefix}country`, { valid: (code) => postcodeOf.has(code) });
    return {
      name: contactName ?? take(`${prefix}name`, { limit: 'name' }),
      address: take(`${prefix}address`, { limit: 'address' }),
      address2: prefix ? '' : take('address2', { limit: 'address', optional: true }),
      postcode: take(`${prefix}postcode`, { limit: 'postcode', valid: (v) => postcodeOf.get(country)?.test(v) }),
      city: take(`${prefix}city`, { limit: 'city' }),
      country,
    };
  };
  const shipping = address('');
  const customer = {
    email: take('email', { valid: (v) => EMAIL.test(v) }),
    phone: take('phone'),
    shipping,
    billing: details['same-billing'] === true ? shipping : address('billing-', company ? shipping.name : undefined),
    ...(company && { company }),
    notes: take('notes', { optional: true, value: severalLines(details.notes) }),
  };
  return { customer, invalid };
}

function readLine(i18n, [key, qty]) {
  const config = catalog.parseKey(key);
  if (!config || catalog.lineKey(config) !== key || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
  const product = catalog.product(config.product);
  const { finish, size } = describe(catalog, i18n, config);
  return { key, product: product.id, name: product.name, finish, size, custom: Boolean(config.custom), qty, price: catalog.price(config) };
}

function readLines(i18n, entries) {
  if (!entries.length || entries.length > MAX_LINES) return null;
  const lines = entries.map((entry) => readLine(i18n, entry));
  return lines.every(Boolean) ? lines : null;
}

async function mollie(env, path = '', init = {}) {
  const response = await fetch(`${MOLLIE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.MOLLIE_API_KEY}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(MOLLIE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Mollie ${response.status}`);
  return response.json();
}

async function createPayment(env, { id, locale, totalCents, origin }) {
  const webhookUrl = LOCAL_ORIGIN.test(origin) ? {} : { webhookUrl: `${origin}/api/order/webhook` };
  const body = {
    amount: { currency: 'EUR', value: (totalCents / 100).toFixed(2) },
    description: `Flowwood ${orderNumber(id)}`,
    redirectUrl: `${origin}${createI18n(site, locale).url('order')}?id=${id}`,
    ...webhookUrl,
    locale: MOLLIE_LOCALES[locale],
    metadata: { order: id },
  };
  return mollie(env, '', { method: 'POST', body: JSON.stringify(body) });
}

async function mayExempt({ company, shipping }) {
  const vat = company && parseVat(company.vat);
  return Boolean(vat) && isIntraCommunity(vat, shipping.country) && (await lookupVat(vat)).status === 'valid';
}

async function create(request, env) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  const body = Object(await request.json().catch(() => null));
  const locale = Object.hasOwn(site.locales, body.locale) ? body.locale : site.defaultLocale;
  const lines = readLines(createI18n(site, locale), Object.entries(Object(body.lines)));
  const { customer, invalid } = readCustomer(Object(body.details));
  if (!lines || invalid.length) return json({ error: 'invalid', fields: invalid }, 422);
  const vatExempt = body.vatExempt === true;
  if (vatExempt && !(await mayExempt(customer))) return json({ error: 'vat' }, 409);
  if (vatExempt) customer.company.exemptSince = new Date().toISOString();
  const odoo = connect(env);
  const id = crypto.randomUUID();
  const total = sum(lines, (l) => l.price * l.qty) + delivery.price;
  const totalCents = Math.round((vatExempt ? withoutVat(total) : total) * 100);
  const { order, short } = await placeOrder(odoo, { id, locale, customer, lines, total_cents: totalCents }, { deliveryPrice: delivery.price });
  if (short.length) return json({ error: 'stock', products: short }, 409);
  const payment = await createPayment(env, { id, locale, totalCents, origin: originOf(request) }).catch((error) => console.error(error));
  if (!payment) {
    await cancelOrder(odoo, order, 'failed');
    return json({ error: 'payment' }, 502);
  }
  await updateOrder(odoo, order, { payment: payment.id });
  return json({ checkout: payment._links.checkout.href }, 201);
}

async function sync(odoo, env, order) {
  if (order.status !== 'pending' || !order.payment) return order;
  const { status } = await mollie(env, `/${order.payment}`);
  if (status === 'paid') await updateOrder(odoo, order, { status });
  else if (CLOSED.includes(status)) await cancelOrder(odoo, order, status);
  else return order;
  return findOrder(odoo, 'id', order.id);
}

const addressLines = (i18n, a) => [a.name, a.address, a.address2, `${a.postcode} ${a.city}`, i18n.countries([{ code: a.country }])].filter(Boolean);

function summaryLines(i18n, order) {
  const t = (key, vars) => i18n.t(`orderEmail.${key}`, vars);
  const { company } = order.customer;
  const money = (amount) => (company ? `${i18n.money(withoutVat(amount))} ${i18n.t('checkout.exclVat')}` : i18n.money(amount));
  return [
    ...order.lines.flatMap((l) => [`${l.qty} × ${l.name} · ${l.finish} · ${l.size}: ${money(l.price * l.qty)}`, ...(l.custom && !company ? [`  ${i18n.t('checkout.noWithdrawal')}`] : [])]),
    `${t('delivery')}: ${delivery.price ? money(delivery.price) : i18n.t('checkout.free')}`,
    `${t('total')}: ${i18n.money(order.total_cents / 100)} (${i18n.t(company?.exemptSince ? 'checkout.vatExempt' : 'checkout.vat')})`,
  ];
}

function shopEmail(order) {
  const i18n = createI18n(site, site.defaultLocale);
  const t = (key, vars) => i18n.t(`orderEmail.${key}`, vars);
  const { customer } = order;
  const billing = JSON.stringify(customer.billing) === JSON.stringify(customer.shipping) ? [t('sameBilling')] : addressLines(i18n, customer.billing);
  return {
    replyTo: customer.email,
    subject: t('shopSubject', { number: orderNumber(order.id), name: customer.company?.name ?? customer.shipping.name }),
    html: htmlOf([
      `${customer.email} · ${customer.phone} · ${order.locale}`,
      ...(customer.company ? [`${customer.company.name} · ${customer.company.vat}`] : []),
      '',
      ...summaryLines(i18n, order),
      '',
      `${t('deliverTo')}:`,
      ...addressLines(i18n, customer.shipping),
      '',
      `${t('billTo')}:`,
      ...billing,
      ...(customer.notes ? ['', `${t('notes')}:`, customer.notes] : []),
      '',
      `${order.id} · ${order.payment}`,
    ].join('\n')),
  };
}

async function notifyOnce(odoo, env, order) {
  if (order.status !== 'paid' || order.notified) return;
  await emailShop(odoo, env, shopEmail(order));
  await updateOrder(odoo, order, { notified: true });
}

async function fulfil(odoo, env, order) {
  const failure = (await Promise.allSettled([notifyOnce(odoo, env, order), invoiceOnce(odoo, order)])).find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

async function unlinkedOrder(odoo, env, paymentId) {
  const { metadata } = await mollie(env, `/${paymentId}`);
  const order = ORDER_ID.test(metadata?.order ?? '') ? await findOrder(odoo, 'id', metadata.order) : null;
  if (!order || order.payment) return null;
  await updateOrder(odoo, order, { payment: paymentId });
  return { ...order, payment: paymentId };
}

async function orderOfPayment(odoo, env, paymentId) {
  return (await findOrder(odoo, 'payment', paymentId)) ?? unlinkedOrder(odoo, env, paymentId);
}

async function webhook(request, env) {
  const id = String((await request.formData().catch(() => new FormData())).get('id') ?? '');
  if (!PAYMENT_ID.test(id)) return new Response(null, { status: 200 });
  const odoo = connect(env);
  const order = await orderOfPayment(odoo, env, id);
  if (order) await fulfil(odoo, env, await sync(odoo, env, order));
  return new Response(null, { status: 200 });
}

async function status(request, env, id, waitUntil) {
  const odoo = connect(env);
  const stored = await findOrder(odoo, 'id', id);
  if (!stored) return json({ error: 'not found' }, 404);
  const order = await sync(odoo, env, stored).catch((error) => {
    console.error(error);
    return stored;
  });
  if (LOCAL_ORIGIN.test(originOf(request))) waitUntil(fulfil(odoo, env, order).catch((error) => console.error(error)));
  return json({ status: order.status, keys: order.status === 'paid' ? order.lines.map((l) => l.key) : [] });
}

const hoursAgo = (hours) => new Date(Date.now() - hours * 3600e3).toISOString().slice(0, 19).replace('T', ' ');

async function nightly(request, env) {
  if (!(await sameSecret(bearerToken(request), env.ODOO_NIGHTLY_TOKEN))) return new Response(null, { status: 403 });
  const odoo = connect(env);
  const batch = { limit: NIGHTLY_MAX_ORDERS };
  const stale = await ordersWhere(odoo, [[ORDER_FIELDS.status, '=', 'pending'], ['create_date', '<', hoursAgo(STALE_HOURS)]], batch);
  const unfinished = await ordersWhere(odoo, [[ORDER_FIELDS.status, '=', 'paid'], '|', [ORDER_FIELDS.done, '=', false], [ORDER_FIELDS.notified, '=', false]], batch);
  const orders = [...stale, ...unfinished].slice(0, NIGHTLY_MAX_ORDERS);
  const failed = [];
  for (const order of orders) {
    await sync(odoo, env, order)
      .then((synced) => (synced.status === 'pending' && !synced.payment ? cancelOrder(odoo, synced, 'failed') : fulfil(odoo, env, synced)))
      .catch((error) => {
        console.error(error);
        failed.push(order.id);
      });
  }
  return json({ checked: orders.length, failed }, failed.length ? 500 : 200);
}

export async function onRequest({ request, env, params, waitUntil }) {
  const path = [].concat(params.path ?? []);
  const [route = ''] = path;
  try {
    if (path.length > 1) return json({ error: 'not found' }, 404);
    if (route === '' && request.method === 'POST') return await create(request, env);
    if (route === 'webhook' && request.method === 'POST') return await webhook(request, env);
    if (route === 'nightly' && request.method === 'POST') return await nightly(request, env);
    if (ORDER_ID.test(route) && request.method === 'GET') return await status(request, env, route, waitUntil);
    return json({ error: 'not found' }, 404);
  } catch (error) {
    console.error(error);
    return json({ error: 'server' }, 500);
  }
}
