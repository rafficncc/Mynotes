import { describe, expect, it } from 'vitest';
import { entryTxns, readEntry } from './chat';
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
    expect(read('Transfer 250 bank to cash').kind).toBe('transfer');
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
