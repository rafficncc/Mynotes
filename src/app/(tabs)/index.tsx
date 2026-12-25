import { useOfferLeft, WelcomeOfferCard } from '../../components/WelcomeOffer';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Pressable } from '../../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GradientBg, HERO } from '../../components/GradientBg';
import { CountUp, Grow, Stagger } from '../../components/Motion';
import { AreaChart, BarChart } from '../../components/charts';
import { ask } from '../../components/Dialog';
import { startStoreUpdate, useStoreUpdate } from '../../services/appUpdate';
import { DescribeBar, Icon, Row, type IconName } from '../../components/ui';
import { t } from '../../i18n';
import { expenses, inMonth, incomes, monthlyTotals, paidOff, spendByCategory, spreadTxns, sum } from '../../logic/analytics';
import { computeBalances, computeNetWorth } from '../../logic/balances';
import { generateActions } from '../../logic/actions';
import { monthLabel, shiftMonthKey, toISODate } from '../../logic/dates';
import { personBalances } from '../../logic/money2';
import { netWorthHistory } from '../../logic/reports';
import { savingsThisYear } from '../../logic/savings';
import { safetyNet } from '../../logic/insights';
import { weekStory } from '../../logic/coach';
import { moneyOnHold } from '../../logic/hold';
import { backupNudge, dismissNudge, upgradeNudge } from '../../logic/nudges';
import { DemoBanner } from '../../components/DemoBanner';
import { FamilyInbox } from '../../components/FamilyInbox';
import { useAllData, useAppData, useBalances, useCurrencies, useCycle, useMoney } from '../../store/hooks';
import { CurrencySwitch } from '../../components/CurrencyBits';
import { placeLabel, viewFor } from '../../logic/currencyView';
import { useStore } from '../../store/useStore';
import { colors, isDark } from '../../theme';

/** % change from `prev` to `cur`, or null when there is nothing to compare with. */
// Accents used on the gradient cards, matching the net worth card.

const change = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10 : null);

// Royal navy luxe: one navy colour, gold as the only accent; green/red only for small up/down marks.
const NAVY = HERO; // the net worth card's navy → teal → green
const GOLD = '#C9A54C';
const GOLD_LIGHT = '#FFD978';
const L = isDark
  ? { page: colors.bg, navyText: '#8FD3E0', goldText: GOLD_LIGHT, red: '#FF8A8A', up: '#4ADE80', chip: '#2A2A22' }
  : { page: '#F6F5F1', navyText: '#0E4D64', goldText: '#9A7A2C', red: '#A4262C', up: '#2E7D5B', chip: '#F4EEDD' };
const card = { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: isDark ? colors.border : '#ECE8DE' } as const;
const goldTop = { borderTopWidth: 2, borderTopColor: GOLD } as const;

// Tapping + on Home opens this menu (no long-press).
const ADD_MENU: { label: string; icon: IconName; color: string; href: Href }[] = [
  { label: 'Expense', icon: 'remove', color: '#D9534F', href: '/add?type=expense' },
  { label: 'Income', icon: 'add', color: '#2E9E6A', href: '/add?type=income' },
  { label: 'Transfer', icon: 'swap-horizontal', color: '#3B7DD8', href: '/add?type=transfer' },
  { label: 'Scan a bill', icon: 'scan-outline', color: '#8A5CD0', href: '/scan' },
  { label: 'Account', icon: 'wallet-outline', color: GOLD, href: '/account-form' },
];

export default function Home() {
  const [addOpen, setAddOpen] = useState(false);
  const data = useAppData();
  const hidden = !!data.settings.hideAmounts;
  const updateSettings = useStore((s) => s.updateSettings);
  const balances = useBalances();
  const { money, compact } = useMoney();
  const cx = useCurrencies();
  const all = useAllData();
  // Life cover is kept per currency too: the other side's cover is shown under this one
  const coverCode = cx.two ? (cx.view === cx.main ? cx.home! : cx.main) : null;
  const otherCover = coverCode ? safetyNet(viewFor(all, coverCode), new Date()).protection.cover : 0;
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const chartW = Math.min(width, 760) - 64;
  const on = new Date();
  const { key, startDay, label: cycleText, progress } = useCycle();

  const view = useMemo(() => {
    // Fees, rent etc. spread over months count a part each month (same as Insights and Budgets).
    const all = spreadTxns(data.transactions);
    const month = inMonth(all, key, startDay);
    const last = inMonth(all, shiftMonthKey(key, -1), startDay);
    const spent = sum(expenses(month));
    const earned = sum(incomes(month));
    const spentLast = sum(expenses(last));
    const earnedLast = sum(incomes(last));
    const budgetTotal = data.budgets.reduce((s, b) => s + b.monthlyLimit, 0);
    const budgeted = new Set(data.budgets.map((b) => b.categoryId));
    const budgetSpent = sum(expenses(month).filter((t) => budgeted.has(t.categoryId ?? '')));
    const people = personBalances(data.transactions);
    const net = computeNetWorth(data.accounts, balances, people);
    // Debt a month ago, for the change shown on the Debt tile
    const monthAgo = toISODate(new Date(on.getFullYear(), on.getMonth() - 1, on.getDate()));
    const oldTxns = data.transactions.filter((t) => t.date <= monthAgo);
    const debtLast = computeNetWorth(data.accounts, computeBalances(data.accounts, oldTxns), personBalances(oldTxns)).liabilities;
    const history = netWorthHistory(data.accounts, data.transactions, on, 6);
    const prevNet = history.length > 1 ? history[history.length - 2].net : 0;
    return {
      spent,
      earned,
      savings: earned - spent,
      paid: paidOff(month, data.accounts),
      changes: { income: change(earned, earnedLast), spent: change(spent, spentLast), savings: change(earned - spent, earnedLast - spentLast), debt: change(net.liabilities, debtLast) },
      budgetTotal,
      budgetSpent,
      net,
      netChange: change(net.net, prevNet),
      history,
      months: monthlyTotals(all, key, 6, startDay),
      byCat: spendByCategory(month, data.categories),
      upcoming: generateActions(data, on)
        .filter((a) => a.status !== 'done' && a.amount)
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
      saved: savingsThisYear(data, on),
      safety: safetyNet(data, on),
      week: weekStory(data.transactions, data.categories, on),
      hold: moneyOnHold(data, on),
      count: data.transactions.length,
      // Days since the first entry, for the one-week trial offer
      firstDays: data.transactions.length ? Math.floor((on.getTime() - new Date(`${data.transactions.reduce((m, t) => (t.date < m ? t.date : m), '9999')}T00:00:00`).getTime()) / 86400000) : 0,
      // Budget alerts: categories at 80% or more of their limit this cycle
      hot: data.budgets
        .map((b) => ({
          id: b.categoryId,
          name: data.categories.find((c) => c.id === b.categoryId)?.name ?? 'Budget',
          pct: b.monthlyLimit ? Math.round((sum(expenses(month).filter((t) => t.categoryId === b.categoryId)) / b.monthlyLimit) * 100) : 0,
        }))
        .filter((b) => b.pct >= 80)
        .sort((a, b) => b.pct - a.pct),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, balances, key, startDay]);
  // One upgrade message at a time: the welcome offer comes first while it runs.
  const offerOn = useOfferLeft() > 0;
  const nudge = offerOn ? null : upgradeNudge(data, new Date(), view.saved.total, money);
  const backup = backupNudge(data, new Date());
  const storeUpdate = useStoreUpdate();
  const [updating, setUpdating] = useState(false);
  const showUpdate = !!storeUpdate && !updating && data.settings.updateDismissed !== storeUpdate;

  const tiles: { label: string; value: number; pct: number | null; icon: string; bg: string; fg: string; good: 'up' | 'down'; href: Href; trend: number[]; meter?: { share: number; note: string } }[] = [
    {
      label: t('Income'),
      value: view.earned,
      pct: view.changes.income,
      icon: 'wallet-outline',
      bg: colors.successSoft,
      fg: colors.success,
      good: 'up',
      href: '/transactions?type=income',
      trend: view.months.map((m) => m.income),
    },
    {
      label: t('Expenses'),
      value: view.spent,
      pct: view.changes.spent,
      icon: 'cart-outline',
      bg: colors.dangerSoft,
      fg: colors.danger,
      good: 'down',
      href: '/transactions?type=expense',
      trend: view.months.map((m) => m.expense),
    },
    {
      label: 'Money left',
      value: view.savings,
      pct: view.changes.savings,
      icon: 'leaf-outline',
      bg: colors.infoSoft,
      fg: colors.info,
      good: 'up',
      href: '/transactions?type=all',
      trend: view.months.map((m) => m.income - m.expense),
    },
    {
      label: 'Investments',
      value: view.net.byGroup.investment,
      pct: change(view.net.byGroup.investment, view.history.at(-2)?.investments ?? 0),
      icon: 'trending-up-outline',
      bg: colors.primarySoft,
      fg: colors.primary,
      good: 'up',
      href: data.settings.premium ? '/investments' : '/accounts?only=investment',
      trend: view.history.map((h) => h.investments),
    },
    {
      label: 'Cash & bank',
      value: view.net.liquid,
      pct: change(view.net.liquid, view.history.at(-2)?.liquid ?? 0),
      icon: 'cash-outline',
      bg: '#7C5CDB1f',
      fg: '#7C5CDB',
      good: 'up',
      href: '/accounts?only=cash',
      trend: view.history.map((h) => h.liquid),
    },
    {
      label: 'Debt',
      value: view.net.liabilities,
      pct: view.changes.debt,
      icon: 'trending-down-outline',
      bg: colors.warningSoft,
      fg: colors.warning,
      good: 'down',
      href: '/accounts?only=debt',
      trend: view.history.map((h) => h.liabilities),
    },
    // Safety net: progress bars toward a target instead of a trend line
    {
      label: 'Emergency fund',
      value: view.safety.emergency.amount,
      pct: null,
      icon: 'umbrella-outline',
      bg: '',
      fg: '',
      good: 'up',
      href: '/emergency',
      trend: [],
      meter: {
        share: view.safety.emergency.target ? view.safety.emergency.amount / view.safety.emergency.target : 0,
        note: !view.safety.emergency.amount ? 'Set it up ›' : view.safety.emergency.target ? `${view.safety.emergency.months.toFixed(1)} of ${view.safety.emergency.goal} months` : 'Kept untouched',
      },
    },
    {
      label: 'Life protection',
      value: view.safety.protection.cover,
      pct: null,
      icon: 'shield-checkmark-outline',
      bg: '',
      fg: '',
      good: 'up',
      href: '/policies',
      trend: [],
      meter: {
        share: view.safety.protection.target ? view.safety.protection.cover / view.safety.protection.target : 0,
        note: [
          view.safety.protection.cover ? (view.safety.protection.target ? `${view.safety.protection.times.toFixed(1)}× income (aim 10×)` : 'No income here to compare') : 'No life or term cover yet',
          otherCover ? `${placeLabel(coverCode!)}: ${cx.fmt(otherCover, coverCode!)}` : '',
        ].filter(Boolean).join(' · '),
      },
    },
  ];
  // Two-currency users: the other currency's net worth, never added in (an optional rough total uses the rate from Settings)
  const otherCode = cx.two ? (cx.view === cx.main ? cx.home! : cx.main) : null;
  const otherNet = otherCode ? computeNetWorth(viewFor(all, otherCode).accounts, balances, personBalances(viewFor(all, otherCode).transactions)).net : 0;
  const fx = all.settings.fxHome;
  const combined = otherCode && fx ? (cx.view === cx.main ? view.net.net + otherNet / fx : otherNet + view.net.net / fx) : null;
  const hour = on.getHours();
  const me = data.members.find((m) => m.id === data.settings.currentMemberId)?.name ?? data.settings.firstName;
  const greeting = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}${me && me !== 'Me' ? `, ${me}` : ''} 👋`;

  return (
    <View style={{ flex: 1 }}>
      {/* Compact Home, "royal navy luxe": one navy card, white cards with a thin gold line, gold as the only accent. */}
      <ScrollView style={{ flex: 1, backgroundColor: L.page }} contentContainerStyle={{ padding: 12, paddingTop: insets.top + 10, paddingBottom: 90, gap: 7, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <Stagger>
          <Text style={{ fontSize: 20, fontWeight: '900', color: colors.text }}>{greeting}</Text>
          <CurrencySwitch />

          {/* Net worth: number on the left, trend on the right */}
          <Pressable onPress={() => router.push('/accounts')} accessibilityRole="button" accessibilityLabel="Net worth. Open all account balances" style={{ borderRadius: 18, overflow: 'hidden' }}>
            <GradientBg id="nwbg" colors={NAVY} />
            <View pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: '#ffffff12', top: -60, right: -40 }} />
            <Row style={{ paddingHorizontal: 13, paddingVertical: 10, gap: 8, alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: '#ffffffcc', fontSize: 12 }}>{t('Net worth')}</Text>
                <CountUp value={view.net.net} format={money} style={{ color: '#fff', fontSize: 24, fontWeight: '900', letterSpacing: -0.5 }} numberOfLines={1} adjustsFontSizeToFit />
                {view.netChange !== null ? (
                  <View style={{ alignSelf: 'flex-start', backgroundColor: '#F5B84133', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                    <Text style={{ color: GOLD_LIGHT, fontWeight: '800', fontSize: 11 }}>
                      {view.netChange >= 0 ? '↑' : '↓'} {Math.abs(view.netChange)}% vs last month
                    </Text>
                  </View>
                ) : null}
                <Text style={{ color: '#ffffffdd', fontSize: 11 }}>
                  <Text style={{ color: '#7EE3B5' }}>●</Text> Own {compact(view.net.assets)} <Text style={{ color: '#FF9E8A' }}>●</Text> Owe {compact(view.net.liabilities)}
                </Text>
                {otherCode ? (
                  <Text style={{ color: '#ffffffdd', fontSize: 11 }}>
                    {placeLabel(otherCode)}: <Text style={{ fontWeight: '800' }}>{cx.fmt(otherNet, otherCode)}</Text>
                    {combined !== null ? ` · ≈ ${cx.fmt(combined, cx.main)} combined` : ''}
                  </Text>
                ) : null}
                <View style={{ alignSelf: 'flex-start', marginTop: 4, backgroundColor: '#ffffff26', borderWidth: 1, borderColor: '#ffffff55', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>{t('Tap for all accounts')} ›</Text>
                </View>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Pressable
                  onPress={() => updateSettings({ hideAmounts: !hidden })}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, borderWidth: 1, backgroundColor: hidden ? GOLD_LIGHT : '#ffffff26', borderColor: hidden ? GOLD_LIGHT : '#ffffff55' }}
                >
                  <Icon name={hidden ? 'eye-off-outline' : 'eye-outline'} color={hidden ? '#14212B' : '#fff'} size={18} />
                  <Text style={{ color: hidden ? '#14212B' : '#fff', fontWeight: '800', fontSize: 12 }}>{hidden ? t('Show') : t('Hide')}</Text>
                </Pressable>
                <AreaChart values={view.history.map((h) => h.net)} width={110} height={52} light lineColor={GOLD_LIGHT} />
              </View>
            </Row>
          </Pressable>

          <DemoBanner />

          <FamilyInbox />

          <WelcomeOfferCard />

          {/* Upgrade at the right moment: one week after the first entry, a one-time trial offer */}
          {!data.settings.premium && !data.settings.trialOfferSeen && view.firstDays >= 7 && !offerOn ? (
            <Row style={[card, { paddingHorizontal: 10, paddingVertical: 8, gap: 8 }]}>
              <Text style={{ fontSize: 18 }}>💎</Text>
              <Text style={{ flex: 1, color: colors.text, fontSize: 12 }}>
                <Text style={{ fontWeight: '900' }}>One week with FamilyFin! </Text>Try Premium free for 7 days.
              </Text>
              <Pressable
                onPress={() => {
                  updateSettings({ trialOfferSeen: true });
                  router.push('/premium');
                }}
                accessibilityRole="button"
                style={{ backgroundColor: L.navyText, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}
              >
                <Text style={{ color: isDark ? '#0C1222' : '#fff', fontWeight: '900', fontSize: 12 }}>Try free</Text>
              </Pressable>
              <Pressable onPress={() => updateSettings({ trialOfferSeen: true })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
                <Icon name="close" size={16} color={colors.muted} />
              </Pressable>
            </Row>
          ) : null}

          {/* A newer version is on Google Play */}
          {showUpdate ? (
            <View style={[card, { paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderLeftWidth: 3, borderLeftColor: colors.success }]}>
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                <Text style={{ fontSize: 18 }}>✨</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>A new FamilyFin is ready</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>Fixes and improvements. It downloads while you keep using the app, then FamilyFin restarts. Your data is kept.</Text>
                </View>
                <Pressable onPress={() => updateSettings({ updateDismissed: storeUpdate! })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
                  <Icon name="close" size={16} color={colors.muted} />
                </Pressable>
              </Row>
              <Pressable
                onPress={() => {
                  setUpdating(true);
                  startStoreUpdate().catch(() => {
                    setUpdating(false);
                    ask('Could not start the update', 'Open FamilyFin in Google Play to update.');
                  });
                }}
                accessibilityRole="button"
                style={{ alignSelf: 'flex-end', backgroundColor: colors.success, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}
              >
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>Update ›</Text>
              </Pressable>
            </View>
          ) : null}

          {/* No recent backup: a lost phone would lose everything */}
          {backup ? (
            <View style={[card, { paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderLeftWidth: 3, borderLeftColor: colors.warning }]}>
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                <Text style={{ fontSize: 18 }}>☁️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>{backup.title}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{backup.text}</Text>
                </View>
              </Row>
              <Row style={{ gap: 12, alignSelf: 'flex-end', alignItems: 'center' }}>
                <Pressable onPress={() => updateSettings({ backupNudgeAt: toISODate(new Date()) })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remind me later">
                  <Text style={{ color: colors.muted, fontWeight: '800', fontSize: 12 }}>Later</Text>
                </Pressable>
                <Pressable
                  onPress={() => router.push('/backup')}
                  accessibilityRole="button"
                  style={{ backgroundColor: L.navyText, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}
                >
                  <Text style={{ color: isDark ? '#0C1222' : '#fff', fontWeight: '900', fontSize: 12 }}>Back up now ›</Text>
                </Pressable>
              </Row>
            </View>
          ) : null}

          {/* One gentle Premium reminder at a time, picked by what just happened */}
          {nudge ? (
            <View style={[card, { paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderLeftWidth: 3, borderLeftColor: '#C9A54C' }]}>
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                <Text style={{ fontSize: 18 }}>{nudge.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>{nudge.title}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{nudge.text}</Text>
                </View>
                <Pressable onPress={() => updateSettings(dismissNudge(data, nudge.id, new Date()))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
                  <Icon name="close" size={16} color={colors.muted} />
                </Pressable>
              </Row>
              <Pressable
                onPress={() => {
                  updateSettings(dismissNudge(data, nudge.id, new Date()));
                  router.push('/premium');
                }}
                accessibilityRole="button"
                style={{ alignSelf: 'flex-end', backgroundColor: L.navyText, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}
              >
                <Text style={{ color: isDark ? '#0C1222' : '#fff', fontWeight: '900', fontSize: 12 }}>{nudge.cta} ›</Text>
              </Pressable>
            </View>
          ) : null}

          {view.saved.total > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                ask(
                  `FamilyFin saved your family ${money(view.saved.total)} this year`,
                  `• Card rewards & cashback: ${money(view.saved.rewards)}\n• Interest kept by paying with cards on interest-free days: ${money(view.saved.cardFloat)}\n• Left unspent in your budgets: ${money(view.saved.underBudget)}\n\nWorked out from your own entries since 1 January.`,
                )
              }
              style={[card, { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 6 }]}
            >
              <Text style={{ color: isDark ? GOLD_LIGHT : L.navyText, fontWeight: '800', fontSize: 12 }}>✨ FamilyFin saved you {money(view.saved.total)} this year</Text>
              <Text style={{ color: colors.muted, fontWeight: '800' }}>›</Text>
            </Pressable>
          ) : null}

          <Text style={{ fontSize: 11, fontWeight: '900', letterSpacing: 1.2, color: colors.muted, marginTop: 2 }}>
            {cycleText.toUpperCase()} · {progress.left} DAY{progress.left === 1 ? '' : 'S'} LEFT
          </Text>

          {/* Income & Expense (this cycle) */}
          <View style={[card, goldTop, { padding: 11, gap: 6 }]}>
            <Text style={{ fontSize: 13, fontWeight: '900', color: colors.text }}>
              {t('Income')} & Expense <Text style={{ color: L.goldText }}>(This cycle)</Text>
            </Text>
            <Row style={{ alignItems: 'stretch' }}>
              {(
                [
                  { key: 'income', label: t('Income'), value: view.earned, pct: view.changes.income, good: (p: number) => p >= 0, color: L.navyText, href: '/transactions?type=income' },
                  { key: 'expense', label: 'Spent', value: view.spent, pct: view.changes.spent, good: (p: number) => p <= 0, color: L.red, href: '/transactions?type=expense' },
                ] as const
              ).map((x, n) => (
                <Pressable
                  key={x.key}
                  onPress={() => router.push(x.href)}
                  accessibilityRole="button"
                  accessibilityLabel={`${x.label}, ${compact(x.value)}`}
                  style={{ flex: 1, borderLeftWidth: n ? 1 : 0, borderColor: colors.border, paddingLeft: n ? 12 : 0 }}
                >
                  <Text style={{ color: colors.muted, fontSize: 11 }}>{x.label}</Text>
                  <CountUp value={x.value} format={compact} style={{ fontSize: 17, fontWeight: '900', color: x.color }} numberOfLines={1} adjustsFontSizeToFit />
                  {x.pct !== null ? (
                    <Text style={{ fontSize: 10, fontWeight: '800', color: x.good(x.pct) ? L.up : L.red }}>
                      {x.pct >= 0 ? '▲' : '▼'} {Math.abs(x.pct)}%
                    </Text>
                  ) : null}
                </Pressable>
              ))}
              {/* Not "income − spent": card purchases already count in Spent, so paying the bill must not look like more spending */}
              <Pressable
                onPress={() => {
                  const name = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? 'Account';
                  const lines = view.paid.map((t) => `• ${data.accounts.find((a) => a.id === t.toAccountId)?.type === 'loan' ? 'Loan' : 'Card bill'} · ${name(t.toAccountId)}: ${money(t.amount)}`);
                  ask(
                    `Paid off this cycle: ${money(sum(view.paid))}`,
                    `${lines.length ? lines.join('\n') : 'No card bills or loan payments yet this cycle.'}\n\nExample: groceries on a card for ${money(500)} count in Spent when you buy. Paying the card bill later counts here, in Paid off. Your spending was ${money(500)}, not ${money(1000)}.\n\nLoan interest counts in Spent.`,
                    [{ text: 'OK' }, { text: 'Safe to spend ›', onPress: () => router.push('/hold') }],
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={`Paid off, card bills and loans, ${compact(sum(view.paid))}. Tap for details`}
                style={{ flex: 1, borderLeftWidth: 1, borderColor: colors.border, paddingLeft: 12 }}
              >
                <Text style={{ color: colors.muted, fontSize: 11 }}>Paid off ⓘ</Text>
                <CountUp value={sum(view.paid)} format={compact} style={{ fontSize: 17, fontWeight: '900', color: colors.info }} numberOfLines={1} adjustsFontSizeToFit />
                <Text style={{ fontSize: 10, color: colors.muted }}>card bills & loans</Text>
              </Pressable>
            </Row>
            <Text style={{ fontSize: 11, color: colors.muted, borderTopWidth: 1, borderColor: colors.border, paddingTop: 6 }}>
              Card purchases count in <Text style={{ fontWeight: '800', color: colors.text }}>Spent</Text> when you buy. <Text style={{ fontWeight: '800', color: colors.text }}>Paid off</Text> is money sent to clear cards and loans, so it isn&apos;t counted twice.
            </Text>
          </View>

          {/* Money in hand: what's on hold for bills, and the next two due */}
          <Pressable onPress={() => router.push('/hold')} accessibilityRole="button" accessibilityLabel="Money in hand and money on hold" style={[card, goldTop, { padding: 11, gap: 5 }]}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' }} numberOfLines={1}>
                Money in hand <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '600' }}>(Incl. cash & all banks)</Text>
              </Text>
              <Text style={{ color: L.navyText, fontSize: 11, fontWeight: '800' }}>See all ›</Text>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Text style={{ color: colors.muted, fontSize: 11 }}>In hand</Text>
                <CountUp value={view.hold.inHand} format={money} style={{ fontSize: 19, fontWeight: '900', color: colors.text }} />
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: colors.muted, fontSize: 11 }}>🔒 On hold</Text>
                <CountUp value={view.hold.onHold} format={money} style={{ fontSize: 19, fontWeight: '900', color: L.goldText }} />
              </View>
            </Row>
            <Grow from="left" delay={500} style={{ flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.border }}>
              <View style={{ flex: Math.min(view.hold.onHold, view.hold.inHand), backgroundColor: GOLD }} />
              <View style={{ flex: Math.max(0, view.hold.inHand - view.hold.onHold), backgroundColor: L.navyText }} />
            </Grow>
            {view.hold.items.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 12 }}>Add your rent and school fees to keep them aside ›</Text>
            ) : (
              // On hold, split: due to pay (anything with a due date) and card spends not billed yet
              <Row style={{ gap: 6, alignItems: 'stretch' }}>
                {(
                  [
                    ['📅 Due to pay', view.hold.dueTotal, 'bills, EMIs, rent', colors.warningSoft, L.goldText],
                    ['🛒 Spent, not billed yet', view.hold.nextTotal, 'on next card bills', colors.infoSoft, colors.info],
                  ] as const
                ).map(([label, v, sub, bg, fg]) => (
                  <View key={label} style={{ flex: 1, backgroundColor: bg, borderRadius: 10, padding: 8 }}>
                    <Text style={{ fontSize: 11, color: fg }} numberOfLines={1}>{label}</Text>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: fg }} numberOfLines={1} adjustsFontSizeToFit>{money(v)}</Text>
                    <Text style={{ fontSize: 10, color: fg }} numberOfLines={1}>{sub}</Text>
                  </View>
                ))}
              </Row>
            )}
            {/* Last days of the cycle: offer to move what's left into a goal */}
            {view.hold.daysLeft <= 3 && view.hold.safe > 0 && data.goals.some((g) => !g.usedOn && g.saved < g.target) ? (
              <Pressable onPress={() => router.push('/goals?leftover=1')} accessibilityRole="button" style={{ backgroundColor: colors.successSoft, borderRadius: 10, padding: 8 }}>
                <Text style={{ color: colors.success, fontWeight: '800', fontSize: 12 }}>💰 {money(view.hold.safe)} left this cycle · move it to a goal ›</Text>
              </Pressable>
            ) : null}
            {view.hold.emergency ? (
              <Row style={{ gap: 6 }}>
                <Text style={{ flex: 1, color: colors.text, fontSize: 12 }}>☂️ Emergency fund</Text>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{money(view.hold.emergency)}</Text>
              </Row>
            ) : null}
          </Pressable>

          {/* Investments, Debt, Emergency fund, Life protection */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {tiles.map((x, i) => {
              if (i <= 2 || i === 4) return null; // Income, Expenses, Money left and Cash & bank are in the cards above
              return (
                <Pressable
                  key={x.label}
                  onPress={() => router.push(x.href)}
                  accessibilityRole="button"
                  accessibilityLabel={`${x.label}, ${compact(x.value)}`}
                  style={[card, { flexBasis: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 }]}
                >
                  <View style={{ backgroundColor: L.chip, width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={x.icon} color={L.goldText} size={15} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.muted, fontSize: 11 }} numberOfLines={1}>
                      {x.label}
                    </Text>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: colors.text }}>{compact(x.value)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Income vs Expense, last 6 months (room on the right for the + button) */}
          <Pressable
            onPress={() => router.push('/reports')}
            accessibilityRole="button"
            accessibilityLabel="Income vs expense, last 6 months. Open reports"
            style={[card, { paddingHorizontal: 11, paddingTop: 7, paddingBottom: 4 }]}
          >
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>Income vs Expense · 6 months</Text>
              <BarChart
                labels={view.months.map((m) => monthLabel(m.key).slice(0, 3))}
                series={[
                  { name: t('Income'), color: L.navyText, values: view.months.map((m) => m.income) },
                  { name: t('Expenses'), color: GOLD, values: view.months.map((m) => m.expense) },
                ]}
                width={chartW - 40}
                height={74}
                format={compact}
              />
          </Pressable>
        </Stagger>
      </ScrollView>
      {addOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close add menu"
          onPress={() => setAddOpen(false)}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000000AA', alignItems: 'flex-end', justifyContent: 'flex-end', paddingRight: 20, paddingBottom: 70 }}
        >
          {ADD_MENU.map((m) => (
            <Pressable
              key={m.label}
              accessibilityRole="button"
              accessibilityLabel={m.label}
              onPress={() => { setAddOpen(false); router.push(m.href); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 24, paddingVertical: 10, paddingHorizontal: 16, marginTop: 10, elevation: 3 }}
            >
              <Text style={{ color: '#0E4D64', fontWeight: '700', fontSize: 15 }}>{t(m.label)}</Text>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: m.color, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={m.icon} size={18} color="#fff" />
              </View>
            </Pressable>
          ))}
        </Pressable>
      ) : null}
      <DescribeBar plusOpen={addOpen} onPlus={() => setAddOpen((o) => !o)} />
    </View>
  );
}
