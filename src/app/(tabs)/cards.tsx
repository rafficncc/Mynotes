import { parseNum } from '../../logic/money';
import { CurrencySwitch } from '../../components/CurrencyBits';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '../../components/Tap';
import Svg, { Circle } from 'react-native-svg';
import { GradientBg } from '../../components/GradientBg';
import { HBars } from '../../components/charts';
import { Breathe, CountUp, Spin } from '../../components/Motion';
import { CardChip, CardFace, CardSkin, cardLook, NetworkMark } from '../../components/CardArt';
import { inMonth } from '../../logic/analytics';
import { TipCard } from '../../components/TipCard';
import { Button, Card, Chip, ChipRow, Empty, Field, Fab, Icon, ProgressBar, Row, Screen, SectionTitle, styles } from '../../components/ui';
import { cardCycleInfo, cardTransactionsIn, comingBills, lastStatementDate, isCreditCardConfigured, recommendCards, statementPeriods, type CardCycleInfo, type CardRecommendation } from '../../logic/creditCard';
import type { Account, EmiPlan } from '../../logic/types';
import { billedInstalments, emiStatus, onCardBill } from '../../logic/emi';
import { TxnRow } from '../../components/TxnRow';
import { addDays, diffDays, formatShortDate, toISODate } from '../../logic/dates';
import { estimatedRewards } from '../../logic/trackers';
import { useAppData, useBalances, useCycle, useMoney } from '../../store/hooks';
import { colors } from '../../theme';

/** Small ring for use on a coloured card. */
function MiniRing({ value, size = 46 }: { value: number; size?: number }) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#ffffff40" strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={v > 0.3 ? '#FFD978' : '#7EE3B5'} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{Math.round(value * 100)}%</Text>
    </View>
  );
}

const WHEN = [
  { label: 'Today', days: 0 },
  { label: 'In 3 days', days: 3 },
  { label: 'Next week', days: 7 },
  { label: 'In 15 days', days: 15 },
];

export default function SmartCard() {
  const data = useAppData();
  const balances = useBalances();
  const { money, compact } = useMoney();
  const cycle = useCycle();
  const [amount, setAmount] = useState('');
  const [whenDays, setWhenDays] = useState(0);
  const on = new Date();

  const allCards = data.accounts.filter((a) => a.type === 'credit_card' && !a.archived);
  const cards = allCards.filter(isCreditCardConfigured);
  const missing = allCards.filter((a) => !isCreditCardConfigured(a));
  const purchaseDate = addDays(on, whenDays);
  const amt = parseNum(amount) || 0;

  const recs = useMemo(() => recommendCards(cards, balances, purchaseDate, amt, data.emis), [cards, balances, whenDays, amt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Today's ranking (no amount): the winner is free, the rest of the ranking is Premium.
  const today = useMemo(() => recommendCards(cards, balances, on, 0, data.emis), [cards, balances]); // eslint-disable-line react-hooks/exhaustive-deps
  const infos = useMemo(
    () => cards.map((c) => cardCycleInfo(c, data.transactions, balances[c.id] ?? 0, on, data.emis)),
    [cards, data.transactions, balances], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Totals across all cards, and this cycle's spending on each card
  const totals = useMemo(() => {
    const outstanding = infos.reduce((s, i) => s + i.outstanding, 0);
    const due = infos.reduce((s, i) => s + i.amountDue, 0);
    const limit = infos.reduce((s, i) => s + (i.account.creditLimit ?? 0), 0);
    const available = infos.reduce((s, i) => s + (i.available ?? 0), 0);
    const cycleTxns = inMonth(data.transactions, cycle.key, cycle.startDay);
    const spend = allCards.map((c, idx) => ({ label: c.name, value: Math.round(cycleTxns.filter((t) => t.type === 'expense' && t.accountId === c.id).reduce((s2, t) => s2 + t.amount, 0)), color: cardLook(c, idx).accent }));
    return { outstanding, due, limit, available, util: limit ? outstanding / limit : null, spend };
  }, [infos, data.transactions, cycle.key, cycle.startDay]); // eslint-disable-line react-hooks/exhaustive-deps

  // Plain-English reasons for a card's rank
  const cardReasons = (r: CardRecommendation, when: Date, spend: number) => [
    r.sinceBill <= 5 ? `📅 Billed ${r.sinceBill === 0 ? 'today' : `${r.sinceBill} day${r.sinceBill === 1 ? '' : 's'} ago`}, so spends now get the longest time to pay` : r.freeDays < 25 ? `📅 Bill comes in ${diffDays(r.statementDate, when)} days, so less time to pay` : `📅 Billed ${r.sinceBill} days ago · ${r.freeDays} days to pay`,
    ...(r.utilAfter > 0.3 ? [`⚠️ ${Math.round(r.utilAfter * 100)}% of its limit is used (keep under 30%)`] : r.utilAfter ? [`📊 Limit use stays at ${Math.round(r.utilAfter * 100)}%, under the healthy 30%`] : []),
    ...(r.account.rewardRate ? [spend ? `🎁 About ${money((spend * r.account.rewardRate) / 100)} back in rewards` : `🎁 Earns ${r.account.rewardRate}% back in rewards`] : []),
  ];

  if (allCards.length === 0) {
    return (
      <Screen>
        {/* Cards may be in the other currency: let the switch show them */}
        <CurrencySwitch />
        <Empty
          icon="card-outline"
          title="Add your credit cards"
          text="Enter each card's billing date and due date once. FamilyFin then tells you which card to swipe for the longest interest-free period – up to 50 days."
        />
        <Button title="Add a credit card" icon="add" onPress={() => router.push('/account-form?type=credit_card')} />
      </Screen>
    );
  }

  const premium = !!data.settings.premium;
  const best = today[0];
  const indexOf = (id: string) => allCards.findIndex((c) => c.id === id);
  const lookOf = (id: string) => cardLook(allCards[indexOf(id)] ?? {}, indexOf(id));
  const B = best ? lookOf(best.account.id) : null;
  const tooSmall = amt > 0 ? cards.filter((c) => !recs.some((r) => r.account.id === c.id)) : [];
  const whenLabel = WHEN.find((w) => w.days === whenDays)?.label ?? 'Today';

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <CurrencySwitch />
      <TipCard
        id="cards"
        title="How Smart Card works"
        points={[
          'Each card has a billing day (statement) and a due day. Spends right after the billing day get the longest time to pay – up to 50 days.',
          'The card at the top is the best one to swipe today. Premium ranks all your cards and plans big buys for a later date.',
          'When you add an expense, FamilyFin also tells you if another card would be better.',
          'Always pay the full bill by the due date to keep it interest-free.',
        ]}
      />

      {best ? (
        <>
          <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>🏆 TODAY’S BEST CARD</Text>
          {/* The winner, drawn as the card itself with a gold edge */}
          <View style={{ borderRadius: 22, padding: 2, backgroundColor: '#E5C46A', shadowColor: '#C9A54C', shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}>
            <View style={{ borderRadius: 20, overflow: 'hidden' }}>
              <CardSkin id={`best${best.account.id}`} colors={B!.colors} dark={B!.text !== '#FFFFFF'} />
              <View style={{ padding: 16, gap: 10 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Breathe>
                    <View style={{ backgroundColor: '#FFD978', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 }}>
                      <Text style={{ color: '#1B1F5E', fontSize: 10, fontWeight: '900', letterSpacing: 1 }}>SWIPE THIS TODAY</Text>
                    </View>
                  </Breathe>
                  {best.account.cardNetwork ? (
                    <NetworkMark network={best.account.cardNetwork} size={20} color={B!.text} />
                  ) : (
                    <View style={{ transform: [{ rotate: '90deg' }] }}>
                      <Icon name="wifi" color={B!.soft} size={18} />
                    </View>
                  )}
                </Row>
                <Row style={{ gap: 12 }}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ color: B!.text, fontSize: 20, fontWeight: '900' }} numberOfLines={1}>{best.account.name}</Text>
                    <Text style={{ color: B!.soft, fontSize: 12 }}>Bill {formatShortDate(best.statementDate)} · pay by {formatShortDate(best.dueDate)}</Text>
                    <View style={{ marginTop: 8 }}>
                      <CardChip w={36} />
                    </View>
                  </View>
                  <DaysRing days={best.freeDays} color={B!.text} soft={B!.soft} />
                </Row>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ color: B!.soft, fontSize: 12, flex: 1 }} numberOfLines={1}>
                    {best.available !== null ? `${compact(best.available)} limit free · ${Math.round(best.utilAfter * 100)}% used` : 'Interest-free if paid in full'}
                  </Text>
                  <Pressable onPress={() => router.push(`/add?type=expense&accountId=${best.account.id}`)} accessibilityRole="button" style={{ backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                    <Text style={{ color: B!.colors[0], fontWeight: '900', fontSize: 13 }}>Use this card ›</Text>
                  </Pressable>
                </Row>
              </View>
            </View>
          </View>

          {/* The rest of the ranking (Premium) */}
          {today.length > 1 ? (
            <Card style={{ gap: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={styles.itemTitle}>Your other cards</Text>
                <Text style={styles.hint}>interest-free days</Text>
              </Row>
              {premium ? (
                today.slice(1).map((r, i) => (
                  <RankRow key={r.account.id} medal={['🥈', '🥉'][i] ?? `${i + 2}`} look={lookOf(r.account.id)} card={r.account} index={indexOf(r.account.id)} name={r.account.name} days={r.freeDays} share={r.freeDays / Math.max(1, best.freeDays)} />
                ))
              ) : (
                <Locked label="Unlock the full ranking">
                  {today.slice(1, 3).map((r, i) => (
                    <RankRow key={r.account.id} medal={['🥈', '🥉'][i]} look={cardLook({ cardFinish: 'platinum' }, 0)} card={{ id: `lock${i}`, name: '', cardFinish: 'platinum' }} index={0} name="•••• ••••" days={null} share={0.6 - i * 0.25} />
                  ))}
                </Locked>
              )}
            </Card>
          ) : null}
        </>
      ) : null}

      {/* Plan a big buy (Premium) */}
      {premium ? (
        <Card style={{ gap: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={styles.itemTitle}>🛒 Plan a big buy</Text>
            <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '900' }}>💎 PREMIUM</Text>
          </Row>
          <Field label="How much will you spend?" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 45000" />
          <ChipRow>
            {WHEN.map((w) => (
              <Chip key={w.label} label={w.label} selected={whenDays === w.days} onPress={() => setWhenDays(w.days)} />
            ))}
          </ChipRow>
          <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 4 }}>
            {recs.length === 0 ? (
              <Text style={[styles.insightText, { color: colors.danger }]}>No card has enough limit left for {money(amt)}.</Text>
            ) : (
              <Text style={styles.insightText}>
                {whenLabel === 'Today' ? 'Today' : `On ${formatShortDate(purchaseDate)}`}, use <Text style={{ fontWeight: '900' }}>{recs[0].account.name}</Text> · {recs[0].freeDays} days to pay, by {formatShortDate(recs[0].dueDate)}.
              </Text>
            )}
            {tooSmall.map((c) => (
              <Text key={c.id} style={styles.hint}>{c.name} can’t take {money(amt)} (not enough limit left).</Text>
            ))}
          </View>
        </Card>
      ) : best ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.itemTitle}>🛒 Plan a big buy</Text>
          <Locked label="Plan a big buy" note="Amount + date · checks each card’s limit">
            <View style={{ height: 40, borderRadius: 12, backgroundColor: colors.bg }} />
            <Row style={{ gap: 6 }}>
              {WHEN.slice(0, 3).map((w) => (
                <View key={w.label} style={{ width: 80, height: 28, borderRadius: 999, backgroundColor: colors.bg }} />
              ))}
            </Row>
          </Locked>
        </Card>
      ) : null}

      {/* Why the winner (Premium) */}
      {premium && best ? (
        <Card style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={styles.itemTitle} numberOfLines={1}>Why {best.account.name}?</Text>
            <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '900' }}>💎 PREMIUM</Text>
          </Row>
          {cardReasons(best, on, 0).map((x) => (
            <Text key={x} style={styles.insightText}>{x}</Text>
          ))}
        </Card>
      ) : null}

      {missing.length > 0 ? (
        <Card style={{ backgroundColor: colors.warningSoft }}>
          <Text style={[styles.itemTitle, { color: colors.warning }]}>Billing dates needed</Text>
          <Text style={styles.insightText}>Add the billing and due dates for: {missing.map((m) => m.name).join(', ')}.</Text>
          <ChipRow>
            {missing.map((m) => (
              <Chip key={m.id} label={`Set up ${m.name}`} onPress={() => router.push(`/account-form?id=${m.id}`)} />
            ))}
          </ChipRow>
        </Card>
      ) : null}

      {/* All cards together: total owed, limit used and this cycle's spending per card */}
      <SectionTitle title="All cards · this cycle" />
      <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <View>
          <GradientBg id="cardsum" />
          <Row style={{ padding: 14, gap: 14 }}>
            {totals.util !== null ? <MiniRing value={totals.util} size={72} /> : null}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: '#ffffffaa', fontSize: 12 }}>Total on {allCards.length} card{allCards.length === 1 ? '' : 's'}</Text>
              <CountUp value={totals.outstanding} format={money} style={{ color: '#fff', fontSize: 24, fontWeight: '900' }} />
              <Text style={{ color: '#FFD978', fontSize: 12, fontWeight: '700' }}>{totals.due > 0 ? `${money(totals.due)} due soon` : 'No bills due'}</Text>
              {totals.limit ? <Text style={{ color: '#ffffffcc', fontSize: 11 }}>{compact(totals.available)} available of {compact(totals.limit)} · keep use under 30%</Text> : null}
            </View>
          </Row>
        </View>
        {totals.spend.some((x) => x.value > 0) ? (
          <View style={{ padding: 14, gap: 8 }}>
            <Text style={styles.itemTitle}>Spending by card</Text>
            <HBars rows={totals.spend.filter((x) => x.value > 0).sort((a, b) => b.value - a.value)} format={money} />
          </View>
        ) : null}
      </View>

      <SectionTitle title="Your cards" action="Add card" onAction={() => router.push('/account-form?type=credit_card')} />
      {infos.map((info) => {
        const earned = estimatedRewards(info.account, data.transactions, toISODate(info.lastStatement));
        const pointsWorth = (info.account.rewardPoints ?? 0) * (info.account.pointValue ?? 0);
        const rewards = info.account.rewardRate || info.account.rewardPoints ? earned + pointsWorth : null;
        const overdue = info.amountDue > 0 && info.daysToDue < 0;
        const util = info.utilization;
        return (
          <Card key={info.account.id} style={{ gap: 9, padding: 11 }}>
            <Row style={{ gap: 11, alignItems: 'stretch' }}>
              {/* Small picture of the card; tap to edit */}
              <Pressable onPress={() => router.push(`/account-form?id=${info.account.id}`)} accessibilityRole="button" accessibilityLabel={`Edit ${info.account.name}`}>
                <CardFace card={info.account} index={indexOf(info.account.id)} small />
              </Pressable>
              <View style={{ flex: 1, justifyContent: 'space-between' }}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View>
                    <Text style={styles.hint}>{overdue ? 'Overdue' : info.noBillYet ? 'Nothing due' : 'Payment due'}</Text>
                    <Text style={{ fontSize: 18, fontWeight: '900', color: overdue ? colors.danger : colors.text }}>{money(info.amountDue)}</Text>
                    {info.emiInBill && info.amountDue > 0 ? (
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>Includes {info.emiInBill.label} · {compact(info.emiInBill.amount)}</Text>
                    ) : null}
                  </View>
                  {info.amountDue > 0 ? (
                    <Pressable onPress={() => router.push(`/add?type=transfer&to=${info.account.id}&amount=${Math.round(info.amountDue)}`)} accessibilityRole="button" accessibilityLabel={`Pay ${money(info.amountDue)}`} style={{ backgroundColor: overdue ? colors.dangerSoft : colors.primarySoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
                      <Text style={{ color: overdue ? colors.danger : colors.primary, fontWeight: '800', fontSize: 12 }}>Pay ›</Text>
                    </Pressable>
                  ) : info.noBillYet ? null : (
                    <Text style={{ color: colors.success, fontWeight: '800', fontSize: 12 }}>All paid ✓</Text>
                  )}
                </Row>
                <Text style={styles.hint}>
                  {info.amountDue > 0 ? (overdue ? `Was due ${formatShortDate(info.dueDate)}` : `Pay by ${formatShortDate(info.dueDate)} · in ${info.daysToDue} day${info.daysToDue === 1 ? '' : 's'}`) : info.noBillYet ? `First statement on ${formatShortDate(info.nextStatement)}` : `Next bill ${formatShortDate(info.nextStatement)}`}
                </Text>
              </View>
            </Row>
            {util !== null ? (
              <View style={{ gap: 3 }}>
                <UsageBar limit={info.account.creditLimit ?? 0} parts={[info.amountDue, info.outstanding - info.amountDue, info.emiToBill]} />
                <Text style={styles.hint}>
                  <Text style={{ color: BAR[0] }}>■</Text> Payment due <Text style={{ color: BAR[1] }}>■</Text> Unbilled{info.emiToBill > 0 ? <Text> <Text style={{ color: BAR[2] }}>■</Text> EMI</Text> : null} · {Math.round(util * 100)}% of limit used
                </Text>
                <Text style={styles.hint}>Bill day {info.account.billingDay} · due day {info.account.dueDay}</Text>
              </View>
            ) : (
              <Text style={styles.hint}>Bill day {info.account.billingDay} · due day {info.account.dueDay}</Text>
            )}
            <Row style={{ gap: 6 }}>
              <Stat label="Unbilled" value={compact(info.unbilled)} />
              {info.emiToBill > 0 ? <Stat label="EMI still to bill" value={compact(info.emiToBill)} /> : null}
              <Stat label="Total outstanding" value={compact(info.outstanding + info.emiToBill)} />
            </Row>
            <Row style={{ gap: 6 }}>
              <Stat label="Available limit" value={info.available !== null ? compact(info.available) : '—'} />
              {/* Free: the next bill date; Premium: interest-free days (the free plan shows only the best card's days) */}
              {premium ? <Stat label="Swipe today" value={`${info.freeDaysToday} days`} color={colors.success} /> : <Stat label="Next bill" value={formatShortDate(info.nextStatement)} />}
              {rewards !== null ? <Stat label="Rewards" value={compact(rewards)} /> : null}
            </Row>
            <ComingBills info={info} emis={data.emis} on={on} money={money} />
            <CardEmis card={info.account} last={info.lastStatement} />
            <CardTxns card={info.account} />
          </Card>
        );
      })}
    </Screen>
      <Fab label="Add a credit card" onPress={() => router.push('/account-form?type=credit_card')} />
    </View>
  );
}

const BAR = ['#F2B33D', '#5FD3A6', '#7C9CF5'];

/** Limit use in three colours: payment due, unbilled, EMI still to bill. */
function UsageBar({ limit, parts }: { limit: number; parts: number[] }) {
  return (
    <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.bg }}>
      {parts.map((v, i) => (v > 0 && limit > 0 ? <View key={i} style={{ width: `${Math.min(100, (v / limit) * 100)}%`, backgroundColor: BAR[i] }} /> : null))}
    </View>
  );
}

/** The bill waiting to be paid, the next statement, and later ones that carry EMI instalments. */
function ComingBills({ info, emis, on, money }: { info: CardCycleInfo; emis: EmiPlan[]; on: Date; money: (n: number) => string }) {
  const bills = comingBills(info, emis, on);
  if (!bills.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>Coming bills</Text>
      {bills.map((b) => (
        <Row key={b.statement.toISOString()} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>
              {b.current ? `Due ${formatShortDate(b.dueDate)}` : `Statement ${formatShortDate(b.statement)} · due ${formatShortDate(b.dueDate)}`}
            </Text>
            <Text style={styles.hint}>
              {b.current
                ? `Statement ${formatShortDate(b.statement)}`
                : [b.statement.getTime() === info.nextStatement.getTime() && info.unbilled > 0 ? `Unbilled ${money(info.unbilled)}` : null, b.emi, 'new spends'].filter(Boolean).join(' + ')}
            </Text>
          </View>
          <Text style={{ color: colors.text, fontWeight: '800' }}>
            {money(b.amount)}
            {b.current ? '' : '+'}
          </Text>
        </Row>
      ))}
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 8 }}>
      <Text style={{ fontSize: 10, color: colors.muted, fontWeight: '700' }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: '900', color: color ?? colors.text }} numberOfLines={1}>{value}</Text>
    </View>
  );
}

/** Gold ring with the interest-free days in the middle. */
function DaysRing({ days, color = '#fff', soft = '#ffffffd9' }: { days: number; color?: string; soft?: string }) {
  const size = 88;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`${days} days interest-free`}>
      <View style={{ position: 'absolute' }}>
      <Spin>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color + '33'} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color === '#fff' ? '#FFD978' : '#9A7420'} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, days / 50)} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      </Spin>
      </View>
      <CountUp value={days} format={(n) => String(Math.round(n))} style={{ color, fontSize: 28, fontWeight: '900', lineHeight: 30 }} />
      <Text style={{ color: soft, fontSize: 10 }}>days free</Text>
    </View>
  );
}

function RankRow({ medal, look, card, index, name, days, share }: { medal: string; look: { accent: string }; card: Parameters<typeof CardFace>[0]['card']; index: number; name: string; days: number | null; share: number }) {
  return (
    <Row style={{ gap: 10 }}>
      <Text style={{ fontSize: 17, width: 22, textAlign: 'center' }}>{medal}</Text>
      <CardFace card={card} index={index} tiny />
      <View style={{ flex: 1, gap: 5 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '800', fontSize: 14, color: colors.text, flex: 1 }} numberOfLines={1}>{name}</Text>
          <Text style={{ fontWeight: '800', fontSize: 13, color: colors.text }}>{days === null ? '•• days' : `${days} days`}</Text>
        </Row>
        <View style={{ height: 7, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(Math.max(0.05, Math.min(1, share)) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: look.accent }} />
        </View>
      </View>
    </Row>
  );
}

/** Faded placeholder with an unlock button on top (free plan). The placeholder never holds real data. */
function Locked({ children, label, note }: { children: React.ReactNode; label: string; note?: string }) {
  return (
    <View>
      <View style={{ opacity: 0.3, gap: 10 }} pointerEvents="none">
        {children}
      </View>
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <Pressable onPress={() => router.push('/premium')} accessibilityRole="button" style={{ borderRadius: 999, overflow: 'hidden' }}>
          <GradientBg id={`lock${label.replace(/\W/g, '')}`} colors={['#141A4A', '#3B2275', '#7A5A12']} />
          <Text style={{ color: '#FFD978', fontWeight: '900', fontSize: 13, paddingHorizontal: 16, paddingVertical: 9 }}>💎 {label}</Text>
        </Pressable>
        {note ? <Text style={styles.hint}>{note}</Text> : null}
      </View>
    </View>
  );
}

/** Under each card: its transactions for the unbilled period or any recent bill. */
/** Running EMIs paid through this card's bill: monthly total, this bill's share, and each EMI's progress. */
function CardEmis({ card, last }: { card: Account; last: Date }) {
  const data = useAppData();
  const { money } = useMoney();
  const on = new Date();
  const list = data.emis.filter((e) => onCardBill(e) && e.accountId === card.id).map((e) => ({ e, st: emiStatus(e, on) })).filter((x) => !x.st.finished);
  const addEmi = () => router.push(`/emis?card=${card.id}`);
  if (!list.length)
    return (
      <Pressable onPress={addEmi} accessibilityRole="button" accessibilityLabel={`Add an EMI on ${card.name}`} style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, padding: 10 }}>
        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 14 }}>＋ Add an EMI on this card</Text>
        <Text style={styles.hint}>Running EMI from the bank, billed monthly</Text>
      </Pressable>
    );
  const prev = lastStatementDate(addDays(last, -1), card.billingDay ?? 1);
  const inBill = list.reduce((s, { e }) => s + billedInstalments(e).filter((d) => diffDays(d, prev) > 0 && diffDays(d, last) <= 0).length * e.monthlyAmount, 0);
  const monthly = list.reduce((s, { e }) => s + e.monthlyAmount, 0);
  const left = list.reduce((s, { st }) => s + st.remainingAmount, 0);
  return (
    <View style={{ backgroundColor: colors.bg, borderRadius: 12, padding: 10, gap: 2 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={styles.itemTitle}>Active EMIs · {list.length}</Text>
        <Text style={{ color: colors.text, fontWeight: '900' }}>
          {money(monthly)}
          <Text style={styles.hint}> /month</Text>
        </Text>
      </Row>
      <Text style={styles.hint}>
        {inBill ? `${money(inBill)} of this bill is EMI · ` : ''}
        {money(left)} left to pay
      </Text>
      {list.map(({ e, st }) => (
        <Pressable key={e.id} onPress={() => router.push(`/emi?id=${e.id}`)} accessibilityRole="button" accessibilityLabel={`${e.name} EMI, ${money(e.monthlyAmount)} a month, ${st.done} of ${e.totalMonths} paid`} style={{ paddingVertical: 8, gap: 4, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{e.name}</Text>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>
              {money(e.monthlyAmount)} <Icon name="chevron-forward" size={13} color={colors.muted} />
            </Text>
          </Row>
          <ProgressBar value={st.done / e.totalMonths} plain />
          <Text style={styles.hint}>
            {st.done} of {e.totalMonths} paid · {money(st.remainingAmount)} left · ends {st.endDate.toLocaleDateString('en', { month: 'short', year: 'numeric' })}
            {st.totalInterest > 0 ? '' : ' · no-cost'}
          </Text>
        </Pressable>
      ))}
      <Pressable onPress={addEmi} accessibilityRole="button" accessibilityLabel={`Add an EMI on ${card.name}`} style={{ paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 14 }}>＋ Add EMI on this card</Text>
      </Pressable>
    </View>
  );
}

function CardTxns({ card }: { card: Account }) {
  const data = useAppData();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(0);
  const periods = useMemo(() => statementPeriods(card, new Date()), [card]);
  const p = periods[pick];
  const list = open ? cardTransactionsIn(card, data.transactions, p) : [];
  const spent = list.filter((t) => t.accountId === card.id && t.type !== 'income').reduce((s, t) => s + t.amount, 0);
  const paid = list.filter((t) => t.toAccountId === card.id || (t.type === 'income' && t.accountId === card.id)).reduce((s, t) => s + t.amount, 0);
  return (
    <View style={{ gap: 8 }}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Transactions by bill</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
      </Pressable>
      {open ? (
        <>
          <ChipRow>
            {periods.map((x, i) => (
              <Chip key={i} label={x.unbilled ? 'Unbilled' : `Bill ${formatShortDate(x.end)}`} selected={i === pick} onPress={() => setPick(i)} />
            ))}
          </ChipRow>
          <Text style={styles.hint}>
            {formatShortDate(p.start)} – {formatShortDate(p.end)} · spent {money(spent)}{paid ? ` · paid ${money(paid)}` : ''}
          </Text>
          {list.length ? (
            list.map((t) => (
              <Pressable key={t.id} onPress={() => router.push(`/add?id=${t.id}`)} accessibilityRole="button">
                <TxnRow t={t} accounts={data.accounts} categories={data.categories} members={data.members} money={money} />
              </Pressable>
            ))
          ) : (
            <Text style={styles.hint}>No transactions on this card in this period.</Text>
          )}
        </>
      ) : null}
    </View>
  );
}
