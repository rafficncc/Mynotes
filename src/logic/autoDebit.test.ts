import { describe, expect, it } from 'vitest';
import { cardCycleInfo } from './creditCard';
import { parseDate } from './dates';
import { emiPayment, recordEmiPayment } from './payments';
import type { Account, EmiPlan, Transaction } from './types';

// Loan EMI on the 5th, auto-debit switched on 20 Oct
const plan: EmiPlan = { id: 'p', name: 'Car loan', kind: 'loan_emi', accountId: 'loan', principal: 500000, monthlyAmount: 12500, totalMonths: 48, startDate: '2026-01-05', remindDaysBefore: 3, autoDebitFrom: '2026-10-20', payFromId: 'b2' };
const accounts: Account[] = [
  { id: 'b1', name: 'Main bank', type: 'bank', openingBalance: 0, createdAt: '' },
  { id: 'b2', name: 'Salary bank', type: 'bank', openingBalance: 0, createdAt: '' },
  { id: 'loan', name: 'Car loan', type: 'loan', openingBalance: -400000, createdAt: '' },
];

describe('loan EMI payments', () => {
  it('pays from the chosen account', () => {
    expect(emiPayment(plan, accounts, '2026-12-05')).toMatchObject({ type: 'transfer', accountId: 'b2', toAccountId: 'loan', amount: 12500 });
  });

  it('records one payment with its interest linked inside it', () => {
    const added: Transaction[] = [];
    const add = (t: Omit<Transaction, 'id' | 'createdAt'>) => {
      const id = `t${added.length}`;
      added.push({ ...t, id, createdAt: '' });
      return id;
    };
    const id = recordEmiPayment(add, emiPayment(plan, accounts, '2026-12-05')!, 3000, 'Car loan');
    expect(added.map((t) => [t.type, t.amount, t.interestOf])).toEqual([['transfer', 9500, undefined], ['expense', 3000, id]]);
  });
});

describe('card bill paid in advance', () => {
  it('shows what was already paid towards the bill', () => {
    const card: Account = { id: 'cc', name: 'Card', type: 'credit_card', openingBalance: 0, billingDay: 5, dueDay: 25, createdAt: '' };
    const txns: Transaction[] = [
      { id: 'a', type: 'expense', amount: 10000, date: '2026-11-20', accountId: 'cc', createdAt: '' },
      { id: 'b', type: 'transfer', amount: 4000, date: '2026-12-07', accountId: 'b1', toAccountId: 'cc', createdAt: '' },
    ];
    const info = cardCycleInfo(card, txns, -6000, parseDate('2026-12-08'));
    expect([info.amountDue, info.paidSince]).toEqual([6000, 4000]);
  });
});
