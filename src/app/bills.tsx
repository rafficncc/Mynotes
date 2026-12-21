import { parseNum } from '../logic/money';
import { ask } from '../components/Dialog';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Switch } from '../components/Switch';
import { DateField } from '../components/DateField';
import { Button, Card, Chip, ChipRow, Field, HeaderAdd, ListItem, Row, Screen, SectionTitle, Stat, styles } from '../components/ui';
import { addMonths, diffDays, formatShortDate, parseDate, toISODate } from '../logic/dates';
import { BILL_TYPES, FREQUENCY_LABEL, billTypeInfo, detectSubscriptions, nextBillDate, type DetectedSubscription } from '../logic/recurring';
import { normalize } from '../logic/text';
import { canPayFrom } from '../logic/balances';
import { toast } from '../components/Toast';
import { Pressable } from '../components/Tap';
import type { Bill, BillType, Frequency } from '../logic/types';
import { useAllData, useAppData, useCurrencies, useMoney } from '../store/hooks';
import { CurrencyPick, CurrencySwitch } from '../components/CurrencyBits';
import { storeCur } from '../logic/currencyView';
import { useStore } from '../store/useStore';
import { FreeSlotsUsed, freeLimitReached } from '../components/PremiumGate';
import { activeBills, FREE_BILLS } from '../logic/premium';
import { colors } from '../theme';
import { reminderDates } from '../logic/actions';

const REMIND = [0, 1, 2, 3, 5, 7, 15, 30];
const REPEAT = [0, 1, 2, 3];
const FREQS: Frequency[] = ['monthly', 'bimonthly', 'quarterly', 'half_yearly', 'yearly', 'once'];

// Costs that often surprise families: one tap fills the form, ready to build up month by month.
const IDEAS: { name: string; type: BillType; frequency: Frequency; emoji: string }[] = [
  { name: 'School admission & books', type: 'school', frequency: 'yearly', emoji: '🎒' },
  { name: 'School fees (term)', type: 'school', frequency: 'quarterly', emoji: '🏫' },
  { name: 'Car insurance', type: 'insurance', frequency: 'yearly', emoji: '🚗' },
  { name: 'Car registration', type: 'government', frequency: 'yearly', emoji: '🪪' },
  { name: 'Car service & tyres', type: 'other', frequency: 'half_yearly', emoji: '🛞' },
  { name: 'Visa & ID renewal', type: 'government', frequency: 'yearly', emoji: '🛂' },
  { name: 'Health insurance', type: 'insurance', frequency: 'yearly', emoji: '🩺' },
  { name: 'Trip home (flights)', type: 'other', frequency: 'yearly', emoji: '✈️' },
  { name: 'Festival spending', type: 'other', frequency: 'yearly', emoji: '🌙' },
  { name: 'Home maintenance & AC', type: 'other', frequency: 'half_yearly', emoji: '🔧' },
  { name: 'Water & electricity', type: 'electricity', frequency: 'bimonthly', emoji: '💧' },
  { name: 'Zakat', type: 'other', frequency: 'yearly', emoji: '🕌' },
  { name: 'Yearly subscriptions', type: 'subscription', frequency: 'yearly', emoji: '📺' },
];

export default function Bills() {
  const data = useAppData();
  const { saveBill, deleteBill } = useStore();
  const { money } = useMoney();
  const on = new Date();

  const params = useLocalSearchParams<{ add?: string; edit?: string }>();
  const [editing, setEditing] = useState<string | null>(null);
  const [editParamUsed, setEditParamUsed] = useState(false);
  // Free plan: 5 bills & reminders at a time (existing ones keep working)
  const billsFull = !data.settings.premium && activeBills(data.bills) >= FREE_BILLS;
  const [adding, setAdding] = useState(params.add === '1' && !billsFull);
  const startAdd = () => (billsFull ? freeLimitReached('bills') : setAdding(true));
  useEffect(() => {
    if (params.add === '1' && billsFull) freeLimitReached('bills');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const formOpen = adding || !!editing;
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ headerRight: formOpen ? undefined : () => <HeaderAdd label="Add a bill or reminder" onPress={startAdd} /> }), [navigation, formOpen, billsFull]); // eslint-disable-line react-hooks/exhaustive-deps
  const [type, setType] = useState<BillType>('mobile');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [dueDate, setDueDate] = useState(toISODate(on));
  const [remind, setRemind] = useState(3);
  const [remindEvery, setRemindEvery] = useState(0);
  const [reference, setReference] = useState('');
  const [payWith, setPayWith] = useState('');
  const cx = useCurrencies();
  const all = useAllData();
  const [cur, setCur] = useState(cx.view);
  const [holdOn, setHoldOn] = useState(true);
  const [isReminder, setIsReminder] = useState(false);
  // Reminders: money is kept aside only when turned on
  const pickKind = (r: boolean) => {
    setIsReminder(r);
    if (!editing) setHoldOn(!r);
  };
  const payAccounts = all.accounts.filter((a) => cx.of(a) === cur && !a.archived && (canPayFrom(a) || a.type === 'credit_card') && !(a.type === 'debit_card' && a.linkedBankId));

  const bills = useMemo(
    () =>
      data.bills
        .map((b) => ({ b, due: nextBillDate(b, on) }))
        .sort((x, y) => (x.due?.getTime() ?? Infinity) - (y.due?.getTime() ?? Infinity)),
    [data.bills], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const subs = useMemo(() => detectSubscriptions(data.transactions), [data.transactions]);
  // Charges already set up as a bill (same name) don't need suggesting again.
  // Savings and investments (SIPs) repeat too, but aren't charges to review.
  const untracked = subs.filter((x) => data.categories.find((c) => c.id === x.categoryId)?.kind !== 'saving' && !data.bills.some((b) => normalize(b.name) === normalize(x.merchant)));
  // Turns a spotted charge into a monthly reminder, due a month after the last payment.
  const trackSub = (x: DetectedSubscription) => {
    if (billsFull) return freeLimitReached('bills');
    saveBill({
      name: x.merchant,
      type: 'subscription',
      amount: x.amount,
      frequency: 'monthly',
      dueDate: toISODate(addMonths(parseDate(x.lastDate), 1)),
      remindDaysBefore: 2,
      categoryId: x.categoryId ?? 'subscriptions',
      lastPaid: x.lastDate,
    });
    toast(`${x.merchant} added to your reminders`);
  };
  const groups = [
    { title: 'Mobile & internet', types: ['mobile', 'internet'] },
    { title: 'Home & utilities', types: ['electricity', 'water', 'gas', 'rent', 'school', 'insurance', 'subscription', 'other'] },
    { title: 'Government: tax, fines & fees', types: ['tax', 'fine', 'government'] },
  ];

  const edit = (b: Bill) => {
    setEditing(b.id);
    setType(b.type);
    setName(b.name);
    setAmount(b.amount ? String(b.amount) : '');
    setFrequency(b.frequency);
    setDueDate(b.dueDate);
    setRemind(b.remindDaysBefore);
    setRemindEvery(b.remindEvery ?? 0);
    setReference(b.reference ?? '');
    setIsReminder(!!b.reminder);
    setPayWith(b.accountId ?? '');
    setCur(cx.of(b));
    setHoldOn(b.hold !== false);
  };
  // Opened with ?edit=<id> (from Actions ✏️): start editing that bill, once
  const toEdit = !editParamUsed && params.edit ? data.bills.find((x) => x.id === params.edit) : undefined;
  if (toEdit) {
    setEditParamUsed(true);
    edit(toEdit);
  }
  const reset = () => {
    setEditing(null);
    setAdding(false);
    setName('');
    setAmount('');
    setReference('');
    setPayWith('');
    setCur(cx.view);
    setHoldOn(true);
    setRemindEvery(0);
    setIsReminder(false);
  };
  // Reminder done: a repeating one moves to its next date
  const markDone = (b: Bill, due: Date | null) => {
    saveBill({ ...b, lastPaid: toISODate(due ?? on) });
    toast(`${b.name} done`);
  };

  const save = () => {
    const amt = parseNum(amount) || 0;
    if (amt < 0 || (!isReminder && !amt)) return ask('Enter the bill amount', 'No money involved? Choose Reminder at the top.');
    if (isReminder && !name.trim()) return ask('Give the reminder a name');
    if (!dueDate) return ask('Pick the due date');
    const t = billTypeInfo(type);
    const existing = data.bills.find((b) => b.id === editing);
    if (!existing && billsFull) return freeLimitReached('bills');
    saveBill({
      id: editing ?? undefined,
      name: name.trim() || t.label,
      currency: storeCur(cur, cx.settings),
      type: isReminder ? existing?.type ?? 'other' : type,
      reminder: isReminder || undefined,
      amount: amt,
      frequency,
      dueDate,
      remindDaysBefore: remind,
      remindEvery: remindEvery < remind ? remindEvery || undefined : undefined,
      reference: reference.trim() || undefined,
      categoryId: t.categoryId,
      lastPaid: existing?.dueDate === dueDate ? existing?.lastPaid : undefined,
      accountId: amt ? payWith || undefined : undefined,
      hold: holdOn && amt ? undefined : false,
    });
    reset();
  };

  const noun = isReminder ? 'reminder' : 'bill';
  const hasMoney = !isReminder || parseNum(amount) > 0;
  const editingDue = bills.find(({ b }) => b.id === editing)?.due ?? undefined;
  const reminders = bills.filter(({ b }) => b.reminder);
  const soon = bills.filter(({ due }) => due && diffDays(due, on) <= 30);
  if (formOpen) {
    return (
      <Screen>
        <SectionTitle title={`${editing ? 'Edit' : 'Add a'} ${noun}`} />
        <View style={{ flexDirection: 'row', backgroundColor: colors.border, borderRadius: 14, padding: 4, gap: 4 }}>
          {[false, true].map((r) => (
            <Pressable key={String(r)} onPress={() => pickKind(r)} accessibilityRole="button" accessibilityState={{ selected: isReminder === r }} style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 11, backgroundColor: isReminder === r ? colors.card : 'transparent' }}>
              <Text style={{ fontWeight: '800', color: isReminder === r ? colors.primary : colors.muted }}>{r ? '🔔 Reminder' : '🧾 Bill'}</Text>
            </Pressable>
          ))}
        </View>
        {editing || isReminder ? null : (
          <Card style={{ gap: 8 }}>
            <Text style={styles.itemTitle}>Ideas to keep aside</Text>
            <Text style={styles.hint}>Costs that often come as a surprise. Tap one to fill the form.</Text>
            <ChipRow>
              {IDEAS.map((x) => (
                <Chip key={x.name} label={`${x.emoji} ${x.name}`} selected={name === x.name} onPress={() => { setName(x.name); setType(x.type); setFrequency(x.frequency); }} />
              ))}
            </ChipRow>
          </Card>
        )}
        <Card>
          {isReminder ? null : (
            <ChipRow>
              {BILL_TYPES.map((t) => (
                <Chip key={t.key} label={t.label} icon={t.icon} selected={type === t.key} onPress={() => setType(t.key)} />
              ))}
            </ChipRow>
          )}
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder={isReminder ? 'e.g. Renew passport' : billTypeInfo(type).label}
            hint={isReminder ? undefined : "Use the same name as the shop/merchant when you log the payment – it'll be ticked off automatically."}
          />
          {isReminder ? (
            <Field label="Amount (optional)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="Leave empty if no payment" hint="Add an amount if it costs money, e.g. a renewal fee." />
          ) : null}
          {hasMoney ? <CurrencyPick label={`Where is this ${noun} paid?`} value={cur} onChange={(c) => { setCur(c); setPayWith(''); }} /> : null}
          {isReminder ? null : (
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" /></View>
            <View style={{ flex: 1 }}><Field label={type === 'mobile' ? 'Mobile number' : type === 'fine' ? 'Challan / reason' : 'Reference (optional)'} value={reference} onChangeText={setReference} placeholder={type === 'mobile' ? '98xxxxxx21' : 'Account / consumer no.'} /></View>
          </Row>
          )}
          <Text style={styles.label}>How often</Text>
          <ChipRow>
            {FREQS.map((f) => (
              <Chip key={f} label={FREQUENCY_LABEL[f]} selected={frequency === f} onPress={() => setFrequency(f)} />
            ))}
          </ChipRow>
          <DateField label={isReminder ? (frequency === 'once' ? 'Date' : 'Next date') : frequency === 'once' ? 'Due date' : 'Next due date'} value={dueDate} onChange={setDueDate} quick={false} />
          {hasMoney ? (
          <>
          <Text style={styles.label}>Pay with</Text>
          <ChipRow>
            <Chip label="Not set" selected={!payWith} onPress={() => setPayWith('')} />
            {payAccounts.map((a) => (
              <Chip key={a.id} label={`${a.type === 'credit_card' ? '💳' : a.type === 'cash' ? '💵' : '🏦'} ${a.name}`} selected={payWith === a.id} onPress={() => setPayWith(a.id)} />
            ))}
          </ChipRow>
          <Row style={{ backgroundColor: colors.bg, borderRadius: 12, padding: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>🔒 Keep money aside for this</Text>
              <Text style={styles.hint}>
                {frequency === 'monthly' ? 'Kept aside from your money until it’s paid.' : 'A little is put aside every month, so the full amount is ready on the due date (Premium).'}
              </Text>
            </View>
            <Switch value={holdOn} onValueChange={setHoldOn} accessibilityLabel={`Keep money aside for this ${noun}`} />
          </Row>
          </>
          ) : null}
          <Text style={styles.label}>Remind me</Text>
          <ChipRow>
            {REMIND.map((d) => (
              <Chip key={d} label={d === 0 ? 'On the day' : `${d} day${d === 1 ? '' : 's'} before`} selected={remind === d} onPress={() => setRemind(d)} />
            ))}
          </ChipRow>
          {remind > 1 ? (
            <>
              <Text style={styles.label}>Then remind me again</Text>
              <ChipRow>
                {REPEAT.filter((n) => n < remind).map((n) => (
                  <Chip key={n} label={n === 0 ? 'Just once' : n === 1 ? 'Every day' : `Every ${n} days`} selected={remindEvery === n} onPress={() => setRemindEvery(n)} />
                ))}
              </ChipRow>
              {remindEvery > 0 && remindEvery < remind && dueDate ? (
                <Text style={styles.hint}>
                  Reminders on {reminderDates(parseDate(dueDate), remind, remindEvery).map(formatShortDate).join(', ')} and on the due day. They stop as soon as you mark it paid.
                </Text>
              ) : null}
            </>
          ) : null}
          <Button title={`${editing ? 'Save' : 'Add'} ${noun}`} icon="checkmark" onPress={save} />
          {editing ? (
            <>
              {hasMoney ? <Button title="Pay & record now" variant="secondary" icon="wallet-outline" onPress={() => router.push(`/add?type=expense&billId=${editing}`)} /> : null}
              {isReminder && editingDue ? (
                <Button
                  title={hasMoney ? 'Mark done (no payment)' : 'Mark done'}
                  variant="secondary"
                  icon="checkmark-circle-outline"
                  onPress={() => {
                    const b = data.bills.find((x) => x.id === editing);
                    if (b) markDone(b, editingDue);
                    reset();
                  }}
                />
              ) : null}
              <Button
                title={`Delete ${noun}`}
                variant="danger"
                icon="trash-outline"
                onPress={() =>
                  ask(`Delete this ${noun}?`, undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => { deleteBill(editing); reset(); } },
                  ])
                }
              />
            </>
          ) : null}
          <Button title="Cancel" variant="secondary" onPress={reset} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <CurrencySwitch />
      {bills.length ? (
        <Card gradient>
          <Row>
            <Stat light label="Bills" value={`${bills.length - reminders.length}`} />
            <Stat light label="Reminders" value={`${reminders.length}`} />
            <Stat light label="To pay in 30 days" value={money(soon.reduce((s, { b }) => s + b.amount, 0))} color={colors.danger} />
          </Row>
          {bills[0].due ? (
            <Text style={{ color: '#ffffffb3', fontSize: 12 }}>
              Next: {bills[0].b.name} on {formatShortDate(bills[0].due)}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {groups.map((g) => {
        const list = bills.filter(({ b }) => !b.reminder && g.types.includes(b.type));
        if (!list.length) return null;
        return (
          <View key={g.title} style={{ gap: 8 }}>
            <SectionTitle title={g.title} />
            <Card>
              {list.map(({ b, due }) => {
                const days = due ? diffDays(due, on) : null;
                const t = billTypeInfo(b.type);
                return (
                  <ListItem
                    key={b.id}
                    icon={t.icon}
                    iconColor={days === null ? colors.success : days < 0 ? colors.danger : days <= b.remindDaysBefore ? colors.warning : colors.primary}
                    title={b.name}
                    subtitle={
                      due
                        ? `${days! < 0 ? `Overdue since ${formatShortDate(due)}` : `Next due ${formatShortDate(due)}`} · ${FREQUENCY_LABEL[b.frequency]} · remind ${b.remindDaysBefore}d before${b.reference ? ` · ${b.reference}` : ''}`
                        : `Paid on ${formatShortDate(parseDate(b.lastPaid!))}`
                    }
                    right={money(b.amount)}
                    onPress={() => edit(b)}
                  />
                );
              })}
            </Card>
          </View>
        );
      })}
      {reminders.length ? (
        <View style={{ gap: 8 }}>
          <SectionTitle title="Reminders" />
          <Card>
            {reminders.map(({ b, due }) => {
              const days = due ? diffDays(due, on) : null;
              return (
                <Row key={b.id} style={{ gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ListItem
                      icon="notifications-outline"
                      iconColor={days === null ? colors.success : days < 0 ? colors.danger : days <= b.remindDaysBefore ? colors.warning : '#D98E04'}
                      title={b.name}
                      subtitle={
                        due
                          ? `${days! < 0 ? `Overdue since ${formatShortDate(due)}` : `Due ${formatShortDate(due)}`} · ${FREQUENCY_LABEL[b.frequency]} · remind ${b.remindDaysBefore}d before`
                          : `Done on ${formatShortDate(parseDate(b.lastPaid!))}`
                      }
                      right={b.amount ? money(b.amount) : undefined}
                      onPress={() => edit(b)}
                    />
                  </View>
                  {due && !b.amount ? (
                    <Pressable onPress={() => markDone(b, due)} accessibilityRole="button" accessibilityLabel={`Mark ${b.name} done`} style={{ backgroundColor: '#7EE3B526', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
                      <Text style={{ color: colors.success, fontWeight: '800', fontSize: 12 }}>✓ Done</Text>
                    </Pressable>
                  ) : null}
                </Row>
              );
            })}
          </Card>
        </View>
      ) : null}
      {bills.length === 0 ? <Card><Text style={styles.itemSub}>Add mobile, internet, electricity, taxes, fines and other bills. FamilyFin reminds you before each due date.</Text></Card> : null}

      <Button title="Add a bill or reminder" icon="add" onPress={startAdd} />
      {data.settings.premium ? null : <FreeSlotsUsed used={activeBills(data.bills)} max={FREE_BILLS} label="bills & reminders" />}

      <SectionTitle title="Repeating charges we spotted" />
      <Card style={{ gap: 8 }}>
        <Text style={styles.itemSub}>
          FamilyFin looks for the same amount paid at the same place every month (streaming, gym, apps, school transport). Add them as reminders so nothing surprises you, and cancel the ones you no longer use.
        </Text>
        {untracked.length ? (
          <View style={{ backgroundColor: colors.warningSoft, borderRadius: 12, padding: 10 }}>
            <Text style={{ color: colors.text, fontWeight: '800' }}>
              {money(untracked.reduce((s2, x) => s2 + x.amount, 0))} a month · {money(untracked.reduce((s2, x) => s2 + x.amount, 0) * 12)} a year
            </Text>
            <Text style={styles.hint}>in {untracked.length} repeating charge{untracked.length === 1 ? '' : 's'} not yet in your reminders.</Text>
          </View>
        ) : null}
        {untracked.length === 0 ? (
          <Text style={styles.hint}>{subs.length ? 'All repeating charges are already in your reminders.' : 'Nothing yet. Charges seen in 3 or more months show up here.'}</Text>
        ) : (
          untracked.map((x) => (
            <View key={x.merchant} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 6 }}>
              <ListItem icon="repeat" iconColor={colors.info} title={x.merchant} subtitle={`Paid ${x.months} months in a row · last ${formatShortDate(parseDate(x.lastDate))} · ${money(x.amount * 12)} a year`} right={money(x.amount)} rightSub="a month" />
              <Button title="Add as a monthly reminder" variant="secondary" icon="notifications-outline" onPress={() => trackSub(x)} />
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}
