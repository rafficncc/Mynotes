import { generateActions } from './actions';
import { expenses, incomes, spendByCategory, sum } from './analytics';
import { computeBalances, LIABILITY_TYPES, LIQUID_TYPES } from './balances';
import { addDays, cycleBounds, cycleLabel, currentCycleKey, formatShortDate, parseDate, shiftMonthKey, toISODate } from './dates';
import { emiStatus } from './emi';
import { personBalances } from './money2';
import { CATEGORY_HINTS } from './receipt';
import { normalize } from './text';
import type { AccountType, AppData, Transaction } from './types';

/** A reply in the Describe-it chat. Rows are label + amount; `tone` colours the amount. */
export interface Answer {
  title: string;
  sub?: string;
  rows?: { label: string; value: number; tone?: 'good' | 'bad' }[];
}

const ASK_START = /^\s*(how|what|what's|whats|which|who|when|where|show|list|tell|give|did|do|am|is|are|total)\b/i;
const TOPIC = /\b(spen[dt]|spending|expenses?|balance|owe|owes|lent|borrowed|due|upcoming|budget|biggest|largest|highest|top|income|earned|loan|emi)\b/i;

/** True for questions ("food spend this month?", "who owes me") – lines with an amount are entries. */
export function isQuestion(text: string): boolean {
  if (/\?\s*$/.test(text) || ASK_START.test(text)) return true;
  // A year ("in 2026") is not an amount.
  return TOPIC.test(text) && !/\d/.test(text.replace(/\b(19|20)\d\d\b/g, ''));
}

interface Period {
  from: string;
  to: string;
  label: string;
  /** The period before, for "more/less than" (months only). */
  prev?: { from: string; to: string; label: string };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function cyclePeriod(key: string, startDay: number): Period {
  const b = (k: string) => {
    const { start, end } = cycleBounds(k, startDay);
    return { from: toISODate(start), to: toISODate(end), label: cycleLabel(k, startDay) };
  };
  return { ...b(key), prev: b(shiftMonthKey(key, -1)) };
}

function periodOf(q: string, on: Date, startDay: number): Period {
  const d = toISODate(on);
  if (/\btoday\b/.test(q)) return { from: d, to: d, label: 'today' };
  if (/\byesterday\b/.test(q)) {
    const y = toISODate(addDays(on, -1));
    return { from: y, to: y, label: 'yesterday' };
  }
  if (/\b(this|past|last 7 days|the) week\b/.test(q) || /\blast week\b/.test(q)) {
    const back = /\blast week\b/.test(q) ? 7 : 0;
    const monday = addDays(on, -((on.getDay() + 6) % 7) - back);
    return { from: toISODate(monday), to: toISODate(addDays(monday, 6)), label: back ? 'last week' : 'this week' };
  }
  const cur = currentCycleKey(on, startDay);
  if (/\blast month\b/.test(q)) return cyclePeriod(shiftMonthKey(cur, -1), startDay);
  const year = q.match(/\b(19|20)\d\d\b/)?.[0];
  const m = MONTHS.findIndex((x) => new RegExp(`\\b${x}[a-z]*\\b`).test(q));
  if (m >= 0) {
    // "Nov" means the latest November that has started.
    let y = year ? Number(year) : on.getFullYear();
    if (!year && m > on.getMonth()) y -= 1;
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    return cyclePeriod(key, 1);
  }
  if (year || /\b(this|the) year\b/.test(q)) {
    const y = year ?? String(on.getFullYear());
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: y };
  }
  if (/\blast year\b/.test(q)) {
    const y = String(on.getFullYear() - 1);
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: y };
  }
  return cyclePeriod(cur, startDay);
}

const within = (txns: Transaction[], p: { from: string; to: string }) => txns.filter((t) => t.date >= p.from && t.date <= p.to);
const plain = (s: string) => normalize(s.replace(/[^\p{L}\p{N}\s]/gu, ' '));
const words = (s: string) => plain(s).split(' ').filter((w) => w.length > 3);
const GENERIC = new Set(['other', 'care', 'fees', 'delivery', 'income', 'personal', 'money', 'home', 'sent', 'rewards', 'savings']);

/** Category the question is about: a word from a category name, else the same keywords used for receipts. */
function categoryIn(q: string, data: AppData): string | undefined {
  const qw = new Set(words(q));
  const named = data.categories.find((c) => c.kind !== 'income' && words(c.name).some((w) => !GENERIC.has(w) && qw.has(w)));
  if (named) return named.id;
  const hint = CATEGORY_HINTS.find(([re]) => re.test(q))?.[1];
  return hint && data.categories.some((c) => c.id === hint) ? hint : undefined;
}

/** A shop/merchant from past expenses whose name appears in the question. */
function merchantIn(q: string, txns: Transaction[]): string | undefined {
  const nq = ` ${plain(q)} `;
  const seen = new Set<string>();
  for (const t of txns) {
    if (t.type !== 'expense' || !t.merchant) continue;
    const m = plain(t.merchant);
    if (m.length < 3 || seen.has(m)) continue;
    seen.add(m);
    if (nq.includes(` ${m} `)) return t.merchant;
  }
  return undefined;
}

const top = <T,>(list: T[], n = 3) => list.slice(0, n);

/**
 * Answers common questions from the user's own data, on the phone. Returns null when the
 * question is not one it knows – the chat then says what it can answer.
 */
export function answerQuestion(text: string, data: AppData, money: (n: number) => string, on: Date = new Date()): Answer | null {
  const q = text.toLowerCase();
  const startDay = data.settings.cycleStartDay || 1;
  const txns = data.transactions;

  // Who owes whom (lend / borrow)
  if (/\b(owe|owes|owed|lent|borrowed)\b/.test(q)) {
    const iOwe = /\b(i|do i) owe\b|\bborrowed\b/.test(q);
    const list = personBalances(txns).filter((p) => (iOwe ? p.balance < 0 : p.balance > 0));
    if (!list.length) return { title: iOwe ? "You don't owe anyone" : 'Nobody owes you money' };
    const total = list.reduce((s, p) => s + Math.abs(p.balance), 0);
    const n = list.length === 1 ? '1 person' : `${list.length} people`;
    return {
      title: iOwe ? `You owe ${n} ${money(total)}` : `${n} owe${list.length === 1 ? 's' : ''} you ${money(total)}`,
      rows: top(list, 5).map((p) => ({ label: p.person, value: Math.abs(p.balance), tone: iOwe ? 'bad' : 'good' })),
    };
  }

  // When a loan / EMI ends
  if (/\b(loan|emi)\b/.test(q) && /\b(end|ends|finish|over|close|left|remaining)\b/.test(q)) {
    const live = data.emis.map((e) => ({ e, s: emiStatus(e, on) })).filter((x) => !x.s.finished);
    if (!live.length) return { title: 'No running loans or EMIs' };
    const qw = new Set(words(q));
    const named = live.filter((x) => words(x.e.name).some((w) => qw.has(w)));
    const pick = named.length ? named : live;
    if (pick.length === 1) {
      const { e, s } = pick[0];
      const end = s.endDate.toLocaleDateString('en', { month: 'short', year: 'numeric' });
      return { title: `${e.name} ends in ${end}`, sub: `${s.remaining} instalments left`, rows: [{ label: 'Still to pay', value: s.remainingAmount, tone: 'bad' }] };
    }
    return {
      title: `${pick.length} loans & EMIs running`,
      rows: pick
        .sort((a, b) => a.s.endDate.getTime() - b.s.endDate.getTime())
        .map(({ e, s }) => ({ label: `${e.name} · ends ${s.endDate.toLocaleDateString('en', { month: 'short', year: 'numeric' })}`, value: s.remainingAmount })),
    };
  }

  // Bills, EMIs and card payments coming up
  if (/\b(due|upcoming|pending)\b/.test(q) || /\b(which|what|any) (bills?|emis?|payments?)\b/.test(q)) {
    const days = /\btoday\b/.test(q) ? 0 : /\btomorrow\b/.test(q) ? 1 : /\bweek\b/.test(q) ? 7 : 30;
    const until = addDays(on, days);
    const items = generateActions(data, on)
      .filter((a) => a.status !== 'done' && !a.handled && a.amount && a.date <= until && ['bill', 'emi', 'card'].includes(a.kind))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const when = days === 0 ? 'today' : days === 1 ? 'by tomorrow' : days === 7 ? 'this week' : 'in the next 30 days';
    if (!items.length) return { title: `Nothing due ${when}` };
    const total = items.reduce((s, a) => s + (a.amount ?? 0), 0);
    return {
      title: `${items.length} due ${when} · ${money(total)}`,
      rows: top(items, 6).map((a) => ({ label: `${a.title} · ${a.status === 'overdue' ? 'late' : formatShortDate(a.date)}`, value: a.amount ?? 0, tone: a.status === 'overdue' ? 'bad' : undefined })),
    };
  }

  // Account balances
  if (/\b(balance|in my|in the|have in|left in|money do i have|cash do i have)\b/.test(q) && !/\b(budget|spen[dt])\b/.test(q)) {
    const bal = computeBalances(data.accounts, txns);
    const active = data.accounts.filter((a) => !a.archived && a.type !== 'people');
    const qw = new Set(words(q));
    const byName = active.filter((a) => words(a.name).some((w) => !['card', 'account', 'wallet', 'bank'].includes(w) && qw.has(w)));
    const kinds: [RegExp, AccountType[]][] = [
      [/\bcash\b/, ['cash']],
      [/\bbanks?\b/, ['bank']],
      [/\bcredit cards?\b|\bcards?\b/, ['credit_card']],
      [/\bwallets?\b|\bupi\b/, ['wallet']],
    ];
    const kind = kinds.find(([re]) => re.test(q))?.[1];
    const list = byName.length ? byName : active.filter((a) => (kind ? kind.includes(a.type) : LIQUID_TYPES.includes(a.type)));
    if (!list.length) return { title: 'No matching accounts' };
    const owed = list.every((a) => LIABILITY_TYPES.includes(a.type));
    const total = list.reduce((s, a) => s + (bal[a.id] ?? 0), 0);
    return {
      title: owed ? `You owe ${money(Math.abs(total))}` : `${money(total)} in ${list.length === 1 ? list[0].name : `${list.length} accounts`}`,
      rows: list.length > 1 ? list.map((a) => ({ label: a.name, value: Math.abs(bal[a.id] ?? 0), tone: LIABILITY_TYPES.includes(a.type) ? 'bad' : undefined })) : undefined,
    };
  }

  const p = periodOf(q, on, startDay);
  const spent = expenses(within(txns, p));

  // Budget left
  if (/\bbudgets?\b/.test(q)) {
    if (!data.budgets.length) return { title: 'No budgets set yet', sub: 'Add one in Budgets.' };
    const cur = cyclePeriod(currentCycleKey(on, startDay), startDay);
    const used = expenses(within(txns, cur));
    const cat = categoryIn(q, data);
    const list = data.budgets.filter((b) => !cat || b.categoryId === cat);
    if (!list.length) return { title: 'No budget for that category' };
    const rows = list.map((b) => {
      const left = b.monthlyLimit - sum(used.filter((t) => t.categoryId === b.categoryId));
      const name = data.categories.find((c) => c.id === b.categoryId)?.name ?? 'Other';
      return { label: left < 0 ? `${name} · over` : name, value: Math.abs(left), tone: left < 0 ? ('bad' as const) : ('good' as const) };
    });
    if (rows.length === 1) {
      const b = list[0];
      const r = rows[0];
      return { title: r.tone === 'bad' ? `${money(r.value)} over budget` : `${money(r.value)} left of ${money(b.monthlyLimit)}`, sub: `${r.label.replace(' · over', '')} · ${cur.label}` };
    }
    return { title: `Budget left · ${cur.label}`, rows };
  }

  // Biggest expenses / top categories
  if (/\b(biggest|largest|highest|top|most)\b/.test(q)) {
    if (!spent.length) return { title: `No expenses in ${p.label}` };
    if (/\bcategor/.test(q) || /\bwhere\b/.test(q)) {
      return { title: `Top categories · ${p.label}`, rows: top(spendByCategory(spent, data.categories), 5).map((s) => ({ label: s.label, value: s.value })) };
    }
    const big = [...spent].sort((a, b) => b.amount - a.amount);
    const label = (t: Transaction) => `${t.merchant || data.categories.find((c) => c.id === t.categoryId)?.name || 'Expense'} · ${formatShortDate(parseDate(t.date))}`;
    return { title: `Biggest: ${money(big[0].amount)}`, sub: label(big[0]), rows: top(big.slice(1), 4).map((t) => ({ label: label(t), value: t.amount })) };
  }

  // Income
  if (/\b(income|earn|earned|salary|received|got paid)\b/.test(q)) {
    const inc = incomes(within(txns, p));
    if (!inc.length) return { title: `No income recorded in ${p.label}` };
    const by = new Map<string, number>();
    for (const t of inc) by.set(t.categoryId ?? 'other_income', (by.get(t.categoryId ?? 'other_income') ?? 0) + t.amount);
    return {
      title: `${money(sum(inc))} income · ${p.label}`,
      rows: top([...by.entries()].sort((a, b) => b[1] - a[1]), 4).map(([k, v]) => ({ label: data.categories.find((c) => c.id === k)?.name ?? 'Other income', value: v, tone: 'good' as const })),
    };
  }

  // Spending, optionally on one category or shop
  const merchant = merchantIn(q, txns);
  const cat = merchant ? undefined : categoryIn(q, data);
  if (!merchant && !cat && !/\b(spen[dt]|spending|expenses?|cost|paid|pay)\b/.test(q)) return null;
  const pick = (list: Transaction[]) =>
    merchant ? list.filter((t) => t.merchant && normalize(t.merchant) === normalize(merchant)) : cat ? list.filter((t) => t.categoryId === cat) : list;
  const mine = pick(spent);
  const what = merchant ?? (cat ? data.categories.find((c) => c.id === cat)?.name : undefined);
  const total = sum(mine);
  const title = what ? `${money(total)} on ${what} · ${p.label}` : `${money(total)} spent · ${p.label}`;
  const parts = [`${mine.length} ${mine.length === 1 ? 'entry' : 'entries'}`];
  if (p.prev) {
    const before = sum(pick(expenses(within(txns, p.prev))));
    const diff = total - before;
    if (before > 0 && diff !== 0) parts.push(`${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${p.prev.label}`);
  }
  let rows: Answer['rows'];
  if (!merchant && mine.length) {
    if (cat) {
      const by = new Map<string, number>();
      for (const t of mine) if (t.merchant) by.set(t.merchant, (by.get(t.merchant) ?? 0) + t.amount);
      rows = top([...by.entries()].sort((a, b) => b[1] - a[1])).map(([label, value]) => ({ label, value }));
    } else {
      rows = top(spendByCategory(mine, data.categories), 4).map((s) => ({ label: s.label, value: s.value }));
    }
  }
  return { title, sub: parts.join(' · '), rows: rows?.length ? rows : undefined };
}
