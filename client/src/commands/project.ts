import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { defaultCapture, projectMapPath, readProjectMap, resolveSources, type ProjectMap, type Source } from '../projects.js';
import { findRepoConfig } from '../hook.js';
import { pullProjectMap, pushNotice, pushProjectMap } from '../projectSync.js';
import { loginHint, type CommandArgs, type CommandIo } from './io.js';

const tilde = (path: string, home: string): string => (path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);
const describe = (sources: Source[]): string => sources.map((s) => `${s.tenant ?? '?'}/${s.corpus}`).join(' + ');

async function save(home: string, map: ProjectMap): Promise<void> {
  const path = projectMapPath(home);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
}

/** RES-069: every local change also goes to the person's account, so another computer gets the map back. */
async function saveAndPush(io: CommandIo, env: CommandArgs['env'], map: ProjectMap): Promise<void> {
  await save(io.homeDir, map);
  const notice = pushNotice(await pushProjectMap(io, env, map));
  if (notice !== null) io.print(notice);
}

/** `tarvik project sync`: the account's map replaces this computer's; with none in the account, this one is uploaded. */
async function sync(io: CommandIo, env: CommandArgs['env']): Promise<number> {
  const pulled = await pullProjectMap(io, env);
  if (pulled === 'pulled') { io.print('Mapa de proyectos traído de tu cuenta.'); return 0; }
  if (pulled === 'no_session' || pulled === 'session_expired') { io.print(loginHint(env, pulled === 'no_session' ? 'not_logged_in' : pulled)); return 1; }
  if (pulled === 'offline') { io.print('No se pudo leer el mapa de tu cuenta: revisa la conexión.'); return 1; } // no answer at all
  if (typeof pulled === 'object') { io.print(pulled.refused); return 1; }
  const local = await readProjectMap(io.homeDir);
  if (local === null) { io.print('No hay mapa de proyectos ni en tu cuenta ni en este equipo.'); return 0; }
  const pushed = await pushProjectMap(io, env, local);
  if (pushed === 'no_session' || pushed === 'session_expired') { io.print(loginHint(env, pushed === 'no_session' ? 'not_logged_in' : pushed)); return 1; }
  io.print(pushed === 'saved' ? 'Mapa de este equipo subido a tu cuenta.' : (pushNotice(pushed) ?? 'No se pudo subir el mapa.'));
  return pushed === 'saved' ? 0 : 1;
}

/** `tarvik project add|list|remove|where|sync` (spec V1a §7.3, RES-069). */
export async function projectCommand(io: CommandIo, action: 'add' | 'list' | 'remove' | 'where' | 'sync', args: CommandArgs): Promise<number> {
  if (action === 'sync') return sync(io, args.env);
  // No map yet: start with no default (a folder outside every prefix injects nothing) instead of guessing a tenant.
  const stored = (await readProjectMap(io.homeDir)) ?? { env: args.env, default: [], paths: [] };
  const fallback = parseSource(args.flags['default']);
  const map = fallback === null ? stored : { ...stored, default: [fallback] };
  const prefix = tilde(args.flags['path'] ?? io.cwd, io.homeDir);
  if (action === 'where') {
    // What tarvik-capture and tarvik-recall read: the sources of this folder and where its captures go by default.
    const resolved = resolveSources(map, await findRepoConfig(io.cwd), io.cwd, io.homeDir);
    io.print(JSON.stringify({ env: resolved.env, mapped: resolved.mapped, sources: resolved.sources, capture: resolved.capture, personal: map.default[0] ?? null }));
    return 0;
  }
  if (action === 'list') {
    io.print(`por defecto → ${describe(map.default)}`);
    for (const p of map.paths) {
      const capture = p.capture ?? defaultCapture(p.sources, map.default[0]?.tenant);
      io.print(`${p.prefix} → ${describe(p.sources)}${capture === null ? '' : ` · captura → ${describe([capture])}`}`);
    }
    return 0;
  }
  const others = map.paths.filter((p) => p.prefix !== prefix);
  if (action === 'remove') { await saveAndPush(io, args.env, { ...map, paths: others }); return 0; }
  const { tenant, corpus } = args.flags;
  if (tenant === undefined || corpus === undefined) { io.print('Uso: tarvik project add --tenant <t> --corpus <c> [--path <carpeta>] [--capture <tenant>/<corpus>]'); return 2; }
  const capture = parseSource(args.flags['capture']) ?? undefined;
  const existing = map.paths.find((p) => p.prefix === prefix)?.sources ?? [];
  const previous = map.paths.find((p) => p.prefix === prefix)?.capture;
  const keptCapture = capture ?? previous;
  await saveAndPush(io, args.env, { ...map, paths: [...others, { prefix, sources: [{ tenant, corpus }, ...existing.filter((s) => !(s.tenant === tenant && s.corpus === corpus))], ...(keptCapture === undefined ? {} : { capture: keptCapture }) }] });
  return 0;
}

/** `tenant/corpus` from a flag, or null. */
function parseSource(value: string | undefined): Source | null {
  const [tenant, corpus] = (value ?? '').split('/');
  return tenant !== undefined && tenant !== '' && corpus !== undefined && corpus !== '' ? { tenant, corpus } : null;
}
