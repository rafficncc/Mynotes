import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Empty, ProgressBar, Row, Screen, styles } from '../components/ui';
import { statementDateFor } from '../logic/creditCard';
import { diffDays, formatDate, formatShortDate, toISODate } from '../logic/dates';
import { billedInstalments, emiStatus, onCardBill } from '../logic/emi';
import { useAppData, useMoney } from '../store/hooks';
import { colors } from '../theme';

function Line({ left, right, faded, bold }: { left: string; right: string; faded?: boolean; bold?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ color: faded ? colors.muted : colors.text, fontWeight: bold ? '800' : '400', fontSize: 14 }}>{left}</Text>
      <Text style={{ color: faded ? colors.muted : colors.text, fontWeight: bold ? '800' : '600', fontSize: 14 }}>{right}</Text>
    </Row>
  );
}

/** One card EMI: progress, where it came from, and each instalment by the card bill it lands on. */
export default function EmiDetails() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const data = useAppData();
  const { money } = useMoney();
  const e = data.emis.find((x) => x.id === id);
  useEffect(() => navigation.setOptions({ title: e ? `${e.name} · EMI` : 'EMI details' }), [navigation, e]);
  if (!e) return <Screen><Empty icon="calendar-number-outline" title="This EMI was deleted" /></Screen>;
  const on = new Date();
  const st = emiStatus(e, on);
  const card = data.accounts.find((a) => a.id === e.accountId);
  const purchase = e.transactionId ? data.transactions.find((t) => t.id === e.transactionId) : undefined;
  const bill = (d: Date) => statementDateFor(d, card?.billingDay ?? 1);
  const month = (d: Date) => d.toLocaleDateString('en', { month: 'short' });
  // Each instalment by the card bill it lands on: bills already out, then the next three
  const dates = onCardBill(e) ? billedInstalments(e) : [];
  const done = dates.filter((d) => diffDays(bill(d), on) <= 0);
  const upcoming = dates.filter((d) => diffDays(bill(d), on) > 0);
  return (
    <Screen>
      <Card style={{ gap: 8 }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>{e.name}</Text>
            <Text style={styles.hint}>{card ? `On ${card.name}` : 'Credit card EMI'}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 22, fontWeight: '900', color: colors.text }}>{money(e.monthlyAmount)}</Text>
            <Text style={styles.hint}>a month</Text>
          </View>
        </Row>
        <ProgressBar value={st.done / e.totalMonths} plain />
        <Row style={{ gap: 6 }}>
          {[['Paid', `${st.done} of ${e.totalMonths}`], ['Left to pay', money(st.remainingAmount)], ['Interest', st.totalInterest > 0 ? money(st.totalInterest) : 'No-cost']].map(([l, v]) => (
            <View key={l} style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 8 }}>
              <Text style={{ fontSize: 10, color: colors.muted, fontWeight: '700' }}>{l}</Text>
              <Text style={{ fontSize: 14, fontWeight: '900', color: colors.text }} numberOfLines={1}>{v}</Text>
            </View>
          ))}
        </Row>
      </Card>

      <Card style={{ gap: 0 }}>
        <Text style={[styles.itemTitle, { marginBottom: 4 }]}>{purchase ? 'Bought' : 'Details'}</Text>
        {purchase ? <Line left="Purchase" right={`${money(purchase.amount)} · ${formatDate(purchase.date)}`} /> : <Line left="Loan amount" right={money(e.principal)} />}
        <Line left="Interest" right={e.interestRate ? `${e.interestRate}% a year · ${money(st.totalInterest)} total` : 'No-cost EMI'} />
        <Line left="Ends" right={formatDate(toISODate(st.endDate))} />
        {purchase ? (
          <Row style={{ justifyContent: 'space-between', paddingVertical: 7 }}>
            <Text style={{ color: colors.text, fontSize: 14 }}>Original entry</Text>
            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 14 }} onPress={() => router.push(`/add?id=${purchase.id}`)} accessibilityRole="link">
              Open ›
            </Text>
          </Row>
        ) : e.billedFrom ? (
          <Text style={[styles.hint, { paddingTop: 7 }]}>Added while running: instalments from {formatDate(e.billedFrom)} are on the card bill and count as spending each month.</Text>
        ) : null}
      </Card>

      {dates.length ? (
        <Card style={{ gap: 0 }}>
          <Text style={[styles.itemTitle, { marginBottom: 4 }]}>Instalments, by card bill</Text>
          {done.slice(-2).map((d) => (
            <Line key={d.toISOString()} left={`✓ ${month(bill(d))} bill · billed ${formatShortDate(bill(d))}`} right={money(e.monthlyAmount)} faded />
          ))}
          {upcoming.slice(0, 3).map((d, i) => (
            <Line key={d.toISOString()} left={`${i === 0 ? '▶ ' : ''}${month(bill(d))} bill · ${i === 0 ? 'next, ' : ''}${formatShortDate(bill(d))}`} right={money(e.monthlyAmount)} bold={i === 0} />
          ))}
          {upcoming.length > 3 ? <Text style={[styles.hint, { paddingTop: 7 }]}>+ {upcoming.length - 3} more, last on the {month(bill(upcoming[upcoming.length - 1]))} bill</Text> : null}
          <Text style={[styles.hint, { paddingTop: 7 }]}>Paid with the card bill – no separate payment needed.</Text>
        </Card>
      ) : null}

      <Button title="Edit EMI" icon="create-outline" variant="secondary" onPress={() => router.push(`/emis?edit=${e.id}`)} />
    </Screen>
  );
}
