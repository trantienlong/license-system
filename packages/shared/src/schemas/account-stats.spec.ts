import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SORTS,
  ACCOUNT_SORT_FIELDS,
  DEFAULT_ACCOUNT_SORT,
  MAX_PAGE_SIZE,
  accountStatsQuerySchema,
} from '../index';

const STAFF_ID = '6f1c0000-0000-4000-8000-00000000000b';

/** Trường của từng lỗi; parse phải lỗi. */
function fields(input: unknown): string[] {
  const result = accountStatsQuerySchema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('ACCOUNT_SORTS', () => {
  it('has asc and desc for each of the 9 columns, in column order', () => {
    expect(ACCOUNT_SORT_FIELDS).toEqual([
      'code',
      'fullName',
      'totalPaid',
      'renewals',
      'firstActivatedAt',
      'expiresAt',
      'usageMinutes',
      'loginCount',
      'lastSeenAt',
    ]);
    expect(ACCOUNT_SORTS).toEqual(
      ACCOUNT_SORT_FIELDS.flatMap((field) => [`${field}:asc`, `${field}:desc`]),
    );
    expect(ACCOUNT_SORTS).toHaveLength(18);
    expect(DEFAULT_ACCOUNT_SORT).toBe('code:asc');
  });
});

describe('accountStatsQuerySchema', () => {
  it('defaults to page 1 of 20 sorted by code, and drops unknown keys', () => {
    expect(accountStatsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20, sort: 'code:asc' });
    expect(
      accountStatsQuerySchema.parse({ from: '2026-12-01', groupBy: 'month', customerId: 'x' }),
    ).toEqual({ page: 1, pageSize: 20, sort: 'code:asc' });
  });

  it('reads page and pageSize from the query string and lower-cases staffId', () => {
    expect(
      accountStatsQuerySchema.parse({
        page: '2',
        pageSize: '10',
        staffId: STAFF_ID.toUpperCase(),
        sort: 'totalPaid:desc',
      }),
    ).toEqual({ page: 2, pageSize: 10, staffId: STAFF_ID, sort: 'totalPaid:desc' });
  });

  it('accepts every sort', () => {
    for (const sort of ACCOUNT_SORTS) {
      expect(accountStatsQuerySchema.parse({ sort }).sort).toBe(sort);
    }
  });

  it('rejects an unknown sort, a bad staffId, a bad format and a bad page on that field', () => {
    expect(fields({ sort: 'abc' })).toEqual(['sort']);
    expect(fields({ sort: 'code' })).toEqual(['sort']);
    expect(fields({ sort: 'code:ASC' })).toEqual(['sort']);
    expect(fields({ sort: 'createdAt:desc' })).toEqual(['sort']);
    expect(fields({ staffId: 'abc' })).toEqual(['staffId']);
    expect(fields({ format: 'csv' })).toEqual(['format']);
    expect(fields({ page: '0' })).toEqual(['page']);
    expect(fields({ pageSize: '0' })).toEqual(['pageSize']);
  });

  it('limits pageSize to MAX_PAGE_SIZE for JSON only', () => {
    expect(accountStatsQuerySchema.safeParse({ pageSize: String(MAX_PAGE_SIZE) }).success).toBe(
      true,
    );
    expect(fields({ pageSize: String(MAX_PAGE_SIZE + 1) })).toEqual(['pageSize']);
    expect(accountStatsQuerySchema.parse({ format: 'xlsx', pageSize: '500', page: '3' })).toEqual({
      page: 3,
      pageSize: 500,
      format: 'xlsx',
      sort: 'code:asc',
    });
  });
});
