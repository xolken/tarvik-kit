import { t } from './i18n/index.js';
import type { Credentials, Env } from './credentials.js';

export const BASE_URLS: Record<Env, { web: string; api: string }> = {
  // The app moved to app.<domain>; tarvik.co is the public site (RES-048, RES-053). Tokens issued before still work.
  qa: { web: 'https://qa.app.tarvik.co', api: 'https://qa.api.tarvik.co' },
  prod: { web: 'https://app.tarvik.co', api: 'https://api.tarvik.co' },
};
export const CLIENT_ID = 'tarvik-cli';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const SCOPE = 'openid profile email offline_access';
const SLOW_DOWN_STEP_MS = 5000;
const REFRESH_MARGIN_MS = 60_000;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;
const SECOND_MS = 1000;

/** Everything that touches the outside world, injected so the flows run in tests without a network or a home folder. */
export type ClientIo = {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  print: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  save: (credentials: Credentials) => Promise<void>;
  load: () => Promise<Credentials | null>;
  forget: () => Promise<void>;
  /** Right after the session is saved (RES-111). */
  opened?: () => Promise<void>;
};
export type LoginError = 'access_denied' | 'expired_token' | 'server_error';
/** not_logged_in: no credentials. session_expired: the server refused the refresh token (V2 2.1: 30 days idle, 90 since authorizing, or revoked). unavailable: the server did not answer. */
export type TokenError = 'not_logged_in' | 'session_expired' | 'unavailable';
type Result<T, E> = { ok: true } & T | { ok: false; error: E };

type DeviceCode = { device_code: string; user_code: string; verification_uri_complete: string; interval?: number };
type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };

const form = (values: Record<string, string>): RequestInit => ({
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values).toString(),
});
/** RES-091: the approval page shows which client asked for the code and from which system. */
const USER_AGENT = `tarvik-cli (${process.platform})`;

function toCredentials(answer: TokenAnswer, now: Date, previousRefresh?: string): Credentials | null {
  const refresh = answer.refresh_token ?? previousRefresh;
  if (answer.access_token === undefined || refresh === undefined) return null;
  return { accessToken: answer.access_token, refreshToken: refresh, expiresAt: new Date(now.getTime() + (answer.expires_in ?? 0) * 1000).toISOString(), savedAt: now.toISOString() };
}

/** `tarvik login`: OAuth device grant (RFC 8628) against Tarvik's authorization server, for the API as resource (RES-028). */
export async function login(env: Env, io: ClientIo): Promise<Result<object, LoginError>> {
  const urls = BASE_URLS[env];
  const request = form({ client_id: CLIENT_ID, scope: SCOPE, resource: urls.api });
  const codeResponse = await io.fetch(`${urls.web}/api/auth/device/code`, { ...request, headers: { ...(request.headers as Record<string, string>), 'user-agent': USER_AGENT } });
  const started = codeResponse.ok ? ((await codeResponse.json().catch(() => null)) as DeviceCode | null) : null;
  if (started === null || typeof started.device_code !== 'string') return { ok: false, error: 'server_error' };
  io.print(t().login.open(started.verification_uri_complete, started.user_code));
  let interval = (started.interval ?? 5) * SECOND_MS;
  let wait = interval;
  for (;;) {
    await io.sleep(wait);
    wait = interval;
    const res = await io.fetch(`${urls.web}/api/auth/oauth2/token`, form({ grant_type: DEVICE_GRANT, device_code: started.device_code, client_id: CLIENT_ID }));
    // The token endpoint is rate limited per network (20 a minute): a second login or a teammate behind the same NAT is a pause, not a failure.
    if (res.status === TOO_MANY_REQUESTS) {
      const retryAfter = Number(res.headers.get('retry-after'));
      if (retryAfter > 0) wait = retryAfter * SECOND_MS;
      else wait = interval += SLOW_DOWN_STEP_MS;
      continue;
    }
    const answer = (await res.json()) as TokenAnswer;
    if (answer.error === 'authorization_pending') continue;
    if (answer.error === 'slow_down') { wait = interval += SLOW_DOWN_STEP_MS; continue; }
    if (answer.error === 'access_denied' || answer.error === 'expired_token') return { ok: false, error: answer.error };
    const credentials = res.ok ? toCredentials(answer, io.now()) : null;
    if (credentials === null) return { ok: false, error: 'server_error' };
    await io.save(credentials);
    await io.opened?.(); // the language of the account, before anything else is said
    io.print(t().login.done);
    return { ok: true };
  }
}

// One refresh in flight per refresh token: two sources of the same start must not both spend a token that rotates (RES-030).
const inFlight = new Map<string, Promise<Result<{ token: string }, TokenError>>>();

/** The stored access token, refreshed when it expires within a minute; refresh tokens rotate; the authorization lasts 30 days idle and 90 in all (V2 2.1). */
export async function freshAccessToken(env: Env, io: Pick<ClientIo, 'fetch' | 'now' | 'save' | 'load'>): Promise<Result<{ token: string }, TokenError>> {
  const stored = await io.load();
  if (stored === null) return { ok: false, error: 'not_logged_in' };
  if (new Date(stored.expiresAt).getTime() - io.now().getTime() > REFRESH_MARGIN_MS) return { ok: true, token: stored.accessToken };
  const key = `${env}:${stored.refreshToken}`;
  const running = inFlight.get(key);
  if (running !== undefined) return running;
  const refresh = refreshOnce(env, io, stored).finally(() => inFlight.delete(key));
  inFlight.set(key, refresh);
  return refresh;
}

async function refreshOnce(env: Env, io: Pick<ClientIo, 'fetch' | 'now' | 'save' | 'load'>, stored: Credentials): Promise<Result<{ token: string }, TokenError>> {
  const res = await io.fetch(`${BASE_URLS[env].web}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: stored.refreshToken, client_id: CLIENT_ID, resource: BASE_URLS[env].api }));
  const credentials = res.ok ? toCredentials((await res.json()) as TokenAnswer, io.now(), stored.refreshToken) : null;
  if (credentials !== null) {
    await io.save(credentials);
    return { ok: true, token: credentials.accessToken };
  }
  // Another process (a second Claude Code session) may have rotated it first: its stored result is ours too.
  const latest = await io.load();
  const theirs = latest !== null && latest.refreshToken !== stored.refreshToken && new Date(latest.expiresAt).getTime() - io.now().getTime() > REFRESH_MARGIN_MS;
  if (theirs) return { ok: true, token: latest.accessToken };
  // A busy or failing server is not a lost authorization: only an answered refusal (invalid_grant) asks to log in again.
  return { ok: false, error: res.status >= SERVER_ERROR || res.status === TOO_MANY_REQUESTS ? 'unavailable' : 'session_expired' };
}

/** `tarvik logout`: revoke the refresh token if the server answers, and forget the credentials anyway. */
export async function logout(env: Env, io: Pick<ClientIo, 'fetch' | 'load' | 'forget'>): Promise<void> {
  const stored = await io.load();
  if (stored !== null) {
    await io.fetch(`${BASE_URLS[env].web}/api/auth/oauth2/revoke`, form({ token: stored.refreshToken, token_type_hint: 'refresh_token', client_id: CLIENT_ID })).catch(() => undefined);
  }
  await io.forget();
}
