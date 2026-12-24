import { createI18n } from './i18n.js';
import { createCatalog } from './catalog.js';

let pageData;
let pageDataLocale;
export function page() {
  const locale = document.documentElement.dataset.locale;
  if (!pageData || pageDataLocale !== locale) {
    pageDataLocale = locale;
    pageData = Promise.all([import(new URL('../data/catalog.js', import.meta.url).href), import(new URL(`../data/site.${locale}.js`, import.meta.url).href)]).then(([c, s]) => ({
      locale,
      i18n: createI18n(s.default, locale),
      catalog: createCatalog(c.default),
    }));
  }
  return pageData;
}

export function reflectValidity(input) {
  if (!input.dataset.error) return;
  const invalid = !input.validity.valid;
  input.ariaInvalid = String(invalid);
  const describedBy = [input.dataset.hint, invalid && input.dataset.error].filter(Boolean).join(' ');
  if (describedBy) input.setAttribute('aria-describedby', describedBy);
  else input.removeAttribute('aria-describedby');
}

const supportsAnchorPositioning = CSS.supports('position-anchor: --a');
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const ARROW_STEPS = { ArrowLeft: -1, ArrowRight: 1 };

export const hasModifier = (e) => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;
const isPlainKey = (e) => !e.defaultPrevented && !hasModifier(e) && !e.target.closest?.(EDITABLE);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class FwElement extends HTMLElement {
  connectedCallback() {
    this.ac = new AbortController();
    this.signal = this.ac.signal;
    this.setup();
  }

  disconnectedCallback() {
    this.ac.abort();
  }

  setup() {}

  showWhen(state) {
    for (const el of this.$$('[data-when]')) el.hidden = el.dataset.when !== state;
  }

  $(selector) {
    return this.querySelector(selector);
  }

  $$(selector) {
    return [...this.querySelectorAll(selector)];
  }

  anchor(popover, invoker) {
    if (supportsAnchorPositioning) return;
    popover.addEventListener(
      'toggle',
      (e) => {
        if (e.newState !== 'open') return;
        const r = invoker.getBoundingClientRect();
        Object.assign(popover.style, { position: 'fixed', margin: '0', top: `${r.bottom + 6}px`, left: 'auto', right: `${document.documentElement.clientWidth - r.right}px` });
      },
      { signal: this.signal },
    );
  }

  arrowKeys(area, step) {
    document.addEventListener(
      'keydown',
      (e) => {
        const direction = ARROW_STEPS[e.key];
        if (!direction || !isPlainKey(e) || document.querySelector('dialog[open]')) return;
        if (!area.matches(':hover') && !area.contains(document.activeElement)) return;
        e.preventDefault();
        step(direction);
      },
      { signal: this.signal },
    );
  }

  validates() {
    this.on('focusout', '.field__input', (e, input) => reflectValidity(input));
    this.on('input', '.field__input[aria-invalid="true"]', (e, input) => reflectValidity(input));
    this.addEventListener('invalid', (e) => reflectValidity(e.target), { capture: true, signal: this.signal });
  }

  on(type, selector, fn, target = this) {
    target.addEventListener(
      type,
      (e) => {
        const el = selector ? e.target.closest?.(selector) : e.target;
        if (el && (target !== this || this.contains(el))) fn(e, el);
      },
      { signal: this.signal },
    );
  }
}
