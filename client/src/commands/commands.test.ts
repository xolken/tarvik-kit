import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { saveCredentials } from '../credentials.js';
import { readProjectMap } from '../projects.js';
import type { CommandIo } from './io.js';
import { doctorCommand } from './doctor.js';
import { exportCommand } from './export.js';
import { importCommand } from './importKb.js';
import { projectCommand } from './project.js';
import { sourceCommand } from './source.js';
import { statuslineCommand } from './statusline.js';
import { statusCommand } from './status.js';

describe('tarvik status', () => {
  it('asks the health of every source of the folder and keeps the totals for the status line', async () => {
    const health = (awaiting: number) => ({ proposals_awaiting: awaiting, provisionals_expiring: 1, provisionals_expired: 0, open_contradictions: 0, unresolved_links: [], duplicate_titles: [], stale_cards: [], vertex_spend_usd: 1, vertex_ceiling_usd: 10 });
    const { home, io, calls, lines } = await setup((c) => Response.json(health(c.tenant === 'xolken' ? 2 : 1)));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    const map = { env: 'prod', default: [{ tenant: 'ana', corpus: 'personal' }], paths: [{ prefix: '~/Projects/portal', sources: [{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }] }] };
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify(map));
    expect(await statusCommand(io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(0);
    expect(calls.map((c) => [c.tenant, c.url]).sort()).toEqual([['ana', 'https://api.tarvik.co/v1/health-report?corpus=personal'], ['xolken', 'https://api.tarvik.co/v1/health-report?corpus=portal']]);
    expect(lines.join('\n')).toContain('xolken/portal: 2 en la cola');
    expect(JSON.parse(await readFile(join(home, '.config', 'tarvik', 'cache', 'prod', 'health.json'), 'utf8'))).toMatchObject({ proposals_awaiting: 3, provisionals_expiring: 2 });
  });

  it('shows the organization\'s AI spend and the pause, never the environment\'s ceiling (Tarvik V2 1.5)', async () => {
    const health = { proposals_awaiting: 0, provisionals_expiring: 0, provisionals_expired: 0, open_contradictions: 0, unresolved_links: [], duplicate_titles: [], stale_cards: [], tenant_spend_usd: 2.5, spend_paused: true, vertex_spend_usd: 2.5 };
    const { home, io, lines } = await setup(() => Response.json(health));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ env: 'prod', default: [{ tenant: 'xolken', corpus: 'portal' }], paths: [] }));
    expect(await statusCommand(io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(0);
    expect(lines.join('\n')).toContain('IA de la organización US$2.50 este mes · en pausa por el límite del servicio');
    expect(lines.join('\n')).not.toContain('Vertex');
    expect(lines.join('\n')).not.toContain('undefined');
  });
});

const FIXTURE = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'kb');
const NOW = new Date('2026-12-03T15:00:00.000Z');
type Call = { url: string; method: string; tenant: string | null; body: unknown };

/** JSON bodies as values; the token endpoint's form bodies stay text. */
const jsonOrText = (raw: string): unknown => { try { return JSON.parse(raw) as unknown; } catch { return raw; } };

async function setup(respond: (call: Call) => Response = () => Response.json({})) {
  const home = await mkdtemp(join(tmpdir(), 'tarvik-cmd-'));
  await saveCredentials(home, 'prod', { accessToken: 'tok', refreshToken: 'r', expiresAt: '2026-12-03T16:00:00.000Z', savedAt: NOW.toISOString() });
  const calls: Call[] = [];
  const lines: string[] = [];
  const io: CommandIo = {
    homeDir: home, cwd: join(home, 'Projects', 'portal'), now: () => NOW, print: (l) => { lines.push(l); },
    fetch: async (url, init) => {
      const raw = init?.body;
      const call = { url: String(url), method: init?.method ?? 'GET', tenant: new Headers(init?.headers).get('tarvik-tenant'), body: typeof raw === 'string' ? jsonOrText(raw) : raw ?? null };
      calls.push(call);
      return respond(call);
    },
  };
  return { home, io, calls, lines };
}
const mapFile = async (home: string) => {
  const path = join(home, 'map.json');
  await writeFile(path, JSON.stringify({ default: 'personal', folders: { 'projects/atlas': 'atlas' } }));
  return path;
};

describe('tarvik import', () => {
  it('imports in batches with the tenant header, then sends every link and prints the report', async () => {
    const { home, io, calls, lines } = await setup((c) => (c.url.endsWith('/links')
      ? Response.json({ linked: 1, unresolved_links: [{ from: 'gotchas/pg-sslmode.md', target: 'nota-que-no-existe' }] })
      : Response.json({ import_id: 'imp_1', imported: ['x'], skipped: [] })));
    const code = await importCommand(io, { env: 'prod', positional: [FIXTURE], flags: { tenant: 'ana', map: await mapFile(home), authority: 'Ana Torres', batch: '4' }, switches: [] });
    expect(code).toBe(0);
    const batches = calls.filter((c) => c.url.endsWith('/v1/imports'));
    expect(batches.map((b) => (b.body as { notes: unknown[] }).notes.length)).toEqual([4, 4, 3]);
    expect(batches.every((b) => b.tenant === 'ana')).toBe(true);
    expect((batches[1]?.body as { import_id?: string }).import_id).toBe('imp_1');
    expect(calls.at(-1)?.url).toBe('https://api.tarvik.co/v1/imports/imp_1/links');
    expect(lines.join('\n')).toContain('nota-que-no-existe');
  });

  it('dry run lists the notes the policy would skip by path only', async () => {
    const { home, io, calls, lines } = await setup(() => Response.json({ import_id: 'imp_x', imported: [], skipped: [{ path: 'gotchas/swiftpm.md', reason: 'policy_blocked' }] }));
    const code = await importCommand(io, { env: 'prod', positional: [FIXTURE], flags: { tenant: 'ana', map: await mapFile(home), authority: 'S' }, switches: ['dry-run'] });
    expect(code).toBe(0);
    expect(calls.every((c) => c.url.includes('dry_run=true'))).toBe(true);
    expect(lines.join('\n')).toContain('gotchas/swiftpm.md · policy_blocked');
  });

  it('verify exits 1 when a note is not in Tarvik as it is in the KB', async () => {
    const { home, io } = await setup((c) => Response.json({ import_id: 'imp_x', imported: ['gotchas/swiftpm.md'],
      skipped: ((c.body as { notes: { path: string }[] }).notes).filter((n) => n.path !== 'gotchas/swiftpm.md').map((n) => ({ path: n.path, reason: 'already_imported' })) }));
    expect(await importCommand(io, { env: 'prod', positional: [FIXTURE], flags: { tenant: 'ana', map: await mapFile(home), authority: 'S' }, switches: ['verify'] })).toBe(1);
  });

  it('verify exits 0 when every note is already there', async () => {
    const { home, io } = await setup((c) => Response.json({ import_id: 'imp_x', imported: [], skipped: ((c.body as { notes: { path: string }[] }).notes).map((n) => ({ path: n.path, reason: 'already_imported' })) }));
    expect(await importCommand(io, { env: 'prod', positional: [FIXTURE], flags: { tenant: 'ana', map: await mapFile(home), authority: 'S' }, switches: ['verify'] })).toBe(0);
  });
});

describe('tarvik project', () => {
  it('final review I2: add in a subfolder of a repository, or outside one under a dotfiles repo, saves no remote', async () => {
    const { home, io } = await setup();
    await mkdir(join(home, '.git'), { recursive: true });
    await writeFile(join(home, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:simon/dotfiles.git\n');
    await mkdir(join(home, 'Projects', 'portal'), { recursive: true });
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    const saved = JSON.parse(await readFile(join(home, '.config', 'tarvik', 'projects.json'), 'utf8')) as { paths: { remote?: string }[] };
    expect(saved.paths[0]?.remote).toBeUndefined();
  });

  it('final review: editing an entry keeps its place in the map', async () => {
    const { home, io } = await setup();
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'otro', path: '~/Projects/otro' }, switches: [] });
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'extra' }, switches: [] });
    const saved = JSON.parse(await readFile(join(home, '.config', 'tarvik', 'projects.json'), 'utf8')) as { paths: { prefix: string }[] };
    expect(saved.paths.map((p) => p.prefix)).toEqual(['~/Projects/portal', '~/Projects/otro']);
  });

  it('RES-091: add inside a git repository saves its remote, and where finds it from another path', async () => {
    const { home, io, lines } = await setup();
    await mkdir(join(home, 'Projects', 'portal', '.git'), { recursive: true });
    await writeFile(join(home, 'Projects', 'portal', '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:Xolken/Portal.git\n');
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    const saved = JSON.parse(await readFile(join(home, '.config', 'tarvik', 'projects.json'), 'utf8')) as { paths: { prefix: string; remote?: string }[] };
    expect(saved.paths).toEqual([{ prefix: '~/Projects/portal', sources: [{ tenant: 'xolken', corpus: 'portal' }], remote: 'github.com/xolken/portal' }]);
    const elsewhere = join(home, 'dev', 'portal-clone');
    await mkdir(join(elsewhere, '.git'), { recursive: true });
    await writeFile(join(elsewhere, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/xolken/portal\n');
    await projectCommand({ ...io, cwd: elsewhere }, 'where', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(JSON.parse(lines.at(-1) ?? '{}')).toMatchObject({ mapped: true, sources: [{ tenant: 'xolken', corpus: 'portal' }] });
  });

  it('tells the skills where this folder reads from and where captures go', async () => {
    const { home, io, lines } = await setup();
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    await projectCommand(io, 'where', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(JSON.parse(lines.at(-1) ?? '{}')).toEqual({ env: 'prod', mapped: true, sources: [{ tenant: 'xolken', corpus: 'portal' }], capture: { tenant: 'xolken', corpus: 'portal' }, personal: null });
    expect(home).not.toBe('');
  });

  it('reads the repo file like the session start does: a partner with no map captures where the repo says (team install)', async () => {
    const { home, io, lines } = await setup();
    await mkdir(join(home, 'Projects', 'portal', '.claude'), { recursive: true });
    await writeFile(join(home, 'Projects', 'portal', '.claude', 'tarvik.json'), '{ "tenant": "xolken", "corpus": "portal" }');
    await projectCommand(io, 'where', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(JSON.parse(lines.at(-1) ?? '{}')).toEqual({ env: 'prod', mapped: true, sources: [{ tenant: 'xolken', corpus: 'portal' }], capture: { tenant: 'xolken', corpus: 'portal' }, personal: null });
  });

  it('never invents a personal tenant: without a map the default stays empty until --default names one (team install)', async () => {
    const { home, io } = await setup();
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    expect((await readProjectMap(home))?.default).toEqual([]);
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal', default: 'xolken/xolken' }, switches: [] });
    expect((await readProjectMap(home))?.default).toEqual([{ tenant: 'xolken', corpus: 'xolken' }]);
  });

  it('adds, lists and removes the current folder', async () => {
    const { home, io, lines } = await setup();
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    expect((await readProjectMap(home))?.paths).toEqual([{ prefix: '~/Projects/portal', sources: [{ tenant: 'xolken', corpus: 'portal' }] }]);
    await projectCommand(io, 'list', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(lines.join('\n')).toContain('~/Projects/portal → xolken/portal · captura → xolken/portal');
    await projectCommand(io, 'remove', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect((await readProjectMap(home))?.paths).toEqual([]);
  });
});

describe('tarvik project and the account (RES-069)', () => {
  const MAP = { env: 'prod', default: [], paths: [{ prefix: '~/Projects/portal', sources: [{ tenant: 'xolken', corpus: 'portal' }] }] };

  it('uploads the map after a change with If-Match * the first time and the saved ETag after, without a tenant', async () => {
    const seen: (string | null)[] = [];
    const { io, calls } = await setup(() => new Response('{}', { status: 200, headers: { etag: '"t1"' } }));
    const recorded = io.fetch;
    io.fetch = async (url, init) => { seen.push(new Headers(init?.headers).get('if-match')); return recorded(url, init); };
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    await projectCommand(io, 'remove', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(calls.map((c) => [c.method, c.url, c.tenant])).toEqual([['PUT', 'https://api.tarvik.co/v1/me/projects', null], ['PUT', 'https://api.tarvik.co/v1/me/projects', null]]);
    expect(seen).toEqual(['*', '"t1"']);
    expect(calls[0]?.body).toEqual(MAP);
  });

  it('keeps the local change and says how to recover when another computer saved first', async () => {
    const { home, io, lines } = await setup(() => new Response('{}', { status: 409 }));
    await projectCommand(io, 'add', { env: 'prod', positional: [], flags: { tenant: 'xolken', corpus: 'portal' }, switches: [] });
    expect((await readProjectMap(home))?.paths).toHaveLength(1);
    expect(lines.join('\n')).toContain('tarvik project sync');
  });

  it('sync brings the account map and replaces the local one', async () => {
    const { home, io, lines } = await setup(() => Response.json(MAP, { headers: { etag: '"t2"' } }));
    expect(await projectCommand(io, 'sync', { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(0);
    expect(await readProjectMap(home)).toEqual(MAP);
    expect(lines).toEqual(['Mapa de proyectos traído de tu cuenta.']);
  });

  it('sync uploads this computer map when the account has none', async () => {
    const { home, io, calls } = await setup((c) => (c.method === 'GET' ? new Response('{}', { status: 404 }) : new Response('{}', { status: 200, headers: { etag: '"t3"' } })));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify(MAP));
    expect(await projectCommand(io, 'sync', { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(0);
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT']);
  });

  it('never replaces the local map with one the kit cannot read', async () => {
    const { home, io } = await setup(() => Response.json({ env: 'staging' }, { headers: { etag: '"t4"' } }));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify(MAP));
    await projectCommand(io, 'sync', { env: 'prod', positional: [], flags: {}, switches: [] });
    expect(await readProjectMap(home)).toEqual(MAP);
  });
});

describe('tarvik source add and export', () => {
  it('uploads a source as multipart with the tenant and prints its id', async () => {
    const { home, io, calls, lines } = await setup(() => Response.json({ source_id: 'src_9', deduplicated: false }, { status: 201 }));
    const file = join(home, 'guía.pdf');
    await writeFile(file, 'pdf');
    expect(await sourceCommand(io, { env: 'prod', positional: [file], flags: { tenant: 'ana' }, switches: [] })).toBe(0);
    expect(calls[0]).toMatchObject({ url: 'https://api.tarvik.co/v1/sources', method: 'POST', tenant: 'ana' });
    expect(lines).toEqual(['src_9']);
  });

  it('writes the export zip', async () => {
    const { home, io } = await setup(() => new Response(new Uint8Array([80, 75, 3, 4]), { headers: { 'content-type': 'application/zip' } }));
    const out = join(home, 'out.zip');
    expect(await exportCommand(io, { env: 'prod', positional: [], flags: { tenant: 'ana', out }, switches: [] })).toBe(0);
    expect([...(await readFile(out))]).toEqual([80, 75, 3, 4]);
  });
});

describe('session hints (V2 2.1)', () => {
  const args = { env: 'prod' as const, positional: [], flags: {}, switches: [] };
  it('says the authorization expired when the credentials exist but the refresh is refused', async () => {
    const { home, io, lines } = await setup((c) => (c.url.endsWith('/oauth2/token') ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({})));
    await saveCredentials(home, 'prod', { accessToken: 'tok', refreshToken: 'r-gone', expiresAt: '2026-12-03T14:00:00.000Z', savedAt: NOW.toISOString() });
    await writeFile(join(home, 'f.txt'), 'x');
    expect(await sourceCommand(io, { ...args, positional: [join(home, 'f.txt')], flags: { tenant: 'ana' } })).toBe(1);
    expect(lines).toEqual(['La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.']);
  });

  it('keeps «no hay sesión» when there are no credentials', async () => {
    const { io, lines } = await setup();
    const fresh = await mkdtemp(join(tmpdir(), 'tarvik-empty-'));
    expect(await exportCommand({ ...io, homeDir: fresh }, { ...args, flags: { tenant: 'ana', out: join(fresh, 'x.zip') } })).toBe(1);
    expect(lines).toEqual(['No hay sesión de Tarvik: corre `tarvik login`.']);
  });

  it('tarvik project sync says the authorization expired', async () => {
    const { home, io, lines } = await setup((c) => (c.url.endsWith('/oauth2/token') ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({})));
    await saveCredentials(home, 'qa', { accessToken: 'tok', refreshToken: 'r-sync', expiresAt: '2026-12-03T14:00:00.000Z', savedAt: NOW.toISOString() });
    expect(await projectCommand(io, 'sync', { ...args, env: 'qa' })).toBe(1);
    expect(lines).toEqual(['La autorización de Tarvik venció: corre `tarvik login --env qa` para volver a autorizar.']);
  });
});

describe('a refusal without `reason`: generic, with the status and the detail, never read as English text (RES-078)', () => {
  const args = { env: 'prod' as const, positional: [], flags: {}, switches: [] };
  const problem = (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) =>
    Response.json({ type: `https://tarvik.co/errors/${code}`, title: 'x', status, code, detail, ...extra }, { status, headers: { 'content-type': 'application/problem+json' } });

  it('commands print «<acción>: <status> · <detail>» even for a detail the kit used to recognise', async () => {
    const closed = await setup(() => problem(401, 'unauthenticated', 'Sessions closed by the organization; authorize again'));
    expect(await exportCommand(closed.io, { ...args, flags: { tenant: 'ana', out: join(closed.home, 'x.zip') } })).toBe(1);
    expect(closed.lines).toEqual(['No se exportó: 401 · Sessions closed by the organization; authorize again']);

    const several = await setup(() => problem(401, 'unauthenticated', 'Tarvik-Tenant header required', { tenants: ['ana', 'xolken'] }));
    await writeFile(join(several.home, 'f.txt'), 'x');
    expect(await sourceCommand(several.io, { ...args, positional: [join(several.home, 'f.txt')], flags: {} })).toBe(1);
    expect(several.lines).toEqual(['No se subió la fuente: 401 · Tarvik-Tenant header required']);

    const batch = await setup(() => problem(401, 'unauthenticated', 'Missing or invalid API key'));
    expect(await importCommand(batch.io, { ...args, positional: [FIXTURE], flags: { tenant: 'xolken', map: await mapFile(batch.home), authority: 'Ana' } })).toBe(1);
    expect(batch.lines).toEqual(['La importación falló en el lote 1: 401 · Missing or invalid API key']);

    const forbidden = await setup(() => problem(403, 'insufficient_scope', 'The key cannot export'));
    expect(await exportCommand(forbidden.io, { ...args, flags: { tenant: 'ana', out: join(forbidden.home, 'x.zip') } })).toBe(1);
    expect(forbidden.lines).toEqual(['No se exportó: 403 · The key cannot export']);

    const bare = await setup(() => new Response('upstream', { status: 502 }));
    expect(await exportCommand(bare.io, { ...args, flags: { tenant: 'ana', out: join(bare.home, 'x.zip') } })).toBe(1);
    expect(bare.lines).toEqual(['No se exportó: 502']);
  });

  it('status reports a source it could not read and exits 1, a 401 included, and goes on with the others', async () => {
    const { home, io, lines } = await setup((c) => (c.tenant === 'xolken' ? problem(401, 'unauthenticated', 'Missing or invalid API key') : problem(404, 'corpus_not_found', 'No corpus personal')));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ env: 'prod', default: [{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }], paths: [] }));
    expect(await statusCommand(io, args)).toBe(1);
    expect([...lines].sort()).toEqual(['No se leyó la salud de ana/personal: 404 · No corpus personal', 'No se leyó la salud de xolken/portal: 401 · Missing or invalid API key']);
  });

  it('project sync says what the account answered instead of «revisa la conexión»', async () => {
    const refused = await setup(() => problem(401, 'unauthenticated', 'A Tarvik login is required'));
    expect(await projectCommand(refused.io, 'sync', args)).toBe(1);
    expect(refused.lines).toEqual(['No se pudo leer el mapa de tu cuenta: 401 · A Tarvik login is required']);

    const down = await setup(() => problem(500, 'internal', 'boom'));
    expect(await projectCommand(down.io, 'sync', args)).toBe(1);
    expect(down.lines).toEqual(['No se pudo leer el mapa de tu cuenta: 500 · boom']);
  });
});

describe('tarvik project and the account on a refusal (RES-078)', () => {
  const args = { env: 'prod' as const, positional: [], flags: {}, switches: [] };
  const noTenant = () => Response.json({ status: 403, code: 'forbidden', detail: 'x', reason: 'no_tenant' }, { status: 403 });

  it('sync shows the reason of a 403 no_tenant', async () => {
    const { io, lines } = await setup(noTenant);
    expect(await projectCommand(io, 'sync', args)).toBe(1);
    expect(lines).toEqual(['Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://app.tarvik.co.']);
  });

  it('sync asks to log in when the account refuses the credentials by reason', async () => {
    const { io, lines } = await setup(() => Response.json({ status: 401, code: 'unauthenticated', detail: 'x', reason: 'invalid_credentials' }, { status: 401 }));
    expect(await projectCommand(io, 'sync', args)).toBe(1);
    expect(lines).toEqual(['La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.']);
  });

  it('sync says why the upload was refused when the account had no map', async () => {
    const { home, io, lines } = await setup((c) => (c.method === 'GET' ? new Response('{}', { status: 404 }) : noTenant()));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ env: 'prod', default: [], paths: [] }));
    expect(await projectCommand(io, 'sync', args)).toBe(1);
    expect(lines).toEqual(['Mapa guardado en este equipo, pero no en tu cuenta. Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://app.tarvik.co.']);
  });

  it('project add keeps the local change and says why the account refused it, not «se sube con el próximo cambio»', async () => {
    const { home, io, lines } = await setup(noTenant);
    await projectCommand(io, 'add', { ...args, flags: { tenant: 'xolken', corpus: 'portal' } });
    expect((await readProjectMap(home))?.paths).toHaveLength(1);
    expect(lines).toEqual(['Mapa guardado en este equipo, pero no en tu cuenta. Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://app.tarvik.co.']);
  });

  it('project add says the generic refusal when the account answers an error without reason', async () => {
    const { io, lines } = await setup(() => Response.json({ status: 500, code: 'internal', detail: 'boom' }, { status: 500 }));
    await projectCommand(io, 'add', { ...args, flags: { tenant: 'xolken', corpus: 'portal' } });
    expect(lines).toEqual(['Mapa guardado en este equipo, pero no en tu cuenta. Tarvik respondió: 500 · boom']);
  });
});

describe('the server\'s `reason` on a refused call (contract 1.4.0, RES-078)', () => {
  const args = { env: 'prod' as const, positional: [], flags: {}, switches: [] };
  /** The detail is deliberately not one the kit knows: only `reason` may decide. */
  const refused = (status: number, reason: string, extra: Record<string, unknown> = {}) =>
    () => Response.json({ type: 'https://tarvik.co/errors/unauthenticated', title: 'x', status, code: status === 401 ? 'unauthenticated' : 'insufficient_scope', detail: 'Reworded by the server', reason, ...extra }, { status, headers: { 'content-type': 'application/problem+json' } });
  const exportWith = async (respond: () => Response, tenant: string | null = 'ana', env: 'prod' | 'qa' = 'prod') => {
    const t = await setup(respond);
    if (env === 'qa') await saveCredentials(t.home, 'qa', { accessToken: 'tok', refreshToken: 'r', expiresAt: '2026-12-03T16:00:00.000Z', savedAt: NOW.toISOString() });
    const code = await exportCommand(t.io, { ...args, env, flags: { ...(tenant === null ? {} : { tenant }), out: join(t.home, 'x.zip') } });
    return { code, lines: t.lines };
  };

  it('every reason of the contract has a Spanish message', async () => {
    const { REJECTION_REASONS } = await import('@tarvik/contract');
    for (const reason of REJECTION_REASONS) {
      const { code, lines } = await exportWith(refused(401, reason, { tenant: 'ana', tenants: ['ana', 'xolken'] }));
      expect(code).toBe(1);
      expect(lines[0]).not.toContain('Reworded');
      expect(lines[0]).not.toMatch(/^No se exportó/);
    }
  });

  it('sessions_closed names the organization the server gives', async () => {
    expect((await exportWith(refused(401, 'sessions_closed', { tenant: 'xolken' }), null)).lines)
      .toEqual(['Tu organización xolken cerró tus sesiones: corre `tarvik login` para volver a autorizar.']);
  });

  it('mfa_required and authorization_expired name the organization and ask to authorize again (contract 1.6.0)', async () => {
    expect((await exportWith(refused(401, 'mfa_required', { tenant: 'xolken' }), null)).lines)
      .toEqual(['Tu organización xolken exige verificación en dos pasos: entra a la app, actívala o verifica y corre `tarvik login` para volver a autorizar.']);
    expect((await exportWith(refused(401, 'authorization_expired', { tenant: 'xolken' }), null)).lines)
      .toEqual(['La autorización de este equipo venció en tu organización xolken (su límite es más corto que el de Tarvik): corre `tarvik login` para volver a autorizar.']);
  });

  it('not_a_member names the organization and, when the server lists them, the person\'s own', async () => {
    expect((await exportWith(refused(401, 'not_a_member'), 'otra')).lines)
      .toEqual(['No eres miembro de la organización otra: revisa el tenant o pide una invitación a esa organización.']);
    expect((await exportWith(refused(401, 'not_a_member', { tenants: ['ana', 'xolken'] }), 'otra')).lines)
      .toEqual(['No eres miembro de la organización otra: revisa el tenant o pide una invitación a esa organización. Tus organizaciones: ana, xolken.']);
  });

  it('no_tenant says the account belongs to no organization, with the app of the environment', async () => {
    expect((await exportWith(refused(401, 'no_tenant'), null)).lines)
      .toEqual(['Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://app.tarvik.co.']);
    expect((await exportWith(refused(401, 'no_tenant'), null, 'qa')).lines)
      .toEqual(['Tu cuenta no pertenece a ninguna organización de Tarvik: pide una invitación o entra a https://qa.app.tarvik.co.']);
  });

  it('tenant_required lists the organizations to name', async () => {
    expect((await exportWith(refused(401, 'tenant_required', { tenants: ['ana', 'xolken'] }), null)).lines)
      .toEqual(['Perteneces a varias organizaciones: indica cuál con --tenant (ana, xolken).']);
  });

  it('invalid_credentials and login_required ask to log in', async () => {
    expect((await exportWith(refused(401, 'invalid_credentials'))).lines).toEqual(['La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.']);
    expect((await exportWith(refused(401, 'login_required'))).lines).toEqual(['No hay sesión de Tarvik: corre `tarvik login`.']);
  });

  it('api_key_not_allowed says the action is for people', async () => {
    expect((await exportWith(refused(403, 'api_key_not_allowed'))).lines)
      .toEqual(['Esta acción es solo para personas y Tarvik recibió una llave de API: corre `tarvik login` para usar tu sesión.']);
  });

  it('`reason` wins over a detail the kit would read otherwise', async () => {
    const respond = () => Response.json({ status: 401, code: 'unauthenticated', detail: 'Missing or invalid API key', reason: 'sessions_closed', tenant: 'xolken' }, { status: 401 });
    expect((await exportWith(respond)).lines).toEqual(['Tu organización xolken cerró tus sesiones: corre `tarvik login` para volver a autorizar.']);
  });

  it('a reason the kit does not know yet is a generic refusal, never a crash', async () => {
    expect((await exportWith(refused(401, 'step_up_required'))).lines).toEqual(['No se exportó: 401 · Reworded by the server']);
  });
});

describe('tarvik status --json reports what it could not read (RES-078)', () => {
  const json = { env: 'prod' as const, positional: [], flags: {}, switches: ['json'] };
  const health = { proposals_awaiting: 2, provisionals_expiring: 0, provisionals_expired: 0, open_contradictions: 0, unresolved_links: [], duplicate_titles: [], stale_cards: [], tenant_spend_usd: 0 };
  const twoSources = async (home: string) => {
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ env: 'prod', default: [{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }], paths: [] }));
  };

  it('keeps the readable sources as before and adds, in source order, one entry with `error` per failed source', async () => {
    const { home, io, lines } = await setup((c) => (c.tenant === 'xolken'
      ? Response.json({ status: 401, code: 'unauthenticated', detail: 'x', reason: 'sessions_closed', tenant: 'xolken' }, { status: 401 })
      : Response.json(health)));
    await twoSources(home);
    expect(await statusCommand(io, json)).toBe(1);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual([
      { source: 'ana/personal', health },
      { source: 'xolken/portal', error: { tenant: 'xolken', corpus: 'portal', status: 401, code: 'unauthenticated', reason: 'sessions_closed', message: 'Tu organización xolken cerró tus sesiones: corre `tarvik login` para volver a autorizar.' } },
    ]);
    expect(JSON.parse(await readFile(join(home, '.config', 'tarvik', 'cache', 'prod', 'health.json'), 'utf8'))).toMatchObject({ proposals_awaiting: 2 });
  });

  it('reports a failure without a reason too, with the status and the server detail', async () => {
    const { home, io, lines } = await setup((c) => (c.tenant === 'xolken' ? Response.json({ status: 404, code: 'corpus_not_found', detail: 'No corpus portal' }, { status: 404 }) : Response.json(health)));
    await twoSources(home);
    expect(await statusCommand(io, json)).toBe(1);
    expect(JSON.parse(lines[0] ?? '')).toContainEqual({ source: 'xolken/portal', error: { tenant: 'xolken', corpus: 'portal', status: 404, code: 'corpus_not_found', reason: null, message: 'No se leyó la salud de xolken/portal: 404 · No corpus portal' } });
  });

  it('without --json, one organization that closed the sessions does not hide the others', async () => {
    const { home, io, lines } = await setup((c) => (c.tenant === 'xolken'
      ? Response.json({ status: 401, code: 'unauthenticated', detail: 'x', reason: 'not_a_member' }, { status: 401 })
      : Response.json(health)));
    await twoSources(home);
    expect(await statusCommand(io, { ...json, switches: [] })).toBe(1);
    expect(lines[0]).toBe('No eres miembro de la organización xolken: revisa el tenant o pide una invitación a esa organización.');
    expect(lines[1]).toContain('ana/personal: 2 en la cola');
  });

  it('a refused login is still one plain line for every source, not JSON (a session failure)', async () => {
    const { home, io, lines } = await setup(() => Response.json({ status: 401, code: 'unauthenticated', detail: 'x', reason: 'invalid_credentials' }, { status: 401 }));
    await twoSources(home);
    expect(await statusCommand(io, json)).toBe(1);
    expect(lines).toEqual(['La autorización de Tarvik venció: corre `tarvik login` para volver a autorizar.']);
  });

  it('with every source readable the output is exactly the array of before', async () => {
    const { home, io, lines } = await setup(() => Response.json(health));
    await twoSources(home);
    expect(await statusCommand(io, json)).toBe(0);
    expect(JSON.parse(lines[0] ?? '')).toEqual([{ source: 'ana/personal', health }, { source: 'xolken/portal', health }]);
  });
});

describe('tarvik doctor and statusline', () => {
  it('fails without a session for the environment', async () => {
    const { io, lines } = await setup();
    const fresh = await mkdtemp(join(tmpdir(), 'tarvik-empty-'));
    expect(await doctorCommand({ ...io, homeDir: fresh }, { env: 'qa', positional: [], flags: {}, switches: [] })).toBe(1);
    expect(lines.join('\n')).toContain('✗ sesión de qa');
  });

  it('checks that the session works, not only that the file exists (V2 2.1)', async () => {
    const working = await setup();
    expect(await doctorCommand(working.io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(1); // no project map in a fresh home
    expect(working.lines).toContain('✓ sesión de prod');

    const expired = await setup((c) => (c.url.endsWith('/oauth2/token') ? Response.json({ error: 'invalid_grant', error_description: 'La autorización venció; vuelve a autorizar' }, { status: 400 }) : new Response(null, { status: 401 })));
    await saveCredentials(expired.home, 'prod', { accessToken: 'tok', refreshToken: 'r-old', expiresAt: '2026-12-03T14:00:00.000Z', savedAt: NOW.toISOString() });
    expect(await doctorCommand(expired.io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(1);
    expect(expired.lines).toContain('✗ sesión de prod (autorización vencida: corre `tarvik login`)');

    const offline = await setup((c) => { if (c.url.endsWith('/oauth2/token')) throw new TypeError('fetch failed'); return new Response(null, { status: 401 }); });
    await saveCredentials(offline.home, 'prod', { accessToken: 'tok', refreshToken: 'r-off', expiresAt: '2026-12-03T14:00:00.000Z', savedAt: NOW.toISOString() });
    expect(await doctorCommand(offline.io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(1);
    expect(offline.lines).toContain('✗ sesión de prod (sin red: no se pudo renovar)');

    const busy = await setup((c) => (c.url.endsWith('/oauth2/token') ? Response.json({ error: 'temporarily_unavailable' }, { status: 503 }) : new Response(null, { status: 401 })));
    await saveCredentials(busy.home, 'prod', { accessToken: 'tok', refreshToken: 'r-busy', expiresAt: '2026-12-03T14:00:00.000Z', savedAt: NOW.toISOString() });
    expect(await doctorCommand(busy.io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(1);
    expect(busy.lines).toContain('✗ sesión de prod (Tarvik respondió con un error al renovar: intenta de nuevo en un momento)');

    const fresh = await mkdtemp(join(tmpdir(), 'tarvik-empty-'));
    const none = await setup();
    await doctorCommand({ ...none.io, homeDir: fresh }, { env: 'qa', positional: [], flags: {}, switches: [] });
    expect(none.lines).toContain('✗ sesión de qa (sin sesión: corre `tarvik login --env qa`)');
  });

  it('prints one line with the age of the newest copy', async () => {
    const { home, io, lines } = await setup();
    await mkdir(join(home, '.config', 'tarvik', 'cache', 'prod', 'ana'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'cache', 'prod', 'ana', 'personal.json'), JSON.stringify({ created_at: '2026-12-03T14:57:00.000Z' }));
    expect(await statuslineCommand(io, { env: 'prod', positional: [], flags: {}, switches: [] })).toBe(0);
    expect(lines).toEqual(['tvk ● copia 3 min']);
  });
});
