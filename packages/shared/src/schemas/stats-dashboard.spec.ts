import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_CARDS,
  dashboardQuerySchema,
  formatRevenueChange,
  revenueChange,
} from '../index';

const STAFF_ID = '7a2d0000-0000-4000-8000-000000000001';

/** Trường của từng lỗi; parse phải lỗi. */
function errorFields(input: unknown): string[] {
  const result = dashboardQuerySchema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('dashboardQuerySchema', () => {
  it('accepts no params, a staffId and format=xlsx, dropping unknown keys', () => {
    expect(dashboardQuerySchema.parse({})).toEqual({});
    expect(dashboardQuerySchema.parse({ staffId: STAFF_ID, format: 'xlsx', page: '2' })).toEqual({
      staffId: STAFF_ID,
      format: 'xlsx',
    });
  });

  it('lower-cases an upper-case staffId (same cache key)', () => {
    expect(dashboardQuerySchema.parse({ staffId: STAFF_ID.toUpperCase() })).toEqual({
      staffId: STAFF_ID,
    });
  });

  it('rejects a staffId that is not a UUID and a format other than xlsx', () => {
    expect(errorFields({ staffId: 'abc' })).toEqual(['staffId']);
    expect(errorFields({ format: 'csv' })).toEqual(['format']);
    expect(errorFields({ staffId: '', format: 'XLSX' })).toEqual(['staffId', 'format']);
  });
});

describe('revenueChange', () => {
  it('gives the rounded percent change against the previous month', () => {
    expect(revenueChange(900_000, 400_000)).toBe(125);
    expect(revenueChange(1_100_000, 400_000)).toBe(175);
    expect(revenueChange(400_000, 400_000)).toBe(0);
    expect(revenueChange(100_000, 300_000)).toBe(-67);
    expect(revenueChange(200_000, 300_000)).toBe(-33);
    expect(revenueChange(1_000, 3_000_000)).toBe(-100);
  });

  it('is negative for a decrease', () => {
    expect(revenueChange(320_000, 400_000)).toBe(-20);
    expect(revenueChange(0, 400_000)).toBe(-100);
  });

  it('is null when the previous month is 0, and never -0', () => {
    expect(revenueChange(200_000, 0)).toBeNull();
    expect(revenueChange(0, 0)).toBeNull();
    expect(Object.is(revenueChange(999_999, 1_000_000), 0)).toBe(true);
  });
});

describe('formatRevenueChange', () => {
  it('writes the sign and the percent, grouping thousands', () => {
    expect(formatRevenueChange(125)).toBe('+125%');
    expect(formatRevenueChange(175)).toBe('+175%');
    expect(formatRevenueChange(-20)).toBe('-20%');
    expect(formatRevenueChange(0)).toBe('0%');
    expect(formatRevenueChange(-0)).toBe('0%');
    expect(formatRevenueChange(1_250)).toBe('+1.250%');
  });
});

describe('DASHBOARD_CARDS', () => {
  it('lists the 10 cards of UX 3.2 in order, revenue cards as money', () => {
    expect(DASHBOARD_CARDS.map((card) => [card.key, card.label, card.money])).toEqual([
      ['totalCustomers', 'Tổng khách', false],
      ['active', 'Đang hoạt động', false],
      ['trial', 'Dùng thử', false],
      ['expiringSoon', 'Sắp hết hạn', false],
      ['expired', 'Đã hết hạn', false],
      ['pendingPayment', 'Chờ thanh toán', false],
      ['online', 'Đang online', false],
      ['revenueToday', 'Doanh thu hôm nay', true],
      ['revenueMonth', 'Doanh thu tháng', true],
      ['ordersMonth', 'Số đơn tháng', false],
    ]);
    expect(Object.isFrozen(DASHBOARD_CARDS)).toBe(true);
  });
});
