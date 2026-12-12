import { computeBalances } from './balances';
import { formatMoney } from './money';
import { personBalances } from './money2';
import { currencyInfo } from './region';
import { curOf, viewCodes, viewFor } from './currencyView';
import type { AppData, VaultEntry } from './types';

type Extra = { key: string; label: string; placeholder?: string };
export interface VaultCategory {
  key: string;
  group: string;
  label: string;
  icon: string;
  hint: string;
  /** Ask for a nominee and warn when it is missing. */
  nominee?: boolean;
  extra?: Extra[];
  /** Form fields that don't apply to this topic. A hidden value is also left out of the totals. */
  hide?: ('value' | 'holder' | 'where' | 'contact')[];
  /** Labels for the name and contact fields, e.g. 'Name' and 'Phone'. */
  titleLabel?: string;
  contactLabel?: string;
}

const last4: Extra = { key: 'last4', label: 'Number (last 4 digits only)', placeholder: 'e.g. 4321' };

/** Everything a family may need to know, grouped. Keys of older entries ('contact', 'instruction', 'other') are kept. */
export const VAULT_CATEGORIES: VaultCategory[] = [
  { key: 'bank', group: 'Banking & cash', label: 'Bank accounts', icon: 'business-outline', hint: 'Savings, current, NRE/NRO, salary accounts', nominee: true, extra: [last4, { key: 'branch', label: 'Branch' }] },
  { key: 'locker', group: 'Banking & cash', label: 'Bank lockers', icon: 'lock-closed-outline', hint: 'Locker number and where the key is', nominee: true, extra: [{ key: 'lockerNo', label: 'Locker number' }, { key: 'key', label: 'Where is the key' }], hide: ['value'] },
  { key: 'cash', group: 'Banking & cash', label: 'Cash at home', icon: 'cash-outline', hint: 'Where cash is kept' },
  { key: 'deposit', group: 'Banking & cash', label: 'Fixed & recurring deposits', icon: 'time-outline', hint: 'FDs, RDs, post office deposits', nominee: true, extra: [{ key: 'maturity', label: 'Maturity date' }] },
  { key: 'mutual_fund', group: 'Investments', label: 'Mutual funds & SIPs', icon: 'trending-up-outline', hint: 'Folio, app or advisor', nominee: true, extra: [{ key: 'platform', label: 'App / advisor', placeholder: 'e.g. Groww, Kuvera, bank' }] },
  { key: 'stocks', group: 'Investments', label: 'Shares (demat)', icon: 'stats-chart-outline', hint: 'Broker and demat account', nominee: true, extra: [{ key: 'broker', label: 'Broker', placeholder: 'e.g. Zerodha' }] },
  { key: 'foreign_stocks', group: 'Investments', label: 'Foreign stocks, ESOP & RSU', icon: 'globe-outline', hint: 'US shares, employer stock plans', nominee: true, extra: [{ key: 'broker', label: 'Broker / plan', placeholder: 'e.g. Vested, E*TRADE, employer plan' }, { key: 'country', label: 'Country' }] },
  { key: 'nps', group: 'Investments', label: 'NPS & pension funds', icon: 'umbrella-outline', hint: 'PRAN and pension plans', nominee: true, extra: [last4] },
  { key: 'bonds', group: 'Investments', label: 'Bonds & savings schemes', icon: 'ribbon-outline', hint: 'Sovereign gold bonds, NSC, KVP, SCSS', nominee: true },
  { key: 'crypto', group: 'Investments', label: 'Crypto', icon: 'logo-bitcoin', hint: 'Exchange or wallet. Never write keys or passwords here.', extra: [{ key: 'platform', label: 'Exchange / wallet' }] },
  { key: 'gold', group: 'Gold, property & vehicles', label: 'Gold & jewellery', icon: 'diamond-outline', hint: 'Weight and where it is kept', extra: [{ key: 'grams', label: 'Weight (grams)' }] },
  { key: 'property', group: 'Gold, property & vehicles', label: 'Land, house & flats', icon: 'home-outline', hint: 'Address and where the documents are', extra: [{ key: 'address', label: 'Address / location' }] },
  { key: 'vehicle', group: 'Gold, property & vehicles', label: 'Vehicles', icon: 'car-outline', hint: 'Registration and where the RC is', extra: [{ key: 'regNo', label: 'Registration number' }] },
  { key: 'epf', group: 'Job & retirement', label: 'EPF / PF', icon: 'briefcase-outline', hint: 'UAN and employer', nominee: true, extra: [{ key: 'uan', label: 'UAN (last 4 digits)' }, { key: 'employer', label: 'Employer' }] },
  { key: 'ppf', group: 'Job & retirement', label: 'PPF', icon: 'shield-outline', hint: 'Bank or post office', nominee: true, extra: [last4] },
  { key: 'gratuity', group: 'Job & retirement', label: 'Gratuity / end-of-service', icon: 'cash-outline', hint: 'Employer and HR contact', extra: [{ key: 'employer', label: 'Employer' }] },
  { key: 'employer_benefit', group: 'Job & retirement', label: 'Employer death benefit & group life cover', icon: 'people-outline', hint: 'Group life, death-in-service benefit', nominee: true, extra: [{ key: 'employer', label: 'Employer' }] },
  { key: 'pension', group: 'Job & retirement', label: 'Pension', icon: 'hourglass-outline', hint: 'Government or private pension', nominee: true },
  { key: 'term', group: 'Insurance', label: 'Term insurance', icon: 'shield-checkmark-outline', hint: 'Insurer, policy number, cover', nominee: true, extra: [{ key: 'policyNo', label: 'Policy number' }] },
  { key: 'life', group: 'Insurance', label: 'Life insurance (LIC etc.)', icon: 'heart-outline', hint: 'Endowment, money-back, ULIP', nominee: true, extra: [{ key: 'policyNo', label: 'Policy number' }] },
  { key: 'health', group: 'Insurance', label: 'Health / medical insurance', icon: 'medkit-outline', hint: 'Policy number and cashless helpline', extra: [{ key: 'policyNo', label: 'Policy number' }, { key: 'helpline', label: 'Cashless / TPA helpline' }] },
  { key: 'accident', group: 'Insurance', label: 'Accident & other insurance', icon: 'bandage-outline', hint: 'Personal accident, travel, home, vehicle', nominee: true, extra: [{ key: 'policyNo', label: 'Policy number' }] },
  { key: 'credit_card', group: 'What we owe', label: 'Credit cards', icon: 'card-outline', hint: 'Who to inform, what is owed', extra: [last4] },
  { key: 'loan', group: 'What we owe', label: 'Loans', icon: 'document-text-outline', hint: 'Home, car, personal, gold loans', extra: [{ key: 'lender', label: 'Lender' }] },
  { key: 'borrowed', group: 'What we owe', label: 'Money borrowed from people', icon: 'arrow-down-circle-outline', hint: 'From relatives and friends' },
  { key: 'lent', group: 'Owed to us', label: 'Money lent to people', icon: 'arrow-up-circle-outline', hint: 'So the family can collect it' },
  { key: 'deposits_back', group: 'Owed to us', label: 'Deposits to get back', icon: 'return-down-back-outline', hint: 'Rent, utility, school deposits' },
  { key: 'will', group: 'Important papers', label: 'Will', icon: 'create-outline', hint: 'Where the will is and who the executor is', hide: ['value'] },
  { key: 'id_docs', group: 'Important papers', label: 'Passports, visas & IDs', icon: 'id-card-outline', hint: 'Passport, visa, Emirates ID, Aadhaar, PAN', hide: ['value', 'contact'] },
  { key: 'certificates', group: 'Important papers', label: 'Certificates', icon: 'school-outline', hint: 'Birth, marriage, education', hide: ['value', 'contact'] },
  { key: 'contact', group: 'People to call', label: 'Who to call first', icon: 'call-outline', hint: 'Name, relation and phone', hide: ['value', 'holder', 'where'], titleLabel: 'Name', contactLabel: 'Phone' },
  { key: 'professionals', group: 'People to call', label: 'Advisors & helpers', icon: 'person-outline', hint: 'CA, lawyer, insurance agent, employer HR', hide: ['value', 'holder', 'where'], titleLabel: 'Name', contactLabel: 'Phone' },
  { key: 'instruction', group: 'My message', label: 'First steps & a note for my family', icon: 'chatbox-ellipses-outline', hint: 'What to do first, and anything you want to say', hide: ['value', 'holder', 'where', 'contact'], titleLabel: 'Title' },
  { key: 'other', group: 'My message', label: 'Anything else', icon: 'folder-outline', hint: 'Anything else the family should know' },
];

export const VAULT_GROUPS = [...new Set(VAULT_CATEGORIES.map((c) => c.group))];

/** Built-in topics plus the family's own topics (and groups) from Settings. */
export function allCategories(data: AppData): VaultCategory[] {
  return [...VAULT_CATEGORIES, ...(data.settings.vaultCustom ?? []).map((c) => ({ ...c, icon: 'bookmark-outline', hint: 'Your own topic', nominee: true }))];
}
export const allGroups = (cats: VaultCategory[]) => [...new Set(cats.map((c) => c.group))];

/** Entries whose topic no longer exists (retired keys, deleted custom topics) show under "Anything else". */
export const categoryOf = (e: VaultEntry, cats: VaultCategory[] = VAULT_CATEGORIES) => (cats.some((c) => c.key === e.section) ? e.section : 'other');

/** Items the app already knows about, shown in the vault without typing. */
export interface AutoItem {
  linkedId: string;
  section: string;
  title: string;
  value?: number;
  nominee?: string;
  extra?: Record<string, string>;
  /** Two-currency users: set when the item is in the home-country currency */
  currency?: string;
}

const POLICY_SECTION: Record<string, string> = { term: 'term', life: 'life', health: 'health', vehicle: 'accident', home: 'accident', travel: 'accident', other: 'accident' };

export function autoItems(data: AppData): AutoItem[] {
  const bal = computeBalances(data.accounts, data.transactions);
  const out: AutoItem[] = [];
  const cur = (x: { currency?: string }) => (curOf(x, data.settings) === data.settings.currencyCode ? undefined : curOf(x, data.settings));
  const bySection: Record<string, string> = { bank: 'bank', wallet: 'bank', cash: 'cash', deposit: 'deposit', investment: 'mutual_fund', gold: 'gold', property: 'property', credit_card: 'credit_card', loan: 'loan' };
  // Investments go to their own topic: PPF under PPF, EPF under EPF, shares under Shares…
  const byKind: Record<string, string> = { stocks: 'stocks', foreign_stocks: 'foreign_stocks', bonds: 'bonds', govt_scheme: 'bonds', ppf: 'ppf', epf: 'epf', nps: 'nps', crypto: 'crypto', chit: 'other', other: 'other' };
  for (const a of data.accounts) {
    const section =
      a.type !== 'investment' ? bySection[a.type] : a.investKind === 'epf' && a.sub === 'gratuity' ? 'gratuity' : a.investKind === 'nps' && a.sub === 'pension' ? 'pension' : (byKind[a.investKind ?? ''] ?? 'mutual_fund');
    if (!section || a.archived) continue;
    const owed = a.type === 'credit_card' || a.type === 'loan';
    const extra: Record<string, string> | undefined = a.goldGrams ? { grams: String(a.goldGrams) } : a.property?.address ? { address: a.property.address } : undefined;
    out.push({ linkedId: a.id, section, title: a.name, value: Math.round(owed ? Math.max(0, -(bal[a.id] ?? 0)) : bal[a.id] ?? 0), extra, currency: cur(a) });
  }
  for (const p of data.policies) out.push({ linkedId: p.id, section: POLICY_SECTION[p.type] ?? 'accident', title: `${p.name}${p.insurer ? ` (${p.insurer})` : ''}`, value: p.sumAssured, nominee: p.nominee, extra: p.policyNo ? { policyNo: p.policyNo } : undefined, currency: cur(p) });
  for (const v of data.vehicles) out.push({ linkedId: v.id, section: 'vehicle', title: v.name, extra: v.regNo ? { regNo: v.regNo } : undefined });
  for (const d of data.documents) out.push({ linkedId: d.id, section: 'id_docs', title: d.name });
  // Money lent or borrowed, per currency (the main one keeps its old link id)
  for (const code of viewCodes(data.settings)) {
    const home = code !== data.settings.currencyCode;
    for (const p of personBalances(viewFor(data, code).transactions)) {
      if (p.balance) out.push({ linkedId: `person:${p.person}${home ? `@${code}` : ''}`, section: p.balance > 0 ? 'lent' : 'borrowed', title: p.person, value: Math.abs(p.balance), currency: home ? code : undefined });
    }
  }
  return out;
}

/** One row per item: the user's entry, or the app's item with any details the user added to it. */
export interface VaultRow {
  key: string;
  section: string;
  title: string;
  entry?: VaultEntry;
  auto?: AutoItem;
  nominee?: string;
  value?: number;
  /** Unlinked entries only: the value is in this currency, not the home one. */
  currency?: string;
  extra?: Record<string, string>;
}

/** A row's value in its own currency: foreign values are a record only and are never converted. */
export function vaultMoney(value: number, currency: string | undefined, money: (n: number) => string): string {
  if (!currency) return money(value);
  const c = currencyInfo(currency);
  return c.code === currency ? formatMoney(value, c.symbol, c.locale, c.decimals ?? 0) : `${currency} ${value.toLocaleString()}`;
}

export function vaultRows(data: AppData): VaultRow[] {
  const linked = new Map(data.vault.filter((e) => e.linkedId).map((e) => [e.linkedId!, e]));
  const rows: VaultRow[] = autoItems(data).map((a) => {
    const e = linked.get(a.linkedId);
    return { key: a.linkedId, section: a.section, title: a.title, auto: a, entry: e, nominee: e?.nominee || a.nominee, value: e?.value ?? a.value, currency: a.currency, extra: { ...a.extra, ...e?.extra } };
  });
  const autoIds = new Set(rows.map((r) => r.key));
  const cats = allCategories(data);
  for (const e of data.vault) {
    if (e.linkedId && autoIds.has(e.linkedId)) continue;
    rows.push({ key: e.id, section: categoryOf(e, cats), title: e.title, entry: e, nominee: e.nominee, value: e.value, currency: e.currency, extra: e.extra });
  }
  return rows;
}

export interface Readiness {
  /** 0–100: share of categories that have an item or are marked "I don't have this". */
  percent: number;
  done: number;
  total: number;
  /** Items in nominee categories with no nominee recorded. */
  missingNominee: VaultRow[];
  /** Items with no "where to find it". */
  missingWhere: VaultRow[];
}

export function readiness(data: AppData, rows = vaultRows(data)): Readiness {
  const na = new Set(data.settings.vaultNA ?? []);
  const has = new Set(rows.map((r) => r.section));
  const cats = allCategories(data);
  const done = cats.filter((c) => has.has(c.key) || na.has(c.key)).length;
  const nomineeCats = new Set(cats.filter((c) => c.nominee).map((c) => c.key));
  return {
    percent: Math.round((done / cats.length) * 100),
    done,
    total: cats.length,
    missingNominee: rows.filter((r) => nomineeCats.has(r.section) && !r.nominee),
    missingWhere: rows.filter((r) => !r.entry?.where && !['contact', 'professionals', 'instruction', 'other', 'borrowed', 'lent'].includes(r.section)),
  };
}

/** True when a note looks like it holds a secret that should never be stored or shared. */
export function looksSecret(text: string): boolean {
  return /\b(pin|password|passcode|cvv|otp|mpin|upi pin)\b/i.test(text) || /\d{12,19}/.test(text.replace(/(\d)[\s-]+(?=\d)/g, '$1'));
}

// Tolerates missing text (old entries, unnamed members): an empty field must never stop the file being made.
const esc = (s?: string | null) => (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Printable family file: "Start here" first, then each category the family has. */
const GROUP_LOOK: Record<string, [string, string]> = {
  'Banking & cash': ['🏦', '#0E4D64'],
  Investments: ['📈', '#0E8A7A'],
  'Gold, property & vehicles': ['🏠', '#B8912F'],
  'Job & retirement': ['💼', '#2F6FC4'],
  Insurance: ['🛡️', '#7A4FD0'],
  'What we owe': ['💳', '#C2414F'],
  'Owed to us': ['🤝', '#0B6E4F'],
  'Important papers': ['📄', '#5B6B7A'],
  'People to call': ['📞', '#0E4D64'],
  'My message': ['💌', '#B8912F'],
};
const COVER = new Set(['term', 'life', 'health', 'accident', 'employer_benefit']);
const OWED = new Set(['credit_card', 'loan', 'borrowed']);

/** What the family has, the insurance cover and what is owed: one total per currency (never converted), main first. */
export function vaultTotals(rows: VaultRow[], cats: VaultCategory[], money: (n: number) => string) {
  const noValue = new Set(cats.filter((c) => c.hide?.includes('value')).map((c) => c.key));
  const sum = (f: (r: VaultRow) => boolean) => {
    const by = new Map<string, number>([['', 0]]);
    for (const r of rows.filter((r) => f(r) && !noValue.has(r.section))) by.set(r.currency ?? '', (by.get(r.currency ?? '') ?? 0) + (r.value ?? 0));
    return [...by].filter(([c, v]) => !c || v).map(([c, v]) => vaultMoney(v, c || undefined, money)).join(' · ');
  };
  return { assets: sum((r) => !COVER.has(r.section) && !OWED.has(r.section)), cover: sum((r) => COVER.has(r.section)), owed: sum((r) => OWED.has(r.section)) };
}

/**
 * The family file as a printable page: a cover with the totals and how ready the file is, "Start here",
 * then each group of items. `sample` marks it as an example (watermark and a closing note about Premium).
 */
export function vaultHtml(data: AppData, money: (n: number) => string, owner: string, on: Date, sample = false, forWhom?: string): string {
  const rows = vaultRows(data);
  const cats = allCategories(data);
  const ready = readiness(data, rows);
  const nomineeCats = new Set(cats.filter((c) => c.nominee).map((c) => c.key));
  const { assets, cover, owed } = vaultTotals(rows, cats, money);
  const withNominee = rows.filter((r) => nomineeCats.has(r.section) && r.nominee).length;
  const needNominee = rows.filter((r) => nomineeCats.has(r.section)).length;

  const field = (label: string, v?: string) => (v ? `<div class="f"><span>${esc(label)}</span>${esc(v)}</div>` : '');
  const card = (r: VaultRow, color: string) => {
    const cat = cats.find((c) => c.key === r.section);
    const nominee = nomineeCats.has(r.section) ? (r.nominee ? `<span class="ok">✓ Nominee: ${esc(r.nominee)}</span>` : '<span class="warn">⚠ No nominee</span>') : '';
    return `<div class="item" style="border-left-color:${color}">
      <div class="t">${esc(r.title)}${r.value && !cat?.hide?.includes('value') ? `<span class="v" style="color:${color}">${esc(vaultMoney(r.value, r.currency, money))}</span>` : ''}</div>
      ${nominee}<div class="grid">${field('Holder', r.entry?.holder)}${field('Where to find it', r.entry?.where)}${field(cat?.contactLabel ?? 'Contact', r.entry?.contact)}
      ${(cat?.extra ?? []).map((x) => field(x.label, r.extra?.[x.key])).join('')}</div>${r.entry?.detail ? `<div class="note">${esc(r.entry.detail)}</div>` : ''}</div>`;
  };
  const firstSteps = rows.filter((r) => r.section === 'instruction');
  const callFirst = rows.filter((r) => r.section === 'contact');
  const groups = allGroups(cats).map((g) => {
    const [emoji, color] = GROUP_LOOK[g] ?? ['📁', '#0E4D64'];
    const body = cats
      .filter((c) => c.group === g && !['instruction', 'contact'].includes(c.key))
      .map((c) => {
        const items = rows.filter((r) => r.section === c.key);
        return items.length ? `<h3>${esc(c.label)} <small>${items.length}</small></h3>${items.map((r) => card(r, color)).join('')}` : '';
      })
      .join('');
    return body ? { g, emoji, color, html: `<h2 style="border-color:${color}"><i style="background:${color}">${emoji}</i>${esc(g)}</h2>${body}` } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);

  const stat = (label: string, v: string, c: string) => `<div class="stat"><div class="sv" style="color:${c}">${v}</div><div class="sl">${label}</div></div>`;
  return `<html><head><meta charset="utf-8"><style>
    @page{margin:16mm 14mm}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
    body{font-family:-apple-system,Roboto,'Segoe UI',Arial,sans-serif;color:#1F2937;margin:0;font-size:11.5px;line-height:1.45}
    .cover{background:linear-gradient(135deg,#1B1F5E,#0E4D64 60%,#0B6E4F);color:#fff;border-radius:18px;padding:22px 24px;position:relative;overflow:hidden}
    .cover:after{content:"";position:absolute;width:220px;height:220px;border-radius:50%;background:rgba(255,255,255,.07);top:-90px;right:-60px}
    .pill{display:inline-block;background:#FFD978;color:#1B1F5E;font-weight:900;font-size:9px;letter-spacing:1.5px;padding:4px 10px;border-radius:99px}
    .cover h1{font-size:26px;margin:10px 0 2px;letter-spacing:-.5px}.cover .sub{color:#FFD978;font-weight:700;font-size:13px}
    .cover .by{opacity:.8;margin-top:8px;font-size:11px}
    .stats{display:flex;gap:8px;margin-top:16px;position:relative;z-index:1}
    .stat{flex:1;background:rgba(255,255,255,.12);border-radius:12px;padding:9px 10px}.sv{font-size:15px;font-weight:900}.sl{font-size:9.5px;opacity:.85;color:#fff}
    .ready{display:flex;align-items:center;gap:14px;border:1px solid #ECE8DE;border-radius:14px;padding:12px 14px;margin:14px 0;background:#FBFAF7}
    .ring{width:58px;height:58px;border-radius:50%;background:conic-gradient(#0E8A7A ${ready.percent * 3.6}deg,#ECE8DE 0);display:flex;align-items:center;justify-content:center;flex:none}
    .ring b{background:#FBFAF7;width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px}
    .start{background:#FFF8E6;border:1.5px solid #E5C46A;border-radius:14px;padding:14px 16px;margin:14px 0;page-break-inside:avoid}
    .start h2{margin:0 0 6px;border:none;padding:0;color:#7A5A12}.step{margin:6px 0}
    .call{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.call div{background:#fff;border:1px solid #F0DFA8;border-radius:10px;padding:7px 10px;min-width:45%}
    .toc{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px}.toc span{border-radius:99px;padding:4px 10px;font-weight:700;font-size:10.5px;color:#fff}
    h2{font-size:16px;margin:22px 0 8px;padding-bottom:6px;border-bottom:2px solid;display:flex;align-items:center;gap:8px;page-break-after:avoid}
    h2 i{font-style:normal;width:26px;height:26px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;font-size:14px}
    h3{font-size:12.5px;margin:12px 0 6px;color:#374151;page-break-after:avoid}h3 small{background:#F1EFE9;border-radius:99px;padding:1px 7px;font-size:10px;color:#6B7280}
    .item{border:1px solid #ECE8DE;border-left:4px solid;border-radius:10px;padding:9px 12px;margin:7px 0;page-break-inside:avoid;background:#fff}
    .t{font-weight:800;font-size:12.5px}.v{float:right;font-weight:900}
    .ok,.warn{display:inline-block;margin-top:4px;border-radius:99px;padding:2px 8px;font-size:10px;font-weight:800}.ok{background:#E6F4F0;color:#0E8A7A}.warn{background:#FDF0E1;color:#B45309}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:3px 14px;margin-top:5px}.f span{display:block;font-size:9px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:#9CA3AF}
    .note{margin-top:6px;background:#F7F6F2;border-radius:8px;padding:6px 8px;font-style:italic;color:#4B5563}
    .alert{background:#FDF0E1;border-radius:12px;padding:10px 14px;margin:10px 0;color:#92400E;page-break-inside:avoid}
    .foot{margin-top:24px;border-top:1px solid #ECE8DE;padding-top:8px;color:#9CA3AF;font-size:10px;text-align:center}
    .mark{position:fixed;top:46%;left:-10%;right:-10%;text-align:center;font-size:22px;font-weight:900;letter-spacing:2px;color:rgba(184,145,47,.13);transform:rotate(-28deg);z-index:0;pointer-events:none}
    .wm{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:110px;font-weight:900;color:rgba(14,77,100,.06);transform:rotate(-28deg);z-index:0;pointer-events:none}
    .cta{background:linear-gradient(135deg,#141A4A,#3B2275 60%,#7A5A12);color:#fff;border-radius:18px;padding:20px 22px;margin-top:22px;page-break-inside:avoid}
    .cta h2{border:none;color:#FFD978;margin:0 0 6px;padding:0}.cta li{margin:4px 0}
  </style></head><body>
    ${sample ? '<div class="wm">SAMPLE</div>' : ''}
    ${forWhom ? `<div class="mark">PREPARED FOR ${esc(forWhom.toUpperCase())}<br>${on.toDateString().toUpperCase()} · DO NOT FORWARD</div>` : ''}
    <div class="cover">
      <span class="pill">${sample ? 'SAMPLE · MADE-UP DETAILS' : 'PRIVATE &amp; CONFIDENTIAL'}</span>
      <h1>Our Family File</h1>
      <div class="sub">Everything my family should know, in one place</div>
      <div class="by">Prepared by ${esc(owner)}${forWhom ? ` for <b>${esc(forWhom)}</b>` : ''} with FamilyFin · ${on.toDateString()}</div>
      <div class="stats">${stat('Assets recorded', esc(assets), '#7EE3B5')}${stat('Insurance cover', esc(cover), '#FFD978')}${stat('What we owe', esc(owed), '#FF9E8A')}${stat('Items', String(rows.length), '#fff')}</div>
    </div>
    <div class="ready"><div class="ring"><b>${ready.percent}%</b></div><div><b style="font-size:13px">This file is ${ready.percent}% complete</b><br>
      ${ready.done} of ${ready.total} topics covered · ${withNominee} of ${needNominee} items have a nominee</div></div>
    <div class="start"><h2>⭐ Start here</h2>
      ${firstSteps.length ? firstSteps.map((r, i) => `<div class="step"><b>${i + 1}. ${esc(r.title)}</b><br>${esc(r.entry?.detail ?? '')}</div>`).join('') : '<div class="step">Call the people below first.</div>'}
      ${callFirst.length ? `<b>📞 Who to call first</b><div class="call">${callFirst.map((r) => `<div><b>${esc(r.title)}</b><br>${esc(r.entry?.contact ?? '')}${r.entry?.detail ? `<br><span style="color:#6B7280">${esc(r.entry.detail)}</span>` : ''}</div>`).join('')}</div>` : ''}
    </div>
    <div class="toc">${groups.map((x) => `<span style="background:${x.color}">${x.emoji} ${esc(x.g)}</span>`).join('')}</div>
    ${ready.missingNominee.length ? `<div class="alert"><b>⚠ ${ready.missingNominee.length} item${ready.missingNominee.length === 1 ? ' has' : 's have'} no nominee:</b> ${ready.missingNominee.map((r) => esc(r.title)).join(', ')}. Add one at the bank or office so money isn't stuck.</div>` : ''}
    ${groups.map((x) => x.html).join('')}
    ${sample ? `<div class="cta"><h2>💎 Make your own family file</h2>
      If something happened to you tomorrow, would your family know where everything is? Most families don't, and money gets stuck for years.
      <ul><li>Bank accounts, lockers, insurance and investments filled in from your FamilyFin data</li><li>Nominee checks so nothing is left unclaimed</li>
      <li>A password-locked PDF to share with the people you trust</li><li>A gentle reminder to keep it up to date</li></ul>
      <b style="color:#FFD978">Money Vault is part of FamilyFin Premium. Try it free for 7 days.</b></div>` : ''}
    <div class="foot">Never write PINs or passwords here. Account numbers show only the last 4 digits. · Made with FamilyFin</div>
  </body></html>`;
}
