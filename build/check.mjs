import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { gzipSync } from 'node:zlib';
import { BASE, DIST, INLINE_CODE, ROOT, cspHash, walk } from './shared.mjs';

const fileOf = (url) => join(DIST, url.startsWith(`${BASE}/`) ? url.slice(BASE.length) : url);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LOCALE_LINK = new RegExp(`\\shref="(${escapeRegExp(BASE)}/[a-z]{2}/[^"#]*)`, 'g');
const audit = new Function(`return (\n${await readFile(join(ROOT, 'build/dom-audit.js'), 'utf8')}\n)`)();
const site = JSON.parse(await readFile(join(ROOT, 'content/site.json'), 'utf8'));
const LOCALES = Object.keys(site.locales);

const GZIP_BUDGET = { html: 24_000, firstPartyJs: 30_000, font: 45_000, image: 60_000 };
const HEADER_LINE_MAX = 2000;
const TITLE_LENGTH = { min: 25, max: 70 };
const DESCRIPTION_LENGTH = { min: 90, max: 180 };
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);
const outside = (text, { min, max }) => text.length < min || text.length > max;
const INLINE_HANDLER = /<[^>]+\s(on[a-z]+=|href="javascript:)/i;
const sourcesOf = (csp, directive) => csp.match(new RegExp(`(?:^|; )${directive} ([^;]*)`))?.[1].split(' ') ?? [];

const ENV_FILES = ['.dev.vars', '.cloudflare.env', '.odoo.env'].map((f) => join(ROOT, f)).filter(existsSync);
const SECRET_NAME = /(?:KEY|TOKEN|SECRET)$/;
const SECRET_MIN_LENGTH = 8;
const envs = [process.env, ...(await Promise.all(ENV_FILES.map(async (f) => parseEnv(await readFile(f, 'utf8')))))];
const secrets = envs.flatMap((env) => Object.entries(env)).filter(([name, value]) => SECRET_NAME.test(name) && value.length >= SECRET_MIN_LENGTH);

const problems = [];
const seenMeta = new Map();

function checkIndexing(html, fail) {
  const noindex = /<meta name="robots" content="noindex">/.test(html);
  const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(([, lang, href]) => ({ lang, href }));
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
  if (noindex) {
    if (alternates.length || canonical || /<meta property="og:/.test(html)) fail('noindex page with canonical, hreflang or Open Graph tags');
    return false;
  }
  if (!canonical) fail('missing canonical');
  if (alternates.length !== LOCALES.length + 1) fail(`expected ${LOCALES.length + 1} hreflang alternates, found ${alternates.length}`);
  const defaultHref = alternates.find((a) => a.lang === site.locales[site.defaultLocale].lang)?.href;
  if (alternates.find((a) => a.lang === 'x-default')?.href !== defaultHref) fail('x-default must point to the default-locale page');
  if (!alternates.some((a) => a.href === canonical)) fail('canonical is not one of the hreflang alternates');
  for (const tag of ['og:title', 'og:description', 'og:url', 'og:image', 'og:locale']) if (!html.includes(`<meta property="${tag}" content="`)) fail(`missing ${tag}`);
  return true;
}

function checkSnippet(html, locale, rel, fail) {
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '');
  const description = decode(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
  if (outside(title, TITLE_LENGTH)) fail(`title is ${title.length} chars, expected ${TITLE_LENGTH.min}–${TITLE_LENGTH.max}: ${title}`);
  if (outside(description, DESCRIPTION_LENGTH)) fail(`description is ${description.length} chars, expected ${DESCRIPTION_LENGTH.min}–${DESCRIPTION_LENGTH.max}`);
  for (const [kind, text] of [['title', title], ['description', description]]) {
    const key = `${locale}:${kind}:${text}`;
    if (seenMeta.has(key)) fail(`same ${kind} as ${seenMeta.get(key)}`);
    else seenMeta.set(key, rel);
  }
}
const files = await walk(DIST);
const pages = files.filter((f) => f.endsWith('.html') && f !== join(DIST, 'index.html'));

for (const file of pages) {
  const rel = file.slice(DIST.length);
  const html = await readFile(file, 'utf8');
  const fail = (m) => problems.push(`${rel}: ${m}`);
  const body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
  const elements = [...body.matchAll(/<([a-z][a-z0-9-]*)(\s[^>]*)?>/g)].map(([, tag, attrs = '']) => {
    const a = (n) => attrs.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1];
    return { tag, id: a('id'), component: a('data-component'), cls: a('class') || '' };
  });
  audit(elements).forEach(fail);

  const locale = html.match(/<html[^>]*data-locale="([a-z]+)"/)?.[1];
  if (!LOCALES.includes(locale)) fail('missing data-locale');
  if (!/<title>[^<]+<\/title>/.test(html)) fail('missing <title>');
  if (!/<meta name="description" content="[^"]+"/.test(html)) fail('missing meta description');
  const h1 = (body.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(`expected exactly one <h1>, found ${h1}`);
  if (checkIndexing(html, fail)) checkSnippet(html, locale, rel, fail);
  for (const m of body.matchAll(/<img\s[^>]*>/g)) if (!/\swidth="\d+"/.test(m[0]) || !/\sheight="\d+"/.test(m[0]) || !/\salt="/.test(m[0])) fail(`img without width/height/alt: ${m[0].slice(0, 120)}`);
  const gz = gzipSync(html).length;
  if (gz > GZIP_BUDGET.html) fail(`HTML ${gz} B gzip > budget ${GZIP_BUDGET.html}`);
  const preloaded = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  let js = 0;
  for (const u of preloaded) js += gzipSync(await readFile(fileOf(u))).length;
  if (js > GZIP_BUDGET.firstPartyJs) fail(`preloaded JS ${js} B gzip > budget ${GZIP_BUDGET.firstPartyJs}`);
  for (const m of html.matchAll(/\s(?:src|href)="(\/[^"#?]*)"/g)) {
    const u = m[1];
    if (u.endsWith('/') || u.startsWith('/#')) continue;
    try {
      await stat(fileOf(u));
    } catch {
      fail(`broken reference ${u}`);
    }
  }
  for (const m of body.matchAll(LOCALE_LINK)) {
    try {
      await stat(join(fileOf(m[1]), 'index.html'));
    } catch {
      fail(`broken link ${m[1]}`);
    }
  }
}

for (const f of files) {
  const content = await readFile(f, 'latin1');
  for (const [name, value] of secrets) if (content.includes(value)) problems.push(`${f.slice(DIST.length)}: contains the secret ${name}`);
  const gz = gzipSync(await readFile(f)).length;
  if (f.includes('/fonts/') && gz > GZIP_BUDGET.font) problems.push(`${f.slice(DIST.length)}: font ${gz} B > ${GZIP_BUDGET.font}`);
  if (f.includes('/media/') && gz > GZIP_BUDGET.image) problems.push(`${f.slice(DIST.length)}: image ${gz} B > ${GZIP_BUDGET.image}`);
}

const cspByRule = {};
let rule;
for (const line of (await readFile(join(DIST, '_headers'), 'utf8')).split('\n')) {
  if (line.length > HEADER_LINE_MAX) problems.push(`_headers: line for ${rule} is ${line.length} chars > ${HEADER_LINE_MAX} (Cloudflare limit)`);
  if (!line.startsWith(' ')) rule = line;
  else if (line.startsWith('  Content-Security-Policy: ')) cspByRule[rule] = line.slice('  Content-Security-Policy: '.length);
}
for (const file of files.filter((f) => f.endsWith('.html'))) {
  const rel = file.slice(DIST.length);
  const csp = cspByRule['/*'];
  const html = await readFile(file, 'utf8');
  if (!csp) problems.push(`${rel}: no Content-Security-Policy in _headers`);
  else for (const [, tag, code] of html.matchAll(INLINE_CODE)) if (!sourcesOf(csp, `${tag}-src`).includes(cspHash(code))) problems.push(`${rel}: inline <${tag}> not allowed by the CSP`);
  if (INLINE_HANDLER.test(html)) problems.push(`${rel}: inline event handler or javascript: URL (blocked by the CSP)`);
}

const sitemap = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
for (const [, loc] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
  const path = new URL(loc).pathname;
  if (!existsSync(join(fileOf(path), 'index.html'))) problems.push(`sitemap.xml: ${loc} has no page`);
}
const robots = await readFile(join(DIST, 'robots.txt'), 'utf8');
if (!/^User-agent: \*$/m.test(robots)) problems.push('robots.txt: no rules for every user agent');
if (!existsSync(join(DIST, 'llms.txt'))) problems.push('llms.txt: missing');

const canonicalJson = (text) => JSON.stringify(JSON.parse(text), null, 2) + '\n';
for (const file of ['content/site.json', 'content/catalog.json'].map((f) => join(ROOT, f))) {
  const text = await readFile(file, 'utf8');
  if (text !== canonicalJson(text)) problems.push(`${file.slice(ROOT.length + 1)}: not canonical JSON (2-space JSON.stringify + newline)`);
}

const commentPattern = (file) => (file.endsWith('.css') ? /\/\*/ : /(^|\s)\/[/*]/);
for (const dir of ['src', 'build', 'functions']) {
  for (const file of (await walk(join(ROOT, dir))).filter((f) => /\.(m?js|css)$/.test(f))) {
    const pattern = commentPattern(file);
    (await readFile(file, 'utf8')).split('\n').forEach((line, i) => pattern.test(line) && problems.push(`${file.slice(ROOT.length + 1)}:${i + 1}: comment`));
  }
}

if (problems.length) {
  console.error(`✗ ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ ${pages.length} pages clean (naming, metadata, budget, no comments)`);
