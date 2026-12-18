import { describe, expect, it } from 'vitest';
import { cardCycleInfo, cardEmiForForm, cardEmiFromBank, emiBlocked } from './creditCard';
import { parseDate } from './dates';
import { cardEmiCharges } from './emi';
import { dueCardEmiSpends } from './payments';
import type { Account, EmiPlan, Transaction } from './types';

const card: Account = { id: 'cc', name: 'Card', type: 'credit_card', openingBalance: 0, billingDay: 28, dueDay: 18, createdAt: '' };
// Running EMI added on 1 Nov: instalments on the 10th; only 10 Nov onwards go on the card
const plan: EmiPlan = { id: 'p', name: 'Phone', kind: 'card_emi', accountId: 'cc', principal: 12000, monthlyAmount: 1000, totalMonths: 12, startDate: '2026-06-10', remindDaysBefore: 3, billedFrom: '2026-11-01' };

describe('running card EMIs on the card bill', () => {
  it('bills only instalments from when the EMI was added', () => {
    expect(cardEmiCharges([plan], 'cc', parseDate('2026-12-15')).map((c) => c.date.getDate() + '/' + (c.date.getMonth() + 1))).toEqual(['10/11', '10/12']);
  });

  it('records each billed instalment once as spending, never twice on the bill', () => {
    const on = parseDate('2026-12-15');
    const spends = dueCardEmiSpends([plan], [], on);
    expect(spends.map((t) => [t.date, t.amount, t.merchant])).toEqual([['2026-11-10', 1000, 'Phone EMI 6/12'], ['2026-12-10', 1000, 'Phone EMI 7/12']]);
    const txns: Transaction[] = spends.map((t, i) => ({ ...t, id: String(i), createdAt: '' }));
    expect(dueCardEmiSpends([plan], txns, on)).toEqual([]);
    // Nov bill (28 Nov) has the 10 Nov instalment once, not twice
    expect(cardCycleInfo(card, txns, -2000, parseDate('2026-12-01'), [plan]).amountDue).toBe(1000);
  });

  it('converted purchases are not recorded again', () => {
    expect(dueCardEmiSpends([{ ...plan, billedFrom: undefined, transactionId: 't' }], [], parseDate('2026-12-15'))).toEqual([]);
  });

  it('limit free also takes off EMI instalments not billed yet', () => {
    const on = parseDate('2026-12-15');
    // Jan–May 2027 still to come: 5 × 1000 blocked on top of the 2000 owed
    expect(cardCycleInfo({ ...card, creditLimit: 20000 }, [], -2000, on, [plan]).available).toBe(13000);
    // A converted purchase is already in the balance
    expect(cardCycleInfo({ ...card, creditLimit: 20000 }, [], -2000, on, [{ ...plan, billedFrom: undefined, transactionId: 't' }]).available).toBe(18000);
  });
});

describe('card EMI typed as the bank shows it', () => {
  it('turns EMI balance 1,771.86 at 590.62 (one on this statement) into a plan with 2 still to bill', () => {
    const last = new Date(2026, 11, 5);
    const r = cardEmiFromBank(1771.86, 590.62, true, last, new Date(2027, 0, 5))!;
    expect(r).toEqual({ left: 2, toBill: 1181.24, totalMonths: 3, startDate: '2026-12-05', billedFrom: '2026-12-06' });
    const card = { id: 'c', name: 'Card', type: 'credit_card', openingBalance: 0, createdAt: '', billingDay: 5, dueDay: 30, creditLimit: 6000 } as Account;
    const plan = { id: 'p', name: 'EPP', kind: 'card_emi', accountId: 'c', principal: 1771.86, monthlyAmount: 590.62, remindDaysBefore: 3, totalMonths: r.totalMonths, startDate: r.startDate, billedFrom: r.billedFrom } as EmiPlan;
    const today = new Date(2026, 11, 18);
    expect(emiBlocked(card, [plan], today)).toBeCloseTo(1181.24);
    expect(cardEmiForForm([plan], 'c', 5, today)).toMatchObject({ balance: 1771.86, inStatement: true });
    expect(cardEmiFromBank(1000, 0, true, last, last)).toBeNull();
  });
});
