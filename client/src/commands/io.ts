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

const loginCommand = (env: Env): string => `\`tarvik login${env === 'prod' ? '' : ` --env ${env}`}\``;

/** What to do when there is no usable session: no credentials, an authorization the server refused (V2 2.1), or no answer. */
export function loginHint(env: Env, reason: TokenError = 'not_logged_in'): string {
  if (reason === 'session_expired') return `La autorización de Tarvik venció: corre ${loginCommand(env)} para volver a autorizar.`;
  if (reason === 'unavailable') return 'Tarvik no respondió al renovar la sesión: intenta de nuevo en un momento.';
  return `No hay sesión de Tarvik: corre ${loginCommand(env)}.`;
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

const isKnownReason = (reason: string | null): reason is RejectionReason => reason !== null && Object.hasOwn(REASON_TEXT, reason);

/** One Spanish line per reason; a Record so a reason added to the contract fails the typecheck until it has its message. */
const REASON_TEXT: Record<RejectionReason, (env: Env, r: Rejection, named: string | null) => string> = {
  invalid_credentials: (env) => loginHint(env, 'session_expired'),
  login_required: (env) => loginHint(env, 'not_logged_in'),
  api_key_not_allowed: (env) => `Esta acción es solo para personas y Tarvik recibió una llave de API: corre ${loginCommand(env)} para usar tu sesión.`,
  no_tenant: (env) => `Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a ${BASE_URLS[env].web}.`,
  not_a_member: (_env, r, named) => {
    const tenant = r.tenant ?? named;
    const own = r.tenants.length === 0 ? '' : ` Tus organizaciones: ${r.tenants.join(', ')}.`;
    return `No eres miembro de ${tenant === null ? 'esa organización' : `la organización ${tenant}`}: revisa el tenant o pide una invitación a esa organización.${own}`;
  },
  tenant_required: (_env, r) => `Perteneces a varias organizaciones: indica cuál con --tenant${r.tenants.length === 0 ? '' : ` (${r.tenants.join(', ')})`}.`,
  sessions_closed: (env, r, named) => {
    const tenant = r.tenant ?? named;
    return `Tu organización ${tenant === null ? '' : `${tenant} `}cerró tus sesiones: corre ${loginCommand(env)} para volver a autorizar.`;
  },
  // Contract 1.6.0 (Tarvik V2 2.3): the organization's MFA rule and its shorter cap on agent authorizations.
  mfa_required: (env, r, named) => {
    const tenant = r.tenant ?? named;
    return `Tu organización ${tenant === null ? '' : `${tenant} `}exige verificación en dos pasos: entra a la app, actívala o verifica y corre ${loginCommand(env)} para volver a autorizar.`;
  },
  authorization_expired: (env, r, named) => {
    const tenant = r.tenant ?? named;
    return `La autorización de este equipo venció en tu organización ${tenant === null ? '' : `${tenant} `}(su límite es más corto que el de Tarvik): corre ${loginCommand(env)} para volver a autorizar.`;
  },
};

/** The Spanish line for a refusal whose reason the kit knows; null for none or a newer one (a generic refusal). */
export function rejectionText(env: Env, rejection: Rejection, named: string | null): string | null {
  return isKnownReason(rejection.reason) ? REASON_TEXT[rejection.reason](env, rejection, named) : null;
}

/** What to print for a refusal: its reason in Spanish, else `<failed>: <status>` with the server's detail appended. */
export function describeRejection(env: Env, rejection: Rejection, named: string | null, failed: string): string {
  return rejectionText(env, rejection, named) ?? `${failed}: ${rejection.status}${rejection.detail === null ? '' : ` · ${rejection.detail}`}`;
}

/** `tenant`: the one the call named, for the organization the message names when the server names none. */
export async function refusalMessage(env: Env, tenant: string | null, res: Response, failed: string): Promise<string> {
  return describeRejection(env, await readRejection(res), tenant, failed);
}

/** The credentials themselves were refused: every call of the command fails alike and only `tarvik login` fixes it. */
export const isSessionRefusal = (r: Rejection): boolean => r.reason === 'invalid_credentials' || r.reason === 'login_required';
