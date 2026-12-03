import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Env = 'qa' | 'prod';
export type Credentials = { accessToken: string; refreshToken: string; expiresAt: string; savedAt: string };

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

export const configDir = (home: string): string => join(home, '.config', 'tarvik');
export const credentialsPath = (home: string, env: Env): string => join(configDir(home), `credentials.${env}.json`);

export async function saveCredentials(home: string, env: Env, credentials: Credentials): Promise<void> {
  await mkdir(configDir(home), { recursive: true, mode: DIR_MODE });
  await chmod(configDir(home), DIR_MODE);
  await writeFile(credentialsPath(home, env), JSON.stringify(credentials), { mode: FILE_MODE });
  await chmod(credentialsPath(home, env), FILE_MODE);
}

/** A missing or damaged file means «not logged in»: the person runs `tarvik login` again. */
export async function readCredentials(home: string, env: Env): Promise<Credentials | null> {
  const raw = await readFile(credentialsPath(home, env), 'utf8').catch(() => null);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isCredentials(parsed) ? parsed : null;
  } catch {
    return null; // damaged JSON: same as no file
  }
}

export async function deleteCredentials(home: string, env: Env): Promise<void> {
  await rm(credentialsPath(home, env), { force: true });
}

function isCredentials(value: unknown): value is Credentials {
  if (typeof value !== 'object' || value === null) return false;
  return ['accessToken', 'refreshToken', 'expiresAt', 'savedAt'].every((k) => typeof Reflect.get(value, k) === 'string');
}
