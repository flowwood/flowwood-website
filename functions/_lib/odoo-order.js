import { CODES, FIELDS, ODOO_LANG, createOdoo } from '../../src/js/odoo.js';

const INVOICE_DONE = ['paid', 'in_payment'];
const cents = (amount) => Math.round(amount * 100);
const replace = (ids) => [[6, 0, ids]];
const onRecords = (model, ids) => ({ context: { active_model: model, active_ids: ids } });
const parse = (row) => ({ ...row, customer: JSON.parse(row.customer), lines: JSON.parse(row.lines) });

async function oneOf(odoo, model, domain, fields = ['id']) {
  return (await odoo.searchRead(model, domain, fields, { limit: 1, order: 'id' }))[0];
}

async function runWizard(odoo, model, values, context, method) {
  const [wizard] = await odoo.call(model, 'create', { vals_list: [values], ...context });
  return odoo.call(model, method, { ids: [wizard], ...context });
}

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

async function variant(odoo, product, codes) {
  const domain = [['product_tmpl_id.default_code', '=', product], ...codes.map((code) => [`product_template_attribute_value_ids.product_attribute_value_id.${FIELDS.code}`, '=', code])];
  const found = await oneOf(odoo, 'product.product', domain);
  if (!found) throw new Error(`Odoo: no variant for ${product} ${codes.join(' ')}`);
  return found.id;
}

async function orderLine(odoo, line) {
  const [product, finish, size] = line.key.split(':');
  const codes = [finish, !line.custom && size].filter(Boolean);
  return [0, 0, { product_id: await variant(odoo, product, codes), name: `${line.finish} · ${line.size}`, product_uom_qty: line.qty, price_unit: line.price }];
}

async function deliveryLine(odoo, order) {
  const deliveryCents = order.total_cents - order.lines.reduce((total, l) => total + cents(l.price) * l.qty, 0);
  if (deliveryCents <= 0) return [];
  return [[0, 0, { product_id: await variant(odoo, CODES.delivery, []), product_uom_qty: 1, price_unit: deliveryCents / 100 }]];
}

function assertTotal(order, record, what) {
  if (cents(record.amount_total) !== order.total_cents) throw new Error(`Odoo: ${what} ${record.id} totals ${record.amount_total}, order ${order.id} paid ${order.total_cents / 100}`);
}

async function saleOrder(odoo, order) {
  const domain = [['client_order_ref', '=', order.id], ['state', '!=', 'cancel']];
  const fields = ['amount_total', 'state', 'invoice_ids'];
  const found = await oneOf(odoo, 'sale.order', domain, fields);
  if (found) return found;
  const lines = [...(await Promise.all(order.lines.map((line) => orderLine(odoo, line)))), ...(await deliveryLine(odoo, order))];
  await odoo.create('sale.order', { ...(await partners(odoo, order)), client_order_ref: order.id, order_line: lines });
  return oneOf(odoo, 'sale.order', domain, fields);
}

async function confirmed(odoo, order) {
  const sale = await saleOrder(odoo, order);
  assertTotal(order, sale, 'sale order');
  if (['draft', 'sent'].includes(sale.state)) await odoo.call('sale.order', 'action_confirm', { ids: [sale.id] });
  return sale;
}

async function invoiceOf(odoo, sale) {
  const domain = [['id', 'in', sale.invoice_ids], ['move_type', '=', 'out_invoice'], ['state', '!=', 'cancel']];
  return oneOf(odoo, 'account.move', domain, ['state', 'amount_total', 'amount_residual', 'payment_state', 'is_move_sent']);
}

async function invoiced(odoo, sale) {
  const found = await invoiceOf(odoo, sale);
  if (found) return found;
  await runWizard(odoo, 'sale.advance.payment.inv', { advance_payment_method: 'delivered', sale_order_ids: replace([sale.id]) }, onRecords('sale.order', [sale.id]), 'create_invoices');
  return invoiceOf(odoo, await oneOf(odoo, 'sale.order', [['id', '=', sale.id]], ['invoice_ids']));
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

export async function pushOrder(env, order) {
  const odoo = createOdoo(env);
  if (!odoo) throw new Error('Odoo: set ODOO_URL, ODOO_DB and ODOO_API_KEY');
  if (order.status !== 'paid') throw new Error(`Odoo: order ${order.id} is ${order.status}`);
  const sale = await confirmed(odoo, order);
  const invoice = await invoiced(odoo, sale);
  if (invoice.state === 'draft') await odoo.call('account.move', 'action_post', { ids: [invoice.id] });
  assertTotal(order, invoice, 'invoice');
  await register(odoo, order, invoice);
  await send(odoo, invoice);
  return { sale: sale.id, invoice: invoice.id };
}

export async function pushOnce(env, order) {
  if (order.status !== 'paid' || order.odoo) return;
  if (!createOdoo(env)) return console.warn(`Odoo: not configured, order ${order.id} not pushed`);
  const claim = await env.DB.prepare('UPDATE orders SET odoo = 1 WHERE id = ?1 AND odoo = 0').bind(order.id).run();
  if (!claim.meta.changes) return;
  try {
    await pushOrder(env, order);
  } catch (error) {
    await env.DB.prepare('UPDATE orders SET odoo = 0 WHERE id = ?1').bind(order.id).run();
    throw error;
  }
}

export async function pushPending(env) {
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE status = 'paid' AND odoo = 0 ORDER BY created_at").all();
  const failed = [];
  for (const order of results.map(parse)) {
    await pushOnce(env, order).catch((error) => {
      console.error(error);
      failed.push(order.id);
    });
  }
  return { pushed: results.length - failed.length, failed };
}
