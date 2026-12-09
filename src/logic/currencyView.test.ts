import { describe, expect, it } from 'vitest';
import { computeBalances, computeNetWorth } from './balances';
import { transactionsToCsv } from './csv';
import { curOf, placeLabel, storeCur, viewFor } from './currencyView';
import { buildDemoData } from './demo';
import { expenses } from './analytics';
import type { AppData, Transaction } from './types';

const on = new Date(2026, 11, 9);
const t = (p: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'expense', amount: 0, date: '2026-12-01', accountId: 'enbd', createdAt: '', ...p });

// Earns and spends AED in Dubai; NRE account and PPF in India (INR).
const demo = buildDemoData(on);
const data: AppData = {
  ...demo,
  settings: { ...demo.settings, currencyCode: 'AED', currency: 'AED ', locale: 'en-AE', homeCurrency: 'INR' },
  accounts: [
    { id: 'enbd', name: 'Emirates NBD', type: 'bank', openingBalance: 20000, createdAt: '' },
    { id: 'car', name: 'Car loan', type: 'loan', openingBalance: -48500, createdAt: '' },
    { id: 'nre', name: 'SBI NRE', type: 'bank', openingBalance: 10000, createdAt: '', currency: 'INR' },
    { id: 'ppf', name: 'PPF', type: 'investment', openingBalance: 540000, createdAt: '', currency: 'INR' },
  ],
  transactions: [
    t({ amount: 300, categoryId: 'groceries' }),
    t({ accountId: 'nre', amount: 2000, categoryId: 'utilities' }),
    // Sent home: AED 1,000 left, ₹22,600 arrived
    t({ type: 'transfer', accountId: 'enbd', toAccountId: 'nre', amount: 1000, toAmount: 22600 }),
    t({ type: 'transfer', accountId: 'nre', toAccountId: 'ppf', amount: 5000 }),
  ],
  bills: [{ id: 'b1', name: 'DEWA', type: 'electricity', amount: 400, frequency: 'monthly', dueDate: '2026-12-20', remindDaysBefore: 3 }, { id: 'b2', name: 'KSEB', type: 'electricity', amount: 1200, frequency: 'monthly', dueDate: '2026-12-20', remindDaysBefore: 3, currency: 'INR' }],
  policies: [{ id: 'p1', type: 'term', name: 'LIC term', premium: 20000, frequency: 'yearly', nextDue: '2027-03-01', remindDaysBefore: 15, currency: 'INR', sumAssured: 10000000 }],
};

describe('two currencies', () => {
  it('moves money between currencies with what left and what arrived', () => {
    const bal = computeBalances(data.accounts, data.transactions);
    expect(bal).toMatchObject({ enbd: 20000 - 300 - 1000, nre: 10000 - 2000 + 22600 - 5000, ppf: 545000 });
  });

  it('never adds AED and ₹ together: each view has its own accounts, spending, bills and policies', () => {
    const aed = viewFor(data, 'AED');
    const inr = viewFor(data, 'INR');
    const bal = computeBalances(data.accounts, data.transactions);
    expect(computeNetWorth(aed.accounts, bal).net).toBe(18700 - 48500);
    expect(computeNetWorth(inr.accounts, bal).net).toBe(25600 + 545000);
    expect(expenses(aed.transactions).reduce((s, x) => s + x.amount, 0)).toBe(300);
    expect(expenses(inr.transactions).reduce((s, x) => s + x.amount, 0)).toBe(2000);
    expect([aed.bills.map((b) => b.name), inr.bills.map((b) => b.name), aed.policies.length, inr.policies.length]).toEqual([['DEWA'], ['KSEB'], 0, 1]);
    // The cross-currency transfer shows on both sides; budgets stay with the main currency
    expect(inr.transactions.some((x) => x.toAmount === 22600)).toBe(true);
    expect(inr.budgets).toEqual([]);
    expect(inr.settings.currency).toBe('₹');
  });

  it('changes nothing for people with one currency', () => {
    const one = { ...data, settings: { ...data.settings, homeCurrency: undefined } };
    expect(viewFor(one, 'AED')).toBe(one);
    expect(curOf(data.accounts[2], one.settings)).toBe('AED');
    expect(storeCur('AED', data.settings)).toBeUndefined();
    expect(storeCur('INR', data.settings)).toBe('INR');
    expect(transactionsToCsv(one).split('\n')[0]).toBe('Date,Type,Amount,Account,To account,Category,Merchant,Member,Item,Qty,Note');
  });

  it('labels each side by country, and exports the currency of each entry', () => {
    expect([placeLabel('INR'), placeLabel('AED'), placeLabel('USD')]).toEqual(['🇮🇳 India', '🇦🇪 UAE', '🇺🇸 US']);
    const csv = transactionsToCsv(data).split('\n');
    expect(csv[0]).toContain('Amount,Currency,Arrived');
    expect(csv.some((l) => l.includes(',1000,AED,22600 INR,'))).toBe(true);
  });
});
