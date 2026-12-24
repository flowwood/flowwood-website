import { bem } from './bem.js';
import { hasModifier } from './element.js';

const MAIN_ID = bem('app').id('main');
const htmlRequestsByPath = new Map();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const HOVER_INTENT_MS = 65;
const PREFETCH_LIMIT = 10;
const SEEN_PREFETCH_LINKS = '.menu-bar__link, .menu-bar__cart';
const MODULE_PRELOAD = /<link rel="modulepreload" href="([^"]+)">/g;
const touchOnly = matchMedia('(hover: none)');
const whenIdle = window.requestIdleCallback || setTimeout;
const SCROLL_SAVE_DEBOUNCE_MS = 100;
const SWAPPED_HEAD_TAGS = 'meta[name="description"], meta[name="robots"], meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"], link[rel="alternate"], script[type="application/ld+json"]';
let hoverTimer;
let linkWatcher;
let latestNavigation = 0;

const keyOf = (url) => url.pathname + url.search;

function routable(a, e) {
  if (!a || !a.href || (e && (e.defaultPrevented || e.button > 0 || hasModifier(e)))) return null;
  if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || /\.\w+$/.test(url.pathname)) return null;
  if (isHashOnCurrentPage(url)) return null;
  return url;
}

const isHashOnCurrentPage = (url) => keyOf(url) === keyOf(location) && Boolean(url.hash);

function preloadModulesOf(html) {
  const known = new Set([...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href')));
  for (const [, href] of html.matchAll(MODULE_PRELOAD)) {
    if (known.has(href)) continue;
    known.add(href);
    document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
  }
  return html;
}

function remember(key, request) {
  htmlRequestsByPath.delete(key);
  htmlRequestsByPath.set(key, request);
  if (htmlRequestsByPath.size > PREFETCH_LIMIT) htmlRequestsByPath.delete(htmlRequestsByPath.keys().next().value);
  return request;
}

function prefetch(url) {
  const key = keyOf(url);
  if (htmlRequestsByPath.has(key)) return remember(key, htmlRequestsByPath.get(key));
  const p = fetch(key, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok || !(r.headers.get('content-type') || '').includes('text/html')) throw new Error(String(r.status));
      return r.text();
    })
    .then(preloadModulesOf);
  p.catch(() => htmlRequestsByPath.get(key) === p && htmlRequestsByPath.delete(key));
  return remember(key, p);
}

const wantsLessData = () => navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || '');

function prefetchLinksWhenSeen() {
  linkWatcher?.disconnect();
  if (!touchOnly.matches || wantsLessData() || !('IntersectionObserver' in window)) return;
  linkWatcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      linkWatcher.unobserve(target);
      whenIdle(() => {
        const url = routable(target);
        if (url && keyOf(url) !== keyOf(location)) prefetch(url);
      });
    }
  });
  document.querySelectorAll(SEEN_PREFETCH_LINKS).forEach((a) => linkWatcher.observe(a));
}

const ignoreSkippedTransition = () => {};

export function transition(update) {
  if (!document.startViewTransition || reduceMotion.matches) {
    const done = Promise.resolve(update());
    return { updateCallbackDone: done, finished: done };
  }
  const vt = document.startViewTransition(update);
  vt.ready.catch(ignoreSkippedTransition);
  return vt;
}

function swapHead(doc) {
  document.title = doc.title;
  document.documentElement.lang = doc.documentElement.lang;
  document.documentElement.dataset.locale = doc.documentElement.dataset.locale;
  const head = document.head;
  head.querySelectorAll(SWAPPED_HEAD_TAGS).forEach((n) => n.remove());
  doc.head.querySelectorAll(SWAPPED_HEAD_TAGS).forEach((n) => head.append(n));
  const blocks = new Set([...doc.head.querySelectorAll('style[data-block]')].map((s) => s.dataset.block));
  head.querySelectorAll('style[data-block]').forEach((s) => blocks.has(s.dataset.block) || s.remove());
  doc.head.querySelectorAll('style[data-block]').forEach((s) => {
    if (!head.querySelector(`style[data-block="${s.dataset.block}"]`)) head.append(s);
  });
}

async function navigate(url, { pop = false } = {}) {
  const navigation = ++latestNavigation;
  let doc;
  try {
    doc = new DOMParser().parseFromString(await prefetch(url), 'text/html');
    if (!doc.getElementById(MAIN_ID)) throw new Error('not an app page');
  } catch {
    if (navigation === latestNavigation) location.assign(url.href);
    return;
  }
  if (navigation !== latestNavigation) return;
  if (!pop) {
    saveScroll();
    history.pushState({}, '', url.href);
  }
  const swap = () => {
    swapHead(doc);
    document.body.replaceWith(document.adoptNode(doc.body));
    const target = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (pop) scrollTo(0, history.state?.scroll || 0);
    else if (target) target.scrollIntoView();
    else scrollTo(0, 0);
    document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
    prefetchLinksWhenSeen();
    window.dispatchEvent(new CustomEvent('route:change'));
  };
  await transition(swap).updateCallbackDone;
}

const saveScroll = () => history.replaceState({ ...history.state, scroll: scrollY }, '');

function keepScrollOfEveryEntry() {
  let saving;
  addEventListener(
    'scroll',
    () => {
      clearTimeout(saving);
      saving = setTimeout(saveScroll, SCROLL_SAVE_DEBOUNCE_MS);
    },
    { passive: true },
  );
}

export function start() {
  history.scrollRestoration = 'manual';
  keepScrollOfEveryEntry();
  document.addEventListener('click', (e) => {
    const url = routable(e.target.closest?.('a'), e);
    if (!url) return;
    e.preventDefault();
    navigate(url);
  });
  const prefetchLinkTarget = (e) => {
    const url = routable(e.target.closest?.('a'));
    if (url && keyOf(url) !== keyOf(location)) prefetch(url);
  };
  document.addEventListener('pointerover', (e) => {
    clearTimeout(hoverTimer);
    if (e.pointerType === 'mouse') hoverTimer = setTimeout(() => prefetchLinkTarget(e), HOVER_INTENT_MS);
  });
  document.addEventListener('pointerout', () => clearTimeout(hoverTimer));
  document.addEventListener('pointerdown', prefetchLinkTarget, { passive: true });
  document.addEventListener('focusin', prefetchLinkTarget);
  prefetchLinksWhenSeen();
  addEventListener('popstate', () => {
    const url = new URL(location.href);
    if (document.body.dataset.path !== url.pathname) navigate(url, { pop: true });
  });
}
