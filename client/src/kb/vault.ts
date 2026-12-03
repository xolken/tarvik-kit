import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parse } from 'yaml';
export type VaultNote = { path: string; frontmatter: Record<string, unknown>; body: string };

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n?/;
// Not knowledge: Obsidian and git state, templates, the inbox, original sources (they enter as sources) and generated indexes.
const SKIPPED_DIRS = new Set(['_templates', '_inbox', '_sources']);
const SKIPPED_ROOT_FILES = new Set(['index.md', 'dashboard.md']);
const KNOWLEDGE_IN_SYSTEM = '_system/rules';

/** Every knowledge note of a file KB, sorted by path, with its frontmatter parsed. */
export async function readVault(root: string): Promise<VaultNote[]> {
  const paths = (await walk(root, root)).sort();
  return Promise.all(paths.map(async (path) => parseNote(path, await readFile(join(root, path), 'utf8'))));
}

async function walk(root: string, dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const full = join(dir, entry.name);
    const path = relative(root, full);
    if (entry.isDirectory()) return isKnowledgeDir(path, entry.name) ? walk(root, full) : [];
    return entry.name.endsWith('.md') && !SKIPPED_ROOT_FILES.has(path) && isKnowledgeFile(path) ? [path] : [];
  }));
  return nested.flat();
}

function isKnowledgeDir(path: string, name: string): boolean {
  if (name.startsWith('.') || SKIPPED_DIRS.has(name)) return false;
  return !path.startsWith('_system') || path === '_system' || path.startsWith(KNOWLEDGE_IN_SYSTEM);
}

const isKnowledgeFile = (path: string): boolean => !path.startsWith('_system/') || path.startsWith(`${KNOWLEDGE_IN_SYSTEM}/`);

function parseNote(path: string, text: string): VaultNote {
  const match = FRONT_MATTER.exec(text);
  return { path, frontmatter: match === null ? {} : parseFrontMatter(match[1] ?? ''), body: text.replace(FRONT_MATTER, '') };
}

function parseFrontMatter(raw: string): Record<string, unknown> {
  try {
    const value: unknown = parse(raw);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}; // narrowed to a plain object
  } catch {
    return {}; // a broken frontmatter keeps the note; the import report shows it without metadata
  }
}
