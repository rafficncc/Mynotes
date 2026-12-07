import { describe, expect, it } from 'vitest';
import { dailyNudges } from './dailyNudge';

describe('dailyNudges', () => {
  const now = new Date(2026, 11, 7, 10, 0); // 7 Dec, 10 AM
  it('reminds tonight and the next evenings at the chosen hour', () => {
    const n = dailyNudges(['2026-12-06'], now, 21);
    expect(n.map((x) => [x.at.getDate(), x.at.getHours()])).toEqual([[7, 21], [8, 21], [9, 21]]);
    expect(n[0].title).toMatch(/Spent anything today/);
  });
  it('skips today once something was added for today', () => {
    expect(dailyNudges(['2026-12-07'], now, 21)[0].at.getDate()).toBe(8);
  });
  it('skips today after the time has passed', () => {
    expect(dailyNudges([], new Date(2026, 11, 7, 22, 0), 21)[0].at.getDate()).toBe(8);
  });
  it('switches to a catch-up after 3 quiet days', () => {
    const n = dailyNudges(['2026-12-03'], now, 21);
    expect(n[0].title).toMatch(/Catch up/);
    expect(n[0].body).toMatch(/4 days/);
  });
});
