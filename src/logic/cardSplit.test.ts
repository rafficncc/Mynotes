import { describe, expect, it } from 'vitest';
import { cardCycleInfo, comingBills, splitOpening } from './creditCard';
import { parseDate, toISODate } from './dates';
import type { Account, EmiPlan, Transaction } from './types';

// The user's real example: limit 6,000, statement day 5, due day 30, added on 17 Dec.
const on = parseDate('2026-12-17');
const base: Account = { id: 'cc', name: 'Rewards', type: 'credit_card', openingBalance: 0, creditLimit: 6000, billingDay: 5, dueDay: 30, createdAt: '2026-12-17' };
// 3 × 590.62 running EMI, instalment 1 on 3 Dec (already on the 5 Dec bill), added today.
const emi: EmiPlan = { id: 'e', name: 'TV', kind: 'card_emi', accountId: 'cc', principal: 1771.86, monthlyAmount: 590.62, totalMonths: 3, startDate: '2026-12-03', remindDaysBefore: 3, billedFrom: '2026-12-17' };

const withSplit = (kind: 'statement' | 'none' | 'paid', due: number, unbilled: number, txns: Transaction[] = [], emis: EmiPlan[] = [emi]) => {
  const card = { ...base, openingSplit: splitOpening(base, txns, emis, on, kind, due, unbilled) };
  const moved = txns.reduce((s, t) => s + (t.type === 'expense' ? -t.amount : t.amount), 0);
  card.openingBalance = -(due + unbilled) - moved;
  return card;
};
const fmt = (b: ReturnType<typeof comingBills>) => b.map((x) => [toISODate(x.dueDate), Math.round(x.amount * 100) / 100, x.emi]);

describe('credit card opening split', () => {
  it('statement came: due, unbilled and EMI match the bank app', () => {
    const card = withSplit('statement', 2863.44, 1769);
    const info = cardCycleInfo(card, [], card.openingBalance, on, [emi]);
    expect(info.amountDue).toBeCloseTo(2863.44);
    expect(info.unbilled).toBeCloseTo(1769);
    expect(info.emiToBill).toBeCloseTo(1181.24);
    expect(info.outstanding + info.emiToBill).toBeCloseTo(5813.68);
    expect(info.available).toBeCloseTo(186.32);
    expect(info.emiInBill?.label).toBe('EMI 1 of 3');
    expect(fmt(comingBills(info, [emi], on))).toEqual([
      ['2026-12-30', 2863.44, 'EMI 1 of 3'],
      ['2027-01-30', 2359.62, 'EMI 2 of 3'],
      ['2027-02-28', 590.62, 'EMI 3 of 3'],
    ]);
  });

  it('unbilled moves onto the next bill on the statement date', () => {
    const card = withSplit('statement', 2863.44, 1769);
    const pay: Transaction = { id: 'p', type: 'transfer', amount: 2863.44, date: '2026-12-28', accountId: 'bank', toAccountId: 'cc', categoryId: '', createdAt: '' };
    const after = cardCycleInfo(card, [pay], card.openingBalance + 2863.44, parseDate('2027-01-06'), [emi]);
    // 3 Jan instalment is recorded by then; with no recorded spend, the plan's charge covers it.
    expect(after.amountDue).toBeCloseTo(1769 + 590.62);
    expect(toISODate(after.dueDate)).toBe('2027-01-30');
  });

  it('no statement yet: nothing due until the first statement', () => {
    const card = withSplit('none', 0, 1250, [], []);
    const info = cardCycleInfo(card, [], card.openingBalance, on, []);
    expect(info.amountDue).toBe(0);
    expect(info.unbilled).toBe(1250);
    expect(info.noBillYet).toBe(true);
    expect(fmt(comingBills(info, [], on))).toEqual([['2027-01-30', 1250, null]]);
    expect(cardCycleInfo(card, [], card.openingBalance, parseDate('2027-01-06'), []).amountDue).toBe(1250);
  });

  it('without an EMI only the due and the next bill show', () => {
    const card = withSplit('statement', 2863.44, 1769, [], []);
    const info = cardCycleInfo(card, [], card.openingBalance, on, []);
    expect(info.emiToBill).toBe(0);
    expect(info.available).toBeCloseTo(1367.56);
    expect(fmt(comingBills(info, [], on))).toEqual([
      ['2026-12-30', 2863.44, null],
      ['2027-01-30', 1769, null],
    ]);
  });

  it('editing later: spends already recorded are not counted twice', () => {
    const spend: Transaction = { id: 's', type: 'expense', amount: 300, date: '2026-12-10', accountId: 'cc', categoryId: 'food', createdAt: '' };
    // The bank's unbilled 1,769 already includes this 300 spend.
    const card = withSplit('statement', 2863.44, 1769, [spend], []);
    const info = cardCycleInfo(card, [spend], card.openingBalance - 300, on, []);
    expect(info.amountDue).toBeCloseTo(2863.44);
    expect(info.unbilled).toBeCloseTo(1769);
  });

  it('editing after a part payment keeps the due and unbilled as typed', () => {
    const pay: Transaction = { id: 'p', type: 'transfer', amount: 1000, date: '2026-12-12', accountId: 'bank', toAccountId: 'cc', categoryId: '', createdAt: '' };
    // 1,000 paid since the statement: the form now shows 1,863.44 still to pay.
    const card = withSplit('statement', 1863.44, 1769, [pay], []);
    const info = cardCycleInfo(card, [pay], card.openingBalance + 1000, on, []);
    expect(info.amountDue).toBeCloseTo(1863.44);
    expect(info.unbilled).toBeCloseTo(1769);
  });

  it('older cards without a split keep the whole amount as billed', () => {
    const card = { ...base, openingBalance: -4632.44 };
    expect(cardCycleInfo(card, [], -4632.44, on, []).amountDue).toBeCloseTo(4632.44);
  });
});
