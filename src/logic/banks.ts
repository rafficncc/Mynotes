import type { Account } from './types';

/**
 * Banks and wallets shown as simple coloured badges with a short name.
 * shortcut: brand colours only, no real logos (trademarks); users can add their own image instead.
 */
export interface Bank { key: string; short: string; name: string; bg: string; fg?: string; region: 'IN' | 'AE' }

export const BANKS: Bank[] = [
  { key: 'sbi', short: 'SBI', name: 'State Bank of India', bg: '#22409A', region: 'IN' },
  { key: 'hdfc', short: 'HDFC', name: 'HDFC Bank', bg: '#004C8F', region: 'IN' },
  { key: 'icici', short: 'ICICI', name: 'ICICI Bank', bg: '#B02A30', region: 'IN' },
  { key: 'axis', short: 'AXIS', name: 'Axis Bank', bg: '#97144D', region: 'IN' },
  { key: 'kotak', short: 'KOTAK', name: 'Kotak Mahindra Bank', bg: '#ED1C24', region: 'IN' },
  { key: 'pnb', short: 'PNB', name: 'Punjab National Bank', bg: '#A6192E', fg: '#FFD200', region: 'IN' },
  { key: 'bob', short: 'BOB', name: 'Bank of Baroda', bg: '#F26522', region: 'IN' },
  { key: 'canara', short: 'CANARA', name: 'Canara Bank', bg: '#0091D0', fg: '#FFE000', region: 'IN' },
  { key: 'union', short: 'UBI', name: 'Union Bank of India', bg: '#D71920', region: 'IN' },
  { key: 'boi', short: 'BOI', name: 'Bank of India', bg: '#F47B20', region: 'IN' },
  { key: 'indian', short: 'IB', name: 'Indian Bank', bg: '#1B4F9C', fg: '#FFC20E', region: 'IN' },
  { key: 'indusind', short: 'INDUS', name: 'IndusInd Bank', bg: '#98272A', region: 'IN' },
  { key: 'yes', short: 'YES', name: 'Yes Bank', bg: '#00518F', region: 'IN' },
  { key: 'idfc', short: 'IDFC', name: 'IDFC First Bank', bg: '#9C1D26', region: 'IN' },
  { key: 'federal', short: 'FED', name: 'Federal Bank', bg: '#0A4A9C', fg: '#FFD200', region: 'IN' },
  { key: 'sib', short: 'SIB', name: 'South Indian Bank', bg: '#C8102E', region: 'IN' },
  { key: 'au', short: 'AU', name: 'AU Small Finance Bank', bg: '#6D2077', fg: '#F7A600', region: 'IN' },
  { key: 'paytm', short: 'Paytm', name: 'Paytm', bg: '#00BAF2', region: 'IN' },
  { key: 'phonepe', short: 'Pe', name: 'PhonePe', bg: '#5F259F', region: 'IN' },
  { key: 'gpay', short: 'GPay', name: 'Google Pay', bg: '#FFFFFF', fg: '#1A73E8', region: 'IN' },
  { key: 'amazonpay', short: 'aPay', name: 'Amazon Pay', bg: '#232F3E', fg: '#FF9900', region: 'IN' },
  { key: 'enbd', short: 'ENBD', name: 'Emirates NBD', bg: '#072B5C', fg: '#F7941D', region: 'AE' },
  { key: 'fab', short: 'FAB', name: 'First Abu Dhabi Bank', bg: '#0C2B64', region: 'AE' },
  { key: 'adcb', short: 'ADCB', name: 'Abu Dhabi Commercial Bank', bg: '#E00025', region: 'AE' },
  { key: 'mashreq', short: 'MSHRQ', name: 'Mashreq', bg: '#F26722', region: 'AE' },
  { key: 'dib', short: 'DIB', name: 'Dubai Islamic Bank', bg: '#00704A', region: 'AE' },
  { key: 'adib', short: 'ADIB', name: 'Abu Dhabi Islamic Bank', bg: '#00578A', region: 'AE' },
  { key: 'ei', short: 'EI', name: 'Emirates Islamic', bg: '#00703C', fg: '#D4AF37', region: 'AE' },
  { key: 'rak', short: 'RAK', name: 'RAKBANK', bg: '#E00039', region: 'AE' },
  { key: 'cbd', short: 'CBD', name: 'Commercial Bank of Dubai', bg: '#1E3E6C', region: 'AE' },
  { key: 'wio', short: 'wio', name: 'Wio Bank', bg: '#111111', region: 'AE' },
];

const BY_KEY = new Map(BANKS.map((b) => [b.key, b]));
const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;

/** The bank chosen for this account, or one guessed from its name ("SBI Savings" → SBI). */
export function bankOf(a: Pick<Account, 'name' | 'logo'>): Bank | undefined {
  if (a.logo?.uri) return undefined;
  if (a.logo) return a.logo.bank ? BY_KEY.get(a.logo.bank) : undefined;
  const n = norm(a.name);
  return BANKS.find((b) => n.includes(norm(b.short)) || n.includes(norm(b.name)));
}

/** Banks for the user's currency first. */
export const banksFor = (currency: string) => {
  const r = currency === 'AED' ? 'AE' : 'IN';
  return [...BANKS.filter((b) => b.region === r), ...BANKS.filter((b) => b.region !== r)];
};

/** Account types that belong to a bank or wallet and can show a badge. */
export const HAS_BANK = ['bank', 'debit_card', 'credit_card', 'wallet', 'loan', 'deposit'] as const;
