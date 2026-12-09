import { describe, expect, it } from 'vitest';
import { emiAmount, loanFromStart, loanOutstanding, monthsToClear } from './emi';

describe('loan from its start', () => {
  it('counts EMIs before today as paid and works out what is owed', () => {
    const m = emiAmount(400000, 6.99, 48);
    expect(Math.round(m)).toBe(9577);
    const s = loanFromStart(m, 6.99, 48, '2025-11-22', new Date(2026, 11, 9));
    expect(s.done).toBe(13);
    expect(s.left).toBe(35);
    expect(s.lastPaid).toBe('2026-11-22');
    expect(s.next?.getMonth()).toBe(11);
    expect(Math.abs(s.owed - 302400)).toBeLessThan(500);
  });
  it('an EMI due today is not yet paid; a future first EMI means none paid', () => {
    expect(loanFromStart(1000, 0, 10, '2026-12-09', new Date(2026, 11, 9)).done).toBe(0);
    expect(loanFromStart(1000, 0, 10, '2027-01-01', new Date(2026, 11, 9)).lastPaid).toBeUndefined();
  });
  it('months to clear inverts loanOutstanding', () => {
    expect(monthsToClear(380000, 9117, 6.99)).toBe(48);
    expect(monthsToClear(loanOutstanding(9117, 6.99, 35), 9117, 6.99)).toBe(35);
    expect(monthsToClear(100000, 500, 12)).toBe(Infinity);
    expect(monthsToClear(1000, 100, 0)).toBe(10);
  });
});
