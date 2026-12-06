import { describe, expect, it } from 'vitest';
import { bankOf } from './banks';

describe('bankOf', () => {
  it('guesses from the name by whole word', () => {
    expect(bankOf({ name: 'SBI Savings' })?.key).toBe('sbi');
    expect(bankOf({ name: 'HDFC Millennia' })?.key).toBe('hdfc');
    expect(bankOf({ name: 'Emirates NBD salary' })?.key).toBe('enbd');
    expect(bankOf({ name: 'Salary account' })).toBeUndefined();
    expect(bankOf({ name: 'Bobby wallet' })).toBeUndefined();
  });
  it('uses the choice, and "none" or own image stops the guess', () => {
    expect(bankOf({ name: 'Salary', logo: { bank: 'axis' } })?.key).toBe('axis');
    expect(bankOf({ name: 'SBI Savings', logo: {} })).toBeUndefined();
    expect(bankOf({ name: 'SBI Savings', logo: { uri: 'file://x.jpg' } })).toBeUndefined();
  });
});
