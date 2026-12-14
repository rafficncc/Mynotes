import { describe, expect, it } from 'vitest';
import { accountAsk, chatHints, chatPreview, heardEntry } from './chatHints';
import { DEFAULT_CATEGORIES } from './defaults';
import type { AppData, Transaction } from './types';

const acc = (id: string, name: string, type: string) => ({ id, name, type, openingBalance: 0, createdAt: '2026-01-01' });
const t = (x: Partial<Transaction>) => ({ id: `${x.merchant}${x.date}`, type: 'expense', accountId: 'nbd', categoryId: 'other', ...x }) as Transaction;
const data = {
  accounts: [acc('nbd', 'Emirates NBD', 'bank'), acc('cash', 'Cash', 'cash')],
  transactions: [
    t({ merchant: 'Haircut', amount: 250, date: '2026-12-02', categoryId: 'personal_care' }),
    t({ merchant: 'Haircut', amount: 200, date: '2026-11-02' }),
    t({ merchant: 'Petrol', amount: 120, date: '2026-12-10', accountId: 'cash', categoryId: 'transport' }),
    t({ type: 'transfer', amount: 500, date: '2026-12-01', accountId: 'nbd', toAccountId: 'people', person: 'Ravi' }),
  ],
  categories: DEFAULT_CATEGORIES,
  settings: { currencyCode: 'AED', cycleStartDay: 1 },
} as unknown as AppData;
const hints = (x: string) => chatHints(x, data, 'AED', '2026-12-14');
const preview = (x: string) => chatPreview(x, data, 'AED', '2026-12-14');

describe('chatHints', () => {
  it('offers your past entries, newest first, one per shop', () => {
    const h = hints('Hai');
    expect(h.sections[0]).toMatchObject({ kind: 'past', items: [{ fill: 'Haircut 250', title: 'Haircut 250' }] });
    expect(hints('pet').sections[0].items[0].fill).toBe('Petrol 120 from Cash');
  });
  it('lists accounts, categories and people after the right word', () => {
    expect(hints('Petrol 120 from ').sections[0]).toMatchObject({ kind: 'pick', title: 'Pay from' });
    expect(hints('Petrol 120 from ca').sections[0].items.map((x) => x.fill)).toEqual(['Petrol 120 from Cash ']);
    expect(hints('Lunch 40 category din').sections[0].items[0].title).toMatch(/Dining/);
    expect(hints('Dinner 900 split with R').sections[0].items.map((x) => x.title)).toEqual(['Ravi']);
    expect(hints('Petrol 120 from Cash').sections).toEqual([]);
  });
  it('shows sentence shapes for set-up words', () => {
    expect(hints('Bud').sections[0]).toMatchObject({ kind: 'template', items: [{ fill: 'Budget ' }, { fill: 'Budget left for ' }] });
    expect(hints('go').sections[0].items.map((x) => x.fill)).toEqual(['Goal ', 'Got salary ']);
  });
  it('suggests what to add after the amount', () => {
    expect(hints('Snacks 30 ').next.map((x) => x.label)).toEqual(expect.arrayContaining(['from Cash', 'yesterday', 'split with Ravi']));
    expect(hints('Snacks 30 yesterday from cash').next.map((x) => x.label)).not.toContain('yesterday');
    expect(hints('Snacks 30 ').next.find((x) => x.label === 'from Cash')?.fill).toBe('Snacks 30 from Cash ');
    expect(hints('Snacks 30 ').next.map((x) => x.label)).not.toContain('from Emirates NBD');
  });
});

describe('guided sentence: Add 500 for ‹shop› in ‹category› from ‹account›', () => {
  it('offers the template, then each part in order', () => {
    expect(hints('add').sections[0].items[0]).toMatchObject({ fill: 'Add ', title: 'Add ‹amount› for ‹shop› in ‹category› from ‹account›' });
    const labels = hints('Add 500 ').next.map((x) => x.label);
    expect(labels[0]).toBe('for …');
    expect(labels[1]).toMatch(/^in /);
    expect(labels).toEqual(expect.arrayContaining(['from Cash', 'yesterday', 'split with Ravi']));
    expect(labels.indexOf('from Cash')).toBeGreaterThan(1);
    expect(hints('Add 500 ').next[0].fill).toBe('Add 500 for ');
    expect(hints('Add 500 for ').sections[0]).toMatchObject({ title: 'Shop', items: [{ title: 'Haircut' }, { title: 'Petrol' }] });
    expect(hints('Add 500 for Petrol in fu').sections[0]).toMatchObject({ title: 'Category', items: [{ title: expect.stringMatching(/^Fuel/) }] });
    expect(hints('Budget left for gro').sections[0].title).toBe('Category');
    expect(hints('Add 120 for Petrol in ').sections[0].items[0].categoryId).toBe('transport');
  });
  it('reads the finished sentence', () => {
    expect(preview('Add 500 for ADNOC in Fuel & Transport from Cash')).toMatchObject({ ok: true, entry: { amount: 500, accountId: 'cash', categoryId: 'transport', merchant: 'ADNOC' } });
  });
});

describe('chatPreview', () => {
  it('shows what will be saved, or what is missing', () => {
    expect(preview('Petrol 120 from cash yesterday')).toMatchObject({ ok: true, date: '2026-12-13', entry: { kind: 'txn', amount: 120, accountId: 'cash' } });
    expect(preview('Grocery 250, Fuel 300')).toEqual({ ok: true, count: 2 });
    expect(preview('Goal 50000')).toMatchObject({ ok: false });
    expect(preview('Moved 500 from Cash to Cash')).toMatchObject({ ok: false });
    expect(preview('Haircut')).toMatchObject({ ok: false, soft: true });
    expect(preview('How much is in my bank?')).toBeNull();
    expect(preview('change that to 54')).toBeNull();
  });
});

describe('heardEntry', () => {
  const adib = { ...data, accounts: [...data.accounts, acc('adib', 'ADIB', 'bank')], transactions: [] } as unknown as AppData;
  const heard = (x: string, d = adib) => heardEntry(x, d, '2026-12-14', 'AED');
  it('cuts a long spoken entry short', () => {
    const h = heard('um so I spent like 250 on a haircut today please put it in the beauty category and take it from my Adib account');
    expect(h).toMatchObject({ amount: 250, merchant: 'Haircut', categoryId: 'personal', accountId: 'adib', short: 'Haircut 250 in Personal care from ADIB' });
  });
  it('shows what it has so far, and leaves out an account that was not said', () => {
    expect(heard('haircut in beauty')).toMatchObject({ amount: undefined, merchant: 'Haircut', categoryId: 'personal', short: null });
    expect(heard('um yesterday I just paid like 40 dirhams for my lunch okay')).toMatchObject({ accountId: undefined, date: '2026-12-13', short: 'Lunch 40 in Dining & Food delivery yesterday' });
  });
  it('keeps the currency said when you have two', () => {
    const two = { ...adib, accounts: [...adib.accounts, acc('sbi', 'SBI Savings', 'bank')].map((a) => (a.id === 'sbi' ? { ...a, currency: 'INR' } : a)), settings: { ...adib.settings, homeCurrency: 'INR' } } as unknown as AppData;
    expect(heard('um so I spent like 500 rupees on groceries please', two)).toMatchObject({ currency: 'INR', accountId: undefined, short: 'Groceries 500 rupees' });
    expect(heard('um I spent like 40 on lunch today please', two)).toMatchObject({ currency: 'AED', short: 'Lunch 40 in Dining & Food delivery' });
  });
  it('leaves questions and short entries alone', () => {
    expect(heard('Food spend this month?')).toBeNull();
    expect(heard('Lunch 40')?.short ?? null).toBeNull();
  });
});

describe('accountAsk', () => {
  const ask = (x: string) => accountAsk(x, data, 'AED', '2026-12-14');
  it('asks for an account until one is named', () => {
    expect(ask('Groceries 500')).toMatchObject({ lastId: undefined });
    expect(ask('Groceries 500 cash')).toBeNull();
    expect(ask('Groceries 500 from Emirates NBD')).toBeNull();
    expect(ask('Lent 500 to Ravi')).not.toBeNull();
  });
  it('puts last time\'s account for the same shop first', () => {
    expect(ask('petrol 90')).toMatchObject({ lastId: 'cash' });
  });
  it('asks once for a whole list, and not for questions or commands', () => {
    expect(ask('Grocery 250, Fuel 300')).toMatchObject({ items: ['Grocery 250', 'Fuel 300'] });
    expect(ask('from Cash\nGrocery 250\nFuel 300')).toBeNull();
    expect(ask('Food spend this month?')).toBeNull();
    expect(ask('Budget dining 800')).toBeNull();
  });
  it('needs nothing when you have one account', () => {
    const one = { ...data, accounts: [acc('nbd', 'Emirates NBD', 'bank')] } as unknown as AppData;
    expect(accountAsk('Groceries 500', one, 'AED', '2026-12-14')).toBeNull();
  });
});

describe('names you don\'t have yet in the chat', () => {
  it('asks to create a category, or pick one, even with the account named', () => {
    expect(accountAsk('Lunch 40 in Camping from Cash', data, 'AED', '2026-12-14')).toMatchObject({ needAccount: false, newCategory: { name: 'Camping', suggestedId: 'dining' } });
  });
  it('asks to add an account it does not know', () => {
    expect(accountAsk('groceries 200 from Mashreq bank', data, 'AED', '2026-12-14')).toMatchObject({ needAccount: true, newAccount: { name: 'Mashreq', phrase: 'from Mashreq bank' } });
  });
  it('keeps the long form when a name is new', () => {
    expect(heardEntry('um so I spent like 40 on lunch today please put it in Camping from Cash', data, '2026-12-14', 'AED')).toMatchObject({ newCategory: 'Camping', short: null });
  });
});
