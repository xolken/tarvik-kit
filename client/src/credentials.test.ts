import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { credentialsPath, deleteCredentials, readCredentials, saveCredentials, type Credentials } from './credentials.js';

const sample: Credentials = { accessToken: 'a.b.c', refreshToken: 'r1', expiresAt: '2026-12-03T16:00:00.000Z', savedAt: '2026-12-03T15:00:00.000Z' };

describe('credentials', () => {
  it('saves per environment under ~/.config/tarvik with a private file and directory', async () => {
    const home = await mkdtemp(join(tmpdir(), 'tarvik-home-'));
    await saveCredentials(home, 'qa', sample);
    const path = credentialsPath(home, 'qa');
    expect(path).toBe(join(home, '.config', 'tarvik', 'credentials.qa.json'));
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await stat(join(home, '.config', 'tarvik'))).mode & 0o777).toBe(0o700);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(sample);
    expect(await readCredentials(home, 'qa')).toEqual(sample);
    expect(await readCredentials(home, 'prod')).toBeNull();
  });

  it('forgets the credentials of one environment', async () => {
    const home = await mkdtemp(join(tmpdir(), 'tarvik-home-'));
    await saveCredentials(home, 'prod', sample);
    await deleteCredentials(home, 'prod');
    expect(await readCredentials(home, 'prod')).toBeNull();
    await expect(deleteCredentials(home, 'prod')).resolves.toBeUndefined();
  });

  it('treats a damaged file as no credentials', async () => {
    const home = await mkdtemp(join(tmpdir(), 'tarvik-home-'));
    await saveCredentials(home, 'qa', sample);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(credentialsPath(home, 'qa'), '{not json');
    expect(await readCredentials(home, 'qa')).toBeNull();
  });
});
