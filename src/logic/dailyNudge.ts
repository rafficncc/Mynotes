import { toISODate } from './dates';

export const DEFAULT_DAILY_HOUR = 21;

/**
 * Evening "add today's expenses" reminders for the next few days. Today is skipped once something
 * was added for today (or the time has passed); after 3 quiet days the text becomes a catch-up.
 */
export function dailyNudges(entryDates: string[], now: Date, hour = DEFAULT_DAILY_HOUR, days = 3) {
  const today = toISODate(now);
  const last = entryDates.filter((d) => d <= today).sort().at(-1);
  const lastMs = last ? new Date(`${last}T00:00:00`).getTime() : null;
  const out: { at: Date; title: string; body: string }[] = [];
  for (let i = 0; i < days; i++) {
    const at = new Date(now);
    at.setDate(at.getDate() + i);
    at.setHours(hour, 0, 0, 0);
    if (i === 0 && (at <= now || last === today)) continue;
    const day = new Date(at);
    day.setHours(0, 0, 0, 0);
    const quiet = lastMs === null ? 0 : Math.round((day.getTime() - lastMs) / 86_400_000);
    out.push(
      quiet >= 3
        ? { at, title: 'Catch up on the last few days 🗓️', body: `Nothing added for ${quiet} days. It only takes a minute, and your Safe to spend stays right.` }
        : { at, title: 'Spent anything today? 📝', body: 'Add it in 10 seconds: type it, scan the bill or just say it.' },
    );
  }
  return out;
}
