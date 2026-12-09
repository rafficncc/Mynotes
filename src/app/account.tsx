import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { GradientBg } from '../components/GradientBg';
import { Pressable } from '../components/Tap';
import { Card, Empty, Icon, ListItem, Row, Screen, Stat, styles } from '../components/ui';
import { ACCOUNT_TYPE_LABEL, investOption, isLiability } from '../logic/balances';
import { curOf } from '../logic/currencyView';
import { formatDate } from '../logic/dates';
import { accountStatement, monthSummary } from '../logic/statement';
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
  const m = monthSummary(lines, acc.openingBalance, ym);
  const name = (x?: string) => data.accounts.find((a) => a.id === x)?.name ?? '';
  const cat = (x?: string) => data.categories.find((c) => c.id === x);

  return (
    <Screen>
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="accbg" colors={acc.emergency ? ['#0B5450', '#14918B'] : undefined} />
        <View style={{ padding: 16, gap: 2 }}>
          <Text style={{ color: '#ffffffb3', fontSize: 12 }}>
            {owes ? 'Outstanding' : invest ? 'Value today' : 'Balance today'} · {acc.emergency ? '🛟 Emergency fund' : acc.type === 'investment' ? investOption(acc)?.label ?? ACCOUNT_TYPE_LABEL.investment : ACCOUNT_TYPE_LABEL[acc.type]}
          </Text>
          <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900' }}>{show(now)}</Text>
          {acc.type === 'credit_card' && acc.creditLimit ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>{money(Math.max(0, acc.creditLimit + Math.min(0, now)))} available of {money(acc.creditLimit)}</Text> : null}
          {invest ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>Update the value with Edit when it changes</Text> : null}
          {acc.emergency ? <Text style={{ color: '#ffffffcc', fontSize: 12 }}>Kept untouched · not in spendable money</Text> : null}
        </View>
      </View>

      <Row style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingVertical: 6 }}>
        <Pressable onPress={() => setYm(shift(ym, -1))} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8} style={{ paddingHorizontal: 14 }}>
          <Icon name="chevron-back" size={20} color={colors.text} />
        </Pressable>
        <Text style={[styles.itemTitle, { flex: 1, textAlign: 'center' }]}>{MONTH(ym)}</Text>
        <Pressable onPress={() => setYm(shift(ym, 1))} disabled={ym >= thisMonth} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8} style={{ paddingHorizontal: 14, opacity: ym >= thisMonth ? 0.3 : 1 }}>
          <Icon name="chevron-forward" size={20} color={colors.text} />
        </Pressable>
      </Row>

      <Card style={{ gap: 10 }}>
        <Row>
          <Stat label={owes ? 'Owed at start' : invest ? 'Value at start' : 'Opening'} value={show(m.open)} />
          <Stat label={owes ? 'Owed at end' : invest ? (ym === thisMonth ? 'Value now' : 'Value at end') : ym === thisMonth ? 'Closing (today)' : 'Closing'} value={show(m.close)} />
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
            const day = i === 0 || m.lines[i - 1].t.date !== t.date ? t.date : '';
            const c = cat(t.categoryId);
            const title = t.type === 'transfer' ? (l.delta < 0 ? `→ ${name(t.toAccountId) || t.person || 'Transfer'}` : `← ${name(t.accountId) || t.person || 'Transfer'}`) : t.merchant || c?.name || t.note || 'Entry';
            return (
              <View key={t.id}>
                {day ? <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 1, marginTop: 8 }}>{formatDate(day).toUpperCase()}</Text> : null}
                <ListItem
                  icon={t.type === 'transfer' ? 'swap-horizontal' : c?.icon ?? 'pricetag-outline'}
                  iconColor={c?.color ?? colors.primary}
                  title={title}
                  subtitle={[t.type === 'transfer' ? t.note : c?.name, t.type !== 'transfer' && t.note && t.note !== title ? t.note : ''].filter(Boolean).join(' · ') || undefined}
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
          <Text style={[styles.hint, { textAlign: 'center' }]}>No entries in {MONTH(ym)}.</Text>
        </Card>
      )}
      <Text style={[styles.hint, { textAlign: 'center' }]}>{invest ? 'Tap an entry to edit it. Value changes from Edit move all figures, not one entry.' : 'Tap an entry to edit it. Match it line by line with your bank app.'}</Text>
    </Screen>
  );
}
