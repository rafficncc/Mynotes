import { describe, expect, it } from 'vitest';
import { lastRate, PEOPLE_ACCOUNT_ID, personBalances, remittanceStats, sharedBill, splitBills, splitEqually } from './money2';
import type { Transaction } from './types';

const t = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'transfer', amount: 100, date: '2026-11-01', accountId: 'bank', createdAt: '', ...over });

describe('lend & borrow', () => {
  it('nets lending, borrowing and repayments per person', () => {
    const b = personBalances([
      t({ toAccountId: PEOPLE_ACCOUNT_ID, person: 'Ravi', amount: 5000 }), // lent
      t({ accountId: PEOPLE_ACCOUNT_ID, toAccountId: 'bank', person: 'ravi ', amount: 2000, date: '2026-11-05' }), // paid back
      t({ accountId: PEOPLE_ACCOUNT_ID, toAccountId: 'cash', person: 'Anu', amount: 1500 }), // borrowed
    ]);
    expect(b.find((x) => x.person === 'Ravi')).toMatchObject({ balance: 3000, last: '2026-11-05', count: 2 });
    expect(b.find((x) => x.person === 'Anu')?.balance).toBe(-1500);
  });

  it('splits equally, rounding in my share', () => {
    expect(splitEqually(1000, ['A', 'B'])).toEqual({ each: 333.33, mine: 333.34 });
  });
});

describe('currency & remittance', () => {
  it('remembers the last rate and sums remittances', () => {
    const txns = [
      t({ type: 'expense', categoryId: 'remittance', amount: 1015, fee: 15, fx: { currency: 'INR', amount: 22500, rate: 22.5 }, date: '2026-10-01' }),
      t({ type: 'expense', categoryId: 'remittance', amount: 2020, fee: 20, fx: { currency: 'INR', amount: 45400, rate: 22.7 }, date: '2026-11-01' }),
    ];
    expect(lastRate(txns, 'INR')).toBe(22.7);
    const s = remittanceStats(txns);
    expect(s).toMatchObject({ count: 2, sent: 3035, fees: 35, received: 67900, bestRate: 22.7, currency: 'INR' });
    expect(s.effectiveRate).toBeCloseTo(22.37, 2);
  });
});

describe('who pays what', () => {
  it('splits a shared bill paid by me or by a flatmate', () => {
    const mePaid = sharedBill({ total: 900, payer: 'me', people: ['Anu', 'Ravi'], accountId: 'bank', date: '2026-11-20', what: 'Electricity' });
    expect(mePaid.map((x) => [x.type, x.amount, x.person ?? '', x.toAccountId ?? ''])).toEqual([['expense', 300, '', ''], ['transfer', 300, 'Anu', PEOPLE_ACCOUNT_ID], ['transfer', 300, 'Ravi', PEOPLE_ACCOUNT_ID]]);
    const anuPaid = sharedBill({ total: 900, payer: 'Anu', people: ['Anu', 'Ravi'], accountId: 'bank', date: '2026-11-20', what: 'Internet' });
    expect(anuPaid.map((x) => [x.type, x.amount, x.person ?? '', x.accountId])).toEqual([['expense', 300, '', 'bank'], ['transfer', 300, 'Anu', PEOPLE_ACCOUNT_ID]]);
    // Anu is owed my share; my bank balance is unchanged until I pay her back
    expect(personBalances(anuPaid.map((x, i) => ({ ...x, id: String(i), createdAt: '' })))).toMatchObject([{ person: 'Anu', balance: -300 }]);
  });

  it('links the parts of a split bill, with typed amounts, and tracks paying back', () => {
    const parts = sharedBill({ total: 1000, payer: 'me', people: ['Ravi'], shares: { me: 600, Ravi: 400 }, accountId: 'bank', date: '2026-12-01', what: 'Dinner', splitId: 's1' });
    const txns = parts.map((x, i) => ({ ...x, id: String(i), createdAt: '' }));
    let b = splitBills(txns).get('s1')!;
    expect(b).toMatchObject({ total: 1000, mine: 600, payer: 'me', settled: false, parts: [{ person: 'Ravi', amount: 400, paidBack: 0 }] });
    txns.push({ id: 'r', type: 'transfer', amount: 400, date: '2026-12-05', accountId: PEOPLE_ACCOUNT_ID, toAccountId: 'bank', person: 'Ravi', settlesSplit: 's1', createdAt: '' });
    b = splitBills(txns).get('s1')!;
    expect(b.settled).toBe(true);
    const anu = splitBills(sharedBill({ total: 800, payer: 'Anu', people: ['Anu'], accountId: 'bank', date: '2026-12-01', what: 'Movie', splitId: 's2' }).map((x, i) => ({ ...x, id: String(i), createdAt: '' }))).get('s2')!;
    expect(anu).toMatchObject({ total: 800, mine: 400, payer: 'Anu', settled: false, parts: [{ person: 'Anu', amount: 400 }] });
  });
});
