import { addMonths, clampedDate, parseDate, toISODate } from './dates';
import { defaultPayAccount, monthlyDueDates } from './payments';
import { safetyNet } from './safetyNet';
import type { Account, AppData, Goal, Settings } from './types';

/** Monthly transfers you plan to make yourself: emergency fund top-ups, SIPs and goal savings. Nothing is recorded until you mark it done. */
export type PlanRef = { kind: 'emergency' } | { kind: 'sip'; fundId: string; index: number } | { kind: 'goal'; goalId: string };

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
  fromId?: string;
  /** Missing for a goal kept in the same account: marking done only adds to the goal. */
  toId?: string;
  note: string;
  icon: string;
}

export function monthlyPlans(data: AppData): MonthlyPlan[] {
  const out: MonthlyPlan[] = [];
  const auto = data.settings.emergencyAuto;
  const fund = data.accounts.find((a) => a.id === auto?.toId && !a.archived);
  const target = safetyNet(data).emergency;
  // Stops once the target is reached; starts again if the fund drops below it.
  if (auto && fund && !(target.target > 0 && target.amount >= target.target)) {
    out.push({ id: 'plan-ef', ref: { kind: 'emergency' }, title: 'Emergency fund top-up', amount: auto.amount, day: auto.day, last: auto.last, skipped: auto.skipped, fromId: auto.fromId, toId: fund.id, note: 'Emergency fund top-up', icon: 'shield-checkmark-outline' });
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

/** Puts a SIP month back to due (Undo after Mark done or Skip). The caller removes any transfer recorded for it. */
export function planUndo(data: AppData, ref: PlanRef, dueIso: string): { account?: { id: string; patch: Partial<Account> } } {
  if (ref.kind !== 'sip') return {};
  const fund = data.accounts.find((a) => a.id === ref.fundId);
  if (!fund) return {};
  const due = parseDate(dueIso);
  const prev = toISODate(addMonths(due, -1, due.getDate()));
  if (ref.index < 0) return { account: { id: fund.id, patch: { sipLast: prev } } };
  return { account: { id: fund.id, patch: { sips: (fund.sips ?? []).map((s, i) => (i === ref.index ? { ...s, last: prev, skipped: undefined } : s)) } } };
}

/** Marks a month done or skipped (and any missed months before it). */
export function planHandled(data: AppData, ref: PlanRef, dueIso: string, skip = false, amount = 0): { settings?: Partial<Settings>; account?: { id: string; patch: Partial<Account> }; goal?: { id: string; patch: Partial<Goal> } } {
  if (ref.kind === 'goal') {
    const g = data.goals.find((x) => x.id === ref.goalId);
    return g ? { goal: { id: g.id, patch: { lastAuto: dueIso, autoSkipped: skip ? dueIso : undefined, ...(skip ? {} : { saved: Math.min(g.target, g.saved + amount) }) } } } : {};
  }
  if (ref.kind === 'emergency') return data.settings.emergencyAuto ? { settings: { emergencyAuto: { ...data.settings.emergencyAuto, last: dueIso, skipped: skip ? dueIso : undefined } } } : {};
  const fund = data.accounts.find((a) => a.id === ref.fundId);
  if (!fund) return {};
  // shortcut: the older single SIP can't remember a skip (shows as done); it becomes a SIP list when the account is edited.
  if (ref.index < 0) return { account: { id: fund.id, patch: { sipLast: dueIso } } };
  return { account: { id: fund.id, patch: { sips: (fund.sips ?? []).map((s, i) => (i === ref.index ? { ...s, last: dueIso, skipped: skip ? dueIso : undefined } : s)) } } };
}
