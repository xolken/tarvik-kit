import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findGitRemote, findGitRepo, normalizeRemote } from './gitRemote.js';

describe('normalizeRemote (RES-091)', () => {
  it('gives https and ssh the same host/path, in lower case and without .git', () => {
    expect(normalizeRemote('https://github.com/Xolken/Tarvik.git')).toBe('github.com/xolken/tarvik');
    expect(normalizeRemote('git@github.com:Xolken/Tarvik.git')).toBe('github.com/xolken/tarvik');
    expect(normalizeRemote('ssh://git@github.com:22/xolken/tarvik')).toBe('github.com/xolken/tarvik');
  });
  it('never keeps a user or a token', () => {
    expect(normalizeRemote('https://simon:ghp_secret@github.com/xolken/tarvik.git')).toBe('github.com/xolken/tarvik');
  });
  it('is null for a local path or garbage', () => {
    expect(normalizeRemote('/srv/git/tarvik.git')).toBeNull();
    expect(normalizeRemote('../tarvik')).toBeNull();
    expect(normalizeRemote('')).toBeNull();
  });
});

describe('findGitRemote (RES-091)', () => {
  const config = (url: string, name = 'origin') => `[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/other/fork.git\n[remote "${name}"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;

  it('reads origin from .git/config, from a subfolder', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'tarvik-repo-'));
    await mkdir(join(repo, '.git'));
    await writeFile(join(repo, '.git', 'config'), config('git@github.com:xolken/tarvik.git'));
    await mkdir(join(repo, 'apps', 'web'), { recursive: true });
    expect(await findGitRemote(join(repo, 'apps', 'web'))).toBe('github.com/xolken/tarvik');
  });
  it('follows a worktree (.git file) to the common config', async () => {
    const main = await mkdtemp(join(tmpdir(), 'tarvik-main-'));
    await mkdir(join(main, '.git', 'worktrees', 'wt'), { recursive: true });
    await writeFile(join(main, '.git', 'config'), config('https://github.com/xolken/tarvik'));
    await writeFile(join(main, '.git', 'worktrees', 'wt', 'commondir'), '../..\n');
    const wt = await mkdtemp(join(tmpdir(), 'tarvik-wt-'));
    await writeFile(join(wt, '.git'), `gitdir: ${join(main, '.git', 'worktrees', 'wt')}\n`);
    expect(await findGitRemote(wt)).toBe('github.com/xolken/tarvik');
  });
  it('takes the first remote when there is no origin, and null outside a repository', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'tarvik-repo-'));
    await mkdir(join(repo, '.git'));
    await writeFile(join(repo, '.git', 'config'), '[remote "upstream"]\n\turl = https://github.com/other/fork.git\n');
    expect(await findGitRemote(repo)).toBe('github.com/other/fork');
    expect(await findGitRemote(await mkdtemp(join(tmpdir(), 'tarvik-none-')))).toBeNull();
  });
});

describe('findGitRepo (final review I2)', () => {
  it('gives the repository root with its remote, from a subfolder', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'tarvik-repo-'));
    await mkdir(join(repo, '.git'));
    await writeFile(join(repo, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:xolken/mono.git\n');
    await mkdir(join(repo, 'apps', 'b'), { recursive: true });
    expect(await findGitRepo(join(repo, 'apps', 'b'))).toEqual({ root: repo, remote: 'github.com/xolken/mono' });
  });
});
