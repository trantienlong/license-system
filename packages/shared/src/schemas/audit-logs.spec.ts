import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, auditLogQuerySchema, isCalendarDate } from '../index';

const ACTOR_ID = '6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d';

function issuePaths(input: unknown): string[] {
  const result = auditLogQuerySchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('isCalendarDate', () => {
  it.each(['2026-12-02', '2024-02-29', '2026-01-31', '0001-01-01'])('accepts %s', (value) => {
    expect(isCalendarDate(value)).toBe(true);
  });

  it.each([
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-00-10',
    '2026-12-00',
    '2026-12-32',
    '2026-1-02',
    '02/12/2026',
    '2026-12-02T00:00:00Z',
    ' 2026-12-02',
    '',
  ])('rejects %p', (value) => {
    expect(isCalendarDate(value)).toBe(false);
  });
});

describe('auditLogQuerySchema', () => {
  it('defaults to page 1 and 20 rows, without filters', () => {
    expect(auditLogQuerySchema.parse({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(DEFAULT_PAGE_SIZE).toBe(20);
  });

  it('coerces the numbers of a query string and keeps every filter', () => {
    expect(
      auditLogQuerySchema.parse({
        page: '3',
        pageSize: '100',
        actorId: ACTOR_ID,
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
        from: '2026-12-01',
        to: '2026-12-31',
      }),
    ).toEqual({
      page: 3,
      pageSize: 100,
      actorId: ACTOR_ID,
      action: 'ADMIN_SEED',
      entityType: 'AdminUser',
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('accepts a single day (from = to) and an open range', () => {
    expect(auditLogQuerySchema.parse({ from: '2026-12-02', to: '2026-12-02' })).toMatchObject({
      from: '2026-12-02',
      to: '2026-12-02',
    });
    expect(auditLogQuerySchema.parse({ from: '2026-12-02' })).not.toHaveProperty('to');
    expect(auditLogQuerySchema.parse({ to: '2026-12-02' })).not.toHaveProperty('from');
  });

  it('strips unknown keys such as format', () => {
    expect(auditLogQuerySchema.parse({ format: 'xlsx' })).toEqual({ page: 1, pageSize: 20 });
  });

  it.each([
    ['page 0', { page: '0' }, 'page'],
    ['a fractional page', { page: '1.5' }, 'page'],
    ['a non-numeric page', { page: 'abc' }, 'page'],
    ['an empty page', { page: '' }, 'page'],
    ['pageSize 0', { pageSize: '0' }, 'pageSize'],
    [`pageSize over ${MAX_PAGE_SIZE}`, { pageSize: '101' }, 'pageSize'],
    ['an actorId that is not a uuid', { actorId: 'abc' }, 'actorId'],
    ['an empty actorId', { actorId: '' }, 'actorId'],
    ['an unknown action', { action: 'ORDER_HACK' }, 'action'],
    ['an action in lower case', { action: 'admin_seed' }, 'action'],
    ['an unknown entityType', { entityType: 'UnknownEntity' }, 'entityType'],
    ['a date that does not exist', { from: '2026-02-30' }, 'from'],
    ['a date in another format', { to: '02/12/2026' }, 'to'],
    ['a repeated parameter (array)', { action: ['ADMIN_SEED', 'ADMIN_SEED'] }, 'action'],
  ])('rejects %s', (_name, input, field) => {
    expect(issuePaths(input)).toEqual([field]);
  });

  it('rejects from after to on the to field', () => {
    expect(issuePaths({ from: '2026-12-03', to: '2026-12-02' })).toEqual(['to']);
  });
});
