import { brand } from '../components/brand/brand.template.js';
import { process } from '../components/process/process.template.js';
import { organization } from '../layout.js';

export default {
  route: 'about',
  lcp: ({ site }) => site.home.brandImage,
  jsonLd: (ctx) => organization(ctx),
  render: (ctx) => [brand(ctx, { headingLevel: 1, withFacts: true }), process(ctx)].join('\n'),
};
