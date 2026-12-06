/** One-time welcome offer: 30% off Lifetime Premium for the first 24 hours after the app is first opened. */
export const OFFER_HOURS = 24;
export const OFFER_OFF = 0.3;

/** Milliseconds left on the welcome offer, 0 once it has ended or Premium is owned. */
export function offerLeft(s: { premium?: boolean; welcomeOfferStart?: string }, nowMs: number): number {
  if (s.premium || !s.welcomeOfferStart) return 0;
  const end = new Date(s.welcomeOfferStart).getTime() + OFFER_HOURS * 3_600_000;
  return Number.isFinite(end) ? Math.max(0, end - nowMs) : 0;
}

/** 5025000 → "01:23:45" */
export function countdown(ms: number): string {
  const t = Math.floor(ms / 1000);
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
