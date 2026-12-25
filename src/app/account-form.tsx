import { parseNum } from '../logic/money';
import { DateField } from '../components/DateField';
import { ask } from '../components/Dialog';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Switch } from '../components/Switch';
import { Pressable } from '../components/Tap';
import { Button, Card, Chip, ChipRow, Field, Icon, ProgressBar, Row, Screen, styles } from '../components/ui';
import { ACCOUNT_GROUP_OF, ACCOUNT_GROUPS, ACCOUNT_TYPE_ICON, ACCOUNT_TYPE_LABEL, INVEST_OPTIONS, investOption, isLiability } from '../logic/balances';
import { accountLimitReached, FREE_PER_CATEGORY, limitLabel } from '../logic/region';
import { cardCycleInfo, cardEmiForForm, cardEmiFromBank, dueDateFor, emiBlocked, interestFreeDays, lastStatementDate, splitOpening } from '../logic/creditCard';
import { addDays, addMonths, clampedDate, formatDate, parseDate, toISODate } from '../logic/dates';
import { emiAmount, emiStatus, loanEmiOf, loanFromStart, loanOutstanding, monthsToClear } from '../logic/emi';
import { useBalances, useCurrencies } from '../store/hooks';
import { CurrencyPick } from '../components/CurrencyBits';
import { InvestDetails, invFrom, KIND_FORM, type Inv } from '../components/InvestDetails';
import { maturityOf } from '../logic/invest';
import { storeCur } from '../logic/currencyView';
import type { Account, AccountType, CardFinish, CardNetwork, InvestKind } from '../logic/types';
import { CardFace, cardLook, FINISH_KEYS, FINISHES, NETWORKS } from '../components/CardArt';
import { GradientBg } from '../components/GradientBg';
import { BankBadge } from '../components/BankBadge';
import { bankOf, banksFor, HAS_BANK } from '../logic/banks';
import { deletePhoto, keepPhoto } from '../services/billPhotos';
import { pickImage } from '../services/scanReceipt';
import { defaultPayAccount } from '../logic/payments';
import { useStore } from '../store/useStore';
import { colors } from '../theme';


const validDay = (s: string) => {
  const n = Math.trunc(parseNum(s));
  return n >= 1 && n <= 31 ? n : undefined;
};

/** A new SIP starts from its next debit day: one whose day has passed this month starts next month. */

export default function AccountForm() {
  const params = useLocalSearchParams<{ id?: string; type?: AccountType; name?: string; balance?: string }>();
  const store = useStore();
  const existing = params.id ? store.accounts.find((a) => a.id === params.id) : undefined;

  const [type, setType] = useState<AccountType>(existing?.type ?? params.type ?? 'bank');
  const [group, setGroup] = useState(ACCOUNT_GROUP_OF[existing?.type ?? params.type ?? 'bank']);
  const [name, setName] = useState(existing?.name ?? params.name ?? '');
  const isCard = type === 'credit_card';
  const owed = isLiability(type);
  // The field shows today's balance (opening + recorded transactions); saving maps it back to an opening balance
  const balances = useBalances();
  const moved = existing ? (balances[existing.id] ?? existing.openingBalance) - existing.openingBalance : 0;
  // New investment, deposit or gold bought now: the amount comes out of this account as a transfer ('' = already held)
  const [paidFrom, setPaidFrom] = useState('');
  const [balance, setBalance] = useState(() => {
    if (!existing) return params.balance ?? '';
    const now = existing.openingBalance + moved;
    // Owed amounts (and a chit after its payout) are shown as a positive amount
    return String(isLiability(existing.type) ? Math.max(0, -now) : existing.chitPayout ? Math.abs(now) : now);
  });
  // Credit cards: the owed amount in two parts, so the payment due matches the bank app
  const [cardNow] = useState(() =>
    existing?.type === 'credit_card' && existing.openingSplit ? cardCycleInfo(existing, store.transactions, balances[existing.id] ?? 0, new Date(), store.emis) : undefined,
  );
  const [splitKind, setSplitKind] = useState<'statement' | 'none' | 'paid'>(() =>
    cardNow && existing?.openingSplit && toISODate(cardNow.lastStatement) === existing.openingSplit.on ? existing.openingSplit.kind : 'statement',
  );
  const r2 = (n: number) => String(Math.round(n * 100) / 100);
  const [dueAmt, setDueAmt] = useState(() => (cardNow ? r2(cardNow.amountDue) : existing?.type === 'credit_card' ? balance : ''));
  const [unbilledAmt, setUnbilledAmt] = useState(() => (cardNow ? r2(cardNow.unbilled) : ''));
  // Default: type the total outstanding the bank shows; FamilyFin works out the unbilled part.
  const [byTotal, setByTotal] = useState(true);
  const [totalAmt, setTotalAmt] = useState(() => (existing?.type === 'credit_card' ? r2(Math.max(0, -(balances[existing.id] ?? 0)) + emiBlocked(existing, store.emis, new Date())) : ''));
  // Easy payment plan typed as the bank shows it; becomes (or updates) the card's EMI under EMIs.
  const [eppInit] = useState(() => (existing?.type === 'credit_card' && existing.billingDay ? cardEmiForForm(store.emis, existing.id, existing.billingDay, new Date()) : undefined));
  const [eppOn, setEppOn] = useState(!!eppInit);
  const [eppBal, setEppBal] = useState(eppInit ? r2(eppInit.balance) : '');
  const [eppMonthly, setEppMonthly] = useState(eppInit ? r2(eppInit.plan.monthlyAmount) : '');
  const [eppIn, setEppIn] = useState(eppInit?.inStatement ?? true);
  const [eppTouched, setEppTouched] = useState(false);
  const eppTouch = <T,>(set: (v: T) => void) => (v: T) => { setEppTouched(true); set(v); };
  const [interest, setInterest] = useState(existing?.interestRate ? String(existing.interestRate) : '');
  const [remindCard, setRemindCard] = useState(existing?.remindDaysBefore ?? 5);
  // Loans: the EMI is created (or updated) together with the loan, linked by accountId.
  // Two-currency users: which currency this account is in (new ones start in the currency being viewed)
  const cx = useCurrencies();
  const [cur, setCur] = useState(existing ? cx.of(existing) : cx.view);
  const money = (n: number) => cx.fmt(n, cur);
  const linkedEmi = loanEmiOf(store.emis, existing?.id);
  const [emiInit] = useState(() => (linkedEmi ? emiStatus(linkedEmi, new Date()) : undefined));
  const [emiOn, setEmiOn] = useState(!existing || !!linkedEmi);
  const [emiAmt, setEmiAmt] = useState(linkedEmi ? String(linkedEmi.monthlyAmount) : '');
  const [emiLeft, setEmiLeft] = useState(emiInit ? String(emiInit.remaining) : '');
  const [emiNext, setEmiNext] = useState(emiInit?.next ? toISODate(emiInit.next) : toISODate(addMonths(new Date(), 1)));
  const [emiTouched, setEmiTouched] = useState(false);
  // Loans can be entered as "what's left today" or from the agreement ("how it started")
  const [loanMode, setLoanMode] = useState<'left' | 'start'>('left');
  const [loanAmt, setLoanAmt] = useState(linkedEmi?.principal ? String(linkedEmi.principal) : '');
  const [firstEmi, setFirstEmi] = useState(linkedEmi?.startDate ?? toISODate(new Date()));
  const [tenure, setTenure] = useState(linkedEmi ? String(linkedEmi.totalMonths) : '');
  const touch = <T,>(set: (v: T) => void) => (v: T) => { setEmiTouched(true); set(v); };
  const [maturityDate, setMaturityDate] = useState(existing?.maturityDate ?? '');
  const [maturityAmount, setMaturityAmount] = useState(existing?.maturityAmount ? String(existing.maturityAmount) : '');
  const [investKind, setInvestKind] = useState<InvestKind>(existing?.investKind ?? 'mutual_fund');
  // SIP list being edited; an older single SIP (sipAmount/sipDay) becomes the first row.
  const [sips, setSips] = useState(() =>
    [
      ...(existing?.sipAmount && existing.sipDay ? [{ name: existing.name, amount: existing.sipAmount, day: existing.sipDay, last: existing.sipLast }] : []),
      ...(existing?.sips ?? []),
    ].map((s) => ({ name: s.name, amount: String(s.amount), day: String(s.day), last: s.last })),
  );
  // Investment details by kind (platform, invested, scheme, chit…)
  const [inv, setInv] = useState<Inv>(() => invFrom(existing));
  const setI = (patch: Partial<Inv>) => setInv((x) => ({ ...x, ...patch }));
  const kindForm = KIND_FORM[investKind];
  // Chit funds and pensions (EPF/NPS) aren't bought in one go from a bank account
  const canBuyNow = !existing && (type === 'deposit' || type === 'gold' || (type === 'investment' && !['chit', 'epf', 'nps'].includes(investKind)));
  const payFromAccounts = store.accounts.filter((a) => !a.archived && ['cash', 'bank', 'wallet'].includes(a.type));
  const setSip = (i: number, patch: Partial<(typeof sips)[number]>) => setSips((l) => l.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  // Opened from Investments (or editing one): only investment choices, no loans or cards.
  const investOnly = group === 'investment' && (params.type === 'investment' || !!existing);
  const [prop, setProp] = useState({
    kind: existing?.property?.kind ?? 'flat',
    address: existing?.property?.address ?? '',
    docNumber: existing?.property?.docNumber ?? '',
    purchasePrice: existing?.property?.purchasePrice ? String(existing.property.purchasePrice) : '',
    purchaseDate: existing?.property?.purchaseDate ?? '',
    owners: existing?.property?.owners ?? '',
  });
  const [logo, setLogo] = useState(existing?.logo);
  const [logoOpen, setLogoOpen] = useState(false);
  const showLogo = (HAS_BANK as readonly string[]).includes(type);
  const guessed = bankOf({ name, logo });
  const ownImage = async () => {
    try {
      const uri = await pickImage('library');
      if (!uri) return;
      if (logo?.uri) deletePhoto(logo.uri);
      setLogo({ uri: await keepPhoto(uri) });
      setLogoOpen(false);
    } catch (e) {
      ask('Could not add the image', e instanceof Error ? e.message : String(e));
    }
  };
  const [goldGrams, setGoldGrams] = useState(existing?.goldGrams ? String(existing.goldGrams) : '');
  const [points, setPoints] = useState(existing?.rewardPoints ? String(existing.rewardPoints) : '');
  const [pointValue, setPointValue] = useState(existing?.pointValue ? String(existing.pointValue) : '');
  const [limit, setLimit] = useState(existing?.creditLimit ? String(existing.creditLimit) : '');
  const [billingDay, setBillingDay] = useState(existing?.billingDay ? String(existing.billingDay) : '');
  const [dueDay, setDueDay] = useState(existing?.dueDay ? String(existing.dueDay) : '');
  const [reward, setReward] = useState(existing?.rewardRate ? String(existing.rewardRate) : '');
  const [network, setNetwork] = useState<CardNetwork | undefined>(existing?.cardNetwork);
  const [finish, setFinish] = useState<CardFinish | undefined>(existing?.cardFinish);
  const [cardName, setCardName] = useState(existing?.cardName ?? '');
  // Position among credit cards, so a card without a finish gets the same one as on the Cards tab
  const cardList = store.accounts.filter((a) => a.type === 'credit_card' && !a.archived);
  const cardIndex = existing ? Math.max(0, cardList.findIndex((a) => a.id === existing.id)) : cardList.length;
  const [linkedBankId, setLinkedBankId] = useState(existing?.linkedBankId ?? '');
  const banks = store.accounts.filter((a) => a.type === 'bank' && !a.archived && cx.of(a) === cur);

  const bd = validDay(billingDay);
  const dd = validDay(dueDay);
  const lastSt = bd ? lastStatementDate(new Date(), bd) : undefined;
  const nextSt = lastSt && bd ? clampedDate(lastSt.getFullYear(), lastSt.getMonth() + 1, bd) : undefined;
  const epp = isCard && eppOn && lastSt && nextSt ? cardEmiFromBank(parseNum(eppBal) || 0, parseNum(eppMonthly) || 0, splitKind !== 'none' && eppIn, lastSt, nextSt) : null;
  const cardDueNow = splitKind === 'statement' ? parseNum(dueAmt) || 0 : 0;
  const unbilledWorked = Math.round(((parseNum(totalAmt) || 0) - cardDueNow - (epp?.toBill ?? 0)) * 100) / 100;
  let preview: string | null = null;
  if (isCard && bd && dd) {
    const now = new Date();
    const best = addDays(clampedDate(now.getFullYear(), now.getMonth(), bd), 1);
    preview = `Buying on the day after your bill (e.g. ${best.toLocaleDateString('en', { day: 'numeric', month: 'short' })}) gives ${interestFreeDays(best, bd, dd)} interest-free days. Buying on the bill day gives only ${interestFreeDays(clampedDate(now.getFullYear(), now.getMonth(), bd), bd, dd)}.`;
  }

  const startMode = type === 'loan' && emiOn && loanMode === 'start';
  const started = (() => {
    const p = parseNum(loanAmt) || 0;
    const n = Math.trunc(parseNum(tenure)) || 0;
    const rate = parseNum(interest) || 0;
    const auto = p > 0 && n > 0 ? emiAmount(p, rate, n) : 0;
    const monthly = parseNum(emiAmt) || auto;
    return { p, n, rate, auto, monthly, s: n > 0 && monthly > 0 ? loanFromStart(monthly, rate, n, firstEmi, new Date()) : undefined };
  })();
  const loanEmi = (() => {
    if (startMode) {
      const { rate, auto, monthly, s } = started;
      const left = s?.left ?? 0;
      const out = s?.owed ?? 0;
      return { out, outAuto: out, rate, left, auto, monthly, total: monthly * left, interest: s?.interestLeft ?? 0 };
    }
    const typed = parseNum(balance) || 0;
    const rate = parseNum(interest) || 0;
    const left = Math.trunc(parseNum(emiLeft)) || 0;
    const auto = typed > 0 && left > 0 ? emiAmount(typed, rate, left) : 0;
    const monthly = parseNum(emiAmt) || auto;
    // No amount typed: work out what's still owed from the EMI, so the loan balance isn't 0
    const outAuto = !typed && monthly > 0 && left > 0 ? loanOutstanding(monthly, rate, left) : 0;
    const out = typed || outAuto;
    return { out, outAuto, rate, left, auto, monthly, total: monthly * left, interest: Math.max(0, monthly * left - out) };
  })();
  // "What's left today": typed amount, EMI and EMIs left must agree at the rate given
  const mismatch = (() => {
    const typed = parseNum(balance) || 0;
    const monthly = parseNum(emiAmt) || 0;
    if (type !== 'loan' || !emiOn || startMode || !typed || !monthly || !loanEmi.left || !loanEmi.rate) return undefined;
    const owe = loanOutstanding(monthly, loanEmi.rate, loanEmi.left);
    if (Math.abs(owe - typed) <= typed * 0.03) return undefined;
    return { owe, months: monthsToClear(typed, monthly, loanEmi.rate) };
  })();
  // Only the fields this kind of investment uses; the rest are cleared
  const investPayload = (): Partial<Account> => {
    const n = (x: string) => parseNum(x) || undefined;
    const t = (x: string) => x.trim() || undefined;
    const k = investKind;
    return {
      invested: kindForm.gain ? n(inv.invested) : undefined,
      platform: ['mutual_fund', 'stocks', 'foreign_stocks', 'chit', 'crypto'].includes(k) || (k === 'nps' && inv.sub === 'pension') ? t(inv.platform) : undefined,
      ref4: ['stocks', 'epf', 'nps'].includes(k) ? t(inv.ref4) : undefined,
      sub: ['govt_scheme', 'epf', 'nps', 'other'].includes(k) ? t(inv.sub) : undefined,
      openedOn: ['bonds', 'ppf', 'govt_scheme', 'epf', 'chit'].includes(k) ? t(inv.openedOn) : undefined,
      forWho: k === 'govt_scheme' && inv.sub === 'ssy' ? t(inv.forWho) : undefined,
      employeeShare: k === 'epf' ? n(inv.employeeShare) : undefined,
      employerShare: k === 'epf' && inv.sub !== 'gratuity' ? n(inv.employerShare) : undefined,
      chitValue: k === 'chit' ? n(inv.chitValue) : undefined,
      chitMonths: k === 'chit' ? n(inv.chitMonths) : undefined,
      chitPayout: k === 'chit' ? n(inv.chitPayout) : undefined,
      payoutEvery: k === 'bonds' ? n(inv.payoutEvery) : undefined,
      updateEvery: kindForm.update ? n(inv.updateEvery) : undefined,
      valueOn: kindForm.update ? toISODate(new Date()) : undefined,
      heldIn: k === 'foreign_stocks' ? t(inv.heldIn) : undefined,
      vests: k === 'foreign_stocks' && inv.vests.some((x) => x.date) ? inv.vests.filter((x) => x.date).map((x) => ({ date: x.date, note: x.note.trim() || undefined })) : undefined,
      note: k === 'other' ? t(inv.note) : undefined,
    };
  };
  const save = () => {
    if (!name.trim()) return ask('Give the account a name');
    if (!existing && accountLimitReached(store.accounts, type, store.settings.premium)) {
      return ask(
        'Free plan limit reached',
        `The free plan includes ${FREE_PER_CATEGORY} ${limitLabel(type)}. Upgrade to Premium for unlimited accounts in every category.`,
        [{ text: 'Not now', style: 'cancel' }, { text: 'See Premium', onPress: () => router.push('/premium') }],
      );
    }
    if (isCard && (!bd || !dd)) return ask('Billing date needed', 'Enter the day of month your card statement is generated and the day the payment is due (1–31). You can find both on your card statement.');
    if (startMode && (!started.p || !started.n)) return ask('Loan details needed', 'Enter the loan amount and its tenure in months, from your loan agreement.');
    if (isCard && eppOn && !epp) return ask('EMI details needed', 'Enter the EMI balance and the monthly instalment from your bank app, or turn off “Easy payment plan / EMI”.');
    if (isCard && byTotal && unbilledWorked < 0) return ask('Check the amounts', 'Total outstanding is less than the payment due plus the EMI still to bill. Copy all three from the same screen of your bank app.');
    const cardDue = cardDueNow;
    const cardUnbilled = byTotal ? unbilledWorked : parseNum(unbilledAmt) || 0;
    const amt = isCard ? cardDue + cardUnbilled : startMode ? loanEmi.out : parseNum(balance) || (type === 'loan' && emiOn ? loanEmi.outAuto : 0);
    const payload = {
      name: name.trim(),
      type,
      currency: storeCur(cur, cx.settings),
      openingBalance: (owed || (type === 'investment' && investKind === 'chit' && parseNum(inv.chitPayout)) ? -Math.abs(amt) : amt) - moved,
      interestRate: type === 'loan' || type === 'deposit' || type === 'investment' || isCard ? parseNum(interest) || undefined : undefined,
      // PPF and govt schemes: maturity worked out from the opening date; bonds / other: as typed
      maturityDate:
        type === 'deposit' || (type === 'investment' && (investKind === 'bonds' || investKind === 'other'))
          ? maturityDate || undefined
          : type === 'investment' && maturityOf({ investKind, sub: inv.sub, openedOn: inv.openedOn || undefined })
            ? toISODate(maturityOf({ investKind, sub: inv.sub, openedOn: inv.openedOn })!)
            : undefined,
      property:
        type === 'property'
          ? {
              kind: prop.kind as NonNullable<Account['property']>['kind'],
              address: prop.address.trim() || undefined,
              docNumber: prop.docNumber.trim() || undefined,
              purchasePrice: parseNum(prop.purchasePrice) || undefined,
              purchaseDate: prop.purchaseDate || undefined,
              owners: prop.owners.trim() || undefined,
            }
          : undefined,
      maturityAmount: type === 'deposit' || (type === 'investment' && (investKind === 'bonds' || investKind === 'other')) ? parseNum(maturityAmount) || undefined : undefined,
      ...(type === 'investment' ? investPayload() : {}),
      investKind: type === 'investment' ? investKind : undefined,
      sips: type === 'investment' ? sips.map((s) => ({ name: s.name.trim() || name.trim(), amount: parseNum(s.amount) || 0, day: validDay(s.day) ?? 0, last: s.last })).filter((s) => s.amount > 0 && s.day > 0) : undefined,
      sipAmount: undefined,
      sipDay: undefined,
      sipLast: undefined,
      goldGrams: type === 'gold' ? parseNum(goldGrams) || undefined : undefined,
      rewardPoints: isCard ? parseNum(points) || undefined : undefined,
      pointValue: isCard ? parseNum(pointValue) || undefined : undefined,
      remindDaysBefore: isCard ? remindCard : undefined,
      creditLimit: isCard ? parseNum(limit) || undefined : undefined,
      billingDay: isCard ? bd : undefined,
      dueDay: isCard ? dd : undefined,
      openingSplit: isCard ? splitOpening({ ...(existing ?? ({} as Account)), id: existing?.id ?? '', billingDay: bd }, store.transactions, store.emis, new Date(), splitKind, cardDue, cardUnbilled) : undefined,
      rewardRate: isCard ? parseNum(reward) || undefined : undefined,
      cardNetwork: isCard ? network : undefined,
      cardFinish: isCard ? finish : undefined,
      cardName: isCard ? cardName.trim() || undefined : undefined,
      linkedBankId: type === 'debit_card' ? linkedBankId || undefined : undefined,
      logo: showLogo ? logo : undefined,
    };
    const buyNow = !existing && canBuyNow && paidFrom && amt > 0;
    if (buyNow) {
      payload.openingBalance = 0;
      if (type === 'investment' && kindForm.gain && !payload.invested) payload.invested = amt;
    }
    let id = existing?.id;
    if (existing) store.updateAccount(existing.id, payload);
    else id = store.addAccount(payload);
    if (buyNow && id) store.addTransaction({ type: 'transfer', amount: amt, date: toISODate(new Date()), accountId: paidFrom, toAccountId: id, note: `Invested in ${name.trim()}` });
    // Card easy payment plan: created, updated only when its fields changed (so its dates stay), or removed when switched off.
    if (isCard && epp && (!eppInit || eppTouched)) {
      store.saveEmi({
        id: eppInit?.plan.id,
        name: eppInit?.plan.name ?? `Easy payment plan · ${name.trim()}`,
        kind: 'card_emi',
        accountId: id,
        principal: eppInit?.plan.principal ?? Math.round(epp.totalMonths * (parseNum(eppMonthly) || 0) * 100) / 100,
        monthlyAmount: parseNum(eppMonthly) || 0,
        totalMonths: epp.totalMonths,
        startDate: epp.startDate,
        billedFrom: epp.billedFrom,
        interestRate: eppInit?.plan.interestRate ?? 0,
        remindDaysBefore: eppInit?.plan.remindDaysBefore ?? 3,
      });
    } else if (isCard && !eppOn && eppInit) store.deleteEmi(eppInit.plan.id);
    // Only (re)write the EMI when it's new or its fields were changed, so its paid history stays.
    if (type === 'loan' && emiOn && loanEmi.monthly > 0 && loanEmi.left > 0 && (!linkedEmi || emiTouched)) {
      store.saveEmi({
        id: linkedEmi?.id,
        name: name.trim(),
        kind: 'loan_emi',
        accountId: id,
        monthlyAmount: loanEmi.monthly,
        // From the agreement: the full schedule, with EMIs before today marked paid (a later marked payment is kept)
        ...(startMode
          ? {
              principal: started.p,
              totalMonths: started.n,
              startDate: firstEmi,
              lastPaid: [linkedEmi?.lastPaid, started.s?.lastPaid].filter(Boolean).sort().pop(),
            }
          : { principal: amt, totalMonths: loanEmi.left, startDate: emiNext }),
        interestRate: loanEmi.rate || undefined,
        remindDaysBefore: linkedEmi?.remindDaysBefore ?? 3,
        // New loan EMIs default to auto-debit from the main bank (a reminder; marked paid by hand)
        ...(linkedEmi ? {} : { autoDebitFrom: toISODate(new Date()), payFromId: defaultPayAccount(store.accounts) }),
      });
    }
    router.back();
  };

  const remove = () =>
    ask('Remove account?', 'Accounts with transactions are archived so your history stays correct.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { store.deleteAccount(existing!.id); router.back(); } },
    ]);

  return (
    <Screen>
      {!investOnly ? (
        <>
          <Text style={styles.label}>Category</Text>
          <ChipRow>
            {ACCOUNT_GROUPS.map((g) => (
              <Chip key={g.key} label={g.label} icon={g.icon} selected={group === g.key} onPress={() => { setGroup(g.key); setType(g.types[0]); }} />
            ))}
          </ChipRow>
        </>
      ) : null}
      {group === 'investment' ? (
        <>
          <Text style={styles.label}>Type of investment</Text>
          <ChipRow>
            {INVEST_OPTIONS.map((o) => (
              <Chip key={o.key} label={o.label} icon={o.icon} selected={investOption({ type, investKind })?.key === o.key} onPress={() => {
                  setType(o.type);
                  if (o.kind) setInvestKind(o.kind);
                  // PPF, EPF, NPS, govt schemes and chits are Indian: start in INR for UAE + India users
                  if (!existing && o.kind && KIND_FORM[o.kind].india && cx.home === 'INR') setCur('INR');
                }} color={colors.info} />
            ))}
          </ChipRow>
        </>
      ) : (ACCOUNT_GROUPS.find((g) => g.key === group)?.types.length ?? 0) > 1 ? (
        <>
          <Text style={styles.label}>Type</Text>
          <ChipRow>
            {ACCOUNT_GROUPS.find((g) => g.key === group)!.types.map((t) => (
              <Chip key={t} label={ACCOUNT_TYPE_LABEL[t]} icon={ACCOUNT_TYPE_ICON[t]} selected={type === t} onPress={() => setType(t)} color={colors.info} />
            ))}
          </ChipRow>
        </>
      ) : null}
      <Field label="Name" value={name} onChangeText={setName} placeholder={isCard ? 'e.g. HDFC Millennia' : group === 'investment' ? 'e.g. Groww, Zerodha, HDFC MF' : 'e.g. SBI Savings'} />
      <CurrencyPick label="Where is this account?" value={cur} onChange={setCur} />

      {showLogo ? (
        <Card style={{ gap: 12 }}>
          <Pressable onPress={() => setLogoOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={`Bank logo: ${guessed?.name ?? (logo?.uri ? 'your image' : 'none')}. Change`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {guessed || logo?.uri ? <BankBadge bank={guessed} uri={logo?.uri} size={44} /> : (
              <View style={{ width: 44, height: 44, borderRadius: 13, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}><Icon name="business-outline" color={colors.muted} /></View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{guessed?.name ?? (logo?.uri ? 'Your own image' : 'Bank logo')}</Text>
              <Text style={styles.hint}>{guessed && !logo ? 'Picked from the name. Tap to change.' : 'Pick your bank, or use your own image'}</Text>
            </View>
            <Icon name={logoOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Pressable>
          {logoOpen ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {banksFor(store.settings.currencyCode).map((b) => (
                  <Pressable key={b.key} onPress={() => { setLogo({ bank: b.key }); setLogoOpen(false); }} accessibilityRole="button" accessibilityLabel={b.name} accessibilityState={{ selected: guessed?.key === b.key }} style={{ width: 62, alignItems: 'center', gap: 4, padding: 4, borderRadius: 12, borderWidth: 2, borderColor: guessed?.key === b.key ? colors.primary : 'transparent' }}>
                    <BankBadge bank={b} size={40} />
                    <Text style={{ fontSize: 10, color: colors.muted, textAlign: 'center' }} numberOfLines={2}>{b.name.replace(/ Bank$/, '')}</Text>
                  </Pressable>
                ))}
              </View>
              <Row style={{ gap: 8, flexWrap: 'wrap' }}>
                <Chip label="Use my own image" icon="image-outline" onPress={ownImage} />
                <Chip label="No logo" icon="close" onPress={() => { if (logo?.uri) deletePhoto(logo.uri); setLogo({}); setLogoOpen(false); }} />
              </Row>
              <Text style={styles.hint}>Bank not listed? Save its logo or a screenshot to your gallery and use it as your own image.</Text>
            </>
          ) : null}
        </Card>
      ) : null}


      {type === 'debit_card' ? (
        <>
          <Text style={styles.label}>Linked bank account</Text>
          <ChipRow>
            <Chip label="Not linked" selected={!linkedBankId} onPress={() => setLinkedBankId('')} />
            {banks.map((b) => (
              <Chip key={b.id} label={b.name} selected={linkedBankId === b.id} onPress={() => setLinkedBankId(b.id)} />
            ))}
          </ChipRow>
          <Text style={styles.hint}>Spends on a linked debit card reduce that bank’s balance – but you still see “debit card” as the payment mode in reports.</Text>
        </>
      ) : null}

      {isCard ? (
        <Card style={{ gap: 12 }}>
          <Text style={styles.itemTitle}>Billing & limit (from your card statement)</Text>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Field label="Statement / billing day" value={billingDay} onChangeText={setBillingDay} keyboardType="number-pad" placeholder="e.g. 5" hint="Day of month (1-31)" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Payment due day" value={dueDay} onChangeText={setDueDay} keyboardType="number-pad" placeholder="e.g. 25" hint="Day of month (1-31)" />
            </View>
          </Row>
          <Field label={'Credit limit' + (cx.two ? ` (${cur})` : '')} value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="e.g. 100000" />
        </Card>
      ) : null}
      {isCard ? (
        <CardOwed
          kind={splitKind}
          setKind={setSplitKind}
          due={dueAmt}
          setDue={setDueAmt}
          unbilled={unbilledAmt}
          setUnbilled={setUnbilledAmt}
          byTotal={byTotal}
          setByTotal={setByTotal}
          total={totalAmt}
          setTotal={setTotalAmt}
          unbilledWorked={unbilledWorked}
          eppOn={eppOn}
          setEppOn={eppTouch(setEppOn)}
          eppBal={eppBal}
          setEppBal={eppTouch(setEppBal)}
          eppMonthly={eppMonthly}
          setEppMonthly={eppTouch(setEppMonthly)}
          eppIn={eppIn}
          setEppIn={eppTouch(setEppIn)}
          epp={epp}
          limit={parseNum(limit) || 0}
          billingDay={bd}
          dueDay={dd}
          suffix={cx.two ? ` (${cur})` : ''}
          money={money}
        />
      ) : null}
      {!isCard && !(type === 'debit_card' && linkedBankId) && !startMode ? (
        <Field
          label={(isCard ? 'Current outstanding amount' : type === 'loan' ? 'Outstanding loan amount' : type === 'property' ? 'Current market value' : type === 'investment' ? (investKind === 'chit' && parseNum(inv.chitPayout) ? 'Still to pay (after payout)' : kindForm.value) : 'Current balance') + (cx.two ? ` (${cur})` : '')}
          value={balance}
          onChangeText={setBalance}
          keyboardType="numbers-and-punctuation"
          placeholder="0"
        />
      ) : null}
      {canBuyNow ? (
        <Card style={{ gap: 8 }}>
          <Text style={styles.itemTitle}>Is this money you’re putting in now?</Text>
          <Chip label="No, I already have it" selected={!paidFrom} onPress={() => setPaidFrom('')} />
          <Text style={styles.hint}>The amount is its value today. No account changes.</Text>
          <Text style={styles.label}>Yes, paid now from</Text>
          <ChipRow>
            {payFromAccounts.map((a) => (
              <Chip key={a.id} label={a.name} selected={paidFrom === a.id} onPress={() => setPaidFrom(a.id)} />
            ))}
          </ChipRow>
          {paidFrom && parseNum(balance) > 0 ? (
            <Text style={[styles.hint, { color: colors.success, fontWeight: '700' }]}>
              ✓ Records a transfer: {payFromAccounts.find((a) => a.id === paidFrom)?.name} → {name.trim() || 'this investment'} · {money(parseNum(balance))} today. That account goes down, this one goes up, net worth stays the same.
            </Text>
          ) : null}
        </Card>
      ) : null}

      {type === 'deposit' ? (
        <Card>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Interest % / year" value={interest} onChangeText={setInterest} keyboardType="decimal-pad" /></View>
            <View style={{ flex: 1 }}><Field label="Maturity amount" value={maturityAmount} onChangeText={setMaturityAmount} keyboardType="decimal-pad" /></View>
          </Row>
          <DateField label="Maturity date" value={maturityDate} onChange={setMaturityDate} optional quick={false} hint="You’ll be reminded 15 days before, to decide whether to renew." />
        </Card>
      ) : null}
      {type === 'investment' ? (
        <InvestDetails
          kind={investKind}
          v={inv}
          set={setI}
          value={balance}
          setValue={setBalance}
          rate={interest}
          setRate={setInterest}
          maturityDate={maturityDate}
          setMaturityDate={setMaturityDate}
          maturityAmount={maturityAmount}
          setMaturityAmount={setMaturityAmount}
          monthly={sips.reduce((t, x) => t + (parseNum(x.amount) || 0), 0)}
          accountId={existing?.id}
          txns={store.transactions}
          money={money}
          main={cur}
        />
      ) : null}
      {type === 'investment' && (kindForm.monthly || sips.length) ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.itemTitle}>{kindForm.monthly ?? 'Monthly SIPs'}{sips.length > 1 ? ` · ${sips.length}` : ''}</Text>
          <Text style={styles.hint}>{kindForm.monthlyHint ?? 'A reminder the day before; mark it done on the Actions tab.'}</Text>
          {sips.map((s, i) => (
            <View key={i} style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Row>
                <View style={{ flex: 1 }}><Field label={investKind === 'mutual_fund' ? `SIP ${i + 1} – fund or plan` : 'Name'} value={s.name} onChangeText={(v) => setSip(i, { name: v })} placeholder={investKind === 'mutual_fund' ? 'e.g. Nifty 50 index fund' : name || 'e.g. Monthly deposit'} /></View>
                <Icon name="close-circle" color={colors.danger} />
                <Text style={{ color: colors.danger, fontWeight: '700' }} onPress={() => setSips((l) => l.filter((_, j) => j !== i))} accessibilityRole="button">Remove</Text>
              </Row>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}><Field label="Amount each month" value={s.amount} onChangeText={(v) => setSip(i, { amount: v })} keyboardType="decimal-pad" placeholder="0" /></View>
                <View style={{ flex: 1 }}><Field label="Day of month" value={s.day} onChangeText={(v) => setSip(i, { day: v })} keyboardType="number-pad" placeholder="1-31" /></View>
              </Row>
            </View>
          ))}
          {investKind === 'mutual_fund' || !sips.length ? (
            <Button title={investKind !== 'mutual_fund' ? 'Add' : sips.length ? 'Add another SIP' : 'Add a SIP'} variant="secondary" icon="add" onPress={() => setSips((l) => [...l, { name: '', amount: '', day: '', last: undefined }])} />
          ) : null}
        </Card>
      ) : null}
      {type === 'gold' ? (
        <Field label="Weight in grams" value={goldGrams} onChangeText={setGoldGrams} keyboardType="decimal-pad" hint="Value = weight × today’s price. Update it from Investments." />
      ) : null}
      {type === 'loan' ? (
        <Card>
          <Field label="Interest rate % per year" value={interest} onChangeText={touch(setInterest)} keyboardType="decimal-pad" placeholder="e.g. 9.5" />
        </Card>
      ) : null}
      {type === 'loan' ? (
        <Card>
          <Row style={{ alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>EMI for this loan</Text>
              <Text style={styles.hint}>{linkedEmi ? 'Linked to your EMIs. Changes here update it.' : 'Adds it to EMIs with reminders. No need to add it again.'}</Text>
            </View>
            {linkedEmi ? null : <Switch value={emiOn} onValueChange={setEmiOn} accessibilityLabel="EMI for this loan" />}
          </Row>
          {emiOn ? (
            <ChipRow>
              <Chip label="What’s left today" selected={loanMode === 'left'} onPress={() => touch(setLoanMode)('left')} />
              <Chip label="How it started" selected={loanMode === 'start'} onPress={() => touch(setLoanMode)('start')} />
            </ChipRow>
          ) : null}
          {startMode ? (
            <>
              <Text style={styles.hint}>From your loan agreement – the app works out the rest.</Text>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}><Field label={`Loan amount${cx.two ? ` (${cur})` : ''}`} value={loanAmt} onChangeText={touch(setLoanAmt)} keyboardType="decimal-pad" placeholder="e.g. 400000" /></View>
                <View style={{ flex: 1 }}><Field label="Tenure (months)" value={tenure} onChangeText={touch(setTenure)} keyboardType="number-pad" placeholder="e.g. 48" /></View>
              </Row>
              <DateField label="First EMI date" value={firstEmi} onChange={touch(setFirstEmi)} quick={false} />
              <Field label="Monthly EMI" value={emiAmt} onChangeText={touch(setEmiAmt)} keyboardType="decimal-pad" placeholder={started.auto ? String(Math.round(started.auto)) : 'e.g. 12500'} hint={!emiAmt && started.auto ? `Worked out: ${money(started.auto)} – type yours if different` : undefined} />
              {started.s ? (
                <View style={{ gap: 6, padding: 12, borderRadius: 12, backgroundColor: colors.successSoft }}>
                  <Text style={[styles.itemTitle, { color: colors.success }]}>
                    {started.s.done} of {started.n} paid · {money(started.s.owed)} left
                  </Text>
                  <ProgressBar value={started.s.done / started.n} color={colors.success} />
                  <Text style={[styles.hint, { color: colors.success }]}>
                    {started.s.left
                      ? `${started.s.left} EMIs left · next ${formatDate(toISODate(started.s.next!))} · ends ${formatDate(toISODate(started.s.end!))}\nInterest still to pay: ${money(started.s.interestLeft)}`
                      : 'All EMIs are paid – this loan is closed.'}
                  </Text>
                </View>
              ) : null}
            </>
          ) : emiOn ? (
            <>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <Field label="Monthly EMI" value={emiAmt} onChangeText={touch(setEmiAmt)} keyboardType="decimal-pad" placeholder={loanEmi.auto ? String(Math.round(loanEmi.auto)) : 'e.g. 12500'} hint={!emiAmt && loanEmi.auto ? `Worked out: ${money(loanEmi.auto)}` : undefined} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="EMIs left" value={emiLeft} onChangeText={touch(setEmiLeft)} keyboardType="number-pad" placeholder="e.g. 60" />
                </View>
              </Row>
              <DateField label="Next EMI date" value={emiNext} onChange={touch(setEmiNext)} quick={false} />
              {loanEmi.monthly > 0 && loanEmi.left > 0 ? (
                <Text style={[styles.hint, { color: colors.success, fontWeight: '700' }]}>
                  Ends {formatDate(toISODate(addMonths(parseDate(emiNext), loanEmi.left - 1)))} · {money(loanEmi.total)} to pay{loanEmi.out && !mismatch ? ` · ${money(loanEmi.interest)} interest` : ''}
                  {loanEmi.outAuto ? `\nStill owed now: ${money(loanEmi.outAuto)} (worked out, as the amount is empty)` : ''}
                </Text>
              ) : (
                <Text style={styles.hint}>Paying an EMI records the interest as an expense and the rest reduces this loan.</Text>
              )}
              {mismatch ? (
                <View style={{ gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.warning, backgroundColor: colors.warningSoft }}>
                  <Text style={[styles.hint, { color: colors.text }]}>
                    <Text style={{ fontWeight: '800' }}>These don’t add up. </Text>
                    {mismatch.months === Infinity
                      ? `At ${loanEmi.rate}%, ${money(loanEmi.monthly)} a month doesn’t even cover the interest on ${money(parseNum(balance))}.`
                      : `At ${loanEmi.rate}%, ${money(loanEmi.monthly)} a month clears ${money(parseNum(balance))} in ${mismatch.months} months, not ${loanEmi.left}.`}
                    {` Or, with ${loanEmi.left} left, you owe about ${money(mismatch.owe)}. Check your bank app for one of them.`}
                  </Text>
                  <Row style={{ gap: 8, flexWrap: 'wrap' }}>
                    {mismatch.months !== Infinity ? <Chip label={`Use ${mismatch.months} months`} onPress={() => touch(setEmiLeft)(String(mismatch.months))} /> : null}
                    <Chip label={`Use ${money(mismatch.owe)}`} onPress={() => setBalance(String(mismatch.owe))} />
                  </Row>
                  <Text style={styles.hint}>Save still works – you decide.</Text>
                </View>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}
      {type === 'property' ? (
        <Card style={{ gap: 12 }}>
          <Text style={styles.itemTitle}>Property details</Text>
          <ChipRow>
            {(
              [
                ['flat', 'Flat', 'business-outline'],
                ['house', 'House', 'home-outline'],
                ['land', 'Land', 'map-outline'],
                ['shop', 'Shop / office', 'storefront-outline'],
                ['other', 'Other', 'ellipsis-horizontal'],
              ] as const
            ).map(([k, label, icon]) => (
              <Chip key={k} label={label} icon={icon} selected={prop.kind === k} onPress={() => setProp({ ...prop, kind: k })} />
            ))}
          </ChipRow>
          <Field label="Address or location" value={prop.address} onChangeText={(v) => setProp({ ...prop, address: v })} placeholder="e.g. Flat 4B, Green Meadows, Whitefield" />
          <Field label="Document / registration number (optional)" value={prop.docNumber} onChangeText={(v) => setProp({ ...prop, docNumber: v })} placeholder="e.g. sale deed or title deed number" />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Field label="Purchase price" value={prop.purchasePrice} onChangeText={(v) => setProp({ ...prop, purchasePrice: v })} keyboardType="decimal-pad" placeholder="e.g. 4500000" />
            </View>
            <View style={{ flex: 1 }}>
              <DateField label="Bought on" value={prop.purchaseDate} onChange={(v) => setProp({ ...prop, purchaseDate: v })} optional quick={false} />
            </View>
          </Row>
          <Field label="Owners (optional)" value={prop.owners} onChangeText={(v) => setProp({ ...prop, owners: v })} placeholder="e.g. Joint with Priya" />
          {parseNum(prop.purchasePrice) > 0 && parseNum(balance) > 0 ? (
            <Text style={{ color: parseNum(balance) >= parseNum(prop.purchasePrice) ? colors.success : colors.danger, fontWeight: '800' }}>
              {parseNum(balance) >= parseNum(prop.purchasePrice) ? '▲' : '▼'} {Math.abs(Math.round(((parseNum(balance) - parseNum(prop.purchasePrice)) / parseNum(prop.purchasePrice)) * 100))}% since you bought it
            </Text>
          ) : null}
          <Text style={styles.hint}>The current value above is what it’s worth today. These details also go into your Money Vault family file.</Text>
        </Card>
      ) : null}
      {type === 'property' || type === 'investment' || type === 'deposit' ? (
        <Text style={styles.hint}>Counts toward your net worth but not toward money available to spend. Update the value whenever it changes.</Text>
      ) : null}

      {isCard ? (
        <Card style={{ gap: 12 }}>
          <Text style={styles.itemTitle}>Rewards & interest</Text>
          <Field label="Reward rate %" value={reward} onChangeText={setReward} keyboardType="decimal-pad" placeholder="e.g. 1.5" />
          <Field label="Interest % per year (if a balance is carried)" value={interest} onChangeText={setInterest} keyboardType="decimal-pad" placeholder="e.g. 42" hint="Printed on your card statement. Used by the debt payoff planner." />
          {preview ? <Text style={[styles.insightText, { color: colors.success }]}>{preview}</Text> : null}
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Reward points balance" value={points} onChangeText={setPoints} keyboardType="number-pad" /></View>
            <View style={{ flex: 1 }}><Field label="Value of 1 point" value={pointValue} onChangeText={setPointValue} keyboardType="decimal-pad" placeholder="e.g. 0.25" /></View>
          </Row>
          <Text style={styles.label}>Remind me before the due date</Text>
          <ChipRow>
            {[1, 3, 5, 7, 10].map((d) => (
              <Chip key={d} label={`${d} day${d === 1 ? '' : 's'}`} selected={remindCard === d} onPress={() => setRemindCard(d)} />
            ))}
          </ChipRow>
        </Card>
      ) : null}

      {isCard ? (
        <Card style={{ gap: 12 }}>
          <Text style={styles.itemTitle}>Card look</Text>
          <CardFace card={{ id: existing?.id ?? 'new', name: name.trim() || 'Your card', cardNetwork: network, cardFinish: finish ?? cardLook({}, cardIndex).key, cardName }} index={cardIndex} />
          <Text style={styles.label}>Network</Text>
          <ChipRow>
            {NETWORKS.map((n) => (
              <Chip key={n.key} label={n.label} selected={network === n.key} onPress={() => setNetwork(network === n.key ? undefined : n.key)} />
            ))}
          </ChipRow>
          <Text style={styles.label}>Finish</Text>
          <Row style={{ gap: 8, flexWrap: 'wrap' }}>
            {FINISH_KEYS.map((k) => {
              const on = (finish ?? cardLook({}, cardIndex).key) === k;
              return (
                <Pressable key={k} onPress={() => setFinish(k)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={FINISHES[k].label} style={{ width: 46, height: 30, borderRadius: 7, overflow: 'hidden', borderWidth: 2, borderColor: on ? colors.primary : 'transparent' }}>
                  <GradientBg id={`fin${k}`} colors={FINISHES[k].colors} />
                </Pressable>
              );
            })}
          </Row>
          <Field label="Name on card (optional)" value={cardName} onChangeText={setCardName} autoCapitalize="characters" placeholder="As printed on the card" />
          <Text style={styles.hint}>Only for the picture. FamilyFin never asks for or stores your card number.</Text>
        </Card>
      ) : null}

      <Button title="Save" icon="checkmark" onPress={save} />
      {existing ? <Button title="Remove" variant="danger" icon="trash-outline" onPress={remove} /> : null}
    </Screen>
  );
}

const shortDate = (d: Date) => d.toLocaleDateString('en', { day: 'numeric', month: 'short' });

/**
 * Credit card owed amount, typed the way the bank app shows it: payment due on the last statement, the total
 * outstanding and any easy payment plan; the unbilled spends are worked out (or typed, with "Enter unbilled instead").
 */
function CardOwed(p: {
  kind: 'statement' | 'none' | 'paid';
  setKind: (k: 'statement' | 'none' | 'paid') => void;
  due: string;
  setDue: (s: string) => void;
  unbilled: string;
  setUnbilled: (s: string) => void;
  byTotal: boolean;
  setByTotal: (b: boolean) => void;
  total: string;
  setTotal: (s: string) => void;
  unbilledWorked: number;
  eppOn: boolean;
  setEppOn: (b: boolean) => void;
  eppBal: string;
  setEppBal: (s: string) => void;
  eppMonthly: string;
  setEppMonthly: (s: string) => void;
  eppIn: boolean;
  setEppIn: (b: boolean) => void;
  epp: { left: number; toBill: number } | null;
  limit: number;
  billingDay?: number;
  dueDay?: number;
  suffix: string;
  money: (n: number) => string;
}) {
  const due = p.kind === 'statement' ? parseNum(p.due) || 0 : 0;
  const unbilled = p.byTotal ? p.unbilledWorked : parseNum(p.unbilled) || 0;
  const toBill = p.epp?.toBill ?? 0;
  const outstanding = due + unbilled + toBill;
  const last = p.billingDay ? lastStatementDate(new Date(), p.billingDay) : undefined;
  const next = last && p.billingDay ? clampedDate(last.getFullYear(), last.getMonth() + 1, p.billingDay) : undefined;
  const line = (label: string, value: string, strong = false, color: string = colors.text) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text style={[styles.hint, { flex: 1 }, color !== colors.text && { color, fontWeight: '700' }]}>{label}</Text>
      <Text style={{ color, fontWeight: strong ? '800' : '600' }}>{value}</Text>
    </Row>
  );
  return (
    <Card style={{ gap: 12 }}>
      <Text style={styles.itemTitle}>Current outstanding</Text>
      <ChipRow>
        <Chip label="Statement came" selected={p.kind === 'statement'} onPress={() => p.setKind('statement')} />
        <Chip label="No statement yet" selected={p.kind === 'none'} onPress={() => p.setKind('none')} />
        <Chip label="Last bill paid" selected={p.kind === 'paid'} onPress={() => p.setKind('paid')} />
      </ChipRow>
      {p.kind === 'none' ? <Text style={styles.hint}>New card – no statement has come yet.</Text> : null}
      {p.kind === 'paid' ? <Text style={styles.hint}>Older card – you’ve already paid the last statement.</Text> : null}
      {p.kind === 'statement' ? (
        <Field
          label={'Payment due on last statement' + p.suffix}
          value={p.due}
          onChangeText={p.setDue}
          keyboardType="decimal-pad"
          placeholder="0"
          hint={`“Payment due” / “Statement balance” in your bank app${last && p.dueDay ? ` · due ${shortDate(dueDateFor(last, p.dueDay))}` : ''}`}
        />
      ) : null}
      {p.byTotal ? (
        <Field
          label={'Total outstanding' + p.suffix}
          value={p.total}
          onChangeText={p.setTotal}
          keyboardType="decimal-pad"
          placeholder="0"
          hint="“Outstanding balance” – the full amount your bank shows today"
        />
      ) : (
        <Field
          label={(p.kind === 'none' ? 'Spent on this card so far' : 'Unbilled spends so far') + p.suffix}
          value={p.unbilled}
          onChangeText={p.setUnbilled}
          keyboardType="decimal-pad"
          placeholder="0"
          hint={p.kind === 'none' ? 'All of it is unbilled – it goes on your first statement.' : '“Unbilled amount” – spends after the statement date. They go on the next statement.'}
        />
      )}
      <Row style={{ backgroundColor: colors.bg, borderRadius: 12, padding: 10 }}>
        <Text style={[styles.itemTitle, { flex: 1 }]}>Easy payment plan / EMI on this card</Text>
        <Switch value={p.eppOn} onValueChange={p.setEppOn} accessibilityLabel="Easy payment plan or EMI on this card" />
      </Row>
      {p.eppOn ? (
        <>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Field label={'EMI balance' + p.suffix} value={p.eppBal} onChangeText={p.setEppBal} keyboardType="decimal-pad" placeholder="e.g. 1771.86" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Monthly instalment" value={p.eppMonthly} onChangeText={p.setEppMonthly} keyboardType="decimal-pad" placeholder="e.g. 590.62" />
            </View>
          </Row>
          {p.kind !== 'none' ? (
            <ChipRow>
              <Chip label="This month’s instalment is in the statement" icon={p.eppIn ? 'checkmark' : undefined} selected={p.eppIn} onPress={() => p.setEppIn(!p.eppIn)} />
            </ChipRow>
          ) : null}
          <Text style={styles.hint}>Saved under EMIs too. Have more than one plan on this card? Add the others under EMIs.</Text>
        </>
      ) : null}
      {last && next && p.dueDay && outstanding > 0 ? (
        <View style={{ gap: 6, backgroundColor: colors.primarySoft, borderRadius: 12, padding: 10 }}>
          {p.kind === 'none' ? line('First payment due', shortDate(dueDateFor(next, p.dueDay))) : due > 0 ? line(`Payment due · ${shortDate(dueDateFor(last, p.dueDay))}`, p.money(due), true) : null}
          {p.epp && p.epp.left > 0 ? line(`EMI still to bill · ${p.epp.left} × ${p.money(parseNum(p.eppMonthly) || 0)}`, p.money(toBill)) : null}
          {line(`Unbilled spends${p.byTotal ? ' (worked out)' : ''} · ${p.kind === 'none' ? 'first' : 'next'} statement ${shortDate(next)}`, p.money(unbilled), true, p.byTotal ? colors.primary : colors.text)}
          <View style={{ height: 1, backgroundColor: colors.border }} />
          {line('Outstanding', p.money(outstanding), true)}
          {p.limit ? line(`Available of ${p.money(p.limit)}`, p.money(p.limit - outstanding)) : null}
        </View>
      ) : null}
      {p.byTotal && p.unbilledWorked < 0 ? <Text style={[styles.hint, { color: colors.danger }]}>Total outstanding is less than the payment due plus the EMI still to bill – please check the amounts.</Text> : null}
      {p.limit && p.byTotal ? <Text style={styles.hint}>Your bank shows a slightly different available limit? A small gap is normal – pending refunds or fees.</Text> : null}
      <Pressable onPress={() => p.setByTotal(!p.byTotal)} accessibilityRole="button" hitSlop={6}>
        <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>{p.byTotal ? 'Know the unbilled amount? Enter unbilled instead ›' : 'Enter the total outstanding instead ›'}</Text>
      </Pressable>
    </Card>
  );
}
