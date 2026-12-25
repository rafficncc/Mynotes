import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { GradientBg } from '../components/GradientBg';
import { Pressable } from '../components/Tap';
import { Button, Card, Empty, Icon, ListItem, Row, Screen, Stat, styles } from '../components/ui';
import { ACCOUNT_TYPE_LABEL, investOption, isLiability, keptAside } from '../logic/balances';
import { emiBlocked } from '../logic/creditCard';
import { curOf } from '../logic/currencyView';
import { DateRangeSheet, rangeLabel } from '../components/DateField';
import { formatDate, formatShortDate, parseDate } from '../logic/dates';
import { accountStatement, monthSummary, rangeSummary } from '../logic/statement';
import { useAllData, useCurrencies } from '../store/hooks';
import { colors } from '../theme';

const MONTH = (ym: string) => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const shift = (ym: string, n: number) => {
  const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** One account like a passbook: balance after every entry, month by month. */
export default function AccountStatement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  // Every currency: a transfer from the other country still shows on this account
  const data = useAllData();
  const { fmt } = useCurrencies();
  const acc = data.accounts.find((a) => a.id === id);
  const today = new Date();
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const [ym, setYm] = useState(thisMonth);
  // From–To dates (📅); null = one month at a time with ‹ ›
  const [range, setRange] = useState<[string, string] | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(
    () =>
      navigation.setOptions({
        title: acc?.name ?? 'Account',
        headerRight: acc
          ? () => (
              <Pressable onPress={() => router.push(`/account-form?id=${acc.id}`)} accessibilityRole="button" accessibilityLabel="Edit account" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primarySoft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Icon name="create-outline" size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Edit</Text>
              </Pressable>
            )
          : undefined,
      }),
    [navigation, acc],
  );
  if (!acc) return <Screen><Empty icon="wallet-outline" title="Account not found" /></Screen>;

  const money = (n: number) => fmt(n, curOf(acc, data.settings));
  const owes = isLiability(acc.type);
  const invest = acc.type === 'investment' || acc.type === 'deposit' || acc.type === 'gold';
  // Cards and loans: what is owed after each entry
  const show = (bal: number) => (owes ? money(Math.max(0, -bal)) : money(bal));
  const lines = accountStatement(data.accounts, data.transactions, acc.id);
  // Same as the balance shown everywhere else (all entries)
  const now = lines[0]?.after ?? acc.openingBalance;
  const emiLeft = acc.type === 'credit_card' ? emiBlocked(acc, data.emis, new Date()) : 0;
  const m = range ? rangeSummary(lines, acc.openingBalance, range[0], range[1]) : monthSummary(lines, acc.openingBalance, ym);
  const on = (iso: string) => formatShortDate(parseDate(iso));
  // Range view: entries grouped by month, each with its total
  const monthTotal = (k: string) => m.lines.reduce((s, l) => s + (l.t.date.startsWith(k) ? l.delta : 0), 0);
  const name = (x?: string) => data.accounts.find((a) => a.id === x)?.name ?? '';
  const cat = (x?: string) => data.categories.find((c) => c.id === x);

  return (
    <Screen>
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="accbg" />
        <View style={{ padding: 16, gap: 2 }}>
          <Text style={{ color: '#ffffffb3', fontSize: 12 }}>
            {owes ? 'Outstanding' : invest ? 'Value today' : 'Balance today'} · {acc.type === 'investment' ? investOption(acc)?.label ?? ACCOUNT_TYPE_LABEL.investment : ACCOUNT_TYPE_LABEL[acc.type]}
          </Text>
          {/* Cards: EMI instalments not billed yet count too, as in the bank app and the Cards tab */}
          <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900' }}>{owes ? money(Math.max(0, -now) + emiLeft) : show(now)}</Text>
          {emiLeft ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>incl. {money(emiLeft)} EMI still to bill</Text> : null}
          {acc.type === 'credit_card' && acc.creditLimit ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>{money(Math.max(0, acc.creditLimit + Math.min(0, now) - emiLeft))} available of {money(acc.creditLimit)}</Text> : null}
          {keptAside(acc, now) ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>☂️ {show(keptAside(acc, now))} kept aside for emergencies</Text> : null}
        </View>
      </View>
      {/* Invest more: a transfer in from a bank. Update value: market price changes, no money moves. */}
      {invest ? (
        <Row>
          <View style={{ flex: 1 }}><Button title="Invest more" icon="add" onPress={() => router.push(`/add?type=transfer&to=${acc.id}&invest=1`)} /></View>
          <View style={{ flex: 1 }}><Button title="Update value" variant="secondary" icon="create-outline" onPress={() => router.push(`/account-form?id=${acc.id}`)} /></View>
        </Row>
      ) : null}

      {range ? (
        <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="Change dates" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }}>
          <Icon name="calendar" size={18} color="#fff" />
          <Text style={{ flex: 1, color: '#fff', fontWeight: '800', fontSize: 14 }}>{rangeLabel(range)}</Text>
          <Pressable onPress={() => setRange(null)} accessibilityRole="button" accessibilityLabel="Back to one month" hitSlop={8} style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#ffffff26', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={15} color="#fff" />
          </Pressable>
        </Pressable>
      ) : (
        <Row>
          <Row style={{ flex: 1, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingVertical: 6 }}>
            <Pressable onPress={() => setYm(shift(ym, -1))} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8} style={{ paddingHorizontal: 14 }}>
              <Icon name="chevron-back" size={20} color={colors.text} />
            </Pressable>
            <Text style={[styles.itemTitle, { flex: 1, textAlign: 'center' }]}>{MONTH(ym)}</Text>
            <Pressable onPress={() => setYm(shift(ym, 1))} disabled={ym >= thisMonth} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8} style={{ paddingHorizontal: 14, opacity: ym >= thisMonth ? 0.3 : 1 }}>
              <Icon name="chevron-forward" size={20} color={colors.text} />
            </Pressable>
          </Row>
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="Choose From and To dates" style={{ width: 46, alignSelf: 'stretch', borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar-outline" size={20} color="#fff" />
          </Pressable>
        </Row>
      )}
      {picking ? (
        <DateRangeSheet
          value={range ?? undefined}
          first={lines[lines.length - 1]?.t.date ?? acc.createdAt.slice(0, 10)}
          onClose={() => setPicking(false)}
          onApply={(r) => (setRange(r), setPicking(false))}
        />
      ) : null}

      <Card style={{ gap: 10 }}>
        <Row>
          <Stat label={range ? `${owes ? 'Owed' : invest ? 'Value' : 'Balance'} on ${on(range[0])}` : owes ? 'Owed at start' : invest ? 'Value at start' : 'Opening'} value={show(m.open)} />
          <Stat label={range ? `${owes ? 'Owed' : invest ? 'Value' : 'Balance'} on ${on(range[1])}` : owes ? 'Owed at end' : invest ? (ym === thisMonth ? 'Value now' : 'Value at end') : ym === thisMonth ? 'Closing (today)' : 'Closing'} value={show(m.close)} />
        </Row>
        <Row>
          <Stat label={invest ? 'Put in' : 'Money in'} value={`+${money(m.moneyIn)}`} color={colors.success} />
          <Stat label={invest ? 'Taken out' : 'Money out'} value={`−${money(-m.moneyOut)}`} color={colors.danger} />
        </Row>
      </Card>

      {m.lines.length ? (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {m.lines.map((l, i) => {
            const t = l.t;
            const day = !range && (i === 0 || m.lines[i - 1].t.date !== t.date) ? t.date : '';
            const month = range && (i === 0 || m.lines[i - 1].t.date.slice(0, 7) !== t.date.slice(0, 7)) ? t.date.slice(0, 7) : '';
            const c = cat(t.categoryId);
            const title = t.type === 'transfer' ? (l.delta < 0 ? `→ ${name(t.toAccountId) || t.person || 'Transfer'}` : `← ${name(t.accountId) || t.person || 'Transfer'}`) : t.merchant || c?.name || t.note || 'Entry';
            return (
              <View key={t.id}>
                {day ? <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 1, marginTop: 8 }}>{formatDate(day).toUpperCase()}</Text> : null}
                {month ? (
                  <Row style={{ marginTop: 10 }}>
                    <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '900', color: colors.primary, letterSpacing: 0.8 }}>{MONTH(month).toUpperCase()}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>{monthTotal(month) >= 0 ? '+' : '−'}{money(Math.abs(monthTotal(month)))}</Text>
                  </Row>
                ) : null}
                <ListItem
                  icon={t.type === 'transfer' ? 'swap-horizontal' : c?.icon ?? 'pricetag-outline'}
                  iconColor={c?.color ?? colors.primary}
                  title={title}
                  subtitle={[range ? on(t.date) : '', t.type === 'transfer' ? t.note : c?.name, t.type !== 'transfer' && t.note && t.note !== title ? t.note : ''].filter(Boolean).join(' · ') || undefined}
                  right={`${l.delta >= 0 ? '+' : '−'}${money(Math.abs(l.delta))}`}
                  rightColor={l.delta >= 0 ? colors.success : colors.danger}
                  rightSub={`${owes ? 'owed' : invest ? 'value' : 'bal'} ${show(l.after)}`}
                  onPress={() => router.push(`/add?id=${t.id}`)}
                />
              </View>
            );
          })}
        </Card>
      ) : (
        <Card>
          <Text style={[styles.hint, { textAlign: 'center' }]}>No entries {range ? `from ${rangeLabel(range)}` : `in ${MONTH(ym)}`}.</Text>
        </Card>
      )}
      <Text style={[styles.hint, { textAlign: 'center' }]}>{invest ? 'Tap an entry to edit it. Value changes from Edit move all figures, not one entry.' : 'Tap an entry to edit it. Match it line by line with your bank app.'}</Text>
    </Screen>
  );
}
