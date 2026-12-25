import { describe, expect, it } from 'vitest';
import { generateActions, nextEmiDate, reminderDates, upcomingReminders } from './actions';
import { inMonth, projectMonthSpend } from './analytics';
import { cardCycleInfo } from './creditCard';
import { cycleBounds, cycleKeyOf, cycleLabel, parseDate, toISODate } from './dates';
import { buildDemoData } from './demo';
import { emiAmount, emiStatus, loanOutstanding } from './emi';
import { makeInvite, makeUpdate, mergeTransactions, parseInvite, parseUpdate, unsentSpends } from './familySync';
import { generateInsights } from './insights';
import { nicePrice, premiumPrice, regionalTips } from './region';
import { billOccurrences, nextBillDate } from './recurring';
import type { Account, Bill, EmiPlan, Transaction } from './types';

const d = parseDate;
const iso = toISODate;
const txn = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'expense', amount: 100, date: '2026-11-01', accountId: 'a', createdAt: '2026-11-01', ...over });

describe('spending cycle', () => {
  it('starts on salary day', () => {
    expect(cycleKeyOf('2026-11-24', 25)).toBe('2026-10');
    expect(cycleKeyOf('2026-11-25', 25)).toBe('2026-11');
    const { start, end } = cycleBounds('2026-11', 25);
    expect(iso(start)).toBe('2026-11-25');
    expect(iso(end)).toBe('2026-12-24');
    expect(cycleLabel('2026-11', 25)).toContain('25');
  });

  it('groups transactions by cycle', () => {
    const txns = [txn({ date: '2026-11-24' }), txn({ date: '2026-11-25' }), txn({ date: '2026-12-10' })];
    expect(inMonth(txns, '2026-11', 25)).toHaveLength(2);
    expect(inMonth(txns, '2026-11', 1)).toHaveLength(2);
  });

  it('projects over the cycle length', () => {
    // cycle 25 Nov – 24 Dec (30 days); on 4 Dec, 10 days elapsed
    expect(projectMonthSpend(1000, d('2026-12-04'), 25)).toBe(3000);
  });
});

describe('bills', () => {
  const bill = (over: Partial<Bill>): Bill => ({ id: 'b', name: 'Mobile', type: 'mobile', amount: 399, frequency: 'monthly', dueDate: '2026-08-12', remindDaysBefore: 3, ...over });

  it('repeats by frequency', () => {
    expect(billOccurrences(bill({ frequency: 'quarterly' }), d('2027-03-01')).map(iso)).toEqual(['2026-08-12', '2026-11-12', '2027-02-12']);
  });

  it('moves to the next due date after payment (early or late)', () => {
    expect(iso(nextBillDate(bill({}), d('2026-11-11'))!)).toBe('2026-11-12');
    expect(iso(nextBillDate(bill({ lastPaid: '2026-11-09' }), d('2026-11-11'))!)).toBe('2026-12-12');
    expect(iso(nextBillDate(bill({ lastPaid: '2026-11-15' }), d('2026-11-16'))!)).toBe('2026-12-12');
  });

  it('one-time fines disappear once paid', () => {
    expect(nextBillDate(bill({ frequency: 'once', lastPaid: '2026-11-01' }), d('2026-11-11'))).toBeNull();
  });
});

describe('EMI', () => {
  it('computes reducing-balance EMI', () => {
    expect(emiAmount(120000, 0, 12)).toBe(10000);
    expect(emiAmount(100000, 12, 12)).toBeCloseTo(8884.88, 1);
  });

  const plan: EmiPlan = { id: 'e', name: 'TV', kind: 'card_emi', accountId: 'c', transactionId: 't', principal: 30000, monthlyAmount: 5000, totalMonths: 6, startDate: '2026-09-10', remindDaysBefore: 3 };

  it('tracks progress', () => {
    const st = emiStatus(plan, d('2026-11-11'));
    expect(st.done).toBe(3);
    expect(st.remaining).toBe(3);
    expect(iso(st.next!)).toBe('2026-12-10');
  });

  it('works out the loan still owed from the EMIs left', () => {
    expect(loanOutstanding(emiAmount(600000, 9, 60), 9, 60)).toBeCloseTo(600000, -1);
    expect(loanOutstanding(10000, 0, 12)).toBe(120000);
    expect(loanOutstanding(12455, 9, 0)).toBe(0);
  });

  it('counts an instalment paid early, but not a late payment of the last one', () => {
    const early = emiStatus({ ...plan, lastPaid: '2026-12-02' }, d('2026-12-03'));
    expect([early.done, iso(early.next!)]).toEqual([4, '2027-01-10']);
    const late = emiStatus({ ...plan, lastPaid: '2026-11-14' }, d('2026-11-15'));
    expect(late.done).toBe(3);
  });

  it('counts a month only once it is marked paid', () => {
    const loan: EmiPlan = { id: 'l', name: 'Home', kind: 'loan_emi', principal: 0, monthlyAmount: 1000, totalMonths: 6, startDate: '2026-09-05', remindDaysBefore: 3, lastPaid: '2026-11-05' };
    const before = emiStatus(loan, d('2026-12-09'));
    expect([before.done, iso(before.next!)]).toEqual([3, '2026-12-05']);
    const after = emiStatus({ ...loan, lastPaid: '2026-12-09' }, d('2026-12-09'));
    expect([after.done, iso(after.next!)]).toEqual([4, '2027-01-05']);
  });

  it('bills card EMIs monthly instead of the full purchase', () => {
    const card: Account = { id: 'c', name: 'Card', type: 'credit_card', openingBalance: 0, createdAt: '', billingDay: 5, dueDay: 25 };
    const txns = [txn({ id: 't', accountId: 'c', amount: 30000, date: '2026-09-02', emiPlanId: 'e' })];
    const info = cardCycleInfo(card, txns, -30000, d('2026-11-11'), [plan]);
    // instalments on 10 Sep, 10 Oct billed up to the 5 Nov statement; full 30k not billed
    expect(info.amountDue).toBe(10000);
    expect(info.unbilled).toBe(5000); // 10 Nov instalment goes on the next statement
  });

  it('next loan instalment follows the last payment', () => {
    const loan: EmiPlan = { ...plan, kind: 'loan_emi', transactionId: undefined, lastPaid: '2026-11-08' };
    expect(iso(nextEmiDate(loan, d('2026-11-01'))!)).toBe('2026-12-10');
  });

  it('paying early covers the coming instalment, not the one already passed', () => {
    // Paid 24 Nov: 14 days before 10 Dec (16 days after 10 Nov), so 10 Dec is paid and 10 Jan is next
    const loan: EmiPlan = { ...plan, kind: 'loan_emi', transactionId: undefined, lastPaid: '2026-11-24' };
    expect(iso(nextEmiDate(loan, d('2026-11-24'))!)).toBe('2027-01-10');
    // Paid late on 15 Nov (next one 25 days away): covers 10 Nov
    expect(iso(nextEmiDate({ ...loan, lastPaid: '2026-11-15' }, d('2026-11-15'))!)).toBe('2026-12-10');
  });
});

describe('actions & reminders on demo data', () => {
  const on = d('2026-11-12');
  const data = buildDemoData(on);
  const actions = generateActions(data, on);

  it('lists bills, EMIs, card dues and expiring documents', () => {
    const kinds = new Set(actions.map((a) => a.kind));
    expect(kinds.has('bill')).toBe(true);
    expect(kinds.has('emi')).toBe(true);
    expect(kinds.has('document')).toBe(true);
    expect(actions.find((a) => a.title.startsWith('Traffic challan'))?.status).toBe('overdue');
    // Visa expires in 25 days: shown (30-day reminder reached) but not yet due soon
    expect(actions.find((a) => a.title.includes('Visa'))?.status).toBe('upcoming');
    expect(actions.some((a) => a.title.includes('Driving licence'))).toBe(false);
  });

  it('a fully paid card bill moves to done until the next statement', () => {
    const due = actions.find((a) => a.kind === 'card' && a.status !== 'done')!;
    const pay = txn({ id: 'pay', type: 'transfer', amount: due.amount!, date: toISODate(on), accountId: 'bank', toAccountId: due.accountId });
    const after = generateActions({ ...data, transactions: [...data.transactions, pay] }, on).filter((a) => a.accountId === due.accountId && a.kind === 'card');
    expect(after.map((a) => [a.status, a.amount, a.transactionId])).toEqual([['done', due.amount, 'pay']]);
    // Paying half leaves it to pay, not done
    const half = generateActions({ ...data, transactions: [...data.transactions, { ...pay, amount: due.amount! / 2 }] }, on).find((a) => a.accountId === due.accountId && a.kind === 'card');
    expect(half?.status).not.toBe('done');
  });

  it('groups by days to the due date, not the reminder date', () => {
    // e.g. an EMI due in 4 days with a 3-day reminder is due soon; a visa 25 days away with a 30-day reminder is later
    for (const a of actions.filter((x) => x.status !== 'done')) {
      const days = Math.round((a.date.getTime() - on.getTime()) / 86400000);
      expect(a.status).toBe(days < 0 ? 'overdue' : days <= 7 ? 'due' : 'upcoming');
    }
    const soon = generateActions(data, d('2026-12-01')).find((a) => a.title === 'Car loan EMI');
    expect(soon?.status).toBe('due');
  });

  it('schedules reminders for today or later, never the past', () => {
    const rem = upcomingReminders(data, on);
    expect(rem.length).toBeGreaterThan(3);
    const startOfToday = new Date(on.getFullYear(), on.getMonth(), on.getDate()).getTime();
    for (const r of rem) expect(r.date.getTime()).toBeGreaterThanOrEqual(startOfToday);
  });

  it('repeats bill reminders every N days until the due date, only for the next bill', () => {
    const bill: Bill = { id: 'b', name: 'Rent', type: 'rent', amount: 100, frequency: 'monthly', dueDate: '2026-11-20', remindDaysBefore: 7, remindEvery: 2 } as Bill;
    expect(reminderDates(d('2026-11-20'), 7, 2).map(iso)).toEqual(['2026-11-13', '2026-11-15', '2026-11-17', '2026-11-19']);
    expect(reminderDates(d('2026-11-20'), 3, 0).map(iso)).toEqual(['2026-11-17']);
    const rem = upcomingReminders({ ...data, bills: [bill], emis: [], policies: [], accounts: [] }, d('2026-11-14'), 40).filter((r) => r.id.startsWith('bill-b'));
    expect(rem.map((r) => iso(r.date))).toEqual(['2026-11-15', '2026-11-17', '2026-11-19', '2026-11-20', '2026-12-13', '2026-12-20']);
  });

  it('insights include member allowance and regional tips', () => {
    const ids = generateInsights(data, on).map((i) => i.id);
    expect(ids.some((id) => id.startsWith('region-IN'))).toBe(true);
  });
});

describe('region & premium', () => {
  it('prices premium per currency', () => {
    expect(premiumPrice('INR').amount).toBe(1999);
    expect(premiumPrice('INR', 'yearly').amount).toBe(499);
    expect(premiumPrice('USD').label).toBe('$22.99');
    expect(premiumPrice('AED').amount).toBe(84.99);
    expect(premiumPrice('AED', 'yearly').amount).toBe(21.99);
    expect(nicePrice(4650)).toBe(4699);
  });

  it('gives Gulf tips for AED', () => {
    const data = buildDemoData(d('2026-11-12'));
    data.settings.currencyCode = 'AED';
    const tips = regionalTips(data, data.transactions.slice(0, 50));
    expect(tips.length).toBeGreaterThan(0);
    expect(tips[0].id.startsWith('region-AE')).toBe(true);
  });
});

describe('family group codes', () => {
  it('round-trips invite and update codes and merges once', () => {
    const data = buildDemoData(d('2026-11-12'));
    data.group = { id: 'g1', name: 'Sharma family', code: 'ABC234', isAdmin: true };
    const inv = parseInvite(makeInvite(data.group, data.members));
    expect(inv.group.name).toBe('Sharma family');
    expect(inv.members.find((m) => m.id === 'wife')?.budget).toBe(8000);

    const code = makeUpdate(data, 'wife');
    const upd = parseUpdate(code, data);
    expect(upd.memberId).toBe('wife');
    const first = mergeTransactions([], upd.transactions, 'fw');
    const again = mergeTransactions(first.merged, upd.transactions, 'fw');
    expect(first.added).toBe(upd.transactions.length);
    expect(again.added).toBe(0);
  });

  it('counts the spends not sent to the organiser yet', () => {
    const data = buildDemoData(d('2026-11-12'));
    const t = (id: string, createdAt: string, type: 'expense' | 'transfer' = 'expense') => ({ id, type, amount: 100, date: '2026-11-10', accountId: 'cash', memberId: 'wife', createdAt });
    data.transactions = [t('a', '2026-11-01T10:00:00Z'), t('b', '2026-11-05T10:00:00Z'), t('c', '2026-11-06T10:00:00Z', 'transfer')];
    data.group = { id: 'g1', name: 'F', code: 'ABC234', isAdmin: false };
    expect(unsentSpends(data, 'wife')).toEqual({ count: 2, total: 200 });
    data.group.sentAt = '2026-11-03T00:00:00Z';
    expect(unsentSpends(data, 'wife')).toEqual({ count: 1, total: 100 });
  });
});

describe('base64 text conversion used by encrypted storage', async () => {
  const { base64ToUtf8, utf8ToBase64 } = await import('./familySync');
  it('round-trips any language', () => {
    const text = JSON.stringify({ note: 'दूध ₹60 · حليب · பால் · പാൽ · 🥛', n: 1 });
    expect(base64ToUtf8(utf8ToBase64(text))).toBe(text);
  });
});

describe('free plan limits', async () => {
  const { accountLimitReached } = await import('./region');
  const a = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({ id, name: id, type, openingBalance: 0, createdAt: '', ...extra });
  it('allows 3 accounts in each category, then asks for Premium', () => {
    const three = [a('cash', 'cash'), a('bank', 'bank'), a('upi', 'wallet'), a('people', 'people'), a('old', 'bank', { archived: true }), a('dc', 'debit_card', { linkedBankId: 'bank' })];
    expect(accountLimitReached(three, 'bank', false)).toBe(true);
    expect(accountLimitReached(three.slice(0, 2), 'bank', false)).toBe(false);
    // other categories have their own 3
    expect(accountLimitReached(three, 'investment', false)).toBe(false);
    expect(accountLimitReached(three, 'credit_card', false)).toBe(false);
    expect(accountLimitReached([a('f', 'deposit'), a('m', 'investment'), a('g', 'gold')], 'investment', false)).toBe(true);
    expect(accountLimitReached([a('l', 'loan'), a('p', 'property'), a('o', 'other')], 'loan', false)).toBe(true);
    expect(accountLimitReached([a('c1', 'credit_card'), a('c2', 'credit_card'), a('c3', 'credit_card')], 'credit_card', false)).toBe(true);
    expect(accountLimitReached(three, 'bank', true)).toBe(false);
  });
});

describe('free monthly uses', async () => {
  const { countUse, usesLeft, FREE_MONTHLY } = await import('./premium');
  it('counts scans per month and resets next month', () => {
    const nov = new Date(2026, 10, 20);
    let u = countUse(undefined, 'scans', nov);
    u = countUse(u, 'scans', nov);
    expect(usesLeft(u, 'scans', nov)).toBe(FREE_MONTHLY - 2);
    expect(usesLeft(u, 'voice', nov)).toBe(FREE_MONTHLY);
    expect(usesLeft(u, 'scans', new Date(2026, 11, 1))).toBe(FREE_MONTHLY);
  });
});

describe('paid off (card bills and loans)', () => {
  const acc = (id: string, type: Account['type']): Account => ({ id, name: id, type, openingBalance: 0, createdAt: '' });
  const accounts = [acc('bank', 'bank'), acc('cc', 'credit_card'), acc('cc2', 'credit_card'), acc('loan', 'loan'), acc('save', 'bank')];
  it('counts money sent to clear cards and loans, never purchases, savings moves or card-to-card', async () => {
    const { paidOff } = await import('./analytics');
    const txns = [
      txn({ id: 'buy', type: 'expense', amount: 500, accountId: 'cc' }),
      txn({ id: 'bill', type: 'transfer', amount: 500, accountId: 'bank', toAccountId: 'cc' }),
      txn({ id: 'emi', type: 'transfer', amount: 900, accountId: 'bank', toAccountId: 'loan' }),
      txn({ id: 'sav', type: 'transfer', amount: 200, accountId: 'bank', toAccountId: 'save' }),
      txn({ id: 'bt', type: 'transfer', amount: 300, accountId: 'cc2', toAccountId: 'cc' }),
    ];
    expect(paidOff(txns, accounts).map((t) => t.id)).toEqual(['bill', 'emi']);
  });
});
