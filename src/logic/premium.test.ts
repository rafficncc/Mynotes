import { describe, expect, it } from 'vitest';
import { DEV_CODE_HASH, staleDevUnlock } from './premium';

describe('developer unlock', () => {
  it('ends Premium from an old or unknown code', () => {
    expect(staleDevUnlock({ premium: true })).toBe(true);
    expect(staleDevUnlock({ premium: true, devUnlock: 'old-hash' })).toBe(true);
  });
  it('keeps the current code and every store purchase', () => {
    expect(staleDevUnlock({ premium: true, devUnlock: DEV_CODE_HASH })).toBe(false);
    expect(staleDevUnlock({ premium: true, premiumPlan: 'lifetime' })).toBe(false);
    expect(staleDevUnlock({ premium: true, premiumPlan: 'yearly' })).toBe(false);
    expect(staleDevUnlock({ premium: false })).toBe(false);
  });
});
