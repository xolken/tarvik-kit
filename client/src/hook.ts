import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ContextPackage as SealedPackage } from '@tarvik/contract';
import { configDir, readCredentials, saveCredentials, type Env } from './credentials.js';
import { BASE_URLS, freshAccessToken } from './login.js';
import { formatMoment, renderPackage } from './render.js';
import { findGitRepo } from './gitRemote.js';
import { readProjectMap, resolveSources, saveProjectMap, SLUG, withRemoteFilled, type ProjectMap, type RepoConfig, type Source } from './projects.js';
import { hasSyncedMap, pullProjectMap, pushProjectMap, shouldPullMissingMap } from './projectSync.js';
import { describeRejection, isSessionRefusal, parseRejection } from './commands/io.js';

export type HookIo = {
  cwd: string; homeDir: string; fetch: (url: string, init?: RequestInit) => Promise<Response>; now: () => Date; timeoutMs: number;
  /** Refreshes copies in the background for the next start (V1a §7.1); absent in tests that do not care. */
  refreshLater?: (env: Env, sources: Source[]) => void;
};
const INVALID = 'invalid' as const;
const FRESH_MS = 24 * 60 * 60 * 1000;
const NO_TENANT = '_'; // repo files written before V1a name no tenant: the API picks the only membership
export const PRECEDENCE = 'Si una regla de la organización y una personal chocan, gana la de la organización; las personales solo pueden agregar exigencias.';
const RULES_OVER_BUDGET = '⚠ Las reglas vigentes no caben en el presupuesto de la sesión: llegan completas, pero sin fichas del proyecto.';

export const cachePath = (home: string, env: Env, tenant: string | null, corpus: string): string => join(configDir(home), 'cache', env, tenant ?? NO_TENANT, `${corpus}.json`);
const loginCommand = (env: Env): string => (env === 'prod' ? 'tarvik login' : `tarvik login --env ${env}`);
const label = (s: Source): string => (s.tenant === null ? s.corpus : `${s.tenant}/${s.corpus}`);

/** The repo file for `tarvik project where` and `tarvik status`: an invalid one counts as none there (the session start reports it). */
export async function findRepoConfig(cwd: string): Promise<RepoConfig | null> {
  const config = await findConfig(cwd);
  return config === INVALID ? null : config;
}

/** `.claude/tarvik.json` from the working folder up to the repository root. */
async function findConfig(cwd: string): Promise<RepoConfig | typeof INVALID | null> {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const raw = await readFile(join(dir, '.claude', 'tarvik.json'), 'utf8').catch(() => null);
    if (raw !== null) return parseConfig(raw);
    const isRepoRoot = await access(join(dir, '.git')).then(() => true, () => false);
    if (isRepoRoot || dirname(dir) === dir) return null;
  }
}

function parseConfig(raw: string): RepoConfig | typeof INVALID | null {
  try {
    const value: unknown = JSON.parse(raw);
    const field = (key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined);
    const corpus = field('corpus');
    const tenant = field('tenant');
    const env = field('env');
    if (typeof corpus !== 'string') return null;
    if (!SLUG.test(corpus) || (tenant !== undefined && (typeof tenant !== 'string' || !SLUG.test(tenant)))) return INVALID;
    return { corpus, tenant: typeof tenant === 'string' ? tenant : null, env: env === 'qa' || env === 'prod' ? env : null };
  } catch {
    return null; // a broken config means no Tarvik context, never a broken session start
  }
}

type Fetched = { kind: 'package'; pkg: SealedPackage } | { kind: 'offline' } | { kind: 'unauthenticated' } | { kind: 'tenant_required'; tenants: string[] }
  /** Tarvik answered with a refusal a new login alone does not fix, or an error (RES-078): what to say about it. */
  | { kind: 'refused'; message: string };
const PACKAGE_LISTS = ['scope', 'normative', 'negative', 'support', 'provisional', 'untrusted', 'omitted'] as const;

/** Only what the renderer reads is checked: the hash and the lists it maps over. */
function isSealedPackage(value: unknown): value is SealedPackage {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>; // narrowed to an object just above
  return typeof record['hash'] === 'string' && PACKAGE_LISTS.every((key) => Array.isArray(record[key]));
}

async function fetchSessionPackage(io: Pick<HookIo, 'homeDir' | 'now'>, env: Env, source: Source, timed: HookIo['fetch']): Promise<Fetched> {
  const tokenIo = { fetch: timed, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c: Parameters<typeof saveCredentials>[2]) => saveCredentials(io.homeDir, env, c) };
  try {
    const token = await freshAccessToken(env, tokenIo);
    if (!token.ok) return { kind: 'unauthenticated' };
    const res = await timed(`${BASE_URLS[env].api}/v1/context`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token.token}`, ...(source.tenant === null ? {} : { 'tarvik-tenant': source.tenant }) },
      body: JSON.stringify({ mode: 'session', corpus: [source.corpus] }),
    });
    if (!res.ok) return refusal(env, source, res);
    const body: unknown = await res.json();
    return isSealedPackage(body) ? { kind: 'package', pkg: body } : { kind: 'offline' }; // anything else is no answer: the copy goes on
  } catch {
    return { kind: 'offline' }; // network failure or timeout: the copy keeps the session going
  }
}

/**
 * Tarvik answered, but not with the package: decided by the server's `reason` (RES-078). «Name the tenant» (final review #2),
 * «log in again» for refused credentials, else one Spanish line: the reason's, or the status and the detail. Never «sin conexión»:
 * that is only for no answer at all.
 */
async function refusal(env: Env, source: Source, res: Response): Promise<Fetched> {
  const rejection = parseRejection(res.status, await res.json().catch(() => null));
  if (rejection.reason === 'tenant_required') return { kind: 'tenant_required', tenants: rejection.tenants };
  if (isSessionRefusal(rejection)) return { kind: 'unauthenticated' };
  return { kind: 'refused', message: describeRejection(env, rejection, source.tenant, 'Tarvik respondió') };
}

async function readCache(home: string, env: Env, source: Source): Promise<SealedPackage | null> {
  const raw = await readFile(cachePath(home, env, source.tenant, source.corpus), 'utf8').catch(() => null);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isSealedPackage(parsed) ? parsed : null;
  } catch {
    return null; // a damaged copy is no copy
  }
}

/** Write-then-rename, so two sessions starting together never leave half a file; a failure only loses the copy. */
export async function writeCache(home: string, env: Env, source: Source, pkg: SealedPackage): Promise<void> {
  const path = cachePath(home, env, source.tenant, source.corpus);
  const temporary = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(temporary, JSON.stringify(pkg), { mode: 0o600 });
    await rename(temporary, path);
  } catch {
    // the session still gets the fresh package; only the offline copy is missing this time
  }
}

/** One source's block: a fresh copy first, then Tarvik, then any copy, then one line that says what is missing. */
async function blockFor(io: HookIo, env: Env, source: Source, timed: HookIo['fetch'], stale: Source[]): Promise<{ text: string; pkg: SealedPackage | null }> {
  const cached = await readCache(io.homeDir, env, source);
  if (cached !== null && io.now().getTime() - new Date(cached.created_at).getTime() < FRESH_MS) {
    stale.push(source);
    return { text: renderPackage(cached), pkg: cached };
  }
  const fetched = await fetchSessionPackage(io, env, source, timed);
  if (fetched.kind === 'package') {
    await writeCache(io.homeDir, env, source, fetched.pkg);
    return { text: renderPackage(fetched.pkg), pkg: fetched.pkg };
  }
  if (fetched.kind === 'tenant_required') {
    return { text: `Tarvik: ${label(source)} no dice de qué tenant es; nombra el tenant en .claude/tarvik.json o en el mapa: ${fetched.tenants.join(', ')}.`, pkg: cached };
  }
  if (fetched.kind === 'refused') {
    // No closing period after the time: the formatted time already ends in one («p. m.»).
    const sentence = fetched.message.endsWith('.') ? fetched.message : `${fetched.message}.`;
    if (cached === null) return { text: `Tarvik (${label(source)}): ${sentence}`, pkg: null };
    return { text: renderPackage(cached, `${sentence} Uso la copia del ${formatMoment(cached.created_at)}`), pkg: cached };
  }
  const hasSession = (await readCredentials(io.homeDir, env)) !== null;
  if (cached === null) {
    const text = fetched.kind === 'unauthenticated' || !hasSession
      ? `Tarvik: no hay sesión ni copia local del corpus ${label(source)}. Corre \`${loginCommand(env)}\`.`
      : `Tarvik: sin conexión y sin copia local del corpus ${label(source)}.`;
    return { text, pkg: null };
  }
  // No closing period: the formatted time already ends in one («p. m.»).
  const note = fetched.kind === 'unauthenticated'
    ? `Sesión vencida: corre \`${loginCommand(env)}\`. Uso la copia del ${formatMoment(cached.created_at)}`
    : `Sin conexión con Tarvik: copia del ${formatMoment(cached.created_at)}`;
  return { text: renderPackage(cached, note), pkg: cached };
}

const output = (context: string) => ({ stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } }), exitCode: 0 as const });

/**
 * RES-091: gives the folder's entry its repository in the account first and only then here (final review I3): a fill the
 * account did not take stays undone locally and is tried again at the next start. Only from a computer that synced before
 * (with an ETag), so it never replaces the account's map with If-Match *.
 */
async function fillRemote(io: HookIo, timed: HookIo['fetch'], map: ProjectMap, gitRepo: { root: string; remote: string | null }): Promise<void> {
  const filled = withRemoteFilled(map, io.cwd, io.homeDir, gitRepo);
  if (filled === null || !(await hasSyncedMap(io.homeDir, filled.env))) return;
  if ((await pushProjectMap({ ...io, fetch: timed }, filled.env, filled)) === 'saved') await saveProjectMap(io.homeDir, filled);
}

/** Claude Code `SessionStart` hook (V0b §6.3, V1a §7.1): one sealed package per source, the organization first; never blocks the start. */
export async function runSessionStartHook(io: HookIo): Promise<{ stdout: string; exitCode: 0 }> {
  const repo = await findConfig(io.cwd);
  if (repo === INVALID) return output('Tarvik: el corpus de .claude/tarvik.json no es válido.');
  // One deadline for the whole start, every refresh and request included: a slow Tarvik never holds the session longer.
  const deadline = AbortSignal.timeout(io.timeoutMs);
  const timed: HookIo['fetch'] = (url, init) => io.fetch(url, { ...init, signal: deadline });
  // RES-069: a computer without the map (a new one) brings it from the person's account, within the same deadline.
  let map = await readProjectMap(io.homeDir);
  if (map === null && (await readCredentials(io.homeDir, 'prod')) !== null && (await shouldPullMissingMap(io.homeDir, 'prod', io.now()))
    && (await pullProjectMap({ ...io, fetch: timed }, 'prod')) === 'pulled') {
    map = await readProjectMap(io.homeDir);
  }
  // RES-091: the folder's repository finds the project when this computer has it at another path, and fills the entry once.
  const gitRepo = await findGitRepo(io.cwd);
  const resolved = resolveSources(map, repo, io.cwd, io.homeDir, gitRepo?.remote ?? null);
  const fill = map === null || gitRepo === null ? Promise.resolve() : fillRemote(io, timed, map, gitRepo).catch(() => undefined); // never blocks the start
  if (resolved.sources.length === 0) { await fill; return { stdout: '', exitCode: 0 }; }
  const stale: Source[] = [];
  const [blocks] = await Promise.all([Promise.all(resolved.sources.map((s) => blockFor(io, resolved.env, s, timed, stale))), fill]);
  if (stale.length > 0) io.refreshLater?.(resolved.env, stale);
  const tenants = new Set(resolved.sources.map((s) => s.tenant));
  const warnings = blocks.some((b) => b.pkg?.degraded.includes('rules_over_budget') === true) ? [RULES_OVER_BUDGET] : [];
  const header = [
    ...(tenants.size > 1 ? [`> ${PRECEDENCE}`] : []),
    ...warnings,
    ...(resolved.mapped ? [] : ['> Carpeta sin proyecto en Tarvik: corre `tarvik project add` para asociarla.']),
  ];
  return output([...header, ...blocks.map((b) => b.text)].join('\n\n'));
}

/** `tarvik hook refresh`: what the start served from a fresh copy is fetched again for next time, with the full timeout. */
export async function refreshCaches(io: Pick<HookIo, 'homeDir' | 'fetch' | 'now' | 'timeoutMs'>, env: Env, sources: Source[]): Promise<void> {
  const deadline = AbortSignal.timeout(io.timeoutMs);
  const timed: HookIo['fetch'] = (url, init) => io.fetch(url, { ...init, signal: deadline });
  await Promise.all(sources.map(async (source) => {
    const fetched = await fetchSessionPackage(io, env, source, timed);
    if (fetched.kind === 'package') await writeCache(io.homeDir, env, source, fetched.pkg);
  }));
}
