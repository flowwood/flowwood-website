import { esc } from '../js/bem.js';
import { createI18n } from '../js/i18n.js';
import { createValidator } from '../js/schema.js';
import { ID, MAX_IMAGE_EDGE, MEDIA_BUDGET, MODEL, SCHEMA_PATHS, canonical, checkSave, draftFile, draftIdOf, mediaSources, productFile, productIdOf, schemaFor, toBase64 } from '../js/cms.js';
import { CATALOG, SITE, createPreview, renderPreview } from './preview.js';

const API = new URL('../api/cms', location.href).href;
const PREVIEW_CSS = new URL('./preview.css', location.href).href;
const LOCALES = ['nl', 'en'];
const STATUS_POLL_MS = 5000;
const PREVIEW_DELAY_MS = 250;
const MODEL_REF = '../../model.json';
const WIDTHS = [
  { id: 'desktop', label: 'Desktop', px: 1440 },
  { id: 'tablet', label: 'Tablet', px: 834 },
  { id: 'mobile', label: 'Mobiel', px: 390 },
];
const TABS = [
  { id: 'basis', label: 'Basis' },
  { id: 'pdp', label: 'PDP' },
  { id: 'winkel', label: 'Winkel' },
  { id: 'home', label: 'Startpagina' },
];
const PREVIEW_TABS = ['pdp', 'home'];
const HOME_SPOTS = [
  { id: 'hero', label: 'Uitgelicht', hint: 'In de grote carrousel bovenaan de startpagina.' },
  { id: 'collection', label: 'Nieuw in de collectie', hint: 'In de rij producten onder de carrousel.' },
];
const KINDS = [
  { id: 'sized', label: 'Op maat', hint: 'Standaardhoogtes, een meerprijs per hoogte en maatwerk.' },
  { id: 'fixed', label: 'Vaste maat', hint: 'Eén maat, één prijs en één afwerking.' },
];

const FIELDS = {
  name: { label: 'Naam', tab: 'basis' },
  summary: { label: 'Korte omschrijving', tab: 'basis' },
  image: { label: 'Hoofdfoto', tab: 'pdp' },
  tone: { label: 'Toon van de hoofdfoto', tab: 'pdp' },
  altImage: { label: 'Tweede foto', tab: 'pdp', recommended: true },
  gallery: { label: 'Meer foto’s', tab: 'pdp', recommended: true },
  description: { label: 'Omschrijving', tab: 'pdp', recommended: true },
  materials: { label: 'Materialen', tab: 'pdp', recommended: true },
  care: { label: 'Onderhoud', tab: 'pdp', recommended: true },
  availability: { label: 'Beschikbaarheid', tab: 'pdp' },
  related: { label: 'Ook leuk', tab: 'pdp', recommended: true },
  pricing: { label: 'Prijs', tab: 'winkel' },
  sizing: { label: 'Maten', tab: 'winkel' },
  dimensions: { label: 'Afmetingen', tab: 'winkel' },
  finishes: { label: 'Afwerkingen', tab: 'winkel' },
};
const OPTIONAL_TEXTS = ['description', 'materials', 'care', 'availability'];

const LABELS = {
  name: 'Naam',
  tone: 'Toon van de hoofdfoto (linksonder)',
  image: 'Hoofdfoto',
  altImage: 'Tweede foto',
  summary: 'Korte omschrijving',
  dimensions: 'Afmetingen',
  sizing: 'Maten',
  shape: 'Vorm',
  heights: 'Hoogtes (cm, komma’s ertussen)',
  width: 'Breedte (cm)',
  pricing: 'Prijs',
  base: 'Prijs bij de laagste hoogte (€)',
  perSizeStep: 'Meerprijs per volgende hoogte (€)',
  fixed: 'Prijs (€)',
  finishes: 'Afwerkingen',
  color: 'Staalkleur',
  position: 'Uitsnede (bv. 50% 60%)',
  availability: 'Beschikbaarheid',
};

const state = {
  head: null,
  schemas: {},
  original: {},
  docs: {},
  uploads: {},
  previews: {},
  stock: {},
  stockOriginal: {},
  filter: 'all',
  view: { locale: LOCALES[0], width: WIDTHS[0].id },
  tool: null,
  scale: 1,
  open: new Set(),
  busy: false,
};

const $ = (s) => document.querySelector(s);
const humanize = (key) => String(key).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
const labelOf = (key) => LABELS[key] || humanize(key);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isLocalized = (v) => isObject(v) && Object.keys(v).length === LOCALES.length && LOCALES.every((l) => l in v);
const isImage = (v) => isObject(v) && ('src' in v || 'file' in v);
const imageSrc = (v) => v.src ?? (v.file ? `/media/${v.file}` : '');
const isPrimitive = (v) => v === null || typeof v !== 'object';
const encodePath = (path) => esc(JSON.stringify(path));
const isProductFile = (file) => Boolean(productIdOf(file) || draftIdOf(file));
const isProductId = (path) => path.length === 2 && path[1] === 'id' && isProductFile(path[0]);
const slugOf = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function getAt(node, path) {
  return path.reduce((o, k) => o?.[k], node);
}

function setAt(node, path, value) {
  let parent = node;
  path.slice(0, -1).forEach((k, i) => {
    parent[k] ??= typeof path[i + 1] === 'number' ? [] : {};
    parent = parent[k];
  });
  parent[path[path.length - 1]] = value;
}

function schemaAt(root, path) {
  const resolve = (s) => (s?.$ref ? resolve(s.$ref.slice(2).split('/').reduce((o, k) => o[k], root)) : s);
  return path.reduce((s, k) => {
    const r = resolve(s);
    if (!r) return undefined;
    if (typeof k === 'number') return r.items;
    return r.properties?.[k] ?? (typeof r.additionalProperties === 'object' ? r.additionalProperties : undefined);
  }, root);
}

function resolvedSchema(path) {
  const root = state.schemas[isProductFile(path[0]) ? MODEL : schemaFor(path[0])];
  let s = schemaAt(root, path.slice(1));
  while (s?.$ref) s = s.$ref.slice(2).split('/').reduce((o, k) => o[k], root);
  return s || {};
}

let validateProduct;

const isEmpty = (v) =>
  v == null || (Array.isArray(v) && !v.length) || (isImage(v) && !v.file && !v.src) || (isObject(v) && !isImage(v) && LOCALES.some((l) => l in v) && LOCALES.every((l) => !String(v[l] ?? '').trim()));

function splitError(error) {
  const at = error.indexOf(': ');
  return [error.slice(0, at), error.slice(at + 2)];
}

function missingOf(doc) {
  validateProduct ??= createValidator(state.schemas[MODEL]);
  const found = new Map();
  const add = (key, locale, required) => {
    if (!FIELDS[key]) return;
    const item = found.get(key) ?? { key, ...FIELDS[key], required, locales: new Set() };
    item.required ||= required;
    if (locale) item.locales.add(locale);
    found.set(key, item);
  };
  for (const error of validateProduct(doc)) {
    const [path, message] = splitError(error);
    const parts = path.split('/').filter(Boolean);
    const key = parts[0] ?? /^missing (\w+)$/.exec(message)?.[1];
    if (key) add(key, parts.length ? LOCALES.find((l) => parts.at(-1) === l || message === `missing ${l}`) : undefined, true);
  }
  for (const [key, field] of Object.entries(FIELDS)) if (field.recommended && isEmpty(doc[key])) add(key, undefined, false);
  const order = Object.keys(FIELDS);
  return [...found.values()]
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map((item) => ({ ...item, text: item.locales.size && item.locales.size < LOCALES.length ? `${item.label} (${[...item.locales].map((l) => l.toUpperCase()).join(', ')})` : item.label }));
}

const kindOf = (doc) => ('sizing' in doc ? 'sized' : 'dimensions' in doc ? 'fixed' : null);
const hasBasics = (doc) => Boolean(String(doc.name ?? '').trim() && LOCALES.every((l) => String(doc.summary?.[l] ?? '').trim()) && kindOf(doc));
const fileOf = (id) => [productFile(id), draftFile(id)].find((f) => f in state.docs);
const byName = (a, b) => String(a.doc.name).localeCompare(String(b.doc.name));

function entryOf(file) {
  const doc = state.docs[file];
  return { id: doc.id, file, doc, draft: Boolean(draftIdOf(file)), missing: missingOf(doc) };
}

function products() {
  const published = state.docs[CATALOG].products.filter((id) => productFile(id) in state.docs).map((id) => entryOf(productFile(id)));
  const drafts = Object.keys(state.docs).filter(draftIdOf).map(entryOf).sort(byName);
  return [...published, ...drafts];
}

function route() {
  const [screen, id, tab] = location.hash.replace(/^#\/?/, '').split('/');
  if (screen === 'nieuw') return { screen: 'new' };
  if (screen === 'product' && fileOf(id)) return { screen: 'product', id, file: fileOf(id), tab: TABS.some((t) => t.id === tab) ? tab : 'basis' };
  return { screen: 'list' };
}

const productHash = (id, tab = 'basis') => `#/product/${id}/${tab}`;
const hasPreview = (r = route()) => r.screen === 'product' && PREVIEW_TABS.includes(r.tab);
const spotList = (spot) => state.docs[SITE].home[spot].products;
const spotsOf = (id) => HOME_SPOTS.filter((s) => spotList(s.id).includes(id));

const stockChanges = () => Object.fromEntries(Object.entries(state.stock).filter(([id, q]) => q !== (state.stockOriginal[id] ?? null)));
const dirtyFiles = () => Object.keys(state.docs).filter((f) => canonical(state.docs[f]) !== state.original[f]);
const removedFiles = () => Object.keys(state.original).filter((f) => !(f in state.docs));
const isDirty = () => dirtyFiles().length + removedFiles().length + Object.keys(stockChanges()).length > 0;

function setStatus(text) {
  $('.admin__status').textContent = text;
}

function refreshSave() {
  $('.admin__save').disabled = state.busy || !isDirty();
}

async function api(path = '', init) {
  const response = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

async function load() {
  const { status, body } = await api();
  if (status !== 200) throw new Error(body.errors?.join(', ') || `HTTP ${status}`);
  state.head = body.head;
  state.stock = { ...body.stock };
  state.stockOriginal = { ...body.stock };
  for (const [f, text] of Object.entries(body.files)) {
    if (text == null) continue;
    if (SCHEMA_PATHS.includes(f)) state.schemas[f] = JSON.parse(text);
    else {
      state.original[f] = text;
      state.docs[f] = JSON.parse(text);
    }
  }
}

function previewOf(src) {
  if (state.previews[src]) return state.previews[src];
  if (src.startsWith('/media/')) return `${API}/media/${src.slice('/media/'.length)}`;
  return src;
}

const money = (n) => createI18n(state.docs[SITE], 'nl').money(n);
const isPrice = (n) => Number.isFinite(n);

function priceOf(doc) {
  if (kindOf(doc) === 'sized') return isPrice(doc.pricing?.base) ? `vanaf ${money(doc.pricing.base)}` : '—';
  return isPrice(doc.pricing?.fixed) ? money(doc.pricing.fixed) : '—';
}

function thumbOf(doc) {
  const file = doc.image?.thumbnail || doc.image?.file;
  return file ? `<img class="admin__thumb-image" src="${esc(previewOf(`/media/${file}`))}" alt="" loading="lazy">` : '';
}

function field(label, control, hint) {
  return `<label class="admin__field"><span class="admin__label">${esc(label)}</span>${control}${hint ? `<span class="admin__hint">${esc(hint)}</span>` : ''}</label>`;
}

function textControl(value, path, schema) {
  const attrs = `class="admin__input" data-path="${encodePath(path)}"${schema.pattern ? ` pattern="${esc(schema.pattern)}"` : ''}${isProductId(path) ? ' readonly' : ''}`;
  if (schema.enum) return `<select ${attrs} data-kind="text">${schema.enum.includes(value) ? '' : '<option value=""></option>'}${schema.enum.map((o) => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (String(value).length > 70 || String(value).includes('\n')) return `<textarea ${attrs} data-kind="text" rows="${Math.min(8, Math.ceil(String(value).length / 70) + 1)}">${esc(value)}</textarea>`;
  return `<input ${attrs} data-kind="text" value="${esc(value)}">`;
}

function primitive(key, value, path) {
  const schema = resolvedSchema(path);
  if (typeof value === 'boolean') return field(labelOf(key), `<input type="checkbox" data-path="${encodePath(path)}" data-kind="boolean"${value ? ' checked' : ''}>`);
  const numeric = typeof value === 'number' || schema.type === 'number' || schema.type === 'integer';
  if (numeric) return field(labelOf(key), `<input class="admin__input" type="number" min="0" step="any" data-path="${encodePath(path)}" data-kind="number" value="${value ?? ''}">`, schema.description);
  return field(labelOf(key), textControl(value ?? '', path, schema), schema.description);
}

function localized(key, value, path, hint = '') {
  const control = (l) => {
    const text = value?.[l] ?? '';
    const rows = Math.min(8, Math.ceil(String(text).length / 50) + 1);
    return `<textarea class="admin__input" data-path="${encodePath([...path, l])}" data-kind="text" rows="${rows}" lang="${l}">${esc(text)}</textarea>`;
  };
  return `<div class="admin__field"><span class="admin__label">${esc(labelOf(key))}</span><div class="admin__pair">${LOCALES.map((l) => field(l.toUpperCase(), control(l))).join('')}</div>${hint ? `<span class="admin__hint">${esc(hint)}</span>` : ''}</div>`;
}

function image(label, value, path) {
  const src = value ? imageSrc(value) : '';
  const preview = src ? `<img class="admin__preview" src="${esc(previewOf(src))}" alt="">` : '<div class="admin__preview"></div>';
  const position = value && 'position' in value ? field(labelOf('position'), `<input class="admin__input" data-path="${encodePath([...path, 'position'])}" data-kind="text" value="${esc(value.position)}">`) : '';
  return `<fieldset class="admin__group"><legend class="admin__legend">${esc(label)}</legend><div class="admin__image">${preview}<div class="admin__image-fields">
    ${field(src ? 'Andere foto' : 'Foto kiezen', `<input type="file" accept="image/*" data-upload="${encodePath(path)}">`, 'Wordt automatisch verkleind en gecomprimeerd.')}
    ${position}
  </div></div></fieldset>`;
}

function primitiveList(key, value, path) {
  const schema = resolvedSchema([...path, 0]);
  const kind = schema.type === 'integer' || schema.type === 'number' || typeof value[0] === 'number' ? 'numbers' : 'words';
  return field(labelOf(key), `<input class="admin__input" data-path="${encodePath(path)}" data-kind="${kind}" value="${esc(value.join(', '))}">`, resolvedSchema(path).description);
}

function itemTitle(item, i) {
  const name = typeof item?.name === 'string' ? item.name : isObject(item?.name) ? item.name.nl : '';
  return [name, item?.id].filter(Boolean).join(' · ') || `#${i + 1}`;
}

function listItem({ listPath, length, i, title, body }) {
  const list = encodePath(listPath);
  const itemPath = JSON.stringify([...listPath, i]);
  const open = state.open.has(itemPath) ? ' open' : '';
  const move = (dir, disabled, label, glyph) => `<button class="admin__icon" type="button" data-move="${dir}" data-list="${list}" data-index="${i}" aria-label="${label}"${disabled ? ' disabled' : ''}>${glyph}</button>`;
  return `<details class="admin__item" data-item="${esc(itemPath)}"${open}><summary class="admin__summary"><span class="admin__summary-text">${esc(title)}</span>
        ${move(-1, i === 0, 'Omhoog', '↑')}${move(1, i === length - 1, 'Omlaag', '↓')}
        <button class="admin__icon" type="button" data-remove data-list="${list}" data-index="${i}" aria-label="Verwijderen">×</button></summary>
        <div class="admin__item-body">${body}</div></details>`;
}

function objectList(key, value, path) {
  const items = value.map((item, i) => listItem({ listPath: path, length: value.length, i, title: itemTitle(item, i), body: fields(item, [...path, i]) }));
  return `<fieldset class="admin__group"><legend class="admin__legend">${esc(labelOf(key))}</legend>${items.join('')}
    <button class="admin__add button button--outline button--small" type="button" data-add data-list="${encodePath(path)}">+ Toevoegen</button></fieldset>`;
}

function node(key, value, path) {
  if (isLocalized(value)) return localized(key, value, path);
  if (isImage(value)) return image(labelOf(key), value, path);
  if (isPrimitive(value)) return primitive(key, value, path);
  if (Array.isArray(value)) return value.every(isPrimitive) ? primitiveList(key, value, path) : objectList(key, value, path);
  return `<fieldset class="admin__group"><legend class="admin__legend">${esc(labelOf(key))}</legend>${fields(value, path)}</fieldset>`;
}

function fields(obj, path) {
  return Object.entries(obj ?? {})
    .filter(([k]) => !k.startsWith('$'))
    .map(([k, v]) => node(k, v, [...path, k]))
    .join('');
}

function renderErrors(errors) {
  return errors.length ? `<div class="admin__errors" role="alert"><strong>Nog niet opslaan:</strong><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '';
}

const warning = (label = 'Nog niet af') => `<span class="admin__warn" role="img" aria-label="${esc(label)}" title="${esc(label)}">!</span>`;

function missingBox(entry) {
  if (!entry.missing.length) return '<p class="admin__done admin__missing-box">Alles is ingevuld.</p>';
  const items = entry.missing.map(
    (m) => `<li><a class="admin__link" href="${productHash(entry.id, m.tab)}">${esc(m.text)}</a> <span class="admin__hint">${m.required ? 'verplicht' : 'aanbevolen'} · ${esc(TABS.find((t) => t.id === m.tab).label)}</span></li>`,
  );
  return `<div class="admin__missing admin__missing-box">${warning()}<div><strong>Nog niet af</strong><ul class="admin__missing-list">${items.join('')}</ul></div></div>`;
}

const FILTERS = [
  { id: 'all', label: 'Alle', test: () => true },
  { id: 'incomplete', label: 'Niet af', test: (p) => p.missing.length > 0 },
  { id: 'draft', label: 'Concept', test: (p) => p.draft },
  { id: 'online', label: 'Online', test: (p) => !p.draft },
  ...HOME_SPOTS.map((s) => ({ id: s.id, label: s.label, test: (p) => spotList(s.id).includes(p.id) })),
];

function filtersOf(list) {
  const missingKeys = Object.keys(FIELDS).filter((key) => list.some((p) => p.missing.some((m) => m.key === key)));
  const byMissing = missingKeys.map((key) => ({ id: `missing:${key}`, label: `${FIELDS[key].label} ontbreekt`, test: (p) => p.missing.some((m) => m.key === key) }));
  return [...FILTERS, ...byMissing];
}

function stockControl(p) {
  if (p.draft) return '<span class="admin__hint">Na online zetten</span>';
  const value = state.stock[p.id] ?? '';
  return `<input class="admin__input admin__stock" type="number" min="0" step="1" inputmode="numeric" data-stock="${esc(p.id)}" value="${value}" placeholder="Op bestelling" aria-label="Voorraad van ${esc(p.doc.name || p.id)}">`;
}

function productRow(p) {
  const name = p.doc.name || p.id;
  const missing = p.missing.length ? `<span class="admin__row-missing">Ontbreekt: ${esc(p.missing.map((m) => m.text).join(', '))}</span>` : '';
  return `<li class="admin__row">
    <a class="admin__row-main" href="${productHash(p.id)}">
      <span class="admin__thumb">${thumbOf(p.doc)}</span>
      <span class="admin__row-text">
        <span class="admin__row-name">${p.missing.length ? warning() : ''}${esc(name)}</span>
        <span class="admin__hint">${esc(p.doc.summary?.nl ?? '')}</span>
        ${missing}
      </span>
    </a>
    <span class="admin__row-price">${esc(priceOf(p.doc))}</span>
    <span class="admin__row-stock">${stockControl(p)}</span>
    <span class="admin__badges"><span class="admin__badge${p.draft ? ' admin__badge--draft' : ''}">${p.draft ? 'Concept' : 'Online'}</span>${spotsOf(p.id).map((s) => `<span class="admin__badge admin__badge--spot">${esc(s.label)}</span>`).join('')}</span>
    <button class="admin__icon" type="button" data-delete="${esc(p.id)}" aria-label="${esc(name)} verwijderen">×</button>
  </li>`;
}

function overviewHtml() {
  const list = products();
  const filters = filtersOf(list);
  const active = filters.find((f) => f.id === state.filter) ?? filters[0];
  const chips = filters
    .map((f) => [f, list.filter(f.test).length])
    .filter(([f, n]) => n || f.id === 'all' || f.id === active.id)
    .map(([f, n]) => `<button class="admin__chip" type="button" data-filter="${esc(f.id)}" aria-pressed="${f.id === active.id}">${esc(f.label)} <span class="admin__count">${n}</span></button>`);
  const shown = list.filter(active.test);
  return `<section class="admin__overview">
    <div class="admin__head"><h1 class="admin__title">Producten</h1><a class="button button--primary button--small" href="#/nieuw">+ Nieuw product</a></div>
    <div class="admin__filters" role="group" aria-label="Filter">${chips.join('')}</div>
    <div class="admin__columns" aria-hidden="true"><span>Product</span><span>Prijs</span><span>Voorraad</span><span>Status</span><span></span></div>
    <ul class="admin__rows">${shown.map(productRow).join('') || '<li class="admin__hint admin__empty">Geen producten voor deze filter.</li>'}</ul>
    <p class="admin__hint">Voorraad leeg laten = op bestelling gemaakt. 0 = uitverkocht.</p>
  </section>`;
}

function kindChoices(name, current, attrs = '') {
  return `<fieldset class="admin__group admin__kinds"><legend class="admin__legend">Soort product</legend>${KINDS.map(
    (k) => `<label class="admin__kind"><input type="radio" name="${name}" value="${k.id}"${k.id === current ? ' checked' : ''} ${attrs}><span><strong>${esc(k.label)}</strong><span class="admin__hint">${esc(k.hint)}</span></span></label>`,
  ).join('')}</fieldset>`;
}

function newHtml() {
  const input = (name, attrs = '') => `<input class="admin__input" name="${name}" ${attrs}>`;
  return `<form class="admin__form" data-form="new">
    <div class="admin__head"><h1 class="admin__title">Nieuw product</h1></div>
    <p class="admin__hint">Begin met de basis. Daarna vul je de productpagina en de winkelgegevens in. Het product blijft een concept tot je het online zet.</p>
    ${field('Naam', input('name', 'required autocomplete="off"'))}
    ${field('Webadres', input('id', `required pattern="${esc(ID.source)}" autocomplete="off"`), 'Kleine letters en koppeltekens. Komt in het webadres (/nl/winkel/…/) en kan later niet meer veranderen.')}
    <div class="admin__field"><span class="admin__label">Korte omschrijving</span><div class="admin__pair">${LOCALES.map((l) => field(l.toUpperCase(), input(`summary-${l}`, `required lang="${l}"`))).join('')}</div><span class="admin__hint">Eén regel onder de naam, bv. “Vierkant · gerookt eikenfineer”.</span></div>
    ${kindChoices('kind', 'sized', 'required')}
    <div><button class="button button--primary" type="submit">Aanmaken</button></div>
  </form>`;
}

function basisHtml(entry) {
  const { doc, file } = entry;
  const next = hasBasics(doc)
    ? `<div class="admin__next"><a class="button button--primary button--small" href="${productHash(entry.id, 'pdp')}">Naar de productpagina →</a><a class="button button--outline button--small" href="${productHash(entry.id, 'winkel')}">Naar de winkelgegevens →</a></div>`
    : '<p class="admin__hint">Vul naam, korte omschrijving (NL en EN) en soort in om verder te gaan.</p>';
  return `<section class="admin__form">
    ${missingBox(entry)}
    ${field('Naam', textControl(doc.name ?? '', [file, 'name'], {}))}
    ${field('Webadres', `<input class="admin__input" value="${esc(doc.id)}" readonly>`, 'Kan niet meer veranderen.')}
    ${localized('summary', doc.summary, [file, 'summary'], 'Eén regel onder de naam. Ook de paginatitel.')}
    ${kindChoices('kind', kindOf(doc), 'data-kind-switch')}
    ${next}
  </section>`;
}

function stockHtml(entry) {
  if (entry.draft) return '<p class="admin__hint">Voorraad kan je instellen zodra het product online staat.</p>';
  return field('Voorraad', stockControl(entry), 'Leeg = op bestelling gemaakt. 0 = uitverkocht. Wordt meteen bewaard bij Opslaan; de winkel toont ze na de volgende publicatie.');
}

function winkelHtml(entry) {
  const { doc, file } = entry;
  const sized = kindOf(doc) === 'sized';
  return `<section class="admin__form">
    ${missingBox(entry)}
    ${node('pricing', doc.pricing ?? {}, [file, 'pricing'])}
    ${sized ? node('sizing', doc.sizing ?? {}, [file, 'sizing']) : localized('dimensions', doc.dimensions, [file, 'dimensions'], 'Zoals getoond, bv. “Ø 22 × 26 cm”.')}
    ${objectList('finishes', doc.finishes ?? [], [file, 'finishes'])}
    <fieldset class="admin__group"><legend class="admin__legend">Voorraad</legend>${stockHtml(entry)}</fieldset>
  </section>`;
}

function galleryHtml(doc, file) {
  const gallery = doc.gallery ?? [];
  const path = [file, 'gallery'];
  const items = gallery.map((item, i) => listItem({ listPath: path, length: gallery.length, i, title: item.file || `Foto ${i + 1}`, body: image(`Foto ${i + 3}`, item, [...path, i]) }));
  return `<fieldset class="admin__group"><legend class="admin__legend">Meer foto’s</legend>${items.join('')}
    ${field('Foto toevoegen', `<input type="file" accept="image/*" data-upload="${encodePath([...path, gallery.length])}">`)}</fieldset>`;
}

function relatedHtml(entry) {
  const others = products().filter((p) => !p.draft && p.id !== entry.id);
  const chosen = entry.doc.related ?? [];
  const boxes = others.map((p) => `<label class="admin__check"><input type="checkbox" data-related="${esc(p.id)}"${chosen.includes(p.id) ? ' checked' : ''}> ${esc(p.doc.name || p.id)}</label>`);
  return `<fieldset class="admin__group"><legend class="admin__legend">Ook leuk</legend><p class="admin__hint">Onderaan de productpagina.</p>${boxes.join('')}</fieldset>`;
}

function pdpPanelHtml(entry, errors) {
  const { doc, file } = entry;
  return `${renderErrors(errors)}
    ${missingBox(entry)}
    <p class="admin__hint">Klik op een tekst in de pagina om hem te typen. Klik op een foto om ze te vervangen, of sleep erin om de uitsnede te kiezen.</p>
    ${image('Hoofdfoto', doc.image, [file, 'image'])}
    ${primitive('tone', doc.tone ?? '', [file, 'tone'])}
    ${image('Tweede foto', doc.altImage, [file, 'altImage'])}
    ${galleryHtml(doc, file)}
    ${localized('availability', doc.availability, [file, 'availability'], 'Leeg laten voor de standaardtekst over levertijd.')}
    ${relatedHtml(entry)}`;
}

function spotHtml(entry, spot) {
  const list = spotList(spot.id);
  const at = list.indexOf(entry.id);
  const order = at < 0 ? '' : `<div class="admin__order"><span>Plaats ${at + 1} van ${list.length}</span>
      <button class="admin__icon" type="button" data-spot-move="-1" data-spot="${spot.id}" aria-label="Naar voren"${at === 0 ? ' disabled' : ''}>↑</button>
      <button class="admin__icon" type="button" data-spot-move="1" data-spot="${spot.id}" aria-label="Naar achteren"${at === list.length - 1 ? ' disabled' : ''}>↓</button></div>`;
  return `<label class="admin__check"><input type="checkbox" data-spot-toggle="${spot.id}"${at < 0 ? '' : ' checked'}${entry.draft ? ' disabled' : ''}> ${esc(spot.label)}</label>
    <span class="admin__hint">${esc(spot.hint)}</span>${order}`;
}

function heroPhotoHtml(entry) {
  const { doc, file } = entry;
  const clear = doc.heroImage ? '<button class="admin__add button button--outline button--small" type="button" data-clear-hero>Aparte foto weghalen</button>' : '';
  return `${image('Aparte foto voor de carrousel (optioneel)', doc.heroImage, [file, 'heroImage'])}${clear}
    <span class="admin__hint">Zonder aparte foto toont de carrousel de hoofdfoto.</span>`;
}

function homePanelHtml(entry, errors) {
  const [hero, collection] = HOME_SPOTS;
  const draft = entry.draft ? '<p class="admin__missing">Zet het product eerst online; daarna kan het op de startpagina.</p>' : '';
  return `${renderErrors(errors)}${draft}
    <p class="admin__hint">Beide zijn optioneel. Wat je aanvinkt, zie je meteen in de startpagina hiernaast.</p>
    <fieldset class="admin__group"><legend class="admin__legend">${esc(hero.label)}</legend>${spotHtml(entry, hero)}${heroPhotoHtml(entry)}</fieldset>
    <fieldset class="admin__group"><legend class="admin__legend">${esc(collection.label)}</legend>${spotHtml(entry, collection)}</fieldset>`;
}

function switchOptions(name, options, current) {
  return options.map((o) => `<button class="admin__switch-option" type="button" data-${name}="${o.id}" aria-pressed="${o.id === current}">${esc(o.label)}</button>`).join('');
}

function productBarHtml(r) {
  const entry = entryOf(r.file);
  const ready = hasBasics(entry.doc);
  const tabs = TABS.map((t) =>
    t.id === 'basis' || ready
      ? `<a class="admin__tab" href="${productHash(entry.id, t.id)}"${t.id === r.tab ? ' aria-current="page"' : ''}>${esc(t.label)}</a>`
      : `<span class="admin__tab" aria-disabled="true" title="Vul eerst de basis in">${esc(t.label)}</span>`,
  );
  const blocking = entry.missing.filter((m) => m.required);
  const publish = entry.draft
    ? `<button class="button button--primary button--small" type="button" data-publish="${esc(entry.id)}"${blocking.length ? ` disabled title="${esc(`Eerst invullen: ${blocking.map((m) => m.text).join(', ')}`)}"` : ''}>Online zetten</button>`
    : '';
  const switches = hasPreview(r)
    ? `<div class="admin__switch" role="group" aria-label="Taal">${switchOptions('locale', LOCALES.map((l) => ({ id: l, label: l.toUpperCase() })), state.view.locale)}</div>
       <div class="admin__switch" role="group" aria-label="Schermbreedte">${switchOptions('width', WIDTHS, state.view.width)}</div>`
    : '';
  return `<a class="admin__back admin__link" href="#/">← Alle producten</a>
    <span class="admin__product-name">${entry.missing.length ? warning() : ''}${esc(entry.doc.name || entry.id)}</span>
    <span class="admin__badge${entry.draft ? ' admin__badge--draft' : ''}">${entry.draft ? 'Concept' : 'Online'}</span>
    <nav class="admin__tabs" aria-label="Onderdelen">${tabs.join('')}</nav>
    <span class="admin__spacer"></span>
    ${switches}${publish}
    <button class="button button--outline button--small" type="button" data-delete="${esc(entry.id)}">Verwijderen</button>`;
}

function mainHtml(r, errors) {
  if (r.screen === 'new') return newHtml();
  if (r.screen === 'list') return renderErrors(errors) + overviewHtml();
  const entry = entryOf(r.file);
  return renderErrors(errors) + (r.tab === 'winkel' ? winkelHtml(entry) : basisHtml(entry));
}

function render(errors = []) {
  const r = route();
  const bar = $('.admin__product-bar');
  bar.hidden = r.screen !== 'product';
  bar.innerHTML = r.screen === 'product' ? productBarHtml(r) : '';
  $('.admin__workspace').hidden = !hasPreview(r);
  $('.admin__main').hidden = hasPreview(r);
  if (hasPreview(r)) $('.admin__panel').innerHTML = (r.tab === 'home' ? homePanelHtml : pdpPanelHtml)(entryOf(r.file), errors);
  else $('.admin__main').innerHTML = mainHtml(r, errors);
  refreshSave();
}

function refreshSummaries() {
  const r = route();
  if (r.screen !== 'product') return;
  $('.admin__product-bar').innerHTML = productBarHtml(r);
  const box = document.querySelector(`${hasPreview(r) ? '.admin__panel' : '.admin__main'} .admin__missing-box`);
  if (box) box.outerHTML = missingBox(entryOf(r.file));
}

function parseInput(el) {
  const kind = el.dataset.kind;
  if (kind === 'boolean') return el.checked;
  if (kind === 'number') return el.value === '' ? null : Number(el.value);
  if (kind === 'numbers') return el.value.split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  if (kind === 'words') return el.value.split(',').map((s) => s.trim()).filter(Boolean);
  return el.value;
}

function pruneTexts(file) {
  const doc = state.docs[file];
  if (!doc || !isProductFile(file)) return;
  for (const key of OPTIONAL_TEXTS) if (key in doc && isEmpty(doc[key])) delete doc[key];
}

function onInput(e) {
  if (e.target.matches('[data-stock]')) return onStock(e.target);
  if (e.target.closest('[data-form="new"]')) return onNewInput(e.target);
  const el = e.target.closest('[data-path]');
  if (!el) return;
  const path = JSON.parse(el.dataset.path);
  setAt(state.docs, path, parseInput(el));
  pruneTexts(path[0]);
  el.ariaInvalid = String(!el.checkValidity());
  refreshSave();
  refreshSummaries();
  if (hasPreview()) schedulePreview();
}

function onStock(el) {
  const value = el.value.trim();
  state.stock[el.dataset.stock] = value === '' ? null : Math.max(0, Math.floor(Number(value)));
  refreshSave();
}

function onNewInput(el) {
  const form = el.form;
  if (el.name === 'id') el.dataset.touched = 'true';
  if (el.name === 'name' && !form.elements.id.dataset.touched) form.elements.id.value = slugOf(el.value);
}

function scaffoldFor(kind) {
  if (kind === 'fixed') return { dimensions: { nl: '', en: '' }, pricing: { fixed: null } };
  return { sizing: { shape: 'square', heights: [], width: null }, pricing: { base: null, perSizeStep: null } };
}

const blankFinish = () => ({ id: '', color: '', name: { nl: '', en: '' } });

function idProblem(id) {
  if (!ID.test(id)) return `“${id}” kan geen webadres zijn: gebruik kleine letters, cijfers en koppeltekens.`;
  if (fileOf(id) || productFile(id) in state.original || draftFile(id) in state.original) return `Er bestaat al een product met webadres “${id}”.`;
  return '';
}

function onCreate(e) {
  e.preventDefault();
  const form = e.target;
  const value = (name) => form.elements[name].value.trim();
  const id = value('id');
  const problem = idProblem(id);
  if (problem) return setStatus(problem);
  const summary = Object.fromEntries(LOCALES.map((l) => [l, value(`summary-${l}`)]));
  state.docs[draftFile(id)] = { $schema: MODEL_REF, id, name: value('name'), tone: 'light', summary, ...scaffoldFor(form.elements.kind.value), finishes: [blankFinish()] };
  refreshSave();
  setStatus(`“${value('name')}” is aangemaakt als concept. Vergeet niet op te slaan.`);
  location.hash = productHash(id, 'pdp');
}

function setKind(el) {
  const file = route().file;
  const doc = state.docs[file];
  if (el.value === kindOf(doc)) return;
  if (kindOf(doc) && !confirm('Prijs en maten moeten dan opnieuw ingevuld worden. Doorgaan?')) {
    render();
    return;
  }
  delete doc.sizing;
  delete doc.dimensions;
  Object.assign(doc, scaffoldFor(el.value));
  if (el.value === 'fixed') doc.finishes = (doc.finishes ?? []).slice(0, 1);
  changed();
}

function setRelated() {
  const doc = state.docs[route().file];
  const chosen = [...document.querySelectorAll('[data-related]:checked')].map((el) => el.dataset.related);
  if (chosen.length) doc.related = chosen;
  else delete doc.related;
  changed();
}

function blank(value) {
  if (isLocalized(value)) return Object.fromEntries(LOCALES.map((l) => [l, '']));
  if (Array.isArray(value)) return [];
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, blank(v)]));
  return typeof value === 'number' ? null : typeof value === 'boolean' ? false : '';
}

function listAction(el) {
  const path = JSON.parse(el.dataset.list);
  const list = getAt(state.docs, path);
  const i = Number(el.dataset.index);
  if (el.hasAttribute('data-add')) {
    list.push(list.length ? blank(list[list.length - 1]) : blankFinish());
    state.open.add(JSON.stringify([...path, list.length - 1]));
  } else if (el.hasAttribute('data-remove')) {
    if (!confirm(`“${itemTitle(list[i], i)}” verwijderen?`)) return;
    list.splice(i, 1);
  } else {
    const j = i + Number(el.dataset.move);
    [list[i], list[j]] = [list[j], list[i]];
  }
  changed();
}

function publish(id) {
  const file = draftFile(id);
  const blocking = missingOf(state.docs[file]).filter((m) => m.required);
  if (blocking.length) return setStatus(`Nog niet klaar om online te zetten. Eerst invullen: ${blocking.map((m) => m.text).join(', ')}.`);
  state.docs[productFile(id)] = state.docs[file];
  delete state.docs[file];
  state.docs[CATALOG].products.push(id);
  setStatus('Klaar: het product gaat online zodra je opslaat.');
  changed();
}

const without = (list, id) => (list ?? []).filter((x) => x !== id);

function removeReferences(id) {
  const catalog = state.docs[CATALOG];
  catalog.products = without(catalog.products, id);
  catalog.collections.forEach((c) => (c.items = c.items.filter((item) => item.product !== id)));
  const home = state.docs[SITE].home;
  home.hero.products = without(home.hero.products, id);
  home.collection.products = without(home.collection.products, id);
  for (const [file, doc] of Object.entries(state.docs)) {
    if (!isProductFile(file) || !doc.related?.includes(id)) continue;
    doc.related = without(doc.related, id);
    if (!doc.related.length) delete doc.related;
  }
}

function removeProduct(id) {
  const file = fileOf(id);
  const name = state.docs[file].name || id;
  const message = `“${name}” verwijderen? Het verdwijnt uit de winkel, de collecties, de startpagina en “Ook leuk” bij andere producten. Dat gebeurt pas echt als je opslaat.`;
  if (!confirm(message)) return;
  delete state.docs[file];
  removeReferences(id);
  if (id in state.stock || id in state.stockOriginal) state.stock[id] = null;
  setStatus(`“${name}” verwijderd. Sla op om het definitief te maken.`);
  if (route().screen === 'list') changed();
  else location.hash = '#/';
}

function toggleSpot(el) {
  const list = spotList(el.dataset.spotToggle);
  const id = route().id;
  const at = list.indexOf(id);
  if (el.checked && at < 0) list.push(id);
  if (!el.checked && at >= 0) list.splice(at, 1);
  changed();
}

function moveSpot(el) {
  const list = spotList(el.dataset.spot);
  const i = list.indexOf(route().id);
  const j = i + Number(el.dataset.spotMove);
  [list[i], list[j]] = [list[j], list[i]];
  changed();
}

function clearHeroImage() {
  delete state.docs[route().file].heroImage;
  changed();
}

function onClick(e) {
  const target = (s) => e.target.closest(s);
  if (target('[data-spot-move]')) return moveSpot(target('[data-spot-move]'));
  if (target('[data-clear-hero]')) return clearHeroImage();
  const action = target('[data-add], [data-remove], [data-move]');
  if (action) {
    e.preventDefault();
    return listAction(action);
  }
  if (target('[data-delete]')) return removeProduct(target('[data-delete]').dataset.delete);
  if (target('[data-publish]')) return publish(target('[data-publish]').dataset.publish);
  if (target('[data-filter]')) {
    state.filter = target('[data-filter]').dataset.filter;
    return render();
  }
  if (target('[data-locale]')) {
    state.view.locale = target('[data-locale]').dataset.locale;
    render();
    return refreshPreview({ keepScroll: true });
  }
  if (target('[data-width]')) {
    state.view.width = target('[data-width]').dataset.width;
    render();
    return layoutFrame();
  }
}

function onChange(e) {
  if (e.target.matches('[data-upload]')) return onUpload(e);
  if (e.target.matches('[data-kind-switch]')) return setKind(e.target);
  if (e.target.matches('[data-related]')) setRelated();
  if (e.target.matches('[data-spot-toggle]')) toggleSpot(e.target);
}

function onToggle(e) {
  const item = e.target.closest?.('[data-item]');
  if (!item || item !== e.target) return;
  if (item.open) state.open.add(item.dataset.item);
  else state.open.delete(item.dataset.item);
}

async function canEncodeWebp() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.8));
  return blob?.type === 'image/webp';
}

async function encodeAt(bitmap, scale, type) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.82, 0.72, 0.62]) {
    const blob = await new Promise((r) => canvas.toBlob(r, type, quality));
    if (blob.size <= MEDIA_BUDGET) return blob;
  }
}

async function compress(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const type = (await canEncodeWebp()) ? 'image/webp' : 'image/jpeg';
  for (let scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height)); scale > 0.05; scale *= 0.85) {
    const blob = await encodeAt(bitmap, scale, type);
    if (blob) return blob;
  }
  throw new Error('Deze foto kan niet klein genoeg gemaakt worden.');
}

async function mediaName(file, blob) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const hex = Array.from(digest.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${slugOf(file.name.replace(/\.[^.]+$/, '')).slice(0, 40) || 'foto'}-${hex}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
}

async function onUpload(e) {
  const input = e.target.closest('[data-upload]');
  const file = input?.files?.[0];
  if (!file) return;
  input.value = '';
  setStatus('Foto verwerken…');
  try {
    const blob = await compress(file);
    const name = await mediaName(file, blob);
    const src = `/media/${name}`;
    state.uploads[`content${src}`] = new Uint8Array(await blob.arrayBuffer());
    state.previews[src] = URL.createObjectURL(blob);
    const path = JSON.parse(input.dataset.upload);
    const current = getAt(state.docs, path) ?? {};
    setAt(state.docs, path, { file: name, position: current.position || '50% 50%' });
    setStatus(`Foto klaar: ${Math.round(blob.size / 1000)} kB`);
    changed();
  } catch (error) {
    setStatus(error.message || 'Deze foto kon niet gelezen worden. Bewaar hem als JPEG en probeer opnieuw.');
  }
}

function publishedProblems() {
  return products()
    .filter((p) => !p.draft && p.missing.some((m) => m.required))
    .map((p) => `“${p.doc.name || p.id}” staat online maar mist: ${p.missing.filter((m) => m.required).map((m) => m.text).join(', ')}.`);
}

function productRefErrors() {
  const site = state.docs[SITE];
  const catalog = state.docs[CATALOG];
  const ids = new Set(catalog.products.filter((id) => productFile(id) in state.docs));
  const refs = [
    ...catalog.products.map((r) => ['Winkel', r]),
    ...site.home.hero.products.map((r) => ['Startpagina', r]),
    ...site.home.collection.products.map((r) => ['Startpagina', r]),
    ...catalog.collections.flatMap((c) => c.items.map((i) => [`Collectie ${c.id}`, i.product])),
  ];
  return refs.filter(([, r]) => !ids.has(r)).map(([where, r]) => `${where}: onbekend product “${r}”`);
}

function pendingSave() {
  const changes = Object.fromEntries(dirtyFiles().map((f) => [f, canonical(state.docs[f])]));
  const used = mediaSources(Object.values(state.docs));
  const before = mediaSources(Object.values(state.original).map((text) => JSON.parse(text)));
  const uploads = Object.fromEntries(Object.entries(state.uploads).filter(([path]) => used.has(path)));
  const deletions = [...removedFiles(), ...[...before].filter((path) => !used.has(path))];
  return { changes, uploads, deletions, stock: stockChanges() };
}

function summaryOf({ changes, uploads, deletions }) {
  return [...Object.keys(changes), ...Object.keys(uploads).map((p) => `+${p}`), ...deletions.map((p) => `-${p}`)].join(', ');
}

async function save() {
  const pending = pendingSave();
  const problems = publishedProblems();
  const errors = problems.length ? problems : [...checkSave(pending, state.schemas, state.docs[CATALOG].products), ...productRefErrors()];
  if (errors.length) return render(errors);
  state.busy = true;
  refreshSave();
  setStatus('Opslaan…');
  const body = {
    head: state.head,
    message: `content: ${summaryOf(pending) || 'stock'}`,
    changes: pending.changes,
    uploads: Object.fromEntries(Object.entries(pending.uploads).map(([p, b]) => [p, toBase64(b)])),
    deletions: pending.deletions,
    stock: pending.stock,
  };
  const { status, body: result } = await api('', { method: 'POST', body: JSON.stringify(body) }).catch(() => ({ status: 0, body: {} }));
  state.busy = false;
  if (status === 200) return saved(result);
  if (status === 409) return setStatus('Iemand anders heeft intussen opgeslagen. Herlaad de pagina; je wijzigingen gaan dan verloren.');
  if (status === 422) return render(result.errors || []);
  refreshSave();
  setStatus(`Opslaan mislukt (${status || 'geen verbinding'}). Probeer opnieuw.`);
}

function saved({ head, commit }) {
  state.head = head;
  state.original = Object.fromEntries(Object.entries(state.docs).map(([f, d]) => [f, canonical(d)]));
  state.stock = Object.fromEntries(Object.entries(state.stock).filter(([, q]) => q !== null));
  state.stockOriginal = { ...state.stock };
  state.uploads = {};
  changed();
  if (commit) watchDeploy(commit);
  else setStatus(head === 'local' ? DEPLOY_TEXT.local : 'Voorraad opgeslagen. De winkel toont ze na de volgende publicatie.');
}

const DEPLOY_TEXT = {
  local: 'Opgeslagen. De lokale site wordt opnieuw gebouwd.',
  queued: 'Opgeslagen. De site wordt gebouwd…',
  building: 'Opgeslagen. De site wordt gebouwd…',
  deployed: 'Opgeslagen en online.',
  failed: 'Opgeslagen, maar de site kon niet gebouwd worden. De eigenaar is verwittigd.',
};

async function watchDeploy(commit) {
  const { body } = await api(`/status?commit=${commit}`).catch(() => ({ body: {} }));
  setStatus(DEPLOY_TEXT[body.state] || 'Opgeslagen.');
  if (body.state === 'queued' || body.state === 'building') setTimeout(() => watchDeploy(commit), STATUS_POLL_MS);
}

let preview;
let previewTimer;
let renderToken = 0;

function showStageError(text) {
  const el = $('.admin__stage-error');
  el.textContent = text;
  el.hidden = !text;
}

async function refreshPreview({ keepScroll = true, focus = null } = {}) {
  const r = route();
  if (!hasPreview(r)) return;
  const token = ++renderToken;
  try {
    const result = await renderPreview(state.docs, r.file, r.tab, state.view.locale, previewOf);
    if (token !== renderToken || !preview.mount(result, { keepScroll, focus, highlight: r.id })) return;
    showStageError('');
    if (state.tool && !preview.selectImageAt(state.tool)) state.tool = null;
    placeTool();
  } catch (error) {
    if (token === renderToken) showStageError(`Deze pagina kan nog niet getoond worden: ${error.message}`);
  }
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => refreshPreview(), PREVIEW_DELAY_MS);
}

function changed() {
  render();
  refreshPreview();
}

function layoutFrame() {
  const stage = $('.admin__stage');
  if (!stage.clientWidth) return;
  const frame = $('.admin__frame');
  const width = WIDTHS.find((w) => w.id === state.view.width).px;
  const scale = Math.min(1, stage.clientWidth / width);
  state.scale = scale;
  frame.style.width = `${width}px`;
  frame.style.height = `${stage.clientHeight / scale}px`;
  frame.style.left = `${Math.max(0, (stage.clientWidth - width * scale) / 2)}px`;
  frame.style.transform = `scale(${scale})`;
  placeTool();
}

function selectTool(path) {
  state.tool = path;
  placeTool();
}

function placeTool() {
  const tool = $('.admin__tool');
  const picked = state.tool && hasPreview() && preview?.selectedImage();
  const frame = $('.admin__frame').getBoundingClientRect();
  const r = picked?.getBoundingClientRect();
  const s = state.scale;
  const visible = r && r.bottom > 0 && r.top * s < frame.height;
  tool.hidden = !visible;
  if (!visible) return;
  tool.style.top = `${frame.top + Math.max(0, r.top) * s + 8}px`;
  tool.style.left = `${frame.left + Math.max(0, r.left) * s + 8}px`;
  const current = getAt(state.docs, state.tool);
  $('.admin__tool-text').textContent = current?.file ? `Uitsnede ${current.position || '50% 50%'}. Sleep in de foto om ze te verschuiven.` : 'Nog geen foto.';
  $('.admin__tool input').dataset.upload = JSON.stringify(state.tool);
}

function startPreview() {
  preview = createPreview($('.admin__frame'), {
    cssUrl: PREVIEW_CSS,
    textAt: (path) => getAt(state.docs, path),
    onText(path, value) {
      setAt(state.docs, path, value);
      refreshSave();
    },
    onCommit(focus) {
      pruneTexts(route().file);
      render();
      refreshPreview({ focus });
    },
    onImage: selectTool,
    onPosition(path, position) {
      setAt(state.docs, [...path, 'position'], position);
      refreshSave();
      placeTool();
    },
    onScroll: placeTool,
  });
}

function onRoute() {
  const r = route();
  if (r.screen === 'product' && r.tab !== 'basis' && !hasBasics(state.docs[r.file])) {
    setStatus('Vul eerst de basis in.');
    location.replace(productHash(r.id));
    return;
  }
  selectTool(null);
  render();
  $('.admin__main').scrollTo(0, 0);
  if (hasPreview(r)) {
    layoutFrame();
    refreshPreview({ keepScroll: false });
  }
}

async function start() {
  try {
    await load();
  } catch (error) {
    $('.admin__main').innerHTML = `<p>Kon de inhoud niet laden: ${esc(error.message)}</p>`;
    return;
  }
  startPreview();
  onRoute();
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('click', onClick);
  document.addEventListener('submit', (e) => e.target.matches('[data-form="new"]') && onCreate(e));
  document.addEventListener('toggle', onToggle, true);
  $('.admin__save').addEventListener('click', save);
  addEventListener('hashchange', onRoute);
  addEventListener('resize', layoutFrame);
  addEventListener('beforeunload', (e) => isDirty() && e.preventDefault());
}

start();
