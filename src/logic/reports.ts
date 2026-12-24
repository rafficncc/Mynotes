import { expenses, FIXED_CATEGORY_IDS, incomes, monthlyTotals, spendByCategory, spendByMember, spendByMerchant, spendByPaymentMode, sum, type Slice } from './analytics';
import { computeBalances, computeNetWorth } from './balances';
import { addDays, cycleBounds, monthLabel, parseDate, shiftMonthKey, toISODate } from './dates';
import { dailyBarsSvg, donutSvg, esc, hBars, monthBarsSvg, PDF_CSS } from './pdfCharts';
import type { Account, AppData, Category, Transaction } from './types';

export const inRange = (txns: Transaction[], from: string, to: string) => txns.filter((t) => t.date >= from && t.date <= to);

export interface RangeReport {
  income: number;
  expense: number;
  saved: number;
  byCategory: Slice[];
  count: number;
}

export function rangeReport(txns: Transaction[], categories: Category[], from: string, to: string): RangeReport {
  const list = inRange(txns, from, to);
  const income = sum(incomes(list));
  const expense = sum(expenses(list));
  return { income, expense, saved: income - expense, byCategory: spendByCategory(list, categories), count: list.length };
}

export interface CompareRow {
  key: string;
  label: string;
  a: number;
  b: number;
  /** b − a */
  change: number;
  /** Percent change from a to b; null when a is 0 */
  pct: number | null;
}

/** Category-by-category comparison of two date ranges (e.g. last month vs this month). */
export function compareRanges(txns: Transaction[], categories: Category[], a: [string, string], b: [string, string]): CompareRow[] {
  const ca = new Map(spendByCategory(inRange(txns, ...a), categories).map((s) => [s.key, s]));
  const cb = new Map(spendByCategory(inRange(txns, ...b), categories).map((s) => [s.key, s]));
  return [...new Set([...ca.keys(), ...cb.keys()])]
    .map((key) => {
      const va = ca.get(key)?.value ?? 0;
      const vb = cb.get(key)?.value ?? 0;
      return { key, label: (ca.get(key) ?? cb.get(key))!.label, a: va, b: vb, change: vb - va, pct: va ? Math.round(((vb - va) / va) * 100) : null };
    })
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
}

/** Calendar month range for a 'YYYY-MM' key. */
export function monthRange(key: string): [string, string] {
  const [y, m] = key.split('-').map(Number);
  return [`${key}-01`, toISODate(new Date(y, m, 0))];
}

/**
 * Net worth at the end of each of the last `months` months, replaying transactions up to that day.
 * shortcut: property / investment values use today's figure for every month (no valuation history).
 */
type NetWorthPoint = { key: string; label: string; net: number; liabilities: number; investments: number; liquid: number };
export function netWorthHistory(accounts: Account[], txns: Transaction[], on: Date, months = 12): NetWorthPoint[] {
  const nowKey = toISODate(on).slice(0, 7);
  const out: NetWorthPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const key = shiftMonthKey(nowKey, -i);
    const end = i === 0 ? toISODate(on) : monthRange(key)[1];
    const nw = computeNetWorth(accounts, computeBalances(accounts, txns.filter((t) => t.date <= end)));
    out.push({ key, label: monthLabel(key), net: Math.round(nw.net), liabilities: Math.round(nw.liabilities), investments: Math.round(nw.byGroup.investment), liquid: Math.round(nw.liquid) });
  }
  return out;
}

/** Spend in the 7 days ending `end` vs the 7 days before. */
export function weeklySummary(txns: Transaction[], end: Date): { spent: number; previous: number; pct: number | null } {
  const to = toISODate(end);
  const from = toISODate(addDays(end, -6));
  const prevTo = toISODate(addDays(end, -7));
  const prevFrom = toISODate(addDays(end, -13));
  const spent = sum(expenses(inRange(txns, from, to)));
  const previous = sum(expenses(inRange(txns, prevFrom, prevTo)));
  return { spent, previous, pct: previous ? Math.round(((spent - previous) / previous) * 100) : null };
}

export interface YearReview {
  year: number;
  spent: number;
  earned: number;
  saved: number;
  savingsRate: number;
  topCategory?: Slice;
  topMerchant?: { merchant: string; total: number; count: number };
  biggest?: Transaction;
  cheapestMonth?: { key: string; total: number };
  noSpendDays: number;
  transactions: number;
  billsScanned: number;
}

export function yearReview(data: AppData, year: number, on: Date = new Date()): YearReview {
  const y = String(year);
  const list = data.transactions.filter((t) => t.date.startsWith(y));
  const spentList = expenses(list);
  const spent = sum(spentList);
  const earned = sum(incomes(list));
  const months = new Map<string, number>();
  for (const t of spentList) months.set(t.date.slice(0, 7), (months.get(t.date.slice(0, 7)) ?? 0) + t.amount);
  const cheapest = [...months.entries()].sort((a, b) => a[1] - b[1])[0];
  // Days of the year so far with no "want" spending
  const wantIds = new Set(data.categories.filter((c) => c.kind === 'want').map((c) => c.id));
  const splurgeDays = new Set(spentList.filter((t) => wantIds.has(t.categoryId ?? 'other')).map((t) => t.date));
  const last = year === on.getFullYear() ? on : new Date(year, 11, 31);
  let days = 0;
  for (let d = new Date(year, 0, 1); d <= last; d = addDays(d, 1)) if (!splurgeDays.has(toISODate(d))) days++;
  return {
    year,
    spent,
    earned,
    saved: earned - spent,
    savingsRate: earned > 0 ? Math.round(((earned - spent) / earned) * 100) : 0,
    topCategory: spendByCategory(list, data.categories)[0],
    // Shops only: fixed bills like rent and fees are not a "favourite shop".
    topMerchant: spendByMerchant(list.filter((t) => !FIXED_CATEGORY_IDS.includes(t.categoryId ?? '') && data.categories.find((c) => c.id === t.categoryId)?.kind !== 'saving'), 1)[0],
    biggest: [...spentList].sort((a, b) => b.amount - a.amount)[0],
    cheapestMonth: cheapest ? { key: cheapest[0], total: cheapest[1] } : undefined,
    noSpendDays: days,
    transactions: list.filter((t) => !t.id.includes('~')).length, // spread parts (id~n) aren't extra entries
    billsScanned: list.filter((t) => t.note?.startsWith('Scanned bill')).length,
  };
}

/** Day-by-day spending between two dates (inclusive). */
function dailySpend(txns: Transaction[], from: string, to: string) {
  const by = new Map<string, number>();
  for (const t of expenses(inRange(txns, from, to))) by.set(t.date, (by.get(t.date) ?? 0) + t.amount);
  const out: { date: string; value: number }[] = [];
  for (let d = parseDate(from); toISODate(d) <= to; d = addDays(d, 1)) out.push({ date: toISODate(d), value: by.get(toISODate(d)) ?? 0 });
  return out;
}

const monthName = (key: string) => `${monthLabel(key)} ${key.slice(2, 4)}`;
const longDate = (iso: string) => parseDate(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });

function pdfPage(head: string, title: string, sub: string, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PDF_CSS}</style></head><body>
  <div class="hero"><div class="brand">FamilyFin · ${esc(head)}</div><h1>${esc(title)}</h1><div class="m">${esc(sub)}</div></div>
  ${body}
  <div class="foot">Made with FamilyFin from your own entries · ${esc(longDate(toISODate(new Date())))}</div></body></html>`;
}

function tiles(income: number, spent: number, net: number, money: (n: number) => string, spentNote = '') {
  const kept = income ? Math.round(((income - spent) / income) * 100) : null;
  return `<div class="tiles">
    <div class="tile g1"><div class="k">Income</div><div class="v">${esc(money(income))}</div></div>
    <div class="tile g2"><div class="k">Spent</div><div class="v">${esc(money(spent))}</div>${spentNote ? `<div class="s">${spentNote}</div>` : ''}</div>
    <div class="tile g3"><div class="k">Left</div><div class="v">${esc(money(income - spent))}</div>${kept !== null ? `<div class="s">${kept}% of income</div>` : ''}</div>
    <div class="tile g4"><div class="k">Net worth</div><div class="v">${esc(money(net))}</div></div>
  </div>`;
}

/** The Reports screen's PDF for any dates: summary tiles, charts, budgets, shops, payment methods, members and every transaction. */
export function reportHtml(data: AppData, from: string, to: string, title: string, money: (n: number) => string): string {
  const r = rangeReport(data.transactions, data.categories, from, to);
  const inR = inRange(data.transactions, from, to);
  const list = inR.filter((t) => t.type !== 'transfer').sort((a, b) => a.date.localeCompare(b.date));
  const cat = (id?: string) => data.categories.find((c) => c.id === id)?.name ?? '';
  const acc = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? '';
  const nw = computeNetWorth(data.accounts, computeBalances(data.accounts, data.transactions.filter((t) => t.date <= to)));
  const days = Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000) + 1;
  const sd = data.settings.cycleStartDay ?? 1;
  const span = Math.min(12, Math.max(6, Math.ceil(days / 30)));
  const months = monthlyTotals(data.transactions, to.slice(0, 7), span, sd).map((m) => ({ label: monthName(m.key), income: m.income, expense: m.expense }));
  const shops = spendByMerchant(expenses(inR), 8);
  const pay = spendByPaymentMode(inR, data.accounts);
  const members = data.members.length > 1 ? spendByMember(inR, data.members).filter((m) => m.total > 0) : [];
  const budgets = days <= 31 ? data.budgets.map((b) => ({ label: cat(b.categoryId) || 'Budget', value: sum(expenses(inR).filter((t) => t.categoryId === b.categoryId)), max: b.monthlyLimit })) : [];
  const body = `
  ${tiles(r.income, r.expense, nw.net, money)}
  <section><h2>Where the money went</h2>${donutSvg(r.byCategory, money, money(r.expense))}</section>
  <section><h2>Income vs spending · last ${months.length} months</h2>${monthBarsSvg(months, money)}</section>
  ${days <= 62 ? `<section><h2>Spending day by day</h2>${dailyBarsSvg(dailySpend(data.transactions, from, to))}<div class="key"><span class="dot" style="background:#C2414F"></span>Biggest day</div></section>` : ''}
  ${budgets.length ? `<section><h2>Budgets</h2>${hBars(budgets.map((b) => ({ ...b, color: b.value > b.max ? '#C2414F' : b.value > b.max * 0.8 ? '#B9860F' : '#0B6E4F', extra: `of ${esc(money(b.max))}` })), money)}</section>` : ''}
  <div>
    ${shops.length ? `<section><h2>Top shops</h2>${hBars(shops.map((x) => ({ label: x.merchant, value: x.total, extra: `${x.count}×` })), money)}</section>` : ''}
    ${pay.length ? `<section><h2>How you paid</h2>${hBars(pay.map((x) => ({ label: x.label, value: x.value, extra: `${r.expense ? Math.round((x.value / r.expense) * 100) : 0}%` })), money)}</section>` : ''}
  </div>
  ${members.length ? `<section><h2>Who spent</h2>${hBars(members.map((m) => ({ label: m.name, value: m.total })), money)}</section>` : ''}
  <section style="page-break-inside:auto;break-inside:auto"><h2>All transactions (${list.length})</h2><table class="zebra"><tr><th>Date</th><th>Details</th><th>Category</th><th>Account</th><th class="r">Amount</th></tr>
  ${list.map((t) => `<tr><td>${esc(longDate(t.date))}</td><td>${esc(t.merchant ?? t.note ?? '')}</td><td>${esc(cat(t.categoryId))}</td><td>${esc(acc(t.accountId))}</td><td class="r ${t.type === 'income' ? 'down' : ''}">${t.type === 'income' ? '+' : '−'}${esc(money(t.amount))}</td></tr>`).join('')}</table></section>`;
  return pdfPage('Money report', title, `${longDate(from)} – ${longDate(to)} · ${r.count} entries`, body);
}

/** The monthly money report: last cycle vs the one before, budgets, shops, price rises and plain-English wins/tips. */
export function monthlyReport(data: AppData, key: string, startDay = 1) {
  const span = (k: string) => {
    const b = cycleBounds(k, startDay);
    return inRange(data.transactions, toISODate(b.start), toISODate(b.end));
  };
  const b = cycleBounds(key, startDay);
  const now = span(key);
  const prev = span(shiftMonthKey(key, -1));
  const spent = sum(expenses(now));
  const income = sum(incomes(now));
  const spentBefore = sum(expenses(prev));
  const cats = spendByCategory(expenses(now), data.categories);
  const before = new Map(spendByCategory(expenses(prev), data.categories).map((c) => [c.key, c.value]));
  const changes = cats.map((c) => ({ label: c.label, value: c.value, diff: c.value - (before.get(c.key) ?? 0) }));
  const budgets = data.budgets.map((x) => {
    const used = sum(expenses(now).filter((t) => t.categoryId === x.categoryId));
    return { name: data.categories.find((c) => c.id === x.categoryId)?.name ?? 'Budget', used, limit: x.monthlyLimit };
  });
  const days = new Set(expenses(now).map((t) => t.date)).size;
  const length = Math.round((b.end.getTime() - b.start.getTime()) / 86400000) + 1;
  const wins: string[] = [];
  const tips: string[] = [];
  const drop = [...changes].sort((x, y) => x.diff - y.diff)[0];
  const jump = [...changes].sort((x, y) => y.diff - x.diff)[0];
  if (spentBefore && spent < spentBefore) wins.push(`You spent ${Math.round(((spentBefore - spent) / spentBefore) * 100)}% less than the month before.`);
  if (drop && drop.diff < 0) wins.push(`${drop.label} went down the most.`);
  if (income && spent < income) wins.push(`You kept ${Math.round(((income - spent) / income) * 100)}% of your income.`);
  if (length - days >= 4) wins.push(`${length - days} days with no spending.`);
  const over = budgets.filter((x) => x.used > x.limit);
  if (over.length) tips.push(`Over budget: ${over.map((x) => x.name).join(', ')}. Set a slightly higher limit or plan for it next month.`);
  if (jump && jump.diff > 0) tips.push(`${jump.label} went up the most. Check if that was planned.`);
  if (income && spent >= income) tips.push('You spent all you earned. Try to keep at least 10% aside next month.');
  return { key, from: toISODate(b.start), to: toISODate(b.end), spent, income, spentBefore, cats, changes, budgets, shops: spendByMerchant(expenses(now), 5), wins, tips, noSpendDays: length - days };
}

export function monthlyReportHtml(data: AppData, key: string, startDay: number, money: (n: number) => string, extra: { rises: { merchant: string; before: number; now: number; pct: number }[] }): string {
  const r = monthlyReport(data, key, startDay);
  const nw = computeNetWorth(data.accounts, computeBalances(data.accounts, data.transactions.filter((t) => t.date <= r.to)));
  const name = `${parseDate(r.from).toLocaleString('en', { month: 'long' })} ${r.from.slice(0, 4)}`;
  const pct = r.spentBefore ? Math.round(((r.spent - r.spentBefore) / r.spentBefore) * 100) : null;
  const months = monthlyTotals(data.transactions, key, 6, startDay).map((m) => ({ label: monthName(m.key), income: m.income, expense: m.expense }));
  const inR = inRange(data.transactions, r.from, r.to);
  const pay = spendByPaymentMode(inR, data.accounts);
  const body = `
  ${tiles(r.income, r.spent, nw.net, money, pct === null ? '' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs last month`)}
  ${r.wins.length || r.tips.length ? `<section><div class="cols">${r.wins.length ? `<div><h2>🎉 Wins</h2>${r.wins.map((w) => `<div class="note">${esc(w)}</div>`).join('')}</div>` : ''}${r.tips.length ? `<div><h2>💡 For next month</h2>${r.tips.map((w) => `<div class="note tip">${esc(w)}</div>`).join('')}</div>` : ''}</div></section>` : ''}
  <section><h2>Where the money went</h2>${donutSvg(r.cats, money, money(r.spent))}</section>
  <section><h2>Change from last month</h2>${hBars(r.changes.slice(0, 8).map((c) => ({ label: c.label, value: c.value, extra: c.diff === 0 ? '' : `<span class="${c.diff > 0 ? 'up' : 'down'}">${c.diff > 0 ? '+' : '−'}${esc(money(Math.abs(c.diff)))}</span>` })), money)}</section>
  <section><h2>Income vs spending · last 6 months</h2>${monthBarsSvg(months, money)}</section>
  <section><h2>Spending day by day</h2>${dailyBarsSvg(dailySpend(data.transactions, r.from, r.to))}<div class="key"><span class="dot" style="background:#C2414F"></span>Biggest day · ${r.noSpendDays} no-spend days</div></section>
  ${r.budgets.length ? `<section><h2>Budgets</h2>${hBars(r.budgets.map((x) => ({ label: x.name, value: x.used, max: x.limit, color: x.used > x.limit ? '#C2414F' : x.used > x.limit * 0.8 ? '#B9860F' : '#0B6E4F', extra: `of ${esc(money(x.limit))}` })), money)}</section>` : ''}
  <div>
    ${r.shops.length ? `<section><h2>Top shops</h2>${hBars(r.shops.map((x) => ({ label: x.merchant, value: x.total, extra: `${x.count}×` })), money)}</section>` : ''}
    ${pay.length ? `<section><h2>How you paid</h2>${hBars(pay.map((x) => ({ label: x.label, value: x.value })), money)}</section>` : ''}
  </div>
  ${extra.rises.length ? `<section><h2>Prices that went up</h2><table class="zebra"><tr><th>Shop or bill</th><th class="r">Before</th><th class="r">Now</th><th class="r">Change</th></tr>${extra.rises.map((x) => `<tr><td>${esc(x.merchant)}</td><td class="r">${esc(money(x.before))}</td><td class="r">${esc(money(x.now))}</td><td class="r up">+${x.pct}%</td></tr>`).join('')}</table></section>` : ''}`;
  return pdfPage('Monthly money report', name, `${longDate(r.from)} – ${longDate(r.to)}`, body);
}
