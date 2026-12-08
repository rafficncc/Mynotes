import { computeBalances } from './balances';
import { cardCycleInfo, isCreditCardConfigured } from './creditCard';
import { addDays, currentCycleKey, cycleBounds, diffDays, parseDate, toISODate } from './dates';
import { instalmentDates, onCardBill } from './emi';
import { policyBills, trackerDocuments } from './trackers';
import { billOccurrences, billPaidRecently, billTypeInfo, firstOccurrenceFrom, nextBillDate } from './recurring';
import type { AppData, Bill, DocumentType, EmiPlan } from './types';

export type ActionStatus = 'overdue' | 'due' | 'upcoming' | 'done';
export type ActionKind = 'card' | 'bill' | 'emi' | 'document' | 'warranty';

export interface ActionItem {
  id: string;
  kind: ActionKind;
  title: string;
  subtitle: string;
  date: Date;
  remindOn: Date;
  amount?: number;
  status: ActionStatus;
  icon: string;
  billId?: string;
  emiId?: string;
  accountId?: string;
  documentId?: string;
  transactionId?: string;
  /** Screen to open for items that come from trackers (policies, deposits). */
  route?: string;
}

export const DOCUMENT_TYPES: { key: DocumentType; label: string; icon: string; remind: number }[] = [
  { key: 'passport', label: 'Passport', icon: 'airplane-outline', remind: 180 },
  { key: 'visa', label: 'Visa', icon: 'document-outline', remind: 60 },
  { key: 'emirates_id', label: 'Emirates ID', icon: 'id-card-outline', remind: 60 },
  { key: 'residence_permit', label: 'Residence permit', icon: 'home-outline', remind: 90 },
  { key: 'aadhaar', label: 'Aadhaar', icon: 'finger-print-outline', remind: 30 },
  { key: 'pan', label: 'PAN card', icon: 'card-outline', remind: 30 },
  { key: 'driving_license', label: 'Driving licence', icon: 'car-outline', remind: 60 },
  { key: 'vehicle_registration', label: 'Vehicle registration', icon: 'car-sport-outline', remind: 30 },
  { key: 'health_card', label: 'Health card', icon: 'medkit-outline', remind: 30 },
  { key: 'insurance_policy', label: 'Insurance policy', icon: 'shield-checkmark-outline', remind: 30 },
  { key: 'other', label: 'Other document', icon: 'folder-outline', remind: 30 },
];

export function documentTypeInfo(type: DocumentType) {
  return DOCUMENT_TYPES.find((d) => d.key === type) ?? DOCUMENT_TYPES[DOCUMENT_TYPES.length - 1];
}

const CARD_REMIND_DEFAULT = 5;
export const WARRANTY_REMIND_DAYS = 30;

/** Days ahead that count as "due soon". */
export const DUE_SOON_DAYS = 7;

/** By the due date only: the reminder date decides when an item appears and when you're notified, not how urgent it is. */
function status(date: Date, on: Date): ActionStatus {
  const days = diffDays(date, on);
  if (days < 0) return 'overdue';
  return days <= DUE_SOON_DAYS ? 'due' : 'upcoming';
}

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

/**
 * Everything the family needs to do in the current spending cycle: card bills, other bills,
 * EMIs and document renewals. Items outside the cycle are included once their reminder date is reached.
 */
export function generateActions(data: AppData, on: Date = new Date()): ActionItem[] {
  const sd = data.settings.cycleStartDay ?? 1;
  const { start, end } = cycleBounds(currentCycleKey(on, sd), sd);
  const inScope = (date: Date, remindOn: Date) => diffDays(date, end) <= 0 || diffDays(remindOn, on) <= 0;
  const out: ActionItem[] = [];
  const name = (id?: string) => data.accounts.find((a) => a.id === id)?.name;

  // Credit card bills
  const balances = computeBalances(data.accounts, data.transactions);
  for (const card of data.accounts) {
    if (card.archived || !isCreditCardConfigured(card)) continue;
    const info = cardCycleInfo(card, data.transactions, balances[card.id] ?? 0, on, data.emis);
    if (info.amountDue <= 0) continue;
    const remindOn = addDays(info.dueDate, -(card.remindDaysBefore ?? CARD_REMIND_DEFAULT));
    if (!inScope(info.dueDate, remindOn)) continue;
    out.push({
      id: `card-${card.id}`,
      kind: 'card',
      title: `Pay ${card.name} bill`,
      subtitle: 'Pay the full amount to avoid interest',
      date: info.dueDate,
      remindOn,
      amount: info.amountDue,
      status: status(info.dueDate, on),
      icon: 'card',
      accountId: card.id,
    });
  }

  // Bills (mobile, internet, utilities, taxes, fines…)
  for (const bill of [...data.bills, ...policyBills(data.policies)]) {
    const t = billTypeInfo(bill.type);
    if (bill.lastPaid && diffDays(parseDate(bill.lastPaid), start) >= 0 && diffDays(parseDate(bill.lastPaid), on) <= 0) {
      out.push({ id: `bill-done-${bill.id}`, kind: 'bill', title: bill.name, subtitle: `Paid ${toISODate(parseDate(bill.lastPaid))}`, date: parseDate(bill.lastPaid), remindOn: parseDate(bill.lastPaid), amount: bill.amount, status: 'done', icon: t.icon, billId: bill.id });
    }
    const due = nextBillDate(bill, on, start);
    if (!due) continue;
    const remindOn = addDays(due, -bill.remindDaysBefore);
    if (!inScope(due, remindOn)) continue;
    // Logged as an expense with the same name but not marked paid → treat as paid.
    if (!bill.lastPaid && billPaidRecently(bill, data.transactions, on) && diffDays(due, addDays(on, 10)) <= 0) continue;
    out.push({
      id: `bill-${bill.id}-${toISODate(due)}`,
      kind: 'bill',
      title: bill.name,
      subtitle: [t.label, bill.reference].filter(Boolean).join(' · '),
      date: due,
      remindOn,
      amount: bill.amount,
      status: status(due, on),
      icon: t.icon,
      billId: bill.id,
      route: bill.id.startsWith('policy:') ? `/add?type=expense&policyId=${bill.id.slice(7)}` : undefined,
    });
  }

  // EMIs (card EMIs on the card bill are paid with the card bill)
  for (const plan of data.emis) {
    if (onCardBill(plan)) continue;
    if (plan.lastPaid && diffDays(parseDate(plan.lastPaid), start) >= 0 && diffDays(parseDate(plan.lastPaid), on) <= 0) {
      out.push({ id: `emi-done-${plan.id}`, kind: 'emi', title: `${plan.name} EMI`, subtitle: `Paid ${plan.lastPaid}`, date: parseDate(plan.lastPaid), remindOn: parseDate(plan.lastPaid), amount: plan.monthlyAmount, status: 'done', icon: 'calendar-number-outline', emiId: plan.id });
    }
    const due = nextEmiDate(plan, start);
    if (!due) continue;
    const remindOn = addDays(due, -plan.remindDaysBefore);
    if (!inScope(due, remindOn)) continue;
    const idx = instalmentDates(plan).findIndex((d) => diffDays(d, due) === 0);
    out.push({
      id: `emi-${plan.id}-${toISODate(due)}`,
      kind: 'emi',
      title: `${plan.name} EMI`,
      subtitle: `Instalment ${idx + 1} of ${plan.totalMonths}${plan.accountId ? ` · ${name(plan.accountId)}` : ''}`,
      date: due,
      remindOn,
      amount: plan.monthlyAmount,
      status: status(due, on),
      icon: 'calendar-number-outline',
      emiId: plan.id,
    });
  }

  // Document renewals
  for (const doc of [...data.documents, ...trackerDocuments(data.policies, data.accounts)]) {
    if (!doc.expiryDate) continue;
    const exp = parseDate(doc.expiryDate);
    const remindOn = addDays(exp, -doc.remindDaysBefore);
    if (!inScope(exp, remindOn)) continue;
    const member = data.members.find((m) => m.id === doc.memberId)?.name;
    const days = diffDays(exp, on);
    out.push({
      id: `doc-${doc.id}`,
      kind: 'document',
      title: `Renew ${doc.name}${member ? ` (${member})` : ''}`,
      subtitle: days < 0 ? `Expired ${-days} days ago` : `Expires in ${days} days`,
      date: exp,
      remindOn,
      status: status(exp, on),
      icon: documentTypeInfo(doc.type).icon,
      documentId: doc.id,
      route: doc.id.startsWith('policy:') ? '/policies' : doc.id.startsWith('account:') ? '/investments' : undefined,
    });
  }

  // Warranties ending in the next 30 days (things bought, with a warranty date)
  for (const t of data.transactions) {
    if (!t.warrantyUntil) continue;
    const end = parseDate(t.warrantyUntil);
    const days = diffDays(end, on);
    if (days < 0 || days > WARRANTY_REMIND_DAYS) continue;
    out.push({
      id: `warranty-${t.id}`,
      kind: 'warranty',
      title: `Warranty ends: ${t.item || t.merchant || 'purchase'}`,
      subtitle: `Bought ${toISODate(parseDate(t.date))}${t.photoUri ? ' · bill photo saved' : ''}. Check it for faults now.`,
      date: end,
      remindOn: addDays(end, -WARRANTY_REMIND_DAYS),
      status: status(end, on),
      icon: 'shield-half-outline',
      transactionId: t.id,
    });
  }

  const order: Record<ActionStatus, number> = { overdue: 0, due: 1, upcoming: 2, done: 3 };
  return out.sort((a, b) => order[a.status] - order[b.status] || a.date.getTime() - b.date.getTime());
}

export function pendingCount(actions: ActionItem[]): number {
  return actions.filter((a) => a.status === 'overdue' || a.status === 'due').length;
}

export interface ScheduledReminder {
  id: string;
  title: string;
  body: string;
  date: Date;
}

/** Reminder days before a due date: `remind` days before, then every `every` days, up to the day before. */
export function reminderDates(due: Date, remind: number, every = 0): Date[] {
  if (remind <= 0) return [];
  const out = [addDays(due, -remind)];
  if (every > 0) for (let d = remind - every; d > 0; d -= every) out.push(addDays(due, -d));
  return out;
}

export function upcomingReminders(data: AppData, on: Date = new Date(), days = 90, money: (n: number) => string = String): ScheduledReminder[] {
  const until = addDays(on, days);
  const out: ScheduledReminder[] = [];
  const push = (id: string, what: string, due: Date, remind: number, amount?: number, every = 0) => {
    const amt = amount ? ` – ${money(amount)}` : '';
    // Today counts too: a reminder set after the usual time still goes out (see notifications.ts).
    for (const remindOn of reminderDates(due, remind, every)) {
      if (diffDays(remindOn, on) < 0) continue;
      const left = diffDays(due, remindOn);
      out.push({ id: `${id}-r${left === remind ? '' : left}`, title: `${what} due in ${left} day${left === 1 ? '' : 's'}`, body: `Due on ${toISODate(due)}${amt}`, date: remindOn });
    }
    if (diffDays(due, on) >= 0) out.push({ id: `${id}-d`, title: `${what} is due today`, body: `Pay today${amt} to avoid late fees.`, date: due });
  };
  for (const bill of [...data.bills, ...policyBills(data.policies)]) {
    const occ = bill.frequency === 'once' ? (bill.lastPaid ? [] : [parseDate(bill.dueDate)]) : billOccurrences(bill, until).filter((d) => diffDays(d, on) >= 0);
    const next = nextBillDate(bill, on);
    // Repeat reminders only for the next due date, so they don't use up the phone's reminder slots.
    occ
      .slice(0, 3)
      .filter((d) => !next || diffDays(d, next) >= 0)
      .forEach((d, i) => push(`bill-${bill.id}-${toISODate(d)}`, bill.name, d, bill.remindDaysBefore, bill.amount, i === 0 ? bill.remindEvery : 0));
  }
  for (const plan of data.emis) {
    if (onCardBill(plan)) continue;
    for (const d of instalmentDates(plan).filter((x) => diffDays(x, on) >= 0 && diffDays(x, until) <= 0).slice(0, 3)) {
      push(`emi-${plan.id}-${toISODate(d)}`, `${plan.name} EMI`, d, plan.remindDaysBefore, plan.monthlyAmount);
    }
  }
  // SIP debits: a reminder the day before, so the bank account has enough money
  for (const a of data.accounts) {
    if (a.archived) continue;
    const list = [...(a.sipAmount && a.sipDay ? [{ name: a.name, amount: a.sipAmount, day: a.sipDay }] : []), ...(a.sips ?? [])];
    list.forEach((s, i) => {
      const next = firstOccurrenceFrom({ dueDate: toISODate(new Date(on.getFullYear(), on.getMonth(), s.day)), frequency: 'monthly' }, addDays(on, 1));
      if (next) push(`sip-${a.id}-${i}-${toISODate(next)}`, `${s.name} SIP`, next, 1, s.amount);
    });
  }
  const balances = computeBalances(data.accounts, data.transactions);
  for (const card of data.accounts) {
    if (card.archived || !isCreditCardConfigured(card)) continue;
    const info = cardCycleInfo(card, data.transactions, balances[card.id] ?? 0, on, data.emis);
    if (info.amountDue > 0) push(`card-${card.id}-${toISODate(info.dueDate)}`, `${card.name} bill`, info.dueDate, card.remindDaysBefore ?? CARD_REMIND_DEFAULT, info.amountDue);
  }
  for (const doc of [...data.documents, ...trackerDocuments(data.policies, data.accounts)]) {
    if (!doc.expiryDate) continue;
    const exp = parseDate(doc.expiryDate);
    const remindOn = addDays(exp, -doc.remindDaysBefore);
    if (diffDays(remindOn, on) >= 0 && diffDays(remindOn, until) <= 0) {
      out.push({ id: `doc-${doc.id}-r`, title: `${doc.name} expires in ${doc.remindDaysBefore} days`, body: `Expiry date ${doc.expiryDate}. Start the renewal now.`, date: remindOn });
    }
  }
  for (const t of data.transactions) {
    if (!t.warrantyUntil) continue;
    const remindOn = addDays(parseDate(t.warrantyUntil), -WARRANTY_REMIND_DAYS);
    if (diffDays(remindOn, on) >= 0 && diffDays(remindOn, until) <= 0) {
      out.push({ id: `warranty-${t.id}`, title: `Warranty ends in ${WARRANTY_REMIND_DAYS} days`, body: `${t.item || t.merchant || 'Purchase'}: warranty until ${t.warrantyUntil}.`, date: remindOn });
    }
  }
  // Money Vault: review the family file every 6 months after sharing it
  if (data.settings.vaultShared) {
    const review = addDays(new Date(data.settings.vaultShared.at), 180);
    if (diffDays(review, on) >= 0 && diffDays(review, until) <= 0) {
      out.push({ id: 'vault-review', title: 'Update your family file', body: 'It has been 6 months. Review the Money Vault and share it again.', date: review });
    }
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

export { firstOccurrenceFrom };
export type { Bill };
