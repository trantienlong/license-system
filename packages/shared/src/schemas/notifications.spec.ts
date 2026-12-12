import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  NotificationEvent,
  NotificationType,
  WS_PATH,
  notificationListQuerySchema,
} from '../index';

function issuePaths(input: unknown): string[] {
  const result = notificationListQuerySchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('notificationListQuerySchema', () => {
  it('defaults to page 1 and the default page size', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it('coerces the numbers of a query string and drops unknown keys', () => {
    expect(
      notificationListQuerySchema.parse({ page: '2', pageSize: '10', status: 'SYSTEM' }),
    ).toEqual({ page: 2, pageSize: 10 });
  });

  it('keeps format=xlsx without a page size cap (Story 6.1)', () => {
    expect(notificationListQuerySchema.parse({ format: 'xlsx', pageSize: '101' })).toEqual({
      page: 1,
      pageSize: 101,
      format: 'xlsx',
    });
    expect(issuePaths({ format: 'pdf' })).toEqual(['format']);
  });

  it('accepts the type and read filters, read becoming a boolean (Story 5.3 TCCN 7)', () => {
    expect(
      notificationListQuerySchema.parse({
        page: '1',
        pageSize: '20',
        type: 'EXPIRED',
        read: 'false',
      }),
    ).toEqual({ page: 1, pageSize: 20, type: 'EXPIRED', read: false });
    expect(notificationListQuerySchema.parse({ read: 'true' })).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      read: true,
    });
  });

  it.each(Object.values(NotificationType))('accepts the type %s', (type) => {
    expect(notificationListQuerySchema.parse({ type }).type).toBe(type);
  });

  it('has no type nor read key when the filters are absent', () => {
    const query = notificationListQuerySchema.parse({ page: '1' });
    expect(Object.keys(query).sort()).toEqual(['page', 'pageSize']);
  });

  it('explains a read that is neither true nor false', () => {
    const result = notificationListQuerySchema.safeParse({ read: 'maybe' });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['read'], message: 'read chỉ nhận true hoặc false.' }),
    ]);
  });

  it('accepts the largest page size', () => {
    expect(notificationListQuerySchema.parse({ pageSize: String(MAX_PAGE_SIZE) }).pageSize).toBe(
      MAX_PAGE_SIZE,
    );
  });

  it.each([
    [{ page: '0' }, ['page']],
    [{ page: '1.5' }, ['page']],
    [{ page: 'abc' }, ['page']],
    [{ pageSize: '0' }, ['pageSize']],
    [{ pageSize: String(MAX_PAGE_SIZE + 1) }, ['pageSize']],
    [{ type: 'ABC' }, ['type']],
    [{ type: 'expired' }, ['type']],
    [{ read: 'maybe' }, ['read']],
    [{ read: '1' }, ['read']],
    [{ type: 'ABC', read: 'maybe' }, ['type', 'read']],
  ])('rejects %p', (input, paths) => {
    expect(issuePaths(input)).toEqual(paths);
  });
});

describe('notification socket constants', () => {
  it('uses the /ws path of architecture 7.1', () => {
    expect(WS_PATH).toBe('/ws');
  });

  it('names the two events', () => {
    expect(NotificationEvent).toEqual({ NEW: 'notification:new', COUNT: 'notification:count' });
  });
});
