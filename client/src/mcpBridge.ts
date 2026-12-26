import { t } from './i18n/index.js';
import type { Env } from './credentials.js';
import { describeRejection, isSessionRefusal, loginHint, parseRejection } from './commands/io.js';
import type { TokenError } from './login.js';

/**
 * `tarvik mcp` (RES-055): a stdio MCP server that forwards each JSON-RPC message to the remote MCP with the CLI's own session, so a
 * person signs in once (`tarvik login`) and any harness that runs a stdio MCP server reaches Tarvik without its own OAuth flow.
 * The remote server is stateless Streamable HTTP: every message is one POST; a request answers with JSON or one SSE event.
 */
export type BridgeIo = {
  lines: AsyncIterable<string>;
  write: (line: string) => void;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** The access token, refreshed when needed; why there is no usable session otherwise. */
  token: () => Promise<string | { error: TokenError }>;
};

const SESSION_ERROR = -32001;

type Message = { jsonrpc?: string; id?: string | number | null; method?: string };

function errorFor(id: Message['id'], code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
}

/** The JSON-RPC messages in a response body: plain JSON (one or a batch) or the `data:` lines of an SSE stream. */
export function messagesOf(body: string, contentType: string): string[] {
  if (body.trim() === '') return [];
  if (contentType.includes('text/event-stream')) {
    return body.split(/\r?\n\r?\n/).map((event) => event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')).filter((d) => d !== '').map((d) => JSON.stringify(JSON.parse(d)));
  }
  const parsed: unknown = JSON.parse(body);
  return (Array.isArray(parsed) ? parsed : [parsed]).map((m) => JSON.stringify(m));
}

const jsonOrNull = (body: string): unknown => { try { return JSON.parse(body) as unknown; } catch { return null; } };

async function forward(io: BridgeIo, endpoint: string, env: Env, raw: string, tenant: string | null): Promise<void> {
  let message: Message;
  try {
    message = JSON.parse(raw) as Message;
  } catch {
    io.write(errorFor(null, -32700, 'Parse error'));
    return;
  }
  const isRequest = message.id !== undefined && message.id !== null && typeof message.method === 'string';
  const token = await io.token();
  if (typeof token !== 'string') {
    if (isRequest) io.write(errorFor(message.id, SESSION_ERROR, loginHint(env, token.error)));
    return;
  }
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (tenant !== null) headers['tarvik-tenant'] = tenant;
  try {
    const res = await io.fetch(endpoint, { method: 'POST', headers, body: raw });
    const body = await res.text();
    if (res.status === 401) {
      // The token was there and the server refused it: by its `reason` (RES-078), an authorization that expired or was revoked
      // (not a missing login), or one a new login alone does not fix, such as an account in no organization.
      // Without a reason it is a generic refusal with the status and the server's detail.
      const rejection = parseRejection(res.status, jsonOrNull(body));
      const text = describeRejection(env, rejection, tenant, t().mcp.refused);
      if (isRequest) io.write(errorFor(message.id, SESSION_ERROR, isSessionRefusal(rejection) ? loginHint(env, 'session_expired') : text));
      return;
    }
    const out = messagesOf(body, res.headers.get('content-type') ?? '');
    if (out.length === 0 && isRequest && !res.ok) io.write(errorFor(message.id, -32603, t().mcp.status(res.status)));
    for (const line of out) io.write(line);
  } catch (error) {
    if (isRequest) io.write(errorFor(message.id, -32603, t().mcp.unreachable(error instanceof Error ? error.message : String(error))));
  }
}

/** Runs until stdin closes. Messages go out concurrently, and each answer is written as one whole line. */
export async function runMcpBridge(io: BridgeIo, endpoint: string, env: Env, tenant: string | null = null): Promise<void> {
  const pending = new Set<Promise<void>>();
  for await (const line of io.lines) {
    if (line.trim() === '') continue;
    const task = forward(io, endpoint, env, line, tenant).finally(() => pending.delete(task));
    pending.add(task);
  }
  await Promise.all(pending);
}
