import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { ask } from '../components/Dialog';
import { toast } from '../components/Toast';
import { Button, Card, Empty, Icon, Row, Screen, styles } from '../components/ui';
import { formatDate, toISODate } from '../logic/dates';
import { PEOPLE_ACCOUNT_ID, splitBills } from '../logic/money2';
import { useAppData, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

/** One split bill: who pays what, paying back, and edit or delete all its parts together. */
export default function SplitBill() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const data = useAppData();
  const { money } = useMoney();
  const { addTransaction, deleteTransaction } = useStore();
  const b = useMemo(() => splitBills(data.transactions).get(id), [data.transactions, id]);
  if (!b?.expense) return <Screen><Empty icon="people-outline" title="This split bill was deleted" /></Screen>;
  const e = b.expense;
  const cat = data.categories.find((c) => c.id === e.categoryId);
  const acc = data.accounts.find((a) => a.id === e.accountId);
  const what = e.merchant || cat?.name || 'Bill';
  const iPaid = b.payer === 'me';

  const payBack = (person: string, amount: number) =>
    addTransaction(
      iPaid
        ? { type: 'transfer', amount, date: toISODate(new Date()), accountId: PEOPLE_ACCOUNT_ID, toAccountId: e.accountId, person, note: `Paid back for ${what}`, settlesSplit: id }
        : { type: 'transfer', amount, date: toISODate(new Date()), accountId: e.accountId, toAccountId: PEOPLE_ACCOUNT_ID, person, note: `Paid back for ${what}`, settlesSplit: id },
    );
  const remove = () =>
    ask('Delete this split bill?', `Removes your share and ${iPaid ? 'what the others owe you' : `what you owe ${b.payer}`} for it, together. Paybacks already recorded stay.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          [e, ...b.shares].forEach((t) => deleteTransaction(t.id));
          toast('Split bill moved to the recycle bin');
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Card style={{ alignItems: 'center', gap: 4 }}>
        <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: `${cat?.color ?? colors.primary}1f` }}>
          <Icon name={cat?.icon ?? 'pricetag-outline'} size={22} color={cat?.color ?? colors.primary} />
        </View>
        <Text style={styles.itemTitle}>{what}</Text>
        <Text style={{ fontSize: 28, fontWeight: '900', color: colors.text }}>{money(b.total)}</Text>
        <Text style={[styles.hint, { textAlign: 'center' }]}>
          {formatDate(e.date)}
          {cat ? ` · ${cat.name}` : ''} · {iPaid ? `paid by you${acc ? ` from ${acc.name}` : ''}` : `paid by ${b.payer}`}
        </Text>
      </Card>

      <Card style={{ gap: 0 }}>
        <Text style={[styles.itemTitle, { marginBottom: 4 }]}>Who pays what</Text>
        <Row style={{ justifyContent: 'space-between', paddingVertical: 8 }}>
          <Text style={{ color: colors.text, fontSize: 15 }}>You</Text>
          <Text style={{ color: colors.text, fontWeight: '800' }}>
            {money(b.mine)} <Text style={styles.hint}>(your spending)</Text>
          </Text>
        </Row>
        {b.parts.map((p) => (
          <Row key={p.person} style={{ justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
            <Text style={{ color: colors.text, fontSize: 15 }}>{p.person}</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>
              {money(p.amount)}{' '}
              <Text style={{ color: p.settled ? colors.success : colors.warning, fontSize: 12, fontWeight: '800' }}>
                {p.settled ? '✓ settled' : iPaid ? 'owes you' : 'you owe'}
              </Text>
            </Text>
          </Row>
        ))}
      </Card>

      {b.parts
        .filter((p) => !p.settled)
        .map((p) => (
          <Button
            key={p.person}
            title={iPaid ? `${p.person} paid me back` : `I paid ${p.person} back`}
            icon="checkmark-done"
            variant="secondary"
            onPress={() => {
              payBack(p.person, Math.round((p.amount - p.paidBack) * 100) / 100);
              toast(iPaid ? `${p.person} is settled` : `You're settled with ${p.person}`);
            }}
          />
        ))}
      <Button title="Edit split" icon="create-outline" variant="secondary" onPress={() => router.push(`/add?id=${e.id}`)} />
      <Button title="Delete split bill" icon="trash-outline" variant="danger" onPress={remove} />
      <Text style={[styles.hint, { textAlign: 'center' }]}>Deleting removes your share and the others’ parts together.</Text>
    </Screen>
  );
}
