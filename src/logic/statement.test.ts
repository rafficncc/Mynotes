import { describe, expect, it } from 'vitest';
import { accountStatement, monthSummary, rangeSummary } from './statement';
import type { Account, Transaction } from './types';

const acc = (id: string, over: Partial<Account> = {}): Account => ({ id, name: id, type: 'bank', openingBalance: 0, createdAt: '', ...over });
const tx = (id: string, over: Partial<Transaction>): Transaction => ({ id, type: 'expense', amount: 0, date: '2026-12-01', accountId: 'enbd', createdAt: id, ...over });

describe('account statement', () => {
  const accounts = [acc('enbd', { openingBalance: 1000 }), acc('adib'), acc('debit', { type: 'debit_card', linkedBankId: 'enbd' }), acc('nre', { currency: 'INR' })];
  const txns = [
    tx('a', { type: 'income', amount: 5000, date: '2026-11-28' }),
    tx('b', { amount: 200, date: '2026-12-02', accountId: 'debit' }),
    tx('c', { type: 'transfer', amount: 1500, date: '2026-12-05', toAccountId: 'adib' }),
    tx('d', { type: 'transfer', amount: 100, toAmount: 2260, date: '2026-12-06', toAccountId: 'nre' }),
    tx('e', { amount: 50, date: '2026-12-03', accountId: 'adib' }),
  ];
  it('lists the account’s entries (and its debit card), newest first, with the balance after each', () => {
    const s = accountStatement(accounts, txns, 'enbd');
    expect(s.map((l) => [l.t.id, l.delta, l.after])).toEqual([['d', -100, 4200], ['c', -1500, 4300], ['b', -200, 5800], ['a', 5000, 6000]]);
    expect(accountStatement(accounts, txns, 'adib').map((l) => [l.t.id, l.delta, l.after])).toEqual([['c', 1500, 1450], ['e', -50, -50]]);
    expect(accountStatement(accounts, txns, 'nre')[0].delta).toBe(2260);
  });
  it('sums one month', () => {
    const m = monthSummary(accountStatement(accounts, txns, 'enbd'), 1000, '2026-12');
    expect([m.open, m.moneyIn, m.moneyOut, m.close, m.lines.length]).toEqual([6000, 0, -1800, 4200, 3]);
  });
  it('sums any date range, both ends included', () => {
    const lines = accountStatement(accounts, txns, 'enbd');
    const r = rangeSummary(lines, 1000, '2026-11-28', '2026-12-02');
    expect([r.open, r.moneyIn, r.moneyOut, r.close, r.lines.length]).toEqual([1000, 5000, -200, 5800, 2]);
    expect(rangeSummary(lines, 1000, '2026-12-07', '2026-12-31').lines).toEqual([]);
  });
});
