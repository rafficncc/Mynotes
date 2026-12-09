import { PEOPLE_ACCOUNT_ID } from './money2';
import { currencyInfo } from './region';
import type { AppData, Settings } from './types';

/**
 * Two-currency users (e.g. earn in AED, invest in INR) see the app one currency at a time.
 * Every amount is in the currency of the account it belongs to; AED and ₹ are never added together.
 */
export const twoCurrency = (s: Settings) => !!s.homeCurrency && s.homeCurrency !== s.currencyCode;

/** Every currency in use: main first. */
export const viewCodes = (s: Settings) => (twoCurrency(s) ? [s.currencyCode, s.homeCurrency!] : [s.currencyCode]);

/** The currency the app is showing now. */
export const viewCode = (s: Settings) => (twoCurrency(s) && s.viewCurrency === s.homeCurrency ? s.homeCurrency! : s.currencyCode);

/** Currency of an account, bill, policy, goal… (unset = main currency). */
export const curOf = (x: { currency?: string } | undefined, s: Settings) => (twoCurrency(s) && x?.currency) || s.currencyCode;

/** Stored value for an item's currency: unset for the main currency, so single-currency data never changes. */
export const storeCur = (code: string, s: Settings) => (twoCurrency(s) && code === s.homeCurrency ? code : undefined);

/** Short country label for a currency, e.g. "🇮🇳 India". */
export function placeLabel(code: string): string {
  const info = currencyInfo(code);
  if (info.code !== code) return code;
  if (code === 'EUR') return '🇪🇺 Euro area';
  const cc = info.locale.split('-')[1];
  if (!cc || cc.length !== 2) return code;
  const flag = String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
  let name = cc;
  try {
    name = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc;
  } catch {
    // older JS engines: show the country code
  }
  if (cc === 'AE') name = 'UAE';
  else if (cc === 'US') name = 'US';
  else if (cc === 'GB') name = 'UK';
  return `${flag} ${name}`;
}

/** The data as seen in one currency: its accounts, the transactions touching them and its bills, EMIs, policies, goals. */
export function viewFor(data: AppData, code: string): AppData {
  const s = data.settings;
  if (!twoCurrency(s)) return data;
  const main = code === s.currencyCode;
  const inCur = (x: { currency?: string }) => curOf(x, s) === code;
  const known = new Set(data.accounts.map((a) => a.id));
  // The People ledger belongs to both currencies: its entries follow the real account on the other side.
  const ids = new Set(data.accounts.filter((a) => a.id !== PEOPLE_ACCOUNT_ID && inCur(a)).map((a) => a.id));
  const accounts = data.accounts.filter((a) => a.id === PEOPLE_ACCOUNT_ID || inCur(a));
  const txnIn = (t: { accountId: string; toAccountId?: string }) =>
    ids.has(t.accountId) || (!!t.toAccountId && ids.has(t.toAccountId)) || (main && !known.has(t.accountId) && !(t.toAccountId && known.has(t.toAccountId)));
  const info = currencyInfo(code);
  return {
    ...data,
    accounts,
    transactions: data.transactions.filter(txnIn),
    trash: data.trash.filter(txnIn),
    goals: data.goals.filter(inCur),
    bills: data.bills.filter(inCur),
    policies: data.policies.filter(inCur),
    emis: data.emis.filter((e) => (e.accountId && known.has(e.accountId) ? ids.has(e.accountId) : inCur(e))),
    // Budgets, events and challenges are about everyday spending, which is in the main currency.
    budgets: main ? data.budgets : [],
    events: main ? data.events : [],
    challenges: main ? data.challenges : [],
    settings: main ? s : { ...s, currencyCode: code, currency: info.symbol, locale: info.locale },
  };
}
