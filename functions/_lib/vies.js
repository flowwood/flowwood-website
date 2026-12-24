import catalog from '../../content/catalog.json' with { type: 'json' };

const VIES = 'https://ec.europa.eu/taxation_customs/vies/rest-api/ms';
const VIES_TIMEOUT_MS = 8_000;
const RETRY_AFTER_MS = [400, 1200];
const NOT_SHARED = '---';
const postcodeOf = new Map(catalog.delivery.countries.map((c) => [c.code, c.postcode]));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shared = (text) => (!text || text === NOT_SHARED ? '' : text.trim());
const isUpperCase = (text) => text === text.toUpperCase();
const titleCase = (text) => (isUpperCase(text) ? text.toLowerCase().replace(/(?<!\p{L})\p{L}/gu, (letter) => letter.toUpperCase()) : text);
const withoutLeadingZeros = (street) => street.replace(/(?<=\s)0+(?=\d)/g, '');

function addressOf(country, text) {
  const lines = shared(text).split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const place = lines.pop()?.match(new RegExp(`^(?<postcode>${postcodeOf.get(country)}) (?<city>.+)$`));
  if (!place || !lines.length) return null;
  return { country, address: titleCase(withoutLeadingZeros(lines.join(' '))), postcode: place.groups.postcode, city: titleCase(place.groups.city) };
}

async function askVies({ country, number }) {
  const response = await fetch(`${VIES}/${country}/vat/${number}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(VIES_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`VIES ${response.status}`);
  return response.json();
}

export async function lookupVat(vat) {
  for (const wait of [0, ...RETRY_AFTER_MS]) {
    await pause(wait);
    const answer = await askVies(vat).catch((error) => console.error(error));
    if (!answer) break;
    if (answer.isValid) return { status: 'valid', name: shared(answer.name), address: addressOf(vat.country, answer.address) };
    if (answer.userError === 'INVALID') return { status: 'invalid' };
  }
  return { status: 'unavailable' };
}
