import { describe, expect, it } from 'vitest';
import {
  REVENUE_NO_PLAN_LABEL,
  STATS_GROUP_BY,
  STATS_GROUP_BY_LABELS,
  STATS_MAX_PERIODS,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  commissionQuerySchema,
  commissionStaffLabel,
  formatCommissionRates,
  formatStatsPeriod,
  revenueQuerySchema,
  statsPeriodCount,
  statsPeriods,
} from '../index';

const PLAN_ID = '6f1c0000-0000-4000-8000-00000000000a';
const STAFF_ID = '7a2d0000-0000-4000-8000-000000000001';

/** `[trường, thông điệp]` của từng lỗi; parse phải lỗi. */
function issues(input: unknown): [string, string][] {
  const result = revenueQuerySchema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
}

function fields(input: unknown): string[] {
  return issues(input).map(([field]) => field);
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

  it('pads early years to four digits', () => {
    expect(statsPeriods('0099-12-31', '0100-01-01', 'day')).toEqual(['0099-12-31', '0100-01-01']);
    expect(statsPeriods('0999-12-01', '1000-01-01', 'month')).toEqual(['0999-12', '1000-01']);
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
