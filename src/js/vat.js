export const VAT_RATE = 21;
export const SELLER_COUNTRY = 'BE';

const toDigits = (text) => text.replace(/[A-Z]/g, (letter) => letter.charCodeAt(0) - 55);
const mod97 = (digits) => Number(BigInt(digits) % 97n);
const dutchElevenTest = (digits) => [...digits].reduce((total, d, i) => total + d * (i === 8 ? -1 : 9 - i), 0) % 11 === 0;

const NUMBERS = {
  BE: { format: /^[01]\d{9}$/, valid: (n) => 97 - (Number(n.slice(0, 8)) % 97) === Number(n.slice(8)) },
  NL: { format: /^\d{9}B\d{2}$/, valid: (n) => dutchElevenTest(n.slice(0, 9)) || mod97(toDigits(`NL${n}`)) === 1 },
  LU: { format: /^\d{8}$/, valid: (n) => Number(n.slice(0, 6)) % 89 === Number(n.slice(6)) },
};

export function parseVat(value) {
  const compact = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const [, prefix = SELLER_COUNTRY, rest] = compact.match(/^(BE|NL|LU)?(.*)$/);
  const number = prefix === 'BE' && /^\d{9}$/.test(rest) ? `0${rest}` : rest;
  const { format, valid } = NUMBERS[prefix];
  return format.test(number) && valid(number) ? { country: prefix, number, full: prefix + number } : null;
}

export const isIntraCommunity = (vat, deliveryCountry) => vat.country !== SELLER_COUNTRY && deliveryCountry !== SELLER_COUNTRY;

export const withoutVat = (amount) => Math.round((amount * 100) / (1 + VAT_RATE / 100)) / 100;
