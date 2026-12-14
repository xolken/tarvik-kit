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
