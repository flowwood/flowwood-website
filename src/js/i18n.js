import { esc } from './bem.js';

export const LOCALE_STORAGE_KEY = 'fw:locale';

export const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));

const fillEach = (v, vars) => (Array.isArray(v) ? v.map((s) => fill(s, vars)) : fill(v, vars));

export function createI18n(site, locale) {
  const loc = (v) => (v && typeof v === 'object' && !Array.isArray(v) && locale in v ? v[locale] : v);
  const text = (v, vars) => (vars ? fillEach(loc(v), vars) : loc(v));
  const lang = site.locales[locale].lang;
  const lookup = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), site.ui);
  const wholeEuros = new Intl.NumberFormat(site.locales[locale].numberFormat, { maximumFractionDigits: 2 });
  const cents = new Intl.NumberFormat(site.locales[locale].numberFormat, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const url = (route, to = locale, item = '') => {
    const s = site.routes[route][to];
    const slug = item && typeof item === 'object' ? item[to] : item;
    return `${site.basePath || ''}/${to}/${s ? `${s}/` : ''}${slug ? `${slug}/` : ''}`;
  };

  const t = (key, vars) => {
    const v = lookup(key);
    if (loc(v) == null) throw new Error(`i18n: missing ui.${key} (${locale})`);
    return text(v, vars);
  };

  return {
    locale,
    loc,
    text,
    t,
    html: (key, fragments) => fill(esc(t(key)), fragments),
    countries(list) {
      const names = new Intl.DisplayNames([lang], { type: 'region' });
      return new Intl.ListFormat(lang, { type: 'conjunction' }).format(list.map((c) => loc(c.name) ?? names.of(c.code)));
    },
    money(n) {
      const r = Math.round(n * 100) / 100;
      return `€ ${(Number.isInteger(r) ? wholeEuros : cents).format(r)}`;
    },
    pieces(n) {
      return n === 1 ? this.t('common.piece') : this.t('common.pieces', { n });
    },
    url,
    alternates: (route, item = '') => Object.entries(site.locales).map(([l, d]) => ({ locale: l, href: url(route, l, item), ...d })),
  };
}
