import { readCredentials } from '../credentials.js';
import { BASE_URLS } from '../login.js';
import { readProjectMap } from '../projects.js';
import type { CommandArgs, CommandIo } from './io.js';

/** `tarvik doctor`: what the kit needs to work, one line each; exit 1 when something is missing (replaces kb-doctor). */
export async function doctorCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const checks: [string, boolean][] = [];
  checks.push([`sesión de ${args.env}`, (await readCredentials(io.homeDir, args.env)) !== null]);
  checks.push(['mapa de proyectos (~/.config/tarvik/projects.json)', (await readProjectMap(io.homeDir)) !== null]);
  const mcp = await io.fetch(`${BASE_URLS[args.env].api}/mcp`, { method: 'GET', signal: AbortSignal.timeout(10_000) }).then((r) => r.status, () => 0);
  checks.push([`MCP alcanzable (${BASE_URLS[args.env].api}/mcp)`, mcp === 401 || mcp === 405]);
  for (const [name, ok] of checks) io.print(`${ok ? '✓' : '✗'} ${name}`);
  return checks.every(([, ok]) => ok) ? 0 : 1;
}
