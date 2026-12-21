import { dispatchRebuild } from '../../_lib/github.js';
import { sameSecret } from '../../_lib/guard.js';

const PRODUCT_MODELS = new Set(['product.template', 'product.product', 'product.attribute.value', 'product.template.attribute.value']);

export async function onRequestPost({ request, env, waitUntil }) {
  if (!(await sameSecret(new URL(request.url).searchParams.get('token') ?? '', env.ODOO_WEBHOOK_TOKEN))) return new Response(null, { status: 403 });
  const { _model: model } = Object(await request.json().catch(() => null));
  if (!PRODUCT_MODELS.has(model)) return new Response(null, { status: 422 });
  waitUntil(dispatchRebuild(env, `${model} changed in Odoo`).catch((error) => console.error(error)));
  return new Response(null, { status: 202 });
}
