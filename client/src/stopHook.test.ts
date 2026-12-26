import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { captureReminder, MIN_TOOL_CALLS, SEGMENT_TOOL_CALLS, runStopHook, type StopIo } from './stopHook.js';

// RES-041 and RES-052: a Stop hook asks the agent to weigh `tarvik-capture` after a long turn; again only after a segment of work.
const NOW = new Date('2026-12-02T15:00:00.000Z');

const prompt = (text: string) => ({ type: 'user', message: { role: 'user', content: text } });
const toolUse = (name = 'Bash') => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input: {} }] } });
const toolResult = () => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
const said = (text: string) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const calls = (n: number, name?: string) => Array.from({ length: n }, () => [toolUse(name), toolResult()]).flat();

async function setup(entries: unknown[], env: Record<string, string | undefined> = {}) {
  const home = await mkdtemp(join(tmpdir(), 'tarvik-home-'));
  const transcript = join(await mkdtemp(join(tmpdir(), 'tarvik-transcript-')), 's.jsonl');
  await writeFile(transcript, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  const io: StopIo = { homeDir: home, env, now: () => NOW };
  const input = (over: Record<string, unknown> = {}) => ({ session_id: 'ses-1', transcript_path: transcript, stop_hook_active: false, hook_event_name: 'Stop', ...over });
  return { home, transcript, io, input };
}

const LONG = [prompt('arregla el hook'), ...calls(MIN_TOOL_CALLS), said('Listo.')];

describe('Stop hook: capture reminder (RES-041)', () => {
  it('blocks once with the reminder after a long turn', async () => {
    const { io, input } = await setup(LONG);
    const out = await runStopHook(input(), io);
    expect(JSON.parse(out)).toEqual({ decision: 'block', reason: captureReminder() });
    expect(captureReminder()).toContain('tarvik-capture');
  });

  it('does not remind again until a segment of work has passed', async () => {
    const { io, input } = await setup(LONG);
    expect(await runStopHook(input(), io)).not.toBe('');
    expect(await runStopHook(input(), io)).toBe('');
    expect(await runStopHook(input({ session_id: 'ses-2' }), io)).not.toBe(''); // another session starts fresh
  });

  it('reminds again after SEGMENT_TOOL_CALLS more tool calls without a proposal (RES-052)', async () => {
    const { transcript, io, input } = await setup(LONG);
    expect(await runStopHook(input(), io)).not.toBe('');
    const short = [prompt('sigue'), ...calls(SEGMENT_TOOL_CALLS - MIN_TOOL_CALLS - 1), said('a'), prompt('otra'), ...calls(MIN_TOOL_CALLS), said('b')];
    await writeFile(transcript, `${[...LONG, ...short].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(await runStopHook(input(), io)).toBe(''); // one call short of a segment
    await writeFile(transcript, `${[...LONG, ...short, prompt('más'), ...calls(MIN_TOOL_CALLS), said('c')].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(JSON.parse(await runStopHook(input(), io))).toEqual({ decision: 'block', reason: captureReminder() });
  });

  it('a proposal in the session restarts the segment', async () => {
    const work = [prompt('a'), ...calls(SEGMENT_TOOL_CALLS), said('a')];
    const proposed = [prompt('guarda'), ...calls(1, 'mcp__plugin_tarvik_tarvik__tarvik_propose'), said('Propuse.')];
    const { transcript, io, input } = await setup(LONG);
    await runStopHook(input(), io);
    await writeFile(transcript, `${[...LONG, ...work, ...proposed, prompt('b'), ...calls(MIN_TOOL_CALLS), said('b')].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(await runStopHook(input(), io)).toBe(''); // only 8 calls since the proposal
    await writeFile(transcript, `${[...LONG, ...work, ...proposed, ...calls(SEGMENT_TOOL_CALLS), prompt('b'), ...calls(MIN_TOOL_CALLS), said('b')].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(await runStopHook(input(), io)).not.toBe('');
  });

  it('reads a RES-041 marker (only a date) as a reminder at the start of the session', async () => {
    const { home, transcript, io, input } = await setup(LONG);
    await mkdir(join(home, '.config', 'tarvik', 'reminders'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'reminders', 'ses-1'), '2026-12-02T13:27:08.566Z');
    expect(await runStopHook(input(), io)).toBe(''); // 8 calls since then
    await writeFile(transcript, `${[prompt('x'), ...calls(SEGMENT_TOOL_CALLS), said('x'), ...LONG].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(await runStopHook(input(), io)).not.toBe('');
    const marker = JSON.parse(await readFile(join(home, '.config', 'tarvik', 'reminders', 'ses-1'), 'utf8'));
    expect(marker).toEqual({ at: NOW.toISOString(), toolCalls: SEGMENT_TOOL_CALLS + MIN_TOOL_CALLS });
  });

  it('does not count subagent calls toward the segment', async () => {
    const side = { ...toolUse(), isSidechain: true };
    const { transcript, io, input } = await setup(LONG);
    await runStopHook(input(), io);
    await writeFile(transcript, `${[...LONG, ...Array.from({ length: 100 }, () => side), prompt('y'), ...calls(MIN_TOOL_CALLS), said('y')].map((e) => JSON.stringify(e)).join('\n')}\n`);
    expect(await runStopHook(input(), io)).toBe('');
  });

  it('stays quiet when Claude Code is already continuing because of a stop hook', async () => {
    const { io, input } = await setup(LONG);
    expect(await runStopHook(input({ stop_hook_active: true }), io)).toBe('');
  });

  it('stays quiet after a short turn, counting only since the last prompt', async () => {
    const { io, input } = await setup([prompt('primero'), ...calls(20), said('a'), prompt('ahora algo corto'), ...calls(MIN_TOOL_CALLS - 1), said('b')]);
    expect(await runStopHook(input(), io)).toBe('');
  });

  it('stays quiet when the turn already proposed to Tarvik', async () => {
    const { io, input } = await setup([prompt('x'), ...calls(MIN_TOOL_CALLS), ...calls(1, 'mcp__plugin_tarvik_tarvik__tarvik_propose'), said('Propuse rec_1.')]);
    expect(await runStopHook(input(), io)).toBe('');
  });

  it('ignores subagent and meta entries when counting', async () => {
    const side = { ...toolUse(), isSidechain: true };
    const { io, input } = await setup([prompt('x'), ...Array.from({ length: 20 }, () => side), { ...prompt('meta'), isMeta: true }, ...calls(2), said('ok')]);
    expect(await runStopHook(input(), io)).toBe('');
  });

  it('can be turned off with TARVIK_CAPTURE_REMINDER=0', async () => {
    const { io, input } = await setup(LONG, { TARVIK_CAPTURE_REMINDER: '0' });
    expect(await runStopHook(input(), io)).toBe('');
  });

  it('never fails a stop: bad input, a missing transcript or broken lines mean no reminder', async () => {
    const { io, input } = await setup(LONG);
    expect(await runStopHook(null, io)).toBe('');
    expect(await runStopHook({ ...input(), session_id: '../../etc' }, io)).toBe('');
    expect(await runStopHook(input({ transcript_path: '/nada/no-existe.jsonl' }), io)).toBe('');
    const broken = await setup([]);
    await writeFile(broken.transcript, 'no es json\n{"type":\n');
    expect(await runStopHook(broken.input(), broken.io)).toBe('');
  });

  it('keeps one marker per reminded session under the config folder', async () => {
    const { home, io, input } = await setup(LONG);
    await runStopHook(input(), io);
    expect(await readdir(join(home, '.config', 'tarvik', 'reminders'))).toEqual(['ses-1']);
  });
});

describe('Stop hook in Codex (RES-055)', () => {
  // Codex writes its rollout as `{timestamp, type, payload}` lines: the person's prompt is an `event_msg/user_message`.
  const codexPrompt = (text: string) => ({ type: 'event_msg', payload: { type: 'user_message', message: text } });
  const codexCall = (name = 'shell') => ({ type: 'response_item', payload: { type: 'function_call', name, arguments: '{}', call_id: 'c' } });
  const codexOutput = () => ({ type: 'response_item', payload: { type: 'function_call_output', call_id: 'c', output: 'ok' } });
  const codexCalls = (n: number, name?: string) => Array.from({ length: n }, () => [codexCall(name), codexOutput()]).flat();

  it('reminds after a long Codex turn', async () => {
    const { io, input } = await setup([codexPrompt('arregla'), ...codexCalls(MIN_TOOL_CALLS)]);
    expect(JSON.parse(await runStopHook(input(), io))).toEqual({ decision: 'block', reason: captureReminder() });
  });

  it('counts only since the last Codex prompt and stays quiet after a proposal', async () => {
    const short = await setup([codexPrompt('a'), ...codexCalls(MIN_TOOL_CALLS), codexPrompt('b'), ...codexCalls(2)]);
    expect(await runStopHook(short.input(), short.io)).toBe('');
    const proposed = await setup([codexPrompt('a'), ...codexCalls(MIN_TOOL_CALLS - 1), codexCall('mcp__tarvik__tarvik_propose')]);
    expect(await runStopHook(proposed.input(), proposed.io)).toBe('');
  });
});
