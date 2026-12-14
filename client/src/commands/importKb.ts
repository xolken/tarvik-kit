import { readFile } from 'node:fs/promises';
import type { ImportNote } from '../kb/mapping.js';
import { mapVault, type ImportMap } from '../kb/mapping.js';
import { readVault } from '../kb/vault.js';
import { apiFetch, loginHint, refusalMessage, type CommandArgs, type CommandIo } from './io.js';

type Batch = { import_id: string; imported: string[]; skipped: { path: string; reason: string }[]; unresolved_supersedes?: { path: string; target: string }[] };
const DEFAULT_BATCH = 50;
const toWire = ({ validFrom, ...n }: ImportNote) => ({ ...n, valid_from: validFrom });

/** `tarvik import <dir> --tenant t --map map.json --authority text [--dry-run|--verify]` (spec V1a §6.7). */
export async function importCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const [dir] = args.positional;
  const { tenant, map: mapPath, authority } = args.flags;
  if (dir === undefined || tenant === undefined || mapPath === undefined || authority === undefined) {
    io.print('Uso: tarvik import <carpeta> --tenant <t> --map <map.json> --authority <texto> [--dry-run|--verify]');
    return 2;
  }
  const map = JSON.parse(await readFile(mapPath, 'utf8')) as ImportMap; // the operator's own file; a wrong shape fails loudly below
  const notes = mapVault(await readVault(dir), map);
  const dryRun = args.switches.includes('dry-run') || args.switches.includes('verify');
  const size = Number(args.flags['batch'] ?? DEFAULT_BATCH);
  const batches: Batch[] = [];
  let importId: string | undefined;
  for (let i = 0; i < notes.length; i += size) {
    const body = { ...(importId === undefined ? {} : { import_id: importId }), authority, notes: notes.slice(i, i + size).map(toWire) };
    const res = await apiFetch(io, args.env, tenant, `/v1/imports${dryRun ? '?dry_run=true' : ''}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
    if (!res.ok) { io.print(await refusalMessage(args.env, tenant, res, `La importación falló en el lote ${i / size + 1}`)); return 1; }
    const batch = (await res.json()) as Batch; // shape of POST /v1/imports
    if (!dryRun) importId ??= batch.import_id;
    batches.push(batch);
  }
  const imported = batches.flatMap((b) => b.imported);
  const skipped = batches.flatMap((b) => b.skipped);
  if (args.switches.includes('verify')) return verifyReport(io, imported, skipped);
  io.print(`${dryRun ? 'Se importarían' : 'Importadas'}: ${imported.length} · omitidas: ${skipped.length} (de ${notes.length} notas)`);
  for (const s of skipped.filter((x) => x.reason !== 'already_imported')) io.print(`  ${s.path} · ${s.reason}`);
  for (const u of batches.flatMap((b) => b.unresolved_supersedes ?? [])) io.print(`  ${u.path} reemplaza a [[${u.target}]], que no existe`);
  if (dryRun || importId === undefined) return 0;
  return sendLinks(io, args, tenant, importId, notes, skipped);
}

function verifyReport(io: CommandIo, pending: string[], skipped: { path: string; reason: string }[]): number {
  const excluded = skipped.filter((s) => s.reason !== 'already_imported');
  for (const path of pending) io.print(`  distinta en Tarvik: ${path}`);
  for (const s of excluded) io.print(`  excluida: ${s.path} · ${s.reason}`);
  io.print(pending.length === 0 ? `Verificado: todo coincide (${excluded.length} excluidas).` : `${pending.length} notas no coinciden con Tarvik.`);
  return pending.length === 0 ? 0 : 1;
}

async function sendLinks(io: CommandIo, args: CommandArgs, tenant: string, importId: string, notes: ImportNote[], skipped: { path: string; reason: string }[]): Promise<number> {
  const links = notes.flatMap((n) => n.links.map((target) => ({ from: n.path, target })));
  const res = await apiFetch(io, args.env, tenant, `/v1/imports/${importId}/links`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ links }) });
  if (typeof res === 'string') { io.print(loginHint(args.env, res)); return 1; }
  if (!res.ok) {
    io.print(await refusalMessage(args.env, tenant, res, 'No se pudieron enviar los enlaces'));
    io.print('Repite la importación: lo ya importado se omite.');
    return 1;
  }
  const report = (await res.json()) as { linked: number; unresolved_links: { from: string; target: string }[] }; // shape of the links endpoint
  io.print(`Enlaces: ${report.linked} · sin resolver: ${report.unresolved_links.length}`);
  for (const l of report.unresolved_links) io.print(`  ${l.from} → [[${l.target}]]`);
  return skipped.some((s) => s.reason === 'failed') ? 1 : 0;
}
