import { describe, expect, it } from 'vitest';
import { spreadTxns } from './analytics';
import type { Transaction } from './types';

const t = (x: Partial<Transaction>) => ({ id: 'a', type: 'expense', amount: 100, date: '2027-01-31', accountId: 'b', ...x }) as Transaction;

describe('spreadTxns', () => {
  it('splits a spread expense into equal monthly parts that add up exactly', () => {
    const out = spreadTxns([t({ amount: 1000, spreadMonths: 3 })]);
    expect(out.map((x) => [x.id, x.date, x.amount])).toEqual([
      ['a', '2027-01-31', 333.34],
      ['a~1', '2027-02-28', 333.33],
      ['a~2', '2027-03-31', 333.33],
    ]);
  });
  it('leaves normal entries, income and transfers alone', () => {
    const list = [t({}), t({ type: 'income', spreadMonths: 3 }), t({ type: 'transfer', spreadMonths: 2 })];
    expect(spreadTxns(list)).toEqual(list);
  });
});
