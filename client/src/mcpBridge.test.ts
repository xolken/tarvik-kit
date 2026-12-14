import { describe, expect, it } from 'vitest';
import { messagesOf, runMcpBridge, type BridgeIo } from './mcpBridge.js';

async function* linesOf(...lines: string[]): AsyncIterable<string> { for (const l of lines) yield l; }

function io(over: Partial<BridgeIo> & { responses?: Response[] } = {}) {
  const written: string[] = [];
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const responses = over.responses ?? [];
  const value: BridgeIo = {
    lines: over.lines ?? linesOf(),
    write: (l) => { written.push(l); },
    fetch: over.fetch ?? (async (url, init) => { calls.push({ url, init }); return responses.shift() ?? new Response(null, { status: 202 }); }),
    token: over.token ?? (async () => 'tok'),
  };
  return { value, written, calls };
}

const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });

describe('tarvik mcp (RES-055)', () => {
  it('forwards a request with the CLI session and writes the SSE answer as one line', async () => {
    const t = io({ lines: linesOf(init), responses: [new Response('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n', { headers: { 'content-type': 'text/event-stream' } })] });
    await runMcpBridge(t.value, 'https://api.tarvik.co/mcp', 'prod');
    expect(t.written).toEqual(['{"jsonrpc":"2.0","id":1,"result":{"ok":true}}']);
    const headers = t.calls[0]?.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer tok');
    expect(headers.accept).toContain('text/event-stream');
  });

  it('writes nothing for a notification the server accepts with 202', async () => {
    const t = io({ lines: linesOf(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })) });
    await runMcpBridge(t.value, 'https://api.tarvik.co/mcp', 'prod');
    expect(t.written).toEqual([]);
    expect(t.calls).toHaveLength(1);
  });

  it('answers a request with a login hint when there is no session, without calling the server', async () => {
    const t = io({ lines: linesOf(init), token: async () => ({ error: 'not_logged_in' }) });
    await runMcpBridge(t.value, 'https://api.tarvik.co/mcp', 'qa');
    expect(JSON.parse(t.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: expect.stringContaining('tarvik login --env qa') } });
    expect(t.calls).toHaveLength(0);
  });

  it('says the authorization expired when the credentials exist but the refresh was refused, and on a 401', async () => {
    const expired = io({ lines: linesOf(init), token: async () => ({ error: 'session_expired' }) });
    await runMcpBridge(expired.value, 'https://api.tarvik.co/mcp', 'prod');
    expect(JSON.parse(expired.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: 'La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.' } });
    const rejected = io({ lines: linesOf(init), responses: [Response.json({ error: 'unauthenticated', detail: 'x', reason: 'invalid_credentials' }, { status: 401 })] });
    await runMcpBridge(rejected.value, 'u', 'qa');
    expect(JSON.parse(rejected.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: expect.stringContaining('venció: corre `tarvik login --env qa`') } });
  });

  it('explains a 401 by its `reason` when a new login would not fix it (RES-078)', async () => {
    const closed = io({ lines: linesOf(init), responses: [Response.json({ error: 'unauthenticated', detail: 'x', reason: 'no_tenant' }, { status: 401 })] });
    await runMcpBridge(closed.value, 'u', 'prod');
    expect(JSON.parse(closed.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: 'Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://app.tarvik.co.' } });
    const bad = io({ lines: linesOf(init), responses: [Response.json({ error: 'unauthenticated', detail: 'x', reason: 'invalid_credentials' }, { status: 401 })] });
    await runMcpBridge(bad.value, 'u', 'prod');
    expect(JSON.parse(bad.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: 'La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.' } });
  });

  it('turns a 401 and a network failure into JSON-RPC errors for the same id', async () => {
    const unauthorized = io({ lines: linesOf(init), responses: [new Response('{}', { status: 401 })] });
    await runMcpBridge(unauthorized.value, 'u', 'prod');
    expect(JSON.parse(unauthorized.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: 'Tarvik rechazó la llamada: 401' } });
    const old = io({ lines: linesOf(init), responses: [Response.json({ error: 'unauthenticated', detail: 'Missing or invalid API key' }, { status: 401 })] });
    await runMcpBridge(old.value, 'u', 'prod');
    expect(JSON.parse(old.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32001, message: 'Tarvik rechazó la llamada: 401 · Missing or invalid API key' } });
    const down = io({ lines: linesOf(init), fetch: async () => { throw new Error('ECONNRESET'); } });
    await runMcpBridge(down.value, 'u', 'prod');
    expect(JSON.parse(down.written[0] ?? '{}')).toMatchObject({ id: 1, error: { code: -32603, message: expect.stringContaining('ECONNRESET') } });
  });

  it('passes the tenant header when given, and answers bad JSON with a parse error', async () => {
    const t = io({ lines: linesOf('{oops', init), responses: [new Response('{"jsonrpc":"2.0","id":1,"result":{}}', { headers: { 'content-type': 'application/json' } })] });
    await runMcpBridge(t.value, 'u', 'prod', 'xolken');
    expect(t.written).toContain('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}');
    expect((t.calls[0]?.init?.headers as Record<string, string>)['tarvik-tenant']).toBe('xolken');
  });

  it('reads plain JSON, batches and multi-line SSE data', () => {
    expect(messagesOf('[{"a":1},{"b":2}]', 'application/json')).toEqual(['{"a":1}', '{"b":2}']);
    expect(messagesOf('data: {"a":\ndata: 1}\n\n', 'text/event-stream')).toEqual(['{"a":1}']);
    expect(messagesOf('', 'application/json')).toEqual([]);
  });
});
