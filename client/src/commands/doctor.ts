import { t } from '../i18n/index.js';
import { readCredentials, saveCredentials, type Env } from '../credentials.js';
import { BASE_URLS, freshAccessToken } from '../login.js';
import { readProjectMap } from '../projects.js';
import { loginCommand, type CommandArgs, type CommandIo } from './io.js';

const TIMEOUT_MS = 10_000;

/** A session that works, not a file that exists: the token is obtained (and refreshed) the way every command does (V2 2.1). */
async function sessionProblem(io: CommandIo, env: Env): Promise<string | null> {
  const timed = (url: string, init?: RequestInit): Promise<Response> => io.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const token = await freshAccessToken(env, { fetch: timed, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) })
    .catch(() => ({ ok: false as const, error: 'offline' as const }));
  if (token.ok) return null;
  if (token.error === 'not_logged_in') return t().doctor.none(loginCommand(env));
  if (token.error === 'session_expired') return t().doctor.expired(loginCommand(env));
  // `unavailable`: the server answered, busy or failing (5xx, 429); only a thrown fetch is no network.
  if (token.error === 'unavailable') return t().doctor.unavailable;
  return t().doctor.offline;
}

/** `tarvik doctor`: what the kit needs to work, one line each; exit 1 when something is missing (replaces kb-doctor). */
export async function doctorCommand(io: CommandIo, args: CommandArgs): Promise<number> {
  const checks: [string, boolean][] = [];
  const session = await sessionProblem(io, args.env);
  checks.push([`${t().doctor.session(args.env)}${session === null ? '' : ` (${session})`}`, session === null]);
  checks.push([`${t().doctor.map} (~/.config/tarvik/projects.json)`, (await readProjectMap(io.homeDir)) !== null]);
  const mcp = await io.fetch(`${BASE_URLS[args.env].api}/mcp`, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => r.status, () => 0);
  checks.push([`${t().doctor.mcp} (${BASE_URLS[args.env].api}/mcp)`, mcp === 401 || mcp === 405]);
  for (const [name, ok] of checks) io.print(`${ok ? '✓' : '✗'} ${name}`);
  return checks.every(([, ok]) => ok) ? 0 : 1;
}
