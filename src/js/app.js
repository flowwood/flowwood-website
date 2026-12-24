import { start } from './router.js';
import { LOCALE_STORAGE_KEY } from './i18n.js';

const requestedTags = new Set();
function upgrade() {
  for (const el of document.querySelectorAll(':not(:defined)')) {
    const tag = el.localName;
    if (!tag.startsWith('fw-') || requestedTags.has(tag)) continue;
    requestedTags.add(tag);
    const block = tag.slice(3);
    import(new URL(`../components/${block}/${block}.js`, import.meta.url).href).catch((err) => console.error(`fw: cannot load <${tag}>`, err));
  }
}

function rememberLocale() {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, document.documentElement.dataset.locale);
  } catch {}
}

const REVEAL_STAGGER_MS = 80;
const prefersMotion = matchMedia('(prefers-reduced-motion: no-preference)');
const revealer = 'IntersectionObserver' in window && new IntersectionObserver(showRevealed, { rootMargin: '0px 0px -8% 0px' });

function showRevealed(entries) {
  entries
    .filter((e) => e.isIntersecting)
    .forEach((e, i) => {
      e.target.style.setProperty('--reveal-delay', `${i * REVEAL_STAGGER_MS}ms`);
      e.target.dataset.reveal = 'shown';
      revealer.unobserve(e.target);
    });
}

const isBelowFold = (el) => el.getBoundingClientRect().top >= innerHeight;

function holdBelowFold() {
  if (!revealer || !prefersMotion.matches) return;
  const held = [...document.querySelectorAll('[data-reveal=""]')].filter(isBelowFold);
  for (const el of held) {
    el.dataset.reveal = 'held';
    revealer.observe(el);
  }
}

upgrade();
rememberLocale();
holdBelowFold();
start();
addEventListener('route:change', () => {
  upgrade();
  rememberLocale();
  holdBelowFold();
});

const whenIdle = window.requestIdleCallback || setTimeout;
const isDevServer = location.hostname === 'localhost';
if ('serviceWorker' in navigator && !isDevServer) {
  const options = new URLSearchParams({ locale: document.documentElement.dataset.locale });
  if (navigator.connection?.saveData) options.set('save-data', '');
  addEventListener('load', () => whenIdle(() => navigator.serviceWorker.register(new URL(`../sw.js?${options}`, import.meta.url))));
}
