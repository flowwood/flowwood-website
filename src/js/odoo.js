export const ODOO_LANG = { nl: 'nl_BE', en: 'en_US' };

export const FIELDS = {
  online: 'x_fw_online',
  tone: 'x_fw_tone',
  shape: 'x_fw_shape',
  width: 'x_fw_width',
  dimensions: 'x_fw_dimensions',
  description: 'x_fw_description',
  materials: 'x_fw_materials',
  care: 'x_fw_care',
  availability: 'x_fw_availability',
  imagePosition: 'x_fw_image_position',
  altImage: 'x_fw_alt_image',
  altImagePosition: 'x_fw_alt_image_position',
  heroImage: 'x_fw_hero_image',
  heroImagePosition: 'x_fw_hero_image_position',
  homeHero: 'x_fw_home_hero',
  homeNew: 'x_fw_home_new',
  code: 'x_fw_code',
};

export const ATTRIBUTES = { finish: 'Afwerking', height: 'Hoogte' };

export const CODES = { delivery: 'fw-delivery', journal: 'MOLL' };

export function createOdoo({ ODOO_URL: url, ODOO_DB: database, ODOO_API_KEY: key } = {}) {
  if (!url || !database || !key) return null;
  const call = async (model, method, body = {}) => {
    const response = await fetch(`${url.replace(/\/+$/, '')}/json/2/${model}/${method}`, {
      method: 'POST',
      headers: { Authorization: `bearer ${key}`, 'X-Odoo-Database': database, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`Odoo ${model}.${method} ${response.status}: ${result?.message ?? 'no answer'}`);
    return result;
  };
  return {
    call,
    searchRead: (model, domain, fields, { lang, ...options } = {}) => call(model, 'search_read', { domain, fields, ...options, ...(lang && { context: { lang } }) }),
    create: (model, values) => call(model, 'create', { vals_list: [values] }).then(([id]) => id),
    write: (model, ids, values, lang) => call(model, 'write', { ids, vals: values, ...(lang && { context: { lang } }) }),
  };
}
