import { describe, expect, it } from 'vitest';
import { shortfall } from './balances';
import type { Account } from './types';

const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}) => ({ id, name: id, type, openingBalance: 0, createdAt: '', ...extra }) as Account;
const accounts = [acc('sbi', 'bank'), acc('ppf', 'investment'), acc('card', 'credit_card'), acc('debit', 'debit_card', { linkedBankId: 'sbi' })];
const balances = { sbi: 104000, ppf: 240000, card: -2000, debit: 0 };

describe('not enough balance', () => {
  it('warns when a bank would go below zero, with what is left', () => {
    expect(shortfall(accounts, balances, 'sbi', 150000)).toMatchObject({ has: 104000, after: -46000 });
    expect(shortfall(accounts, balances, 'sbi', 104000)).toBeNull();
  });

  it('checks the linked bank for a debit card, and never warns for cards or investments', () => {
    expect(shortfall(accounts, balances, 'debit', 110000)?.account.id).toBe('sbi');
    expect(shortfall(accounts, balances, 'card', 50000)).toBeNull();
    expect(shortfall(accounts, balances, 'ppf', 999999)).toBeNull();
  });

  it('gives back the old amount when editing an entry from the same account', () => {
    expect(shortfall(accounts, balances, 'sbi', 150000, 50000)).toBeNull();
  });
});
