import { connect, freeStock } from '../_lib/odoo-order.js';

const FRESH_SECONDS = 15;

const answer = (stock) => Response.json({ stock }, { headers: { 'Cache-Control': `public, max-age=${FRESH_SECONDS}` } });

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = globalThis.caches?.default;
  const cached = await cache?.match(request);
  if (cached) return cached;
  try {
    const response = answer(await freeStock(connect(env)));
    if (cache) waitUntil(cache.put(request, response.clone()));
    return response;
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'stock' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
