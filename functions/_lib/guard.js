const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 5_000;
const TOKEN_LENGTH = 2048;

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
export const severalLines = (value) => String(value ?? '').replace(/\r\n?/g, '\n').trim();

export const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export const sameOrigin = (request) => request.headers.get('Origin') === new URL(request.url).origin;

const clientIp = (request) => request.headers.get('CF-Connecting-IP') || '';

export async function passedChallenge(request, token, secret) {
  if (!secret || !token || token.length > TOKEN_LENGTH) return false;
  const body = new URLSearchParams({ secret, response: token });
  const ip = clientIp(request);
  if (ip) body.set('remoteip', ip);
  const response = await fetch(SITEVERIFY, { method: 'POST', body, signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS) }).catch(() => null);
  const result = response?.ok ? await response.json().catch(() => ({})) : {};
  return result.success === true;
}

const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

export const bearerToken = (request) => request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';

export async function sameSecret(given, expected) {
  if (!expected) return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0;
}

export async function guard({ request, env }, token) {
  if (!sameOrigin(request)) return 'origin';
  if (!(await passedChallenge(request, token, env.TURNSTILE_SECRET_KEY))) return 'challenge';
  return null;
}
