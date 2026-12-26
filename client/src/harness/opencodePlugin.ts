import { captureReminder, MIN_TOOL_CALLS, SEGMENT_TOOL_CALLS } from '../stopHook.js';

/**
 * The OpenCode v2 plugin (RES-055) that `tarvik install opencode` writes to ~/.config/opencode/plugins/tarvik/index.js.
 * - Context: OpenCode has no session-start hook, so the plugin runs `tarvik hook session-start` once per session and adds its
 *   text to the system prompt of every call (`context`, `compaction` and `generate`).
 * - Capture reminder: OpenCode cannot block a stop, so when the session goes idle after a segment of tool calls without a
 *   `tarvik_propose`, it sends the reminder as a new prompt. The first segment is MIN_TOOL_CALLS long, the next ones
 *   SEGMENT_TOOL_CALLS (RES-041, RES-052), and the reminder turn itself does not count. TARVIK_CAPTURE_REMINDER=0 turns it off.
 * The reminder is written in the language of the person at install time (RES-111).
 * It calls `tarvik` from the PATH (the npm package @tarvik/cli) and never fails a session: the worst case is no context.
 */
export const opencodePlugin = (): string => `// Written by \`tarvik install opencode\` (@tarvik/cli). Reinstall to update it; local edits are overwritten.
import { spawn } from 'node:child_process';

const REMINDER = ${JSON.stringify(captureReminder())};
const FIRST = ${MIN_TOOL_CALLS};
const NEXT = ${SEGMENT_TOOL_CALLS};

const sessionOf = (event) => event?.sessionID ?? event?.properties?.sessionID ?? event?.data?.sessionID ?? event?.session?.id;
const toolOf = (event) => String(event?.tool ?? event?.properties?.tool ?? event?.data?.tool ?? '');

export function runTarvik(args, input, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = spawn('tarvik', args, { stdio: ['pipe', 'pipe', 'ignore'] }); } catch { resolve(''); return; }
    const timer = setTimeout(() => { child.kill(); resolve(''); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', () => { clearTimeout(timer); resolve(out); });
    child.stdin.on('error', () => undefined);
    child.stdin.end(JSON.stringify(input));
  });
}

export async function contextFor(cwd, run = runTarvik) {
  try { return JSON.parse(await run(['hook', 'session-start'], { cwd, hook_event_name: 'SessionStart', source: 'startup' })).hookSpecificOutput?.additionalContext ?? ''; }
  catch { return ''; }
}

export function createTarvikPlugin(run = runTarvik, env = process.env) {
  return {
    id: 'tarvik',
    async setup(ctx) {
      const cwd = ctx.location.directory;
      const contexts = new Map();
      const segments = new Map(); // sessionID -> { calls, proposed, reminded }
      const inject = async (event) => {
        if (!contexts.has(event.sessionID)) contexts.set(event.sessionID, contextFor(cwd, run));
        const text = await contexts.get(event.sessionID);
        if (text) event.system.push({ type: 'text', text: '<tarvik-context>\\n' + text + '\\n</tarvik-context>' });
      };
      for (const name of ['context', 'compaction', 'generate']) await ctx.session.hook(name, inject);
      if (env.TARVIK_CAPTURE_REMINDER === '0') return undefined;
      await ctx.tool.hook('execute.after', (event) => {
        const id = sessionOf(event);
        if (id === undefined) return;
        const segment = segments.get(id) ?? { calls: 0, proposed: false, reminded: false };
        segment.calls += 1;
        if (toolOf(event).endsWith('tarvik_propose')) segment.proposed = true;
        segments.set(id, segment);
      });
      const controller = new AbortController();
      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({ types: ['session.idle'], signal: controller.signal })) {
            const id = sessionOf(event);
            const segment = id === undefined ? undefined : segments.get(id);
            if (segment === undefined) continue;
            if (segment.proposed) { segments.set(id, { calls: 0, proposed: false, reminded: segment.reminded }); continue; }
            if (segment.calls < (segment.reminded ? NEXT : FIRST)) continue;
            segments.set(id, { calls: 0, proposed: false, reminded: true });
            await ctx.session.prompt({ sessionID: id, text: REMINDER }).catch(() => undefined);
          }
        } catch { /* the stream ended: no more reminders in this server */ }
      })();
      return () => controller.abort();
    },
  };
}

export default createTarvikPlugin();
`;
