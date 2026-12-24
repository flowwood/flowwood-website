import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BASE, DIST, INLINE_CODE, ROOT, cspHash, walk } from './shared.mjs';

import { createI18n, LOCALE_STORAGE_KEY } from '../src/js/i18n.js';
import { bem, esc } from '../src/js/bem.js';
import { createCatalog } from '../src/js/catalog.js';
import { createValidator } from '../src/js/schema.js';
import { layout } from '../src/layout.js';
import { MAX_IMAGE_EDGE, PRODUCT_MEDIA, imageSize, readProducts } from './products.mjs';
import { tokensOf } from './odoo-documents.mjs';
import home from '../src/pages/home.js';
import shop from '../src/pages/shop.js';
import about from '../src/pages/about.js';
import cart from '../src/pages/cart.js';
import contact from '../src/pages/contact.js';
import checkout from '../src/pages/checkout.js';
import order from '../src/pages/order.js';
import notFound from '../src/pages/not-found.js';
import product from '../src/pages/product.js';
import { terms, privacy } from '../src/pages/legal.js';
import { projects, project } from '../src/pages/projects.js';
import { availability } from '../src/components/product/product.template.js';
import { faqItems } from '../src/components/faq/faq.template.js';
import { isKnown } from '../src/components/footer/footer.template.js';

const SRC = join(ROOT, 'src');
const PAGES = [home, shop, projects, about, cart, contact, checkout, order, terms, privacy, product, project];
const PRERENDER_ONLY_PRODUCT_FIELDS = ['materials', 'care', 'availability', 'related', 'heroImage'];
const MEDIA = join(ROOT, 'content/media');
const PRODUCT_MEDIA_URL = '/media/products/';
const PRELOADED_FONTS = ['/fonts/jost.woff2', '/fonts/ibm-plex-sans.woff2'];
const IMMUTABLE_PATHS = ['/js/*', '/components/*', '/fonts/*', '/media/*'];
const INDEXABLE = process.env.SITE_INDEX !== 'false';
const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'ClaudeBot', 'Claude-SearchBot', 'Google-Extended', 'Applebot-Extended'];
const LLMS_LOCALE = 'en';
const LAZY_CSS_BLOCKS = ['custom-size'];
const PRECACHED_ROUTES = ['home', 'shop', 'cart', 'checkout'];
const MEDIA_VARIANT = /-(\d+)w(\.[a-z0-9]+)$/;
const posix = (p) => p.split(sep).join('/');
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);
const hashed = (url, h) => url.replace(/(\.[a-z0-9]+)$/i, `.${h}$1`);

const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));

const CLOUDFLARE_ENV = join(ROOT, '.cloudflare.env');
if (existsSync(CLOUDFLARE_ENV)) process.loadEnvFile(CLOUDFLARE_ENV);

const siteSource = await readJson('content/site.json');
const odoo = await readProducts();
const site = withHome(siteSource, odoo.home);
const ORIGIN = (process.env.SITE_ORIGIN || site.origin).replace(/\/+$/, '');
const atBase = (path) => `${BASE}${path}`;
const withoutBase = (url) => url.slice(BASE.length);
const catalogSource = await readJson('content/catalog.json');
const LOCALES = Object.keys(site.locales);

function withHome(site, home) {
  return { ...site, home: { ...site.home, hero: { ...site.home.hero, products: home.hero }, collection: { products: home.collection } } };
}

const resolveImage = ({ file, position }) => ({ src: `${PRODUCT_MEDIA_URL}${file}`, ...(position && { position }) });

function withResolvedImages(catalog) {
  const resolveProduct = (p) => ({
    ...p,
    image: resolveImage(p.image),
    ...(p.altImage && { altImage: resolveImage(p.altImage) }),
    ...(p.heroImage && { heroImage: resolveImage(p.heroImage) }),
  });
  return { ...catalog, products: catalog.products.map(resolveProduct) };
}

const catalogData = withResolvedImages({ ...catalogSource, products: odoo.products });

const hashedUrlOf = new Map();
const browserSourceOf = new Map();
const pageUrls = [];
const sitemapEntries = [];
const precachedPages = {};
const report = [];

function validateLocales(node, path) {
  if (Array.isArray(node)) return node.forEach((v, i) => validateLocales(v, `${path}[${i}]`));
  if (!node || typeof node !== 'object') return;
  const keys = Object.keys(node);
  const isTranslatable = keys.some((k) => LOCALES.includes(k));
  if (isTranslatable && !keys.every((k) => LOCALES.includes(k) || k.startsWith('$'))) return keys.forEach((k) => validateLocales(node[k], `${path}.${k}`));
  if (isTranslatable) {
    const missing = LOCALES.filter((l) => !(l in node));
    if (missing.length) throw new Error(`content: ${path} is missing locale(s) ${missing.join(', ')}`);
  }
  keys.forEach((k) => validateLocales(node[k], `${path}.${k}`));
}

async function validateSchemas() {
  for (const [name, data] of [['site', siteSource], ['catalog', catalogSource]]) {
    const errors = createValidator(await readJson(`content/schema/${name}.schema.json`))(data);
    if (errors.length) throw new Error(`content: ${name}.json\n  ${errors.join('\n  ')}`);
  }
}

function validateContent() {
  validateLocales(site.ui, 'site.ui');
  validateLocales(site.meta, 'site.meta');
  validateLocales(site.projects, 'site.projects');
  validateLocales(site.faq, 'site.faq');
  validateLocales(catalogData.products, 'catalog.products');
  validateLocales(catalogData.collections, 'catalog.collections');
  for (const page of PAGES) for (const l of LOCALES) if (site.routes[page.route]?.[l] == null) throw new Error(`content: route ${page.route} has no ${l} slug`);
  const ids = new Set(catalogData.products.map((p) => p.id));
  const refs = catalogData.collections.flatMap((c) => c.items.map((i) => i.product));
  for (const r of refs) if (!ids.has(r)) throw new Error(`content: unknown product "${r}"`);
}

async function writeHashed(publicUrl, body) {
  const out = hashed(publicUrl, hash(body));
  await mkdir(dirname(join(DIST, out)), { recursive: true });
  await writeFile(join(DIST, out), body);
  hashedUrlOf.set(publicUrl, atBase(out));
  return out;
}

const emit = async (file, publicUrl) => writeHashed(publicUrl, await readFile(file));

const isMediaImage = (node) => node && typeof node === 'object' && typeof node.src === 'string' && node.src.startsWith('/media/');

function mediaImages(node, found = []) {
  if (isMediaImage(node)) found.push(node);
  if (node && typeof node === 'object') Object.values(node).forEach((v) => mediaImages(v, found));
  return found;
}

const mediaFile = (src) => (src.startsWith(PRODUCT_MEDIA_URL) ? join(PRODUCT_MEDIA, src.slice(PRODUCT_MEDIA_URL.length)) : join(ROOT, 'content', src));

async function mediaSize(src) {
  const size = imageSize(await readFile(mediaFile(src)), src.split('.').pop());
  if (!size) throw new Error(`content: ${src} is not a readable ${src.split('.').pop()} image`);
  if (!src.endsWith('.svg') && Math.max(size.width, size.height) > MAX_IMAGE_EDGE) throw new Error(`content: ${src} is ${size.width}×${size.height}, over ${MAX_IMAGE_EDGE}px`);
  return size;
}

const variantsOf = (src, files) => files.filter((u) => u.replace(MEDIA_VARIANT, '$2') === src && MEDIA_VARIANT.test(u));

async function measureMedia(images, files) {
  const sizes = new Map();
  for (const src of new Set(images.map((i) => i.src))) {
    const variants = [];
    for (const v of variantsOf(src, files)) variants.push({ src: v, width: (await mediaSize(v)).width });
    sizes.set(src, { ...(await mediaSize(src)), ...(variants.length && { variants: variants.sort((a, b) => a.width - b.width) }) });
  }
  for (const image of images) Object.assign(image, sizes.get(image.src));
  return [...sizes].flatMap(([src, size]) => [src, ...(size.variants || []).map((v) => v.src)]);
}

async function emitMedia(sources) {
  const urlOfContent = new Map();
  for (const src of sources) {
    const bytes = await readFile(mediaFile(src));
    const h = hash(bytes);
    if (urlOfContent.has(h)) hashedUrlOf.set(src, urlOfContent.get(h));
    else urlOfContent.set(h, atBase(await writeHashed(src, bytes)));
  }
}

async function hashStaticAssets() {
  for (const f of await walk(join(SRC, 'fonts'))) await emit(f, `/fonts/${posix(relative(join(SRC, 'fonts'), f))}`);
  const files = (await walk(MEDIA)).map((f) => `/media/${posix(relative(MEDIA, f))}`);
  const used = await measureMedia(mediaImages([catalogData, site]), files);
  await emitMedia(used);
  const unused = files.filter((u) => !used.includes(u));
  if (unused.length) console.warn(`unused media (not shipped): ${unused.join(', ')}`);
}

function withHashedMedia(node) {
  if (typeof node === 'string') return hashedUrlOf.get(node) || node;
  if (Array.isArray(node)) return node.map(withHashedMedia);
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, withHashedMedia(v)]));
  return node;
}

function localize(node, l) {
  if (Array.isArray(node)) return node.map((v) => localize(v, l));
  if (node && typeof node === 'object') {
    if (LOCALES.every((x) => x in node)) return node[l];
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, localize(v, l)]));
  }
  return node;
}

const withoutPrerenderOnlyFields = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !PRERENDER_ONLY_PRODUCT_FIELDS.includes(k)));

const emitModule = (publicUrl, value) => writeHashed(publicUrl, `export default ${JSON.stringify(value)};\n`);

async function emitDataModules(content, catalogContent) {
  const browserCatalog = { ...catalogContent, products: catalogContent.products.map(withoutPrerenderOnlyFields) };
  await emitModule('/data/catalog.js', browserCatalog);
  await writeFile(join(DIST, 'data/catalog.json'), JSON.stringify(browserCatalog));
  for (const l of LOCALES) await emitModule(`/data/site.${l}.js`, { basePath: BASE, locales: content.locales, routes: content.routes, ui: localize(content.ui, l) });
}

const importsOf = (url) => [...(browserSourceOf.get(url) || '').matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => new URL(m[1], `http://x${url}`).pathname);

function importClosure(urls) {
  const seen = new Set();
  const visit = (u) => {
    if (seen.has(u) || !browserSourceOf.has(u)) return;
    seen.add(u);
    importsOf(u).forEach(visit);
  };
  urls.forEach(visit);
  return [...seen];
}

const isComponentEntry = (u) => /^\/components\/([a-z0-9-]+)\/\1\.js$/.test(u);

async function hashBrowserJs() {
  const dirs = ['js', 'components', 'pages'];
  const sources = [...(await Promise.all(dirs.map((d) => walk(join(SRC, d))))).flat(), join(SRC, 'layout.js')].filter((f) => f.endsWith('.js'));
  for (const f of sources) browserSourceOf.set(`/${posix(relative(SRC, f))}`, await readFile(f, 'utf8'));
  const entries = ['/js/app.js', ...[...browserSourceOf.keys()].filter(isComponentEntry)];
  for (const u of importClosure(entries)) await emit(join(SRC, u), u);
}

const minifyCss = (css) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .replace(/url\((\/(?:fonts|media)\/[^)]+)\)/g, (m, u) => `url(${hashedUrlOf.get(u) || u})`)
    .trim();
const minifyHtml = (html) => html.replace(/>\s*\n\s*</g, '><').replace(/\n\s*/g, ' ');

const cssCache = new Map();
async function blockCss(block) {
  if (!cssCache.has(block)) {
    const file = block === 'base' ? join(SRC, 'css/base.css') : join(SRC, 'components', block, `${block}.css`);
    cssCache.set(block, existsSync(file) ? minifyCss(await readFile(file, 'utf8')) : '');
  }
  return cssCache.get(block);
}

const blocksIn = (html, page) => [...new Set([...html.matchAll(/data-component="([a-z0-9-]+)"/g)].map((m) => m[1]).concat(page.blocks || []))].sort();

async function emitLazyCss() {
  for (const b of LAZY_CSS_BLOCKS) await writeHashed(`/components/${b}/${b}.css`, await blockCss(b));
}

const withLazyStyles = (html) =>
  LAZY_CSS_BLOCKS.reduce(
    (out, b) => out.replace(new RegExp(`<[a-z][a-z0-9-]*\\s[^>]*data-component="${b}"`), (tag) => `<link rel="stylesheet" href="${hashedUrlOf.get(`/components/${b}/${b}.css`)}" ${bem(b)('stylesheet')}>${tag}`),
    html,
  );

async function inlineStyles(blocks) {
  const styles = [];
  for (const b of ['base', ...blocks.filter((b) => !LAZY_CSS_BLOCKS.includes(b))]) {
    const css = await blockCss(b);
    if (css) styles.push(`<style data-block="${b}">${css}</style>`);
  }
  return styles;
}

const upgradedElementScripts = (html, blocks) => blocks.filter((b) => html.includes(`<fw-${b} `)).map((b) => `/components/${b}/${b}.js`).filter((u) => browserSourceOf.has(u));
const usesPageData = (scripts) => importClosure(scripts).some((u) => /\bpage\(\)/.test(browserSourceOf.get(u)) && !u.endsWith('/element.js'));
const idleDataModules = (scripts, locale) => (usesPageData(scripts) ? ['/data/catalog.js', `/data/site.${locale}.js`] : []);
const fontPreloads = () => PRELOADED_FONTS.map((f) => `<link rel="preload" href="${hashedUrlOf.get(f)}" as="font" type="font/woff2" crossorigin>`).join('');

async function headFor(html, page, locale, importMap) {
  const blocks = blocksIn(html, page);
  const scripts = upgradedElementScripts(html, blocks);
  return [
    ...(await inlineStyles(blocks)),
    `<script type="importmap">${importMap}</script>`,
    ...importClosure(['/js/app.js', ...scripts]).map((u) => `<link rel="modulepreload" href="${hashedUrlOf.get(u)}">`),
    ...idleDataModules(scripts, locale).map((u) => `<link rel="prefetch" href="${hashedUrlOf.get(u)}">`),
    `<script type="module" src="${hashedUrlOf.get('/js/app.js')}"></script>`,
  ].join('');
}

async function renderPage({ content, catalog, token, importMap }, page, locale, outFile, { path, item = '', slug = item } = {}) {
  const i18n = createI18n(content, locale);
  const ctx = { site: content, catalog, i18n, locale, token, route: page.route, item, slug, current: page.current ?? page.route };
  const shell = withLazyStyles(layout(ctx, page));
  const html = minifyHtml(
    shell
      .replace('<!--head-->', await headFor(shell, page, locale, importMap))
      .replace('<!--fonts-->', fontPreloads())
      .replace(/ data-path="[^"]*"/, ` data-path="${path}"`),
  );
  await mkdir(dirname(join(DIST, outFile)), { recursive: true });
  await writeFile(join(DIST, outFile), html);
  report.push([outFile, html.length, gzipSync(html).length]);
}

async function renderAllPages(build) {
  const { content, catalog } = build;
  for (const locale of LOCALES) {
    const i18n = createI18n(content, locale);
    for (const page of PAGES) {
      const items = page.items ? page.items({ catalog, site: content }).map((p) => ({ item: p.id, slug: p.slug ?? p.id })) : [{ item: '' }];
      for (const { item, slug } of items) {
        const url = i18n.url(page.route, locale, slug);
        pageUrls.push(url);
        if (page.index !== false) sitemapEntries.push({ url, alternates: i18n.alternates(page.route, slug) });
        if (!item && PRECACHED_ROUTES.includes(page.route)) (precachedPages[locale] ||= []).push(url);
        await renderPage(build, page, locale, `${withoutBase(url)}index.html`, { path: url, item, slug });
      }
    }
    await renderPage(build, notFound, locale, `/${locale}/404.html`, { path: atBase(`/${locale}/404`) });
    precachedPages[locale].push(atBase(`/${locale}/404.html`));
  }
  await cp(join(DIST, `${site.defaultLocale}/404.html`), join(DIST, '404.html'));
}

async function writeRootRedirect() {
  const pattern = LOCALES.join('|');
  const home = site.meta.home;
  const localeLink = (l) => `<li><a href="${atBase(`/${l}/`)}" hreflang="${site.locales[l].lang}" lang="${site.locales[l].lang}">${esc(site.locales[l].label)}</a></li>`;
  await writeFile(
    join(DIST, 'index.html'),
    `<!doctype html><html lang="${site.locales[site.defaultLocale].lang}"><head><meta charset="utf-8"><title>${esc(home.title[site.defaultLocale])}</title><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="description" content="${esc(home.description[site.defaultLocale])}">` +
      LOCALES.map((l) => `<link rel="alternate" hreflang="${site.locales[l].lang}" href="${ORIGIN}${atBase(`/${l}/`)}">`).join('') +
      `<link rel="alternate" hreflang="x-default" href="${ORIGIN}${atBase(`/${site.defaultLocale}/`)}">` +
      `<script>var l;try{l=localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)})}catch(e){}if(!/^(${pattern})$/.test(l||''))l='${site.defaultLocale}';location.replace(${JSON.stringify(atBase('/'))}+l+'/')</script>` +
      `<noscript><meta http-equiv="refresh" content="0;url=${atBase(`/${site.defaultLocale}/`)}"></noscript></head>` +
      `<body><h1>${esc(site.name)}</h1><p>${esc(home.description[site.defaultLocale])}</p><ul>${LOCALES.map(localeLink).join('')}</ul></body></html>`,
  );
}

async function writeSitemap() {
  const link = (a) => `<xhtml:link rel="alternate" hreflang="${esc(a.lang)}" href="${esc(ORIGIN + a.href)}"/>`;
  const entry = ({ url, alternates }) => {
    const xDefault = alternates.find((a) => a.locale === site.defaultLocale);
    return `<url><loc>${esc(ORIGIN + url)}</loc>${alternates.map(link).join('')}${link({ lang: 'x-default', href: xDefault.href })}</url>`;
  };
  await writeFile(
    join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sitemapEntries.map(entry).join('\n')}\n</urlset>\n`,
  );
}

function privatePaths(content) {
  const routes = PAGES.filter((p) => p.index === false).map((p) => p.route);
  const pages = routes.flatMap((route) => LOCALES.map((l) => createI18n(content, l).url(route, l)));
  return [atBase('/api/'), ...new Set(pages)];
}

async function writeRobots(content) {
  const rules = INDEXABLE ? ['Allow: /', ...privatePaths(content).map((p) => `Disallow: ${p}`)] : ['Disallow: /'];
  const sitemap = INDEXABLE ? ['', `Sitemap: ${ORIGIN}${atBase('/sitemap.xml')}`] : [];
  const agents = INDEXABLE ? ['*', ...AI_CRAWLERS] : ['*'];
  await writeFile(join(DIST, 'robots.txt'), [...agents.map((a) => `User-agent: ${a}`), ...rules, ...sitemap, ''].join('\n'));
}

function llmsProduct(ctx, p) {
  const { catalog, i18n } = ctx;
  const sizes = catalog.isSized(p)
    ? `Heights: ${p.sizing.heights.map((height) => `${height} cm ${i18n.money(catalog.price(catalog.defaults(p, { height })))}`).join(', ')}; also made to measure`
    : `Size: ${i18n.loc(p.dimensions)}; ${i18n.money(p.pricing.fixed)}`;
  const finishes = p.finishes.map((f) => i18n.loc(f.name)).join(', ');
  const nl = createI18n(ctx.site, site.defaultLocale).url('shop', site.defaultLocale, p.id);
  return `- [${p.name}](${ORIGIN}${i18n.url('shop', LLMS_LOCALE, p.id)}) (Dutch: ${ORIGIN}${nl}): ${i18n.loc(p.summary)}. Finishes: ${finishes}. ${sizes}. ${availability(ctx, p)}.`;
}

async function writeLlmsTxt({ content, catalog }) {
  const i18n = createI18n(content, LLMS_LOCALE);
  const ctx = { site: content, catalog, i18n, locale: LLMS_LOCALE };
  const url = (route, l = LLMS_LOCALE, item) => `${ORIGIN}${createI18n(content, l).url(route, l, item)}`;
  const { contact } = content;
  const lines = [
    `# ${site.name}`,
    '',
    `> ${i18n.loc(site.meta.home.description)}`,
    '',
    i18n.t('brand.body')[0],
    '',
    '## Contact',
    `- Email: ${contact.email}`,
    `- Phone: ${contact.phone}`,
    ...(isKnown(contact.address) ? [`- Address: ${contact.address}`] : []),
    `- Contact page: ${url('contact')} (Dutch: ${url('contact', site.defaultLocale)})`,
    '',
    '## Products',
    ...catalog.data.products.map((p) => llmsProduct(ctx, p)),
    '',
    '## Custom sizes, delivery and returns',
    ...faqItems(ctx).map((q) => `- ${q.question} ${q.answer}`),
    `- Full terms: ${url('terms')}`,
    '',
    '## Projects',
    ...content.projects.map((p) => `- [${i18n.loc(p.title)}](${url('projects', LLMS_LOCALE, p.slug ?? p.id)}): ${i18n.loc(p.summary)}`),
    '',
    '## Languages',
    ...LOCALES.map((l) => `- ${site.locales[l].label}: ${url('home', l)}`),
    '',
  ];
  await writeFile(join(DIST, 'llms.txt'), lines.join('\n'));
}

async function writeServiceWorker() {
  const source = await readFile(join(SRC, 'sw.js'), 'utf8');
  const assets = [...new Set(hashedUrlOf.values())];
  const swVersion = hash(JSON.stringify(assets));
  await writeFile(
    join(DIST, 'sw.js'),
    source.replace("'__VERSION__'", JSON.stringify(swVersion)).replace("'__PAGES__'", JSON.stringify(precachedPages)).replace("'__ASSETS__'", JSON.stringify(assets)),
  );
  return swVersion;
}

const TURNSTILE = 'https://challenges.cloudflare.com';
const ADDRESS_LOOKUPS = 'https://nominatim.openstreetmap.org https://photon.komoot.io';
const UNUSED_FEATURES = ['accelerometer', 'bluetooth', 'camera', 'display-capture', 'geolocation', 'gyroscope', 'hid', 'magnetometer', 'microphone', 'midi', 'payment', 'serial', 'usb'];

async function inlineCodeHashes() {
  const hashes = { script: new Set(), style: new Set() };
  const pages = (await walk(DIST)).filter((f) => f.endsWith('.html'));
  for (const f of pages) for (const [, tag, code] of (await readFile(f, 'utf8')).matchAll(INLINE_CODE)) hashes[tag].add(cspHash(code));
  return { script: [...hashes.script].sort().join(' '), style: [...hashes.style].sort().join(' ') };
}

async function publicCsp() {
  const { script, style } = await inlineCodeHashes();
  return [
    "default-src 'self'",
    `script-src 'self' ${script} ${TURNSTILE}`,
    `style-src 'self' ${style}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ${ADDRESS_LOOKUPS} ${TURNSTILE}`,
    `frame-src ${TURNSTILE}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const hashedDataModules = () => [...hashedUrlOf.values()].filter((u) => withoutBase(u).startsWith('/data/')).map(withoutBase);

async function writeHeaders() {
  const immutable = '  Cache-Control: public, max-age=31536000, immutable';
  await writeFile(
    join(DIST, '_headers'),
    [
      '/*',
      `  Content-Security-Policy: ${await publicCsp()}`,
      '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
      `  Permissions-Policy: ${UNUSED_FEATURES.map((f) => `${f}=()`).join(', ')}`,
      '  Cross-Origin-Opener-Policy: same-origin',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      ...(INDEXABLE ? [] : ['  X-Robots-Tag: noindex']),
      ...[...IMMUTABLE_PATHS, ...hashedDataModules()].flatMap((p) => [p, immutable]),
      '/sw.js',
      '  Cache-Control: no-cache',
      '',
    ].join('\n'),
  );
}

function printReport(version) {
  const pad = (s, n) => String(s).padStart(n);
  console.log('page'.padEnd(34), pad('bytes', 8), pad('gzip', 7));
  for (const [f, b, g] of report) console.log(f.padEnd(34), pad(b, 8), pad(g, 7));
  console.log(`\n${pageUrls.length} pages, ${hashedUrlOf.size} hashed assets, sw ${version}`);
}

const importMapOf = () => JSON.stringify({ imports: Object.fromEntries([...hashedUrlOf].filter(([u]) => u.endsWith('.js')).map(([u, url]) => [atBase(u), url])) });

async function main() {
  await validateSchemas();
  validateContent();
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await hashStaticAssets();
  await emitLazyCss();
  const content = { ...withHashedMedia(site), origin: ORIGIN, basePath: BASE };
  const catalogContent = withHashedMedia(catalogData);
  await emitDataModules(content, catalogContent);
  await hashBrowserJs();
  const build = { content, catalog: createCatalog(catalogContent), token: await tokensOf(ROOT), importMap: importMapOf() };
  await renderAllPages(build);
  await writeRootRedirect();
  await writeSitemap();
  await writeRobots(content);
  await writeLlmsTxt(build);
  const version = await writeServiceWorker();
  await writeHeaders();
  printReport(version);
}

await main();
