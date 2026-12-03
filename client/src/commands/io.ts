import { readCredentials, saveCredentials, type Env } from '../credentials.js';
import { BASE_URLS, freshAccessToken } from '../login.js';

export type CommandIo = { homeDir: string; cwd: string; now: () => Date; print: (line: string) => void; fetch: (url: string, init?: RequestInit) => Promise<Response> };
export type CommandArgs = { env: Env; positional: string[]; flags: Record<string, string>; switches: string[] };

/** An authenticated call to the API as the person, in one tenant (Tarvik-Tenant); null when there is no usable session. */
export async function apiFetch(io: CommandIo, env: Env, tenant: string | null, path: string, init: RequestInit = {}): Promise<Response | null> {
  const token = await freshAccessToken(env, { fetch: io.fetch, now: io.now, load: () => readCredentials(io.homeDir, env), save: (c) => saveCredentials(io.homeDir, env, c) });
  if (!token.ok) return null;
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token.token}`);
  if (tenant !== null) headers.set('tarvik-tenant', tenant);
  return io.fetch(`${BASE_URLS[env].api}${path}`, { ...init, headers });
}

export const loginHint = (env: Env): string => `No hay sesión de Tarvik: corre \`tarvik login${env === 'prod' ? '' : ` --env ${env}`}\`.`;
