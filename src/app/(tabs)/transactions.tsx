import { parseNum } from '../../logic/money';
import { CurrencySwitch } from '../../components/CurrencyBits';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../../components/Tap';
import { GradientBg } from '../../components/GradientBg';
import { Calendar, DateField } from '../../components/DateField';
import { splitBills } from '../../logic/money2';
import { TxnRow } from '../../components/TxnRow';
import { groupOf, type GroupBy } from '../../logic/grouping';
import { activeFilters, matchesFilter, NO_FILTER, type TxnFilter } from '../../logic/txnFilter';
import { TAG_LABEL, txnTagger, type TxnTag } from '../../logic/txnTags';
import { toast } from '../../components/Toast';
import { DonutChart } from '../../components/charts';
import { Button, Chip, DescribeBar, Icon, Row, styles } from '../../components/ui';
import { ACCOUNT_TYPE_ICON } from '../../logic/balances';
import { distinctColors, paidOff, spendByCategory } from '../../logic/analytics';
import { addDays, cycleBounds, cycleKeyOf, cycleLabel, diffDays, formatDate, shiftMonthKey, toISODate } from '../../logic/dates';
import { FREE_HISTORY_CYCLES } from '../../logic/premium';
import type { TxnType } from '../../logic/types';
import { useAppData, useCycle, useMoney } from '../../store/hooks';
import { Chevron, CountUp, Rise, smoothLayout } from '../../components/Motion';
import { colors, isDark } from '../../theme';

type Period = 'cycle' | 'year' | 'lastyear' | 'custom';
const PERIODS: [Period, string][] = [
  ['cycle', 'This cycle'],
  ['year', 'This year'],
  ['lastyear', 'Last year'],
  ['custom', 'Custom dates'],
];

// Bright accents that stand out on the gradient card (category colours are too dark there).
const BRIGHT = ['#FFD978', '#7EE3B5', '#9CC3FF', '#FF9E8A', '#C9A7FF'];
// Spare chart colours for when two top categories share a colour (bright ones in dark mode).
const PALETTE = isDark ? BRIGHT : ['#0E4D64', '#C9A54C', '#C2414F', '#2F6FC4', '#0E8A7A'];

export default function Transactions() {
  const data = useAppData();
  const insets = useSafeAreaInsets();
  const { money, compact } = useMoney();
  const cycle = useCycle();
  const [month, setMonth] = useState(cycle.key);
  const [calendar, setCalendar] = useState(false);
  const [day, setDay] = useState('');
  const params = useLocalSearchParams<{ type?: TxnType | 'all' }>();
  const [type, setType] = useState<TxnType | 'all'>(params.type ?? 'all');
  // Opened again from a Home tile with another filter: follow it (tabs stay mounted).
  const [lastParam, setLastParam] = useState(params.type);
  if (params.type !== lastParam) {
    setLastParam(params.type);
    if (params.type) setType(params.type);
  }
  // Period shown: a spending cycle (with arrows), a calendar year, or any start–end dates.
  const [period, setPeriod] = useState<Period>('cycle');
  const [periodMenu, setPeriodMenu] = useState(false);
  const thisYear = new Date().getFullYear();
  const [from, setFrom] = useState(`${thisYear}-01-01`);
  const [to, setTo] = useState(toISODate(new Date()));
  const range: [string, string] | null =
    period === 'year' ? [`${thisYear}-01-01`, `${thisYear}-12-31`] : period === 'lastyear' ? [`${thisYear - 1}-01-01`, `${thisYear - 1}-12-31`] : period === 'custom' ? (from <= to ? [from, to] : [to, from]) : null;
  const [accountId, setAccountId] = useState<string>('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TxnFilter>(NO_FILTER);
  const [tag, setTag] = useState<TxnTag | null>(null);
  const tagOf = useMemo(() => txnTagger(data.accounts, data.bills), [data.accounts, data.bills]);
  const [filterSheet, setFilterSheet] = useState(false);
  const nFilters = activeFilters(filter);
  const [searching, setSearching] = useState(false);

  const cat = (id?: string) => data.categories.find((c) => c.id === id);
  const acc = (id?: string) => data.accounts.find((a) => a.id === id);

  // Free plan shows the last 3 cycles; older entries stay saved (and in balances), just hidden here.
  const historyFrom = data.settings.premium ? '' : toISODate(cycleBounds(shiftMonthKey(cycle.key, -(FREE_HISTORY_CYCLES - 1)), cycle.startDay).start);
  const inPeriod = (date: string) => (day ? date === day : range ? date >= range[0] && date <= range[1] : cycleKeyOf(date, cycle.startDay) === month);
  const hidden = historyFrom ? data.transactions.filter((t) => t.date < historyFrom && inPeriod(t.date)).length : 0;

  // Everything shown for the period, account and search, before the All/Spent/Received/Transfers pill.
  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.transactions
      .filter((t) => inPeriod(t.date) && t.date >= historyFrom)
      .filter((t) => !accountId || t.accountId === accountId || t.toAccountId === accountId)
      .filter((t) => matchesFilter(t, filter))
      .filter((t) => !tag || tagOf(t) === tag || (tag === 'loan_emi' && !!t.interestOf))
      .filter((t) => {
        if (!q) return true;
        const hay = [t.merchant, t.note, t.item, t.person, cat(t.categoryId)?.name, acc(t.accountId)?.name].join(' ').toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, month, accountId, query, filter, tag, tagOf, day, cycle.startDay, range?.[0], range?.[1], historyFrom]);
  // Card bills and loan payments: shown in the header, and as a list when "Paid off" is tapped
  const paid = useMemo(() => paidOff(scoped, data.accounts), [scoped, data.accounts]);
  const [paidOnly, setPaidOnly] = useState(false);
  const base = useMemo(() => (paidOnly ? paid : type === 'all' ? scoped : scoped.filter((t) => t.type === type)), [scoped, type, paid, paidOnly]);

  // Dots on the calendar: red = spent, green = income only
  const marks = useMemo(() => {
    const m: Record<string, string> = {};
    for (const t of data.transactions) {
      if (t.type === 'expense') m[t.date] = colors.danger;
      else if (t.type === 'income' && !m[t.date]) m[t.date] = colors.success;
    }
    return m;
  }, [data.transactions]);

  // Spending by category for whatever is shown: the cycle (or day), account and search
  const byCat = useMemo(() => spendByCategory(base, data.categories), [base, data.categories]);
  const [showChart, setShowChart] = useState(true);
  // Tapping a chart slice lists only that category (several categories for "Others").
  const [picked, setPicked] = useState<{ key: string; keys: string[] } | null>(null);
  const active = picked && (picked.key === '_rest' || byCat.some((c) => c.key === picked.key)) ? picked : null;
  // A split bill shows as one row: its share entries are hidden here and shown on the bill's row.
  const list = (active ? base.filter((t) => t.type === 'expense' && active.keys.includes(t.categoryId ?? 'other')) : base).filter((t) => !(t.splitId && t.type === 'transfer'));
  // Loan EMI interest shows inside its EMI entry, not as its own row (unless filtering by category); totals still count it.
  const visible = (t: { interestOf?: string }) => !!active || !t.interestOf;
  const splits = useMemo(() => splitBills(data.transactions), [data.transactions]);
  const interestOf = useMemo(() => new Map(data.transactions.filter((t) => t.interestOf).map((t) => [t.interestOf!, t.amount])), [data.transactions]);
  const pickSlice = (key: string, keys: string[]) => setPicked(active?.key === key ? null : { key, keys });
  // Same grouping as the donut: top 5 categories, the rest as "Others".
  // Category's own colour (matches the rows below); a repeat gets a spare so slices stay apart.
  const sliceColors = distinctColors(byCat.slice(0, 5).map((c) => c.color), PALETTE);
  const slices = [
    ...byCat.slice(0, 5).map((c, i) => ({ ...c, color: sliceColors[i], keys: [c.key], icon: data.categories.find((x) => x.id === c.key)?.icon ?? 'pricetag' })),
    ...(byCat.length > 5 ? [{ key: '_rest', label: 'Others', color: '#B0BEC5', icon: 'ellipsis-horizontal', value: byCat.slice(5).reduce((s, c) => s + c.value, 0), keys: byCat.slice(5).map((c) => c.key) }] : []),
  ];
  const pickedLabel = active ? (active.key === '_rest' ? 'Others' : byCat.find((c) => c.key === active.key)?.label) : null;

  // Grouped like an inbox: weeks (or months), each with its totals; open groups list their days and rows.
  const [groupBy, setGroupBy] = useState<GroupBy>('week');
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [full, setFull] = useState<Record<string, boolean>>({});
  type Txn = (typeof list)[number];
  type Item =
    | { kind: 'group'; key: string; title: string; count: number; out: number; inn: number; open: boolean; bar: { color: string; value: number }[] }
    | { kind: 'more'; key: string; left: number }
    | { kind: 'day'; date: string; out: number }
    | { kind: 'txn'; t: Txn; first: boolean; last: boolean };
  const items = useMemo(() => {
    const out: Item[] = [];
    // Day headings with the day's spend, then that day's rows in one card.
    const dayRows = (rows: Txn[]) =>
      rows.forEach((t, i) => {
        if (t.date !== rows[i - 1]?.date) out.push({ kind: 'day', date: t.date, out: list.filter((x) => x.date === t.date && x.type === 'expense').reduce((s, x) => s + x.amount, 0) });
        out.push({ kind: 'txn', t, first: t.date !== rows[i - 1]?.date, last: t.date !== rows[i + 1]?.date });
      });
    if (groupBy === 'day') {
      dayRows(list.filter(visible));
      return out;
    }
    const groups: { key: string; title: string; rows: Txn[] }[] = [];
    for (const t of list) {
      const g = groupOf(t.date, groupBy);
      const last = groups[groups.length - 1];
      if (last?.key === g.key) last.rows.push(t);
      else groups.push({ ...g, rows: [t] });
    }
    groups.forEach((g, i) => {
      // Open by default: the two newest weeks, or the newest month
      const open = toggled[g.key] ?? (groupBy === 'week' ? i < 2 : i === 0);
      const spent = g.rows.filter((t) => t.type === 'expense');
      const byCatG = new Map<string, number>();
      for (const t of spent) byCatG.set(t.categoryId ?? 'other', (byCatG.get(t.categoryId ?? 'other') ?? 0) + t.amount);
      const top = [...byCatG.entries()].sort((a, b) => b[1] - a[1]);
      const bar = [
        ...top.slice(0, 4).map(([k, v]) => ({ color: cat(k)?.color ?? '#9AA3B5', value: v })),
        ...(top.length > 4 ? [{ color: '#9AA3B5', value: top.slice(4).reduce((s, [, v]) => s + v, 0) }] : []),
      ];
      const rows = g.rows.filter(visible);
      out.push({ kind: 'group', key: g.key, title: g.title, count: rows.length, out: spent.reduce((s, t) => s + t.amount, 0), inn: g.rows.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0), open, bar });
      if (!open) return;
      const shown = full[g.key] ? rows : rows.slice(0, GROUP_LIMIT);
      dayRows(shown);
      if (shown.length < rows.length) out.push({ kind: 'more', key: g.key, left: rows.length - shown.length });
    });
    return out;
  }, [list, groupBy, toggled, full]); // eslint-disable-line react-hooks/exhaustive-deps
  const dayLabel = (iso: string) => {
    const today = toISODate(new Date());
    const yesterday = toISODate(new Date(Date.parse(today) - 86400000));
    if (iso === today) return 'Today';
    if (iso === yesterday) return 'Yesterday';
    const d = new Date(`${iso}T00:00:00`);
    return d.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  };

  const totalOut = scoped.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalIn = scoped.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);

  // Day by day spending for the cycle shown (pulse bars, calendar heat map, day headers).
  const todayIso = toISODate(new Date());
  const cycleDays = useMemo(() => {
    const b = cycleBounds(month, cycle.startDay);
    const n = diffDays(b.end, b.start) + 1;
    const spend = new Map<string, number>();
    for (const t of data.transactions) if (t.type === 'expense' && cycleKeyOf(t.date, cycle.startDay) === month && (!accountId || t.accountId === accountId)) spend.set(t.date, (spend.get(t.date) ?? 0) + t.amount);
    return Array.from({ length: n }, (_, i) => {
      const iso = toISODate(addDays(b.start, i));
      return { iso, spent: spend.get(iso) ?? 0, future: iso > todayIso };
    });
  }, [data.transactions, month, cycle.startDay, accountId, todayIso]);
  const pastDays = cycleDays.filter((d) => !d.future);
  const avgDay = pastDays.length ? pastDays.reduce((s, d) => s + d.spent, 0) / pastDays.length : 0;
  const maxDay = Math.max(1, ...cycleDays.map((d) => d.spent));
  const todaySpent = cycleDays.find((d) => d.iso === todayIso)?.spent;
  const daysLeft = cycleDays.filter((d) => d.iso >= todayIso).length; // today counts, same as Home
  const biggestDay = [...pastDays].sort((a, b) => b.spent - a.spent)[0]?.iso;
  // A spend is "big" when it is well above this period's usual expense.
  const sortedOut = base
    .filter((t) => t.type === 'expense')
    .map((t) => t.amount)
    .sort((a, b) => a - b);
  const bigFrom = sortedOut.length >= 5 ? sortedOut[Math.floor(sortedOut.length / 2)] * 4 : Infinity;
  const counts = { all: scoped.length, expense: scoped.filter((t) => t.type === 'expense').length, income: scoped.filter((t) => t.type === 'income').length, transfer: scoped.filter((t) => t.type === 'transfer').length };
  const [chartTab, setChartTab] = useState<'categories' | 'calendar'>('categories');
  const [accSheet, setAccSheet] = useState(false);
  const showPulse = !range && !day;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, gap: 8, backgroundColor: colors.card }}>
        <CurrencySwitch />
        {/* Compact period row: ‹ date › on the left, period choice on the right */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {range ? null : (
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Previous period"
              onPress={() => {
                setDay('');
                setMonth(shiftMonthKey(month, -1));
              }}
            >
              <Icon name="chevron-back" size={20} />
            </Pressable>
          )}
          <Pressable accessibilityRole="button" accessibilityLabel="Show calendar" onPress={() => setCalendar((c) => !c)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
            <Icon name="calendar-outline" size={18} color={colors.primary} />
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }} numberOfLines={1}>
              {day ? formatDate(day) : period === 'year' ? `${thisYear}` : period === 'lastyear' ? `${thisYear - 1}` : range ? `${formatDate(range[0])} – ${formatDate(range[1])}` : cycleLabel(month, cycle.startDay)}
            </Text>
          </Pressable>
          {range ? null : (
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Next period"
              onPress={() => {
                setDay('');
                setMonth(shiftMonthKey(month, 1));
              }}
            >
              <Icon name="chevron-forward" size={20} />
            </Pressable>
          )}
          <View style={{ flex: 1 }} />
          <Pressable
            hitSlop={8}
            onPress={() => {
              if (searching) setQuery('');
              setSearching((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Close search' : 'Search transactions'}
            style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: searching || query ? colors.primary : colors.primarySoft }}
          >
            <Icon name={searching ? 'close' : 'search'} size={16} color={searching || query ? '#fff' : colors.primary} />
          </Pressable>
          <Pressable
            onPress={() => setPeriodMenu((m) => !m)}
            accessibilityRole="button"
            accessibilityLabel="Choose period"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: periodMenu ? colors.primary : colors.primarySoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: periodMenu ? '#fff' : colors.primary }}>{PERIODS.find(([k]) => k === period)![1]} ▾</Text>
          </Pressable>
        </View>
        {periodMenu ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {PERIODS.map(([k, label]) => (
              <Chip
                key={k}
                label={label}
                selected={period === k}
                onPress={() => {
                  setPeriod(k);
                  setDay('');
                  setPeriodMenu(false);
                }}
              />
            ))}
          </View>
        ) : null}
        {period === 'custom' ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <DateField label="From" value={from} onChange={setFrom} quick={false} />
            </View>
            <View style={{ flex: 1 }}>
              <DateField label="To" value={to} onChange={setTo} quick={false} />
            </View>
          </View>
        ) : null}
        {calendar ? (
          <View style={{ gap: 6 }}>
            <Calendar
              value={day || undefined}
              marks={marks}
              onChange={(iso) => {
                setDay(iso === day ? '' : iso);
                setMonth(cycleKeyOf(iso, cycle.startDay));
                setPeriod('cycle');
              }}
            />
            {day ? <Chip label="Show the whole cycle" icon="close" onPress={() => setDay('')} /> : <Text style={styles.hint}>Tap a date to see that day. Red dot = money spent.</Text>}
          </View>
        ) : null}
        {/* Totals for the period, plus a one-line daily pulse */}
        <View style={{ borderRadius: 18, overflow: 'hidden' }}>
          <GradientBg id="txbg" />
          <View pointerEvents="none" style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, backgroundColor: '#ffffff10', top: -70, right: -50 }} />
          <View style={{ padding: 12, gap: 8 }}>
            <View style={{ flexDirection: 'row' }}>
              {(
                [
                  ['Received', totalIn, '#7EE3B5', '+'],
                  ['Spent', totalOut, '#FF9E8A', '−'],
                  ['Paid off', paid.reduce((s2, t) => s2 + t.amount, 0), '#AFC0FF', ''],
                ] as const
              ).map(([label, value, color, sign]) => {
                const box = (
                  <>
                    <Text style={{ color: '#ffffffaa', fontSize: 11 }}>{label}</Text>
                    <CountUp value={Math.abs(value)} format={(n) => `${sign}${compact(n)}`} style={{ color, fontSize: 16, fontWeight: '800' }} numberOfLines={1} />
                  </>
                );
                return label === 'Paid off' ? (
                  <Pressable key={label} onPress={() => setPaidOnly(!paidOnly)} accessibilityRole="button" accessibilityLabel={`Paid off, card bills and loans, ${compact(value)}. ${paidOnly ? 'Show all' : 'Show only these'}`} style={{ flex: 1, alignItems: 'center' }}>
                    {box}
                  </Pressable>
                ) : (
                  <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                    {box}
                  </View>
                );
              })}
            </View>
            {showPulse ? (
              <>
                <Text style={{ color: '#ffffffd9', fontSize: 12, textAlign: 'center' }}>
                  {todaySpent !== undefined ? `Today ${money(todaySpent)} · ` : ''}usually {money(Math.round(avgDay))} a day{daysLeft ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''}
                </Text>
              </>
            ) : null}
          </View>
        </View>
        {searching ? <TextInput autoFocus value={query} onChangeText={setQuery} accessibilityLabel="Search transactions" placeholder="Search shop, note, category…" placeholderTextColor={colors.muted} style={styles.input} /> : null}
        {/* Filters: type with counts, and one accounts pill */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {paidOnly ? (
            <Pressable onPress={() => setPaidOnly(false)} accessibilityRole="button" accessibilityLabel="Showing card bills and loan payments only. Clear" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>💳 Paid off ✕</Text>
            </Pressable>
          ) : null}
          {tag ? (
            <Pressable onPress={() => setTag(null)} accessibilityRole="button" accessibilityLabel={`Showing ${TAG_LABEL[tag].slice(2).trim()} only. Clear`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{TAG_LABEL[tag]} ✕</Text>
            </Pressable>
          ) : null}
          {(
            [
              ['all', 'All', colors.primary],
              ['expense', 'Spent', colors.danger],
              ['income', 'Received', colors.success],
              ['transfer', 'Transfers', colors.info],
            ] as const
          ).map(([k, label, c]) => {
            const on = type === k;
            return (
              <Pressable
                key={k}
                onPress={() => { setType(k); setPaidOnly(false); }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 999,
                  backgroundColor: on ? colors.primary : colors.card,
                  borderWidth: 1,
                  borderColor: on ? colors.primary : colors.border,
                }}
              >
                {k !== 'all' ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: on ? '#fff' : c }} /> : null}
                <Text style={{ color: on ? '#fff' : colors.text, fontWeight: '700', fontSize: 13 }}>{label}</Text>
                <View style={{ backgroundColor: on ? '#ffffff33' : colors.bg, borderRadius: 999, paddingHorizontal: 6 }}>
                  <Text style={{ color: on ? '#fff' : colors.muted, fontSize: 11, fontWeight: '800' }}>{counts[k]}</Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setAccSheet(true)}
            accessibilityRole="button"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: accountId ? colors.primary : colors.border,
              backgroundColor: accountId ? colors.primarySoft : colors.card,
            }}
          >
            <Icon name="wallet-outline" size={14} color={colors.primary} />
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{accountId ? acc(accountId)?.name : 'All accounts'} ▾</Text>
          </Pressable>
          <Pressable
            onPress={() => setFilterSheet(true)}
            accessibilityRole="button"
            accessibilityLabel={`Filters${nFilters ? `, ${nFilters} on` : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: nFilters ? colors.primary : colors.border, backgroundColor: nFilters ? colors.primarySoft : colors.card }}
          >
            <Icon name="options-outline" size={14} color={colors.primary} />
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>Filters{nFilters ? ` · ${nFilters}` : ''}</Text>
          </Pressable>
          {nFilters ? (
            <Pressable onPress={() => setFilter(NO_FILTER)} accessibilityRole="button" style={{ justifyContent: 'center', paddingHorizontal: 6 }}>
              <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Clear ✕</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
      <FlatList
        data={items}
        keyExtractor={(x) => (x.kind === 'day' ? `day-${x.date}` : x.kind === 'group' ? `g-${x.key}` : x.kind === 'more' ? `more-${x.key}` : x.t.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        ListHeaderComponent={
          <>
          {byCat.length ? (
            <View style={{ marginBottom: 12, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
              <View style={{ padding: 14, gap: 10 }}>
                <Pressable onPress={() => setShowChart((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showChart }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>{chartTab === 'calendar' ? 'Spending calendar' : 'Where the money went'}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12 }}>
                      {chartTab === 'calendar' ? 'Darker = more spent · tap a day' : `${byCat.length} categor${byCat.length === 1 ? 'y' : 'ies'} · tap one to filter`}
                    </Text>
                  </View>
                  <View style={{ backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{showChart ? 'Hide ▴' : 'Show ▾'}</Text>
                  </View>
                </Pressable>
                {showChart && showPulse ? (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(
                      [
                        ['categories', 'Categories', 'pie-chart-outline'],
                        ['calendar', 'Calendar', 'calendar-outline'],
                      ] as const
                    ).map(([k, label, icon]) => (
                      <Pressable
                        key={k}
                        onPress={() => setChartTab(k)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: chartTab === k }}
                        style={{ flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: chartTab === k ? colors.primary : colors.primarySoft }}
                      >
                        <Icon name={icon} size={13} color={chartTab === k ? '#fff' : colors.primary} />
                        <Text style={{ color: chartTab === k ? '#fff' : colors.primary, fontWeight: '700', fontSize: 12 }}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {showChart && showPulse && chartTab === 'calendar' ? (
                  <View style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row' }}>
                      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => (
                        <Text key={i} style={{ flex: 1, textAlign: 'center', color: colors.muted, fontSize: 11, fontWeight: '700' }}>
                          {w}
                        </Text>
                      ))}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                      {/* Blank cells so the first day lands under its weekday (Monday first) */}
                      {Array.from({ length: (new Date(`${cycleDays[0].iso}T00:00:00`).getDay() + 6) % 7 }, (_, i) => (
                        <View key={`b${i}`} style={{ width: `${100 / 7}%`, height: 42 }} />
                      ))}
                      {cycleDays.map((d) => {
                        const share = d.spent / maxDay;
                        return (
                          <Pressable
                            key={d.iso}
                            onPress={() => !d.future && setDay(d.iso)}
                            accessibilityRole="button"
                            accessibilityLabel={`${formatDate(d.iso)}: ${money(d.spent)}`}
                            style={{ width: `${100 / 7}%`, height: 42, padding: 2 }}
                          >
                            <View
                              style={{
                                flex: 1,
                                borderRadius: 8,
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderWidth: d.iso === todayIso ? 2 : 0,
                                borderColor: '#FFD978',
                                backgroundColor: d.future ? colors.bg : d.spent ? `rgba(255,158,138,${0.25 + share * 0.75})` : '#7EE3B533',
                              }}
                            >
                              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{Number(d.iso.slice(8))}</Text>
                              {!d.future && !d.spent ? <Text style={{ fontSize: 8 }}>🌿</Text> : null}
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'center' }}>🌿 no-spend day · {pastDays.filter((d) => !d.spent).length} so far this cycle</Text>
                  </View>
                ) : null}
                {showChart && (!showPulse || chartTab === 'categories') ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View>
                      <DonutChart
                        data={byCat.map((c, i) => ({ ...c, color: sliceColors[i] ?? '#B0BEC5' }))}
                        centerLabel={active ? (pickedLabel ?? 'Spent') : 'Spent'}
                        centerValue={compact(active ? list.reduce((s, t) => s + t.amount, 0) : totalOut)}
                        format={money}
                        maxSlices={5}
                        selected={active?.key}
                        onSelect={pickSlice}
                        size={128}
                        legend={false}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      {slices.map((c) => {
                        const on = active?.key === c.key;
                        const pct = totalOut > 0 ? c.value / totalOut : 0;
                        return (
                          <Pressable
                            key={c.key}
                            onPress={() => pickSlice(c.key, c.keys)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 7,
                              paddingHorizontal: 5,
                              paddingVertical: 3,
                              borderRadius: 8,
                              backgroundColor: on ? colors.primarySoft : 'transparent',
                              opacity: active && !on ? 0.5 : 1,
                            }}
                          >
                            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: c.color + '40', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.color }}>
                              <Icon name={c.icon} size={11} color={c.color} />
                            </View>
                            <View style={{ flex: 1, gap: 3 }}>
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                                <Text style={{ flex: 1, color: colors.text, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>
                                  {c.label}
                                </Text>
                                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{compact(c.value)}</Text>
                              </View>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.primarySoft, overflow: 'hidden' }}>
                                  <View style={{ width: `${Math.max(2, Math.round(pct * 100))}%`, height: '100%', borderRadius: 3, backgroundColor: c.color }} />
                                </View>
                                <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '700', width: 34, textAlign: 'right' }}>{Math.round(pct * 100)}%</Text>
                              </View>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
                {active ? (
                  <Pressable
                    onPress={() => setPicked(null)}
                    accessibilityRole="button"
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.primarySoft, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }}
                  >
                    <Text style={{ color: colors.text, fontWeight: '800', flex: 1 }} numberOfLines={1}>
                      Showing {pickedLabel} · {list.length} · {money(list.reduce((s, t) => s + t.amount, 0))}
                    </Text>
                    <Text style={{ color: colors.primary, fontWeight: '800' }}>Clear ✕</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
            {list.length ? (
              <Row style={{ justifyContent: 'space-between', marginTop: byCat.length ? 12 : 0 }}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>Group by</Text>
                <Row style={{ gap: 6 }}>
                  {(['week', 'day', 'month'] as const).map((g) => (
                    <Pressable key={g} onPress={() => setGroupBy(g)} accessibilityRole="button" accessibilityState={{ selected: groupBy === g }} style={{ paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: groupBy === g ? colors.primary : colors.border, backgroundColor: groupBy === g ? colors.primary : colors.card }}>
                      <Text style={{ color: groupBy === g ? '#fff' : colors.text, fontSize: 12, fontWeight: '700' }}>{g === 'week' ? 'Week' : g === 'day' ? 'Day' : 'Month'}</Text>
                    </Pressable>
                  ))}
                </Row>
              </Row>
            ) : null}
          </>
        }
        ListFooterComponent={
          hidden ? (
            <Pressable onPress={() => router.push('/premium')} accessibilityRole="button" style={{ marginTop: 12, borderRadius: 18, overflow: 'hidden' }}>
              <GradientBg id="histlock" colors={['#141A4A', '#3B2275', '#7A5A12']} />
              <View style={{ padding: 16, gap: 4, alignItems: 'center' }}>
                <Text style={{ fontSize: 30 }}>🔒</Text>
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 16, textAlign: 'center' }}>
                  {hidden} older {hidden === 1 ? 'entry is' : 'entries are'} saved safely
                </Text>
                <Text style={{ color: '#ffffffcc', fontSize: 13, textAlign: 'center' }}>The free plan shows the last {FREE_HISTORY_CYCLES} months. Premium shows your full history, any time.</Text>
                <Text style={{ color: '#FFD978', fontWeight: '900', marginTop: 4 }}>💎 See Premium ›</Text>
              </View>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 40 }}>{day ? '🌿' : '🧾'}</Text>
            </View>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{day ? 'Nothing spent this day' : 'Nothing here yet'}</Text>
            <Text style={[styles.hint, { textAlign: 'center' }]}>{day ? 'A no-spend day. Nice!' : 'Nothing matches this period and filter.'}</Text>
            <View style={{ width: 200 }}>
              <Button title="Add one" icon="add" onPress={() => router.push('/add')} />
            </View>
          </View>
        }
        renderItem={({ item: x, index }) => (
          <Rise index={Math.min(index, 10)}>
            {x.kind === 'group' ? (
              <GroupHeader g={x} money={money} compact={compact} onPress={() => { smoothLayout(); setToggled((m) => ({ ...m, [x.key]: !x.open })); }} />
            ) : x.kind === 'more' ? (
              <Pressable onPress={() => { smoothLayout(); setFull((m) => ({ ...m, [x.key]: true })); }} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 10 }}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Show {x.left} more ›</Text>
              </Pressable>
            ) : x.kind === 'day' ? (
              <DayHeader date={x.date} label={dayLabel(x.date)} out={x.out} avg={avgDay} biggest={x.date === biggestDay && x.out > 0} money={money} />
            ) : (
              <View
                style={{
                  backgroundColor: colors.card,
                  paddingHorizontal: 14,
                  borderTopLeftRadius: x.first ? 16 : 0,
                  borderTopRightRadius: x.first ? 16 : 0,
                  borderBottomLeftRadius: x.last ? 16 : 0,
                  borderBottomRightRadius: x.last ? 16 : 0,
                }}
              >
                <TxnRow t={x.t} accounts={data.accounts} categories={data.categories} members={data.members} money={money} detailed hideDate big={x.t.type === 'expense' && x.t.amount >= bigFrom} split={x.t.splitId && x.t.type === 'expense' ? splits.get(x.t.splitId) : undefined} interest={interestOf.get(x.t.id)} tag={tagOf(x.t)} onTag={(g) => { setTag(g); toast(`Showing ${TAG_LABEL[g].slice(2).trim()} entries · tap the chip at the top to clear`); }} />
                {x.last ? null : <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 52 }} />}
              </View>
            )}
          </Rise>
        )}
      />
      <Modal visible={accSheet} transparent animationType="slide" onRequestClose={() => setAccSheet(false)}>
        <Pressable noFeedback style={{ flex: 1, backgroundColor: '#0007' }} onPress={() => setAccSheet(false)} accessibilityLabel="Close" />
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 16 + insets.bottom, gap: 6, maxHeight: '70%' }}>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 4 }}>Show account</Text>
          <ScrollView style={{ flexShrink: 1 }}>
            {[{ id: '', name: 'All accounts', type: 'bank' as const }, ...data.accounts.filter((a) => !a.archived && a.type !== 'people')].map((a) => (
              <Pressable
                key={a.id || 'all'}
                onPress={() => {
                  setAccountId(a.id);
                  setAccSheet(false);
                }}
                accessibilityRole="button"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}
              >
                <Icon name={a.id ? ACCOUNT_TYPE_ICON[a.type] : 'apps-outline'} color={colors.primary} />
                <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: accountId === a.id ? '800' : '500' }}>{a.name}</Text>
                {accountId === a.id ? <Icon name="checkmark-circle" color={colors.primary} /> : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
      <FilterSheet
        visible={filterSheet}
        value={filter}
        onChange={setFilter}
        onClose={() => setFilterSheet(false)}
        categories={data.categories.filter((c) => data.transactions.some((t) => (t.categoryId ?? 'other') === c.id))}
        members={[{ id: '_family', name: 'Whole family' }, ...data.members]}
        shown={list.length}
      />
      <DescribeBar onPlus={() => router.push('/add')} />
    </View>
  );
}

const GROUP_LIMIT = 8;

/** One sheet for the extra filters: categories, who spent, amount range, with a bill photo. */
function FilterSheet({ visible, value, onChange, onClose, categories, members, shown }: { visible: boolean; value: TxnFilter; onChange: (f: TxnFilter) => void; onClose: () => void; categories: { id: string; name: string; icon: string; color: string }[]; members: { id: string; name: string }[]; shown: number }) {
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const num = (v: string) => (v.trim() ? parseNum(v) || undefined : undefined);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable noFeedback style={{ flex: 1, backgroundColor: '#0007' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 16 + insets.bottom, gap: 12, maxHeight: '82%' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>Filters</Text>
          <Pressable onPress={() => onChange(NO_FILTER)} accessibilityRole="button">
            <Text style={{ color: colors.primary, fontWeight: '800' }}>Reset</Text>
          </Pressable>
        </Row>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 14 }}>
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {categories.map((c) => {
                const on = value.categories.includes(c.id);
                return (
                  <Pressable key={c.id} onPress={() => onChange({ ...value, categories: toggle(value.categories, c.id) })} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? c.color : `${c.color}1f` }}>
                    <Icon name={c.icon} size={14} color={on ? '#fff' : c.color} />
                    <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13, fontWeight: '600' }}>{c.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {members.length > 2 ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Who spent</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {members.map((m) => (
                  <Chip key={m.id} label={m.name} selected={value.memberIds.includes(m.id)} onPress={() => onChange({ ...value, memberIds: toggle(value.memberIds, m.id) })} />
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Amount</Text>
            <Row style={{ gap: 8 }}>
              <TextInput value={value.min === undefined ? '' : String(value.min)} onChangeText={(v) => onChange({ ...value, min: num(v) })} keyboardType="decimal-pad" placeholder="From" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1, minWidth: 0 }]} accessibilityLabel="Amount from" />
              <TextInput value={value.max === undefined ? '' : String(value.max)} onChangeText={(v) => onChange({ ...value, max: num(v) })} keyboardType="decimal-pad" placeholder="To" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1, minWidth: 0 }]} accessibilityLabel="Amount to" />
            </Row>
            <Row style={{ gap: 6 }}>
              {[500, 1000, 5000].map((n) => (
                <Chip key={n} label={`Over ${n.toLocaleString()}`} selected={value.min === n && value.max === undefined} onPress={() => onChange({ ...value, min: n, max: undefined })} />
              ))}
            </Row>
          </View>
          <Chip label="Only with a bill photo" icon="camera-outline" selected={value.withPhoto} onPress={() => onChange({ ...value, withPhoto: !value.withPhoto })} />
        </ScrollView>
        <Button title={`Show ${shown} ${shown === 1 ? 'entry' : 'entries'}`} icon="checkmark" onPress={onClose} />
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Week or month heading: tap to open or close. Closed groups show a bar of where the money went. */
function GroupHeader({ g, money, compact, onPress }: { g: { title: string; count: number; out: number; inn: number; open: boolean; bar: { color: string; value: number }[] }; money: (n: number) => string; compact: (n: number) => string; onPress: () => void }) {
  const total = g.bar.reduce((s, b) => s + b.value, 0);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: g.open }} accessibilityLabel={`${g.title}, ${g.count} entries, spent ${money(g.out)}`} style={{ marginTop: 14, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Chevron open={g.open} color={colors.muted} />
        <Text style={{ color: colors.text, fontWeight: '900', fontSize: 15 }}>{g.title}</Text>
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
          <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>{g.count}</Text>
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ alignItems: 'flex-end' }}>
          {g.out ? <Text style={{ color: colors.danger, fontWeight: '900', fontSize: 13 }}>−{compact(g.out)}</Text> : null}
          {g.inn ? <Text style={{ color: colors.success, fontWeight: '900', fontSize: 13 }}>+{compact(g.inn)}</Text> : null}
        </View>
      </View>
      {!g.open && total > 0 ? (
        <View style={{ flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', gap: 2 }}>
          {g.bar.map((b, i) => (
            <View key={i} style={{ flex: b.value, backgroundColor: b.color }} />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

/** Day heading: calendar block, the day's spend and a bar against the usual day. */
function DayHeader({ date, label, out, avg, biggest, money }: { date: string; label: string; out: number; avg: number; biggest: boolean; money: (n: number) => string }) {
  const d = new Date(`${date}T00:00:00`);
  const ratio = avg > 0 ? out / avg : 0;
  const tone = !out ? colors.success : ratio <= 1 ? colors.success : ratio <= 1.5 ? colors.warning : colors.danger;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 16, paddingBottom: 8, paddingHorizontal: 2 }}>
      <View style={{ width: 40, height: 44, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: `${tone}22` }}>
        <Text style={{ color: tone, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 }}>{d.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}</Text>
        <Text style={{ color: tone, fontSize: 17, fontWeight: '900', lineHeight: 20 }}>{d.getDate()}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{label}</Text>
          {biggest ? (
            <View style={{ backgroundColor: colors.dangerSoft, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
              <Text style={{ color: colors.danger, fontSize: 10, fontWeight: '800' }}>Biggest day</Text>
            </View>
          ) : null}
          {!out ? (
            <View style={{ backgroundColor: colors.successSoft, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
              <Text style={{ color: colors.success, fontSize: 10, fontWeight: '800' }}>No spending 🌿</Text>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {out ? <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>−{money(out)}</Text> : null}
        </View>
        {out && avg > 0 ? (
          <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, (out / (avg * 2)) * 100)}%`, height: '100%', borderRadius: 2, backgroundColor: tone }} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
