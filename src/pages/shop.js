import { shop, collectionCover } from '../components/shop/shop.template.js';

export default {
  route: 'shop',
  customSize: true,
  lcp: ({ catalog }) => collectionCover(catalog, catalog.data.collections[0]),
  render: (ctx) => shop(ctx),
};
