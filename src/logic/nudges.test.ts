import { describe, expect, it } from 'vitest';
import { buildDemoData } from './demo';
import { dismissNudge, upgradeNudge } from './nudges';
import type { AppData } from './types';

const money = (n: number) => `₹${n}`;
const on = new Date(2026, 11, 2); // 2 Dec: 2nd day of the December cycle
const free = (over: Partial<AppData['settings']> = {}): AppData => {
  const d = buildDemoData(on);
  return { ...d, settings: { ...d.settings, premium: false, trialOfferSeen: true, cycleStartDay: 1, ...over } };
};

describe('Premium reminders on Home', () => {
  it('waits for the one-time trial offer first, and never shows to Premium users', () => {
    expect(upgradeNudge(free({ trialOfferSeen: false }), on, 1000, money)).toBeNull();
    expect(upgradeNudge(free({ premium: true }), on, 1000, money)).toBeNull();
  });

  it('shows one reminder, and a week of quiet after dismissing it', () => {
    const data = free();
    const n = upgradeNudge(data, on, 1937, money)!;
    expect(n).not.toBeNull();
    const after = { ...data, settings: { ...data.settings, ...dismissNudge(data, n.id, on) } };
    expect(upgradeNudge(after, on, 1937, money)).toBeNull();
    const nextWeek = new Date(2026, 11, 9);
    expect(upgradeNudge(after, nextWeek, 1937, money)?.id).not.toBe(n.id);
  });

  it('offers the money saved this year once a month', () => {
    const data = free({ nudgesSeen: ['payday-2026-12', 'good-2026-11', 'streak30'] });
    expect(upgradeNudge(data, on, 1937, money)).toMatchObject({ id: 'value-2026-12', title: 'FamilyFin saved you ₹1937 this year' });
    expect(upgradeNudge(data, on, 0, money)).toBeNull();
  });

  it('reminds a trial user 2 days before the trial ends, even on Premium', () => {
    const data = free({ premium: true, trialEndsAt: '2026-12-04' });
    expect(upgradeNudge(data, on, 0, money)).toMatchObject({ id: 'trial-2026-12-04', title: 'Your free trial ends in 2 days' });
    expect(upgradeNudge(data, new Date(2026, 10, 30), 0, money)).toBeNull();
  });
});
