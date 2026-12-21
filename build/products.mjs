import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ATTRIBUTES, FIELDS, ODOO_LANG, PATIENT, createOdoo } from '../src/js/odoo.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = 'model.json';
const ENV_FILE = join(ROOT, '.cloudflare.env');
export const PRODUCT_MEDIA = join(ROOT, '.cache/products');
export const MAX_IMAGE_EDGE = 1600;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TYPE_CHECKS = { object: isObject, array: Array.isArray, string: (v) => typeof v === 'string', number: (v) => typeof v === 'number', integer: Number.isInteger };
const isUnique = (list) => new Set(list.map((v) => JSON.stringify(v))).size === list.length;
const defOf = (model, ref) => ref.split('/').slice(1).reduce((node, key) => node[key], model);

function valueErrors(value, schema, path, model) {
  const errors = [];
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of ${schema.enum.join(', ')}`);
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} "${value}" does not match ${schema.pattern}`);
  if (schema.minLength && value.length < schema.minLength) errors.push(`${path} is empty`);
  if (schema.minimum != null && value < schema.minimum) errors.push(`${path} must be at least ${schema.minimum}`);
  if (schema.minItems && value.length < schema.minItems) errors.push(`${path} needs at least ${schema.minItems} item(s)`);
  if (schema.maxItems && value.length > schema.maxItems) errors.push(`${path} allows at most ${schema.maxItems} item(s)`);
  if (schema.uniqueItems && !isUnique(value)) errors.push(`${path} has duplicates`);
  if (schema.items) value.forEach((v, i) => errors.push(...modelErrors(v, schema.items, `${path}[${i}]`, model)));
  return errors;
}

function fieldErrors(value, schema, path, model) {
  if (!isObject(value)) return [];
  const missing = (schema.required ?? []).filter((k) => !(k in value)).map((k) => `${path} is missing "${k}"`);
  const fields = Object.entries(value).flatMap(([k, v]) => {
    if (schema.properties?.[k]) return modelErrors(v, schema.properties[k], `${path}.${k}`, model);
    return schema.additionalProperties === false ? [`${path} has unknown field "${k}"`] : [];
  });
  return [...missing, ...fields];
}

function shapeErrors(value, schema, path, model) {
  const errors = [];
  if (schema.not && !modelErrors(value, schema.not, path, model).length) errors.push(`${path} must not match ${JSON.stringify(schema.not)}`);
  if (schema.oneOf) {
    const results = schema.oneOf.map((s) => ({ title: s.title, errors: modelErrors(value, s, path, model) }));
    const matches = results.filter((r) => !r.errors.length).length;
    if (matches !== 1) errors.push(`${path} must be exactly one of: ${results.map((r) => `${r.title} (${r.errors[0] ?? 'matches'})`).join(', ')}`);
  }
  return errors;
}

export function modelErrors(value, schema, path, model = schema) {
  if (schema.$ref) return modelErrors(value, defOf(model, schema.$ref), path, model);
  if (schema.type && !TYPE_CHECKS[schema.type](value)) return [`${path} must be a ${schema.type}`];
  return [...valueErrors(value, schema, path, model), ...fieldErrors(value, schema, path, model), ...shapeErrors(value, schema, path, model)];
}

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
}

const isJpegFrame = (marker) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegSize(buf) {
  for (let at = 2; at + 9 < buf.length; at += 2 + buf.readUInt16BE(at + 2)) {
    if (buf[at] !== 0xff) return;
    if (isJpegFrame(buf[at + 1])) return { height: buf.readUInt16BE(at + 5), width: buf.readUInt16BE(at + 7) };
  }
}

const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

function svgSize(text) {
  const box = text.match(/<svg[^>]*\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/);
  if (box) return { width: Math.round(+box[1]), height: Math.round(+box[2]) };
}

const IMAGE_SIZES = { webp: webpSize, jpg: jpegSize, png: pngSize, svg: (buf) => svgSize(buf.toString('utf8')) };

export const imageSize = (buf, extension) => IMAGE_SIZES[extension]?.(buf);

function imageExtension(buf) {
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
}

const PHOTOS = [
  { key: 'image', field: 'image_1920', smaller: 'image_1024', position: FIELDS.imagePosition, suffix: '' },
  { key: 'altImage', field: FIELDS.altImage, position: FIELDS.altImagePosition, suffix: '-alt' },
  { key: 'heroImage', field: FIELDS.heroImage, position: FIELDS.heroImagePosition, suffix: '-hero' },
];
const TEXTS = { summary: 'description_sale', description: FIELDS.description, dimensions: FIELDS.dimensions, materials: FIELDS.materials, care: FIELDS.care, availability: FIELDS.availability };
const TEMPLATE_FIELDS = ['default_code', 'name', 'list_price', 'optional_product_ids', 'is_storable', FIELDS.tone, FIELDS.shape, FIELDS.width, FIELDS.homeHero, FIELDS.homeNew, ...PHOTOS.flatMap((p) => [p.field, p.position])];
const ONLINE = [[FIELDS.online, '=', true]];
const BY_SEQUENCE = { order: 'sequence, id' };

const byId = (records) => new Map(records.map((r) => [r.id, r]));
const idOf = (many2one) => many2one[0];
const bytesOf = (binary) => binary && Buffer.from(binary.content, 'base64');

function connect() {
  const odoo = createOdoo(process.env, PATIENT);
  if (!odoo) throw new Error('products: set ODOO_URL, ODOO_DB and ODOO_API_KEY (or .cloudflare.env) to read products from Odoo');
  return odoo;
}

async function readOdoo(odoo) {
  const templates = await odoo.searchRead('product.template', ONLINE, TEMPLATE_FIELDS, { ...BY_SEQUENCE, lang: ODOO_LANG.nl });
  const texts = Object.fromEntries(await Promise.all(Object.entries(ODOO_LANG).map(async ([locale, lang]) => [locale, byId(await odoo.searchRead('product.template', ONLINE, Object.values(TEXTS), { lang }))])));
  const templateValues = await odoo.searchRead('product.template.attribute.value', [['product_tmpl_id', 'in', templates.map((t) => t.id)], ['ptav_active', '=', true]], ['product_tmpl_id', 'attribute_id', 'product_attribute_value_id', 'price_extra']);
  const valueIds = [...new Set(templateValues.map((v) => idOf(v.product_attribute_value_id)))];
  const values = Object.fromEntries(await Promise.all(Object.entries(ODOO_LANG).map(async ([locale, lang]) => [locale, byId(await odoo.searchRead('product.attribute.value', [['id', 'in', valueIds]], ['name', 'html_color', FIELDS.code], { lang }))])));
  return { templates, texts, templateValues, values };
}

function localized(byLocale, id, field) {
  const entries = Object.entries(byLocale).map(([locale, records]) => [locale, records.get(id)[field]]).filter(([, v]) => v);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

const valuesOf = (data, template, attribute) => data.templateValues.filter((v) => idOf(v.product_tmpl_id) === template.id && v.attribute_id[1] === attribute);

function finishesOf(data, template) {
  return valuesOf(data, template, ATTRIBUTES.finish).map((v) => {
    const value = data.values.nl.get(idOf(v.product_attribute_value_id));
    return { id: value[FIELDS.code], color: value.html_color, name: localized(data.values, value.id, 'name') };
  });
}

function heightsOf(data, template) {
  const heights = valuesOf(data, template, ATTRIBUTES.height).map((v) => ({ height: Number(data.values.nl.get(idOf(v.product_attribute_value_id))[FIELDS.code]), extra: v.price_extra }));
  return heights.length ? heights.sort((a, b) => a.height - b.height) : null;
}

function pricingOf(template, heights, errors) {
  if (!heights) return { fixed: template.list_price };
  const perSizeStep = heights[1]?.extra ?? 0;
  const nonLinear = heights.filter((h, i) => h.extra !== i * perSizeStep);
  if (nonLinear.length) errors.push(`the extra price of ${nonLinear.map((h) => `${h.height} cm`).join(', ')} must be its position × ${perSizeStep} (the extra of the second height), the site prices heights linearly`);
  return { base: template.list_price, perSizeStep };
}

function sizeOf(template, heights) {
  if (!heights) return {};
  return { sizing: { shape: template[FIELDS.shape], heights: heights.map((h) => h.height), width: template[FIELDS.width] } };
}

async function fittingPhoto(odoo, record, { key, field, smaller }) {
  const bytes = bytesOf(record[field]);
  const extension = bytes && imageExtension(bytes);
  const size = extension && imageSize(bytes, extension);
  if (!size) return { error: `${key} is not a WebP, PNG or JPEG image` };
  if (Math.max(size.width, size.height) <= MAX_IMAGE_EDGE) return { bytes, extension };
  if (!smaller) return { error: `${key} is ${size.width}×${size.height}, over ${MAX_IMAGE_EDGE}px: upload a smaller photo` };
  const [resized] = await odoo.searchRead('product.template', [['id', '=', record.id]], ['id', smaller]);
  return fittingPhoto(odoo, resized, { key, field: smaller });
}

async function photo(odoo, template, spec, errors) {
  if (!template[spec.field]) return {};
  const { bytes, extension, error } = await fittingPhoto(odoo, template, spec);
  if (error) {
    errors.push(error);
    return {};
  }
  const file = `${template.default_code}${spec.suffix}.${extension}`;
  await writeFile(join(PRODUCT_MEDIA, file), bytes);
  return { [spec.key]: { file, ...(template[spec.position] && { position: template[spec.position] }) } };
}

async function productOf(odoo, data, template, codeOf, errors) {
  const heights = heightsOf(data, template);
  const texts = Object.fromEntries(Object.entries(TEXTS).map(([key, field]) => [key, localized(data.texts, template.id, field)]).filter(([, v]) => v));
  const photos = {};
  for (const p of PHOTOS) Object.assign(photos, await photo(odoo, template, p, errors));
  const related = template.optional_product_ids.map((id) => codeOf.get(id)).filter(Boolean);
  const ordered = [...codeOf.values()].filter((code) => related.includes(code));
  return {
    id: template.default_code,
    name: template.name,
    tone: template[FIELDS.tone],
    ...(template.is_storable && { stocked: true }),
    ...photos,
    ...texts,
    ...sizeOf(template, heights),
    pricing: pricingOf(template, heights, errors),
    ...(ordered.length && { related: ordered }),
    finishes: finishesOf(data, template),
  };
}

const flagged = (templates, field) => templates.filter((t) => t[field]).map((t) => t.default_code);

export async function productReport() {
  const odoo = connect();
  const model = JSON.parse(await readFile(join(ROOT, MODEL), 'utf8'));
  const data = await readOdoo(odoo);
  const codeOf = new Map(data.templates.map((t) => [t.id, t.default_code]));
  await mkdir(PRODUCT_MEDIA, { recursive: true });
  const problems = [];
  const products = [];
  for (const template of data.templates) {
    const errors = [];
    const product = await productOf(odoo, data, template, codeOf, errors);
    errors.push(...modelErrors(product, model, product.id || `product.template ${template.id}`));
    if (errors.length) problems.push(`Odoo product "${template.name}" does not follow ${MODEL}\n  ${errors.join('\n  ')}`);
    products.push(product);
  }
  const ids = products.map((p) => p.id);
  for (const id of ids.filter((id, i) => ids.indexOf(id) !== i)) problems.push(`more than one Odoo product online with reference "${id}"`);
  return { products, home: { hero: flagged(data.templates, FIELDS.homeHero), collection: flagged(data.templates, FIELDS.homeNew) }, problems };
}

export async function readProducts() {
  const { products, home, problems } = await productReport();
  if (problems.length) throw new Error(`products: ${problems.join('\nproducts: ')}`);
  return { products, home };
}

async function main() {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const { products, problems } = await productReport();
  if (problems.length) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`✓ ${products.length} products from Odoo follow ${MODEL}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
