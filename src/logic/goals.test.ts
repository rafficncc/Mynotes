import { describe, expect, it } from 'vitest';
import { goalHistory, goalPace, syncGoals } from './goals';
import type { Goal, Transaction } from './types';

const goal = (over: Partial<Goal> = {}): Goal => ({ id: 'g', name: 'Family vacation', target: 10000, saved: 2200, ...over });
const t = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'transfer', amount: 1000, date: '2026-12-05', accountId: 'bank', toAccountId: 'save', createdAt: '', goalId: 'g', ...over });

describe('savings goals follow their transactions', () => {
  it('adds a saving, takes it off when deleted, and follows an edited amount', () => {
    const saving = t({ id: 's1' });
    const added = syncGoals([goal()], [], [saving])!;
    expect(added[0].saved).toBe(3200);
    const edited = syncGoals(added, [saving], [{ ...saving, amount: 1500 }])!;
    expect(edited[0].saved).toBe(3700);
    const deleted = syncGoals(edited, [{ ...saving, amount: 1500 }], [])!;
    expect(deleted[0].saved).toBe(2200);
  });

  it('take-outs and money used lower the goal; unlinked transactions change nothing', () => {
    expect(syncGoals([goal()], [], [t({ goalOut: true, amount: 700 })])![0].saved).toBe(1500);
    expect(syncGoals([goal()], [], [t({ goalId: undefined })])).toBeNull();
  });

  it('lists each saving, with older amounts as one "counted earlier" line', () => {
    const g = goal({ saved: 4200, counted: [{ id: 'c', date: '2026-10-12', amount: 1000 }] });
    const h = goalHistory(g, [t({ id: 's1' }), t({ id: 's2', date: '2026-11-05' })], (id) => ({ bank: 'Salary', save: 'Savings' })[id ?? '']);
    expect(h.map((e) => [e.date, e.amount, e.label])).toEqual([
      ['2026-12-05', 1000, 'Salary → Savings'],
      ['2026-11-05', 1000, 'Salary → Savings'],
      ['2026-10-12', 1000, 'Counted only'],
      ['', 1200, 'Counted earlier'],
    ]);
  });

  it('says how far ahead or behind a goal is', () => {
    // Half way from Jan 1 to Dec 31: should be near 5,000
    const g = goal({ saved: 4200, createdOn: '2027-01-01', deadline: '2027-12-31' });
    const p = goalPace(g, new Date(2027, 6, 2))!;
    expect(p.gap).toBeLessThan(-700);
    expect(p.gap).toBeGreaterThan(-900);
    expect(goalPace({ ...g, saved: 6000 }, new Date(2027, 6, 2))!.gap).toBeGreaterThan(0);
    expect(goalPace(goal(), new Date())).toBeNull(); // no deadline
  });
});
