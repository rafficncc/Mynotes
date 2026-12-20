import { describe, expect, it } from 'vitest';
import { entryTxns, listLines, perMonth, readCommand, readEdit, readEntry, splitDate, spokenNumbers, usualEntries } from './chat';
import { DEFAULT_CATEGORIES } from './defaults';
import { personBalances } from './money2';
import type { AppData, Transaction } from './types';

const acc = (id: string, name: string, type: string, currency?: string) => ({ id, name, type, currency, openingBalance: 0, createdAt: '2026-01-01' });
const data = (txns: Partial<Transaction>[] = []) =>
  ({
    accounts: [acc('nbd', 'Emirates NBD', 'bank'), acc('cash', 'Cash', 'cash'), acc('sbi', 'SBI Savings', 'bank', 'INR'), acc('people', 'People', 'people')],
    transactions: txns,
    categories: DEFAULT_CATEGORIES,
    settings: { currencyCode: 'AED', homeCurrency: 'INR', cycleStartDay: 1 },
  }) as unknown as AppData;

const read = (s: string, d = data()) => readEntry(s, d, 'AED');

describe('readEntry', () => {
  it('reads plain expenses into the shown currency', () => {
    expect(read('Fuel 100 cash')).toMatchObject({ kind: 'txn', amount: 100, accountId: 'cash' });
    expect(read('Groceries 85')).toMatchObject({ kind: 'txn', amount: 85, accountId: 'nbd' });
  });

  it('spreads "school fees 3000 for 3 months" over three months', () => {
    const e = read('School fees 3000 for 3 months');
    expect(e).toMatchObject({ kind: 'txn', amount: 3000, categoryId: 'education', spreadMonths: 3 });
    expect(entryTxns(e, '2027-01-05')[0]).toMatchObject({ amount: 3000, spreadMonths: 3 });
    expect(read('House rent 7000 over 2 months')).toMatchObject({ amount: 7000, categoryId: 'rent', spreadMonths: 2 });
  });

  it('picks the other currency from a currency word or an account name', () => {
    expect(read('500 rupees groceries')).toMatchObject({ kind: 'txn', amount: 500, accountId: 'sbi' });
    expect(read('Electricity 1800 from SBI')).toMatchObject({ kind: 'txn', amount: 1800, accountId: 'sbi' });
  });

  it('splits a bill equally', () => {
    const e = read('Dinner 1200 split with Ravi and Priya');
    expect(e).toMatchObject({ kind: 'split', total: 1200, people: ['Ravi', 'Priya'], merchant: 'Dinner' });
    const txns = entryTxns(e, '2026-12-11');
    expect(txns.map((t) => t.amount)).toEqual([400, 400, 400]);
    expect(personBalances(txns as Transaction[]).map((p) => [p.person, p.balance])).toEqual([
      ['Ravi', 400],
      ['Priya', 400],
    ]);
  });

  it('records lending, borrowing and paying back on the right side', () => {
    const lines = ['Lent 500 to Ravi', 'Borrowed 2000 from Arun', 'Ravi paid me back 300', 'Paid Arun back 500', 'got 100 back from ravi'];
    const txns = lines.flatMap((l) => entryTxns(read(l), '2026-12-11')) as Transaction[];
    expect(read('Lent 500 to Ravi')).toMatchObject({ kind: 'lend', dir: 'lent', person: 'Ravi', amount: 500 });
    expect(personBalances(txns).map((p) => [p.person, p.balance])).toEqual([
      ['Arun', -1500],
      ['Ravi', 100],
    ]);
  });

  it('keeps the spelling of people already on file', () => {
    const d = data([{ id: 'x', type: 'transfer', amount: 50, date: '2026-12-01', accountId: 'nbd', toAccountId: 'people', person: 'Ravi Kumar' }]);
    expect(read('lent 200 to ravi', d)).toMatchObject({ person: 'Ravi Kumar' });
  });

  it('money sent home, transfers and missing amounts', () => {
    expect(read('Sent 2000 home')).toMatchObject({ kind: 'remit', amount: 2000, accountId: 'nbd' });
    expect(read('Transfer 250 bank to cash')).toMatchObject({ kind: 'move', amount: 250, accountId: 'nbd', toAccountId: 'cash' });
    expect(read('Moved 2000 from NBD to Cash')).toMatchObject({ kind: 'move', amount: 2000, accountId: 'nbd', toAccountId: 'cash' });
    // Different currencies or an unknown account: use the Transfer screen
    expect(read('Moved 2000 from NBD to SBI').kind).toBe('transfer');
    expect(read('Moved 2000 to Bob').kind).toBe('transfer');
    expect(read('paid something').kind).toBe('noAmount');
    expect(read('Got salary 45000')).toMatchObject({ kind: 'txn', type: 'income', amount: 45000 });
  });
});

describe('readEntry fixes', () => {
  const d = () => {
    const x = data();
    x.accounts.push(acc('hl', 'Home loan', 'loan', 'INR') as never);
    return x;
  };
  it('does not take "Ravi" as the Vi telecom or "home" as the home loan', () => {
    expect(readEntry('Dinner 120 split with Ravi', d(), 'AED')).toMatchObject({ kind: 'split', categoryId: 'dining' });
    // "Split" first: the category still comes from "dinner"
    expect(readEntry('Split dinner 240 with Ravi and Anita', d(), 'AED')).toMatchObject({ kind: 'split', total: 240, people: ['Ravi', 'Anita'], categoryId: 'dining' });
    expect(readEntry('Sent 2000 home', d(), 'AED')).toMatchObject({ kind: 'remit', accountId: 'nbd' });
  });
});

describe('smallTalk', () => {
  it('answers greetings, thanks, help and bye, and nothing else', async () => {
    const { smallTalk } = await import('./chat');
    expect(smallTalk('Hi!', 'Raffic')?.text).toBe('Hi Raffic 👋 Tell me what you spent, or ask about your money.');
    expect(smallTalk('good morning')?.topic).toBe('hi');
    expect(smallTalk('hello', 'Me')?.text).toBe('Hi 👋 Tell me what you spent, or ask about your money.');
    expect(smallTalk('Thank you', undefined, 3)?.text).toBe("You're welcome! 3 entries saved here.");
    expect(smallTalk('what can you do?')?.topic).toBe('help');
    expect(smallTalk('bye')?.topic).toBe('bye');
    expect(smallTalk('hi 500 petrol')).toBeNull();
    expect(smallTalk('Food spend this month?')).toBeNull();
  });
});

describe('lists, dates and categories by name', () => {
  const list = 'Grocery 250\nFuel 300\nEducation 1200\nCamping 250\nShopping 900\nWater 70\nFood 250';
  it('reads a list one line per entry', () => {
    const l = listLines(list)!;
    expect(l.items).toHaveLength(7);
    expect(l.items.map((x) => (read(x) as { categoryId: string }).categoryId)).toEqual(['groceries', 'transport', 'education', 'other', 'shopping', 'utilities', 'dining']);
    expect(listLines('Grocery 250, Fuel 300')!.items).toEqual(['Grocery 250', 'Fuel 300']);
    expect(listLines('Grocery 250 Fuel 300 and Food 1,250')!.items).toEqual(['Grocery 250', 'Fuel 300', 'Food 1,250']);
    expect(listLines('Yesterday from Cash:\n- Grocery 250\n• Fuel 300\n1. Kids school bus AED 400\nCar wash')).toEqual({
      items: ['Grocery 250 Yesterday from Cash', 'Fuel 300 Yesterday from Cash', 'Kids school bus AED 400 Yesterday from Cash'],
      skipped: ['Car wash'],
    });
    const card = data();
    card.accounts.push(acc('shop', 'Shopping Card', 'credit_card') as never);
    expect(read('Shopping 900', card)).toMatchObject({ accountId: 'nbd', categoryId: 'shopping' });
    expect(read('Shoes 900 from Shopping card', card)).toMatchObject({ accountId: 'shop' });
    expect(read('Grocery 250 Yesterday from Cash')).toMatchObject({ accountId: 'cash', categoryId: 'groceries' });
  });
  it('keeps single entries whole', () => {
    for (const x of ['Fuel 300 cash', 'Dinner 1200 split with Ravi, Anita', 'Rent 5000 for 2 months', 'Lent 500 to Ravi', 'Electricity 1,800 from SBI', '12.50 coffee']) expect(listLines(x)).toBeNull();
  });
  it('reads yesterday', () => {
    expect(splitDate('Yesterday petrol 120', '2026-12-01')).toEqual({ text: 'petrol 120', date: '2026-11-30' });
    expect(splitDate('petrol 120', '2026-12-01')).toEqual({ text: 'petrol 120' });
    expect(splitDate('petrol 120 day before yesterday', '2026-12-14').date).toBe('2026-12-12');
  });
});

describe('spoken entries', () => {
  it('reads "category X" and ignores bits of the account name', () => {
    const d = data();
    d.categories = [...d.categories, { id: 'beauty', name: 'Beauty', icon: 'x', color: '#000', kind: 'want' } as never];
    d.accounts = [acc('cash', 'Cash', 'cash'), acc('nbd', 'Emirates NBD', 'bank')] as never;
    for (const x of ['Haircut 250 into the category Beauty in Emirates NBD', 'Haircut 25 0 category beauty in Emirates N BD', 'Haircut 250 category beauty Emirates NBD']) {
      expect(read(spokenNumbers(x), d)).toMatchObject({ kind: 'txn', amount: 250, accountId: 'nbd', categoryId: 'beauty', merchant: 'Haircut' });
    }
    expect(read('Add haircut 250 category beauty Emirates NBD', d)).toMatchObject({ amount: 250, accountId: 'nbd', categoryId: 'beauty', merchant: 'Haircut' });
    d.accounts.push(acc('adib', 'Adib', 'bank') as never, acc('shop', 'Shopping Card', 'credit_card') as never);
    expect(read('add 500 ADNOC into fuel in Adib', d)).toMatchObject({ amount: 500, accountId: 'adib', categoryId: 'transport', merchant: 'ADNOC' });
    expect(read('Shoes 300 in Shopping card', d)).toMatchObject({ accountId: 'shop' });
    expect(read('Lunch 40 under dining', d)).toMatchObject({ categoryId: 'dining', merchant: 'Lunch' });
    expect(read('Lunch 40 category dining from cash', d)).toMatchObject({ amount: 40, accountId: 'cash', categoryId: 'dining', merchant: 'Lunch' });
  });
});

describe('shops used before', () => {
  it('keep the category you gave them', () => {
    const d = data([{ id: 'x', type: 'expense', merchant: 'School fees', amount: 945, date: '2026-12-01', accountId: 'nbd', categoryId: 'education' }]);
    expect(read('School fees 945', d)).toMatchObject({ categoryId: 'education' });
    expect(read('School fees 945 category groceries', d)).toMatchObject({ categoryId: 'groceries' });
  });
});

describe('splitDate', () => {
  // 14 Dec 2026 is a Monday.
  const on = (x: string) => splitDate(x, '2026-12-14');
  it('reads weekdays', () => {
    expect(on('Fuel 100 last Friday')).toEqual({ text: 'Fuel 100', date: '2026-12-11' });
    expect(on('Fuel 100 last monday').date).toBe('2026-12-07');
    expect(on('Lunch 40 on Saturday').date).toBe('2026-12-12');
    expect(on('Lunch 40 monday').date).toBe('2026-12-14');
    expect(on('on sat lunch 40').date).toBe('2026-12-12');
    expect(on('Sun Pharmacy 40')).toEqual({ text: 'Sun Pharmacy 40' });
  });
  it('reads days of the month and dates', () => {
    expect(on('Rent 5000 on 5th')).toEqual({ text: 'Rent 5000', date: '2026-12-05' });
    expect(on('Rent 5000 on the 20th').date).toBe('2026-11-20');
    expect(on('Fuel 300 12 Dec')).toEqual({ text: 'Fuel 300', date: '2026-12-12' });
    expect(on('Fuel 300 on Dec 12th').date).toBe('2026-12-12');
    expect(on('Fuel 300 20 December').date).toBe('2025-12-20');
    expect(on('Fees 900 3rd of March 2026').date).toBe('2026-03-03');
    expect(on('Fuel 300 cash')).toEqual({ text: 'Fuel 300 cash' });
  });
});

describe('spokenNumbers', () => {
  it('turns spoken amounts into digits', () => {
    expect(spokenNumbers('petrol two fifty')).toBe('petrol 250');
    expect(spokenNumbers('petrol 2:50')).toBe('petrol 250');
    expect(spokenNumbers('petrol 2 50')).toBe('petrol 250');
    expect(spokenNumbers('rent one and a half k')).toBe('rent 1500');
    expect(spokenNumbers('rent 1 and a half k')).toBe('rent 1.5k');
    expect(spokenNumbers('Fees twelve hundred')).toBe('Fees 1200');
    expect(spokenNumbers('Fuel two hundred and fifty cash')).toBe('Fuel 250 cash');
    expect(spokenNumbers('Laptop five thousand two hundred')).toBe('Laptop 5200');
    expect(spokenNumbers('taxi twenty five')).toBe('taxi 25');
    expect(spokenNumbers('fuel two fifty and a coffee')).toBe('fuel 250 and a coffee');
    expect(spokenNumbers('gold two lakh')).toBe('gold 200000');
  });
  it('leaves ordinary words and digits alone', () => {
    for (const x of ['Lunch for two', 'a coffee and a cake', 'Fuel 300', 'Dinner 1200 split with Ravi, Anita', 'Rent 5000 for 2 months']) expect(spokenNumbers(x)).toBe(x);
  });
});

describe('readEdit', () => {
  const ed = (x: string) => readEdit(x, data(), '2026-12-14');
  it('reads changes to the last entry', () => {
    expect(ed('change that to 54')).toEqual({ kind: 'edit', patch: { amount: 54 } });
    expect(ed('make it cash')).toEqual({ kind: 'edit', patch: { accountId: 'cash' } });
    expect(ed('that was yesterday')).toEqual({ kind: 'edit', patch: { date: '2026-12-13' } });
    expect(ed('No, make it groceries')).toEqual({ kind: 'edit', patch: { categoryId: 'groceries' } });
    expect(ed('change it to 54 from cash on Friday')).toEqual({ kind: 'edit', patch: { amount: 54, accountId: 'cash', date: '2026-12-11' } });
    for (const x of ['delete that', 'Undo', 'remove the last one', 'cancel it']) expect(ed(x)).toEqual({ kind: 'delete' });
  });
  it('ignores ordinary entries', () => {
    for (const x of ['Fuel 100 cash', 'Make up 200', 'Delete account Cash', 'Change 50']) expect(ed(x)).toBeNull();
  });
});

describe('usualEntries', () => {
  const t = (merchant: string, amount: number, date: string, accountId = 'nbd') => ({ id: `${merchant}${date}`, type: 'expense', merchant, amount, date, accountId, categoryId: 'other' }) as Transaction;
  it('offers repeated expenses, most frequent first', () => {
    const d = data([t('Coffee', 15, '2026-12-01'), t('Fuel', 100, '2026-12-02', 'cash'), t('Fuel', 100, '2026-12-09', 'cash'), t('Fuel', 100, '2026-12-12', 'cash'), t('Coffee', 15, '2026-12-10'), t('Lulu', 230, '2026-12-03'), t('Taxi', 30, '2026-08-01'), t('Taxi', 30, '2026-08-02')]);
    expect(usualEntries(d, 'AED', '2026-12-14')).toEqual(['Fuel 100 from Cash', 'Coffee 15']);
  });
});

describe('readCommand', () => {
  const cmd = (x: string) => readCommand(x, data(), 'AED', '2026-12-14');
  it('sets things up', () => {
    expect(cmd('Add account Emirates NBD balance 5000')).toEqual({ kind: 'account', name: 'Emirates NBD', type: 'bank', balance: 5000, currency: undefined });
    expect(cmd('Add credit card Mashreq')).toMatchObject({ kind: 'account', name: 'Mashreq', type: 'credit_card' });
    expect(cmd('new cash account')).toMatchObject({ kind: 'account', name: 'Cash', type: 'cash' });
    expect(cmd('Add account HDFC 20000 rupees')).toMatchObject({ name: 'HDFC', balance: 20000, currency: 'INR' });
    expect(cmd('Budget groceries 1500 a month')).toEqual({ kind: 'budget', categoryId: 'groceries', limit: 1500 });
    expect(cmd('Set dining budget to 800')).toEqual({ kind: 'budget', categoryId: 'dining', limit: 800 });
    expect(cmd('Budget 1500')).toMatchObject({ kind: 'unclear' });
    expect(cmd('Goal new car 50000 by Dec 2027')).toEqual({ kind: 'goal', name: 'New car', target: 50000, deadline: '2027-12-31', currency: undefined });
    expect(cmd('Add category Camping')).toEqual({ kind: 'category', name: 'Camping' });
    expect(perMonth(50000, '2027-12-31', '2026-12-14')).toBe(4167);
  });
  it('leaves entries and questions alone', () => {
    for (const x of ['Fuel 300', 'Paid 500 from my bank account', 'Budget left for shopping?', 'Grocery 250']) expect(cmd(x)?.kind ?? null).not.toBe('budget');
    expect(cmd('Fuel 300')).toBeNull();
    expect(cmd('Paid 500 from my bank account')).toBeNull();
  });
});

describe('accounts named like income', () => {
  it('"from my salary account" is that account, and still an expense', () => {
    const d = { ...data(), accounts: [acc('bank', 'Salary account', 'bank'), acc('debit', 'Salary debit card', 'debit_card'), acc('cash', 'Cash', 'cash')] } as unknown as AppData;
    expect(read('haircut 250 from my salary account', d)).toMatchObject({ kind: 'txn', type: 'expense', accountId: 'bank' });
    expect(read('Got salary 45000', d)).toMatchObject({ kind: 'txn', type: 'income' });
  });
});

describe('names you don\'t have yet', () => {
  it('a category: asks, and keeps it out of the shop name', () => {
    expect(read('Lunch 40 in Camping from Cash')).toMatchObject({ merchant: 'Lunch', accountId: 'cash', newCategory: { name: 'Camping', phrase: 'in Camping' } });
    expect(read('Tent 300 category camping cash')).toMatchObject({ merchant: 'Tent', newCategory: { name: 'Camping' } });
    expect(read('Lunch 40 in Dining cash')).toMatchObject({ categoryId: 'dining', newCategory: undefined });
    expect(read('Lunch 40 in cash')).toMatchObject({ newCategory: undefined });
    expect(read('Groceries 300 in Emirates NBD')).toMatchObject({ accountId: 'nbd', newCategory: undefined });
  });
  it('an account: asks instead of using your own bank', () => {
    expect(read('groceries 200 from Mashreq bank')).toMatchObject({ merchant: 'Groceries', accountSaid: false, newAccount: { name: 'Mashreq', phrase: 'from Mashreq bank' } });
    expect(read('Lunch 40 from HSBC card')).toMatchObject({ newAccount: { name: 'HSBC', card: true } });
    expect(read('Lunch 40 from Emirates NBD')).toMatchObject({ accountSaid: true, newAccount: undefined });
    expect(read('Lunch 40 from my bank')).toMatchObject({ newAccount: undefined });
    expect(read('Borrowed 500 from Ravi')).toMatchObject({ kind: 'lend' });
  });
});
