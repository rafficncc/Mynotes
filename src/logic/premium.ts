/** Free-plan limits for scans and voice entries, counted per calendar month. */
export const FREE_MONTHLY = 10;
/** Free plan: Transactions shows this many spending cycles (the current one included). */
export const FREE_HISTORY_CYCLES = 3;

/** Screens that need Premium. */
export const PREMIUM_ROUTES = ['/family', '/vault', '/investments', '/policies', '/remittance', '/events', '/reports', '/year', '/challenges', '/debts', '/afford'];

export type UseKind = 'scans' | 'voice';
export type Usage = { month: string; scans: number; voice: number };

const monthOf = (on: Date) => `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}`;

/** Free uses left this month; counters reset when the month changes. */
export function usesLeft(usage: Usage | undefined, kind: UseKind, on: Date): number {
  const used = usage?.month === monthOf(on) ? usage[kind] : 0;
  return Math.max(0, FREE_MONTHLY - used);
}

export function countUse(usage: Usage | undefined, kind: UseKind, on: Date): Usage {
  const base = usage?.month === monthOf(on) ? usage : { month: monthOf(on), scans: 0, voice: 0 };
  return { ...base, [kind]: base[kind] + 1 };
}
