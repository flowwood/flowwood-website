import { bem, esc, img } from '../../js/bem.js';
import { describe, sum } from '../../js/catalog.js';
import { cartControl } from '../cart-control/cart-control.template.js';

export const b = bem('cart');
const COLUMNS = [1, 2, 4];
const SHAPE = { one: [1, 1], wide: [2, 1], big: [2, 2], band: [4, 1], full: [4, 2] };
const FOUR_UP = [SHAPE.big, SHAPE.wide, SHAPE.one, SHAPE.one];
const FOUR_UP_REST = [[], [SHAPE.band], [SHAPE.big, SHAPE.big], [SHAPE.big, SHAPE.wide, SHAPE.wide]];

const translator = (i18n) => (k, vars) => esc(i18n.t(`cart.${k}`, vars));

const productHref = (i18n, p) => i18n.url('shop', i18n.locale, p.id);

function suggestion({ catalog, i18n }, p) {
  const k = p.id;
  return `<a ${b('suggestion', { key: k })} href="${productHref(i18n, p)}">
      <span ${b('suggestion-media', { key: k, cls: 'media' })}>${img(p.image, { attrs: b('suggestion-image', { key: k }), alt: p.name })}</span>
      <span ${b('suggestion-name', { key: k, cls: 'product-name' })}>${esc(p.name)}</span>
      <span ${b('suggestion-price', { key: k })}>${esc(i18n.t('common.from'))} <span ${b('suggestion-amount', { key: k, cls: 'figure' })}>${esc(i18n.money(catalog.fromPrice(p)))}</span></span>
    </a>`;
}

export function cart(ctx) {
  const { site, catalog, i18n } = ctx;
  const t = translator(i18n);
  return `<fw-cart ${b()}>
 <div ${b('layout')}>
  <aside ${b('banner')}>
    <div ${b('intro')}>
      <a ${b('continue', { cls: 'eyebrow' })} data-when="filled" hidden href="${i18n.url('shop')}"><span ${b('continue-icon')} aria-hidden="true">←</span> ${t('continue')}</a>
      <p ${b('cheer')} data-when="filled" hidden>${esc(i18n.t('cart.cheers')[0])}</p>
      <div ${b('empty')} data-when="empty" hidden>
        <p ${b('empty-title')}>${t('empty')}</p>
        <p ${b('empty-body')}>${t('emptyBody')}</p>
      </div>
    </div>
    <div ${b('summary')} data-when="filled" hidden>
      <div ${b('subtotal')}>
        <span ${b('subtotal-label', { cls: 'eyebrow' })}></span>
        <span ${b('subtotal-value', { cls: 'figure' })}></span>
      </div>
      <a ${b('checkout', { cls: 'button button--paper' })} href="${i18n.url('checkout')}">${t('checkout')} <span ${b('checkout-icon', { cls: 'button__icon' })} aria-hidden="true">→</span></a>
    </div>
    <a ${b('browse', { cls: 'button button--paper' })} href="${i18n.url('shop')}" data-when="empty" hidden>${t('browse')} <span
      ${b('browse-icon', { cls: 'button__icon' })} aria-hidden="true">→</span></a>
  </aside>
  <div ${b('main')}>
    <h1 ${b('title', { cls: 'visually-hidden' })}>${esc(i18n.t('menuBar.cart'))}</h1>
    <div ${b('grid')} data-when="filled" hidden></div>
    <section ${b('suggestions')} aria-labelledby="${b.id('suggestions-title')}" data-when="empty" hidden>
      <h2 ${b('suggestions-title', { cls: 'eyebrow' })}>${t('suggestions')}</h2>
      <div ${b('suggestions-grid')}>${site.home.collection.products.map((id) => suggestion(ctx, catalog.product(id))).join('')}</div>
    </section>
  </div>
 </div>
</fw-cart>`;
}

const isWideInTwo = (k, n) => k === 0 || (k === n - 1 && k % 2 === 1);

function spans(n, cols) {
  if (cols === 1) return Array(n).fill(SHAPE.one);
  if (cols === 2) return Array.from({ length: n }, (_, k) => (isWideInTwo(k, n) ? SHAPE.wide : SHAPE.one));
  const rest = n === 1 ? [SHAPE.full] : FOUR_UP_REST[n % 4];
  return [...Array.from({ length: Math.floor(n / 4) }, () => FOUR_UP).flat(), ...rest];
}

export function cartTiles(ctx, { groups, open = '', adding = false }) {
  const s = COLUMNS.map((cols) => spans(groups.length, cols));
  return groups
    .map((g, n) => {
      const vars = COLUMNS.map((cols, i) => `--c${cols}:${s[i][n][0]};--r${cols}:${s[i][n][1]}`).join(';');
      const style = `${vars};view-transition-name:cart-tile-${g.product.id};view-transition-class:cart-tile`;
      if (isSoldOut(g)) return soldOutTile(ctx.i18n, g, style);
      const group = ctx.catalog.isSized(g.product) && (g.lines.length > 1 || open === g.product.id);
      return group ? groupTile(ctx, g, style, open === g.product.id, adding) : singleTile(ctx, g, style);
    })
    .join('');
}

export const isSoldOut = (g) => g.level === 0;

function frame(i18n, g, { style, mods, keys, removeLabel }, inner) {
  const t = translator(i18n);
  const p = g.product;
  const k = p.id;
  const corner = mods['sold-out']
    ? `<div ${b('sold-out', { key: k })}>
    <span ${b('sold-out-label', { key: k, cls: 'eyebrow' })}>${esc(i18n.t('common.soldOut'))}</span>
    <button ${b('sold-out-remove', { key: k, cls: 'hit' })} type="button" data-remove="${esc(keys)}" aria-label="${esc(removeLabel)}">${t('removeLine')}</button>
  </div>`
    : `<button ${b('remove', { key: k, cls: 'button button--icon hit' })} type="button" data-remove="${esc(keys)}"
        aria-label="${esc(removeLabel)}" title="${t('removeTitle')}"${mods.open ? ' hidden' : ''}>×</button>`;
  return `<article ${b('tile', { key: k, mods })} data-product="${k}" style="${style}">
  <div ${b('media', { key: k, cls: 'media' })}>${img(p.image, { attrs: b('image', { key: k }), alt: p.name })}</div>
  <a ${b('view', { key: k })} href="${productHref(i18n, p)}" aria-label="${t('view', { name: p.name })}"></a>
  ${corner}
  ${inner}
</article>`;
}

function soldOutTile(i18n, g, style) {
  const k = g.product.id;
  const pieces = sum(g.lines, (l) => l.qty);
  return frame(
    i18n,
    g,
    { style, mods: { 'sold-out': true }, keys: g.lines.map((l) => l.key).join(' '), removeLabel: i18n.t('cart.removeSoldOut', { name: g.product.name }) },
    `<div ${b('price', { key: k })}>
    <span ${b('name', { key: k, cls: 'product-name' })}>${esc(g.product.name)}</span>
    <span ${b('line-total', { key: k, cls: 'figure' })}>${esc(i18n.money(sum(g.lines, (l) => l.price * l.qty)))}</span>
    <span ${b('line-detail', { key: k })}>${esc(i18n.pieces(pieces))}</span>
  </div>`,
  );
}

function singleTile(ctx, g, style) {
  const { catalog, i18n } = ctx;
  const p = g.product;
  const [l] = g.lines;
  const d = describe(catalog, i18n, l.config);
  const k = p.id;
  return frame(
    i18n,
    g,
    { style, mods: { single: true, zero: l.qty === 0 }, keys: l.key, removeLabel: i18n.t('cart.remove', { name: p.name, details: `${d.finish}, ${d.size}` }) },
    `<div ${b('price', { key: k })}>
    <span ${b('name', { key: k, cls: 'product-name' })}>${esc(p.name)}</span>
    <span ${b('line-total', { key: k, cls: 'figure' })}>${esc(i18n.money(l.price * l.qty))}</span>
    <span ${b('line-detail', { key: k })}>${l.qty} × ${esc(i18n.money(l.price))} · ${esc(d.size)}</span>
  </div>
  ${cartControl(ctx, { key: l.key, name: p.name, instance: l.key, variant: 'tile', qty: l.qty, stocked: p.stocked })}`,
  );
}

function groupTile(ctx, g, style, open, adding) {
  const { catalog, i18n } = ctx;
  const t = translator(i18n);
  const p = g.product;
  const k = p.id;
  const pieces = i18n.pieces(sum(g.lines, (l) => l.qty));
  const total = i18n.money(sum(g.lines, (l) => l.price * l.qty));
  const options = g.lines.length === 1 ? i18n.t('cart.option') : i18n.t('cart.options', { n: g.lines.length });
  const last = g.lines[g.lines.length - 1].config;
  const close = t('closeOptions', { name: p.name });

  const rows = g.lines
    .map((l) => {
      const c = l.config;
      const dims = c.custom && catalog.customDims(c);
      const size = dims ? i18n.t('cart.customRow', dims) : i18n.t('common.heightLabel', { h: c.height });
      const finish = i18n.loc(catalog.finish(p, c.finish).name);
      const r = l.key;
      return `<div ${b('row', { key: r })}>
      <div ${b('row-head', { key: r })}>
        <span ${b('row-option', { key: r })}><span ${b('row-size', { key: r })}>${esc(size)}</span><span
          ${b('row-finish', { key: r })}>${esc(dims ? i18n.t('cart.madeToMeasure', { finish }) : finish)}</span></span>
        <span ${b('row-total', { key: r, cls: 'figure' })}>${esc(i18n.money(l.price * l.qty))}</span>
      </div>
      <div ${b('row-actions', { key: r })}>
        ${cartControl(ctx, { key: l.key, name: `${p.name} ${size}`, instance: l.key, variant: 'row', qty: l.qty, stocked: p.stocked })}
        <button ${b('row-remove', { key: r, cls: 'hit' })} type="button" data-remove-line="${esc(l.key)}" aria-label="${t('remove', { name: p.name, details: size })}">${t('removeLine')}</button>
      </div>
    </div>`;
    })
    .join('');

  const full = g.level === undefined || sum(g.lines, (l) => l.qty) >= (g.level ?? Infinity);
  const sizeButton = (h) => `<button ${b('size', { key: `${k}-${h}`, cls: 'hit' })} type="button"
          data-add="${esc(catalog.lineKey({ product: k, finish: last.finish, height: h }))}" aria-label="${t('addSize', { h, name: p.name })}">${h}</button>`;
  const another = adding
    ? `<div ${b('sizes', { key: k, cls: 'rail' })} role="group" aria-label="${t('addSizeGroup', { name: p.name })}">
        <span ${b('sizes-label', { key: k })}>${t('addLabel')}</span>
        ${p.sizing.heights.map((h) => sizeButton(h)).join('')}
        <button ${b('size', { key: `${k}-custom`, cls: 'hit' })} type="button" data-custom="${k}" data-finish="${esc(last.finish)}"
          aria-label="${t('addCustom', { name: p.name })}">${esc(i18n.t('common.custom'))}</button>
      </div>
      <button ${b('sizes-close', { key: k, cls: 'button button--icon hit' })} type="button" data-adding aria-label="${t('closeSizes')}">×</button>`
    : `<button ${b('another', { key: k, cls: 'eyebrow hit' })} type="button" data-adding aria-expanded="false"${full ? ' disabled' : ''}><span
        ${b('another-icon', { key: k })} aria-hidden="true">+</span>${t('anotherSize')}</button>`;

  return frame(
    i18n,
    g,
    { style, mods: { group: true, open }, keys: g.lines.map((l) => l.key).join(' '), removeLabel: i18n.t('cart.removeAll', { name: p.name }) },
    `<button ${b('toggle', { key: k })} type="button" data-toggle="${k}" aria-expanded="${open}"
      aria-label="${t('showOptions', { name: p.name, sizes: options, pieces, total })}"${open ? ' hidden' : ''}>
    <span ${b('toggle-totals', { key: k })}><span ${b('name', { key: k, cls: 'product-name' })}>${esc(p.name)}</span><span
      ${b('toggle-total', { key: k, cls: 'figure' })}>${esc(total)}</span><span ${b('toggle-pieces', { key: k })}>${esc(pieces)}</span></span>
    <span ${b('toggle-options', { key: k, cls: 'eyebrow' })}>${esc(options)} <span ${b('toggle-icon', { key: k })} aria-hidden="true">⌃</span></span>
  </button>
  ${
    open
      ? `<button ${b('scrim', { key: k })} type="button" data-toggle="${k}" aria-label="${close}" tabindex="-1"></button>
  <div ${b('panel', { key: k })} role="group" aria-label="${t('optionsOf', { name: p.name })}">
    <div ${b('panel-head', { key: k })}>
      <span ${b('panel-name', { key: k, cls: 'product-name' })}>${esc(p.name)}</span>
      <button ${b('panel-close', { key: k, cls: 'button button--icon hit' })} type="button" data-toggle="${k}" aria-label="${close}">×</button>
    </div>
    ${rows}
    <div ${b('another-row', { key: k })}>${another}</div>
    <div ${b('panel-total', { key: k })}>
      <span ${b('panel-total-label', { key: k, cls: 'eyebrow' })}>${t('total', { pieces })}</span>
      <span ${b('panel-total-value', { key: k, cls: 'figure' })}>${esc(total)}</span>
    </div>
  </div>`
      : ''
  }`,
  );
}
