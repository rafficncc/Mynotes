import { describe, expect, it } from 'vitest';
import { distinctColors } from './analytics';

describe('distinctColors', () => {
  it('keeps category colours and swaps only repeats for an unused spare', () => {
    expect(distinctColors(['#EF6C00', '#2E7D32', '#2e7d32', '#1565C0'], ['#EF6C00', '#0E4D64'])).toEqual(['#EF6C00', '#2E7D32', '#0E4D64', '#1565C0']);
  });
});
