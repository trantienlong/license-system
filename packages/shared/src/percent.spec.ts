import { describe, expect, it } from 'vitest';
import { formatPercent } from './index';

describe('formatPercent', () => {
  it.each([
    [10.5, '10,5%'],
    [7.25, '7,25%'],
    [12.5, '12,5%'],
    [0, '0%'],
    [100, '100%'],
    [0.01, '0,01%'],
    [10, '10%'],
    [15, '15%'],
    [99.99, '99,99%'],
    [1234.5, '1.234,5%'],
    [1_000_000, '1.000.000%'],
    [-12.5, '-12,5%'],
  ])('formats %d as %s', (value, expected) => {
    expect(formatPercent(value)).toBe(expected);
  });

  it('keeps at most two decimals, rounding like toFixed(2)', () => {
    expect(formatPercent(7.256)).toBe('7,26%');
    expect(formatPercent(7.254)).toBe('7,25%');
    expect(formatPercent(0.001)).toBe('0%');
    expect(formatPercent(0.005)).toBe('0,01%');
    expect(formatPercent(9.999)).toBe('10%');
    expect(formatPercent(999.999)).toBe('1.000%');
  });

  it('never writes -0%', () => {
    expect(formatPercent(-0)).toBe('0%');
    expect(formatPercent(-0.001)).toBe('0%');
  });

  it('reads the same as the old Intl vi-VN format on every rate with two decimals', () => {
    const intl = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
    for (let cents = 0; cents <= 10_000; cents += 1) {
      const rate = cents / 100;
      expect(formatPercent(rate)).toBe(`${intl.format(rate)}%`);
    }
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['1e21', 1e21],
  ])('rejects %s with RangeError', (_name, value) => {
    expect(() => formatPercent(value)).toThrow(RangeError);
  });
});
