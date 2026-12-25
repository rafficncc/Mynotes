import { CurrencySwitch } from '../components/CurrencyBits';
import { parseNum } from '../logic/money';
import { ask } from '../components/Dialog';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Switch } from '../components/Switch';
import { DateField } from '../components/DateField';
import { Button, Card, Chip, ChipRow, Empty, Field, ProgressBar, Row, Screen, SectionTitle, styles, HeaderAdd } from '../components/ui';
import { formatDate, toISODate } from '../logic/dates';
import { EMI_KIND_LABEL, emiAmount, emiStatus, EVERY_LABEL, everyText, loanOutstanding, onCardBill } from '../logic/emi';
import { canPayFrom } from '../logic/balances';
import { defaultPayAccount } from '../logic/payments';
import { accountLimitReached } from '../logic/region';
import { colors } from '../theme';
import type { EmiKind, EmiPlan } from '../logic/types';
import { useAppData, useCurrencies, useMoney } from '../store/hooks';
import { storeCur } from '../logic/currencyView';
import { useStore } from '../store/useStore';

const KINDS: EmiKind[] = ['card_emi', 'loan_emi', 'other'];

export default function Emis() {
  const data = useAppData();
  const { saveEmi, deleteEmi, addAccount, addTransaction } = useStore();
  const { money } = useMoney();
  // New EMIs and loans belong to the currency being viewed (switch at the top of Home to add ₹ ones)
  const cx = useCurrencies();
  const viewCur = storeCur(cx.view, cx.settings);
  const on = new Date();

  const [editing, setEditing] = useState<string | null>(null);
  // Opened with ?add=1 (the + button on Actions): start with the new EMI form
  // ?card=<id> (Cards tab): a card EMI on that card
  const params = useLocalSearchParams<{ add?: string; edit?: string; card?: string }>();
  const [adding, setAdding] = useState(params.add === '1' || !!params.card);
  const formOpen = adding || !!editing;
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ headerRight: formOpen ? undefined : () => <HeaderAdd label="Add an EMI" onPress={() => setAdding(true)} /> }), [navigation, formOpen]);
  const close = () => reset();
  const [kind, setKind] = useState<EmiKind>('card_emi');
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState(params.card ?? '');
  const [principal, setPrincipal] = useState('');
  const [months, setMonths] = useState('12');
  // Other instalments: months between payments (1 = monthly)
  const [every, setEvery] = useState(1);
  const spaced = kind === 'other' && every > 1;
  const [rate, setRate] = useState('');
  const [interestMode, setInterestMode] = useState<'none' | 'rate' | 'total'>('none');
  const [interestTotal, setInterestTotal] = useState('');
  const [fee, setFee] = useState('');
  const [monthly, setMonthly] = useState('');
  const [startDate, setStartDate] = useState(toISODate(on));
  const [remind, setRemind] = useState(3);
  const [createLoan, setCreateLoan] = useState(true);
  const [autoOn, setAutoOn] = useState(false);
  const [payFrom, setPayFrom] = useState(() => defaultPayAccount(data.accounts) ?? '');
  const payable = data.accounts.filter((a) => !a.archived && a.type !== 'credit_card' && canPayFrom(a));

  const accounts = data.accounts.filter((a) => !a.archived && (kind === 'card_emi' ? a.type === 'credit_card' : kind === 'loan_emi' ? a.type === 'loan' || a.type === 'bank' : a.type !== 'credit_card'));
  const p = parseNum(principal) || 0;
  const n = Math.trunc(parseNum(months)) || 0;
  const rateNum = interestMode === 'rate' ? parseNum(rate) || 0 : 0;
  const totalNum = interestMode === 'total' ? parseNum(interestTotal) || 0 : 0;
  const computed = p > 0 && n > 0 ? (totalNum ? Math.round(((p + totalNum) / n) * 100) / 100 : emiAmount(p, rateNum, n)) : 0;
  const feeNum = editing ? 0 : parseNum(fee) || 0;
  const mShown = parseNum(monthly) || (spaced ? 0 : computed);

  const edit = (e: EmiPlan) => {
    setEditing(e.id);
    setKind(e.kind);
    setName(e.name);
    setAccountId(e.accountId ?? '');
    setPrincipal(String(e.principal));
    setMonths(String(e.totalMonths));
    setEvery(e.every ?? 1);
    setRate(e.interestRate ? String(e.interestRate) : '');
    const extra = Math.round((e.monthlyAmount * e.totalMonths - e.principal) * 100) / 100;
    setInterestMode(e.interestRate ? 'rate' : extra > 0 ? 'total' : 'none');
    setInterestTotal(extra > 0 ? String(extra) : '');
    setMonthly(String(e.monthlyAmount));
    setStartDate(e.startDate);
    setRemind(e.remindDaysBefore);
    setAutoOn(!!e.autoDebitFrom);
    setPayFrom(e.payFromId ?? defaultPayAccount(data.accounts) ?? '');
  };
  // Opened with ?edit=<id> (from a card's EMI details): start editing that EMI, once
  const [editParamUsed, setEditParamUsed] = useState(false);
  const toEdit = !editParamUsed && params.edit ? data.emis.find((x) => x.id === params.edit) : undefined;
  if (toEdit) {
    setEditParamUsed(true);
    edit(toEdit);
  }
  const reset = () => {
    setEditing(null);
    setAdding(false);
    setName('');
    setPrincipal('');
    setMonthly('');
    setRate('');
    setInterestMode('none');
    setInterestTotal('');
    setFee('');
    setCreateLoan(true);
    setEvery(1);
  };

  // A new loan EMI with no loan account picked can create the loan account too (net worth, interest split).
  const pickedLoan = data.accounts.find((a) => a.id === accountId)?.type === 'loan';
  const offerLoan = !editing && kind === 'loan_emi' && !pickedLoan;
  const loanBlocked = offerLoan && accountLimitReached(data.accounts, 'loan', data.settings.premium);
  const newLoanOwed = (() => {
    const m = parseNum(monthly) || computed;
    if (!m || !n) return 0;
    const left = emiStatus({ id: '', name: '', kind: 'loan_emi', principal: 0, monthlyAmount: m, totalMonths: n, startDate, remindDaysBefore: 0 }, on).remaining;
    return loanOutstanding(m, rateNum, left);
  })();

  const save = () => {
    const m = parseNum(monthly) || (spaced ? 0 : computed);
    if (!name.trim()) return ask('Name the EMI', 'e.g. “iPhone on card”, “Home loan”');
    if (!n || !m) return ask(spaced ? 'Enter the amount per payment and the number of payments' : 'Enter the number of months and the loan amount or EMI amount');
    const existing = data.emis.find((e) => e.id === editing);
    const loanId =
      offerLoan && createLoan && !loanBlocked && newLoanOwed > 0
        ? addAccount({ name: name.trim(), type: 'loan', currency: viewCur, openingBalance: -newLoanOwed, interestRate: rateNum || undefined })
        : undefined;
    saveEmi({
      id: editing ?? undefined,
      name: name.trim(),
      currency: existing ? existing.currency : viewCur,
      kind,
      accountId: loanId ?? (accountId || undefined),
      transactionId: existing?.transactionId,
      principal: p || m * n,
      monthlyAmount: m,
      totalMonths: n,
      every: spaced ? every : undefined,
      startDate,
      interestRate: rateNum || undefined,
      remindDaysBefore: remind,
      lastPaid: existing?.lastPaid,
      // A running card EMI goes on the card bill from today (earlier instalments were already billed).
      autoDebitFrom: kind !== 'card_emi' && autoOn ? existing?.autoDebitFrom ?? toISODate(on) : undefined,
      payFromId: kind !== 'card_emi' && payFrom ? payFrom : undefined,
      billedFrom: kind === 'card_emi' && !existing?.transactionId ? existing?.billedFrom ?? toISODate(on) : undefined,
    });
    // One-time processing fee: on the card for a card EMI, otherwise from the paying account
    const feeFrom = kind === 'card_emi' ? accountId : payFrom || accountId;
    if (feeNum > 0 && feeFrom) addTransaction({ type: 'expense', amount: feeNum, date: startDate, accountId: feeFrom, categoryId: 'emi', merchant: `${name.trim()} processing fee` });
    reset();
  };

  const active = data.emis.filter((e) => !emiStatus(e, on).finished);
  const finished = data.emis.filter((e) => emiStatus(e, on).finished);
  const monthlyTotal = active.reduce((s, e) => s + e.monthlyAmount / (e.every ?? 1), 0);
  const remainingTotal = active.reduce((s, e) => s + emiStatus(e, on).remainingAmount, 0);

  if (formOpen) {
    return (
      <Screen>
        <SectionTitle title={editing ? 'Edit EMI' : 'Add a running EMI'} />
        <Card>
          <ChipRow>
            {KINDS.map((k) => (
              <Chip key={k} label={EMI_KIND_LABEL[k]} selected={kind === k} onPress={() => { setKind(k); setAccountId(''); if (k !== 'other') setEvery(1); if (!editing) setAutoOn(k === 'loan_emi'); }} />
            ))}
          </ChipRow>
          <Field label="Name" value={name} onChangeText={setName} placeholder={kind === 'card_emi' ? 'e.g. Phone on Rewards Card' : kind === 'other' ? 'e.g. Flat instalment' : 'e.g. Home loan'} />
          {kind === 'other' ? (
            <>
              <Text style={styles.label}>How often</Text>
              <ChipRow>
                {[1, 2, 3, 6, 12].map((m) => (
                  <Chip key={m} label={EVERY_LABEL[m]} selected={every === m} onPress={() => setEvery(m)} />
                ))}
              </ChipRow>
            </>
          ) : null}
          {accounts.length ? (
            <>
              <Text style={styles.label}>{kind === 'card_emi' ? 'Credit card' : 'Loan / paid from'}</Text>
              <ChipRow>
                {accounts.map((a) => (
                  <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
                ))}
              </ChipRow>
              {kind === 'card_emi' && !data.emis.find((x) => x.id === editing)?.transactionId ? (
                <Text style={styles.hint}>Instalments go on this card’s bill from now on and count as spending each month. Pay them with the card bill.</Text>
              ) : null}
              {kind === 'loan_emi' ? <Text style={styles.hint}>Pick the loan account so each EMI reduces the loan balance (the interest part is recorded as an expense).</Text> : null}
            </>
          ) : null}
          {offerLoan ? (
            <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 6 }}>
              <Row style={{ alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>Also create a loan account</Text>
                  <Text style={styles.hint}>
                    {loanBlocked ? 'The free plan’s loan accounts are all used. Upgrade to Premium to add more.' : `No loan account picked. Adds ${name.trim() ? `“${name.trim()}”` : 'the loan'} to Accounts so net worth and the loan balance are right.`}
                  </Text>
                </View>
                {loanBlocked ? null : <Switch value={createLoan} onValueChange={setCreateLoan} accessibilityLabel="Also create a loan account" />}
              </Row>
              {createLoan && !loanBlocked && newLoanOwed > 0 ? <Text style={[styles.hint, { color: colors.success, fontWeight: '700' }]}>Still owed now: {money(newLoanOwed)} (loan amount only, without future interest)</Text> : null}
            </View>
          ) : null}
          {spaced ? (
            <>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}><Field label="Amount per payment" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" placeholder="5000" /></View>
                <View style={{ flex: 1 }}><Field label="Number of payments" value={months} onChangeText={setMonths} keyboardType="number-pad" placeholder="8" /></View>
              </Row>
              {mShown > 0 && n > 0 ? (
                <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 2 }}>
                  <Text style={styles.itemTitle}>{n} payment{n === 1 ? '' : 's'} of {money(mShown)}, {everyText(every)}</Text>
                  <Text style={styles.hint}>
                    Total {money(mShown * n)} · last payment {formatDate(toISODate(emiStatus({ id: '', name: '', kind: 'other', principal: 0, monthlyAmount: mShown, totalMonths: n, every, startDate, remindDaysBefore: 0 }, on).endDate))}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}><Field label="Loan / purchase amount" value={principal} onChangeText={setPrincipal} keyboardType="decimal-pad" placeholder="60000" /></View>
              <View style={{ flex: 1 }}><Field label="Months" value={months} onChangeText={setMonths} keyboardType="number-pad" placeholder="12" /></View>
            </Row>
            <Text style={styles.label}>Interest</Text>
            <ChipRow>
              <Chip label="No-cost" selected={interestMode === 'none'} onPress={() => setInterestMode('none')} />
              <Chip label="% per year" selected={interestMode === 'rate'} onPress={() => setInterestMode('rate')} />
              <Chip label="Total amount" selected={interestMode === 'total'} onPress={() => setInterestMode('total')} />
            </ChipRow>
            {interestMode === 'rate' ? <Field label="Interest % / year" value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="e.g. 12" /> : null}
            {interestMode === 'total' ? <Field label="Total interest" value={interestTotal} onChangeText={setInterestTotal} keyboardType="decimal-pad" placeholder="e.g. 45" hint="Interest over the whole EMI, as on the bank's EMI letter" /> : null}
            {editing ? null : (
              <Field label="Processing fee (one-time, optional)" value={fee} onChangeText={setFee} keyboardType="decimal-pad" placeholder="Include VAT if charged" hint={kind === 'card_emi' ? 'Added to the card on the first instalment date. Leave blank if already recorded.' : 'Recorded as an expense on the first instalment date. Leave blank if already recorded.'} />
            )}
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}><Field label="EMI amount" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" placeholder={computed ? String(computed) : 'auto'} hint={computed ? `Calculated: ${money(computed)}` : 'Leave blank to calculate'} /></View>
              <View style={{ flex: 1 }} />
            </Row>
            {p > 0 && n > 0 && mShown > 0 ? (
              <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 2 }}>
                <Text style={styles.itemTitle}>Total cost of this EMI</Text>
                <Row style={{ justifyContent: 'space-between' }}><Text style={styles.hint}>Purchase / loan</Text><Text style={{ color: colors.text }}>{money(p)}</Text></Row>
                <Row style={{ justifyContent: 'space-between' }}><Text style={styles.hint}>Interest</Text><Text style={{ color: colors.text }}>{money(Math.max(0, mShown * n - p))}</Text></Row>
                {feeNum > 0 ? <Row style={{ justifyContent: 'space-between' }}><Text style={styles.hint}>Processing fee</Text><Text style={{ color: colors.text }}>{money(feeNum)}</Text></Row> : null}
                <Row style={{ justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 4, marginTop: 2 }}>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>You pay in total</Text>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{money(Math.max(p, mShown * n) + feeNum)}</Text>
                </Row>
              </View>
            ) : null}
            </>
          )}
          <DateField label={spaced ? 'First payment date' : 'First instalment date'} value={startDate} onChange={setStartDate} quick={false} hint="For an EMI that's already running, pick the date of the first instalment – paid ones are counted automatically." />
          {kind !== 'card_emi' ? (
            <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 6 }}>
              <Row style={{ alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>Auto-debit (ECS / NACH)</Text>
                  <Text style={styles.hint}>{autoOn ? 'The bank debits it. Actions reminds you to keep the money ready; tap Mark paid once it’s debited.' : 'Off: you pay it yourself (you can pay early).'}</Text>
                </View>
                <Switch value={autoOn} onValueChange={setAutoOn} accessibilityLabel="Auto-debit" />
              </Row>
              {payable.length ? (
                <>
                  <Text style={styles.label}>{autoOn ? 'Debited from' : 'Usually paid from'}</Text>
                  <ChipRow>
                    {payable.map((a) => (
                      <Chip key={a.id} label={a.name} selected={payFrom === a.id} onPress={() => setPayFrom(a.id)} />
                    ))}
                  </ChipRow>
                </>
              ) : null}
            </View>
          ) : null}
          <Text style={styles.label}>Remind me</Text>
          <ChipRow>
            {[0, 1, 2, 3, 5, 7].map((d) => (
              <Chip key={d} label={d === 0 ? 'On the day' : `${d} days before`} selected={remind === d} onPress={() => setRemind(d)} />
            ))}
          </ChipRow>
          <Button title={editing ? 'Save EMI' : 'Add EMI'} icon="checkmark" onPress={save} />
          {editing ? (
            <Button
              title="Delete EMI"
              variant="danger"
              icon="trash-outline"
              onPress={() =>
                ask('Delete this EMI?', 'A converted card purchase goes back to being billed in full.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => { deleteEmi(editing); reset(); } },
                ])
              }
            />
          ) : null}
          <Button title="Cancel" variant="secondary" onPress={close} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <CurrencySwitch />
      <Card gradient>
        <Text style={{ color: '#ffffffcc' }}>EMIs every month</Text>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>{money(monthlyTotal)}</Text>
        <Text style={{ color: '#ffffffdd' }}>{money(remainingTotal)} still to pay across {active.length} EMI{active.length === 1 ? '' : 's'}</Text>
      </Card>

      {data.emis.length === 0 ? <Empty icon="calendar-number-outline" title="No EMIs yet" text="Add running loan or card EMIs here. To convert a new card purchase, switch on “Converted to EMI” when you add the expense." /> : null}

      {active.map((e) => {
        const st = emiStatus(e, on);
        const acc = data.accounts.find((a) => a.id === e.accountId)?.name;
        return (
          <Card key={e.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>{e.name}</Text>
                <Text style={styles.itemSub}>{e.every && e.every > 1 ? `${EVERY_LABEL[e.every] ?? everyText(e.every)} · ` : ''}{EMI_KIND_LABEL[e.kind]}{acc ? ` · ${acc}` : ''}{e.transactionId ? ' · converted purchase' : ''}{onCardBill(e) ? ' · paid with the card bill' : ''}</Text>
              </View>
              <Text style={styles.statValue}>{money(e.monthlyAmount)}</Text>
            </Row>
            <ProgressBar value={st.done / e.totalMonths} plain />
            <Text style={styles.itemSub}>
              {st.done} of {e.totalMonths} paid · {money(st.remainingAmount)} left · ends {formatDate(toISODate(st.endDate))}
              {st.next ? ` · next ${formatDate(toISODate(st.next))}` : ''}
              {e.every && e.every > 1 ? '' : st.totalInterest > 0 ? ` · total interest ${money(st.totalInterest)}` : ' · no-cost'}
            </Text>
            <ChipRow>
              <Chip label="Edit" icon="create-outline" onPress={() => edit(e)} />
              {onCardBill(e) ? (
                <Chip label="Details" icon="card-outline" onPress={() => router.push(`/emi?id=${e.id}`)} />
              ) : (
                <Chip label="Pay instalment" icon="wallet-outline" onPress={() => router.push(`/add?emiId=${e.id}`)} />
              )}
            </ChipRow>
          </Card>
        );
      })}

      {finished.length > 0 ? (
        <Card>
          <Text style={styles.label}>Completed</Text>
          {finished.map((e) => (
            <Text key={e.id} style={styles.itemSub} onPress={() => edit(e)}>✓ {e.name} – {money(e.principal)}</Text>
          ))}
        </Card>
      ) : null}

      <Button title="Add an EMI" icon="add" onPress={() => setAdding(true)} />
    </Screen>
  );
}
