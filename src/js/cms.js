import { createValidator } from './schema.js';

export const CONTENT_FILES = ['content/site.json', 'content/catalog.json'];
export const SCHEMA_FILES = { 'content/site.json': 'content/schema/site.schema.json', 'content/catalog.json': 'content/schema/catalog.schema.json' };
export const MODEL = 'model.json';
export const SCHEMA_PATHS = [...Object.values(SCHEMA_FILES), MODEL];
export const CATALOG_FILE = 'content/catalog.json';
export const PRODUCTS_DIR = 'content/products';
export const DRAFTS_DIR = 'content/drafts';
export const MEDIA_BUDGET = 60_000;
export const MAX_IMAGE_EDGE = 1600;

export const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRODUCT_FILE = /^content\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
const DRAFT_FILE = /^content\/drafts\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
const MEDIA_FILE = /^content\/media\/[a-z0-9][a-z0-9._-]*\.(webp|jpg)$/;
const isWebp = (b) => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export const canonical = (data) => `${JSON.stringify(data, null, 2)}\n`;
export const productFile = (id) => `${PRODUCTS_DIR}/${id}.json`;
export const productIdOf = (path) => PRODUCT_FILE.exec(path)?.[1];
export const draftFile = (id) => `${DRAFTS_DIR}/${id}.json`;
export const draftIdOf = (path) => DRAFT_FILE.exec(path)?.[1];
export const schemaFor = (path) => (productIdOf(path) ? MODEL : SCHEMA_FILES[path]);

const mediaFileNames = (node) => [node.file, node.thumbnail].filter((f) => typeof f === 'string' && f);

export function mediaSources(node, found = new Set()) {
  if (typeof node?.src === 'string' && node.src.startsWith('/media/')) found.add(`content${node.src}`);
  if (node && typeof node === 'object' && !Array.isArray(node)) mediaFileNames(node).forEach((f) => found.add(`content/media/${f}`));
  if (node && typeof node === 'object') Object.values(node).forEach((v) => mediaSources(v, found));
  return found;
}

function checkUpload(path, bytes) {
  if (!MEDIA_FILE.test(path)) return [`${path}: only content/media/<name>.webp or .jpg`];
  if (bytes.length > MEDIA_BUDGET) return [`${path}: ${bytes.length} B > ${MEDIA_BUDGET} B`];
  if (!(path.endsWith('.webp') ? isWebp(bytes) : isJpeg(bytes))) return [`${path}: not a ${path.split('.').pop()} file`];
  return [];
}

const isDeletable = (path) => MEDIA_FILE.test(path) || Boolean(productIdOf(path) || draftIdOf(path));

function idErrors(path, data) {
  const id = productIdOf(path) ?? draftIdOf(path);
  return id && data?.id !== id ? [`${path}: id must be "${id}", the file name`] : [];
}

function checkChange(path, text, schemas) {
  const schema = schemas[schemaFor(path)];
  const draft = Boolean(draftIdOf(path));
  if (!schema && !draft) return [`${path}: not an editable file`];
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [`${path}: invalid JSON`];
  }
  if (text !== canonical(data)) return [`${path}: not canonical JSON`];
  if (draft) return idErrors(path, data);
  return [...idErrors(path, data), ...createValidator(schema)(data).map((e) => `${path}${e}`)];
}

const isQuantity = (v) => v === null || (Number.isInteger(v) && v >= 0);

function checkStock(stock, listed) {
  return Object.entries(stock).flatMap(([id, quantity]) => {
    if (!isQuantity(quantity)) return [`stock ${id}: a whole number of 0 or more, or empty for made to order`];
    if (quantity !== null && !listed.includes(id)) return [`stock ${id}: only products in the shop have stock`];
    return [];
  });
}

export const listedAfter = (changes, catalogText) => JSON.parse(changes[CATALOG_FILE] ?? catalogText).products;

export function checkSave({ changes = {}, uploads = {}, deletions = [], stock = {} }, schemas, listed = []) {
  return [
    ...Object.entries(changes).flatMap(([path, text]) => checkChange(path, text, schemas)),
    ...Object.entries(uploads).flatMap(([path, bytes]) => checkUpload(path, bytes)),
    ...deletions.filter((path) => !isDeletable(path)).map((path) => `${path}: only media and products can be deleted`),
    ...checkStock(stock, listed),
  ];
}

export const stockStatements = (stock) =>
  Object.entries(stock).map(([id, quantity]) =>
    quantity === null
      ? { sql: 'DELETE FROM stock WHERE product = ?1', params: [id] }
      : { sql: 'INSERT INTO stock (product, quantity) VALUES (?1, ?2) ON CONFLICT (product) DO UPDATE SET quantity = excluded.quantity', params: [id, quantity] },
  );

export const toBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
