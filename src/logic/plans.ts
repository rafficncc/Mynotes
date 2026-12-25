import { computeBalances, keptAside } from './balances';
import { addMonths, clampedDate, parseDate, toISODate } from './dates';
import { defaultPayAccount, monthlyDueDates } from './payments';
import { safetyNet } from './safetyNet';
import type { Account, AppData, Goal, Settings, TopUp } from './types';

/** Monthly transfers you plan to make yourself: emergency fund top-ups, SIPs and goal savings. Nothing is recorded until you mark it done. */
export type PlanRef = { kind: 'emergency'; fundId: string } | { kind: 'sip'; fundId: string; index: number } | { kind: 'goal'; goalId: string };

export interface MonthlyPlan {
  id: string;
  ref: PlanRef;
  title: string;
  amount: number;
  day: number;
  /** Last month done or skipped (YYYY-MM-DD due date). */
  last?: string;
  /** `last` was skipped, not paid. */
  skipped?: string;
  /** Set-up day: a `last` before it was never done (see TopUp.since). */
  since?: string;
  fromId?: string;
  /** Missing for a goal kept in the same account: marking done only adds to the goal. */
  toId?: string;
  note: string;
  icon: string;
}

/** A fund's monthly top-up. Older data kept a single plan in settings. */
export const topUpOf = (a: Account, s: Settings): TopUp | undefined => a.topUp ?? (s.emergencyAuto?.toId === a.id ? s.emergencyAuto : undefined);

export function monthlyPlans(data: AppData): MonthlyPlan[] {
  const out: MonthlyPlan[] = [];
  const target = safetyNet(data).emergency;
  // Stops once the target is reached; starts again if the fund drops below it.
  const full = target.target > 0 && target.amount >= target.target;
  const balances = data.accounts.some((a) => a.topUp?.until) ? computeBalances(data.accounts, data.transactions) : {};
  for (const fund of data.accounts) {
    const t = !fund.archived ? topUpOf(fund, data.settings) : undefined;
    // A refill stops once the account keeps its old amount aside again.
    if (!t || (t.until ? keptAside(fund, balances[fund.id] ?? 0) >= t.until : full)) continue;
    // Refill in the same account: nothing moves, Done keeps more of its balance aside.
    const same = t.fromId === fund.id;
    out.push({ id: `plan-ef-${fund.id}`, ref: { kind: 'emergency', fundId: fund.id }, title: same ? 'Keep aside for emergencies' : 'Emergency fund top-up', amount: t.amount, day: t.day, last: t.last, skipped: t.skipped, since: t.since, fromId: t.fromId, toId: same ? undefined : fund.id, note: 'Emergency fund top-up', icon: 'shield-checkmark-outline' });
  }
  const from = defaultPayAccount(data.accounts);
  const live = (id?: string) => (data.accounts.some((a) => a.id === id && !a.archived) ? id : undefined);
  for (const g of data.goals) {
    if (!g.autoAmount || !g.autoDay || g.saved >= g.target) continue;
    out.push({ id: `plan-goal-${g.id}`, ref: { kind: 'goal', goalId: g.id }, title: `Save for ${g.name}`, amount: g.autoAmount, day: g.autoDay, last: g.lastAuto, skipped: g.autoSkipped, fromId: live(g.fromAccountId) ?? from, toId: g.fromAccountId ? live(g.toAccountId) : undefined, note: `Saving: ${g.name}`, icon: 'flag-outline' });
  }
  for (const f of data.accounts) {
    if (f.archived) continue;
    // index -1: the older single SIP stored on the account
    if (f.sipAmount && f.sipDay) out.push({ id: `plan-sip-${f.id}-old`, ref: { kind: 'sip', fundId: f.id, index: -1 }, title: `SIP · ${f.name}`, amount: f.sipAmount, day: f.sipDay, last: f.sipLast, fromId: from, toId: f.id, note: `${f.name} SIP`, icon: 'trending-up-outline' });
    (f.sips ?? []).forEach((s, i) => out.push({ id: `plan-sip-${f.id}-${i}`, ref: { kind: 'sip', fundId: f.id, index: i }, title: `SIP · ${s.name}`, amount: s.amount, day: s.day, last: s.last, skipped: s.skipped, fromId: from, toId: f.id, note: `${s.name} SIP`, icon: 'trending-up-outline' }));
  }
  return out;
}

/** The month to act on: the latest due date that has passed (older ones count as missed), else the next one. */
export function planDue(day: number, last: string | undefined, on: Date): { date: Date; missed: number } {
  const past = monthlyDueDates(day, last, on);
  if (past.length) return { date: parseDate(past[past.length - 1]), missed: past.length - 1 };
  return { date: last ? addMonths(parseDate(last), 1, day) : clampedDate(on.getFullYear(), on.getMonth(), day), missed: 0 };
}

/** Puts a plan's month back to due (Undo after Mark done or Skip). The caller removes any transfer recorded for it.
 * `added`: what Mark done added to a goal's saved amount (0 for a skip). */
export function planUndo(data: AppData, ref: PlanRef, dueIso: string, added = 0): { settings?: Partial<Settings>; account?: { id: string; patch: Partial<Account> }; goal?: { id: string; patch: Partial<Goal> } } {
  const due = parseDate(dueIso);
  const prev = toISODate(addMonths(due, -1, due.getDate()));
  if (ref.kind === 'goal') {
    const g = data.goals.find((x) => x.id === ref.goalId);
    return g ? { goal: { id: g.id, patch: { lastAuto: prev, autoSkipped: undefined, ...(added ? { saved: Math.max(0, g.saved - added) } : {}) } } } : {};
  }
  if (ref.kind === 'emergency') {
    const f = data.accounts.find((a) => a.id === ref.fundId);
    const t = f && topUpOf(f, data.settings);
    if (!f || !t) return {};
    return { account: { id: f.id, patch: { topUp: { ...t, last: prev, skipped: undefined }, emergencyKept: Math.max(0, (f.emergencyKept ?? 0) - added) } }, ...(f.topUp ? {} : { settings: { emergencyAuto: undefined } }) };
  }
  const fund = data.accounts.find((a) => a.id === ref.fundId);
  if (!fund) return {};
  if (ref.index < 0) return { account: { id: fund.id, patch: { sipLast: prev } } };
  return { account: { id: fund.id, patch: { sips: (fund.sips ?? []).map((s, i) => (i === ref.index ? { ...s, last: prev, skipped: undefined } : s)) } } };
}

/** Marks a month done or skipped (and any missed months before it). */
export function planHandled(data: AppData, ref: PlanRef, dueIso: string, skip = false, amount = 0): { settings?: Partial<Settings>; account?: { id: string; patch: Partial<Account> }; goal?: { id: string; patch: Partial<Goal> } } {
  if (ref.kind === 'goal') {
    const g = data.goals.find((x) => x.id === ref.goalId);
    return g ? { goal: { id: g.id, patch: { lastAuto: dueIso, autoSkipped: skip ? dueIso : undefined, ...(skip || !amount ? {} : { saved: Math.min(g.target, g.saved + amount) }) } } } : {};
  }
  if (ref.kind === 'emergency') {
    const f = data.accounts.find((a) => a.id === ref.fundId);
    const t = f && topUpOf(f, data.settings);
    if (!f || !t) return {};
    const topUp = { ...t, last: dueIso, skipped: skip ? dueIso : undefined };
    // What was moved in (or set aside in the same account) is kept aside for emergencies.
    return { account: { id: f.id, patch: { topUp, ...(skip ? {} : { emergencyKept: (f.emergencyKept ?? 0) + amount }) } }, ...(f.topUp ? {} : { settings: { emergencyAuto: undefined } }) };
  }
  const fund = data.accounts.find((a) => a.id === ref.fundId);
  if (!fund) return {};
  // shortcut: the older single SIP can't remember a skip (shows as done); it becomes a SIP list when the account is edited.
  if (ref.index < 0) return { account: { id: fund.id, patch: { sipLast: dueIso } } };
  return { account: { id: fund.id, patch: { sips: (fund.sips ?? []).map((s, i) => (i === ref.index ? { ...s, last: dueIso, skipped: skip ? dueIso : undefined } : s)) } } };
}
