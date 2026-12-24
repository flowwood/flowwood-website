import { bem, esc, img } from '../../js/bem.js';
import { describe } from '../../js/catalog.js';
import { contactLinks, linkHref } from '../../js/fragments.js';
import { address } from '../address/address.template.js';
import { field, requiredNote } from '../field/field.template.js';

const b = bem('checkout');
const FORM = 'checkout';

const more = (key, toggle, content) => `<details ${b('more', { key })}>
        <summary ${b('more-toggle', { key, cls: 'hit' })}><span ${b('more-icon', { key })} aria-hidden="true">+</span> ${esc(toggle)}</summary>
        ${content}
      </details>`;

const section = (key, title, content, { disabled = false } = {}) => `<fieldset ${b('section', { key })}${disabled ? ' disabled' : ''}>
    <legend ${b('legend', { key })}>${esc(title)}</legend>
    <div ${b('fields', { key })}>${content}</div>
  </fieldset>`;

const option = (key, { name, label, checked = false, hint = '', toggle = false }) => `<label ${b('option', { key, mods: { [key]: true } })}>
      <input ${b('checkbox', { key, mods: { toggle } })} type="checkbox"${toggle ? ' role="switch"' : ''} name="${name}"${checked ? ' checked' : ''}${hint ? ` aria-describedby="${b.id('option-hint', key)}"` : ''}>
      <span ${b('option-text', { key })}>${esc(label)}${hint ? `<span ${b('option-hint', { key })}>${esc(hint)}</span>` : ''}</span>
    </label>`;

function summary({ catalog, i18n }) {
  const t = (k) => esc(i18n.t(`checkout.${k}`));
  const { price } = catalog.data.delivery;
  const row = (key, label, value = '') => `<div ${b('total-row', { key, mods: { [key]: true } })}${key === 'tax' ? ' hidden' : ''}>
          <dt ${b('total-label', { key })}>${label}</dt><dd ${b('total-value', { key, cls: 'figure' })} data-${key}>${value}</dd>
        </div>`;
  return `<aside ${b('aside')} aria-labelledby="${b.id('summary-title')}" data-when="filled">
    <details ${b('summary')}>
      <summary ${b('summary-bar')}>
        <h2 ${b('summary-title', { cls: 'eyebrow' })}>${t('summary')}</h2>
        <span ${b('summary-count')} data-count></span>
        <span ${b('summary-total', { cls: 'figure' })} data-total></span>
      </summary>
      <div ${b('summary-body')}>
        <ul ${b('lines')}></ul>
        <a ${b('edit', { cls: 'link hit' })} href="${i18n.url('cart')}">${t('editCart')}</a>
        <dl ${b('totals')}>
          ${row('subtotal', `${t('subtotal')} <span ${b('vat', { key: 'subtotal' })} data-business hidden>${t('exclVat')}</span>`)}
          ${row('delivery', t('delivery'), esc(price ? i18n.money(price) : i18n.t('checkout.free')))}
          ${row('tax', '')}
          ${row('total', `${t('total')} <span ${b('vat', { key: 'total' })} data-vat>${t('vat')}</span>`)}
        </dl>
        <p ${b('tax-note')} hidden></p>
      </div>
    </details>
  </aside>`;
}

export function checkout(ctx) {
  const { site, catalog, i18n } = ctx;
  const t = (k, vars) => esc(i18n.t(`checkout.${k}`, vars));
  const c = (k) => esc(i18n.t(`cart.${k}`));
  const f = (name, options) => field(ctx, { form: FORM, name, ...options });
  const link = (id, label) => `<a ${b('terms-link', { key: id })} href="${linkHref(i18n, site.footerLinks.find((l) => l.id === id))}">${label}</a>`;
  const { price } = catalog.data.delivery;
  const line2 = more(
    'address2',
    i18n.t('checkout.address2Toggle'),
    f('address2', { label: i18n.t('checkout.address2'), autocomplete: 'shipping address-line2', optional: true, limit: 'address' }),
  );

  return `<fw-checkout ${b()}>
  ${summary(ctx)}
  <form ${b('form')} novalidate data-when="filled">
    <div ${b('head')}>
      <a ${b('back', { cls: 'eyebrow' })} href="${i18n.url('cart')}"><span ${b('back-icon')} aria-hidden="true">←</span> ${t('back')}</a>
      <div ${b('heading')}>
        <h1 ${b('title')}>${t('title')}</h1>
        ${requiredNote(ctx, FORM)}
      </div>
    </div>
    <p ${b('saved')} hidden><span ${b('saved-text')}>${t('saved')}</span> <button ${b('forget', { cls: 'hit' })} type="button">${t('forget')}</button></p>
    <div ${b('errors')} tabindex="-1" aria-labelledby="${b.id('errors-title')}" hidden>
      <h2 ${b('errors-title')}>${t('errors')}</h2>
      <ul ${b('error-list')}></ul>
    </div>
    ${option('business', { name: 'business', label: i18n.t('checkout.business'), hint: i18n.t('checkout.businessHint'), toggle: true })}
    ${section(
      'company',
      i18n.t('checkout.company'),
      `${f('vat', {
        label: i18n.t('checkout.vatNumber'),
        hint: i18n.t('checkout.vatNumberHint'),
        error: i18n.t('checkout.vatNumberError'),
        attrs: ' spellcheck="false" autocapitalize="characters"',
      })}
      <p ${b('lookup')} aria-live="polite"></p>
      ${f('company', { label: i18n.t('checkout.companyName'), error: i18n.t('checkout.companyNameError'), autocomplete: 'organization' })}`,
      { disabled: true },
    )}
    ${section(
      'contact',
      i18n.t('checkout.contact'),
      `<div ${b('pair', { key: 'contact', mods: { contact: true } })}>${[
        f('email', {
          label: i18n.t('field.email'),
          hint: i18n.t('checkout.emailHint'),
          error: i18n.t('field.emailError'),
          type: 'email',
          autocomplete: 'shipping email',
          attrs: ' spellcheck="false" autocapitalize="off"',
        }),
        f('phone', { label: i18n.t('field.phone'), hint: i18n.t('checkout.phoneHint'), error: i18n.t('checkout.phoneError'), type: 'tel', autocomplete: 'shipping tel' }),
      ].join('')}</div>`,
    )}
    ${section(
      'delivery',
      i18n.t('checkout.delivery'),
      `${address(ctx, { form: FORM, prefix: '', section: 'shipping', line2 })}
      <div ${b('method')}>
        <span ${b('method-name')}>${t('homeDelivery')}</span>
        <span ${b('method-price', { cls: 'figure' })} data-delivery>${esc(price ? i18n.money(price) : i18n.t('checkout.free'))}</span>
        <span ${b('method-note')} data-expected></span>
      </div>
      ${more('notes', i18n.t('checkout.notesToggle'), f('notes', { label: i18n.t('checkout.notes'), hint: i18n.t('checkout.notesHint'), type: 'textarea', optional: true }))}
      ${option('same-billing', { name: 'same-billing', label: i18n.t('checkout.sameBilling'), checked: true })}
      <fieldset ${b('billing')} disabled>${address(ctx, { form: FORM, prefix: 'billing-', section: 'billing' })}</fieldset>`,
    )}
    <div ${b('review')}>
      ${option('remember', { name: 'remember', label: i18n.t('checkout.remember'), hint: i18n.t('checkout.rememberHint') })}
      <p ${b('payment-body')}><span ${b('lock')} aria-hidden="true"></span>${t('paymentBody')}</p>
      <p ${b('terms')}>${i18n.html('checkout.terms', { terms: link('terms', t('termsLink')), privacy: link('privacy', t('privacyLink')) })} <span ${b('terms-business')} data-business hidden>${t('businessWithdrawal')}</span></p>
      <button ${b('submit', { cls: 'button button--primary' })} type="submit"><span ${b('submit-label')}>${t('submit')} <span ${b('submit-total')} data-total></span></span> <span
        ${b('submit-icon', { cls: 'button__icon button__icon--accent' })} aria-hidden="true">→</span></button>
      <div ${b('sold-out')} tabindex="-1" hidden>
        <p ${b('sold-out-text')}></p>
        <button ${b('sold-out-remove', { cls: 'button button--outline' })} type="button">${t('removeSoldOut')}</button>
      </div>
      <p ${b('status')} tabindex="-1" hidden><span ${b('status-text')}>${t('orderFailed')}</span> ${contactLinks(b, 'status-link', site.contact)}</p>
    </div>
  </form>
  <div ${b('empty')} data-when="empty" hidden>
    <p ${b('empty-title')}>${c('empty')}</p>
    <p ${b('empty-body')}>${c('emptyBody')}</p>
    <a ${b('browse', { cls: 'button button--primary' })} href="${i18n.url('shop')}">${c('browse')} <span
      ${b('browse-icon', { cls: 'button__icon button__icon--accent' })} aria-hidden="true">→</span></a>
  </div>
</fw-checkout>`;
}

export function checkoutLines({ catalog, i18n }, groups, { soldOut, business, shown }) {
  return groups
    .flatMap((g) => g.lines.filter((l) => l.qty > 0).map((l) => ({ p: g.product, l })))
    .map(({ p, l }) => {
      const k = l.key;
      const d = describe(catalog, i18n, l.config);
      const gone = soldOut.has(p.id);
      return `<li ${b('line', { key: k, mods: { 'sold-out': gone } })}>
      <span ${b('thumb', { key: k, cls: 'media' })}>${img(p.image, { attrs: b('image', { key: k }), alt: '' })}</span>
      <span ${b('line-text', { key: k })}>
        <span ${b('line-name', { key: k, cls: 'product-name' })}>${esc(p.name)}</span>
        ${gone ? `<span ${b('line-sold-out', { key: k, cls: 'eyebrow' })}>${esc(i18n.t('common.soldOut'))}</span>` : ''}
        <span ${b('line-detail', { key: k })}>${esc(d.finish)} · ${esc(d.size)}</span>
        <span ${b('line-qty', { key: k })}>${l.qty} × ${esc(i18n.money(shown(l.price)))}</span>
        ${l.config.custom && !business ? `<span ${b('line-note', { key: k })}>${esc(i18n.t('checkout.noWithdrawal'))}</span>` : ''}
      </span>
      <span ${b('line-total', { key: k, cls: 'figure' })}>${esc(i18n.money(shown(l.price * l.qty)))}</span>
    </li>`;
    })
    .join('');
}

export const checkoutErrors = (errors) =>
  errors.map(({ key, href, text }) => `<li ${b('error-item', { key })}><a ${b('error-link', { key })} href="${esc(href)}">${esc(text)}</a></li>`).join('');
