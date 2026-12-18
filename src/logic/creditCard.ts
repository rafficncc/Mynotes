import { addDays, clampedDate, diffDays, parseDate, toISODate } from './dates';
import { billedInstalments, cardEmiCharges, instalmentDates, onCardBill } from './emi';
import type { Account, EmiPlan, Transaction } from './types';

/**
 * Credit card billing maths.
 *
 * A purchase made on or before the billing (statement) day lands on that month's statement;
 * a purchase made after it lands on next month's statement. The payment due date is the first
 * occurrence of the due day after the statement date. The number of days between the purchase
 * and the due date is the interest-free period you get for that purchase.
 */

export function statementDateFor(purchase: Date, billingDay: number): Date {
  const thisMonth = clampedDate(purchase.getFullYear(), purchase.getMonth(), billingDay);
  if (diffDays(purchase, thisMonth) <= 0) return thisMonth;
  return clampedDate(purchase.getFullYear(), purchase.getMonth() + 1, billingDay);
}

export function dueDateFor(statement: Date, dueDay: number): Date {
  const sameMonth = clampedDate(statement.getFullYear(), statement.getMonth(), dueDay);
  if (diffDays(sameMonth, statement) > 0) return sameMonth;
  return clampedDate(statement.getFullYear(), statement.getMonth() + 1, dueDay);
}

export function interestFreeDays(purchase: Date, billingDay: number, dueDay: number): number {
  return diffDays(dueDateFor(statementDateFor(purchase, billingDay), dueDay), purchase);
}

/** Most recent statement date strictly before or on `on`. */
export function lastStatementDate(on: Date, billingDay: number): Date {
  const thisMonth = clampedDate(on.getFullYear(), on.getMonth(), billingDay);
  if (diffDays(on, thisMonth) >= 0) return thisMonth;
  return clampedDate(on.getFullYear(), on.getMonth() - 1, billingDay);
}

export function isCreditCardConfigured(a: Account): boolean {
  return a.type === 'credit_card' && !!a.billingDay && !!a.dueDay;
}

export interface CardCycleInfo {
  account: Account;
  lastStatement: Date;
  nextStatement: Date;
  dueDate: Date;
  daysToDue: number;
  /** Amount billed on the last statement still unpaid. */
  amountDue: number;
  /** Paid towards the last statement before its due date (part payments in advance). */
  paidSince: number;
  /** Spends after the last statement – go on the next bill. */
  unbilled: number;
  outstanding: number;
  available: number | null;
  utilization: number | null;
  /** Interest-free days if you swipe this card today. */
  freeDaysToday: number;
  /** Running card EMI instalments not billed yet (they block the limit). */
  emiToBill: number;
  /** EMI instalments on the last statement, e.g. "EMI 1 of 3", when there are any. */
  emiInBill: { amount: number; label: string } | null;
  /** New card added with "No statement yet" and its first statement hasn't come. */
  noBillYet: boolean;
}

/** Limit the bank keeps blocked for running EMI instalments not billed yet; a converted purchase is already in the balance. */
export function emiBlocked(card: Account, emis: EmiPlan[], on: Date) {
  const today = toISODate(on);
  return emis
    .filter((p) => onCardBill(p) && p.accountId === card.id && !p.transactionId)
    .reduce((s, p) => s + instalmentDates(p).filter((d) => toISODate(d) > today).length * p.monthlyAmount, 0);
}

function cardMovements(card: Account, txns: Transaction[], emis: EmiPlan[], on: Date) {
  // Purchases converted to EMI are billed as monthly instalments instead of in full.
  const charges: { date: Date; amount: number }[] = cardEmiCharges(emis, card.id, on);
  const payments: { date: Date; amount: number }[] = [];
  for (const t of txns) {
    if (t.type === 'expense' && t.accountId === card.id && !t.emiPlanId) charges.push({ date: parseDate(t.date), amount: t.amount });
    if (t.type === 'income' && t.accountId === card.id) payments.push({ date: parseDate(t.date), amount: t.amount }); // refunds / cashback
    if (t.type === 'transfer' && t.toAccountId === card.id) payments.push({ date: parseDate(t.date), amount: t.amount });
    if (t.type === 'transfer' && t.accountId === card.id) charges.push({ date: parseDate(t.date), amount: t.amount });
  }
  return { charges, payments };
}

export function cardCycleInfo(card: Account, txns: Transaction[], balance: number, on: Date, emis: EmiPlan[] = []): CardCycleInfo {
  const billingDay = card.billingDay ?? 1;
  const dueDay = card.dueDay ?? 20;
  const last = lastStatementDate(on, billingDay);
  const next = clampedDate(last.getFullYear(), last.getMonth() + 1, billingDay);
  const { charges, payments } = cardMovements(card, txns, emis, on);

  // Everything outstanding at the last statement (including older unpaid amounts and opening balance).
  // A split opening sits on its own dates instead (see openingSplit).
  const split = card.openingSplit;
  if (split) {
    const s = parseDate(split.on);
    charges.push({ date: s, amount: split.billed }, { date: addDays(s, 1), amount: split.unbilled });
  }
  const opening = !split && card.openingBalance < 0 ? -card.openingBalance : 0;
  const chargedUpToLast = charges.filter((c) => diffDays(c.date, last) <= 0).reduce((s, c) => s + c.amount, 0);
  const paidUpToLast = payments.filter((p) => diffDays(p.date, last) <= 0).reduce((s, p) => s + p.amount, 0);
  const billed = Math.max(0, opening + chargedUpToLast - paidUpToLast);
  const paidSince = payments.filter((p) => diffDays(p.date, last) > 0).reduce((s, p) => s + p.amount, 0);
  const amountDue = Math.max(0, billed - paidSince);
  const unbilled = charges.filter((c) => diffDays(c.date, last) > 0).reduce((s, c) => s + c.amount, 0);

  // While the last bill is unpaid its due date matters (negative daysToDue = overdue);
  // once it is cleared, the next cycle's due date is the relevant one.
  const dueDate = amountDue > 0 ? dueDateFor(last, dueDay) : dueDateFor(next, dueDay);

  const outstanding = Math.max(0, -balance);
  const used = outstanding + emiBlocked(card, emis, on);
  const available = card.creditLimit ? card.creditLimit - used : null;
  const utilization = card.creditLimit ? used / card.creditLimit : null;

  return {
    account: card,
    lastStatement: last,
    nextStatement: next,
    dueDate,
    daysToDue: diffDays(dueDate, on),
    amountDue,
    paidSince: Math.min(paidSince, billed),
    unbilled,
    outstanding,
    available,
    utilization,
    freeDaysToday: interestFreeDays(on, billingDay, dueDay),
    emiToBill: emiBlocked(card, emis, on),
    emiInBill: emiOnStatement(card, emis, last),
    noBillYet: split?.kind === 'none' && toISODate(last) <= split.on,
  };
}

/** Card EMI instalments billed on the statement of `statement`, with "EMI 2 of 3" style labels. */
function emiOnStatement(card: Account, emis: EmiPlan[], statement: Date): { amount: number; label: string } | null {
  const prev = lastStatementDate(addDays(statement, -1), card.billingDay ?? 1);
  let amount = 0;
  const labels: string[] = [];
  for (const p of emis) {
    if (!onCardBill(p) || p.accountId !== card.id) continue;
    // Every instalment counts here, also ones from before the EMI was added: the typed bill already includes those.
    instalmentDates(p).forEach((d, i) => {
      if (diffDays(d, prev) > 0 && diffDays(d, statement) <= 0) {
        amount += p.monthlyAmount;
        labels.push(`EMI ${i + 1} of ${p.totalMonths}`);
      }
    });
  }
  return amount ? { amount, label: labels.join(' + ') } : null;
}

/**
 * The owed amount typed in the card form, placed on the right bills. `due` is what the last statement
 * still asks for, `unbilled` what was spent after it. Card movements already recorded are taken off,
 * since cardCycleInfo counts them again on their own dates.
 */
export function splitOpening(card: Account, txns: Transaction[], emis: EmiPlan[], on: Date, kind: 'statement' | 'none' | 'paid', due: number, unbilled: number): NonNullable<Account['openingSplit']> {
  const s = lastStatementDate(on, card.billingDay ?? 1);
  const { charges, payments } = cardMovements(card, txns, emis, on);
  const sum = (xs: { date: Date; amount: number }[], before: boolean) => xs.filter((x) => (diffDays(x.date, s) <= 0) === before).reduce((t, x) => t + x.amount, 0);
  // `due` is what is still to pay, so payments made since the statement are added back (cardCycleInfo takes them off again).
  const billed = (kind === 'statement' ? due : 0) - sum(charges, true) + sum(payments, true) + sum(payments, false);
  return { on: toISODate(s), billed, unbilled: unbilled - sum(charges, false), kind };
}

export interface ComingBill {
  statement: Date;
  dueDate: Date;
  /** Known so far: unbilled spends and EMI instalments; new spends come on top. */
  amount: number;
  emi: string | null;
  /** The bill already made and waiting to be paid. */
  current: boolean;
}

/** The bill waiting to be paid, the next statement, and later statements that will carry EMI instalments. */
export function comingBills(info: CardCycleInfo, emis: EmiPlan[], on: Date, max = 3): ComingBill[] {
  const card = info.account;
  const billingDay = card.billingDay ?? 1;
  const dueDay = card.dueDay ?? 20;
  const out: ComingBill[] = [];
  if (info.amountDue > 0) out.push({ statement: info.lastStatement, dueDate: info.dueDate, amount: info.amountDue, emi: info.emiInBill?.label ?? null, current: true });
  let stmt = info.nextStatement;
  for (let k = 0; out.length < max && k < 60; k++) {
    // Instalments dated after today are not in `unbilled` yet; add the ones this statement will carry.
    const emi = emiOnStatement(card, emis, stmt);
    const later = emi ? emiAfter(card, emis, stmt, on) : 0;
    const amount = (k === 0 ? info.unbilled : 0) + later;
    if (k === 0 || later > 0) out.push({ statement: stmt, dueDate: dueDateFor(stmt, dueDay), amount, emi: emi?.label ?? null, current: false });
    else if (!info.emiToBill) break;
    stmt = clampedDate(stmt.getFullYear(), stmt.getMonth() + 1, billingDay);
  }
  return out;
}

/** EMI instalments on the statement of `statement` that are dated after `on` (not charged yet). */
function emiAfter(card: Account, emis: EmiPlan[], statement: Date, on: Date): number {
  const prev = lastStatementDate(addDays(statement, -1), card.billingDay ?? 1);
  return emis
    .filter((p) => onCardBill(p) && p.accountId === card.id)
    .reduce((s, p) => s + billedInstalments(p).filter((d) => diffDays(d, prev) > 0 && diffDays(d, statement) <= 0 && diffDays(d, on) > 0).length * p.monthlyAmount, 0);
}

export interface CardRecommendation {
  account: Account;
  freeDays: number;
  dueDate: Date;
  statementDate: Date;
  available: number | null;
  reason: string;
  /** Share of the limit used after this purchase (0 when the card has no limit set) */
  utilAfter: number;
  /** Days since the last bill: the bigger, the closer the purchase is to the next bill */
  sinceBill: number;
}

/**
 * Ranks configured credit cards for a purchase: most interest-free days first, cards without
 * enough limit are dropped, reward rate breaks ties, and high utilisation is penalised.
 */
export function recommendCards(
  cards: Account[],
  balances: Record<string, number>,
  purchaseDate: Date,
  amount = 0,
  emis: EmiPlan[] = [],
): CardRecommendation[] {
  const recs: (CardRecommendation & { score: number })[] = [];
  for (const card of cards) {
    if (!isCreditCardConfigured(card) || card.archived) continue;
    const outstanding = Math.max(0, -(balances[card.id] ?? 0)) + emiBlocked(card, emis, purchaseDate);
    const available = card.creditLimit ? card.creditLimit - outstanding : null;
    if (available !== null && amount > 0 && available < amount) continue;
    const statementDate = statementDateFor(purchaseDate, card.billingDay!);
    const dueDate = dueDateFor(statementDate, card.dueDay!);
    const freeDays = diffDays(dueDate, purchaseDate);
    const utilAfter = card.creditLimit ? (outstanding + amount) / card.creditLimit : 0;
    const score = freeDays + (card.rewardRate ?? 0) * 2 - (utilAfter > 0.3 ? 10 : 0);
    const parts = [`${freeDays} interest-free days`, `pay by ${toISODate(dueDate)}`];
    if (card.rewardRate) parts.push(`${card.rewardRate}% rewards`);
    if (utilAfter > 0.3) parts.push('utilisation would exceed 30%');
    const sinceBill = diffDays(purchaseDate, lastStatementDate(purchaseDate, card.billingDay!));
    recs.push({ account: card, freeDays, dueDate, statementDate, available, reason: parts.join(' · '), score, utilAfter, sinceBill });
  }
  recs.sort((a, b) => b.score - a.score);
  return recs.map(({ score: _s, ...r }) => r);
}

/**
 * The first 5 days after a billing date give the longest interest-free period ("golden window").
 * Returns the current window if we are inside it, otherwise the next one.
 */
export function goldenWindow(card: Account, on: Date): { start: Date; end: Date } | null {
  if (!isCreditCardConfigured(card)) return null;
  const last = lastStatementDate(on, card.billingDay!);
  let start = addDays(last, 1);
  if (diffDays(on, addDays(start, 4)) > 0) {
    start = addDays(clampedDate(last.getFullYear(), last.getMonth() + 1, card.billingDay!), 1);
  }
  return { start, end: addDays(start, 4) };
}

export interface StatementPeriod {
  /** First and last day of the period (inclusive). */
  start: Date;
  end: Date;
  /** The current period: spends here go on the next bill. */
  unbilled: boolean;
}

/** The current unbilled period, then the last `bills` statement periods, newest first. */
export function statementPeriods(card: Account, on: Date, bills = 6): StatementPeriod[] {
  const day = card.billingDay ?? 1;
  const last = lastStatementDate(on, day);
  const stmt = (k: number) => clampedDate(last.getFullYear(), last.getMonth() - k, day);
  return [
    { start: addDays(last, 1), end: clampedDate(last.getFullYear(), last.getMonth() + 1, day), unbilled: true },
    ...Array.from({ length: bills }, (_, k) => ({ start: addDays(stmt(k + 1), 1), end: stmt(k), unbilled: false })),
  ];
}

/** Everything that touched the card in a period: spends, refunds and payments, newest first. */
export function cardTransactionsIn(card: Account, txns: Transaction[], p: StatementPeriod): Transaction[] {
  const from = toISODate(p.start);
  const to = toISODate(p.end);
  return txns
    .filter((t) => (t.accountId === card.id || t.toAccountId === card.id) && t.date >= from && t.date <= to)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * A running card EMI typed the way the bank shows it: the EMI balance left (with the instalment on the last
 * statement when `inStatement`) and the monthly amount. Instalments fall on statement days; the ones after
 * the last statement go on the card bill. Null when the numbers don't make a plan.
 */
export function cardEmiFromBank(balance: number, monthly: number, inStatement: boolean, last: Date, next: Date) {
  const count = monthly > 0 ? Math.round(balance / monthly) : 0;
  const left = inStatement ? count - 1 : count;
  if (count < 1 || left < 0) return null;
  return { left, toBill: Math.round(left * monthly * 100) / 100, totalMonths: count, startDate: toISODate(inStatement ? last : next), billedFrom: toISODate(addDays(last, 1)) };
}

/** The card's running EMI added from the card form (not a converted purchase), as the form shows it. */
export function cardEmiForForm(emis: EmiPlan[], cardId: string | undefined, billingDay: number, on: Date) {
  const plan = emis.find((p) => p.kind === 'card_emi' && p.accountId === cardId && !p.transactionId && p.billedFrom);
  if (!plan) return undefined;
  const last = lastStatementDate(on, billingDay);
  const prev = lastStatementDate(addDays(last, -1), billingDay);
  const dates = instalmentDates(plan);
  const inStatement = dates.some((d) => diffDays(d, prev) > 0 && diffDays(d, last) <= 0);
  const count = dates.filter((d) => diffDays(d, last) > 0).length + (inStatement ? 1 : 0);
  return { plan, balance: Math.round(count * plan.monthlyAmount * 100) / 100, inStatement };
}
