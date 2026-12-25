import { describe, expect, it } from 'vitest';
import { buildDemoData } from './demo';
import { moneyOnHold } from './hold';
import type { AppData, Bill, Transaction } from './types';

const on = new Date(2026, 11, 1); // 1 Dec, salary cycle from the 1st
const t = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'expense', amount: 100, date: '2026-12-01', accountId: 'bank', createdAt: '', ...over });
const bill = (over: Partial<Bill>): Bill => ({ id: Math.random().toString(36), name: 'Bill', type: 'other', amount: 1000, frequency: 'monthly', dueDate: '2026-12-05', remindDaysBefore: 3, ...over });

const base = (over: Partial<AppData> = {}): AppData => {
  const d = buildDemoData(on);
  return {
    ...d,
    accounts: [
      { id: 'bank', name: 'Salary account', type: 'bank', openingBalance: 0, createdAt: '' },
      { id: 'card', name: 'Rewards Card', type: 'credit_card', openingBalance: 0, billingDay: 18, dueDay: 7, creditLimit: 50000, createdAt: '' },
    ],
    transactions: [t({ type: 'income', amount: 250000, categoryId: 'salary' })],
    bills: [bill({ id: 'rent', name: 'House rent', amount: 3800 }), bill({ id: 'school', name: 'School fees', amount: 1500, dueDate: '2026-12-10' })],
    emis: [],
    policies: [],
    goals: [],
    documents: [],
    settings: { ...d.settings, cycleStartDay: 1, premium: true },
    ...over,
  };
};

describe('money on hold', () => {
  it('keeps rent and school fees aside from the salary', () => {
    const h = moneyOnHold(base(), on);
    expect(h).toMatchObject({ inHand: 250000, onHold: 5300, safe: 244700, daysLeft: 31 });
    expect(h.items.map((i) => i.title)).toEqual(['House rent', 'School fees']);
  });

  it('releases the hold when the bill is paid, so safe to spend stays the same', () => {
    const data = base();
    const paidRent = { ...data, bills: data.bills.map((b) => (b.id === 'rent' ? { ...b, lastPaid: '2026-12-04' } : b)), transactions: [...data.transactions, t({ amount: 3800, date: '2026-12-04', merchant: 'House rent', categoryId: 'rent' })] };
    const h = moneyOnHold(paidRent, new Date(2026, 11, 4));
    expect(h).toMatchObject({ inHand: 246200, onHold: 1500, safe: 244700, carriedOver: 0, cameIn: 250000, wentOut: 3800 });
    expect(h.accounts).toEqual([{ id: 'bank', name: 'Salary account', type: 'bank', balance: 246200 }]);
    expect(h.paid.map((p) => p.title)).toEqual(['House rent']);
  });

  it('holds rent paid by card once: as the bill, then inside the card bill', () => {
    const data = base({ bills: [bill({ id: 'rent', name: 'House rent', amount: 3800, accountId: 'card' })] });
    expect(moneyOnHold(data, on).onHold).toBe(3800);
    const charged = { ...data, bills: data.bills.map((b) => ({ ...b, lastPaid: '2026-12-05' })), transactions: [...data.transactions, t({ amount: 3800, date: '2026-12-05', accountId: 'card', merchant: 'House rent' })] };
    const h = moneyOnHold(charged, new Date(2026, 11, 6));
    expect(h.onHold).toBe(3800);
    expect(h.items.map((i) => i.kind)).toEqual(['card']);
  });

  it('holds everyday card spending straight away, until the card is paid', () => {
    const data = base({ bills: [], transactions: [t({ type: 'income', amount: 250000 }), t({ amount: 2850, accountId: 'card', date: '2026-12-01' })] });
    expect(moneyOnHold(data, on)).toMatchObject({ onHold: 2850, safe: 247150 });
    const paid = { ...data, transactions: [...data.transactions, t({ type: 'transfer', amount: 2850, accountId: 'bank', toAccountId: 'card', date: '2026-12-02' })] };
    expect(moneyOnHold(paid, new Date(2026, 11, 2))).toMatchObject({ onHold: 0, inHand: 247150, safe: 247150 });
  });

  it('builds up bills that come every few months (Premium), a monthly share at a time', () => {
    const data = base({ bills: [bill({ id: 'ins', name: 'Car insurance', amount: 2400, frequency: 'yearly', dueDate: '2027-03-15' })] });
    const h = moneyOnHold(data, on);
    // 3.4 months left of 12 → about 72% (1,717) kept aside, 200 a month
    expect(h.items[0]).toMatchObject({ kind: 'build', amount: 1717, build: { total: 2400, perMonth: 200 } });
    const free = moneyOnHold({ ...data, settings: { ...data.settings, premium: false } }, on);
    expect(free.onHold).toBe(0);
    expect(free.locked).toHaveLength(1);
  });

  it('holds SIP and goal savings still to come this cycle', () => {
    const data = base({
      bills: [],
      accounts: [...base().accounts, { id: 'mf', name: 'Index fund', type: 'investment', openingBalance: 0, sipAmount: 1700, sipDay: 20, sipLast: '2026-11-20', createdAt: '' }],
      goals: [{ id: 'g', name: 'Trip home', target: 12000, saved: 3500, autoAmount: 400, autoDay: 15, fromAccountId: 'bank', lastAuto: '2026-11-15' }],
    });
    const h = moneyOnHold(data, on);
    expect(h.items.map((i) => [i.kind, i.amount, i.date])).toEqual([
      ['plan', 400, '2026-12-15'],
      ['plan', 1700, '2026-12-20'],
    ]);
  });

  it('skips bills switched off', () => {
    expect(moneyOnHold(base({ bills: [bill({ hold: false })] }), on).onHold).toBe(0);
  });

  it('a reminder without money keeps nothing aside', () => {
    const passport = bill({ id: 'pp', name: 'Renew passport', reminder: true, amount: 0, frequency: 'yearly', dueDate: '2027-03-12' });
    const car = bill({ id: 'car', name: 'Car service', reminder: true, amount: 0, dueDate: '2026-12-05' });
    const h = moneyOnHold(base({ bills: [passport, car] }), on);
    expect([...h.items, ...h.locked].filter((x) => /passport|Car service/.test(x.title))).toEqual([]);
  });

  it('splits a card: the bill on the statement is due to pay, newer spends are not billed yet', () => {
    // Statement on the 18th: the Nov 10 spend is on the Nov 18 bill, the Nov 25 spend comes on the next one
    const data = base({ bills: [], transactions: [t({ type: 'income', amount: 250000 }), t({ amount: 1000, accountId: 'card', date: '2026-11-10' }), t({ amount: 400, accountId: 'card', date: '2026-11-25' })] });
    const h = moneyOnHold(data, on);
    expect(h).toMatchObject({ onHold: 1400, dueTotal: 1000, nextTotal: 400 });
    expect(h.items.map((i) => [i.amount, !!i.next, !!i.lastPaid])).toEqual([[1000, false, false], [400, true, false]]);
    const paid = { ...data, transactions: [...data.transactions, t({ type: 'transfer', amount: 1000, accountId: 'bank', toAccountId: 'card', date: '2026-12-01' })] };
    const p = moneyOnHold(paid, on);
    expect(p).toMatchObject({ onHold: 400, dueTotal: 0, nextTotal: 400 });
    expect(p.items[0]).toMatchObject({ next: true, lastPaid: true });
  });
});

describe('instalments every few months', () => {
  const plan = { id: 'flat', name: 'Flat instalment', kind: 'other' as const, principal: 40000, monthlyAmount: 5000, totalMonths: 8, every: 3, startDate: '2026-10-15', remindDaysBefore: 3 };
  it('falls every 3 months and builds up a monthly share before it is due', async () => {
    const { instalmentDates, emiStatus } = await import('./emi');
    expect(instalmentDates(plan).slice(0, 3).map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-10-15', '2027-01-15', '2027-04-15'].map((x) => new Date(`${x}T00:00:00`).toISOString().slice(0, 10)));
    expect(emiStatus(plan, on)).toMatchObject({ done: 1, remaining: 7, remainingAmount: 35000 });
    const h = moneyOnHold(base({ bills: [], emis: [plan] }), on);
    // Next due Jan 15: about 1.5 of 3 months left → about half of 5,000 kept aside, 1,667 a month
    expect(h.items).toHaveLength(1);
    expect(h.items[0]).toMatchObject({ kind: 'build', title: 'Flat instalment', build: { total: 5000, perMonth: 1667 } });
    expect(h.items[0].amount).toBeGreaterThan(2000);
    expect(h.items[0].amount).toBeLessThan(3000);
  });
});
