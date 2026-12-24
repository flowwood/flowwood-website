import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ATTRIBUTES, CODES, FIELDS, ODOO_LANG, ORDER_FIELDS, PATIENT, createOdoo, replaceWith } from '../src/js/odoo.js';
import { createI18n } from '../src/js/i18n.js';
import { esc } from '../src/js/bem.js';
import { VAT_RATE } from '../src/js/vat.js';
import { legalText } from '../src/components/legal/legal.template.js';
import { MAIL_LAYOUT, REPORT_LAYOUT, documentsOf } from './odoo-documents.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values: options } = parseArgs({ options: { env: { type: 'string', default: '.dev.vars' }, import: { type: 'string' }, stock: { type: 'string' }, terms: { type: 'boolean' }, texts: { type: 'boolean' } } });
const ENV_FILE = options.env;
const IMPORT_DIR = options.import && resolve(options.import);
const STOCK_FILE = options.stock && resolve(options.stock);
const readJson = async (path, root = ROOT) => JSON.parse(await readFile(join(root, path), 'utf8'));

if (existsSync(join(ROOT, ENV_FILE))) process.loadEnvFile(join(ROOT, ENV_FILE));
const odoo = createOdoo(process.env, { ...PATIENT, label: 'odoo-seed', hint: ` (in ${ENV_FILE})` });

const CUSTOM_FIELDS = [
  [FIELDS.online, 'boolean', 'Op de website'],
  [FIELDS.tone, 'selection', 'Toon hoofdfoto (linksonder)', { selection: "[('dark', 'Donker'), ('light', 'Licht')]" }],
  [FIELDS.shape, 'selection', 'Vorm', { selection: "[('square', 'Vierkant'), ('hexagon', 'Zeshoek'), ('round', 'Rond'), ('oval', 'Ovaal')]" }],
  [FIELDS.width, 'integer', 'Breedte of diameter (cm)'],
  [FIELDS.dimensions, 'char', 'Afmetingen (vaste producten)', { translate: 'standard' }],
  [FIELDS.description, 'text', 'Over dit stuk', { translate: 'standard' }],
  [FIELDS.materials, 'text', 'Materialen', { translate: 'standard' }],
  [FIELDS.care, 'text', 'Onderhoud', { translate: 'standard' }],
  [FIELDS.availability, 'char', 'Beschikbaarheid', { translate: 'standard' }],
  [FIELDS.imagePosition, 'char', 'Focuspunt hoofdfoto'],
  [FIELDS.altImage, 'binary', 'Tweede foto'],
  [FIELDS.altImagePosition, 'char', 'Focuspunt tweede foto'],
  [FIELDS.heroImage, 'binary', 'Foto startpagina'],
  [FIELDS.heroImagePosition, 'char', 'Focuspunt foto startpagina'],
  [FIELDS.homeHero, 'boolean', 'In de carrousel op de startpagina'],
  [FIELDS.homeNew, 'boolean', 'In "nieuw in de collectie"'],
];

const SALE_ORDER_FIELDS = [
  [ORDER_FIELDS.order, 'text', 'Websitebestelling (gegevens)'],
  [ORDER_FIELDS.payment, 'char', 'Mollie-betaling', { index: true }],
  [ORDER_FIELDS.status, 'char', 'Betaalstatus website'],
  [ORDER_FIELDS.notified, 'boolean', 'Winkel gemaild'],
  [ORDER_FIELDS.done, 'boolean', 'Gefactureerd door de website'],
];
const VIEW_NAME = 'product.template.form.flowwood';
const IMAGE = 'widget="image" class="oe_avatar"';
const VIEW_ARCH = `<data>
  <xpath expr="//notebook" position="inside">
    <page string="Website" name="flowwood_website">
      <group>
        <group string="Online">
          <field name="${FIELDS.online}"/>
          <field name="${FIELDS.homeHero}"/>
          <field name="${FIELDS.homeNew}"/>
          <field name="${FIELDS.tone}"/>
          <field name="${FIELDS.imagePosition}" placeholder="50% 50%"/>
        </group>
        <group string="Maat">
          <field name="${FIELDS.shape}"/>
          <field name="${FIELDS.width}"/>
          <field name="${FIELDS.dimensions}"/>
          <field name="${FIELDS.availability}"/>
        </group>
      </group>
      <group string="Teksten">
        <field name="${FIELDS.description}"/>
        <field name="${FIELDS.materials}"/>
        <field name="${FIELDS.care}"/>
      </group>
      <group string="Foto's">
        <group>
          <field name="${FIELDS.altImage}" ${IMAGE}/>
          <field name="${FIELDS.altImagePosition}" placeholder="50% 50%"/>
        </group>
        <group>
          <field name="${FIELDS.heroImage}" ${IMAGE}/>
          <field name="${FIELDS.heroImagePosition}" placeholder="50% 50%"/>
        </group>
      </group>
    </page>
  </xpath>
</data>`;

const VALUE_VIEW_NAME = 'product.attribute.form.flowwood';
const INVOICE_VIEW_NAME = 'account.report_invoice_document.flowwood';
const VALUE_VIEW_ARCH = `<data>
  <xpath expr="//field[@name='value_ids']/list/field[@name='name']" position="after">
    <field name="${FIELDS.code}" optional="show"/>
  </xpath>
</data>`;
const xmlId = async (module, name) => (await odoo.one('ir.model.data', [['module', '=', module], ['name', '=', name]], ['res_id'])).res_id;

async function translate(model, id, values, locales = Object.keys(ODOO_LANG)) {
  for (const [field, text] of Object.entries(values).filter(([, v]) => v)) {
    const translations = Object.fromEntries(locales.filter((l) => text[l]).map((l) => [ODOO_LANG[l], text[l]]));
    await odoo.call(model, 'update_field_translations', { ids: [id], field_name: field, translations });
  }
}

async function ensureCustomFields(modelName, fields) {
  const model = await odoo.one('ir.model', [['model', '=', modelName]]);
  const existing = new Set((await odoo.searchRead('ir.model.fields', [['model_id', '=', model.id], ['name', '=like', 'x_fw_%']], ['name'])).map((f) => f.name));
  for (const [name, ttype, label, extra = {}] of fields) {
    if (!existing.has(name)) await odoo.create('ir.model.fields', { model_id: model.id, name, ttype, field_description: label, ...extra });
  }
}

async function ensureView(name, model, inheritId, arch) {
  const view = await odoo.one('ir.ui.view', [['name', '=', name]]);
  if (view) await odoo.write('ir.ui.view', [view.id], { arch_db: arch });
  else await odoo.create('ir.ui.view', { name, model, inherit_id: inheritId, arch_db: arch });
}

async function ensureFields() {
  await ensureCustomFields('product.template', CUSTOM_FIELDS);
  await ensureCustomFields('product.attribute.value', [[FIELDS.code, 'char', 'Code op de website (vast, niet wijzigen)']]);
  await ensureCustomFields('sale.order', SALE_ORDER_FIELDS);
  await ensureView(VIEW_NAME, 'product.template', await xmlId('product', 'product_template_form_view'), VIEW_ARCH);
  await ensureView(VALUE_VIEW_NAME, 'product.attribute', await xmlId('product', 'product_attribute_view_form'), VALUE_VIEW_ARCH);
}
async function ensureAttribute(name, displayType) {
  const found = await odoo.one('product.attribute', [['name', '=', name]]);
  return found?.id ?? odoo.create('product.attribute', { name, display_type: displayType, create_variant: 'always' });
}

async function ensureValue(attribute, name, extra) {
  const found = await odoo.one('product.attribute.value', [['attribute_id', '=', attribute], [FIELDS.code, '=', extra[FIELDS.code]]]);
  if (found) {
    await odoo.write('product.attribute.value', [found.id], extra);
    return found.id;
  }
  return odoo.create('product.attribute.value', { attribute_id: attribute, name, ...extra });
}

async function ensureFinishes(attribute, products) {
  const ids = new Map();
  for (const finish of uniqueFinishes(products)) {
    const id = await ensureValue(attribute, finish.name.nl, { html_color: finish.color, [FIELDS.code]: finish.id });
    await translate('product.attribute.value', id, { name: finish.name });
    ids.set(finish.id, id);
  }
  return ids;
}

async function ensureHeights(attribute, products) {
  const heights = [...new Set(products.flatMap((p) => p.sizing?.heights ?? []))].sort((a, b) => a - b);
  const ids = new Map();
  for (const [index, height] of heights.entries()) ids.set(height, await ensureValue(attribute, `${height} cm`, { sequence: index, [FIELDS.code]: String(height) }));
  return ids;
}

const SALE_TAX_NAME = `${VAT_RATE}% incl. website`;
const PRICE_INCLUDED = { active: true, price_include_override: 'tax_included' };

async function defaultSaleTax() {
  const { account_sale_tax_id: tax } = await odoo.one('res.company', [], ['account_sale_tax_id']);
  const found = tax && (await odoo.one('account.tax', [['id', '=', tax[0]], ['amount_type', '=', 'percent'], ['amount', '=', VAT_RATE]]));
  if (!found) throw new Error(`odoo-seed: the company's default sale tax must be ${VAT_RATE}%`);
  return found.id;
}

async function ensureSaleTax() {
  const found = await odoo.one('account.tax', [['name', '=', SALE_TAX_NAME], ['type_tax_use', '=', 'sale'], ['active', 'in', [true, false]]]);
  if (found) {
    await odoo.write('account.tax', [found.id], PRICE_INCLUDED);
    return found.id;
  }
  const [copy] = await odoo.call('account.tax', 'copy', { ids: [await defaultSaleTax()], default: { name: SALE_TAX_NAME, ...PRICE_INCLUDED } });
  return copy;
}

const imageData = async (image) => image && (await readFile(join(IMPORT_DIR, 'media', image.file))).toString('base64');

async function templateValues(product, index, home, saleTax) {
  return {
    name: product.name,
    default_code: product.id,
    sequence: index,
    type: 'consu',
    sale_ok: true,
    purchase_ok: false,
    invoice_policy: 'order',
    list_price: product.pricing.fixed ?? product.pricing.base,
    taxes_id: replaceWith([saleTax]),
    image_1920: await imageData(product.image),
    [FIELDS.online]: true,
    [FIELDS.tone]: product.tone,
    [FIELDS.shape]: product.sizing?.shape ?? false,
    [FIELDS.width]: product.sizing?.width ?? 0,
    [FIELDS.imagePosition]: product.image.position ?? false,
    [FIELDS.altImage]: (await imageData(product.altImage)) ?? false,
    [FIELDS.altImagePosition]: product.altImage?.position ?? false,
    [FIELDS.heroImage]: (await imageData(product.heroImage)) ?? false,
    [FIELDS.heroImagePosition]: product.heroImage?.position ?? false,
    [FIELDS.homeHero]: home.hero.products.includes(product.id),
    [FIELDS.homeNew]: home.collection.products.includes(product.id),
  };
}

const translatedValues = (product) => ({
  description_sale: product.summary,
  [FIELDS.dimensions]: product.dimensions,
  [FIELDS.description]: product.description,
  [FIELDS.materials]: product.materials,
  [FIELDS.care]: product.care,
  [FIELDS.availability]: product.availability,
});

async function attributeLines(product, attributes) {
  const lines = [[0, 0, { attribute_id: attributes.finish, value_ids: replaceWith(product.finishes.map((f) => attributes.finishIds.get(f.id))) }]];
  if (product.sizing) lines.push([0, 0, { attribute_id: attributes.height, value_ids: replaceWith(product.sizing.heights.map((h) => attributes.heightIds.get(h))) }]);
  return lines;
}

async function templateValue(template, value) {
  return odoo.one('product.template.attribute.value', [['product_tmpl_id', '=', template], ['product_attribute_value_id', '=', value]]);
}

async function setFinishOrder(template, product, attributes) {
  for (const [index, finish] of product.finishes.entries()) {
    const value = await templateValue(template, attributes.finishIds.get(finish.id));
    await odoo.write('product.template.attribute.value', [value.id], { sequence: index });
  }
}

async function setHeightPrices(template, product, attributes) {
  if (!product.sizing) return;
  for (const [index, height] of product.sizing.heights.entries()) {
    const value = await templateValue(template, attributes.heightIds.get(height));
    await odoo.write('product.template.attribute.value', [value.id], { sequence: index, price_extra: index * product.pricing.perSizeStep });
  }
}

async function upsertProduct(product, index, home, attributes, saleTax) {
  const values = await templateValues(product, index, home, saleTax);
  const found = await odoo.one('product.template', [['default_code', '=', product.id], ['active', 'in', [true, false]]]);
  let id = found?.id;
  if (id) {
    await odoo.write('product.template', [id], { ...values, attribute_line_ids: [[5, 0, 0], ...(await attributeLines(product, attributes))] });
  } else {
    id = await odoo.create('product.template', { ...values, attribute_line_ids: await attributeLines(product, attributes) });
  }
  await translate('product.template', id, translatedValues(product));
  await setFinishOrder(id, product, attributes);
  await setHeightPrices(id, product, attributes);
  return id;
}

const readStock = async () => new Map(STOCK_FILE ? Object.entries(JSON.parse(await readFile(STOCK_FILE, 'utf8'))) : []);

async function setStock(template, quantity) {
  await odoo.write('product.template', [template], { is_storable: quantity != null });
  if (quantity == null) return;
  const [variant] = await odoo.searchRead('product.product', [['product_tmpl_id', '=', template]], ['id'], { order: 'id', limit: 1 });
  const location = (await odoo.one('stock.warehouse', [], ['lot_stock_id'])).lot_stock_id[0];
  const quant = await odoo.one('stock.quant', [['product_id', '=', variant.id], ['location_id', '=', location]]);
  const inventory = { context: { inventory_mode: true } };
  const created = () => odoo.call('stock.quant', 'create', { vals_list: [{ product_id: variant.id, location_id: location, inventory_quantity: quantity }], ...inventory });
  const quantId = quant?.id ?? (await created())[0];
  await odoo.call('stock.quant', 'write', { ids: [quantId], vals: { inventory_quantity: quantity }, ...inventory });
  await odoo.call('stock.quant', 'action_apply_inventory', { ids: [quantId] });
}

async function ensureDelivery(delivery, saleTax) {
  const found = await odoo.one('product.template', [['default_code', '=', CODES.delivery]]);
  const values = {
    name: 'Levering',
    default_code: CODES.delivery,
    type: 'service',
    sale_ok: true,
    purchase_ok: false,
    invoice_policy: 'order',
    list_price: delivery.price,
    taxes_id: replaceWith([saleTax]),
  };
  if (found) await odoo.write('product.template', [found.id], values);
  else await odoo.create('product.template', values);
}

async function ensureJournal() {
  if (await odoo.one('account.journal', [['code', '=', CODES.journal]])) return;
  await odoo.create('account.journal', { name: 'Mollie', code: CODES.journal, type: 'bank' });
}

const PRODUCT_TRIGGERS = ['on_create_or_write', 'on_unlink'];
const WEBHOOK_TRIGGERS = {
  'product.template': PRODUCT_TRIGGERS,
  'product.product': PRODUCT_TRIGGERS,
  'product.attribute.value': PRODUCT_TRIGGERS,
  'product.template.attribute.value': PRODUCT_TRIGGERS,
};
const RETIRED_WEBHOOKS = 'Website bijwerken: stock.quant%';

async function ensureWebhooks() {
  const url = process.env.ODOO_WEBHOOK_URL;
  const retired = await odoo.searchRead('base.automation', [['name', '=like', RETIRED_WEBHOOKS], ['active', 'in', [true, false]]], ['action_server_ids']);
  if (retired.length) await odoo.call('base.automation', 'unlink', { ids: retired.map((r) => r.id) });
  if (!url) return console.warn('odoo-seed: set ODOO_WEBHOOK_URL to notify the website of product changes');
  for (const [modelName, triggers] of Object.entries(WEBHOOK_TRIGGERS)) {
    const model = await odoo.one('ir.model', [['model', '=', modelName]]);
    for (const trigger of triggers) {
      const name = `Website bijwerken: ${modelName} (${trigger})`;
      const rule = { name, model_id: model.id, trigger, active: true };
      const found = await odoo.one('base.automation', [['name', '=', name], ['active', 'in', [true, false]]], ['action_server_ids']);
      if (found) {
        await odoo.write('base.automation', [found.id], rule);
        await odoo.write('ir.actions.server', found.action_server_ids, { webhook_url: url });
      } else {
        await odoo.create('base.automation', { ...rule, action_server_ids: [[0, 0, { name, model_id: model.id, usage: 'base_automation', state: 'webhook', webhook_url: url }]] });
      }
    }
  }
}

const SOURCE_LANG = 'en_US';
const paragraphs = (text) => text.split('\n\n').map((p) => esc(p).replaceAll('\n', '<br>'));

async function ensureInvoiceTerms(site, catalog) {
  const company = (await odoo.one('res.company', [])).id;
  const terms = (locale) => paragraphs(legalText({ site, catalog: { data: catalog }, i18n: createI18n(site, locale), locale }, 'terms'));
  const [source, ...translated] = Object.entries(ODOO_LANG).sort(([, lang]) => (lang === SOURCE_LANG ? -1 : 1));
  await odoo.call('ir.config_parameter', 'set_bool', { key: 'account.use_invoice_terms', value: true });
  await odoo.write('res.company', [company], { terms_type: 'plain', invoice_terms: terms(source[0]).map((p) => `<p>${p}</p>`).join('') }, SOURCE_LANG);
  const [stored] = await odoo.call('res.company', 'get_field_translations', { ids: [company], field_name: 'invoice_terms', langs: [SOURCE_LANG] });
  const sources = stored.map((term) => term.source);
  for (const [locale, lang] of translated) {
    const target = terms(locale);
    if (target.length !== sources.length) throw new Error(`odoo-seed: terms in ${locale} have ${target.length} paragraphs, ${SOURCE_LANG} has ${sources.length}`);
    const translations = { [lang]: Object.fromEntries(sources.map((term, i) => [term, target[i]])) };
    await odoo.call('res.company', 'update_field_translations', { ids: [company], field_name: 'invoice_terms', translations });
  }
}

const DAY_FIRST = '%d/%m/%Y';

async function ensureQwebView(xmlid, name, arch) {
  const [module, key] = xmlid.split('.');
  const found = await odoo.one('ir.model.data', [['module', '=', module], ['name', '=', key]], ['res_id']);
  if (found) {
    await odoo.write('ir.ui.view', [found.res_id], { arch_db: arch });
    return found.res_id;
  }
  const view = await odoo.create('ir.ui.view', { name, type: 'qweb', key: xmlid, arch_db: arch });
  await odoo.create('ir.model.data', { module, name: key, model: 'ir.ui.view', res_id: view, noupdate: true });
  return view;
}

async function ensureReportLayout(site, arch) {
  const view = await ensureQwebView(REPORT_LAYOUT, `${site.name}: documents`, arch);
  if (!(await odoo.one('report.layout', [['view_id', '=', view]]))) await odoo.create('report.layout', { name: site.name, view_id: view, sequence: 0 });
  const company = (await odoo.one('res.company', [])).id;
  await odoo.write('res.company', [company], { external_report_layout_id: view, display_qr_code: false });
}

async function ensureInvoiceEmail(documents) {
  const template = await xmlId('account', 'email_template_edi_invoice');
  await odoo.write('mail.template', [template], { email_from: documents.from, reply_to: documents.replyTo, lang: '{{ object.partner_id.lang }}', email_layout_xmlid: MAIL_LAYOUT });
  for (const lang of Object.values(ODOO_LANG)) await odoo.write('mail.template', [template], { subject: documents.subject, body_html: documents.body }, lang);
}

async function ensureDocuments(site, catalog) {
  const documents = await documentsOf(ROOT, site, catalog);
  const languages = await odoo.searchRead('res.lang', [['code', 'in', Object.values(ODOO_LANG)]], ['id']);
  await odoo.write('res.lang', languages.map((l) => l.id), { date_format: DAY_FIRST });
  await ensureQwebView(MAIL_LAYOUT, `${site.name}: e-mail`, documents.mailLayout);
  await ensureReportLayout(site, documents.reportLayout);
  await ensureView(INVOICE_VIEW_NAME, 'account.move', await xmlId('account', 'report_invoice_document'), documents.invoiceStatus);
  await ensureInvoiceEmail(documents);
}

async function importedProducts() {
  const catalog = await readJson('catalog.json', IMPORT_DIR);
  const products = await Promise.all(catalog.products.map((id) => readJson(`products/${id}.json`, IMPORT_DIR)));
  const unlisted = (await readdir(join(IMPORT_DIR, 'products'))).filter((f) => !catalog.products.includes(f.replace(/\.json$/, '')));
  if (unlisted.length) console.warn(`odoo-seed: skipping unlisted ${unlisted.join(', ')}`);
  return products;
}

const TRANSLATED_LOCALES = Object.keys(ODOO_LANG).filter((locale) => ODOO_LANG[locale] !== SOURCE_LANG);
const uniqueFinishes = (products) => new Map(products.flatMap((p) => p.finishes.map((f) => [f.id, f]))).values();

async function importTexts() {
  const products = await importedProducts();
  for (const product of products) {
    const found = await oneOf('product.template', [['default_code', '=', product.id], ['active', 'in', [true, false]]]);
    if (!found) {
      console.warn(`odoo-seed: ${product.id} is not in Odoo, skipped`);
      continue;
    }
    await translate('product.template', found.id, translatedValues(product), TRANSLATED_LOCALES);
    console.log(`odoo-seed: texts of ${product.id}`);
  }
  for (const finish of uniqueFinishes(products)) {
    const value = await oneOf('product.attribute.value', [['attribute_id.name', '=', ATTRIBUTES.finish], [FIELDS.code, '=', finish.id]]);
    if (value) await translate('product.attribute.value', value.id, { name: finish.name }, TRANSLATED_LOCALES);
  }
}

async function importProducts(saleTax) {
  const products = await importedProducts();
  const finish = await ensureAttribute(ATTRIBUTES.finish, 'color');
  const height = await ensureAttribute(ATTRIBUTES.height, 'pills');
  const attributes = { finish, height, finishIds: await ensureFinishes(finish, products), heightIds: await ensureHeights(height, products) };
  const { home } = await readJson('site.json', IMPORT_DIR);
  const stock = await readStock();
  const templates = new Map();
  for (const [index, product] of products.entries()) {
    templates.set(product.id, await upsertProduct(product, index, home, attributes, saleTax));
    await setStock(templates.get(product.id), stock.get(product.id));
    console.log(`odoo-seed: ${product.id}`);
  }
  for (const product of products) {
    const related = (product.related ?? []).map((id) => templates.get(id)).filter(Boolean);
    await odoo.write('product.template', [templates.get(product.id)], { optional_product_ids: replaceWith(related) });
  }
}

async function seed() {
  if (IMPORT_DIR && options.texts) return importTexts();
  const catalog = await readJson('content/catalog.json');
  const site = await readJson('content/site.json');
  await ensureFields();
  const saleTax = await ensureSaleTax();
  if (IMPORT_DIR) await importProducts(saleTax);
  await ensureDelivery(catalog.delivery, saleTax);
  await ensureJournal();
  await ensureWebhooks();
  await ensureDocuments(site, catalog);
  if (options.terms) await ensureInvoiceTerms(site, catalog);
}

await seed();
