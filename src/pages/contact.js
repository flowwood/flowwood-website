import { contact } from '../components/contact/contact.template.js';
import { faq, faqPage } from '../components/faq/faq.template.js';
import { organization } from '../layout.js';

export default {
  route: 'contact',
  jsonLd: (ctx) => [organization(ctx), faqPage(ctx)],
  render: (ctx) => [contact(ctx), faq(ctx)].join('\n'),
};
