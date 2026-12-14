import { readCredentials, saveCredentials, type Env } from '../credentials.js';
import { BASE_URLS, freshAccessToken } from '../login.js';
import { readProjectMap } from '../projects.js';
import type { CommandArgs, CommandIo } from './io.js';

const TIMEOUT_MS = 10_000;
const login = (env: Env): string => `\`tarvik login${env === 'prod' ? '' : ` --env ${env}`}\``;

/** A session that works, not a file that exists: the token is obtained (and refreshed) the way every command does (V2 2.1). */
async function sessionProblem(io: CommandIo, env: Env): Promise<string | null> {
  const timed = (url: string, init?: RequestInit): Promise<Response> => io.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const token = await freshAccessToken(env, { fetch: timed, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) })
    .catch(() => ({ ok: false as const, error: 'offline' as const }));
  if (token.ok) return null;
  if (token.error === 'not_logged_in') return `sin sesión: corre ${login(env)}`;
  if (token.error === 'session_expired') return `autorización vencida: corre ${login(env)}`;
  // `unavailable`: the server answered, busy or failing (5xx, 429); only a thrown fetch is no network.
  if (token.error === 'unavailable') return 'Tarvik respondió con un error al renovar: intenta de nuevo en un momento';
  return 'sin red: no se pudo renovar';
}

/** `tarvik doctor`: what the kit needs to work, one line each; exit 1 when something is missing (replaces kb-doctor). */
export async function doctorCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const checks: [string, boolean][] = [];
  const session = await sessionProblem(io, args.env);
  checks.push([`sesión de ${args.env}${session === null ? '' : ` (${session})`}`, session === null]);
  checks.push(['mapa de proyectos (~/.config/tarvik/projects.json)', (await readProjectMap(io.homeDir)) !== null]);
  const mcp = await io.fetch(`${BASE_URLS[args.env].api}/mcp`, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => r.status, () => 0);
  checks.push([`MCP alcanzable (${BASE_URLS[args.env].api}/mcp)`, mcp === 401 || mcp === 405]);
  for (const [name, ok] of checks) io.print(`${ok ? '✓' : '✗'} ${name}`);
  return checks.every(([, ok]) => ok) ? 0 : 1;
}
