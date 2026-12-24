import { bem, esc } from '../../js/bem.js';
import { collection } from '../collection/collection.template.js';
import { heroPhoto } from '../hero/hero.template.js';

const VIEW_ICONS = { tiles: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', rows: 'M3 6h18M3 12h18M3 18h18' };

export const collectionCover = (catalog, c) => heroPhoto(catalog.product(c.cover ?? c.items[0].product));

function views(ctx, b) {
  const { i18n } = ctx;
  return `<div ${b('views')} role="radiogroup" aria-label="${esc(i18n.t('shop.view'))}">
      ${Object.entries(VIEW_ICONS)
        .map(
          ([view, d], i) => `<label ${b('view', { key: view, cls: 'hit' })} title="${esc(i18n.t(`shop.${view}`))}">
        <input ${b('input', { key: view, mods: { [view]: true }, cls: 'visually-hidden' })} type="radio" name="shop-view" value="${view}"
          aria-label="${esc(i18n.t(`shop.${view}`))}"${i === 0 ? ' checked' : ''}>
        <svg ${b('icon', { key: view })} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path
           ${b('icon-path', { key: view })} d="${d}"></path></svg>
      </label>`,
        )
        .join('')}
    </div>`;
}

export function shop(ctx) {
  const { catalog, i18n } = ctx;
  const b = bem('shop');
  const cols = catalog.data.collections;

  return `<fw-shop ${b()}>
  <h1 ${b('title', { cls: 'visually-hidden' })}>${esc(i18n.t('shop.title'))}</h1>
  <div ${b('bar')}>
    <nav ${b('contents')} aria-label="${esc(i18n.t('shop.filter'))}">
      <ol ${b('list', { cls: 'rail' })}>
        ${cols
          .map(
            (c, i) => `<li ${b('entry', { key: c.id })}><a ${b('link', { key: c.id, cls: 'hit' })} href="#${bem('collection', c.id).id()}"
              ${i === 0 ? ' aria-current="location"' : ''}>${esc(i18n.loc(c.name))}</a></li>`,
          )
          .join('')}
      </ol>
    </nav>
    <p ${b('note')}>${esc(i18n.t('customSize.leadTime'))}</p>
    ${views(ctx, b)}
  </div>
  <div ${b('groups')}>
    ${cols
      .map((c, i) =>
        collection(ctx, {
          id: c.id,
          variant: 'group',
          title: i18n.loc(c.name),
          intro: c.intro && i18n.loc(c.intro),
          count: i18n.pieces(c.items.length),
          cover: collectionCover(catalog, c),
          priority: i === 0,
          items: c.items.map((it) => ({ product: catalog.product(it.product), seed: { finish: it.finish, height: it.height } })),
        }),
      )
      .join('')}
  </div>
</fw-shop>`;
}
