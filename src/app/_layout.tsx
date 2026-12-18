import Constants from 'expo-constants';
import { ownedPlan } from '../services/purchases';
import { staleDevUnlock } from '../logic/premium';
import * as QuickActions from 'expo-quick-actions';
import { t } from '../i18n';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useEffect, useRef } from 'react';
import { DialogHost } from '../components/Dialog';
import { CrashScreen } from '../components/CrashScreen';
import { runAutoBackup } from '../components/GoogleBackup';
import { runICloudBackup } from '../services/icloud';
import { LockGate } from '../components/LockScreen';
import { ToastHost } from '../components/Toast';
import { BadgeCelebration } from '../components/BadgeCelebration';
import { dueCardEmiSpends } from '../logic/payments';
import { deletePhoto } from '../services/billPhotos';
import { syncReminders } from '../services/notifications';
import { useAllData, useCurrencies } from '../store/hooks';
import { useHydrated } from '../store/useHydrated';
import { useStore } from '../store/useStore';
import { REVIEW_MIN_TXNS } from '../logic/reviewAsk';
import { maybeAskReview } from '../services/review';
import { colors, isDark } from '../theme';

const base = isDark ? DarkTheme : DefaultTheme;
const navTheme = { ...base, colors: { ...base.colors, primary: colors.primary, background: colors.bg, card: colors.card, text: colors.text, border: colors.border } };

/** Re-schedules phone reminders shortly after any change to bills, EMIs, cards or documents. */
/** Runs once after data loads: empties old recycle-bin items. */
function StartupTasks() {
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated) return;
    QuickActions.setItems([
      { id: 'voice', title: 'Voice expense', icon: Platform.OS === 'ios' ? 'symbol:mic' : null, params: { href: '/voice' } },
      { id: 'scan', title: t('Scan a bill'), icon: Platform.OS === 'ios' ? 'symbol:doc.viewfinder' : null, params: { href: '/scan' } },
      { id: 'add', title: 'Add expense', icon: Platform.OS === 'ios' ? 'add' : null, params: { href: '/add?type=expense' } },
    ]).catch(() => undefined);
    // Premium daily Google Drive backup: on open, and each time the app goes to the background
    // and iPhone Premium iCloud backup, the same way
    runAutoBackup();
    runICloudBackup();
    const bg = AppState.addEventListener('change', (st) => {
      if (st !== 'background') return;
      runAutoBackup();
      runICloudBackup();
    });
    // The 24-hour welcome offer starts once, the first time the app is opened.
    if (!useStore.getState().settings.welcomeOfferStart) useStore.getState().updateSettings({ welcomeOfferStart: new Date().toISOString() });
    // Web preview only (flag set by the preview build script): always open with Premium on, even with older saved data.
    if (process.env.EXPO_PUBLIC_PREVIEW_PREMIUM === '1' && !useStore.getState().settings.premium) useStore.getState().updateSettings({ premium: true });
    // Store builds: Premium from an old developer code ends once a new code ships (a real purchase comes back just below).
    if (Constants.expoConfig?.extra?.allowTestUnlock === false && staleDevUnlock(useStore.getState().settings)) useStore.getState().updateSettings({ premium: false, devUnlock: undefined });
    // Monthly and yearly plans end when not renewed; a reinstall gets Premium back from the store.
    ownedPlan().then((owned) => {
      const st = useStore.getState();
      if (owned === 'none' && (st.settings.premiumPlan === 'yearly' || st.settings.premiumPlan === 'monthly')) st.updateSettings({ premium: false, premiumPlan: undefined });
      else if (owned && owned !== 'none' && !st.settings.premium) st.updateSettings({ premium: true, premiumPlan: owned });
    });
    const cutoff = Date.now() - 30 * 86400000;
    useStore.getState().trash.filter((t) => new Date(t.deletedAt ?? 0).getTime() < cutoff).forEach((t) => deletePhoto(t.photoUri));
    useStore.getState().purgeTrash();
    // Running card EMIs: each instalment billed to the card counts as spending in its month
    dueCardEmiSpends(useStore.getState().emis, useStore.getState().transactions, new Date()).forEach((t) => useStore.getState().addTransaction(t));
    // EMIs, SIPs, emergency top-ups and goal savings are never recorded by themselves: they wait on the Actions tab to be marked done.
    return () => {
      bg.remove();
    };
  }, [hydrated]);
  return null;
}

// Ask for a Play review at happy moments: reaching 10+ transactions, or a savings goal reached.
function ReviewTrigger() {
  const hydrated = useHydrated();
  const txns = useStore((s) => s.transactions.length);
  const goalsDone = useStore((s) => s.goals.filter((g) => g.target > 0 && g.saved >= g.target).length);
  const prev = useRef<{ txns: number; goalsDone: number } | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    const p = prev.current;
    prev.current = { txns, goalsDone };
    if (!p) return; // first render after launch is not a moment
    const happy = (txns === p.txns + 1 && txns >= REVIEW_MIN_TXNS) || goalsDone > p.goalsDone;
    if (!happy) return;
    const id = setTimeout(() => maybeAskReview().catch(() => undefined), 1800); // after the "saved" animation
    return () => clearTimeout(id);
  }, [hydrated, txns, goalsDone]);
  return null;
}

function ReminderSync() {
  const data = useAllData();
  const { fmt } = useCurrencies();
  const hydrated = useHydrated();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    QuickActions.setItems([
      { id: 'voice', title: 'Voice expense', icon: Platform.OS === 'ios' ? 'symbol:mic' : null, params: { href: '/voice' } },
      { id: 'scan', title: t('Scan a bill'), icon: Platform.OS === 'ios' ? 'symbol:doc.viewfinder' : null, params: { href: '/scan' } },
      { id: 'add', title: 'Add expense', icon: Platform.OS === 'ios' ? 'add' : null, params: { href: '/add?type=expense' } },
    ]).catch(() => undefined);
    if (timer.current) clearTimeout(timer.current);
    // During a demo the real reminders stay as they were; sample bills never notify.
    if (data.demo) return;
    timer.current = setTimeout(() => {
      syncReminders(data, fmt).catch(() => undefined);
    }, 1500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [hydrated, data.bills, data.emis, data.documents, data.accounts, data.transactions, data.settings.notificationsEnabled, data.settings.weeklySummary, data.settings.dailyReminder, data.settings.dailyReminderHour, data.settings.reminderHour, data.settings.homeCurrency, data.policies, data.vehicles, data.demo]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const screens: [string, string, boolean?][] = [
  ['accounts', t('Accounts')],
  ['account', t('Account')],
  ['policy', t('Policy')],
  ['budgets', 'Budgets'],
  ['goals', t('Savings goals')],
  ['family', t('Family & allowances')],
  ['bills', t('Bills & reminders')],
  ['emis', t('EMIs & instalments')],
  ['emi', 'EMI details'],
  ['documents', t('Document expiry')],
  ['categories', t('Categories')],
  ['simulator', t('Cut-back simulator')],
  ['settings', 'Settings'],
  ['backup', 'Backup & restore'],
  ['premium', 'FamilyFin Premium', true],
  ['trash', t('Recycle bin')],
  ['people', t('Lend & borrow')],
  ['person', t('Lend & borrow')],
  ['remittance', t('Money sent home')],
  ['events', t('Events & trips')],
  ['policies', t('Insurance policies')],
  ['investments', t('Investments')],
  ['vault', t('Money vault')],
  ['prepay', t('Loan prepayment')],
  ['afford', 'Can I afford it?'],
  ['week', 'Where did it go?'],
  ['split', 'Who pays what'],
  ['split-bill', 'Split bill'],
  ['bug', 'Report a bug'],
  ['import', 'Import from CSV or Excel'],
  ['statement-review', 'Review statement'],
  ['hold', 'Money in hand'],
  ['emergency', 'Emergency fund'],
  ['debts', t('Debt payoff planner')],
  ['reports', t('Reports')],
  ['year', t('Year in review')],
  ['challenges', t('Challenges & badges')],
  ['voice', t('Describe it')],
  ['security', t('Security & privacy')],
];

/** Any screen that throws shows the safety screen instead of closing the app. */
export const ErrorBoundary = CrashScreen;

export default function RootLayout() {
  return (
    <KeyboardProvider>
    <ThemeProvider value={navTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ReminderSync />
      <ReviewTrigger />
      <StartupTasks />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: colors.bg },
          // iPhone shows the previous screen's name by the back arrow, which here is "(tabs)"; arrow only, like Android.
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="add" options={{ presentation: 'modal', title: t('Add transaction') }} />
        <Stack.Screen name="scan" options={{ presentation: 'modal', title: t('Scan a bill') }} />
        <Stack.Screen name="account-form" options={{ presentation: 'modal', title: 'Account' }} />
        <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
        {screens.map(([name, title, modal]) => (
          <Stack.Screen key={name} name={name} options={{ title, presentation: modal ? 'modal' : undefined }} />
        ))}
      </Stack>
      <ToastHost />
      <BadgeCelebration />
      <LockGate />
      <DialogHost />
    </ThemeProvider>
    </KeyboardProvider>
  );
}
