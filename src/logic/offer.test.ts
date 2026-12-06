import { describe, expect, it } from 'vitest';
import { countdown, offerLeft } from './offer';

describe('welcome offer', () => {
  const start = '2026-01-01T10:00:00.000Z';
  const t0 = new Date(start).getTime();
  it('runs 24 hours once, then stops', () => {
    expect(offerLeft({ welcomeOfferStart: start }, t0)).toBe(24 * 3_600_000);
    expect(offerLeft({ welcomeOfferStart: start }, t0 + 23 * 3_600_000)).toBe(3_600_000);
    expect(offerLeft({ welcomeOfferStart: start }, t0 + 25 * 3_600_000)).toBe(0);
  });
  it('is off for Premium users and before it starts', () => {
    expect(offerLeft({ welcomeOfferStart: start, premium: true }, t0)).toBe(0);
    expect(offerLeft({}, t0)).toBe(0);
  });
  it('formats the countdown', () => {
    expect(countdown(5_025_000)).toBe('01:23:45');
    expect(countdown(24 * 3_600_000)).toBe('24:00:00');
  });
});
