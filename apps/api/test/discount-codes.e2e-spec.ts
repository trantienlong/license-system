import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_PERCENT_MESSAGE,
  DISCOUNT_PLAN_UNKNOWN_MESSAGE,
  ERROR_MESSAGES,
  type AuditLogItem,
  type DiscountCodeItem,
  type DiscountValidateResult,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import {
  type AdminUser,
  AdminRole,
  type DiscountCode,
  DiscountType,
  type Plan,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { type CreateDiscountCodeInput, createDiscountCode, createPlan } from './support/sales-data';

const URL = '/api/admin/discount-codes';
const VALIDATE_URL = `${URL}/validate`;
const AUDIT_URL = `/api/admin/audit-logs?entityType=${AuditEntityType.DISCOUNT_CODE}&pageSize=100`;
/** 15/12/2026 12:00 giờ VN. Đồng hồ đứng yên trừ khi test tự đặt giờ. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
/** 01/12/2026 00:00:00 giờ VN và 31/12/2026 23:59:59 giờ VN (giờ VN = UTC+7). */
const DEC_1_START = new Date('2026-11-30T17:00:00.000Z');
const DEC_31_END = new Date('2026-12-31T16:59:59.000Z');
const DELETED_AT = new Date('2026-12-10T00:00:00.000Z');

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): { field: string; message: string }[] {
  return (body as { error: { details: { fields: { field: string; message: string }[] } } }).error
    .details.fields;
}

function fieldNames(body: unknown): string[] {
  return errorFields(body).map((item) => item.field);
}

describe('/api/admin/discount-codes (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: AdminUser;
  let staff: AdminUser;
  let tokens: AccessTokenService;
  let g1: Plan;
  let g2: Plan;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên',
    });
    staff = await createAdminUser(prisma, { username: 'an', fullName: 'Nhân viên An' });
  });

  // Mỗi test bắt đầu với bảng mã, gói và nhật ký trống, đồng hồ ở NOW (DB chỉ reset theo file).
  beforeEach(async () => {
    clock.advance(NOW.getTime() - clock.now().getTime());
    await prisma.order.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    g1 = await createPlan(prisma, { name: 'G1', sortOrder: 0 });
    g2 = await createPlan(prisma, { name: 'G2', sortOrder: 1 });
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();
  // Token ký mới mỗi request theo đồng hồ của app: test tua giờ không làm token hết hạn.
  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens.sign(admin.id)}`);
  const asStaff = (req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens.sign(staff.id)}`);
  const code = (input: CreateDiscountCodeInput = {}) => createDiscountCode(prisma, input);
  const create = (body: object) => asAdmin(request(server()).post(URL)).send(body);
  const patch = (id: string, body: object) =>
    asAdmin(request(server()).patch(`${URL}/${id}`)).send(body);
  const remove = (id: string) => asAdmin(request(server()).delete(`${URL}/${id}`));
  const validateAs = (as: typeof asAdmin, body: object) =>
    as(request(server()).post(VALIDATE_URL)).send(body);
  const list = async (): Promise<DiscountCodeItem[]> =>
    (await asAdmin(request(server()).get(URL)).expect(200)).body as DiscountCodeItem[];
  const setNow = (date: Date) => clock.advance(date.getTime() - clock.now().getTime());
  const rows = () => prisma.discountCode.findMany({ orderBy: { id: 'asc' } });

  /** Nhật ký mã giảm giá đọc qua API (TCCN 8), cũ trước. */
  async function codeAudit(): Promise<AuditLogItem[]> {
    const res = await asAdmin(request(server()).get(AUDIT_URL)).expect(200);
    return [...(res.body as Paginated<AuditLogItem>).items].reverse();
  }

  /** Kiểm tra mã như nhân viên tạo đơn (200, không ghi gì). */
  async function validate(body: object): Promise<DiscountValidateResult> {
    const res = await validateAs(asStaff, body).expect(200);
    return res.body as DiscountValidateResult;
  }

  const fullBody = () => ({
    code: ' giam50 ',
    type: 'PERCENT',
    value: 50,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    maxUses: 10,
    planIds: [g1.id.toUpperCase()],
  });

  describe('POST /discount-codes (TCCN 1)', () => {
    it('stores the code upper-cased with every field, usedCount 0, and audits DISCOUNT_CODE_CREATE', async () => {
      const res = await create({ ...fullBody(), usedCount: 7, deletedAt: null }).expect(201);

      const item = res.body as DiscountCodeItem;
      expect(item).toStrictEqual({
        id: expect.any(String) as string,
        code: 'GIAM50',
        type: 'PERCENT',
        value: 50,
        startsAt: DEC_1_START.toISOString(),
        endsAt: DEC_31_END.toISOString(),
        maxUses: 10,
        usedCount: 0,
        planIds: [g1.id],
        isActive: true,
        createdAt: expect.any(String) as string,
        updatedAt: expect.any(String) as string,
      });
      const row = await prisma.discountCode.findUniqueOrThrow({ where: { id: item.id } });
      expect(row).toMatchObject({
        code: 'GIAM50',
        startsAt: DEC_1_START,
        endsAt: DEC_31_END,
        usedCount: 0,
        deletedAt: null,
      });
      expect(await list()).toEqual([item]);

      const logs = await codeAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.DISCOUNT_CODE_CREATE,
        entityType: AuditEntityType.DISCOUNT_CODE,
        entityId: item.id,
        actorId: admin.id,
        before: null,
        after: item,
      });
    });

    it('fills open ends, every plan and on by default', async () => {
      const res = await create({ code: 'tet', type: 'FIXED', value: 30_000 }).expect(201);
      expect(res.body).toMatchObject({
        code: 'TET',
        type: 'FIXED',
        value: 30_000,
        startsAt: null,
        endsAt: null,
        maxUses: null,
        planIds: [],
        isActive: true,
      });
    });

    it.each([
      ['PERCENT', 1],
      ['PERCENT', 100],
      ['FIXED', 1],
    ])('accepts %s %s (TCCN 3)', async (type, value) => {
      await create({ code: `OK${type}${value}`, type, value }).expect(201);
    });

    it.each([
      ['PERCENT', 0],
      ['PERCENT', 101],
      ['FIXED', 0],
      ['PERCENT', 12.5],
      ['FIXED', 1000.5],
    ])(
      'rejects %s %s with 400 VALIDATION_ERROR on value, writing nothing (TCCN 3)',
      async (type, value) => {
        const res = await create({ code: 'SAI', type, value }).expect(400);
        expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
        expect(fieldNames(res.body)).toEqual(['value']);
        expect(await prisma.discountCode.count()).toBe(0);
        expect(await codeAudit()).toEqual([]);
      },
    );

    it.each([
      ['a missing code', { code: undefined }, ['code']],
      ['a code with spaces', { code: 'GIAM 50' }, ['code']],
      ['an unknown type', { type: 'AMOUNT' }, ['type']],
      ['a zero max uses', { maxUses: 0 }, ['maxUses']],
      ['a bad date', { startDate: '2026-02-30' }, ['startDate']],
      ['a malformed plan id', { planIds: ['abc'] }, ['planIds.0']],
    ])('rejects %s with 400 VALIDATION_ERROR', async (_label, override, fields) => {
      const res = await create({ ...fullBody(), ...override }).expect(400);
      expect(fieldNames(res.body)).toEqual(fields);
      expect(await prisma.discountCode.count()).toBe(0);
    });

    it('rejects an end date before the start date on endDate, writing nothing', async () => {
      const res = await create({ ...fullBody(), startDate: '2026-12-31', endDate: '2026-12-01' });
      expect(res.status).toBe(400);
      expect(errorFields(res.body)).toEqual([
        { field: 'endDate', message: DISCOUNT_DATE_ORDER_MESSAGE },
      ]);
      expect(await prisma.discountCode.count()).toBe(0);
      expect(await codeAudit()).toEqual([]);
    });

    it('rejects an unknown or deleted plan on planIds, writing nothing', async () => {
      const deleted = await createPlan(prisma, { deletedAt: DELETED_AT });
      for (const planIds of [[g1.id, randomUUID()], [deleted.id]]) {
        const res = await create({ ...fullBody(), planIds }).expect(400);
        expect(res.body).toEqual(
          apiError('VALIDATION_ERROR', {
            fields: [{ field: 'planIds', message: DISCOUNT_PLAN_UNKNOWN_MESSAGE }],
          }),
        );
      }
      expect(await prisma.discountCode.count()).toBe(0);
      expect(await codeAudit()).toEqual([]);
    });
  });

  describe('duplicate codes (TCCN 2)', () => {
    it('rejects a live code in any case, frees a soft-deleted one, and blocks renaming onto a live one', async () => {
      await code({ code: 'GIAM50' });
      await code({ code: 'CU', deletedAt: DELETED_AT });
      const other = await code({ code: 'KHAC' });

      const taken = await create({ code: 'giam50', type: 'PERCENT', value: 10 }).expect(409);
      expect(taken.body).toEqual(apiError('DISCOUNT_CODE_TAKEN'));

      const reused = await create({ code: 'cu', type: 'PERCENT', value: 10 }).expect(201);
      expect(reused.body).toMatchObject({ code: 'CU', usedCount: 0 });

      const renamed = await patch(other.id, { code: ' giam50 ' }).expect(409);
      expect(renamed.body).toEqual(apiError('DISCOUNT_CODE_TAKEN'));
      expect((await prisma.discountCode.findUniqueOrThrow({ where: { id: other.id } })).code).toBe(
        'KHAC',
      );

      expect((await codeAudit()).map((log) => log.action)).toEqual([
        AuditAction.DISCOUNT_CODE_CREATE,
      ]);
    });

    it('answers 409 to one of two concurrent creates of the same code', async () => {
      const [a, b] = await Promise.all([
        create({ code: 'DUAI', type: 'PERCENT', value: 10 }),
        create({ code: 'duai', type: 'PERCENT', value: 20 }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await prisma.discountCode.count({ where: { code: 'DUAI' } })).toBe(1);
      expect(await codeAudit()).toHaveLength(1);
    });
  });

  describe('STAFF', () => {
    it('answers 403 FORBIDDEN on GET, POST, PATCH and DELETE without changing data or auditing', async () => {
      const target = await code({ code: 'GIAM50', value: 50 });
      const before = await rows();

      for (const attempt of [
        asStaff(request(server()).get(URL)),
        asStaff(request(server()).post(URL)).send({ code: 'MOI', type: 'PERCENT', value: 10 }),
        asStaff(request(server()).patch(`${URL}/${target.id}`)).send({ value: 20 }),
        asStaff(request(server()).delete(`${URL}/${target.id}`)),
      ]) {
        const res = await attempt;
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 403,
          body: apiError('FORBIDDEN'),
        });
      }

      expect(await rows()).toEqual(before);
      expect(await codeAudit()).toEqual([]);
    });

    it('requires a signed-in user, also for validate', async () => {
      await request(server()).get(URL).expect(401);
      await request(server()).post(VALIDATE_URL).send({ code: 'A', listPrice: 1 }).expect(401);
    });
  });

  describe('POST /discount-codes/validate (TCCN 4)', () => {
    it('accepts a usable code and gives each of the six rejections, writing nothing', async () => {
      const g1Only = { planIds: [g1.id] };
      await code({ code: 'HOPLE', value: 15, maxUses: 10, usedCount: 9, ...g1Only });
      await code({ code: 'TAT', isActive: false, ...g1Only });
      await code({ code: 'CHUATOI', startsAt: new Date('2026-12-16T00:00:00Z'), ...g1Only });
      await code({ code: 'HETHAN', endsAt: new Date('2026-12-14T16:59:59Z'), ...g1Only });
      await code({ code: 'HETLUOT', maxUses: 5, usedCount: 5, ...g1Only });
      await code({ code: 'GOIKHAC', planIds: [g2.id] });
      await code({ code: 'DAXOA', deletedAt: DELETED_AT });
      const before = await rows();

      const ask = (c: string) => validate({ code: c, planId: g1.id, listPrice: 100_000 });
      expect(await ask(' hople ')).toEqual({ valid: true, discountAmount: 15_000 });
      const rejected = (reason: string) => ({ valid: false, discountAmount: 0, reason });
      expect(await ask('KHONGCO')).toEqual(rejected('NOT_FOUND'));
      expect(await ask('DAXOA')).toEqual(rejected('NOT_FOUND'));
      expect(await ask('Mã lạ!')).toEqual(rejected('NOT_FOUND'));
      expect(await ask('TAT')).toEqual(rejected('INACTIVE'));
      expect(await ask('CHUATOI')).toEqual(rejected('NOT_STARTED'));
      expect(await ask('HETHAN')).toEqual(rejected('EXPIRED'));
      expect(await ask('HETLUOT')).toEqual(rejected('EXHAUSTED'));
      expect(await ask('GOIKHAC')).toEqual(rejected('PLAN_NOT_APPLICABLE'));

      // ADMIN cũng kiểm tra được.
      expect(
        (
          await validateAs(asAdmin, { code: 'HOPLE', planId: g1.id, listPrice: 100_000 }).expect(
            200,
          )
        ).body,
      ).toEqual({
        valid: true,
        discountAmount: 15_000,
      });

      // usedCount (và mọi cột khác) không đổi, không có nhật ký.
      expect(await rows()).toEqual(before);
      expect(await codeAudit()).toEqual([]);
    });

    it('gives the first reason in the fixed order when several apply', async () => {
      await code({
        code: 'NHIEULYDO',
        isActive: false,
        endsAt: new Date('2026-01-01T00:00:00Z'),
        maxUses: 1,
        usedCount: 1,
        planIds: [g2.id],
      });
      expect(await validate({ code: 'NHIEULYDO', planId: g1.id, listPrice: 1 })).toMatchObject({
        reason: 'INACTIVE',
      });
    });

    it('counts both ends of the validity period, to the millisecond', async () => {
      await code({ code: 'THANG12', startsAt: DEC_1_START, endsAt: DEC_31_END, value: 10 });
      const ask = () => validate({ code: 'THANG12', listPrice: 100_000 });

      setNow(new Date(DEC_1_START.getTime() - 1));
      expect(await ask()).toMatchObject({ valid: false, reason: 'NOT_STARTED' });
      setNow(DEC_1_START);
      expect(await ask()).toEqual({ valid: true, discountAmount: 10_000 });
      setNow(DEC_31_END);
      expect(await ask()).toEqual({ valid: true, discountAmount: 10_000 });
      setNow(new Date(DEC_31_END.getTime() + 1));
      expect(await ask()).toEqual({ valid: false, discountAmount: 0, reason: 'EXPIRED' });
    });

    it('rejects a code with plans for an order without a plan, and accepts a code for every plan (TCCN 5)', async () => {
      await code({ code: 'M1', planIds: [g1.id] });
      await code({ code: 'M2', planIds: [], value: 20 });

      for (const planId of [undefined, null]) {
        expect(await validate({ code: 'M1', planId, listPrice: 100_000 })).toEqual({
          valid: false,
          discountAmount: 0,
          reason: 'PLAN_NOT_APPLICABLE',
        });
        expect(await validate({ code: 'M2', planId, listPrice: 100_000 })).toEqual({
          valid: true,
          discountAmount: 20_000,
        });
      }
      expect(await validate({ code: 'M2', planId: g2.id, listPrice: 100_000 })).toMatchObject({
        valid: true,
      });
    });

    it('rounds down to the dong and never gives more than the price (TCCN 6)', async () => {
      await code({ code: 'P15', type: DiscountType.PERCENT, value: 15 });
      await code({ code: 'F30K', type: DiscountType.FIXED, value: 30_000 });
      await code({ code: 'F150K', type: DiscountType.FIXED, value: 150_000 });

      const amount = async (c: string, listPrice: number) =>
        (await validate({ code: c, listPrice })) as { discountAmount: number };
      expect((await amount('P15', 99_999)).discountAmount).toBe(14_999);
      expect((await amount('F30K', 99_999)).discountAmount).toBe(30_000);
      expect((await amount('F150K', 99_999)).discountAmount).toBe(99_999);
      expect((await amount('F150K', 0)).discountAmount).toBe(0);
    });

    it.each([
      ['an empty code', { code: '  ', listPrice: 1 }, ['code']],
      ['a malformed plan', { code: 'A', planId: 'abc', listPrice: 1 }, ['planId']],
      ['a negative price', { code: 'A', listPrice: -1 }, ['listPrice']],
      ['a fractional price', { code: 'A', listPrice: 1.5 }, ['listPrice']],
      ['a missing price', { code: 'A' }, ['listPrice']],
    ])('rejects %s with 400 VALIDATION_ERROR', async (_label, body, fields) => {
      const res = await validateAs(asStaff, body).expect(400);
      expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
      expect(fieldNames(res.body)).toEqual(fields);
    });
  });

  describe('PATCH /discount-codes/:id', () => {
    let target: DiscountCode;

    beforeEach(async () => {
      target = await code({
        code: 'GIAM50',
        type: DiscountType.PERCENT,
        value: 50,
        startsAt: DEC_1_START,
        endsAt: DEC_31_END,
        maxUses: 10,
        usedCount: 3,
        planIds: [g1.id],
      });
    });

    it('audits DISCOUNT_CODE_UPDATE with only the changed fields, keeping usedCount', async () => {
      const res = await patch(target.id, { value: 20, code: 'giam50', usedCount: 0 }).expect(200);

      expect(res.body).toMatchObject({ id: target.id, code: 'GIAM50', value: 20, usedCount: 3 });
      const logs = await codeAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.DISCOUNT_CODE_UPDATE,
        entityId: target.id,
        before: { value: 50 },
        after: { value: 20 },
      });
      expect(Object.keys(logs[0]!.after as object)).toEqual(['value']);
      expect(await list()).toEqual([res.body]);
    });

    it('stores new dates as VN day bounds and audits them as ISO column values', async () => {
      const res = await patch(target.id, { startDate: null, endDate: '2027-01-31' }).expect(200);

      expect(res.body).toMatchObject({ startsAt: null, endsAt: '2027-01-31T16:59:59.000Z' });
      expect((await codeAudit())[0]).toMatchObject({
        action: AuditAction.DISCOUNT_CODE_UPDATE,
        before: { startsAt: DEC_1_START.toISOString(), endsAt: DEC_31_END.toISOString() },
        after: { startsAt: null, endsAt: '2027-01-31T16:59:59.000Z' },
      });
    });

    it('turns a code off with DISCOUNT_CODE_DEACTIVATE and on with DISCOUNT_CODE_ACTIVATE', async () => {
      await patch(target.id, { isActive: false }).expect(200);
      expect(await validate({ code: 'GIAM50', planId: g1.id, listPrice: 1 })).toMatchObject({
        reason: 'INACTIVE',
      });
      await patch(target.id, { isActive: true }).expect(200);

      const logs = await codeAudit();
      expect(logs.map((log) => [log.action, log.before, log.after])).toEqual([
        [AuditAction.DISCOUNT_CODE_DEACTIVATE, { isActive: true }, { isActive: false }],
        [AuditAction.DISCOUNT_CODE_ACTIVATE, { isActive: false }, { isActive: true }],
      ]);
    });

    it('answers 200 with the current code and writes nothing when nothing changes', async () => {
      for (const body of [
        {},
        { value: 50, code: ' giam50 ', isActive: true },
        { startDate: '2026-12-01', endDate: '2026-12-31', maxUses: 10, planIds: [g1.id] },
      ]) {
        const res = await patch(target.id, body).expect(200);
        expect(res.body).toMatchObject({
          id: target.id,
          value: 50,
          updatedAt: target.updatedAt.toISOString(),
        });
      }
      const row = await prisma.discountCode.findUniqueOrThrow({ where: { id: target.id } });
      expect(row).toEqual(target);
      expect(await codeAudit()).toEqual([]);
    });

    it('rejects a PERCENT value above 100 on value, checked against the stored type (TCCN 3)', async () => {
      const res = await patch(target.id, { value: 101 }).expect(400);
      expect(errorFields(res.body)).toEqual([
        { field: 'value', message: DISCOUNT_PERCENT_MESSAGE },
      ]);

      const fixed = await code({ type: DiscountType.FIXED, value: 30_000 });
      const toPercent = await patch(fixed.id, { type: 'PERCENT' }).expect(400);
      expect(fieldNames(toPercent.body)).toEqual(['value']);
      await patch(fixed.id, { type: 'PERCENT', value: 30 }).expect(200);

      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: target.id } })).value,
      ).toBe(50);
      expect((await codeAudit()).map((log) => log.entityId)).toEqual([fixed.id]);
    });

    it('rejects one date that reverses the stored range on endDate, writing nothing', async () => {
      for (const body of [{ startDate: '2027-01-01' }, { endDate: '2026-11-30' }]) {
        const res = await patch(target.id, body).expect(400);
        expect(errorFields(res.body)).toEqual([
          { field: 'endDate', message: DISCOUNT_DATE_ORDER_MESSAGE },
        ]);
      }
      expect(await prisma.discountCode.findUniqueOrThrow({ where: { id: target.id } })).toEqual(
        target,
      );
      expect(await codeAudit()).toEqual([]);
    });

    it('checks only newly added plans', async () => {
      await prisma.plan.update({ where: { id: g1.id }, data: { deletedAt: DELETED_AT } });
      const deleted = await createPlan(prisma, { deletedAt: DELETED_AT });

      // G1 đã bị xóa sau khi gắn vào mã: giữ lại được, chỉ G2 (mới thêm) được kiểm.
      await patch(target.id, { planIds: [g1.id, g2.id] }).expect(200);

      for (const planIds of [[g1.id, g2.id, deleted.id], [randomUUID()]]) {
        const res = await patch(target.id, { planIds }).expect(400);
        expect(errorFields(res.body)).toEqual([
          { field: 'planIds', message: DISCOUNT_PLAN_UNKNOWN_MESSAGE },
        ]);
      }
      const row = await prisma.discountCode.findUniqueOrThrow({ where: { id: target.id } });
      expect(row.planIds).toEqual([g1.id, g2.id]);
      expect(await codeAudit()).toHaveLength(1);
    });

    it('rejects an invalid body with 400 VALIDATION_ERROR', async () => {
      const res = await patch(target.id, { maxUses: 0, planIds: [g1.id, g1.id] }).expect(400);
      expect(fieldNames(res.body)).toEqual(['maxUses', 'planIds']);
      expect(await codeAudit()).toEqual([]);
    });

    it('answers 404 NOT_FOUND for a deleted, unknown or malformed id', async () => {
      const deleted = await code({ deletedAt: DELETED_AT });
      for (const id of [deleted.id, randomUUID(), 'abc']) {
        const res = await patch(id, { value: 20 }).expect(404);
        expect(res.body).toEqual(apiError('NOT_FOUND'));
      }
      expect(await codeAudit()).toEqual([]);
    });
  });

  describe('DELETE /discount-codes/:id', () => {
    it('soft-deletes the code, hides it from GET and validate, and audits DISCOUNT_CODE_DELETE', async () => {
      const target = await code({ code: 'GIAM50', usedCount: 2 });
      const kept = await code({ code: 'CONLAI' });

      await remove(target.id).expect(204);

      const row = await prisma.discountCode.findUniqueOrThrow({ where: { id: target.id } });
      expect(row).toMatchObject({ deletedAt: NOW, isActive: true, usedCount: 2 });
      expect((await list()).map((item) => item.id)).toEqual([kept.id]);
      expect(await validate({ code: 'GIAM50', listPrice: 100_000 })).toEqual({
        valid: false,
        discountAmount: 0,
        reason: 'NOT_FOUND',
      });

      const logs = await codeAudit();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.DISCOUNT_CODE_DELETE,
        entityId: target.id,
        before: { deletedAt: null },
        after: { deletedAt: NOW.toISOString() },
      });

      const again = await remove(target.id).expect(404);
      expect(again.body).toEqual(apiError('NOT_FOUND'));
      await patch(target.id, { isActive: false }).expect(404);
      expect(await codeAudit()).toHaveLength(1);
    });

    it('answers 404 NOT_FOUND for an unknown or malformed id', async () => {
      for (const id of [randomUUID(), 'abc']) {
        const res = await remove(id).expect(404);
        expect(res.body).toEqual(apiError('NOT_FOUND'));
      }
    });
  });

  describe('GET /discount-codes', () => {
    it('lists live codes newest first', async () => {
      const older = await code({ code: 'CU' });
      const newer = await code({ code: 'MOI' });
      await prisma.discountCode.update({
        where: { id: older.id },
        data: { createdAt: new Date('2026-12-01T00:00:00Z') },
      });
      await prisma.discountCode.update({
        where: { id: newer.id },
        data: { createdAt: new Date('2026-12-02T00:00:00Z') },
      });
      await code({ code: 'DAXOA', deletedAt: DELETED_AT });

      expect((await list()).map((item) => item.code)).toEqual(['MOI', 'CU']);
    });
  });

  it('records exactly one audit entry with before or after for each admin action (TCCN 8)', async () => {
    const created = (await create(fullBody()).expect(201)).body as DiscountCodeItem;
    await patch(created.id, { value: 20, maxUses: null }).expect(200);
    await patch(created.id, { isActive: false }).expect(200);
    await patch(created.id, { isActive: true }).expect(200);
    await patch(created.id, {}).expect(200);
    await remove(created.id).expect(204);

    const logs = await codeAudit();
    expect(logs.map((log) => [log.action, log.entityId])).toEqual([
      [AuditAction.DISCOUNT_CODE_CREATE, created.id],
      [AuditAction.DISCOUNT_CODE_UPDATE, created.id],
      [AuditAction.DISCOUNT_CODE_DEACTIVATE, created.id],
      [AuditAction.DISCOUNT_CODE_ACTIVATE, created.id],
      [AuditAction.DISCOUNT_CODE_DELETE, created.id],
    ]);
    for (const log of logs) {
      expect(log.entityType).toBe(AuditEntityType.DISCOUNT_CODE);
      expect(log.actorId).toBe(admin.id);
      expect(log.before !== null || log.after !== null).toBe(true);
    }
    expect(logs[1]).toMatchObject({
      before: { value: 50, maxUses: 10 },
      after: { value: 20, maxUses: null },
    });
    expect(
      (await prisma.discountCode.findUniqueOrThrow({ where: { id: created.id } })).usedCount,
    ).toBe(0);
  });
});
