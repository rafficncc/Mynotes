import { describe, expect, it } from 'vitest';
import { parseNum } from './money';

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
