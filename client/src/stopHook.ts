import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from './credentials.js';

/** RES-041: after a long turn, the agent weighs `tarvik-capture` once per session. Only the client: no network, no cost. */
export const CAPTURE_REMINDER = 'Antes de cerrar, evalúa con el criterio de `tarvik-capture` si este trabajo dejó algo que valga recordar (un bug con causa no obvia, una decisión con alternativas, una configuración difícil de encontrar). Si sí, captúralo; si no, termina sin mencionarlo.';
/** Tool calls since the last prompt that make a turn long enough to deserve the reminder [to calibrate]. */
export const MIN_TOOL_CALLS = 8;
const MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

export type StopIo = { homeDir: string; env: Record<string, string | undefined>; now: () => Date };
type Turn = { toolCalls: number; proposed: boolean };

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined);
const remindersDir = (home: string): string => join(configDir(home), 'reminders');

/** Returns the hook's stdout: the block decision, or nothing. Whatever fails, the agent stops as it would without Tarvik. */
export async function runStopHook(input: unknown, io: StopIo): Promise<string> {
  try {
    if (io.env['TARVIK_CAPTURE_REMINDER'] === '0' || field(input, 'stop_hook_active') === true) return '';
    const sessionId = field(input, 'session_id');
    const transcript = field(input, 'transcript_path');
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId) || typeof transcript !== 'string') return '';
    const marker = join(remindersDir(io.homeDir), sessionId);
    if (await stat(marker).then(() => true, () => false)) return '';
    const turn = lastTurn(await readFile(transcript, 'utf8'));
    if (turn.toolCalls < MIN_TOOL_CALLS || turn.proposed) return '';
    await mkdir(remindersDir(io.homeDir), { recursive: true, mode: 0o700 });
    await writeFile(marker, io.now().toISOString());
    await pruneMarkers(io);
    return JSON.stringify({ decision: 'block', reason: CAPTURE_REMINDER });
  } catch {
    return '';
  }
}

/**
 * Tool calls since the last prompt of the person, read backwards from the transcript. Subagent (`isSidechain`) and injected
 * (`isMeta`) entries do not count, and a tool result is not a prompt. The transcript may lag a little: the count is a threshold, not an audit.
 */
function lastTurn(jsonl: string): Turn {
  const turn: Turn = { toolCalls: 0, proposed: false };
  const lines = jsonl.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry: unknown;
    try { entry = JSON.parse(lines[i] ?? ''); } catch { continue; }
    if (field(entry, 'isSidechain') === true || field(entry, 'isMeta') === true) continue;
    const content = field(field(entry, 'message'), 'content');
    const type = field(entry, 'type');
    if (type === 'user' && isPrompt(content)) return turn;
    if (type !== 'assistant' || !Array.isArray(content)) continue;
    for (const block of content) {
      if (field(block, 'type') !== 'tool_use') continue;
      turn.toolCalls += 1;
      const name = field(block, 'name');
      if (typeof name === 'string' && name.endsWith('tarvik_propose')) turn.proposed = true;
    }
  }
  return turn;
}

function isPrompt(content: unknown): boolean {
  if (typeof content === 'string') return true;
  return Array.isArray(content) && content.some((b) => field(b, 'type') === 'text') && !content.some((b) => field(b, 'type') === 'tool_result');
}

async function pruneMarkers(io: StopIo): Promise<void> {
  const dir = remindersDir(io.homeDir);
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const { mtimeMs } = await stat(path);
    if (io.now().getTime() - mtimeMs > MARKER_TTL_MS) await rm(path, { force: true });
  }
}
