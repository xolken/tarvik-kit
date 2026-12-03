import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readVault } from './vault.js';

describe('readVault', () => {
  it('reads every note with its frontmatter and skips folders that are not knowledge', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kb-'));
    await mkdir(join(dir, 'gotchas'), { recursive: true });
    await mkdir(join(dir, '_templates'), { recursive: true });
    await mkdir(join(dir, '.obsidian'), { recursive: true });
    await writeFile(join(dir, 'gotchas', 'a.md'), '---\ntitle: "A"\nsources: ["atlas F2"]\n---\n# A\nCuerpo\n');
    await writeFile(join(dir, '_templates', 't.md'), '---\ntitle: T\n---\n');
    await writeFile(join(dir, '.obsidian', 'x.md'), 'x');
    const notes = await readVault(dir);
    expect(notes).toEqual([{ path: 'gotchas/a.md', frontmatter: { title: 'A', sources: ['atlas F2'] }, body: '# A\nCuerpo\n' }]);
  });

  it('keeps a note with broken frontmatter, with an empty frontmatter', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kb-'));
    await writeFile(join(dir, 'n.md'), '---\ntitle: [roto\n---\nCuerpo');
    expect(await readVault(dir)).toEqual([{ path: 'n.md', frontmatter: {}, body: 'Cuerpo' }]);
  });
});
