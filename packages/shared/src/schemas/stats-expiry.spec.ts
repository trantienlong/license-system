import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  EXPIRY_MONTH_MESSAGE,
  EXPIRY_RANGES,
  MAX_PAGE_SIZE,
  expiringQuerySchema,
  expiryCalendarQuerySchema,
  expiryRangeLabel,
} from '../index';

const STAFF_ID = '7a2d0000-0000-4000-8000-000000000001';

/** `[trường, thông điệp]` của từng lỗi; parse phải lỗi. */
function issuesOf(
  schema: typeof expiryCalendarQuerySchema | typeof expiringQuerySchema,
  input: unknown,
): [string, string][] {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
}

const calendarFields = (input: unknown): string[] =>
  issuesOf(expiryCalendarQuerySchema, input).map(([field]) => field);

const expiringFields = (input: unknown): string[] =>
  issuesOf(expiringQuerySchema, input).map(([field]) => field);

describe('expiryRangeLabel', () => {
  it('names the tabs in order, with warnDays in the warn tab', () => {
    expect(EXPIRY_RANGES).toEqual(['today', 'warn', '7d', '30d', 'expired']);
    expect(EXPIRY_RANGES.map((range) => expiryRangeLabel(range, 2))).toEqual([
      'Hôm nay',
      'Trong 2 ngày',
      '7 ngày',
      '30 ngày',
      'Đã hết hạn chưa gia hạn',
    ]);
    expect(expiryRangeLabel('warn', 5)).toBe('Trong 5 ngày');
  });
});

describe('expiryCalendarQuerySchema', () => {
  it('keeps the month and a lower-cased staffId, dropping unknown keys (format included)', () => {
    expect(
      expiryCalendarQuerySchema.parse({
        month: '2026-12',
        staffId: STAFF_ID.toUpperCase(),
        format: 'xlsx',
        page: '2',
      }),
    ).toEqual({ month: '2026-12', staffId: STAFF_ID });
    expect(expiryCalendarQuerySchema.parse({ month: '2027-01' })).toEqual({ month: '2027-01' });
  });

  it('accepts the first and the last month of years 1000 to 9999', () => {
    for (const month of ['1000-01', '9999-12', '2026-01', '2026-10']) {
      expect(expiryCalendarQuerySchema.parse({ month })).toEqual({ month });
    }
  });

  it('rejects a bad, short, early or missing month on month', () => {
    for (const month of ['2026-13', '2026-00', '2026-1', '0999-01', '0000-01', '2026-12-01', '']) {
      expect(issuesOf(expiryCalendarQuerySchema, { month })).toEqual([
        ['month', EXPIRY_MONTH_MESSAGE],
      ]);
    }
    expect(issuesOf(expiryCalendarQuerySchema, {})).toEqual([['month', EXPIRY_MONTH_MESSAGE]]);
  });

  it('rejects a staffId that is not a UUID', () => {
    expect(calendarFields({ month: '2026-12', staffId: 'abc' })).toEqual(['staffId']);
  });
});

describe('expiringQuerySchema', () => {
  it('fills the paging defaults and lower-cases staffId', () => {
    expect(expiringQuerySchema.parse({ range: 'warn', staffId: STAFF_ID.toUpperCase() })).toEqual({
      range: 'warn',
      staffId: STAFF_ID,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it('accepts every range, xlsx and any page size for an export', () => {
    for (const range of EXPIRY_RANGES) {
      expect(expiringQuerySchema.parse({ range, page: '2', pageSize: '100' })).toEqual({
        range,
        page: 2,
        pageSize: 100,
      });
    }
    expect(expiringQuerySchema.parse({ range: '30d', format: 'xlsx', pageSize: '5000' })).toEqual({
      range: '30d',
      format: 'xlsx',
      page: 1,
      pageSize: 5000,
    });
  });

  it('rejects an unknown or missing range, a bad staffId, a bad format and a JSON page over 100', () => {
    expect(expiringFields({ range: 'abc' })).toEqual(['range']);
    expect(expiringFields({})).toEqual(['range']);
    expect(expiringFields({ range: 'today', staffId: 'abc' })).toEqual(['staffId']);
    expect(expiringFields({ range: 'today', format: 'csv' })).toEqual(['format']);
    expect(expiringFields({ range: 'today', pageSize: String(MAX_PAGE_SIZE + 1) })).toEqual([
      'pageSize',
    ]);
    expect(expiringFields({ range: 'today', page: '0' })).toEqual(['page']);
  });
});
