import { describe, expect, it } from 'vitest';
import { passwordProblem, passwordStrength, suggestPassword } from './vaultPassword';

describe('family file password', () => {
  it('rejects short, common, sequential, birth-year and family-name passwords', () => {
    expect(passwordProblem('abc12')).toMatch(/8 characters/);
    expect(passwordProblem('12345678')).toMatch(/easy to guess/);
    expect(passwordProblem('aaaaaaaa')).toMatch(/easy to guess/);
    expect(passwordProblem('34567890')).toMatch(/easy to guess/);
    expect(passwordProblem('ab@1985!')).toMatch(/birth year/);
    expect(passwordProblem('priya2026', ['Priya (wife)', 'Me'])).toMatch(/family name \(priya\)/);
    expect(passwordProblem('Blue-Kettle-77', ['Priya (wife)'])).toBeNull();
  });

  it('rates strength', () => {
    expect(passwordStrength('123456')).toBe(0);
    expect(passwordStrength('greenkettle')).toBe(1);
    expect(passwordStrength('Mango-River-Tiger-42')).toBe(2);
  });

  it('suggests an easy-to-say phrase that passes the rules', () => {
    let i = 0;
    const p = suggestPassword((n) => i++ % n);
    expect(p).toMatch(/^[A-Z][a-z]+-[A-Z][a-z]+-[A-Z][a-z]+-\d\d$/);
    expect(passwordStrength(p)).toBe(2);
  });
});
