import { t } from '../i18n/index.js';
import type { RejectionReason } from '@tarvik/contract';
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

export const loginCommand = (env: Env): string => `tarvik login${env === 'prod' ? '' : ` --env ${env}`}`;

/** What to do when there is no usable session: no credentials, an authorization the server refused (V2 2.1), or no answer. */
export function loginHint(env: Env, reason: TokenError = 'not_logged_in'): string {
  const w = t().login;
  return reason === 'session_expired' ? w.expired(loginCommand(env)) : reason === 'unavailable' ? w.unavailable : w.none(loginCommand(env));
}

/**
 * Why the API refused a call (contract 1.4.0, RES-078). `reason`: one of the contract's REJECTION_REASONS, a newer one the kit does
 * not know yet (a generic refusal), or null when the server sent none. `tenant`/`tenants`: what the server named with it.
 */
export type Rejection = { status: number; code: string | null; detail: string | null; reason: string | null; tenant: string | null; tenants: string[] };

/**
 * The refusal in a body already read: problem+json on /v1 (`code`), `{ error, detail, reason }` on /mcp. Only `reason` decides
 * (RES-078): without one, it is a generic refusal and the English `detail` is only shown, never read.
 */
export function parseRejection(status: number, body: unknown): Rejection {
  const field = (name: string): unknown => (typeof body === 'object' && body !== null ? Reflect.get(body, name) : undefined);
  const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
  const tenants = field('tenants');
  return {
    status, code: text(field('code')) ?? text(field('error')), detail: text(field('detail')), reason: text(field('reason')), tenant: text(field('tenant')),
    tenants: Array.isArray(tenants) ? tenants.filter((t): t is string => typeof t === 'string') : [],
  };
}

export async function readRejection(res: Response): Promise<Rejection> {
  const body: unknown = await res.json().catch(() => null); // not JSON: only the status is known
  return parseRejection(res.status, body);
}

const isKnownReason = (reason: string | null): reason is RejectionReason => reason !== null && Object.hasOwn(t().reasons, reason);

/** The line for a refusal whose reason the kit knows, in the language of the person; null for none or a newer one (a generic refusal). */
export function rejectionText(env: Env, rejection: Rejection, named: string | null): string | null {
  if (!isKnownReason(rejection.reason)) return null;
  return t().reasons[rejection.reason]({ login: loginCommand(env), web: BASE_URLS[env].web, tenant: rejection.tenant ?? named, tenants: rejection.tenants });
}

/** What to print for a refusal: its reason's line, else `<failed>: <status>` with the server's detail appended. */
export function describeRejection(env: Env, rejection: Rejection, named: string | null, failed: string): string {
  return rejectionText(env, rejection, named) ?? `${failed}: ${rejection.status}${rejection.detail === null ? '' : ` · ${rejection.detail}`}`;
}

/** `tenant`: the one the call named, for the organization the message names when the server names none. */
export async function refusalMessage(env: Env, tenant: string | null, res: Response, failed: string): Promise<string> {
  return describeRejection(env, await readRejection(res), tenant, failed);
}

/** The credentials themselves were refused: every call of the command fails alike and only `tarvik login` fixes it. */
export const isSessionRefusal = (r: Rejection): boolean => r.reason === 'invalid_credentials' || r.reason === 'login_required';
