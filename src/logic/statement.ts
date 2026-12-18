import { ledgerAccountId } from './balances';
import type { Account, Transaction } from './types';

export interface StatementLine {
  t: Transaction;
  /** What this entry did to the account: + in, − out. */
  delta: number;
  /** Balance right after it. */
  after: number;
}

/** One account's entries (with its linked debit cards), newest first, with the balance after each. */
export function accountStatement(accounts: Account[], txns: Transaction[], id: string): StatementLine[] {
  const acc = accounts.find((a) => a.id === id);
  if (!acc) return [];
  const mine = (x?: string) => !!x && ledgerAccountId(accounts, x) === id;
  const delta = (t: Transaction) =>
    t.type === 'transfer' ? (mine(t.accountId) ? -t.amount : 0) + (mine(t.toAccountId) ? t.toAmount ?? t.amount : 0) : mine(t.accountId) ? (t.type === 'income' ? t.amount : -t.amount) : 0;
  const lines = txns
    .filter((t) => mine(t.accountId) || mine(t.toAccountId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let bal = acc.openingBalance;
  return lines.map((t) => ({ t, delta: delta(t), after: (bal += delta(t)) })).reverse();
}

/** Opening and closing balance, money in and out between two dates (YYYY-MM-DD, both included). */
export function rangeSummary(lines: StatementLine[], opening: number, from: string, to: string) {
  const inRange = lines.filter((l) => l.t.date >= from && l.t.date <= to);
  const before = lines.find((l) => l.t.date < from);
  const open = before ? before.after : opening;
  const moneyIn = inRange.reduce((s, l) => s + Math.max(0, l.delta), 0);
  const moneyOut = inRange.reduce((s, l) => s + Math.min(0, l.delta), 0);
  return { lines: inRange, open, close: open + moneyIn + moneyOut, moneyIn, moneyOut };
}

/** The same for one month (`ym` = YYYY-MM). */
export const monthSummary = (lines: StatementLine[], opening: number, ym: string) => rangeSummary(lines, opening, `${ym}-01`, `${ym}-31`);
