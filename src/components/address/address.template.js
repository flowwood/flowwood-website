import { bem, esc } from '../../js/bem.js';
import { field } from '../field/field.template.js';

function countryOptions({ site, catalog, i18n, locale }) {
  const names = new Intl.DisplayNames([site.locales[locale].lang], { type: 'region' });
  return catalog.data.delivery.countries.map((c, i) => ({
    value: c.code,
    label: names.of(c.code),
    selected: i === 0,
    attrs: ` data-postcode="${esc(c.postcode)}" data-postcode-error="${esc(i18n.t('checkout.postcodeError', { example: c.example }))}"`,
  }));
}

export function address(ctx, { form, prefix, section, line2 = '' }) {
  const { i18n, catalog } = ctx;
  const b = bem('address', section);
  const t = (k, vars) => i18n.t(`checkout.${k}`, vars);
  const [home] = catalog.data.delivery.countries;
  const f = (name, options) => field(ctx, { form, name: `${prefix}${name}`, ...options });
  const auto = (token) => `${section} ${token}`;
  const countries = catalog.data.delivery.countries;
  return `<fw-address ${b()} data-prefix="${prefix}" data-section="${section}">
    ${f('name', { label: i18n.t('field.name'), error: i18n.t('field.nameError'), autocomplete: auto('name'), limit: 'name', attrs: ' autocapitalize="words"' })}
    ${f('address', {
      label: t('address'),
      error: t('addressError'),
      autocomplete: auto('address-line1'),
      limit: 'address',
      attrs: ` role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${b.id('suggestions')}" data-suggest`,
      extra: `<ul ${b('suggestions')} role="listbox" aria-label="${esc(t('suggestions'))}" hidden></ul>`,
    })}
    ${line2}
    <div ${b('place')}>
      ${f('postcode', {
        label: t('postcode'),
        error: t('postcodeError', { example: home.example }),
        autocomplete: auto('postal-code'),
        limit: 'postcode',
        attrs: ` pattern="${esc(home.postcode)}" autocapitalize="characters" spellcheck="false"`,
      })}
      ${f('city', { label: t('city'), error: t('cityError'), autocomplete: auto('address-level2'), limit: 'city' })}
    </div>
    ${f('country', {
      label: t('country'),
      hint: prefix ? '' : t('countryHint', { countries: i18n.countries(countries) }),
      type: 'select',
      autocomplete: auto('country'),
      options: countryOptions(ctx),
      attrs: ' data-country',
    })}
    <p ${b('verify')} aria-live="polite">
      <span ${b('verify-text')}></span> <button ${b('keep', { cls: 'hit' })} type="button" hidden>${esc(t('keepAddress'))}</button>
    </p>
  </fw-address>`;
}

export function addressSuggestions(i18n, section, items, active, countryName) {
  const b = bem('address', section);
  const option = (item, i) => `<li ${b('suggestion', { key: i, mods: { active: i === active } })} role="option" aria-selected="${i === active}" data-index="${i}">
      <span ${b('suggestion-line', { key: i })}>${esc(item.line)}</span>
      <span ${b('suggestion-place', { key: i })}>${esc(`${item.postcode} ${item.city} · ${countryName(item.country)}`)}</span>
    </li>`;
  const credit = `<li ${b('suggestions-credit')} role="presentation" aria-hidden="true">${esc(i18n.t('checkout.suggestionsCredit'))}</li>`;
  return items.map(option).join('') + credit;
}
