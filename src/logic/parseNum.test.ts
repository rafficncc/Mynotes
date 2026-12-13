import { describe, expect, it } from 'vitest';
import { numericOnly, parseNum } from './money';

describe('parseNum', () => {
  it('reads plain, thousands and decimal-comma input', () => {
    expect(['450', '99.5', '1,200', '1,20,000', '12,345,678', '1,234.50', '12,50', '8.125', '0,5'].map(parseNum)).toEqual([450, 99.5, 1200, 120000, 12345678, 1234.5, 12.5, 8.125, 0.5]);
  });
  it('reads Arabic and Persian digits', () => {
    expect(['١٢٠', '١٬٢٠٠', '٩٩٫٥', '۱۵۰'].map(parseNum)).toEqual([120, 1200, 99.5, 150]);
  });
  it('is NaN when empty, like parseFloat', () => {
    expect(parseNum('')).toBeNaN();
    expect(parseNum(undefined)).toBeNaN();
    expect(parseNum(' ')).toBeNaN();
  });
});

describe('number boxes reject letters', () => {
  it('drops letters as they are typed, and never reads a number out of mixed text', () => {
    expect(numericOnly('37484fjfhhj6')).toBe('374846');
    expect(numericOnly('-1,250.50')).toBe('-1,250.50');
    expect(parseNum('37484fjfhhj6')).toBeNaN();
    expect(parseNum('12abc')).toBeNaN();
    expect(parseNum('-500')).toBe(-500);
    expect(parseNum('1,20,000')).toBe(120000);
  });
});
