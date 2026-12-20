import { router, useLocalSearchParams } from 'expo-router';
import { CurrencySwitch } from '../../components/CurrencyBits';
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Pressable } from '../../components/Tap';
import { DateField } from '../../components/DateField';
import { AreaChart, BarChart, CompareLines, DonutChart, HealthGauge } from '../../components/charts';
import { CountUp, Grow } from '../../components/Motion';
import Svg, { Circle } from 'react-native-svg';
import { GradientBg } from '../../components/GradientBg';
import { t } from '../../i18n';
import { Button, Card, Chip, Icon, InsightCard, Row, Screen, SectionTitle, styles } from '../../components/ui';
import {
  categoryChanges,
  cumulativeDaily,
  inMonth,
  expenses,
  incomes,
  monthlyTotals,
  needsWantsSavings,
  savingsRates,
  spendByMember,
  spendByMerchant,
  spendByPaymentMode,
  spendByCategory,
  spendByWeekday,
  sum,
  spreadTxns,
} from '../../logic/analytics';
import { addDays, currentCycleKey, cycleBounds, diffDays, formatDate, formatShortDate, monthLabel, parseDate, shiftMonthKey, toISODate } from '../../logic/dates';
import { inRange } from '../../logic/reports';
import type { Slice } from '../../logic/analytics';
import { generateInsights, healthScore, totalPotentialSaving } from '../../logic/insights';
import { priceRises } from '../../logic/coach';
import { shareMonthlyReport } from '../../services/monthlyPdf';
import { useAppData, useCycle, useMoney } from '../../store/hooks';
import { colors, isDark } from '../../theme';

type Range = 'month' | 'last' | '3m' | '6m' | '12m' | 'custom';
const RANGES: [Range, string][] = [
  ['month', 'This cycle'],
  ['last', 'Last cycle'],
  ['3m', '3 cycles'],
  ['6m', '6 cycles'],
  ['12m', '12 cycles'],
  ['custom', 'Pick dates'],
];
// Free: this cycle and last cycle. Longer views and your own dates are Premium.
const PREMIUM_RANGES: Range[] = ['3m', '6m', '12m', 'custom'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function Insights() {
  const data = useAppData();
  const { money, compact } = useMoney();
  const { width } = useWindowDimensions();
  const chartW = Math.min(width, 760) - 64;
  // Opened from the monthly summary notification: show the cycle that just finished.
  const [range, setRange] = useState<Range>(useLocalSearchParams<{ range?: string }>().range === 'last' ? 'last' : 'month');
  const [allTips, setAllTips] = useState(false);
  const [from, setFrom] = useState(() => toISODate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(() => toISODate(new Date()));
  const on = new Date();
  const { key, startDay } = useCycle();

  const v = useMemo(() => {
    const n = range === '3m' ? 3 : range === '6m' ? 6 : range === '12m' ? 12 : 1;
    const keys = range === 'last' ? [shiftMonthKey(key, -1)] : Array.from({ length: n }, (_, i) => shiftMonthKey(key, -i));
    // School fees, rent etc. paid for several months count a part in each month here.
    const all = spreadTxns(data.transactions);
    const txns = range === 'custom' ? inRange(all, from <= to ? from : to, from <= to ? to : from) : keys.flatMap((k) => inMonth(all, k, startDay));
    // Period shown in the picker: first day of the oldest cycle to the last day of the newest
    const span = range === 'custom' ? [from <= to ? from : to, from <= to ? to : from] : [toISODate(cycleBounds(keys[keys.length - 1], startDay).start), toISODate(cycleBounds(keys[0], startDay).end)];
    // Everything below follows the chosen period, compared with the period of the same length just before it.
    const start = parseDate(span[0]);
    const len = diffDays(parseDate(span[1]), start) + 1;
    const prevB =
      range === 'custom'
        ? { start: addDays(start, -len), end: addDays(start, -1) }
        : { start: cycleBounds(shiftMonthKey(keys[keys.length - 1], -keys.length), startDay).start, end: addDays(start, -1) };
    const prevLen = diffDays(prevB.end, prevB.start) + 1;
    const prev = inRange(all, toISODate(prevB.start), toISODate(prevB.end));
    const elapsed = Math.max(1, Math.min(diffDays(on, start) + 1, len));
    const pace = { current: cumulativeDaily(txns, start, elapsed), previous: cumulativeDaily(prev, prevB.start, prevLen) };
    // Cycles the period covers, for the income vs spending bars and the savings rate
    const lastKey = range === 'custom' ? currentCycleKey(parseDate(span[1]), startDay) : keys[0];
    let count = keys.length;
    if (range === 'custom') for (count = 1; count < 24 && shiftMonthKey(lastKey, -(count - 1)) > currentCycleKey(start, startDay); ) count++;
    const months = monthlyTotals(all, lastKey, count, startDay);
    // Budget-exceeded alerts live on the Budgets screen; Insights keeps saving ideas only.
    const insights = generateInsights(data, on).filter((i) => !i.id.startsWith('budget-over-'));
    return {
      pace,
      changes: categoryChanges(txns, prev, data.categories),
      ongoing: diffDays(on, start) >= 0 && diffDays(parseDate(span[1]), on) >= 0,
      daysLeft: Math.max(0, len - elapsed),
      months,
      rates: savingsRates(months),
      weekday: spendByWeekday(txns),
      byMode: spendByPaymentMode(txns, data.accounts),
      // Shops only: rent, EMIs and savings aren't places you choose to spend.
      merchants: spendByMerchant(
        txns.filter((t) => t.categoryId !== 'rent' && t.categoryId !== 'emi' && data.categories.find((c) => c.id === t.categoryId)?.kind !== 'saving'),
        5,
      ),
      members: spendByMember(txns, data.members),
      nws: needsWantsSavings(txns, data.categories),
      byCat: spendByCategory(txns, data.categories),
      income: sum(incomes(txns)),
      spent: sum(expenses(txns)),
      span,
      insights,
      potential: totalPotentialSaving(insights),
      health: healthScore(data, on),
      rises: priceRises(data.transactions, on),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, range, key, startDay, from, to]);

  const day = v.pace.current.length;
  const nowSpent = v.pace.current[day - 1] ?? 0;
  const thenSpent = v.pace.previous[Math.min(day, v.pace.previous.length) - 1] ?? 0;
  const paceDiff = nowSpent - thenSpent;
  const n = range === '3m' ? 3 : range === '6m' ? 6 : range === '12m' ? 12 : 1;
  const periodName = range === 'month' ? 'this cycle' : range === 'last' ? 'last cycle' : range === 'custom' ? 'these dates' : `these ${n} cycles`;
  const beforeName = range === 'month' ? 'last cycle' : range === 'last' ? 'the cycle before' : range === 'custom' ? 'the same days before' : `the ${n} cycles before`;
  const ratesWithIncome = v.rates.filter((_, i) => v.months[i].income > 0);
  const avgRate = ratesWithIncome.length ? Math.round(ratesWithIncome.reduce((s, r) => s + r, 0) / ratesWithIncome.length) : null;
  const topDay = v.weekday.indexOf(Math.max(...v.weekday));
  const tips = allTips ? v.insights : v.insights.slice(0, 3);
  const spentTotal = v.byMode.reduce((t2, m) => t2 + m.value, 0);
  const catTotal = v.byCat.reduce((t2, c) => t2 + c.value, 0);

  return (
    <Screen>
      <CurrencySwitch />
      {/* Financial health: gauge beside the factor bars, in the app's hero colours */}
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="healthbg" />
        <View style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff12', top: -90, right: -70 }} />
        <View style={{ padding: 14, gap: 8 }}>
          <Text style={{ color: '#ffffffcc', fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>{t('Financial health').toUpperCase()}</Text>
          <Row style={{ gap: 12, alignItems: 'center' }}>
            <HealthGauge score={v.health.score} label={v.health.label} size={130} light />
            <View style={{ flex: 1, gap: 7 }}>
              {v.health.parts.map((p, i) => {
                const ok = p.score / p.max >= 0.6;
                return (
                  <View key={p.name} style={{ gap: 3 }}>
                    <Row style={{ gap: 4 }}>
                      <Text style={{ flex: 1, color: '#ffffffe6', fontSize: 11, fontWeight: '600' }} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={{ color: ok ? '#7EE3B5' : '#FFD978', fontSize: 11, fontWeight: '800' }}>
                        {p.score}/{p.max}
                      </Text>
                    </Row>
                    <View style={{ height: 5, borderRadius: 3, backgroundColor: '#ffffff26', overflow: 'hidden' }}>
                      <Grow from="left" delay={300 + i * 120}>
                        <View style={{ width: `${Math.round((p.score / p.max) * 100)}%`, height: 5, borderRadius: 3, backgroundColor: ok ? '#7EE3B5' : '#FFD978' }} />
                      </Grow>
                    </View>
                  </View>
                );
              })}
            </View>
          </Row>
        </View>
      </View>

      {/* Period for the tiles and spending charts below */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {RANGES.map(([k, l]) => (
          <Chip
            key={k}
            label={PREMIUM_RANGES.includes(k) && !data.settings.premium ? `${l} 💎` : l}
            icon={k === 'custom' ? 'calendar-outline' : undefined}
            selected={range === k}
            onPress={() => (PREMIUM_RANGES.includes(k) && !data.settings.premium ? router.push('/premium') : setRange(k))}
          />
        ))}
      </ScrollView>
      {range === 'custom' ? (
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><DateField label="From" value={from} onChange={setFrom} quick={false} /></View>
          <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} quick={false} /></View>
        </Row>
      ) : (
        <Text style={{ color: DIM, fontSize: 12, marginTop: -4 }}>
          {formatDate(v.span[0])} – {formatDate(v.span[1])}
        </Text>
      )}
      <Row style={{ gap: 8 }}>
        {(
          [
            ['Income', v.income, MINT, 'arrow-down-circle'],
            ['Spent', v.spent, CORAL, 'arrow-up-circle'],
            ['Saved', v.income - v.spent, GOLD, 'leaf'],
          ] as const
        ).map(([label, value, c, icon]) => (
          <View key={label} style={{ flex: 1, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, borderTopWidth: 2, borderTopColor: c, paddingVertical: 8, paddingHorizontal: 10, gap: 2 }}>
            <Row style={{ gap: 4 }}>
              <Icon name={icon} size={13} color={c} />
              <Text style={{ color: DIM, fontSize: 11, fontWeight: '700' }}>{label}</Text>
            </Row>
            <CountUp value={value} format={compact} style={{ color: WHITE, fontSize: 16, fontWeight: '900' }} numberOfLines={1} />
          </View>
        ))}
      </Row>

      {/* Six months of money in and out */}
      <Panel id="iobg" tone={MINT}>
        <CardHead icon="bar-chart-outline" title="Income vs spending" note={`${v.months.length} cycle${v.months.length === 1 ? '' : 's'}${avgRate === null ? '' : ` · you keep ${avgRate}% on average`}`} tone={MINT} />
          <BarChart
            labels={v.months.map((m) => monthLabel(m.key).slice(0, 3))}
            series={[
              { name: 'Income', color: MINT, values: v.months.map((m) => m.income) },
              { name: 'Spent', color: CORAL, values: v.months.map((m) => m.expense) },
            ]}
            width={chartW - 4}
            height={150}
            format={compact}
          />
      </Panel>

      {/* Suggestions */}
      {v.potential > 0 ? (
        <Card style={{ backgroundColor: colors.successSoft, gap: 6 }}>
          <Text style={[styles.itemTitle, { color: colors.success }]}>You could save {money(v.potential)} a month</Text>
          <Text style={styles.insightText}>That’s {money(v.potential * 12)} a year if you follow these suggestions.</Text>
          <Button title="Try the cut-back simulator" variant="secondary" icon="options-outline" onPress={() => router.push('/simulator')} />
        </Card>
      ) : null}
      {tips.map((i) => (
        <InsightCard key={i.id} insight={i} money={money} />
      ))}
      {v.insights.length > 3 ? (
        <Pressable onPress={() => setAllTips((x) => !x)} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>{allTips ? 'Show fewer' : `Show all ${v.insights.length} suggestions`}</Text>
        </Pressable>
      ) : null}

      {/* Regular payments that got dearer */}
      {v.rises.length ? (
        <>
          <SectionTitle title="Prices that went up" />
          <Card style={{ gap: 10 }}>
            {v.rises.slice(0, 5).map((r) => (
              <Row key={r.merchant} style={{ gap: 10 }}>
                <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="trending-up" size={18} color={colors.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{r.merchant}</Text>
                  <Text style={styles.hint}>{money(r.before)} → {money(r.now)} · last paid {formatShortDate(parseDate(r.date))}</Text>
                </View>
                <View style={{ backgroundColor: colors.dangerSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: colors.danger, fontWeight: '800', fontSize: 12 }}>+{r.pct}%</Text>
                </View>
              </Row>
            ))}
            <Text style={styles.hint}>Worth a call: ask for a better plan, or switch.</Text>
          </Card>
        </>
      ) : null}

      <Row style={{ gap: 10 }}>
        <Pressable onPress={() => router.push('/week')} accessibilityRole="button" style={{ flex: 1, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ padding: 12, gap: 2 }}>
            <Text style={{ fontSize: 20 }}>📖</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>Where did it go?</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>Your week in 5 cards</Text>
          </View>
        </Pressable>
        <Pressable onPress={() => router.push('/afford')} accessibilityRole="button" style={{ flex: 1, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ padding: 12, gap: 2 }}>
            <Text style={{ fontSize: 20 }}>🤔</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>Can I afford it?</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>Check a big purchase</Text>
          </View>
        </Pressable>
      </Row>
      <Pressable onPress={() => (data.settings.premium ? shareMonthlyReport(data, money).catch(() => undefined) : router.push('/premium'))} accessibilityRole="button" style={{ borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderTopWidth: 2, borderTopColor: '#C9A54C' }}>
        <Row style={{ padding: 12, gap: 10 }}>
          <Text style={{ fontSize: 20 }}>📰</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '800' }}>Last month’s money report</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>Wins, budgets and tips as a PDF{data.settings.premium ? '' : ' · 💎 Premium'}</Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.muted} />
        </Row>
      </Pressable>

      {/* Pace: are we spending faster than last cycle? */}
      <SectionTitle title="Spending pace" />
      <Panel id="pacebg" tone={BLUE}>
        <CardHead icon="speedometer-outline" title={thenSpent === 0 && nowSpent === 0 ? `No spending in ${periodName}` : paceDiff > 0 ? `${money(paceDiff)} more than ${beforeName}` : `${money(-paceDiff)} less than ${beforeName}`} note={`By day ${day} · spent ${money(nowSpent)}${v.ongoing ? ` · ${v.daysLeft} days left` : ''}`} tone={paceDiff > 0 ? CORAL : MINT} />
        <CompareLines current={v.pace.current} previous={v.pace.previous} width={chartW - 4} format={compact} labels={[periodName.replace(/^./, (c) => c.toUpperCase()), beforeName.replace(/^./, (c) => c.toUpperCase())]} />
      </Panel>

      {/* What changed */}
      {v.changes.length ? (
        <>
          <SectionTitle title={`What changed vs ${beforeName}`} />
          <Panel id="changebg" tone={CORAL}>
            {v.changes.map((c) => {
              const max = Math.max(...v.changes.map((x) => Math.abs(x.diff)));
              const up = c.diff > 0;
              return (
                <View key={c.key} style={{ gap: 5 }}>
                  <Row style={{ gap: 10 }}>
                    <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.color + '2e' }}>
                      <Icon name={up ? 'arrow-up' : 'arrow-down'} size={15} color={c.color} />
                    </View>
                    <Text style={{ flex: 1, color: WHITE, fontWeight: '700', fontSize: 14 }}>{c.label}</Text>
                    <Text style={{ fontWeight: '900', fontSize: 14, color: up ? CORAL : MINT }}>
                      {up ? '+' : '−'}
                      {money(Math.abs(c.diff))}
                    </Text>
                  </Row>
                  <Bar value={Math.abs(c.diff) / max} color={c.color} />
                  <Text style={{ color: DIM, fontSize: 12 }}>
                    {money(c.before)} → {money(c.now)}
                  </Text>
                </View>
              );
            })}
          </Panel>
        </>
      ) : null}

      {/* Savings rate trend */}
      <SectionTitle title={`Savings rate · ${v.months.length} cycle${v.months.length === 1 ? '' : 's'}`} />
      <Panel id="ratebg" tone={MINT}>
        <CardHead icon="leaf-outline" title={avgRate === null ? 'Add income to see your savings rate' : `You keep ${avgRate}% of income`} note="A healthy target is 20% or more" tone={avgRate !== null && avgRate >= 20 ? MINT : GOLD} />
        {v.months.length > 1 ? <AreaChart values={v.rates} labels={v.months.map((m) => `${monthLabel(m.key).slice(0, 3)} ${v.rates[v.months.indexOf(m)]}%`)} width={chartW - 4} height={110} lineColor={MINT} /> : null}
      </Panel>

      {/* Spending patterns, for the chosen period */}
      <SectionTitle title={`Spending patterns · ${RANGES.find(([k]) => k === range)?.[1].toLowerCase()}`} />

      {v.byCat.length ? (
        <Panel id="catbg" tone={CORAL}>
          <CardHead icon="pie-chart-outline" title="Where the money went" note={`${v.byCat[0].label} is the biggest · ${pct(v.byCat[0].value, catTotal)}%`} tone={GOLD} />
          <PickDonut data={v.byCat} centerLabel="Spent" format={money} compact={compact} size={140} maxSlices={5} />
        </Panel>
      ) : null}

      <Panel id="nwsbg" tone={BLUE}>
        <CardHead icon="git-branch-outline" title="Needs · Wants · Savings" note="Compared with the 50-30-20 rule" tone={BLUE} />
        {v.income > 0 ? (
          <Row style={{ gap: 4 }}>
            <Ring value={v.nws.needs / v.income} color={BLUE} label="Needs" ideal={50} />
            <Ring value={v.nws.wants / v.income} color={GOLD} label="Wants" ideal={30} />
            <Ring value={v.nws.savings / v.income} color={MINT} label="Savings" ideal={20} />
          </Row>
        ) : null}
        {v.income === 0 ? <Text style={{ color: DIM, fontSize: 12 }}>Add your income to compare against the 50-30-20 rule.</Text> : null}
      </Panel>

      {v.weekday.some((x) => x > 0) ? (
        <Panel id="weekbg" tone={GOLD}>
          <CardHead icon="calendar-outline" title="Spending by day of the week" note={`Most spent on ${WEEKDAY_NAMES[topDay]}s`} tone={GOLD} />
          <BarChart labels={WEEKDAYS} series={[{ name: 'Spent', color: GOLD, values: v.weekday }]} barColors={WEEKDAYS.map((_, i) => (i === topDay ? CORAL : RAINBOW[i % RAINBOW.length]))} width={chartW - 4} height={150} format={compact} />
        </Panel>
      ) : null}

      {v.byMode.length ? (
        <Panel id="paybg" tone={VIOLET}>
          <CardHead icon="card-outline" title="How you pay" note={`Most by ${v.byMode[0].label} · ${pct(v.byMode[0].value, spentTotal)}%`} tone={BLUE} />
          <PickDonut data={v.byMode.map((m) => ({ ...m, color: MODE_COLOR[m.key] ?? GOLD }))} centerLabel="Paid" format={money} compact={compact} size={130} />
          {pct(v.byMode.find((m) => m.key === 'credit_card')?.value ?? 0, spentTotal) >= 40 ? (
            <Text style={{ color: GOLD, fontSize: 12 }}>💡 Over 40% goes on credit cards. Pay the full bill each month to avoid interest.</Text>
          ) : null}
        </Panel>
      ) : null}

      {v.merchants.length ? (
        <Panel id="shopbg" tone={GOLD}>
          <CardHead icon="storefront-outline" title="Top places you spend" note={`${v.merchants[0].merchant} leads with ${money(v.merchants[0].total)}`} tone={GOLD} />
          {v.merchants.map((m, i) => (
            <Row key={m.merchant} style={{ gap: 12 }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: (MEDALS[i] ?? WHITE) + '33' }}>
                <Text style={{ color: MEDALS[i] ?? WHITE, fontWeight: '900', fontSize: 13 }}>{i + 1}</Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Row style={{ gap: 8 }}>
                  <Text style={{ flex: 1, color: WHITE, fontWeight: '700', fontSize: 14 }} numberOfLines={1}>
                    {m.merchant}
                  </Text>
                  <Text style={{ color: WHITE, fontWeight: '800', fontSize: 14 }}>{money(m.total)}</Text>
                </Row>
                <Bar value={m.total / v.merchants[0].total} color={MEDALS[i] ?? BLUE} />
                <Text style={{ color: DIM, fontSize: 12 }}>
                  {m.count} visit{m.count === 1 ? '' : 's'}
                  {m.count > 1 ? ` · about ${money(Math.round(m.total / m.count))} each time` : ''}
                </Text>
              </View>
            </Row>
          ))}
        </Panel>
      ) : null}

      {v.members.length > 1 || (v.members[0] && v.members[0].id !== '_family') ? (
        <Panel id="whobg" tone={MINT}>
          <CardHead icon="people-outline" title="Who spends" note={`Shared and personal spending · ${money(spentTotal)}`} tone={MINT} />
          <PickDonut data={v.members.map((m, i) => ({ key: m.id, label: m.name, value: m.total, color: PEOPLE_COLORS[i % PEOPLE_COLORS.length] }))} centerLabel="Spent" format={money} compact={compact} size={130} />
        </Panel>
      ) : null}
    </Screen>
  );
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
// Same look as the Financial health card: hero gradient, white text, bright accents.
// Calm white cards (dark cards in dark mode); bright accents only on small marks.
const WHITE = colors.text;
const DIM = colors.muted;
const TRACK = isDark ? '#ffffff1a' : '#EFEBE1';
const GOLD = isDark ? '#FFD978' : '#B8912F';
const MINT = isDark ? '#7EE3B5' : '#0E8A7A';
const CORAL = isDark ? '#FF9E8A' : '#C2414F';
const BLUE = isDark ? '#9CC3FF' : '#2F6FC4';
const MODE_COLOR: Record<string, string> = { bank: BLUE, credit_card: CORAL, debit_card: '#2BB3C0', wallet: '#9B6FE0', cash: MINT };
const VIOLET = isDark ? '#C9A7FF' : '#7A4FD0';
const RAINBOW = [BLUE, MINT, GOLD, VIOLET, '#2BB3C0', '#E07A5F', '#5C7CFA'];
const MEDALS = [GOLD, '#D5DCE4', '#E9A36A'];
const PEOPLE_COLORS = [BLUE, CORAL, MINT, GOLD, '#C9A7FF', '#7FDBEA'];

function CardHead({ icon, title, note, tone }: { icon: string; title: string; note: string; tone: string }) {
  return (
    <Row style={{ gap: 10 }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tone + '26' }}>
        <Icon name={icon} size={18} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: WHITE, fontSize: 16, fontWeight: '800' }}>{title}</Text>
        <Text style={{ color: DIM, fontSize: 12 }} numberOfLines={1}>
          {note}
        </Text>
      </View>
    </Row>
  );
}

/** Thin bar on a white track; `mark` draws a target line (e.g. the 50-30-20 ideal). */
function Bar({ value, color, mark }: { value: number; color: string; mark?: number }) {
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: TRACK }}>
      <View style={{ width: `${Math.min(100, Math.max(2, value * 100))}%`, height: '100%', borderRadius: 3, backgroundColor: color }} />
      {mark ? <View style={{ position: 'absolute', left: `${mark * 100}%`, top: -3, width: 2, height: 12, borderRadius: 1, backgroundColor: WHITE }} /> : null}
    </View>
  );
}

/** A white card (dark in dark mode) with a soft glow and top edge in the chart's colour. */
function Panel({ children, tone = GOLD }: { id: string; tone?: string; children: ReactNode }) {
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, borderTopWidth: 3, borderTopColor: tone, padding: 16, gap: 12, overflow: 'hidden' }}>
      <View pointerEvents="none" style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, backgroundColor: tone + (isDark ? '14' : '12'), top: -70, right: -50 }} />
      {children}
    </View>
  );
}

/** Donut where tapping a slice (or its legend row) highlights it and shows its amount in the middle; tap again to clear. */
function PickDonut({ data, centerLabel, format, compact, size, maxSlices }: { data: Slice[]; centerLabel: string; format: (n: number) => string; compact: (n: number) => string; size: number; maxSlices?: number }) {
  const [picked, setPicked] = useState<{ key: string; keys: string[] } | null>(null);
  const on = picked && data.some((d) => picked.keys.includes(d.key)) ? picked : null; // forget a pick that left with a period change
  const total = data.reduce((t2, d) => t2 + d.value, 0);
  const value = on ? data.filter((d) => on.keys.includes(d.key)).reduce((t2, d) => t2 + d.value, 0) : total;
  const label = on ? (on.key === '_rest' ? 'Others' : (data.find((d) => d.key === on.key)?.label ?? centerLabel)) : centerLabel;
  return (
    <View style={{ gap: 10 }}>
      <DonutChart
        data={data}
        centerLabel={label}
        centerValue={compact(value)}
        format={format}
        size={size}
        maxSlices={maxSlices}
        selected={on?.key}
        onSelect={(key, keys) => setPicked(on?.key === key ? null : { key, keys })}
      />
      {on ? (
        <Pressable onPress={() => setPicked(null)} accessibilityRole="button" accessibilityLabel="Show all" hitSlop={6} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 }}>
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 12 }}>
            Showing {label} · {pct(value, total)}%
          </Text>
          <Text style={{ color: colors.primary, fontWeight: '900', fontSize: 12 }}>Show all ✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A ring showing a share of income, with the 50-30-20 ideal underneath. */
function Ring({ value, color, label, ideal }: { value: number; color: string; label: string; ideal: number }) {
  const size = 84;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, value));
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color + '26'} strokeWidth={stroke} fill="none" />
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </Svg>
        <Text style={{ color, fontSize: 18, fontWeight: '900' }}>{Math.round(value * 100)}%</Text>
      </View>
      <Text style={{ color: WHITE, fontWeight: '800', fontSize: 13 }}>{label}</Text>
      <Text style={{ color: DIM, fontSize: 11 }}>ideal {ideal}%</Text>
    </View>
  );
}
