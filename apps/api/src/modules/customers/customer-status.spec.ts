import { CustomerStatus, CustomerStatusFilter } from '@license-system/shared';
import type { Prisma } from '../../generated/prisma/client';
import {
  RECENTLY_EXPIRED_DAYS,
  customerStatus,
  customerStatusWhere,
  type CustomerStatusFields,
  recentlyExpiredWhere,
} from './customer-status';

/** 08/01/2027 10:00 giờ VN. */
const NOW = new Date('2027-01-08T03:00:00.000Z');
const WARN_DAYS = 2;

/** 23:59:59 giờ VN của ngày `dd`/01/2027. */
function endOfJanuary(day: number): Date {
  return new Date(`2027-01-${String(day).padStart(2, '0')}T16:59:59.000Z`);
}

function customer(overrides: Partial<CustomerStatusFields> = {}): CustomerStatusFields {
  return {
    deletedAt: null,
    locked: false,
    expiresAt: endOfJanuary(18),
    isTrial: false,
    ...overrides,
  };
}

describe('customerStatus', () => {
  it('gives the eight statuses of story 2.1 criterion 6 in order (warnDays = 2)', () => {
    const customers = [
      customer({ deletedAt: new Date('2027-01-07T03:00:00.000Z') }),
      customer({ locked: true }),
      customer({ expiresAt: null }),
      customer({ expiresAt: endOfJanuary(5) }),
      customer({ expiresAt: endOfJanuary(10) }),
      customer({ expiresAt: endOfJanuary(9), isTrial: true }),
      customer({ expiresAt: endOfJanuary(11), isTrial: true }),
      customer({ expiresAt: endOfJanuary(18) }),
    ];
    expect(customers.map((c) => customerStatus(c, NOW, WARN_DAYS))).toEqual([
      CustomerStatus.DELETED,
      CustomerStatus.LOCKED,
      CustomerStatus.PENDING_PAYMENT,
      CustomerStatus.EXPIRED,
      CustomerStatus.EXPIRING_SOON,
      CustomerStatus.EXPIRING_SOON,
      CustomerStatus.TRIAL,
      CustomerStatus.ACTIVE,
    ]);
  });

  it.each<[string, Partial<CustomerStatusFields>, CustomerStatus]>([
    [
      'deleted and locked',
      { deletedAt: new Date('2027-01-07T03:00:00.000Z'), locked: true },
      CustomerStatus.DELETED,
    ],
    ['deleted and pending payment', { deletedAt: NOW, expiresAt: null }, CustomerStatus.DELETED],
    ['locked and expired', { locked: true, expiresAt: endOfJanuary(5) }, CustomerStatus.LOCKED],
    ['locked and pending payment', { locked: true, expiresAt: null }, CustomerStatus.LOCKED],
    ['pending payment trial', { expiresAt: null, isTrial: true }, CustomerStatus.PENDING_PAYMENT],
    ['expired trial', { expiresAt: endOfJanuary(5), isTrial: true }, CustomerStatus.EXPIRED],
    ['paid, 3 days left', { expiresAt: endOfJanuary(11) }, CustomerStatus.ACTIVE],
    ['paid, expiring later today', { expiresAt: endOfJanuary(8) }, CustomerStatus.EXPIRING_SOON],
    ['expiry equal to now', { expiresAt: NOW }, CustomerStatus.EXPIRED],
  ])('%s', (_label, overrides, expected) => {
    expect(customerStatus(customer(overrides), NOW, WARN_DAYS)).toBe(expected);
  });

  describe('around the expiry 10/01 23:59:59 VN', () => {
    const expiresAt = endOfJanuary(10);

    it.each<[string, string, boolean, CustomerStatus]>([
      ['1 ms before the expiry', '2027-01-10T16:59:58.999Z', false, CustomerStatus.EXPIRING_SOON],
      [
        '1 ms before the expiry (trial)',
        '2027-01-10T16:59:58.999Z',
        true,
        CustomerStatus.EXPIRING_SOON,
      ],
      ['exactly at the expiry', '2027-01-10T16:59:59.000Z', false, CustomerStatus.EXPIRED],
      ['1 ms after the expiry', '2027-01-10T16:59:59.001Z', false, CustomerStatus.EXPIRED],
      ['at 11/01 00:00:00 VN', '2027-01-10T17:00:00.000Z', true, CustomerStatus.EXPIRED],
    ])('%s', (_label, now, isTrial, expected) => {
      expect(customerStatus(customer({ expiresAt, isTrial }), new Date(now), WARN_DAYS)).toBe(
        expected,
      );
    });
  });

  it('counts calendar days in VN time against warnDays', () => {
    // 3 ngày còn lại lúc 08/01 00:00 VN, vẫn 3 ngày lúc 08/01 23:59:59.999 VN.
    const c = customer({ expiresAt: endOfJanuary(11) });
    expect(customerStatus(c, new Date('2027-01-07T17:00:00.000Z'), WARN_DAYS)).toBe(
      CustomerStatus.ACTIVE,
    );
    expect(customerStatus(c, new Date('2027-01-08T16:59:59.999Z'), WARN_DAYS)).toBe(
      CustomerStatus.ACTIVE,
    );
    // 09/01 00:00 VN: còn 2 ngày.
    expect(customerStatus(c, new Date('2027-01-08T17:00:00.000Z'), WARN_DAYS)).toBe(
      CustomerStatus.EXPIRING_SOON,
    );
  });

  it('follows warnDays', () => {
    const c = customer({ expiresAt: endOfJanuary(9), isTrial: true });
    expect(customerStatus(c, NOW, 0)).toBe(CustomerStatus.TRIAL);
    expect(customerStatus(c, NOW, 1)).toBe(CustomerStatus.EXPIRING_SOON);
  });
});

type DateFilter = Prisma.DateTimeNullableFilter<'Customer'>;

/**
 * Đánh giá điều kiện của `customerStatusWhere` trên một khách trong bộ nhớ, đúng ngữ nghĩa SQL
 * (`NULL` không thỏa phép so sánh nào). Chỉ phủ các toán tử hàm đó dùng; gặp toán tử khác thì ném.
 */
function matches(where: Prisma.CustomerWhereInput, c: CustomerStatusFields): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'locked' || key === 'isTrial') {
      return c[key] === condition;
    }
    if (key !== 'expiresAt') {
      throw new Error(`Chưa hỗ trợ khóa ${key}`);
    }
    if (condition === null) {
      return c.expiresAt === null;
    }
    if (c.expiresAt === null) {
      return false;
    }
    const t = c.expiresAt.getTime();
    return Object.entries(condition as DateFilter).every(([op, value]) => {
      const v = (value as Date).getTime();
      switch (op) {
        case 'lt':
          return t < v;
        case 'lte':
          return t <= v;
        case 'gt':
          return t > v;
        case 'gte':
          return t >= v;
        default:
          throw new Error(`Chưa hỗ trợ toán tử ${op}`);
      }
    });
  });
}

describe('customerStatusWhere', () => {
  it('gives the conditions of the plan with warnEnd = 00:00 VN after today + warnDays', () => {
    // NOW = 08/01 10:00 VN, warnDays = 2: warnEnd = 11/01 00:00 VN.
    const warnEnd = new Date('2027-01-10T17:00:00.000Z');
    const where = (filter: CustomerStatusFilter) => customerStatusWhere(filter, NOW, WARN_DAYS);
    expect(where(CustomerStatusFilter.LOCKED)).toEqual({ locked: true });
    expect(where(CustomerStatusFilter.PENDING_PAYMENT)).toEqual({ locked: false, expiresAt: null });
    expect(where(CustomerStatusFilter.EXPIRED)).toEqual({
      locked: false,
      expiresAt: { lte: NOW },
    });
    expect(where(CustomerStatusFilter.EXPIRING_SOON)).toEqual({
      locked: false,
      expiresAt: { gt: NOW, lt: warnEnd },
    });
    expect(where(CustomerStatusFilter.TRIAL)).toEqual({
      locked: false,
      isTrial: true,
      expiresAt: { gt: NOW },
    });
    expect(where(CustomerStatusFilter.ACTIVE)).toEqual({
      locked: false,
      isTrial: false,
      expiresAt: { gte: warnEnd },
    });
  });

  it.each([
    ['08/01 00:00 VN', '2027-01-07T17:00:00.000Z', 0, '2027-01-08T17:00:00.000Z'],
    ['08/01 23:59:59.999 VN', '2027-01-08T16:59:59.999Z', 0, '2027-01-08T17:00:00.000Z'],
    ['09/01 00:00 VN', '2027-01-08T17:00:00.000Z', 2, '2027-01-11T17:00:00.000Z'],
    [
      '31/12 23:00 VN, across the year end',
      '2026-12-31T16:00:00.000Z',
      2,
      '2027-01-02T17:00:00.000Z',
    ],
  ])('puts warnEnd at the VN day boundary at %s (warnDays %i)', (_label, now, warnDays, end) => {
    const where = customerStatusWhere(CustomerStatusFilter.ACTIVE, new Date(now), warnDays);
    expect(where).toEqual({ locked: false, isTrial: false, expiresAt: { gte: new Date(end) } });
  });

  describe('matches customerStatus() on every boundary', () => {
    const expiries: (string | null)[] = [
      null,
      '2027-01-05T16:59:59.000Z',
      '2027-01-07T16:59:59.999Z',
      '2027-01-07T17:00:00.000Z',
      '2027-01-08T02:59:59.999Z',
      '2027-01-08T03:00:00.000Z',
      '2027-01-08T03:00:00.001Z',
      '2027-01-08T16:59:59.000Z',
      '2027-01-09T16:59:59.000Z',
      '2027-01-10T16:59:59.000Z',
      '2027-01-10T16:59:59.999Z',
      '2027-01-10T17:00:00.000Z',
      '2027-01-11T16:59:59.000Z',
      '2027-01-15T16:59:59.000Z',
      '2027-02-18T16:59:59.000Z',
    ];
    const customers: CustomerStatusFields[] = expiries.flatMap((expiresAt) =>
      [false, true].flatMap((isTrial) =>
        [false, true].map((locked) =>
          customer({ expiresAt: expiresAt === null ? null : new Date(expiresAt), isTrial, locked }),
        ),
      ),
    );
    const nows = [
      '2027-01-07T17:00:00.000Z',
      '2027-01-08T03:00:00.000Z',
      '2027-01-08T16:59:59.999Z',
      '2027-01-08T17:00:00.000Z',
    ];

    it.each(nows.flatMap((now) => [0, 2, 7].map((warnDays) => [now, warnDays] as const)))(
      'at %s with warnDays %i',
      (now, warnDays) => {
        const at = new Date(now);
        for (const filter of Object.values(CustomerStatusFilter)) {
          const where = customerStatusWhere(filter, at, warnDays);
          for (const c of customers) {
            const expected =
              filter === CustomerStatusFilter.TRIAL
                ? c.isTrial && !c.locked && c.expiresAt !== null && c.expiresAt > at
                : customerStatus(c, at, warnDays) === filter;
            expect({ filter, c, matched: matches(where, c) }).toEqual({
              filter,
              c,
              matched: expected,
            });
          }
        }
      },
    );
  });
});

describe('recentlyExpiredWhere', () => {
  /** NOW − 7 ngày: 01/01/2027 10:00 giờ VN. */
  const WEEK_AGO = new Date('2027-01-01T03:00:00.000Z');
  const at = (iso: string) => customer({ expiresAt: new Date(iso) });

  it('keeps unlocked customers with now − 7 days < expiresAt <= now', () => {
    expect(RECENTLY_EXPIRED_DAYS).toBe(7);
    expect(recentlyExpiredWhere(NOW)).toEqual({
      locked: false,
      expiresAt: { gt: WEEK_AGO, lte: NOW },
    });
  });

  it.each([
    ['expiresAt = now', true, at('2027-01-08T03:00:00.000Z')],
    ['one millisecond after now', false, at('2027-01-08T03:00:00.001Z')],
    ['one hour ago', true, at('2027-01-08T02:00:00.000Z')],
    ['the end of yesterday (VN)', true, at('2027-01-07T16:59:59.000Z')],
    ['one millisecond after now − 7 days', true, at('2027-01-01T03:00:00.001Z')],
    ['exactly now − 7 days', false, at('2027-01-01T03:00:00.000Z')],
    ['8 days ago', false, at('2026-12-31T03:00:00.000Z')],
    ['locked, expired one day ago', false, customer({ expiresAt: endOfJanuary(7), locked: true })],
    ['a trial expired one day ago', true, customer({ expiresAt: endOfJanuary(7), isTrial: true })],
    ['never activated', false, customer({ expiresAt: null })],
    ['still active', false, customer({ expiresAt: endOfJanuary(10) })],
  ])('%s → %p', (_label, expected, c) => {
    expect(matches(recentlyExpiredWhere(NOW), c)).toBe(expected);
  });

  it('is a subset of the EXPIRED filter of the customer list', () => {
    const expired = customerStatusWhere(CustomerStatusFilter.EXPIRED, NOW, WARN_DAYS);
    for (const day of [1, 2, 5, 6, 7, 8, 9, 10]) {
      for (const locked of [false, true]) {
        const c = customer({ expiresAt: endOfJanuary(day), locked });
        if (matches(recentlyExpiredWhere(NOW), c)) {
          expect(matches(expired, c)).toBe(true);
        }
      }
    }
  });
});
