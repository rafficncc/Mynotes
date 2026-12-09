import { describe, expect, it } from 'vitest';
import { policyPayments } from './trackers';
import type { InsurancePolicy, Transaction } from './types';

const p = { id: 'p1', name: 'Health', premium: 100, frequency: 'yearly', nextDue: '2026-01-01', remindDaysBefore: 15, type: 'health' } as InsurancePolicy;
const t = (id: string, date: string, x: Partial<Transaction>) => ({ id, date, type: 'expense', amount: 100, accountId: 'b', createdAt: date, ...x }) as Transaction;

describe('policyPayments', () => {
  it('finds linked and older premiums by name, newest first, and nothing else', () => {
    const out = policyPayments([
      t('a', '2025-01-01', { merchant: 'Health premium' }),
      t('b', '2026-01-01', { paidFor: 'policy:p1', merchant: 'renamed' }),
      t('c', '2026-02-01', { paidFor: 'policy:p2', merchant: 'Health premium' }),
      t('d', '2026-03-01', { merchant: 'Groceries' }),
    ], p);
    expect(out.map((x) => x.id)).toEqual(['b', 'a']);
  });
});
