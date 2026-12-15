import { layout } from '../layout.js';
import productPage from '../pages/product.js';
import homePage from '../pages/home.js';
import { createI18n } from '../js/i18n.js';
import { createCatalog } from '../js/catalog.js';
import { productFile } from '../js/cms.js';

export const SITE = 'content/site.json';
export const CATALOG = 'content/catalog.json';

const OPEN = '';
const SEP = '';
const CLOSE = '';
const DIGIT_ZERO = 0xe010;
const MARKERS = /[--]/g;
const ENCODED_MARKERS = /%EE%80%(?:8[0-2]|9\d)/gi;
const IMAGE_TAG = '#cms=';
const RAW_TEXT_PARENTS = ['OPTION', 'TEXTAREA', 'TITLE', 'STYLE', 'SCRIPT'];
const DRAG_THRESHOLD = 4;
const PAGES = { pdp: productPage, home: homePage };
const STORE_FIELDS = ['finishes', 'sizing', 'pricing'];
const PLACEHOLDER_TEXTS = {
  description: { nl: 'Klik hier om de omschrijving te schrijven.', en: 'Click here to write the description.' },
  materials: { nl: 'Klik hier om de materialen te beschrijven.', en: 'Click here to describe the materials.' },
  care: { nl: 'Klik hier om het onderhoud te beschrijven.', en: 'Click here to describe the care.' },
};
const PLACEHOLDER_IMAGES = ['image', 'altImage'];
const PLACEHOLDER_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200"><rect width="1200" height="1200" fill="#ebe8e3"/><path d="M540 560h120M600 500v120" stroke="#8a857e" stroke-width="12" stroke-linecap="round"/><text x="600" y="700" font-family="sans-serif" font-size="40" fill="#8a857e" text-anchor="middle">Foto toevoegen</text></svg>',
)}`;
const NO_FINISH = { id: 'nog-geen-afwerking', color: 'transparent', name: { nl: 'Nog geen afwerking', en: 'No finish yet' } };

const encodeId = (n) => [...String(n)].map((d) => String.fromCharCode(DIGIT_ZERO + Number(d))).join('');
const decodeId = (s) => Number([...s].map((c) => c.charCodeAt(0) - DIGIT_ZERO).join(''));
const clean = (s) => s.replace(MARKERS, '').replace(ENCODED_MARKERS, '');
const hasMarker = (s) => s.includes(OPEN) || s.includes(CLOSE) || /%EE%80%/i.test(s);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const withoutSchema = ({ $schema, ...rest }) => rest;
const number = (v) => (Number.isFinite(v) ? v : 0);
const hasText = (v) => isObject(v) && Object.values(v).some((s) => typeof s === 'string' && s.trim());
const hasImage = (v) => isObject(v) && typeof v.file === 'string' && v.file !== '';

function withAllLocales(node, locales) {
  if (Array.isArray(node)) return node.map((v) => withAllLocales(v, locales));
  if (!isObject(node)) return node;
  const keys = Object.keys(node);
  if (keys.length && keys.every((k) => locales.includes(k))) return Object.fromEntries(locales.map((l) => [l, node[l] ?? '']));
  return Object.fromEntries(keys.map((k) => [k, withAllLocales(node[k], locales)]));
}

function renderable(doc) {
  const sized = !('dimensions' in doc);
  const finishes = (doc.finishes ?? []).filter((f) => f?.id);
  const texts = Object.fromEntries(Object.entries(PLACEHOLDER_TEXTS).filter(([key]) => !hasText(doc[key])));
  const images = Object.fromEntries(PLACEHOLDER_IMAGES.filter((key) => !hasImage(doc[key])).map((key) => [key, { src: PLACEHOLDER_IMAGE, position: '50% 50%' }]));
  return {
    ...doc,
    ...texts,
    ...images,
    name: doc.name || 'Naam',
    tone: doc.tone || 'light',
    summary: doc.summary ?? { nl: '', en: '' },
    finishes: finishes.length ? finishes : [NO_FINISH],
    pricing: sized ? { base: number(doc.pricing?.base), perSizeStep: number(doc.pricing?.perSizeStep) } : { fixed: number(doc.pricing?.fixed) },
    ...(sized && { sizing: { shape: doc.sizing?.shape || 'square', heights: (doc.sizing?.heights ?? []).filter(Number.isFinite), width: number(doc.sizing?.width) } }),
    gallery: (doc.gallery ?? []).filter(hasImage),
  };
}

const sizes = new Map();
function measure(url) {
  if (!sizes.has(url)) {
    sizes.set(
      url,
      new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve({ width: image.naturalWidth || 1, height: image.naturalHeight || 1 });
        image.onerror = () => resolve({ width: 1, height: 1 });
        image.src = url;
      }),
    );
  }
  return sizes.get(url);
}

function tracer(file, locales) {
  const paths = [];
  const idOf = (path) => paths.push(path) - 1;
  const mark = (value, path) => `${OPEN}${encodeId(idOf(path))}${SEP}${value}${CLOSE}`;
  const isTraced = (path) => path[0] === file && !STORE_FIELDS.includes(path[1]);

  function text(node, path) {
    if (!isTraced(path)) return node;
    if (Array.isArray(node)) return node.map((v, i) => text(v, [...path, i]));
    if (isObject(node)) return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, text(v, [...path, k])]));
    const isText = typeof node === 'string' && (path.length === 2 ? path[1] === 'name' : locales.includes(path.at(-1)));
    return isText ? mark(node, path) : node;
  }

  const imageUrl = (url, path) => (isTraced(path) ? `${url}${IMAGE_TAG}${idOf(path)}` : url);
  return { paths, text, imageUrl };
}

function imageResolver(trace, mediaUrl) {
  const media = async (src, position, path) => {
    const url = src.startsWith('data:') ? src : mediaUrl(src);
    return { src: trace.imageUrl(url, path), ...(await measure(url)), ...(position && { position }) };
  };

  async function contentImage(node, path) {
    if (typeof node.file === 'string') {
      const { file, thumbnail, ...rest } = node;
      const image = { ...rest, ...(await media(`/media/${file}`, node.position, path)) };
      return thumbnail ? { ...image, thumbnail: await media(`/media/${thumbnail}`, node.position, path) } : image;
    }
    return { ...node, ...(await media(node.src, node.position, path)) };
  }

  const isContentImage = (node) => typeof node.file === 'string' || (typeof node.src === 'string' && (node.src.startsWith('/media/') || node.src.startsWith('data:')));

  async function resolve(node, path) {
    if (Array.isArray(node)) return Promise.all(node.map((v, i) => resolve(v, [...path, i])));
    if (!isObject(node)) return node;
    if (isContentImage(node)) return contentImage(node, path);
    return Object.fromEntries(await Promise.all(Object.entries(node).map(async ([k, v]) => [k, await resolve(v, [...path, k])])));
  }
  return resolve;
}

export async function renderPreview(docs, file, pageKey, locale, mediaUrl) {
  const locales = Object.keys(docs[SITE].locales);
  const trace = tracer(file, locales);
  const resolve = imageResolver(trace, mediaUrl);
  const edited = withAllLocales(renderable(withoutSchema(docs[file])), locales);
  const listed = docs[CATALOG].products.filter((id) => docs[productFile(id)] && productFile(id) !== file);
  const others = await Promise.all(listed.map(async (id) => ({ ...(await resolve(withoutSchema(docs[productFile(id)]), [productFile(id)])), stock: null })));
  const product = { ...trace.text(await resolve(edited, [file]), [file]), stock: null };
  const site = { ...(await resolve(withoutSchema(docs[SITE]), [SITE])), basePath: '' };
  const catalog = createCatalog({ ...withoutSchema(docs[CATALOG]), products: [product, ...others] });
  const page = PAGES[pageKey];
  const ctx = { site, catalog, i18n: createI18n(site, locale), locale, route: page.route, item: page === productPage ? product.id : '', current: page.route };
  return { html: layout(ctx, page), paths: trace.paths };
}

function tokens(text) {
  const out = [];
  let depth = 0;
  let buffer = '';
  let id = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === OPEN) {
      const end = text.indexOf(SEP, i);
      if (depth === 0) {
        if (buffer) out.push({ text: buffer });
        buffer = '';
        id = decodeId(text.slice(i + 1, end));
      }
      depth++;
      i = end;
    } else if (c === CLOSE) {
      if (depth === 0) continue;
      depth--;
      if (depth === 0) {
        out.push({ id, text: buffer });
        buffer = '';
      }
    } else buffer += c;
  }
  if (buffer) out.push({ text: clean(buffer) });
  return out;
}

function showHeroSlide(root, index) {
  const hero = root.querySelector('.hero');
  if (!hero || index < 0) return;
  const toggle = (selector, apply) => hero.querySelectorAll(selector).forEach((el, k) => apply(el, k === index));
  toggle('.hero__slide', (el, on) => el.setAttribute('aria-hidden', String(!on)));
  toggle('.hero__panel', (el, on) => {
    el.setAttribute('aria-hidden', String(!on));
    el.inert = !on;
  });
  toggle('.hero__thumb', (el, on) => el.setAttribute('aria-current', String(on)));
  const tone = [...hero.querySelectorAll('.hero__slide')[index].classList].find((c) => /--(dark|light)$/.test(c));
  if (tone) hero.dataset.tone = tone.split('--')[1];
}

function cleanAttributes(root) {
  for (const el of root.querySelectorAll('*')) for (const a of el.attributes) if (hasMarker(a.value)) a.value = clean(a.value);
}

const imageOf = (target) => target.closest?.(`img[src*="${IMAGE_TAG}"]`);
const imageId = (img) => img.getAttribute('src').split(IMAGE_TAG)[1];
const percent = (v) => Math.round(Math.min(1, Math.max(0, v)) * 100);

function positionAt(e, img) {
  const r = img.getBoundingClientRect();
  return `${percent((e.clientX - r.left) / r.width)}% ${percent((e.clientY - r.top) / r.height)}%`;
}

function caretToEnd(el) {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const selection = el.ownerDocument.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function createPreview(frame, hooks) {
  let paths = [];
  let editing = null;
  let drag = null;
  let selectedId = null;

  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${hooks.cssUrl}"></head><body></body></html>`);
  doc.close();
  const win = frame.contentWindow;

  const twins = (id) => [...doc.querySelectorAll(`[data-cms="${id}"]`)];
  const imagesWith = (id) => [...doc.querySelectorAll(`img[src$="${IMAGE_TAG}${id}"]`)];
  const keyOf = (el) => ({ id: el.dataset.cms, nth: twins(el.dataset.cms).indexOf(el) });
  const isBlank = (id) => !String(hooks.textAt(paths[id]) ?? '').trim();

  function editable({ id, text }) {
    const span = doc.createElement('span');
    const blank = isBlank(id);
    span.className = blank ? 'cms-text cms-text--placeholder' : 'cms-text';
    span.dataset.cms = id;
    if (blank) span.dataset.placeholder = text || 'Nog in te vullen';
    try {
      span.contentEditable = 'plaintext-only';
    } catch {
      span.contentEditable = 'true';
    }
    span.textContent = blank ? '' : text;
    return span;
  }

  function bindTexts(root) {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const marked = [];
    while (walker.nextNode()) if (hasMarker(walker.currentNode.data)) marked.push(walker.currentNode);
    for (const node of marked) {
      if (RAW_TEXT_PARENTS.includes(node.parentNode.nodeName)) node.data = clean(node.data);
      else node.replaceWith(...tokens(node.data).map((t) => (t.id == null ? doc.createTextNode(t.text) : editable(t))));
    }
  }

  function markSelected() {
    doc.querySelectorAll('.cms-image--selected').forEach((el) => el.classList.remove('cms-image--selected'));
    if (selectedId != null) imagesWith(selectedId).forEach((el) => el.classList.add('cms-image--selected'));
  }

  function selectImage(img) {
    selectedId = img ? imageId(img) : null;
    markSelected();
    hooks.onImage(img ? paths[selectedId] : null);
  }

  function onFocusIn(e) {
    const el = e.target.closest?.('.cms-text');
    if (!el) return;
    const path = paths[el.dataset.cms];
    const raw = hooks.textAt(path) ?? '';
    editing = { el, path, raw, shown: el.textContent, changed: false };
    if (el.textContent !== raw) {
      el.textContent = raw;
      caretToEnd(el);
    }
    selectImage(null);
  }

  function onInput() {
    if (!editing) return;
    const value = editing.el.textContent.replace(/ /g, ' ');
    editing.changed = value !== editing.raw;
    hooks.onText(editing.path, value);
  }

  function onFocusOut(e) {
    if (!editing) return;
    const done = editing;
    editing = null;
    const next = e.relatedTarget?.closest?.('.cms-text');
    if (done.changed) hooks.onCommit(next ? keyOf(next) : null);
    else done.el.textContent = done.shown;
  }

  function onKeyDown(e) {
    if (!editing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      editing.el.blur();
    } else if (e.key === 'Escape') {
      hooks.onText(editing.path, editing.raw);
      editing.changed = false;
      editing.el.blur();
    } else if (e.key === ' ' && editing.el.closest('button, summary')) {
      e.preventDefault();
      doc.execCommand('insertText', false, ' ');
    }
  }

  function onClick(e) {
    const thumb = e.target.closest('.hero__thumb');
    if (thumb) return showHeroSlide(doc, Number(thumb.dataset.index));
    const link = e.target.closest('a[href]');
    if (!link) return;
    const inPage = link.getAttribute('href').startsWith('#') && !e.target.closest('.cms-text') && !imageOf(e.target);
    if (!inPage) e.preventDefault();
  }

  function onPointerDown(e) {
    const img = imageOf(e.target);
    if (!img) {
      if (!e.target.closest('.cms-text')) selectImage(null);
      return;
    }
    e.preventDefault();
    selectImage(img);
    drag = { img, x: e.clientX, y: e.clientY, moved: false };
    img.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_THRESHOLD) return;
    drag.moved = true;
    const position = positionAt(e, drag.img);
    imagesWith(imageId(drag.img)).forEach((el) => el.style.setProperty('--pos', position));
    hooks.onPosition(paths[imageId(drag.img)], position);
  }

  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  doc.addEventListener('input', onInput);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('click', onClick);
  doc.addEventListener('submit', (e) => e.preventDefault());
  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointermove', onPointerMove);
  doc.addEventListener('pointerup', () => (drag = null));
  doc.addEventListener('dragstart', (e) => e.preventDefault());
  win.addEventListener('scroll', () => hooks.onScroll(), { passive: true });

  function mount({ html, paths: traced }, { keepScroll = false, focus = null, highlight = '' } = {}) {
    if (editing) return false;
    paths = traced;
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const scroll = win.scrollY;
    doc.documentElement.lang = parsed.documentElement.lang;
    doc.body.replaceWith(doc.importNode(parsed.body, true));
    bindTexts(doc.body);
    cleanAttributes(doc.body);
    showHeroSlide(doc, (doc.querySelector('.hero')?.dataset.products.split(' ') ?? []).indexOf(highlight));
    win.scrollTo(0, keepScroll ? scroll : 0);
    markSelected();
    const target = focus && twins(focus.id)[focus.nth];
    if (target) {
      target.focus();
      caretToEnd(target);
    }
    return true;
  }

  return {
    mount,
    selectedImage: () => (selectedId == null ? null : imagesWith(selectedId)[0] ?? null),
    selectImageAt(path) {
      const key = JSON.stringify(path);
      const id = paths.findIndex((p, i) => JSON.stringify(p) === key && imagesWith(i).length);
      selectedId = id < 0 ? null : String(id);
      markSelected();
      return this.selectedImage();
    },
  };
}
