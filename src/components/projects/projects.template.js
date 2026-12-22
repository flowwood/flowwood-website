import { bem, esc, img } from '../../js/bem.js';

const number = (index) => String(index + 1).padStart(2, '0');
const COVER_SHAPES = ['wide', 'narrow', 'narrow', 'wide'];
const coverShape = (index) => COVER_SHAPES[index % COVER_SHAPES.length];

const photoAlt = (i18n, p, n) => i18n.t('projects.photoAlt', { title: i18n.loc(p.title), n, total: p.images.length });

const meta = (b, i18n, p, key) =>
  `<p ${b('meta', { key })}>${esc(i18n.loc(p.category))} · ${esc(i18n.t('projects.photos', { n: p.images.length }))}</p>`;

function card(b, { i18n }, p, index) {
  const key = p.id;
  const shape = coverShape(index);
  return `<li ${b('item', { key, mods: { [shape]: true } })} data-reveal>
    <a ${b('link', { key })} href="${i18n.url('projects', i18n.locale, p.id)}">
      <div ${b('media', { key, cls: 'media', mods: { [shape]: true } })}>${img(p.images[0], { attrs: b('image', { key }), alt: photoAlt(i18n, p, 1), priority: index === 0 ? true : index > 1 && 'low' })}</div>
      <div ${b('caption', { key })}>
        <h2 ${b('name', { key, cls: 'product-name' })}><span ${b('number', { key })}>${number(index)}</span>${esc(i18n.loc(p.title))}</h2>
        ${meta(b, i18n, p, key)}
      </div>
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
    <div ${b('heading')}>
      <p ${b('eyebrow', { cls: 'eyebrow' })}>${esc(i18n.t('menuBar.projects'))}</p>
      <h1 ${b('title')}>${esc(i18n.t('projects.title'))}</h1>
    </div>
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
  return `<section ${b('gallery')} aria-labelledby="${b.id('gallery-title')}">
    <h2 ${b('gallery-title', { cls: 'eyebrow' })}>${esc(i18n.t('projects.gallery'))}</h2>
    <ul ${b('photos')}>
      ${rest.map((image, i) => `<li ${b('photo', { key: i + 2, cls: 'media' })}>${img(image, { attrs: b('photo-image', { key: i + 2 }), alt: photoAlt(i18n, p, i + 2) })}</li>`).join('')}
    </ul>
  </section>`;
}

function next(b, i18n, list, index) {
  const p = list[(index + 1) % list.length];
  return `<nav ${b('more')} aria-label="${esc(i18n.t('projects.next'))}">
    <a ${b('next')} href="${i18n.url('projects', i18n.locale, p.id)}">
      <span ${b('next-label', { cls: 'eyebrow' })}>${esc(i18n.t('projects.next'))}</span>
      <span ${b('next-name', { cls: 'product-name' })}>${esc(i18n.loc(p.title))} <span ${b('next-arrow')} aria-hidden="true">→</span></span>
    </a>
    <a ${b('all', { cls: 'link hit' })} href="${i18n.url('projects')}">${esc(i18n.t('projects.all'))}</a>
  </nav>`;
}

export function project(ctx, p) {
  const { site, i18n } = ctx;
  const b = bem('projects');
  const index = site.projects.indexOf(p);
  const detail = { detail: true };
  return `<article ${b('', { mods: detail })} aria-labelledby="${b.id('title')}">
  <header ${b('header', { mods: detail })}>
    <nav ${b('breadcrumb', { cls: 'breadcrumb' })} aria-label="${esc(i18n.t('product.breadcrumb'))}">
      <a ${b('crumb', { key: 'projects', cls: 'breadcrumb__link hit' })} href="${i18n.url('projects')}">${esc(i18n.t('menuBar.projects'))}</a><span ${b('crumb-separator')} aria-hidden="true">/</span><span ${b('crumb', { key: 'current', cls: 'breadcrumb__current' })} aria-current="page">${esc(i18n.loc(p.title))}</span>
    </nav>
    <div ${b('heading')}>
      <p ${b('eyebrow', { cls: 'eyebrow' })}>${number(index)} · ${esc(i18n.loc(p.category))}</p>
      <h1 ${b('title', { cls: 'product-name', mods: detail })}>${esc(i18n.loc(p.title))}</h1>
    </div>
    <p ${b('intro')}>${esc(i18n.loc(p.summary))}</p>
  </header>
  <div ${b('hero', { cls: 'media' })}>${img(p.images[0], { attrs: b('hero-image'), alt: photoAlt(i18n, p, 1), priority: true })}</div>
  ${story(b, i18n, p)}
  ${gallery(b, i18n, p)}
  ${next(b, i18n, site.projects, index)}
</article>
${invite(ctx)}`;
}
