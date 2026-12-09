import { describe, expect, it } from 'vitest';
import type { ActionItem } from './actions';
import { parseDate } from './dates';
import { planUndo } from './plans';
import { lastPaidBefore, paidTxns } from './undo';
import { buildDemoData } from './demo';
import type { AppData, Transaction } from './types';

const on = new Date(2026, 11, 9);
const tx = (over: Partial<Transaction>): Transaction => ({ id: 'x', type: 'expense', amount: 690, date: '2026-12-08', accountId: 'bank', createdAt: '', ...over });

describe('undo a done item in Actions', () => {
  it('finds the linked bill payment and its old "last paid"; older payments go back a month', () => {
    const d = buildDemoData(on);
    const bill: ActionItem = { id: 'bill-done-b1', kind: 'bill', title: 'DEWA', subtitle: '', date: parseDate('2026-12-08'), remindOn: parseDate('2026-12-08'), status: 'done', icon: 'flash', billId: 'b1' };
    const data: AppData = { ...d, transactions: [tx({ id: 'p', paidFor: 'b1', prevPaid: '2026-11-07' }), tx({ id: 'other', paidFor: 'b2' })] };
    const found = paidTxns(data, bill);
    expect([found.map((t) => t.id), lastPaidBefore(bill, found)]).toEqual([['p'], '2026-11-07']);
    expect(lastPaidBefore(bill, [tx({ paidFor: 'b1', prevPaid: '' })])).toBeUndefined();
    expect(lastPaidBefore(bill, [])).toBe('2026-11-08');
  });

  it('includes an EMI payment’s interest part', () => {
    const d = buildDemoData(on);
    const emi: ActionItem = { id: 'emi-done-e', kind: 'emi', title: 'Loan EMI', subtitle: '', date: parseDate('2026-12-03'), remindOn: parseDate('2026-12-03'), status: 'done', icon: 'x', emiId: 'e' };
    const data: AppData = { ...d, transactions: [tx({ id: 'pay', type: 'transfer', date: '2026-12-03', paidFor: 'emi:e' }), tx({ id: 'int', date: '2026-12-03', interestOf: 'pay' })] };
    expect(paidTxns(data, emi).map((t) => t.id)).toEqual(['pay', 'int']);
  });

  it('puts a goal or emergency top-up back to due', () => {
    const d = buildDemoData(on);
    const data: AppData = { ...d, goals: [{ id: 'g', name: 'Trip', target: 10000, saved: 3000, autoAmount: 1000, autoDay: 5, lastAuto: '2026-12-05' }], accounts: [...d.accounts, { id: 'ef', name: 'EF', type: 'bank', openingBalance: 0, emergency: true, topUp: { amount: 500, day: 1, fromId: 'bank', last: '2026-12-01' }, createdAt: '' }] };
    expect(planUndo(data, { kind: 'goal', goalId: 'g' }, '2026-12-05', 1000).goal?.patch).toEqual({ lastAuto: '2026-11-05', autoSkipped: undefined, saved: 2000 });
    expect(planUndo(data, { kind: 'emergency', fundId: 'ef' }, '2026-12-01').account?.patch.topUp?.last).toBe('2026-11-01');
  });
});
