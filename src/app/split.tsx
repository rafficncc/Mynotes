import { CurrencySwitch } from '../components/CurrencyBits';
import { parseNum } from '../logic/money';
import { router, useNavigation } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { DateField } from '../components/DateField';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Field, HeaderAdd, Icon, Row, Screen, SectionTitle, Stat, styles } from '../components/ui';
import { autoCategory } from '../logic/autofill';
import { canPayFrom } from '../logic/balances';
import { toISODate } from '../logic/dates';
import { personBalances, sharedBill, splitEqually } from '../logic/money2';
import { useAppData, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

/** "Who pays what": shared household bills with flatmates or family, and who owes whom. */
export default function Split() {
  const data = useAppData();
  const { money } = useMoney();
  const { addTransaction, ensurePeopleAccount } = useStore();
  const navigation = useNavigation();
  const people = useMemo(() => personBalances(data.transactions), [data.transactions]);
  const owed = people.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const owe = -people.filter((p) => p.balance < 0).reduce((s, p) => s + p.balance, 0);
  const payable = data.accounts.filter((a) => !a.archived && canPayFrom(a) && !(a.type === 'debit_card' && a.linkedBankId));

  const [adding, setAdding] = useState(false);
  const [what, setWhat] = useState('');
  const [total, setTotal] = useState('');
  const [payer, setPayer] = useState<'me' | string>('me');
  const [withWho, setWithWho] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [accountId, setAccountId] = useState(payable.find((a) => a.type === 'bank')?.id ?? payable[0]?.id ?? '');
  const [date, setDate] = useState(toISODate(new Date()));
  useEffect(() => navigation.setOptions({ headerRight: adding ? undefined : () => <HeaderAdd label="Add a shared bill" onPress={() => setAdding(true)} /> }), [navigation, adding]);

  const amt = parseNum(total) || 0;
  const names = [...new Set([...people.map((p) => p.person), ...withWho])];
  const share = withWho.length ? splitEqually(amt, withWho) : null;

  const save = () => {
    if (!what.trim()) return ask('What was the bill for?', 'e.g. Electricity, internet, groceries');
    if (!amt) return ask('Enter the bill amount');
    if (!withWho.length) return ask('Who shares it?', 'Pick or add at least one person.');
    if (payer !== 'me' && !withWho.includes(payer)) return ask('The person who paid must be one of the people sharing it.');
    ensurePeopleAccount();
    const categoryId = autoCategory(what, data.transactions, data.categories, 'expense') ?? 'other';
    sharedBill({ total: amt, payer, people: withWho, accountId, date, what: what.trim(), categoryId }).forEach((x) => addTransaction(x));
    toast(payer === 'me' ? `Saved. ${withWho.join(', ')} owe you ${money(share!.each)} each` : `Saved. You owe ${payer} ${money(share!.each)}`);
    setAdding(false);
    setWhat('');
    setTotal('');
  };

  return (
    <Screen>
      <CurrencySwitch />
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="splitbg" colors={['#0B5450', '#14918B']} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff10', top: -80, right: -60 }} />
        <View style={{ padding: 16, gap: 8 }}>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>Who pays what 🏠</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Share rent, bills and groceries with flatmates or family, and see who owes whom.</Text>
          <Row>
            <Stat light label="They owe you" value={money(owed)} color={colors.success} />
            <Stat light label="You owe" value={money(owe)} color={colors.danger} />
          </Row>
        </View>
      </View>

      {adding ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.itemTitle}>Add a shared bill</Text>
          <Field label="What was it?" value={what} onChangeText={setWhat} placeholder="e.g. DEWA bill, internet, groceries" />
          <Field label="Total amount" value={total} onChangeText={setTotal} keyboardType="decimal-pad" placeholder="0" />
          <Text style={styles.label}>Shared with</Text>
          <ChipRow>
            {names.map((n) => (
              <Chip key={n} label={n} icon="person-outline" selected={withWho.includes(n)} onPress={() => setWithWho((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]))} />
            ))}
          </ChipRow>
          <Row>
            <View style={{ flex: 1 }}><Field label="" value={newName} onChangeText={setNewName} placeholder="Add a name" /></View>
            <Chip label="Add" icon="add" onPress={() => { const n = newName.trim(); if (n && !withWho.includes(n)) setWithWho([...withWho, n]); setNewName(''); }} />
          </Row>
          <Text style={styles.label}>Who paid?</Text>
          <ChipRow>
            <Chip label="Me" icon="person" selected={payer === 'me'} onPress={() => setPayer('me')} />
            {withWho.map((n) => (
              <Chip key={n} label={n} icon="person-outline" selected={payer === n} onPress={() => setPayer(n)} />
            ))}
          </ChipRow>
          <Text style={styles.label}>{payer === 'me' ? 'Paid from' : 'Count my share against'}</Text>
          <ChipRow>
            {payable.map((a) => (
              <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
            ))}
          </ChipRow>
          <DateField label="Date" value={date} onChange={setDate} />
          {share && amt ? (
            <View style={{ backgroundColor: colors.successSoft, borderRadius: 12, padding: 10, gap: 2 }}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>Split equally between {withWho.length + 1}: {money(share.each)} each</Text>
              <Text style={styles.hint}>{payer === 'me' ? `${withWho.join(', ')} will owe you ${money(share.each)} each.` : `You’ll owe ${payer} ${money(share.each)}.`} Your share counts as your spending.</Text>
            </View>
          ) : null}
          <Button title="Save shared bill" icon="checkmark" onPress={save} />
          <Button title="Cancel" variant="secondary" onPress={() => setAdding(false)} />
        </Card>
      ) : (
        <Button title="Add a shared bill" icon="add" onPress={() => setAdding(true)} />
      )}

      <SectionTitle title="Balances" />
      {people.length === 0 ? (
        <Card><Text style={styles.itemSub}>No one yet. Add a shared bill and the people you share with appear here.</Text></Card>
      ) : (
        <Card style={{ gap: 0, paddingVertical: 6 }}>
          {people.map((p) => (
            <Pressable key={p.person} onPress={() => router.push(`/person?name=${encodeURIComponent(p.person)}`)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: p.balance >= 0 ? colors.successSoft : colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: p.balance >= 0 ? colors.success : colors.danger, fontWeight: '900' }}>{p.person[0]?.toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{p.person}</Text>
                <Text style={styles.hint}>{p.balance === 0 ? 'All settled' : p.balance > 0 ? 'Owes you' : 'You owe'} · tap to settle up</Text>
              </View>
              <Text style={{ fontWeight: '900', color: p.balance > 0 ? colors.success : p.balance < 0 ? colors.danger : colors.muted }}>
                {p.balance === 0 ? '✓' : `${p.balance > 0 ? '+' : '−'}${money(Math.abs(p.balance))}`}
              </Text>
              <Icon name="chevron-forward" size={16} color={colors.muted} />
            </Pressable>
          ))}
        </Card>
      )}
    </Screen>
  );
}
