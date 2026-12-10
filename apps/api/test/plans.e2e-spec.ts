import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  ERROR_MESSAGES,
  type AuditLogItem,
  type Paginated,
  type PlanItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { type AdminUser, AdminRole, type Plan } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreatePlanInput,
  createCustomer,
  createOrder,
  createPlan,
} from './support/sales-data';

const PLANS_URL = '/api/admin/plans';
const REORDER_URL = `${PLANS_URL}/reorder`;
const AUDIT_URL = `/api/admin/audit-logs?entityType=${AuditEntityType.PLAN}&pageSize=100`;
/** Đồng hồ đứng yên: `deletedAt` của xóa mềm là đúng thời điểm này. */
const NOW = new Date('2026-12-15T05:00:00Z');
const CONCURRENT_ROUNDS = 5;

const VALID_CREATE = {
  name: 'Gói 3 tháng',
  durationValue: 3,
  durationUnit: 'MONTH',
  price: 1_250_000,
};

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): string[] {
  const { fields } = (body as { error: { details: { fields: { field: string }[] } } }).error
    .details;
  return fields.map((item) => item.field);
}

describe('/api/admin/plans (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: AdminUser;
  let staff: AdminUser;
  let adminToken: string;
  let staffToken: string;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên',
    });
    staff = await createAdminUser(prisma, { username: 'an', fullName: 'Nhân viên An' });
    adminToken = tokens.sign(admin.id);
    staffToken = tokens.sign(staff.id);
  });

  // Mỗi test bắt đầu với bảng gói, đơn và nhật ký trống (DB chỉ reset theo file).
  beforeEach(async () => {
    await prisma.order.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();
  const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${adminToken}`);
  const asStaff = (req: request.Test) => req.set('Authorization', `Bearer ${staffToken}`);
  const plan = (input: CreatePlanInput = {}) => createPlan(prisma, input);

  const listAs = async (as: typeof asAdmin): Promise<PlanItem[]> => {
    const res = await as(request(server()).get(PLANS_URL)).expect(200);
    return res.body as PlanItem[];
  };
  const listIds = async (as: typeof asAdmin = asAdmin) => (await listAs(as)).map((p) => p.id);
  const patch = (id: string, body: object) =>
    asAdmin(request(server()).patch(`${PLANS_URL}/${id}`)).send(body);
  const reorder = (ids: string[]) => asAdmin(request(server()).post(REORDER_URL)).send({ ids });

  /** Nhật ký của gói đọc qua API (TCCN 7), cũ trước. */
  async function planAudit(): Promise<AuditLogItem[]> {
    const res = await asAdmin(request(server()).get(AUDIT_URL)).expect(200);
    return [...(res.body as Paginated<AuditLogItem>).items].reverse();
  }

  const defaultIds = async () =>
    (await prisma.plan.findMany({ where: { isDefaultRenewal: true }, select: { id: true } })).map(
      (row) => row.id,
    );

  describe('GET /plans', () => {
    it('gives ADMIN live plans by sortOrder and STAFF only those on sale; nobody sees deleted ones', async () => {
      const g2 = await plan({ name: 'G2', sortOrder: 1, isActive: false });
      const g1 = await plan({
        name: 'G1',
        sortOrder: 0,
        description: 'Một máy',
        price: 1_250_000,
        durationValue: 3,
      });
      await plan({ name: 'G3', sortOrder: -1, deletedAt: new Date('2026-12-10T00:00:00Z') });

      const adminList = await listAs(asAdmin);
      expect(adminList.map((p) => p.name)).toEqual(['G1', 'G2']);
      expect(adminList[0]).toStrictEqual({
        id: g1.id,
        name: 'G1',
        description: 'Một máy',
        durationValue: 3,
        durationUnit: 'MONTH',
        price: 1_250_000,
        maxDevices: 1,
        sortOrder: 0,
        isActive: true,
        isDefaultRenewal: false,
        createdAt: g1.createdAt.toISOString(),
        updatedAt: g1.updatedAt.toISOString(),
      });
      expect(adminList[1]!.id).toBe(g2.id);

      expect(await listIds(asStaff)).toEqual([g1.id]);
    });

    it('breaks sortOrder ties by creation time', async () => {
      const later = await plan({ sortOrder: 0 });
      const earlier = await plan({ sortOrder: 0 });
      await prisma.plan.update({
        where: { id: later.id },
        data: { createdAt: new Date('2026-12-02T00:00:00Z') },
      });
      await prisma.plan.update({
        where: { id: earlier.id },
        data: { createdAt: new Date('2026-12-01T00:00:00Z') },
      });
      expect(await listIds()).toEqual([earlier.id, later.id]);
    });

    it('requires a signed-in user', async () => {
      await request(server()).get(PLANS_URL).expect(401);
    });
  });

  describe('STAFF writes', () => {
    it('answers 403 FORBIDDEN on every write route without changing data or auditing', async () => {
      const g1 = await plan({ name: 'G1', sortOrder: 0, isDefaultRenewal: true });
      const g2 = await plan({ name: 'G2', sortOrder: 1 });
      const before = await prisma.plan.findMany({ orderBy: { sortOrder: 'asc' } });

      const attempts = [
        asStaff(request(server()).post(PLANS_URL)).send(VALID_CREATE),
        asStaff(request(server()).patch(`${PLANS_URL}/${g1.id}`)).send({ name: 'Đổi tên' }),
        asStaff(request(server()).patch(`${PLANS_URL}/${g2.id}`)).send({ isDefaultRenewal: true }),
        asStaff(request(server()).delete(`${PLANS_URL}/${g2.id}`)),
        asStaff(request(server()).post(REORDER_URL)).send({ ids: [g2.id, g1.id] }),
      ];
      for (const attempt of attempts) {
        const res = await attempt;
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 403,
          body: apiError('FORBIDDEN'),
        });
      }

      expect(await prisma.plan.findMany({ orderBy: { sortOrder: 'asc' } })).toEqual(before);
      expect(await planAudit()).toEqual([]);
    });
  });

  describe('POST /plans', () => {
    it('creates the first plan at sortOrder 0 with defaults and audits PLAN_CREATE', async () => {
      const res = await asAdmin(request(server()).post(PLANS_URL))
        .send({ ...VALID_CREATE, name: '  Gói 3 tháng ', sortOrder: 9, deletedAt: null })
        .expect(201);

      const item = res.body as PlanItem;
      expect(item).toStrictEqual({
        id: expect.any(String) as string,
        name: 'Gói 3 tháng',
        description: null,
        durationValue: 3,
        durationUnit: 'MONTH',
        price: 1_250_000,
        maxDevices: 1,
        sortOrder: 0,
        isActive: true,
        isDefaultRenewal: false,
        createdAt: expect.any(String) as string,
        updatedAt: expect.any(String) as string,
      });
      const row = await prisma.plan.findUniqueOrThrow({ where: { id: item.id } });
      expect(row.deletedAt).toBeNull();

      const logs = await planAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.PLAN_CREATE,
        entityType: AuditEntityType.PLAN,
        entityId: item.id,
        actorId: admin.id,
        before: null,
        after: item,
      });
    });

    it('appends after the last live plan, ignoring deleted plans', async () => {
      await plan({ sortOrder: 4 });
      await plan({ sortOrder: 9, deletedAt: new Date('2026-12-10T00:00:00Z') });

      const res = await asAdmin(request(server()).post(PLANS_URL))
        .send({ ...VALID_CREATE, description: ' Hai máy ', maxDevices: 2, isActive: false })
        .expect(201);

      expect(res.body).toMatchObject({
        sortOrder: 5,
        description: 'Hai máy',
        maxDevices: 2,
        isActive: false,
      });
    });

    it('takes the default flag from the old default plan when created as the default', async () => {
      const old = await plan({ isDefaultRenewal: true });

      const res = await asAdmin(request(server()).post(PLANS_URL))
        .send({ ...VALID_CREATE, isDefaultRenewal: true })
        .expect(201);

      const item = res.body as PlanItem;
      expect(item.isDefaultRenewal).toBe(true);
      expect(await defaultIds()).toEqual([item.id]);
      const [log] = await planAudit();
      expect(log).toMatchObject({
        action: AuditAction.PLAN_CREATE,
        before: { defaultRenewalPlanId: old.id },
        after: { ...item, defaultRenewalPlanId: item.id },
      });
    });

    it.each([
      ['a missing name', { name: undefined }, ['name']],
      ['a blank name', { name: '   ' }, ['name']],
      ['a negative price', { price: -1 }, ['price']],
      ['a fractional price', { price: 1000.5 }, ['price']],
      ['an unknown unit', { durationUnit: 'WEEK' }, ['durationUnit']],
      ['zero devices', { maxDevices: 0 }, ['maxDevices']],
      ['a zero duration', { durationValue: 0 }, ['durationValue']],
    ])(
      'rejects %s with 400 VALIDATION_ERROR and writes nothing',
      async (_label, patchBody, fields) => {
        const res = await asAdmin(request(server()).post(PLANS_URL))
          .send({ ...VALID_CREATE, ...patchBody })
          .expect(400);

        expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
        expect(errorFields(res.body)).toEqual(fields);
        expect(await prisma.plan.count()).toBe(0);
        expect(await planAudit()).toEqual([]);
      },
    );
  });

  describe('PATCH /plans/:id', () => {
    it('moves the default flag from G1 to G2 and audits PLAN_SET_DEFAULT_RENEWAL', async () => {
      const g1 = await plan({ name: 'G1', isDefaultRenewal: true });
      const g2 = await plan({ name: 'G2' });

      const res = await patch(g2.id, { isDefaultRenewal: true }).expect(200);

      expect(res.body).toMatchObject({ id: g2.id, isDefaultRenewal: true });
      expect(await defaultIds()).toEqual([g2.id]);
      const list = await listAs(asAdmin);
      expect(list.find((p) => p.id === g1.id)?.isDefaultRenewal).toBe(false);

      const logs = await planAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.PLAN_SET_DEFAULT_RENEWAL,
        entityId: g2.id,
        before: { isDefaultRenewal: false, defaultRenewalPlanId: g1.id },
        after: { isDefaultRenewal: true, defaultRenewalPlanId: g2.id },
      });
    });

    it('keeps exactly one default plan when two set-default requests race', async () => {
      const g1 = await plan({ name: 'G1' });
      const g2 = await plan({ name: 'G2' });
      const g3 = await plan({ name: 'G3' });

      for (let round = 0; round < CONCURRENT_ROUNDS; round += 1) {
        // Mỗi vòng bắt đầu với G1 là gói mặc định.
        await prisma.plan.updateMany({ data: { isDefaultRenewal: false } });
        await prisma.plan.update({ where: { id: g1.id }, data: { isDefaultRenewal: true } });

        const [r2, r3] = await Promise.all([
          patch(g2.id, { isDefaultRenewal: true }),
          patch(g3.id, { isDefaultRenewal: true }),
        ]);

        expect([r2.status, r3.status]).toEqual([200, 200]);
        const defaults = await defaultIds();
        expect(defaults).toHaveLength(1);
        expect([g2.id, g3.id]).toContain(defaults[0]);
      }

      // Hai request của mỗi vòng xếp hàng: cả hai đều đổi gói mặc định nên đều ghi nhật ký.
      const logs = await planAudit();
      expect(logs).toHaveLength(CONCURRENT_ROUNDS * 2);
      expect(new Set(logs.map((log) => log.action))).toEqual(
        new Set([AuditAction.PLAN_SET_DEFAULT_RENEWAL]),
      );
    });

    it('turns a plan off with PLAN_DEACTIVATE and hides it from STAFF', async () => {
      const g1 = await plan({ name: 'G1' });

      const res = await patch(g1.id, { isActive: false }).expect(200);

      expect(res.body).toMatchObject({ id: g1.id, isActive: false });
      expect(await listIds(asStaff)).toEqual([]);
      expect(await listIds(asAdmin)).toEqual([g1.id]);
      const logs = await planAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.PLAN_DEACTIVATE,
        entityId: g1.id,
        before: { isActive: true },
        after: { isActive: false },
      });

      await patch(g1.id, { isActive: true }).expect(200);
      expect((await planAudit())[1]).toMatchObject({
        action: AuditAction.PLAN_ACTIVATE,
        before: { isActive: false },
        after: { isActive: true },
      });
    });

    it('keeps the default flag of a plan taken off sale (option a)', async () => {
      const g1 = await plan({ isDefaultRenewal: true });
      await patch(g1.id, { isActive: false }).expect(200);
      expect(await defaultIds()).toEqual([g1.id]);
    });

    it('audits PLAN_UPDATE with only the changed fields', async () => {
      const g1 = await plan({ name: 'G1', price: 100_000, maxDevices: 1 });

      const res = await patch(g1.id, {
        name: ' Gói năm ',
        description: 'Ưu đãi',
        price: 100_000,
        durationValue: 1,
        durationUnit: 'YEAR',
      }).expect(200);

      expect(res.body).toMatchObject({
        name: 'Gói năm',
        description: 'Ưu đãi',
        durationUnit: 'YEAR',
        price: 100_000,
      });
      const logs = await planAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.PLAN_UPDATE,
        entityId: g1.id,
        before: { name: 'G1', description: null, durationUnit: 'MONTH' },
        after: { name: 'Gói năm', description: 'Ưu đãi', durationUnit: 'YEAR' },
      });
      expect(Object.keys(logs[0]!.after as object).sort()).toEqual(
        ['description', 'durationUnit', 'name'].sort(),
      );
    });

    it('answers 200 with the current plan and writes nothing when nothing changes', async () => {
      const g1 = await plan({ name: 'G1', price: 100_000, isDefaultRenewal: true });

      for (const body of [
        {},
        { name: 'G1', price: 100_000, isActive: true, isDefaultRenewal: true },
      ]) {
        const res = await patch(g1.id, body).expect(200);
        expect(res.body).toMatchObject({
          id: g1.id,
          name: 'G1',
          isDefaultRenewal: true,
          updatedAt: g1.updatedAt.toISOString(),
        });
      }

      const row = await prisma.plan.findUniqueOrThrow({ where: { id: g1.id } });
      expect(row.updatedAt).toEqual(g1.updatedAt);
      expect(await planAudit()).toEqual([]);
    });

    it('rejects an invalid body with 400 VALIDATION_ERROR', async () => {
      const g1 = await plan();
      const res = await patch(g1.id, { price: -5, maxDevices: 0 }).expect(400);
      expect(errorFields(res.body)).toEqual(['price', 'maxDevices']);
      expect(await planAudit()).toEqual([]);
    });

    it('answers 404 NOT_FOUND for a deleted, unknown or malformed id', async () => {
      const deleted = await plan({ deletedAt: new Date('2026-12-10T00:00:00Z') });
      for (const id of [deleted.id, randomUUID(), 'abc']) {
        const res = await patch(id, { name: 'X' }).expect(404);
        expect(res.body).toEqual(apiError('NOT_FOUND'));
      }
      expect(await planAudit()).toEqual([]);
    });
  });

  describe('DELETE /plans/:id', () => {
    it('soft-deletes a plan that has orders, which keep their plan, name, duration and price', async () => {
      const g1 = await plan({ name: 'Gói 3 tháng', durationValue: 3, price: 1_250_000 });
      const customer = await createCustomer(prisma, { ownerId: staff.id });
      const order = await createOrder(prisma, {
        customerId: customer.id,
        createdById: staff.id,
        planId: g1.id,
        amountDue: 1_250_000,
      });
      const orderBefore = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { plan: true },
      });

      await patch(g1.id, { isActive: false }).expect(200);
      await asAdmin(request(server()).delete(`${PLANS_URL}/${g1.id}`)).expect(204);

      const row = await prisma.plan.findUniqueOrThrow({ where: { id: g1.id } });
      expect(row).toMatchObject({ deletedAt: NOW, isActive: false, isDefaultRenewal: false });
      expect(await listIds(asAdmin)).toEqual([]);

      const orderAfter = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { plan: true },
      });
      expect(orderAfter).toMatchObject({
        planId: g1.id,
        durationValue: orderBefore.durationValue,
        durationUnit: orderBefore.durationUnit,
        listPrice: orderBefore.listPrice,
        updatedAt: orderBefore.updatedAt,
      });
      expect(orderAfter.plan).toMatchObject({
        id: g1.id,
        name: 'Gói 3 tháng',
        durationValue: 3,
        price: 1_250_000,
        deletedAt: NOW,
      });

      const logs = await planAudit();
      expect(logs.map((log) => log.action)).toEqual([
        AuditAction.PLAN_DEACTIVATE,
        AuditAction.PLAN_DELETE,
      ]);
      expect(logs[1]).toMatchObject({
        entityId: g1.id,
        before: { deletedAt: null },
        after: { deletedAt: NOW.toISOString() },
      });

      const again = await asAdmin(request(server()).delete(`${PLANS_URL}/${g1.id}`)).expect(404);
      expect(again.body).toEqual(apiError('NOT_FOUND'));
      await patch(g1.id, { isActive: true }).expect(404);
      expect(await planAudit()).toHaveLength(2);
    });

    it('keeps isActive and the default flag of a deleted plan (option a)', async () => {
      const g1 = await plan({ isDefaultRenewal: true });
      await asAdmin(request(server()).delete(`${PLANS_URL}/${g1.id}`)).expect(204);
      const row = await prisma.plan.findUniqueOrThrow({ where: { id: g1.id } });
      expect(row).toMatchObject({ isActive: true, isDefaultRenewal: true, deletedAt: NOW });
    });

    it('answers 404 NOT_FOUND for an unknown or malformed id', async () => {
      for (const id of [randomUUID(), 'abc']) {
        const res = await asAdmin(request(server()).delete(`${PLANS_URL}/${id}`)).expect(404);
        expect(res.body).toEqual(apiError('NOT_FOUND'));
      }
    });
  });

  describe('POST /plans/reorder', () => {
    let g1: Plan;
    let g2: Plan;
    let g3: Plan;

    beforeEach(async () => {
      g1 = await plan({ name: 'G1', sortOrder: 0 });
      g2 = await plan({ name: 'G2', sortOrder: 1 });
      g3 = await plan({ name: 'G3', sortOrder: 2 });
    });

    it('saves the new order, returns it and audits PLAN_REORDER', async () => {
      const res = await reorder([g3.id, g1.id, g2.id.toUpperCase()]).expect(200);

      expect((res.body as PlanItem[]).map((p) => [p.id, p.sortOrder])).toEqual([
        [g3.id, 0],
        [g1.id, 1],
        [g2.id, 2],
      ]);
      expect(await listIds(asAdmin)).toEqual([g3.id, g1.id, g2.id]);
      expect(await listIds(asStaff)).toEqual([g3.id, g1.id, g2.id]);

      const logs = await planAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.PLAN_REORDER,
        entityType: AuditEntityType.PLAN,
        entityId: '*',
        before: { planIds: [g1.id, g2.id, g3.id] },
        after: { planIds: [g3.id, g1.id, g2.id] },
      });
    });

    it('writes nothing when the order is unchanged', async () => {
      await reorder([g1.id, g2.id, g3.id]).expect(200);
      expect(await planAudit()).toEqual([]);
    });

    it('answers 409 CONFLICT when ids do not match the live plans, writing nothing', async () => {
      const deleted = await plan({ sortOrder: 3, deletedAt: new Date('2026-12-10T00:00:00Z') });
      const before = await prisma.plan.findMany({ orderBy: { id: 'asc' } });

      for (const ids of [
        [g3.id, g1.id],
        [g3.id, g1.id, g2.id, randomUUID()],
        [g3.id, g1.id, g2.id, deleted.id],
        [g3.id, g1.id, deleted.id],
      ]) {
        const res = await reorder(ids).expect(409);
        expect(res.body).toEqual(apiError('CONFLICT'));
      }

      expect(await prisma.plan.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
      expect(await planAudit()).toEqual([]);
    });

    it('rejects duplicate ids with 400 VALIDATION_ERROR on ids', async () => {
      const res = await reorder([g3.id, g1.id, g3.id]).expect(400);
      expect(errorFields(res.body)).toEqual(['ids']);
      expect(await planAudit()).toEqual([]);
    });
  });

  it('records exactly one audit entry with before or after for each admin action (TCCN 7)', async () => {
    const other = await plan({ name: 'Gói tháng', sortOrder: 0, isDefaultRenewal: true });

    const created = (
      await asAdmin(request(server()).post(PLANS_URL)).send(VALID_CREATE).expect(201)
    ).body as PlanItem;
    await patch(created.id, { name: 'Gói quý', price: 1_200_000 }).expect(200);
    await patch(created.id, { isActive: false }).expect(200);
    await patch(created.id, { isDefaultRenewal: true }).expect(200);
    await reorder([created.id, other.id]).expect(200);
    await asAdmin(request(server()).delete(`${PLANS_URL}/${other.id}`)).expect(204);

    const logs = await planAudit();
    expect(logs.map((log) => [log.action, log.entityId])).toEqual([
      [AuditAction.PLAN_CREATE, created.id],
      [AuditAction.PLAN_UPDATE, created.id],
      [AuditAction.PLAN_DEACTIVATE, created.id],
      [AuditAction.PLAN_SET_DEFAULT_RENEWAL, created.id],
      [AuditAction.PLAN_REORDER, '*'],
      [AuditAction.PLAN_DELETE, other.id],
    ]);
    for (const log of logs) {
      expect(log.entityType).toBe(AuditEntityType.PLAN);
      expect(log.actorId).toBe(admin.id);
      expect(log.before !== null || log.after !== null).toBe(true);
    }
    expect(logs[3]).toMatchObject({
      before: { defaultRenewalPlanId: other.id },
      after: { defaultRenewalPlanId: created.id },
    });
  });
});
