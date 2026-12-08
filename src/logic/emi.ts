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
  return addMonths(start, index, start.getDate());
}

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
 * Instalments with a date on or before `on` are treated as paid/billed. A payment recorded up to
 * EARLY_PAY_DAYS before the next due date ("Pay instalment") also counts that next one as paid.
 */
export function emiStatus(plan: EmiPlan, on: Date): EmiStatus {
  const dates = instalmentDates(plan);
  let done = dates.filter((d) => diffDays(d, on) <= 0).length;
  const upcoming = dates[done];
  if (upcoming && plan.lastPaid) {
    const paid = parseDate(plan.lastPaid);
    const before = diffDays(upcoming, paid);
    if (before >= 0 && before <= EARLY_PAY_DAYS && diffDays(paid, on) <= 0) done++;
  }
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
    const covered = upcoming && diffDays(upcoming, paid) <= 20 ? upcoming : [...dates].reverse().find((d) => diffDays(d, paid) < 0);
    if (!covered) return dates[0] ?? null;
    return dates.find((d) => diffDays(d, covered) > 0) ?? null;
  }
  return dates.find((d) => diffDays(d, from) >= 0) ?? null;
}
