import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FUNCTIONS = join(ROOT, 'functions');
const DEV_VARS = join(ROOT, '.dev.vars');
const PORT = Number(process.env.FUNCTIONS_PORT) || 8788;
const HOST = '127.0.0.1';
const HOP_HEADERS = ['host', 'connection', 'x-forwarded-for'];

if (existsSync(DEV_VARS)) process.loadEnvFile(DEV_VARS);

const isRouteFile = (file) => file.endsWith('.js') && !file.split('/').some((part) => part.startsWith('_'));
const dynamicSegments = (route) => route.segments.filter((s) => s.startsWith('[')).length;

async function loadRoutes() {
  const files = (await readdir(FUNCTIONS, { recursive: true })).filter(isRouteFile);
  const routes = await Promise.all(
    files.map(async (file) => ({
      segments: file.replace(/\.js$/, '').split('/').filter((s) => s !== 'index'),
      module: await import(pathToFileURL(join(FUNCTIONS, file)).href),
    })),
  );
  return routes.sort((a, z) => dynamicSegments(a) - dynamicSegments(z));
}

function paramsFor(segments, parts) {
  const params = {};
  for (const [i, segment] of segments.entries()) {
    const rest = segment.match(/^\[\[(\w+)\]\]$/);
    if (rest) return { ...params, [rest[1]]: parts.slice(i) };
    const one = segment.match(/^\[(\w+)\]$/);
    if (one && parts[i] !== undefined) params[one[1]] = parts[i];
    else if (segment !== parts[i]) return null;
  }
  return segments.length === parts.length ? params : null;
}

const methodHandler = (module, method) => module[`onRequest${method[0]}${method.slice(1).toLowerCase()}`] ?? module.onRequest;

function requestOf(req) {
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !HOP_HEADERS.includes(name)));
  headers['cf-connecting-ip'] = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
  return new Request(new URL(req.url, `http://${req.headers.host}`), { method: req.method, headers, body, duplex: 'half' });
}

let routes;
async function respond(req) {
  routes ??= loadRoutes().catch((error) => {
    routes = null;
    throw error;
  });
  const parts = new URL(req.url, 'http://x').pathname.split('/').filter(Boolean);
  const route = (await routes).map((r) => ({ ...r, params: paramsFor(r.segments, parts) })).find((r) => r.params);
  const handler = route && methodHandler(route.module, req.method);
  if (!handler) return new Response(null, { status: route ? 405 : 404 });
  return handler({ request: requestOf(req), env: process.env, params: route.params, waitUntil: (work) => work.catch((error) => console.error(error)) });
}

createServer(async (req, res) => {
  const response = await respond(req).catch((error) => {
    console.error(error);
    return new Response(null, { status: 500 });
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, HOST, () => console.log(`functions → http://localhost:${PORT}/api/ (env: .dev.vars)`));
