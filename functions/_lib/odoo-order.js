import site from '../../content/site.json' with { type: 'json' };
import { esc } from '../../src/js/bem.js';
import { CODES, FIELDS, ODOO_LANG, ORDER_FIELDS, createOdoo } from '../../src/js/odoo.js';

const INVOICE_DONE = ['paid', 'in_payment'];
const TAX_INCLUDED = 'tax_included';
const SALE_FIELDS = ['client_order_ref', 'state', 'amount_total', 'invoice_ids', 'write_date', ...Object.values(ORDER_FIELDS)];
const cents = (amount) => Math.round(amount * 100);
export const orderNumber = (id) => id.slice(0, 8).toUpperCase();
const replace = (ids) => [[6, 0, ids]];
const onRecords = (model, ids) => ({ context: { active_model: model, active_ids: ids } });
const byProduct = (pairs) => pairs.reduce((m, [product, qty]) => m.set(product, (m.get(product) ?? 0) + qty), new Map());

export function connect(env) {
  const odoo = createOdoo(env);
  if (!odoo) throw new Error('Odoo: set ODOO_URL, ODOO_DB and ODOO_API_KEY');
  return odoo;
}

export const htmlOf = (text) => `<p>${esc(text).replaceAll('\n', '<br>')}</p>`;

async function sender(odoo) {
  const { default_from_email: address } = await oneOf(odoo, 'res.company', [], ['default_from_email']);
  return address ? { email_from: `"Flowwood website" <${address}>` } : {};
}

export async function emailShop(odoo, env, { replyTo, subject, html }) {
  const email = await odoo.create('mail.mail', { ...(await sender(odoo)), email_to: env.SHOP_EMAIL || site.contact.email, reply_to: replyTo, subject, body_html: html, auto_delete: false });
  await odoo.call('mail.mail', 'send', { ids: [email], raise_exception: true }).catch((error) => console.error(error));
}

async function oneOf(odoo, model, domain, fields = ['id']) {
  return (await odoo.searchRead(model, domain, fields, { limit: 1, order: 'id' }))[0];
}

async function runWizard(odoo, model, values, context, method) {
  const [wizard] = await odoo.call(model, 'create', { vals_list: [values], ...context });
  return odoo.call(model, method, { ids: [wizard], ...context });
}

export async function freeStock(odoo) {
  const templates = await odoo.searchRead('product.template', [[FIELDS.online, '=', true], ['is_storable', '=', true], ['default_code', '!=', false]], ['default_code']);
  const variants = await odoo.searchRead('product.product', [['product_tmpl_id', 'in', templates.map((t) => t.id)]], ['product_tmpl_id', 'free_qty']);
  const codeOf = new Map(templates.map((t) => [t.id, t.default_code]));
  const free = byProduct([...templates.map((t) => [t.default_code, 0]), ...variants.map((v) => [codeOf.get(v.product_tmpl_id[0]), v.free_qty])]);
  return Object.fromEntries([...free].map(([code, quantity]) => [code, Math.max(Math.floor(quantity), 0)]));
}

function orderOf(sale) {
  if (!sale) return null;
  const { locale, customer, lines, total_cents } = JSON.parse(sale[ORDER_FIELDS.order]);
  return {
    id: sale.client_order_ref,
    sale: sale.id,
    state: sale.state,
    amount_total: sale.amount_total,
    invoice_ids: sale.invoice_ids,
    updated_at: sale.write_date,
    status: sale[ORDER_FIELDS.status],
    payment: sale[ORDER_FIELDS.payment] || null,
    notified: sale[ORDER_FIELDS.notified],
    done: sale[ORDER_FIELDS.done],
    locale,
    customer,
    lines,
    total_cents,
  };
}

const ORDER_KEYS = { id: 'client_order_ref', payment: ORDER_FIELDS.payment };

export async function findOrder(odoo, key, value) {
  return orderOf(await oneOf(odoo, 'sale.order', [[ORDER_KEYS[key], '=', value], [ORDER_FIELDS.order, '!=', false]], SALE_FIELDS));
}

export async function ordersWhere(odoo, domain) {
  return (await odoo.searchRead('sale.order', [...domain, [ORDER_FIELDS.order, '!=', false]], SALE_FIELDS, { order: 'id' })).map(orderOf);
}

export const updateOrder = (odoo, order, values) =>
  odoo.write('sale.order', [order.sale], Object.fromEntries(Object.entries(values).map(([key, value]) => [ORDER_FIELDS[key], value])));

async function addressValues(odoo, address) {
  const country = await oneOf(odoo, 'res.country', [['code', '=', address.country]]);
  return { name: address.name, street: address.address, street2: address.address2 || false, zip: address.postcode, city: address.city, country_id: country.id };
}

async function contact(odoo, order, address, type) {
  const { email, phone } = order.customer;
  const values = await addressValues(odoo, address);
  const same = await oneOf(odoo, 'res.partner', [['email', '=ilike', email], ...Object.entries(values).map(([field, value]) => [field, '=', value])]);
  if (same) return same.id;
  const main = await oneOf(odoo, 'res.partner', [['email', '=ilike', email], ['parent_id', '=', false]]);
  return odoo.create('res.partner', { ...values, email, phone, lang: ODOO_LANG[order.locale], ...(main && { parent_id: main.id, type }) });
}

async function partners(odoo, order) {
  const invoice = await contact(odoo, order, order.customer.billing, 'invoice');
  const shipping = await contact(odoo, order, order.customer.shipping, 'delivery');
  const { commercial_partner_id: [partner] } = await oneOf(odoo, 'res.partner', [['id', '=', invoice]], ['commercial_partner_id']);
  return { partner_id: partner, partner_invoice_id: invoice, partner_shipping_id: shipping };
}

async function variant(odoo, product, codes, lang) {
  const domain = [['product_tmpl_id.default_code', '=', product], ...codes.map((code) => [`product_template_attribute_value_ids.product_attribute_value_id.${FIELDS.code}`, '=', code])];
  const [found] = await odoo.searchRead('product.product', domain, ['display_name'], { limit: 1, order: 'id', lang });
  if (!found) throw new Error(`Odoo: no variant for ${product} ${codes.join(' ')}`);
  return found;
}

async function orderLine(odoo, line, lang) {
  const [product, finish, size] = line.key.split(':');
  const codes = [finish, !line.custom && size].filter(Boolean);
  const found = await variant(odoo, product, codes, lang);
  const name = line.custom ? `${line.finish} · ${line.size}` : found.display_name;
  return [0, 0, { product_id: found.id, name, product_uom_qty: line.qty, price_unit: line.price }];
}

async function deliveryLine(odoo, order) {
  const deliveryCents = order.total_cents - order.lines.reduce((total, l) => total + cents(l.price) * l.qty, 0);
  if (deliveryCents <= 0) return [];
  return [[0, 0, { product_id: (await variant(odoo, CODES.delivery, [])).id, product_uom_qty: 1, price_unit: deliveryCents / 100 }]];
}

function assertTotal(order, record, what) {
  if (cents(record.amount_total) !== order.total_cents) throw new Error(`Odoo: ${what} ${record.id} totals ${record.amount_total}, order ${order.id} is ${order.total_cents / 100}`);
}

async function reservedPerProduct(odoo, sale, order) {
  const saleLines = await odoo.searchRead('sale.order.line', [['order_id', '=', sale]], ['id'], { order: 'id' });
  const productOf = new Map(order.lines.map((line, i) => [saleLines[i].id, line.product]));
  const moves = await odoo.searchRead('stock.move', [['sale_line_id', 'in', [...productOf.keys()]], ['product_id.is_storable', '=', true]], ['sale_line_id', 'quantity']);
  const stocked = new Set(moves.map((m) => productOf.get(m.sale_line_id[0])));
  return { stocked, reserved: byProduct(moves.map((m) => [productOf.get(m.sale_line_id[0]), m.quantity])) };
}

async function shortages(odoo, sale, order) {
  const { stocked, reserved } = await reservedPerProduct(odoo, sale, order);
  const wanted = byProduct(order.lines.filter((l) => !l.custom && stocked.has(l.product)).map((l) => [l.product, l.qty]));
  return [...wanted].filter(([product, qty]) => (reserved.get(product) ?? 0) < qty).map(([product]) => ({ product, left: Math.floor(reserved.get(product) ?? 0) }));
}

export async function cancelOrder(odoo, order, status) {
  if (order.state !== 'cancel') await odoo.call('sale.order', 'action_cancel', { ids: [order.sale] });
  await updateOrder(odoo, order, { status });
}

export async function placeOrder(odoo, order) {
  const snapshot = { locale: order.locale, customer: order.customer, lines: order.lines, total_cents: order.total_cents };
  const lang = ODOO_LANG[order.locale];
  const lines = [...(await Promise.all(order.lines.map((line) => orderLine(odoo, line, lang)))), ...(await deliveryLine(odoo, order))];
  const values = { ...(await partners(odoo, order)), client_order_ref: order.id, document_tax_mode: TAX_INCLUDED, order_line: lines, [ORDER_FIELDS.order]: JSON.stringify(snapshot), [ORDER_FIELDS.status]: 'pending' };
  const sale = await odoo.create('sale.order', values);
  const placed = await findOrder(odoo, 'id', order.id);
  try {
    assertTotal(order, placed, 'sale order');
    await odoo.call('sale.order', 'action_confirm', { ids: [sale] });
    const short = await shortages(odoo, sale, order);
    if (short.length) await cancelOrder(odoo, placed, 'failed');
    return { order: placed, short };
  } catch (error) {
    await cancelOrder(odoo, placed, 'failed').catch((cancelError) => console.error(cancelError));
    throw error;
  }
}

async function invoiceOf(odoo, invoiceIds) {
  const domain = [['id', 'in', invoiceIds], ['move_type', '=', 'out_invoice'], ['state', '!=', 'cancel']];
  return oneOf(odoo, 'account.move', domain, ['state', 'amount_total', 'amount_residual', 'payment_state', 'is_move_sent']);
}

async function invoiced(odoo, order) {
  const found = await invoiceOf(odoo, order.invoice_ids);
  if (found) return found;
  await runWizard(odoo, 'sale.advance.payment.inv', { advance_payment_method: 'delivered', sale_order_ids: replace([order.sale]) }, onRecords('sale.order', [order.sale]), 'create_invoices');
  return invoiceOf(odoo, (await oneOf(odoo, 'sale.order', [['id', '=', order.sale]], ['invoice_ids'])).invoice_ids);
}

async function register(odoo, order, invoice) {
  if (invoice.amount_residual <= 0 || INVOICE_DONE.includes(invoice.payment_state)) return;
  const journal = await oneOf(odoo, 'account.journal', [['code', '=', CODES.journal]]);
  const values = { journal_id: journal.id, communication: order.payment, payment_date: order.updated_at.slice(0, 10) };
  await runWizard(odoo, 'account.payment.register', values, onRecords('account.move', [invoice.id]), 'action_create_payments');
}

async function send(odoo, invoice) {
  if (invoice.is_move_sent) return;
  await runWizard(odoo, 'account.move.send.wizard', {}, onRecords('account.move', [invoice.id]), 'action_send_and_print');
}

export async function invoiceOnce(odoo, order) {
  if (order.status !== 'paid' || order.done) return;
  if (order.state !== 'sale') throw new Error(`Odoo: paid order ${order.id} is ${order.state} in Odoo`);
  const invoice = await invoiced(odoo, order);
  if (invoice.state === 'draft') {
    await odoo.write('account.move', [invoice.id], { ref: orderNumber(order.id), document_tax_mode: TAX_INCLUDED });
    await odoo.call('account.move', 'action_post', { ids: [invoice.id] });
  }
  assertTotal(order, invoice, 'invoice');
  await register(odoo, order, invoice);
  await send(odoo, invoice);
  await updateOrder(odoo, order, { done: true });
}
