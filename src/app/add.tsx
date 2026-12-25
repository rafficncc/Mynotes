import { numericOnly, parseNum, uid } from '../logic/money';
import { AddPersonForm } from '../components/AddPerson';
import { BankBadge } from '../components/BankBadge';
import { bankOf } from '../logic/banks';
import { ask, choose } from '../components/Dialog';
import { t } from '../i18n';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { challengeAtRisk } from '../logic/motivation';
import { Animated, Image, Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Switch } from '../components/Switch';
import { KeyboardAvoidingView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../components/Tap';
import { DateField } from '../components/DateField';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { policyBills } from '../logic/trackers';
import { lastRate, personBalances, sharedBill, splitBills, splitEqually } from '../logic/money2';
import { currencyCodes, currencyInfo } from '../logic/region';
import { deletePhoto, keepPhoto } from '../services/billPhotos';
import { pickImage } from '../services/scanReceipt';
import { Button, Card, Chip, ChipRow, Field, Icon, Row, Screen, styles } from '../components/ui';
import { emiAmount } from '../logic/emi';
import { ACCOUNT_TYPE_ICON, canPayFrom, dipsIntoKept, ledgerAccountId, shortfall } from '../logic/balances';
import { emiInterest, sipLastAfterPayment } from '../logic/payments';
import { cardCycleInfo, recommendCards } from '../logic/creditCard';
import { addDays, formatDate, formatShortDate, monthLabel, parseDate, shiftMonthKey, toISODate } from '../logic/dates';
import { autoCategory, categoryImpact, loggingStreak, shopHistory, suggestShops, topCategories, type ShopHint } from '../logic/autofill';
import { inMonth } from '../logic/analytics';
import { matchAccount } from '../logic/receipt';
import { takeScanDraft } from '../store/scanDraft';
import type { Account, TxnType } from '../logic/types';
import { notifyBalance, useBalances, useCurrencies, useCycle } from '../store/hooks';
import { viewFor } from '../logic/currencyView';
import { selectData, useStore } from '../store/useStore';
import { moneyOnHold } from '../logic/hold';
import { colors, isDark } from '../theme';
import { Breathe, Rise } from '../components/Motion';
import { CardFace } from '../components/CardArt';

// Common travel and shopping currencies first, then every other one.
const FX_CHOICES = currencyCodes(['USD', 'EUR', 'GBP', 'INR', 'AED', 'SAR', 'SGD', 'THB']);

const TYPES: { key: TxnType; label: string; icon: string }[] = [
  { key: 'expense', label: t('Expense'), icon: 'remove-circle-outline' },
  { key: 'income', label: t('Income'), icon: 'add-circle-outline' },
  { key: 'transfer', label: t('Transfer'), icon: 'swap-horizontal' },
];

export default function AddTransaction() {
  const params = useLocalSearchParams<{ id?: string; type?: TxnType; to?: string; amount?: string; billId?: string; emiId?: string; scanned?: string; policyId?: string; merchant?: string; categoryId?: string; accountId?: string; voice?: string; invest?: string }>();
  // A bill scanned on the Scan screen becomes ONE expense for its total.
  const [scan] = useState(() => (params.scanned ? takeScanDraft() : null));
  const receipt = scan?.receipt;
  const navigation = useNavigation();
  const store = useStore();
  const insets = useSafeAreaInsets();
  const balances = useBalances();
  const cx = useCurrencies();
  const existing = params.id ? store.transactions.find((t) => t.id === params.id) : undefined;
  const policy = params.policyId ? store.policies.find((p) => p.id === params.policyId) : undefined;
  // An insurance premium is paid like a bill.
  const bill = params.billId ? store.bills.find((b) => b.id === params.billId) : policy ? policyBills([policy])[0] : undefined;
  const emi = params.emiId ? store.emis.find((e) => e.id === params.emiId) : undefined;
  // Only the purchase that was converted (not a card EMI's monthly instalment entry)
  const existingEmi = existing?.emiPlanId ? store.emis.find((e) => e.id === existing.emiPlanId && e.transactionId === existing.id) : undefined;
  // Paying a loan EMI = transfer into the loan account; other EMIs are expenses.
  // Editing a loan EMI payment: its interest part is kept inside it (a linked expense)
  const existingInterest = existing ? store.transactions.find((x) => x.interestOf === existing.id) : undefined;
  const emiIsTransfer = !!emi && !!emi.accountId && store.accounts.find((a) => a.id === emi.accountId)?.type === 'loan';
  // The internal "Lent & borrowed" account is managed from the People screen, not picked here.
  const accounts = store.accounts.filter((a) => a.id === existing?.accountId || a.id === existing?.toAccountId || (a.type !== 'people' && !a.archived));

  // Two-currency users: a bill, EMI or policy in ₹ is paid from a ₹ account; anything else starts in the currency being viewed.
  const emiAcc = emi?.accountId ? store.accounts.find((a) => a.id === emi.accountId) : undefined;
  const itemCur = policy ? cx.of(policy) : bill ? cx.of(bill) : emi ? cx.of(emiAcc ?? emi) : cx.view;
  const bank = (accounts.find((a) => a.type === 'bank' && cx.of(a) === itemCur) ?? accounts.find((a) => a.type === 'bank'))?.id;
  const [type, setType] = useState<TxnType>(existing?.type ?? (emi ? (emiIsTransfer ? 'transfer' : 'expense') : params.type ?? 'expense'));
  const [amount, setAmount] = useState(
    existing ? String(existing.splitTotal ?? existing.amount + (existingInterest?.amount ?? 0) - (existing.type === 'transfer' ? existing.fee ?? 0 : 0)) : params.amount ?? (receipt?.total ? String(receipt.total) : bill ? String(bill.amount) : emi ? String(emi.monthlyAmount) : ''),
  );
  const [accountId, setAccountId] = useState(
    existing?.accountId ??
      params.accountId ??
      (params.to || emiIsTransfer ? bank : undefined) ??
      bill?.accountId ??
      (emi && !emiIsTransfer ? emi.accountId : undefined) ??
      matchAccount(receipt?.payment, accounts) ??
      // Otherwise the account used most recently
      [...store.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).find((t) => t.type === (params.type ?? 'expense') && accounts.some((a) => a.id === t.accountId && canPayFrom(a) && cx.of(a) === itemCur))?.accountId ??
      // A payable account (bank, cash, card) in this currency, never an investment or loan
      accounts.find((a) => canPayFrom(a) && cx.of(a) === itemCur)?.id ??
      accounts.find((a) => canPayFrom(a))?.id ??
      accounts[0]?.id ??
      '',
  );
  const [toAccountId, setToAccountId] = useState(existing?.toAccountId ?? params.to ?? (emiIsTransfer ? emi!.accountId! : ''));
  // Amounts are in the paying account's currency; a transfer into the other currency also records what arrived.
  const cur = cx.of(store.accounts.find((a) => a.id === accountId));
  const toCur = cx.of(store.accounts.find((a) => a.id === toAccountId));
  const [arrived, setArrived] = useState(existing?.toAmount !== undefined ? String(existing.toAmount) : '');
  // Main → home currency transfer = money sent home (Premium): fee, rate, and counted on the Money sent home page
  const sendsHome = type === 'transfer' && cx.two && !!toAccountId && cur === cx.main && toCur === cx.home;
  const [countHome, setCountHome] = useState(existing ? existing.categoryId === 'remittance' : true);
  const [fee, setFee] = useState(existing?.fee ? String(existing.fee) : '');
  const [homeRate, setHomeRate] = useState(existing?.fx?.rate ? String(existing.fx.rate) : cx.home ? lastRate(store.transactions, cx.home)?.toString() ?? '' : '');
  const money = (n: number) => cx.fmt(n, cur);
  const curInfo = currencyInfo(cur);
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? bill?.categoryId ?? (emi ? 'emi' : params.categoryId ?? receipt?.categoryId ?? ''));
  const [merchant, setMerchant] = useState(existing?.merchant ?? bill?.name ?? (emi && !emiIsTransfer ? `${emi.name} EMI` : params.merchant ?? receipt?.merchant ?? ''));
  const [memberId, setMemberId] = useState(existing ? existing.memberId ?? '' : store.settings.currentMemberId ?? '');
  const [emiOn, setEmiOn] = useState(!!existingEmi);
  const [addingPerson, setAddingPerson] = useState(false);
  // Paid once for several months (school fees, rent): Insights and budgets count a part each month.
  const [spread, setSpread] = useState(existing?.spreadMonths ?? 1);
  const [emiMonths, setEmiMonths] = useState(existingEmi ? existingEmi.totalMonths : 6);
  const [emiRate, setEmiRate] = useState(existingEmi?.interestRate ? String(existingEmi.interestRate) : '0');
  const [date, setDate] = useState(existing?.date ?? receipt?.date ?? toISODate(new Date()));
  const [note, setNote] = useState(existing?.note ?? (emiIsTransfer ? `${emi!.name} EMI` : receipt ? `Scanned bill${receipt.items.length ? ` · ${receipt.items.length} items` : ''}` : ''));
  const [item, setItem] = useState(existing?.item ?? '');
  const [photo, setPhoto] = useState(existing?.photoUri ?? scan?.uri ?? '');
  const [viewPhoto, setViewPhoto] = useState(false);
  const [warranty, setWarranty] = useState(existing?.warrantyUntil ?? '');
  // Editing a split bill: load who shares it and how.
  const [splitOf] = useState(() => (existing?.splitId && existing.type === 'expense' ? splitBills(store.transactions).get(existing.splitId) : undefined));
  const [splitWith, setSplitWith] = useState<string[]>(() => splitOf?.parts.map((x) => x.person) ?? []);
  const [splitName, setSplitName] = useState('');
  const [splitPayer, setSplitPayer] = useState<string>(splitOf?.payer ?? 'me');
  const [splitAmts, setSplitAmts] = useState<Record<string, string>>(() =>
    splitOf ? Object.fromEntries([['me', String(splitOf.mine)], ...splitOf.parts.map((x) => [x.person, String(splitOf.payer === 'me' ? x.amount : splitOf.total - splitOf.mine)])]) : {},
  );
  const [splitMode, setSplitMode] = useState<'equal' | 'amount'>(() => {
    if (!splitOf) return 'equal';
    const eq = splitEqually(splitOf.total, splitOf.parts.map((x) => x.person));
    return splitOf.payer === 'me' && splitOf.mine === eq.mine && splitOf.parts.every((x) => x.amount === eq.each) ? 'equal' : 'amount';
  });
  const [fxOn, setFxOn] = useState(!!existing?.fx && existing.categoryId !== 'remittance');
  const [fxCurrency, setFxCurrency] = useState(existing?.fx?.currency ?? (store.settings.currencyCode === 'USD' ? 'EUR' : 'USD'));
  const [fxAmount, setFxAmount] = useState(existing?.fx ? String(existing.fx.amount) : '');
  const [fxRate, setFxRate] = useState(existing?.fx ? String(existing.fx.rate) : lastRate(store.transactions, 'USD')?.toString() ?? '');
  // Pre-select an open event or trip that covers today.
  const [eventId, setEventId] = useState(
    existing ? existing.eventId ?? '' : store.events.find((e) => !e.closed && e.startDate <= toISODate(new Date()) && (!e.endDate || e.endDate >= toISODate(new Date())))?.id ?? '',
  );

  // Auto-fill: what the user picked themselves is never overwritten.
  const [catTouched, setCatTouched] = useState(!!(existing || bill || emi || params.categoryId || receipt?.categoryId));
  const [catAuto, setCatAuto] = useState(false);
  const [accTouched, setAccTouched] = useState(!!(existing || params.accountId || params.to || bill?.accountId || emi || receipt?.payment));
  const [sheet, setSheet] = useState<null | 'category' | 'account' | 'to' | 'member'>(null);
  // After "New account" from the picker, select the account the user just created.
  const [awaitNew, setAwaitNew] = useState<null | { slot: 'account' | 'to'; known: string[] }>(null);
  const created = awaitNew ? store.accounts.find((a) => !awaitNew.known.includes(a.id)) : undefined;
  if (awaitNew && created) {
    setAwaitNew(null);
    if (awaitNew.slot === 'to') setToAccountId(created.id);
    else { setAccountId(created.id); setAccTouched(true); }
  }
  const [shopFocus, setShopFocus] = useState(false);
  // After saving a new entry: a short celebration with the streak, today's total and the budget left.
  const [done, setDone] = useState<null | { amount: number; type: TxnType; cat?: { name: string; icon: string; color: string }; streak: number; today: number; left: number | null; limit: number; alert: 80 | 100 | null; pct: number }>(null);
  const [pop] = useState(() => new Animated.Value(0));
  const cycle = useCycle();
  const [moreOpen, setMoreOpen] = useState(!!(existing?.splitId || existing?.photoUri || existing?.item || existing?.note || existing?.warrantyUntil || existing?.eventId || existingEmi || scan?.uri));

  useEffect(() => {
    navigation.setOptions({ title: existing ? t('Edit transaction') : bill ? `Pay ${bill.name}` : emi ? `Pay ${emi.name} EMI` : receipt ? 'Scanned bill' : 'Add transaction' });
  }, [navigation, existing, bill, emi, receipt]);

  const fxAmt = parseNum(fxAmount) || 0;
  const fxR = parseNum(fxRate) || 0;
  const amt = fxOn ? Math.round(fxAmt * fxR * 100) / 100 : parseNum(amount) || 0;
  const people = useMemo(() => personBalances(store.transactions).map((p) => p.person), [store.transactions]);
  // Split: equal shares, or the amounts typed for you and each person.
  const payer = splitPayer === 'me' || splitWith.includes(splitPayer) ? splitPayer : 'me';
  const { shares, shareSum, splitOk, myShare } = useMemo(() => {
    const sh = splitWith.length && splitMode === 'amount' ? Object.fromEntries(['me', ...splitWith].map((p) => [p, parseNum(splitAmts[p] ?? '') || 0])) : undefined;
    const sum = sh ? Object.values(sh).reduce((a, b) => a + b, 0) : amt;
    return { shares: sh, shareSum: sum, splitOk: Math.abs(sum - amt) < 0.01, myShare: sh ? sh.me : splitEqually(amt, splitWith).mine };
  }, [splitWith, splitMode, splitAmts, amt]);
  const categories = store.categories.filter((c) => (type === 'income' ? c.kind === 'income' : c.kind !== 'income'));

  // Shops (or payers) used before; typing shows matches, and picking one fills the rest.
  const shops = useMemo(() => shopHistory(store.transactions, type), [store.transactions, type]);
  const suggestions = shopFocus && type !== 'transfer' ? suggestShops(shops, merchant) : [];
  const quick = useMemo(() => topCategories(store.transactions, store.categories, type), [store.transactions, store.categories, type]);
  const onShop = (v: string) => {
    setMerchant(v);
    if (catTouched) return;
    const guess = autoCategory(v, store.transactions, store.categories, type);
    setCategoryId(guess ?? '');
    setCatAuto(!!guess);
  };
  const applyShop = (h: ShopHint) => {
    setMerchant(h.name);
    setShopFocus(false);
    if (!catTouched && h.categoryId) { setCategoryId(h.categoryId); setCatAuto(true); }
    if (!accTouched && h.accountId && accounts.some((a) => a.id === h.accountId && canPayFrom(a))) setAccountId(h.accountId);
    if (!existing && h.memberId) setMemberId(h.memberId);
    if (h.amount && !amount) setAmount(String(h.amount));
  };
  const onNote = (v: string) => {
    setNote(v);
    if (catTouched || categoryId) return;
    const guess = autoCategory(v, store.transactions, store.categories, type);
    if (guess) { setCategoryId(guess); setCatAuto(true); }
  };
  // The card the hint suggests, drawn with its look (same position-based finish as the Cards tab)
  const creditCards = store.accounts.filter((a) => a.type === 'credit_card' && !a.archived);
  const cardIndex = (id: string) => Math.max(0, creditCards.findIndex((c) => c.id === id));
  const pickCategory = (id: string) => { setCategoryId(id); setCatTouched(true); setCatAuto(false); setSheet(null); };

  const cardTip = useMemo(() => {
    if (type !== 'expense') return null;
    const cards = store.accounts.filter((a) => a.type === 'credit_card' && !a.archived);
    const recs = recommendCards(cards, balances, parseDate(date), amt, store.emis);
    if (!recs.length) return null;
    const best = recs[0];
    const current = recs.find((r) => r.account.id === accountId);
    if (current && current.account.id === best.account.id) return { good: true, text: `Great pick – ${best.freeDays} interest-free days, pay by ${formatShortDate(best.dueDate)}.` };
    if (current) return { good: false, id: best.account.id, text: `${best.account.name} gives ${best.freeDays - current.freeDays} more interest-free days (${best.freeDays} vs ${current.freeDays}).` };
    if (!store.settings.payCardsInFull || amt < 500) return null;
    return { good: false, id: best.account.id, text: `Pay with ${best.account.name} to keep this money for ${best.freeDays} more days (if you clear the bill in full).` };
  }, [type, store.accounts, store.settings.payCardsInFull, balances, date, amt, accountId, store.emis]);
  const tipCard = cardTip && 'id' in cardTip && cardTip.id ? creditCards.find((c) => c.id === cardTip.id) : undefined;

  const simple = !existing && !bill && !emi && !receipt && !policy;
  const homeBox = sendsHome && !!store.settings.premium;
  const remit = homeBox && countHome;
  const feeAmt = homeBox ? parseNum(fee) || 0 : 0;
  // Typed arrival wins (the bank's real figure); else worked out from the rate
  const arrivedAmt = parseNum(arrived) > 0 ? parseNum(arrived) : homeBox ? Math.round(amt * (parseNum(homeRate) || 0) * 100) / 100 : 0;
  // Not enough in the bank / cash / wallet this money leaves from (someone else paying a split takes nothing from it).
  const paysOut = type !== 'income' && !(type === 'expense' && splitWith.length > 0 && payer !== 'me');
  const sameLedger = !!existing && existing.type !== 'income' && ledgerAccountId(store.accounts, existing.accountId) === ledgerAccountId(store.accounts, accountId);
  const giveBack = sameLedger ? (existing!.splitTotal ?? existing!.amount) + (existingInterest?.amount ?? 0) : 0;
  const low = paysOut && amt > 0 && accountId ? shortfall(store.accounts, balances, accountId, amt, giveBack) : null;
  const lowText = low ? `${low.account.name} has ${cx.fmt(low.has, cx.of(low.account))}, so this leaves it at ${cx.fmt(low.after, cx.of(low.account))}.` : '';
  // Only a note: emergencies are what this money is for.
  const dip = !low && paysOut && amt > 0 && accountId ? dipsIntoKept(store.accounts, balances, accountId, amt, giveBack) : null;
  const dipText = dip ? `This uses ${cx.fmt(dip.uses, cx.of(dip.account))} of your emergency fund. ${dip.account.name} will have ${cx.fmt(dip.left, cx.of(dip.account))} left, so ${cx.fmt(dip.left, cx.of(dip.account))} stays kept aside.` : '';

  const save = async (addAnother = false, anyway = false) => {
    if (fxOn && (!fxAmt || !fxR)) return ask('Enter the foreign amount and the exchange rate');
    if (!amt || amt <= 0) return ask('Enter an amount');
    if (amt > 99_999_999_999) return ask('That amount looks too large', 'Please check the number you entered.');
    if (!accountId) return ask('Choose an account');
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) return ask('Choose a different destination account');
    if (type === 'transfer' && toCur !== cur && !(arrivedAmt > 0)) return ask(`How much arrived in ${toCur}?`, `Enter the ${toCur} amount that reached the account – the real rate your bank gave.`);
    if (!date) return ask('Pick a date');
    if (low && !anyway)
      return ask(`Not enough in ${low.account.name}`, lowText, [
        { text: 'Change amount', style: 'cancel' },
        { text: 'Save anyway', onPress: () => save(addAnother, true) },
      ]);
    // Splitting a bill: my share is the expense; each other share is money they owe me (or I owe the one who paid).
    const split = type === 'expense' && splitWith.length > 0;
    if (split && !splitOk) return ask('The shares don’t add up', `They come to ${money(shareSum)}, the bill is ${money(amt)}.`);
    const splitId = split ? existing?.splitId ?? uid() : undefined;
    let photoUri: string | undefined = existing?.photoUri;
    if (photo !== (existing?.photoUri ?? '')) {
      try {
        photoUri = photo ? await keepPhoto(photo) : undefined;
      } catch {
        return ask('Could not save the bill photo', 'Please try attaching it again.');
      }
      if (existing?.photoUri && existing.photoUri !== photoUri) deletePhoto(existing.photoUri);
    }
    // Paying a loan EMI: the interest part is an expense, only the rest reduces the loan.
    const interest =
      type !== 'transfer' ? 0 : existingInterest ? Math.min(existingInterest.amount, amt) : emi && emiIsTransfer && !existing ? emiInterest(emi, store.accounts, balances, amt) : 0;
    const payload = {
      type,
      amount: split ? myShare : amt - interest,
      splitId,
      splitTotal: split ? amt : undefined,
      photoUri: type === 'expense' ? photoUri : undefined,
      warrantyUntil: type === 'expense' ? warranty || undefined : undefined,
      fx: fxOn ? { currency: fxCurrency, amount: fxAmt, rate: fxR } : existing?.categoryId === 'remittance' ? existing.fx : undefined,
      eventId: type !== 'transfer' ? eventId || undefined : undefined,
      // Vehicles were removed; older expenses keep whatever they had.
      vehicleId: existing?.vehicleId,
      odometer: existing?.odometer,
      litres: existing?.litres,
      date,
      spreadMonths: type === 'expense' && !emiOn && spread > 1 ? spread : undefined,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      toAmount: type === 'transfer' && toCur !== cur ? arrivedAmt : undefined,
      ...(homeBox ? { amount: amt + feeAmt, fee: feeAmt || undefined, fx: remit ? { currency: toCur, amount: arrivedAmt, rate: Math.round((arrivedAmt / amt) * 10000) / 10000 } : undefined } : {}),
      categoryId: remit ? 'remittance' : type === 'transfer' ? undefined : categoryId || (type === 'income' ? 'other_income' : 'other'),
      merchant: type === 'transfer' ? undefined : merchant.trim() || undefined,
      memberId: memberId || undefined,
      note: note.trim() || undefined,
      item: type === 'expense' ? item.trim() || undefined : undefined,
      quantity: existing?.quantity,
      // Paid from Actions (Pay & record): linked so Undo there can remove it
      ...(!existing && (policy || bill || emi) ? { paidFor: policy ? `policy:${policy.id}` : bill ? bill.id : `emi:${emi!.id}`, prevPaid: (policy ?? bill ?? emi)!.lastPaid ?? '' } : {}),
    };
    const txnId = existing ? existing.id : store.addTransaction(payload);
    if (existing) store.updateTransaction(existing.id, payload);
    // Invest more (from an investment's screen): what was put in grows too
    const investInto = !existing && params.invest === '1' && type === 'transfer' ? store.accounts.find((a) => a.id === toAccountId && a.invested) : undefined;
    if (investInto) store.updateAccount(investInto.id, { invested: (investInto.invested ?? 0) + amt });
    // Money moved into savings: offer to count it towards a goal (goals saving into this account first)
    const dest = !existing && type === 'transfer' && !split && !emi && !bill && !policy && params.invest !== '1' ? store.accounts.find((a) => a.id === toAccountId) : undefined;
    if (dest && !['credit_card', 'loan', 'people', 'cash', 'wallet', 'debit_card'].includes(dest.type)) {
      const live = store.goals.filter((g) => !g.usedOn && g.saved < g.target);
      const matched = live.filter((g) => g.toAccountId === dest.id);
      const goals = (matched.length ? matched : live.filter((g) => !g.toAccountId)).slice(0, 3);
      if (goals.length)
        setTimeout(() => choose(`Saved: ${money(amt)}`, 'Add this to a goal?', [...goals.map((g) => ({ text: g.name, onPress: () => store.updateTransaction(txnId, { goalId: g.id }) })), { text: 'Not for a goal', style: 'cancel' as const }]), 500);
    }
    // Each person's share: update the ones already there, add new people, remove people taken off.
    const oldShares = existing?.splitId ? store.transactions.filter((x) => x.splitId === existing.splitId && x.type === 'transfer') : [];
    const newShares = split ? sharedBill({ total: amt, payer, people: splitWith, shares, accountId, date, what: merchant.trim() || 'bill', splitId, extra: { eventId: eventId || undefined } }).slice(1) : [];
    if (newShares.length) store.ensurePeopleAccount();
    for (const part of newShares) {
      const old = oldShares.find((x) => x.person === part.person);
      if (old) store.updateTransaction(old.id, part);
      else store.addTransaction(part);
    }
    for (const old of oldShares) if (!newShares.some((x) => x.person === old.person)) store.deleteTransaction(old.id);
    // The interest stays inside this one EMI entry (a linked expense, so it counts as spending)
    if (existingInterest) {
      if (interest > 0) store.updateTransaction(existingInterest.id, { amount: interest, date, accountId, memberId: memberId || undefined });
      else store.deleteTransaction(existingInterest.id);
    } else if (interest) store.addTransaction({ type: 'expense', amount: interest, date, accountId, categoryId: 'emi', merchant: `${emi!.name} EMI interest`, memberId: memberId || undefined, interestOf: txnId });
    if (policy) store.saveItem('policies', { ...policy, lastPaid: date });
    else if (bill) store.saveBill({ ...bill, lastPaid: date });
    if (emi) store.saveEmi({ ...emi, lastPaid: date });
    // Mark the chosen SIP's month as done so its reminder on Actions clears.
    const sip = !existing && sipKey ? sipChoices.find((x) => x.key === sipKey) : undefined;
    if (sip && toAcc) {
      const last = sipLastAfterPayment(sip.day, sip.last, date);
      if (sip.key === 'legacy') store.updateAccount(toAcc.id, { sipLast: last });
      else store.updateAccount(toAcc.id, { sips: (toAcc.sips ?? []).map((x, i) => (String(i) === sip.key ? { ...x, last } : x)) });
    }

    // Credit card purchase converted to EMI
    const isCard = store.accounts.find((a) => a.id === accountId)?.type === 'credit_card';
    if (type === 'expense' && isCard && emiOn) {
      const rate = parseNum(emiRate) || 0;
      const start = addDays(parseDate(date), 30);
      store.saveEmi({
        id: existingEmi?.id,
        name: merchant.trim() || item.trim() || 'Card purchase',
        kind: 'card_emi',
        accountId,
        transactionId: txnId,
        principal: amt,
        monthlyAmount: emiAmount(amt, rate, emiMonths),
        totalMonths: emiMonths,
        startDate: toISODate(start),
        interestRate: rate,
        remindDaysBefore: 3,
      });
    } else if (existingEmi && !emiOn) {
      store.deleteEmi(existingEmi.id);
    }
    if (addAnother) {
      // Keep type, account and date; clear the rest for the next entry.
      setAmount('');
      setMerchant('');
      setNote('');
      setItem('');
      setPhoto('');
      setWarranty('');
      setSplitWith([]);
      setSplitAmts({});
      setSplitMode('equal');
      setSplitPayer('me');
      setCategoryId('');
      setCatTouched(false);
      setCatAuto(false);
      const hit = type === 'expense' && categoryId && !existing ? categoryImpact(inMonth(useStore.getState().transactions, cycle.key, cycle.startDay).filter((x) => x.id !== txnId), store.budgets, categoryId, amt) : null;
      const cname = store.categories.find((x) => x.id === categoryId)?.name ?? 'This';
      toast(hit?.alert === 100 ? `⚠️ Saved. ${cname} is now over budget (${hit.pct}%)` : hit?.alert === 80 ? `⚠️ Saved. ${cname} has used ${hit.pct}% of its budget` : `${type === 'income' ? 'Income' : 'Expense'} saved. Add the next one`);
      return;
    }
    if (simple) {
      const all = useStore.getState().transactions;
      const today = toISODate(new Date());
      const c = store.categories.find((x) => x.id === categoryId);
      const imp = type === 'expense' && categoryId ? categoryImpact(inMonth(all, cycle.key, cycle.startDay).filter((x) => x.id !== txnId), store.budgets, categoryId, amt) : null;
      pop.setValue(0);
      setDone({
        amount: amt,
        type,
        cat: c ? { name: c.name, icon: c.icon, color: c.color } : undefined,
        streak: loggingStreak(all, today),
        today: all.filter((x) => x.date === today && x.type === 'expense').reduce((s2, x) => s2 + x.amount, 0),
        left: imp?.left ?? null,
        limit: imp?.limit ?? 0,
        alert: imp?.alert ?? null,
        pct: imp?.pct ?? 0,
      });
      return;
    }
    router.back();
    notifyBalance(accountId, existing ? 'Saved' : type === 'income' ? 'Income added' : type === 'transfer' ? 'Transfer saved' : 'Expense saved');
  };

  // Goes to the recycle bin, so no confirmation: Undo is offered instead.
  const remove = () => {
    // A split bill goes as a whole: your share and each person's part.
    const ids = existing!.splitId ? store.transactions.filter((x) => x.splitId === existing!.splitId).map((x) => x.id) : [existing!.id, ...(existingInterest ? [existingInterest.id] : [])];
    ids.forEach((id) => store.deleteTransaction(id));
    router.back();
    const goal = existing!.goalId ? store.goals.find((g) => g.id === existing!.goalId) : undefined;
    const goalNote = goal ? ` · ${money(existing!.amount)} ${existing!.goalOut ? 'back on' : 'taken off'} “${goal.name}”` : '';
    toast(`Moved to recycle bin${goalNote}`, { label: 'Undo', onPress: () => ids.forEach((id) => store.restoreTransaction(id)) });
  };

  // Expenses and income use spendable accounts; transfers can also move money into investments, loans, etc.
  // Money on hold: warn before a new expense eats into what's kept aside for bills.
  // Budgets, money on hold and challenges only look at money in the paying account's currency
  const curData = viewFor(selectData(store), cur);
  const hold = moneyOnHold(curData);
  const holdWarn = type === 'expense' && !existing && !bill && !emi && !policy && amt > 0 && hold.onHold > 0 && amt > hold.safe ? { safe: hold.safe, short: Math.min(amt - Math.max(0, hold.safe), hold.onHold), items: hold.items } : null;
  const risk = type === 'expense' && categoryId && !existing ? challengeAtRisk(curData, { date, categoryId, memberId: memberId || undefined }, new Date()) : null;
  const impact = type === 'expense' && categoryId && amt > 0 ? categoryImpact(inMonth(curData.transactions, cycle.key, cycle.startDay).filter((x) => x.id !== existing?.id), curData.budgets, categoryId, amt) : null;
  const choosable = (selected: string, exclude?: string) => accounts.filter((a) => a.id !== exclude && (type === 'transfer' || canPayFrom(a) || a.id === selected));
  const accName = (id: string) => accounts.find((a) => a.id === id);
  const cat = store.categories.find((c) => c.id === categoryId);
  const member = store.members.find((m) => m.id === memberId);

  // Credit card bills to pay: a transfer to the card, so the purchases (already counted) aren't counted again as spending.
  const cardBills = type === 'transfer' && !existing
    ? store.accounts
        .filter((a) => a.type === 'credit_card' && !a.archived)
        .map((c) => {
          const info = cardCycleInfo(c, store.transactions, balances[c.id] ?? 0, new Date(), store.emis);
          return { card: c, due: Math.round(info.amountDue), outstanding: Math.round(info.outstanding), dueDate: info.dueDate };
        })
        .filter((b) => b.outstanding > 0)
    : [];
  // Transfer into a fund with SIPs: which SIP this money is for ('legacy' = the old single SIP).
  const [sipKey, setSipKey] = useState('');
  const toAcc = type === 'transfer' ? store.accounts.find((a) => a.id === toAccountId) : undefined;
  const sipChoices = toAcc
    ? [
        ...(toAcc.sipAmount && toAcc.sipDay ? [{ key: 'legacy', name: toAcc.name, amount: toAcc.sipAmount, day: toAcc.sipDay, last: toAcc.sipLast }] : []),
        ...(toAcc.sips ?? []).map((x, i) => ({ key: String(i), ...x })),
      ]
    : [];
  const pickSip = (x: (typeof sipChoices)[number]) => {
    if (sipKey === x.key) return setSipKey('');
    setSipKey(x.key);
    setAmount(String(x.amount));
    setNote(`${x.name} SIP`);
  };
  const payCard = (cardId: string, amt: number) => {
    setToAccountId(cardId);
    setAmount(String(amt));
    if (!accountId || accountId === cardId || store.accounts.find((a) => a.id === accountId)?.type === 'credit_card') setAccountId(bank ?? '');
    if (!note) setNote('Credit card bill payment');
  };

  const currencyMismatch = receipt?.currency && receipt.currency !== store.settings.currencyCode;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen keyboardGap={110}>
        {receipt ? (
          <Card style={{ backgroundColor: colors.infoSoft, padding: 12 }}>
            <Row style={{ alignItems: 'flex-start' }}>
              {scan?.uri ? <Image source={{ uri: scan.uri }} style={{ width: 54, height: 72, borderRadius: 6, backgroundColor: colors.border }} /> : <Icon name="receipt-outline" color={colors.info} />}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.itemTitle, { color: colors.info }]}>Scanned bill: check the details</Text>
                <Text style={styles.insightText}>
                  Saved as one expense for the bill total. Found: {[receipt.merchant && 'shop', receipt.date && 'date', receipt.total && 'total', receipt.payment && 'payment'].filter(Boolean).join(', ') || 'nothing certain'}.
                </Text>
                {receipt.totalConfidence === 'low' ? <Text style={[styles.insightText, { color: colors.warning, fontWeight: '700' }]}>No “Total” line found. Please check the amount.</Text> : null}
                {!receipt.total ? <Text style={[styles.insightText, { color: colors.warning, fontWeight: '700' }]}>Couldn’t read the total. Please type it in.</Text> : null}
                {!receipt.date ? <Text style={styles.hint}>No date found, so today is used.</Text> : null}
                {currencyMismatch ? <Text style={[styles.insightText, { color: colors.warning }]}>This bill looks like it is in {receipt.currency}, not {store.settings.currencyCode}.</Text> : null}
              </View>
            </Row>
          </Card>
        ) : null}

        {/* Type and amount on a gradient card, coloured like the Home tiles */}
        <View style={{ borderRadius: 22, overflow: 'hidden' }}>
          <GradientBg id={`addhero-${type}`} colors={TYPE_GRADIENT[type]} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff12', top: -80, right: -60 }} />
          <View style={{ padding: 14, gap: 12 }}>
            <Row style={{ gap: 6 }}>
              {TYPES.map((x) => {
                const on = type === x.key;
                return (
                  <Pressable key={x.key} onPress={() => { setType(x.key); if (!catTouched) { setCategoryId(''); setCatAuto(false); } }} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1, paddingVertical: 8, borderRadius: 999, backgroundColor: on ? '#FFD978' : '#ffffff1f', alignItems: 'center' }}>
                    <Text style={{ color: on ? '#1B1F5E' : '#ffffffd9', fontWeight: on ? '900' : '700', fontSize: 13 }}>{x.label}</Text>
                  </Pressable>
                );
              })}
            </Row>
            {/* Big centred amount, no box around it */}
            <View style={{ alignItems: 'center', paddingVertical: 4 }}>
              {type !== 'transfer' && cat ? (
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#ffffff26', borderWidth: 2, borderColor: '#ffffff40', alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}>
                  <Icon name={cat.icon} size={22} color="#fff" />
                </View>
              ) : null}
              <Text style={{ color: '#ffffffb3', fontSize: 13, fontWeight: '500' }}>{type === 'income' ? 'How much came in?' : type === 'transfer' ? 'How much are you moving?' : 'How much did you spend?'}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'stretch' }}>
                <Text style={{ color: '#ffffffb3', fontSize: 20, fontWeight: '600', marginTop: 6 }}>{cur === cx.main ? store.settings.currency : curInfo.symbol}</Text>
                {fxOn ? (
                  <Text style={{ color: '#fff', fontSize: 44, fontWeight: '700', letterSpacing: -1 }}>{amt ? amt.toLocaleString(cur === cx.main ? store.settings.locale : curInfo.locale) : '0'}</Text>
                ) : (
                  <TextInput
                    value={amount}
                    onChangeText={(v) => setAmount(numericOnly(v))}
                    keyboardType="decimal-pad"
                    maxLength={12}
                    placeholder="0"
                    placeholderTextColor="#ffffff66"
                    autoFocus={!existing && !params.amount && !receipt}
                    accessibilityLabel={t('Amount')}
                    style={[{ width: Math.min(280, Math.max(1, (amount || '0').length) * 27 + 12), fontSize: 44, fontWeight: '700', letterSpacing: -1, color: '#fff', textAlign: 'center', paddingVertical: 0 }, NO_OUTLINE]}
                  />
                )}
              </View>
              {type !== 'transfer' ? (
                <Pressable onPress={() => setFxOn((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityLabel={fxOn ? `Back to ${cur}` : t('Paid in another currency')} style={{ flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 4 }}>
                  <Icon name="swap-horizontal" size={13} color="#ffffffb3" />
                  <Text style={{ color: '#ffffffb3', fontSize: 12, fontWeight: '500' }}>{fxOn ? `Paid in ${fxCurrency} · back to ${cur}` : 'Paid in another currency?'}</Text>
                </Pressable>
              ) : null}
            </View>
            {/* Live summary of what will be saved */}
            <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6 }}>
              {[
                type !== 'transfer' && cat ? { icon: cat.icon, text: cat.name.split(/ [&,]/)[0] } : null,
                { icon: ACCOUNT_TYPE_ICON[accName(accountId)?.type ?? 'bank'], text: accName(accountId)?.name ?? 'Choose account' },
                type === 'transfer' && toAccountId ? { icon: 'arrow-forward', text: accName(toAccountId)?.name ?? '' } : null,
                { icon: 'calendar-outline', text: date === toISODate(new Date()) ? 'Today' : formatShortDate(parseDate(date)) },
              ]
                .filter((x): x is { icon: string; text: string } => !!x)
                .map((x) => (
                  <View key={x.icon + x.text} style={{ flexDirection: 'row', gap: 4, alignItems: 'center', backgroundColor: '#ffffff1f', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Icon name={x.icon} size={12} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600' }} numberOfLines={1}>{x.text}</Text>
                  </View>
                ))}
            </View>
          </View>
        </View>

        {fxOn ? (
          <Card style={{ padding: 12 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {FX_CHOICES.filter((c) => c !== cur).map((c) => (
                <Chip key={c} label={c} selected={fxCurrency === c} onPress={() => { setFxCurrency(c); setFxRate(lastRate(store.transactions, c)?.toString() ?? ''); }} />
              ))}
            </ScrollView>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}><Field label={`Amount in ${fxCurrency}`} value={fxAmount} onChangeText={setFxAmount} keyboardType="decimal-pad" placeholder="0" /></View>
              <View style={{ flex: 1 }}><Field label={`1 ${fxCurrency} = ? ${cur}`} value={fxRate} onChangeText={setFxRate} keyboardType="decimal-pad" placeholder="rate" /></View>
            </Row>
          </Card>
        ) : null}

        {sipChoices.length && !existing ? (
          <Card style={{ padding: 12, gap: 6 }}>
            <Text style={styles.itemTitle}>Which SIP is this for?</Text>
            <ChipRow>
              {sipChoices.map((x) => (
                <Chip key={x.key} label={`${x.name} · ${money(x.amount)} · day ${x.day}`} icon="trending-up-outline" selected={sipKey === x.key} onPress={() => pickSip(x)} />
              ))}
            </ChipRow>
            <Text style={styles.hint}>
              {sipKey ? 'This month’s reminder for that SIP will be marked done.' : 'Pick one to fill the amount. Or leave it for a one-time top-up.'}
            </Text>
          </Card>
        ) : null}
        {type === 'transfer' && amt > 0 && ((emi && emiIsTransfer && !existing) || existingInterest) ? (
          <EmiInside
            interest={existingInterest ? Math.min(existingInterest.amount, amt) : emiInterest(emi!, store.accounts, balances, amt)}
            amount={amt}
            loanName={accName(existingInterest ? toAccountId : emi!.accountId!)?.name ?? 'the loan'}
            money={money}
          />
        ) : null}
        {/* Bill amounts only once a credit card is picked as "To", so other transfers stay uncluttered */}
        {type === 'transfer' && !emi && !sipChoices.length && cardBills.some((b) => b.card.id === toAccountId) ? (
          <Card style={{ padding: 12, gap: 6 }}>
            <Text style={styles.itemTitle}>Pay the card bill</Text>
            {cardBills.filter((b) => b.card.id === toAccountId).map((b) => (
              <ChipRow key={b.card.id}>
                <Text style={[styles.itemSub, { alignSelf: 'center' }]}>{b.card.name}:</Text>
                {b.due > 0 ? <Chip label={`Bill ${money(b.due)} · due ${formatShortDate(b.dueDate)}`} icon="card" selected={toAccountId === b.card.id && amt === b.due} onPress={() => payCard(b.card.id, b.due)} /> : null}
                <Chip label={`Full ${money(b.outstanding)}`} selected={toAccountId === b.card.id && amt === b.outstanding && b.outstanding !== b.due} onPress={() => payCard(b.card.id, b.outstanding)} />
              </ChipRow>
            ))}
          </Card>
        ) : null}

        {/* The quickest ways in: scan a bill or say it */}
        {simple && type === 'expense' ? (
          <Rise index={1}>
            <Row style={{ gap: 8 }}>
              <QuickWay icon="scan-outline" title={t('Scan bill')} sub="Snap a receipt, we fill it in" onPress={() => router.replace('/scan')} />
              <QuickWay icon="mic-outline" title={t('Describe it')} sub="“Lunch 250 at Cafe” or ask a question" onPress={() => router.replace('/voice')} />
            </Row>
            <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1, marginTop: 10 }}>OR TYPE IT</Text>
          </Rise>
        ) : null}

        {/* The form: one line per field */}
        <Rise index={2}>
        <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          {type !== 'transfer' ? (
            <>
              <View style={rowStyle(true)}>
                <Tile icon={type === 'income' ? 'briefcase-outline' : 'storefront-outline'} color="#C9671C" />
                <View style={{ flex: 1 }}>
                  <Text style={smallLabel}>{type === 'income' ? 'Who paid you?' : 'Where did you spend?'}</Text>
                <TextInput
                  value={merchant}
                  onChangeText={onShop}
                  onFocus={() => setShopFocus(true)}
                  onBlur={() => setTimeout(() => setShopFocus(false), 200)}
                  placeholder={type === 'income' ? 'Employer, client…' : 'Shop, place or what it was for'}
                  placeholderTextColor={colors.muted}
                  accessibilityLabel={type === 'income' ? 'From (payer)' : 'Shop / merchant'}
                  style={[{ minWidth: 0, fontSize: 16, fontWeight: '600', color: colors.text, paddingVertical: 2 }, NO_OUTLINE]}
                />
                </View>
              </View>
              {suggestions.map((h) => (
                <Pressable key={h.name} onPress={() => applyShop(h)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.primarySoft, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Icon name="time-outline" size={16} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }} numberOfLines={1}>{h.name}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>
                      {[store.categories.find((c) => c.id === h.categoryId)?.name, accName(h.accountId ?? '')?.name, h.amount ? `usually ${money(h.amount)}` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              ))}
              <FormRow label="What was it for?" value={cat ? cat.name : 'Pick a category'} icon={cat?.icon ?? 'pricetag-outline'} color={cat?.color ?? '#5B6B7A'} badge={catAuto ? 'Auto' : undefined} onPress={() => setSheet('category')} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingBottom: 10 }}>
                {quick.map((c) => (
                  <Pressable key={c.id} onPress={() => pickCategory(c.id)} accessibilityRole="button" accessibilityState={{ selected: categoryId === c.id }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: categoryId === c.id ? c.color : `${c.color}1f` }}>
                    <Icon name={c.icon} size={14} color={categoryId === c.id ? '#fff' : c.color} />
                    <Text style={{ color: categoryId === c.id ? '#fff' : colors.text, fontSize: 13, fontWeight: '600' }}>{c.name.split(/ [&,]/)[0]}</Text>
                  </Pressable>
                ))}
                <Chip label="More…" icon="grid-outline" onPress={() => setSheet('category')} />
              </ScrollView>
            </>
          ) : null}
          <FormRow label={type === 'transfer' ? 'From' : type === 'income' ? 'Into' : 'Paid with'} value={accName(accountId)?.name ?? 'Choose'} icon={ACCOUNT_TYPE_ICON[accName(accountId)?.type ?? 'bank']} color="#2F6FC4" account={accName(accountId)} onPress={() => setSheet('account')} />
          {type === 'transfer' ? <FormRow label={t('To')} value={accName(toAccountId)?.name ?? 'Choose'} icon={ACCOUNT_TYPE_ICON[accName(toAccountId)?.type ?? 'bank']} color="#6E48C2" account={accName(toAccountId)} onPress={() => setSheet('to')} /> : null}
          {homeBox ? (
            <View style={{ borderWidth: 1.5, borderColor: colors.success, borderRadius: 14, padding: 12, gap: 8, backgroundColor: colors.successSoft }}>
              <Text style={{ color: colors.success, fontWeight: '800' }}>💸 Money sent home</Text>
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}><Field label={`Fee (${cur})`} value={fee} onChangeText={setFee} keyboardType="decimal-pad" placeholder="0" /></View>
                <View style={{ flex: 1 }}><Field label={`1 ${cur} = ? ${toCur}`} value={homeRate} onChangeText={(v) => { setHomeRate(v); setArrived(''); }} keyboardType="decimal-pad" placeholder="rate" /></View>
              </Row>
              <Field
                label={`Arrived in ${accName(toAccountId)?.name ?? 'the account'} (${toCur})`}
                value={arrived}
                onChangeText={setArrived}
                keyboardType="decimal-pad"
                placeholder={arrivedAmt > 0 ? String(arrivedAmt) : '0'}
                hint="Worked out from the rate · type the bank’s figure if it differs"
              />
              {amt > 0 && arrivedAmt > 0 ? <Text style={{ color: colors.success, fontWeight: '800' }}>You pay {money(amt + (parseNum(fee) || 0))} incl. fee → {cx.fmt(arrivedAmt, toCur)} arrives</Text> : null}
              <Pressable onPress={() => setCountHome((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: countHome }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name={countHome ? 'checkbox' : 'square-outline'} size={20} color={colors.success} />
                <Text style={{ color: colors.text, fontWeight: '700' }}>Count in Money sent home</Text>
              </Pressable>
            </View>
          ) : type === 'transfer' && toAccountId && toCur !== cur ? (
            <Field
              label={`Arrived in ${accName(toAccountId)?.name ?? 'the account'} (${toCur})`}
              value={arrived}
              onChangeText={setArrived}
              keyboardType="decimal-pad"
              placeholder="0"
              hint={amt > 0 && parseNum(arrived) > 0 ? parseNum(arrived) >= amt ? `Rate: 1 ${cur} = ${(parseNum(arrived) / amt).toFixed(2)} ${toCur}` : `Rate: 1 ${toCur} = ${(amt / parseNum(arrived)).toFixed(2)} ${cur}` : `${money(amt || 0)} leaves in ${cur}. Enter what reached the account.`}
            />
          ) : null}
          {/* Always shown: "＋ Add person" in the sheet lets a one-person family add someone here. */}
          <FormRow label="For" value={member?.name ?? t('Whole family')} icon="person-outline" color="#14918B" onPress={() => setSheet('member')} />
          {addingPerson ? <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><AddPersonForm onCancel={() => setAddingPerson(false)} onAdded={(id) => { setMemberId(id); setAddingPerson(false); }} /></View> : null}
          <DateField
            label="When"
            value={date}
            onChange={setDate}
            quick={false}
            trigger={(open) => <FormRow label="When" value={date === toISODate(new Date()) ? `Today · ${formatDate(date)}` : formatDate(date)} icon="calendar-outline" color="#B8912F" onPress={open} />}
          />
          {type === 'expense' && !emiOn ? (
            <View style={{ gap: 8, paddingTop: 4, paddingHorizontal: 14, paddingBottom: 12 }}>
              <Text style={styles.label}>Spread over</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[1, 2, 3, 6, 12].map((n) => (
                  <Chip key={n} label={n === 1 ? '1 month' : `${n} months`} selected={spread === n} onPress={() => setSpread(n)} />
                ))}
              </View>
              {spread > 1 && amt > 0 ? (
                <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10, gap: 4 }}>
                  <Text style={{ color: colors.text, fontSize: 13 }}>
                    Paid once, counted as <Text style={{ fontWeight: '800', color: colors.primary }}>{money(Math.round(((splitWith.length ? myShare : amt) / spread) * 100) / 100)} a month</Text> in Insights, budgets and reports ({monthLabel(date.slice(0, 7))} – {monthLabel(shiftMonthKey(date.slice(0, 7), spread - 1))}).
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>Your account balance still drops by {money(splitWith.length ? myShare : amt)} on {formatShortDate(parseDate(date))}.</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        </Rise>

        {cardTip && !cardTip.good ? (
          <Pressable onPress={() => cardTip.id && setAccountId(cardTip.id)} accessibilityRole="button" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 3, borderLeftColor: '#C9A54C', borderRadius: 14, padding: 10 }}>
            {tipCard ? <CardFace card={tipCard} index={cardIndex(tipCard.id)} tiny /> : <Icon name="card" size={18} color={colors.info} />}
            <Text style={[styles.insightText, { flex: 1, fontSize: 13 }]}>{cardTip.text}</Text>
            {cardTip.id ? (
              <View style={{ backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 }}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 12 }}>Use it</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
        {type === 'transfer' && !emi ? <Text style={styles.hint}>Use transfers for ATM withdrawals, paying credit card bills, or moving money to a wallet. Card bill payments aren’t counted as spending again.</Text> : null}

        {/* Spending money that's kept aside for bills (not when this is the bill payment itself) */}
        {holdWarn ? (
          <View style={{ borderRadius: 14, borderWidth: 2, borderColor: '#E0A526', backgroundColor: colors.warningSoft, padding: 12, gap: 4 }}>
            <Text style={{ color: colors.warning, fontWeight: '900' }}>⚠️ This uses money on hold</Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              Only {money(Math.max(0, holdWarn.safe))} is safe to spend. {money(holdWarn.short)} of this would come from money kept for {holdWarn.items.slice(0, 2).map((i) => i.title).join(' and ')}.
            </Text>
            <Text style={styles.hint}>Pay from another account, or mark that bill paid if you already paid it.</Text>
          </View>
        ) : null}

        {risk ? (
          <View style={{ borderRadius: 14, backgroundColor: colors.dangerSoft, padding: 12 }}>
            <Text style={{ color: colors.danger, fontWeight: '800', fontSize: 13 }}>🏆 This breaks your “{risk.title}” challenge{risk.detail ? ` (${risk.detail.replace(/\.$/, '')})` : ''}. Can it wait till {risk.after}?</Text>
          </View>
        ) : null}

        {impact && cat ? (
          <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
            <Row style={{ gap: 8 }}>
              <Icon name={cat.icon} size={16} color={cat.color} />
              <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>{cat.name} this cycle</Text>
              <Text style={{ color: impact.left !== null && impact.left < 0 ? colors.danger : colors.muted, fontSize: 12, fontWeight: '700' }}>
                {impact.left === null ? `${impact.count}${['th', 'st', 'nd', 'rd'][impact.count % 10 > 3 || [11, 12, 13].includes(impact.count % 100) ? 0 : impact.count % 10]} time` : impact.left < 0 ? `${money(-impact.left)} over budget` : `${money(impact.left)} left`}
              </Text>
            </Row>
            {/* Spent before (solid) and this entry (bright) against the budget, or against what you'd spent so far */}
            <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, backgroundColor: colors.border, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(100, (impact.before / Math.max(impact.limit || impact.after, impact.after)) * 100)}%`, backgroundColor: `${cat.color}99` }} />
              <View style={{ width: `${Math.min(100, (amt / Math.max(impact.limit || impact.after, impact.after)) * 100)}%`, backgroundColor: impact.left !== null && impact.left < 0 ? colors.danger : cat.color }} />
            </View>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {money(impact.before)} + this {money(amt)} = <Text style={{ color: colors.text, fontWeight: '800' }}>{money(impact.after)}</Text>
              {impact.limit ? ` of ${money(impact.limit)} budget` : ''}
            </Text>
            {impact.alert ? (
              <Text style={{ color: impact.alert === 100 ? colors.danger : colors.warning, fontSize: 12, fontWeight: '800' }}>
                {impact.alert === 100 ? `⚠️ ${cat.name} will be ${impact.pct}% of its budget. Can this wait?` : `⚠️ This takes ${cat.name} to ${impact.pct}% of its budget`}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Everything optional, folded */}
        <Pressable onPress={() => setMoreOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
          <Icon name={moreOpen ? 'chevron-up' : 'add-circle-outline'} size={18} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '800' }}>
            {moreOpen ? 'Fewer options' : type === 'expense' ? 'More: note, bill photo, split, event, EMI' : type === 'income' ? 'More: note, event' : 'More: note'}
          </Text>
        </Pressable>

        {moreOpen ? (
          <>
            <Field label={t('Note')} value={note} onChangeText={onNote} placeholder="Optional" />
            {type !== 'transfer' && store.events.some((e) => !e.closed || e.id === eventId) ? (
              <>
                <Text style={styles.label}>{t('Event or trip')}</Text>
                <ChipRow>
                  <Chip label={t('None')} selected={!eventId} onPress={() => setEventId('')} />
                  {store.events.filter((e) => !e.closed || e.id === eventId).map((e) => (
                    <Chip key={e.id} label={e.name} icon="flag-outline" selected={eventId === e.id} onPress={() => setEventId(e.id)} />
                  ))}
                </ChipRow>
              </>
            ) : null}
            {type === 'expense' ? (
              <Card style={{ padding: 12 }}>
                <Row>
                  {photo ? (
                    <Pressable onPress={() => setViewPhoto(true)} accessibilityRole="button" accessibilityLabel="View bill photo">
                      <Image source={{ uri: photo }} style={{ width: 54, height: 72, borderRadius: 6, backgroundColor: colors.border }} />
                    </Pressable>
                  ) : (
                    <Icon name="image-outline" color={colors.muted} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{t('Bill photo')}</Text>
                    <Text style={styles.itemSub}>{photo ? 'Kept with this expense as proof of purchase.' : 'Optional. Keep the bill as proof of purchase or for warranty.'}</Text>
                  </View>
                </Row>
                <ChipRow>
                  <Chip label={photo ? 'Retake' : 'Take photo'} icon="camera-outline" onPress={async () => { try { const u = await pickImage('camera'); if (u) setPhoto(u); } catch (e) { ask('Camera', (e as Error).message); } }} />
                  <Chip label={t('From gallery')} icon="images-outline" onPress={async () => { const u = await pickImage('library'); if (u) setPhoto(u); }} />
                  {photo ? <Chip label={t('Remove')} icon="trash-outline" onPress={() => setPhoto('')} /> : null}
                </ChipRow>
              </Card>
            ) : null}
            {type === 'expense' ? (
              <Card style={{ padding: 12 }}>
                <Text style={styles.itemTitle}>{t('Split this bill')}</Text>
                <Text style={styles.itemSub}>
                  {!splitWith.length
                    ? 'Paid for others too? Their shares are added to Lend & borrow as money they owe you.'
                    : splitMode === 'amount'
                      ? 'Type each share. Your share counts as your spending.'
                      : payer === 'me'
                        ? `Split equally with ${splitWith.length} ${splitWith.length === 1 ? 'person' : 'people'}: your share ${money(myShare)}, each owes you ${money(splitEqually(amt, splitWith).each)}.`
                        : `Split equally: your share ${money(myShare)}, you owe ${payer} ${money(myShare)}.`}
                </Text>
                <ChipRow>
                  {[...new Set([...people, ...splitWith])].map((p) => (
                    <Chip key={p} label={p} icon="person-outline" selected={splitWith.includes(p)} onPress={() => setSplitWith((l) => (l.includes(p) ? l.filter((x) => x !== p) : [...l, p]))} />
                  ))}
                </ChipRow>
                <Row>
                  <View style={{ flex: 1 }}><Field label="" value={splitName} onChangeText={setSplitName} placeholder="Add a name" /></View>
                  <Chip label="Add" icon="add" onPress={() => { const n = splitName.trim(); if (n && !splitWith.includes(n)) setSplitWith([...splitWith, n]); setSplitName(''); }} />
                </Row>
                {splitWith.length ? (
                  <>
                    <ChipRow>
                      <Chip label="Equally" selected={splitMode === 'equal'} onPress={() => setSplitMode('equal')} />
                      <Chip label="By amount" selected={splitMode === 'amount'} onPress={() => setSplitMode('amount')} />
                    </ChipRow>
                    {splitMode === 'amount' ? (
                      <>
                        {['me', ...splitWith].map((p) => (
                          <Row key={p} style={{ alignItems: 'center' }}>
                            <Text style={[styles.itemTitle, { flex: 1 }]}>{p === 'me' ? 'You' : p}</Text>
                            <View style={{ width: 130 }}>
                              <Field label="" value={splitAmts[p] ?? ''} onChangeText={(v) => setSplitAmts((m) => ({ ...m, [p]: v }))} keyboardType="decimal-pad" placeholder="0" accessibilityLabel={`${p === 'me' ? 'Your' : `${p}'s`} share`} />
                            </View>
                          </Row>
                        ))}
                        <View style={{ backgroundColor: splitOk ? colors.successSoft : colors.dangerSoft, borderRadius: 10, padding: 8 }}>
                          <Text style={{ color: splitOk ? colors.success : colors.danger, fontWeight: '700', fontSize: 13 }}>
                            {splitOk
                              ? `Adds up to ${money(amt)} ✓ · your spending ${money(myShare)}${payer === 'me' ? ` · ${splitWith.map((p) => `${p} owes you ${money(shares![p])}`).join(', ')}` : ` · you owe ${payer} ${money(myShare)}`}`
                              : `Adds up to ${money(shareSum)}. ${shareSum < amt ? `${money(amt - shareSum)} still to share` : `${money(shareSum - amt)} too much`}.`}
                          </Text>
                        </View>
                      </>
                    ) : null}
                    <Text style={styles.label}>Who paid?</Text>
                    <ChipRow>
                      <Chip label="Me" icon="person" selected={payer === 'me'} onPress={() => setSplitPayer('me')} />
                      {splitWith.map((p) => (
                        <Chip key={p} label={p} icon="person-outline" selected={payer === p} onPress={() => setSplitPayer(p)} />
                      ))}
                    </ChipRow>
                  </>
                ) : null}
              </Card>
            ) : null}
            {type === 'expense' && accName(accountId)?.type === 'credit_card' ? (
              <Card style={{ padding: 12 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>Converted to EMI?</Text>
                    <Text style={styles.itemSub}>The card bill will then include only the monthly instalment.</Text>
                  </View>
                  <Switch value={emiOn} onValueChange={setEmiOn} accessibilityLabel="Converted to EMI" />
                </Row>
                {emiOn ? (
                  <>
                    <ChipRow>
                      {[3, 6, 9, 12, 18, 24].map((m) => (
                        <Chip key={m} label={`${m} months`} selected={emiMonths === m} onPress={() => setEmiMonths(m)} />
                      ))}
                    </ChipRow>
                    <Field label="Interest rate % per year (0 for no-cost EMI)" value={emiRate} onChangeText={setEmiRate} keyboardType="decimal-pad" />
                    {amt > 0 ? (
                      <Text style={[styles.insightText, { color: colors.success, fontWeight: '700' }]}>
                        {money(emiAmount(amt, parseNum(emiRate) || 0, emiMonths))} × {emiMonths} months
                        {(parseNum(emiRate) || 0) > 0 ? ` · interest ${money(emiAmount(amt, parseNum(emiRate) || 0, emiMonths) * emiMonths - amt)}` : ''}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </Card>
            ) : null}
            {type === 'expense' ? (
              <>
                <Field label="Item (optional)" value={item} onChangeText={setItem} placeholder="e.g. Washing machine" />
                <DateField label="Warranty until (optional)" value={warranty} onChange={setWarranty} optional quick={false} hint="You’ll be reminded a month before the warranty ends." />
              </>
            ) : null}
          </>
        ) : null}

        {existing ? <Button title={t('Delete')} variant="danger" icon="trash-outline" onPress={remove} /> : null}
      </Screen>

      {low ? (
        <View style={{ backgroundColor: colors.warningSoft, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={{ color: colors.warning, fontSize: 13, fontWeight: '700' }}>⚠ {lowText}</Text>
          <Text style={{ color: colors.warning, fontSize: 12 }}>If money came in that isn’t in FamilyFin yet, add it first so the balance stays right.</Text>
        </View>
      ) : null}
      {dip ? (
        <View style={{ backgroundColor: colors.infoSoft, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>☂️ {dipText}</Text>
        </View>
      ) : null}
      {/* Save stays in view: above Android's navigation bar, and on top of the keyboard while typing */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
      <View style={{ flexDirection: 'row', gap: 8, padding: 12, paddingBottom: 16 + insets.bottom, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border }}>
        {simple && type !== 'transfer' ? (
          <View style={{ flex: 1 }}><Button title="Save & add another" variant="secondary" onPress={() => save(true)} /></View>
        ) : null}
        <View style={{ flex: 1 }}><Button title={existing ? 'Save changes' : 'Save'} icon="checkmark" onPress={() => save()} /></View>
      </View>
      </KeyboardStickyView>

      <Sheet
        visible={sheet === 'category'}
        title={t('Category')}
        onClose={() => setSheet(null)}
        items={categories.map((c) => ({ key: c.id, label: c.name, icon: c.icon, color: c.color }))}
        selected={categoryId}
        onPick={pickCategory}
        footer={<Chip label={t('New category')} icon="add" onPress={() => { setSheet(null); router.push(`/categories?kind=${type === 'income' ? 'income' : 'want'}`); }} />}
      />
      <Sheet
        visible={sheet === 'account' || sheet === 'to'}
        title={sheet === 'to' ? t('To') : type === 'transfer' ? 'From' : type === 'income' ? 'Into' : 'Paid with'}
        onClose={() => setSheet(null)}
        items={[
          ...choosable(sheet === 'to' ? toAccountId : accountId, sheet === 'to' ? accountId : undefined).map((a) => ({ key: a.id, label: a.name, icon: ACCOUNT_TYPE_ICON[a.type], sub: cx.fmt(balances[a.id] ?? 0, cx.of(a)) })),
          { key: NEW_ACCOUNT, label: t('Add new account'), icon: 'add-circle', dashed: true },
        ]}
        selected={sheet === 'to' ? toAccountId : accountId}
        onPick={(id) => {
          if (id === NEW_ACCOUNT) { setAwaitNew({ slot: sheet === 'to' ? 'to' : 'account', known: store.accounts.map((a) => a.id) }); router.push('/account-form'); }
          else if (sheet === 'to') {
            setToAccountId(id);
            const to = store.accounts.find((a) => a.id === id);
            if (cx.two && cur === cx.main && cx.of(to) === cx.home && !store.settings.premium)
                ask('Money sent home is Premium', `Record the fee and exchange rate, and see every transfer home with yearly totals and your best rate. You can still save this as a plain transfer.`, [
                  { text: 'Not now', style: 'cancel' },
                  { text: 'See Premium', onPress: () => router.push('/premium') },
                ]);
          }
          else { setAccountId(id); setAccTouched(true); }
          setSheet(null);
        }}
      />
      <Sheet
        visible={sheet === 'member'}
        title="For whom"
        onClose={() => setSheet(null)}
        items={[{ key: '', label: t('Whole family'), icon: 'people-outline' }, ...store.members.map((m) => ({ key: m.id, label: m.name, icon: 'person-outline' })), { key: '__add', label: 'Add person', icon: 'add' }]}
        selected={memberId}
        onPick={(id) => { if (id === '__add') setAddingPerson(true); else setMemberId(id); setSheet(null); }}
      />
      <Modal
        visible={!!done}
        transparent
        animationType="fade"
        onShow={() => Animated.spring(pop, { toValue: 1, friction: 4, tension: 80, useNativeDriver: true }).start()}
        onRequestClose={() => router.back()}
      >
        {done ? (
          <View style={{ flex: 1, backgroundColor: '#000a', justifyContent: 'center', padding: 24 }}>
            <View style={{ borderRadius: 26, overflow: 'hidden' }}>
              <GradientBg id="donebg" colors={TYPE_GRADIENT[done.type]} />
              <View pointerEvents="none" style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: '#ffffff12', top: -90, right: -70 }} />
              <View style={{ padding: 22, alignItems: 'center', gap: 10 }}>
                <Animated.View style={{ transform: [{ scale: pop }], width: 84, height: 84, borderRadius: 42, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={done.cat?.icon ?? 'checkmark'} size={38} color={done.cat?.color ?? TYPE_GRADIENT[done.type][0]} />
                  <View style={{ position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: '#14915F', borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="checkmark" size={16} color="#fff" />
                  </View>
                </Animated.View>
                <Text style={{ color: '#ffffffcc', fontSize: 14 }}>{done.type === 'income' ? 'Income added' : done.type === 'transfer' ? 'Transfer saved' : 'Expense saved'}</Text>
                <Text style={{ color: '#fff', fontSize: 38, fontWeight: '800', letterSpacing: -1 }}>{money(done.amount)}</Text>
                {done.cat ? (
                  <View style={{ backgroundColor: '#ffffff26', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
                    <Text style={{ color: '#fff', fontWeight: '700' }}>{done.cat.name}</Text>
                  </View>
                ) : null}
                {done.alert ? (
                  <View style={{ alignSelf: 'stretch', backgroundColor: done.alert === 100 ? '#C2414F' : '#B9860F', borderRadius: 16, padding: 12, gap: 2 }}>
                    <Text style={{ color: '#fff', fontWeight: '900', textAlign: 'center' }}>{done.alert === 100 ? `⚠️ ${done.cat?.name ?? 'This'} is over budget (${done.pct}%)` : `⚠️ ${done.pct}% of the ${done.cat?.name ?? ''} budget used`}</Text>
                    <Text style={{ color: '#ffffffd9', fontSize: 12, textAlign: 'center' }}>{done.alert === 100 ? `You’re ${money(-(done.left ?? 0))} over for this cycle.` : `Only ${money(done.left ?? 0)} left for the rest of the cycle.`}</Text>
                  </View>
                ) : null}
                <View style={{ alignSelf: 'stretch', backgroundColor: '#00000026', borderRadius: 16, padding: 12, gap: 8, marginTop: 4 }}>
                  {done.streak >= 2 ? <Text style={{ color: '#FFD978', fontWeight: '800', textAlign: 'center' }}>🔥 {done.streak}-day streak of keeping track. Keep going!</Text> : <Text style={{ color: '#FFD978', fontWeight: '800', textAlign: 'center' }}>✨ Great start. Log daily to build a streak</Text>}
                  {!store.settings.premium && done.streak >= 7 && done.streak % 7 === 0 ? (
                    <Pressable onPress={() => { setDone(null); router.replace('/premium'); }} accessibilityRole="button">
                      <Text style={{ color: '#FFD978', textAlign: 'center', fontSize: 13 }}>{done.streak} days in a row! You’re a pro. <Text style={{ fontWeight: '900', textDecorationLine: 'underline' }}>💎 Try Premium free for 7 days</Text></Text>
                    </Pressable>
                  ) : null}
                  {done.type === 'expense' ? <Text style={{ color: '#fff', textAlign: 'center' }}>Spent today: <Text style={{ fontWeight: '800' }}>{money(done.today)}</Text></Text> : null}
                  {done.left !== null && !done.alert ? (
                    <Text style={{ color: done.left < 0 ? '#FFB4A8' : '#7EE3B5', fontWeight: '700', textAlign: 'center' }}>
                      {done.left < 0 ? `${money(-done.left)} over the ${done.cat?.name ?? ''} budget` : `${money(done.left)} left in ${done.cat?.name ?? 'this'} budget`}
                    </Text>
                  ) : null}
                </View>
                <Row style={{ gap: 8, alignSelf: 'stretch', marginTop: 4 }}>
                  <Pressable onPress={() => { setDone(null); setAmount(''); setMerchant(''); setNote(''); setItem(''); setPhoto(''); setWarranty(''); setSplitWith([]); setCategoryId(''); setCatTouched(false); setCatAuto(false); }} accessibilityRole="button" style={{ flex: 1, paddingVertical: 12, borderRadius: 14, backgroundColor: '#ffffff26', alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>Add another</Text>
                  </Pressable>
                  <Pressable onPress={() => { setDone(null); router.back(); }} accessibilityRole="button" style={{ flex: 1, paddingVertical: 12, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center' }}>
                    <Text style={{ color: TYPE_GRADIENT[done.type][0], fontWeight: '800' }}>Done</Text>
                  </Pressable>
                </Row>
              </View>
            </View>
          </View>
        ) : null}
      </Modal>
      <Modal visible={viewPhoto} transparent animationType="fade" onRequestClose={() => setViewPhoto(false)}>
        <Pressable noFeedback style={{ flex: 1, backgroundColor: '#000d', justifyContent: 'center' }} onPress={() => setViewPhoto(false)} accessibilityLabel="Close photo">
          {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: '85%' }} resizeMode="contain" /> : null}
        </Pressable>
      </Modal>
    </View>
  );
}

// Hero colours per type, same as the Home tiles (Expenses red, Income green, transfers blue).
// Deep, rich colours per type: wine, emerald, and the app's navy-teal.
const TYPE_GRADIENT: Record<TxnType, string[]> = { expense: ['#3A0F1F', '#7A1F3A', '#A8324E'], income: ['#053B2E', '#0B6E4F', '#0E8A7A'], transfer: ['#1B1F5E', '#0E4D64', '#0B6E4F'] };
const smallLabel = { color: colors.muted, fontSize: 12, fontWeight: '500' as const };
// Web shows a focus box around text inputs; phones don't. Hide it so the form looks the same everywhere.
const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as object;
const rowStyle = (first: boolean) => ({ flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: first ? 0 : 1, borderTopColor: colors.border });

/** Soft tinted tile with the icon in its colour, as in the Transactions list. */
function Tile({ icon, color }: { icon: string; color: string }) {
  return (
    <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: color + (isDark ? '2e' : '1f') }}>
      <Icon name={icon} size={18} color={color} />
    </View>
  );
}

/** Highlighted shortcut (Scan bill, Say it): gold edge, hero-coloured icon that gently breathes. */
function QuickWay({ icon, title, sub, onPress }: { icon: string; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.card, borderWidth: 1.5, borderColor: '#E5C46A', borderRadius: 16, padding: 9, shadowColor: '#C9A54C', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 }}>
      <Breathe>
        <View style={{ width: 38, height: 38, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <GradientBg id={`qw${icon}`} colors={isDark ? ['#FFD978', '#F5B841'] : undefined} />
          <Icon name={icon} size={20} color={isDark ? '#0C1222' : '#FFD978'} />
        </View>
      </Breathe>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '900', fontSize: 14 }}>{title}</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }} numberOfLines={2}>{sub}</Text>
      </View>
    </Pressable>
  );
}

/** One line of the form: icon tile, small label above the current choice; tap to change. */
function FormRow({ label, value, icon, color, badge, account, onPress }: { label: string; value: string; icon: string; color: string; badge?: string; account?: Account; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. Change`} style={rowStyle(false)}>
      {account && (bankOf(account) || account.logo?.uri) ? <BankBadge bank={bankOf(account)} uri={account.logo?.uri} size={36} /> : <Tile icon={icon} color={color} />}
      <View style={{ flex: 1 }}>
        <Text style={smallLabel}>{label}</Text>
        <Text style={{ color: value.startsWith('Pick') || value === 'Choose' ? colors.muted : colors.text, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>{value}</Text>
      </View>
      {badge ? (
        <View style={{ backgroundColor: colors.successSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, flexDirection: 'row', gap: 3, alignItems: 'center' }}>
          <Icon name="sparkles" size={11} color={colors.success} />
          <Text style={{ color: colors.success, fontSize: 11, fontWeight: '800' }}>{badge}</Text>
        </View>
      ) : null}
      <Icon name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  );
}

/** Bottom sheet with a 3-column grid of choices. */
const NEW_ACCOUNT = '__new_account';

function Sheet({ visible, title, items, selected, onPick, onClose, footer }: { visible: boolean; title: string; items: { key: string; label: string; icon: string; color?: string; sub?: string; dashed?: boolean }[]; selected: string; onPick: (key: string) => void; onClose: () => void; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable noFeedback style={{ flex: 1, backgroundColor: '#0007' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '75%', paddingBottom: 16 + insets.bottom }}>
        <Row style={{ justifyContent: 'space-between', padding: 16, paddingBottom: 8 }}>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={24} />
          </Pressable>
        </Row>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, gap: 8 }}>
          {items.map((x) => {
            const on = x.key === selected;
            return (
              <Pressable key={x.key || 'none'} onPress={() => onPick(x.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ width: '31.5%', minHeight: 78, borderRadius: 14, borderWidth: 1.5, borderStyle: x.dashed ? 'dashed' : 'solid', borderColor: on || x.dashed ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.bg, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 4 }}>
                <Icon name={x.icon} size={20} color={x.color ?? colors.primary} />
                <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{x.label}</Text>
                {x.sub ? <Text style={{ color: colors.muted, fontSize: 10 }} numberOfLines={1}>{x.sub}</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        {footer ? <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>{footer}</View> : null}
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A loan EMI is one entry: the bar and lines show the principal (reduces the loan) and interest (spending) inside it. */
function EmiInside({ interest, amount, loanName, money }: { interest: number; amount: number; loanName: string; money: (n: number) => string }) {
  return (
    <Card style={{ padding: 12, gap: 6 }}>
      <Text style={styles.itemTitle}>Inside this EMI</Text>
      {interest > 0 ? (
        <>
          <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.border }}>
            <View style={{ flex: amount - interest, backgroundColor: colors.primary }} />
            <View style={{ flex: interest, backgroundColor: colors.warning }} />
          </View>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={styles.itemSub}>Principal (reduces {loanName})</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>{money(amount - interest)}</Text>
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={styles.itemSub}>Interest (counted as spending)</Text>
            <Text style={{ color: colors.text, fontWeight: '800' }}>{money(interest)}</Text>
          </Row>
        </>
      ) : (
        <Text style={styles.itemSub}>All {money(amount)} reduces {loanName}. Add the interest rate to the EMI to see the interest inside it.</Text>
      )}
    </Card>
  );
}
