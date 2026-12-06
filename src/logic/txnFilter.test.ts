import { describe, expect, it } from 'vitest';
import { activeFilters, matchesFilter, NO_FILTER } from './txnFilter';
import type { Transaction } from './types';

const t = (over: Partial<Transaction>): Transaction => ({ id: 'x', type: 'expense', amount: 500, date: '2026-12-01', accountId: 'bank', createdAt: '', ...over });

describe('transaction filters', () => {
  it('passes everything with no filter', () => {
    expect(matchesFilter(t({}), NO_FILTER)).toBe(true);
    expect(activeFilters(NO_FILTER)).toBe(0);
  });
  it('filters by category, member, amount range and bill photo', () => {
    const f = { ...NO_FILTER, categories: ['groceries'], memberIds: ['me'], min: 100, max: 1000, withPhoto: true };
    expect(activeFilters(f)).toBe(4);
    expect(matchesFilter(t({ categoryId: 'groceries', memberId: 'me', photoUri: 'a.jpg' }), f)).toBe(true);
    expect(matchesFilter(t({ categoryId: 'dining', memberId: 'me', photoUri: 'a.jpg' }), f)).toBe(false);
    expect(matchesFilter(t({ categoryId: 'groceries', memberId: 'wife', photoUri: 'a.jpg' }), f)).toBe(false);
    expect(matchesFilter(t({ categoryId: 'groceries', memberId: 'me', photoUri: 'a.jpg', amount: 1500 }), f)).toBe(false);
    expect(matchesFilter(t({ categoryId: 'groceries', memberId: 'me' }), f)).toBe(false);
  });
  it('treats untagged spends as the whole family', () => {
    expect(matchesFilter(t({}), { ...NO_FILTER, memberIds: ['_family'] })).toBe(true);
  });
});
