import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from './defaults';
import { cleanShop, readStatement, statementItems, type PdfItem } from './pdfStatement';
import type { Transaction } from './types';
import card from './fixtures/statement-card.json';
import bank from './fixtures/statement-bank.json';
import enbd from './fixtures/statement-enbd.json';

// Fixtures: pdf.js text items of sample statements printed to PDF (same reading code as the app's WebView).
const pages = (x: unknown) => x as PdfItem[][];

describe('readStatement', () => {
  it('reads a credit card statement: spends, payment and refund, wrapped lines, card digits', () => {
    const st = readStatement(pages(card), '2026-12-15');
    expect(st.card).toBe(true);
    expect(st.last4).toBe('4821');
    expect(st.bank?.key).toBe('adcb');
    expect(st.currency).toBe('AED');
    expect(st.rows).toEqual([
      { date: '2026-11-02', desc: 'CARREFOUR MOE 4532 DUBAI AE', amount: 412.5, credit: false },
      { date: '2026-11-03', desc: 'ENOC 1043 DUBAI AE', amount: 180, credit: false },
      { date: '2026-11-05', desc: 'TALABAT', amount: 64, credit: false },
      { date: '2026-11-10', desc: 'PAYMENT - THANK YOU', amount: 3000, credit: true },
      { date: '2026-11-12', desc: 'AMAZON.AE REFUND', amount: 89, credit: true },
      { date: '2026-11-14', desc: 'NOON FOOD DUBAI MARINA BRANCH', amount: 1052.25, credit: false },
    ]);
  });

  it('reads a bank statement with withdrawal, deposit and balance columns', () => {
    const st = readStatement(pages(bank), '2026-12-15');
    expect(st.card).toBe(false);
    expect(st.bank?.key).toBe('hdfc');
    expect(st.rows.map((r) => [r.date, r.amount, r.credit])).toEqual([
      ['2026-11-02', 450, false],
      ['2026-11-05', 85000, true],
      ['2026-11-07', 2310.4, false],
    ]);
  });

  it('uses the billed AED amount for foreign spends and fills in the year', () => {
    const st = readStatement(pages(enbd), '2026-12-15');
    expect(st.last4).toBe('9034');
    expect(st.rows).toEqual([
      { date: '2026-10-28', desc: 'MAKEMYTRIP INDIA', amount: 528.4, credit: false },
      { date: '2026-11-02', desc: 'DEWA DUBAI', amount: 690, credit: false },
      { date: '2026-11-05', desc: 'AUTO PAYMENT RECEIVED', amount: 1500, credit: true },
    ]);
  });

  it('puts December rows in last year when the statement is read in January', () => {
    const items: PdfItem[][] = [[['Credit card statement', 20, 800, 100], ['Date', 20, 760, 20], ['Description', 100, 760, 50], ['Amount', 400, 760, 40], ['28 DEC', 20, 740, 30], ['LULU', 100, 740, 30], ['55.00', 405, 740, 30], ['03 JAN', 20, 720, 30], ['ADNOC', 100, 720, 30], ['90.00', 405, 720, 30]]];
    expect(readStatement(items, '2027-01-20').rows.map((r) => r.date)).toEqual(['2026-12-28', '2027-01-03']);
  });

  it('gives no rows for text that is not a statement', () => {
    expect(readStatement([[['Hello', 10, 10, 30]]], '2026-12-15').rows).toEqual([]);
  });
});

describe('statementItems', () => {
  const st = readStatement(pages(card), '2026-12-15');
  const already: Transaction = { id: 'x', type: 'expense', amount: 64, date: '2026-11-04', accountId: 'adcb', categoryId: 'dining', merchant: 'Talabat', createdAt: '' };

  it('makes spends, a refund and a card payment from the chosen bank; marks entries already in the app', () => {
    const items = statementItems(st, { accountId: 'adcb', payFromId: 'salary', categories: DEFAULT_CATEGORIES, existing: [already] });
    expect(items.map((i) => [i.txn.type, i.txn.amount, i.dup])).toEqual([
      ['expense', 412.5, false],
      ['expense', 180, false],
      ['expense', 64, true],
      ['transfer', 3000, false],
      ['income', 89, false],
      ['expense', 1052.25, false],
    ]);
    expect(items[3].txn).toMatchObject({ accountId: 'salary', toAccountId: 'adcb' });
    expect(items[0].txn.merchant).toBe('Carrefour Moe Dubai');
    expect(items[1].txn.categoryId).not.toBe('other');
  });

  it('leaves card payments out when no paying account is chosen', () => {
    const items = statementItems(st, { accountId: 'adcb', categories: DEFAULT_CATEGORIES, existing: [] });
    expect(items.filter((i) => i.skip).map((i) => i.txn.amount)).toEqual([3000]);
  });
});

it('cleanShop tidies bank text', () => {
  expect(cleanShop('UPI-SWIGGY-SWIGGY@ICICI')).toBe('Upi-Swiggy-Swiggy@Icici');
  expect(cleanShop('ENOC 1043 DUBAI AE')).toBe('Enoc Dubai');
});
