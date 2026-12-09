import { uid } from './money';
import { normalize } from './text';
import type { Transaction } from './types';

/* ------------------------- Lend & borrow ------------------------- */

export const PEOPLE_ACCOUNT_ID = 'people';

export interface PersonBalance {
  person: string;
  /** Positive: they owe you. Negative: you owe them. */
  balance: number;
  last: string;
  count: number;
}

/**
 * Money lent / borrowed is a transfer to / from the "People" account tagged with a person.
 * Money going to People (you lent, or you repaid them) raises what they owe you.
 */
export function personBalances(txns: Transaction[]): PersonBalance[] {
  const map = new Map<string, PersonBalance>();
  for (const t of txns) {
    if (t.type !== 'transfer' || !t.person) continue;
    const sign = t.toAccountId === PEOPLE_ACCOUNT_ID ? 1 : t.accountId === PEOPLE_ACCOUNT_ID ? -1 : 0;
    if (!sign) continue;
    const k = normalize(t.person);
    const cur = map.get(k) ?? { person: t.person.trim(), balance: 0, last: t.date, count: 0 };
    cur.balance = Math.round((cur.balance + sign * t.amount) * 100) / 100;
    cur.last = t.date > cur.last ? t.date : cur.last;
    cur.count++;
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

/** Splits a bill equally between you and the people named; your share gets the leftover paisa/cents. */
export function splitEqually(total: number, people: string[]): { mine: number; each: number } {
  const n = people.length + 1;
  const each = Math.floor((total / n) * 100) / 100;
  return { each, mine: Math.round((total - each * people.length) * 100) / 100 };
}

/* ------------------------- Foreign currency & remittance ------------------------- */

/** Most recent rate used for a currency (to pre-fill the next entry). */
export function lastRate(txns: Transaction[], currency: string): number | undefined {
  return [...txns].filter((t) => t.fx?.currency === currency).sort((a, b) => b.date.localeCompare(a.date))[0]?.fx?.rate;
}

export interface RemittanceStats {
  count: number;
  sent: number;
  fees: number;
  received: number;
  /** Received per 1 unit sent, after fees */
  effectiveRate: number;
  bestRate: number;
  currency?: string;
}

/** Remittances are expenses in the "remittance" category whose fx holds the amount received at home. */
export function remittanceStats(txns: Transaction[]): RemittanceStats {
  // Money sent to family (expense) and to your own account back home (transfer)
  const list = txns.filter((t) => t.type !== 'income' && t.categoryId === 'remittance' && t.fx);
  const sent = list.reduce((s, t) => s + t.amount, 0);
  const fees = list.reduce((s, t) => s + (t.fee ?? 0), 0);
  const received = list.reduce((s, t) => s + t.fx!.amount, 0);
  return {
    count: list.length,
    sent,
    fees,
    received,
    effectiveRate: sent > 0 ? received / sent : 0,
    bestRate: Math.max(0, ...list.map((t) => t.fx!.rate)),
    currency: list[0]?.fx?.currency,
  };
}

/**
 * How a transaction moves your money, for lists: -1 money out (red), +1 money in (green), 0 a move between your own accounts.
 * Lending or repaying someone is money out; borrowing or being repaid is money in.
 */
export function txnSign(t: Transaction): -1 | 0 | 1 {
  if (t.type === 'expense') return -1;
  if (t.type === 'income') return 1;
  if (t.toAccountId === PEOPLE_ACCOUNT_ID) return -1;
  if (t.accountId === PEOPLE_ACCOUNT_ID) return 1;
  return 0;
}

/**
 * A bill shared between me and `people`, paid by me or by one of them. Equal shares, or `shares` typed per person ('me' for mine).
 * - I paid: my share is my expense; each other share is money they owe me (lent).
 * - Someone else paid: my share is still my expense, and I now owe them that share (borrowed),
 *   so my account balance doesn't change until I settle up.
 * All parts carry the same splitId, so they show and change as one bill.
 */
export function sharedBill(o: {
  total: number;
  payer: 'me' | string;
  people: string[];
  accountId: string;
  date: string;
  what: string;
  categoryId?: string;
  shares?: Record<string, number>;
  splitId?: string;
  extra?: Partial<Transaction>;
}): Omit<Transaction, 'id' | 'createdAt'>[] {
  const eq = splitEqually(o.total, o.people);
  const share = (p: string) => o.shares?.[p] ?? (p === 'me' ? eq.mine : eq.each);
  const splitId = o.splitId ?? uid();
  const expense = { ...o.extra, type: 'expense' as const, amount: share('me'), date: o.date, accountId: o.accountId, categoryId: o.categoryId, merchant: o.what, note: o.extra?.note ?? `Shared with ${o.people.join(', ')}`, splitId, splitTotal: o.total };
  if (o.payer === 'me') {
    return [expense, ...o.people.map((p) => ({ type: 'transfer' as const, amount: share(p), date: o.date, accountId: o.accountId, toAccountId: PEOPLE_ACCOUNT_ID, person: p, note: `Share of ${o.what}`, splitId, eventId: o.extra?.eventId }))];
  }
  return [expense, { type: 'transfer', amount: share('me'), date: o.date, accountId: PEOPLE_ACCOUNT_ID, toAccountId: o.accountId, person: o.payer, note: `${o.payer} paid ${o.what}`, splitId }];
}

export interface SplitBill {
  id: string;
  expense?: Transaction;
  /** The person's share entries (lent, or borrowed when someone else paid). */
  shares: Transaction[];
  total: number;
  mine: number;
  payer: 'me' | string;
  /** I paid: what each person owes me. Someone else paid: what I owe them. */
  parts: { person: string; amount: number; paidBack: number; settled: boolean }[];
  settled: boolean;
}

/** All split bills, by splitId. A part counts as settled when repaid from the bill, or the person's overall balance is clear. */
export function splitBills(txns: Transaction[]): Map<string, SplitBill> {
  const map = new Map<string, SplitBill>();
  const get = (id: string) => map.get(id) ?? map.set(id, { id, shares: [], total: 0, mine: 0, payer: 'me', parts: [], settled: false }).get(id)!;
  const repaid = new Map<string, number>();
  for (const t of txns) {
    if (t.splitId) {
      const b = get(t.splitId);
      if (t.type === 'expense') b.expense = t;
      else b.shares.push(t);
    }
    if (t.settlesSplit && t.person) {
      const k = `${t.settlesSplit}|${normalize(t.person)}`;
      repaid.set(k, (repaid.get(k) ?? 0) + t.amount);
    }
  }
  const bal = new Map(personBalances(txns).map((p) => [normalize(p.person), p.balance]));
  for (const b of map.values()) {
    const other = b.shares.find((t) => t.accountId === PEOPLE_ACCOUNT_ID);
    b.payer = other?.person ?? 'me';
    b.mine = b.expense?.amount ?? 0;
    const owedToMe = b.payer === 'me';
    b.total = b.expense?.splitTotal ?? b.mine + (owedToMe ? b.shares.reduce((s, t) => s + t.amount, 0) : 0);
    b.parts = b.shares.map((t) => {
      const k = normalize(t.person ?? '');
      const paidBack = repaid.get(`${b.id}|${k}`) ?? 0;
      const clear = owedToMe ? (bal.get(k) ?? 0) <= 0 : (bal.get(k) ?? 0) >= 0;
      return { person: t.person ?? '', amount: t.amount, paidBack, settled: paidBack >= t.amount - 0.005 || clear };
    });
    b.settled = b.parts.every((p) => p.settled);
  }
  return map;
}
