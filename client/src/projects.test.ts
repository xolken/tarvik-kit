import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readProjectMap, resolveSources, type ProjectMap } from './projects.js';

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
