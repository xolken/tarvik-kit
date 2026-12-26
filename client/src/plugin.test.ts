import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const PLUGIN = join(ROOT, 'plugins', 'tarvik');
const SKILLS = ['tarvik-capture', 'tarvik-recall', 'tarvik-rule', 'tarvik-ingest', 'tarvik-promote', 'tarvik-status'];
// The phrases the KB skills answered to: the agent must reach the same skill with the same words (spec V1a §7.2).
const TRIGGERS: Record<string, string[]> = {
  'tarvik-capture': ['recuerda', 'guarda esto', 'anota', 'no olvides', 'remember this', 'lembre disso'],
  'tarvik-recall': ['¿qué sabemos de', 'busca en mis notas', 'what do we know about', 'o que sabemos sobre'],
  'tarvik-rule': ['de ahora en adelante', 'siempre', 'nunca', 'from now on', 'daqui em diante'],
  'tarvik-ingest': ['documenta esto', 'ingesta', 'document this', 'documente isto'],
  'tarvik-promote': ['hazlo global', 'promueve', 'make it global', 'torne global'],
  'tarvik-status': ['¿cómo está el sistema?', 'estado', 'tarvik status', 'status do tarvik'],
};
const json = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, 'utf8'));
async function skill(name: string): Promise<{ meta: Record<string, string>; body: string }> {
  const text = await readFile(join(PLUGIN, 'skills', name, 'SKILL.md'), 'utf8');
  const [, front = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  return { meta: parse(front) as Record<string, string>, body };
}

describe('Claude Code plugin (RES-017)', () => {
  it('is listed in the repo marketplace and declares its hook and MCP server', async () => {
    expect(await json(join(ROOT, '.claude-plugin', 'marketplace.json'))).toMatchObject({ name: 'xolken-tarvik', plugins: [{ name: 'tarvik', source: './plugins/tarvik' }] });
    expect(await json(join(PLUGIN, '.claude-plugin', 'plugin.json'))).toMatchObject({ name: 'tarvik' });
    const hooks = JSON.stringify(await json(join(PLUGIN, 'hooks', 'hooks.json')));
    expect(hooks).toContain('${CLAUDE_PLUGIN_ROOT}/bin/tarvik\\" hook session-start');
    expect(hooks).toContain('${CLAUDE_PLUGIN_ROOT}/bin/tarvik\\" hook stop'); // capture reminder (RES-041)
    expect(await json(join(PLUGIN, '.mcp.json'))).toMatchObject({ mcpServers: { tarvik: { type: 'http', url: 'https://api.tarvik.co/mcp' } } });
  });

  it.each(SKILLS)('%s has a name, a description with its trigger phrases and the invariants', async (name) => {
    const { meta, body } = await skill(name);
    expect(meta['name']).toBe(name);
    for (const phrase of TRIGGERS[name] ?? []) expect(meta['description']?.toLowerCase()).toContain(phrase);
    expect(meta['description']?.length).toBeLessThanOrEqual(1024); // the limit of a skill's description
    expect(body).toContain('idioma en que la persona te habla'); // RES-111: one set of skills for the three languages
    expect(body).toContain('Nunca escribes vigente');
    expect(body).toContain('exclusiones');
    expect(body).not.toMatch(/Protecci[oó]n/);
    expect(body).toMatch(/tarvik_|tarvik /);
  });
});
