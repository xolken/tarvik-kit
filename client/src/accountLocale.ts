import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir, readCredentials, saveCredentials, type Env } from './credentials.js';
import { isLocale, type Locale } from './i18n/index.js';
import { BASE_URLS, freshAccessToken } from './login.js';

/**
 * RES-111: the language the person has in the app, kept on this computer so a start never waits for it. Asked when signing in and in
 * the background refresh, at most once a day by itself. The app keeps the one of whoever opens it, so an account has none (null) only until
 * the person opens the app for the first time since it has languages.
 */
export type AccountLocale = { locale: Locale | null; checkedAt: string };
const DAY_MS = 86_400_000;
const path = (home: string, env: Env): string => join(configDir(home), `locale.${env}.json`);

/** `undefined` when it was never asked. */
export async function readAccountLocale(home: string, env: Env): Promise<AccountLocale | undefined> {
  try {
    const value = JSON.parse(await readFile(path(home, env), 'utf8')) as Partial<Record<keyof AccountLocale, unknown>> | null;
    if (typeof value !== 'object' || value === null || typeof value.checkedAt !== 'string' || Number.isNaN(Date.parse(value.checkedAt))) return undefined;
    return { locale: isLocale(value.locale) ? value.locale : null, checkedAt: value.checkedAt };
  } catch {
    return undefined;
  }
}

async function write(home: string, env: Env, kept: AccountLocale): Promise<void> {
  await mkdir(configDir(home), { recursive: true, mode: 0o700 });
  await writeFile(path(home, env), `${JSON.stringify(kept)}\n`, { mode: 0o600 });
}

/** The language of whoever is signed in here. A session from before the languages (1.11 and earlier) spoke Spanish: it does until Tarvik is asked. */
export async function accountLocale(home: string, env: Env): Promise<Locale | null> {
  const other: Env = env === 'prod' ? 'qa' : 'prod';
  const known = (await readAccountLocale(home, env)) ?? (await readAccountLocale(home, other));
  if (known !== undefined) return known.locale;
  return (await readCredentials(home, env)) !== null || (await readCredentials(home, other)) !== null ? 'es' : null;
}

/** Only with a session, and once a day whatever the answer was: a refused session is not tried again at every start. */
export async function accountLocaleIsDue(home: string, env: Env, now: Date): Promise<boolean> {
  if ((await readCredentials(home, env)) === null) return false;
  const kept = await readAccountLocale(home, env);
  return kept === undefined || Math.abs(now.getTime() - Date.parse(kept.checkedAt)) > DAY_MS;
}

export const forgetAccountLocale = (home: string, env: Env): Promise<void> => rm(path(home, env), { force: true });

type LocaleIo = { homeDir: string; now: () => Date; fetch: (url: string, init?: RequestInit) => Promise<Response> };
async function ask(io: LocaleIo, env: Env): Promise<Locale | null> {
  const token = await freshAccessToken(env, { fetch: io.fetch, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) });
  if (!token.ok) return null;
  const res = await io.fetch(`${BASE_URLS[env].api}/v1/me/locale`, { headers: { authorization: `Bearer ${token.token}` } });
  if (!res.ok) return null;
  const answer = (await res.json()) as { locale?: unknown } | null;
  return isLocale(answer?.locale) ? answer.locale : null;
}

/** Never throws: without a language in the answer, what this computer had stays (a session from before the languages, Spanish). `signedIn`: just now, maybe someone else, so nothing from before counts. */
export async function refreshAccountLocale(io: LocaleIo, env: Env, signedIn = false): Promise<void> {
  try {
    const kept = await readAccountLocale(io.homeDir, env);
    const before = signedIn ? null : kept === undefined ? 'es' : kept.locale;
    const answer = await ask(io, env).catch(() => null);
    await write(io.homeDir, env, { locale: answer ?? before, checkedAt: io.now().toISOString() });
  } catch { /* a language is never worth an error */ }
}
