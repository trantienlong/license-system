import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_USAGE_DAYS,
  REVENUE_NO_PLAN_LABEL,
  STATS_GROUP_BY,
  STATS_GROUP_BY_LABELS,
  STATS_MAX_PERIODS,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  USAGE_TOP_LIMIT,
  USAGE_UNKNOWN_LABEL,
  commissionQuerySchema,
  commissionStaffLabel,
  customerUsageQuerySchema,
  formatCommissionRates,
  formatHours,
  formatOneDecimal,
  formatStatsPeriod,
  minutesToHours,
  revenueQuerySchema,
  statsPeriodCount,
  statsPeriods,
  usageQuerySchema,
} from '../index';

const PLAN_ID = '6f1c0000-0000-4000-8000-00000000000a';
const STAFF_ID = '7a2d0000-0000-4000-8000-000000000001';

type QuerySchema =
  typeof revenueQuerySchema | typeof usageQuerySchema | typeof customerUsageQuerySchema;

/** `[trường, thông điệp]` của từng lỗi; parse phải lỗi. */
function issues(input: unknown, schema: QuerySchema = revenueQuerySchema): [string, string][] {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
}

function fields(input: unknown, schema: QuerySchema = revenueQuerySchema): string[] {
  return issues(input, schema).map(([field]) => field);
}

describe('statsPeriods', () => {
  it('lists every day of the range, across a leap day and the new year', () => {
    expect(statsPeriods('2024-02-27', '2024-03-02', 'day')).toEqual([
      '2024-02-27',
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
      '2024-03-02',
    ]);
    expect(statsPeriods('2026-12-29', '2027-01-02', 'day')).toEqual([
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(statsPeriods('2025-02-28', '2025-03-01', 'day')).toEqual(['2025-02-28', '2025-03-01']);
  });

  it('lists months and years by the calendar, whatever the day of from and to', () => {
    expect(statsPeriods('2026-11-30', '2027-02-01', 'month')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(statsPeriods('2026-12-31', '2027-01-01', 'year')).toEqual(['2026', '2027']);
    expect(statsPeriods('2024-02-29', '2024-02-29', 'year')).toEqual(['2024']);
  });

  it('has one period for a single day and none when from is after to', () => {
    expect(statsPeriods('2026-12-09', '2026-12-09', 'day')).toEqual(['2026-12-09']);
    expect(statsPeriods('2026-12-09', '2026-12-09', 'month')).toEqual(['2026-12']);
    expect(statsPeriods('2026-12-10', '2026-12-09', 'day')).toEqual([]);
  });

  it('refuses years before 1000 and starts at 1000-01-01 (Story 7.2)', () => {
    expect(() => statsPeriods('0099-12-31', '0100-01-01', 'day')).toThrow(RangeError);
    expect(() => statsPeriods('0999-12-01', '1000-01-01', 'month')).toThrow(RangeError);
    expect(statsPeriods('1000-01-01', '1000-01-02', 'day')).toEqual(['1000-01-01', '1000-01-02']);
    expect(statsPeriods('1000-01-01', '1000-02-01', 'month')).toEqual(['1000-01', '1000-02']);
  });

  it('refuses invalid dates and more than STATS_MAX_PERIODS periods', () => {
    expect(() => statsPeriods('2026-02-30', '2026-03-01', 'day')).toThrow(RangeError);
    expect(() => statsPeriods('1000-01-01', '9999-12-31', 'day')).toThrow(RangeError);
    expect(() => statsPeriods('1000-01-01', '9999-12-31', 'year')).toThrow(RangeError);
    expect(statsPeriods('5000-01-01', '9999-12-31', 'year')).toHaveLength(STATS_MAX_PERIODS);
  });
});

describe('statsPeriodCount', () => {
  it('counts periods with arithmetic only', () => {
    expect(statsPeriodCount('2024-01-01', '2024-12-31', 'day')).toBe(366);
    expect(statsPeriodCount('2026-01-01', '2026-12-31', 'day')).toBe(365);
    expect(statsPeriodCount('2026-12-31', '2027-01-01', 'month')).toBe(2);
    expect(statsPeriodCount('1000-01-01', '9999-12-31', 'year')).toBe(9000);
    expect(statsPeriodCount('2026-12-10', '2026-12-09', 'day')).toBe(0);
  });
});

describe('formatStatsPeriod', () => {
  it('labels a day, a month and a year', () => {
    expect(formatStatsPeriod('2026-12-09', 'day')).toBe('09/12/2026');
    expect(formatStatsPeriod('2027-01', 'month')).toBe('01/2027');
    expect(formatStatsPeriod('2026', 'year')).toBe('2026');
  });
});

describe('stats labels', () => {
  it('names the groupings and the plan-less series in Vietnamese', () => {
    expect(STATS_GROUP_BY.map((groupBy) => STATS_GROUP_BY_LABELS[groupBy])).toEqual([
      'Ngày',
      'Tháng',
      'Năm',
    ]);
    expect(REVENUE_NO_PLAN_LABEL).toBe('Tự nhập');
    expect(STATS_MAX_PERIODS).toBe(5000);
    expect(STATS_RANGE_TOO_LONG_MESSAGE).toBe(
      'Khoảng thời gian quá dài (tối đa 5.000 kỳ). Chọn khoảng ngắn hơn hoặc nhóm theo tháng, năm.',
    );
  });
});

describe('revenueQuerySchema', () => {
  it('defaults groupBy to day and lower-cases ids, dropping unknown keys', () => {
    expect(
      revenueQuerySchema.parse({
        from: '2026-12-09',
        to: '2026-12-10',
        planId: PLAN_ID.toUpperCase(),
        staffId: STAFF_ID.toUpperCase(),
        page: '2',
      }),
    ).toEqual({
      from: '2026-12-09',
      to: '2026-12-10',
      groupBy: 'day',
      planId: PLAN_ID,
      staffId: STAFF_ID,
    });
  });

  it('accepts every grouping, xlsx and a single day', () => {
    for (const groupBy of STATS_GROUP_BY) {
      expect(
        revenueQuerySchema.parse({ from: '2026-12-09', to: '2026-12-09', groupBy, format: 'xlsx' }),
      ).toEqual({ from: '2026-12-09', to: '2026-12-09', groupBy, format: 'xlsx' });
    }
  });

  it('puts from after to on to', () => {
    expect(issues({ from: '2026-12-10', to: '2026-12-09' })).toEqual([
      ['to', STATS_RANGE_ORDER_MESSAGE],
    ]);
  });

  it('rejects an unknown grouping, a missing or invalid date, a bad id and a bad format', () => {
    expect(fields({ from: '2026-12-01', to: '2026-12-31', groupBy: 'week' })).toEqual(['groupBy']);
    expect(fields({ to: '2026-12-31' })).toEqual(['from']);
    expect(fields({ from: '2026-12-01' })).toEqual(['to']);
    expect(fields({ from: '2026-02-30', to: '2026-12-31' })).toEqual(['from']);
    expect(fields({ from: '2026-12-01', to: '2026-12-31', staffId: 'abc' })).toEqual(['staffId']);
    expect(fields({ from: '2026-12-01', to: '2026-12-31', planId: 'abc' })).toEqual(['planId']);
    expect(fields({ from: '2026-12-01', to: '2026-12-31', format: 'csv' })).toEqual(['format']);
  });

  it('allows STATS_MAX_PERIODS periods and puts one more on to', () => {
    // 2026-01-01 + 4999 ngày = 2039-09-09.
    expect(statsPeriodCount('2026-01-01', '2039-09-09', 'day')).toBe(STATS_MAX_PERIODS);
    expect(revenueQuerySchema.safeParse({ from: '2026-01-01', to: '2039-09-09' }).success).toBe(
      true,
    );
    expect(issues({ from: '2026-01-01', to: '2039-09-10' })).toEqual([
      ['to', STATS_RANGE_TOO_LONG_MESSAGE],
    ]);
    expect(issues({ from: '1000-01-01', to: '9999-12-31', groupBy: 'day' })).toEqual([
      ['to', STATS_RANGE_TOO_LONG_MESSAGE],
    ]);
    // Cùng khoảng, nhóm theo năm: 9.000 kỳ vẫn quá; nhóm theo năm trong 5.000 năm thì được.
    expect(fields({ from: '1000-01-01', to: '9999-12-31', groupBy: 'year' })).toEqual(['to']);
    expect(
      revenueQuerySchema.safeParse({ from: '2000-01-01', to: '6999-12-31', groupBy: 'year' })
        .success,
    ).toBe(true);
  });
});

describe('commissionQuerySchema', () => {
  /** `[trường, thông điệp]` của từng lỗi; parse phải lỗi. */
  function commissionIssues(input: unknown): [string, string][] {
    const result = commissionQuerySchema.safeParse(input);
    expect(result.success).toBe(false);
    return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
  }

  const commissionFields = (input: unknown): string[] =>
    commissionIssues(input).map(([field]) => field);

  it('keeps from, to, a lower-cased staffId and xlsx, dropping unknown keys', () => {
    expect(
      commissionQuerySchema.parse({
        from: '2026-12-01',
        to: '2026-12-31',
        staffId: STAFF_ID.toUpperCase(),
        format: 'xlsx',
        groupBy: 'month',
        planId: PLAN_ID,
      }),
    ).toEqual({ from: '2026-12-01', to: '2026-12-31', staffId: STAFF_ID, format: 'xlsx' });
    expect(commissionQuerySchema.parse({ from: '2026-11-30', to: '2026-11-30' })).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
    });
  });

  it('accepts a long range: one row per person, no periods', () => {
    expect(commissionQuerySchema.safeParse({ from: '1000-01-01', to: '9999-12-31' }).success).toBe(
      true,
    );
  });

  it('puts from after to on to', () => {
    expect(commissionIssues({ from: '2026-12-31', to: '2026-12-01' })).toEqual([
      ['to', STATS_RANGE_ORDER_MESSAGE],
    ]);
  });

  it('rejects a missing or invalid date, a bad staffId and a bad format', () => {
    expect(commissionFields({ to: '2026-12-31' })).toEqual(['from']);
    expect(commissionFields({ from: '2026-12-01' })).toEqual(['to']);
    expect(commissionFields({})).toEqual(['from', 'to']);
    expect(commissionFields({ from: '2026-13-01', to: '2026-12-31' })).toEqual(['from']);
    expect(commissionFields({ from: '2026-12-01', to: '2026-02-30' })).toEqual(['to']);
    expect(commissionFields({ from: '01/12/2026', to: '2026-12-31' })).toEqual(['from']);
    expect(commissionFields({ from: '2026-12-01', to: '2026-12-31', staffId: 'abc' })).toEqual([
      'staffId',
    ]);
    expect(commissionFields({ from: '2026-12-01', to: '2026-12-31', format: 'csv' })).toEqual([
      'format',
    ]);
  });
});

describe('commission labels', () => {
  it('joins the locked rates with a middle dot, in the given order', () => {
    expect(formatCommissionRates([10, 15])).toBe('10% · 15%');
    expect(formatCommissionRates([12.5])).toBe('12,5%');
    expect(formatCommissionRates([0])).toBe('0%');
    expect(formatCommissionRates([0, 7.25, 100])).toBe('0% · 7,25% · 100%');
    expect(formatCommissionRates([])).toBe('');
  });

  it('marks a deleted staff with (đã xóa)', () => {
    expect(commissionStaffLabel({ fullName: 'Nhân viên A', deleted: false })).toBe('Nhân viên A');
    expect(commissionStaffLabel({ fullName: 'Nhân viên C', deleted: true })).toBe(
      'Nhân viên C (đã xóa)',
    );
    expect(commissionStaffLabel({ fullName: '', deleted: true })).toBe('(đã xóa)');
  });
});

describe('usageQuerySchema', () => {
  it('lower-cases ids and drops unknown keys, groupBy included', () => {
    expect(
      usageQuerySchema.parse({
        from: '2026-12-08',
        to: '2026-12-09',
        planId: PLAN_ID.toUpperCase(),
        staffId: STAFF_ID.toUpperCase(),
        groupBy: 'month',
        page: '2',
      }),
    ).toEqual({ from: '2026-12-08', to: '2026-12-09', planId: PLAN_ID, staffId: STAFF_ID });
  });

  it('accepts a single day and xlsx', () => {
    expect(
      usageQuerySchema.parse({ from: '2026-12-09', to: '2026-12-09', format: 'xlsx' }),
    ).toEqual({ from: '2026-12-09', to: '2026-12-09', format: 'xlsx' });
  });

  it('puts from after to on to', () => {
    expect(issues({ from: '2026-12-10', to: '2026-12-09' }, usageQuerySchema)).toEqual([
      ['to', STATS_RANGE_ORDER_MESSAGE],
    ]);
  });

  it('rejects a missing or invalid date, a bad id and a bad format', () => {
    expect(fields({ to: '2026-12-31' }, usageQuerySchema)).toEqual(['from']);
    expect(fields({ from: '2026-12-01' }, usageQuerySchema)).toEqual(['to']);
    expect(fields({ from: '2026-02-30', to: '2026-12-31' }, usageQuerySchema)).toEqual(['from']);
    expect(
      fields({ from: '2026-12-01', to: '2026-12-31', staffId: 'abc' }, usageQuerySchema),
    ).toEqual(['staffId']);
    expect(
      fields({ from: '2026-12-01', to: '2026-12-31', planId: 'abc' }, usageQuerySchema),
    ).toEqual(['planId']);
    expect(
      fields({ from: '2026-12-01', to: '2026-12-31', format: 'csv' }, usageQuerySchema),
    ).toEqual(['format']);
  });

  it('allows STATS_MAX_PERIODS days and puts one more on to', () => {
    // 2026-01-01 + 4999 ngày = 2039-09-09.
    expect(usageQuerySchema.safeParse({ from: '2026-01-01', to: '2039-09-09' }).success).toBe(true);
    expect(issues({ from: '2026-01-01', to: '2039-09-10' }, usageQuerySchema)).toEqual([
      ['to', STATS_RANGE_TOO_LONG_MESSAGE],
    ]);
  });
});

describe('customerUsageQuerySchema', () => {
  it('turns 30 and 90 into numbers, 30 by default', () => {
    expect(CUSTOMER_USAGE_DAYS).toEqual([30, 90]);
    expect(customerUsageQuerySchema.parse({})).toEqual({ days: 30 });
    expect(customerUsageQuerySchema.parse({ days: '30' })).toEqual({ days: 30 });
    expect(customerUsageQuerySchema.parse({ days: '90', page: '2' })).toEqual({ days: 90 });
  });

  it('rejects any other number of days', () => {
    for (const days of ['7', 'abc', '', '30.0', '090']) {
      expect(fields({ days }, customerUsageQuerySchema)).toEqual(['days']);
    }
  });
});

describe('usage numbers', () => {
  it('turns minutes into hours with one decimal', () => {
    expect(minutesToHours(600)).toBe(10);
    expect(minutesToHours(210)).toBe(3.5);
    expect(minutesToHours(90)).toBe(1.5);
    expect(minutesToHours(45)).toBe(0.8);
    // 3 phút = 0,05 giờ làm tròn lên 0,1; 2 phút = 0,033 giờ làm tròn xuống 0.
    expect(minutesToHours(3)).toBe(0.1);
    expect(minutesToHours(2)).toBe(0);
    expect(minutesToHours(0)).toBe(0);
  });

  it('formats hours with a decimal comma and thousands dots', () => {
    expect(formatHours(600)).toBe('10');
    expect(formatHours(210)).toBe('3,5');
    expect(formatHours(45)).toBe('0,8');
    expect(formatHours(0)).toBe('0');
    expect(formatHours(1_234_567)).toBe('20.576,1');
    expect(formatHours(60_000)).toBe('1.000');
  });

  it('formats one decimal the Vietnamese way', () => {
    expect(formatOneDecimal(52.5)).toBe('52,5');
    expect(formatOneDecimal(42.9)).toBe('42,9');
    expect(formatOneDecimal(60)).toBe('60');
    expect(formatOneDecimal(1234.5)).toBe('1.234,5');
  });

  it('names the top limit and the unknown value', () => {
    expect(USAGE_TOP_LIMIT).toBe(20);
    expect(USAGE_UNKNOWN_LABEL).toBe('Không rõ');
  });
});
