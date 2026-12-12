import { describe, expect, it } from 'vitest';
import { formatVnd, toVietnameseWords } from './index';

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

describe('toVietnameseWords', () => {
  it.each([
    [0, 'Không đồng'],
    [1, 'Một đồng'],
    [10, 'Mười đồng'],
    [11, 'Mười một đồng'],
    [14, 'Mười bốn đồng'],
    [15, 'Mười lăm đồng'],
    [20, 'Hai mươi đồng'],
    [21, 'Hai mươi mốt đồng'],
    [24, 'Hai mươi tư đồng'],
    [25, 'Hai mươi lăm đồng'],
    [101, 'Một trăm lẻ một đồng'],
    [104, 'Một trăm lẻ bốn đồng'],
    [105, 'Một trăm lẻ năm đồng'],
    [110, 'Một trăm mười đồng'],
    [1_001, 'Một nghìn không trăm lẻ một đồng'],
    [1_010, 'Một nghìn không trăm mười đồng'],
    [450_000, 'Bốn trăm năm mươi nghìn đồng'],
    [1_000_000, 'Một triệu đồng'],
    [1_000_005, 'Một triệu không trăm lẻ năm đồng'],
    [1_005_000, 'Một triệu không trăm lẻ năm nghìn đồng'],
    [2_500_000, 'Hai triệu năm trăm nghìn đồng'],
    [1_000_000_000, 'Một tỷ đồng'],
    [
      1_234_567_891,
      'Một tỷ hai trăm ba mươi tư triệu năm trăm sáu mươi bảy nghìn tám trăm chín mươi mốt đồng',
    ],
    [1_000_000_000_000, 'Một nghìn tỷ đồng'],
  ])('reads %d', (amount, expected) => {
    expect(toVietnameseWords(amount)).toBe(expected);
  });

  it('reads the largest safe integer with the "triệu tỷ" group', () => {
    expect(toVietnameseWords(Number.MAX_SAFE_INTEGER)).toBe(
      'Chín triệu tỷ không trăm lẻ bảy nghìn tỷ một trăm chín mươi chín tỷ hai trăm năm mươi tư ' +
        'triệu bảy trăm bốn mươi nghìn chín trăm chín mươi mốt đồng',
    );
  });

  it.each([
    ['a negative amount', -1],
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['an unsafe integer', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects %s with RangeError', (_name, amount) => {
    expect(() => toVietnameseWords(amount)).toThrow(RangeError);
  });
});
