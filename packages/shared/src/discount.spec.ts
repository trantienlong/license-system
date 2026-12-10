import { describe, expect, it } from 'vitest';
import {
  DISCOUNT_FIXED_MAX,
  DISCOUNT_FIXED_MESSAGE,
  DISCOUNT_PERCENT_MESSAGE,
  DISCOUNT_REJECT_REASON_LABELS,
  DISCOUNT_TYPE_LABELS,
  DiscountRejectReason,
  DiscountType,
  PLAN_PRICE_MAX,
  calcDiscount,
  discountValueIssue,
} from './index';

const percent = (value: number) => ({ type: DiscountType.PERCENT, value });
const fixed = (value: number) => ({ type: DiscountType.FIXED, value });

describe('calcDiscount (TCCN 6)', () => {
  it.each([
    ['PERCENT 15 rounds down to the dong', percent(15), 14_999],
    ['FIXED 30.000', fixed(30_000), 30_000],
    ['FIXED 150.000 is capped at the price', fixed(150_000), 99_999],
  ])('takes %s off 99.999 ₫', (_label, code, expected) => {
    expect(calcDiscount(99_999, code)).toBe(expected);
  });

  it('never makes the amount due negative', () => {
    for (const code of [percent(1), percent(15), percent(100), fixed(1), fixed(150_000)]) {
      const discount = calcDiscount(99_999, code);
      expect(Number.isInteger(discount)).toBe(true);
      expect(discount).toBeGreaterThanOrEqual(0);
      expect(99_999 - discount).toBeGreaterThanOrEqual(0);
    }
  });

  it('gives nothing off a free order', () => {
    expect(calcDiscount(0, percent(15))).toBe(0);
    expect(calcDiscount(0, fixed(30_000))).toBe(0);
  });

  it('handles the PERCENT bounds 1 and 100', () => {
    expect(calcDiscount(99_999, percent(1))).toBe(999);
    expect(calcDiscount(99, percent(1))).toBe(0);
    expect(calcDiscount(99_999, percent(100))).toBe(99_999);
  });

  it('takes a FIXED amount equal to or above the price down to the price', () => {
    expect(calcDiscount(30_000, fixed(30_000))).toBe(30_000);
    expect(calcDiscount(29_999, fixed(30_000))).toBe(29_999);
  });

  it('stays exact with the largest price', () => {
    expect(calcDiscount(PLAN_PRICE_MAX, percent(99))).toBe(990_000_000);
    expect(calcDiscount(PLAN_PRICE_MAX - 1, percent(33))).toBe(329_999_999);
    expect(calcDiscount(PLAN_PRICE_MAX, fixed(DISCOUNT_FIXED_MAX))).toBe(PLAN_PRICE_MAX);
  });
});

describe('discountValueIssue', () => {
  it('accepts PERCENT 1 to 100 and FIXED 1 to the largest price', () => {
    for (const value of [1, 50, 100]) {
      expect(discountValueIssue(DiscountType.PERCENT, value)).toBeNull();
    }
    for (const value of [1, 150_000, DISCOUNT_FIXED_MAX]) {
      expect(discountValueIssue(DiscountType.FIXED, value)).toBeNull();
    }
  });

  it.each([0, -1, 101, 12.5, Number.NaN])('rejects PERCENT %s', (value) => {
    expect(discountValueIssue(DiscountType.PERCENT, value)).toBe(DISCOUNT_PERCENT_MESSAGE);
  });

  it.each([0, -1, DISCOUNT_FIXED_MAX + 1, 1000.5, Number.POSITIVE_INFINITY])(
    'rejects FIXED %s',
    (value) => {
      expect(discountValueIssue(DiscountType.FIXED, value)).toBe(DISCOUNT_FIXED_MESSAGE);
    },
  );

  it('rejects a missing value of the form', () => {
    expect(discountValueIssue(DiscountType.PERCENT, undefined as unknown as number)).toBe(
      DISCOUNT_PERCENT_MESSAGE,
    );
    expect(discountValueIssue(DiscountType.FIXED, null as unknown as number)).toBe(
      DISCOUNT_FIXED_MESSAGE,
    );
  });
});

describe('DiscountRejectReason', () => {
  it('lists the reasons in check order, with values equal to keys', () => {
    expect(Object.keys(DiscountRejectReason)).toEqual([
      'NOT_FOUND',
      'INACTIVE',
      'NOT_STARTED',
      'EXPIRED',
      'EXHAUSTED',
      'PLAN_NOT_APPLICABLE',
    ]);
    for (const [key, value] of Object.entries(DiscountRejectReason)) {
      expect(value).toBe(key);
    }
  });

  it('has a frozen non-empty label for every reason and nothing else', () => {
    expect(Object.keys(DISCOUNT_REJECT_REASON_LABELS).sort()).toEqual(
      Object.values(DiscountRejectReason).sort(),
    );
    for (const reason of Object.values(DiscountRejectReason)) {
      expect(DISCOUNT_REJECT_REASON_LABELS[reason].trim()).not.toBe('');
    }
    expect(Object.isFrozen(DISCOUNT_REJECT_REASON_LABELS)).toBe(true);
  });
});

describe('DISCOUNT_TYPE_LABELS', () => {
  it('labels both types', () => {
    expect(DISCOUNT_TYPE_LABELS).toEqual({ PERCENT: 'Phần trăm', FIXED: 'Số tiền' });
    expect(Object.isFrozen(DISCOUNT_TYPE_LABELS)).toBe(true);
  });
});
