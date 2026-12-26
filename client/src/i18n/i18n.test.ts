import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountLocale, accountLocaleIsDue, readAccountLocale, refreshAccountLocale } from '../accountLocale.js';
import { parseArgs } from '../args.js';
import { saveCredentials } from '../credentials.js';
import { formatMoment } from '../render.js';
import { en } from './en.js';
import { es } from './es.js';
import { chooseLocale, localeOf, setLocale } from './index.js';
import { pt } from './pt.js';

const system = (tag: string) => () => tag;

describe('the language of the kit (RES-111)', () => {
  it('TARVIK_LANG, then the account, then the system, then English', () => {
    expect(chooseLocale({ TARVIK_LANG: 'pt', LANG: 'es_CO.UTF-8' }, 'en', system('es'))).toBe('pt');
    expect(chooseLocale({ LANG: 'es_CO.UTF-8' }, 'en', system('es'))).toBe('en');
    expect(chooseLocale({ LANG: 'es_CO.UTF-8' }, null, system('en'))).toBe('es');
    expect(chooseLocale({ LC_ALL: 'pt_BR.UTF-8', LANG: 'es_CO.UTF-8' }, null, system('en'))).toBe('pt');
    expect(chooseLocale({}, null, system('pt-BR'))).toBe('pt'); // Windows has no LANG
    for (const LANG of ['fr_FR.UTF-8', 'C', 'C.UTF-8', 'POSIX', 'est']) expect(chooseLocale({ LANG }, null, system('es'))).toBe('en');
  });
  it('a TARVIK_LANG that is not one of the three counts as not set', () => {
    expect(chooseLocale({ TARVIK_LANG: 'fr' }, 'es', system('en'))).toBe('es');
    expect(localeOf('pt-BR')).toBe('pt');
    expect(localeOf(undefined)).toBeNull();
  });

  async function home() {
    const dir = await mkdtemp(join(tmpdir(), 'tarvik-locale-'));
    const now = new Date('2026-12-26T15:00:00.000Z');
    await saveCredentials(dir, 'prod', { accessToken: 'tok', refreshToken: 'r', expiresAt: '2026-12-26T16:00:00.000Z', savedAt: now.toISOString() });
    return { dir, io: (answer: () => Response) => ({ homeDir: dir, now: () => now, fetch: async (url: string) => { expect(url).toBe('https://api.tarvik.co/v1/me/locale'); return answer(); } }) };
  }
  const kept = async (dir: string) => (await readAccountLocale(dir, 'prod'))?.locale;
  it('keeps the language of the account, and the one it had when Tarvik does not answer', async () => {
    const { dir, io } = await home();
    expect(await readAccountLocale(dir, 'prod')).toBeUndefined();
    for (const answer of [() => Response.json({ locale: 'pt' }), () => { throw new Error('down'); }, () => new Response('', { status: 503 }), () => new Response('', { status: 404 }), () => Response.json({ locale: null }), () => Response.json({ locale: 'fr' })]) {
      await refreshAccountLocale(io(answer), 'prod');
      expect(await kept(dir)).toBe('pt');
    }
  });
  it('someone who signs in does not get the language of the person before', async () => {
    const { dir, io } = await home();
    await refreshAccountLocale(io(() => Response.json({ locale: 'pt' })), 'prod');
    await refreshAccountLocale(io(() => new Response('', { status: 503 })), 'prod', true);
    expect(await kept(dir)).toBeNull();
  });
  it('a session from before the languages stays in Spanish until Tarvik is asked; without a session, the system decides', async () => {
    const { dir, io } = await home();
    expect(await accountLocale(dir, 'prod')).toBe('es');
    for (const answer of [() => new Response('', { status: 503 }), () => Response.json({ locale: null }), () => Response.json({ locale: null })]) {
      await refreshAccountLocale(io(answer), 'prod');
      expect(await accountLocale(dir, 'prod')).toBe('es');
    }
    expect(await accountLocale(await mkdtemp(join(tmpdir(), 'tarvik-locale-')), 'prod')).toBeNull();
  });
  it('an account without a language does not take the one of the other environment', async () => {
    const { dir, io } = await home();
    await refreshAccountLocale(io(() => Response.json({ locale: 'pt' })), 'prod');
    expect(await accountLocale(dir, 'qa')).toBe('pt'); // never asked there: the same person
    await refreshAccountLocale(io(() => Response.json({ locale: null })), 'prod', true);
    await writeFile(join(dir, '.config', 'tarvik', 'locale.qa.json'), JSON.stringify({ locale: 'pt', checkedAt: '2026-12-26T15:00:00.000Z' }));
    expect(await accountLocale(dir, 'prod')).toBeNull();
  });
  it('is asked once a day, also after a refusal, and never without a session', async () => {
    const { dir, io } = await home();
    const at = (iso: string) => accountLocaleIsDue(dir, 'prod', new Date(iso));
    expect(await at('2026-12-26T15:00:00.000Z')).toBe(true);
    await refreshAccountLocale(io(() => new Response('', { status: 401 })), 'prod');
    expect(await at('2026-12-27T14:00:00.000Z')).toBe(false);
    expect(await at('2026-12-27T16:00:00.000Z')).toBe(true);
    expect(await accountLocaleIsDue(await mkdtemp(join(tmpdir(), 'tarvik-locale-')), 'prod', new Date())).toBe(false);
  });

  /** Every text of a catalog; the functions are called with values nobody would write in Spanish. */
  function texts(value: unknown, path = ''): [string, string][] {
    if (typeof value === 'string') return [[path, value]];
    if (typeof value === 'function') {
      if (path.startsWith('.reasons')) return [null, 'acme'].map((tenant): [string, string] => [path, (value as (f: object) => string)({ login: 'tarvik login', web: 'https://app.tarvik.co', tenant, tenants: ['acme', 'beta'] })]);
      return [1, 2].map((n): [string, string] => [path, String((value as (...a: unknown[]) => unknown)(n, n, n, n))]);
    }
    return Object.entries(value as object).flatMap(([k, v]) => texts(v, `${path}.${k}`));
  }
  it.each([['en', en, /[áéíóúñãõç¿¡«»]|\b(el|los|las|una|corre|para|você|não)\b/i], ['pt', pt, /[ñ¿¡«»]|(?<!-)\b(el|los|las|una|corre|sesión|cuenta|equipo|carpeta)\b/i]] as const)('%s has every text, none in Spanish', (_, words, foreign) => {
    const translated = texts(words);
    expect(translated.map(([path]) => path)).toEqual(texts(es).map(([path]) => path));
    for (const [path, text] of translated) {
      expect(text, path).not.toMatch(foreign);
      expect(text, path).not.toMatch(/undefined|\[object/);
      expect(text.trim(), path).not.toBe('');
    }
  });
  it('commands keep their names in every language, and dates read as each one writes them', () => {
    for (const [locale, use, moment] of [['es', 'Uso', '12 nov 2026, 2:31 p. m.'], ['en', 'Usage', 'Nov 12, 2026, 2:31 PM'], ['pt', 'Uso', '12 de nov. de 2026, 14:31']] as const) {
      setLocale(locale);
      const wrong = parseArgs(['nada']);
      expect(wrong.ok ? '' : wrong.message).toMatch(new RegExp(`^${use}: tarvik login\\|logout`));
      expect(formatMoment('2026-11-12T19:31:00.000Z')).toBe(moment);
    }
  });
});
