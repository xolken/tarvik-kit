import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from './credentials.js';

/**
 * RES-041 and RES-052: after a long turn, the agent weighs `tarvik-capture`. The first time in a session it only needs the long turn;
 * after that, also a whole segment of work since the last reminder and since the last proposal. Only the client: no network, no cost.
 */
export const CAPTURE_REMINDER = 'Antes de cerrar, evalúa con el criterio de `tarvik-capture` si este trabajo dejó algo que valga recordar (un bug con causa no obvia, una decisión con alternativas, una configuración difícil de encontrar). Si sí, captúralo; si no, termina sin mencionarlo.';
/** Tool calls since the last prompt that make a turn long enough to deserve the reminder [to calibrate]. */
export const MIN_TOOL_CALLS = 8;
/** RES-052: tool calls since the last reminder and since the last proposal before reminding again [to calibrate]. */
export const SEGMENT_TOOL_CALLS = 40;
const MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

export type StopIo = { homeDir: string; env: Record<string, string | undefined>; now: () => Date };
type Turn = { toolCalls: number; proposed: boolean };
/** The whole session: tool calls so far and how many there were at its last `tarvik_propose` (null if none). */
type Session = { toolCalls: number; atLastProposal: number | null };

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined);
const remindersDir = (home: string): string => join(configDir(home), 'reminders');
const isProposal = (name: unknown): boolean => typeof name === 'string' && name.endsWith('tarvik_propose');

/** Returns the hook's stdout: the block decision, or nothing. Whatever fails, the agent stops as it would without Tarvik. */
export async function runStopHook(input: unknown, io: StopIo): Promise<string> {
  try {
    if (io.env['TARVIK_CAPTURE_REMINDER'] === '0' || field(input, 'stop_hook_active') === true) return '';
    const sessionId = field(input, 'session_id');
    const transcript = field(input, 'transcript_path');
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId) || typeof transcript !== 'string') return '';
    const lines = (await readFile(transcript, 'utf8')).split('\n');
    const turn = lastTurn(lines);
    if (turn.toolCalls < MIN_TOOL_CALLS || turn.proposed) return '';
    const marker = join(remindersDir(io.homeDir), sessionId);
    const reminded = await readMarker(marker);
    const session = sessionCalls(lines);
    if (reminded !== null) {
      if (session.toolCalls - reminded < SEGMENT_TOOL_CALLS) return '';
      if (session.atLastProposal !== null && session.toolCalls - session.atLastProposal < SEGMENT_TOOL_CALLS) return '';
    }
    await mkdir(remindersDir(io.homeDir), { recursive: true, mode: 0o700 });
    await writeFile(marker, JSON.stringify({ at: io.now().toISOString(), toolCalls: session.toolCalls }));
    await pruneMarkers(io);
    return JSON.stringify({ decision: 'block', reason: CAPTURE_REMINDER });
  } catch {
    return '';
  }
}

/** Session tool calls at the last reminder, or null if there was none. A RES-041 marker (only a date) counts as 0. */
async function readMarker(path: string): Promise<number | null> {
  let text: string;
  try { text = await readFile(path, 'utf8'); } catch { return null; }
  try {
    const calls = field(JSON.parse(text), 'toolCalls');
    return typeof calls === 'number' && Number.isFinite(calls) ? calls : 0;
  } catch {
    return 0;
  }
}

/** Entries that count: not from a subagent (`isSidechain`) and not injected (`isMeta`). */
function counted(line: string): unknown {
  let entry: unknown;
  try { entry = JSON.parse(line); } catch { return undefined; }
  if (field(entry, 'isSidechain') === true || field(entry, 'isMeta') === true) return undefined;
  return entry;
}

function toolUses(entry: unknown): unknown[] {
  const content = field(field(entry, 'message'), 'content');
  if (field(entry, 'type') !== 'assistant' || !Array.isArray(content)) return [];
  return content.filter((block) => field(block, 'type') === 'tool_use');
}

/**
 * Tool calls since the last prompt of the person, read backwards from the transcript. A tool result is not a prompt.
 * The transcript may lag a little: the count is a threshold, not an audit.
 */
function lastTurn(lines: string[]): Turn {
  const turn: Turn = { toolCalls: 0, proposed: false };
  for (let i = lines.length - 1; i >= 0; i--) {
    const entry = counted(lines[i] ?? '');
    if (entry === undefined) continue;
    if (field(entry, 'type') === 'user' && isPrompt(field(field(entry, 'message'), 'content'))) return turn;
    for (const block of toolUses(entry)) {
      turn.toolCalls += 1;
      if (isProposal(field(block, 'name'))) turn.proposed = true;
    }
  }
  return turn;
}

/** RES-052: the whole session, compactions included (Claude Code keeps writing the same file). Only lines with a tool use are parsed. */
function sessionCalls(lines: string[]): Session {
  const session: Session = { toolCalls: 0, atLastProposal: null };
  for (const line of lines) {
    if (!line.includes('"tool_use"')) continue;
    for (const block of toolUses(counted(line))) {
      session.toolCalls += 1;
      if (isProposal(field(block, 'name'))) session.atLastProposal = session.toolCalls;
    }
  }
  return session;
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
