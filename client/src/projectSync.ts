import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { configDir, readCredentials, saveCredentials, type Env } from './credentials.js';
import { BASE_URLS, freshAccessToken } from './login.js';
import { describeRejection, isSessionRefusal, readRejection } from './commands/io.js';
import { projectMapPath, readProjectMap, type ProjectMap } from './projects.js';

/**
 * RES-069 (Tarvik): the folder-to-corpus map also lives in the person's account (`/v1/me/projects`), so another computer gets
 * it back. The local file stays the source the hook reads; the account is its copy. Writes are optimistic: the ETag the last
 * sync saw goes in If-Match, and a 409 means another computer saved first (`tarvik project sync` brings that one).
 */
export type SyncIo = { homeDir: string; now: () => Date; fetch: (url: string, init?: RequestInit) => Promise<Response> };
/** The account answered with a refusal or an error (RES-078): the Spanish line for it, its reason's or «<acción>: <status> · <detail>». */
export type Refused = { refused: string };
export type PushResult = 'saved' | 'conflict' | 'offline' | 'no_session' | 'session_expired' | Refused;
export type PullResult = 'pulled' | 'none' | 'offline' | 'no_session' | 'session_expired' | Refused;

/** `offline` is only for no answer at all; an answer that is not a success says what the account said. */
async function refused(env: Env, res: Response, failed: string): Promise<'session_expired' | Refused> {
  const rejection = await readRejection(res);
  return isSessionRefusal(rejection) ? 'session_expired' : { refused: describeRejection(env, rejection, null, failed) };
}

const statePath = (home: string, env: Env): string => join(configDir(home), `projects.sync.${env}.json`);

async function readEtag(home: string, env: Env): Promise<string | null> {
  try {
    const value: unknown = JSON.parse(await readFile(statePath(home, env), 'utf8'));
    const etag: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, 'etag') : null;
    return typeof etag === 'string' ? etag : null;
  } catch {
    return null;
  }
}

async function saveState(home: string, env: Env, state: { etag: string | null; checkedAt: string }): Promise<void> {
  const path = statePath(home, env);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(state)}\n`, { mode: 0o600 });
}

/** Whether this computer ever synced the map: without an ETag a push goes with If-Match * and would replace the account's. */
export async function hasSyncedMap(home: string, env: Env): Promise<boolean> {
  return (await readEtag(home, env)) !== null;
}

const DAY_MS = 86_400_000;

/** The session start asks the account for a missing map at most once a day: a person who never saved one pays no request per start. */
export async function shouldPullMissingMap(home: string, env: Env, now: Date): Promise<boolean> {
  try {
    const value: unknown = JSON.parse(await readFile(statePath(home, env), 'utf8'));
    const checkedAt: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, 'checkedAt') : null;
    return typeof checkedAt !== 'string' || now.getTime() - new Date(checkedAt).getTime() > DAY_MS;
  } catch {
    return true;
  }
}

/** The person's call, without Tarvik-Tenant: the map is theirs, not a tenant's. A string: no session, an expired one, or no network. */
async function call(io: SyncIo, env: Env, init: RequestInit): Promise<Response | 'no_session' | 'session_expired' | 'offline'> {
  const token = await freshAccessToken(env, { fetch: io.fetch, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) })
    .catch(() => ({ ok: false as const, error: 'not_logged_in' as const }));
  if (!token.ok) return token.error === 'session_expired' ? 'session_expired' : 'no_session';
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token.token}`);
  try {
    return await io.fetch(`${BASE_URLS[env].api}/v1/me/projects`, { ...init, headers });
  } catch {
    return 'offline';
  }
}

/** After every local change: uploads the map over the version this computer last saw. */
export async function pushProjectMap(io: SyncIo, env: Env, map: ProjectMap): Promise<PushResult> {
  const etag = await readEtag(io.homeDir, env);
  const res = await call(io, env, { method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': etag ?? '*' }, body: JSON.stringify(map) });
  if (typeof res === 'string') return res;
  if (res.status === 409) return 'conflict';
  if (!res.ok) return refused(env, res, 'Tarvik respondió');
  await saveState(io.homeDir, env, { etag: res.headers.get('etag'), checkedAt: io.now().toISOString() });
  return 'saved';
}

/** Brings the account's map and makes it the local one (replaces the file). */
export async function pullProjectMap(io: SyncIo, env: Env): Promise<PullResult> {
  const res = await call(io, env, { method: 'GET' });
  if (typeof res === 'string') return res;
  if (res.status === 404) { await saveState(io.homeDir, env, { etag: null, checkedAt: io.now().toISOString() }); return 'none'; }
  if (!res.ok) return refused(env, res, 'No se pudo leer el mapa de tu cuenta');
  const path = projectMapPath(io.homeDir);
  const previous = await readFile(path, 'utf8').catch(() => null);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(await res.json(), null, 2)}\n`, { mode: 0o600 });
  // A map the kit cannot read is no map: put the previous file back and keep no ETag, so nothing is overwritten blindly.
  if ((await readProjectMap(io.homeDir)) === null) {
    if (previous === null) await rm(path, { force: true });
    else await writeFile(path, previous, { mode: 0o600 });
    await saveState(io.homeDir, env, { etag: null, checkedAt: io.now().toISOString() });
    return 'none';
  }
  await saveState(io.homeDir, env, { etag: res.headers.get('etag'), checkedAt: io.now().toISOString() });
  return 'pulled';
}

/** What `tarvik project` prints after a push; null when there is nothing to say. */
export function pushNotice(result: PushResult): string | null {
  if (typeof result === 'object') return `Mapa guardado en este equipo, pero no en tu cuenta. ${result.refused}`;
  if (result === 'conflict') return 'El mapa de tu cuenta cambió desde otro equipo: corre `tarvik project sync` para traerlo (reemplaza el de este equipo) y repite el cambio.';
  if (result === 'offline') return 'Mapa guardado en este equipo; no se pudo subir a tu cuenta. Se sube con el próximo cambio.';
  return null; // no session or an expired one: the kit works without an account, as before
}
