import { describe, expect, it } from 'vitest';
import { buildImport, guessMapping, parseAmount, parseCsv, parseDateText } from './csvImport';
import { DEFAULT_CATEGORIES } from './defaults';
import type { Transaction } from './types';

describe('CSV import', () => {
  it('reads quoted cells, ; separators and dates and amounts in common formats', () => {
    expect(parseCsv('﻿Date;Note;Amount\r\n01/02/2026;"Cafe; ""Brew""";"1.234,50"\n\n')).toEqual([
      ['Date', 'Note', 'Amount'],
      ['01/02/2026', 'Cafe; "Brew"', '1.234,50'],
    ]);
    expect(parseDateText('2026-11-12 10:30')).toBe('2026-11-12');
    expect(parseDateText('12/11/2026')).toBe('2026-11-12');
    expect(parseDateText('11/25/2026', false)).toBe('2026-11-25');
    expect(parseDateText('12-Nov-26')).toBe('2026-11-12');
    expect(parseDateText('Nov 12, 2026')).toBe('2026-11-12');
    expect(parseDateText('hello')).toBeNull();
    expect([parseAmount('₹1,234.50'), parseAmount('(450)'), parseAmount('450 Dr'), parseAmount('12,50'), parseAmount('')]).toEqual([1234.5, -450, -450, 12.5, null]);
  });

  it('imports a bank statement with debit and credit columns, skipping rows already in the app', () => {
    const rows = parseCsv(
      [
        'Txn Date,Narration,Withdrawal Amt,Deposit Amt',
        '25/10/2026,SWIGGY ORDER,450.00,',
        '01/11/2026,SALARY NOV,,85000',
        '02/11/2026,FreshMart,1200,',
        'Opening balance,,,',
      ].join('\n'),
    );
    const m = guessMapping(rows[0]);
    expect(m).toEqual({ date: 0, description: 1, debit: 2, credit: 3 });
    const existing: Transaction[] = [{ id: 'x', type: 'expense', amount: 1200, date: '2026-11-02', accountId: 'bank', merchant: 'freshmart', createdAt: '' }];
    const r = buildImport(rows.slice(1), m, { accountId: 'bank', sign: 'minus_is_expense', categories: DEFAULT_CATEGORIES, existing });
    expect(r).toMatchObject({ duplicates: 1, bad: 1, transfers: 0 });
    expect(r.txns).toEqual([
      expect.objectContaining({ type: 'expense', amount: 450, date: '2026-10-25', merchant: 'SWIGGY ORDER', accountId: 'bank' }),
      expect.objectContaining({ type: 'income', amount: 85000, date: '2026-11-01', merchant: 'SALARY NOV' }),
    ]);
  });

  it('imports another app’s export with a type and category column', () => {
    const rows = parseCsv('Date,Category,Amount,Type,Description\n11/25/2026,Groceries,300,Expense,Kirana\n11/26/2026,Salary,5000,Income,\n11/27/2026,Transfer,100,Transfer,To savings');
    const r = buildImport(rows.slice(1), guessMapping(rows[0]), { accountId: 'cash', sign: 'all_expense', categories: DEFAULT_CATEGORIES, existing: [] });
    expect(r.transfers).toBe(1);
    expect(r.txns.map((t) => [t.date, t.type, t.categoryId])).toEqual([
      ['2026-11-25', 'expense', 'groceries'],
      ['2026-11-26', 'income', 'salary'],
    ]);
  });
});

describe('two-currency files', () => {
  it('imports only rows in the chosen account’s currency and counts the rest', () => {
    const rows = parseCsv('Date,Type,Amount,Currency,Account,Merchant\n2026-11-03,expense,412,AED,Salary,Carrefour\n2026-11-05,expense,3500,INR,NRE,Society\n2026-11-08,expense,690,aed,Salary,DEWA');
    const m = guessMapping(rows[0]);
    expect(m.currency).toBe(3);
    const r = buildImport(rows.slice(1), m, { accountId: 'bank', sign: 'minus_is_expense', categories: [], existing: [], currency: 'AED' });
    expect([r.txns.map((t) => t.merchant), r.otherCurrency]).toEqual([['Carrefour', 'DEWA'], { INR: 1 }]);
  });
});
