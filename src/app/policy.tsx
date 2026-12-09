import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { GradientBg } from '../components/GradientBg';
import { Pressable } from '../components/Tap';
import { Button, Card, Empty, Icon, ListItem, Row, Screen, Stat, styles } from '../components/ui';
import { formatDate, toISODate } from '../logic/dates';
import { FREQUENCY_LABEL, nextBillDate } from '../logic/recurring';
import { policyBills, policyPayments } from '../logic/trackers';
import { useAllData, useCurrencies } from '../store/hooks';
import { colors } from '../theme';

/** One policy: its details and every premium paid, year by year. */
export default function PolicyStatement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  // Every currency: a ₹ policy paid from a ₹ account still shows while viewing AED
  const data = useAllData();
  const cx = useCurrencies();
  const p = data.policies.find((x) => x.id === id);
  useEffect(
    () =>
      navigation.setOptions({
        title: p?.name ?? 'Policy',
        headerRight: p
          ? () => (
              <Pressable onPress={() => router.push(`/policies?edit=${p.id}`)} accessibilityRole="button" accessibilityLabel="Edit policy" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primarySoft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Icon name="create-outline" size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Edit</Text>
              </Pressable>
            )
          : undefined,
      }),
    [navigation, p],
  );
  if (!p) return <Screen><Empty icon="shield-checkmark-outline" title="Policy not found" /></Screen>;

  const money = (n: number) => cx.fmt(n, cx.of(p));
  const bill = policyBills([p])[0];
  const due = bill ? nextBillDate(bill, new Date()) : null;
  const paid = policyPayments(data.transactions, p);
  const total = paid.reduce((s, t) => s + t.amount, 0);
  const yearTotal = (y: string) => paid.filter((t) => t.date.startsWith(y)).reduce((s, t) => s + t.amount, 0);
  const name = (x?: string) => data.accounts.find((a) => a.id === x)?.name;
  const member = data.members.find((m) => m.id === p.memberId)?.name;

  return (
    <Screen>
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="polbg" />
        <View style={{ padding: 16, gap: 2 }}>
          <Text style={{ color: '#ffffffb3', fontSize: 12 }}>{[p.insurer, p.policyNo, member].filter(Boolean).join(' · ') || 'Insurance policy'}</Text>
          <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900' }}>{p.sumAssured ? `${money(p.sumAssured)} cover` : 'Cover not set'}</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 12 }}>
            {[bill ? `${money(p.premium)} ${FREQUENCY_LABEL[p.frequency].toLowerCase()}` : 'No premium to pay', p.nominee ? `nominee ${p.nominee}` : null, p.renewalDate ? `covered till ${formatDate(p.renewalDate)}` : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>

      <Card style={{ gap: 10 }}>
        <Row>
          <Stat label="Premiums paid" value={money(total)} />
          <Stat label="Payments" value={`${paid.length}`} />
        </Row>
        <Row>
          <Stat label="Last paid" value={paid[0] ? formatDate(paid[0].date) : '—'} />
          <Stat label="Next premium" value={due ? formatDate(toISODate(due)) : bill ? '✓ All paid' : '—'} color={due ? colors.warning : colors.success} />
        </Row>
        {due ? <Button title={`Pay premium · ${money(p.premium)}`} icon="wallet-outline" onPress={() => router.push(`/add?type=expense&policyId=${p.id}`)} /> : null}
      </Card>

      {paid.length ? (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {paid.map((t, i) => {
            const y = t.date.slice(0, 4);
            const head = i === 0 || paid[i - 1].date.slice(0, 4) !== y;
            return (
              <View key={t.id}>
                {head ? (
                  <Row style={{ marginTop: 8 }}>
                    <Text style={{ flex: 1, fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 1 }}>{y}</Text>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted }}>{money(yearTotal(y))}</Text>
                  </Row>
                ) : null}
                <ListItem
                  icon="shield-checkmark-outline"
                  iconColor={colors.primary}
                  title={formatDate(t.date)}
                  subtitle={[name(t.accountId) && `from ${name(t.accountId)}`, t.note].filter(Boolean).join(' · ') || undefined}
                  right={`−${money(t.amount)}`}
                  rightColor={colors.danger}
                  onPress={() => router.push(`/add?id=${t.id}`)}
                />
              </View>
            );
          })}
        </Card>
      ) : (
        <Card>
          <Text style={[styles.hint, { textAlign: 'center' }]}>No premiums recorded yet.</Text>
        </Card>
      )}
      <Text style={[styles.hint, { textAlign: 'center' }]}>Premiums paid with Pay premium or Mark done on Actions appear here. Tap one to edit it.</Text>
    </Screen>
  );
}
