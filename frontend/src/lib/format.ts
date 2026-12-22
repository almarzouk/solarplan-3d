import type { Locale } from './i18n';

const tag = (l: Locale) => (l === 'en' ? 'en-GB' : 'de-DE');

/** A real minus sign instead of the hyphen that `Intl` writes. */
const write = (v: number, l: Locale, digits: number, style?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(tag(l), { ...style, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v).replace('-', '−');
export const num = (v: number, l: Locale, digits = 0) => write(v, l, digits);
export const eur = (v: number, l: Locale, digits = 0) => write(v, l, digits, { style: 'currency', currency: 'EUR' });
export const pct = (v: number, l: Locale, digits = 0) => write(v, l, digits, { style: 'percent' });
export const date = (v: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), { dateStyle: 'medium', timeZone: 'Europe/Berlin' }).format(new Date(v));
export const dateTime = (v: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(v));
export const months = (l: Locale) =>
  Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(tag(l), { month: 'short' }).format(new Date(2027, i, 15)).replace('.', ''));
