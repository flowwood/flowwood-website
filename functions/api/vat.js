import { json, sameOrigin } from '../_lib/guard.js';
import { lookupVat } from '../_lib/vies.js';
import { parseVat } from '../../src/js/vat.js';

export async function onRequestPost({ request }) {
  if (!sameOrigin(request)) return json({ error: 'origin' }, 403);
  const vat = parseVat(Object(await request.json().catch(() => null)).vat);
  return vat ? json(await lookupVat(vat)) : json({ error: 'invalid' }, 422);
}
