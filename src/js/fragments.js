import { esc } from './bem.js';

export const linkHref = (i18n, link) => (link.route ? i18n.url(link.route) : esc(link.href));

export const contactHrefs = ({ phone, email }) => ({ phone: `tel:${phone.replace(/\s/g, '')}`, email: `mailto:${email}` });

export function contactLinks(b, element, contact) {
  const href = contactHrefs(contact);
  return ['phone', 'email'].map((key) => `<a ${b(element, { key })} href="${esc(href[key])}">${esc(contact[key])}</a>`).join(' · ');
}

const crumb = (b, l) =>
  `<a ${b('crumb', { key: l.key, cls: 'breadcrumb__link hit' })} href="${l.href}">${esc(l.label)}</a><span ${b('crumb-separator', { key: l.key })} aria-hidden="true">/</span>`;

export const breadcrumb = (b, i18n, trail) => `<nav ${b('breadcrumb', { cls: 'breadcrumb' })} aria-label="${esc(i18n.t('product.breadcrumb'))}">
      ${trail.slice(0, -1).map((l) => crumb(b, l)).join('')}
      <span ${b('crumb', { key: 'current', cls: 'breadcrumb__current' })} aria-current="page">${esc(trail.at(-1).label)}</span>
    </nav>`;

export const signature = (b, i18n, { home: { signature: image }, contact, name }) => `<figure ${b('signature', { cls: 'signature' })}>
      <div ${b('signature-mark', { cls: 'signature__mark' })} role="img" aria-label="${esc(i18n.t('brand.signature'))}"
        style="--signature:url('${esc(image.src)}');aspect-ratio:${image.width} / ${image.height}"></div>
      <figcaption ${b('founder')}>${esc(i18n.t('brand.founder', { founder: contact.founder, name }))}</figcaption>
    </figure>`;
