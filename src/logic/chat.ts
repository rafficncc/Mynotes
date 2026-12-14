import { SPENDABLE_TYPES } from './balances';
import { curOf, twoCurrency } from './currencyView';
import { PEOPLE_ACCOUNT_ID, personBalances, sharedBill } from './money2';
import { defaultPayAccount } from './payments';
import { normalize } from './text';
import type { Account, AppData, Transaction, TxnType } from './types';
import { parseSpoken } from './voice';

export type NewTxn = Omit<Transaction, 'id' | 'createdAt'>;

/** What one chat line means. Questions are handled separately (see ask.ts). */
export type ChatEntry =
  | { kind: 'txn'; type: TxnType; amount: number; accountId: string; categoryId?: string; merchant?: string }
  | { kind: 'split'; total: number; people: string[]; accountId: string; categoryId?: string; merchant: string }
  | { kind: 'lend'; dir: 'lent' | 'borrowed' | 'paidMe' | 'iPaid'; person: string; amount: number; accountId: string }
  | { kind: 'remit'; amount: number; accountId: string }
  | { kind: 'transfer' }
  | { kind: 'noAmount' }
  | { kind: 'noAccount' };

/** Words for each currency; the code itself ("inr", "aed") always works too. */
const CURRENCY_WORDS: Record<string, RegExp> = {
  INR: /₹|\b(rupees?|rs\.?|inr)\b/i,
  AED: /\b(dirhams?|aed|dhs?)\b/i,
  USD: /\$|\b(dollars?|usd|bucks)\b/i,
  SAR: /\b(riyals?|sar)\b/i,
  QAR: /\b(qatari riyals?|qar)\b/i,
  GBP: /£|\b(pounds?|gbp)\b/i,
  EUR: /€|\b(euros?|eur)\b/i,
  PKR: /\b(pkr)\b/i,
  BDT: /\b(taka|bdt)\b/i,
  LKR: /\b(lkr)\b/i,
  NPR: /\b(npr)\b/i,
  PHP: /\b(pesos?|php)\b/i,
};
const SPOKEN: Record<string, string> = { INR: 'rupees', AED: 'dirhams', USD: 'dollars', SAR: 'riyals', GBP: 'pounds', EUR: 'euros', PHP: 'pesos', BDT: 'taka' };

/** How to say a currency in an example ("500 rupees groceries"). */
export const spokenCurrency = (code: string) => SPOKEN[code] ?? code;

function currencyIn(text: string, codes: string[]): string | undefined {
  return codes.find((c) => (CURRENCY_WORDS[c] ?? new RegExp(`\\b${c}\\b`, 'i')).test(text));
}

const STOP = new Set(['paid', 'returned', 'gave', 'sent', 'got', 'received', 'lent', 'borrowed', 'cash', 'upi', 'card', 'bank', 'today', 'yesterday', 'for', 'on', 'with', 'and', 'from', 'to', 'by', 'via', 'using', 'me', 'back', 'the', 'a', 'my', 'in', 'at', 'gpay', 'account']);

/** A person's name right after `after` ("to Ravi", "with Ravi and Priya"); kept in the spelling already on file. */
function namesAfter(text: string, after: RegExp, known: string[], many: boolean): string[] {
  const m = text.match(after);
  if (!m) return [];
  const rest = text.slice((m.index ?? 0) + m[0].length).replace(/\d[\d,.]*\s*(k|thousand|lakh|lac)?/gi, ' ');
  const out: string[] = [];
  for (const chunk of rest.split(many ? /,|&|\band\b/i : /$^/)) {
    const words: string[] = [];
    for (const w of chunk.trim().split(/\s+/)) {
      if (!w || STOP.has(w.toLowerCase()) || CURRENCY_WORDS.INR.test(w)) break;
      words.push(w);
      if (words.length === 2) break;
    }
    if (!words.length) continue;
    const name = words.join(' ').replace(/[^\p{L} .'-]/gu, '').trim();
    if (!name) continue;
    const same = known.find((k) => normalize(k) === normalize(name) || normalize(k).split(' ')[0] === normalize(name));
    out.push(same ?? name.replace(/\b\p{L}/gu, (c) => c.toUpperCase()));
    if (!many) break;
  }
  return out;
}

/** An account whose name is in the text ("from SBI", "HDFC card"), in either currency. */
function namedAccount(text: string, accounts: Account[]): Account | undefined {
  // Only accounts you pay from; words like "home" or "salary" are too common to pick a loan or deposit.
  accounts = accounts.filter((a) => SPENDABLE_TYPES.includes(a.type));
  const plain = ` ${normalize(text.replace(/[^\p{L}\p{N}\s]/gu, ' '))} `;
  return [...accounts]
    .sort((a, b) => b.name.length - a.name.length)
    .find((a) => normalize(a.name).split(' ').some((w) => w.length > 2 && !['card', 'account', 'wallet', 'bank', 'cash', 'savings', 'current', 'home', 'salary', 'main', 'joint'].includes(w) && plain.includes(` ${w} `)));
}

/**
 * Reads one chat line. `view` is the currency the app is showing: entries go there unless the line
 * names an account or a currency word for the other currency ("500 rupees groceries").
 */
export function readEntry(text: string, data: AppData, view: string): ChatEntry {
  const s = data.settings;
  const live = data.accounts.filter((a) => !a.archived && a.type !== 'people');
  const codes = twoCurrency(s) ? [s.currencyCode, s.homeCurrency!] : [s.currencyCode];
  const named = namedAccount(text, live);
  const code = named ? curOf(named, s) : (currencyIn(text, codes) ?? view);
  const pool = named ? [named] : live.filter((a) => curOf(a, s) === code);
  const e = parseSpoken(text, pool, data.transactions);
  const accountId = e.accountId ?? defaultPayAccount(pool);
  const known = personBalances(data.transactions).map((p) => p.person);
  const amount = e.amount;
  const t = text.toLowerCase();

  // Lend / borrow and paying back
  const lend: [RegExp, RegExp, 'lent' | 'borrowed' | 'paidMe' | 'iPaid'][] = [
    [/\b(lent|lend|loaned|gave|give)\b/, /\bto\s+/i, 'lent'],
    [/\b(borrowed|borrow|took loan)\b/, /\bfrom\s+/i, 'borrowed'],
    [/\b(paid|returned|repaid|gave)\b.*\bback\b|\brepaid\b/, /\b(paid|returned|repaid|gave)\s+/i, 'iPaid'],
  ];
  // "Ravi paid me back 500" / "got 500 back from Ravi": the name comes first or after "from".
  const paidMe = t.match(/^\s*([\p{L}][\p{L} .'-]{0,30}?)\s+(paid|returned|gave|sent)\s+(me\s+)?(back|\d)/u) && /\bback\b/.test(t);
  const gotBack = /\b(got|received)\b.*\bback\b/.test(t) && /\bfrom\s+/i.test(text);
  if (paidMe || gotBack) {
    const person = gotBack ? namesAfter(text, /\bfrom\s+/i, known, false)[0] : namesAfter(` ${text}`, /^\s*/, known, false)[0];
    if (!amount) return { kind: 'noAmount' };
    if (person && accountId) return { kind: 'lend', dir: 'paidMe', person, amount, accountId };
  }
  for (const [verb, before, dir] of lend) {
    if (!verb.test(t)) continue;
    const person = namesAfter(text, before, known, false)[0];
    if (!person || /^(back|me)$/i.test(person)) continue;
    if (!amount) return { kind: 'noAmount' };
    if (!accountId) return { kind: 'noAccount' };
    return { kind: 'lend', dir, person, amount, accountId };
  }

  // A bill shared equally ("Dinner 1200 split with Ravi and Priya")
  if (/\b(split|shared?)\b/.test(t) && /\bwith\s+/i.test(text)) {
    const people = namesAfter(text, /\bwith\s+/i, known, true);
    if (people.length) {
      if (!amount) return { kind: 'noAmount' };
      if (!accountId) return { kind: 'noAccount' };
      // What it was for: everything but the word "split" and the names ("Split dinner 2400 with…" works too)
      const before = parseSpoken(text.replace(/\b(split|shared?)\b/gi, ' ').split(/\bwith\s+/i)[0], pool, data.transactions);
      return { kind: 'split', total: amount, people, accountId, categoryId: before.categoryId ?? 'other', merchant: before.merchant ?? 'Shared bill' };
    }
  }

  if (/\b(sent|send|transferred)\b.*\bhome\b|\bremit/.test(t)) {
    if (!amount) return { kind: 'noAmount' };
    return accountId ? { kind: 'remit', amount, accountId } : { kind: 'noAccount' };
  }
  if (/\b(transfer|move|moved)\b/.test(t) && /\bto\b/.test(t)) return { kind: 'transfer' };
  if (!amount) return { kind: 'noAmount' };
  if (!accountId) return { kind: 'noAccount' };
  return { kind: 'txn', type: e.type, amount, accountId, categoryId: e.categoryId ?? (e.type === 'income' ? 'other_income' : 'other'), merchant: e.merchant };
}

/** The transactions to save for an entry (a split is your share plus one entry per person). */
export function entryTxns(e: ChatEntry, date: string, memberId?: string): NewTxn[] {
  const who = { memberId: memberId || undefined };
  switch (e.kind) {
    case 'txn':
      return [{ type: e.type, amount: e.amount, date, accountId: e.accountId, categoryId: e.categoryId, merchant: e.merchant, ...who }];
    case 'remit':
      return [{ type: 'expense', amount: e.amount, date, accountId: e.accountId, categoryId: 'remittance', merchant: 'Money sent home', ...who }];
    case 'split':
      return sharedBill({ total: e.total, payer: 'me', people: e.people, accountId: e.accountId, date, what: e.merchant, categoryId: e.categoryId, extra: who });
    case 'lend': {
      // Money going to People raises what they owe you (see personBalances).
      const toPeople = e.dir === 'lent' || e.dir === 'iPaid';
      const note = { lent: `Lent to ${e.person}`, borrowed: `Borrowed from ${e.person}`, paidMe: `${e.person} paid back`, iPaid: `Paid ${e.person} back` }[e.dir];
      return [{ type: 'transfer', amount: e.amount, date, accountId: toPeople ? e.accountId : PEOPLE_ACCOUNT_ID, toAccountId: toPeople ? PEOPLE_ACCOUNT_ID : e.accountId, person: e.person, note, ...who }];
    }
    default:
      return [];
  }
}

/** Friendly replies to "hi", "thanks", "help" and "bye"; null for anything else. Nothing is saved for these. */
export function smallTalk(text: string, name?: string, saved = 0): { text: string; topic: 'hi' | 'thanks' | 'help' | 'bye' } | null {
  const t = text.toLowerCase().replace(/[^\p{L}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
  // A member called "Me" or "Self" is a placeholder, not a name to greet.
  if (name && /^(me|self|myself|you|user|owner)$/i.test(name.trim())) name = undefined;
  if (/^(hi+|hello+|hey+|hai|hlo|good (morning|afternoon|evening)|vanakkam|namaste|namaskar|salaam|salam|assalamu alaikum|hola)( there| familyfin)?$/.test(t))
    return { topic: 'hi', text: `Hi${name ? ` ${name}` : ''} 👋 Tell me what you spent, or ask about your money.` };
  if (/^(thanks?|thank you( so much)?|thanks a lot|thx|ty|ok(ay)?|k|cool|great|nice|super|good|awesome|perfect)$/.test(t))
    return { topic: 'thanks', text: saved ? `You're welcome! ${saved} ${saved === 1 ? 'entry' : 'entries'} saved here.` : "You're welcome!" };
  if (/^(help|what can you do|what do you do|how does (this|it) work|how (to|do i) use( this| it)?|what can i (ask|type|say)|commands|options|menu)$/.test(t))
    return {
      topic: 'help',
      text: 'I can add expenses and income, split bills, record money lent or borrowed, and answer questions about spending, balances, bills, budgets, who owes you and loans. Everything stays on your phone.',
    };
  if (/^(bye|goodbye|good bye|see you|see ya|done|exit|close|that's all|thats all)$/.test(t)) return { topic: 'bye', text: 'Bye! Tap Done to close.' };
  return null;
}
