import { describe, expect, it } from 'vitest';
import { fenceFor, renderPackage } from './render.js';

describe('fenceFor', () => {
  it('uses a fence longer than any run of tildes inside the external content', () => {
    expect(fenceFor('texto normal')).toBe('~~~~');
    expect(fenceFor('a ~~~~ b ~~~~~~ c')).toBe('~~~~~~~');
  });
});

describe('renderPackage corpora (RES-056)', () => {
  const base = {
    schema_version: '1', package_id: 'pkg_01M96000000000000000000000', hash: `sha256:${'0'.repeat(64)}`, created_at: '2026-12-06T15:00:00.000Z', ttl_seconds: 600,
    tenant: 'xolken', mode: 'session', requested_by: { kind: 'member', id: 'mem_1', name: 'Simón' }, client_ref: {}, request: {},
    scope: [{ corpus: 'tarvik', via: 'requested' }], budget: { limit: 12000, used: 0, unit: 'estimated_tokens' }, degraded: [], redactions: [],
    normative: [], negative: [], support: [], provisional: [], untrusted: [], omitted: [],
  } as const;

  it('lists the corpora the agent may use and tells it never to invent one', () => {
    const text = renderPackage({ ...base, corpora: [
      { slug: 'tarvik', name: 'Tarvik', inherits: ['xolken'], can_propose: true },
      { slug: 'xolken', name: 'Xolken', inherits: [], can_propose: false },
    ] } as unknown as Parameters<typeof renderPackage>[0]);
    expect(text).toContain('## Corpus disponibles');
    expect(text).toContain('- `tarvik` · Tarvik · hereda de xolken');
    expect(text).toContain('- `xolken` · Xolken · solo lectura');
    expect(text).toContain('nunca inventes un nombre');
  });

  it('says nothing about corpora when an older server sends no list', () => {
    expect(renderPackage(base as unknown as Parameters<typeof renderPackage>[0])).not.toContain('Corpus disponibles');
  });
});
