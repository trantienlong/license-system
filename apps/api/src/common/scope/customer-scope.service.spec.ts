import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';
import { CustomerScopeService, type ScopeUser } from './customer-scope.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000b', role: 'STAFF' };
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const ORDER_ID = '8b3e0000-0000-4000-8000-000000000001';
const DELETED_AT = new Date('2026-12-01T00:00:00Z');

/** Mọi lỗi phạm vi phải giống hệt lỗi này. */
const NOT_FOUND = {
  status: 404,
  code: ErrorCode.NOT_FOUND,
  message: ERROR_MESSAGES.NOT_FOUND,
  details: {},
};

function setup({ customer = null as unknown, order = null as unknown } = {}) {
  const prisma = {
    customer: { findFirst: jest.fn(() => Promise.resolve(customer)) },
    order: { findFirst: jest.fn(() => Promise.resolve(order)) },
  };
  // Chú thích kiểu tường minh để gọi được hàm assertion `assertCanManage` (TS2775).
  const scope: CustomerScopeService = new CustomerScopeService(prisma as unknown as PrismaService);
  return { scope, prisma };
}

function shapeOf(err: unknown) {
  expect(err).toBeInstanceOf(AppException);
  const app = err as AppException;
  return { status: app.getStatus(), code: app.code, message: app.message, details: app.details };
}

async function rejectionOf(promise: Promise<unknown>) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  return shapeOf(err);
}

function throwOf(fn: () => void) {
  try {
    fn();
  } catch (err) {
    return shapeOf(err);
  }
  throw new Error('expected a throw');
}

describe('CustomerScopeService.customerWhere', () => {
  const { scope } = setup();

  it('limits STAFF to their own live customers', () => {
    expect(scope.customerWhere(STAFF_A)).toEqual({
      AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}],
    });
  });

  it('lets ADMIN see every live customer', () => {
    expect(scope.customerWhere(ADMIN)).toEqual({ AND: [{ deletedAt: null }, {}] });
  });

  it('keeps the owner but drops the deleted filter with includeDeleted', () => {
    expect(scope.customerWhere(STAFF_A, {}, { includeDeleted: true })).toEqual({
      AND: [{ ownerId: STAFF_A.id }, {}],
    });
    expect(scope.customerWhere(ADMIN, {}, { includeDeleted: true })).toEqual({ AND: [{}, {}] });
  });

  it('ANDs extra next to the scope so it cannot override ownerId or deletedAt', () => {
    const extra = { ownerId: STAFF_B.id, deletedAt: { not: null } };
    expect(scope.customerWhere(STAFF_A, extra)).toEqual({
      AND: [{ deletedAt: null, ownerId: STAFF_A.id }, extra],
    });
  });

  it('fails closed: any role other than ADMIN is limited to its own customers', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.customerWhere(unknownRole)).toEqual({
      AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}],
    });
  });
});

describe('CustomerScopeService.customerOwnerId', () => {
  const { scope } = setup();

  it('lets ADMIN pick an owner, or every customer without one', () => {
    expect(scope.customerOwnerId(ADMIN, STAFF_B.id)).toBe(STAFF_B.id);
    expect(scope.customerOwnerId(ADMIN)).toBeNull();
    expect(scope.customerOwnerId(ADMIN, undefined)).toBeNull();
  });

  it('always gives STAFF their own customers, ignoring staffId', () => {
    expect(scope.customerOwnerId(STAFF_A)).toBe(STAFF_A.id);
    expect(scope.customerOwnerId(STAFF_B, STAFF_A.id)).toBe(STAFF_B.id);
    expect(scope.customerOwnerId(STAFF_A, ADMIN.id)).toBe(STAFF_A.id);
  });

  it('fails closed: any role other than ADMIN only sees its own customers', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.customerOwnerId(unknownRole)).toBe(STAFF_A.id);
    expect(scope.customerOwnerId(unknownRole, STAFF_B.id)).toBe(STAFF_A.id);
  });
});

describe('CustomerScopeService.announcementWhere', () => {
  const { scope } = setup();
  const ID = '9c4f0000-0000-4000-8000-000000000001';

  it('limits STAFF to the live announcements they created', () => {
    expect(scope.announcementWhere(STAFF_A)).toEqual({
      AND: [{ deletedAt: null, createdById: STAFF_A.id }, {}],
    });
  });

  it('lets ADMIN see every live announcement', () => {
    expect(scope.announcementWhere(ADMIN, { id: ID })).toEqual({
      AND: [{ deletedAt: null }, { id: ID }],
    });
  });

  it('ANDs extra next to the scope so it cannot override createdById or deletedAt', () => {
    const extra = { createdById: STAFF_B.id, deletedAt: { not: null } };
    expect(scope.announcementWhere(STAFF_A, extra)).toEqual({
      AND: [{ deletedAt: null, createdById: STAFF_A.id }, extra],
    });
    expect(scope.announcementWhere(ADMIN, extra)).toEqual({
      AND: [{ deletedAt: null }, extra],
    });
  });

  it('keeps the creator but drops the deleted filter with includeDeleted (Story 7.1)', () => {
    const extra = { id: ID, deletedAt: { not: null } };
    expect(scope.announcementWhere(STAFF_A, extra, { includeDeleted: true })).toEqual({
      AND: [{ createdById: STAFF_A.id }, extra],
    });
    expect(scope.announcementWhere(ADMIN, extra, { includeDeleted: true })).toEqual({
      AND: [{}, extra],
    });
  });

  it('fails closed: any role other than ADMIN is limited to its own announcements', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.announcementWhere(unknownRole)).toEqual({
      AND: [{ deletedAt: null, createdById: STAFF_A.id }, {}],
    });
  });
});

describe('CustomerScopeService.creditedStaffId', () => {
  const { scope } = setup();

  it('lets ADMIN pick a credited staff, or every order without one', () => {
    expect(scope.creditedStaffId(ADMIN, STAFF_A.id)).toBe(STAFF_A.id);
    expect(scope.creditedStaffId(ADMIN)).toBeNull();
    expect(scope.creditedStaffId(ADMIN, undefined)).toBeNull();
  });

  it('always credits STAFF to themselves, ignoring staffId', () => {
    expect(scope.creditedStaffId(STAFF_A)).toBe(STAFF_A.id);
    expect(scope.creditedStaffId(STAFF_A, STAFF_B.id)).toBe(STAFF_A.id);
    expect(scope.creditedStaffId(STAFF_A, ADMIN.id)).toBe(STAFF_A.id);
  });

  it('fails closed: any role other than ADMIN is credited to itself', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.creditedStaffId(unknownRole)).toBe(STAFF_A.id);
    expect(scope.creditedStaffId(unknownRole, STAFF_B.id)).toBe(STAFF_A.id);
  });
});

describe('CustomerScopeService.customerScopeSql', () => {
  const { scope } = setup();
  const SCOPE_SQL = 'c."deletedAt" IS NULL AND (?::uuid IS NULL OR c."ownerId" = ?::uuid)';

  it('lets ADMIN see every live customer, or the customers of one staff', () => {
    const all = scope.customerScopeSql(ADMIN);
    expect(all.sql).toBe(SCOPE_SQL);
    expect(all.values).toEqual([null, null]);

    const ofA = scope.customerScopeSql(ADMIN, STAFF_A.id);
    expect(ofA.sql).toBe(SCOPE_SQL);
    expect(ofA.values).toEqual([STAFF_A.id, STAFF_A.id]);
  });

  it('limits STAFF to their own live customers, ignoring staffId of someone else', () => {
    for (const staffId of [undefined, STAFF_B.id, ADMIN.id]) {
      const own = scope.customerScopeSql(STAFF_A, staffId);
      expect(own.sql).toBe(SCOPE_SQL);
      expect(own.values).toEqual([STAFF_A.id, STAFF_A.id]);
    }
  });

  it('fails closed: any role other than ADMIN is limited to its own customers', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.customerScopeSql(unknownRole, STAFF_B.id).values).toEqual([
      STAFF_A.id,
      STAFF_A.id,
    ]);
  });

  it('never puts an id in the SQL text', () => {
    const text = scope.customerScopeSql(ADMIN, STAFF_B.id).sql;
    expect(text).not.toContain(STAFF_B.id);
  });
});

describe('CustomerScopeService.seesUnknownCustomer', () => {
  const { scope } = setup();

  it('lets only ADMIN without staffId see rows without a customer', () => {
    expect(scope.seesUnknownCustomer(ADMIN)).toBe(true);
    expect(scope.seesUnknownCustomer(ADMIN, undefined)).toBe(true);
    expect(scope.seesUnknownCustomer(ADMIN, STAFF_A.id)).toBe(false);
    expect(scope.seesUnknownCustomer(ADMIN, ADMIN.id)).toBe(false);
  });

  it('never lets STAFF see them, with or without staffId', () => {
    expect(scope.seesUnknownCustomer(STAFF_A)).toBe(false);
    expect(scope.seesUnknownCustomer(STAFF_A, STAFF_B.id)).toBe(false);
    expect(scope.seesUnknownCustomer(STAFF_A, STAFF_A.id)).toBe(false);
  });

  it('fails closed: any role other than ADMIN never sees them', () => {
    const unknownRole = { id: STAFF_A.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(scope.seesUnknownCustomer(unknownRole)).toBe(false);
  });
});

describe('CustomerScopeService.orderWhere', () => {
  const { scope } = setup();

  it('scopes orders by their customer and ANDs extra', () => {
    expect(scope.orderWhere(STAFF_A, { id: ORDER_ID })).toEqual({
      AND: [
        { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
        { id: ORDER_ID },
      ],
    });
    expect(scope.orderWhere(ADMIN)).toEqual({
      AND: [{ customer: { AND: [{ deletedAt: null }, {}] } }, {}],
    });
  });

  it('includes orders of soft-deleted customers with includeDeleted, keeping the owner (Story 7.1)', () => {
    expect(scope.orderWhere(STAFF_A, { planId: ORDER_ID }, { includeDeleted: true })).toEqual({
      AND: [{ customer: { AND: [{ ownerId: STAFF_A.id }, {}] } }, { planId: ORDER_ID }],
    });
    expect(scope.orderWhere(ADMIN, {}, { includeDeleted: true })).toEqual({
      AND: [{ customer: { AND: [{}, {}] } }, {}],
    });
  });
});

describe('CustomerScopeService.findCustomerOrThrow', () => {
  it('returns the customer found with the scoped condition and a lowercase id', async () => {
    const row = { id: CUSTOMER_ID };
    const { scope, prisma } = setup({ customer: row });
    await expect(scope.findCustomerOrThrow(STAFF_A, CUSTOMER_ID.toUpperCase())).resolves.toBe(row);
    expect(prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
    });
  });

  it.each(['abc', '', `${CUSTOMER_ID}x`, ' ' + CUSTOMER_ID])(
    'answers 404 for the non-UUID id %p without touching the DB',
    async (id) => {
      const { scope, prisma } = setup({ customer: { id: CUSTOMER_ID } });
      expect(await rejectionOf(scope.findCustomerOrThrow(ADMIN, id))).toEqual(NOT_FOUND);
      expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    },
  );

  it('answers 404 when nothing matches the scope', async () => {
    const { scope } = setup();
    expect(await rejectionOf(scope.findCustomerOrThrow(STAFF_A, CUSTOMER_ID))).toEqual(NOT_FOUND);
  });
});

describe('CustomerScopeService.findOrderOrThrow', () => {
  it('returns the order found with the scoped condition and a lowercase id', async () => {
    const row = { id: ORDER_ID };
    const { scope, prisma } = setup({ order: row });
    await expect(scope.findOrderOrThrow(STAFF_A, ORDER_ID.toUpperCase())).resolves.toBe(row);
    expect(prisma.order.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
          { id: ORDER_ID },
        ],
      },
    });
  });

  it('answers 404 for a non-UUID id without touching the DB', async () => {
    const { scope, prisma } = setup({ order: { id: ORDER_ID } });
    expect(await rejectionOf(scope.findOrderOrThrow(ADMIN, 'abc'))).toEqual(NOT_FOUND);
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 when nothing matches the scope', async () => {
    const { scope } = setup();
    expect(await rejectionOf(scope.findOrderOrThrow(STAFF_A, ORDER_ID))).toEqual(NOT_FOUND);
  });
});

describe('CustomerScopeService.assertCanManage', () => {
  const { scope } = setup();
  const a1 = { ownerId: STAFF_A.id, deletedAt: null };
  const a2 = { ownerId: STAFF_A.id, deletedAt: DELETED_AT };
  const b1 = { ownerId: STAFF_B.id, deletedAt: null };

  it.each([
    ['STAFF A, customer of B', STAFF_A, b1],
    ['STAFF A, own soft-deleted customer', STAFF_A, a2],
    ['STAFF A, missing customer (null)', STAFF_A, null],
    ['STAFF A, missing customer (undefined)', STAFF_A, undefined],
    ['ADMIN, soft-deleted customer', ADMIN, a2],
    ['ADMIN, missing customer', ADMIN, null],
  ])('answers 404 for %s', (_name, user, customer) => {
    expect(throwOf(() => scope.assertCanManage(user, customer))).toEqual(NOT_FOUND);
  });

  it.each([
    ['STAFF A, own live customer', STAFF_A, a1],
    ['ADMIN, live customer of B', ADMIN, b1],
  ])('passes for %s', (_name, user, customer) => {
    expect(() => scope.assertCanManage(user, customer)).not.toThrow();
  });

  it('fails closed for a role other than ADMIN', () => {
    const unknownRole = { id: STAFF_B.id, role: 'AUDITOR' } as unknown as ScopeUser;
    expect(throwOf(() => scope.assertCanManage(unknownRole, a1))).toEqual(NOT_FOUND);
  });
});
