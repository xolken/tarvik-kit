import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAPTURE_REMINDER, MIN_TOOL_CALLS, SEGMENT_TOOL_CALLS } from '../stopHook.js';
import { OPENCODE_PLUGIN } from './opencodePlugin.js';

type Hook = (event: Record<string, unknown>) => Promise<void> | void;
type Plugin = { id: string; setup: (ctx: unknown) => Promise<(() => void) | undefined> };
type Module = { createTarvikPlugin: (run: (args: string[], input: unknown) => Promise<string>, env?: Record<string, string>) => Plugin };

async function load(): Promise<Module> {
  const file = join(await mkdtemp(join(tmpdir(), 'tarvik-oc-')), 'index.mjs');
  await writeFile(file, OPENCODE_PLUGIN);
  return import(pathToFileURL(file).href) as Promise<Module>;
}

/** A fake OpenCode v2 plugin context: session and tool hooks, an idle event stream we push to, and the prompts sent. */
function fakeContext() {
  const sessionHooks = new Map<string, Hook>();
  let toolHook: Hook = () => undefined;
  const idle: ((e: unknown) => void)[] = [];
  const queue: unknown[] = [];
  const prompts: { sessionID: string; text: string }[] = [];
  const ctx = {
    location: { directory: '/repo' },
    session: {
      hook: async (name: string, fn: Hook) => { sessionHooks.set(name, fn); },
      prompt: async (input: { sessionID: string; text: string }) => { prompts.push(input); },
    },
    tool: { hook: async (_name: string, fn: Hook) => { toolHook = fn; } },
    event: {
      subscribe: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise((resolve) => {
            const value = queue.shift();
            if (value !== undefined) resolve({ value, done: false });
            else idle.push((v) => resolve({ value: v, done: false }));
          }),
        }),
      }),
    },
  };
  const emitIdle = async (sessionID: string) => {
    const event = { type: 'session.idle', properties: { sessionID } };
    const waiting = idle.shift();
    if (waiting !== undefined) waiting(event); else queue.push(event);
    await new Promise((r) => setTimeout(r, 5));
  };
  const tools = async (sessionID: string, n: number, tool = 'bash') => { for (let i = 0; i < n; i++) await toolHook({ sessionID, tool, status: 'completed' }); };
  return { ctx, sessionHooks, prompts, emitIdle, tools };
}

const answer = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: '# Contexto de Tarvik' } });

describe('OpenCode plugin (RES-055)', () => {
  it('adds the session context to the system prompt once per session, from the folder OpenCode opened', async () => {
    const { createTarvikPlugin } = await load();
    const calls: unknown[] = [];
    const f = fakeContext();
    await createTarvikPlugin(async (args, input) => { calls.push({ args, input }); return answer; }).setup(f.ctx);
    const system: unknown[] = [];
    await f.sessionHooks.get('context')?.({ sessionID: 's1', system });
    await f.sessionHooks.get('generate')?.({ sessionID: 's1', system });
    expect(system).toEqual([{ type: 'text', text: '<tarvik-context>\n# Contexto de Tarvik\n</tarvik-context>' }, { type: 'text', text: '<tarvik-context>\n# Contexto de Tarvik\n</tarvik-context>' }]);
    expect(calls).toEqual([{ args: ['hook', 'session-start'], input: { cwd: '/repo', hook_event_name: 'SessionStart', source: 'startup' } }]);
  });

  it('adds nothing when tarvik is missing or answers garbage', async () => {
    const { createTarvikPlugin } = await load();
    const f = fakeContext();
    await createTarvikPlugin(async () => '').setup(f.ctx);
    const system: unknown[] = [];
    await f.sessionHooks.get('context')?.({ sessionID: 's1', system });
    expect(system).toEqual([]);
  });

  it('reminds to capture when the session goes idle after a long segment, then waits for a longer one', async () => {
    const { createTarvikPlugin } = await load();
    const f = fakeContext();
    await createTarvikPlugin(async () => answer).setup(f.ctx);
    await f.tools('s1', MIN_TOOL_CALLS - 1);
    await f.emitIdle('s1');
    expect(f.prompts).toEqual([]);
    await f.tools('s1', 1);
    await f.emitIdle('s1');
    expect(f.prompts).toEqual([{ sessionID: 's1', text: CAPTURE_REMINDER }]);
    await f.tools('s1', MIN_TOOL_CALLS);
    await f.emitIdle('s1');
    expect(f.prompts).toHaveLength(1);
    await f.tools('s1', SEGMENT_TOOL_CALLS - MIN_TOOL_CALLS);
    await f.emitIdle('s1');
    expect(f.prompts).toHaveLength(2);
  });

  it('stays quiet after a segment that already proposed to Tarvik, and when turned off', async () => {
    const { createTarvikPlugin } = await load();
    const f = fakeContext();
    await createTarvikPlugin(async () => answer).setup(f.ctx);
    await f.tools('s1', MIN_TOOL_CALLS);
    await f.tools('s1', 1, 'tarvik_tarvik_propose');
    await f.emitIdle('s1');
    expect(f.prompts).toEqual([]);
    const off = fakeContext();
    await createTarvikPlugin(async () => answer, { TARVIK_CAPTURE_REMINDER: '0' }).setup(off.ctx);
    await off.emitIdle('s1');
    expect(off.prompts).toEqual([]);
  });
});
