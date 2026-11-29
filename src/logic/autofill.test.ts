import { describe, expect, it } from 'vitest';
import { autoCategory, categoryImpact, loggingStreak, shopHistory, suggestShops, topCategories } from './autofill';
import { DEFAULT_CATEGORIES } from './defaults';
import type { Category, Transaction } from './types';

const t = (over: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), type: 'expense', amount: 100, date: '2026-11-01', accountId: 'bank', createdAt: '', ...over });
const cats: Category[] = [...DEFAULT_CATEGORIES, { id: 'rayyan', name: 'Rayyan school expenses', icon: 'school', color: '#000', kind: 'need', custom: true }];
const history = [
  t({ merchant: 'Al Madina', categoryId: 'groceries', accountId: 'upi', date: '2026-10-02' }),
  t({ merchant: 'Al Madina', categoryId: 'groceries', accountId: 'cash', date: '2026-11-02' }),
  t({ merchant: 'Lulu Hypermarket', categoryId: 'groceries' }),
  t({ merchant: 'House rent', categoryId: 'rent', amount: 18000, date: '2026-10-03' }),
  t({ merchant: 'House rent', categoryId: 'rent', amount: 18000, date: '2026-11-03', memberId: 'me' }),
  t({ merchant: 'Acme Corp', type: 'income', categoryId: 'salary', amount: 85000 }),
];

describe('auto-fill for new transactions', () => {
  it('remembers each shop: usual category, last account, and the amount when it never changes', () => {
    const h = shopHistory(history, 'expense');
    expect(h.find((x) => x.name === 'Al Madina')).toMatchObject({ count: 2, categoryId: 'groceries', accountId: 'cash', amount: 100 });
    expect(h.find((x) => x.name === 'House rent')).toMatchObject({ amount: 18000, memberId: 'me' });
    expect(suggestShops(h, 'al').map((x) => x.name)).toEqual(['Al Madina']);
    expect(suggestShops(h, 'market').map((x) => x.name)).toEqual(['Lulu Hypermarket']);
  });

  it('picks a category from history, your own category names, similar shops, then keywords', () => {
    expect(autoCategory('Al Madina', history, cats, 'expense')).toBe('groceries');
    expect(autoCategory('Rayyan books', history, cats, 'expense')).toBe('rayyan');
    expect(autoCategory('Lulu Karama', history, cats, 'expense')).toBe('groceries');
    expect(autoCategory('KFC Deira', history, cats, 'expense')).toBe('dining');
    expect(autoCategory('Spice Garden Restaurant', history, cats, 'expense')).toBe('dining');
    expect(autoCategory('ADNOC station', history, cats, 'expense')).toBe('transport');
    expect(autoCategory('DEWA', history, cats, 'expense')).toBe('utilities');
    expect(autoCategory('Netflix', history, cats, 'expense')).toBe('subscriptions');
    expect(autoCategory('xyzzy', history, cats, 'expense')).toBeUndefined();
    // Income only uses your own history, never spending categories
    expect(autoCategory('Acme Corp', history, cats, 'income')).toBe('salary');
    expect(autoCategory('KFC', history, cats, 'income')).toBeUndefined();
  });

  it('orders quick categories by how often you use them', () => {
    expect(topCategories(history, cats, 'expense', 2).map((c) => c.id)).toEqual(['groceries', 'rent']);
  });

  it('counts the logging streak and the effect on a category budget', () => {
    const days = ['2026-11-27', '2026-11-28', '2026-11-29'].map((date) => t({ date }));
    expect(loggingStreak(days, '2026-11-29')).toBe(3);
    expect(loggingStreak(days, '2026-11-30')).toBe(3); // nothing yet today: the streak still counts until tomorrow
    expect(loggingStreak(days, '2026-12-02')).toBe(0);
    const cycle = [t({ categoryId: 'dining', amount: 4000 }), t({ categoryId: 'dining', amount: 500 })];
    expect(categoryImpact(cycle, [{ categoryId: 'dining', monthlyLimit: 5000 }], 'dining', 800)).toEqual({ before: 4500, after: 5300, count: 3, limit: 5000, left: -300, alert: 100, pct: 106 });
    expect(categoryImpact(cycle, [{ categoryId: 'dining', monthlyLimit: 5000 }], 'dining', 0).alert).toBeNull();
    expect(categoryImpact([t({ categoryId: 'dining', amount: 3500 })], [{ categoryId: 'dining', monthlyLimit: 5000 }], 'dining', 600).alert).toBe(80);
    expect(categoryImpact([t({ categoryId: 'dining', amount: 1000 })], [{ categoryId: 'dining', monthlyLimit: 5000 }], 'dining', 600).alert).toBeNull();
    expect(categoryImpact(cycle, [], 'dining', 800).left).toBeNull();
  });
});
