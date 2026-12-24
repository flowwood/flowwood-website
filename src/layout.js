import { bem, esc, srcset } from './js/bem.js';
import { menuBar } from './components/menu-bar/menu-bar.template.js';
import { footer, isKnown } from './components/footer/footer.template.js';
import { customSize } from './components/custom-size/custom-size.template.js';

const icon = (token) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${token('c-sidebar')}"/>` +
      `<path d="M8 24V8h8M8 15.5h6" fill="none" stroke="${token('c-paper')}" stroke-width="3.2"/>` +
      `<path d="M16.5 15l2.4 8.5 2.4-6.5 2.4 6.5 2.4-8.5" fill="none" stroke="${token('c-accent')}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  )}`;

const SCHEMA = 'https://schema.org';

const localizedMeta = (i18n, meta) => ({ title: i18n.loc(meta.title), description: i18n.loc(meta.description) });

export const absolute = (site, src) => (/^https?:/.test(src) ? src : `${site.origin}${src}`);
export const orgRef = (site) => ({ '@id': `${site.origin}${site.basePath}/#org` });

export function organization({ site, catalog, i18n }) {
  const { contact } = site;
  const address = isKnown(contact.address) ? contact.address : contact.city && { '@type': 'PostalAddress', addressLocality: contact.city };
  return {
    '@type': ['Organization', 'HomeAndConstructionBusiness'],
    ...orgRef(site),
    name: site.name,
    url: absolute(site, i18n.url('home')),
    ...(site.logo && { logo: absolute(site, site.logo.src) }),
    image: absolute(site, site.home.brandImage.src),
    email: contact.email,
    telephone: contact.phone.replace(/\s/g, ''),
    founder: { '@type': 'Person', name: contact.founder },
    ...(contact.founded && { foundingDate: String(contact.founded) }),
    ...(address && { address }),
    ...(isKnown(contact.enterpriseNumber) && { vatID: `BE${contact.enterpriseNumber.replace(/\D/g, '')}` }),
    areaServed: catalog.data.delivery.countries.map((c) => ({ '@type': 'Country', name: c.code })),
    sameAs: site.socials.map((s) => s.href),
  };
}

export const webSite = ({ site, i18n, locale }) => ({
  '@type': 'WebSite',
  '@id': `${site.origin}${site.basePath}/#website`,
  url: absolute(site, i18n.url('home')),
  name: site.name,
  inLanguage: site.locales[locale].lang,
  publisher: orgRef(site),
});

export const breadcrumbList = (site, crumbs) => ({
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: absolute(site, c.href) })),
});

const jsonLd = (nodes) => (nodes.length ? `<script type="application/ld+json">${JSON.stringify({ '@context': SCHEMA, '@graph': nodes }).replace(/</g, '\\u003c')}</script>` : '');

function socialTags(ctx, meta, image, url) {
  const { site, locale } = ctx;
  const tag = (attr, name, content) => `<meta ${attr}="${name}" content="${esc(content)}">`;
  const others = Object.keys(site.locales).filter((l) => l !== locale);
  return [
    tag('property', 'og:type', meta.type || 'website'),
    tag('property', 'og:site_name', site.name),
    tag('property', 'og:title', meta.title),
    tag('property', 'og:description', meta.description),
    tag('property', 'og:url', url),
    tag('property', 'og:locale', site.locales[locale].ogLocale),
    ...others.map((l) => tag('property', 'og:locale:alternate', site.locales[l].ogLocale)),
    tag('property', 'og:image', absolute(site, image.src)),
    tag('property', 'og:image:width', image.width),
    tag('property', 'og:image:height', image.height),
    tag('name', 'twitter:card', 'summary_large_image'),
  ].join('\n');
}

function indexTags(ctx, page, meta, image) {
  const { site, i18n, locale } = ctx;
  if (page.index === false) return '<meta name="robots" content="noindex">';
  const url = absolute(site, i18n.url(page.route, locale, ctx.slug));
  return [
    `<link rel="canonical" href="${esc(url)}">`,
    ...i18n.alternates(page.route, ctx.slug).map((a) => `<link rel="alternate" hreflang="${esc(a.lang)}" href="${esc(absolute(site, a.href))}">`),
    `<link rel="alternate" hreflang="x-default" href="${esc(absolute(site, i18n.url(page.route, site.defaultLocale, ctx.slug)))}">`,
    socialTags(ctx, meta, image, url),
  ].join('\n');
}

export function layout(ctx, page) {
  const { site, i18n, locale, token } = ctx;
  const meta = typeof page.meta === 'function' ? page.meta(ctx) : localizedMeta(i18n, site.meta[page.meta || page.route]);
  const b = bem('app');
  const lcp = page.lcp?.(ctx);
  const structured = [meta.jsonLd, page.jsonLd?.(ctx)].flat().filter(Boolean);
  return `<!doctype html>
<html lang="${site.locales[locale].lang}" data-locale="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<meta name="theme-color" content="${token('c-sidebar')}">
<link rel="icon" href="${icon(token)}">
${indexTags(ctx, page, meta, lcp || site.home.brandImage)}
${jsonLd(structured)}
<!--fonts-->
${lcp ? `<link rel="preload" as="image" href="${esc(lcp.src)}"${lcp.variants ? ` imagesrcset="${srcset(lcp)}" imagesizes="${esc(lcp.sizes)}"` : ''} fetchpriority="high">` : ''}
<!--head-->
</head>
<body ${b()} data-path="">
<a ${b('skip', { cls: 'visually-hidden' })} href="#${b.id('main')}">${esc(i18n.t('menuBar.skip'))}</a>
${menuBar(ctx)}
<main ${b('main')} tabindex="-1">
${page.render(ctx)}
</main>
${footer(ctx)}
${page.customSize ? customSize(ctx) : ''}
</body>
</html>`;
}
