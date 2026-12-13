import { describe, expect, it } from 'vitest';
import {
  ADMIN_ROLE_LABELS,
  AdminRole,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  StaffReference,
  TRASH_TYPES,
  TRASH_TYPE_LABELS,
  TRASH_TYPE_MESSAGE,
  TrashType,
  trashAnnouncementTargetText,
  trashListQuerySchema,
  trashParamsSchema,
} from '../index';

function issuesOf(schema: typeof trashListQuerySchema | typeof trashParamsSchema, input: unknown) {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return (
    result.error?.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) ??
    []
  );
}

describe('TrashType', () => {
  it('has the five trash types in tab order with Vietnamese labels', () => {
    expect(TRASH_TYPES).toEqual(['customer', 'staff', 'plan', 'discount', 'announcement']);
    expect(Object.values(TrashType)).toEqual(TRASH_TYPES);
    expect(TRASH_TYPE_LABELS).toEqual({
      customer: 'Khách hàng',
      staff: 'Nhân viên',
      plan: 'Gói & giá',
      discount: 'Mã giảm giá',
      announcement: 'Thông báo app',
    });
    expect(Object.isFrozen(TRASH_TYPES)).toBe(true);
    expect(Object.isFrozen(TRASH_TYPE_LABELS)).toBe(true);
  });

  it('labels every admin role', () => {
    expect(Object.keys(ADMIN_ROLE_LABELS).sort()).toEqual(Object.values(AdminRole).sort());
    expect(ADMIN_ROLE_LABELS).toEqual({ ADMIN: 'Admin', STAFF: 'Nhân viên' });
  });

  it('names the record kinds that block a staff purge', () => {
    expect(Object.values(StaffReference)).toEqual(['CUSTOMER', 'ORDER', 'ANNOUNCEMENT']);
  });
});

describe('trashListQuerySchema', () => {
  it.each(TRASH_TYPES)('accepts type=%s with the default paging', (type) => {
    expect(trashListQuerySchema.parse({ type })).toEqual({
      type,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it('coerces the numbers of a query string and drops unknown keys', () => {
    expect(trashListQuerySchema.parse({ type: 'plan', page: '3', pageSize: '10', q: 'x' })).toEqual(
      { type: 'plan', page: 3, pageSize: 10 },
    );
  });

  it.each([{}, { type: '' }, { type: 'Customer' }, { type: 'order' }, { type: ['customer'] }])(
    'rejects a missing or unknown type %j at the type field',
    (input) => {
      expect(issuesOf(trashListQuerySchema, input)).toEqual([
        { path: 'type', message: TRASH_TYPE_MESSAGE },
      ]);
    },
  );

  it('caps pageSize for JSON only and keeps format=xlsx (Story 6.1)', () => {
    expect(issuesOf(trashListQuerySchema, { type: 'staff', pageSize: MAX_PAGE_SIZE + 1 })).toEqual([
      expect.objectContaining({ path: 'pageSize' }),
    ]);
    expect(
      trashListQuerySchema.parse({ type: 'staff', format: 'xlsx', pageSize: MAX_PAGE_SIZE + 1 }),
    ).toEqual({ type: 'staff', page: 1, pageSize: MAX_PAGE_SIZE + 1, format: 'xlsx' });
    expect(issuesOf(trashListQuerySchema, { type: 'staff', format: 'csv' })).toEqual([
      expect.objectContaining({ path: 'format' }),
    ]);
  });
});

describe('trashParamsSchema', () => {
  it('keeps any id string (the server answers 404 for a non-UUID id)', () => {
    expect(trashParamsSchema.parse({ type: 'discount', id: 'not-a-uuid' })).toEqual({
      type: 'discount',
      id: 'not-a-uuid',
    });
  });

  it('rejects an unknown type', () => {
    expect(issuesOf(trashParamsSchema, { type: 'orders', id: 'x' })).toEqual([
      { path: 'type', message: TRASH_TYPE_MESSAGE },
    ]);
  });
});

describe('trashAnnouncementTargetText', () => {
  it('labels every target, naming the plan of PLAN and the creator side of OWNER', () => {
    expect(trashAnnouncementTargetText({ target: 'ALL', planName: null })).toBe('Tất cả khách');
    expect(trashAnnouncementTargetText({ target: 'PLAN', planName: 'Gói năm' })).toBe(
      'Theo gói: Gói năm',
    );
    expect(trashAnnouncementTargetText({ target: 'PLAN', planName: null })).toBe(
      'Theo gói: gói đã xóa',
    );
    expect(trashAnnouncementTargetText({ target: 'OWNER', planName: null })).toBe(
      'Khách của người tạo',
    );
  });
});
