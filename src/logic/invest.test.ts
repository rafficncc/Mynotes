import { describe, expect, it } from 'vitest';
import { chitStatus, finYear, gainOf, gratuity, growTo, investReminders, maturityOf, ppfMaturity, putInThisYear } from './invest';
import type { Account, Transaction } from './types';

const acc = (a: Partial<Account>): Account => ({ id: 'x', name: 'X', type: 'investment', openingBalance: 0, createdAt: '', ...a });

describe('investment rules', () => {
  it('financial year and PPF maturity', () => {
    expect(finYear(new Date(2027, 1, 10))[0]).toEqual(new Date(2026, 3, 1));
    expect(ppfMaturity('2018-04-10')).toEqual(new Date(2034, 3, 1));
    expect(maturityOf({ investKind: 'govt_scheme', sub: 'ssy', openedOn: '2021-06-15' })).toEqual(new Date(2042, 5, 15));
    expect(maturityOf({ investKind: 'govt_scheme', sub: 'nsc', openedOn: '2024-01-01' })).toEqual(new Date(2029, 0, 1));
  });
  it('growth, gain, gratuity and chit', () => {
    expect(growTo(100000, 0, 10, 2)).toBe(121000);
    expect(growTo(0, 1000, 0, 3)).toBe(3000);
    expect(gainOf(240000, 205000)).toEqual({ gain: 35000, pct: 17.1 });
    expect(gainOf(100)).toBeUndefined();
    // 6 years on AED 10,000 basic: 5×21 + 1×30 days = 135 days → 45,000
    expect(gratuity(10000, '2020-12-09', new Date(2026, 11, 9))).toBeCloseTo(45000, -2);
    expect(gratuity(10000, '2026-06-01', new Date(2026, 11, 9))).toBe(0);
    const c = chitStatus({ chitMonths: 25, openedOn: '2026-03-05' }, 20000, 200000);
    expect(c.done).toBe(10);
    expect(c.left).toBe(300000);
    expect(c.ends).toEqual(new Date(2028, 2, 5));
  });
  it('reminders: update value, vesting, payouts, PPF yearly minimum', () => {
    const on = new Date(2026, 11, 9);
    const txns: Transaction[] = [{ id: 't', type: 'transfer', amount: 400, date: '2026-05-01', accountId: 'bank', toAccountId: 'ppf', createdAt: '' }];
    expect(putInThisYear('ppf', txns, on)).toBe(400);
    const r = investReminders(
      [
        acc({ id: 'st', name: 'Shares', investKind: 'stocks', updateEvery: 3, valueOn: '2026-10-01' }),
        acc({ id: 'rsu', name: 'RSU', investKind: 'foreign_stocks', vests: [{ date: '2027-03-15' }, { date: '2025-01-01' }] }),
        acc({ id: 'mis', name: 'MIS', investKind: 'govt_scheme', sub: 'mis', openedOn: '2026-01-20' }),
        acc({ id: 'ppf', name: 'PPF', investKind: 'ppf' }),
      ],
      txns,
      on,
    );
    const by = (id: string) => r.filter((x) => x.accountId === id);
    expect(by('st')[0].date).toEqual(new Date(2027, 0, 1));
    expect(by('rsu')).toHaveLength(1);
    expect(by('mis')[0].date).toEqual(new Date(2026, 11, 20));
    expect(by('ppf')[0].date).toEqual(new Date(2027, 2, 31));
    expect(investReminders([acc({ id: 'ppf', investKind: 'ppf' })], [{ ...txns[0], amount: 500 }], on)).toHaveLength(0);
  });
});
