import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Team install: the plugin carries the client, so a partner needs only `/plugin install` and `tarvik login` (RES-017).
const BIN = join(import.meta.dirname, '..', '..', 'plugins', 'tarvik', 'bin', 'tarvik');

describe('client bundled in the plugin', () => {
  it('runs from plugins/tarvik/bin with no dependency installed beside it', () => {
    let out = '';
    try {
      execFileSync(BIN, ['nada'], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      out = String((error as { stderr?: string }).stderr ?? ''); // usage goes to stderr with exit code 2
    }
    expect(out).toContain('tarvik project add');
  });

  it('answers the session start hook outside any mapped folder without failing', () => {
    const out = execFileSync(BIN, ['hook', 'session-start'], { encoding: 'utf8', input: JSON.stringify({ cwd: '/tmp' }), env: { ...process.env, HOME: '/tmp/tarvik-empty-home' } });
    expect(out).toBe('');
  });

  it('answers the stop hook without a transcript and lets the agent stop', () => {
    const out = execFileSync(BIN, ['hook', 'stop'], { encoding: 'utf8', input: JSON.stringify({ session_id: 's', transcript_path: '/tmp/no-existe.jsonl', stop_hook_active: false }), env: { ...process.env, HOME: '/tmp/tarvik-empty-home' } });
    expect(out).toBe('');
  });
});
