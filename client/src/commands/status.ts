import { findGitRemote } from '../gitRemote.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from '../credentials.js';
import { findRepoConfig } from '../hook.js';
import { readProjectMap, resolveSources } from '../projects.js';
import { apiFetch, describeRejection, isSessionRefusal, loginHint, readRejection, type CommandArgs, type CommandIo } from './io.js';

type Health = {
  proposals_awaiting: number; provisionals_expiring: number; provisionals_expired: number; open_contradictions: number;
  unresolved_links: unknown[]; stale_cards: unknown[];
  /** Tarvik V2 1.5: the organization's AI spend this month and whether the service's limit paused Preguntar and ingestion. */
  tenant_spend_usd?: number; spend_paused?: boolean;
  /** Before Tarvik V2 1.5 (the environment's spend and ceiling); read only when the new fields are missing. */
  vertex_spend_usd?: number;
};

/**
 * A source whose health could not be read, in `--json` (RES-078): the HTTP status, the server's `code` and `reason` (null when it sent
 * none) and the Spanish line the plain output prints.
 */
export type SourceError = { tenant: string | null; corpus: string; status: number; code: string | null; reason: string | null; message: string };
type Entry = { source: string; health: Health } | { source: string; error: SourceError };

/**
 * `tarvik status [--json]`: the health of every source of this folder (spec V1a §6.6), and the totals the status line shows.
 * `--json` prints one array in source order: `{ source, health }` as always, and `{ source, error }` for a source it could not read.
 */
export async function statusCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const resolved = resolveSources(await readProjectMap(io.homeDir), await findRepoConfig(io.cwd), io.cwd, io.homeDir, await findGitRemote(io.cwd));
  const entries: Entry[] = [];
  for (const source of resolved.sources) {
    const res = await apiFetch(io, args.env, source.tenant, `/v1/health-report?corpus=${encodeURIComponent(source.corpus)}`);
    if (typeof res === 'string') {
      io.print(loginHint(args.env, res));
      return 1;
    }
    const name = `${source.tenant ?? '?'}/${source.corpus}`;
    if (res.ok) { entries.push({ source: name, health: (await res.json()) as Health }); continue; } // shape of /v1/health-report
    const rejection = await readRejection(res);
    const message = describeRejection(args.env, rejection, source.tenant, `No se leyó la salud de ${name}`);
    // Refused credentials fail every source alike: say why once. Anything else (one organization that closed the sessions, a
    // corpus that is gone) belongs to its source: the others are still read, and none is skipped silently.
    if (isSessionRefusal(rejection)) { io.print(message); return 1; }
    entries.push({ source: name, error: { tenant: source.tenant, corpus: source.corpus, status: rejection.status, code: rejection.code, reason: rejection.reason, message } });
  }
  const reports = entries.flatMap((e) => ('health' in e ? [e] : []));
  const failed = entries.flatMap((e) => ('error' in e ? [e.error.message] : []));
  if (args.switches.includes('json')) io.print(JSON.stringify(entries));
  else {
    for (const line of new Set(failed)) io.print(line);
    for (const { source, health: h } of reports) io.print(describe(source, h));
  }
  const totals = {
    proposals_awaiting: reports.reduce((n, r) => n + r.health.proposals_awaiting, 0),
    provisionals_expiring: reports.reduce((n, r) => n + r.health.provisionals_expiring, 0),
  };
  const dir = join(configDir(io.homeDir), 'cache', args.env);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, 'health.json'), JSON.stringify(totals), { mode: 0o600 });
  return failed.length === 0 ? 0 : 1;
}

function describe(source: string, h: Health): string {
  return [
    `${source}: ${h.proposals_awaiting} en la cola`,
    `${h.provisionals_expiring} provisionales por vencer (${h.provisionals_expired} vencidos)`,
    `${h.open_contradictions} contradicciones`,
    `${h.unresolved_links.length} enlaces rotos`,
    `${h.stale_cards.length} fichas viejas`,
    `IA de la organización US$${(h.tenant_spend_usd ?? h.vertex_spend_usd ?? 0).toFixed(2)} este mes`,
    ...(h.spend_paused === true ? ['en pausa por el límite del servicio'] : []),
  ].join(' · ');
}
