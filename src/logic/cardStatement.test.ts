import { describe, expect, it } from 'vitest';
import { cardTransactionsIn, statementPeriods } from './creditCard';
import { toISODate } from './dates';
import type { Account, Transaction } from './types';

const card = { id: 'c', name: 'Card', type: 'credit_card', openingBalance: 0, createdAt: '', billingDay: 5, dueDay: 25 } as Account;
const t = (id: string, date: string, extra: Partial<Transaction> = {}) => ({ id, type: 'expense', amount: 100, date, accountId: 'c', createdAt: date, ...extra }) as Transaction;
const iso = (d: Date) => toISODate(d);

describe('card statement periods', () => {
  const ps = statementPeriods(card, new Date(2026, 11, 7), 2);
  it('starts with the unbilled period, then each bill', () => {
    expect(ps.map((p) => [iso(p.start), iso(p.end), p.unbilled])).toEqual([
      ['2026-12-06', '2027-01-05', true],
      ['2026-11-06', '2026-12-05', false],
      ['2026-10-06', '2026-11-05', false],
    ]);
  });
  it('lists spends and card payments of that period only', () => {
    const txns = [t('a', '2026-12-05'), t('b', '2026-12-06'), t('pay', '2026-11-20', { type: 'transfer', accountId: 'bank', toAccountId: 'c' }), t('other', '2026-11-20', { accountId: 'bank' })];
    expect(cardTransactionsIn(card, txns, ps[0]).map((x) => x.id)).toEqual(['b']);
    expect(cardTransactionsIn(card, txns, ps[1]).map((x) => x.id)).toEqual(['a', 'pay']);
  });
});
