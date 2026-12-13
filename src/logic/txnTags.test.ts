import { describe, expect, it } from 'vitest';
import { txnTagger } from './txnTags';
import type { Account, Transaction } from './types';

const a = (id: string, type: Account['type'], over: Partial<Account> = {}): Account => ({ id, name: id, type, openingBalance: 0, createdAt: '', ...over });
const accounts = [a('bank', 'bank'), a('loan', 'loan'), a('cc', 'credit_card'), a('cc2', 'credit_card'), a('ef', 'bank', { emergencyKept: 5000 }), a('mf', 'investment', { sips: [{ name: 'Index', amount: 5000, day: 5 }] }), a('stocks', 'investment')];
const tag = txnTagger(accounts, [{ id: 'b', name: 'House rent', type: 'rent', amount: 20000, frequency: 'monthly', dueDate: '2026-12-01', remindDaysBefore: 3 }]);
const t = (over: Partial<Transaction>): Transaction => ({ id: 'x', type: 'transfer', amount: 100, date: '2026-12-01', accountId: 'bank', createdAt: '', ...over });

describe('transaction tags', () => {
  it('tags only the special entries', () => {
    expect(tag(t({ toAccountId: 'loan' }))).toBe('loan_emi');
    expect(tag(t({ toAccountId: 'cc' }))).toBe('card_bill');
    expect(tag(t({ accountId: 'cc2', toAccountId: 'cc' }))).toBeUndefined();
    expect(tag(t({ toAccountId: 'ef', note: 'Emergency fund top-up' }))).toBe('emergency');
    expect(tag(t({ toAccountId: 'ef', planKey: 'plan-ef-ef@2026-12-01' }))).toBe('emergency');
    expect(tag(t({ accountId: 'ef', toAccountId: 'bank' }))).toBeUndefined();
    expect(tag(t({ toAccountId: 'mf' }))).toBe('sip');
    expect(tag(t({ toAccountId: 'stocks' }))).toBeUndefined();
    expect(tag(t({ type: 'expense', categoryId: 'insurance', merchant: 'Term plan premium' }))).toBe('insurance');
    expect(tag(t({ type: 'expense', categoryId: 'rent', merchant: 'house rent ' }))).toBe('bill');
    expect(tag(t({ type: 'expense', categoryId: 'groceries', merchant: 'FreshMart' }))).toBeUndefined();
  });
});
