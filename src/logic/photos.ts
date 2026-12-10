import type { AppData, Settings } from './types';

type PhotoData = Pick<AppData, 'transactions' | 'trash' | 'accounts'>;

export const photoName = (uri: string) => uri.split('/').pop() ?? '';

/** Photo files saved on the phone: bill photos (incl. recycle bin) and own bank logos. */
export function photoUris(d: PhotoData): string[] {
  const all = [...d.transactions.map((t) => t.photoUri), ...(d.trash ?? []).map((t) => t.photoUri), ...d.accounts.map((a) => a.logo?.uri)];
  return [...new Set(all.filter((u): u is string => !!u && u.startsWith('file:')))];
}

/** Points photo links at this phone's copies (folder paths differ between phones). `found` maps file name → new uri. */
export function relinkPhotos<T extends PhotoData>(d: T, found: Record<string, string>): T {
  const fix = (u?: string) => (u && found[photoName(u)]) || u;
  return {
    ...d,
    transactions: d.transactions.map((t) => (t.photoUri ? { ...t, photoUri: fix(t.photoUri) } : t)),
    trash: (d.trash ?? []).map((t) => (t.photoUri ? { ...t, photoUri: fix(t.photoUri) } : t)),
    accounts: d.accounts.map((a) => (a.logo?.uri ? { ...a, logo: { ...a.logo, uri: fix(a.logo.uri) } } : a)),
  };
}

/** Belong to this phone and its store account, never to a backup: Premium, trial and offer/review timers. */
export const DEVICE_SETTINGS = ['premium', 'premiumPlan', 'devUnlock', 'trialEndsAt', 'trialOfferSeen', 'welcomeOfferStart', 'reviewAsks'] as const satisfies readonly (keyof Settings)[];

export function keepDeviceSettings(restored: Partial<Settings> | undefined, current: Settings): Settings {
  const out = { ...current, ...restored } as Settings;
  for (const k of DEVICE_SETTINGS) (out as unknown as Record<string, unknown>)[k] = current[k];
  return out;
}
