import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapVault, type ImportMap } from './mapping.js';
import { readVault } from './vault.js';

const FIXTURE = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'kb');
const PERSONAL: ImportMap = { default: 'personal', folders: { 'projects/atlas': 'atlas' } };

describe('mapVault', () => {
  it('maps every vault type to Tarvik and every folder to its corpus', async () => {
    const notes = mapVault(await readVault(FIXTURE), PERSONAL);
    expect(notes.map((n) => [n.path, n.corpus, n.type]).sort()).toEqual([
      ['_system/rules/infra.md', 'personal', 'rule'],
      ['_system/rules/testing.md', 'personal', 'rule'],
      ['gotchas/cloud-run-healthz.md', 'personal', 'mistake'],
      ['gotchas/pg-sslmode.md', 'personal', 'mistake'],
      ['gotchas/swiftpm.md', 'personal', 'mistake'],
      ['patterns/hexagonal-v1.md', 'personal', 'pattern'],
      ['patterns/hexagonal.md', 'personal', 'pattern'],
      ['projects/atlas/_card.md', 'atlas', 'project_card'],
      ['projects/atlas/decision-swift.md', 'atlas', 'decision'],
      ['projects/portal/_card.md', 'personal', 'project_card'],
      ['tools/dos-cuentas.md', 'personal', 'playbook'],
    ]);
  });

  it('carries title, status, supersedes, links, dates, provenance and tags', async () => {
    const notes = mapVault(await readVault(FIXTURE), PERSONAL);
    expect(notes.find((n) => n.path === 'gotchas/pg-sslmode.md')).toEqual({
      path: 'gotchas/pg-sslmode.md', corpus: 'personal', type: 'mistake', title: 'pg trata sslmode=require como verify-full',
      markdown: '# pg trata sslmode=require como verify-full\n\nVer también [[cloud-run-healthz]] y [[nota-que-no-existe]].\n', status: 'current', supersedes: [],
      links: ['cloud-run-healthz', 'nota-que-no-existe'], validFrom: '2026-11-30T00:00:00.000Z',
      provenance: ['despliegue del portal a QA'], tags: ['postgres', 'tls'], slug: 'pg-sslmode',
    });
    expect(notes.find((n) => n.slug === 'hexagonal')?.supersedes).toEqual(['hexagonal-v1']);
    expect(notes.find((n) => n.slug === 'hexagonal-v1')?.status).toBe('superseded');
    expect(notes.find((n) => n.path === '_system/rules/testing.md')?.title).toBe('Testing');
  });

  it('sends each folder to the corpus of its longest prefix', async () => {
    const notes = mapVault(await readVault(FIXTURE), { default: 'equipo', folders: { projects: 'proyectos', 'projects/portal': 'portal' } });
    expect(notes.filter((n) => n.path.startsWith('projects/')).map((n) => [n.path, n.corpus]).sort()).toEqual([
      ['projects/atlas/_card.md', 'proyectos'], ['projects/atlas/decision-swift.md', 'proyectos'], ['projects/portal/_card.md', 'portal'],
    ]);
  });

  it('reads back an export of the server as the same origin, body and status (RES-016 round trip, contract fixture)', async () => {
    // The server proves its export still writes these files (core exportFixture.test); here the kit proves it reads them.
    const exportDir = join(dirname(createRequire(import.meta.url).resolve('@tarvik/contract/package.json')), 'fixtures', 'export');
    const back = (await readVault(exportDir)).map((n) => ({ origin: n.frontmatter['origin_ref'] ?? null, status: String(n.frontmatter['status']), title: String(n.frontmatter['title']) }));
    expect(back.sort((a, b) => a.title.localeCompare(b.title))).toEqual([
      { origin: 'kb:projects/atlas/_card.md', status: 'superseded', title: 'Ficha de Atlas' },
      { origin: null, status: 'current', title: 'Healthz en Cloud Run' },
      { origin: 'kb:_system/rules/testing.md', status: 'current', title: 'Pruebas con base real' },
    ]);
    const card = (await readVault(exportDir)).find((n) => n.frontmatter['title'] === 'Ficha de Atlas');
    expect(card?.body).toContain('Niño, acción y ñandú');
  });
});
