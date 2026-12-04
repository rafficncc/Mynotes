import { describe, expect, it } from 'vitest';
import { activeBills, activeDocuments } from './premium';
import type { Bill, DocumentRecord } from './types';

const bill = (over: Partial<Bill>): Bill => ({ id: Math.random().toString(36), name: 'Bill', type: 'other', amount: 100, frequency: 'monthly', dueDate: '2026-12-10', remindDaysBefore: 3, ...over });
const doc = (over: Partial<DocumentRecord>): DocumentRecord => ({ id: Math.random().toString(36), type: 'passport', name: 'Passport', remindDaysBefore: 30, ...over });

describe('free plan slots', () => {
  it('counts bills, but not one-time bills already paid', () => {
    expect(activeBills([bill({}), bill({ frequency: 'once' }), bill({ frequency: 'once', lastPaid: '2026-11-01' }), bill({ lastPaid: '2026-11-10' })])).toBe(3);
  });
  it('counts documents that have not expired', () => {
    expect(activeDocuments([doc({}), doc({ expiryDate: '2027-01-01' }), doc({ expiryDate: '2026-12-01' }), doc({ expiryDate: '2026-11-30' })], '2026-12-01')).toBe(3);
  });
});
