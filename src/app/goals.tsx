import { parseNum, uid } from '../logic/money';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { ask } from '../components/Dialog';
import { useEffect, useMemo, useState } from 'react';
import { DateField } from '../components/DateField';
import { Text, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { Button, Card, Chip, ChipRow, Empty, Field, Row, Screen, SectionTitle, Stat, styles, HeaderAdd } from '../components/ui';
import { diffDays, formatDate, parseDate, toISODate, currentCycleKey } from '../logic/dates';
import { toast } from '../components/Toast';
import { notifyBalance, useAppData, useCurrencies, useMoney } from '../store/hooks';
import { CurrencyPick, CurrencySwitch } from '../components/CurrencyBits';
import { storeCur } from '../logic/currencyView';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { GOAL_STARTS, goalHistory, goalPace } from '../logic/goals';
import { monthlyTotals } from '../logic/analytics';
import { moneyOnHold } from '../logic/hold';
import type { Goal } from '../logic/types';

type Sheet = { goalId: string; mode: 'add' | 'out' | 'use' };

/** Spending category to suggest when a goal's money is used. */
const categoryFor = (name: string) =>
  /trip|vacation|holiday|travel|hajj|umrah/i.test(name) ? 'travel' : /school|fee|college|course/i.test(name) ? 'education' : /car|bike/i.test(name) ? 'transport' : /wedding|festival|eid|diwali/i.test(name) ? 'festivals' : /gold/i.test(name) ? 'investments' : 'other';

export default function Goals() {
  const data = useAppData();
  const { addGoal, updateGoal, deleteGoal, addTransaction, deleteTransaction } = useStore();
  const { money } = useMoney();
  const cx = useCurrencies();
  const on = new Date();
  const today = toISODate(on);
  // Where goal money moves: cash, bank, wallets, deposits and investments (not cards, loans, property or debit cards that pay from a bank)
  const accounts = data.accounts.filter((a) => !a.archived && ['cash', 'bank', 'wallet', 'deposit', 'investment'].includes(a.type) && !(a.type === 'investment' && a.investKind === 'epf'));
  const accName = (id?: string) => data.accounts.find((a) => a.id === id)?.name;

  // ── Add / edit form: name, target, deadline, monthly saving and From → Into in one place
  const [form, setForm] = useState<'new' | string | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [cur, setCur] = useState(cx.view);
  const [deadline, setDeadline] = useState('');
  const [autoAmount, setAutoAmount] = useState('');
  const [autoDay, setAutoDay] = useState('1');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ headerRight: form ? undefined : () => <HeaderAdd label="Add a goal" onPress={() => openForm()} /> }), [navigation, form]);

  const openForm = (g?: Goal) => {
    setForm(g ? g.id : 'new');
    setName(g?.name ?? '');
    setTarget(g ? String(g.target) : '');
    setDeadline(g?.deadline ?? '');
    setAutoAmount(g?.autoAmount ? String(g.autoAmount) : '');
    setAutoDay(String(g?.autoDay ?? 1));
    setFromAccountId(g?.fromAccountId ?? '');
    setToAccountId(g?.toAccountId ?? '');
  };
  // Opened with ?edit=<goalId> (from Actions ✏️): edit that goal, once
  const params = useLocalSearchParams<{ edit?: string; leftover?: string }>();
  const [editParamUsed, setEditParamUsed] = useState(false);
  if (!editParamUsed && params.edit) {
    setEditParamUsed(true);
    const g = data.goals.find((x) => x.id === params.edit);
    if (g) openForm(g);
  }

  // Emergency fund start: 6 × the average monthly spending of the last 3 cycles
  const sd = data.settings.cycleStartDay ?? 1;
  const avgSpend = useMemo(() => {
    const m = monthlyTotals(data.transactions, currentCycleKey(on, sd), 4, sd).slice(0, 3);
    return m.reduce((s, x) => s + x.expense, 0) / Math.max(1, m.filter((x) => x.expense > 0).length);
  }, [data.transactions, sd]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickStart = (key: string) => {
    const st = GOAL_STARTS.find((x) => x.key === key)!;
    setName(st.name);
    if (key === 'emergency' && avgSpend > 0) setTarget(String(Math.round((avgSpend * 6) / 100) * 100));
  };

  const saveForm = () => {
    const t = parseNum(target);
    if (!name.trim() || !t) return ask('Enter a goal name and target amount');
    const amt = parseNum(autoAmount) || undefined;
    const day = Math.min(28, Math.max(1, Math.trunc(parseNum(autoDay)) || 1));
    const from = fromAccountId || undefined;
    const fields = { name: name.trim(), target: t, deadline: deadline || undefined, autoAmount: amt, autoDay: amt ? day : undefined, fromAccountId: from, toAccountId: from ? toAccountId || undefined : undefined };
    if (form === 'new') addGoal({ ...fields, currency: storeCur(cur, cx.settings), saved: 0 });
    else updateGoal(form!, fields);
    setForm(null);
  };
  const removeGoal = (g: Goal) =>
    ask(`Delete “${g.name}”?`, 'Its transfers stay in Transactions as plain transfers. Nothing is moved back.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteGoal(g.id); setForm(null); } },
    ]);

  // ── Add money / Take out / Use: with both accounts a real transfer (or spend) linked to the goal, otherwise just counted
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [amount, setAmount] = useState('');
  const [sFrom, setSFrom] = useState('');
  const [sTo, setSTo] = useState('');
  const [category, setCategory] = useState('other');
  const [spentOn, setSpentOn] = useState('');
  const openSheet = (g: Goal, mode: Sheet['mode'], preset?: number) => {
    setSheet({ goalId: g.id, mode });
    setAmount(preset ? String(preset) : mode === 'use' ? String(g.saved) : '');
    setSFrom(mode === 'add' ? g.fromAccountId ?? '' : g.toAccountId ?? g.fromAccountId ?? '');
    setSTo(mode === 'add' ? g.toAccountId ?? '' : mode === 'out' ? g.fromAccountId ?? '' : '');
    setCategory(categoryFor(g.name));
    setSpentOn(g.name);
  };
  const countOnly = (g: Goal, n: number) => updateGoal(g.id, { saved: Math.max(0, g.saved + n), counted: [...(g.counted ?? []), { id: uid(), date: today, amount: n }] });
  const doSheet = () => {
    const g = data.goals.find((x) => x.id === sheet!.goalId)!;
    const n = parseNum(amount);
    if (!n) return ask('Enter an amount');
    if (sheet!.mode === 'use') {
      if (!sFrom) return ask('Pick the account you paid from');
      addTransaction({ type: 'expense', amount: n, date: today, accountId: sFrom, categoryId: category, merchant: spentOn.trim() || g.name, note: `Paid from goal “${g.name}”`, goalId: g.id, goalOut: true });
      updateGoal(g.id, { usedOn: today, autoAmount: undefined, autoDay: undefined });
      notifyBalance(sFrom, `🎉 “${g.name}” done · ${money(n)} used`);
    } else if (sheet!.mode === 'out') {
      if (n > g.saved) return ask(`Only ${money(g.saved)} is in this goal`);
      if (sFrom && sTo) {
        addTransaction({ type: 'transfer', amount: n, date: today, accountId: sFrom, toAccountId: sTo, note: `Taken out of ${g.name}`, goalId: g.id, goalOut: true });
        notifyBalance(sTo, `${money(n)} back from “${g.name}”`);
      } else {
        countOnly(g, -n);
        toast(`${money(n)} taken off “${g.name}”`);
      }
    } else if (sFrom && sTo) {
      addTransaction({ type: 'transfer', amount: n, date: today, accountId: sFrom, toAccountId: sTo, note: `Saved for ${g.name}`, goalId: g.id });
      notifyBalance(sFrom, `Moved ${money(n)} to “${g.name}”`);
    } else {
      countOnly(g, n);
      toast(`Counted ${money(n)} towards “${g.name}”`);
    }
    setSheet(null);
  };

  // Deleting a saving: a transfer goes to the recycle bin (Undo) and the goal goes down; a counted one is just removed.
  const removeEntry = (g: Goal, e: ReturnType<typeof goalHistory>[number]) =>
    ask(`Remove ${money(Math.abs(e.amount))} from “${g.name}”?`, e.txnId ? `The transaction goes to the recycle bin (restore it for 30 days). ${e.amount > 0 ? 'The goal goes down' : 'The goal goes back up'} by ${money(Math.abs(e.amount))}.` : `${e.amount > 0 ? 'The goal goes down' : 'The goal goes back up'} by ${money(Math.abs(e.amount))}.`, [
      { text: 'Cancel', style: 'cancel' },
      ...(e.txnId ? [{ text: 'Open', onPress: () => router.push(`/add?id=${e.txnId}`) }] : []),
      {
        text: 'Remove',
        style: 'destructive' as const,
        onPress: () => {
          if (e.txnId) deleteTransaction(e.txnId);
          else updateGoal(g.id, { saved: Math.max(0, g.saved - e.amount), counted: (g.counted ?? []).filter((c) => c.id !== e.countedId) });
        },
      },
    ]);

  const [openHistory, setOpenHistory] = useState<string | null>(null);

  // ── Form screen
  if (form) {
    const editing = form !== 'new';
    return (
      <Screen>
        <SectionTitle title={editing ? 'Edit goal' : 'New goal'} />
        {editing ? null : (
          <Card style={{ gap: 8 }}>
            <Text style={styles.itemTitle}>Pick a start</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {GOAL_STARTS.map((st) => (
                <Pressable key={st.key} onPress={() => pickStart(st.key)} accessibilityRole="button" accessibilityLabel={st.name} style={{ width: '48%', flexGrow: 1, backgroundColor: name === st.name ? colors.primarySoft : colors.bg, borderRadius: 12, padding: 9, borderWidth: 1, borderColor: name === st.name ? colors.primary : colors.border }}>
                  <Text style={{ fontWeight: '800', color: colors.text }}>{st.icon} {st.name}</Text>
                  <Text style={styles.hint}>{st.key === 'emergency' && avgSpend > 0 ? `6 × monthly spend · ${money(Math.round((avgSpend * 6) / 100) * 100)}` : st.hint}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
        )}
        <Card>
          <Field label="Goal" value={name} onChangeText={setName} placeholder="e.g. Kids school fees, Family vacation" />
          {editing ? null : <CurrencyPick label="Saved in" value={cur} onChange={setCur} />}
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Target amount" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="50000" /></View>
            <View style={{ flex: 1 }}><DateField label="Deadline (optional)" value={deadline} onChange={setDeadline} optional quick={false} /></View>
          </Row>
          <Text style={styles.itemTitle}>Monthly saving (optional)</Text>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Amount each month" value={autoAmount} onChangeText={setAutoAmount} keyboardType="decimal-pad" placeholder="e.g. 1000" /></View>
            <View style={{ flex: 1 }}><Field label="On day (1–28)" value={autoDay} onChangeText={setAutoDay} keyboardType="number-pad" /></View>
          </Row>
          <AccountPair label="Move money" from={fromAccountId} to={toAccountId} setFrom={setFromAccountId} setTo={setToAccountId} accounts={accounts} countLabel="Just count it" />
          <Text style={styles.hint}>
            {fromAccountId && toAccountId
              ? `Each saving is a transfer from ${accName(fromAccountId)} to ${accName(toAccountId)}, linked to this goal. Delete the transfer and the goal goes down too.`
              : 'Just count it: the goal is tracked without moving money between accounts.'}
            {parseNum(autoAmount) ? ' A reminder comes on the Actions tab each month.' : ''}
          </Text>
          <Button title={editing ? 'Save changes' : 'Add goal'} icon={editing ? 'checkmark' : 'add'} onPress={saveForm} />
          {editing ? <Button title="Delete goal" variant="secondary" icon="trash-outline" onPress={() => removeGoal(data.goals.find((g) => g.id === form)!)} /> : null}
          <Button title="Cancel" variant="secondary" onPress={() => setForm(null)} />
        </Card>
      </Screen>
    );
  }

  const active = data.goals.filter((g) => !g.usedOn);
  const done = data.goals.filter((g) => g.usedOn);
  const totalSaved = active.reduce((s, g) => s + g.saved, 0);
  const totalTarget = active.reduce((s, g) => s + g.target, 0);
  // Leftover at the end of the cycle (last 3 days, or opened from Home)
  const hold = moneyOnHold(data, on);
  const leftover = (hold.daysLeft <= 3 || params.leftover) && hold.safe > 0 ? Math.floor(hold.safe) : 0;
  const sheetGoal = sheet ? data.goals.find((g) => g.id === sheet.goalId) : undefined;

  return (
    <Screen>
      <CurrencySwitch />
      {active.length ? (
        <Card gradient>
          <Row>
            <Stat light label="Saved so far" value={money(totalSaved)} color={colors.success} />
            <Stat light label="Target" value={money(totalTarget)} />
            <Stat light label="Goals" value={`${active.filter((g) => g.saved < g.target).length} active`} color={colors.warning} />
          </Row>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: '#ffffff26', overflow: 'hidden' }}>
            <View style={{ width: `${totalTarget ? Math.min(100, (totalSaved / totalTarget) * 100) : 0}%`, height: '100%', borderRadius: 4, backgroundColor: '#7EE3B5' }} />
          </View>
          <Text style={{ color: '#ffffffb3', fontSize: 12 }}>{totalTarget ? `${Math.round((totalSaved / totalTarget) * 100)}% of all goals reached` : ''}</Text>
        </Card>
      ) : null}
      {leftover > 0 && active.some((g) => g.saved < g.target) ? (
        <Card style={{ gap: 6, borderWidth: params.leftover ? 2 : 0, borderColor: colors.success }}>
          <Text style={styles.itemTitle}>💰 Left this cycle: {money(leftover)}</Text>
          <Text style={styles.hint}>After bills and money on hold, {hold.daysLeft} day{hold.daysLeft === 1 ? '' : 's'} before the next cycle. Move it to a goal?</Text>
          <ChipRow>
            {active.filter((g) => g.saved < g.target).map((g) => (
              <Chip key={g.id} label={g.name} icon="arrow-forward" onPress={() => openSheet(g, 'add', Math.min(leftover, Math.ceil(g.target - g.saved)))} />
            ))}
          </ChipRow>
        </Card>
      ) : null}
      {data.goals.length === 0 ? <Empty icon="flag-outline" title="No goals yet" text="Saving for something specific makes it much easier to cut spending." /> : null}

      {active.map((g) => {
        const left = Math.max(0, g.target - g.saved);
        const days = g.deadline ? diffDays(parseDate(g.deadline), on) : null;
        const perMonth = days && days > 0 ? left / (days / 30.44) : null;
        const pace = goalPace(g, on);
        const reached = g.saved >= g.target;
        const history = goalHistory(g, data.transactions, accName);
        const showAll = openHistory === g.id;
        return (
          <Card key={g.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={[styles.sectionTitle, { flex: 1 }]}>{g.name}{reached ? ' · ✅ ready' : ''}</Text>
              <Text style={styles.itemTitle}>{Math.round((g.saved / g.target) * 100)}%</Text>
            </Row>
            {/* Progress, with a marker where the goal should be today */}
            <View style={{ height: 9, borderRadius: 5, backgroundColor: colors.border, marginVertical: 2 }}>
              <View style={{ width: `${Math.min(100, (g.saved / g.target) * 100)}%`, height: '100%', borderRadius: 5, backgroundColor: colors.success }} />
              {pace ? <View style={{ position: 'absolute', left: `${Math.min(99, pace.mark * 100)}%`, top: -3, bottom: -3, width: 2, backgroundColor: colors.text }} /> : null}
            </View>
            <Text style={styles.itemSub}>
              {money(g.saved)} of {money(g.target)}
              {g.deadline ? ` · by ${formatDate(g.deadline)}` : ''}
              {!pace && perMonth && !reached ? ` · save ${money(perMonth)}/month to make it` : ''}
            </Text>
            {pace ? (
              <View style={{ backgroundColor: pace.gap >= 0 ? colors.successSoft : colors.warningSoft, borderRadius: 10, padding: 8 }}>
                <Text style={{ color: pace.gap >= 0 ? colors.success : colors.warning, fontWeight: '700', fontSize: 13 }}>
                  {pace.gap >= 0 ? `✅ On track${pace.gap > 0 ? ` · ${money(pace.gap)} ahead` : ''}` : `⚠️ Behind by ${money(-pace.gap)}. Save ${money(pace.perMonth)} a month from now to make it.`}
                </Text>
              </View>
            ) : null}
            {g.autoAmount ? (
              <Text style={styles.itemSub}>
                Monthly: {money(g.autoAmount)} on day {g.autoDay}
                {g.fromAccountId && g.toAccountId ? ` · ${accName(g.fromAccountId)} → ${accName(g.toAccountId)}` : ' · counted only'}
              </Text>
            ) : null}
            <ChipRow>
              <Chip label="Edit" icon="create-outline" onPress={() => openForm(g)} />
              <Chip label="Add money" icon="add" onPress={() => openSheet(g, 'add')} />
              {reached ? null : [500, 1000].map((n) => <Chip key={n} label={`+${money(n)}`} onPress={() => openSheet(g, 'add', n)} />)}
              {g.saved > 0 ? <Chip label="Take out" icon="arrow-undo-outline" onPress={() => openSheet(g, 'out')} /> : null}
              {g.saved > 0 ? <Chip label={reached ? '🎉 Use for this goal' : 'Use the money'} selected={reached} onPress={() => openSheet(g, 'use')} /> : null}
            </ChipRow>
            {sheet && sheetGoal?.id === g.id ? moneySheet() : null}
            {history.length ? (
              <View style={{ gap: 0 }}>
                <Text style={[styles.label, { marginTop: 4 }]}>Saved so far</Text>
                {(showAll ? history : history.slice(0, 3)).map((e) => (
                  <Pressable key={e.id} disabled={!e.date} onPress={() => removeEntry(g, e)} accessibilityRole="button" accessibilityLabel={`${e.label}, ${money(e.amount)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderTopWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 13 }}>{e.txnId ? (e.amount > 0 ? '✅' : '↩️') : '📝'}</Text>
                    <Text style={{ flex: 1, color: colors.text, fontSize: 13 }} numberOfLines={1}>{e.date ? `${formatDate(e.date)} · ` : ''}{e.label}</Text>
                    <Text style={{ fontWeight: '800', color: e.amount < 0 ? colors.danger : colors.text, fontSize: 13 }}>{e.amount < 0 ? '−' : ''}{money(Math.abs(e.amount))}</Text>
                  </Pressable>
                ))}
                {history.length > 3 ? <Chip label={showAll ? 'Show less' : `Show all ${history.length}`} onPress={() => setOpenHistory(showAll ? null : g.id)} /> : null}
                <Text style={styles.hint}>Tap a saving to open or remove it. Removing it updates the goal.</Text>
              </View>
            ) : null}
          </Card>
        );
      })}

      {done.length ? (
        <>
          <SectionTitle title="Done 🎉" />
          {done.map((g) => (
            <Card key={g.id} style={{ opacity: 0.85 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[styles.itemTitle, { flex: 1 }]}>✅ {g.name}</Text>
                <Chip label="Delete" icon="trash-outline" onPress={() => removeGoal(g)} />
              </Row>
              <Text style={styles.itemSub}>
                Used on {formatDate(g.usedOn!)} · {money(data.transactions.filter((t) => t.goalId === g.id && t.type === 'expense').reduce((s, t) => s + t.amount, 0))} spent
                {g.saved > 0 ? ` · ${money(g.saved)} left over stays in your account` : ''}
              </Text>
            </Card>
          ))}
        </>
      ) : null}
      <Button title="Add a goal" icon="add" onPress={() => openForm()} />
    </Screen>
  );

  // A plain render function (not a component), so the amount box keeps focus while typing
  function moneySheet() {
    const g = sheetGoal!;
    const mode = sheet!.mode;
    const n = parseNum(amount) || 0;
    const title = mode === 'add' ? 'Add money' : mode === 'out' ? `Take money out of ${g.name}` : `Use the money for ${g.name}`;
    const after = mode === 'add' ? g.saved + n : g.saved - n;
    return (
      <View style={{ backgroundColor: colors.bg, borderRadius: 14, padding: 10, gap: 8 }}>
        <Text style={styles.itemTitle}>{title}</Text>
        <Field label={mode === 'use' ? 'Amount spent' : 'Amount'} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 750" />
        {mode === 'use' ? (
          <>
            <Field label="Spent on" value={spentOn} onChangeText={setSpentOn} placeholder="e.g. Flights and hotel" />
            <Text style={styles.label}>Category</Text>
            <ChipRow>
              {data.categories.filter((c) => c.kind !== 'income').map((c) => (
                <Chip key={c.id} label={c.name} selected={category === c.id} onPress={() => setCategory(c.id)} />
              ))}
            </ChipRow>
            <Text style={styles.label}>Paid from</Text>
            <ChipRow>
              {data.accounts.filter((a) => !a.archived && a.type !== 'people').map((a) => (
                <Chip key={a.id} label={a.name} selected={sFrom === a.id} onPress={() => setSFrom(a.id)} />
              ))}
            </ChipRow>
            <Text style={styles.hint}>Recorded as spending, marked as goal money, so it doesn’t count against your budgets. The goal is marked done.</Text>
          </>
        ) : (
          <>
            <AccountPair label={mode === 'add' ? 'Move money' : 'Move back'} from={sFrom} to={sTo} setFrom={setSFrom} setTo={setSTo} accounts={accounts} countLabel={mode === 'add' ? 'Just count it' : 'Just take it off'} />
            {n > 0 ? <Text style={styles.hint}>Goal goes {money(g.saved)} → {money(Math.max(0, after))}{sFrom && sTo ? ', recorded as a transfer linked to the goal' : ''}.</Text> : null}
          </>
        )}
        <Row>
          <View style={{ flex: 1 }}><Button title={mode === 'add' ? `Add${n ? ` ${money(n)}` : ''}` : mode === 'out' ? `Take out${n ? ` ${money(n)}` : ''}` : 'Use and finish'} onPress={doSheet} /></View>
          <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={() => setSheet(null)} /></View>
        </Row>
      </View>
    );
  }
}

/** From → Into, side by side. Leaving From empty means "just count it". */
function AccountPair({ label, from, to, setFrom, setTo, accounts, countLabel }: { label: string; from: string; to: string; setFrom: (id: string) => void; setTo: (id: string) => void; accounts: { id: string; name: string }[]; countLabel: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <Row style={{ alignItems: 'flex-start', gap: 6 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.hint}>From</Text>
          <Chip label={countLabel} selected={!from} onPress={() => { setFrom(''); setTo(''); }} />
          {accounts.map((a) => (
            <Chip key={a.id} label={a.name} selected={from === a.id} onPress={() => { setFrom(a.id); if (to === a.id) setTo(''); }} />
          ))}
        </View>
        <Text style={{ paddingTop: 22, fontWeight: '900', color: colors.muted }}>→</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.hint}>Into</Text>
          {from ? (
            accounts.filter((a) => a.id !== from).map((a) => <Chip key={a.id} label={a.name} selected={to === a.id} onPress={() => setTo(a.id)} />)
          ) : (
            <Text style={styles.hint}>Pick From first</Text>
          )}
        </View>
      </Row>
    </View>
  );
}
