import { describe, expect, it } from 'vitest';
import { parseDate } from './dates';
import { alreadyPaid, billPayment, emiInterest, emiPayment, monthlySip, premiumPayment } from './payments';
import type { Account, Transaction } from './types';

const on = parseDate('2026-11-18');
const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({ id, name: id, type, openingBalance: 0, createdAt: '2026-01-01', ...extra });
const accounts = [acc('cash', 'cash'), acc('bank', 'bank'), acc('loan', 'loan'), acc('card', 'credit_card')];

describe('payments from other screens become transactions', () => {
  it('pays bills and premiums from the bank by default', () => {
    expect(billPayment({ id: 'b', name: 'Electricity', type: 'electricity', amount: 2000, frequency: 'monthly', dueDate: '2026-11-08', remindDaysBefore: 3, categoryId: 'utilities' }, accounts, '2026-11-18'))
      .toMatchObject({ type: 'expense', amount: 2000, accountId: 'bank', categoryId: 'utilities', merchant: 'Electricity' });
    expect(premiumPayment({ id: 'p', type: 'health', name: 'Health', premium: 24000, frequency: 'yearly', nextDue: '2026-12-01', remindDaysBefore: 30 }, accounts, '2026-11-18'))
      .toMatchObject({ type: 'expense', amount: 24000, accountId: 'bank', categoryId: 'insurance' });
  });

  it('pays a loan EMI as a transfer that reduces the loan', () => {
    const plan = { id: 'e', name: 'Car loan', kind: 'loan_emi' as const, accountId: 'loan', principal: 1, monthlyAmount: 12500, totalMonths: 60, startDate: '2026-01-05', remindDaysBefore: 3 };
    expect(emiPayment(plan, accounts, '2026-11-18')).toMatchObject({ type: 'transfer', accountId: 'bank', toAccountId: 'loan', amount: 12500 });
    expect(emiPayment({ ...plan, kind: 'card_emi', accountId: 'card' }, accounts, '2026-11-18')).toMatchObject({ type: 'expense', accountId: 'card', categoryId: 'emi' });
  });

  it('splits a loan EMI into interest and principal', () => {
    const plan = { id: 'e', name: 'Car loan', kind: 'loan_emi' as const, accountId: 'loan', principal: 1, monthlyAmount: 12500, totalMonths: 60, startDate: '2026-01-05', remindDaysBefore: 3, interestRate: 9 };
    // 49 EMIs left by the schedule → ₹5,10,977 still owed at 9% → ₹3,832 interest; the rest reduces the loan.
    expect(emiInterest(plan, accounts, { loan: -600000 }, 12500, on)).toBe(3832);
    // A loan balance entered wrongly (e.g. with all the interest) doesn't change the split
    expect(emiInterest(plan, accounts, { loan: -900000 }, 12500, on)).toBe(3832);
    expect(emiInterest({ ...plan, interestRate: undefined }, accounts, { loan: -600000 }, 12500, on)).toBe(0);
    expect(emiInterest({ ...plan, accountId: 'bank' }, accounts, { bank: 1000 }, 12500)).toBe(0);
  });

  it('spots a payment that was already logged', () => {
    const txns = [{ id: '1', type: 'expense', amount: 2000, date: '2026-11-10', accountId: 'upi', merchant: 'Electricity board', createdAt: '' } as Transaction];
    expect(alreadyPaid('Electricity board', txns, on)).toBe(true);
    expect(alreadyPaid('Home broadband', txns, on)).toBe(false);
  });

  it('adds up the monthly SIPs in a fund', () => {
    const fund = acc('mf', 'investment', { sips: [{ name: 'Index fund', amount: 5000, day: 5 }, { name: 'Small cap', amount: 2000, day: 25 }] });
    expect(monthlySip({ ...fund, sipAmount: 1000 })).toBe(8000);
  });
});
