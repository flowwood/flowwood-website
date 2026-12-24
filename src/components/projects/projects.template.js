import { bem, esc, img } from '../../js/bem.js';
import { breadcrumb } from '../../js/fragments.js';

const COVER_SHAPES = ['wide', 'narrow', 'narrow', 'wide'];
const coverShape = (index) => COVER_SHAPES[index % COVER_SHAPES.length];
const MOBILE = '(max-width: 767px)';
export const PHOTO_SIZES = {
  wide: `${MOBILE} calc(100vw - 32px), 53vw`,
  narrow: `${MOBILE} calc(100vw - 32px), 37vw`,
  hero: `${MOBILE} 100vw, 91vw`,
  half: `${MOBILE} calc(100vw - 32px), 45vw`,
  full: `${MOBILE} calc(100vw - 32px), 91vw`,
};
export const coverSizes = (index) => PHOTO_SIZES[coverShape(index)];

const photoAlt = (i18n, p, n) => i18n.t('projects.photoAlt', { title: i18n.loc(p.title), category: i18n.loc(p.category), n, total: p.images.length });

export const slugOf = (p) => p.slug ?? p.id;

export const crumbs = (i18n, p) => [
  { key: 'projects', href: i18n.url('projects'), label: i18n.t('menuBar.projects') },
  { key: 'current', href: i18n.url('projects', i18n.locale, slugOf(p)), label: i18n.loc(p.title) },
];

function card(b, { i18n }, p, index) {
  const key = p.id;
  const shape = coverShape(index);
  return `<li ${b('item', { key, mods: { [shape]: true } })} data-reveal>
    <a ${b('link', { key })} href="${i18n.url('projects', i18n.locale, slugOf(p))}">
      <div ${b('media', { key, cls: 'media', mods: { [shape]: true } })}>${img(p.images[0], { attrs: b('image', { key }), alt: photoAlt(i18n, p, 1), priority: index === 0 ? true : index > 1 && 'low', sizes: coverSizes(index) })}</div>
      <h2 ${b('name', { key, cls: 'product-name' })}>${esc(i18n.loc(p.title))}</h2>
      <p ${b('summary', { key })}>${esc(i18n.loc(p.summary))}</p>
    </a>
  </li>`;
}

function invite({ i18n }) {
  const b = bem('projects');
  const t = (k) => esc(i18n.t(`projects.${k}`));
  return `<aside ${b('invite')} aria-labelledby="${b.id('invite-title')}">
  <h2 ${b('invite-title')}>${t('ctaTitle')}</h2>
  <p ${b('invite-text')}>${t('ctaBody')}</p>
  <a ${b('invite-cta', { cls: 'button button--paper' })} href="${i18n.url('contact')}">${t('ctaButton')} <span ${b('invite-arrow', { cls: 'button__icon button__icon--accent' })} aria-hidden="true">→</span></a>
</aside>`;
}

export function projects(ctx) {
  const { site, i18n } = ctx;
  const b = bem('projects');
  return `<section ${b()} aria-labelledby="${b.id('title')}">
  <header ${b('header')}>
    <h1 ${b('title')}>${esc(i18n.t('projects.title'))}</h1>
    <p ${b('intro')}>${esc(i18n.t('projects.intro'))}</p>
  </header>
  <ol ${b('grid')}>
    ${site.projects.map((p, i) => card(b, ctx, p, i)).join('')}
  </ol>
</section>
${invite(ctx)}`;
}

const STEPS = ['request', 'design', 'result'];

function story(b, i18n, p) {
  return `<ol ${b('story')}>
    ${STEPS.map((s) => `<li ${b('step', { key: s })}><h2 ${b('step-title', { key: s, cls: 'eyebrow' })}>${esc(i18n.t(`projects.${s}`))}</h2><p ${b('step-text', { key: s })}>${esc(i18n.loc(p.story[s]))}</p></li>`).join('')}
  </ol>`;
}

function gallery(b, i18n, p) {
  const rest = p.images.slice(1);
  if (!rest.length) return '';
  const sizes = (i) => (rest.length % 2 && i === rest.length - 1 ? PHOTO_SIZES.full : PHOTO_SIZES.half);
  return `<section ${b('gallery')} aria-labelledby="${b.id('gallery-title')}">
    <h2 ${b('gallery-title', { cls: 'eyebrow' })}>${esc(i18n.t('projects.gallery'))}</h2>
    <ul ${b('photos')}>
      ${rest.map((image, i) => `<li ${b('photo', { key: i + 2, cls: 'media' })}>${img(image, { attrs: b('photo-image', { key: i + 2 }), alt: photoAlt(i18n, p, i + 2), sizes: sizes(i) })}</li>`).join('')}
    </ul>
  </section>`;
}

function next(b, i18n, list, index) {
  const p = list[(index + 1) % list.length];
  return `<nav ${b('more')} aria-label="${esc(i18n.t('projects.next'))}">
    <a ${b('next')} href="${i18n.url('projects', i18n.locale, slugOf(p))}">
      <span ${b('next-label', { cls: 'eyebrow' })}>${esc(i18n.t('projects.next'))}</span>
      <span ${b('next-name', { cls: 'product-name' })}>${esc(i18n.loc(p.title))} <span ${b('next-arrow')} aria-hidden="true">→</span></span>
    </a>
    <div ${b('links')}>
      <a ${b('all', { cls: 'link hit' })} href="${i18n.url('projects')}">${esc(i18n.t('projects.all'))}</a>
      <a ${b('shop', { cls: 'link hit' })} href="${i18n.url('shop')}">${esc(i18n.t('projects.shop'))}</a>
    </div>
  </nav>`;
}

function facts(b, i18n, p) {
  const rows = [
    ['place', p.place],
    ['year', p.year],
    ['duration', i18n.loc(p.duration)],
    ['materials', p.materials?.map((m) => i18n.loc(m)).join(', ')],
    ['scope', i18n.loc(p.scope)],
  ].filter(([, value]) => value);
  if (!rows.length) return '';
  return `<dl ${b('facts')} aria-label="${esc(i18n.t('projects.facts'))}">
      ${rows.map(([key, value]) => `<div ${b('fact', { key })}><dt ${b('fact-term', { key, cls: 'eyebrow' })}>${esc(i18n.t(`projects.${key}`))}</dt><dd ${b('fact-value', { key })}>${esc(value)}</dd></div>`).join('')}
    </dl>`;
}

export function project(ctx, p) {
  const { site, i18n } = ctx;
  const b = bem('projects');
  const index = site.projects.indexOf(p);
  const detail = { detail: true };
  const trail = crumbs(i18n, p);
  return `<article ${b('', { mods: detail })} aria-labelledby="${b.id('title')}">
  <header ${b('header', { mods: detail })}>
    ${breadcrumb(b, i18n, trail)}
    <h1 ${b('title', { cls: 'product-name', mods: detail })}>${esc(i18n.loc(p.title))}</h1>
    <p ${b('intro')}>${esc(i18n.loc(p.summary))}</p>
    ${facts(b, i18n, p)}
  </header>
  <div ${b('hero', { cls: 'media' })}>${img(p.images[0], { attrs: b('hero-image'), alt: photoAlt(i18n, p, 1), priority: true, sizes: PHOTO_SIZES.hero })}</div>
  ${story(b, i18n, p)}
  ${gallery(b, i18n, p)}
  ${next(b, i18n, site.projects, index)}
</article>
${invite(ctx)}`;
}
