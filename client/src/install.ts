import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OPENCODE_PLUGIN } from './harness/opencodePlugin.js';

/**
 * `tarvik install <harness>` (RES-055): sets up Tarvik in another coding agent at the user level, with the CLI from npm as the
 * only moving part. Shared by every harness: the skills go to ~/.agents/skills, which Codex and OpenCode read natively.
 * - codex: SessionStart and Stop hooks in ~/.codex/hooks.json (same output as Claude Code) and the MCP as `tarvik mcp`.
 * - opencode: a plugin for the context and the capture reminder, and the MCP as `tarvik mcp` unless one named tarvik exists.
 * Installing again replaces what Tarvik wrote and keeps everything else.
 */
export const HARNESSES = ['codex', 'opencode'] as const;
export type Harness = (typeof HARNESSES)[number];

export type InstallIo = {
  homeDir: string;
  env: Record<string, string | undefined>;
  /** The skills that ship with this CLI (next to the bundle). */
  skillsDir: string;
  print: (line: string) => void;
  /** Runs a harness's own CLI; null when it is not installed. */
  run: (command: string, args: string[]) => Promise<{ code: number; output: string } | null>;
  loggedIn: () => Promise<boolean>;
};

const HOOK_COMMAND = /^tarvik hook /;
type HookHandler = { type?: string; command?: string; timeout?: number };
type HookGroup = { matcher?: string; hooks?: HookHandler[] };
type HooksFile = { hooks?: Record<string, HookGroup[]> } & Record<string, unknown>;

async function readJson(path: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, 'utf8')) as unknown; } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw new Error(`No pude leer ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Copies the tarvik-* skills, replacing earlier copies, and returns their names. */
export async function installSkills(io: InstallIo): Promise<string[]> {
  const target = join(io.homeDir, '.agents', 'skills');
  await mkdir(target, { recursive: true });
  const names = (await readdir(io.skillsDir, { withFileTypes: true })).filter((d) => d.isDirectory() && d.name.startsWith('tarvik-')).map((d) => d.name).sort();
  for (const name of names) {
    await rm(join(target, name), { recursive: true, force: true });
    await cp(join(io.skillsDir, name), join(target, name), { recursive: true });
  }
  return names;
}

/** Merges Tarvik's hooks into a Claude-Code-shaped hooks file: drops the earlier Tarvik handlers and keeps the person's own. */
export function withTarvikHooks(file: HooksFile | null, wanted: Record<string, HookGroup>): HooksFile {
  const base: HooksFile = file ?? {};
  const hooks: Record<string, HookGroup[]> = {};
  for (const [event, groups] of Object.entries(base.hooks ?? {})) {
    const kept = groups.map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !HOOK_COMMAND.test(h.command ?? '')) })).filter((g) => g.hooks.length > 0);
    if (kept.length > 0) hooks[event] = kept;
  }
  for (const [event, group] of Object.entries(wanted)) hooks[event] = [...(hooks[event] ?? []), group];
  return { ...base, hooks };
}

async function installCodex(io: InstallIo): Promise<string[]> {
  const codexHome = io.env['CODEX_HOME'] ?? join(io.homeDir, '.codex');
  const path = join(codexHome, 'hooks.json');
  const merged = withTarvikHooks((await readJson(path)) as HooksFile | null, {
    SessionStart: { matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: 'tarvik hook session-start', timeout: 10 }] },
    Stop: { hooks: [{ type: 'command', command: 'tarvik hook stop', timeout: 5 }] },
  });
  await mkdir(codexHome, { recursive: true });
  await writeFile(path, `${JSON.stringify(merged, null, 2)}\n`);
  io.print(`Hooks de arranque y cierre en ${path}.`);
  const steps = ['Abre Codex y aprueba los dos hooks de Tarvik con `/hooks`: Codex no ejecuta un hook nuevo hasta que lo apruebas.'];
  await io.run('codex', ['mcp', 'remove', 'tarvik']);
  const added = await io.run('codex', ['mcp', 'add', 'tarvik', '--', 'tarvik', 'mcp']);
  if (added?.code === 0) io.print('MCP `tarvik` en Codex, con tu sesión del CLI (`tarvik mcp`).');
  else steps.push('Registra el MCP: `codex mcp add tarvik -- tarvik mcp`.');
  return steps;
}

async function installOpencode(io: InstallIo): Promise<string[]> {
  const dir = join(io.homeDir, '.config', 'opencode');
  const plugin = join(dir, 'plugins', 'tarvik', 'index.js');
  await mkdir(join(dir, 'plugins', 'tarvik'), { recursive: true });
  await writeFile(plugin, OPENCODE_PLUGIN);
  io.print(`Plugin de contexto y recordatorio de captura en ${plugin}.`);
  const steps: string[] = [];
  const configs = await Promise.all(['opencode.jsonc', 'opencode.json'].map((f) => readFile(join(dir, f), 'utf8').catch(() => '')));
  if (configs.some((text) => /"tarvik"\s*:/.test(text))) {
    io.print('OpenCode ya tiene un MCP llamado `tarvik`: lo dejo como está.');
  } else {
    const added = await io.run('opencode', ['mcp', 'add', 'tarvik', '--global', '--', 'tarvik', 'mcp']);
    if (added?.code === 0) io.print('MCP `tarvik` en OpenCode, con tu sesión del CLI (`tarvik mcp`).');
    else steps.push('Registra el MCP: `opencode mcp add tarvik --global -- tarvik mcp`.');
  }
  if (configs.some((text) => text.includes('tarvik-kit/plugins/tarvik/skills'))) {
    steps.push('Tu configuración de OpenCode también carga las skills desde una copia del repo `tarvik-kit`: quita esa ruta de `skills` para no tenerlas dos veces.');
  }
  steps.push('Reinicia OpenCode para que cargue el plugin.');
  return steps;
}

export async function install(io: InstallIo, harness: Harness): Promise<number> {
  const skills = await installSkills(io);
  io.print(`Skills en ${join(io.homeDir, '.agents', 'skills')}: ${skills.join(', ')}.`);
  const steps = harness === 'codex' ? await installCodex(io) : await installOpencode(io);
  if (!(await io.loggedIn())) steps.unshift('Inicia sesión: `tarvik login`.');
  io.print('');
  io.print(steps.length === 0 ? 'Listo.' : 'Falta:');
  steps.forEach((step, i) => { io.print(`${i + 1}. ${step}`); });
  return 0;
}
