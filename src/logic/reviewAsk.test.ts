import { describe, expect, it } from 'vitest';
import { canAskReview } from './reviewAsk';

const now = Date.parse('2026-12-07T10:00:00Z');
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();

describe('canAskReview', () => {
  it('waits 3 days after first open and never asks in demo', () => {
    expect(canAskReview({ welcomeOfferStart: daysAgo(1) }, now, false)).toBe(false);
    expect(canAskReview({ welcomeOfferStart: daysAgo(5) }, now, false)).toBe(true);
    expect(canAskReview({ welcomeOfferStart: daysAgo(5) }, now, true)).toBe(false);
  });
  it('keeps 60 days between asks and stops after 3', () => {
    const base = { welcomeOfferStart: daysAgo(400) };
    expect(canAskReview({ ...base, reviewAsks: [daysAgo(30)] }, now, false)).toBe(false);
    expect(canAskReview({ ...base, reviewAsks: [daysAgo(61)] }, now, false)).toBe(true);
    expect(canAskReview({ ...base, reviewAsks: [daysAgo(300), daysAgo(200), daysAgo(100)] }, now, false)).toBe(false);
  });
});
