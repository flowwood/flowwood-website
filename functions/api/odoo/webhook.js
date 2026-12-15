import { FIELDS, createOdoo } from '../../../src/js/odoo.js';
import { dispatchRebuild } from '../../_lib/github.js';
import { pushPending } from '../../_lib/odoo-order.js';

const PRODUCT_MODELS = new Set(['product.template', 'product.product', 'product.attribute.value', 'product.template.attribute.value']);
const STOCK_MODEL = 'stock.quant';
const NIGHTLY = 'nightly';
const HELD =
  "SELECT COALESCE(SUM(json_extract(line.value, '$.qty')), 0) FROM orders, json_each(orders.lines) AS line WHERE json_extract(line.value, '$.product') = ?1 AND (orders.status = 'pending' OR (orders.status = 'paid' AND orders.odoo = 0))";
const UPSERT = `INSERT INTO stock (product, quantity) VALUES (?1, MAX(?2 - (${HELD}), 0)) ON CONFLICT (product) DO UPDATE SET quantity = excluded.quantity RETURNING product, quantity`;
const DELETE_OTHERS = 'DELETE FROM stock WHERE product NOT IN (SELECT value FROM json_each(?1)) RETURNING product';

const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function sameSecret(given, expected) {
  if (!expected) return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0;
}

async function freeStock(odoo) {
  const templates = await odoo.searchRead('product.template', [[FIELDS.online, '=', true], ['is_storable', '=', true], ['default_code', '!=', false]], ['default_code']);
  const variants = await odoo.searchRead('product.product', [['product_tmpl_id', 'in', templates.map((t) => t.id)]], ['product_tmpl_id', 'free_qty']);
  const codeOf = new Map(templates.map((t) => [t.id, t.default_code]));
  const free = new Map(templates.map((t) => [t.default_code, 0]));
  for (const variant of variants) {
    const code = codeOf.get([].concat(variant.product_tmpl_id)[0]);
    free.set(code, free.get(code) + variant.free_qty);
  }
  return new Map([...free].map(([code, quantity]) => [code, Math.max(Math.floor(quantity), 0)]));
}

const available = (quantity) => quantity > 0;

async function writeStock(db, free) {
  const [before, ...after] = await db.batch([
    db.prepare('SELECT product, quantity FROM stock'),
    ...[...free].map(([product, quantity]) => db.prepare(UPSERT).bind(product, quantity)),
    db.prepare(DELETE_OTHERS).bind(JSON.stringify([...free.keys()])),
  ]);
  const deleted = after.pop().results.map((r) => r.product);
  const was = new Map(before.results.map((r) => [r.product, r.quantity]));
  const flipped = after.flatMap((r) => r.results).filter((r) => !was.has(r.product) || available(was.get(r.product)) !== available(r.quantity));
  return [...flipped.map((r) => `${r.product} ${was.get(r.product) ?? 'made to order'} → ${r.quantity}`), ...deleted.map((product) => `${product} → made to order`)];
}

async function handle(env, { _model: model, _action: action }) {
  const odoo = createOdoo(env);
  if (!odoo) throw new Error('odoo: set ODOO_URL, ODOO_DB and ODOO_API_KEY');
  if (action === NIGHTLY) await pushPending(env);
  const changes = await writeStock(env.DB, await freeStock(odoo));
  if (PRODUCT_MODELS.has(model)) await dispatchRebuild(env, `${model} changed in Odoo`);
  else if (changes.length) await dispatchRebuild(env, `availability changed: ${changes.join(', ')}`);
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!(await sameSecret(new URL(request.url).searchParams.get('token') ?? '', env.ODOO_WEBHOOK_TOKEN))) return new Response(null, { status: 403 });
  const event = Object(await request.json().catch(() => null));
  if (!PRODUCT_MODELS.has(event._model) && event._model !== STOCK_MODEL) return new Response(null, { status: 422 });
  const work = handle(env, event);
  if (waitUntil && event._action !== NIGHTLY) {
    waitUntil(work.catch((error) => console.error(error)));
    return new Response(null, { status: 202 });
  }
  try {
    await work;
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error(error);
    return new Response(null, { status: 500 });
  }
}
