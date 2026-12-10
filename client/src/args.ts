import type { Env } from './credentials.js';
import { SLUG, type Source } from './projects.js';
import { HARNESSES, type Harness } from './install.js';

export type Command = 'login' | 'logout' | 'hook:session-start' | 'hook:stop' | 'hook:refresh' | 'mcp';
/** V1a commands (spec §7.3): flags with values, boolean switches and positionals. */
export type GenericCommand = 'project:add' | 'project:list' | 'project:remove' | 'project:where' | 'project:sync' | 'source:add' | 'status' | 'statusline' | 'doctor' | 'import' | 'export';
const GENERIC: Record<string, GenericCommand> = {
  'project add': 'project:add', 'project list': 'project:list', 'project remove': 'project:remove', 'project where': 'project:where', 'project sync': 'project:sync', 'source add': 'source:add',
  status: 'status', statusline: 'statusline', doctor: 'doctor', import: 'import', export: 'export',
};
const SWITCHES = new Set(['dry-run', 'verify', 'json']);
export type ParsedArgs =
  | { ok: true; command: Exclude<Command, 'hook:refresh' | 'mcp'>; env: Env }
  | { ok: true; command: 'mcp'; env: Env; tenant: string | null }
  | { ok: true; command: 'install'; env: Env; harness: Harness }
  | { ok: true; command: 'hook:refresh'; env: Env; sources: Source[] }
  | { ok: true; command: GenericCommand; env: Env; flags: Record<string, string>; switches: string[]; positional: string[] };
export const USAGE = [
  'Uso: tarvik login|logout [--env qa|prod]', 'tarvik hook session-start|stop', 'tarvik mcp [--tenant <t>]', 'tarvik install codex|opencode', 'tarvik project add|list|remove|sync', 'tarvik source add <archivo> --tenant <t>',
  'tarvik import <carpeta> --tenant <t> --map <map.json> --authority <texto> [--dry-run|--verify]', 'tarvik export --tenant <t> --out <archivo.zip>',
  'tarvik status [--json]', 'tarvik statusline', 'tarvik doctor',
].join('  ·  ');

function commandOf(first: string | undefined, second: string | undefined): Command | null {
  if (first === 'login' || first === 'logout' || first === 'mcp') return first;
  if (first === 'hook' && second === 'session-start') return 'hook:session-start';
  if (first === 'hook' && second === 'stop') return 'hook:stop';
  if (first === 'hook' && second === 'refresh') return 'hook:refresh';
  return null;
}

const valueOf = (argv: readonly string[], name: string): string | undefined => {
  const at = argv.indexOf(name);
  return at === -1 ? undefined : argv[at + 1];
};

export function parseArgs(argv: readonly string[]): ParsedArgs | { ok: false; message: string } {
  if (argv[0] === 'install') {
    const harness = HARNESSES.find((h) => h === argv[1]);
    return harness === undefined ? { ok: false, message: `Harness: ${HARNESSES.join(' | ')}. ${USAGE}` } : { ok: true, command: 'install', env: 'prod', harness };
  }
  const generic = GENERIC[`${argv[0] ?? ''} ${argv[1] ?? ''}`] ?? GENERIC[argv[0] ?? ''];
  if (generic !== undefined) return parseGeneric(generic, argv.slice(generic.includes(':') ? 2 : 1));
  const command = commandOf(argv[0], argv[1]);
  if (command === null) return { ok: false, message: USAGE };
  const env = valueOf(argv, '--env') ?? 'prod';
  if (env !== 'qa' && env !== 'prod') return { ok: false, message: USAGE };
  if (command === 'mcp') {
    const tenant = valueOf(argv, '--tenant') ?? null;
    return tenant === null || SLUG.test(tenant) ? { ok: true, command, env, tenant } : { ok: false, message: USAGE };
  }
  if (command === 'hook:refresh') {
    const sources = parseSources(valueOf(argv, '--sources') ?? '[]');
    return sources === null ? { ok: false, message: USAGE } : { ok: true, command, env, sources };
  }
  return { ok: true, command, env };
}

function parseSources(raw: string): Source[] | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return null;
    const sources = value.map((v: unknown) => ({ tenant: typeof v === 'object' && v !== null ? Reflect.get(v, 'tenant') : undefined, corpus: typeof v === 'object' && v !== null ? Reflect.get(v, 'corpus') : undefined }));
    const valid = sources.every((s) => typeof s.corpus === 'string' && SLUG.test(s.corpus) && (s.tenant === null || (typeof s.tenant === 'string' && SLUG.test(s.tenant))));
    return valid ? (sources as Source[]) : null; // every entry was checked just above
  } catch {
    return null;
  }
}

function parseGeneric(command: GenericCommand, rest: readonly string[]): ParsedArgs | { ok: false; message: string } {
  const flags: Record<string, string> = {};
  const switches: string[] = [];
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? '';
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    const name = arg.slice(2);
    if (SWITCHES.has(name)) { switches.push(name); continue; }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) return { ok: false, message: `--${name} necesita un valor. ${USAGE}` };
    flags[name] = value;
    i += 1;
  }
  const { env = 'prod', ...others } = flags;
  if (env !== 'qa' && env !== 'prod') return { ok: false, message: USAGE };
  return { ok: true, command, env, flags: others, switches, positional };
}
