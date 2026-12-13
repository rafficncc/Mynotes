import { CurrencySwitch } from '../components/CurrencyBits';
import { parseNum } from '../logic/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Gauge } from '../components/charts';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Field, ListItem, Row, Screen, SectionTitle, Stat, styles } from '../components/ui';
import { ACCOUNT_TYPE_ICON, canPayFrom, keptAside } from '../logic/balances';
import { formatShortDate, parseDate, toISODate } from '../logic/dates';
import { safetyNet } from '../logic/insights';
import { topUpOf } from '../logic/plans';
import { notifyBalance, useAppData, useBalances, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import type { Account } from '../logic/types';

const TEAL: [string, string] = ['#0B5450', '#14918B'];
const KEEPS = ['bank', 'cash', 'wallet', 'deposit'];
/** Refill choices: back in about a year, six months or three months, in round 500s. */
const refillSteps = (used: number) => [...new Set([12, 6, 3].map((m) => Math.max(500, Math.ceil(used / m / 500) * 500)))];

/** The family's emergency fund: an amount kept aside in ordinary accounts, with a target and refills after it's used. Free. */
export default function Emergency() {
  const data = useAppData();
  const balances = useBalances();
  const { money } = useMoney();
  const { updateSettings, updateAccount, addTransaction } = useStore();
  const live = data.accounts.filter((a) => !a.archived);
  const kept = (a: Account) => keptAside(a, balances[a.id] ?? 0);
  const funds = live.filter((a) => kept(a) > 0 || a.emergencyUsed || topUpOf(a, data.settings));
  const used = live.filter((a) => a.emergencyUsed);
  const candidates = live.filter((a) => KEEPS.includes(a.type) && !funds.includes(a));
  const payers = live.filter((a) => canPayFrom(a) && a.type !== 'credit_card' && !(a.type === 'debit_card' && a.linkedBankId));
  const net = safetyNet(data).emergency;
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  const [refill, setRefill] = useState<{ id: string; value: string; other?: boolean } | null>(null);
  const [amount, setAmount] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState(funds[0]?.id ?? '');
  const [autoAmt, setAutoAmt] = useState('');
  const [autoDay, setAutoDay] = useState('1');
  const into = funds.find((f) => f.id === toId) ?? funds[0];
  const from = payers.find((a) => a.id === fromId && a.id !== into?.id) ?? payers.find((a) => a.type === 'bank' && a.id !== into?.id) ?? payers.find((a) => a.id !== into?.id);
  // One plan per fund, so the UAE and India funds each keep their own
  const auto = into && topUpOf(into, data.settings);
  const setPlan = (topUp?: Account['topUp']) => {
    updateAccount(into!.id, { topUp });
    if (data.settings.emergencyAuto?.toId === into!.id) updateSettings({ emergencyAuto: undefined });
  };
  const left = Math.max(0, net.target - net.amount);
  const payday = data.settings.cycleStartDay ?? 1;

  const saveKept = () => {
    const a = live.find((x) => x.id === edit?.id);
    if (!a) return;
    const v = parseNum(edit!.value);
    if (!(v >= 0)) return ask('Enter an amount, or 0 to stop keeping money aside here');
    const bal = Math.max(0, balances[a.id] ?? 0);
    const keep = Math.min(v, bal);
    updateAccount(a.id, { emergencyKept: keep || undefined, ...(keep ? {} : { emergencyUsed: undefined, topUp: undefined }) });
    toast(keep < v ? `${a.name} only has ${money(bal)}, so ${money(keep)} is kept aside` : keep ? `${money(keep)} kept aside in ${a.name}` : `Nothing kept aside in ${a.name} now`);
    setToId(a.id);
    setEdit(null);
  };
  const startRefill = (a: Account) => {
    const amt = parseNum(refill?.value ?? '');
    if (!(amt > 0) || !a.emergencyUsed) return ask('Choose how much to keep aside each month');
    const now = new Date();
    // Starts next month if payday has passed (on the day itself it is due today), so nothing is back-filled.
    const last = now.getDate() > payday ? toISODate(new Date(now.getFullYear(), now.getMonth(), payday)) : undefined;
    updateAccount(a.id, { emergencyUsed: undefined, topUp: { amount: amt, day: payday, fromId: a.id, last, since: toISODate(now), until: a.emergencyUsed.was } });
    toast(`Each month the Actions tab reminds you to keep ${money(amt)} aside`);
    setRefill(null);
  };
  const topUp = () => {
    const amt = parseNum(amount);
    if (!amt || !into || !from) return ask('Enter an amount and choose where it comes from');
    addTransaction({ type: 'transfer', amount: amt, date: toISODate(new Date()), accountId: from.id, toAccountId: into.id, note: 'Emergency fund top-up' });
    updateAccount(into.id, { emergencyKept: (into.emergencyKept ?? 0) + amt });
    notifyBalance(into.id, `Added ${money(amt)} to your emergency fund`);
    setAmount('');
  };
  const saveAuto = () => {
    const amt = parseNum(autoAmt);
    const day = Math.trunc(parseNum(autoDay));
    if (!amt || !(day >= 1 && day <= 31) || !into || !from) return ask('Enter the monthly amount and a day from 1 to 31');
    const now = new Date();
    const last = now.getDate() > day ? toISODate(new Date(now.getFullYear(), now.getMonth(), day)) : undefined;
    setPlan({ amount: amt, day, fromId: from.id, last, since: toISODate(now) });
    toast(`Reminder set: ${money(amt)} on day ${day} every month (on the Actions tab)`);
    setAutoAmt('');
  };
  const editing = live.find((a) => a.id === edit?.id);

  return (
    <Screen>
      <CurrencySwitch />
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="efbg" colors={TEAL} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff10', top: -80, right: -60 }} />
        <View style={{ padding: 16, gap: 12 }}>
          <Row style={{ gap: 16 }}>
            <Gauge value={net.target ? net.amount / net.target : 0} size={104} label={net.target ? `${Math.min(999, Math.round((net.amount / net.target) * 100))}%` : '–'} sub="of target" light />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 13 }}>☂️ Kept aside for emergencies</Text>
              <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900' }}>{money(net.amount)}</Text>
              {net.target ? (
                <>
                  <Text style={{ color: '#ffffffd9', fontSize: 13 }}>Target {money(net.target)} · {net.goal} months of expenses</Text>
                  <Text style={{ color: left ? '#FFD978' : '#7EE3B5', fontSize: 14, fontWeight: '800' }}>{left ? `${net.months.toFixed(1)} months covered · ${money(left)} to go` : 'Target reached. Well done!'}</Text>
                </>
              ) : (
                <Text style={{ color: '#ffffffd9', fontSize: 13 }}>The {net.goal}-month target appears once you record spending in this currency.</Text>
              )}
            </View>
          </Row>
          {left && net.target ? <Text style={{ color: '#ffffffd9', fontSize: 12 }}>💡 Keep {money(Math.ceil(left / 12 / 100) * 100)} more aside a month to reach it in a year.</Text> : null}
        </View>
      </View>

      <Text style={styles.label}>Target: months of expenses to keep</Text>
      <ChipRow>
        {[3, 6, 9, 12].map((m) => (
          <Chip key={m} label={`${m} months`} selected={net.goal === m} onPress={() => updateSettings({ emergencyMonths: m })} />
        ))}
      </ChipRow>

      {used.map((a) => {
        const u = a.emergencyUsed!;
        const steps = refillSteps(u.amount);
        const open = refill?.id === a.id;
        return (
          <Card key={a.id} style={{ gap: 8, borderWidth: 1.5, borderColor: colors.warning }}>
            <Text style={styles.itemTitle}>Used {money(u.amount)} on {formatShortDate(parseDate(u.date))}</Text>
            <Text style={styles.itemSub}>From {a.name} · was {money(u.was)}, now {money(kept(a))}</Text>
            {open ? (
              <>
                <Text style={styles.insightText}>Each month on payday (day {payday}), keep more of {a.name} aside until it’s back to {money(u.was)}.</Text>
                <ChipRow>
                  {steps.map((n) => (
                    <Chip key={n} label={money(n)} selected={!refill.other && parseNum(refill.value) === n} onPress={() => setRefill({ id: a.id, value: String(n) })} />
                  ))}
                  <Chip label="Other" selected={!!refill.other} onPress={() => setRefill({ id: a.id, value: '', other: true })} />
                </ChipRow>
                {refill.other ? <Field label="Each month" value={refill.value} onChangeText={(value) => setRefill({ ...refill, value })} keyboardType="decimal-pad" placeholder={String(steps[1] ?? steps[0])} /> : null}
                <Button title="Start refilling" icon="repeat" onPress={() => startRefill(a)} />
                <Text style={styles.hint}>The Actions tab reminds you each month and you tap Done, like your other reminders. Nothing moves by itself.</Text>
              </>
            ) : (
              <Row style={{ gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button title={`Refill ${money(steps[1] ?? steps[0])}/month`} onPress={() => setRefill({ id: a.id, value: String(steps[1] ?? steps[0]) })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button title="Refill later" variant="secondary" onPress={() => updateAccount(a.id, { emergencyUsed: undefined })} />
                </View>
              </Row>
            )}
          </Card>
        );
      })}

      <SectionTitle title="Kept aside in" />
      <Card style={{ gap: 0 }}>
        {funds.map((a) => (
          <ListItem key={a.id} icon={ACCOUNT_TYPE_ICON[a.type]} iconColor={TEAL[1]} title={a.name} subtitle={`Balance ${money(balances[a.id] ?? 0)} · tap to change`} right={money(kept(a))} onPress={() => setEdit({ id: a.id, value: String(kept(a) || '') })} />
        ))}
        {!funds.length ? <Text style={styles.itemSub}>Choose an account and how much of it is for emergencies only. Most families keep it in a savings account or an FD.</Text> : null}
      </Card>
      {editing ? (
        <Card style={{ gap: 10 }}>
          <Field label={`Keep aside in ${editing.name}`} hint={`Balance ${money(balances[editing.id] ?? 0)}`} value={edit!.value} onChangeText={(value) => setEdit({ id: editing.id, value })} keyboardType="decimal-pad" placeholder="e.g. 75000" autoFocus />
          <Row style={{ gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title="Save" icon="checkmark" onPress={saveKept} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setEdit(null)} />
            </View>
          </Row>
        </Card>
      ) : candidates.length ? (
        <>
          <Text style={styles.label}>＋ Keep aside in {funds.length ? 'another' : 'an'} account</Text>
          <ChipRow>
            {candidates.map((a) => (
              <Chip key={a.id} label={`${a.name} (${money(balances[a.id] ?? 0)})`} icon={ACCOUNT_TYPE_ICON[a.type]} onPress={() => setEdit({ id: a.id, value: '' })} />
            ))}
          </ChipRow>
        </>
      ) : (
        <Button title="Add a savings account" variant="secondary" icon="add" onPress={() => router.push('/account-form?type=bank')} />
      )}
      <Text style={[styles.hint, { marginTop: -4 }]}>The accounts stay normal: income, expenses and transfers as usual. Only this amount is treated as not for spending. If you spend into it, it shrinks and you can refill it.</Text>

      {into && payers.length > 1 ? (
        <>
          <SectionTitle title="Top up from another account" />
          <Card style={{ gap: 10 }}>
            <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 10000" />
            <Text style={styles.label}>From</Text>
            <ChipRow>
              {payers.filter((a) => a.id !== into.id).map((a) => (
                <Chip key={a.id} label={`${a.name} (${money(balances[a.id] ?? 0)})`} selected={from?.id === a.id} onPress={() => setFromId(a.id)} />
              ))}
            </ChipRow>
            {funds.length > 1 ? (
              <ChipRow>
                {funds.map((a) => (
                  <Chip key={a.id} label={`Into ${a.name}`} selected={into.id === a.id} onPress={() => setToId(a.id)} />
                ))}
              </ChipRow>
            ) : null}
            <Button title="Top up now" icon="arrow-down-circle-outline" onPress={topUp} />
          </Card>

          <SectionTitle title={`${auto?.until ? 'Refill plan' : 'Monthly top-up plan'}${funds.length > 1 ? ` · ${into.name}` : ''}`} />
          <Card style={{ gap: 10 }}>
            {auto ? (
              <>
                <Row>
                  <Stat label="Every month" value={money(auto.amount)} color={colors.success} />
                  <Stat label="On day" value={String(auto.day)} />
                </Row>
                <Text style={styles.hint}>
                  {auto.fromId === into.id
                    ? `Keeps ${money(auto.amount)} more of ${into.name} aside${auto.until ? ` until it’s back to ${money(auto.until)}` : ''}.`
                    : `From ${data.accounts.find((a) => a.id === auto.fromId)?.name ?? 'your bank'} into ${into.name}.`}{' '}
                  A reminder comes on the Actions tab each month: mark it done, or skip that month. Nothing is recorded by itself.
                </Text>
                <Button title="Stop the monthly plan" variant="secondary" onPress={() => setPlan(undefined)} />
              </>
            ) : (
              <>
                <Text style={styles.hint}>Pay yourself first: move a fixed amount into the fund every month, right after salary day.</Text>
                <Row style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 2 }}><Field label="Amount each month" value={autoAmt} onChangeText={setAutoAmt} keyboardType="decimal-pad" placeholder={left ? String(Math.ceil(left / 12 / 100) * 100) : '5000'} /></View>
                  <View style={{ flex: 1 }}><Field label="Day" value={autoDay} onChangeText={setAutoDay} keyboardType="number-pad" placeholder="1-31" /></View>
                </Row>
                <Button title="Set up a monthly reminder" variant="secondary" icon="repeat" onPress={saveAuto} />
              </>
            )}
          </Card>
        </>
      ) : null}

      <Card style={{ backgroundColor: colors.infoSoft, gap: 4 }}>
        <Text style={styles.itemTitle}>What counts as an emergency?</Text>
        <Text style={styles.insightText}>✅ Job loss, medical bills, urgent home or car repairs, a family crisis.</Text>
        <Text style={styles.insightText}>❌ Holidays, sales, gadgets, festivals. Plan those with Savings goals instead.</Text>
      </Card>
    </Screen>
  );
}
