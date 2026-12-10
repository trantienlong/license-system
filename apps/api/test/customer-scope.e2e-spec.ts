import { randomUUID } from 'node:crypto';
import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppException } from '../src/common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../src/common/scope/customer-scope.service';
import type { Customer, Order, Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { createCustomer, createOrder } from './support/sales-data';
import { createScopeActors } from './support/scope-actors';

/** Mọi lỗi phạm vi phải giống hệt lỗi này. */
const NOT_FOUND = {
  status: 404,
  code: ErrorCode.NOT_FOUND,
  message: ERROR_MESSAGES.NOT_FOUND,
  details: {},
};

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

/**
 * `CustomerScopeService` trên PostgreSQL thật (Story 2.2, Requirements 1 đến 3). Nhân viên A có
 * khách a1 và a2 (a2 đã xóa mềm), nhân viên B có khách b1; mỗi khách một đơn (oa1, oa2, ob1).
 */
describe('CustomerScopeService (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  // Chú thích kiểu tường minh để gọi được hàm assertion `assertCanManage` (TS2775).
  let scope: CustomerScopeService;
  let staffA: ScopeUser;
  let staffB: ScopeUser;
  let admin: ScopeUser;
  let a1: Customer;
  let a2: Customer;
  let b1: Customer;
  let oa1: Order;
  let oa2: Order;
  let ob1: Order;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    scope = app.get(CustomerScopeService);
    const actors = await createScopeActors(app);
    ({ staffA, staffB, admin } = actors);
    a1 = await createCustomer(prisma, { ownerId: staffA.id });
    a2 = await createCustomer(prisma, {
      ownerId: staffA.id,
      deletedAt: new Date('2026-12-01T00:00:00Z'),
    });
    b1 = await createCustomer(prisma, { ownerId: staffB.id });
    oa1 = await createOrder(prisma, { customerId: a1.id, createdById: staffA.id });
    oa2 = await createOrder(prisma, { customerId: a2.id, createdById: staffA.id });
    ob1 = await createOrder(prisma, { customerId: b1.id, createdById: staffB.id });
  });

  afterAll(async () => {
    await app.close();
  });

  const customerIds = async (where: Prisma.CustomerWhereInput) =>
    (await prisma.customer.findMany({ where, select: { id: true } })).map((c) => c.id).sort();
  const orderIds = async (where: Prisma.OrderWhereInput) =>
    (await prisma.order.findMany({ where, select: { id: true } })).map((o) => o.id).sort();
  const sorted = (...rows: { id: string }[]) => rows.map((r) => r.id).sort();

  describe('customerWhere', () => {
    it('shows STAFF their own live customers and ADMIN every live customer', async () => {
      expect(await customerIds(scope.customerWhere(staffA))).toEqual(sorted(a1));
      expect(await customerIds(scope.customerWhere(staffB))).toEqual(sorted(b1));
      expect(await customerIds(scope.customerWhere(admin))).toEqual(sorted(a1, b1));
    });

    it('adds soft-deleted customers with includeDeleted but keeps the owner', async () => {
      expect(await customerIds(scope.customerWhere(staffA, {}, { includeDeleted: true }))).toEqual(
        sorted(a1, a2),
      );
    });

    it('never lets extra widen the scope', async () => {
      expect(await customerIds(scope.customerWhere(staffA, { ownerId: staffB.id }))).toEqual([]);
      expect(await customerIds(scope.customerWhere(staffA, { deletedAt: { not: null } }))).toEqual(
        [],
      );
      expect(await customerIds(scope.customerWhere(staffA, { OR: [{ id: b1.id }] }))).toEqual([]);
    });

    it('works with the client of an interactive transaction', async () => {
      const count = await prisma.$transaction((tx) =>
        tx.customer.count({ where: scope.customerWhere(staffA) }),
      );
      expect(count).toBe(1);
    });
  });

  describe('orderWhere', () => {
    it('shows STAFF only orders of their live customers and ADMIN orders of every live customer', async () => {
      expect(await orderIds(scope.orderWhere(staffA))).toEqual(sorted(oa1));
      expect(await orderIds(scope.orderWhere(staffB))).toEqual(sorted(ob1));
      expect(await orderIds(scope.orderWhere(admin))).toEqual(sorted(oa1, ob1));
    });

    it('never lets extra widen the scope', async () => {
      expect(await orderIds(scope.orderWhere(staffA, { id: ob1.id }))).toEqual([]);
    });
  });

  describe('findCustomerOrThrow / findOrderOrThrow', () => {
    it('returns records in scope, accepting an uppercase id', async () => {
      await expect(scope.findCustomerOrThrow(staffA, a1.id)).resolves.toMatchObject({ id: a1.id });
      await expect(scope.findCustomerOrThrow(staffA, a1.id.toUpperCase())).resolves.toMatchObject({
        id: a1.id,
      });
      await expect(scope.findOrderOrThrow(staffA, oa1.id)).resolves.toMatchObject({ id: oa1.id });
      await expect(scope.findCustomerOrThrow(admin, b1.id)).resolves.toMatchObject({ id: b1.id });
      await expect(scope.findOrderOrThrow(admin, ob1.id)).resolves.toMatchObject({ id: ob1.id });
    });

    it('answers the same 404 for out of scope, soft-deleted, unknown and non-UUID ids', async () => {
      const cases: [string, () => Promise<unknown>][] = [
        ['A → customer b1', () => scope.findCustomerOrThrow(staffA, b1.id)],
        ['A → deleted customer a2', () => scope.findCustomerOrThrow(staffA, a2.id)],
        ['A → unknown customer', () => scope.findCustomerOrThrow(staffA, randomUUID())],
        ['A → customer abc', () => scope.findCustomerOrThrow(staffA, 'abc')],
        ['A → order ob1', () => scope.findOrderOrThrow(staffA, ob1.id)],
        ['A → order oa2 of deleted a2', () => scope.findOrderOrThrow(staffA, oa2.id)],
        ['A → unknown order', () => scope.findOrderOrThrow(staffA, randomUUID())],
        ['A → order abc', () => scope.findOrderOrThrow(staffA, 'abc')],
        ['ADMIN → deleted customer a2', () => scope.findCustomerOrThrow(admin, a2.id)],
        ['ADMIN → order oa2 of deleted a2', () => scope.findOrderOrThrow(admin, oa2.id)],
      ];
      for (const [name, call] of cases) {
        expect([name, await rejectionOf(call())]).toEqual([name, NOT_FOUND]);
      }
    });
  });

  describe('assertCanManage', () => {
    const load = (id: string) => prisma.customer.findUnique({ where: { id } });

    it('answers the same 404 for a missing, soft-deleted or other staff customer', async () => {
      const cases: [string, ScopeUser, Customer | null][] = [
        ['A → b1', staffA, await load(b1.id)],
        ['A → deleted a2', staffA, await load(a2.id)],
        ['A → missing', staffA, null],
        ['ADMIN → deleted a2', admin, await load(a2.id)],
      ];
      for (const [name, user, customer] of cases) {
        let error: unknown = null;
        try {
          scope.assertCanManage(user, customer);
        } catch (err) {
          error = err;
        }
        expect([name, shapeOf(error)]).toEqual([name, NOT_FOUND]);
      }
    });

    it('passes for the own live customer of STAFF and any live customer for ADMIN', async () => {
      const own = await load(a1.id);
      scope.assertCanManage(staffA, own);
      expect(own.id).toBe(a1.id);
      const other = await load(b1.id);
      expect(() => scope.assertCanManage(admin, other)).not.toThrow();
    });
  });
});
