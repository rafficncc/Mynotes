import { cycleKeyOf, cycleProgress, parseDate, shiftMonthKey, toISODate } from './dates';
import type { Account, AccountType, Category, Transaction } from './types';

export const expenses = (txns: Transaction[]) => txns.filter((t) => t.type === 'expense');
export const incomes = (txns: Transaction[]) => txns.filter((t) => t.type === 'income');
/** Spending checked against budgets: money used from a savings goal was planned, so it isn't overspending. */
export const budgetSpends = (txns: Transaction[]) => txns.filter((t) => t.type === 'expense' && !t.goalId);
/** Money sent to clear a credit card or a loan (principal; loan interest is an expense). Not spending: card purchases already count when made. */
export const paidOff = (txns: Transaction[], accounts: Account[]) => {
  const debt = new Set(accounts.filter((a) => a.type === 'credit_card' || a.type === 'loan').map((a) => a.id));
  return txns.filter((t) => t.type === 'transfer' && !!t.toAccountId && debt.has(t.toAccountId) && !debt.has(t.accountId));
};

/** Transactions in a spending cycle (a calendar month when startDay is 1). */
export function inMonth(txns: Transaction[], key: string, startDay = 1): Transaction[] {
  return txns.filter((t) => cycleKeyOf(t.date, startDay) === key);
}

export function sum(txns: Transaction[]): number {
  return txns.reduce((s, t) => s + t.amount, 0);
}

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function spendByCategory(txns: Transaction[], categories: Category[]): Slice[] {
  const map = new Map<string, number>();
  for (const t of expenses(txns)) {
    const k = t.categoryId ?? 'other';
    map.set(k, (map.get(k) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .map(([key, value]) => {
      const c = categories.find((x) => x.id === key);
      return { key, value, label: c?.name ?? 'Other', color: c?.color ?? '#9E9E9E' };
    })
    .sort((a, b) => b.value - a.value);
}

const TYPE_COLOR: Record<AccountType, string> = {
  deposit: '#3949AB',
  investment: '#2E7D32',
  loan: '#6D4C41',
  property: '#8D6E63',
  gold: '#C9A227',
  people: '#5C6BC0',
  cash: '#43A047',
  bank: '#1E88E5',
  debit_card: '#00ACC1',
  credit_card: '#E53935',
  wallet: '#8E24AA',
  other: '#757575',
};

const TYPE_LABEL: Record<AccountType, string> = {
  deposit: 'Deposit',
  investment: 'Investment',
  loan: 'Loan account',
  property: 'Property',
  gold: 'Gold',
  people: 'Lent / borrowed',
  cash: 'Cash',
  bank: 'Bank / Net banking',
  debit_card: 'Debit card',
  credit_card: 'Credit card',
  wallet: 'UPI / Wallet',
  other: 'Other',
};

export function spendByPaymentMode(txns: Transaction[], accounts: Account[]): Slice[] {
  const map = new Map<AccountType, number>();
  for (const t of expenses(txns)) {
    const type = accounts.find((a) => a.id === t.accountId)?.type ?? 'other';
    map.set(type, (map.get(type) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .map(([key, value]) => ({ key, value, label: TYPE_LABEL[key], color: TYPE_COLOR[key] }))
    .sort((a, b) => b.value - a.value);
}

export function spendByMerchant(txns: Transaction[], limit = 8): { merchant: string; total: number; count: number }[] {
  const map = new Map<string, { merchant: string; total: number; count: number }>();
  for (const t of expenses(txns)) {
    if (!t.merchant) continue;
    const k = t.merchant.trim().toLowerCase();
    const cur = map.get(k) ?? { merchant: t.merchant.trim(), total: 0, count: 0 };
    cur.total += t.amount;
    cur.count += 1;
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}

export function spendByMember(
  txns: Transaction[],
  members: { id: string; name: string }[],
): { id: string; name: string; total: number }[] {
  const map = new Map<string, number>();
  for (const t of expenses(txns)) {
    const k = t.memberId ?? '_family';
    map.set(k, (map.get(k) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .map(([id, total]) => ({ id, total, name: members.find((m) => m.id === id)?.name ?? 'Whole family' }))
    .sort((a, b) => b.total - a.total);
}

export interface MonthTotals {
  key: string;
  income: number;
  expense: number;
}

export function monthlyTotals(txns: Transaction[], endKey: string, months = 6, startDay = 1): MonthTotals[] {
  const out: MonthTotals[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const key = shiftMonthKey(endKey, -i);
    const m = inMonth(txns, key, startDay);
    out.push({ key, income: sum(incomes(m)), expense: sum(expenses(m)) });
  }
  return out;
}

export function weekdayVsWeekend(txns: Transaction[]): { weekdayAvg: number; weekendAvg: number } {
  const daily = new Map<string, number>();
  for (const t of expenses(txns)) daily.set(t.date, (daily.get(t.date) ?? 0) + t.amount);
  let wd = 0, wdn = 0, we = 0, wen = 0;
  for (const [d, amt] of daily) {
    const day = parseDate(d).getDay();
    if (day === 0 || day === 6) { we += amt; wen++; } else { wd += amt; wdn++; }
  }
  return { weekdayAvg: wdn ? wd / wdn : 0, weekendAvg: wen ? we / wen : 0 };
}

/** Projects full-cycle spend from the spend so far in the cycle. */
export function projectMonthSpend(spentSoFar: number, on: Date, startDay = 1): number {
  const { elapsed, length } = cycleProgress(on, startDay);
  return elapsed > 0 ? (spentSoFar / elapsed) * length : spentSoFar;
}

/** Categories usually paid once a month – they should not be extrapolated by day. */
export const FIXED_CATEGORY_IDS = ['rent', 'emi', 'education', 'insurance', 'utilities', 'telecom', 'govt', 'subscriptions'];

/** Month-end projection that counts fixed bills once and extrapolates only day-to-day spending. */
export function projectMonth(monthTxns: Transaction[], categories: Category[], on: Date, startDay = 1): number {
  let fixed = 0;
  let variable = 0;
  for (const t of expenses(monthTxns)) {
    const kind = categories.find((c) => c.id === t.categoryId)?.kind;
    if (kind === 'saving' || FIXED_CATEGORY_IDS.includes(t.categoryId ?? '')) fixed += t.amount;
    else variable += t.amount;
  }
  return fixed + projectMonthSpend(variable, on, startDay);
}

/** Splits spend into needs / wants / savings for the 50-30-20 rule. */
export function needsWantsSavings(txns: Transaction[], categories: Category[]) {
  let needs = 0, wants = 0, savings = 0;
  for (const t of expenses(txns)) {
    const kind = categories.find((c) => c.id === t.categoryId)?.kind ?? 'want';
    if (kind === 'need') needs += t.amount;
    else if (kind === 'saving') savings += t.amount;
    else wants += t.amount;
  }
  return { needs, wants, savings };
}

/** Running total of spending for each day of a cycle (index 0 = first day), up to `days` days. */
export function cumulativeDaily(txns: Transaction[], start: Date, days: number): number[] {
  const byDay = new Array(days).fill(0);
  const s = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  for (const t of expenses(txns)) {
    const [y, m, d] = t.date.split('-').map(Number);
    const i = Math.round((Date.UTC(y, m - 1, d) - s) / 86400000);
    if (i >= 0 && i < days) byDay[i] += t.amount;
  }
  for (let i = 1; i < days; i++) byDay[i] += byDay[i - 1];
  return byDay.map((v) => Math.round(v));
}

/** Categories whose spending changed most from `prev` to `cur` (biggest moves first). */
export function categoryChanges(cur: Transaction[], prev: Transaction[], categories: Category[], limit = 5): { key: string; label: string; color: string; now: number; before: number; diff: number }[] {
  const a = new Map(spendByCategory(cur, categories).map((s) => [s.key, s]));
  const b = new Map(spendByCategory(prev, categories).map((s) => [s.key, s]));
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((k) => {
      const s = a.get(k) ?? b.get(k)!;
      const now = a.get(k)?.value ?? 0;
      const before = b.get(k)?.value ?? 0;
      return { key: k, label: s.label, color: s.color, now, before, diff: Math.round(now - before) };
    })
    .filter((x) => x.diff !== 0)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff))
    .slice(0, limit);
}

/** Total spending for each weekday, Monday first. */
export function spendByWeekday(txns: Transaction[]): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const t of expenses(txns)) {
    const [y, m, d] = t.date.split('-').map(Number);
    out[(new Date(y, m - 1, d).getDay() + 6) % 7] += t.amount;
  }
  return out.map((v) => Math.round(v));
}

/** Share of income kept each month, in % (0 when there was no income). */
export const savingsRates = (months: MonthTotals[]) => months.map((m) => (m.income > 0 ? Math.round(((m.income - m.expense) / m.income) * 100) : 0));

/** Keeps each colour as-is unless an earlier one already used it; repeats get the first unused spare. */
export function distinctColors(cols: string[], spare: string[]): string[] {
  const used = new Set<string>();
  return cols.map((c) => {
    const pick = used.has(c.toLowerCase()) ? (spare.find((s) => !used.has(s.toLowerCase()) && !cols.some((x) => x.toLowerCase() === s.toLowerCase())) ?? c) : c;
    used.add(pick.toLowerCase());
    return pick;
  });
}

/** Expenses with `spreadMonths` become equal monthly parts on the same day of each month (for Insights, budgets, reports); everything else is unchanged. */
export function spreadTxns<T extends Transaction>(txns: T[]): T[] {
  return txns.flatMap((t) => {
    const n = t.type === 'expense' && t.spreadMonths && t.spreadMonths > 1 ? Math.min(Math.round(t.spreadMonths), 24) : 1;
    if (n === 1) return [t];
    const cents = Math.round(t.amount * 100);
    const part = Math.floor(cents / n);
    const [y, m, d] = t.date.split('-').map(Number);
    return Array.from({ length: n }, (_, i) => {
      const last = new Date(y, m + i, 0).getDate();
      const date = toISODate(new Date(y, m - 1 + i, Math.min(d, last)));
      // The first part takes the leftover cents so the parts add up exactly.
      return { ...t, id: i ? `${t.id}~${i}` : t.id, date, amount: (part + (i ? 0 : cents - part * n)) / 100 };
    });
  });
}
