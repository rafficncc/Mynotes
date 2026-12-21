import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { autoMatchAccounts, buildImport, catKey, guessType, propertyKind, similarAccounts, fileAccounts, findHeader, guessMapping, parseAmount, parseCsv, parseDateText, SKIP } from './csvImport';
import { readImportFile } from './xlsx';
import { DEFAULT_CATEGORIES } from './defaults';
import type { Account, Transaction } from './types';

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

  it('lists the file’s categories and follows the user’s choice for each', () => {
    const rows = parseCsv('Date,Category,Amount,Type,Description\n11/25/2026,groceries,300,Expense,Kirana\n11/26/2026,Pets,80,Expense,Vet\n11/27/2026,Pets,20,Expense,Food\n11/28/2026,Freelance,900,Income,\n11/29/2026,Gym,50,Expense,');
    const opts = { accountId: 'cash', sign: 'all_expense' as const, categories: DEFAULT_CATEGORIES, existing: [] };
    const r = buildImport(rows.slice(1), guessMapping(rows[0]), opts);
    expect(r.categories.map((c) => [c.name, c.income, c.rows, c.match?.how ?? null])).toEqual([
      ['Pets', false, 2, null],
      ['groceries', false, 1, 'same'],
      ['Freelance', true, 1, null],
      ['Gym', false, 1, null],
    ]);
    const pets = catKey('Pets', false);
    const picked = buildImport(rows.slice(1), guessMapping(rows[0]), { ...opts, categoryMap: { [pets]: `newcat:${pets}`, [catKey('Gym', false)]: '', [catKey('groceries', false)]: 'shopping' } });
    expect(picked.txns.map((t) => [t.categoryId, t.note])).toEqual([
      ['shopping', undefined],
      [`newcat:${pets}`, undefined],
      [`newcat:${pets}`, undefined],
      ['other_income', 'Freelance'],
      ['other', 'Gym'],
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

describe('bank statements with account details above the table', () => {
  it('finds the header row below the account details', () => {
    const text = 'Account Statement\nAccount Number: 1234\nPeriod: 01/11/2026 to 30/11/2026\n\nTransaction Date,Description,Debit,Credit,Balance\n02/11/2026,CARREFOUR,120.50,,5000\n03/11/2026,SALARY,,9000,14000\n';
    const rows = parseCsv(text);
    const h = findHeader(rows);
    expect(rows[h][0]).toBe('Transaction Date');
    const m = guessMapping(rows[h]);
    expect([m.date, m.description, m.debit, m.credit]).toEqual([0, 1, 2, 3]);
  });

  it('reads UTF-16 text and keeps a plain file starting at row 0', () => {
    const utf16 = '��Date,Amount\n02/11/2026,-5\n'.replace(/([^�])/g, '$1\u0000');
    expect(parseCsv(utf16)[0]).toEqual(['Date', 'Amount']);
    expect(findHeader(parseCsv('Date,Amount\n02/11/2026,-5'))).toBe(0);
  });

  it('spots old Excel and PDF files', () => {
    expect(readImportFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toBe('xls');
    expect(readImportFile(strToU8('%PDF-1.7'))).toBe('pdf');
    expect(readImportFile(strToU8('Date,Amount\n02/11/2026,5'))).toEqual([['Date', 'Amount'], ['02/11/2026', '5']]);
  });
});

describe('Excel export from another money app', () => {
  // Same layout as a common money-app export: Period, Accounts, Category, Note, AED, Income/Expense
  const sheet = (rows: string[]) =>
    `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r}</row>`).join('')}</sheetData></worksheet>`;
  const shared = ['Period', 'Accounts', 'Category', 'Note', 'AED', 'Income/Expense', 'Adib', 'Grocery', 'Horizon &amp; Co', 'Exp.', 'NBD', 'Rak bank cc', 'Cc bill', 'Transfer-Out', 'Transfer-In', 'Salary', 'Income', 'Cash wallet'];
  const s = (col: string, row: number, i: number) => `<c r="${col}${row}" t="s"><v>${i}</v></c>`;
  const n = (col: string, row: number, v: number) => `<c r="${col}${row}"><v>${v}</v></c>`;
  const xlsx = zipSync({
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(
      sheet([
        ['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => s(c, 1, i)).join(''),
        n('A', 2, 46349.64) + s('B', 2, 6) + s('C', 2, 7) + s('D', 2, 8) + n('E', 2, 14) + s('F', 2, 9),
        n('A', 3, 46348.5) + s('B', 3, 10) + s('C', 3, 11) + s('D', 3, 12) + n('E', 3, 3818) + s('F', 3, 13),
        n('A', 4, 46348.5) + s('B', 4, 11) + s('C', 4, 10) + s('D', 4, 12) + n('E', 4, 3818) + s('F', 4, 14),
        n('A', 5, 46320.4) + s('B', 5, 10) + s('C', 5, 15) + s('D', 5, 15) + n('E', 5, 26065) + s('F', 5, 16),
        n('A', 6, 46320.4) + s('B', 6, 17) + s('C', 6, 7) + s('D', 6, 7) + n('E', 6, 9) + s('F', 6, 9),
      ]),
    ),
  });
  const accounts = [
    { id: 'adib', name: 'ADIB', type: 'bank', openingBalance: 0, createdAt: '' },
    { id: 'nbd', name: 'NBD', type: 'bank', openingBalance: 0, createdAt: '' },
    { id: 'rak', name: 'Rak Bank CC', type: 'credit_card', openingBalance: 0, createdAt: '' },
    { id: 'old', name: 'Dubai first', type: 'credit_card', openingBalance: 0, createdAt: '', archived: true },
  ] as Account[];

  it('lists the file accounts and matches same names, closed accounts last', () => {
    const rows = readImportFile(xlsx) as string[][];
    const m = guessMapping(rows[0]);
    const names = fileAccounts(rows.slice(1), m);
    expect(names).toEqual([
      { name: 'Adib', rows: 1 },
      { name: 'NBD', rows: 2 },
      { name: 'Rak bank cc', rows: 1 },
      { name: 'Cash wallet', rows: 1 },
    ].sort((a, b) => b.rows - a.rows));
    expect(autoMatchAccounts(['Adib', 'NBD', 'Rak bank cc', 'Cash wallet', 'Dubai First'], accounts)).toEqual({ Adib: 'adib', NBD: 'nbd', 'Rak bank cc': 'rak', 'Dubai First': 'old' });
  });

  it('suggests similar names, sure or a guess to check', () => {
    const mine = [
      { id: 'cash', name: 'Cash wallet', type: 'cash' },
      { id: 'hdfc', name: 'HDFC Bank', type: 'bank' },
      { id: 'ef', name: 'Emergency fund – savings', type: 'bank' },
      { id: 'closed', name: 'Old Visa', type: 'credit_card', archived: true },
    ] as Account[];
    expect(similarAccounts(['Cash', 'HDFC', 'ENBD Savings', 'Old Visa Card', 'Mashreq card'], mine)).toEqual({
      Cash: { id: 'cash', sure: true },
      HDFC: { id: 'hdfc', sure: true },
      'ENBD Savings': { id: 'ef', sure: false },
    });
  });

  it('reads the sheet, maps its columns and puts each row in its own account', () => {
    const rows = readImportFile(xlsx) as string[][];
    expect(rows[1][3]).toBe('Horizon & Co');
    const m = guessMapping(rows[0]);
    expect([m.date, m.account, m.category, m.note, m.amount, m.type]).toEqual([0, 1, 2, 3, 4, 5]);
    const accountMap = { Adib: 'adib', NBD: 'nbd', 'Rak bank cc': 'rak', 'Cash wallet': SKIP };
    const r = buildImport(rows.slice(1), m, { accountId: 'adib', sign: 'minus_is_expense', categories: DEFAULT_CATEGORIES, existing: [], accountMap });
    expect(r.txns.map((t) => [t.type, t.date, t.accountId, t.toAccountId, t.amount])).toEqual([
      ['expense', '2026-11-23', 'adib', undefined, 14],
      ['transfer', '2026-11-22', 'nbd', 'rak', 3818],
      ['income', '2026-10-25', 'nbd', undefined, 26065],
    ]);
    expect(r.txns[0].merchant).toBe('Horizon & Co'); // Note text, since there's no Description column
    expect(r.transfers).toBe(1); // the Transfer-In half
    expect(r.skipped).toBe(1); // Cash wallet: skipped by the user
  });

  it('importing the same file twice adds nothing, and identical rows in one file all come in', () => {
    const rows = parseCsv(
      [
        'Date,Account,Category,Amount,Type',
        '2026-12-04,Cash,Transport,-35,Expense',
        '2026-12-04,Cash,Transport,-35,Expense',
        '2026-12-05,HDFC,Utilities,-410,Expense',
        '2026-12-06,HDFC,,500,Transfer-Out',
      ].join('\n'),
    );
    const m = guessMapping(rows[0]);
    m.category = 2;
    rows[4][2] = 'Cash';
    const opts = { accountId: 'cash', sign: 'minus_is_expense' as const, categories: DEFAULT_CATEGORIES, accountMap: { Cash: 'cash', HDFC: 'hdfc' } };
    const first = buildImport(rows.slice(1), m, { ...opts, existing: [] });
    expect(first.txns).toHaveLength(4);
    const saved = first.txns.map((t, i) => ({ ...t, id: String(i), createdAt: '' }) as Transaction);
    const again = buildImport(rows.slice(1), m, { ...opts, existing: saved });
    expect(again.txns).toHaveLength(0);
    expect(again.duplicates).toBe(4);
  });
});

describe('new account type from a name in the file', () => {
  it('spots cards, gold, property, investments, deposits and cash', () => {
    const names = ['Amex Gold', 'Gold wallet', 'Apartment Marina', 'Land purchase', 'Stocks portfolio', 'Emirates NBD FD', 'Cash wallet', 'Salary account'];
    expect(names.map(guessType)).toEqual(['credit_card', 'gold', 'property', 'property', 'investment', 'deposit', 'cash', 'bank']);
    expect(['Car loan ADCB', 'Home mortgage', 'Gold loan', 'Dubai Islamic Finance', 'ADCB credit card'].map(guessType)).toEqual(['loan', 'loan', 'loan', 'loan', 'credit_card']);
    expect(['Apartment Marina', 'Land purchase', 'Villa', 'Plot 12'].map(propertyKind)).toEqual(['flat', 'land', 'house', 'land']);
  });
});
