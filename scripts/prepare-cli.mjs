// Prepares the @tarvik/cli npm package (RES-055): the same bundle the Claude Code plugin carries, plus the skills, which
// `tarvik install` copies into each harness. Run by `npm pack` / `npm publish` in client/.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const client = join(root, 'client');
const plugin = JSON.parse(readFileSync(join(root, 'plugins/tarvik/.claude-plugin/plugin.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(client, 'package.json'), 'utf8'));
if (pkg.version !== plugin.version) throw new Error(`@tarvik/cli ${pkg.version} != plugin ${plugin.version}: they ship together`);
rmSync(join(client, 'dist'), { recursive: true, force: true });
rmSync(join(client, 'skills'), { recursive: true, force: true });
mkdirSync(join(client, 'dist'), { recursive: true });
cpSync(join(root, 'plugins/tarvik/bin/tarvik.mjs'), join(client, 'dist/tarvik.mjs'));
cpSync(join(root, 'plugins/tarvik/skills'), join(client, 'skills'), { recursive: true });
