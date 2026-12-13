import { describe, expect, it } from 'vitest';
import { dipsIntoKept, emergencyFund, keepMarkedFunds, settleKept } from './balances';
import { planHandled, planUndo, monthlyPlans } from './plans';
import { buildDemoData } from './demo';
import type { Account, AppData, Transaction } from './types';

const acc = (over: Partial<Account> = {}): Account => ({ id: 'sbi', name: 'sbi nri', type: 'bank', openingBalance: 104000, createdAt: '', ...over });
const spend = (amount: number): Transaction => ({ id: 'x', type: 'expense', amount, date: '2026-12-13', accountId: 'sbi', createdAt: '' });

describe('emergency money kept aside in an ordinary account', () => {
  it('moves an old "whole account" fund over with its balance', () => {
    const old = [{ ...acc(), emergency: true }, acc({ id: 'cash', type: 'cash', openingBalance: 500 })] as Account[];
    const [sbi, cash] = keepMarkedFunds(old, [spend(4000)]);
    expect([sbi.emergencyKept, 'emergency' in sbi, cash.emergencyKept]).toEqual([100000, false, undefined]);
  });

  it('notes a payment that dips into it, without blocking', () => {
    const a = [acc({ emergencyKept: 75000 })];
    expect(dipsIntoKept(a, { sbi: 104000 }, 'sbi', 50000)).toEqual({ account: a[0], uses: 21000, left: 54000 });
    expect(dipsIntoKept(a, { sbi: 104000 }, 'sbi', 29000)).toBeNull();
  });

  it('shrinks to what is left after spending and remembers what was used', () => {
    const a = [acc({ emergencyKept: 75000 })];
    expect(settleKept(a, [], '2026-12-13')).toBeNull();
    const [s] = settleKept(a, [spend(50000)], '2026-12-13')!;
    expect([s.emergencyKept, s.emergencyUsed]).toEqual([54000, { amount: 21000, date: '2026-12-13', was: 75000 }]);
    // A second dip adds to the same use, still from the original amount
    const [s2] = settleKept([s], [spend(60000)], '2026-12-14')!;
    expect([s2.emergencyKept, s2.emergencyUsed]).toEqual([44000, { amount: 31000, date: '2026-12-14', was: 75000 }]);
    expect(emergencyFund([s2], { sbi: 30000 })).toBe(30000);
  });

  it('refills in the same account: Done keeps more aside, Undo takes it back, and it stops once refilled', () => {
    const d = buildDemoData(new Date(2026, 11, 13));
    const fund = acc({ emergencyKept: 54000, topUp: { amount: 3500, day: 1, fromId: 'sbi', until: 75000 } });
    const data: AppData = { ...d, accounts: [fund], transactions: [], goals: [], settings: { ...d.settings, emergencyAuto: undefined } };
    const [p] = monthlyPlans(data);
    expect([p.title, p.toId, p.fromId]).toEqual(['Keep aside for emergencies', undefined, 'sbi']);
    expect(planHandled(data, p.ref, '2026-12-01', false, 3500).account?.patch.emergencyKept).toBe(57500);
    expect(planHandled(data, p.ref, '2026-12-01', true).account?.patch.emergencyKept).toBeUndefined();
    expect(planUndo(data, p.ref, '2026-12-01', 3500).account?.patch.emergencyKept).toBe(50500);
    expect(monthlyPlans({ ...data, accounts: [{ ...fund, emergencyKept: 75000 }] })).toHaveLength(0);
  });
});
