export function formatMoney(amount: number, currency = '₹', locale = 'en-IN', decimals = 0): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  const body = abs.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${currency}${body}`;
}

/** Compact form: ₹1.2L / ₹45K (Indian system) or $1.2M / $45K (international). */
export function formatCompact(amount: number, currency = '₹', indian = true): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (!indian) {
    if (abs >= 1e9) return `${sign}${currency}${(abs / 1e9).toFixed(1)}B`;
    if (abs >= 1e6) return `${sign}${currency}${(abs / 1e6).toFixed(1)}M`;
    if (abs >= 1e4) return `${sign}${currency}${(abs / 1e3).toFixed(1)}K`;
    return `${sign}${currency}${Math.round(abs).toLocaleString('en')}`;
  }
  if (abs >= 10000000) return `${sign}${currency}${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `${sign}${currency}${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}${currency}${(abs / 1000).toFixed(1)}K`;
  return `${sign}${currency}${Math.round(abs)}`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

let counter = 0;
export function uid(): string {
  counter = (counter + 1) % 1000;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Reads a number the user typed. Drop-in for parseFloat (NaN when empty) that also accepts
 * Arabic digits (١٢٠), "1,200" / "1,20,000" (thousands) and "12,50" (decimal comma).
 */
/** Typed text in a number box, minus anything that can't be part of a number (letters, symbols). */
export const numericOnly = (v: string) => v.replace(/[^0-9٠-٩۰-۹.,٫٬\- ]/g, '');

export function parseNum(raw: string | null | undefined): number {
  if (raw == null) return NaN;
  let s = String(raw)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.')
    .replace(/[٬\s'_]/g, '');
  if (s.includes('.')) s = s.replace(/,/g, ''); // 1,234.50
  else if (/^-?\d{1,3}(,\d{2,3})*,\d{3}$/.test(s)) s = s.replace(/,/g, ''); // 1,200 · 1,20,000
  else s = s.replace(',', '.'); // 12,50
  // Whole text must be a number: parseFloat alone would read "37484abc" as 37484.
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
