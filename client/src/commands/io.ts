import type { ErrorCode } from '@tarvik/contract';
import { readCredentials, saveCredentials, type Env } from '../credentials.js';
import { BASE_URLS, freshAccessToken, type TokenError } from '../login.js';

export type CommandIo = { homeDir: string; cwd: string; now: () => Date; print: (line: string) => void; fetch: (url: string, init?: RequestInit) => Promise<Response> };
export type CommandArgs = { env: Env; positional: string[]; flags: Record<string, string>; switches: string[] };

/** An authenticated call to the API as the person, in one tenant (Tarvik-Tenant); the reason when there is no usable session. */
export async function apiFetch(io: CommandIo, env: Env, tenant: string | null, path: string, init: RequestInit = {}): Promise<Response | TokenError> {
  const token = await freshAccessToken(env, { fetch: io.fetch, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) });
  if (!token.ok) return token.error;
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token.token}`);
  if (tenant !== null) headers.set('tarvik-tenant', tenant);
  return io.fetch(`${BASE_URLS[env].api}${path}`, { ...init, headers });
}

const loginCommand = (env: Env): string => `\`tarvik login${env === 'prod' ? '' : ` --env ${env}`}\``;

/** What to do when there is no usable session: no credentials, an authorization the server refused (V2 2.1), or no answer. */
export function loginHint(env: Env, reason: TokenError = 'not_logged_in'): string {
  if (reason === 'session_expired') return `La autorización de Tarvik venció: corre ${loginCommand(env)} para volver a autorizar.`;
  if (reason === 'unavailable') return 'Tarvik no respondió al renovar la sesión: intenta de nuevo en un momento.';
  return `No hay sesión de Tarvik: corre ${loginCommand(env)}.`;
}

const UNAUTHENTICATED: ErrorCode = 'unauthenticated';
/** The API's detail when the organization closed the person's sessions (Tarvik V2 2.1); the contract has no constant for it. */
const SESSIONS_CLOSED = 'Sessions closed by the organization';
/** The API's detail when the person belongs to several tenants and the call named none. */
const TENANT_REQUIRED = 'Tarvik-Tenant header required';
/** The access token itself was refused (signature, expiry, revoked): the same remedy as an expired authorization. */
const BAD_TOKEN = new Set(['Missing or invalid API key', 'A Tarvik login is required']);

type Problem = { code: string | null; detail: string | null; tenants: string[] };

async function readProblem(res: Response): Promise<Problem> {
  const none: Problem = { code: null, detail: null, tenants: [] };
  try {
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return none;
    const field = (name: string): unknown => Reflect.get(body, name);
    const code = field('code') ?? field('error'); // problem+json on /v1, { error, detail } on /mcp
    const detail = field('detail');
    const tenants = field('tenants');
    return {
      code: typeof code === 'string' ? code : null,
      detail: typeof detail === 'string' && detail.length > 0 ? detail : null,
      tenants: Array.isArray(tenants) ? tenants.filter((t): t is string => typeof t === 'string') : [],
    };
  } catch {
    return none; // not JSON: only the status is known
  }
}

/**
 * What to print when the API refused a call: the server's reason in Spanish when it gave one (V2 2.1), else `<failed>: <status>`
 * with the server's detail appended. `tenant`: the one the call named, to say which organization closed the sessions.
 */
export async function refusalMessage(env: Env, tenant: string | null, res: Response, failed: string): Promise<string> {
  const { code, detail, tenants } = await readProblem(res);
  if (res.status === 401 && code === UNAUTHENTICATED && detail !== null) {
    if (detail.startsWith(SESSIONS_CLOSED)) {
      const named = /\(tenant ([^)\s]+)\)/.exec(detail)?.[1] ?? tenant;
      return `Tu organización ${named === null ? '' : `${named} `}cerró tus sesiones: corre ${loginCommand(env)} para volver a autorizar.`;
    }
    if (detail === TENANT_REQUIRED) return `Perteneces a varias organizaciones: indica cuál con --tenant${tenants.length === 0 ? '' : ` (${tenants.join(', ')})`}.`;
    if (BAD_TOKEN.has(detail)) return loginHint(env, 'session_expired');
  }
  return `${failed}: ${res.status}${detail === null ? '' : ` · ${detail}`}`;
}

/** A refusal that only a new login (or naming the tenant) fixes: no other call of the same command can succeed. */
export const isAccessRefusal = (res: Response): boolean => res.status === 401;
