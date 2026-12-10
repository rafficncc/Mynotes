import { describe, expect, it } from 'vitest';
import { buildDemoData, demoFor, demoRate, endDemoData, startDemoData } from './demo';
import { computeBalances } from './balances';
import { cardCycleInfo } from './creditCard';
import { addDays } from './dates';
import { viewFor } from './currencyView';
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

describe('demo follows the user’s currencies', () => {
  const on = new Date(2026, 11, 9, 10);
  it('India only: the demo is unchanged', () => {
    expect(demoFor(on, 'INR')).toEqual(buildDemoData(on));
  });
  it('one other currency: local amounts, card bills still paid in full', () => {
    const d = demoFor(on, 'AED');
    const salary = d.transactions.find((t) => t.categoryId === 'salary')!;
    expect(salary.amount).toBe(17850);
    expect(d.accounts.every((a) => !a.currency)).toBe(true);
    const bal = computeBalances(d.accounts, d.transactions);
    for (const c of d.accounts.filter((a) => a.type === 'credit_card')) {
      expect(cardCycleInfo(c, d.transactions, bal[c.id] ?? 0, addDays(on, -40), d.emis).amountDue).toBe(0);
    }
  });
  it('two currencies: savings and home loan back home, money sent home each month', () => {
    const d = demoFor(on, 'AED', 'INR', 22.6);
    const s = { ...d.settings, currencyCode: 'AED', homeCurrency: 'INR' };
    const india = viewFor({ ...d, settings: s }, 'INR');
    expect(india.accounts.map((a) => a.id)).toEqual(expect.arrayContaining(['mf', 'ppf', 'nre', 'hloan']));
    expect(india.emis.find((e) => e.id === 'emi-home')?.lastPaid).toBeTruthy();
    expect(india.policies.map((p) => p.id).sort()).toEqual(['pol-life', 'pol-term']);
    const sent = d.transactions.filter((t) => t.categoryId === 'remittance');
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(sent[0].fee).toBeGreaterThan(0);
    expect(sent[0].toAmount).toBe(Math.round((sent[0].amount - sent[0].fee!) * 22.6));
    expect(d.transactions.filter((t) => t.merchant?.startsWith('SIP')).every((t) => t.accountId === 'nre')).toBe(true);
    expect(demoRate('AED', 'INR')).toBe(22.6);
  });
  it('startDemoData keeps the user’s currencies', () => {
    const r = real();
    const demo = startDemoData({ ...r, settings: { ...r.settings, homeCurrency: 'INR' } }, on);
    expect(demo.settings.currencyCode).toBe('AED');
    expect(demo.settings.homeCurrency).toBe('INR');
    expect(demo.settings.fxHome).toBe(22.6);
    expect(demo.accounts.find((a) => a.id === 'nre')?.currency).toBe('INR');
  });
});
