import type { Locale } from './i18n';

const tag = (l: Locale) => (l === 'en' ? 'en-GB' : 'de-DE');

export const num = (v: number, l: Locale, digits = 0) =>
  new Intl.NumberFormat(tag(l), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
export const eur = (v: number, l: Locale, digits = 0) =>
  new Intl.NumberFormat(tag(l), { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
export const pct = (v: number, l: Locale, digits = 0) =>
  new Intl.NumberFormat(tag(l), { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
export const date = (v: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), { dateStyle: 'medium', timeZone: 'Europe/Berlin' }).format(new Date(v));
export const dateTime = (v: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(v));
export const months = (l: Locale) =>
  Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(tag(l), { month: 'short' }).format(new Date(2027, i, 15)).replace('.', ''));
