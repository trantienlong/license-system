import { describe, expect, it } from 'vitest';
import { formatVnd } from './index';

const NBSP = ' ';

describe('formatVnd', () => {
  it.each([
    [1250000, '1.250.000'],
    [0, '0'],
    [-50000, '-50.000'],
    [999, '999'],
    [1000, '1.000'],
    [-1, '-1'],
    [100000000, '100.000.000'],
    [Number.MAX_SAFE_INTEGER, '9.007.199.254.740.991'],
  ])('formats %d', (amount, expected) => {
    expect(formatVnd(amount)).toBe(`${expected}${NBSP}₫`);
  });

  it('puts a non-breaking space before the currency sign', () => {
    expect(formatVnd(1250000)).toBe('1.250.000 ₫');
    expect(formatVnd(1250000)).not.toContain(' ');
  });

  it('formats negative zero as zero', () => {
    expect(formatVnd(-0)).toBe(`0${NBSP}₫`);
  });

  it.each([
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['an unsafe integer', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects %s with RangeError', (_name, amount) => {
    expect(() => formatVnd(amount)).toThrow(RangeError);
  });
});
