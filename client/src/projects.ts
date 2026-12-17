import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { configDir, type Env } from './credentials.js';
import { REMOTE } from './gitRemote.js';

/** Where a folder's knowledge lives: a tenant and a corpus. A repo file written before V1a may not name the tenant. */
export type Source = { tenant: string | null; corpus: string };
/** `capture`: where an agent's captures go by default in that folder (tarvik-capture); without it, the organization source. */
/** `remote` (RES-091): the entry's repository (`github.com/xolken/tarvik`), so another computer finds it at another path. */
export type ProjectMap = { env: Env; default: Source[]; paths: { prefix: string; sources: Source[]; capture?: Source; remote?: string }[] };
export type RepoConfig = { corpus: string; tenant: string | null; env: Env | null };
export type Resolved = { env: Env; sources: Source[]; mapped: boolean; capture: Source | null };

// Same rule as the API's slugs: tenant and corpus become folder and file names of the cache.
export const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const projectMapPath = (home: string): string => join(configDir(home), 'projects.json');

const expand = (prefix: string, home: string): string => (prefix === '~' || prefix.startsWith('~/') ? `${home}${prefix.slice(1)}` : prefix).replace(/\/+$/, '');
const isUnder = (cwd: string, folder: string): boolean => cwd === folder || cwd.startsWith(`${folder}/`);
const sameSource = (a: Source, b: Source): boolean => a.tenant === b.tenant && a.corpus === b.corpus;

/** The entry with the longest prefix that holds the folder. */
export function prefixEntry(map: ProjectMap | null, cwd: string, home: string): ProjectMap['paths'][number] | undefined {
  return (map?.paths ?? [])
    .map((p) => ({ entry: p, folder: expand(p.prefix, home) }))
    .filter((p) => isUnder(cwd, p.folder))
    .sort((a, b) => b.folder.length - a.folder.length)[0]?.entry;
}

/**
 * RES-091: the map with the folder's prefix entry given its repository, or null when there is nothing to fill. Only when the
 * entry's folder IS the repository's root (final review I2): a monorepo's subfolders or a parent folder keep no remote.
 */
export function withRemoteFilled(map: ProjectMap, cwd: string, home: string, repo: { root: string; remote: string | null }): ProjectMap | null {
  const entry = prefixEntry(map, cwd, home);
  if (repo.remote === null || entry === undefined || entry.remote !== undefined || expand(entry.prefix, home) !== repo.root) return null;
  const remote = repo.remote;
  return { ...map, paths: map.paths.map((p) => (p === entry ? { ...p, remote } : p)) };
}

/** Written to a temporary file and renamed, so two session starts never leave a partial map. */
export async function saveProjectMap(home: string, map: ProjectMap): Promise<void> {
  const path = projectMapPath(home);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
  await rename(temp, path);
}

/**
 * RES-037: longest prefix of the map, plus the repo's own file; the organization's packages go before the personal one.
 * RES-091: with no prefix for the folder, the first entry with the folder's repository (`remote`), so a project cloned at
 * another path on another computer keeps its sources. A prefix always wins.
 */
export function resolveSources(map: ProjectMap | null, repo: RepoConfig | null, cwd: string, home: string, remote: string | null = null): Resolved {
  const entry = prefixEntry(map, cwd, home) ?? (remote === null ? undefined : map?.paths.find((p) => p.remote === remote));
  // A V0b repo file names no tenant: take the one the map gives the same corpus, so the header can be sent (final review #2).
  const mapTenant = (corpus: string): string | null => [...(entry?.sources ?? []), ...(map?.paths.flatMap((p) => p.sources) ?? [])].find((s) => s.corpus === corpus && s.tenant !== null)?.tenant ?? null;
  const fromRepo: Source[] = repo === null ? [] : [{ tenant: repo.tenant ?? mapTenant(repo.corpus), corpus: repo.corpus }];
  const mapped = entry !== undefined || repo !== null;
  const chosen = mapped ? [...fromRepo, ...(entry?.sources ?? [])] : (map?.default ?? []);
  const unique = chosen.filter((s, i) => chosen.findIndex((o) => sameSource(o, s)) === i);
  const personal = map?.default[0]?.tenant;
  const ordered = [...unique.filter((s) => s.tenant !== personal), ...unique.filter((s) => s.tenant === personal)];
  const sources = personal === undefined ? unique : ordered;
  return { env: repo?.env ?? map?.env ?? 'prod', sources, mapped, capture: entry?.capture ?? defaultCapture(sources, personal) };
}

const isSource = (value: unknown): value is Source => {
  if (typeof value !== 'object' || value === null) return false;
  const tenant: unknown = Reflect.get(value, 'tenant');
  const corpus: unknown = Reflect.get(value, 'corpus');
  return typeof corpus === 'string' && SLUG.test(corpus) && (tenant === null || (typeof tenant === 'string' && SLUG.test(tenant)));
};

/** `~/.config/tarvik/projects.json`; anything malformed is no map, never a broken session start. */
export async function readProjectMap(home: string): Promise<ProjectMap | null> {
  const raw = await readFile(projectMapPath(home), 'utf8').catch(() => null);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const env: unknown = Reflect.get(value, 'env');
    const fallback: unknown = Reflect.get(value, 'default');
    const paths: unknown = Reflect.get(value, 'paths');
    if ((env !== 'qa' && env !== 'prod') || !Array.isArray(fallback) || !fallback.every(isSource) || !Array.isArray(paths)) return null;
    const field = (p: unknown, key: string): unknown => (typeof p === 'object' && p !== null ? Reflect.get(p, key) : null);
    const entries = paths.map((p: unknown) => ({ prefix: field(p, 'prefix'), sources: field(p, 'sources'), capture: field(p, 'capture') ?? undefined, remote: field(p, 'remote') ?? undefined }));
    if (!entries.every((p) => typeof p.prefix === 'string' && Array.isArray(p.sources) && p.sources.every(isSource) && (p.capture === undefined || isSource(p.capture)))) return null;
    // A remote the account would refuse (hand-edited, say) is dropped, never the map: a bad one would make every push fail.
    return { env, default: fallback, paths: entries.map(({ remote, ...p }) => (typeof remote === 'string' && remote.length <= 300 && REMOTE.test(remote) ? { ...p, remote } : p)) as ProjectMap['paths'] };
  } catch {
    return null;
  }
}

/** The organization's source first (a capture in an org repo is usually the org's), then whatever the folder reads. */
export function defaultCapture(sources: readonly Source[], personal: string | null | undefined): Source | null {
  return sources.find((s) => s.tenant !== null && s.tenant !== personal) ?? sources[0] ?? null;
}
