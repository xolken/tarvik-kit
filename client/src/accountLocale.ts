import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir, readCredentials, saveCredentials, type Env } from './credentials.js';
import { isLocale, type Locale } from './i18n/index.js';
import { BASE_URLS, freshAccessToken } from './login.js';

/**
 * RES-111: the language the person has in the app, kept on this computer so a start never waits for it. Asked when signing in and in
 * the background refresh. `null` in the file: the account has none, or the server does not have the route yet.
 */
const path = (home: string, env: Env): string => join(configDir(home), `locale.${env}.json`);

/** `undefined` when it was never asked. */
export async function readAccountLocale(home: string, env: Env): Promise<Locale | null | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(path(home, env), 'utf8'));
    const stored: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, 'locale') : undefined;
    return isLocale(stored) ? stored : null;
  } catch {
    return undefined;
  }
}

export const forgetAccountLocale = (home: string, env: Env): Promise<void> => rm(path(home, env), { force: true });

type LocaleIo = { homeDir: string; now: () => Date; fetch: (url: string, init?: RequestInit) => Promise<Response> };
/** Never throws: without an answer, what this computer had stays. Returns the language now kept. */
export async function refreshAccountLocale(io: LocaleIo, env: Env): Promise<Locale | null> {
  const before = (await readAccountLocale(io.homeDir, env)) ?? null;
  try {
    const token = await freshAccessToken(env, { fetch: io.fetch, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) });
    if (!token.ok) return before;
    const res = await io.fetch(`${BASE_URLS[env].api}/v1/me/locale`, { headers: { authorization: `Bearer ${token.token}` } });
    if (!res.ok && res.status !== 404) return before;
    const answer: unknown = res.ok ? await res.json() : null;
    const found: unknown = typeof answer === 'object' && answer !== null ? Reflect.get(answer, 'locale') : null;
    const locale = isLocale(found) ? found : null;
    await mkdir(configDir(io.homeDir), { recursive: true, mode: 0o700 });
    await writeFile(path(io.homeDir, env), `${JSON.stringify({ locale })}\n`, { mode: 0o600 });
    return locale;
  } catch {
    return before;
  }
}
