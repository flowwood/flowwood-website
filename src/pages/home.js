import { hero, heroPhoto } from '../components/hero/hero.template.js';
import { collection } from '../components/collection/collection.template.js';
import { brand, samples } from '../components/brand/brand.template.js';
import { process } from '../components/process/process.template.js';
import { organization, webSite } from '../layout.js';

export default {
  route: 'home',
  customSize: true,
  jsonLd: (ctx) => [organization(ctx), webSite(ctx)],
  lcp({ site, catalog }) {
    const [first] = site.home.hero.products;
    return first ? heroPhoto(catalog.product(first)) : undefined;
  },
  render(ctx) {
    const { site, catalog, i18n } = ctx;
    const products = site.home.collection.products.map((id) => catalog.product(id));
    const featured = site.home.hero.products.length > 0;
    return [
      featured ? hero(ctx) : '',
      !products.length ? '' : collection(ctx, {
        id: 'home',
        variant: 'home',
        title: i18n.t('collection.title'),
        link: { href: i18n.url('shop'), label: i18n.t('collection.all') },
        items: products.map((product) => ({ product, configId: product.id })),
      }),
      process(ctx),
      brand(ctx, { headingLevel: featured ? 2 : 1 }),
      samples(ctx),
    ].join('\n');
  },
};
