import { CATEGORY_HINTS } from './receipt';
import { normalize } from './text';
import type { Category, Transaction, TxnType } from './types';

/** What we remember about a shop or payer from past entries. */
export interface ShopHint {
  name: string;
  count: number;
  categoryId?: string;
  accountId?: string;
  memberId?: string;
  /** Set only when the amount is (almost) always the same, e.g. rent or school fees. */
  amount?: number;
}

const mostCommon = <T>(list: (T | undefined)[]) => {
  const n = new Map<T, number>();
  for (const x of list) if (x !== undefined) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** Shops (or payers for income) used before, most frequent first, with their usual category, account and member. */
export function shopHistory(txns: Transaction[], type: TxnType): ShopHint[] {
  const by = new Map<string, Transaction[]>();
  for (const t of txns) {
    if (t.type !== type || !t.merchant) continue;
    const k = normalize(t.merchant);
    by.set(k, [...(by.get(k) ?? []), t]);
  }
  return [...by.values()]
    .map((list) => {
      const recent = [...list].sort((a, b) => b.date.localeCompare(a.date));
      const amounts = list.map((t) => t.amount);
      const lo = Math.min(...amounts);
      const hi = Math.max(...amounts);
      return {
        name: recent[0].merchant!.trim(),
        count: list.length,
        categoryId: mostCommon(list.map((t) => t.categoryId)),
        accountId: recent[0].accountId,
        memberId: mostCommon(list.map((t) => t.memberId)),
        amount: list.length >= 2 && hi <= lo * 1.05 ? recent[0].amount : undefined,
      };
    })
    .sort((a, b) => b.count - a.count);
}

/** Past shops matching what's typed: names starting with it first, then names containing it. */
export function suggestShops(history: ShopHint[], typed: string, limit = 5): ShopHint[] {
  const q = normalize(typed);
  if (!q) return [];
  const starts = history.filter((h) => normalize(h.name).startsWith(q));
  const has = history.filter((h) => !normalize(h.name).startsWith(q) && normalize(h.name).includes(q));
  return [...starts, ...has].filter((h) => normalize(h.name) !== q).slice(0, limit);
}

// Brands and words people type (in addition to the receipt hints), checked first.
const TYPED_HINTS: [RegExp, string][] = [
  [/\bkfc\b|mcdonald|starbucks|domino|subway|hardee|shawarma|tim\s*hortons|costa|dunkin|burger|pizza|biryani|restaurant|cafe|hotel\s*food|lunch|dinner|breakfast|snacks?|tea\b|coffee|talabat|zomato|swiggy|careem\s*food|noon\s*food|deliveroo/i, 'dining'],
  [/netflix|spotify|prime\s*video|youtube|osn|shahid|disney|hotstar|icloud|google\s*one|subscription/i, 'subscriptions'],
  [/emirates|flydubai|indigo|air\s*india|air\s*arabia|etihad|spicejet|akasa|flight|air\s*ticket|visa\s*fee|hotel\s*booking|booking\.com|makemytrip|agoda/i, 'travel'],
  [/\brent\b|house\s*rent|ejari/i, 'rent'],
  [/salik|\brta\b|\bnol\b|parking|toll|fastag|uber|careem|taxi|metro|bus\b|petrol|diesel|fuel|adnoc|enoc|emarat|car\s*wash/i, 'transport'],
  [/\bfine\b|challan|traffic\s*fine|municipality|government\s*fee|passport\s*fee/i, 'govt'],
  [/amazon|noon\b|flipkart|myntra|ajio|shein|namshi|ikea|clothes|shoes|dress/i, 'shopping'],
  [/doctor|dentist|pharmacy|medicine|tablets|hospital|clinic|lab\s*test/i, 'health'],
  [/school|tuition|fees|books|uniform|stationery|exam/i, 'education'],
  [/gift|birthday|eid|diwali|onam|christmas|wedding/i, 'festivals'],
  [/salon|haircut|barber|beauty|grooming|parlou?r|spa|gym|fitness/i, 'personal'],
  [/insurance|premium/i, 'insurance'],
  [/\bemi\b|loan/i, 'emi'],
  [/milk|vegetables?|fruits?|grocer|supermarket|hypermarket|lulu|carrefour|kirana|bakala|baqala/i, 'groceries'],
  [/electricity|water\s*bill|\bdewa\b|\bsewa\b|\baddc\b|kseb|gas\s*bill/i, 'utilities'],
  [/recharge|mobile\s*bill|\bdu\b|etisalat|\be&\b|airtel|\bjio\b|broadband|wifi|internet/i, 'telecom'],
];

// Words too common to link an entry to one of your own categories.
const COMMON = new Set(['and', 'the', 'for', 'expenses', 'expense', 'bills', 'bill', 'other', 'misc', 'payment', 'shop', 'store']);
const words = (s: string) => normalize(s).split(/[^a-z0-9ऀ-ൿ]+/).filter((w) => w.length >= 4 && !COMMON.has(w));

/**
 * Best category for what was typed (shop name and/or note), in this order:
 * 1. the category you used for this exact shop before;
 * 2. one of your categories whose name shares a word with it (e.g. "Rayyan books" → "Rayyan school expenses");
 * 3. the category of a past shop sharing a distinctive word (e.g. "Lulu Karama" → like "Lulu Hypermarket");
 * 4. keyword rules (restaurant → Dining, ADNOC → Fuel & Transport, DEWA → Utilities…).
 * Only categories that exist and fit the type (income vs spending) are returned.
 */
export function autoCategory(text: string, txns: Transaction[], categories: Category[], type: TxnType): string | undefined {
  const q = normalize(text);
  if (!q || type === 'transfer') return undefined;
  const fits = (id?: string) => {
    const c = categories.find((x) => x.id === id);
    return c && (type === 'income' ? c.kind === 'income' : c.kind !== 'income') ? c.id : undefined;
  };
  const past = txns.filter((t) => t.type === type && t.categoryId);
  const exact = fits(mostCommon(past.filter((t) => t.merchant && normalize(t.merchant) === q).map((t) => t.categoryId)));
  if (exact) return exact;
  const typed = words(q);
  const own = categories.find((c) => fits(c.id) && words(c.name).some((w) => typed.includes(w)));
  if (own) return own.id;
  const similar = fits(mostCommon(past.filter((t) => t.merchant && words(t.merchant).some((w) => typed.includes(w))).map((t) => t.categoryId)));
  if (similar) return similar;
  if (type === 'income') return undefined;
  for (const [re, id] of [...TYPED_HINTS, ...CATEGORY_HINTS]) if (re.test(q) && fits(id)) return id;
  return undefined;
}

/** Most used categories for this type, for the one-tap row. */
export function topCategories(txns: Transaction[], categories: Category[], type: TxnType, limit = 5): Category[] {
  const n = new Map<string, number>();
  for (const t of txns) if (t.type === type && t.categoryId) n.set(t.categoryId, (n.get(t.categoryId) ?? 0) + 1);
  const fit = categories.filter((c) => (type === 'income' ? c.kind === 'income' : c.kind !== 'income'));
  return [...fit].sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0)).slice(0, limit);
}

/** Days in a row, ending today (or yesterday), with at least one entry: a gentle habit nudge. */
export function loggingStreak(txns: Transaction[], today: string): number {
  const days = new Set(txns.map((t) => t.date));
  const d = new Date(`${today}T00:00:00`);
  if (!days.has(today)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/** What one more expense does to its category this cycle: spent so far, entries, and the budget if set. */
export function categoryImpact(cycleTxns: Transaction[], budgets: { categoryId: string; monthlyLimit: number }[], categoryId: string, amount: number) {
  const same = cycleTxns.filter((t) => t.type === 'expense' && t.categoryId === categoryId);
  const before = same.reduce((s, t) => s + t.amount, 0);
  const limit = budgets.find((b) => b.categoryId === categoryId)?.monthlyLimit ?? 0;
  const after = before + amount;
  // Budget alert while spending: this entry leaves the category over budget (100) or at 80%+ of it (80).
  const alert = !limit || amount <= 0 ? null : after > limit ? 100 : after >= limit * 0.8 ? 80 : null;
  return { before, after, count: same.length + 1, limit, left: limit ? limit - after : null, alert: alert as 80 | 100 | null, pct: limit ? Math.round((after / limit) * 100) : 0 };
}
