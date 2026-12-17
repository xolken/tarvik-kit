import { describe, expect, it } from 'vitest';
import { BASE_URLS, freshAccessToken, login, logout, type ClientIo } from './login.js';
import type { Credentials } from './credentials.js';

const NOW = new Date('2026-12-03T15:00:00.000Z');

/** A scripted authorization server: each token request takes the next answer. */
function io(tokenAnswers: { status: number; body: unknown; headers?: Record<string, string> }[], over: Partial<ClientIo> = {}) {
  const calls: { url: string; body: string }[] = [];
  const printed: string[] = [];
  const sleeps: number[] = [];
  let saved: Credentials | null = null;
  const value: ClientIo = {
    fetch: async (url, init) => {
      const body = String(init?.body ?? '');
      calls.push({ url: String(url), body });
      if (String(url).endsWith('/device/code')) {
        return Response.json({ device_code: 'dev1', user_code: 'ABCD-EFGH', verification_uri_complete: 'https://qa.app.tarvik.co/dispositivo?user_code=ABCD-EFGH', interval: 5, expires_in: 1800 });
      }
      if (String(url).endsWith('/oauth2/revoke')) return new Response(null, { status: 200 });
      const answer = tokenAnswers.shift() ?? { status: 500, body: {} };
      return Response.json(answer.body, { status: answer.status, ...(answer.headers ? { headers: answer.headers } : {}) });
    },
    print: (line) => { printed.push(line); },
    sleep: async (ms) => { sleeps.push(ms); },
    now: () => NOW,
    save: async (c) => { saved = c; },
    load: async () => saved,
    forget: async () => { saved = null; },
    ...over,
  };
  return { value, calls, printed, sleeps, saved: () => saved };
}

const granted = { status: 200, body: { access_token: 'h.p.s', refresh_token: 'r1', expires_in: 3600, token_type: 'Bearer' } };

describe('login', () => {
  it('asks for a device code for the API resource and shows the link and the code', async () => {
    const t = io([granted]);
    expect((await login('qa', t.value)).ok).toBe(true);
    const codeCall = t.calls[0];
    expect(codeCall?.url).toBe(`${BASE_URLS.qa.web}/api/auth/device/code`);
    expect(new URLSearchParams(codeCall?.body).get('resource')).toBe(BASE_URLS.qa.api);
    expect(new URLSearchParams(codeCall?.body).get('scope')).toContain('offline_access');
    expect(t.printed.join('\n')).toContain('ABCD-EFGH');
    expect(t.printed.join('\n')).toContain('https://qa.app.tarvik.co/dispositivo?user_code=ABCD-EFGH');
  });

  it('polls while authorization is pending and saves the tokens', async () => {
    const t = io([{ status: 400, body: { error: 'authorization_pending' } }, { status: 400, body: { error: 'authorization_pending' } }, granted]);
    expect((await login('qa', t.value)).ok).toBe(true);
    expect(t.sleeps).toEqual([5000, 5000, 5000]);
    expect(t.saved()).toEqual({ accessToken: 'h.p.s', refreshToken: 'r1', expiresAt: '2026-12-03T16:00:00.000Z', savedAt: NOW.toISOString() });
  });

  it('slows down by 5 seconds when asked', async () => {
    const t = io([{ status: 400, body: { error: 'slow_down' } }, granted]);
    await login('qa', t.value);
    expect(t.sleeps).toEqual([5000, 10000]);
  });

  it('waits out the rate limit of the token endpoint instead of giving up (two logins from one network)', async () => {
    const limited = { status: 429, body: { message: 'Too many requests. Please try again later.' }, headers: { 'retry-after': '30' } };
    const t = io([limited, granted]);
    expect((await login('qa', t.value)).ok).toBe(true);
    expect(t.sleeps).toEqual([5000, 30000]);
  });

  it('waits one polling interval more when the rate limit gives no retry-after', async () => {
    const t = io([{ status: 429, body: {} }, granted]);
    expect((await login('qa', t.value)).ok).toBe(true);
    expect(t.sleeps).toEqual([5000, 10000]);
  });

  it('stops without saving when the person denies or the code expires', async () => {
    const denied = io([{ status: 400, body: { error: 'access_denied' } }]);
    expect(await login('qa', denied.value)).toEqual({ ok: false, error: 'access_denied' });
    expect(denied.saved()).toBeNull();
    const expired = io([{ status: 400, body: { error: 'expired_token' } }]);
    expect(await login('qa', expired.value)).toEqual({ ok: false, error: 'expired_token' });
  });
});

describe('login against a broken server', () => {
  it('reports server_error when the device code endpoint does not answer JSON', async () => {
    const t = io([], { fetch: async () => new Response('<html>502</html>', { status: 502 }) });
    expect(await login('qa', t.value)).toEqual({ ok: false, error: 'server_error' });
  });
});

describe('freshAccessToken', () => {
  const stored = (expiresAt: string): Credentials => ({ accessToken: 'old', refreshToken: 'r1', expiresAt, savedAt: NOW.toISOString() });

  it('returns the stored token while it is valid for more than a minute', async () => {
    const t = io([]);
    await t.value.save(stored('2026-12-03T15:30:00.000Z'));
    expect(await freshAccessToken('qa', t.value)).toEqual({ ok: true, token: 'old' });
    expect(t.calls).toHaveLength(0);
  });

  it('refreshes an expiring token and keeps the rotated refresh token', async () => {
    const t = io([{ status: 200, body: { access_token: 'new', refresh_token: 'r2', expires_in: 3600 } }]);
    await t.value.save(stored('2026-12-03T15:00:30.000Z'));
    expect(await freshAccessToken('qa', t.value)).toEqual({ ok: true, token: 'new' });
    expect(new URLSearchParams(t.calls[0]?.body).get('grant_type')).toBe('refresh_token');
    expect(t.saved()?.refreshToken).toBe('r2');
  });

  it('refreshes once when two sources ask at the same time (final review #3)', async () => {
    const t = io([{ status: 200, body: { access_token: 'new', refresh_token: 'r2', expires_in: 3600 } }, { status: 400, body: { error: 'invalid_grant' } }]);
    await t.value.save(stored('2026-12-03T15:00:30.000Z'));
    const [a, b] = await Promise.all([freshAccessToken('qa', t.value), freshAccessToken('qa', t.value)]);
    expect(a).toEqual({ ok: true, token: 'new' });
    expect(b).toEqual({ ok: true, token: 'new' });
    expect(t.calls).toHaveLength(1);
  });

  it('uses what another process stored when its own refresh lost the race (final review #3)', async () => {
    const t = io([{ status: 400, body: { error: 'invalid_grant' } }]);
    await t.value.save(stored('2026-12-03T15:00:30.000Z'));
    const load = t.value.load;
    let reads = 0;
    const racing = { ...t.value, load: async () => (++reads === 1 ? load() : { accessToken: 'theirs', refreshToken: 'r9', expiresAt: '2026-12-03T16:00:00.000Z', savedAt: NOW.toISOString() }) };
    expect(await freshAccessToken('qa', racing)).toEqual({ ok: true, token: 'theirs' });
  });

  it('reports a session that must log in again', async () => {
    const none = io([]);
    expect(await freshAccessToken('qa', none.value)).toEqual({ ok: false, error: 'not_logged_in' });
    const revoked = io([{ status: 400, body: { error: 'invalid_grant' } }]);
    await revoked.value.save(stored('2026-12-03T14:00:00.000Z'));
    expect(await freshAccessToken('qa', revoked.value)).toEqual({ ok: false, error: 'session_expired' });
  });

  it('tells a server that does not answer apart from an authorization that expired (V2 2.1)', async () => {
    const down = io([{ status: 503, body: { error: 'temporarily_unavailable' } }]);
    await down.value.save(stored('2026-12-03T14:00:00.000Z'));
    expect(await freshAccessToken('qa', down.value)).toEqual({ ok: false, error: 'unavailable' });
    const limited = io([{ status: 429, body: {} }]);
    await limited.value.save(stored('2026-12-03T14:00:00.000Z'));
    expect(await freshAccessToken('qa', limited.value)).toEqual({ ok: false, error: 'unavailable' });
  });
});

describe('logout', () => {
  it('revokes the refresh token and forgets the credentials, even if the server is unreachable', async () => {
    const t = io([]);
    await t.value.save({ accessToken: 'a', refreshToken: 'r1', expiresAt: NOW.toISOString(), savedAt: NOW.toISOString() });
    await logout('qa', t.value);
    expect(t.calls[0]?.url).toBe(`${BASE_URLS.qa.web}/api/auth/oauth2/revoke`);
    expect(t.saved()).toBeNull();
    const offline = io([], { fetch: async () => { throw new TypeError('fetch failed'); } });
    await offline.value.save({ accessToken: 'a', refreshToken: 'r1', expiresAt: NOW.toISOString(), savedAt: NOW.toISOString() });
    await logout('qa', offline.value);
    expect(offline.saved()).toBeNull();
  });
});

describe('login names itself (RES-091)', () => {
  it('sends a user agent with the system, so the approval page can say which client asked for the code', async () => {
    let agent: string | null = null;
    const base = io([granted]);
    const fetch: ClientIo['fetch'] = async (url, init) => {
      if (String(url).endsWith('/device/code')) agent = new Headers(init?.headers).get('user-agent');
      return base.value.fetch(url, init);
    };
    await login('qa', { ...base.value, fetch });
    expect(agent).toBe(`tarvik-cli (${process.platform})`);
  });
});
