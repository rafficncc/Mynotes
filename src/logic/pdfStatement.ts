import { autoCategory } from './autofill';
import { BANKS, type Bank } from './banks';
import { dayFirst, parseAmount, parseDateText } from './csvImport';
import type { Category, Transaction } from './types';

/**
 * Reads a bank or credit card statement PDF from its text (pdf.js text items with their position on the page)
 * and turns it into FamilyFin entries. Works on the layout, not on one bank's format: a row starts with a date
 * and has a money amount (two decimals); the table header, when found, tells debit, credit and balance columns apart.
 * shortcut: scanned (photo) PDFs have no text and give no rows; add OCR if users ask for those.
 */

/** One pdf.js text item: text, x, y (from the page bottom), width. */
export type PdfItem = [string, number, number, number];

export interface StatementRow {
  date: string;
  desc: string;
  amount: number;
  /** Money in: a card payment or refund on a card, a deposit in a bank account. */
  credit: boolean;
}

export interface Statement {
  rows: StatementRow[];
  /** Credit card statement (spends are money out, CR lines are payments or refunds). */
  card: boolean;
  last4?: string;
  bank?: Bank;
  currency?: string;
  from?: string;
  to?: string;
}

type Cell = { t: string; x: number; r: number };

const MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
// 02/11/2026 · 2026-11-02 · 02 Nov 2026 · 02-NOV-26 · 02NOV · Nov 02, 2026 (a year never runs into an amount like "2,500.00")
const DATE = new RegExp(
  `^(\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2})(?![\\d,.])|\\d{1,2}[\\s-]?(?:${MON})[a-z]*\\.?(?:[\\s,-]+'?(?:\\d{4}|\\d{2})(?![\\d,.]))?|(?:${MON})[a-z]*\\.?\\s+\\d{1,2}(?:,?\\s+\\d{4})?)(?![\\w])`,
  'i',
);
const MONEY = /^\(?-?\s*(?:aed|inr|rs\.?|₹|usd|dhs?\.?)?\s*-?\d{1,3}(?:,?\d{2,3})*\.\d{2}\)?(?:\s*(?:cr|dr|-)\.?)?$/i;
const NOT_A_SPEND = /^(opening|closing|previous|last statement|brought|carried|balance|total|sub ?total|minimum|new balance|statement balance)\b|\bbalance (b\/?f|c\/?f|forward)\b/i;
const CARD = /credit card|card number|card no|minimum (amount|payment) due|payment due date|credit limit|available limit/i;
const PAYMENT = /payment|thank you|autopay|auto pay|auto debit|received|cheque|cash deposit|direct debit|\bpymt\b/i;

/** Lines of a page, top to bottom; words close together are joined into one cell. */
function lines(page: PdfItem[]): { y: number; cells: Cell[] }[] {
  const sorted = [...page].sort((a, b) => b[2] - a[2] || a[1] - b[1]);
  const out: { y: number; cells: Cell[] }[] = [];
  for (const [t, x, y, w] of sorted) {
    const last = out[out.length - 1];
    const cell = { t, x, r: x + w };
    if (last && Math.abs(last.y - y) <= 3) last.cells.push(cell);
    else out.push({ y, cells: [cell] });
  }
  return out.map(({ y, cells }) => {
    const merged: Cell[] = [];
    for (const c of cells.sort((a, b) => a.x - b.x)) {
      const prev = merged[merged.length - 1];
      const gap = prev ? c.x - prev.r : Infinity;
      if (prev && gap < 4) {
        prev.t = `${prev.t}${gap > 0.8 && !prev.t.endsWith(' ') && !c.t.startsWith(' ') ? ' ' : ''}${c.t}`;
        prev.r = Math.max(prev.r, c.r);
      } else merged.push({ ...c, t: c.t.trim() });
    }
    return { y, cells: merged.map((c) => ({ ...c, t: c.t.replace(/\s+/g, ' ').trim() })).filter((c) => c.t) };
  });
}

type Col = 'debit' | 'credit' | 'balance' | 'amount';

/** Money columns named in a table header row, by where they sit. */
function headerCols(cells: Cell[]): { col: Col; x: number }[] | null {
  const text = cells.map((c) => c.t).join(' ').toLowerCase();
  if (!/date/.test(text) || !/amount|debit|credit|withdraw|deposit|balance/.test(text)) return null;
  const cols: { col: Col; x: number }[] = [];
  for (const c of cells) {
    const s = c.t.toLowerCase();
    const col: Col | null = /balance/.test(s)
      ? 'balance'
      : /debit|withdraw|paid out|\bdr\b/.test(s)
        ? 'debit'
        : /credit|deposit|paid in|\bcr\b/.test(s)
          ? 'credit'
          : /amount|\baed\b|\binr\b/.test(s)
            ? 'amount'
            : null;
    if (col) cols.push({ col, x: (c.x + c.r) / 2 });
  }
  return cols.length ? cols : null;
}

/** "CARREFOUR MOE 4532 DUBAI AE" → "Carrefour Moe Dubai". */
export function cleanShop(desc: string): string {
  let s = desc
    .replace(/\S*\d{4,}\S*/g, ' ')
    .replace(/[*#]+/g, ' ')
    .replace(/\s+(ae|are|uae|in|ind|ind?ia)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s === s.toUpperCase()) s = s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  return s || desc.trim();
}

/** Reads the statement's rows and details from the PDF text. `today` fills in a year when rows show only day and month. */
export function readStatement(pages: PdfItem[][], today: string): Statement {
  const all = pages.map(lines);
  const text = all.flat().map((l) => l.cells.map((c) => c.t).join(' ')).join('\n');
  const card = CARD.test(text);

  type Raw = { date: string; desc: string; amount: number; credit: boolean; y: number };
  const raw: Raw[] = [];
  let cols: { col: Col; x: number }[] | null = null;
  let balance: number | null = null;
  for (const page of all) {
    // A wrapped description is a words-only line next to a row: it joins the nearer row (cells centred
    // vertically put one line above the row's date and one below).
    let last: Raw | null = null;
    let words: { y: number; t: string } | null = null;
    const flush = () => {
      if (words && last && last.y - words.y <= 15) last.desc = `${last.desc} ${words.t}`;
      words = null;
    };
    for (const { y, cells } of page) {
      const line = cells.map((c) => c.t).join(' ');
      const head = headerCols(cells);
      if (head && !MONEY.test(cells[cells.length - 1]?.t ?? '')) {
        cols = head;
        words = null;
        last = null;
        continue;
      }
      const d = line.match(DATE);
      const money = cells.filter((c) => MONEY.test(c.t));
      if (!d || !money.length) {
        flush();
        if (!d && !money.length && line.length < 60 && !/page|total|statement|balance/i.test(line)) words = { y, t: line };
        else last = null;
        continue;
      }
      let desc = cells
        .filter((c) => !MONEY.test(c.t))
        .map((c) => c.t)
        .join(' ')
        .replace(DATE, '')
        .trim();
      desc = desc.replace(DATE, '').trim(); // a second (posting) date
      if (NOT_A_SPEND.test(desc)) {
        const b = parseAmount(money[money.length - 1].t);
        if (/balance|brought/i.test(desc) && b !== null) balance = b;
        last = null;
        continue;
      }
      const amt = (c: Cell) => parseAmount(c.t.replace(/\s*cr\.?$/i, '')) ?? 0;
      const cr = (c: Cell) => /cr\.?$/i.test(c.t);
      let amount = 0;
      let credit = false;
      if (cols) {
        // Each amount goes to the nearest named column; the rightmost of a kind wins (billed AED after the foreign amount).
        const near = (c: Cell) => cols!.reduce((b, k) => (Math.abs(k.x - (c.x + c.r) / 2) < Math.abs(b.x - (c.x + c.r) / 2) ? k : b)).col;
        const before = balance;
        let one = false;
        for (const c of money) {
          const col = near(c);
          const v = amt(c);
          if (col === 'balance') balance = v;
          else if (v) {
            amount = Math.abs(v);
            credit = col === 'credit' || cr(c) || (card && v < 0);
            one = col === 'amount';
          }
        }
        // One amount column in a bank statement: the balance going up means money in.
        if (one && !card && !cr(money[0]) && before !== null && balance !== null && balance !== before) credit = balance > before;
      } else if (card || money.length === 1) {
        const c = money[money.length - 1];
        const v = amt(c);
        amount = Math.abs(v);
        credit = cr(c) || (card ? v < 0 : false);
      } else {
        // No header, bank statement: amount then running balance; the balance going up means money in.
        const c = money[money.length - 2];
        const b = amt(money[money.length - 1]);
        amount = Math.abs(amt(c));
        credit = cr(c) || (balance !== null ? b > balance : false);
        balance = b;
      }
      if (!amount) continue;
      const row: Raw = { date: d[1], desc, amount, credit, y };
      const w = words as { y: number; t: string } | null;
      if (w && w.y - y <= 15 && (!last || w.y - y < last.y - w.y)) row.desc = `${w.t} ${row.desc}`;
      else flush();
      words = null;
      last = row;
      raw.push(row);
    }
    flush();
  }

  // Dates: day-first unless the statement shows otherwise; a missing year comes from the statement's own dates.
  const dmy = dayFirst(raw.map((r) => r.date));
  const full = [...text.matchAll(new RegExp(DATE.source.slice(1), 'gi'))].map((m) => parseDateText(m[1], dmy)).filter((x): x is string => !!x && x <= today);
  const ref = full.sort().pop() ?? today;
  const rows: StatementRow[] = [];
  for (const r of raw) {
    let date = parseDateText(r.date, dmy);
    if (!date) {
      const m = r.date.match(new RegExp(`(\\d{1,2})[\\s-]?(${MON})|(${MON})[a-z]*\\.?\\s+(\\d{1,2})`, 'i'));
      if (!m) continue;
      const mon = MON.split('|').indexOf((m[2] ?? m[3]).toLowerCase()) + 1;
      const day = +(m[1] ?? m[4]);
      const y = +ref.slice(0, 4) - (mon > +ref.slice(5, 7) ? 1 : 0);
      date = `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    rows.push({ date, desc: r.desc.replace(/\s+/g, ' ').trim(), amount: Math.round(r.amount * 100) / 100, credit: r.credit });
  }

  const last4 = text.match(/(?:[x*•]{4}[\s-]?){1,3}(\d{4})\b/i)?.[1] ?? text.match(/ending(?:\s+(?:in|with))?\s*[:-]?\s*(\d{4})\b/i)?.[1];
  const lower = text.toLowerCase();
  const bank = BANKS.find((b) => lower.includes(b.name.toLowerCase())) ?? BANKS.find((b) => b.short.length >= 4 && new RegExp(`\\b${b.short}\\b`, 'i').test(text));
  const aed = (text.match(/\b(aed|dhs?)\b/gi) ?? []).length;
  const inr = (text.match(/\binr\b|₹|\brs\.?\s?\d/gi) ?? []).length;
  const dates = rows.map((r) => r.date).sort();
  return { rows, card, last4, bank, currency: aed > inr ? 'AED' : inr > aed ? 'INR' : undefined, from: dates[0], to: dates[dates.length - 1] };
}

export interface StatementItem {
  txn: Omit<Transaction, 'id' | 'createdAt'>;
  /** Looks like an entry already in the app (same account and amount, within 3 days). */
  dup: boolean;
  /** Card payment with no "paid from" account chosen: left out. */
  skip?: boolean;
}

/**
 * Statement rows → entries for one account. Card payments become transfers from `payFromId` (or are left out
 * without it), other card credits are refunds (income on the card). Entries already in the app are marked `dup`.
 */
export function statementItems(
  st: Statement,
  opts: { accountId: string; payFromId?: string; categories: Category[]; existing: Transaction[] },
): StatementItem[] {
  const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  const used = new Set<string>();
  const sameAs = (t: Omit<Transaction, 'id' | 'createdAt'>) => {
    const hit = opts.existing.find(
      (e) =>
        !used.has(e.id) &&
        e.amount === t.amount &&
        days(e.date, t.date) <= 3 &&
        (t.type === 'transfer' ? e.type === 'transfer' && e.toAccountId === t.toAccountId : e.accountId === t.accountId && e.type === t.type),
    );
    if (hit) used.add(hit.id);
    return !!hit;
  };
  return st.rows.map((r) => {
    const shop = cleanShop(r.desc);
    if (st.card && r.credit && PAYMENT.test(r.desc)) {
      const txn = { type: 'transfer' as const, amount: r.amount, date: r.date, accountId: opts.payFromId ?? '', toAccountId: opts.accountId, note: 'Card payment' };
      return opts.payFromId ? { txn, dup: sameAs(txn) } : { txn, dup: false, skip: true };
    }
    const type = r.credit ? ('income' as const) : ('expense' as const);
    const categoryId = autoCategory(shop, opts.existing, opts.categories, type) ?? (type === 'income' ? 'other_income' : 'other');
    const txn = { type, amount: r.amount, date: r.date, accountId: opts.accountId, categoryId, merchant: shop };
    return { txn, dup: sameAs(txn) };
  });
}
