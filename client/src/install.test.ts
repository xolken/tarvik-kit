import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { install, withTarvikHooks, type InstallIo } from './install.js';

async function setup(over: { run?: InstallIo['run']; loggedIn?: boolean } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'tarvik-install-'));
  const skillsDir = await mkdtemp(join(tmpdir(), 'tarvik-skills-'));
  for (const name of ['tarvik-capture', 'tarvik-recall']) {
    await mkdir(join(skillsDir, name));
    await writeFile(join(skillsDir, name, 'SKILL.md'), `---\nname: ${name}\n---\n`);
  }
  const printed: string[] = [];
  const runs: string[][] = [];
  const io: InstallIo = {
    homeDir: home, env: {}, skillsDir, print: (l) => { printed.push(l); },
    run: over.run ?? (async (command, args) => { runs.push([command, ...args]); return { code: 0, output: '' }; }),
    loggedIn: async () => over.loggedIn ?? true,
  };
  return { home, io, printed, runs };
}

describe('tarvik install (RES-055)', () => {
  it('codex: copies the skills, writes both hooks and registers the MCP bridge', async () => {
    const { home, io, runs, printed } = await setup();
    expect(await install(io, 'codex')).toBe(0);
    expect(await readFile(join(home, '.agents/skills/tarvik-capture/SKILL.md'), 'utf8')).toContain('tarvik-capture');
    const hooks = JSON.parse(await readFile(join(home, '.codex/hooks.json'), 'utf8')) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    expect(hooks.hooks['SessionStart']?.[0]?.hooks[0]?.command).toBe('tarvik hook session-start');
    expect(hooks.hooks['Stop']?.[0]?.hooks[0]?.command).toBe('tarvik hook stop');
    expect(runs).toContainEqual(['codex', 'mcp', 'add', 'tarvik', '--', 'tarvik', 'mcp']);
    expect(printed.join('\n')).toContain('/hooks');
  });

  it('codex: installing twice keeps one Tarvik hook per event and the person\'s own hooks', async () => {
    const { home, io } = await setup();
    await mkdir(join(home, '.codex'));
    await writeFile(join(home, '.codex/hooks.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say listo' }] }] } }));
    await install(io, 'codex');
    await install(io, 'codex');
    const hooks = JSON.parse(await readFile(join(home, '.codex/hooks.json'), 'utf8')) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    expect(hooks.hooks['Stop']?.flatMap((g) => g.hooks.map((h) => h.command))).toEqual(['say listo', 'tarvik hook stop']);
    expect(hooks.hooks['SessionStart']).toHaveLength(1);
  });

  it('codex: without the codex CLI, tells how to register the MCP', async () => {
    const { io, printed } = await setup({ run: async () => null });
    await install(io, 'codex');
    expect(printed.join('\n')).toContain('codex mcp add tarvik -- tarvik mcp');
  });

  it('opencode: writes the plugin and keeps an MCP named tarvik that already exists', async () => {
    const { home, io, runs, printed } = await setup({ loggedIn: false });
    await mkdir(join(home, '.config/opencode'), { recursive: true });
    await writeFile(join(home, '.config/opencode/opencode.jsonc'), '{ "skills": ["~/Projects/tarvik-kit/plugins/tarvik/skills"], "mcp": { "servers": { "tarvik": { "type": "remote" } } } }');
    await install(io, 'opencode');
    expect(await readFile(join(home, '.config/opencode/plugins/tarvik/index.js'), 'utf8')).toContain('createTarvikPlugin');
    expect(runs).toEqual([]);
    const text = printed.join('\n');
    expect(text).toContain('ya tiene un MCP llamado `tarvik`');
    expect(text).toContain('tarvik login');
    expect(text).toContain('quita esa ruta');
  });

  it('opencode: registers the MCP bridge when there is none', async () => {
    const { io, runs } = await setup();
    await install(io, 'opencode');
    expect(runs).toEqual([['opencode', 'mcp', 'add', 'tarvik', '--global', '--', 'tarvik', 'mcp']]);
  });

  it('merges hooks without touching other keys', () => {
    expect(withTarvikHooks({ version: 1 } as never, { Stop: { hooks: [{ type: 'command', command: 'tarvik hook stop' }] } })).toEqual({ version: 1, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'tarvik hook stop' }] }] } });
  });
});
