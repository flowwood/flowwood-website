import { bem, esc, img } from '../../js/bem.js';

export function process({ site, i18n }) {
  const b = bem('process');
  const { title, steps } = site.home.process;
  return `<section ${b()} aria-labelledby="${b.id('title')}">
  <h2 ${b('title')}>${esc(i18n.loc(title))}</h2>
  <ol ${b('steps')}>
    ${steps
      .map(
        (s, i) => `<li ${b('step', { key: i + 1 })} data-reveal>
      <div ${b('media', { key: i + 1, cls: 'media' })}>${img(s.image, { attrs: b('image', { key: i + 1 }) })}</div>
      <h3 ${b('step-title', { key: i + 1 })}>${esc(i18n.loc(s.title))}</h3>
      <p ${b('text', { key: i + 1 })}>${esc(i18n.loc(s.text))}</p>
    </li>`,
      )
      .join('')}
  </ol>
</section>`;
}
