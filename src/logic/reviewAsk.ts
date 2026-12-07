// When to show Google Play's in-app review popup. Google never says whether a review was left,
// so every request counts: at most 3, at least 60 days apart, never in the first 3 days.
export const REVIEW_MAX_ASKS = 3;
export const REVIEW_GAP_DAYS = 60;
export const REVIEW_MIN_TXNS = 10;
const DAY = 86_400_000;

export function canAskReview(s: { reviewAsks?: string[]; welcomeOfferStart?: string }, nowMs: number, demo: boolean): boolean {
  if (demo || !s.welcomeOfferStart) return false;
  if (nowMs - Date.parse(s.welcomeOfferStart) < 3 * DAY) return false;
  const asks = s.reviewAsks ?? [];
  if (asks.length >= REVIEW_MAX_ASKS) return false;
  const last = asks.length ? Date.parse(asks[asks.length - 1]) : 0;
  return nowMs - last >= REVIEW_GAP_DAYS * DAY;
}
