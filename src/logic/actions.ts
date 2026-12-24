import { computeBalances } from './balances';
import { cardCycleInfo, isCreditCardConfigured } from './creditCard';
import { addDays, clampedDate, currentCycleKey, cycleBounds, diffDays, parseDate, toISODate } from './dates';
import { instalmentDates, nextEmiDate, onCardBill } from './emi';
import { formatMoney } from './money';
import { monthlyPlans, planDue, type MonthlyPlan, type PlanRef } from './plans';
import { policyBills, trackerDocuments } from './trackers';
import { investReminders } from './invest';
import { billOccurrences, billPaidRecently, billTypeInfo, firstOccurrenceFrom, nextBillDate } from './recurring';
import type { AppData, Bill, DocumentType } from './types';

export { nextEmiDate };

export type ActionStatus = 'overdue' | 'due' | 'upcoming' | 'done';
export type ActionKind = 'card' | 'bill' | 'emi' | 'plan' | 'document' | 'warranty';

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
  /** Debited by the bank (auto-debit EMI, SIP): keep the money in this account, then mark it done. */
  auto?: { fromName: string };
  /** Monthly plan (emergency top-up, SIP): recorded only when marked done. */
  plan?: { id: string; ref: PlanRef; fromId?: string; toId?: string; note: string; missed: number };
  /** This month's plan already done or skipped. */
  handled?: 'done' | 'skipped';
  /** A fund's SIPs (each a plan item), shown inside one expandable item. */
  children?: ActionItem[];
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
    if (info.amountDue <= 0) {
      // Bill fully paid: listed as done until the next statement, under its latest payment
      const pay = info.paidSince > 0 ? data.transactions.filter((t) => t.type === 'transfer' && t.toAccountId === card.id && diffDays(parseDate(t.date), info.lastStatement) > 0).sort((x, y) => y.date.localeCompare(x.date))[0] : undefined;
      if (pay) {
        const from = name(pay.accountId);
        out.push({ id: `card-done-${card.id}`, kind: 'card', title: `${card.name} bill`, subtitle: `Paid ${toISODate(parseDate(pay.date))}${from ? ` from ${from}` : ''}`, date: parseDate(pay.date), remindOn: parseDate(pay.date), amount: info.paidSince, status: 'done', icon: 'card', accountId: card.id, transactionId: pay.id });
      }
      continue;
    }
    const remindOn = addDays(info.dueDate, -(card.remindDaysBefore ?? CARD_REMIND_DEFAULT));
    if (!inScope(info.dueDate, remindOn)) continue;
    out.push({
      id: `card-${card.id}`,
      kind: 'card',
      title: `Pay ${card.name} bill`,
      subtitle: info.paidSince > 0 ? `${data.settings.hideAmounts ? `${data.settings.currency}••••` : formatMoney(info.paidSince, data.settings.currency, data.settings.locale)} already paid in advance · pay the rest to avoid interest` : 'Pay the full amount to avoid interest',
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
      out.push({ id: `bill-done-${bill.id}`, kind: 'bill', title: bill.name, subtitle: `${bill.amount ? 'Paid' : 'Done'} ${toISODate(parseDate(bill.lastPaid))}`, date: parseDate(bill.lastPaid), remindOn: parseDate(bill.lastPaid), amount: bill.amount, status: 'done', icon: t.icon, billId: bill.id });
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
    const auto = !!plan.autoDebitFrom;
    out.push({
      id: `emi-${plan.id}-${toISODate(due)}`,
      kind: 'emi',
      title: `${plan.name} EMI`,
      subtitle: `Instalment ${idx + 1} of ${plan.totalMonths}${auto ? ` · auto-debit from ${name(plan.payFromId) ?? 'your bank'}` : plan.accountId ? ` · ${name(plan.accountId)}` : ''}`,
      auto: auto ? { fromName: name(plan.payFromId) ?? 'your bank' } : undefined,
      date: due,
      remindOn,
      amount: plan.monthlyAmount,
      status: status(due, on),
      icon: 'calendar-number-outline',
      emiId: plan.id,
    });
  }

  // Monthly plans: emergency fund top-ups and SIPs. Missed months show as one item.
  // A fund with several SIPs is one item with each SIP inside it.
  const planItem = (p: MonthlyPlan): ActionItem | null => {
    const from = name(p.fromId) ?? 'your bank';
    const common = { kind: 'plan' as const, title: p.title, icon: p.icon, plan: { id: p.id, ref: p.ref, fromId: p.fromId, toId: p.toId, note: p.note, missed: 0 } };
    // This cycle's date already done or skipped: shows as done until the cycle ends
    let inCycle = clampedDate(start.getFullYear(), start.getMonth(), p.day);
    if (diffDays(inCycle, start) < 0) inCycle = clampedDate(start.getFullYear(), start.getMonth() + 1, p.day);
    const iso = toISODate(inCycle);
    // A plan set up after this month's day starts next month: nothing to show as done
    const setUpOnly = !!p.since && !!p.last && p.last < p.since;
    if (p.last && iso <= p.last && diffDays(inCycle, end) <= 0 && !setUpOnly) {
      const skipped = p.skipped === iso;
      return { ...common, id: `${p.id}-done-${iso}`, subtitle: skipped ? 'Skipped this month' : `${from} → ${name(p.toId) ?? 'set aside'}`, date: inCycle, remindOn: inCycle, amount: p.amount, status: 'done', handled: skipped ? 'skipped' : 'done' };
    }
    const { date, missed } = planDue(p.day, p.last, on);
    const remindOn = addDays(date, -3);
    if (!inScope(date, remindOn)) return null;
    return {
      ...common,
      id: `${p.id}-${toISODate(date)}`,
      subtitle: `${from} → ${name(p.toId) ?? 'set aside'}`,
      date,
      remindOn,
      amount: p.amount,
      status: status(date, on),
      auto: p.ref.kind === 'sip' ? { fromName: from } : undefined,
      plan: { ...common.plan, missed },
    };
  };
  const funds = new Map<string, ActionItem[]>();
  for (const p of monthlyPlans(data)) {
    const item = planItem(p);
    if (!item) continue;
    if (p.ref.kind !== 'sip' || !p.toId) out.push(item);
    else funds.set(p.toId, [...(funds.get(p.toId) ?? []), item]);
  }
  for (const [fundId, items] of funds) {
    if (items.length === 1) {
      out.push(items[0]);
      continue;
    }
    items.sort((a, b) => a.date.getTime() - b.date.getTime());
    const todo = items.filter((x) => !x.handled);
    const first = todo[0] ?? items[items.length - 1];
    const from = items.find((x) => x.plan?.fromId)?.plan?.fromId;
    out.push({
      id: `plan-fund-${fundId}`,
      kind: 'plan',
      title: `SIPs · ${name(fundId) ?? ''}`,
      subtitle: `${items.length} SIPs this month · from ${name(from) ?? 'your bank'}`,
      date: first.date,
      remindOn: first.remindOn,
      // still to do; once all are handled, what was paid
      amount: (todo.length ? todo : items.filter((x) => x.handled === 'done')).reduce((s2, x) => s2 + (x.amount ?? 0), 0),
      status: todo.length ? first.status : 'done',
      icon: 'trending-up-outline',
      auto: todo.length ? { fromName: name(from) ?? 'your bank' } : undefined,
      children: items,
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
      // Investment maturities read as "matures", not "renew"
      title: doc.id.startsWith('account:') ? doc.name : `Renew ${doc.name}${member ? ` (${member})` : ''}`,
      subtitle: doc.id.startsWith('account:') ? (days < 0 ? `Matured ${-days} days ago` : `Matures in ${days} days`) : days < 0 ? `Expired ${-days} days ago` : `Expires in ${days} days`,
      date: exp,
      remindOn,
      status: status(exp, on),
      icon: documentTypeInfo(doc.type).icon,
      documentId: doc.id,
      route: doc.id.startsWith('policy:') ? '/policies' : doc.id.startsWith('account:') ? '/investments' : undefined,
    });
  }

  // Investments: update the value, vesting, interest payouts, yearly minimum (PPF / Sukanya Samriddhi)
  for (const x of investReminders(data.accounts, data.transactions, on)) {
    const remindOn = addDays(x.date, -x.remindDaysBefore);
    if (!inScope(x.date, remindOn)) continue;
    const days = diffDays(x.date, on);
    out.push({ id: x.id, kind: 'document', title: x.title, subtitle: days < 0 ? `${-days} days ago` : days === 0 ? 'Today' : `In ${days} days`, date: x.date, remindOn, amount: x.amount, status: status(x.date, on), icon: 'trending-up-outline', accountId: x.accountId, route: `/account-form?id=${x.accountId}` });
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
    if (diffDays(due, on) >= 0) out.push({ id: `${id}-d`, title: `${what} is due today`, body: amount ? `Pay today${amt} to avoid late fees.` : 'Today is the day – tap to see it.', date: due });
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
  // Emergency fund top-up and goal savings: a reminder the day before and on the day
  for (const p of monthlyPlans(data)) {
    if (p.ref.kind === 'sip') continue;
    const due = planDue(p.day, p.last, on).date;
    if (diffDays(due, on) >= 0) push(`${p.id}-${toISODate(due)}`, p.title, due, 1, p.amount);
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
      out.push(
        doc.id.startsWith('account:')
          ? { id: `doc-${doc.id}-r`, title: `${doc.name} in ${doc.remindDaysBefore} days`, body: `Matures on ${doc.expiryDate}. Decide whether to renew or move the money.`, date: remindOn }
          : { id: `doc-${doc.id}-r`, title: `${doc.name} expires in ${doc.remindDaysBefore} days`, body: `Expiry date ${doc.expiryDate}. Start the renewal now.`, date: remindOn },
      );
    }
  }
  for (const x of investReminders(data.accounts, data.transactions, on)) {
    const remindOn = addDays(x.date, -x.remindDaysBefore);
    if (diffDays(remindOn, on) >= 0 && diffDays(remindOn, until) <= 0) {
      out.push({ id: x.id, title: x.title, body: `${x.remindDaysBefore ? `On ${toISODate(x.date)}` : 'Today'}${x.amount ? ` – ${money(x.amount)}` : ''}`, date: remindOn });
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
