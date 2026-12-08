import { computeBalances } from './balances';
import { cardCycleInfo, dueDateFor } from './creditCard';
import { addDays, clampedDate, diffDays, parseDate as parseISO, toISODate } from './dates';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from './defaults';
import { dueCardEmiSpends } from './payments';
import type { AppData, Transaction } from './types';

/** Deterministic pseudo random so the demo looks the same each time. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Builds ~4 months of realistic family data so new users can explore every feature. */
export function buildDemoData(on: Date = new Date()): AppData {
  const r = rng(42);
  const now = toISODate(on);
  const txns: Transaction[] = [];
  let n = 0;
  const add = (t: Omit<Transaction, 'id' | 'createdAt'>) => {
    if (t.date > now) return;
    txns.push({ ...t, id: `demo${n++}`, createdAt: t.date });
  };

  for (let m = 3; m >= 0; m--) {
    const y = on.getFullYear();
    const mi = on.getMonth() - m;
    const d = (day: number) => toISODate(clampedDate(y, mi, day));
    add({ type: 'income', amount: 85000, date: d(1), accountId: 'bank', categoryId: 'salary', merchant: 'Employer' });
    add({ type: 'expense', amount: 18000, date: d(3), accountId: 'bank', categoryId: 'rent', merchant: 'House rent' });
    add({ type: 'expense', amount: 5000, date: d(5), accountId: 'bank', categoryId: 'investments', merchant: 'SIP – Index fund' });
    add({ type: 'expense', amount: 1800 + Math.round(r() * 600), date: d(8), accountId: 'upi', categoryId: 'utilities', merchant: 'Electricity board' });
    add({ type: 'expense', amount: 999, date: d(6), accountId: 'upi', categoryId: 'telecom', merchant: 'Home broadband' });
    add({ type: 'transfer', amount: 12500, date: d(5), accountId: 'bank', toAccountId: 'loan', note: 'Car loan EMI' });
    // The streaming plan got dearer this month, for the price rise watcher
    add({ type: 'expense', amount: m === 0 ? 799 : 649, date: d(10), accountId: 'hdfc', categoryId: 'subscriptions', merchant: 'StreamPlus OTT' });
    add({ type: 'expense', amount: 399, date: d(12), accountId: 'sbi', categoryId: 'telecom', merchant: 'Mobile postpaid' });
    add({ type: 'expense', amount: 999, date: d(15), accountId: 'hdfc', categoryId: 'subscriptions', merchant: 'FitZone Gym' });
    add({ type: 'expense', amount: 4500, date: d(10), accountId: 'bank', categoryId: 'education', merchant: 'School fees', memberId: 'kid1' });
    add({ type: 'transfer', amount: 6000, date: d(2), accountId: 'bank', toAccountId: 'cash', note: 'ATM withdrawal' });
    add({ type: 'transfer', amount: 15000, date: d(2), accountId: 'bank', toAccountId: 'upi', note: 'Wallet top-up' });

    for (let day = 1; day <= 28; day++) {
      const date = d(day);
      const weekday = clampedDate(y, mi, day).getDay();
      const weekend = weekday === 0 || weekday === 6;
      if (r() < 0.35) {
        const shop = r() < 0.6 ? 'FreshMart' : 'Kirana Corner';
        add({ type: 'expense', amount: Math.round(300 + r() * 1400), date, accountId: r() < 0.5 ? 'upi' : 'hdfc', categoryId: 'groceries', merchant: shop });
      }
      if (r() < (weekend ? 0.7 : 0.25)) {
        const place = r() < 0.6 ? 'Zesty Food Delivery' : 'Cafe Aroma';
        add({ type: 'expense', amount: Math.round(150 + r() * (weekend ? 1200 : 400)), date, accountId: r() < 0.5 ? 'upi' : 'sbi', categoryId: 'dining', merchant: place });
      }
      if (r() < 0.12) {
        // Fuel fill-ups
        const amount = Math.round(1000 + r() * 1500);
        r(); // was the odometer step; kept so the rest of the demo's random data stays the same
        add({ type: 'expense', amount, date, accountId: 'hdfc', categoryId: 'transport', merchant: 'City Fuels' });
      }
      if (r() < 0.08) add({ type: 'expense', amount: Math.round(800 + r() * 3500), date, accountId: r() < 0.5 ? 'sbi' : 'debit', categoryId: 'shopping', merchant: r() < 0.5 ? 'MegaMall' : 'ShopKart Online', memberId: r() < 0.5 ? 'wife' : undefined });
      if (r() < 0.15) add({ type: 'expense', amount: Math.round(40 + r() * 260), date, accountId: 'cash', categoryId: 'other', merchant: 'Tea & snacks' });
      if (r() < 0.05) add({ type: 'expense', amount: Math.round(200 + r() * 1200), date, accountId: 'cash', categoryId: 'health', merchant: 'Apollo Pharmacy' });
      if (r() < 0.06) add({ type: 'expense', amount: Math.round(300 + r() * 900), date, accountId: 'upi', categoryId: 'kids', merchant: 'Toy Town', memberId: 'kid1' });
    }
  }

  // A 36,000 TV bought on the Rewards Card ~50 days ago and converted to a 6-month no-cost EMI.
  const tvDate = toISODate(addDays(on, -50));
  const ago = (n: number) => toISODate(addDays(on, -n));
  // Money lent and borrowed (transfers to/from the People account), and a Diwali event
  txns.push(
    { id: 'demo-lend1', type: 'transfer', amount: 5000, date: ago(40), accountId: 'bank', toAccountId: 'people', person: 'Ravi (cousin)', note: 'I lent', createdAt: ago(40) },
    { id: 'demo-lend2', type: 'transfer', amount: 2000, date: ago(10), accountId: 'people', toAccountId: 'bank', person: 'Ravi (cousin)', note: 'They paid me back', createdAt: ago(10) },
    { id: 'demo-borrow', type: 'transfer', amount: 1500, date: ago(18), accountId: 'people', toAccountId: 'cash', person: 'Anu', note: 'I borrowed', createdAt: ago(18) },
    { id: 'demo-ev1', type: 'expense', amount: 4200, date: ago(20), accountId: 'sbi', categoryId: 'festivals', merchant: 'Sweet House', eventId: 'ev-diwali', memberId: 'wife', createdAt: ago(20) },
    { id: 'demo-ev2', type: 'expense', amount: 6800, date: ago(19), accountId: 'hdfc', categoryId: 'shopping', merchant: 'MegaMall', note: 'Diwali clothes', eventId: 'ev-diwali', createdAt: ago(19) },
    { id: 'demo-ev3', type: 'expense', amount: 1800, date: ago(18), accountId: 'cash', categoryId: 'festivals', merchant: 'Crackers stall', eventId: 'ev-diwali', memberId: 'kid1', createdAt: ago(18) },
    { id: 'demo-mixer', type: 'expense', amount: 4500, date: ago(350), accountId: 'hdfc', categoryId: 'shopping', merchant: 'ElectroWorld', item: 'Mixer grinder', warrantyUntil: toISODate(addDays(on, 15)), createdAt: ago(350) },
  );
  txns.push({ id: 'demo-tv', type: 'expense', amount: 36000, date: tvDate, accountId: 'hdfc', categoryId: 'shopping', merchant: 'ElectroWorld', note: 'Smart TV', emiPlanId: 'emi-tv', warrantyUntil: toISODate(addDays(parseISO(tvDate), 365)), createdAt: tvDate });
  const emis: AppData['emis'] = [
    { id: 'emi-tv', name: 'Smart TV', kind: 'card_emi', accountId: 'hdfc', transactionId: 'demo-tv', principal: 36000, monthlyAmount: 6000, totalMonths: 6, startDate: toISODate(addDays(on, -40)), interestRate: 0, remindDaysBefore: 3 },
    { id: 'emi-car', name: 'Car loan', kind: 'loan_emi', accountId: 'loan', principal: 700000, monthlyAmount: 12500, totalMonths: 60, startDate: toISODate(clampedDate(on.getFullYear(), on.getMonth() - 14, 5)), interestRate: 9, remindDaysBefore: 3, lastPaid: toISODate(clampedDate(on.getFullYear(), on.getMonth() - (on.getDate() >= 5 ? 0 : 1), 5)) },
  ];
  const inMonthDay = (day: number, monthsAgo = 3) => toISODate(clampedDate(on.getFullYear(), on.getMonth() - monthsAgo, day));

  const accounts: AppData['accounts'] = [
    { id: 'cash', name: 'Cash wallet', type: 'cash', openingBalance: 2000, createdAt: now },
    { id: 'bank', name: 'Salary account', type: 'bank', openingBalance: 60000, logo: { bank: 'hdfc' }, createdAt: now },
    { id: 'debit', name: 'Salary debit card', type: 'debit_card', openingBalance: 0, linkedBankId: 'bank', logo: { bank: 'hdfc' }, createdAt: now },
    { id: 'upi', name: 'UPI wallet', type: 'wallet', openingBalance: 15000, logo: { bank: 'phonepe' }, createdAt: now },
    { id: 'efund', name: 'Emergency fund – savings', type: 'bank', openingBalance: 180000, emergency: true, logo: { bank: 'sbi' }, createdAt: now },
    { id: 'hdfc', name: 'Rewards Card', type: 'credit_card', openingBalance: 0, creditLimit: 150000, billingDay: 5, dueDay: 25, rewardRate: 1.5, logo: { bank: 'hdfc' }, rewardPoints: 4200, pointValue: 0.25, cardNetwork: 'visa', cardFinish: 'black', createdAt: now },
    { id: 'sbi', name: 'Shopping Card', type: 'credit_card', openingBalance: 0, creditLimit: 60000, billingDay: 18, dueDay: 7, rewardRate: 1, logo: { bank: 'sbi' }, cardNetwork: 'mastercard', cardFinish: 'sapphire', createdAt: now },
    {
      id: 'mf', name: 'Groww mutual funds', type: 'investment', investKind: 'mutual_fund', openingBalance: 240000, createdAt: now,
      // Several SIPs in one account; `last` is the latest debit already past, so only upcoming SIPs show on Actions.
      sips: [
        { name: 'Nifty 50 index fund', amount: 5000, day: 5 },
        { name: 'Flexi cap fund', amount: 3000, day: 10 },
        { name: 'Small cap fund', amount: 2000, day: 20 },
      ].map((s) => ({ ...s, last: toISODate(clampedDate(on.getFullYear(), on.getMonth() - (on.getDate() >= s.day ? 0 : 1), s.day)) })),
    },
    { id: 'stocks', name: 'Zerodha shares', type: 'investment', investKind: 'stocks', openingBalance: 185000, createdAt: now },
    { id: 'ppf', name: 'PPF account', type: 'investment', investKind: 'ppf', openingBalance: 420000, interestRate: 7.1, createdAt: now },
    { id: 'epf', name: 'EPF', type: 'investment', investKind: 'epf', openingBalance: 610000, createdAt: now },
    { id: 'fd', name: 'Fixed deposit', type: 'deposit', openingBalance: 100000, interestRate: 7.25, maturityDate: toISODate(addDays(on, 12)), maturityAmount: 107500, createdAt: now },
    { id: 'gold', name: 'Gold jewellery', type: 'gold', openingBalance: 324000, goldGrams: 45, createdAt: now },
    { id: 'people', name: 'Lent & borrowed', type: 'people', openingBalance: 0, createdAt: now },
    { id: 'loan', name: 'Car loan', type: 'loan', openingBalance: -650000, interestRate: 9, createdAt: now },
    { id: 'flat', name: 'Apartment', type: 'property', openingBalance: 4500000, createdAt: now, property: { kind: 'flat', address: 'Flat 4B, Green Meadows, Whitefield', docNumber: 'SD-2019-08812', purchasePrice: 3200000, purchaseDate: '2019-06-15', owners: 'Joint with Priya' } },
  ];

  // A phone EMI that was already running when added: its instalments go on the Shopping Card bill and count as spending.
  emis.push({ id: 'emi-phone', name: 'Phone', kind: 'card_emi', accountId: 'sbi', principal: 30000, monthlyAmount: 2665, totalMonths: 12, startDate: toISODate(clampedDate(on.getFullYear(), on.getMonth() - 5, 20)), interestRate: 12, remindDaysBefore: 3, billedFrom: toISODate(addDays(on, -75)) });
  dueCardEmiSpends(emis, txns, on).forEach(add);

  // A disciplined family: every card bill is paid in full from the bank 2 days before it is due.
  for (const card of accounts.filter((a) => a.type === 'credit_card')) {
    for (let m = 4; m >= 0; m--) {
      const statement = clampedDate(on.getFullYear(), on.getMonth() - m, card.billingDay!);
      const payOn = addDays(dueDateFor(statement, card.dueDay!), -2);
      if (diffDays(payOn, on) > 0) continue;
      const bal = computeBalances(accounts, txns);
      const info = cardCycleInfo(card, txns, bal[card.id] ?? 0, payOn, emis);
      if (info.amountDue > 0) {
        add({ type: 'transfer', amount: info.amountDue, date: toISODate(payOn), accountId: 'bank', toAccountId: card.id, note: `${card.name} bill` });
      }
    }
  }


  return {
    accounts,
    transactions: txns,
    categories: DEFAULT_CATEGORIES,
    budgets: [
      { categoryId: 'groceries', monthlyLimit: 9000 },
      { categoryId: 'dining', monthlyLimit: 5000 },
      { categoryId: 'shopping', monthlyLimit: 4000 },
      { categoryId: 'transport', monthlyLimit: 4000 },
    ],
    goals: [
      { id: 'g1', name: 'Emergency fund', target: 300000, saved: 85000 },
      { id: 'g2', name: 'Family vacation', target: 80000, saved: 22000, deadline: toISODate(addDays(on, 150)), autoAmount: 3000, autoDay: 2, fromAccountId: 'bank', lastAuto: toISODate(clampedDate(on.getFullYear(), on.getMonth() - (on.getDate() >= 2 ? 1 : 2), 2)) },
    ],
    members: [
      { id: 'me', name: 'Me', relation: 'Self' },
      { id: 'wife', name: 'Priya', relation: 'Spouse', budget: 8000 },
      { id: 'kid1', name: 'Aarav', relation: 'Son', budget: 3000 },
    ],
    bills: [
      { id: 'b1', name: 'Electricity board', type: 'electricity', amount: 2000, frequency: 'monthly', dueDate: inMonthDay(8), remindDaysBefore: 3, categoryId: 'utilities' },
      { id: 'b2', name: 'House rent', type: 'rent', amount: 18000, frequency: 'monthly', dueDate: inMonthDay(3), remindDaysBefore: 2, categoryId: 'rent' },
      { id: 'b4', name: 'Mobile postpaid', type: 'mobile', amount: 399, frequency: 'monthly', dueDate: inMonthDay(12), remindDaysBefore: 2, reference: '98xxxxxx21', categoryId: 'telecom' },
      { id: 'b5', name: 'Home broadband', type: 'internet', amount: 999, frequency: 'monthly', dueDate: inMonthDay(6), remindDaysBefore: 2, categoryId: 'telecom' },
      { id: 'b6', name: 'Property tax', type: 'tax', amount: 6500, frequency: 'half_yearly', dueDate: toISODate(addDays(on, 24)), remindDaysBefore: 10, categoryId: 'govt' },
      { id: 'b7', name: 'Traffic challan', type: 'fine', amount: 500, frequency: 'once', dueDate: toISODate(addDays(on, -2)), remindDaysBefore: 3, reference: 'Signal jump', categoryId: 'govt' },
    ],
    emis,
    trash: [],
    events: [{ id: 'ev-diwali', name: 'Diwali', kind: 'festival', budget: 15000, startDate: ago(22), endDate: ago(15) }],
    policies: [
      { id: 'pol-health', type: 'health', name: 'Family floater health', insurer: 'Star Health', policyNo: 'FH-2231', sumAssured: 1000000, premium: 24000, frequency: 'yearly', nextDue: toISODate(addDays(on, 40)), remindDaysBefore: 30, nominee: 'Priya (wife)', memberId: undefined },
      { id: 'pol-term', type: 'term', name: 'Term insurance', insurer: 'LIC', policyNo: 'TL-90812', sumAssured: 10000000, premium: 18000, frequency: 'yearly', nextDue: toISODate(addDays(on, 9)), remindDaysBefore: 15, nominee: 'Priya (wife)', memberId: 'me', premiumsUntil: toISODate(addDays(on, 9 + 365 * 4)), renewalDate: toISODate(addDays(on, 365 * 30)) },
      // Limited-pay plan whose premiums are all paid; cover continues
      { id: 'pol-life', type: 'life', name: 'Money-back plan', insurer: 'HDFC Life', policyNo: 'MB-4410', sumAssured: 500000, premium: 30000, frequency: 'yearly', nextDue: toISODate(addDays(on, -365 * 6)), remindDaysBefore: 15, premiumsUntil: toISODate(addDays(on, -300)), renewalDate: toISODate(addDays(on, 365 * 9)), nominee: 'Priya (wife)', memberId: 'me' },
    ],
    vehicles: [],
    claims: [],
    vault: [
      { id: 'v1', section: 'instruction', title: 'First steps', detail: 'Call Rajesh first. All papers are in the blue file in the bedroom cupboard. Inform my employer HR for end-of-service pay and group life cover.' },
      { id: 'v2', section: 'contact', title: 'Rajesh (brother)', contact: '+91 98xxx xxx10', detail: 'Knows about all accounts and the locker.' },
      { id: 'v3', section: 'contact', title: 'Suresh (friend in Dubai)', contact: '+971 50 xxx xx21', detail: 'Can help with visa and employer matters.' },
      { id: 'v4', section: 'bank', linkedId: 'bank', title: 'Salary account', holder: 'Me', nominee: 'Priya (wife)', where: 'SBI YONO app; passbook in blue file', contact: 'SBI MG Road branch 080-2xxx xx45', detail: '', extra: { last4: '4321', branch: 'MG Road, Bengaluru' } },
      { id: 'v5', section: 'bank', title: 'NRE account', holder: 'Me', nominee: 'Priya (wife)', where: 'HDFC NetBanking; cheque book in blue file', contact: 'HDFC NRI helpline', value: 350000, detail: 'Salary from Dubai is sent here.', extra: { last4: '7788', branch: 'Kochi' } },
      { id: 'v6', section: 'bank', title: 'Emirates NBD current account', holder: 'Me', where: 'ENBD app', contact: 'ENBD 600 54 0000', value: 42000, detail: 'UAE salary account. Close after end-of-service is paid.', extra: { last4: '0912', branch: 'Al Barsha, Dubai' } },
      { id: 'v7', section: 'locker', title: 'SBI locker', holder: 'Joint with Priya', nominee: 'Priya (wife)', where: 'Key in the steel box, top shelf', contact: 'SBI MG Road branch', detail: 'Gold, property deed originals, FD receipts.', extra: { lockerNo: '214', key: 'Steel box, top shelf of wardrobe' } },
      { id: 'v8', section: 'cash', title: 'Cash at home', where: 'Small safe in the wardrobe (code with Priya)', value: 25000, detail: '' },
      { id: 'v9', section: 'deposit', linkedId: 'fd', title: 'Fixed deposit', nominee: 'Priya (wife)', where: 'Receipt in locker', detail: '' },
      { id: 'v10', section: 'mutual_fund', linkedId: 'mf', title: 'Mutual funds (SIP)', nominee: 'Priya (wife)', where: 'Kuvera app, statements by email', detail: '', extra: { platform: 'Kuvera' } },
      { id: 'v11', section: 'stocks', title: 'Zerodha demat', holder: 'Me', nominee: 'Priya (wife)', where: 'Zerodha Kite app', value: 185000, detail: '', extra: { broker: 'Zerodha' } },
      { id: 'v12', section: 'foreign_stocks', title: 'US stocks & company RSUs', holder: 'Me', where: 'Employer stock plan portal; Vested app', value: 260000, detail: 'RSUs vest every March. HR can explain how to claim them.', extra: { broker: 'Vested + employer plan', country: 'USA' } },
      { id: 'v13', section: 'nps', title: 'NPS Tier 1', holder: 'Me', nominee: 'Aarav (son)', where: 'CRA app, PRAN card in blue file', value: 120000, detail: '', extra: { last4: '5566' } },
      { id: 'v14', section: 'bonds', title: 'Sovereign gold bonds', holder: 'Me', nominee: 'Priya (wife)', where: 'In the SBI demat; certificates in blue file', value: 70000, detail: 'Mature in 2029.' },
      { id: 'v15', section: 'gold', linkedId: 'gold', title: 'Gold jewellery', where: 'SBI locker 214 (most); daily wear at home', detail: 'Bills in the blue file.' },
      { id: 'v16', section: 'property', linkedId: 'flat', title: 'Apartment', holder: 'Joint with Priya', where: 'Sale deed original in locker; copy in blue file', contact: 'Builder office, Whitefield', detail: 'Home loan with HDFC.', extra: { address: 'Flat 4B, Green Meadows, Whitefield' } },
      { id: 'v17', section: 'property', title: 'Family land in Thrissur', holder: 'Me and Rajesh', where: 'Documents with Amma in Thrissur', value: 1500000, detail: '', extra: { address: 'Survey no. 112/3, Thrissur' } },
      { id: 'v18', section: 'vehicle', title: 'Swift', extra: { regNo: 'KA 05 MN 4412' }, where: 'RC and insurance in the car glove box', detail: '' },
      { id: 'v19', section: 'epf', title: 'EPF (previous job in India)', holder: 'Me', nominee: 'Priya (wife)', where: 'EPFO portal / UMANG app', value: 410000, detail: '', extra: { uan: '8812', employer: 'Infotech Ltd, Bengaluru' } },
      { id: 'v20', section: 'ppf', title: 'PPF account', holder: 'Me', nominee: 'Aarav (son)', where: 'Post office passbook in blue file', value: 230000, detail: '', extra: { last4: '3344' } },
      { id: 'v21', section: 'gratuity', title: 'End-of-service gratuity', where: 'Employment contract in blue file', contact: 'HR: hr@company.ae, +971 4 xxx xx00', value: 95000, detail: 'About 3 weeks of basic salary per year worked.', extra: { employer: 'Gulf Tech LLC, Dubai' } },
      { id: 'v22', section: 'employer_benefit', title: 'Group life cover from employer', nominee: 'Priya (wife)', contact: 'HR, Gulf Tech LLC', value: 1200000, detail: '24 months of basic salary. Claim through HR.', extra: { employer: 'Gulf Tech LLC, Dubai' } },
      { id: 'v23', section: 'term', linkedId: 'pol-term', title: 'Term insurance (LIC)', where: 'Policy bond in locker; e-copy in Gmail', contact: 'LIC agent Mr Nair, +91 94xxx xxx88', detail: 'Claim needs death certificate, policy bond, nominee ID.' },
      { id: 'v32', section: 'life', title: 'LIC Jeevan Anand', holder: 'Me', nominee: 'Aarav (son)', where: 'Policy bond in locker', contact: 'LIC agent Mr Nair, +91 94xxx xxx88', value: 500000, detail: 'Matures in 2034.', extra: { policyNo: 'LA-55210' } },
      { id: 'v24', section: 'health', linkedId: 'pol-health', title: 'Family floater health (Star Health)', where: 'Card in wallet; app: Star Health', detail: 'Show the card at the hospital desk for cashless treatment.', extra: { helpline: '1800-425-xxxx' } },
      { id: 'v25', section: 'credit_card', linkedId: 'hdfc', title: 'Rewards Card', where: 'HDFC app', contact: 'HDFC card helpline', detail: 'Inform the bank and stop auto-pay.', extra: { last4: '1023' } },
      { id: 'v26', section: 'loan', linkedId: 'loan', title: 'Car loan', where: 'Loan papers in blue file', contact: 'HDFC loans', detail: 'Loan insurance may cover the balance. Ask the bank.', extra: { lender: 'HDFC Bank' } },
      { id: 'v27', section: 'deposits_back', title: 'Flat rent deposit (Dubai)', contact: 'Landlord: Mr Khalid, +971 55 xxx xx34', value: 15000, detail: 'Refundable when we vacate.' },
      { id: 'v28', section: 'will', title: 'My will', where: 'Original with advocate Joseph; copy in blue file', contact: 'Adv. Joseph, +91 98xxx xxx45', detail: 'Rajesh is the executor.' },
      { id: 'v29', section: 'certificates', title: 'Marriage & birth certificates', where: 'Blue file, last pocket', detail: '' },
      { id: 'v30', section: 'professionals', title: 'CA – Mr Menon', contact: '+91 98xxx xxx77', detail: 'Files my income tax every July.' },
      { id: 'v31', section: 'other', title: 'Phone & email', detail: 'My phone has the bank apps. Priya knows how to unlock it.' },
    ],
    challenges: [
      { id: 'ch1', type: 'no_spend_weekend', startDate: toISODate(addDays(on, (6 - on.getDay() + 7) % 7)) },
      { id: 'ch2', type: 'week52', startDate: ago(15), amount: 50, done: [1, 2] },
    ],
    documents: [
      { id: 'd1', type: 'passport', name: 'Passport', memberId: 'me', number: 'Z1234567', expiryDate: toISODate(addDays(on, 120)), remindDaysBefore: 180 },
      { id: 'd2', type: 'driving_license', name: 'Driving licence', memberId: 'me', expiryDate: toISODate(addDays(on, 400)), remindDaysBefore: 60 },
      { id: 'd3', type: 'visa', name: 'Visa', memberId: 'wife', expiryDate: toISODate(addDays(on, 25)), remindDaysBefore: 30, notes: 'Family trip' },
      { id: 'd4', type: 'aadhaar', name: 'Aadhaar', memberId: 'kid1', remindDaysBefore: 30, notes: 'Biometric update due at age 15' },
    ],
    // Web preview only (set in the preview build script): explore the demo with Premium on.
    settings: { ...DEFAULT_SETTINGS, premium: process.env.EXPO_PUBLIC_PREVIEW_PREMIUM === '1', onboarded: true, currentMemberId: 'me', vaultNA: ['crypto', 'pension', 'accident'], vaultShared: { at: addDays(on, -215).toISOString(), with: 'Priya (wife)' }, emergencyAuto: { amount: 5000, day: 1, fromId: 'bank', toId: 'efund', last: toISODate(clampedDate(on.getFullYear(), on.getMonth() - 2, 1)) } },
  };
}

/** Sample data to explore, with the user's real data kept aside. Keeps who they are: Premium, app lock, theme. */
export function startDemoData(real: AppData, on: Date = new Date()): AppData {
  const { demo: _wasDemo, ...backup } = real;
  const sample = buildDemoData(on);
  const s = real.settings;
  return {
    ...sample,
    // No Google account in the demo: the daily Drive backup can never overwrite the real backup with sample data.
    google: undefined,
    group: undefined,
    settings: {
      ...sample.settings,
      premium: s.premium,
      premiumPlan: s.premiumPlan,
      trialEndsAt: s.trialEndsAt,
      welcomeOfferStart: s.welcomeOfferStart,
      lockEnabled: s.lockEnabled,
      lockAfterMinutes: s.lockAfterMinutes,
      useBiometrics: s.useBiometrics,
      onboarded: true,
      tourPending: false,
    },
    demo: { startedAt: on.toISOString(), backup: _wasDemo ? _wasDemo.backup : backup },
  };
}

/** The real data back, exactly as it was. A Premium plan bought during the demo is kept. */
export function endDemoData(current: AppData): AppData {
  if (!current.demo) return current;
  const real = current.demo.backup;
  const s = current.settings;
  return { ...real, settings: { ...real.settings, premium: s.premium || real.settings.premium, premiumPlan: s.premiumPlan ?? real.settings.premiumPlan, trialEndsAt: s.trialEndsAt ?? real.settings.trialEndsAt } };
}

