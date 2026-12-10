import type { Bill, DocumentRecord } from './types';

/** Free-plan limits for scans and voice entries, counted per calendar month. */
export const FREE_MONTHLY = 10;
/** Free plan: Transactions shows this many spending cycles (the current one included). */
export const FREE_HISTORY_CYCLES = 3;

/** Free plan: bills & reminders and document reminders tracked at a time. Existing ones keep working past the limit. */
export const FREE_BILLS = 5;
export const FREE_DOCUMENTS = 5;

/** Bills using a free slot: a one-time bill that's been paid doesn't. */
export const activeBills = (bills: Bill[]) => bills.filter((b) => !(b.frequency === 'once' && b.lastPaid)).length;

/** Documents using a free slot: expired ones don't (their renewal reminder has already gone out). */
export const activeDocuments = (docs: DocumentRecord[], today: string) => docs.filter((d) => !d.expiryDate || d.expiryDate >= today).length;

/** SHA-256 of `familyfin-dev:<CODE>`; only the fingerprint ships, never the code. A new code each release. */
export const DEV_CODE_HASH = '0c5d20d6c9bc7136f6df2d40d48127ac8fdafdb4b12903132f7074f91ea025a7';

/** Premium from a developer code that is no longer current (not bought: no plan). Store purchases are never touched. */
export const staleDevUnlock = (s: { premium: boolean; premiumPlan?: string; devUnlock?: string }) => s.premium && !s.premiumPlan && s.devUnlock !== DEV_CODE_HASH;

/** Screens that need Premium. */
export const PREMIUM_ROUTES = ['/family', '/vault', '/investments', '/policies', '/remittance', '/events', '/reports', '/year', '/challenges', '/debts', '/afford', '/import'];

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
