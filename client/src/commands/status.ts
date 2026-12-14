import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from '../credentials.js';
import { findRepoConfig } from '../hook.js';
import { readProjectMap, resolveSources } from '../projects.js';
import { apiFetch, loginHint, type CommandArgs, type CommandIo } from './io.js';

type Health = {
  proposals_awaiting: number; provisionals_expiring: number; provisionals_expired: number; open_contradictions: number;
  unresolved_links: unknown[]; stale_cards: unknown[];
  /** Tarvik V2 1.5: the organization's AI spend this month and whether the service's limit paused Preguntar and ingestion. */
  tenant_spend_usd?: number; spend_paused?: boolean;
  /** Before Tarvik V2 1.5 (the environment's spend and ceiling); read only when the new fields are missing. */
  vertex_spend_usd?: number;
};

/** `tarvik status [--json]`: the health of every source of this folder (spec V1a §6.6), and the totals the status line shows. */
export async function statusCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const resolved = resolveSources(await readProjectMap(io.homeDir), await findRepoConfig(io.cwd), io.cwd, io.homeDir);
  const reports: { source: string; health: Health }[] = [];
  for (const source of resolved.sources) {
    const res = await apiFetch(io, args.env, source.tenant, `/v1/health-report?corpus=${encodeURIComponent(source.corpus)}`);
    if (typeof res === 'string') {
      io.print(loginHint(args.env, res));
      return 1;
    }
    if (res.ok) reports.push({ source: `${source.tenant ?? '?'}/${source.corpus}`, health: (await res.json()) as Health }); // shape of /v1/health-report
  }
  if (args.switches.includes('json')) io.print(JSON.stringify(reports));
  else for (const { source, health: h } of reports) io.print(describe(source, h));
  const totals = {
    proposals_awaiting: reports.reduce((n, r) => n + r.health.proposals_awaiting, 0),
    provisionals_expiring: reports.reduce((n, r) => n + r.health.provisionals_expiring, 0),
  };
  const dir = join(configDir(io.homeDir), 'cache', args.env);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, 'health.json'), JSON.stringify(totals), { mode: 0o600 });
  return 0;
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
