import { expenses, inMonth, incomes, spreadTxns, sum } from './analytics';
import { computeBalances, emergencyFund } from './balances';
import { currentCycleKey, shiftMonthKey } from './dates';
import type { AppData } from './types';

export interface SafetyNet {
  /** The marked emergency fund against the chosen months (default 6) of spending. */
  emergency: { amount: number; months: number; target: number; goal: number };
  /** Life and term cover against 10 × yearly income (a common rule of thumb). */
  protection: { cover: number; target: number; times: number };
}

/** Emergency fund and life cover, from the last 3 full cycles of income and spending. */
export function safetyNet(data: AppData, on: Date = new Date()): SafetyNet {
  const sd = data.settings.cycleStartDay ?? 1;
  const thisKey = currentCycleKey(on, sd);
  const spread = spreadTxns(data.transactions); // fees, rent etc. count a part each month
  const months = [1, 2, 3].map((i) => inMonth(spread, shiftMonthKey(thisKey, -i), sd));
  const income = months.reduce((s, m) => s + sum(incomes(m)), 0) / 3;
  const spend = months.reduce((s, m) => s + sum(expenses(m).filter((t) => data.categories.find((c) => c.id === t.categoryId)?.kind !== 'saving')), 0) / 3;
  const fund = emergencyFund(data.accounts, computeBalances(data.accounts, data.transactions));
  const months_ = data.settings.emergencyMonths ?? 6;
  const cover = data.policies.filter((p) => p.type === 'life' || p.type === 'term').reduce((s, p) => s + (p.sumAssured ?? 0), 0);
  const yearly = income * 12;
  return {
    emergency: { amount: fund, months: spend > 0 ? fund / spend : 0, target: Math.round(spend * months_), goal: months_ },
    protection: { cover, target: Math.round(yearly * 10), times: yearly > 0 ? cover / yearly : 0 },
  };
}
