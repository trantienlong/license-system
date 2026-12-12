import { EXPIRY_TEST_VECTORS } from '@license-system/shared';
import {
  computeNewExpiry,
  daysLeft,
  endOfVnDay,
  formatVnDateTime,
  startOfVnDate,
  vnDate,
  vnMonthRange,
  vnStartOfDay,
  vnStartOfDayAfter,
} from './vnTime';

/** Offset `getTimezoneOffset()` (phút) mong đợi theo `TZ` của tiến trình test. */
const TZ_OFFSETS: Record<string, number> = { UTC: 0, 'Asia/Ho_Chi_Minh': -420 };

/** Hạn 10/01/2027 23:59:59 giờ VN. */
const EXPIRES_AT = new Date('2027-01-10T16:59:59.000Z');

describe('test process time zone', () => {
  const tz = process.env.TZ ?? '';
  const expected: number | undefined = TZ_OFFSETS[tz];
  // `pnpm test` chạy file này với TZ=UTC (`test`) rồi với TZ=Asia/Ho_Chi_Minh (`test:vn-tz`).
  (expected === undefined ? it.skip : it)(`runs with TZ=${tz}`, () => {
    expect(new Date('2027-01-08T03:00:00.000Z').getTimezoneOffset()).toBe(expected);
  });
});

describe('computeNewExpiry', () => {
  it.each(EXPIRY_TEST_VECTORS)('$name', ({ current, now, value, unit, expected }) => {
    const result = computeNewExpiry(
      current === null ? null : new Date(current),
      new Date(now),
      value,
      unit,
    );
    expect(result.toISOString()).toBe(expected);
  });

  it('chains end-of-month additions without going back to the 31st', () => {
    const first = computeNewExpiry(
      new Date('2027-01-31T16:59:59.000Z'),
      new Date('2027-01-20T03:00:00.000Z'),
      1,
      'MONTH',
    );
    const second = computeNewExpiry(first, new Date('2027-01-21T03:00:00.000Z'), 1, 'MONTH');
    expect([first.toISOString(), second.toISOString()]).toEqual([
      '2027-02-28T16:59:59.000Z',
      '2027-03-28T16:59:59.000Z',
    ]);
  });

  it('does not mutate the dates it receives', () => {
    const current = new Date(EXPIRES_AT);
    const now = new Date('2027-01-08T03:00:00.000Z');
    computeNewExpiry(current, now, 1, 'MONTH');
    expect(current.toISOString()).toBe('2027-01-10T16:59:59.000Z');
    expect(now.toISOString()).toBe('2027-01-08T03:00:00.000Z');
  });
});

describe('daysLeft', () => {
  it.each([
    ['09/01 23:59:59.999 VN', '2027-01-09T16:59:59.999Z', 1],
    ['10/01 00:00:00 VN', '2027-01-09T17:00:00.000Z', 0],
    ['10/01 12:00 VN', '2027-01-10T05:00:00.000Z', 0],
    ['10/01 23:59:59 VN (the expiry itself)', '2027-01-10T16:59:59.000Z', 0],
    ['10/01 23:59:59.999 VN', '2027-01-10T16:59:59.999Z', 0],
    ['11/01 00:00:00 VN', '2027-01-10T17:00:00.000Z', -1],
    ['12/01 00:00:00 VN', '2027-01-11T17:00:00.000Z', -2],
    ['08/01 10:00 VN', '2027-01-08T03:00:00.000Z', 2],
    ['31/12/2026 23:00 VN, across the year end', '2026-12-31T16:00:00.000Z', 10],
  ])('counts calendar days left at %s', (_label, now, expected) => {
    expect(daysLeft(EXPIRES_AT, new Date(now))).toBe(expected);
  });

  it('uses the VN calendar day of the expiry, not its UTC day', () => {
    // 10/01 18:00Z là 11/01 01:00 giờ VN.
    expect(
      daysLeft(new Date('2027-01-10T18:00:00.000Z'), new Date('2027-01-08T03:00:00.000Z')),
    ).toBe(3);
  });
});

describe('formatVnDateTime', () => {
  it.each([
    ['the expiry 10/01 23:59:59 VN', '2027-01-10T16:59:59.000Z', '10/01/2027 23:59'],
    ['00:00 VN (17:00 UTC the day before)', '2027-01-08T17:00:00.000Z', '09/01/2027 00:00'],
    ['one millisecond before 00:00 VN', '2027-01-08T16:59:59.999Z', '08/01/2027 23:59'],
    ['00:30 VN, still 08/01 in UTC', '2027-01-08T17:30:00.000Z', '09/01/2027 00:30'],
    ['the year end in VN', '2026-12-31T17:05:00.000Z', '01/01/2027 00:05'],
    ['an afternoon hour in 24-hour form', '2027-03-05T08:07:00.000Z', '05/03/2027 15:07'],
  ])('formats %s', (_label, d, expected) => {
    expect(formatVnDateTime(new Date(d))).toBe(expected);
  });
});

describe('vnDate', () => {
  it.each([
    ['2026-12-31T17:30:00.000Z', '2027-01-01'],
    ['2026-12-31T17:00:00.000Z', '2027-01-01'],
    ['2026-12-31T16:59:59.999Z', '2026-12-31'],
    ['2028-02-28T18:00:00.000Z', '2028-02-29'],
  ])('gives the VN calendar day of %s', (d, expected) => {
    expect(vnDate(new Date(d))).toBe(expected);
  });
});

describe('vnStartOfDay', () => {
  it.each([
    ['2026-12-31T17:30:00.000Z', '2026-12-31T17:00:00.000Z'],
    ['2026-12-31T17:00:00.000Z', '2026-12-31T17:00:00.000Z'],
    ['2026-12-31T16:59:59.999Z', '2026-12-30T17:00:00.000Z'],
  ])('gives 00:00 VN of the day containing %s', (d, expected) => {
    expect(vnStartOfDay(new Date(d)).toISOString()).toBe(expected);
  });
});

describe('startOfVnDate', () => {
  it.each([
    ['2027-01-03', '2027-01-02T17:00:00.000Z'],
    ['2028-02-29', '2028-02-28T17:00:00.000Z'],
    ['2027-01-01', '2026-12-31T17:00:00.000Z'],
  ])('gives 00:00 VN of %s', (date, expected) => {
    expect(startOfVnDate(date).toISOString()).toBe(expected);
  });

  it.each(['', 'garbage', '2027-02-30', '2027-02-29', '2027-13-01', '03/01/2027', '2027-01'])(
    'throws RangeError for %j',
    (date) => {
      expect(() => startOfVnDate(date)).toThrow(RangeError);
    },
  );
});

describe('vnStartOfDayAfter', () => {
  it.each([
    [
      '1 day after 31/12 23:59:59.999 VN',
      '2026-12-31T16:59:59.999Z',
      1,
      '2026-12-31T17:00:00.000Z',
    ],
    ['1 day after 01/01 00:00 VN', '2026-12-31T17:00:00.000Z', 1, '2027-01-01T17:00:00.000Z'],
    ['0 days after 08/01 10:00 VN', '2027-01-08T03:00:00.000Z', 0, '2027-01-07T17:00:00.000Z'],
    ['3 days after 08/01 10:00 VN', '2027-01-08T03:00:00.000Z', 3, '2027-01-10T17:00:00.000Z'],
    [
      '1 day after 28/02/2028 VN (leap year)',
      '2028-02-28T05:00:00.000Z',
      1,
      '2028-02-28T17:00:00.000Z',
    ],
  ])('gives 00:00 VN %s', (_label, d, days, expected) => {
    expect(vnStartOfDayAfter(new Date(d), days).toISOString()).toBe(expected);
  });

  it('is the exclusive end of the VN day of startOfVnDate', () => {
    expect(vnStartOfDayAfter(startOfVnDate('2026-12-31'), 1).toISOString()).toBe(
      '2026-12-31T17:00:00.000Z',
    );
  });
});

describe('endOfVnDay', () => {
  it.each([
    ['2027-01-03', '2027-01-03T16:59:59.000Z'],
    ['2028-02-29', '2028-02-29T16:59:59.000Z'],
    ['2026-12-31', '2026-12-31T16:59:59.000Z'],
  ])('gives 23:59:59 VN of %s', (date, expected) => {
    expect(endOfVnDay(date).toISOString()).toBe(expected);
  });

  it.each([
    '',
    'garbage',
    '2027-02-30',
    '2027-02-29',
    '2027-13-01',
    '03/01/2027',
    '2027-01',
    '2027-01-03T20:00:00Z',
  ])('throws RangeError for %j', (date) => {
    expect(() => endOfVnDay(date)).toThrow(RangeError);
  });
});

describe('vnMonthRange', () => {
  it('starts at 00:00 VN on the 1st (17:00 UTC the day before) and ends at the next month', () => {
    expect(vnMonthRange(new Date('2026-12-15T05:00:00Z'))).toEqual({
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2026-12-31T17:00:00.000Z'),
    });
  });

  it('puts 00:00 VN on the 1st in the new month and one millisecond earlier in the old one', () => {
    expect(vnMonthRange(new Date('2026-11-30T17:00:00.000Z')).gte).toEqual(
      new Date('2026-11-30T17:00:00.000Z'),
    );
    expect(vnMonthRange(new Date('2026-11-30T16:59:59.999Z'))).toEqual({
      gte: new Date('2026-10-31T17:00:00.000Z'),
      lt: new Date('2026-11-30T17:00:00.000Z'),
    });
  });

  it('rolls December over to January of the next year', () => {
    expect(vnMonthRange(new Date('2026-12-31T18:00:00Z'))).toEqual({
      gte: new Date('2026-12-31T17:00:00.000Z'),
      lt: new Date('2027-01-31T17:00:00.000Z'),
    });
  });
});
