import { router, useFocusEffect, type Href } from 'expo-router';
import { CurrencySwitch } from '../../components/CurrencyBits';
import { t } from '../../i18n';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '../../components/Tap';
import { GradientBg } from '../../components/GradientBg';
import { TipCard } from '../../components/TipCard';
import { Chip, ChipRow, Empty, Fab, Icon, Row, Screen, SectionTitle } from '../../components/ui';
import { generateActions, type ActionItem, type ActionStatus } from '../../logic/actions';
import { diffDays, formatShortDate, toISODate } from '../../logic/dates';
import { toast } from '../../components/Toast';
import { ask, choose } from '../../components/Dialog';
import { canPayFrom } from '../../logic/balances';
import { alreadyPaid, billPayment, emiInterest, emiPayment, premiumPayment, recordEmiPayment } from '../../logic/payments';
import { notifyBalance, useAllData, useAppData, useBalances, useCurrencies, useCycle, useMoney } from '../../store/hooks';
import { placeLabel, viewFor } from '../../logic/currencyView';
import { useStore } from '../../store/useStore';
import { colors, isDark } from '../../theme';
import { CountUp, Pulse3, Pop, smoothLayout } from '../../components/Motion';
import { PlanConfirm } from '../../components/PlanConfirm';
import { planHandled, planUndo } from '../../logic/plans';
import { lastPaidBefore, paidKey, paidTxns } from '../../logic/undo';

const SECTIONS: { key: ActionStatus; title: string; color: string; bg: string }[] = [
  { key: 'overdue', title: t('Overdue'), color: colors.danger, bg: colors.dangerSoft },
  { key: 'due', title: t('Due soon (next 7 days)'), color: colors.warning, bg: colors.warningSoft },
  { key: 'upcoming', title: t('Later'), color: colors.info, bg: colors.infoSoft },
  { key: 'done', title: t('Done this cycle'), color: colors.success, bg: colors.successSoft },
];

const GRAD: Record<ActionStatus, string[]> = {
  overdue: ['#C8324A', '#FF9E8A'],
  due: ['#D9861A', '#FFD978'],
  upcoming: ['#2F5FC4', '#9CC3FF'],
  done: ['#0B6E4F', '#7EE3B5'],
};
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

type Filter = 'all' | ActionItem['kind'];
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: t('All') },
  { key: 'card', label: t('Cards') },
  { key: 'bill', label: t('Bills') },
  { key: 'emi', label: t('EMIs') },
  { key: 'plan', label: t('Savings & SIPs') },
  { key: 'document', label: t('Documents') },
  { key: 'warranty', label: t('Warranties') },
];

export default function Actions() {
  const data = useAppData();
  const cycle = useCycle();
  const { money } = useMoney();
  const balances = useBalances();
  const saveBill = useStore((s) => s.saveBill);
  const saveEmi = useStore((s) => s.saveEmi);
  const saveItem = useStore((s) => s.saveItem);
  const addTransaction = useStore((s) => s.addTransaction);
  const updateSettings = useStore((s) => s.updateSettings);
  const updateAccount = useStore((s) => s.updateAccount);
  const updateGoal = useStore((s) => s.updateGoal);
  const deleteTransaction = useStore((s) => s.deleteTransaction);
  const [confirming, setConfirming] = useState<ActionItem | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const [status, setStatus] = useState<ActionStatus | null>(null);
  const on = new Date();
  const actions = useMemo(() => generateActions(data, on), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = actions.filter((a) => (filter === 'all' || a.kind === filter) && (status ? a.status === status : a.status !== 'done'));
  const toPay = actions.filter((a) => a.status !== 'done' && a.amount).reduce((s, a) => s + (a.amount ?? 0), 0);
  const sel = SECTIONS.find((x) => x.key === status);
  const counts = (k: ActionStatus) => actions.filter((a) => a.status === k).length;
  // Two currencies: what is still to do in each, so the one not shown isn't missed
  const all = useAllData();
  const cx = useCurrencies();
  const other = cx.two ? (cx.view === cx.main ? cx.home! : cx.main) : undefined;
  const todoHere = actions.filter((a) => a.status !== 'done');
  const otherAll = useMemo(() => (other ? generateActions(viewFor(all, other), new Date()).filter((a) => a.status !== 'done') : []), [all, other]);
  // Documents and warranties show in both currencies: count only what belongs to each one
  const both = new Set(otherAll.filter((a) => todoHere.some((h) => h.id === a.id)).map((a) => a.id));
  const otherTodo = otherAll.filter((a) => !both.has(a.id)).sort((a, b) => +a.date - +b.date);
  const todoBy = other ? { [cx.view]: todoHere.filter((a) => !both.has(a.id)).length, [other]: otherTodo.length } : undefined;
  const [blink, setBlink] = useState(0);
  useFocusEffect(useCallback(() => setBlink((n) => n + 1), []));

  // ✏️ opens the item's own edit form
  const editRoute = (a: ActionItem): string | undefined => {
    if (a.kind === 'bill') return a.billId?.startsWith('policy:') ? '/policies' : `/bills?edit=${a.billId}`;
    if (a.kind === 'emi') return `/emis?edit=${a.emiId}`;
    const ref = (a.plan ?? a.children?.[0]?.plan)?.ref;
    if (!ref) return undefined;
    return ref.kind === 'goal' ? `/goals?edit=${ref.goalId}` : ref.kind === 'sip' ? `/account-form?id=${ref.fundId}` : '/emergency';
  };
  const editBtn = (a: ActionItem) => {
    const r = editRoute(a);
    return r ? (
      <Pressable onPress={() => router.push(r as Href)} accessibilityRole="button" accessibilityLabel={`Edit ${a.title}`} style={{ width: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7 }}>
        <Icon name="create-outline" size={16} color={colors.primary} />
      </Pressable>
    ) : null;
  };
  const pay = (a: ActionItem) => {
    if (a.route) return router.push(a.route as Href);
    if (a.kind === 'card') return router.push(`/add?type=transfer&to=${a.accountId}&amount=${Math.round(a.amount ?? 0)}`);
    if (a.kind === 'bill') return router.push(`/add?type=expense&billId=${a.billId}`);
    if (a.kind === 'emi') return router.push(`/add?emiId=${a.emiId}`);
    if (a.kind === 'document') return router.push(`/documents?edit=${a.documentId}`);
    if (a.kind === 'warranty') return router.push(`/add?id=${a.transactionId}`);
  };
  // Asks which account paid, then records the payment there (so balances follow), unless it was already logged.
  // "Paid ✓" pops on the card for a moment, then the item moves to Done.
  const [paying, setPaying] = useState<string | null>(null);
  const celebrate = (id: string, then: () => void) => {
    setPaying(id);
    setTimeout(() => {
      smoothLayout();
      then();
      setPaying(null);
    }, 850);
  };
  // Monthly plans (emergency top-up, SIP): this month (and any missed before it) counts as handled.
  const handlePlan = (a: ActionItem, skip = false, amount = 0) => {
    const r = planHandled(data, a.plan!.ref, toISODate(a.date), skip, amount);
    if (r.goal) updateGoal(r.goal.id, r.goal.patch);
    if (r.settings) updateSettings(r.settings);
    if (r.account) updateAccount(r.account.id, r.account.patch);
  };
  const recordPlan = (a: ActionItem, amount: number, fromId: string, date: string) => {
    setConfirming(null);
    celebrate(a.id, () => {
      const to = a.plan!.toId;
      const ref = a.plan!.ref;
      const goalId = ref.kind === 'goal' && to ? ref.goalId : undefined;
      if (to) addTransaction({ type: 'transfer', amount, date, accountId: fromId, toAccountId: to, note: a.plan!.note, planKey: `${a.plan!.id}@${toISODate(a.date)}`, goalId });
      // A linked transfer grows the goal itself, so it isn't added twice
      handlePlan(a, false, goalId ? 0 : amount);
      if (to) notifyBalance(to, `${a.title} recorded`);
      else toast(a.plan!.ref.kind === 'emergency' ? `${money(amount)} kept aside for emergencies` : `${money(amount)} added to the goal`);
    });
  };
  // Undo anything marked done (or skipped): what it recorded goes to the Recycle bin and it shows as due again.
  const undoDone = (a: ActionItem) => {
    const recorded = paidTxns(data, a);
    const total = recorded.reduce((s, x) => s + x.amount, 0);
    const main = recorded.find((x) => !x.interestOf);
    const from = main && data.accounts.find((x) => x.id === main.accountId)?.name;
    const skipped = a.handled === 'skipped';
    const name = a.title.replace(/^SIP · /, '');
    const goalOnly = a.plan?.ref.kind === 'goal' && !a.plan.toId;
    const body = skipped
      ? 'It shows as due again.'
      : recorded.length
        ? `The ${money(total)} payment${from ? ` from ${from}` : ''} goes to the Recycle bin (you can restore it for 30 days). ${name} shows as due again.`
        : goalOnly
          ? `${money(a.amount ?? 0)} comes off the goal’s saved amount and it shows as due again.`
          : a.plan?.ref.kind === 'emergency' && !a.plan.toId
            ? `${money(a.amount ?? 0)} is no longer kept aside and it shows as due again.`
          : a.plan
            ? 'It shows as due again. Nothing was recorded for it.'
            : `${name} shows as due again. This was marked before payments were linked, so if you recorded a ${money(a.amount ?? 0)} payment on ${formatShortDate(a.date)}, delete it in Transactions.`;
    ask(`Undo ${name} ${skipped ? 'skipped' : a.kind === 'plan' ? 'done' : 'paid'} on ${formatShortDate(a.date)}?`, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Undo',
        style: 'destructive',
        onPress: () => {
          smoothLayout();
          if (a.plan) {
            // A linked transfer takes its amount off the goal when it's deleted below
            const r = planUndo(data, a.plan.ref, toISODate(a.date), skipped || main?.goalId ? 0 : main?.amount ?? a.amount ?? 0);
            if (r.goal) updateGoal(r.goal.id, r.goal.patch);
            if (r.settings) updateSettings(r.settings);
            // Before the transfer goes, so taking it back doesn't read as using the emergency fund
            if (r.account) updateAccount(r.account.id, r.account.patch);
            recorded.forEach((x) => deleteTransaction(x.id));
            return;
          }
          recorded.forEach((x) => deleteTransaction(x.id));
          const lastPaid = lastPaidBefore(a, recorded);
          const policy = a.billId?.startsWith('policy:') ? data.policies.find((x) => x.id === a.billId!.slice(7)) : undefined;
          const bill = data.bills.find((x) => x.id === a.billId);
          const emi = data.emis.find((x) => x.id === a.emiId);
          if (policy) saveItem('policies', { ...policy, lastPaid });
          else if (bill) saveBill({ ...bill, lastPaid });
          else if (emi) saveEmi({ ...emi, lastPaid });
        },
      },
    ]);
  };
  const skipPlan = (a: ActionItem) =>
    ask(`Skip ${a.title} for ${formatShortDate(a.date)}?`, 'Nothing is recorded. Next month’s reminder comes as usual.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Skip', onPress: () => { smoothLayout(); handlePlan(a, true); toast(`${a.title} skipped this month`); } },
    ]);
  const markDone = (a: ActionItem) => {
    const today = toISODate(new Date());
    let txn: Parameters<typeof addTransaction>[0] | null = null;
    let interest = 0;
    let name = '';
    let prevPaid: string | undefined;
    let markPaid = () => {};
    if (a.kind === 'bill' && a.billId?.startsWith('policy:')) {
      const p = data.policies.find((x) => x.id === a.billId!.slice(7));
      if (!p) return;
      markPaid = () => saveItem('policies', { ...p, lastPaid: today });
      name = `${p.name} premium`;
      txn = premiumPayment(p, data.accounts, today);
      prevPaid = p.lastPaid;
    } else if (a.kind === 'bill' && a.billId) {
      const b = data.bills.find((x) => x.id === a.billId);
      if (!b) return;
      markPaid = () => saveBill({ ...b, lastPaid: today });
      name = b.name;
      // A reminder without money: nothing to record
      if (!b.amount) return celebrate(a.id, () => { markPaid(); toast(`${name} done`); });
      txn = billPayment(b, data.accounts, today);
      prevPaid = b.lastPaid;
    } else if (a.kind === 'emi' && a.emiId) {
      const e = data.emis.find((x) => x.id === a.emiId);
      if (!e) return;
      markPaid = () => saveEmi({ ...e, lastPaid: today });
      name = `${e.name} EMI`;
      txn = emiPayment(e, data.accounts, today);
      prevPaid = e.lastPaid;
      // Loan EMI: only the principal reduces the loan; the interest part is an expense.
      if (txn?.type === 'transfer') interest = emiInterest(e, data.accounts, balances, txn.amount);
    }
    if (alreadyPaid(name, data.transactions, new Date())) {
      return celebrate(a.id, () => {
        markPaid();
        toast(`${name} marked paid (payment was already recorded)`);
      });
    }
    if (!txn) return ask('Add an account first', 'Add the bank, cash or card account you pay bills from.');
    // A card EMI is charged to its card, so there is nothing to choose.
    const charged = txn.type === 'expense' && data.accounts.find((x) => x.id === txn!.accountId)?.type === 'credit_card' && a.kind === 'emi';
    const record = (accountId: string) =>
      celebrate(a.id, () => {
        markPaid();
        // One EMI entry: the interest is kept inside it as a linked expense
        recordEmiPayment(addTransaction, { ...txn!, accountId, paidFor: paidKey(a), prevPaid: prevPaid ?? '' }, interest, name);
        notifyBalance(accountId, `${name} paid`);
      });
    if (charged) return record(txn.accountId);
    const payable = data.accounts.filter((x) => !x.archived && canPayFrom(x) && !(x.type === 'debit_card' && x.linkedBankId));
    choose(`Paid ${name} from?`, `${money(txn.amount)} will be taken from the account you choose.`, [
      ...payable.map((x) => ({ text: `${x.name} (${money(balances[x.id] ?? 0)})`, onPress: () => record(x.id) })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <CurrencySwitch counts={todoBy} blink={blink} />
      {other && otherTodo.length ? (
        <Pulse3 run={blink}>
          <Pressable onPress={() => cx.setView(other)} accessibilityRole="button" accessibilityLabel={`${otherTodo.length} to do in ${other}. Show them`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.warningSoft, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Text style={{ flex: 1, color: isDark ? '#E8C97A' : '#7A5A12', fontWeight: '700', fontSize: 13 }}>
              {otherTodo.length} to do in {placeLabel(other)}
              {otherTodo.some((a) => a.amount) ? ` · ${cx.fmt(otherTodo.reduce((t, a) => t + (a.amount ?? 0), 0), other)}` : ''} · next {formatShortDate(otherTodo[0].date)}
            </Text>
            <Text style={{ color: colors.primary, fontWeight: '900', fontSize: 13 }}>See ›</Text>
          </Pressable>
        </Pulse3>
      ) : null}
      <TipCard
        id="actions"
        title="How the Actions tab works"
        points={[
          'Everything to pay or renew in your spending cycle is listed here: card bills, bills, EMIs, insurance, documents and warranties.',
          'Red = overdue, orange = due in the next 7 days, blue = later. Your reminder setting decides when an item first shows up and when you get a notification.',
          '“Pay & record” lets you choose the account and details; “Mark paid” asks which account you paid from and records it (skipped if you already logged it).',
          'Emergency fund top-ups and SIPs are never recorded by themselves: “Mark done” records the transfer, “Skip month” records nothing.',
          'Set how many days before you want a reminder on each bill, EMI, card or document.',
        ]}
      />
      {/* What's left to pay, in the app's hero colours */}
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="actbg" />
        <View style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff12', top: -80, right: -60 }} />
        <View style={{ padding: 12, gap: 8 }}>
          <View>
            <Text style={{ color: '#ffffffaa', fontSize: 12 }}>
              This cycle · {cycle.label} · {cycle.progress.left} days left
            </Text>
            <Row style={{ alignItems: 'baseline', gap: 6 }}>
              <CountUp value={toPay} format={money} style={{ color: '#fff', fontSize: 24, fontWeight: '900' }} />
              <Text style={{ color: '#FFD978', fontSize: 12, fontWeight: '700' }}>still to pay</Text>
            </Row>
          </View>
          <Row style={{ gap: 6 }}>
            {(
              [
                ['overdue', 'Overdue', '#FF9E8A', 'alert-circle'],
                ['due', 'Due soon', '#FFD978', 'time'],
                ['upcoming', 'Later', '#9CC3FF', 'calendar'],
                ['done', 'Done', '#7EE3B5', 'checkmark-done'],
              ] as const
            ).map(([k, label, c, icon]) => {
              const on = status === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setStatus(on ? null : k)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${label}: ${counts(k)}`}
                  style={{ flex: 1, backgroundColor: on ? '#fff' : '#ffffff1a', borderRadius: 12, paddingVertical: 5, alignItems: 'center', gap: 0, borderWidth: 1.5, borderColor: on ? c : '#ffffff26' }}
                >
                  <Row style={{ gap: 4 }}>
                    <Icon name={icon} size={13} color={on ? '#1B1F5E' : c} />
                    <CountUp value={counts(k)} format={(n) => String(Math.round(n))} style={{ color: on ? '#1B1F5E' : c, fontSize: 17, fontWeight: '900' }} />
                  </Row>
                  <Text style={{ color: on ? '#1B1F5E' : '#ffffffd9', fontSize: 10, fontWeight: '700' }}>{label}</Text>
                </Pressable>
              );
            })}
          </Row>
        </View>
      </View>

      {/* One scrolling row of filters instead of two wrapped lines */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </ScrollView>

      {sel ? (
        <Pressable onPress={() => setStatus(null)} accessibilityRole="button" style={{ borderRadius: 14, overflow: 'hidden' }}>
          <GradientBg id="actfilter" />
          <Row style={{ gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: GRAD[sel.key][1] }} />
            <Text style={{ flex: 1, color: '#fff', fontWeight: '700', fontSize: 14 }}>
              Showing only <Text style={{ color: GRAD[sel.key][1], fontWeight: '900' }}>{sel.title.replace(/ \(.*\)/, '')}</Text>
            </Text>
            <View style={{ backgroundColor: '#ffffff26', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Clear ✕</Text>
            </View>
          </Row>
        </Pressable>
      ) : null}

      {shown.length === 0 ? (
        <Empty icon="checkmark-done-circle-outline" title={t('Nothing to do')} text="Add bills, EMIs and documents and they'll show up here when they are due." />
      ) : null}

      {SECTIONS.map((sec) => {
        const items = shown.filter((a) => a.status === sec.key);
        if (!items.length) return null;
        return (
          <View key={sec.key} style={{ gap: 7 }}>
            <Row style={{ gap: 8, marginTop: 4 }}>
              <View style={{ width: 4, height: 18, borderRadius: 2, backgroundColor: GRAD[sec.key][1] }} />
              <Text style={{ fontSize: 13, fontWeight: '800', letterSpacing: 1, color: colors.muted, flex: 1 }}>{sec.title.replace(/ \(.*\)/, '').toUpperCase()}</Text>
              <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 13 }}>
                {items.length} item{items.length === 1 ? '' : 's'}
                {items.some((x) => x.amount) ? ` · ${money(items.reduce((t2, x) => t2 + (x.amount ?? 0), 0))}` : ''}
              </Text>
            </Row>
            {items.map((a) => {
              const days = diffDays(a.date, on);
              const done = a.status === 'done';
              const kids = a.children;
              const chip = a.handled === 'skipped' ? 'Skipped' : done ? 'Done' : kids ? `Next ${days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}` : days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'Due today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
              const missed = a.plan?.missed ? ` · ${a.plan.missed} month${a.plan.missed === 1 ? '' : 's'} missed` : '';
              const [c1, c2] = GRAD[sec.key];
              const gid = `ag${a.id.replace(/[^a-zA-Z0-9]/g, '')}`;
              return (
                <View key={a.id} style={{ backgroundColor: colors.card, borderRadius: 16, padding: 10, gap: 8, borderWidth: 1, borderColor: paying === a.id ? colors.success : colors.border, opacity: done ? 0.75 : 1, overflow: 'hidden' }}>
                  <Row style={{ alignItems: 'center', gap: 10 }}>
                    {/* Calendar-style date block in the status colour */}
                    <View style={{ width: 44, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c1}1a`, borderWidth: 1, borderColor: `${c1}33` }}>
                      <Text style={{ color: isDark ? c2 : c1, fontSize: 9, fontWeight: '800', letterSpacing: 1 }}>{MONTHS[a.date.getMonth()]}</Text>
                      <Text style={{ color: isDark ? c2 : c1, fontSize: 18, fontWeight: '900', lineHeight: 21 }}>{a.date.getDate()}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row style={{ gap: 6 }}>
                        <Icon name={done ? 'checkmark-circle' : a.icon} color={c1} size={15} />
                        <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {a.title}
                        </Text>
                      </Row>
                      {a.subtitle ? (
                        <Text style={{ fontSize: 12, color: colors.muted }} numberOfLines={1}>
                          {a.subtitle}
                        </Text>
                      ) : null}
                      <Row style={{ gap: 8 }}>
                        <View style={{ backgroundColor: c2 + '33', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                          <Text style={{ color: isDark ? c2 : c1, fontSize: 11, fontWeight: '800' }}>{chip}{missed}</Text>
                        </View>
                        {kids && !done ? (
                          <View style={{ backgroundColor: '#7EE3B533', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                            <Text style={{ color: colors.success, fontSize: 11, fontWeight: '800' }}>{kids.filter((k) => k.handled).length} of {kids.length} done</Text>
                          </View>
                        ) : null}
                        {kids && !done ? (
                          <View style={{ marginLeft: 'auto', alignItems: 'flex-end' }}>
                            <Text style={{ fontSize: 15, fontWeight: '900', color: colors.text }}>{money(kids.reduce((t2, k) => t2 + (k.amount ?? 0), 0))}</Text>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>{money(a.amount ?? 0)} left</Text>
                          </View>
                        ) : a.amount ? <Text style={{ fontSize: 15, fontWeight: '900', color: colors.text, marginLeft: 'auto' }}>{money(a.amount)}</Text> : null}
                      </Row>
                    </View>
                  </Row>
                  {kids ? (
                    <>
                      {!done ? (
                        <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
                          <View style={{ height: 5, width: `${Math.round((kids.filter((k) => k.handled).length / kids.length) * 100)}%`, backgroundColor: colors.success }} />
                        </View>
                      ) : null}
                      {open[a.id] ? kids.map((k) => <PlanChildRow key={k.id} item={k} money={money} paying={paying === k.id} onDone={() => setConfirming(k)} onSkip={() => skipPlan(k)} onUndo={() => undoDone(k)} />) : null}
                      {open[a.id] && a.auto ? (
                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7, paddingHorizontal: 10 }}>
                          <Icon name="repeat" size={15} color={colors.primary} />
                          <Text style={{ flex: 1, color: colors.primary, fontWeight: '700', fontSize: 12 }}>Bank auto-debit · keep {money(a.amount ?? 0)} in {a.auto.fromName} for the rest of this month’s SIPs.</Text>
                        </View>
                      ) : null}
                      <Row style={{ gap: 8 }}>
<Pressable onPress={() => { smoothLayout(); setOpen((o) => ({ ...o, [a.id]: !o[a.id] })); }} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7 }}>
                        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>{open[a.id] ? '▴ Hide' : `▾ Show ${kids.length} SIPs`}</Text>
                      </Pressable>
                      {editBtn(a)}
                      </Row>
                    </>
                  ) : null}
                  {!done && a.auto && !kids ? (
                    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7, paddingHorizontal: 10 }}>
                      <Icon name="repeat" size={15} color={colors.primary} />
                      <Text style={{ flex: 1, color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                        {a.kind === 'plan' ? 'Bank auto-debit' : 'Auto-debit'} · keep {money(a.amount ?? 0)} in {a.auto.fromName} for {formatShortDate(a.date)}. Mark it {a.kind === 'plan' ? 'done' : 'paid'} once it’s debited.
                      </Text>
                    </View>
                  ) : null}
                  {!kids && done && (a.kind === 'plan' || a.kind === 'bill' || a.kind === 'emi' || a.kind === 'card') ? (
                    <Row style={{ gap: 8 }}>
                      <Pressable onPress={() => undoDone(a)} accessibilityRole="button" accessibilityLabel={`Undo ${a.title}`} style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.warningSoft, borderRadius: 12, paddingVertical: 7 }}>
                        <Icon name="arrow-undo-outline" size={15} color={colors.warning} />
                        <Text style={{ color: colors.warning, fontWeight: '800', fontSize: 13 }}>{t('Undo')}</Text>
                      </Pressable>
                      {(() => {
                        const paid = a.handled === 'skipped' ? undefined : paidTxns(data, a).find((x) => !x.interestOf);
                        return paid ? (
                          <Pressable onPress={() => router.push(`/add?id=${paid.id}`)} accessibilityRole="button" accessibilityLabel={`Edit payment for ${a.title}`} style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7 }}>
                            <Icon name="create-outline" size={15} color={colors.primary} />
                            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>{t('Edit payment')}</Text>
                          </Pressable>
                        ) : null;
                      })()}
                    </Row>
                  ) : null}
                  {kids ? null : !done && a.kind === 'plan' ? (
                    <Row style={{ gap: 8 }}>
                      <Pressable onPress={() => setConfirming(a)} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7EE3B526', borderRadius: 12, paddingVertical: 7 }}>
                        <Icon name="checkmark-circle" size={15} color={colors.success} />
                        <Text style={{ color: colors.success, fontWeight: '800', fontSize: 13 }}>{t('Mark done')}</Text>
                      </Pressable>
                      <Pressable onPress={() => skipPlan(a)} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border, borderRadius: 12, paddingVertical: 7 }}>
                        <Text style={{ color: colors.muted, fontWeight: '800', fontSize: 13 }}>{t('Skip month')}</Text>
                      </Pressable>
                      {editBtn(a)}
                    </Row>
                  ) : !done ? (
                    <Row style={{ gap: 8 }}>
                      {a.auto || (a.kind === 'bill' && !a.amount) ? null : (
                        <Pressable onPress={() => pay(a)} accessibilityRole="button" style={{ flex: 1, borderRadius: 12, overflow: 'hidden' }}>
                          <GradientBg id={`${gid}p`} />
                          <Row style={{ gap: 6, justifyContent: 'center', paddingVertical: 7 }}>
                            <Icon name={a.kind === 'document' ? 'create-outline' : a.kind === 'warranty' ? 'receipt-outline' : 'wallet-outline'} size={15} color="#fff" />
                            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{a.kind === 'document' ? t('Update expiry') : a.kind === 'warranty' ? t('View purchase') : t('Pay & record')}</Text>
                          </Row>
                        </Pressable>
                      )}
                      {a.kind === 'bill' || a.kind === 'emi' ? (
                        <Pressable
                          onPress={() => markDone(a)}
                          accessibilityRole="button"
                          style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7EE3B526', borderRadius: 12, paddingVertical: 7 }}
                        >
                          <Icon name="checkmark-circle" size={15} color={colors.success} />
                          <Text style={{ color: colors.success, fontWeight: '800', fontSize: 13 }}>{a.kind === 'bill' && !a.amount ? t('Mark done') : t('Mark paid')}</Text>
                        </Pressable>
                      ) : null}
                      {editBtn(a)}
                    </Row>
                  ) : null}
                  {paying === a.id ? (
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: isDark ? '#0E2A22ee' : '#E9F7F0ee', alignItems: 'center', justifyContent: 'center' }}>
                      <Pop style={{ alignItems: 'center', gap: 4 }}>
                        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name="checkmark" size={28} color="#fff" />
                        </View>
                        <Text style={{ color: colors.success, fontWeight: '900', fontSize: 15 }}>{a.kind === 'plan' ? 'Done ✓' : 'Paid ✓'}</Text>
                      </Pop>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        );
      })}
      {!status && counts('done') ? (
        <Pressable onPress={() => setStatus('done')} accessibilityRole="button" hitSlop={6} style={{ alignItems: 'center', paddingVertical: 6 }}>
          <Text style={{ color: colors.muted, fontSize: 13 }}>
            ✓ {counts('done')} done this cycle · tap <Text style={{ color: colors.success, fontWeight: '800' }}>Done</Text> to see {counts('done') === 1 ? 'it' : 'them'}
          </Text>
        </Pressable>
      ) : null}

      <SectionTitle title={t('Manage')} />
      <ChipRow>
        <Chip label={t('Bills & reminders')} icon="receipt-outline" onPress={() => router.push('/bills')} />
        <Chip label={t('EMIs')} icon="calendar-number-outline" onPress={() => router.push('/emis')} />
        <Chip label={t('Documents')} icon="id-card-outline" onPress={() => router.push('/documents')} />
        <Chip label={t('Spending cycle')} icon="sync-outline" onPress={() => router.push('/settings')} />
      </ChipRow>
    </Screen>
      {confirming ? <PlanConfirm key={confirming.id} item={confirming} accounts={data.accounts} balances={balances} money={money} onClose={() => setConfirming(null)} onConfirm={(amt, from, date) => recordPlan(confirming, amt, from, date)} /> : null}
      <Fab
        label="Add a bill, EMI or document"
        onPress={() =>
          choose(t('Add to Actions'), 'What would you like to keep track of?', [
            { text: t('Bill or reminder'), onPress: () => router.push('/bills?add=1') },
            { text: t('EMI or loan instalment'), onPress: () => router.push('/emis?add=1') },
            { text: t('Document renewal'), onPress: () => router.push('/documents?add=1') },
            { text: t('Cancel'), style: 'cancel' },
          ])
        }
      />
    </View>
  );
}

/** One SIP inside a fund's item: its own Mark done and Skip month. */
function PlanChildRow({ item, money, paying, onDone, onSkip, onUndo }: { item: ActionItem; money: (n: number) => string; paying: boolean; onDone: () => void; onSkip: () => void; onUndo: () => void }) {
  const days = diffDays(item.date, new Date());
  const tone = item.handled ? colors.success : days < 0 ? colors.danger : days <= 7 ? colors.warning : colors.primary;
  const when = item.handled === 'skipped' ? 'skipped this month' : item.handled ? 'paid this month' : days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 6 }}>
      <Row style={{ gap: 10, alignItems: 'center' }}>
        <View style={{ width: 46, borderRadius: 8, paddingVertical: 3, alignItems: 'center', backgroundColor: `${tone}1a` }}>
          <Text style={{ color: tone, fontSize: 11, fontWeight: '800' }}>{item.date.getDate()} {MONTHS[item.date.getMonth()]}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>{item.title.replace(/^SIP · /, '')}</Text>
          <Text style={{ fontSize: 12, color: colors.muted }}>{money(item.amount ?? 0)} · {when}{item.plan?.missed ? ` · ${item.plan.missed} missed` : ''}</Text>
        </View>
        {paying ? <Text style={{ color: colors.success, fontWeight: '900' }}>Done ✓</Text> : item.handled ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: item.handled === 'skipped' ? colors.muted : colors.success, fontWeight: '800', fontSize: 12 }}>{item.handled === 'skipped' ? 'Skipped' : '✓ Done'}</Text>
            <Pressable onPress={onUndo} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Undo ${item.title}`}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12, textDecorationLine: 'underline' }}>Undo</Text>
            </Pressable>
          </View>
        ) : null}
      </Row>
      {!item.handled && !paying ? (
        <Row style={{ gap: 8, marginLeft: 56 }}>
          <Pressable onPress={onDone} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7EE3B526', borderRadius: 10, paddingVertical: 6 }}>
            <Icon name="checkmark-circle" size={14} color={colors.success} />
            <Text style={{ color: colors.success, fontWeight: '800', fontSize: 12 }}>{t('Mark done')}</Text>
          </Pressable>
          <Pressable onPress={onSkip} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border, borderRadius: 10, paddingVertical: 6 }}>
            <Text style={{ color: colors.muted, fontWeight: '800', fontSize: 12 }}>{t('Skip month')}</Text>
          </Pressable>
        </Row>
      ) : null}
    </View>
  );
}
