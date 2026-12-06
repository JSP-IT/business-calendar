import { ref } from 'vue';
import { en } from './en.js';
import { fi } from './fi.js';

const MESSAGES = { en, fi };

/** The language of the user interface. Templates that call t() re-render when it changes. */
export const language = ref('en');

export function t(key, params) {
  const text = MESSAGES[language.value][key] ?? en[key] ?? key;
  return params ? text.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m)) : text;
}

export function months(lang = language.value) {
  return MESSAGES[lang].months.split(',');
}

export function monthsShort(lang = language.value) {
  return MESSAGES[lang].monthsShort.split(',');
}

export function weekdaysShort(lang = language.value) {
  return MESSAGES[lang].weekdaysShort.split(',');
}

/** "15.3.2027" or "15 Mar 2027"; without the year when withYear is false. */
export function formatDate(iso, withYear = true, lang = language.value) {
  const [y, m, d] = iso.split('-').map(Number);
  if (lang === 'fi') return withYear ? `${d}.${m}.${y}` : `${d}.${m}.`;
  return withYear ? `${d} ${monthsShort(lang)[m - 1]} ${y}` : `${d} ${monthsShort(lang)[m - 1]}`;
}

/** The browser's language on the first start: Finnish for Finnish browsers, otherwise English. */
export function browserLanguage() {
  const list = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  return list.some((l) => l?.toLowerCase().startsWith('fi')) ? 'fi' : 'en';
}

export function messageKeys(lang) {
  return Object.keys(MESSAGES[lang]);
}
