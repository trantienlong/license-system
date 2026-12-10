import { DiscountRejectReason } from '@license-system/shared';
import { type DiscountRuleRow, discountRejection } from './discount-rules';

const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
// 01/12/2026 00:00:00 giờ VN → 31/12/2026 23:59:59 giờ VN.
const STARTS_AT = new Date('2026-11-30T17:00:00.000Z');
const ENDS_AT = new Date('2026-12-31T16:59:59.000Z');
const NOW = new Date('2026-12-15T05:00:00.000Z');

function row(overrides: Partial<DiscountRuleRow> = {}): DiscountRuleRow {
  return {
    isActive: true,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT,
    maxUses: 10,
    usedCount: 3,
    planIds: [G1],
    ...overrides,
  };
}

describe('discountRejection', () => {
  it('accepts a usable code for one of its plans', () => {
    expect(discountRejection(row(), G1, NOW)).toBeNull();
  });

  it.each([
    ['no code', null, G1, DiscountRejectReason.NOT_FOUND],
    ['a soft-deleted code', row({ deletedAt: NOW }), G1, DiscountRejectReason.NOT_FOUND],
    ['a code turned off', row({ isActive: false }), G1, DiscountRejectReason.INACTIVE],
    [
      'a code that has not started',
      row({ startsAt: new Date('2026-12-16T00:00:00Z') }),
      G1,
      DiscountRejectReason.NOT_STARTED,
    ],
    [
      'a code that has ended',
      row({ endsAt: new Date('2026-12-14T00:00:00Z') }),
      G1,
      DiscountRejectReason.EXPIRED,
    ],
    ['a code used up', row({ usedCount: 10 }), G1, DiscountRejectReason.EXHAUSTED],
    ['a code used past its limit', row({ usedCount: 11 }), G1, DiscountRejectReason.EXHAUSTED],
    ['another plan', row(), G2, DiscountRejectReason.PLAN_NOT_APPLICABLE],
  ])('rejects %s', (_label, code, planId, reason) => {
    expect(discountRejection(code, planId, NOW)).toBe(reason);
  });

  it('returns the first reason in the fixed order when several apply', () => {
    const everything: DiscountRuleRow = {
      isActive: false,
      startsAt: new Date('2027-01-01T00:00:00Z'),
      endsAt: new Date('2026-01-01T00:00:00Z'),
      maxUses: 1,
      usedCount: 1,
      planIds: [G2],
    };
    expect(discountRejection({ ...everything, deletedAt: NOW }, G1, NOW)).toBe(
      DiscountRejectReason.NOT_FOUND,
    );
    expect(discountRejection(everything, G1, NOW)).toBe(DiscountRejectReason.INACTIVE);
    expect(discountRejection({ ...everything, isActive: true }, G1, NOW)).toBe(
      DiscountRejectReason.NOT_STARTED,
    );
    expect(discountRejection({ ...everything, isActive: true, startsAt: null }, G1, NOW)).toBe(
      DiscountRejectReason.EXPIRED,
    );
    expect(
      discountRejection({ ...everything, isActive: true, startsAt: null, endsAt: null }, G1, NOW),
    ).toBe(DiscountRejectReason.EXHAUSTED);
    expect(
      discountRejection(
        { ...everything, isActive: true, startsAt: null, endsAt: null, maxUses: null },
        G1,
        NOW,
      ),
    ).toBe(DiscountRejectReason.PLAN_NOT_APPLICABLE);
  });

  it('counts both ends of the validity period, to the millisecond', () => {
    expect(discountRejection(row(), G1, new Date(STARTS_AT.getTime() - 1))).toBe(
      DiscountRejectReason.NOT_STARTED,
    );
    expect(discountRejection(row(), G1, STARTS_AT)).toBeNull();
    expect(discountRejection(row(), G1, ENDS_AT)).toBeNull();
    expect(discountRejection(row(), G1, new Date(ENDS_AT.getTime() + 1))).toBe(
      DiscountRejectReason.EXPIRED,
    );
  });

  it('treats null dates and a null max uses as no limit', () => {
    const open = row({ startsAt: null, endsAt: null, maxUses: null, usedCount: 1_000_000 });
    expect(discountRejection(open, G1, new Date('2000-01-01T00:00:00Z'))).toBeNull();
    expect(discountRejection(open, G1, new Date('2100-01-01T00:00:00Z'))).toBeNull();
  });

  it('accepts one use left', () => {
    expect(discountRejection(row({ maxUses: 10, usedCount: 9 }), G1, NOW)).toBeNull();
  });

  it('applies a code without plans to every plan and to orders without a plan (TCCN 5)', () => {
    const everyPlan = row({ planIds: [] });
    expect(discountRejection(everyPlan, G1, NOW)).toBeNull();
    expect(discountRejection(everyPlan, G2, NOW)).toBeNull();
    expect(discountRejection(everyPlan, null, NOW)).toBeNull();
    expect(discountRejection(row({ planIds: [G1] }), null, NOW)).toBe(
      DiscountRejectReason.PLAN_NOT_APPLICABLE,
    );
  });
});
