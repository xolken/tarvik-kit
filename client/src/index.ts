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
import { login, logout, type ClientIo } from './login.js';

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
    case 'source:add': return sourceCommand(io, args);
    case 'status': return statusCommand(io, args);
    case 'statusline': return statuslineCommand(io, args);
    case 'doctor': return doctorCommand(io, args);
    case 'import': return importCommand(io, args);
    case 'export': return exportCommand(io, args);
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.ok) { process.stderr.write(`${args.message}\n`); return 2; }
  const io = realIo(args.env);
  if (args.command === 'login') {
    const result = await login(args.env, io);
    if (!result.ok) process.stderr.write(`No se abrió la sesión: ${result.error}\n`);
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
  if (args.command === 'logout') { await logout(args.env, io); io.print('Sesión de Tarvik cerrada.'); return 0; }
  if ('flags' in args) return runCommand(args.command, args);
  // Whatever happens, a session start never fails because of Tarvik: the worst case is starting without its context.
  const hook = await runSessionStartHook({ cwd: await hookCwd(), homeDir: homedir(), fetch: (url, init) => fetch(url, init), now: () => new Date(), timeoutMs: HOOK_TIMEOUT_MS, refreshLater })
    .catch(() => ({ stdout: '', exitCode: 0 as const }));
  if (hook.stdout !== '') process.stdout.write(hook.stdout);
  return hook.exitCode;
}

process.exitCode = await main();
