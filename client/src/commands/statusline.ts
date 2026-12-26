import { t } from '../i18n/index.js';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from '../credentials.js';
import type { CommandArgs, CommandIo } from './io.js';

async function newestCopy(dir: string): Promise<number | null> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  const stamps = await Promise.all(entries.filter((e) => e.isFile() && e.name.endsWith('.json') && e.name !== 'health.json').map(async (e) => {
    const raw = await readFile(join(e.parentPath, e.name), 'utf8').catch(() => '{}');
    try { return new Date(String((JSON.parse(raw) as { created_at?: string }).created_at)).getTime(); } catch { return Number.NaN; }
  }));
  const valid = stamps.filter((s) => Number.isFinite(s));
  return valid.length === 0 ? null : Math.max(...valid);
}

const age = (ms: number): string => (ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`);

/** `tarvik statusline`: one line for Claude Code's status line, from local files only (it runs on every refresh). */
export async function statuslineCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const cache = join(configDir(io.homeDir), 'cache', args.env);
  const newest = await newestCopy(cache);
  const health = await readFile(join(cache, 'health.json'), 'utf8').then((r) => JSON.parse(r) as { proposals_awaiting?: number; provisionals_expiring?: number }, () => null);
  const parts = [newest === null ? `tvk ○ ${t().line.noCopy}` : `tvk ● ${t().line.copy(age(io.now().getTime() - newest))}`];
  if (health?.proposals_awaiting !== undefined && health.proposals_awaiting > 0) parts.push(`${t().line.queue} ${health.proposals_awaiting}`);
  if (health?.provisionals_expiring !== undefined && health.provisionals_expiring > 0) parts.push(`prov ${health.provisionals_expiring}`);
  io.print(parts.join(' · '));
  return 0;
}
