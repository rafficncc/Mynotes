import { addMonths, diffDays, parseDate, toISODate } from './dates';
import type { Account, InvestKind, Transaction } from './types';

/** Indian financial year (Apr–Mar) that `on` falls in: [start, end]. */
export function finYear(on: Date): [Date, Date] {
  const y = on.getMonth() >= 3 ? on.getFullYear() : on.getFullYear() - 1;
  return [new Date(y, 3, 1), new Date(y + 1, 2, 31)];
}

/** Money put into an account this financial year (transfers and SIP debits recorded into it). */
export function putInThisYear(accountId: string, txns: Transaction[], on: Date): number {
  const from = toISODate(finYear(on)[0]);
  return txns.filter((t) => t.type === 'transfer' && t.toAccountId === accountId && t.date >= from && t.date <= toISODate(on)).reduce((s, t) => s + (t.toAmount ?? t.amount), 0);
}

/** Future value: `now` growing yearly at `rate`% for `years`, plus `yearly` added each year. */
export function growTo(now: number, yearly: number, rate: number, years: number): number {
  if (years <= 0) return Math.round(now);
  const r = rate / 100;
  const f = Math.pow(1 + r, years);
  return Math.round(now * f + (r ? (yearly * (f - 1)) / r : yearly * years));
}

/** Government scheme rules: default rate, term in years, yearly limit / minimum, label. */
export const SCHEMES: Record<string, { label: string; rate: number; years: number; max?: number; min?: number; payEvery?: number; depositYears?: number }> = {
  ssy: { label: 'Sukanya Samriddhi', rate: 8.2, years: 21, depositYears: 15, max: 150000, min: 250 },
  nsc: { label: 'NSC', rate: 7.7, years: 5 },
  kvp: { label: 'KVP', rate: 7.5, years: 115 / 12 },
  scss: { label: 'SCSS', rate: 8.2, years: 5, payEvery: 3 },
  mis: { label: 'Post office MIS', rate: 7.4, years: 5, payEvery: 1 },
  rd: { label: 'Post office RD', rate: 6.7, years: 5 },
};
export const PPF = { rate: 7.1, max: 150000, min: 500 };

/** PPF matures 15 full financial years after the year it was opened. */
export function ppfMaturity(openedOn: string): Date {
  const [, end] = finYear(parseDate(openedOn));
  return new Date(end.getFullYear() + 15, 3, 1);
}

/** Maturity date for PPF and the government schemes (undefined when it can't be worked out). */
export function maturityOf(a: Pick<Account, 'investKind' | 'sub' | 'openedOn'>): Date | undefined {
  if (!a.openedOn) return undefined;
  if (a.investKind === 'ppf') return ppfMaturity(a.openedOn);
  const s = a.investKind === 'govt_scheme' && a.sub ? SCHEMES[a.sub] : undefined;
  return s ? addMonths(parseDate(a.openedOn), Math.round(s.years * 12)) : undefined;
}

/** UAE end-of-service gratuity: 21 days' basic pay a year for the first 5 years, 30 days after; at most 2 years' pay. */
export function gratuity(basicMonthly: number, joinedOn: string, on: Date): number {
  const years = Math.max(0, diffDays(on, parseDate(joinedOn)) / 365);
  if (years < 1) return 0;
  const day = basicMonthly / 30;
  const amount = day * (21 * Math.min(5, years) + 30 * Math.max(0, years - 5));
  return Math.round(Math.min(amount, basicMonthly * 24));
}

/** Chit fund progress from what has been paid in. */
export function chitStatus(a: Pick<Account, 'chitMonths' | 'openedOn' | 'chitPayout'>, monthly: number, paid: number) {
  const months = a.chitMonths ?? 0;
  const done = monthly > 0 ? Math.min(months, Math.round(paid / monthly)) : 0;
  return {
    done,
    months,
    left: Math.max(0, (months - done) * monthly),
    ends: a.openedOn && months ? addMonths(parseDate(a.openedOn), months - 1) : undefined,
  };
}

/** Gain and return % when the amount put in is known. */
export function gainOf(value: number, invested?: number) {
  if (!invested) return undefined;
  return { gain: Math.round(value - invested), pct: Math.round(((value - invested) / invested) * 1000) / 10 };
}

/** Kinds whose value you look up and type in (no automatic growth). */
export const UPDATE_KINDS: InvestKind[] = ['stocks', 'foreign_stocks', 'crypto', 'epf', 'nps', 'mutual_fund'];

export interface InvestReminder {
  id: string;
  accountId: string;
  title: string;
  date: Date;
  remindDaysBefore: number;
  amount?: number;
}

/**
 * Reminders that come from investments (Actions tab and phone notifications, each in its own currency):
 * update the value, RSU vesting, interest payouts, and the yearly minimum for PPF / Sukanya Samriddhi.
 * Maturity reminders come from `maturityDate` (trackers.ts).
 */
export function investReminders(accounts: Account[], txns: Transaction[], on: Date): InvestReminder[] {
  const out: InvestReminder[] = [];
  for (const a of accounts) {
    if (a.archived || a.type !== 'investment') continue;
    if (a.updateEvery && a.valueOn) {
      const due = addMonths(parseDate(a.valueOn), a.updateEvery);
      out.push({ id: `inv-${a.id}-value-${toISODate(due)}`, accountId: a.id, title: `Update the value of ${a.name}`, date: due, remindDaysBefore: 0 });
    }
    for (const v of a.vests ?? []) {
      if (diffDays(parseDate(v.date), on) >= -7) out.push({ id: `inv-${a.id}-vest-${v.date}`, accountId: a.id, title: `${a.name}: shares vest${v.note ? ` (${v.note})` : ''}`, date: parseDate(v.date), remindDaysBefore: 3 });
    }
    const every = a.payoutEvery ?? (a.investKind === 'govt_scheme' && a.sub ? SCHEMES[a.sub]?.payEvery : undefined);
    if (every && a.openedOn) {
      const start = parseDate(a.openedOn);
      let n = 1;
      while (diffDays(addMonths(start, n * every, start.getDate()), on) < 0 && n < 1200) n++;
      const next = addMonths(start, n * every, start.getDate());
      if (!a.maturityDate || toISODate(next) <= a.maturityDate) out.push({ id: `inv-${a.id}-payout-${toISODate(next)}`, accountId: a.id, title: `Interest from ${a.name}`, date: next, remindDaysBefore: 1 });
    }
    // PPF / Sukanya Samriddhi: the yearly minimum keeps the account active
    const min = a.investKind === 'ppf' ? PPF.min : a.investKind === 'govt_scheme' && a.sub === 'ssy' ? SCHEMES.ssy.min : undefined;
    if (min && putInThisYear(a.id, txns, on) < min) {
      const end = finYear(on)[1];
      out.push({ id: `inv-${a.id}-min-${toISODate(end)}`, accountId: a.id, title: `Yearly minimum for ${a.name} – before 31 Mar`, date: end, remindDaysBefore: 30, amount: min });
    }
  }
  return out;
}

