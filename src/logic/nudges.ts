import { monthlyTotals, spreadTxns } from './analytics';
import { loggingStreak } from './autofill';
import { currentCycleKey, cycleBounds, diffDays, parseDate, shiftMonthKey, toISODate } from './dates';
import type { AppData } from './types';

export interface Nudge {
  id: string;
  emoji: string;
  title: string;
  text: string;
  cta: string;
}

/** Days after dismissing one reminder before another may show (the trial-ending one always shows). */
export const NUDGE_GAP_DAYS = 7;

/**
 * At most one gentle Premium reminder for Home, picked by what just happened:
 * the trial ending, a 30-day logging streak, a better month, a new cycle, or the money FamilyFin saved this year.
 * Each shows once (once per cycle or month for the repeating ones), and dismissing one quiets the others for a week.
 */
export function upgradeNudge(data: AppData, on: Date, saved: number, money: (n: number) => string): Nudge | null {
  const s = data.settings;
  const seen = new Set(s.nudgesSeen ?? []);
  const today = toISODate(on);

  // A trial user (Premium on, trial ending soon): what they'd lose, 2 days before the first payment.
  if (s.trialEndsAt) {
    const left = diffDays(parseDate(s.trialEndsAt), on);
    const id = `trial-${s.trialEndsAt}`;
    if (left >= 0 && left <= 2 && !seen.has(id)) {
      return { id, emoji: '⏳', title: `Your free trial ends in ${left === 0 ? 'less than a day' : `${left} day${left === 1 ? '' : 's'}`}`, text: 'Keep Money Vault, full Reports, unlimited scans and bills. Do nothing to stay on Premium, or cancel any time in your phone’s app store.', cta: 'See my plan' };
    }
  }
  if (s.premium) return null;
  // The one-time trial offer (a week after the first entry) shows on its own first.
  if (!s.trialOfferSeen) return null;
  if (s.nudgeSeenAt && diffDays(on, parseDate(s.nudgeSeenAt)) < NUDGE_GAP_DAYS) return null;

  const sd = s.cycleStartDay ?? 1;
  const key = currentCycleKey(on, sd);
  const candidates: Nudge[] = [];
  if (loggingStreak(data.transactions, today) >= 30) {
    candidates.push({ id: 'streak30', emoji: '🎉', title: '30 days in a row!', text: 'You’ve logged every day for a month. That’s a real habit. Unlock everything FamilyFin can do with Premium.', cta: 'Try free' });
  }
  const [before, last] = monthlyTotals(spreadTxns(data.transactions), shiftMonthKey(key, -1), 2, sd);
  if (before.expense > 0 && last.expense > 0 && last.expense < before.expense) {
    candidates.push({ id: `good-${last.key}`, emoji: '👏', title: `You spent ${money(before.expense - last.expense)} less last month`, text: 'See exactly where with 6- and 12-month Insights and full Reports in Premium.', cta: 'See Premium' });
  }
  if (diffDays(on, cycleBounds(key, sd).start) < 3) {
    candidates.push({ id: `payday-${key}`, emoji: '🌱', title: 'New month, fresh start', text: 'Plan it well: Premium keeps money aside for bills that come every few months, and shows your trends over the year.', cta: 'See Premium' });
  }
  if (saved > 0) {
    candidates.push({ id: `value-${today.slice(0, 7)}`, emoji: '💰', title: `FamilyFin saved you ${money(saved)} this year`, text: 'From card rewards, interest-free days and budgets you kept. Premium costs less than that. Try it free for 7 days.', cta: 'Try free' });
  }
  return candidates.find((n) => !seen.has(n.id)) ?? null;
}

/** Settings after dismissing (or acting on) a reminder. */
export const dismissNudge = (data: AppData, id: string, on: Date) => ({
  nudgesSeen: [...(data.settings.nudgesSeen ?? []), id].slice(-40),
  nudgeSeenAt: id.startsWith('trial-') ? data.settings.nudgeSeenAt : toISODate(on),
});

/**
 * Home reminder when nothing protects the data: no backup (Drive or file) in 30 days,
 * or never backed up after 2 weeks of entries. Needs 20+ entries; "Later" quiets it for 14 days.
 */
export function backupNudge(data: AppData, on: Date): { title: string; text: string } | null {
  const s = data.settings;
  if (data.demo || data.transactions.length < 20) return null;
  if (s.backupNudgeAt && diffDays(on, parseDate(s.backupNudgeAt)) < 14) return null;
  const last = [data.google?.lastBackup, s.lastFileBackup, s.lastICloudBackup].filter((x): x is string => !!x).sort().pop();
  if (!last) {
    const first = data.transactions.reduce((m, t) => (t.date < m ? t.date : m), toISODate(on));
    if (diffDays(on, parseDate(first)) < 14) return null;
    return { title: 'Your data is only on this phone', text: 'Back up to your Google Drive or save a backup file, so a lost phone doesn’t mean lost records.' };
  }
  const days = diffDays(on, new Date(last));
  if (days < 30) return null;
  const since = data.transactions.filter((t) => t.date > toISODate(new Date(last))).length;
  return {
    title: `Last backup was ${days} days ago`,
    text: `${since ? `You’ve added ${since} entr${since === 1 ? 'y' : 'ies'} since then. ` : ''}If this phone is lost, they’re gone. A backup takes a few seconds.`,
  };
}
