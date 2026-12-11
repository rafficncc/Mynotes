import { describe, expect, it } from 'vitest';
import { answerQuestion, isQuestion } from './ask';
import { DEFAULT_CATEGORIES } from './defaults';
import { buildDemoData } from './demo';
import type { AppData, Transaction } from './types';

const on = new Date(2026, 11, 11); // 11 Dec 2026
const money = (n: number) => `₹${Math.round(n)}`;
let n = 0;
const tx = (t: Partial<Transaction>): Transaction => ({ id: `t${n++}`, type: 'expense', amount: 0, date: '2026-12-05', accountId: 'bank', createdAt: '2026-12-05', ...t });

const data = {
  accounts: [
    { id: 'cash', name: 'Cash', type: 'cash', openingBalance: 2000, createdAt: '2026-01-01' },
    { id: 'bank', name: 'HDFC Savings', type: 'bank', openingBalance: 50000, createdAt: '2026-01-01' },
  ],
  transactions: [
    tx({ amount: 250, merchant: 'Coffee Day', categoryId: 'dining' }),
    tx({ amount: 750, merchant: 'Swiggy', categoryId: 'dining' }),
    tx({ amount: 500, merchant: 'Big Bazaar', categoryId: 'groceries' }),
    tx({ amount: 400, merchant: 'Swiggy', categoryId: 'dining', date: '2026-11-20' }),
    tx({ amount: 100, merchant: 'Fuel', categoryId: 'transport', accountId: 'cash' }),
    tx({ type: 'income', amount: 45000, categoryId: 'salary', date: '2026-12-01' }),
    tx({ type: 'transfer', amount: 5000, accountId: 'bank', toAccountId: 'people', person: 'Ravi' }),
  ],
  categories: DEFAULT_CATEGORIES,
  budgets: [{ categoryId: 'dining', monthlyLimit: 2000 }],
  emis: [],
  bills: [],
  settings: { cycleStartDay: 1 },
} as unknown as AppData;

describe('isQuestion', () => {
  it('tells questions from entries', () => {
    expect(isQuestion('How much did I spend on food?')).toBe(true);
    expect(isQuestion('who owes me')).toBe(true);
    expect(isQuestion('Petrol spend this year')).toBe(true);
    expect(isQuestion('spend in 2026')).toBe(true);
    expect(isQuestion('Fuel 100 cash')).toBe(false);
    expect(isQuestion('Got salary 45000')).toBe(false);
    expect(isQuestion('spent 450 on petrol')).toBe(false);
  });
});

describe('answerQuestion', () => {
  const ask = (q: string) => answerQuestion(q, data, money, on);

  it('totals a category this month and compares with last month', () => {
    const a = ask('How much did I spend on dining this month?')!;
    expect(a.title).toBe('₹1000 on Dining & Food delivery · Dec 2026');
    expect(a.sub).toBe('2 entries · ₹600 more than Nov 2026');
    expect(a.rows?.[0]).toEqual({ label: 'Swiggy', value: 750 });
  });

  it('totals a shop', () => {
    expect(ask('spend on swiggy?')!.title).toBe('₹750 on Swiggy · Dec 2026');
    expect(ask('swiggy spend in november')!.title).toBe('₹400 on Swiggy · Nov 2026');
  });

  it('answers balances, people, budgets, income and biggest', () => {
    expect(ask('how much is in my bank?')!.title).toBe('₹88100 in HDFC Savings'); // 50000 − 1900 spent + 45000 − 5000 lent
    expect(ask('cash balance')!.title).toBe('₹1900 in Cash');
    expect(ask('who owes me money?')!.title).toBe('1 person owes you ₹5000');
    expect(ask('budget left for dining')!.title).toBe('₹1000 left of ₹2000');
    expect(ask('income this month')!.title).toBe('₹45000 income · Dec 2026');
    expect(ask('biggest expense this month')!.title).toBe('Biggest: ₹750');
  });

  it('returns null for things it cannot know', () => {
    expect(ask('what is my credit score?')).toBeNull();
  });

  it('answers every example chip on the demo data', () => {
    const demo = buildDemoData(on);
    for (const q of ['Food spend this month?', 'How much is in my bank?', 'Who owes me money?', 'Bills due this week', 'Biggest expense last month', 'Budget left for shopping', 'When does my car loan end?', 'Petrol spend this year']) {
      expect(answerQuestion(q, demo, money, on), q).not.toBeNull();
    }
  });
});
