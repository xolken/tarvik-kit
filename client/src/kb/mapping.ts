import type { ImportNoteBody, RecordType } from '@tarvik/contract';

/** A note ready to import: the wire note of the contract, with its date in camelCase until it is sent. */
export type ImportNote = Omit<ImportNoteBody, 'valid_from'> & { validFrom: string | null };
import type { VaultNote } from './vault.js';

/** Which corpus each folder goes to; the longest folder prefix wins, anything else goes to `default`. */
export type ImportMap = { default: string; folders: Record<string, string> };

// Frontmatter `type` of a Markdown or Obsidian vault → Tarvik type.
const TYPE_BY_KB: Record<string, RecordType> = { gotcha: 'mistake', pattern: 'pattern', tool: 'playbook', decision: 'decision' };
const LINK = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
const HEADING = /^#{1,6}\s+(.+)$/m;

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String).filter((v) => v.trim() !== '') : typeof value === 'string' && value.trim() !== '' ? [value] : []);
const slugOf = (path: string): string => path.split('/').pop()?.replace(/\.md$/, '') ?? path;

function typeOf(note: VaultNote): RecordType {
  if (note.path.startsWith('_system/rules/')) return 'rule';
  if (slugOf(note.path) === '_card') return 'project_card';
  return TYPE_BY_KB[String(note.frontmatter['type'] ?? '')] ?? 'note';
}

function corpusOf(path: string, map: ImportMap): string {
  const folder = Object.keys(map.folders).filter((f) => path === f || path.startsWith(`${f}/`)).sort((a, b) => b.length - a.length)[0];
  return folder === undefined ? map.default : (map.folders[folder] ?? map.default);
}

function validFromOf(value: unknown): string | null {
  const raw = value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : null;
  if (raw === null) return null;
  const date = new Date(raw.length === 10 ? `${raw}T00:00:00.000Z` : raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toImportNote(note: VaultNote, map: ImportMap): ImportNote {
  const fm = note.frontmatter;
  const title = typeof fm['title'] === 'string' && fm['title'].trim() !== '' ? fm['title'].trim() : (HEADING.exec(note.body)?.[1]?.trim() ?? slugOf(note.path));
  return {
    path: note.path, corpus: corpusOf(note.path, map), type: typeOf(note), title, markdown: note.body,
    status: fm['status'] === 'superseded' ? 'superseded' : 'current', supersedes: asList(fm['supersedes']),
    links: [...new Set([...note.body.matchAll(LINK)].map((m) => (m[1] ?? '').trim()))], validFrom: validFromOf(fm['created']),
    provenance: asList(fm['sources']), tags: asList(fm['tags']), slug: slugOf(note.path),
  };
}

/** The notes of a vault, mapped to Tarvik; empty bodies are not knowledge. */
export function mapVault(notes: readonly VaultNote[], map: ImportMap): ImportNote[] {
  return notes.filter((n) => n.body.trim() !== '').map((n) => toImportNote(n, map));
}
