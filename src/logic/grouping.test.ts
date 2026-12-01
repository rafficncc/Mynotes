import { describe, expect, it } from 'vitest';
import { groupOf } from './grouping';

const today = new Date(2026, 11, 1); // Tue 1 Dec 2026; the week starts Mon 30 Nov

describe('transaction grouping', () => {
  it('groups by week, Monday to Sunday, then by month', () => {
    const g = (iso: string) => groupOf(iso, 'week', today).title;
    expect(g('2026-12-01')).toBe('This week');
    expect(g('2026-11-30')).toBe('This week');
    expect(g('2026-11-29')).toBe('Last week');
    expect(g('2026-11-23')).toBe('Last week');
    expect(g('2026-11-22')).toBe('2 weeks ago');
    expect(g('2026-11-09')).toBe('3 weeks ago');
    expect(g('2026-11-08')).toBe('November');
    expect(g('2025-10-04')).toBe('October 2025');
    expect(g('2026-12-09')).toBe('Upcoming');
  });

  it('groups by calendar month', () => {
    expect(groupOf('2026-12-01', 'month', today).title).toBe('This month');
    expect(groupOf('2026-11-15', 'month', today)).toEqual({ key: 'm-2026-11', title: 'November' });
  });
});
