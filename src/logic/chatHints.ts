import { isQuestion } from './ask';
import { ACCOUNT_TYPE_LABEL } from './balances';
import { type ChatEntry, currencyIn, type NewName, listLines, readCommand, readEdit, readEntry, splitDate, spokenCurrency, spokenNumbers } from './chat';
import { curOf, twoCurrency } from './currencyView';
import { formatDate } from './dates';
import { personBalances } from './money2';
import { normalize } from './text';
import type { AppData } from './types';
import { parseSpoken } from './voice';

/** One suggestion: tapping it puts `fill` in the message box. */
export interface HintItem {
  fill: string;
  title: string;
  sub?: string;
  categoryId?: string;
  accountId?: string;
}
export interface HintSection {
  title: string;
  kind: 'past' | 'pick' | 'template';
  items: HintItem[];
}
export interface ChatHints {
  sections: HintSection[];
  /** Words to add after the amount ("from Cash", "yesterday"). */
  next: { fill: string; label: string }[];
}

const TEMPLATES: { key: string; fill: string; title: string; sub: string }[] = [
  { key: 'add', fill: 'Add ', title: 'Add ‹amount› for ‹shop› in ‹category› from ‹account›', sub: 'e.g. Add 500 for ADNOC in Fuel from Adib' },
  { key: 'budget', fill: 'Budget ', title: 'Budget ‹category› ‹amount›', sub: 'e.g. Budget dining 800' },
  { key: 'budget', fill: 'Budget left for ', title: 'Budget left for ‹category›?', sub: 'Ask a question' },
  { key: 'goal', fill: 'Goal ', title: 'Goal ‹name› ‹amount› by ‹month year›', sub: 'e.g. Goal holiday 10000 by Dec 2027' },
  { key: 'moved', fill: 'Moved ', title: 'Moved ‹amount› from ‹account› to ‹account›', sub: 'Between your own accounts' },
  { key: 'transfer', fill: 'Moved ', title: 'Moved ‹amount› from ‹account› to ‹account›', sub: 'Between your own accounts' },
  { key: 'lent', fill: 'Lent ', title: 'Lent ‹amount› to ‹person›', sub: 'They owe you' },
  { key: 'borrowed', fill: 'Borrowed ', title: 'Borrowed ‹amount› from ‹person›', sub: 'You owe them' },
  { key: 'split', fill: 'Split ', title: 'Split ‹what› ‹amount› with ‹people›', sub: 'e.g. Split dinner 1200 with Ravi' },
  { key: 'add account', fill: 'Add account ', title: 'Add account ‹name› ‹balance›', sub: 'e.g. Add account Cash 500' },
  { key: 'add category', fill: 'Add category ', title: 'Add category ‹name›', sub: 'e.g. Add category Camping' },
  { key: 'got salary', fill: 'Got salary ', title: 'Got salary ‹amount›', sub: 'Income' },
];

// The last connecting word decides what list to offer ("from ‹account›", "split with ‹person›").
const PICK = /^(?:.*\s)?(split with|shared with|lent to|borrowed from|paid back|from|via|using|category|into|in|under|for)\s+([\p{L}&' -]*)$/iu;

/**
 * What to suggest while typing in the chat: your past entries, the right word after "from" / "category" /
 * "split with", sentence shapes for "Budget", "Goal"…, and words to add after the amount.
 */
export function chatHints(text: string, data: AppData, view: string, todayISO: string): ChatHints {
  const none: ChatHints = { sections: [], next: [] };
  if (!text.trim() || text.includes('\n')) return none;
  const live = data.accounts.filter((a) => !a.archived && a.type !== 'people');
  const people = personBalances(data.transactions).map((p) => p.person);
  const starts = (name: string, part: string) => !part || normalize(name).split(' ').some((w) => w.startsWith(part)) || normalize(name).startsWith(part);

  // 3. The right word: your own accounts, categories and people.
  const pick = text.match(PICK);
  if (pick) {
    const word = pick[1].toLowerCase();
    const part = normalize(pick[2]);
    const head = text.slice(0, text.length - pick[2].length);
    const income = /\b(got|received|salary|income|refund)\b/i.test(text);
    // "for ‹shop›" offers the shops you use most; "Budget left for ‹category›" offers categories.
    const shops = new Map<string, { name: string; n: number; categoryId?: string }>();
    if (word === 'for' && !/^\s*budget/i.test(text))
      for (const x of data.transactions) {
        if ((x.type !== 'expense' && x.type !== 'income') || !x.merchant || x.person) continue;
        const k = normalize(x.merchant);
        shops.set(k, { name: x.merchant, n: (shops.get(k)?.n ?? 0) + 1, categoryId: x.categoryId });
      }
    const kind = word === 'for' ? (/^\s*budget/i.test(text) ? 'category' : 'shop') : ['category', 'into', 'in', 'under'].includes(word) ? 'category' : /with|to|borrowed|back/.test(word) ? 'person' : 'account';
    const items: HintItem[] =
      kind === 'shop'
        ? [...shops.values()].sort((a, b) => b.n - a.n).map((x) => ({ fill: `${head}${x.name} `, title: x.name, categoryId: x.categoryId }))
        : kind === 'category'
        ? data.categories.filter((c) => (c.kind === 'income') === income).map((c) => ({ fill: `${head}${c.name} `, title: c.name, categoryId: c.id }))
        : kind === 'person'
          ? people.map((p) => ({ fill: `${head}${p} `, title: p, sub: 'Person' }))
          : live.map((a) => ({ fill: `${head}${a.name} `, title: a.name, sub: `${ACCOUNT_TYPE_LABEL[a.type]} · ${curOf(a, data.settings)}`, accountId: a.id }));
    // The category this shop usually is comes first ("City Fuels in …" → Fuel & Transport).
    const guess = kind === 'category' && /\d/.test(head) ? readEntry(spokenNumbers(head), data, view) : undefined;
    const likely = guess?.kind === 'txn' && !guess.categoryId?.startsWith('other') ? guess.categoryId : undefined;
    if (likely) items.sort((a, b) => Number(b.categoryId === likely) - Number(a.categoryId === likely));
    const shown = items.filter((x) => starts(x.title, part) && normalize(x.title) !== part).slice(0, 4);
    if (shown.length) {
      const title = { shop: 'Shop', category: 'Category', person: 'Person', account: 'Pay from' }[kind];
      return { sections: [{ title, kind: 'pick', items: shown }], next: [] };
    }
  }

  const t = normalize(text);
  const sections: HintSection[] = [];
  if (!/\d/.test(text) && t.length >= 2) {
    // 4. Sentence shapes for set-up words.
    const shapes = TEMPLATES.filter((x) => x.key.startsWith(t) || (t.startsWith(x.key) && t.length <= x.key.length + 1));
    const seen = new Set<string>();
    const templates = shapes.filter((x) => !seen.has(x.title) && seen.add(x.title)).map(({ fill, title, sub }) => ({ fill, title, sub }));
    // 1. Your own entries: newest first, one per shop.
    const past = new Map<string, HintItem>();
    for (const x of [...data.transactions].sort((a, b) => b.date.localeCompare(a.date))) {
      if ((x.type !== 'expense' && x.type !== 'income') || !x.merchant || x.person || past.size >= 3) continue;
      const key = normalize(x.merchant);
      if (past.has(key) || !starts(x.merchant, t)) continue;
      const acc = live.find((a) => a.id === x.accountId);
      const line = `${x.merchant} ${x.amount}`;
      const e = readEntry(line, data, view);
      const fill = acc && !(e.kind === 'txn' && e.accountId === acc.id) ? `${line} from ${acc.name}` : line;
      const cat = data.categories.find((c) => c.id === x.categoryId)?.name ?? 'Other';
      past.set(key, { fill, title: line, sub: [cat, acc?.name, `last ${formatDate(x.date)}`].filter(Boolean).join(' · '), categoryId: x.categoryId });
    }
    if (past.size) sections.push({ title: "You've added before", kind: 'past', items: [...past.values()] });
    if (templates.length) sections.push({ title: 'Set up', kind: 'template', items: templates });
    return { sections, next: [] };
  }

  // 2. Words to add once there is an amount.
  const plain = spokenNumbers(text);
  if (!/\d/.test(plain) || isQuestion(plain) || readCommand(plain, data, view, todayISO)) return none;
  const e = readEntry(splitDate(plain, todayISO).text, data, view);
  if (e.kind !== 'txn') return none;
  const used = (id: string) => data.transactions.filter((x) => x.accountId === id || x.categoryId === id).length;
  const next: string[] = [];
  // Guide the sentence: Add 500 for ‹shop› in ‹category› from ‹account›.
  if (!e.merchant && !/\bfor\b/i.test(plain)) next.push('for …');
  if (!/\bcategor|\b(in|into|under)\s/i.test(plain) && (e.categoryId === 'other' || e.categoryId === 'other_income')) {
    const cats = data.categories.filter((c) => (c.kind === 'income') === (e.type === 'income') && !c.id.startsWith('other'));
    next.push(...[...cats].sort((a, b) => used(b.id) - used(a.id)).slice(0, 2).map((c) => `in ${c.name}`));
  }
  if (!parseSpoken(plain, live).accountId && !/\bfrom\b/i.test(plain)) {
    const pool = live.filter((a) => curOf(a, data.settings) === curOf(live.find((x) => x.id === e.accountId), data.settings));
    // Not the one it would pick anyway (the preview already shows that).
    next.push(...pool.filter((a) => a.id !== e.accountId).sort((a, b) => used(b.id) - used(a.id)).slice(0, 2).map((a) => `from ${a.name}`));
  }
  if (!splitDate(plain, todayISO).date) next.push('yesterday');
  if (people.length && e.type === 'expense') next.push(`split with ${people[0]}`);
  const head = text.replace(/\s*$/, ' ');
  // "for …" only adds the word; the list of shops then opens.
  return { sections: [], next: next.map((label) => ({ label, fill: `${head}${label.replace(' …', '')} ` })) };
}

/** What sending would do, shown before the arrow is tapped. Null when there is nothing to preview. */
export type ChatPreview = { ok: true; entry: ChatEntry; date: string } | { ok: true; count: number } | { ok: false; text: string; soft?: boolean };

export function chatPreview(text: string, data: AppData, view: string, todayISO: string): ChatPreview | null {
  const t = spokenNumbers(text.trim());
  if (!t || isQuestion(t) || readEdit(t, data, todayISO)) return null;
  const cmd = readCommand(t, data, view, todayISO);
  if (cmd) return cmd.kind === 'unclear' ? { ok: false, text: cmd.text } : null;
  const dated = t.includes('\n') ? { text: t } : splitDate(t, todayISO);
  const list = listLines(dated.text);
  if (list) return { ok: true, count: list.items.length };
  const d = splitDate(t, todayISO);
  const entry = readEntry(d.text, data, view);
  if (entry.kind === 'noAmount') return { ok: false, text: 'Add how much – e.g. “Lunch 45”.', soft: true };
  if (entry.kind === 'noAccount') return { ok: false, text: 'Add an account first (tap + on Home, then Account).' };
  if (entry.kind === 'transfer') return { ok: false, text: 'Name both accounts – e.g. “Moved 500 from Bank to Cash”.' };
  return { ok: true, entry, date: d.date ?? todayISO };
}

/** What was understood from speech so far, for the "Heard so far" card, and the short sentence it comes to. */
export interface Heard {
  amount?: number;
  merchant?: string;
  categoryId?: string;
  /** Only when an account was said; otherwise the usual one is used. */
  accountId?: string;
  /** The currency it will be saved in (the account's, or the one said: "500 rupees"). */
  currency: string;
  /** Named but not on file yet ("in Camping", "from Mashreq bank"). */
  newCategory?: string;
  newAccount?: string;
  date: string;
  /** "Haircut 250 in Personal care from Adib": reads back as the same entry; null when it wouldn't. */
  short: string | null;
}

const DAY_WORDS = ['yesterday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export function heardEntry(text: string, data: AppData, todayISO: string, view: string): Heard | null {
  const plain = spokenNumbers(text.trim());
  if (!plain || plain.includes('\n') || isQuestion(plain) || readEdit(plain, data, todayISO, false) || readCommand(plain, data, view, todayISO)) return null;
  const d = splitDate(plain, todayISO);
  const date = d.date ?? todayISO;
  const read = (x: string) => readEntry(x, data, view);
  // shortcut: with no amount yet, a stand-in amount shows the other parts; fine while it is only shown, never saved.
  let e = read(d.text);
  const noAmount = e.kind === 'noAmount';
  if (noAmount) e = read(`${d.text} 1`);
  if (e.kind !== 'txn') return null;
  const live = data.accounts.filter((a) => !a.archived && a.type !== 'people');
  const accountId = e.accountSaid ? e.accountId : undefined;
  const currency = curOf(live.find((a) => a.id === e.accountId), data.settings);
  const heard: Heard = { amount: noAmount ? undefined : e.amount, merchant: e.merchant, categoryId: e.categoryId, accountId, currency, newCategory: e.newCategory?.name, newAccount: e.newAccount?.name, date, short: null };
  // A new name would be lost in the short form: keep what was said.
  if (noAmount || e.newCategory || e.newAccount) return heard;

  const cat = data.categories.find((c) => c.id === e.categoryId);
  const acc = live.find((a) => a.id === accountId);
  const day = date === todayISO ? '' : DAY_WORDS.find((w) => splitDate(w, todayISO).date === date);
  if (day === undefined) return heard;
  const short = [e.type === 'income' ? 'Got' : '', e.merchant, String(e.amount), !acc && twoCurrency(data.settings) && currency !== view ? spokenCurrency(currency) : '', cat && !cat.id.startsWith('other') && !normalize(cat.name).includes(normalize(e.merchant ?? '-')) ? `in ${cat.name}` : '', acc ? `from ${acc.name}` : '', day]
    .filter(Boolean)
    .join(' ');
  // Only offered when it reads back as exactly the same entry.
  const back = splitDate(short, todayISO);
  const again = read(back.text);
  const same =
    again.kind === 'txn' && again.type === e.type && again.amount === e.amount && again.accountId === e.accountId && again.categoryId === e.categoryId &&
    normalize(again.merchant ?? '') === normalize(e.merchant ?? '') && (back.date ?? todayISO) === date;
  heard.short = same && short.length < plain.length ? short : null;
  return heard;
}

/** The chat needs an account for an entry that moves money; the one you used last time for the same shop goes first. */
export interface AccountAsk {
  /** Said "500 rupees": only accounts in that currency. */
  currency?: string;
  /** The account you used for this shop before ("last time"). */
  lastId?: string;
  /** A list ("Grocery 250, Fuel 300"): one account for every line. */
  items?: string[];
  /** False when only a new category is in question (the account was named). */
  needAccount: boolean;
  /** Named but not on file: offer to add it. */
  newAccount?: NewName;
  newCategory?: NewName & { suggestedId: string };
}

const MOVES: ChatEntry['kind'][] = ['txn', 'split', 'lend', 'remit'];
const unsaid = (e: ChatEntry) => MOVES.includes(e.kind) && !('accountSaid' in e && e.accountSaid);

/** Null when no account is needed (questions, commands, unreadable lines) or one was named. */
export function accountAsk(text: string, data: AppData, view: string, todayISO: string): AccountAsk | null {
  const t = spokenNumbers(text.trim());
  if (!t || isQuestion(t) || readEdit(t, data, todayISO) || readCommand(t, data, view, todayISO)) return null;
  const s = data.settings;
  const currency = twoCurrency(s) ? currencyIn(t, [s.currencyCode, s.homeCurrency!]) : undefined;
  const list = listLines(t.includes('\n') ? t : splitDate(t, todayISO).text);
  if (list) {
    const ask = list.items.some((x) => unsaid(readEntry(splitDate(x, todayISO).text, data, view)));
    return ask ? { currency, items: list.items, needAccount: true } : null;
  }
  const e = readEntry(splitDate(t, todayISO).text, data, view);
  const newAccount = 'newAccount' in e ? e.newAccount : undefined;
  const newCategory = e.kind === 'txn' && e.newCategory ? { ...e.newCategory, suggestedId: e.categoryId ?? 'other' } : undefined;
  if (!unsaid(e) && !newCategory) return null;
  const shop = 'merchant' in e && e.merchant ? normalize(e.merchant) : '';
  const live = (id: string) => data.accounts.some((a) => a.id === id && !a.archived && (!currency || curOf(a, s) === currency));
  const last = shop
    ? data.transactions
        .filter((x) => x.merchant && normalize(x.merchant) === shop && x.type !== 'transfer' && live(x.accountId))
        .sort((a, b) => b.date.localeCompare(a.date))[0]?.accountId
    : undefined;
  return { currency, lastId: last, needAccount: unsaid(e), newAccount, newCategory };
}
