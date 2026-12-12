import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  NotificationEvent,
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
      notificationListQuerySchema.parse({ page: '2', pageSize: '10', type: 'SYSTEM' }),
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
