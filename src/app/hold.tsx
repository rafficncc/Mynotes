import { router } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { GradientBg } from '../components/GradientBg';
import { CountUp } from '../components/Motion';
import { Button, Card, Icon, Row, Screen, SectionTitle, styles } from '../components/ui';
import { formatDate } from '../logic/dates';
import { daysUntil, moneyOnHold, type HoldItem } from '../logic/hold';
import { useAppData, useMoney } from '../store/hooks';
import { colors } from '../theme';

/** Money in hand: everything kept aside for bills this cycle, and what's safe to spend. */
export default function Hold() {
  const data = useAppData();
  const { money } = useMoney();
  const h = useMemo(() => moneyOnHold(data), [data]);
  const now = h.items.filter((i) => !i.next);
  const cards = h.items.filter((i) => i.next);
  const building = now.some((i) => i.build);
  const total = (l: HoldItem[]) => money(l.reduce((s, i) => s + i.amount, 0));

  const row = (i: HoldItem, last: boolean) => {
    const d = daysUntil(i.date);
    const tag = i.overdue ? `${-d} day${d === -1 ? '' : 's'} late` : d <= 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`;
    return (
      <View key={i.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderColor: colors.border }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: i.overdue ? colors.dangerSoft : i.lastPaid ? colors.successSoft : i.next ? colors.infoSoft : colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={i.lastPaid ? 'checkmark' : i.icon} size={20} color={i.overdue ? colors.danger : i.lastPaid ? colors.success : i.next ? colors.info : colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle} numberOfLines={1}>{i.title}</Text>
          {i.build ? (
            <>
              <Text style={styles.hint}>{money(i.build.total)} due {formatDate(i.date)} · {money(i.build.perMonth)} a month</Text>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden', marginTop: 4 }}>
                <View style={{ width: `${Math.round((i.amount / i.build.total) * 100)}%`, height: '100%', backgroundColor: '#6E48C2' }} />
              </View>
              <Text style={styles.hint}>{money(i.amount)} of {money(i.build.total)} kept aside</Text>
            </>
          ) : (
            <Text style={styles.hint} numberOfLines={2}>
              {i.lastPaid ? <Text style={{ color: colors.success, fontWeight: '800' }}>✓ Last bill paid · </Text> : null}
              {i.sub.replace(/\d{4}-\d{2}-\d{2}/g, (x) => formatDate(x))}
            </Text>
          )}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontWeight: '900', color: colors.text }}>{money(i.amount)}</Text>
          {i.build ? null : i.next ? (
            <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginTop: 3, backgroundColor: colors.infoSoft }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.info }}>next bill</Text>
            </View>
          ) : (
            <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginTop: 3, backgroundColor: i.overdue ? colors.dangerSoft : d <= 5 ? colors.warningSoft : colors.bg }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: i.overdue ? colors.danger : d <= 5 ? colors.warning : colors.muted }}>{tag}</Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <Screen>
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="holdbg" colors={['#123C7A', '#2F6FC4']} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff10', top: -80, right: -60 }} />
        <View style={{ padding: 16, gap: 10 }}>
          <Text style={{ color: '#ffffffcc', fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>🍃 MONEY IN HAND</Text>
          <Row style={{ alignItems: 'stretch', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 12 }}>In hand</Text>
              <CountUp value={h.inHand} format={money} style={{ color: '#fff', fontSize: 24, fontWeight: '900' }} />
            </View>
            <View style={{ width: 1, backgroundColor: '#ffffff40' }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 12 }}>🔒 On hold</Text>
              <CountUp value={h.onHold} format={money} style={{ color: '#FFD978', fontSize: 24, fontWeight: '900' }} />
            </View>
          </Row>
          <View style={{ backgroundColor: '#00000026', borderRadius: 12, padding: 10 }}>
            <Text style={{ color: '#fff', fontSize: 14 }}>
              ✅ Safe to spend <Text style={{ fontWeight: '900' }}>{money(h.safe)}</Text>
              {h.safe > 0 ? ` · about ${money(h.perDay)} a day for ${h.daysLeft} day${h.daysLeft === 1 ? '' : 's'}` : ''}
            </Text>
          </View>
          <Text style={{ color: '#ffffffb3', fontSize: 12 }}>Cash, bank and wallets, minus what’s kept for bills and your emergency fund.</Text>
        </View>
      </View>

      <SectionTitle title="Where your money in hand comes from" />
      <Card style={{ gap: 8 }}>
        {(
          [
            ['Carried over from before this cycle', h.carriedOver, colors.text, ''],
            ['Came in this cycle (salary and other income)', h.cameIn, colors.success, '+ '],
            ['Went out this cycle (spending, bills, card payments, savings)', -h.wentOut, colors.danger, '− '],
          ] as const
        ).map(([label, v, c, sign]) => (
          <Row key={label} style={{ alignItems: 'flex-start' }}>
            <Text style={[styles.insightText, { flex: 1 }]}>{label}</Text>
            <Text style={{ color: c, fontWeight: '800' }}>{sign}{money(Math.abs(v))}</Text>
          </Row>
        ))}
        <View style={{ height: 1, backgroundColor: colors.border }} />
        <Row>
          <Text style={[styles.itemTitle, { flex: 1 }]}>= In hand now</Text>
          <Text style={{ fontWeight: '900', color: colors.text, fontSize: 16 }}>{money(h.inHand)}</Text>
        </Row>
        <View style={{ backgroundColor: colors.bg, borderRadius: 12, padding: 10, gap: 6 }}>
          {h.accounts.map((a) => (
            <Row key={a.id}>
              <Icon name={a.type === 'cash' ? 'cash-outline' : a.type === 'wallet' ? 'phone-portrait-outline' : 'business-outline'} size={16} color={colors.muted} />
              <Text style={[styles.insightText, { flex: 1 }]}>{a.name}</Text>
              <Text style={{ fontWeight: '700', color: colors.text }}>{money(a.balance)}</Text>
            </Row>
          ))}
          <Text style={styles.hint}>All your cash, bank and wallet accounts. Investments and credit cards are not counted.</Text>
          <Pressable onPress={() => router.push('/accounts?only=cash')} accessibilityRole="button">
            <Text style={{ color: colors.primary, fontWeight: '800' }}>Manage cash & bank accounts ›</Text>
          </Pressable>
        </View>
      </Card>

      <SectionTitle title={`📅 Due to pay · ${total(now)}`} />
      <Text style={[styles.hint, { marginTop: -2 }]}>A fixed amount with a due date: card bills, loan EMIs, rent, property payments, fees.</Text>
      {now.length ? (
        <Card style={{ gap: 0, paddingVertical: 4 }}>{now.map((i, n) => row(i, n === now.length - 1))}</Card>
      ) : (
        <Card><Text style={styles.itemSub}>Nothing due before your next salary. Add rent, school fees and other bills, and FamilyFin keeps the money aside each month.</Text></Card>
      )}
      {building ? <Text style={[styles.hint, { marginTop: -4 }]}>Bills that come every few months: a little is kept aside each month so the full amount is ready.</Text> : null}

      {cards.length ? (
        <>
          <SectionTitle title={`🛒 Spent, not billed yet · ${total(cards)}`} />
          <Text style={[styles.hint, { marginTop: -2 }]}>Card spends that come on the next card bill. Kept aside because the money is already spent.</Text>
          <Card style={{ gap: 0, paddingVertical: 4 }}>{cards.map((i, n) => row(i, n === cards.length - 1))}</Card>
        </>
      ) : null}

      {h.emergency ? (
        <Pressable onPress={() => router.push('/emergency')} accessibilityRole="button">
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ fontSize: 18 }}>☂️</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>Emergency fund</Text>
              <Text style={styles.hint}>Kept aside in your accounts. Not counted as safe to spend.</Text>
            </View>
            <Text style={{ fontWeight: '800', color: colors.text }}>{money(h.emergency)}</Text>
          </Card>
        </Pressable>
      ) : null}

      {h.locked.length ? (
        <Pressable onPress={() => router.push('/premium')} accessibilityRole="button" style={{ borderRadius: 16, overflow: 'hidden' }}>
          <GradientBg id="holdlock" colors={['#141A4A', '#3B2275', '#7A5A12']} />
          <View style={{ padding: 14, gap: 4 }}>
            <Text style={{ color: '#fff', fontWeight: '900' }}>💎 Build up for {h.locked.map((i) => i.title).slice(0, 3).join(', ')}</Text>
            <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Premium keeps a little aside every month for bills that come every 2, 3, 6 or 12 months, so they never surprise you.</Text>
          </View>
        </Pressable>
      ) : null}

      {h.paid.length ? (
        <>
          <SectionTitle title="Paid this cycle" />
          <Card style={{ gap: 0, paddingVertical: 4, opacity: 0.8 }}>
            {h.paid.map((p, n) => (
              <Row key={p.id} style={{ paddingVertical: 10, borderBottomWidth: n === h.paid.length - 1 ? 0 : 1, borderColor: colors.border }}>
                <Icon name={p.icon} size={18} color={colors.success} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{p.title}</Text>
                  <Text style={styles.hint}>Paid {formatDate(p.date)}</Text>
                </View>
                <Text style={{ color: colors.success, fontWeight: '800' }}>✓ {money(p.amount)}</Text>
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      <Button title="Add a bill to keep aside" icon="add" onPress={() => router.push('/bills?add=1')} />
    </Screen>
  );
}
