export type AccountType =
  | 'cash'
  | 'bank'
  | 'debit_card'
  | 'credit_card'
  | 'wallet'
  | 'deposit'
  | 'investment'
  | 'loan'
  | 'property'
  | 'gold'
  | 'people'
  | 'other';

/** How accounts are grouped on screen and in net worth. */
/** What an 'investment' account holds. Older accounts have none and count as mutual funds. */
export type InvestKind = 'mutual_fund' | 'stocks' | 'foreign_stocks' | 'bonds' | 'ppf' | 'govt_scheme' | 'epf' | 'nps' | 'chit' | 'crypto' | 'other';

/** One monthly SIP into an investment account (an account can hold several, e.g. one per fund). */
export interface Sip {
  name: string;
  amount: number;
  day: number;
  /** Last month done or skipped (its due date, YYYY-MM-DD). */
  last?: string;
  /** Set when `last` was skipped rather than paid. */
  skipped?: string;
}

export type AccountGroup = 'savings' | 'investment' | 'credit' | 'loan' | 'real_estate' | 'other';

export interface TopUp {
  amount: number;
  day: number;
  fromId: string;
  last?: string;
  skipped?: string;
  /** Day the plan was set up. A `last` before it only means "start next month", not a top-up done. */
  since?: string;
  /** Refill plan: stops once this much is kept aside again. */
  until?: number;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** Two-currency users: the account's currency when it is the home-country one. Unset = main currency. */
  currency?: string;
  /** Starting balance. For credit cards this is negative when there is already an outstanding amount. */
  openingBalance: number;
  createdAt: string;
  archived?: boolean;
  /** Debit cards can be linked to a bank account – spends then reduce the bank balance. */
  linkedBankId?: string;
  /** Credit card only */
  creditLimit?: number;
  /** Day of month the statement is generated (1-31). */
  billingDay?: number;
  /** Day of month the payment is due (1-31). */
  dueDay?: number;
  /**
   * Credit cards: how the owed amount typed in the card form splits across bills. `billed` sits on the
   * statement of `on`, `unbilled` just after it (so it moves to the next bill by itself). Both are net of
   * card movements already recorded at the time, so nothing is counted twice. Unset: older cards, where
   * the whole opening amount counts as billed.
   */
  openingSplit?: { on: string; billed: number; unbilled: number; kind: 'statement' | 'none' | 'paid' };
  /** Optional reward rate in % – used by the smart card picker as a tie breaker. */
  rewardRate?: number;
  /** Loans: yearly interest rate in % */
  interestRate?: number;
  /** Credit cards: remind this many days before the due date. */
  remindDaysBefore?: number;
  /** Bank badge chosen by the user, or their own image. `{}` means no badge. */
  logo?: { bank?: string; uri?: string };
  /** Property: what it is, where, its paper number and what was paid */
  property?: { kind?: 'flat' | 'house' | 'land' | 'shop' | 'other'; address?: string; docNumber?: string; purchasePrice?: number; purchaseDate?: string; owners?: string };
  /** Deposits: maturity date and amount */
  maturityDate?: string;
  maturityAmount?: number;
  /** Investments: monthly SIP amount and debit day */
  sipAmount?: number;
  sipDay?: number;
  /** Last SIP debit recorded automatically (YYYY-MM-DD). */
  sipLast?: string;
  /** Investments: several SIPs into this account. Replaces sipAmount/sipDay once the account is edited. */
  sips?: Sip[];
  investKind?: InvestKind;
  /** Investments: total money put in (cost), for gain / return. */
  invested?: number;
  /** Investments: app, platform, broker, exchange or chit company. */
  platform?: string;
  /** Last 4 of demat ID, UAN or PRAN. */
  ref4?: string;
  /** Sub-type: govt scheme (ssy, nsc, kvp, scss, mis, rd), NPS (tier1, tier2, pension), EPF (epf, gratuity), other (business, lent, p2p, other). */
  sub?: string;
  /** PPF / scheme opened, chit started, job joined (gratuity), bond bought. */
  openedOn?: string;
  /** Sukanya Samriddhi: the child it is for. */
  forWho?: string;
  /** EPF: your and your employer's monthly share. Gratuity: basic monthly salary in employeeShare. */
  employeeShare?: number;
  employerShare?: number;
  /** Chit fund: total chit value and number of months; payout received (once taken). */
  chitValue?: number;
  chitMonths?: number;
  chitPayout?: number;
  /** Bonds, MIS, SCSS: interest paid out every N months (from openedOn). */
  payoutEvery?: number;
  /** Remind to update the value every N months (stocks, crypto, EPF, foreign stocks); counted from valueOn. */
  updateEvery?: number;
  valueOn?: string;
  /** Foreign stocks: currency the shares are held in (a label; the value is kept in this account's currency). */
  heldIn?: string;
  /** Other investments: a free note (who to contact, where the papers are). */
  note?: string;
  /** Foreign stocks / RSU: vesting dates. */
  vests?: { date: string; note?: string }[];
  /** Gold / jewellery weight in grams */
  goldGrams?: number;
  /** Part of the balance kept aside for emergencies: not counted as spendable. Shrinks by itself when the account is spent below it. */
  emergencyKept?: number;
  /** The last time spending dipped into the kept-aside amount, until it is refilled or dismissed. */
  emergencyUsed?: { amount: number; date: string; was: number };
  /** Emergency fund: its own monthly top-up reminder (one per fund, so each currency has its own). */
  topUp?: TopUp;
  /** Credit cards: reward points balance and value of one point */
  rewardPoints?: number;
  pointValue?: number;
  /** Credit cards: how the card is drawn. No card number is ever stored. */
  cardNetwork?: CardNetwork;
  cardFinish?: CardFinish;
  /** Name printed on the card (optional) */
  cardName?: string;
}

export type CardNetwork = 'visa' | 'mastercard' | 'rupay' | 'amex';
export type CardFinish = 'black' | 'platinum' | 'gold' | 'sapphire' | 'emerald' | 'rose' | 'amethyst' | 'ruby' | 'copper' | 'ocean' | 'graphite' | 'sunset';

export type TxnType = 'expense' | 'income' | 'transfer';

export interface Transaction {
  id: string;
  /** Recorded by "Mark done" on a monthly plan: `<plan id>@<due date>`, so Undo can remove it. */
  planKey?: string;
  /** Money saved for (or, with goalOut, taken out of / spent from) a savings goal. The goal's saved amount follows it: edit or delete this and the goal changes too. */
  goalId?: string;
  goalOut?: boolean;
  /** Recorded for a bill (its id, `policy:<id>`) or `emi:<id>` from Actions or Pay & record, so Undo finds it. */
  paidFor?: string;
  /** That bill's or EMI's "last paid" before this payment ('' = never), restored by Undo. */
  prevPaid?: string;
  type: TxnType;
  amount: number;
  /** Local date, YYYY-MM-DD */
  date: string;
  accountId: string;
  /** Destination account for transfers (e.g. paying a credit card bill from a bank). */
  toAccountId?: string;
  /** Transfer between currencies: what arrived, in the destination account's currency (`amount` is what left). */
  toAmount?: number;
  categoryId?: string;
  merchant?: string;
  memberId?: string;
  note?: string;
  /** Optional item bought (e.g. for the warranty reminder). */
  item?: string;
  quantity?: number;
  /** Set when this purchase was converted to an EMI plan (credit card EMI). */
  emiPlanId?: string;
  /** Expense paid once for several months (school fees, rent): Insights, budgets and reports count it in equal parts from its month. */
  spreadMonths?: number;
  /** Lend / borrow / split: the other person (transfers to or from the "People" account). */
  person?: string;
  /** Photo of the bill, saved in the app's private folder. */
  photoUri?: string;
  /** Warranty end date for things bought (reminder before it ends). */
  warrantyUntil?: string;
  /** Paid in another currency: original amount and the rate used (amount = foreign × rate). For remittances: amount received at home. */
  fx?: { currency: string; amount: number; rate: number };
  /** Remittance / transfer fee included in this record. */
  fee?: number;
  /** Event or trip this spend belongs to. */
  eventId?: string;
  /** Vehicle log: which vehicle, odometer reading and litres filled. */
  vehicleId?: string;
  odometer?: number;
  litres?: number;
  /** Split bill: the same id on your share (expense) and on each person's share (transfers). */
  splitId?: string;
  /** Split bill: the full bill amount, on your share's expense. */
  splitTotal?: number;
  /** A repayment for this split bill. */
  settlesSplit?: string;
  /** Loan EMI interest: the id of the EMI payment (transfer) it belongs to. Shown inside that one entry. */
  interestOf?: string;
  /** Set when moved to the recycle bin. */
  deletedAt?: string;
  createdAt: string;
}

export type CategoryKind = 'need' | 'want' | 'saving' | 'income';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: CategoryKind;
  /** Created by the user (can be edited/deleted). */
  custom?: boolean;
}

export interface Budget {
  categoryId: string;
  monthlyLimit: number;
}

export interface Goal {
  id: string;
  name: string;
  /** Home-country currency goal (unset = main currency) */
  currency?: string;
  target: number;
  saved: number;
  deadline?: string;
  /** Monthly saving reminder (shown on Actions; nothing is recorded by itself) */
  autoAmount?: number;
  autoDay?: number;
  fromAccountId?: string;
  toAccountId?: string;
  /** Last month saved or skipped (YYYY-MM-DD due date). */
  lastAuto?: string;
  /** `lastAuto` was skipped, not saved. */
  autoSkipped?: string;
  /** Amounts counted towards the goal without a transaction ("just count it"); negative = taken off. */
  counted?: { id: string; date: string; amount: number }[];
  /** Day the goal was made (for the on-track check). */
  createdOn?: string;
  /** Goal finished: the money was used for it on this date. */
  usedOn?: string;
}

export interface Member {
  id: string;
  name: string;
  relation: string;
  /** Spending allowance for this member per cycle. */
  budget?: number;
}

export type BillType =
  | 'mobile'
  | 'internet'
  | 'electricity'
  | 'water'
  | 'gas'
  | 'rent'
  | 'school'
  | 'insurance'
  | 'tax'
  | 'fine'
  | 'government'
  | 'subscription'
  | 'other';

export type Frequency = 'monthly' | 'bimonthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'once';

export interface Bill {
  id: string;
  name: string;
  /** Home-country currency bill (unset = main currency) */
  currency?: string;
  type: BillType;
  /** A reminder: the amount is optional (0 = no money), money is not kept aside unless turned on. */
  reminder?: boolean;
  amount: number;
  frequency: Frequency;
  /** First / next due date (YYYY-MM-DD). Repeating bills recur from this date. */
  dueDate: string;
  remindDaysBefore: number;
  /** Remind again every N days after the first reminder, until the due date (unset/0 = once). */
  remindEvery?: number;
  categoryId?: string;
  accountId?: string;
  /** Date the most recent occurrence was paid. */
  lastPaid?: string;
  /** Mobile number, consumer number, tax reference… */
  reference?: string;
  /** No due dates after this date (YYYY-MM-DD). */
  until?: string;
  /** Money on hold: false = don't keep money aside for this bill */
  hold?: boolean;
}

export type EmiKind = 'card_emi' | 'loan_emi' | 'other';

export interface EmiPlan {
  id: string;
  name: string;
  /** Only for EMIs not tied to an account: home-country currency (unset = main). Otherwise the account's currency applies. */
  currency?: string;
  kind: EmiKind;
  /** Card, loan or bank account the EMI is charged to / paid from. */
  accountId?: string;
  /** Purchase converted to EMI (card EMIs created from a transaction). */
  transactionId?: string;
  principal: number;
  monthlyAmount: number;
  /** Number of instalments (months for monthly EMIs) */
  totalMonths: number;
  /** Other instalments only: months between payments (2, 3, 6 or 12). Unset = monthly. */
  every?: number;
  /** Date of the first instalment */
  startDate: string;
  interestRate?: number;
  remindDaysBefore: number;
  /** Date the most recent instalment was paid (loan / other EMIs). */
  lastPaid?: string;
  /** Card EMI added while already running: instalments from this date go on the card bill (and count as spending). */
  billedFrom?: string;
  /** Auto-debit (ECS / NACH) on since this date: each instalment is recorded on its due date, from `payFromId`. */
  autoDebitFrom?: string;
  payFromId?: string;
}

export type DocumentType =
  | 'passport'
  | 'visa'
  | 'emirates_id'
  | 'aadhaar'
  | 'pan'
  | 'driving_license'
  | 'vehicle_registration'
  | 'residence_permit'
  | 'health_card'
  | 'insurance_policy'
  | 'other';

export interface DocumentRecord {
  id: string;
  type: DocumentType;
  name: string;
  memberId?: string;
  number?: string;
  expiryDate?: string;
  remindDaysBefore: number;
  notes?: string;
}

export interface EventBudget {
  id: string;
  name: string;
  kind: 'trip' | 'wedding' | 'festival' | 'move' | 'party' | 'other';
  budget: number;
  startDate: string;
  endDate?: string;
  closed?: boolean;
}

export type PolicyType = 'life' | 'term' | 'health' | 'vehicle' | 'home' | 'travel' | 'other';

export interface InsurancePolicy {
  id: string;
  /** Home-country currency policy (unset = main currency) */
  currency?: string;
  type: PolicyType;
  name: string;
  insurer?: string;
  policyNo?: string;
  memberId?: string;
  sumAssured?: number;
  premium: number;
  frequency: Frequency;
  /** Next premium due date */
  nextDue: string;
  remindDaysBefore: number;
  /** Policy end / renewal date (cover until) */
  renewalDate?: string;
  /** Limited-pay policies: date of the last premium. No premiums are due after it. */
  premiumsUntil?: string;
  nominee?: string;
  lastPaid?: string;
  notes?: string;
}

export interface Vehicle {
  id: string;
  name: string;
  regNo?: string;
  insuranceExpiry?: string;
  pucExpiry?: string;
  nextServiceDate?: string;
  nextServiceKm?: number;
  remindDaysBefore: number;
}

export type ClaimStatus = 'to_submit' | 'submitted' | 'approved' | 'paid' | 'rejected';

export interface MedicalClaim {
  id: string;
  title: string;
  memberId?: string;
  policyId?: string;
  amount: number;
  date: string;
  submittedOn?: string;
  status: ClaimStatus;
  approvedAmount?: number;
  notes?: string;
  /** Income transaction recorded when the claim was paid out. */
  paidTxnId?: string;
}

/** Money Vault category key (see VAULT_CATEGORIES). Older entries used 'contact' | 'nominee' | 'account' | 'instruction' | 'other'. */
export type VaultSection = string;

export interface VaultEntry {
  id: string;
  section: VaultSection;
  /** Name / institution, e.g. "SBI savings", "LIC term plan" */
  title: string;
  /** Free note */
  detail: string;
  holder?: string;
  nominee?: string;
  /** Where to find the papers, app or key */
  where?: string;
  /** Branch, agent or HR phone */
  contact?: string;
  value?: number;
  /** Value kept in another currency (record only, never converted), e.g. 'USD'. Unset = home currency. */
  currency?: string;
  /** Category-specific fields, e.g. { lockerNo: '214' } */
  extra?: Record<string, string>;
  /** Item from the app (account, policy, document…) this entry adds details to. */
  linkedId?: string;
}

export type ChallengeType = 'no_spend_weekend' | 'week52' | 'no_category_week' | 'save_target';

export interface Challenge {
  id: string;
  type: ChallengeType;
  startDate: string;
  /** 52-week: amount for week 1; save_target: amount to save */
  amount?: number;
  categoryId?: string;
  /** 52-week: week numbers ticked off */
  done?: number[];
  memberId?: string;
}

export interface FamilyGroup {
  id: string;
  name: string;
  /** Short code other members type to join. */
  code: string;
  /** True on the phone that created the group. */
  isAdmin: boolean;
  /** Last time this phone merged updates from others. */
  lastSync?: string;
  /** Organiser: when each member's update was last imported (member id → ISO time). */
  updates?: Record<string, string>;
  /** Member: when this phone last shared its update. */
  sentAt?: string;
}

export interface GoogleAccount {
  email: string;
  name?: string;
  photo?: string;
  accessToken?: string;
  /** Lets daily auto-backup get a new access token without asking the user to sign in again. */
  refreshToken?: string;
  /** epoch ms */
  expiresAt?: number;
  lastBackup?: string;
}

export interface Settings {
  /** Badges already celebrated (the pop-up shows once per badge). */
  badgesSeen?: string[];
  /** ISO currency code, e.g. INR, AED, USD */
  currencyCode: string;
  /** Money also kept in another country: that country's currency (unset = one currency only). */
  homeCurrency?: string;
  /** Which currency the app is showing (main or home); unset = main */
  viewCurrency?: string;
  /** Rough rate for the "≈ combined" net worth line: 1 main = fxHome home-currency units. */
  fxHome?: number;
  /** Display symbol */
  currency: string;
  locale: string;
  /** Day of month the spending cycle starts (e.g. salary day). 1 = calendar month. */
  cycleStartDay: number;
  /** Which family member uses this phone – new transactions default to them. */
  currentMemberId?: string;
  premium: boolean;
  notificationsEnabled: boolean;
  lockEnabled?: boolean;
  /** Lock again after the app was in the background this many minutes (0 = immediately). */
  lockAfterMinutes?: number;
  useBiometrics?: boolean;
  hideAmounts?: boolean;
  /** Nuts the squirrel in the Describe bar and the chat (on unless turned off). */
  showNuts?: boolean;
  weeklySummary?: boolean;
  /** Evening reminder to add the day's expenses (on unless turned off) and its hour. */
  dailyReminder?: boolean;
  dailyReminderHour?: number;
  /** Tips the user has dismissed (tutorial cards). */
  seenTips?: string[];
  /** If the user always pays card bills in full, using credit cards is "free float" and the app can recommend it. */
  payCardsInFull: boolean;
  onboarded: boolean;
  /** How Premium was bought: a yearly plan is re-checked with the store, lifetime is kept. */
  premiumPlan?: 'lifetime' | 'yearly' | 'monthly';
  /** Premium came from the developer code with this fingerprint; a new code in a later build switches it off. */
  devUnlock?: string;
  /** The family's own Money Vault topics; a new group name makes a new group. */
  vaultCustom?: { key: string; group: string; label: string }[];
  /** Money Vault categories the family doesn't have. */
  vaultNA?: string[];
  /** When the family file was last shared, and with whom. */
  vaultShared?: { at: string; with: string };
  /** Everyone who has a copy of the family file, newest copy per person */
  vaultCopies?: { at: string; with: string }[];
  /** Emergency fund target in months of expenses (default 6). */
  emergencyMonths?: number;
  /** Older single top-up plan; moves onto the fund account (`topUp`) the first time it is used. */
  /** Premium: back up to Google Drive once a day automatically */
  autoBackup?: boolean;
  /** iPhone, Premium: back up to iCloud automatically (daily, and after an import) */
  icloudBackup?: boolean;
  /** When FamilyFin last saved its iCloud backup (ISO time). */
  lastICloudBackup?: string;
  /** When a backup file was last shared (ISO time); counts as a backup for the Home reminder. */
  lastFileBackup?: string;
  /** "Later" on the backup reminder (YYYY-MM-DD): quiet for 14 days. */
  backupNudgeAt?: string;
  /** Play versionCode whose "new version" card was closed; it comes back only for a newer one. */
  updateDismissed?: string;
  firstName?: string;
  lastName?: string;
  /** Show the one-time quick tour (set when first-time setup finishes) */
  /** true: the whole tour; 'currency': only the two-country card (a second currency was just turned on). */
  tourPending?: boolean | 'currency';
  /** The one-week Premium trial offer on Home was dismissed */
  trialOfferSeen?: boolean;
  /** When the one-time 24-hour welcome offer started (first app open), ISO time. */
  welcomeOfferStart?: string;
  /** When the in-app review popup was requested (max 3, 60 days apart). */
  reviewAsks?: string[];
  welcomeOfferHidden?: boolean;
  /** The "Try demo" card on Home was closed */
  demoCardHidden?: boolean;
  /** Premium reminders on Home already shown or dismissed, and when the last one was */
  nudgesSeen?: string[];
  nudgeSeenAt?: string;
  /** Yearly plan bought with Play's free trial: when the trial ends (YYYY-MM-DD) */
  trialEndsAt?: string;
  /** Monthly summary notification at the start of each cycle (on unless turned off) */
  monthlySummary?: boolean;
  emergencyAuto?: TopUp & { toId: string };
  /** Hour of day (0–23) for bill and document reminders. Default 9. */
  reminderHour?: number;
  /** Free-plan monthly counters for scans and voice entries. */
  usage?: { month: string; scans: number; voice: number };
}

export interface AppData {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  goals: Goal[];
  members: Member[];
  bills: Bill[];
  emis: EmiPlan[];
  documents: DocumentRecord[];
  trash: Transaction[];
  events: EventBudget[];
  policies: InsurancePolicy[];
  vehicles: Vehicle[];
  claims: MedicalClaim[];
  vault: VaultEntry[];
  challenges: Challenge[];
  group?: FamilyGroup;
  google?: GoogleAccount;
  settings: Settings;
  /** Demo mode: the real data is kept here untouched while sample data is shown */
  demo?: { startedAt: string; backup: Omit<AppData, 'demo'> };
}

export type InsightSeverity = 'alert' | 'warning' | 'tip' | 'good';

export interface Insight {
  id: string;
  severity: InsightSeverity;
  title: string;
  detail: string;
  /** Estimated monthly saving if the user acts on the suggestion. */
  monthlySaving?: number;
  icon: string;
}
