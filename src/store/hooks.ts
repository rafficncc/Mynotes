import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { toast } from '../components/Toast';
import { computeBalances, ledgerAccountId } from '../logic/balances';
import { curOf, twoCurrency, viewCode, viewFor } from '../logic/currencyView';
import { currentCycleKey, cycleBounds, cycleLabel, cycleProgress } from '../logic/dates';
import { formatCompact, formatMoney } from '../logic/money';
import { currencyInfo } from '../logic/region';
import { selectData, useStore } from './useStore';

/** Everything stored, in every currency. Use for backups, exports and screens that show both currencies. */
export function useAllData() {
  return useStore(useShallow(selectData));
}

/**
 * The data in the currency being shown (see currencyView). Single-currency users get everything, as before.
 * In a home-currency view, `settings.currencyCode/currency/locale` describe that currency – read the real
 * settings with useCurrencies() or useStore before saving them.
 */
export function useAppData() {
  const all = useAllData();
  return useMemo(() => viewFor(all, viewCode(all.settings)), [all]);
}

/** Main-currency data whatever is being shown: badges, challenges and Premium savings are about everyday money. */
export function useMainData() {
  const all = useAllData();
  return useMemo(() => viewFor(all, all.settings.currencyCode), [all]);
}

/** Formats an amount in any currency, masked when "Hide amounts" is on. */
export function fmtIn(n: number, code: string, hide?: boolean, mainSymbol?: string, mainCode?: string, mainLocale?: string) {
  const info = currencyInfo(code);
  // The main currency keeps the symbol and locale chosen in settings.
  const sym = code === mainCode && mainSymbol ? mainSymbol : info.symbol;
  if (hide) return `${sym}••••`;
  return formatMoney(n, sym, code === mainCode && mainLocale ? mainLocale : info.locale, info.decimals ?? 0);
}

export function useMoney() {
  const settings = useStore((s) => s.settings);
  return useMemo(() => {
    const code = viewCode(settings);
    const main = code === settings.currencyCode;
    const sym = main ? settings.currency : currencyInfo(code).symbol;
    return {
      // "Hide amounts" privacy mode masks every amount on screen.
      money: (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale),
      compact: (n: number) => (settings.hideAmounts ? `${sym}••••` : formatCompact(n, sym, ['IN', 'SA_ASIA'].includes(currencyInfo(code).region))),
    };
  }, [settings]);
}

/** Two-currency helpers built on the real settings (not a view). */
export function useCurrencies() {
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  return useMemo(() => {
    const two = twoCurrency(settings);
    const main = settings.currencyCode;
    const home = two ? settings.homeCurrency! : undefined;
    return {
      two,
      main,
      home,
      view: viewCode(settings),
      settings,
      setView: (code: string) => updateSettings({ viewCurrency: code === main ? undefined : code }),
      /** Currency of an account / bill / policy / goal */
      of: (x: { currency?: string } | undefined) => curOf(x, settings),
      fmt: (n: number, code: string) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale),
    };
  }, [settings, updateSettings]);
}

export function useBalances() {
  const accounts = useStore((s) => s.accounts);
  const txns = useStore((s) => s.transactions);
  return useMemo(() => computeBalances(accounts, txns), [accounts, txns]);
}

/** Current spending cycle (salary-day based or calendar month). */
export function useCycle() {
  const startDay = useStore((s) => s.settings.cycleStartDay ?? 1);
  return useMemo(() => {
    const on = new Date();
    const key = currentCycleKey(on, startDay);
    return { startDay, key, label: cycleLabel(key, startDay), ...cycleBounds(key, startDay), progress: cycleProgress(on, startDay) };
  }, [startDay]);
}

/** Confirms a money action with the account's new balance, e.g. "Saved · Salary account balance now ₹81,361". */
export function notifyBalance(accountId: string | undefined, prefix: string) {
  const s = useStore.getState();
  const acc = s.accounts.find((a) => a.id === accountId);
  if (!acc) return toast(prefix);
  const bal = computeBalances(s.accounts, s.transactions)[ledgerAccountId(s.accounts, acc.id)] ?? 0;
  const shown = fmtIn(acc.type === 'credit_card' || acc.type === 'loan' ? -bal : bal, curOf(acc, s.settings), s.settings.hideAmounts, s.settings.currency, s.settings.currencyCode, s.settings.locale);
  toast(`${prefix} · ${acc.name} ${acc.type === 'credit_card' || acc.type === 'loan' ? 'outstanding' : 'balance'} now ${shown}`);
}
