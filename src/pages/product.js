import { product, images, crumbs, availability } from '../components/product/product.template.js';
import { absolute, breadcrumbList, orgRef } from '../layout.js';

const productOf = ({ catalog, item }) => catalog.product(item);
const SCHEMA = 'https://schema.org';
const DAYS_PER_WEEK = 7;
const WITHDRAWAL_DAYS = 14;
const CENTIMETRE = 'CMT';

const days = (minValue, maxValue) => ({ '@type': 'QuantitativeValue', minValue, maxValue, unitCode: 'DAY' });

function deliveryTime({ weeks, stockedDays }, p) {
  if (p.stocked) return { handlingTime: days(0, 0), transitTime: days(...stockedDays) };
  return { handlingTime: days(weeks[0] * DAYS_PER_WEEK, weeks[1] * DAYS_PER_WEEK), transitTime: days(0, 0) };
}

function shipping(delivery, p) {
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: delivery.price, currency: 'EUR' },
    shippingDestination: delivery.countries.map((c) => ({ '@type': 'DefinedRegion', addressCountry: c.code })),
    deliveryTime: { '@type': 'ShippingDeliveryTime', ...deliveryTime(delivery, p) },
  };
}

const returnPolicy = (delivery) => ({
  '@type': 'MerchantReturnPolicy',
  applicableCountry: delivery.countries.map((c) => c.code),
  returnPolicyCategory: `${SCHEMA}/MerchantReturnFiniteReturnWindow`,
  merchantReturnDays: WITHDRAWAL_DAYS,
  returnFees: `${SCHEMA}/ReturnFeesCustomerResponsibility`,
});

function offers({ site, catalog, i18n }, p, url) {
  const { delivery } = catalog.data;
  const shared = {
    '@type': 'Offer',
    priceCurrency: 'EUR',
    url,
    availability: `${SCHEMA}/${p.stocked ? 'InStock' : 'MadeToOrder'}`,
    itemCondition: `${SCHEMA}/NewCondition`,
    seller: orgRef(site),
    shippingDetails: shipping(delivery, p),
    hasMerchantReturnPolicy: returnPolicy(delivery),
  };
  if (!catalog.isSized(p)) return [{ ...shared, price: p.pricing.fixed }];
  return p.sizing.heights.map((height) => ({ ...shared, name: i18n.t('common.heightLabel', { h: height }), sku: `${p.id}-${height}`, price: catalog.price(catalog.defaults(p, { height })) }));
}

function measures(catalog, p) {
  if (!catalog.isSized(p)) return {};
  const { heights, width } = p.sizing;
  return {
    width: { '@type': 'QuantitativeValue', value: width, unitCode: CENTIMETRE },
    height: { '@type': 'QuantitativeValue', minValue: heights[0], maxValue: heights.at(-1), unitCode: CENTIMETRE },
  };
}

function structuredData(ctx, p, description) {
  const { site, catalog, i18n, locale } = ctx;
  const url = absolute(site, i18n.url('shop', locale, p.id));
  return {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: p.name,
    description,
    sku: p.id,
    url,
    image: images(p).map((image) => absolute(site, image.src)),
    brand: { '@type': 'Organization', ...orgRef(site), name: site.name },
    material: p.finishes.map((f) => i18n.loc(f.name)),
    ...measures(catalog, p),
    offers: offers(ctx, p, url),
  };
}

function metaDescription(ctx, p) {
  const { catalog, i18n } = ctx;
  const money = i18n.money(catalog.fromPrice(p));
  return i18n.t('product.metaDescription', {
    name: p.name,
    summary: i18n.loc(p.summary),
    price: catalog.isSized(p) ? `${i18n.t('common.from')} ${money}` : money,
    custom: catalog.isSized(p) ? i18n.t('product.metaCustom') : '',
    availability: availability(ctx, p),
    countries: i18n.countries(catalog.data.delivery.countries),
  });
}

export default {
  route: 'shop',
  customSize: true,
  items: ({ catalog }) => catalog.data.products,
  lcp: (ctx) => images(productOf(ctx))[0],
  meta(ctx) {
    const { site, i18n } = ctx;
    const p = productOf(ctx);
    const description = i18n.loc(p.description) || metaDescription(ctx, p);
    return {
      type: 'product',
      title: i18n.t('product.metaTitle', { name: p.name, summary: i18n.loc(p.summary) }),
      description: metaDescription(ctx, p),
      jsonLd: [structuredData(ctx, p, description), breadcrumbList(site, crumbs(i18n, p))],
    };
  },
  render: (ctx) => product(ctx, productOf(ctx)),
};
