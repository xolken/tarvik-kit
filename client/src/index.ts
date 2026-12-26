#!/usr/bin/env node
import { homedir } from 'node:os';
import { parseArgs, type GenericCommand } from './args.js';
import type { CommandArgs, CommandIo } from './commands/io.js';
import { doctorCommand } from './commands/doctor.js';
import { exportCommand } from './commands/export.js';
import { importCommand } from './commands/importKb.js';
import { projectCommand } from './commands/project.js';
import { sourceCommand } from './commands/source.js';
import { statusCommand } from './commands/status.js';
import { statuslineCommand } from './commands/statusline.js';
import { deleteCredentials, readCredentials, saveCredentials, type Env } from './credentials.js';
import { spawn } from 'node:child_process';
import { refreshCaches, runSessionStartHook } from './hook.js';
import { runStopHook } from './stopHook.js';
import { BASE_URLS, freshAccessToken, login, logout, type ClientIo } from './login.js';
import { runMcpBridge } from './mcpBridge.js';
import { forgetAccountLocale, readAccountLocale, refreshAccountLocale } from './accountLocale.js';
import { chooseLocale, setLocale, t } from './i18n/index.js';
import { install } from './install.js';
import { spawn as spawnChild } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const HOOK_TIMEOUT_MS = 3000; // aligned with the API's latency target (RES-025)
const REFRESH_TIMEOUT_MS = 30_000; // the background refresh can wait for a cold start

/** Detached, so the session never waits for it (V1a §7.1). */
function refreshLater(env: Env, sources: { tenant: string | null; corpus: string }[]): void {
  const script = process.argv[1];
  if (script === undefined) return;
  spawn(process.execPath, [script, 'hook', 'refresh', '--env', env, '--sources', JSON.stringify(sources)], { detached: true, stdio: 'ignore' }).unref();
}

/** Claude Code sends the hook input as JSON on stdin; null when there is none. */
async function hookInput(): Promise<unknown> {
  if (process.stdin.isTTY) return null;
  let raw = '';
  for await (const chunk of process.stdin) raw += String(chunk);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

async function hookCwd(): Promise<string> {
  // The input's `cwd` is the session folder; without one, run from the current folder.
  const input = await hookInput();
  const cwd: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'cwd') : undefined;
  return typeof cwd === 'string' ? cwd : process.cwd();
}

function realIo(env: Env): ClientIo {
  const home = homedir();
  return {
    fetch: (url, init) => fetch(url, init),
    print: (line) => { process.stdout.write(`${line}\n`); },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    save: (c) => saveCredentials(home, env, c),
    load: () => readCredentials(home, env),
    forget: () => deleteCredentials(home, env),
  };
}

/** The V1a commands (spec §7.3), with the real file system, network and clock. */
function runCommand(command: GenericCommand, args: CommandArgs): Promise<number> {
  const io: CommandIo = { homeDir: homedir(), cwd: process.cwd(), now: () => new Date(), print: (l) => { process.stdout.write(`${l}\n`); }, fetch: (url, init) => fetch(url, init) };
  switch (command) {
    case 'project:add': return projectCommand(io, 'add', args);
    case 'project:list': return projectCommand(io, 'list', args);
    case 'project:remove': return projectCommand(io, 'remove', args);
    case 'project:where': return projectCommand(io, 'where', args);
    case 'project:sync': return projectCommand(io, 'sync', args);
    case 'source:add': return sourceCommand(io, args);
    case 'status': return statusCommand(io, args);
    case 'statusline': return statuslineCommand(io, args);
    case 'doctor': return doctorCommand(io, args);
    case 'import': return importCommand(io, args);
    case 'export': return exportCommand(io, args);
  }
}

/** RES-111: only local files, so no command waits for its language. A session in the other environment is the same person. */
async function useTheirLanguage(env: Env): Promise<void> {
  const account = (await readAccountLocale(homedir(), env)) ?? (await readAccountLocale(homedir(), env === 'prod' ? 'qa' : 'prod')) ?? null;
  setLocale(chooseLocale(process.env, account, () => Intl.DateTimeFormat().resolvedOptions().locale));
}

async function main(): Promise<number> {
  await useTheirLanguage(process.argv.includes('qa') ? 'qa' : 'prod'); // before the arguments: a wrong use is explained too
  const args = parseArgs(process.argv.slice(2));
  if (!args.ok) { process.stderr.write(`${args.message}\n`); return 2; }
  const io = realIo(args.env);
  if (args.command === 'login') {
    const opened = async (): Promise<void> => {
      await refreshAccountLocale({ homeDir: homedir(), fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(HOOK_TIMEOUT_MS) }), now: () => new Date() }, args.env);
      await useTheirLanguage(args.env);
    };
    const result = await login(args.env, { ...io, opened });
    if (!result.ok) process.stderr.write(`${t().login.failed(result.error)}\n`);
    return result.ok ? 0 : 1;
  }
  if (args.command === 'hook:refresh') {
    await refreshCaches({ homeDir: homedir(), fetch: (url, init) => fetch(url, init), now: () => new Date(), timeoutMs: REFRESH_TIMEOUT_MS }, args.env, args.sources);
    return 0;
  }
  if (args.command === 'hook:stop') {
    // RES-041: never fails a stop; the worst case is no reminder.
    const out = await runStopHook(await hookInput(), { homeDir: homedir(), env: process.env, now: () => new Date() }).catch(() => '');
    if (out !== '') process.stdout.write(out);
    return 0;
  }
  if (args.command === 'install') {
    const home = homedir();
    return install({
      homeDir: home, env: process.env, print: io.print,
      // The skills ship next to the bundle: plugins/tarvik/skills for the plugin, skills/ in the npm package.
      skillsDir: join(dirname(fileURLToPath(import.meta.url)), '..', 'skills'),
      run: (command, cmdArgs) => new Promise((resolve) => {
        const child = spawnChild(command, cmdArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stdout.on('data', (d) => { output += String(d); });
        child.stderr.on('data', (d) => { output += String(d); });
        child.on('error', () => { resolve(null); });
        child.on('close', (code) => { resolve({ code: code ?? 1, output }); });
      }),
      loggedIn: async () => (await readCredentials(home, 'prod')) !== null,
    }, args.harness).catch((error: unknown) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); return 1; });
  }
  if (args.command === 'mcp') {
    // RES-055: stdout carries only JSON-RPC; anything else goes to stderr.
    await runMcpBridge({
      lines: createInterface({ input: process.stdin, crlfDelay: Infinity }),
      write: (line) => { process.stdout.write(`${line}\n`); },
      fetch: (url, init) => fetch(url, init),
      token: async () => { const t = await freshAccessToken(args.env, io).catch(() => ({ ok: false as const, error: 'unavailable' as const })); return t.ok ? t.token : { error: t.error }; },
    }, `${BASE_URLS[args.env].api}/mcp`, args.env, args.tenant);
    return 0;
  }
  if (args.command === 'logout') { await logout(args.env, io); await forgetAccountLocale(homedir(), args.env); io.print(t().login.closed); return 0; }
  if ('flags' in args) return runCommand(args.command, args);
  // Whatever happens, a session start never fails because of Tarvik: the worst case is starting without its context.
  const hook = await runSessionStartHook({ cwd: await hookCwd(), homeDir: homedir(), fetch: (url, init) => fetch(url, init), now: () => new Date(), timeoutMs: HOOK_TIMEOUT_MS, refreshLater })
    .catch(() => ({ stdout: '', exitCode: 0 as const }));
  if (hook.stdout !== '') process.stdout.write(hook.stdout);
  return hook.exitCode;
}

process.exitCode = await main();
