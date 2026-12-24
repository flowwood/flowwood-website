import { FwElement, page, reflectValidity, sleep } from '../../js/element.js';
import { addressSuggestions } from './address.template.js';

const GEOCODER = 'https://nominatim.openstreetmap.org/search';
const GEOCODER_GAP_MS = 1100;
const CHECK_DELAY_MS = 400;
const SUGGESTER = 'https://photon.komoot.io/api/';
const BENELUX_BBOX = '2.5,49.4,7.3,53.6';
const SUGGEST_DELAY_MS = 250;
const SUGGEST_MIN_CHARS = 3;
const SUGGESTIONS_SHOWN = 6;
const TYPED = /^(insertText|insertFromPaste|insertCompositionText|delete)/;
const ADDRESS_PARTS = ['address', 'postcode', 'city', 'country'];
const HOUSE_NUMBER = String.raw`\d+[a-zA-Z]?(?:[-/]\d+[a-zA-Z]?)?`;
const NUMBER_LAST = new RegExp(String.raw`^(.+?)[\s,]+(${HOUSE_NUMBER})(?:[\s,]+(?:bus|box|bte|boîte)\s*\w+)?\s*$`, 'i');
const NUMBER_FIRST = new RegExp(String.raw`^(${HOUSE_NUMBER})[\s,]+(.+)$`);
const PLACE_KEYS = ['city', 'town', 'village', 'suburb', 'city_district', 'municipality', 'hamlet'];
const DUTCH_POSTCODE = /^(\d{4})\s*([a-z]{2})$/i;
const SUGGEST_STEPS = { ArrowDown: 1, ArrowUp: -1 };

const fold = (v) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const barePostcode = (v = '') => v.toUpperCase().replace(/^L-?/, '').replace(/\s+/g, '');
const samePostcode = (a, b) => barePostcode(a) === barePostcode(b);

function splitStreet(line) {
  const last = line.trim().match(NUMBER_LAST);
  if (last) return { street: last[1], number: last[2] };
  const first = line.trim().match(NUMBER_FIRST);
  return first ? { street: first[2], number: first[1] } : null;
}

function hasNumber(found = '', number) {
  const base = parseInt(number, 10);
  return String(found)
    .split(/[;,]/)
    .some((part) => {
      const range = part.match(/^\s*(\d+)\s*-\s*(\d+)/);
      return range ? base >= +range[1] && base <= +range[2] : parseInt(part, 10) === base;
    });
}

function wrappedIndex(active, step, count) {
  const next = active + step;
  if (next < -1) return count - 1;
  return next >= count ? -1 : next;
}

const placesOf = (address) => PLACE_KEYS.map((k) => address[k]).filter(Boolean);
const namesPlace = (places, city) => places.some((p) => fold(p).includes(fold(city)) || fold(city).includes(fold(p)));

let nextGeocodeAt = 0;
async function geocode(params) {
  const at = Math.max(Date.now(), nextGeocodeAt);
  nextGeocodeAt = at + GEOCODER_GAP_MS;
  await sleep(at - Date.now());
  const query = new URLSearchParams({ format: 'jsonv2', addressdetails: '1', limit: '10', ...params });
  const response = await fetch(`${GEOCODER}?${query}`);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function toSuggestion(p) {
  const street = p.type === 'street' ? p.name : p.street;
  return {
    line: p.housenumber ? `${street} ${p.housenumber}` : street,
    complete: Boolean(p.housenumber),
    postcode: p.postcode,
    city: p.city || p.district || p.name,
    country: p.countrycode,
  };
}

async function suggestAddresses(query, countries, signal) {
  const params = new URLSearchParams({ q: query, limit: '12', bbox: BENELUX_BBOX, lang: 'default' });
  params.append('layer', 'house');
  params.append('layer', 'street');
  const response = await fetch(`${SUGGESTER}?${params}`, { signal });
  if (!response.ok) throw new Error(String(response.status));
  const seen = new Set();
  return (await response.json()).features
    .map((f) => f.properties)
    .filter((p) => countries.includes(p.countrycode) && p.postcode && (p.street || p.type === 'street'))
    .map(toSuggestion)
    .filter((item) => !seen.has(`${item.line}|${item.postcode}`) && seen.add(`${item.line}|${item.postcode}`))
    .slice(0, SUGGESTIONS_SHOWN);
}

async function findAddress({ country, postcode, city, street, number }, lang) {
  const area = { countrycodes: country.toLowerCase(), 'accept-language': lang };
  const results = await geocode({ ...area, street: `${number} ${street}`, postalcode: barePostcode(postcode) });
  const match = results.find((r) => samePostcode(r.address.postcode, postcode) && hasNumber(r.address.house_number, number));
  if (match) {
    const places = placesOf(match.address);
    if (namesPlace(places, city)) return { ok: true };
    return { field: 'city', key: 'cityMismatch', vars: { postcode, city: places.at(-1) || places[0] } };
  }
  const postcodes = await geocode({ ...area, postalcode: barePostcode(postcode) });
  return postcodes.length ? { field: 'address', key: 'addressUnknown' } : { field: 'postcode', key: 'postcodeUnknown' };
}

customElements.define(
  'fw-address',
  class extends FwElement {
    accepted = new Set();
    checkEntry = null;
    checkTimer = 0;
    suggestTimer = 0;
    suggestRequest = null;
    items = [];
    active = -1;

    async setup() {
      this.namePrefix = this.dataset.prefix;
      this.on('change', '[data-country]', () => this.postcodeFor());
      this.on('input', '.field__input', (e, input) => this.isPart(input) && this.resetCheck());
      this.on('focusout', '.field__input', (e, input) => {
        if (!this.isPart(input)) return;
        if (input === this.part('postcode')) this.tidyPostcode();
        this.scheduleCheck();
      });
      this.on('click', '.address__keep', () => this.keep());
      this.on('input', '[data-suggest]', (e) => (TYPED.test(e.inputType || '') ? this.queueSuggest() : this.closeSuggestions()));
      this.on('keydown', '[data-suggest]', (e) => this.suggestKey(e));
      this.on('focusout', '[data-suggest]', () => this.closeSuggestions());
      this.on('mousedown', '.address__suggestions', (e) => e.preventDefault());
      this.on('click', '.address__suggestion', (e, option) => this.pick(Number(option.dataset.index)));
      this.signal.addEventListener('abort', () => this.stopTimers());
      this.postcodeFor();
      this.ctx = await page();
    }

    stopTimers() {
      clearTimeout(this.checkTimer);
      clearTimeout(this.suggestTimer);
      this.suggestRequest?.abort();
    }

    get enabled() {
      return !this.part('address').matches(':disabled');
    }

    get empty() {
      return ['address', 'postcode', 'city'].every((name) => !this.part(name).value.trim());
    }

    isAt({ address, postcode }) {
      return fold(this.part('address').value) === fold(address) && samePostcode(this.part('postcode').value, postcode);
    }

    fill({ country, address, postcode, city }) {
      const select = this.part('country');
      this.resetCheck();
      select.value = country;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      this.part('address').value = address;
      this.part('postcode').value = postcode;
      this.part('city').value = city;
      this.tidyPostcode();
      for (const name of ['address', 'postcode', 'city']) if (this.part(name).ariaInvalid === 'true') reflectValidity(this.part(name));
    }

    part(name) {
      return this.closest('form').elements[`${this.namePrefix}${name}`];
    }

    isPart(input) {
      return ADDRESS_PARTS.some((name) => input === this.part(name));
    }

    current() {
      const values = Object.fromEntries(ADDRESS_PARTS.map((name) => [name, this.part(name).value.trim()]));
      const complete = ADDRESS_PARTS.every((name) => values[name]) && !this.part('postcode').validity.patternMismatch;
      return { ...values, complete, key: JSON.stringify(values) };
    }

    postcodeFor() {
      const select = this.part('country');
      const { postcode, postcodeError } = select.selectedOptions[0].dataset;
      const input = this.part('postcode');
      const error = document.getElementById(input.dataset.error);
      input.pattern = postcode;
      delete error.dataset.default;
      error.textContent = postcodeError;
      if (input.value) reflectValidity(input);
    }

    tidyPostcode() {
      const input = this.part('postcode');
      const dutch = this.part('country').value === 'NL' && input.value.trim().match(DUTCH_POSTCODE);
      if (dutch) input.value = `${dutch[1]} ${dutch[2].toUpperCase()}`;
    }

    scheduleCheck() {
      clearTimeout(this.checkTimer);
      this.checkTimer = setTimeout(() => this.check(), CHECK_DELAY_MS);
    }

    resetCheck() {
      clearTimeout(this.checkTimer);
      this.checkEntry = null;
      for (const name of ADDRESS_PARTS) this.flag(this.part(name), '');
      this.showCheck('');
    }

    flag(input, message) {
      const error = input.dataset.error && document.getElementById(input.dataset.error);
      input.setCustomValidity(message);
      if (!error) return;
      if (message) {
        error.dataset.default ??= error.textContent;
        error.textContent = message;
      } else if (error.dataset.default) {
        error.textContent = error.dataset.default;
        delete error.dataset.default;
      }
      if (message || input.ariaInvalid === 'true') reflectValidity(input);
    }

    showCheck(state) {
      const line = this.$('.address__verify');
      line.dataset.state = state;
      this.$('.address__verify-text').textContent = state && this.ctx ? this.ctx.i18n.t(`checkout.${state}`) : '';
      this.$('.address__keep').hidden = state !== 'notFound';
    }

    keep() {
      this.accepted.add(this.current().key);
      this.resetCheck();
      this.part('address').focus();
    }

    queueSuggest() {
      this.stopSuggesting();
      const query = this.part('address').value.trim();
      if (query.length < SUGGEST_MIN_CHARS || !this.ctx) return this.closeSuggestions();
      const request = (this.suggestRequest = new AbortController());
      this.items = [];
      this.active = -1;
      this.suggestTimer = setTimeout(async () => {
        const countries = this.ctx.catalog.data.delivery.countries.map((c) => c.code);
        const items = await suggestAddresses(query, countries, request.signal).catch(() => []);
        if (!request.signal.aborted) this.showSuggestions(items, -1);
      }, SUGGEST_DELAY_MS);
    }

    stopSuggesting() {
      clearTimeout(this.suggestTimer);
      this.suggestRequest?.abort();
    }

    showSuggestions(items, active) {
      const input = this.part('address');
      const list = this.$('.address__suggestions');
      const names = new Intl.DisplayNames([document.documentElement.lang], { type: 'region' });
      this.items = items;
      this.active = active;
      list.innerHTML = items.length ? addressSuggestions(this.ctx.i18n, this.dataset.section, items, active, (code) => names.of(code)) : '';
      list.hidden = !items.length;
      input.ariaExpanded = String(items.length > 0);
      const option = active >= 0 ? list.children[active] : null;
      if (option) input.setAttribute('aria-activedescendant', option.id);
      else input.removeAttribute('aria-activedescendant');
      option?.scrollIntoView({ block: 'nearest' });
    }

    closeSuggestions() {
      this.stopSuggesting();
      if (this.items.length || this.part('address').ariaExpanded === 'true') this.showSuggestions([], -1);
    }

    suggestKey(e) {
      if (!this.items.length) return;
      const step = SUGGEST_STEPS[e.key];
      if (step) {
        e.preventDefault();
        this.showSuggestions(this.items, wrappedIndex(this.active, step, this.items.length));
      } else if (e.key === 'Enter' && this.active >= 0) {
        e.preventDefault();
        this.pick(this.active);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeSuggestions();
      }
    }

    fillConfirmed(address) {
      this.fill(address);
      this.accepted.add(this.current().key);
    }

    pick(index) {
      const item = this.items[index];
      if (!item) return;
      const input = this.part('address');
      this.closeSuggestions();
      this.fill({ ...item, address: item.complete ? item.line : `${item.line} ` });
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      if (!item.complete) return;
      this.checkEntry = { key: this.current().key, outcome: Promise.resolve({ ok: true }) };
      this.showCheck('found');
    }

    async check() {
      const address = this.current();
      if (!address.complete || !this.ctx || this.accepted.has(address.key)) return true;
      const parts = splitStreet(address.address);
      if (!parts) {
        this.flag(this.part('address'), this.ctx.i18n.t('checkout.addressNumber'));
        return false;
      }
      let entry = this.checkEntry;
      if (entry?.key !== address.key) {
        const outcome = findAddress({ ...address, ...parts }, this.ctx.locale).catch(() => ({ ok: true, offline: true }));
        entry = this.checkEntry = { key: address.key, outcome };
        this.showCheck('checking');
      }
      const outcome = await entry.outcome;
      if (this.checkEntry !== entry) return true;
      if (outcome.ok) {
        this.showCheck(outcome.offline ? '' : 'found');
        return true;
      }
      this.flag(this.part(outcome.field), this.ctx.i18n.t(`checkout.${outcome.key}`, outcome.vars));
      this.showCheck('notFound');
      return false;
    }
  },
);
