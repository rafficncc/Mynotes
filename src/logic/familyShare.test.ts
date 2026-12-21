import { describe, expect, it } from 'vitest';
import { parseDate } from './dates';
import { buildDemoData } from './demo';
import { findCode, newInUpdate, updateMessage } from './familySync';

describe('family update over WhatsApp', () => {
  const setup = () => {
    const wife = buildDemoData(parseDate('2026-11-12'));
    wife.group = { id: 'g1', name: 'F', code: 'ABC234', isAdmin: false };
    wife.settings.currentMemberId = 'wife';
    const t = (id: string, merchant: string, amount: number) => ({ id, type: 'expense' as const, amount, date: '2026-11-10', accountId: 'cash', memberId: 'wife', merchant, createdAt: '2026-11-10T10:00:00Z' });
    wife.transactions = [t('w1', 'Lulu', 320), t('w2', 'School bus', 250), t('w3', 'Pharmacy', 95), t('w4', 'Cafe', 30)];
    const husband = buildDemoData(parseDate('2026-11-12'));
    husband.group = { id: 'g1', name: 'F', code: 'ABC234', isAdmin: true };
    husband.settings.currentMemberId = 'me';
    return { wife, husband };
  };

  it('writes a readable message with the code inside', () => {
    const { wife } = setup();
    const msg = updateMessage(wife, { id: 'wife', name: 'Priya', relation: 'Spouse' }, (n) => `AED ${n}`);
    expect(msg).toContain('FamilyFin update from Priya');
    expect(msg).toContain('4 new spends · AED 695');
    expect(msg).toContain('Lulu AED 320 · School bus AED 250 · Pharmacy AED 95 · +1 more');
    expect(findCode(`Forwarded:\n${msg}\nthanks`)).toMatch(/^FFU1:/);
  });

  it('finds only the spends the other phone does not have yet', () => {
    const { wife, husband } = setup();
    const msg = updateMessage(wife, { id: 'wife', name: 'Priya', relation: 'Spouse' }, String);
    expect(newInUpdate(msg, husband)?.transactions.length).toBe(4);
    husband.transactions = [...husband.transactions, wife.transactions[0]];
    expect(newInUpdate(msg, husband)?.transactions.length).toBe(3);
    // Her own phone and other groups ignore it; random text too
    expect(newInUpdate(msg, wife)).toBeUndefined();
    expect(newInUpdate(msg, { ...husband, group: { ...husband.group!, id: 'other' } })).toBeUndefined();
    expect(newInUpdate('hello', husband)).toBeUndefined();
  });
});
