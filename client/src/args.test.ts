import { describe, expect, it } from 'vitest';
import { parseArgs } from './args.js';

describe('parseArgs', () => {
  it('reads the command and the environment, prod by default', () => {
    expect(parseArgs(['login'])).toEqual({ ok: true, command: 'login', env: 'prod' });
    expect(parseArgs(['logout', '--env', 'qa'])).toEqual({ ok: true, command: 'logout', env: 'qa' });
    expect(parseArgs(['hook', 'session-start'])).toEqual({ ok: true, command: 'hook:session-start', env: 'prod' });
    expect(parseArgs(['hook', 'stop'])).toEqual({ ok: true, command: 'hook:stop', env: 'prod' });
  });

  it('reads hook refresh with its sources', () => {
    expect(parseArgs(['hook', 'refresh', '--env', 'qa', '--sources', '[{"tenant":"ana","corpus":"personal"}]']))
      .toEqual({ ok: true, command: 'hook:refresh', env: 'qa', sources: [{ tenant: 'ana', corpus: 'personal' }] });
    expect(parseArgs(['hook', 'refresh', '--sources', '[{"tenant":"../x","corpus":"p"}]'])).toMatchObject({ ok: false });
  });

  it('reads the V1a commands with their flags, switches and positionals', () => {
    expect(parseArgs(['import', '/kb', '--tenant', 'ana', '--map', 'm.json', '--dry-run'])).toEqual({
      ok: true, command: 'import', env: 'prod', positional: ['/kb'], flags: { tenant: 'ana', map: 'm.json' }, switches: ['dry-run'],
    });
    expect(parseArgs(['project', 'add', '--tenant', 'xolken', '--corpus', 'portal', '--env', 'qa'])).toMatchObject({ ok: true, command: 'project:add', env: 'qa', flags: { tenant: 'xolken', corpus: 'portal' } });
    expect(parseArgs(['status', '--json'])).toMatchObject({ ok: true, command: 'status', switches: ['json'] });
    expect(parseArgs(['project', 'fly'])).toMatchObject({ ok: false });
    expect(parseArgs(['import', '--tenant'])).toMatchObject({ ok: false });
  });


  it('explains what it accepts when the command or the environment is unknown', () => {
    expect(parseArgs([])).toMatchObject({ ok: false });
    expect(parseArgs(['login', '--env', 'staging'])).toMatchObject({ ok: false });
    expect(parseArgs(['deploy'])).toMatchObject({ ok: false });
  });
});

describe('tarvik mcp (RES-055)', () => {
  it('takes the environment and an optional tenant', () => {
    expect(parseArgs(['mcp'])).toEqual({ ok: true, command: 'mcp', env: 'prod', tenant: null });
    expect(parseArgs(['mcp', '--env', 'qa', '--tenant', 'xolken'])).toEqual({ ok: true, command: 'mcp', env: 'qa', tenant: 'xolken' });
    expect(parseArgs(['mcp', '--tenant', 'No Vale']).ok).toBe(false);
  });
});
