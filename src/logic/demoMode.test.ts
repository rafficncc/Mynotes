import { describe, expect, it } from 'vitest';
import { buildDemoData, endDemoData, startDemoData } from './demo';
import type { AppData } from './types';

const real = (): AppData => {
  const d = buildDemoData(new Date(2026, 11, 1));
  return {
    ...d,
    bills: [],
    accounts: [{ id: 'bank', name: 'My salary account', type: 'bank', openingBalance: 25000, createdAt: '' }],
    transactions: [{ id: 't1', type: 'expense', amount: 120, date: '2026-12-01', accountId: 'bank', createdAt: '' }],
    google: { email: 'me@example.com', lastBackup: '2026-12-01' } as AppData['google'],
    settings: { ...d.settings, onboarded: true, lockEnabled: true, premium: false, currencyCode: 'AED' },
  };
};

describe('demo mode', () => {
  it('shows sample data and keeps the real data aside, with no Google account', () => {
    const on = new Date(2026, 11, 5, 10);
    const demo = startDemoData(real(), on);
    expect(demo.transactions.length).toBeGreaterThan(10);
    expect(demo.google).toBeUndefined();
    expect(demo.settings.lockEnabled).toBe(true);
    expect(demo.demo?.backup.transactions).toEqual(real().transactions);
  });

  it('brings the real data back exactly, keeping Premium bought during the demo', () => {
    const before = real();
    const demo = startDemoData(before);
    const changed = { ...demo, transactions: [], settings: { ...demo.settings, premium: true, premiumPlan: 'lifetime' as const } };
    const back = endDemoData(changed);
    expect(back.transactions).toEqual(before.transactions);
    expect(back.accounts).toEqual(before.accounts);
    expect(back.google).toEqual(before.google);
    expect(back.settings).toMatchObject({ currencyCode: 'AED', premium: true, premiumPlan: 'lifetime' });
  });

  it('starting again during a demo keeps the original real data', () => {
    const twice = startDemoData(startDemoData(real()));
    expect(twice.demo?.backup.accounts[0].name).toBe('My salary account');
  });

});
