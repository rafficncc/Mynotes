import { diffDays, parseDate } from './dates';

export type GroupBy = 'day' | 'week' | 'month';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Monday of the week the date falls in. */
const weekStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

/**
 * The group a transaction date belongs to, newest first: "This week", "Last week", "2 weeks ago", "3 weeks ago",
 * then whole months; or calendar months ("This month", "November"). The key sorts groups newest first.
 */
export function groupOf(iso: string, by: Exclude<GroupBy, 'day'>, today: Date = new Date()): { key: string; title: string } {
  const d = parseDate(iso);
  const month = () => {
    const same = d.getFullYear() === today.getFullYear();
    if (same && d.getMonth() === today.getMonth() && by === 'month') return { key: `m-${iso.slice(0, 7)}`, title: 'This month' };
    return { key: `m-${iso.slice(0, 7)}`, title: `${MONTHS[d.getMonth()]}${same ? '' : ` ${d.getFullYear()}`}` };
  };
  if (by === 'month') return month();
  const weeks = Math.round(diffDays(weekStart(today), weekStart(d)) / 7);
  if (weeks < 0) return { key: 'w-upcoming', title: 'Upcoming' };
  if (weeks <= 3) return { key: `w-${weeks}`, title: ['This week', 'Last week', '2 weeks ago', '3 weeks ago'][weeks] };
  return month();
}
