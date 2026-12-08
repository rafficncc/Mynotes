import { describe, expect, it } from 'vitest';
import { monthlyDueDates, sipCoveredDate, sipLastAfterPayment } from './payments';

describe('manual SIP payments', () => {
  it('covers the next SIP when paid early, else the last one', () => {
    expect(sipCoveredDate(10, '2026-12-03')).toBe('2026-12-10');
    expect(sipCoveredDate(10, '2026-12-10')).toBe('2026-12-10');
    expect(sipCoveredDate(10, '2026-12-12')).toBe('2026-12-10');
    expect(sipCoveredDate(10, '2026-12-25')).toBe('2027-01-10');
    expect(sipCoveredDate(10, '2026-11-15')).toBe('2026-11-10');
  });
  it('stops the automatic debit from recording a paid month again', () => {
    const last = sipLastAfterPayment(10, '2026-11-10', '2026-12-03');
    expect(last).toBe('2026-12-10');
    expect(monthlyDueDates(10, last, new Date(2026, 11, 15))).toEqual([]);
    expect(sipLastAfterPayment(10, '2027-01-10', '2026-12-03')).toBe('2027-01-10');
  });
});
