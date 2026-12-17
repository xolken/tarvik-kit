import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readProjectMap, resolveSources, withRemoteFilled, type ProjectMap } from './projects.js';

const HOME = '/Users/s';
const map: ProjectMap = {
  env: 'prod',
  default: [{ tenant: 'ana', corpus: 'personal' }],
  paths: [
    { prefix: '~/Projects', sources: [{ tenant: 'ana', corpus: 'personal' }] },
    { prefix: '~/Projects/portal', sources: [{ tenant: 'ana', corpus: 'personal' }, { tenant: 'xolken', corpus: 'portal' }] },
  ],
};

describe('resolveSources', () => {
  it('takes the longest prefix and puts the organization before the personal tenant', () => {
    expect(resolveSources(map, null, '/Users/s/Projects/portal/apps/web', HOME)).toMatchObject({ env: 'prod', mapped: true, sources: [{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }],
    });
  });
  it('does not match a sibling folder that only shares the prefix text', () => {
    expect(resolveSources(map, null, '/Users/s/Projects/portaltra', HOME).sources).toEqual([{ tenant: 'ana', corpus: 'personal' }]);
  });
  it('merges the repo file with the map and drops duplicates', () => {
    const resolved = resolveSources(map, { corpus: 'portal', tenant: 'xolken', env: 'qa' }, '/Users/s/Projects/portal', HOME);
    expect(resolved).toMatchObject({ env: 'qa', mapped: true, sources: [{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }] });
  });
  it('gives a repo file without tenant the tenant the map names for the same corpus (final review #2)', () => {
    expect(resolveSources(map, { corpus: 'portal', tenant: null, env: null }, '/Users/s/Projects/portal', HOME).sources).toEqual([{ tenant: 'xolken', corpus: 'portal' }, { tenant: 'ana', corpus: 'personal' }]);
  });

  it('uses the default for a folder outside every prefix and says it is not mapped', () => {
    expect(resolveSources(map, null, '/tmp/x', HOME)).toMatchObject({ env: 'prod', mapped: false, sources: [{ tenant: 'ana', corpus: 'personal' }] });
  });
  it('keeps working with only a repo file, as in V0b', () => {
    expect(resolveSources(null, { corpus: 'tarvik', tenant: null, env: 'qa' }, '/x', HOME)).toMatchObject({ env: 'qa', mapped: true, sources: [{ tenant: null, corpus: 'tarvik' }] });
  });
  it('has nothing to inject without a map or a repo file', () => {
    expect(resolveSources(null, null, '/x', HOME)).toMatchObject({ env: 'prod', mapped: false, sources: [] });
  });
});

describe('capture target (where agent captures go by default)', () => {
  const withCapture: ProjectMap = { ...map, paths: [{ prefix: '~/Projects/portal', sources: [{ tenant: 'ana', corpus: 'personal' }, { tenant: 'xolken', corpus: 'portal' }], capture: { tenant: 'xolken', corpus: 'portal' } }] };
  it('uses the capture the map declares for the folder', () => {
    expect(resolveSources(withCapture, null, '/Users/s/Projects/portal/x', HOME).capture).toEqual({ tenant: 'xolken', corpus: 'portal' });
  });
  it('falls back to the organization source, then to the default', () => {
    expect(resolveSources(map, null, '/Users/s/Projects/portal', HOME).capture).toEqual({ tenant: 'xolken', corpus: 'portal' });
    expect(resolveSources(map, null, '/tmp', HOME).capture).toEqual({ tenant: 'ana', corpus: 'personal' });
  });
});

describe('readProjectMap', () => {
  it('reads ~/.config/tarvik/projects.json and refuses slugs that could leave the cache folder', async () => {
    const home = await mkdtemp(join(tmpdir(), 'tarvik-map-'));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify(map));
    expect(await readProjectMap(home)).toEqual(map);
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ ...map, default: [{ tenant: '../x', corpus: 'p' }] }));
    expect(await readProjectMap(home)).toBeNull();
  });
});

describe('resolveSources by repository (RES-091)', () => {
  const byRemote: ProjectMap = {
    env: 'prod',
    default: [{ tenant: 'ana', corpus: 'personal' }],
    paths: [
      { prefix: '~/Projects/tarvik', sources: [{ tenant: 'xolken', corpus: 'tarvik' }], remote: 'github.com/xolken/tarvik' },
      { prefix: '~/code/tarvik-old', sources: [{ tenant: 'xolken', corpus: 'viejo' }], remote: 'github.com/xolken/tarvik' },
      { prefix: '~/Projects/portal', sources: [{ tenant: 'xolken', corpus: 'portal' }] },
    ],
  };
  it('finds the project by its repository when the folder is at another path on this computer', () => {
    const r = resolveSources(byRemote, null, '/Users/s/dev/tarvik/apps', HOME, 'github.com/xolken/tarvik');
    expect(r).toMatchObject({ mapped: true, sources: [{ tenant: 'xolken', corpus: 'tarvik' }] });
  });
  it('lets a matching prefix win over the repository', () => {
    const r = resolveSources(byRemote, null, '/Users/s/Projects/portal', HOME, 'github.com/xolken/tarvik');
    expect(r.sources).toEqual([{ tenant: 'xolken', corpus: 'portal' }]);
  });
  it('uses the default when neither the path nor the repository is in the map', () => {
    const r = resolveSources(byRemote, null, '/Users/s/dev/otro', HOME, 'github.com/xolken/otro');
    expect(r).toMatchObject({ mapped: false, sources: [{ tenant: 'ana', corpus: 'personal' }] });
  });
  it('reads a map whose entries carry a remote, and drops a remote the account would refuse (final review)', async () => {
    const home = await mkdtemp(join(tmpdir(), 'tarvik-home-'));
    await mkdir(join(home, '.config', 'tarvik'), { recursive: true });
    await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify(byRemote));
    expect((await readProjectMap(home))?.paths[0]?.remote).toBe('github.com/xolken/tarvik');
    for (const bad of [7, 'GitHub.com/X', 'https://github.com/x']) {
      await writeFile(join(home, '.config', 'tarvik', 'projects.json'), JSON.stringify({ ...byRemote, paths: [{ ...byRemote.paths[0], remote: bad }] }));
      const read = await readProjectMap(home);
      expect(read?.paths[0]).toEqual({ prefix: '~/Projects/tarvik', sources: [{ tenant: 'xolken', corpus: 'tarvik' }] });
    }
  });
  it('fills the remote only on the entry that is the repository root (final review I2)', () => {
    const mono: ProjectMap = { env: 'prod', default: [], paths: [
      { prefix: '~/mono/apps/a', sources: [{ tenant: 'x', corpus: 'a' }] },
      { prefix: '~/Projects', sources: [{ tenant: 'x', corpus: 'p' }] },
      { prefix: '~/mono', sources: [{ tenant: 'x', corpus: 'm' }] },
    ] };
    expect(withRemoteFilled(mono, '/Users/s/mono/apps/a/src', HOME, { root: '/Users/s/mono', remote: 'github.com/x/mono' })).toBeNull();
    expect(withRemoteFilled(mono, '/Users/s/Projects/repo', HOME, { root: '/Users/s/Projects/repo', remote: 'github.com/x/repo' })).toBeNull();
    expect(withRemoteFilled(mono, '/Users/s/mono/docs', HOME, { root: '/Users/s/mono', remote: 'github.com/x/mono' })?.paths[2]).toMatchObject({ remote: 'github.com/x/mono' });
  });
});
