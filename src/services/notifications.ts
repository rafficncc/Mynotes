import { unsentSpends } from '../logic/familySync';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { upcomingReminders, type ScheduledReminder } from '../logic/actions';
import { twoCurrency, viewFor } from '../logic/currencyView';
import { weeklySummary } from '../logic/reports';
import { dailyNudges } from '../logic/dailyNudge';
import { currentCycleKey, cycleBounds, shiftMonthKey } from '../logic/dates';
import type { AppData } from '../logic/types';

export const DEFAULT_REMINDER_HOUR = 9;
const LATE_KEY = 'familyfin-late-reminders';
const MAX_SCHEDULED = 57; // iOS allows 64 pending local notifications; leaves room for summaries and 3 daily reminders

let handlerSet = false;
function ensureHandler() {
  if (handlerSet || Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  handlerSet = true;
}

export const notificationsSupported = Platform.OS !== 'web';

export async function requestReminderPermission(): Promise<boolean> {
  if (!notificationsSupported) return false;
  ensureHandler();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/**
 * Replaces all scheduled reminders with fresh ones for the next 90 days
 * (bills, EMIs, card dues, document expiries) at the chosen reminder hour (9 AM by default).
 */
/** `data` is everything stored (all currencies); `fmt` formats an amount in a given currency. */
export async function syncReminders(data: AppData, fmt: (n: number, code: string) => string): Promise<number> {
  const codes = twoCurrency(data.settings) ? [data.settings.currencyCode, data.settings.homeCurrency!] : [data.settings.currencyCode];
  const money = (n: number) => fmt(n, data.settings.currencyCode);
  if (!notificationsSupported) return 0;
  ensureHandler();
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!data.settings.notificationsEnabled) return 0;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return 0;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', { name: 'Payment & renewal reminders', importance: AndroidImportance.HIGH });
  }
  const now = Date.now();
  const today = new Date().toDateString();
  // Reminders for today whose time already passed go out once, a minute from now.
  let late: { day: string; ids: string[] } = { day: today, ids: [] };
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(LATE_KEY)) ?? 'null');
    if (saved?.day === today) late = saved;
  } catch {
    // start a fresh list for today
  }
  let count = 0;
  // Each currency's bills and EMIs with its own symbol; reminders not tied to money (documents…) appear once.
  const all = new Map<string, ScheduledReminder>();
  for (const code of codes) for (const r of upcomingReminders(viewFor(data, code), new Date(), 90, (n) => fmt(n, code))) if (!all.has(r.id)) all.set(r.id, r);
  for (const r of [...all.values()].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const at = new Date(r.date);
    at.setHours(data.settings.reminderHour ?? DEFAULT_REMINDER_HOUR, 0, 0, 0);
    if (at.getTime() <= now) {
      if (at.toDateString() !== today || late.ids.includes(r.id)) continue;
      late.ids.push(r.id);
      at.setTime(now + 60_000);
    }
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body, data: { route: '/actions' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'reminders' },
    });
    if (++count >= MAX_SCHEDULED) break;
  }
  await AsyncStorage.setItem(LATE_KEY, JSON.stringify(late)).catch(() => undefined);
  // Evening reminder to add the day's spending; today's is dropped once something is added for today.
  if (data.settings.dailyReminder !== false) {
    for (const n of dailyNudges(data.transactions.map((t) => t.date), new Date(), data.settings.dailyReminderHour)) {
      await Notifications.scheduleNotificationAsync({
        content: { title: n.title, body: n.body, data: { route: '/add?type=expense' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: 'reminders' },
      });
    }
  }
  // Weekly summary every Sunday 7 PM. Re-scheduled on every data change, so the numbers stay current.
  if (data.settings.weeklySummary !== false) {
    const sunday = new Date();
    sunday.setDate(sunday.getDate() + ((7 - sunday.getDay()) % 7));
    sunday.setHours(19, 0, 0, 0);
    if (sunday.getTime() <= now) sunday.setDate(sunday.getDate() + 7);
    const w = weeklySummary(viewFor(data, data.settings.currencyCode).transactions, sunday);
    const trend = w.pct === null ? '' : w.pct <= 0 ? ` – ${-w.pct}% less than last week 👏` : ` – ${w.pct}% more than last week`;
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Your week in FamilyFin', body: `You spent ${money(w.spent)} this week${trend}.`, data: { route: '/reports' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: sunday, channelId: 'reminders' },
    });
  }
  // Family group: Sunday 8 PM nudge to send this phone's new spends to the others (only when there are some).
  const meId = data.settings.currentMemberId;
  const unsent = data.group && meId ? unsentSpends(data, meId) : { count: 0 };
  if (unsent.count) {
    const sunday = new Date();
    sunday.setDate(sunday.getDate() + ((7 - sunday.getDay()) % 7));
    sunday.setHours(20, 0, 0, 0);
    if (sunday.getTime() <= now) sunday.setDate(sunday.getDate() + 7);
    const others = data.members.filter((m) => m.id !== meId);
    const to = others.length === 1 ? others[0].name : 'your family';
    await Notifications.scheduleNotificationAsync({
      content: { title: 'FamilyFin', body: `📤 You have ${unsent.count} spend${unsent.count === 1 ? '' : 's'} ${to} hasn’t seen. Tap to send.`, data: { route: '/family' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: sunday, channelId: 'reminders' },
    });
  }
  // Monthly summary on the 2nd morning of each cycle. Useful news only; any Premium offer stays inside the app.
  if (data.settings.monthlySummary !== false) {
    const sd = data.settings.cycleStartDay ?? 1;
    const next = cycleBounds(shiftMonthKey(currentCycleKey(new Date(), sd), 1), sd).start;
    next.setDate(next.getDate() + 1);
    next.setHours(10, 0, 0, 0);
    const finished = currentCycleKey(new Date(), sd);
    await Notifications.scheduleNotificationAsync({
      content: { title: `Your ${monthName(finished)} money summary is ready`, body: 'See what came in, what went out and where it went. Tap to open Insights.', data: { route: '/insights?range=last' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: next, channelId: 'reminders' },
    });
  }
  return count;
}

const monthName = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleString('en', { month: 'long' });

/** Opens the screen a tapped notification points to (its `route`), once per notification. Phones only. */
export function useNotificationRouting() {
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!notificationsSupported) return;
    const open = (r: Notifications.NotificationResponse | null) => {
      const id = r?.notification.request.identifier;
      const route = r?.notification.request.content.data?.route;
      if (!id || id === handled.current || typeof route !== 'string') return;
      handled.current = id;
      router.push(route as Href);
    };
    // Opened by tapping a notification while the app was closed, or tapped while it's running.
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}
