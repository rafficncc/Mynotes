import { generateActions } from './actions';
import { computeBalances, computeNetWorth, LIQUID_TYPES } from './balances';
import { cardCycleInfo, isCreditCardConfigured } from './creditCard';
import { currentCycleKey, cycleBounds, diffDays, parseDate, toISODate } from './dates';
import { monthlyDueDates } from './payments';
import { FREQ_MONTHS, nextBillDate } from './recurring';
import { policyBills } from './trackers';
import type { AppData, Bill } from './types';

export interface HoldItem {
  id: string;
  kind: 'bill' | 'emi' | 'card' | 'sip' | 'goal' | 'build';
  title: string;
  sub: string;
  /** Amount kept aside now */
  amount: number;
  /** Due date (YYYY-MM-DD) */
  date: string;
  icon: string;
  overdue?: boolean;
  /** Bills that repeat every 2+ months: the full bill and how much is put aside each month */
  build?: { total: number; perMonth: number };
  /** Card bills: spends since the last statement, included in amount */
  unbilled?: number;
}

export interface MoneyOnHold {
  /** Cash, bank and wallets now (never the emergency fund) */
  inHand: number;
  /** In hand = carriedOver + cameIn − wentOut (this cycle) */
  carriedOver: number;
  cameIn: number;
  wentOut: number;
  /** Cash, bank and wallet balances that make up In hand */
  accounts: { id: string; name: string; type: string; balance: number }[];
  onHold: number;
  safe: number;
  daysLeft: number;
  perDay: number;
  /** Held now, soonest first */
  items: HoldItem[];
  /** Free plan: build-ups that Premium would keep aside */
  locked: HoldItem[];
  /** Bills and EMIs already paid this cycle */
  paid: { id: string; title: string; amount: number; date: string; icon: string }[];
}

/** Bills that use the build-up: anything repeating every 2+ months, and one-time bills. */
const periodOf = (b: Bill) => (b.frequency === 'once' ? 12 : FREQ_MONTHS[b.frequency]); // shortcut: one-time bills build up over at most a year

/**
 * Money kept aside for what is already promised this cycle, and what is safe to spend.
 * Held: unpaid bills and EMIs due this cycle, credit card bills, SIP and goal auto-debits still to come,
 * and (Premium) a monthly share of bills that come every 2, 3, 6 or 12 months.
 * Each amount is held once: a bill charged to a card is covered by that card's hold from then on.
 */
export function moneyOnHold(data: AppData, on: Date = new Date()): MoneyOnHold {
  const sd = data.settings.cycleStartDay ?? 1;
  const { start, end } = cycleBounds(currentCycleKey(on, sd), sd);
  const today = toISODate(on);
  const endIso = toISODate(end);
  const balances = computeBalances(data.accounts, data.transactions);
  const inHand = computeNetWorth(data.accounts, balances).liquid;
  // Where In hand comes from: what was there when the cycle began, plus income since, minus everything paid out since.
  const startIso = toISODate(start);
  const carriedOver = computeNetWorth(data.accounts, computeBalances(data.accounts, data.transactions.filter((t) => t.date < startIso))).liquid;
  const liquidIds = new Set(data.accounts.filter((a) => LIQUID_TYPES.includes(a.type) && !a.emergency).map((a) => a.id));
  const cameIn = data.transactions.filter((t) => t.type === 'income' && t.date >= startIso && t.date <= today && liquidIds.has(t.accountId)).reduce((s, t) => s + t.amount, 0);
  const accounts = data.accounts
    .filter((a) => liquidIds.has(a.id) && !a.archived && (balances[a.id] ?? 0) > 0)
    .map((a) => ({ id: a.id, name: a.name, type: a.type, balance: Math.round(balances[a.id] ?? 0) }))
    .sort((a, b) => b.balance - a.balance);
  const bills = [...data.bills, ...policyBills(data.policies)];
  const card = (id?: string) => data.accounts.find((a) => a.id === id && a.type === 'credit_card');
  const accName = (id?: string) => data.accounts.find((a) => a.id === id)?.name;
  const holds = (b: Bill) => b.hold !== false;
  const items: HoldItem[] = [];
  const locked: HoldItem[] = [];
  const paid: MoneyOnHold['paid'] = [];

  const actions = generateActions(data, on);
  const dueBills = new Set<string>();
  for (const a of actions) {
    if (a.kind !== 'bill' && a.kind !== 'emi') continue;
    const date = toISODate(a.date);
    if (a.status === 'done') {
      paid.push({ id: a.id, title: a.title, amount: a.amount ?? 0, date, icon: a.icon });
      continue;
    }
    const bill = a.billId ? bills.find((b) => b.id === a.billId) : undefined;
    if (bill) dueBills.add(bill.id);
    if (!a.amount || (bill && !holds(bill))) continue;
    const payBy = accName(bill?.accountId);
    items.push({
      id: a.id,
      kind: a.kind,
      title: a.title,
      sub: `${a.status === 'overdue' ? 'Overdue' : 'Due'} ${date}${payBy ? ` · ${card(bill?.accountId) ? '💳 ' : ''}${payBy}` : ''}`,
      amount: a.amount,
      date,
      icon: a.icon,
      overdue: a.status === 'overdue',
    });
  }

  // Bills every 2+ months due after this cycle: keep aside a monthly share so the full amount is ready.
  for (const b of bills) {
    if (b.frequency === 'monthly' || dueBills.has(b.id) || !holds(b)) continue;
    const due = nextBillDate(b, on);
    if (!due || diffDays(due, end) <= 0) continue;
    const period = periodOf(b);
    const monthsLeft = Math.min(period, diffDays(due, on) / 30.44);
    const amount = Math.round(b.amount * Math.max(0, 1 - monthsLeft / period));
    const item: HoldItem = { id: `build-${b.id}`, kind: 'build', title: b.name, sub: `Due ${toISODate(due)}`, amount, date: toISODate(due), icon: 'hourglass-outline', build: { total: b.amount, perMonth: Math.round(b.amount / period) } };
    if (data.settings.premium) items.push(item);
    else locked.push(item);
  }

  // Credit cards: everything owed on the card is held until it's paid (card spends count as already spent).
  for (const c of data.accounts) {
    if (c.archived || !isCreditCardConfigured(c)) continue;
    const info = cardCycleInfo(c, data.transactions, balances[c.id] ?? 0, on, data.emis);
    const amount = Math.round(info.outstanding);
    if (amount <= 0) continue;
    const unbilled = amount - info.amountDue;
    items.push({
      id: `card-${c.id}`,
      kind: 'card',
      title: `${c.name} bill`,
      sub: `Pay by ${toISODate(info.dueDate)}`,
      unbilled: unbilled > 0 ? unbilled : undefined,
      amount,
      date: toISODate(info.dueDate),
      icon: 'card-outline',
      overdue: info.amountDue > 0 && info.daysToDue < 0,
    });
  }

  // SIPs and goal savings that leave the bank later this cycle (ones already due are recorded when the app opens).
  const later = (day: number, last?: string) => monthlyDueDates(day, last, end).filter((d) => d > today && d <= endIso);
  for (const f of data.accounts) {
    if (f.archived) continue;
    const sips = [...(f.sipAmount && f.sipDay ? [{ name: f.name, amount: f.sipAmount, day: f.sipDay, last: f.sipLast }] : []), ...(f.sips ?? [])];
    sips.forEach((s, n) => later(s.day, s.last).forEach((d) => items.push({ id: `sip-${f.id}-${n}-${d}`, kind: 'sip', title: `${s.name} SIP`, sub: `Auto-debit ${d}`, amount: s.amount, date: d, icon: 'trending-up-outline' })));
  }
  for (const g of data.goals) {
    if (!g.autoAmount || !g.autoDay || !g.fromAccountId || g.saved >= g.target) continue;
    for (const d of later(g.autoDay, g.lastAuto)) items.push({ id: `goal-${g.id}-${d}`, kind: 'goal', title: `Save for ${g.name}`, sub: `Auto-save ${d}`, amount: g.autoAmount, date: d, icon: 'flag-outline' });
  }

  items.sort((a, b) => a.date.localeCompare(b.date));
  const onHold = items.reduce((s, i) => s + i.amount, 0);
  const safe = Math.round(inHand - onHold);
  const daysLeft = Math.max(1, diffDays(end, on) + 1);
  return {
    inHand: Math.round(inHand),
    carriedOver: Math.round(carriedOver),
    cameIn: Math.round(cameIn),
    wentOut: Math.round(carriedOver + cameIn - inHand),
    accounts,
    onHold, safe, daysLeft, perDay: Math.max(0, Math.round(safe / daysLeft)),
    items,
    locked,
    paid: paid.sort((a, b) => b.date.localeCompare(a.date)),
  };
}

/** Days until an ISO date, for "in 4 days" tags. */
export const daysUntil = (iso: string, on: Date = new Date()) => diffDays(parseDate(iso), on);
