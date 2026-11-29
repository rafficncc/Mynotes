import { describe, expect, it } from 'vitest';
import { affordability, priceRises, weekStory } from './coach';
import { buildDemoData } from './demo';
import { DEFAULT_CATEGORIES } from './defaults';
import type { AppData, Transaction } from './types';

const t = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'expense', amount: 100, date: '2026-11-01', accountId: 'bank', createdAt: '', ...over });
const on = new Date(2026, 10, 18);

describe('can I afford it', () => {
  // 3 past cycles of 1,00,000 income and 60,000 spending; 1,50,000 in the bank; nothing due.
  const base: AppData = {
    ...buildDemoData(on),
    accounts: [{ id: 'bank', name: 'Bank', type: 'bank', openingBalance: 30000, createdAt: '' }],
    transactions: ['2026-08-05', '2026-09-05', '2026-10-05'].flatMap((date) => [t({ type: 'income', amount: 100000, date, categoryId: 'salary' }), t({ amount: 60000, date, categoryId: 'rent' })]),
    bills: [],
    emis: [],
    policies: [],
    documents: [],
    goals: [{ id: 'g', name: 'Goa trip', target: 50000, saved: 0, deadline: '2027-03-01' }],
  };

  it('says yes when free money (bank − dues − a month of spending) covers it', () => {
    const r = affordability(base, 50000, on);
    expect(r).toMatchObject({ liquid: 150000, cushion: 60000, free: 90000, surplus: 40000, verdict: 'yes', months: 0 });
  });

  it('says how many months of saving it takes otherwise, and which goals it delays', () => {
    const r = affordability(base, 170000, on);
    expect(r).toMatchObject({ verdict: 'wait', months: 2, goalsDelayed: ['Goa trip'] });
  });
});

describe('price rise watcher', () => {
  it('flags a steady payment that got 10%+ dearer, but not groceries that always vary', () => {
    const txns = [
      ...['2026-07-10', '2026-08-10', '2026-09-10'].map((date) => t({ merchant: 'Netflix', amount: 39, date })),
      t({ merchant: 'Netflix', amount: 45, date: '2026-11-10' }),
      ...[300, 900, 450, 1200].map((amount, i) => t({ merchant: 'FreshMart', amount, date: `2026-1${i % 2}-0${i + 1}` })),
    ];
    expect(priceRises(txns, on)).toEqual([{ merchant: 'Netflix', before: 39, now: 45, pct: 15, date: '2026-11-10' }]);
  });
});

describe('weekly story', () => {
  it('sums the last 7 days against the week before', () => {
    const txns = [
      t({ amount: 500, date: '2026-11-18', categoryId: 'dining', merchant: 'Cafe' }),
      t({ amount: 300, date: '2026-11-15', categoryId: 'groceries', merchant: 'FreshMart' }),
      t({ amount: 1000, date: '2026-11-08', categoryId: 'dining' }),
    ];
    const w = weekStory(txns, DEFAULT_CATEGORIES, on);
    expect(w).toMatchObject({ from: '2026-11-12', to: '2026-11-18', spent: 800, previous: 1000, change: -20, noSpendDays: 5, biggestDay: { date: '2026-11-18', amount: 500 } });
    expect(w.mover).toEqual({ label: 'Dining & Food delivery', diff: -500 });
  });
});
