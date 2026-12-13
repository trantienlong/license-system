import { describe, expect, it } from 'vitest';
import {
  CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
  ERROR_MESSAGES,
  LOGIN_FAILURE_REASONS,
  LOGIN_RESULT_LABELS,
  LOGIN_UNKNOWN_CUSTOMER_LABEL,
  LoginResult,
  MAX_PAGE_SIZE,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  customerLoginsQuerySchema,
  loginCustomerName,
  loginReasonLabel,
  loginStatsQuerySchema,
} from '../index';

const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const STAFF_ID = '6f1c0000-0000-4000-8000-00000000000b';
const RANGE = { from: '2026-12-09', to: '2026-12-10' };

type QuerySchema = typeof loginStatsQuerySchema | typeof customerLoginsQuerySchema;

/** `[trường, thông điệp]` của từng lỗi; parse phải lỗi. */
function issues(input: unknown, schema: QuerySchema = loginStatsQuerySchema): [string, string][] {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
}

function fields(input: unknown, schema: QuerySchema = loginStatsQuerySchema): string[] {
  return issues(input, schema).map(([field]) => field);
}

describe('LoginResult and labels', () => {
  it('has exactly SUCCESS and FAILED, labelled in Vietnamese', () => {
    expect(LoginResult).toEqual({ SUCCESS: 'SUCCESS', FAILED: 'FAILED' });
    expect(LOGIN_RESULT_LABELS).toEqual({ SUCCESS: 'Thành công', FAILED: 'Thất bại' });
    expect(LOGIN_UNKNOWN_CUSTOMER_LABEL).toBe('Không xác định');
  });

  it('filters by the failure codes of the client login, without DELETED', () => {
    expect(LOGIN_FAILURE_REASONS).toEqual([
      'INVALID_CREDENTIALS',
      'RATE_LIMITED',
      'LOCKED',
      'DEVICE_LIMIT',
      'TRIAL_USED_ON_DEVICE',
      'SESSION_ACTIVE_ELSEWHERE',
    ]);
    expect(LOGIN_FAILURE_REASONS).not.toContain('DELETED');
  });
});

describe('loginReasonLabel', () => {
  it('labels RATE_LIMITED with the sentence the client login really answers', () => {
    expect(loginReasonLabel('RATE_LIMITED')).toBe(CLIENT_LOGIN_RATE_LIMITED_MESSAGE);
    expect(loginReasonLabel('RATE_LIMITED')).not.toBe(ERROR_MESSAGES.RATE_LIMITED);
  });

  it('labels every other known code with ERROR_MESSAGES, DELETED included', () => {
    for (const code of LOGIN_FAILURE_REASONS.filter((item) => item !== 'RATE_LIMITED')) {
      expect(loginReasonLabel(code)).toBe(ERROR_MESSAGES[code]);
    }
    expect(loginReasonLabel('INVALID_CREDENTIALS')).toBe('Sai tên đăng nhập hoặc mật khẩu.');
    expect(loginReasonLabel('DELETED')).toBe(ERROR_MESSAGES.DELETED);
  });

  it('keeps an unknown code as is and has no label without a reason', () => {
    expect(loginReasonLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(loginReasonLabel('toString')).toBe('toString');
    expect(loginReasonLabel(null)).toBeNull();
  });
});

describe('loginCustomerName', () => {
  it('is the full name of the customer', () => {
    expect(
      loginCustomerName({
        customerId: CUSTOMER_ID,
        customerName: 'Nguyễn Văn Một',
        usernameAttempted: 'khach.mot',
      }),
    ).toBe('Nguyễn Văn Một');
  });

  it('is "Không xác định (<username>)" without a customer', () => {
    expect(
      loginCustomerName({ customerId: null, customerName: null, usernameAttempted: 'ghost' }),
    ).toBe('Không xác định (ghost)');
  });
});

describe('loginStatsQuerySchema', () => {
  it('defaults to page 1 of 20, lower-cases ids and drops unknown keys', () => {
    expect(
      loginStatsQuerySchema.parse({
        ...RANGE,
        customerId: CUSTOMER_ID.toUpperCase(),
        staffId: STAFF_ID.toUpperCase(),
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        groupBy: 'month',
      }),
    ).toEqual({
      ...RANGE,
      page: 1,
      pageSize: 20,
      customerId: CUSTOMER_ID,
      staffId: STAFF_ID,
      result: 'FAILED',
      reason: 'INVALID_CREDENTIALS',
    });
  });

  it('reads page and pageSize from the query string, and accepts xlsx and a single day', () => {
    expect(loginStatsQuerySchema.parse({ ...RANGE, page: '2', pageSize: '50' })).toEqual({
      ...RANGE,
      page: 2,
      pageSize: 50,
    });
    expect(
      loginStatsQuerySchema.parse({ from: '2026-12-09', to: '2026-12-09', format: 'xlsx' }),
    ).toEqual({ from: '2026-12-09', to: '2026-12-09', page: 1, pageSize: 20, format: 'xlsx' });
  });

  it('accepts every result and every failure reason', () => {
    for (const result of Object.values(LoginResult)) {
      expect(loginStatsQuerySchema.safeParse({ ...RANGE, result }).success).toBe(true);
    }
    for (const reason of LOGIN_FAILURE_REASONS) {
      expect(loginStatsQuerySchema.safeParse({ ...RANGE, reason }).success).toBe(true);
    }
  });

  it('puts from after to on to', () => {
    expect(issues({ from: '2026-12-10', to: '2026-12-09' })).toEqual([
      ['to', STATS_RANGE_ORDER_MESSAGE],
    ]);
  });

  it('rejects an unknown result or reason, DELETED, a missing date, bad ids and a bad format', () => {
    expect(fields({ ...RANGE, result: 'ABC' })).toEqual(['result']);
    expect(fields({ ...RANGE, reason: 'FOO' })).toEqual(['reason']);
    expect(fields({ ...RANGE, reason: 'DELETED' })).toEqual(['reason']);
    expect(fields({ to: '2026-12-31' })).toEqual(['from']);
    expect(fields({ from: '2026-12-01' })).toEqual(['to']);
    expect(fields({ from: '2026-02-30', to: '2026-12-31' })).toEqual(['from']);
    expect(fields({ ...RANGE, customerId: 'abc' })).toEqual(['customerId']);
    expect(fields({ ...RANGE, staffId: 'abc' })).toEqual(['staffId']);
    expect(fields({ ...RANGE, format: 'csv' })).toEqual(['format']);
    expect(fields({ ...RANGE, page: '0' })).toEqual(['page']);
  });

  it('limits pageSize to MAX_PAGE_SIZE for JSON only', () => {
    expect(fields({ ...RANGE, pageSize: String(MAX_PAGE_SIZE + 1) })).toEqual(['pageSize']);
    expect(loginStatsQuerySchema.safeParse({ ...RANGE, pageSize: '100' }).success).toBe(true);
    expect(
      loginStatsQuerySchema.safeParse({ ...RANGE, pageSize: '101', format: 'xlsx' }).success,
    ).toBe(true);
  });

  it('allows STATS_MAX_PERIODS days and puts one more on to', () => {
    // 2026-01-01 + 4999 ngày = 2039-09-09.
    expect(loginStatsQuerySchema.safeParse({ from: '2026-01-01', to: '2039-09-09' }).success).toBe(
      true,
    );
    expect(issues({ from: '2026-01-01', to: '2039-09-10' })).toEqual([
      ['to', STATS_RANGE_TOO_LONG_MESSAGE],
    ]);
  });
});

describe('customerLoginsQuerySchema', () => {
  it('defaults to page 1 of 20 and keeps a result', () => {
    expect(customerLoginsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(
      customerLoginsQuerySchema.parse({ result: 'FAILED', page: '1', from: '2026-12-01' }),
    ).toEqual({ page: 1, pageSize: 20, result: 'FAILED' });
    expect(customerLoginsQuerySchema.parse({ format: 'xlsx', pageSize: '500' })).toEqual({
      page: 1,
      pageSize: 500,
      format: 'xlsx',
    });
  });

  it('rejects an unknown result, a bad format and more than MAX_PAGE_SIZE rows in JSON', () => {
    expect(fields({ result: 'ABC' }, customerLoginsQuerySchema)).toEqual(['result']);
    expect(fields({ format: 'csv' }, customerLoginsQuerySchema)).toEqual(['format']);
    expect(fields({ pageSize: '101' }, customerLoginsQuerySchema)).toEqual(['pageSize']);
  });
});
