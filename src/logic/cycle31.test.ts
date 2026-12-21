import { describe, expect, it } from 'vitest';
import { cycleBounds, cycleKeyOf, toISODate } from './dates';

const b = (key: string, sd: number) => {
  const { start, end } = cycleBounds(key, sd);
  return `${toISODate(start)}..${toISODate(end)}`;
};

describe('spending cycle on day 29–31', () => {
  it('starts on the last day of short months', () => {
    expect(b('2027-01', 30)).toBe('2027-01-30..2027-02-27');
    expect(b('2027-02', 30)).toBe('2027-02-28..2027-03-29');
    expect(b('2027-02', 31)).toBe('2027-02-28..2027-03-30');
    expect(b('2027-04', 31)).toBe('2027-04-30..2027-05-30');
    expect(b('2028-02', 30)).toBe('2028-02-29..2028-03-29');
  });
  it('puts each day in exactly one cycle', () => {
    expect(cycleKeyOf('2027-02-27', 30)).toBe('2027-01');
    expect(cycleKeyOf('2027-02-28', 30)).toBe('2027-02');
    expect(cycleKeyOf('2027-03-29', 30)).toBe('2027-02');
    expect(cycleKeyOf('2027-03-30', 30)).toBe('2027-03');
    expect(cycleKeyOf('2027-03-30', 31)).toBe('2027-02');
    expect(cycleKeyOf('2027-03-31', 31)).toBe('2027-03');
  });
});
