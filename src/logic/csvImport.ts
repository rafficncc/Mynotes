import { autoCategory } from './autofill';
import { normalize } from './text';
import type { Account, Category, Transaction, TxnType } from './types';

/** CSV columns FamilyFin can use. */
export type Field = 'date' | 'account' | 'amount' | 'debit' | 'credit' | 'description' | 'category' | 'type' | 'note' | 'currency';
export type Mapping = Partial<Record<Field, number>>;
/** With one amount column and no type column: what a plus amount means. */
export type Sign = 'minus_is_expense' | 'all_expense' | 'all_income';

/** Splits CSV text into rows. Handles quotes, "" escapes, line breaks in quotes, and , ; or tab separators. */
export function parseCsv(text: string): string[][] {
  // UTF-16 files (some bank exports) read as UTF-8 leave a NUL after every letter.
  const src = text.replace(/^[\uFEFF\uFFFD]+/, '').replace(/\u0000/g, '');
  // Judge the separator on the first lines, not just line 1: statements often open with account details.
  const head = src.split(/\r?\n/, 30).join('\n');
  const count = (c: string) => head.split(c).length;
  const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()));
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()));
  return rows;
}

const HINTS: [Field, RegExp][] = [
  ['currency', /^(currency|ccy|cur)$/],
  ['date', /date|time|day|when|period/],
  ['account', /^accounts?$|^account name$|^wallet$/],
  ['debit', /debit|withdraw|paid out|money out|spent|^dr$/],
  ['credit', /credit|deposit|paid in|money in|received|^cr$/],
  ['amount', /amount|amt|value|sum|price|total|inr|aed|usd/],
  ['type', /type|income.?expense|kind|transaction type/],
  ['category', /categ|group|tag/],
  ['description', /desc|merchant|payee|shop|narration|particular|details|title|name|memo/],
  ['note', /note|remark|comment/],
];

/** Guesses which column is which from the header names. */
export function guessMapping(header: string[]): Mapping {
  const m: Mapping = {};
  header.forEach((h, i) => {
    const k = h.toLowerCase();
    const hit = HINTS.find(([f, re]) => m[f] === undefined && re.test(k));
    if (hit) m[hit[0]] = i;
  });
  return m;
}

/** Row with the column names: the first naming a date and an amount, so account details above the table are skipped. */
export function findHeader(rows: string[][]): number {
  const i = rows.slice(0, 30).findIndex((r) => {
    const m = guessMapping(r);
    return m.date !== undefined && (m.amount ?? m.debit ?? m.credit) !== undefined;
  });
  return Math.max(i, 0);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y < 100 ? 2000 + y : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);

/** Day-first unless the file shows month-first (a middle number above 12), as banks in India and the Gulf write dates. */
export function dayFirst(values: string[]): boolean {
  for (const v of values) {
    const p = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/);
    if (p && +p[1] > 12) return true;
    if (p && +p[2] > 12) return false;
  }
  return true;
}

/** Reads 2026-11-12, 12/11/2026, 12-11-26, 12 Nov 2026, Nov 12, 2026 (time parts ignored). */
export function parseDateText(v: string, dmy = true): string | null {
  const s = v.trim().toLowerCase();
  // Excel stores dates as days since 30 Dec 1899 (a time of day is the fraction); 20000-80000 is 1954-2119.
  if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000).toISOString().slice(0, 10);
  let p = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/);
  if (p) return iso(+p[1], +p[2], +p[3]);
  p = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (p) return dmy ? iso(+p[3], +p[2], +p[1]) : iso(+p[3], +p[1], +p[2]);
  p = s.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{2,4})/);
  if (p && MONTHS.includes(p[2])) return iso(+p[3], MONTHS.indexOf(p[2]) + 1, +p[1]);
  p = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (p && MONTHS.includes(p[1])) return iso(+p[3], MONTHS.indexOf(p[1]) + 1, +p[2]);
  return null;
}

/** "₹1,234.50" → 1234.5, "(450)" or "450 Dr" → -450, "" → null. Comma decimals ("12,50") are read as 12.5. */
export function parseAmount(v: string): number | null {
  let s = v.trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bdr\.?$/i.test(s) || /-$/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (/,\d{1,2}$/.test(s) && !s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const typeOf = (v: string): TxnType | null => {
  const s = v.toLowerCase();
  if (/transfer/.test(s)) return 'transfer';
  if (/income|credit|deposit|^cr|receiv|refund|salary/.test(s)) return 'income';
  if (/expense|^exp\b|debit|withdraw|^dr|spend|payment|purchase/.test(s)) return 'expense';
  return null;
};

/** Account names in a file with an Account column, with their row counts. Transfer partners (named in Category) are included. */
export function fileAccounts(rows: string[][], m: Mapping): { name: string; rows: number }[] {
  if (m.account === undefined) return [];
  const count = new Map<string, number>();
  const add = (n: string, by: number) => n && count.set(n, (count.get(n) ?? 0) + by);
  for (const r of rows) {
    add((r[m.account] ?? '').trim(), 1);
    if (m.type !== undefined && m.category !== undefined && typeOf(r[m.type] ?? '') === 'transfer') add((r[m.category] ?? '').trim(), 0);
  }
  return [...count].map(([name, n]) => ({ name, rows: n })).sort((a, b) => b.rows - a.rows);
}

/** File name → FamilyFin account with the same name (case, spaces and symbols ignored). Exact only: "NBD" must not catch "NBD personal loan". */
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function autoMatchAccounts(names: string[], accounts: Account[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of names) {
    const hit = accounts.find((a) => !a.archived && bare(a.name) === bare(n)) ?? accounts.find((a) => bare(a.name) === bare(n));
    if (hit) out[n] = hit.id;
  }
  return out;
}

const GENERIC = new Set(['account', 'acc', 'ac', 'bank', 'card', 'the', 'my', 'main', 'new', 'old']);
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * For file accounts with no same-name match: an open account whose name holds every word of the
 * other ("Cash" ↔ "Cash wallet", "HDFC" ↔ "HDFC Bank") is `sure`; one sharing a telling word
 * ("ENBD Savings" ↔ "Emergency fund – savings") is a guess for the user to check.
 */
export function similarAccounts(names: string[], accounts: Account[]): Record<string, { id: string; sure: boolean }> {
  const open = accounts.filter((a) => !a.archived);
  const out: Record<string, { id: string; sure: boolean }> = {};
  for (const n of names) {
    const w = wordsOf(n);
    const within = (a: Account) => {
      const x = wordsOf(a.name);
      const [short, long] = w.length <= x.length ? [w, x] : [x, w];
      return short.length > 0 && short.every((y) => long.includes(y));
    };
    const sure = open.filter(within);
    if (sure.length === 1) {
      out[n] = { id: sure[0].id, sure: true };
      continue;
    }
    const telling = w.filter((y) => y.length > 2 && !GENERIC.has(y));
    const guess = open.find((a) => wordsOf(a.name).some((y) => telling.includes(y)));
    if (guess) out[n] = { id: guess.id, sure: false };
  }
  return out;
}

/** Account-match value meaning "leave this account's rows out". */
export const SKIP = 'skip';

export interface ImportResult {
  txns: Omit<Transaction, 'id' | 'createdAt'>[];
  duplicates: number;
  transfers: number;
  bad: number;
  /** Rows of accounts the user chose to skip. */
  skipped: number;
  /** Rows in another currency (file has a Currency column), by currency code. */
  otherCurrency: Record<string, number>;
  /** Categories named in the file, with the FamilyFin category they match on their own (before the user's choices). */
  categories: FileCategory[];
}

export interface FileCategory {
  name: string;
  income: boolean;
  rows: number;
  match: { id: string; how: 'same' | 'similar' } | null;
}

/** Key of a file category in `categoryMap`: income and expense categories are matched separately. */
export const catKey = (name: string, income: boolean) => `${income ? 'income' : 'expense'}:${normalize(name)}`;

/** FamilyFin category for a file category name: same name first, then a similar one. */
export function matchCategory(name: string, income: boolean, categories: Category[]): FileCategory['match'] {
  const n = normalize(name);
  if (!n) return null;
  const fits = (c: Category) => (income ? c.kind === 'income' : c.kind !== 'income');
  const same = categories.find((c) => fits(c) && normalize(c.name) === n);
  if (same) return { id: same.id, how: 'same' };
  const similar = categories.find((c) => fits(c) && (normalize(c.name).includes(n) || n.includes(normalize(c.name).split(' ')[0])));
  return similar ? { id: similar.id, how: 'similar' } : null;
}

/** Turns CSV rows (header excluded) into FamilyFin entries for one account, skipping rows already in the app. */
export function buildImport(
  rows: string[][],
  m: Mapping,
  opts: {
    accountId: string;
    sign: Sign;
    categories: Category[];
    existing: Transaction[];
    currency?: string;
    accountMap?: Record<string, string>;
    /** catKey → category id, a placeholder for one created on save, or '' to keep in Other; unlisted ones match on their own. */
    categoryMap?: Record<string, string>;
  },
): ImportResult {
  const dmy = dayFirst(m.date === undefined ? [] : rows.map((r) => r[m.date!] ?? ''));
  const key = (date: string, amount: number, desc: string) => `${date}|${amount.toFixed(2)}|${normalize(desc)}`;
  // Entries already in the app, counted: each one absorbs one matching row, so a re-import adds nothing,
  // while two genuine identical rows in one file (two 35 taxi rides) both come in the first time.
  const have = new Map<string, number>();
  const add = (k: string) => have.set(k, (have.get(k) ?? 0) + 1);
  for (const t of opts.existing) {
    if (t.type === 'transfer') add(key(t.date, t.amount, `transfer ${t.accountId} ${t.toAccountId}`));
    else {
      add(key(t.date, t.amount, t.merchant ?? ''));
      // Typed by hand with the text in the note
      if (!t.merchant && t.note) add(key(t.date, t.amount, t.note));
    }
  }
  const taken = (k: string) => {
    const n = have.get(k) ?? 0;
    if (n) have.set(k, n - 1);
    return n > 0;
  };
  const out: ImportResult = { txns: [], duplicates: 0, transfers: 0, bad: 0, otherCurrency: {}, skipped: 0, categories: [] };
  const fileCats = new Map<string, FileCategory>();
  const cell = (r: string[], f: Field) => (m[f] === undefined ? '' : (r[m[f]!] ?? ''));
  for (const r of rows) {
    // FamilyFin's own two-currency export: only rows in the chosen account's currency
    const rowCur = cell(r, 'currency').toUpperCase();
    if (opts.currency && rowCur && rowCur !== opts.currency) {
      out.otherCurrency[rowCur] = (out.otherCurrency[rowCur] ?? 0) + 1;
      continue;
    }
    const date = parseDateText(cell(r, 'date'), dmy);
    let amount: number | null = null;
    let type: TxnType | null = typeOf(cell(r, 'type'));
    const debit = parseAmount(cell(r, 'debit'));
    const credit = parseAmount(cell(r, 'credit'));
    if (debit) {
      amount = Math.abs(debit);
      type ??= 'expense';
    } else if (credit) {
      amount = Math.abs(credit);
      type ??= 'income';
    } else {
      const a = parseAmount(cell(r, 'amount'));
      if (a !== null && a !== 0) {
        amount = Math.abs(a);
        type ??= opts.sign === 'all_expense' ? 'expense' : opts.sign === 'all_income' ? 'income' : a < 0 ? 'expense' : 'income';
      }
    }
    if (!date || !amount) {
      out.bad++;
      continue;
    }
    // Files with an Account column: each row goes to the account the user matched it to ('skip' leaves it out).
    const found = opts.accountMap?.[cell(r, 'account')];
    if (found === SKIP) {
      out.skipped++;
      continue;
    }
    const accountId = found ?? opts.accountId;
    if (type === 'transfer') {
      // Money-app exports list a transfer twice: Transfer-Out (account → the other account in Category) and Transfer-In. Keep the Out row.
      const to = opts.accountMap?.[cell(r, 'category')];
      if (/out/i.test(cell(r, 'type')) && found && to && to !== SKIP && to !== found) {
        const k = key(date, amount, `transfer ${accountId} ${to}`);
        if (taken(k)) out.duplicates++;
        else {
          out.txns.push({ type: 'transfer', amount, date, accountId, toAccountId: to, note: cell(r, 'note') || undefined });
        }
      } else out.transfers++;
      continue;
    }
    const kind = type ?? 'expense';
    const catText = cell(r, 'category').trim();
    const ck = catKey(catText, kind === 'income');
    if (catText) {
      const f = fileCats.get(ck) ?? { name: catText, income: kind === 'income', rows: 0, match: matchCategory(catText, kind === 'income', opts.categories) };
      f.rows++;
      fileCats.set(ck, f);
    }
    // Money apps often leave Description empty and write the text in Note: use it, so rows aren't wrongly seen as duplicates.
    const desc = cell(r, 'description') || cell(r, 'note');
    const ownNote = cell(r, 'description') ? cell(r, 'note') : '';
    const k = key(date, amount, desc);
    if (taken(k)) {
      out.duplicates++;
      continue;
    }
    const catName = normalize(catText);
    // '' in the map = "Keep in Other"
    const mapped = opts.categoryMap?.[ck];
    const chosen = !catText ? undefined : mapped !== undefined ? mapped || undefined : matchCategory(catText, kind === 'income', opts.categories)?.id;
    const other = kind === 'income' ? 'other_income' : 'other';
    const categoryId = chosen ?? (mapped === '' && catText ? other : autoCategory(desc || catName, opts.existing, opts.categories, kind) ?? other);
    // Kept in Other: the file's category name stays in the note
    const note = [ownNote, !chosen && catName ? catText : ''].filter(Boolean).join(' · ');
    out.txns.push({ type: kind, amount, date, accountId, categoryId, merchant: desc || undefined, note: note || undefined });
  }
  out.categories = [...fileCats.values()].sort((a, b) => b.rows - a.rows);
  return out;
}

/** Account types the import can create for a name from the file. */
export type NewType = 'credit_card' | 'bank' | 'cash' | 'gold' | 'property' | 'investment' | 'deposit' | 'loan';
// Card first, so "Amex Gold" stays a card; loan next, so "Gold loan" is a loan; gold before cash, so "Gold wallet" is gold.
export const guessType = (name: string): NewType =>
  /card|visa|master|amex|\bcc\b|credit/i.test(name) ? 'credit_card'
  : /loan|mortgage|\bfinance\b/i.test(name) ? 'loan'
  : /gold|jewel/i.test(name) ? 'gold'
  : /apartment|\bflat\b|villa|\bland\b|\bplot\b|property|house|\bshop\b/i.test(name) ? 'property'
  : /stock|share|fund|crypto|invest|portfolio|\betf\b|\bsip\b/i.test(name) ? 'investment'
  : /\bfd\b|deposit/i.test(name) ? 'deposit'
  : /cash|wallet/i.test(name) ? 'cash' : 'bank';
export const propertyKind = (name: string) => (/\bland\b|\bplot\b/i.test(name) ? 'land' : /villa|house/i.test(name) ? 'house' : /\bshop\b/i.test(name) ? 'shop' : /apartment|\bflat\b/i.test(name) ? 'flat' : undefined);
export const investKind = (name: string) => (/crypto/i.test(name) ? 'crypto' : /stock|share/i.test(name) ? 'stocks' : undefined);
