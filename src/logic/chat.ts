import { SPENDABLE_TYPES } from './balances';
import { curOf, twoCurrency } from './currencyView';
import { PEOPLE_ACCOUNT_ID, personBalances, sharedBill } from './money2';
import { addDays, clampedDate, parseDate, toISODate } from './dates';
import { defaultPayAccount } from './payments';
import { autoCategory } from './autofill';
import { normalize } from './text';
import type { Account, AccountType, AppData, Category, Transaction, TxnType } from './types';
import { parseSpoken } from './voice';

export type NewTxn = Omit<Transaction, 'id' | 'createdAt'>;

/** What one chat line means. Questions are handled separately (see ask.ts). */
/** A category or account named in the line that you don't have yet ("in Camping", "from Mashreq bank"). */
export interface NewName {
  name: string;
  /** The words as typed, so a pick can replace them. */
  phrase: string;
  card?: boolean;
}

// Words that end a name ("from Mashreq bank for…") or aren't one ("in cash", "in rupees").
const NAME_STOP = /^(?:from|via|using|by|with|for|on|at|to|and|in|into|today|yesterday|cash|card|bank|account|wallet|credit|debit|upi|gpay|category|rupees?|dirhams?|aed|inr|total|full|my|the|a)$/i;

/** The words after `at` up to one that ends a name (at most 3). */
function nameAfter(rest: string): string {
  const out: string[] = [];
  for (const w of rest.trim().split(/\s+/)) {
    if (!/^[\p{L}&'-]+$/u.test(w) || NAME_STOP.test(w) || out.length === 3) break;
    out.push(w);
  }
  return out.join(' ');
}
const titleCase = (x: string) => x.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export type ChatEntry =
  | { kind: 'txn'; type: TxnType; amount: number; accountId: string; accountSaid?: boolean; newCategory?: NewName; newAccount?: NewName; categoryId?: string; merchant?: string; spreadMonths?: number }
  | { kind: 'split'; total: number; people: string[]; accountId: string; accountSaid?: boolean; newAccount?: NewName; categoryId?: string; merchant: string }
  | { kind: 'lend'; dir: 'lent' | 'borrowed' | 'paidMe' | 'iPaid'; person: string; amount: number; accountId: string; accountSaid?: boolean }
  | { kind: 'remit'; amount: number; accountId: string; accountSaid?: boolean; newAccount?: NewName }
  | { kind: 'move'; amount: number; accountId: string; toAccountId: string }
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

export function currencyIn(text: string, codes: string[]): string | undefined {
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
export function readEntry(said: string, data: AppData, view: string): ChatEntry {
  // "School fees 3000 for 3 months": paid once, counted a part each month in Insights.
  const sp = said.match(/\s*\b(?:spread\s+)?(?:for|over)\s+(\d{1,2})\s+months?\b/i);
  if (sp && +sp[1] >= 2 && +sp[1] <= 12) {
    const e = readEntry(said.replace(sp[0], ' ').trim(), data, view);
    return e.kind === 'txn' && e.type === 'expense' ? { ...e, spreadMonths: +sp[1] } : e;
  }
  const s = data.settings;
  // "…in category Beauty" names the category; those words aren't the shop name.
  // "Add haircut 250": the verb asks to save it; it isn't part of the shop name.
  let text = said.replace(/^\s*(?:please\s+)?(?:add|added|log|record|enter)\s+(?=\S)/i, '');
  // "…category Beauty" or "…into Fuel" names the category; those words aren't the shop name.
  // Without the word "category", it must not be the start of an account name ("in Shopping card").
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const accountNames = data.accounts.filter((a) => !a.archived).map((a) => normalize(a.name));
  let saidCategory: string | undefined;
  for (const re of [/(?:\b(?:in|into|under|to|as)\s+)?(?:\bthe\s+)?\bcategor(?:y|ies)\s+((?:[\p{L}&']+\s*){1,5})/iu, /\b(?:into|in|under|as)\s+(?:the\s+)?((?:[\p{L}&']+\s*){1,5})/giu]) {
    for (const cat of said.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) {
      // The longest run of words that names one ("Food delivery" before "Food").
      for (let n = 5; !saidCategory && n > 0; n--) {
        const words = cat[1].trim().split(/\s+/).slice(0, n);
        if (words.length < n) continue;
        const name = words.join(' ');
        if (!/categor/i.test(cat[0]) && accountNames.some((a) => a.startsWith(normalize(name)))) continue;
        saidCategory = data.categories.find((c) => normalize(c.name) === normalize(name))?.id ?? (n === 1 ? (categoryNamed(name, data.categories, false) ?? categoryNamed(name, data.categories, true) ?? autoCategory(name, [], data.categories, 'expense')) : undefined);
        if (saidCategory) text = text.replace(new RegExp(`${esc(cat[0].slice(0, cat[0].length - cat[1].length))}${words.map(esc).join('\\s+')}`, 'i'), ' ').replace(/\s+/g, ' ').trim();
      }
      if (saidCategory) break;
    }
    if (saidCategory) break;
  }
  const known = personBalances(data.transactions).map((p) => p.person);
  const isPerson = (x: string) => known.some((p) => normalize(p).split(' ')[0] === normalize(x).split(' ')[0]);
  // "…in Camping" with no such category: ask to create it (the words aren't the shop name either).
  let newCategory: NewName | undefined;
  const catWord = saidCategory ? null : text.match(/\b(category|into|under|in)\s+(?:the\s+)?(?=\p{L})/iu);
  if (catWord) {
    const name = nameAfter(text.slice(catWord.index! + catWord[0].length));
    const taken = !name || isPerson(name) || accountNames.some((a) => a.split(' ').includes(normalize(name).split(' ')[0]));
    if (!taken) {
      const phrase = text.slice(catWord.index!).match(new RegExp(`^${esc(catWord[0])}${name.split(' ').map(esc).join('\\s+')}(?:\\s+category)?`, 'i'))![0];
      newCategory = { name: titleCase(name), phrase };
      text = text.replace(phrase, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  // "from Mashreq bank" with no such account: ask to add it, instead of using your own bank.
  let newAccount: NewName | undefined;
  const accWord = /\b(lent|lend|borrow|borrowed|back|got|received|salary|income|earned|credited|refund|moved?|transfer\w*|shift\w*)\b/i.test(text) ? null : text.match(/\b(?:from|via|using)\s+(?:my\s+|the\s+)?(?=\p{L})/iu);
  if (accWord) {
    const name = nameAfter(text.slice(accWord.index! + accWord[0].length));
    const words = normalize(name).split(' ').filter((w) => w.length > 2);
    const have = data.accounts.some((a) => !a.archived && normalize(a.name).split(' ').some((w) => words.includes(w)));
    if (name && words.length && !have && !isPerson(name)) {
      const phrase = text.slice(accWord.index!).match(new RegExp(`^${esc(accWord[0])}${name.split(' ').map(esc).join('\\s+')}(?:\\s+(?:credit card|debit card|bank|card|account|wallet))?`, 'i'))![0];
      newAccount = { name: titleCase(name), phrase, card: /card/i.test(phrase) };
      text = text.replace(phrase, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  // "Shopping 900" is the Shopping category, not a "Shopping Card" account, unless it says "from/via/card".
  const plainText = ` ${normalize(text.replace(/[^\p{L}\p{N}\s]/gu, ' '))} `;
  const cue = /\b(from|via|using|by|card|account|wallet)\b/i.test(text);
  const onlyCategory = (a: Account) => {
    const hits = normalize(a.name).split(' ').filter((w) => w.length > 2 && plainText.includes(` ${w} `));
    return !cue && hits.length > 0 && hits.every((w) => categoryNamed(w, data.categories, false));
  };
  const live = data.accounts.filter((a) => !a.archived && a.type !== 'people' && !onlyCategory(a));
  const codes = twoCurrency(s) ? [s.currencyCode, s.homeCurrency!] : [s.currencyCode];
  const byName = namedAccount(text, live);
  const code = byName ? curOf(byName, s) : (currencyIn(text, codes) ?? view);
  const pool = byName ? [byName] : live.filter((a) => curOf(a, s) === code);
  const e = parseSpoken(text, pool, data.transactions);
  const accountId = e.accountId ?? defaultPayAccount(pool);
  // Named in the line (or the only account you have): the chat asks for one otherwise.
  const accountSaid = !newAccount && (!!byName || !!e.accountId || live.length === 1);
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
    if (person && accountId) return { kind: 'lend', dir: 'paidMe', person, amount, accountId, accountSaid };
  }
  for (const [verb, before, dir] of lend) {
    if (!verb.test(t)) continue;
    const person = namesAfter(text, before, known, false)[0];
    if (!person || /^(back|me)$/i.test(person)) continue;
    if (!amount) return { kind: 'noAmount' };
    if (!accountId) return { kind: 'noAccount' };
    return { kind: 'lend', dir, person, amount, accountId, accountSaid };
  }

  // A bill shared equally ("Dinner 1200 split with Ravi and Priya")
  if (/\b(split|shared?)\b/.test(t) && /\bwith\s+/i.test(text)) {
    const people = namesAfter(text, /\bwith\s+/i, known, true);
    if (people.length) {
      if (!amount) return { kind: 'noAmount' };
      if (!accountId) return { kind: 'noAccount' };
      // What it was for: everything but the word "split" and the names ("Split dinner 2400 with…" works too)
      const before = parseSpoken(text.replace(/\b(split|shared?)\b/gi, ' ').split(/\bwith\s+/i)[0], pool, data.transactions);
      return { kind: 'split', total: amount, people, accountId, accountSaid, newAccount, categoryId: before.categoryId ?? 'other', merchant: before.merchant ?? 'Shared bill' };
    }
  }

  if (/\b(sent|send|transferred)\b.*\bhome\b|\bremit/.test(t)) {
    if (!amount) return { kind: 'noAmount' };
    return accountId ? { kind: 'remit', amount, accountId, accountSaid, newAccount } : { kind: 'noAccount' };
  }
  if (/\b(transfer|transferred|move|moved|shift|shifted)\b/.test(t) && /\bto\b/.test(t)) {
    // "Moved 2000 from NBD to Cash": both sides must be your own accounts in the same currency.
    const [head, to] = text.split(/\bto\b/i);
    const fromId = parseSpoken(head.split(/\bfrom\b/i)[1] ?? head.replace(/\d[\d,.]*/g, ' '), live).accountId;
    const toId = parseSpoken(to ?? '', live).accountId;
    const [a, b] = [live.find((x) => x.id === fromId), live.find((x) => x.id === toId)];
    if (amount && a && b && a.id !== b.id && curOf(a, s) === curOf(b, s)) return { kind: 'move', amount, accountId: a.id, toAccountId: b.id };
    return { kind: 'transfer' };
  }
  if (!amount) return { kind: 'noAmount' };
  if (!accountId) return { kind: 'noAccount' };
  // Bits of the account name heard apart ("Emirates N BD") are not the shop either.
  const accWords = normalize(live.find((a) => a.id === accountId)?.name ?? '').replace(/\s+/g, '');
  const merchant = e.merchant?.split(' ').filter((w) => !(w.length <= 3 && accWords.includes(normalize(w)))).join(' ') || undefined;
  const named = categoryNamed(merchant ?? '', data.categories, e.type === 'income');
  // A shop you've used before keeps the category you gave it ("School fees" → Education, not "…Govt fees").
  const before = merchant ? data.transactions.find((t) => t.type === e.type && t.merchant && normalize(t.merchant) === normalize(merchant))?.categoryId : undefined;
  return { kind: 'txn', type: e.type, amount, accountId, accountSaid, newCategory, newAccount, categoryId: saidCategory ?? before ?? named ?? e.categoryId ?? (e.type === 'income' ? 'other_income' : 'other'), merchant };
}

/** The transactions to save for an entry (a split is your share plus one entry per person). */
export function entryTxns(e: ChatEntry, date: string, memberId?: string): NewTxn[] {
  const who = { memberId: memberId || undefined };
  switch (e.kind) {
    case 'txn':
      return [{ type: e.type, amount: e.amount, date, accountId: e.accountId, categoryId: e.categoryId, merchant: e.merchant, spreadMonths: e.spreadMonths, ...who }];
    case 'move':
      return [{ type: 'transfer', amount: e.amount, date, accountId: e.accountId, toAccountId: e.toAccountId, ...who }];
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

// Words in category names too general to pick one ("Money sent home", "Personal care").
const VAGUE = new Set(['other', 'fees', 'money', 'sent', 'home', 'delivery', 'care', 'personal', 'rewards', 'income', 'business']);

/** A category the words name ("Education 1200" → Education & Fees, "Camping 250" → a custom Camping). */
export function categoryNamed(words: string, categories: Category[], income: boolean): string | undefined {
  const said = normalize(words.replace(/[^\p{L}\s]/gu, ' ')).split(' ').filter((w) => w.length > 3);
  if (!said.length) return undefined;
  const same = (a: string, b: string) => a === b || `${a}s` === b || a === `${b}s` || `${a}es` === b || a.replace(/y$/, 'ies') === b;
  return categories.find(
    (c) => (c.kind === 'income') === income && normalize(c.name.replace(/[^\p{L}\s]/gu, ' ')).split(' ').some((w) => w.length > 3 && !VAGUE.has(w) && said.some((x) => same(x, w))),
  )?.id;
}

const BULLET = /^\s*(?:[-–—•*·▪●>]+|\d{1,2}[.)](?!\d))\s*/;
const CONTEXT = /\b(yesterday|today|last|monday|tuesday|wednesday|thursday|friday|saturday|sunday|from|via|using|paid|cash|card|upi|bank|wallet)\b/i;

/**
 * A list of entries in one message, one per line ("Grocery 250⏎Fuel 300", bullets and numbers fine),
 * or "Grocery 250, Fuel 300" or "Grocery 250 Fuel 300". A first line without an amount like
 * "Yesterday from Cash" applies to every line. Null when it is a single entry.
 */
export function listLines(text: string): { items: string[]; skipped: string[] } | null {
  let lines = text.split(/\r?\n/).map((l) => l.replace(BULLET, '').trim()).filter(Boolean);
  if (lines.length === 1) {
    const parts = lines[0].split(/\s*[;,]\s*(?=\D)/).filter(Boolean);
    // Only "words amount" pieces: "Rent 5000 for 2 months" or "Dinner 1200 split with Ravi, Anita" stay one entry.
    const spaced = lines[0].replace(/(\d)\s+(?=\p{L})/gu, '$1\n').split('\n');
    const shaped = (xs: string[]) => xs.length > 1 && xs.every((x) => /^(?:and\s+)?\p{L}[^\d]*\d[\d,.]*\s*(k|lakh)?$/iu.test(x.trim()));
    lines = shaped(parts) ? parts : shaped(spaced) ? spaced : lines;
  }
  lines = lines.map((l) => l.replace(/^and\s+/i, '').replace(/:$/, '').trim());
  const priced = lines.filter((l) => /\d/.test(l));
  if (priced.length < 2) return null;
  const context = !/\d/.test(lines[0]) && CONTEXT.test(lines[0]) ? lines[0] : '';
  return { items: priced.map((l) => (context ? `${l} ${context}` : l)), skipped: lines.filter((l) => l !== context && !/\d/.test(l)) };
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thur?s?|fri|sat)';
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/**
 * The day an entry is for and the text without it: "yesterday", "day before yesterday", "last Friday",
 * "on Monday", "on 5th", "12 Dec", "Dec 12 2025". Dates are never in the future. No date: `date` is undefined.
 */
export function splitDate(text: string, todayISO: string): { text: string; date?: string } {
  const now = parseDate(todayISO);
  const back = (n: number) => toISODate(addDays(now, -n));
  const wd = (x: string) => DAYS.findIndex((d) => d.startsWith(x.slice(0, 3).toLowerCase()));
  const onDay = (day: number, mon?: string, year?: string) => {
    if (day < 1 || day > 31) return undefined;
    const m = mon ? MONTHS.indexOf(mon.slice(0, 3).toLowerCase()) : now.getMonth();
    const d = clampedDate(year ? +year : now.getFullYear(), m, day);
    // Without a year, a day still to come is the last one that has passed.
    return toISODate(d <= now || year ? d : mon ? clampedDate(now.getFullYear() - 1, m, day) : clampedDate(now.getFullYear(), m - 1, day));
  };
  const rules: [RegExp, (m: RegExpMatchArray) => string | undefined][] = [
    [/\b(?:the\s+)?day before yesterday\b/i, () => back(2)],
    [/\byesterday\b/i, () => back(1)],
    [/\btoday\b/i, () => todayISO],
    [new RegExp(`\\b(?:on\\s+)?last\\s+${WEEKDAY}\\b`, 'i'), (m) => back(((now.getDay() - wd(m[1]) + 6) % 7) + 1)],
    // Short names only after "on" ("on sat"), so a shop like "Sun Pharmacy" isn't a Sunday.
    [new RegExp(`\\b(?:(?:on|this)\\s+${WEEKDAY}|(?:on\\s+)?(${DAYS.join('|')}))\\b`, 'i'), (m) => back((now.getDay() - wd(m[1] ?? m[2]) + 7) % 7)],
    [new RegExp(`\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MONTH}\\b(?:,?\\s+(\\d{4})\\b)?`, 'i'), (m) => onDay(+m[1], m[2], m[3])],
    [new RegExp(`\\b(?:on\\s+)?${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, 'i'), (m) => onDay(+m[2], m[1], m[3])],
    [/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i, (m) => onDay(+m[1])],
  ];
  for (const [re, when] of rules) {
    const m = text.match(re);
    const date = m && when(m);
    if (date) return { text: text.replace(m[0], ' ').replace(/[ \t]+/g, ' ').trim(), date };
  }
  return { text };
}

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, k: 1000, grand: 1000, lakh: 100000, lakhs: 100000, lac: 100000 };
const NUMBER_WORD = `(?:${[...UNITS, ...TEENS, ...TENS, ...Object.keys(SCALE), 'and', 'a', 'an', 'half'].join('|')})`;
const NUMBER_RUN = new RegExp(`\\b${NUMBER_WORD}(?:[\\s-]+${NUMBER_WORD})*\\b`, 'gi');

/** One run of number words as a number ("two fifty" 250, "one and a half k" 1500); null when it isn't one. */
function wordsValue(words: string[]): number | null {
  let [total, cur, last, any] = [0, 0, '', false];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const u = UNITS.indexOf(w), teen = TEENS.indexOf(w), tens = TENS.indexOf(w);
    if (w === 'and') continue;
    if (w === 'a' || w === 'an') {
      if (!(words[i + 1] in SCALE) && words[i + 1] !== 'half') return null;
      if (words[i + 1] in SCALE) [cur, last] = [cur || 1, 'unit'];
      continue;
    }
    if (w === 'half') {
      if (!cur) return null;
      [cur, last] = [cur + 0.5, 'half'];
    } else if (w in SCALE) {
      if (!cur && !any) return null;
      if (w === 'hundred') [cur, last] = [(cur || 1) * 100, 'hundred'];
      else [total, cur, last] = [total + (cur || 1) * SCALE[w], 0, 'scale'];
    } else {
      const n = u >= 0 ? u : teen >= 0 ? 10 + teen : 20 + tens * 10;
      // "two fifty" is 250 and "twelve fifty" 1250; "twenty five" is 25.
      if ((last === 'unit' || last === 'teen') && u < 0) cur = cur * 100 + n;
      else if (last === 'unit' || last === 'teen' || (last === 'tens' && u < 0)) return null;
      else cur += n;
      [last, any] = [u >= 0 ? 'unit' : teen >= 0 ? 'teen' : 'tens', true];
    }
  }
  // A lone "two" ("lunch for two") is not an amount.
  if (!any || (words.length === 1 && UNITS.includes(words[0]))) return null;
  return total + cur;
}

/**
 * Amounts said as words or heard oddly, as digits: "petrol two fifty" and "petrol 2:50" → "petrol 250",
 * "one and a half k" → "1500", "1 and a half k" → "1.5k".
 */
export function spokenNumbers(text: string): string {
  let t = text.replace(/\b(\d{1,2}):([1-9]0)\b/g, '$1$2').replace(/\b(\d+(?:\.\d+)?) and a half\s*(k|thousand|lakh|lac)\b/gi, (_, n: string, u: string) => `${+n + 0.5}${u}`);
  // "250" heard as "25 0": a lone 0 is the end of the number before it.
  t = t.replace(/\b(\d+) 0\b(?![.,]\d)/g, '$10');
  // "Petrol 2 50" when that is all the numbers there are.
  if ((t.match(/\d+/g) ?? []).length === 2) t = t.replace(/\b([1-9]|1\d) ([1-9]0)\b/, '$1$2');
  if (/\d/.test(t)) return t;
  return t.replace(NUMBER_RUN, (run) => {
    const words = run.toLowerCase().split(/[\s-]+/);
    // Leave "and" / "a" at the edges as words ("fuel two fifty and a coffee").
    let [i, j] = [0, words.length];
    while (i < j && words[i] === 'and') i++;
    while (j > i && ['and', 'a', 'an'].includes(words[j - 1])) j--;
    const n = i < j ? wordsValue(words.slice(i, j)) : null;
    if (n === null) return run;
    const parts = run.split(/([\s-]+)/).filter((_, k) => k % 2 === 0);
    return [...parts.slice(0, i), String(n), ...parts.slice(j)].join(' ');
  });
}

/** A change to the last entry by chat: "change that to 54", "make it cash", "that was yesterday", "delete that". */
export type ChatEdit = { kind: 'delete' } | { kind: 'edit'; patch: Partial<Pick<Transaction, 'amount' | 'accountId' | 'date' | 'categoryId'>> };

const LAST = '(?:that|it|this|(?:the\\s+)?last(?:\\s+(?:one|entry|expense))?)';
const DELETE = new RegExp(`^(?:please\\s+)?(?:delete|remove|undo|scrap|cancel)(?:\\s+${LAST})?(?:\\s+please)?[.!]*$`, 'i');
const EDIT = new RegExp(`^(?:(?:no|oops|sorry)[,.!]?\\s+)?(?:(?:change|make|edit|update|correct|fix|set)\\s+${LAST}(?:\\s+(?:to|into|as))?|${LAST}\\s+(?:was|is|should\\s+be|should've\\s+been))\\s+(.+?)[.!]*$`, 'i');

export function readEdit(text: string, data: AppData, todayISO: string, income = false): ChatEdit | null {
  const t = text.trim();
  if (DELETE.test(t)) return { kind: 'delete' };
  const m = t.match(EDIT);
  if (!m) return null;
  const d = splitDate(m[1], todayISO);
  const e = parseSpoken(d.text, data.accounts.filter((a) => !a.archived && a.type !== 'people'));
  const categoryId = categoryNamed(e.merchant ?? '', data.categories, income) ?? (e.merchant ? e.categoryId : undefined);
  const patch = { amount: e.amount, accountId: e.accountId, date: d.date, categoryId };
  return { kind: 'edit', patch: Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
}

/** Expenses you repeat (same shop or category and amount, twice in 60 days), most frequent first: "Fuel 100". */
export function usualEntries(data: AppData, view: string, todayISO: string, max = 4): string[] {
  const since = toISODate(addDays(parseDate(todayISO), -60));
  const seen = new Map<string, { n: number; t: Transaction; label: string }>();
  for (const t of data.transactions) {
    if (t.type !== 'expense' || t.person || t.date < since || t.date > todayISO) continue;
    const label = (t.merchant?.trim() || data.categories.find((c) => c.id === t.categoryId)?.name || '').replace(/\s+/g, ' ');
    if (!label || /\d/.test(label)) continue;
    const key = `${normalize(label)}|${t.amount}`;
    const x = seen.get(key);
    if (!x) seen.set(key, { n: 1, t, label });
    else [x.n, x.t] = [x.n + 1, t.date > x.t.date ? t : x.t];
  }
  return [...seen.values()]
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || b.t.date.localeCompare(a.t.date))
    .slice(0, max)
    .map(({ t, label }) => {
      const line = `${label} ${t.amount}`;
      const acc = data.accounts.find((a) => a.id === t.accountId && !a.archived);
      const e = readEntry(line, data, view);
      // Name the account when it isn't the one the chat would pick anyway.
      return acc && !(e.kind === 'txn' && e.accountId === acc.id) ? `${line} from ${acc.name}` : line;
    });
}

/** Things to set up by chat; null for anything else. Accounts and goals are confirmed by a tap before saving. */
export type ChatCommand =
  | { kind: 'account'; name: string; type: AccountType; balance?: number; currency?: string }
  | { kind: 'budget'; categoryId: string; limit: number }
  | { kind: 'goal'; name: string; target: number; deadline?: string; currency?: string }
  | { kind: 'category'; name: string }
  | { kind: 'unclear'; text: string };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const amountOf = (text: string) => parseSpoken(text, []).amount;
const title = (x: string) => x.replace(/\s+/g, ' ').trim().replace(/^\p{L}/u, (c) => c.toUpperCase());

export function readCommand(text: string, data: AppData, view: string, todayISO: string): ChatCommand | null {
  const s = data.settings;
  const code = currencyIn(text, twoCurrency(s) ? [s.currencyCode, s.homeCurrency!] : [s.currencyCode]) ?? view;
  const currency = code !== s.currencyCode ? code : undefined;
  const t = text.trim();

  const acc = t.match(/^(?:add|new|create|open)\s+(?:an?\s+|new\s+|my\s+)?((?:(?:bank|cash|savings|current|salary|credit|debit|joint|upi)\s+)*)(account|card|wallet)\b(.*)$/i);
  if (acc) {
    const kinds = acc[1].toLowerCase();
    const type: AccountType = /credit/.test(kinds) ? 'credit_card' : acc[2].toLowerCase() === 'card' ? 'debit_card' : /cash/.test(kinds) ? 'cash' : acc[2].toLowerCase() === 'wallet' || /upi/.test(kinds) ? 'wallet' : 'bank';
    const name = title(
      acc[3].replace(/\d[\d,.]*\s*(k|lakh)?/gi, ' ').replace(/\b(with|balance|opening|of|limit|is|has|called|named|in|it|aed|inr|rs|dirhams?|rupees?|dollars?)\b/gi, ' ').replace(/[^\p{L}\p{N}\s&'-]/gu, ' '),
    );
    const fallback = { cash: 'Cash', credit_card: 'Credit card', debit_card: 'Debit card', wallet: 'Wallet' }[type as string] ?? 'Bank account';
    return { kind: 'account', name: name || fallback, type, balance: amountOf(acc[3]), currency };
  }

  const cat = t.match(/^(?:add|new|create)\s+(?:a\s+)?(?:new\s+)?category\s+(?:called\s+|named\s+|for\s+)?([\p{L}][\p{L}\s&'-]*)$/iu);
  if (cat) return { kind: 'category', name: title(cat[1]) };

  const budget = t.match(/^(?:set\s+)?(?:a\s+|my\s+|the\s+|monthly\s+)?budget\s+(?:for\s+|of\s+|on\s+)?(.*)$/i) ?? t.match(/^(?:set\s+)?(.*?)\s+budget\b(.*)$/i);
  if (budget) {
    const rest = budget.slice(1).join(' ');
    const limit = amountOf(rest);
    const words = rest.replace(/\d[\d,.]*\s*(k|lakh)?/gi, ' ').replace(/\b(a|per|month|monthly|to|is|of|for|on|aed|inr|rs|dirhams?|rupees?)\b/gi, ' ');
    const categoryId = categoryNamed(words, data.categories, false) ?? parseSpoken(words, []).categoryId;
    if (!limit || !categoryId) return { kind: 'unclear', text: 'Say the category and the amount, like “Budget groceries 1500”.' };
    return { kind: 'budget', categoryId, limit };
  }

  const goal = t.match(/^(?:add\s+|new\s+|set\s+|create\s+|save\s+for\s+)?(?:an?\s+)?(?:new\s+)?(?:savings?\s+)?goal\b[:\s]*(.*)$/i);
  if (goal) {
    let rest = goal[1];
    let deadline: string | undefined;
    const by = rest.match(/\b(?:by|before|in)\s+(?:([a-z]{3,9})\s+)?((?:19|20)\d\d)\b/i);
    if (by) {
      const m = by[1] ? MONTHS.indexOf(by[1].slice(0, 3).toLowerCase()) : 11;
      if (m >= 0) deadline = toISODate(new Date(Number(by[2]), m + 1, 0));
      rest = rest.replace(by[0], ' ');
    }
    const target = amountOf(rest);
    const name = title(rest.replace(/\d[\d,.]*\s*(k|lakh)?/gi, ' ').replace(/\b(of|for|to|save|saving|aed|inr|rs|dirhams?|rupees?|target)\b/gi, ' '));
    if (!target || !name) return { kind: 'unclear', text: 'Say what it is for and how much, like “Goal new car 50000 by Dec 2027”.' };
    if (deadline && deadline <= todayISO) deadline = undefined;
    return { kind: 'goal', name, target, deadline, currency };
  }
  return null;
}

/** Monthly saving needed to reach a goal by its deadline (whole months left, at least one). */
export function perMonth(target: number, deadline: string, todayISO: string): number {
  const [a, b] = [parseDate(todayISO), parseDate(deadline)];
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  return Math.ceil(target / Math.max(1, months));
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
      text: 'I can add expenses and income (one or a whole list, one per line), split bills, record money lent or borrowed, move money between your accounts, and set up accounts, budgets, goals and categories. Ask me about spending, balances, bills, budgets, who owes you and loans. Everything stays on your phone.',
    };
  if (/^(bye|goodbye|good bye|see you|see ya|done|exit|close|that's all|thats all)$/.test(t)) return { topic: 'bye', text: 'Bye! Tap Done to close.' };
  return null;
}
