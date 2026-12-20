import { expenses, inMonth, incomes, spendByCategory, spendByMerchant, spreadTxns, sum } from './analytics';
import { computeBalances, computeNetWorth } from './balances';
import { moneyOnHold } from './hold';
import { addDays, currentCycleKey, shiftMonthKey, toISODate } from './dates';
import { normalize } from './text';
import type { AppData, Category, Transaction } from './types';

/* ------------------------------ Can I afford it? ------------------------------ */

export interface Affordability {
  verdict: 'yes' | 'wait' | 'no';
  /** Cash, bank and wallet money now (the emergency fund is never counted). */
  liquid: number;
  /** Bills, EMIs and card dues still to pay this cycle. */
  upcoming: number;
  /** One month of usual spending kept in hand. */
  cushion: number;
  /** What is really free to spend today. */
  free: number;
  /** Usual money left each month (income − spending), 0 if none. */
  surplus: number;
  /** Months of saving needed when it isn't affordable today. */
  months: number | null;
  /** Goals with a deadline that this purchase would push back. */
  goalsDelayed: string[];
}

/**
 * Can the family buy something of `price` today without touching the emergency fund?
 * Free money = cash/bank/wallet − dues still to pay this cycle − one month of usual spending.
 * If that isn't enough: how many months of the usual monthly surplus it takes.
 */
export function affordability(data: AppData, price: number, on: Date = new Date()): Affordability {
  const sd = data.settings.cycleStartDay ?? 1;
  const key = currentCycleKey(on, sd);
  const spread = spreadTxns(data.transactions); // fees, rent etc. count a part each month
  const months = [1, 2, 3].map((i) => inMonth(spread, shiftMonthKey(key, -i), sd));
  const spend = months.reduce((s, m) => s + sum(expenses(m)), 0) / 3;
  const income = months.reduce((s, m) => s + sum(incomes(m)), 0) / 3;
  const liquid = computeNetWorth(data.accounts, computeBalances(data.accounts, data.transactions)).liquid;
  // Same "on hold" figure as Home: bills, EMIs, card bills, SIPs and goal savings still to come.
  const upcoming = moneyOnHold(data, on).onHold;
  const cushion = Math.round(spend);
  const free = Math.round(liquid - upcoming - cushion);
  const surplus = Math.max(0, Math.round(income - spend));
  const need = price - Math.max(0, free);
  const monthsNeeded = need <= 0 ? 0 : surplus > 0 ? Math.ceil(need / surplus) : null;
  const verdict = need <= 0 ? 'yes' : monthsNeeded !== null && monthsNeeded <= 24 ? 'wait' : 'no';
  const goalsDelayed = verdict === 'yes' ? [] : data.goals.filter((g) => g.deadline && g.saved < g.target).map((g) => g.name);
  return { verdict, liquid: Math.round(liquid), upcoming: Math.round(upcoming), cushion, free, surplus, months: monthsNeeded, goalsDelayed };
}

/* ------------------------------ Price rise watcher ------------------------------ */

export interface PriceRise {
  merchant: string;
  before: number;
  now: number;
  pct: number;
  date: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Regular payments that just got dearer: a shop or bill paid a steady amount at least 3 times before
 * (each within 15% of its usual), whose latest payment in the last 60 days is 10%+ higher.
 */
export function priceRises(txns: Transaction[], on: Date = new Date()): PriceRise[] {
  const since = toISODate(addDays(on, -60));
  const by = new Map<string, Transaction[]>();
  for (const t of expenses(txns)) {
    if (!t.merchant) continue;
    const k = normalize(t.merchant);
    by.set(k, [...(by.get(k) ?? []), t]);
  }
  const out: PriceRise[] = [];
  for (const list of by.values()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const last = sorted[sorted.length - 1];
    const earlier = sorted.slice(0, -1).map((t) => t.amount);
    if (earlier.length < 3 || last.date < since) continue;
    const usual = median(earlier);
    if (earlier.some((a) => Math.abs(a - usual) > usual * 0.15)) continue; // not a steady payment (e.g. groceries)
    if (last.amount >= usual * 1.1 && last.amount - usual >= 5) {
      out.push({ merchant: last.merchant!.trim(), before: Math.round(usual), now: last.amount, pct: Math.round(((last.amount - usual) / usual) * 100), date: last.date });
    }
  }
  return out.sort((a, b) => b.pct - a.pct);
}

/* ------------------------------ Where did it go? (weekly story) ------------------------------ */

export interface WeekStory {
  from: string;
  to: string;
  spent: number;
  previous: number;
  /** % change vs the week before; null when there's nothing to compare */
  change: number | null;
  count: number;
  biggestDay?: { date: string; amount: number };
  noSpendDays: number;
  topCategory?: { label: string; value: number; share: number };
  /** Category with the largest drop (good news) or rise */
  mover?: { label: string; diff: number };
  topShop?: { merchant: string; total: number; count: number };
}

/** The last 7 days (ending `on`) compared with the 7 days before. */
export function weekStory(txns: Transaction[], categories: Category[], on: Date = new Date()): WeekStory {
  const to = toISODate(on);
  const from = toISODate(addDays(on, -6));
  const prevFrom = toISODate(addDays(on, -13));
  const prevTo = toISODate(addDays(on, -7));
  const week = expenses(txns).filter((t) => t.date >= from && t.date <= to);
  const prev = expenses(txns).filter((t) => t.date >= prevFrom && t.date <= prevTo);
  const spent = sum(week);
  const previous = sum(prev);
  const days = new Map<string, number>();
  for (const t of week) days.set(t.date, (days.get(t.date) ?? 0) + t.amount);
  const biggest = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  const cats = spendByCategory(week, categories);
  const before = new Map(spendByCategory(prev, categories).map((c) => [c.key, c.value]));
  const moves = [...new Set([...cats.map((c) => c.key), ...before.keys()])].map((k) => ({
    label: cats.find((c) => c.key === k)?.label ?? categories.find((c) => c.id === k)?.name ?? 'Other',
    diff: (cats.find((c) => c.key === k)?.value ?? 0) - (before.get(k) ?? 0),
  }));
  const mover = moves.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0];
  return {
    from,
    to,
    spent,
    previous,
    change: previous ? Math.round(((spent - previous) / previous) * 100) : null,
    count: week.length,
    biggestDay: biggest ? { date: biggest[0], amount: biggest[1] } : undefined,
    noSpendDays: 7 - days.size,
    topCategory: cats[0] ? { label: cats[0].label, value: cats[0].value, share: spent ? Math.round((cats[0].value / spent) * 100) : 0 } : undefined,
    mover: mover && mover.diff !== 0 ? mover : undefined,
    topShop: spendByMerchant(week, 1)[0],
  };
}
