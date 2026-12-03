import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { defaultCapture, projectMapPath, readProjectMap, resolveSources, type ProjectMap, type Source } from '../projects.js';
import { findRepoConfig } from '../hook.js';
import type { CommandArgs, CommandIo } from './io.js';

const tilde = (path: string, home: string): string => (path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);
const describe = (sources: Source[]): string => sources.map((s) => `${s.tenant ?? '?'}/${s.corpus}`).join(' + ');

async function save(home: string, map: ProjectMap): Promise<void> {
  const path = projectMapPath(home);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
}

/** `tarvik project add|list|remove|where` (spec V1a §7.3). */
export async function projectCommand(io: CommandIo, action: 'add' | 'list' | 'remove' | 'where', args: CommandArgs): Promise<number> {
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
  if (action === 'remove') { await save(io.homeDir, { ...map, paths: others }); return 0; }
  const { tenant, corpus } = args.flags;
  if (tenant === undefined || corpus === undefined) { io.print('Uso: tarvik project add --tenant <t> --corpus <c> [--path <carpeta>] [--capture <tenant>/<corpus>]'); return 2; }
  const capture = parseSource(args.flags['capture']) ?? undefined;
  const existing = map.paths.find((p) => p.prefix === prefix)?.sources ?? [];
  const previous = map.paths.find((p) => p.prefix === prefix)?.capture;
  const keptCapture = capture ?? previous;
  await save(io.homeDir, { ...map, paths: [...others, { prefix, sources: [{ tenant, corpus }, ...existing.filter((s) => !(s.tenant === tenant && s.corpus === corpus))], ...(keptCapture === undefined ? {} : { capture: keptCapture }) }] });
  return 0;
}

/** `tenant/corpus` from a flag, or null. */
function parseSource(value: string | undefined): Source | null {
  const [tenant, corpus] = (value ?? '').split('/');
  return tenant !== undefined && tenant !== '' && corpus !== undefined && corpus !== '' ? { tenant, corpus } : null;
}
