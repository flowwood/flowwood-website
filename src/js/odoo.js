export const ODOO_LANG = { nl: 'nl_NL', en: 'en_US' };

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

export const ORDER_FIELDS = {
  order: 'x_fw_order',
  payment: 'x_fw_payment',
  status: 'x_fw_status',
  notified: 'x_fw_notified',
  done: 'x_fw_done',
};

export const ATTRIBUTES = { finish: 'Afwerking', height: 'Hoogte' };

export const CODES = { delivery: 'fw-delivery', journal: 'MOLL' };

export const PAID_STATES = ['paid', 'in_payment'];
export const replaceWith = (ids) => [[6, 0, ids]];

const TOO_MANY_REQUESTS = 429;
const BUILD_TIMEOUT_MS = 120_000;
export const PATIENT = { waits: [5, 15, 30, 60, 60] };
const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function fetchPatiently(url, init, { waits, timeoutMs }) {
  const attempt = () => fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  for (const seconds of waits) {
    const response = await attempt();
    if (response.status !== TOO_MANY_REQUESTS) return response;
    await pause(seconds);
  }
  return attempt();
}

export function createOdoo(env = {}, { waits = [], timeoutMs = BUILD_TIMEOUT_MS, label = 'Odoo', hint = '' } = {}) {
  const { ODOO_URL: url, ODOO_DB: database, ODOO_API_KEY: key } = env;
  if (!url || !database || !key) throw new Error(`${label}: set ODOO_URL, ODOO_DB and ODOO_API_KEY${hint}`);
  const call = async (model, method, body = {}) => {
    const response = await fetchPatiently(`${url.replace(/\/+$/, '')}/json/2/${model}/${method}`, {
      method: 'POST',
      headers: { Authorization: `bearer ${key}`, 'X-Odoo-Database': database, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, { waits, timeoutMs });
    const result = await response.json().catch((error) => (response.ok ? Promise.reject(error) : null));
    if (!response.ok) throw new Error(`Odoo ${model}.${method} ${response.status}: ${result?.message ?? 'no answer'}`);
    return result;
  };
  const searchRead = (model, domain, fields, { lang, ...options } = {}) => call(model, 'search_read', { domain, fields, ...options, ...(lang && { context: { lang } }) });
  return {
    call,
    searchRead,
    one: async (model, domain, fields = ['id']) => (await searchRead(model, domain, fields, { limit: 1, order: 'id' }))[0],
    create: (model, values) => call(model, 'create', { vals_list: [values] }).then(([id]) => id),
    write: (model, ids, values, lang) => call(model, 'write', { ids, vals: values, ...(lang && { context: { lang } }) }),
  };
}
