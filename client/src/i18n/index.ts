import { en } from './en.js';
import { es, type Words } from './es.js';
import { pt } from './pt.js';

export type Locale = 'es' | 'en' | 'pt';
const WORDS: Record<Locale, Words> = { es, en, pt };
export const isLocale = (value: unknown): value is Locale => typeof value === 'string' && Object.hasOwn(WORDS, value);

/** One command, one person, one language: set once when the process starts (`index.ts`) and read by everything that writes. */
let current: Locale = 'en';
export const setLocale = (locale: Locale): void => { current = locale; };
export const locale = (): Locale => current;
export const t = (): Words => WORDS[current];

/** «es_CO.UTF-8», «pt-BR»: the language of a system locale, or null when it is not one of the three. */
export function localeOf(tag: string | undefined): Locale | null {
  const language = (tag ?? '').slice(0, 2).toLowerCase();
  return isLocale(language) && !/^[a-z]/i.test((tag ?? '').slice(2)) ? language : null;
}

/**
 * RES-111: `TARVIK_LANG`, then the language of the person's account (the copy this computer keeps), then the system's, then English.
 * A `TARVIK_LANG` that is not one of the three counts as not set. `C` and `POSIX` are no language: English.
 */
export function chooseLocale(env: Record<string, string | undefined>, account: Locale | null, system: () => string): Locale {
  return localeOf(env['TARVIK_LANG']) ?? account ?? localeOf(env['LC_ALL'] || env['LC_MESSAGES'] || env['LANG'] || system()) ?? 'en';
}
