import type { Transaction } from './types';

/** Extra Transactions filters (on top of period, type, account and search). Empty = no filter. */
export interface TxnFilter {
  categories: string[];
  memberIds: string[];
  min?: number;
  max?: number;
  withPhoto: boolean;
}

export const NO_FILTER: TxnFilter = { categories: [], memberIds: [], withPhoto: false };

export const activeFilters = (f: TxnFilter) => (f.categories.length ? 1 : 0) + (f.memberIds.length ? 1 : 0) + (f.min !== undefined || f.max !== undefined ? 1 : 0) + (f.withPhoto ? 1 : 0);

export function matchesFilter(t: Transaction, f: TxnFilter): boolean {
  if (f.categories.length && !f.categories.includes(t.categoryId ?? 'other')) return false;
  // "_family" = spends not tagged to anyone (the whole family)
  if (f.memberIds.length && !f.memberIds.includes(t.memberId ?? '_family')) return false;
  if (f.min !== undefined && t.amount < f.min) return false;
  if (f.max !== undefined && t.amount > f.max) return false;
  if (f.withPhoto && !t.photoUri) return false;
  return true;
}
