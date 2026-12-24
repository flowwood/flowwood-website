import { bem, esc } from '../../js/bem.js';
import { customPriceVars } from '../product/product.template.js';

const UNFILLED = /\{\w+\}/;

function answerVars(ctx) {
  const { site, catalog, i18n, locale } = ctx;
  const { delivery } = catalog.data;
  const cs = catalog.customSize;
  const example = catalog.data.products.find((p) => catalog.isSized(p));
  const free = i18n.t('checkout.free').toLocaleLowerCase(site.locales[locale].lang);
  return {
    hmin: cs.height.min,
    hmax: cs.height.max,
    wmin: cs.width.min,
    wmax: cs.width.max,
    ...(example && { ...customPriceVars(ctx, example), example: example.name }),
    from: delivery.weeks[0],
    to: delivery.weeks[1],
    stockFrom: delivery.stockedDays[0],
    stockTo: delivery.stockedDays[1],
    countries: i18n.countries(delivery.countries),
    deliveryCost: delivery.price ? i18n.money(delivery.price) : free,
    email: site.contact.email,
    phone: site.contact.phone,
    custom: i18n.t('common.custom'),
  };
}

export function faqItems(ctx) {
  const { site, i18n } = ctx;
  const vars = answerVars(ctx);
  return site.faq.map((q) => ({ question: i18n.text(q.question), answer: i18n.text(q.answer, vars) })).filter((q) => !UNFILLED.test(q.answer));
}

export const faqPage = (ctx) => ({
  '@type': 'FAQPage',
  mainEntity: faqItems(ctx).map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
});

export function faq(ctx) {
  const items = faqItems(ctx);
  if (!items.length) return '';
  const b = bem('faq');
  const item = (q, n) => `<details ${b('item', { key: n })}>
      <summary ${b('question', { key: n })}><h3 ${b('question-text', { key: n })}>${esc(q.question)}</h3><span ${b('marker', { key: n })} aria-hidden="true"></span></summary>
      <p ${b('answer', { key: n })}>${esc(q.answer)}</p>
    </details>`;
  return `<section ${b()} aria-labelledby="${b.id('title')}">
  <h2 ${b('title')}>${esc(ctx.i18n.t('faq.title'))}</h2>
  <div ${b('list')}>
    ${items.map((q, i) => item(q, i + 1)).join('')}
  </div>
</section>`;
}
