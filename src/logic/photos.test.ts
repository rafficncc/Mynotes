import { describe, expect, it } from 'vitest';
import { keepDeviceSettings, photoUris, relinkPhotos } from './photos';
import type { Settings } from './types';

describe('photos in backups', () => {
  const d = {
    transactions: [{ id: 't1', photoUri: 'file:///old/bills/a.jpg' }, { id: 't2' }],
    trash: [{ id: 't3', photoUri: 'file:///old/bills/b.jpg' }],
    accounts: [{ id: 'a1', logo: { uri: 'file:///old/bills/c.jpg' } }, { id: 'a2', logo: { bank: 'sbi' } }],
  } as never;
  it('finds every saved photo', () => {
    expect(photoUris(d)).toEqual(['file:///old/bills/a.jpg', 'file:///old/bills/b.jpg', 'file:///old/bills/c.jpg']);
  });
  it('relinks photos to the new phone and leaves missing ones alone', () => {
    const r = relinkPhotos(d, { 'a.jpg': 'file:///new/bills/a.jpg', 'c.jpg': 'file:///new/bills/c.jpg' });
    expect(photoUris(r)).toEqual(['file:///new/bills/a.jpg', 'file:///old/bills/b.jpg', 'file:///new/bills/c.jpg']);
  });
});

describe('keepDeviceSettings', () => {
  it('never takes Premium or timers from a backup', () => {
    const phone = { premium: false, currencyCode: 'INR' } as Settings;
    const out = keepDeviceSettings({ ...phone, premium: true, premiumPlan: 'lifetime', currencyCode: 'AED' }, phone);
    expect([out.premium, out.premiumPlan, out.currencyCode]).toEqual([false, undefined, 'AED']);
    const paid = { ...phone, premium: true, premiumPlan: 'yearly' as const };
    expect(keepDeviceSettings({ ...phone, premium: false }, paid).premium).toBe(true);
  });
});
