import { diffDays, parseDate, toISODate } from './dates';
import type { Goal, Transaction } from './types';

/** What a transaction adds to (or takes off) its goal. */
export const goalEffect = (t: Transaction) => (t.goalId ? (t.goalOut ? -t.amount : t.amount) : 0);

const byGoal = (txns: Transaction[]) => {
  const m = new Map<string, number>();
  for (const t of txns) if (t.goalId) m.set(t.goalId, (m.get(t.goalId) ?? 0) + goalEffect(t));
  return m;
};

/** Goals after transactions change: each goal moves by what its linked transactions changed. Null when nothing changed. */
export function syncGoals(goals: Goal[], before: Transaction[], after: Transaction[]): Goal[] | null {
  if (!goals.length) return null;
  const a = byGoal(before);
  const b = byGoal(after);
  let changed = false;
  const next = goals.map((g) => {
    const delta = (b.get(g.id) ?? 0) - (a.get(g.id) ?? 0);
    if (!delta) return g;
    changed = true;
    return { ...g, saved: Math.max(0, Math.round((g.saved + delta) * 100) / 100) };
  });
  return changed ? next : null;
}

export interface GoalEntry {
  id: string;
  date: string;
  /** + saved, − taken out or used */
  amount: number;
  label: string;
  /** Linked transaction (open / delete it in Transactions) */
  txnId?: string;
  /** "Just count it" entry stored on the goal */
  countedId?: string;
}

/** Everything that makes up a goal's saved amount, newest first. Older amounts with no record show as one "counted earlier" line. */
export function goalHistory(g: Goal, txns: Transaction[], accountName: (id?: string) => string | undefined): GoalEntry[] {
  const linked: GoalEntry[] = txns
    .filter((t) => t.goalId === g.id)
    .map((t) => ({
      id: t.id,
      date: t.date,
      amount: goalEffect(t),
      txnId: t.id,
      label: t.type === 'expense' ? `Used · ${t.merchant || t.note || 'spent'}` : [accountName(t.accountId), accountName(t.toAccountId)].filter(Boolean).join(' → ') || 'Transfer',
    }));
  const counted: GoalEntry[] = (g.counted ?? []).map((c) => ({ id: c.id, date: c.date, amount: c.amount, countedId: c.id, label: c.amount < 0 ? 'Taken off (counted only)' : 'Counted only' }));
  const list = [...linked, ...counted].sort((x, y) => y.date.localeCompare(x.date));
  const earlier = Math.round((g.saved - list.reduce((s, e) => s + e.amount, 0)) * 100) / 100;
  if (earlier > 0) list.push({ id: `earlier-${g.id}`, date: '', amount: earlier, label: 'Counted earlier' });
  return list;
}

export interface GoalPace {
  /** Where the goal should be today if saved evenly from its start to the deadline */
  expected: number;
  /** saved − expected: + ahead, − behind */
  gap: number;
  /** To save each month from now to make the deadline */
  perMonth: number;
  /** 0–1 marker position on the progress bar */
  mark: number;
}

/** On-track check for a goal with a deadline and a known start. */
export function goalPace(g: Goal, on: Date): GoalPace | null {
  if (!g.deadline || !g.createdOn || g.usedOn || g.saved >= g.target) return null;
  const total = diffDays(parseDate(g.deadline), parseDate(g.createdOn));
  if (total <= 0) return null;
  const done = Math.min(total, Math.max(0, diffDays(on, parseDate(g.createdOn))));
  const expected = Math.round((g.target * done) / total);
  const monthsLeft = Math.max(1, diffDays(parseDate(g.deadline), on) / 30.44);
  return { expected, gap: Math.round(g.saved - expected), perMonth: Math.round(Math.max(0, g.target - g.saved) / monthsLeft), mark: done / total };
}

/** Quick-start goals. `emergency` is filled in from the family's own monthly spending. */
export const GOAL_STARTS: { key: string; name: string; icon: string; hint: string }[] = [
  { key: 'emergency', name: 'Emergency fund', icon: '☂️', hint: '6 × your monthly spending' },
  { key: 'school', name: 'School fees', icon: '🎓', hint: 'Next term or year' },
  { key: 'vacation', name: 'Family vacation', icon: '🏖', hint: 'Set amount and date' },
  { key: 'car', name: 'Car down payment', icon: '🚗', hint: 'About 20% of the price' },
  { key: 'wedding', name: 'Wedding', icon: '💍', hint: 'Set amount and date' },
  { key: 'hajj', name: 'Hajj / Umrah', icon: '🕋', hint: 'Set amount and date' },
  { key: 'gold', name: 'Gold', icon: '🪙', hint: 'Amount to buy' },
  { key: 'home', name: 'Home deposit', icon: '🏠', hint: 'Set amount and date' },
];

export const todayIso = () => toISODate(new Date());
