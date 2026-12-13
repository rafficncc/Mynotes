import { describe, expect, it } from 'vitest';
import { generateActions } from './actions';
import { buildDemoData } from './demo';
import { monthlyPlans, planDue, planHandled, planUndo } from './plans';
import { toISODate } from './dates';
import type { AppData } from './types';

const on = new Date(2026, 11, 8); // 8 Dec

const base = (over: Partial<AppData> = {}): AppData => {
  const d = buildDemoData(on);
  return {
    ...d,
    accounts: [
      { id: 'bank', name: 'Salary account', type: 'bank', openingBalance: 100000, createdAt: '' },
      { id: 'ef', name: 'Emergency fund', type: 'bank', openingBalance: 10000, emergencyKept: 10000, createdAt: '' },
      { id: 'mf', name: 'Index fund', type: 'investment', openingBalance: 0, sips: [{ name: 'Nifty 50', amount: 5000, day: 10, last: '2026-11-10' }, { name: 'Small cap', amount: 2000, day: 25, last: '2026-11-25' }], createdAt: '' },
    ],
    transactions: [],
    bills: [], emis: [], policies: [], goals: [], documents: [],
    settings: { ...d.settings, cycleStartDay: 1, emergencyAuto: { amount: 5000, day: 1, fromId: 'bank', toId: 'ef', last: '2026-10-01' } },
    ...over,
  };
};
const plans = (d: AppData) => generateActions(d, on).filter((a) => a.kind === 'plan');

describe('monthly plans (reminders, never recorded by themselves)', () => {
  it('shows the emergency top-up (missed months as one item) and a fund’s SIPs inside one item', () => {
    const [ef, fund] = plans(base());
    expect([ef.title, toISODate(ef.date), ef.status, ef.plan?.missed]).toEqual(['Emergency fund top-up', '2026-12-01', 'overdue', 1]);
    expect([fund.title, toISODate(fund.date), fund.status, fund.amount]).toEqual(['SIPs · Index fund', '2026-12-10', 'due', 7000]);
    expect(fund.children?.map((c) => [c.title, toISODate(c.date), c.status])).toEqual([
      ['SIP · Nifty 50', '2026-12-10', 'due'],
      ['SIP · Small cap', '2026-12-25', 'upcoming'],
    ]);
  });

  it('keeps done and skipped SIPs in the fund item until the month ends', () => {
    const d = base();
    const sips = [{ name: 'Nifty 50', amount: 5000, day: 10, last: '2026-12-10' }, { name: 'Small cap', amount: 2000, day: 25, last: '2026-12-25', skipped: '2026-12-25' }];
    const half = { ...d, accounts: d.accounts.map((a) => (a.id === 'mf' ? { ...a, sips: [sips[0], { ...sips[1], last: '2026-11-25', skipped: undefined }] } : a)) };
    const f1 = plans(half)[1];
    expect([f1.status, f1.amount, f1.children?.map((c) => c.handled ?? 'todo')]).toEqual(['upcoming', 2000, ['done', 'todo']]);
    const all = { ...d, accounts: d.accounts.map((a) => (a.id === 'mf' ? { ...a, sips } : a)) };
    const f2 = plans(all)[1];
    expect([f2.status, f2.amount, f2.children?.map((c) => c.handled)]).toEqual(['done', 5000, ['done', 'skipped']]);
  });

  it('done or skipped clears this month and the missed ones before it', () => {
    const d = base();
    // The older plan in settings moves onto the fund account
    const r = planHandled(d, { kind: 'emergency', fundId: 'ef' }, '2026-12-01');
    expect([r.account?.id, r.account?.patch.topUp?.last, 'emergencyAuto' in (r.settings ?? {}), r.settings?.emergencyAuto]).toEqual(['ef', '2026-12-01', true, undefined]);
    const s = planHandled(d, { kind: 'sip', fundId: 'mf', index: 1 }, '2026-12-25', true);
    expect(s.account?.patch.sips?.map((x) => [x.last, x.skipped])).toEqual([['2026-11-10', undefined], ['2026-12-25', '2026-12-25']]);
    expect(toISODate(planDue(1, '2026-12-01', on).date)).toBe('2027-01-01');
  });

  it('stops the emergency top-up once the target is reached', () => {
    const d = base();
    // 20,000 a month spent → 6-month target 1,20,000
    const spent = ['2026-09-15', '2026-10-15', '2026-11-15'].map((date, i) => ({ id: `s${i}`, type: 'expense' as const, amount: 20000, date, accountId: 'bank', categoryId: 'groceries', createdAt: '' }));
    expect(plans({ ...d, transactions: spent }).map((a) => a.title)).toContain('Emergency fund top-up');
    const rich = { ...d, transactions: spent, accounts: d.accounts.map((a) => (a.id === 'ef' ? { ...a, openingBalance: 130000, emergencyKept: 130000 } : a)) };
    expect(plans(rich).map((a) => a.title)).not.toContain('Emergency fund top-up');
  });
});

it('keeps one top-up plan per emergency fund (one for each currency)', () => {
  const d = base();
  const two = { ...d, settings: { ...d.settings, emergencyAuto: undefined }, accounts: [...d.accounts.map((a) => (a.id === 'ef' ? { ...a, topUp: { amount: 1500, day: 1, fromId: 'bank', last: '2026-11-01' } } : a)), { id: 'ef2', name: 'SBI emergency', type: 'bank' as const, openingBalance: 0, currency: 'INR', topUp: { amount: 5000, day: 5, fromId: 'bank', last: '2026-11-05' }, createdAt: '' }] };
  expect(monthlyPlans(two).filter((p) => p.ref.kind === 'emergency').map((p) => [p.toId, p.amount, p.day])).toEqual([['ef', 1500, 1], ['ef2', 5000, 5]]);
});

it('a plan set up after this month’s day shows nothing as done (starts next month)', () => {
  const d = base();
  const fresh = { ...d, settings: { ...d.settings, emergencyAuto: undefined }, accounts: d.accounts.map((a) => (a.id === 'ef' ? { ...a, topUp: { amount: 5000, day: 1, fromId: 'bank', last: '2026-12-01', since: '2026-12-05' } } : a)) };
  expect(plans(fresh).filter((a) => a.title === 'Emergency fund top-up').map((a) => a.status)).not.toContain('done');
  const marked = { ...fresh, accounts: fresh.accounts.map((a) => (a.id === 'ef' ? { ...a, topUp: { ...a.topUp!, last: '2026-12-01', since: '2026-11-20' } } : a)) };
  expect(plans(marked).find((a) => a.title === 'Emergency fund top-up')?.status).toBe('done');
});

describe('goal savings reminders', () => {
  const data = (over: Partial<AppData['goals'][number]> = {}): AppData => ({ ...buildDemoData(on), settings: { ...buildDemoData(on).settings, emergencyAuto: undefined }, accounts: [{ id: 'bank', name: 'Bank', type: 'bank' as const, openingBalance: 0, createdAt: '' }, { id: 'rd', name: 'RD', type: 'bank' as const, openingBalance: 0, createdAt: '' }], goals: [{ id: 'g', name: 'Trip', target: 10000, saved: 2000, autoAmount: 1000, autoDay: 5, lastAuto: '2026-11-05', ...over }] });
  it('is a reminder that only adds to the goal when marked done', () => {
    const p = monthlyPlans(data()).find((x) => x.ref.kind === 'goal')!;
    expect(p).toMatchObject({ title: 'Save for Trip', amount: 1000, toId: undefined });
    expect(planHandled(data(), p.ref, '2026-12-05', false, 1500).goal?.patch).toMatchObject({ lastAuto: '2026-12-05', saved: 3500 });
    expect(planHandled(data(), p.ref, '2026-12-05', true).goal?.patch).toEqual({ lastAuto: '2026-12-05', autoSkipped: '2026-12-05' });
  });
  it('moves money only when both accounts are set, and stops at the target', () => {
    expect(monthlyPlans(data({ fromAccountId: 'bank', toAccountId: 'rd' }))[0].toId).toBe('rd');
    expect(monthlyPlans(data({ toAccountId: 'rd' }))[0].toId).toBeUndefined();
    expect(monthlyPlans(data({ saved: 10000 }))).toHaveLength(0);
    expect(generateActions(data(), on).some((a) => a.title === 'Save for Trip')).toBe(true);
  });
});

describe('new SIPs and undo', () => {
  it('a new SIP whose day has passed is due, not done', () => {
    const d = base({ accounts: [...base().accounts.slice(0, 2), { id: 'mf', name: 'Fund', type: 'investment', openingBalance: 0, sips: [{ name: 'Axis', amount: 3500, day: 2 }], createdAt: '' }] });
    const item = plans(d).find((a) => a.title === 'SIP · Axis')!;
    expect(item.status).toBe('overdue');
    expect(item.handled).toBeUndefined();
  });
  it('undo puts the month back to due', () => {
    const d = base();
    const ref = { kind: 'sip' as const, fundId: 'mf', index: 0 };
    const done = { ...d, accounts: d.accounts.map((a) => (a.id === 'mf' ? { ...a, ...planHandled(d, ref, '2026-12-10').account!.patch } : a)) };
    expect(plans(done).flatMap((a) => a.children ?? [a]).some((a) => a.handled === 'done')).toBe(true);
    const undone = { ...done, accounts: done.accounts.map((a) => (a.id === 'mf' ? { ...a, ...planUndo(done, ref, '2026-12-10').account!.patch } : a)) };
    expect(undone.accounts.find((a) => a.id === 'mf')!.sips![0]).toMatchObject({ last: '2026-11-10', skipped: undefined });
  });
});
