import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 8080;
const FUNCTIONS_PORT = Number(process.env.FUNCTIONS_PORT) || 8788;
const HOST = '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
};

const build = () => new Promise((res) => spawn(process.execPath, [join(ROOT, 'build/build.mjs')], { stdio: 'inherit' }).on('exit', res));
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

await build();
const functions = spawn(process.execPath, ['--watch', join(ROOT, 'build/functions.mjs')], { stdio: 'inherit', env: { ...process.env, FUNCTIONS_PORT: String(FUNCTIONS_PORT) } });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    functions.kill();
    process.exit();
  });
}

function toFunctions(req, res) {
  const forward = request({ host: HOST, port: FUNCTIONS_PORT, path: req.url, method: req.method, headers: { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress } }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  forward.on('error', () => json(res, 502, { errors: ['functions server is not running'] }));
  req.pipe(forward);
}

let building = false;
let stale = false;
async function rebuild() {
  if (building) {
    stale = true;
    return;
  }
  building = true;
  do {
    stale = false;
    await build();
  } while (stale);
  building = false;
}

let timer;
for (const dir of ['src', 'content']) {
  watch(join(ROOT, dir), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 80);
  });
}

const pathOf = (url) => {
  try {
    return decodeURIComponent(new URL(url, 'http://x').pathname);
  } catch {
    return null;
  }
};
const insideDist = (file) => file.startsWith(DIST + sep);

createServer(async (req, res) => {
  let path = pathOf(req.url);
  if (path === null) return res.writeHead(400).end();
  if (path.startsWith('/api/')) return toFunctions(req, res);
  if (path.endsWith('/')) path += 'index.html';
  let file = join(DIST, path);
  if (!insideDist(file)) return res.writeHead(404).end();
  let status = 200;
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    await stat(file);
  } catch {
    status = 404;
    const locale = path.split('/')[1];
    file = join(DIST, locale && locale.length === 2 ? `${locale}/404.html` : '404.html');
  }
  try {
    const body = await readFile(file);
    res.writeHead(status, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(PORT, HOST, () => console.log(`→ http://localhost:${PORT}/`));
