import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';

export const REMOTE = /^[a-z0-9.-]+\/[a-z0-9._~/-]+$/; // the shape the account accepts (/v1/me/projects)

/**
 * RES-091 (Tarvik): a repository's origin as `host/path`, lower case, without scheme, user, token, port or `.git`, so the
 * same repository cloned by https or ssh on two computers gives the same key. A local path or anything else is null.
 */
export function normalizeRemote(url: string): string | null {
  const value = url.trim();
  let host: string;
  let path: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      host = parsed.hostname;
      path = parsed.pathname;
    } catch {
      return null;
    }
  } else {
    const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(value); // git@github.com:xolken/tarvik.git
    if (scp === null) return null;
    host = scp[1] ?? '';
    path = scp[2] ?? '';
  }
  const key = `${host}/${path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')}`.toLowerCase();
  return key.length <= 300 && REMOTE.test(key) ? key : null;
}

/** The git directory that holds the config: `.git` itself, or for a worktree the common directory its `.git` file leads to. */
async function configDirOf(dotGit: string): Promise<string | null> {
  const info = await stat(dotGit).catch(() => null);
  if (info === null) return null;
  let gitDir = dotGit;
  if (info.isFile()) {
    const pointer = /^gitdir:\s*(.+)$/m.exec(await readFile(dotGit, 'utf8').catch(() => ''))?.[1]?.trim();
    if (pointer === undefined) return null;
    gitDir = isAbsolute(pointer) ? pointer : resolve(dirname(dotGit), pointer);
  }
  const common = (await readFile(join(gitDir, 'commondir'), 'utf8').catch(() => null))?.trim();
  return common === undefined || common === '' ? gitDir : resolve(gitDir, common);
}

/** `origin`'s url from a git config, or the first remote's. */
function remoteUrl(config: string): string | null {
  const urls: { name: string; url: string }[] = [];
  let current: string | null = null;
  for (const line of config.split(/\r?\n/)) {
    const section = /^\s*\[remote\s+"([^"]+)"\]\s*$/.exec(line);
    if (section !== null) { current = section[1] ?? null; continue; }
    if (/^\s*\[/.test(line)) { current = null; continue; }
    const url = /^\s*url\s*=\s*(.+?)\s*$/.exec(line)?.[1];
    if (current !== null && url !== undefined && !urls.some((u) => u.name === current)) urls.push({ name: current, url });
  }
  return (urls.find((u) => u.name === 'origin') ?? urls[0])?.url ?? null;
}

/**
 * The repository the folder is in: its root (the folder holding `.git`) and its normalized remote, reading files only (no
 * git process). Null outside a repository. A remote belongs to the root only (final review I2): a subfolder of a monorepo,
 * a parent folder of several repositories or a home under a dotfiles repository is not that repository.
 */
export async function findGitRepo(cwd: string): Promise<{ root: string; remote: string | null } | null> {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const gitDir = await configDirOf(join(dir, '.git'));
    if (gitDir !== null) {
      const url = remoteUrl(await readFile(join(gitDir, 'config'), 'utf8').catch(() => ''));
      return { root: dir, remote: url === null ? null : normalizeRemote(url) };
    }
    if (dirname(dir) === dir) return null;
  }
}

/** The normalized remote of the repository the folder is in, or null. */
export async function findGitRemote(cwd: string): Promise<string | null> {
  return (await findGitRepo(cwd))?.remote ?? null;
}
