import type { ActionItem } from './actions';
import { addMonths, toISODate } from './dates';
import type { AppData, Transaction } from './types';

/** Link stored on a bill / insurance / EMI payment (Transaction.paidFor). */
export const paidKey = (a: Pick<ActionItem, 'kind' | 'billId' | 'emiId'>) => (a.kind === 'emi' ? `emi:${a.emiId}` : a.billId);

/** What Mark done / Pay & record recorded for a done item: the payment and any EMI interest part. */
export function paidTxns(data: AppData, a: ActionItem): Transaction[] {
  const iso = toISODate(a.date);
  // A paid card bill: its latest payment to the card
  if (a.kind === 'card') return data.transactions.filter((t) => t.id === a.transactionId);
  const main = a.plan
    ? data.transactions.filter((t) => t.planKey === `${a.plan!.id}@${iso}` || (a.plan!.ref.kind === 'emergency' && t.planKey === `plan-ef@${iso}`))
    : data.transactions.filter((t) => t.paidFor && t.paidFor === paidKey(a) && t.date === iso);
  return [...main, ...data.transactions.filter((t) => t.interestOf && main.some((m) => m.id === t.interestOf))];
}

/** A bill's or EMI's "last paid" before the payment being undone. Payments from before the link go back one month. */
export function lastPaidBefore(a: ActionItem, recorded: Transaction[]): string | undefined {
  const prev = recorded.find((t) => t.prevPaid !== undefined)?.prevPaid;
  if (prev !== undefined) return prev || undefined;
  return toISODate(addMonths(a.date, -1, a.date.getDate()));
}
