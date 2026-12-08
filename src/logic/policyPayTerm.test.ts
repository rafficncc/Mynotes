import { describe, expect, it } from 'vitest';
import { parseDate, toISODate } from './dates';
import { nextBillDate } from './recurring';
import { policyBills } from './trackers';
import type { InsurancePolicy } from './types';

const term: InsurancePolicy = { id: 't', type: 'term', name: 'Term plan', premium: 20000, frequency: 'yearly', nextDue: '2024-03-10', remindDaysBefore: 15, renewalDate: '2060-03-10', premiumsUntil: '2028-03-10' };

describe('limited-pay policies', () => {
  it('has premiums due until the last premium date', () => {
    expect(toISODate(nextBillDate(policyBills([term])[0], parseDate('2026-12-08'))!)).toBe('2027-03-10');
    expect(toISODate(nextBillDate(policyBills([term])[0], parseDate('2027-12-08'))!)).toBe('2028-03-10');
  });

  it('has no premium due once all premiums are paid', () => {
    expect(nextBillDate(policyBills([term])[0], parseDate('2028-04-01'))).toBeNull();
    expect(nextBillDate(policyBills([{ ...term, lastPaid: '2028-03-05' }])[0], parseDate('2028-03-06'))).toBeNull();
  });

  it('a policy with no premium has no premium reminders', () => {
    expect(policyBills([{ ...term, premium: 0 }])).toEqual([]);
  });
});
