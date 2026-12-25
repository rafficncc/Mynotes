import { addMonths, diffDays, parseDate, toISODate } from './dates';
import type { EmiPlan } from './types';

/** Standard reducing-balance EMI: P·r·(1+r)^n / ((1+r)^n − 1). With 0% interest it is P/n. */
export function emiAmount(principal: number, annualRatePct: number, months: number): number {
  if (months <= 0) return principal;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return Math.round((principal / months) * 100) / 100;
  const f = Math.pow(1 + r, months);
  return Math.round(((principal * r * f) / (f - 1)) * 100) / 100;
}

export function instalmentDate(plan: EmiPlan, index: number): Date {
  const start = parseDate(plan.startDate);
  return addMonths(start, index * (plan.every ?? 1), start.getDate());
}

/** How often an instalment is paid: months between payments → label */
export const EVERY_LABEL: Record<number, string> = { 1: 'Monthly', 2: 'Every 2 months', 3: 'Quarterly', 6: 'Every 6 months', 12: 'Yearly' };
export const everyText = (every = 1) => (every === 1 ? 'a month' : every === 12 ? 'every year' : `every ${every} months`);

export function instalmentDates(plan: EmiPlan): Date[] {
  return Array.from({ length: plan.totalMonths }, (_, i) => instalmentDate(plan, i));
}

export interface EmiStatus {
  done: number;
  remaining: number;
  remainingAmount: number;
  totalInterest: number;
  next: Date | null;
  endDate: Date;
  finished: boolean;
}

/** Days before a due date in which a recorded payment counts as paying that instalment early. */
export const EARLY_PAY_DAYS = 20;

/**
 * Paid count follows the last payment marked (see nextEmiDate); with none on file, instalments
 * dated before `on` are treated as paid/billed.
 */
export function emiStatus(plan: EmiPlan, on: Date): EmiStatus {
  const dates = instalmentDates(plan);
  // Same rule as Actions: an instalment counts as paid only once it is marked paid (or, with no payments on file, once its date has gone)
  const nextDue = nextEmiDate(plan, on);
  const done = nextDue ? dates.findIndex((d) => diffDays(d, nextDue) === 0) : dates.length;
  const remaining = plan.totalMonths - done;
  return {
    done,
    remaining,
    remainingAmount: remaining * plan.monthlyAmount,
    totalInterest: Math.max(0, plan.monthlyAmount * plan.totalMonths - plan.principal),
    next: dates[done] ?? null,
    endDate: dates[dates.length - 1] ?? parseDate(plan.startDate),
    finished: remaining <= 0,
  };
}

/** Card EMIs paid through the card bill: converted purchases, and running ones added with a start on the bill. */
export const onCardBill = (p: EmiPlan) => p.kind === 'card_emi' && !!p.accountId && !!(p.transactionId || p.billedFrom);

/** Instalments that go on the card bill (a running EMI only from when it was added). */
export const billedInstalments = (p: EmiPlan) => instalmentDates(p).filter((d) => !p.billedFrom || toISODate(d) >= p.billedFrom);

/** Card EMI instalments charged on or before `until` – these appear on card statements. */
export function cardEmiCharges(plans: EmiPlan[], cardId: string, until: Date): { date: Date; amount: number }[] {
  const out: { date: Date; amount: number }[] = [];
  for (const p of plans) {
    if (!onCardBill(p) || p.accountId !== cardId) continue;
    for (const d of billedInstalments(p)) if (diffDays(d, until) <= 0) out.push({ date: d, amount: p.monthlyAmount });
  }
  return out;
}

export const EMI_KIND_LABEL: Record<EmiPlan['kind'], string> = {
  card_emi: 'Credit card EMI',
  loan_emi: 'Loan EMI',
  other: 'Other instalment',
};

export { toISODate };

/** Loan amount still owed (principal only) when `monthsLeft` EMIs of `monthly` remain at `annualRatePct`. */
export function loanOutstanding(monthly: number, annualRatePct: number, monthsLeft: number): number {
  if (monthsLeft <= 0) return 0;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return Math.round(monthly * monthsLeft);
  return Math.round((monthly * (1 - Math.pow(1 + r, -monthsLeft))) / r);
}

/** The linked loan-EMI of a loan account, if any. */
export const loanEmiOf = (emis: EmiPlan[], loanId?: string) => (loanId ? emis.find((e) => e.kind === 'loan_emi' && e.accountId === loanId) : undefined);

/** Next unpaid instalment: payments cover the nearest instalment, otherwise everything before `from` is assumed paid. */
export function nextEmiDate(plan: EmiPlan, from: Date): Date | null {
  const dates = instalmentDates(plan);
  if (plan.lastPaid) {
    // A payment covers the next instalment if it is due within 20 days (paid early), else the latest one before it.
    const paid = parseDate(plan.lastPaid);
    const upcoming = dates.find((d) => diffDays(d, paid) >= 0);
    const covered = upcoming && diffDays(upcoming, paid) <= EARLY_PAY_DAYS ? upcoming : [...dates].reverse().find((d) => diffDays(d, paid) < 0);
    if (!covered) return dates[0] ?? null;
    return dates.find((d) => diffDays(d, covered) > 0) ?? null;
  }
  return dates.find((d) => diffDays(d, from) >= 0) ?? null;
}

/** EMIs of `monthly` needed to clear `owed` at `annualRatePct`; Infinity when the EMI doesn't cover the interest. */
export function monthsToClear(owed: number, monthly: number, annualRatePct: number): number {
  if (owed <= 0) return 0;
  const r = annualRatePct / 12 / 100;
  if (r === 0) return Math.ceil(owed / monthly);
  if (owed * r >= monthly) return Infinity;
  return Math.ceil(-Math.log(1 - (owed * r) / monthly) / Math.log(1 + r) - 1e-9);
}

/** A loan entered from its agreement: EMIs dated before `on` count as paid; what's owed and left follows. */
export function loanFromStart(monthly: number, annualRatePct: number, months: number, firstEmi: string, on: Date) {
  const dates = instalmentDates({ startDate: firstEmi, totalMonths: months } as EmiPlan);
  const done = dates.filter((d) => diffDays(d, on) < 0).length;
  const left = months - done;
  const owed = loanOutstanding(monthly, annualRatePct, left);
  return {
    done,
    left,
    owed,
    interestLeft: Math.max(0, Math.round(monthly * left - owed)),
    next: dates[done] ?? null,
    end: dates[months - 1] ?? null,
    lastPaid: done ? toISODate(dates[done - 1]) : undefined,
  };
}
