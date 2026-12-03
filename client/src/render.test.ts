import { describe, expect, it } from 'vitest';
import { fenceFor } from './render.js';

describe('fenceFor', () => {
  it('uses a fence longer than any run of tildes inside the external content', () => {
    expect(fenceFor('texto normal')).toBe('~~~~');
    expect(fenceFor('a ~~~~ b ~~~~~~ c')).toBe('~~~~~~~');
  });
});
