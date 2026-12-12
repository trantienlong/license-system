import {
  AuditAction,
  AuditEntityType,
  CUSTOMER_TRANSFER_TARGET_MESSAGE,
  type CustomerCreateResult,
  type CustomerDetail,
  ERROR_MESSAGES,
  type OrderItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { computeNewExpiry } from '../src/common/time/vnTime';
import {
  type AdminUser,
  type Customer,
  DiscountType,
  DurationUnit,
  OrderStatus,
  type Plan,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateCustomerInput,
  createCustomer,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Công cụ Admin (Story 2.11): `POST /customers/:id/set-expiry`, `POST /customers/transfer-owner`,
 * `POST /orders/:id/void`. Đồng hồ giả đứng yên ở NOW (08/01/2027 12:00 giờ VN) trừ khi test tua.
 * Đơn của các luồng void được tạo và xác nhận qua API (`POST /orders`, `/confirm`), để `prevState`,
 * `newExpiresAt`, `usedCount` là đúng giá trị Story 2.9 ghi.
 */

const CUSTOMERS_URL = '/api/admin/customers';
const ORDERS_URL = '/api/admin/orders';
const TRANSFER_URL = `${CUSTOMERS_URL}/transfer-owner`;
const detailUrl = (id: string) => `${CUSTOMERS_URL}/${id}`;
const setExpiryUrl = (id: string) => `${CUSTOMERS_URL}/${id}/set-expiry`;
const confirmUrl = (id: string) => `${ORDERS_URL}/${id}/confirm`;
const cancelUrl = (id: string) => `${ORDERS_URL}/${id}/cancel`;
const voidUrl = (id: string) => `${ORDERS_URL}/${id}/void`;

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 10/02/2027 23:59:59 giờ VN: 10/01 + 1 tháng. */
const FEB_10_END = new Date('2027-02-10T16:59:59.000Z');
/** 10/03/2027 23:59:59 giờ VN: 10/01 + 2 tháng. */
const MAR_10_END = new Date('2027-03-10T16:59:59.000Z');
/** 15/03/2027 23:59:59 giờ VN. */
const MAR_15_END = '2027-03-15T16:59:59.000Z';
/** Khách đã kích hoạt từ trước. */
const ACTIVATED_AT = new Date('2026-12-10T03:00:00.000Z');
const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;
const MINUTE_MS = 60_000;
/** UUID hợp lệ không thuộc bản ghi nào. */
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/** Năm cột của khách mà `prevState` chụp và void khôi phục. */
interface Snapshot {
  expiresAt: string | null;
  isTrial: boolean;
  currentPlanId: string | null;
  maxDevices: number;
  firstActivatedAt: string | null;
}

function snapshotOf(customer: Customer): Snapshot {
  return {
    expiresAt: customer.expiresAt?.toISOString() ?? null,
    isTrial: customer.isTrial,
    currentPlanId: customer.currentPlanId,
    maxDevices: customer.maxDevices,
    firstActivatedAt: customer.firstActivatedAt?.toISOString() ?? null,
  };
}

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Lỗi `VALIDATION_ERROR` với các trường `[field, message]` theo thứ tự. */
function validationError(...fields: [string, string][]) {
  return apiError('VALIDATION_ERROR', {
    fields: fields.map(([field, message]) => ({ field, message })),
  });
}

/** Status và body của một phản hồi, để lỗi sai status in ra cả body. */
function reply(res: request.Response): { status: number; body: unknown } {
  return { status: res.status, body: res.body as unknown };
}

describe('Admin tools (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  /** Gói 1 tháng 500.000 ₫, 1 máy, đang bán. */
  let plan: Plan;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    setNow(NOW);
    await prisma.notification.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.counter.deleteMany();
    // Nhân viên riêng của từng test (A bị xóa, C bị tắt, …), sau khi đã xóa khách của họ.
    await prisma.adminUser.deleteMany({ where: { username: { startsWith: 'tools.' } } });
    plan = await createPlan(prisma, {
      name: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 500_000,
      maxDevices: 1,
    });
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  /** Tua đồng hồ giả tới `date` (FakeClock chỉ có `advance`). */
  function setNow(date: Date): void {
    clock.advance(date.getTime() - clock.now().getTime());
  }

  const customerOfA = (input: Partial<CreateCustomerInput> = {}) =>
    createCustomer(prisma, { ownerId: actors.staffA.id, ...input });
  /** Khách của A còn hạn tới 10/01/2027, đã kích hoạt từ trước, chưa có gói, 1 máy. */
  const renewingCustomer = (input: Partial<CreateCustomerInput> = {}) =>
    customerOfA({ expiresAt: JAN_10_END, firstActivatedAt: ACTIVATED_AT, maxDevices: 1, ...input });
  const customerRow = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
  const orderRow = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
  const usedCount = async (id: string) =>
    (await prisma.discountCode.findUniqueOrThrow({ where: { id } })).usedCount;
  const auditRows = () => prisma.auditLog.findMany({ orderBy: { id: 'asc' } });

  /** Tạo đơn chờ qua API (người gọi là người tạo đơn). */
  async function pendingOrder(
    client: ScopeClient,
    customer: Pick<Customer, 'id'>,
    terms: object = { planId: plan.id },
  ): Promise<OrderItem> {
    const res = await client.post(ORDERS_URL).send({ customerId: customer.id, ...terms });
    expect(reply(res)).toEqual({ status: 201, body: expect.anything() });
    return res.body as OrderItem;
  }

  async function confirmOk(client: ScopeClient, id: string): Promise<OrderItem> {
    const res = await client.post(confirmUrl(id)).send(PAYMENT);
    expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
    return res.body as OrderItem;
  }

  async function setExpiryOk(id: string, expiryDate: string): Promise<CustomerDetail> {
    const res = await asAdmin().post(setExpiryUrl(id)).send({ expiryDate, reason: 'Bù lỗi' });
    expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
    return res.body as CustomerDetail;
  }

  async function detailOf(client: ScopeClient, id: string): Promise<CustomerDetail> {
    const res = await client.get(detailUrl(id));
    expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
    return res.body as CustomerDetail;
  }

  /** Tạo nhân viên riêng của test (username `tools.<name>`), mặc định STAFF đang hoạt động. */
  function toolsStaff(
    name: string,
    input: Partial<Parameters<typeof createAdminUser>[1]> = {},
  ): Promise<AdminUser> {
    return createAdminUser(prisma, {
      username: `tools.${name}`,
      fullName: `Nhân viên ${name.toUpperCase()}`,
      ...input,
    });
  }

  it('requires a signed-in user on the three routes', async () => {
    const customer = await renewingCustomer();
    const server = app.getHttpServer();
    await request(server)
      .post(setExpiryUrl(customer.id))
      .send({ expiryDate: '2027-03-15', reason: 'x' })
      .expect(401);
    await request(server)
      .post(TRANSFER_URL)
      .send({ customerIds: [customer.id], toStaffId: actors.staffB.id })
      .expect(401);
    await request(server).post(voidUrl(UNKNOWN_ID)).send({ reason: 'x' }).expect(401);
    expect(await auditRows()).toEqual([]);
  });

  describe('POST /customers/:id/set-expiry', () => {
    it('sets 23:59:59 VN of the chosen date and audits before / after with the reason (TCCN 1)', async () => {
      const customer = await renewingCustomer({ currentPlanId: plan.id, maxDevices: 2 });
      const before = await customerRow(customer.id);

      const res = await asAdmin()
        .post(setExpiryUrl(customer.id.toUpperCase()))
        .send({ expiryDate: '2027-03-15', reason: '  Bù lỗi  ' });

      expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
      const detail = res.body as CustomerDetail;
      expect(detail).toStrictEqual(await detailOf(asAdmin(), customer.id));
      expect(detail).toMatchObject({
        id: customer.id,
        expiresAt: MAR_15_END,
        // 08/01 → 15/03/2027 theo lịch VN.
        daysLeft: 66,
        status: 'ACTIVE',
        isTrial: false,
        firstActivatedAt: ACTIVATED_AT.toISOString(),
        plan: { id: plan.id, name: plan.name },
        maxDevices: 2,
      });
      // Chỉ hạn đổi.
      const after = await customerRow(customer.id);
      expect({ ...after, updatedAt: before.updatedAt }).toEqual({
        ...before,
        expiresAt: new Date(MAR_15_END),
      });

      const logs = await auditRows();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.CUSTOMER_SET_EXPIRY,
        entityType: AuditEntityType.CUSTOMER,
        entityId: customer.id,
        customerId: customer.id,
        actorId: actors.admin.id,
        before: { expiresAt: JAN_10_END.toISOString() },
        after: { expiresAt: MAR_15_END, reason: 'Bù lỗi' },
      });
    });

    it('still writes when the date is the current expiry day', async () => {
      const customer = await renewingCustomer();

      const detail = await setExpiryOk(customer.id, '2027-01-10');

      expect(detail.expiresAt).toBe(JAN_10_END.toISOString());
      const logs = await auditRows();
      expect(logs.map((log) => [log.action, log.before, log.after])).toEqual([
        [
          AuditAction.CUSTOMER_SET_EXPIRY,
          { expiresAt: JAN_10_END.toISOString() },
          { expiresAt: JAN_10_END.toISOString(), reason: 'Bù lỗi' },
        ],
      ]);
    });

    it('answers 400 on the field for a missing or wrong body, changing nothing', async () => {
      const customer = await renewingCustomer();
      const before = await customerRow(customer.id);
      const reasonMissing: [string, string] = ['reason', 'Nhập lý do.'];
      const badDate: [string, string] = ['expiryDate', 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.'];
      const cases: [object | undefined, [string, string][]][] = [
        [undefined, [['expiryDate', 'Chọn ngày hết hạn.'], reasonMissing]],
        [{ expiryDate: '2027-03-15' }, [reasonMissing]],
        [{ expiryDate: '2027-03-15', reason: '   ' }, [reasonMissing]],
        [
          { expiryDate: '2027-03-15', reason: 'a'.repeat(501) },
          [['reason', 'Lý do tối đa 500 ký tự.']],
        ],
        [{ reason: 'Bù lỗi' }, [['expiryDate', 'Chọn ngày hết hạn.']]],
        [{ expiryDate: '2027-02-30', reason: 'Bù lỗi' }, [badDate]],
        [{ expiryDate: '15/03/2027', reason: 'Bù lỗi' }, [badDate]],
        [{ expiryDate: '2027-03-15T10:00', reason: 'Bù lỗi' }, [badDate]],
      ];

      for (const [body, fields] of cases) {
        const req = asAdmin().post(setExpiryUrl(customer.id));
        const res = await (body === undefined ? req : req.send(body));
        expect(reply(res)).toEqual({ status: 400, body: validationError(...fields) });
      }
      expect(await customerRow(customer.id)).toEqual(before);
      expect(await auditRows()).toEqual([]);
    });

    it('answers 404 for a malformed, unknown or deleted customer, writing nothing', async () => {
      const gone = await renewingCustomer({ deletedAt: NOW });
      for (const id of ['khong-phai-uuid', UNKNOWN_ID, gone.id]) {
        const res = await asAdmin()
          .post(setExpiryUrl(id))
          .send({ expiryDate: '2027-03-15', reason: 'Bù lỗi' });
        expect(reply(res)).toEqual({ status: 404, body: apiError('NOT_FOUND') });
      }
      expect((await customerRow(gone.id)).expiresAt).toEqual(JAN_10_END);
      expect(await auditRows()).toEqual([]);
    });

    it('expires at once for a past date, dates a pending customer without activating it, keeps a trial a trial (TCCN 2)', async () => {
      const active = await renewingCustomer();
      const pending = await customerOfA();
      const trial = await customerOfA({
        isTrial: true,
        expiresAt: new Date('2027-01-11T16:59:59.000Z'),
      });

      // Hôm nay 08/01: 07/01 đã qua.
      expect(await setExpiryOk(active.id, '2027-01-07')).toMatchObject({
        expiresAt: '2027-01-07T16:59:59.000Z',
        daysLeft: -1,
        status: 'EXPIRED',
      });
      expect((await detailOf(asA(), active.id)).status).toBe('EXPIRED');

      expect(await setExpiryOk(pending.id, '2027-02-01')).toMatchObject({
        expiresAt: '2027-02-01T16:59:59.000Z',
        firstActivatedAt: null,
        isTrial: false,
        status: 'ACTIVE',
      });
      expect(await customerRow(pending.id)).toMatchObject({
        firstActivatedAt: null,
        currentPlanId: null,
      });
      // Chưa từng kích hoạt: đơn kế tiếp vẫn là đơn mới.
      expect((await pendingOrder(asA(), pending)).type).toBe('NEW');

      expect(await setExpiryOk(trial.id, '2027-02-01')).toMatchObject({
        expiresAt: '2027-02-01T16:59:59.000Z',
        isTrial: true,
        status: 'TRIAL',
      });
      expect(
        await prisma.auditLog.count({ where: { action: AuditAction.CUSTOMER_SET_EXPIRY } }),
      ).toBe(3);
    });
  });

  describe('POST /orders/:id/void', () => {
    /**
     * Khách của A còn hạn tới 10/01 với hai đơn tạo và xác nhận qua API: Đ1 tự nhập 1 tháng (tới
     * 10/02, không gói), rồi Đ2 gói 3 máy kèm mã giảm 50.000 ₫ (tới 10/03, `usedCount` 1).
     */
    async function twoCompletedOrders() {
      const [code, bigPlan] = await Promise.all([
        createDiscountCode(prisma, { code: 'GIAM50', type: DiscountType.FIXED, value: 50_000 }),
        createPlan(prisma, { name: 'Gói 3 máy', price: 500_000, maxDevices: 3 }),
      ]);
      const customer = await renewingCustomer();
      const d1 = await confirmOk(
        asA(),
        (
          await pendingOrder(asA(), customer, {
            durationValue: 1,
            durationUnit: 'MONTH',
            listPrice: 500_000,
          })
        ).id,
      );
      const d2 = await confirmOk(
        asA(),
        (await pendingOrder(asA(), customer, { planId: bigPlan.id, discountCode: 'giam50' })).id,
      );
      expect([d1.newExpiresAt, d2.newExpiresAt]).toEqual([
        FEB_10_END.toISOString(),
        MAR_10_END.toISOString(),
      ]);
      expect(await usedCount(code.id)).toBe(1);
      return { code, bigPlan, customer, d1, d2 };
    }

    /** Mọi thứ void có thể đổi: khách, mọi đơn, lượt dùng mã, nhật ký. */
    async function state(customerIds: string[], codeId: string) {
      return {
        customers: await prisma.customer.findMany({
          where: { id: { in: customerIds } },
          orderBy: { id: 'asc' },
        }),
        orders: await prisma.order.findMany({ orderBy: { id: 'asc' } }),
        usedCount: await usedCount(codeId),
        audit: await auditRows(),
      };
    }

    it('voids the latest completed order: the customer is back to its prevState and the code gets its use back (TCCN 4)', async () => {
      const { code, bigPlan, customer, d1, d2 } = await twoCompletedOrders();
      const afterD2 = await customerRow(customer.id);
      expect(afterD2).toMatchObject({
        expiresAt: MAR_10_END,
        currentPlanId: bigPlan.id,
        maxDevices: 3,
      });
      const storedD2 = await orderRow(d2.id);
      await prisma.auditLog.deleteMany();
      setNow(new Date(NOW.getTime() + 5 * MINUTE_MS));

      const res = await asAdmin()
        .post(voidUrl(d2.id.toUpperCase()))
        .send({ reason: '  Khách hoàn tiền  ' });

      expect(reply(res)).toEqual({
        status: 200,
        body: {
          ...d2,
          status: 'VOIDED',
          voidedById: actors.admin.id,
          voidedAt: '2027-01-08T05:05:00.000Z',
          voidReason: 'Khách hoàn tiền',
        },
      });
      // Khách = prevState của Đ2: hạn về newExpiresAt của Đ1, gói, số máy như sau Đ1.
      const restored = await customerRow(customer.id);
      expect(snapshotOf(restored)).toEqual(storedD2.prevState);
      expect(snapshotOf(restored)).toEqual({
        expiresAt: d1.newExpiresAt,
        isTrial: false,
        currentPlanId: null,
        maxDevices: 1,
        firstActivatedAt: ACTIVATED_AT.toISOString(),
      });
      // Đơn giữ phiếu thu và các cột đã thu; ảnh chụp không đổi.
      expect(await orderRow(d2.id)).toEqual({
        ...storedD2,
        status: OrderStatus.VOIDED,
        voidedById: actors.admin.id,
        voidedAt: new Date('2027-01-08T05:05:00.000Z'),
        voidReason: 'Khách hoàn tiền',
        updatedAt: expect.any(Date) as Date,
      });
      expect((await orderRow(d1.id)).status).toBe(OrderStatus.COMPLETED);
      expect(await usedCount(code.id)).toBe(0);

      const logs = await auditRows();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.ORDER_VOID,
        entityType: AuditEntityType.ORDER,
        entityId: d2.id,
        customerId: customer.id,
        actorId: actors.admin.id,
        before: { status: 'COMPLETED', customer: snapshotOf(afterD2) },
        after: {
          status: 'VOIDED',
          voidedById: actors.admin.id,
          voidedAt: '2027-01-08T05:05:00.000Z',
          voidReason: 'Khách hoàn tiền',
          customer: storedD2.prevState,
        },
      });
      expect(logs[0]!.after).not.toHaveProperty('creditedToId');
      expect(logs[0]!.after).not.toHaveProperty('commissionRate');
      expect(await detailOf(asA(), customer.id)).toMatchObject({
        expiresAt: FEB_10_END.toISOString(),
        plan: null,
        maxDevices: 1,
        status: 'ACTIVE',
      });

      // Đ1 lại là đơn hoàn tất mới nhất: void được, khách về hạn 10/01 như trước Đ1.
      const again = await asAdmin().post(voidUrl(d1.id)).send({ reason: 'Hủy tiếp' });
      expect(reply(again)).toEqual({ status: 200, body: expect.anything() });
      expect(await customerRow(customer.id)).toMatchObject({
        expiresAt: JAN_10_END,
        currentPlanId: null,
        firstActivatedAt: ACTIVATED_AT,
      });
      // Đ1 không có mã: lượt dùng giữ nguyên.
      expect(await usedCount(code.id)).toBe(0);
    });

    it('refuses anything but the latest completed order with 409 VOID_NOT_LATEST, changing nothing (TCCN 5)', async () => {
      const { code, customer, d1, d2 } = await twoCompletedOrders();
      const pending = await pendingOrder(asA(), customer);
      const cancelled = await pendingOrder(asA(), customer);
      await asA().post(cancelUrl(cancelled.id)).expect(200);
      // Đã void, dù hạn của đơn bằng hạn hiện tại của khách.
      const voided = await createOrder(prisma, {
        customerId: customer.id,
        createdById: actors.staffA.id,
        status: OrderStatus.VOIDED,
        newExpiresAt: MAR_10_END,
        prevState: snapshotOf(await customerRow(customer.id)) as object,
      });
      // Khách khác: đơn hoàn tất, rồi Admin đặt hạn tùy chỉnh.
      const other = await renewingCustomer();
      const otherOrder = await confirmOk(asA(), (await pendingOrder(asA(), other)).id);
      await setExpiryOk(other.id, '2027-03-01');
      const before = await state([customer.id, other.id], code.id);

      for (const order of [d1, pending, cancelled, voided, otherOrder]) {
        const res = await asAdmin().post(voidUrl(order.id)).send({ reason: 'Thử void' });
        expect(reply(res)).toEqual({ status: 409, body: apiError('VOID_NOT_LATEST') });
      }
      expect(await state([customer.id, other.id], code.id)).toEqual(before);
      expect((await orderRow(d2.id)).status).toBe(OrderStatus.COMPLETED);
    });

    it('refuses the older of two completed orders with the same expiry, set by hand in between, and voids the later one', async () => {
      // Khách đã hết hạn: Đ1 cộng 1 tháng từ hôm nay; Admin đặt hạn lại về hôm qua; Đ2 cũng cộng 1 tháng
      // từ hôm nay, nên hai đơn hoàn tất cùng `newExpiresAt`.
      const customer = await renewingCustomer({ expiresAt: new Date('2027-01-05T16:59:59.000Z') });
      const d1 = await confirmOk(asA(), (await pendingOrder(asA(), customer)).id);
      await setExpiryOk(customer.id, '2027-01-07');
      const d2 = await confirmOk(asA(), (await pendingOrder(asA(), customer)).id);
      expect(d2.newExpiresAt).toBe(d1.newExpiresAt);
      const beforeVoid = await customerRow(customer.id);
      const logCount = (await auditRows()).length;

      const refused = await asAdmin().post(voidUrl(d1.id)).send({ reason: 'Thử void' });
      expect(reply(refused)).toEqual({ status: 409, body: apiError('VOID_NOT_LATEST') });
      expect(await customerRow(customer.id)).toEqual(beforeVoid);
      expect((await orderRow(d1.id)).status).toBe(OrderStatus.COMPLETED);
      expect(await auditRows()).toHaveLength(logCount);

      const voided = await asAdmin().post(voidUrl(d2.id)).send({ reason: 'Khách hoàn tiền' });
      expect(reply(voided)).toEqual({ status: 200, body: expect.anything() });
      // Khách về trạng thái ngay trước Đ2: hạn do Admin đặt (07/01).
      expect((await customerRow(customer.id)).expiresAt).toEqual(
        new Date('2027-01-07T16:59:59.000Z'),
      );
      expect((await orderRow(d1.id)).status).toBe(OrderStatus.COMPLETED);
    });

    it('answers 404 for a malformed or unknown order or one of a deleted customer, and 400 without a reason', async () => {
      const { code, customer, d2 } = await twoCompletedOrders();
      const gone = await renewingCustomer({ deletedAt: NOW });
      const goneOrder = await createOrder(prisma, {
        customerId: gone.id,
        createdById: actors.staffA.id,
        newExpiresAt: JAN_10_END,
        prevState: snapshotOf(await customerRow(gone.id)) as object,
      });
      const before = await state([customer.id, gone.id], code.id);

      for (const id of ['khong-phai-uuid', UNKNOWN_ID, goneOrder.id]) {
        const res = await asAdmin().post(voidUrl(id)).send({ reason: 'Thử void' });
        expect(reply(res)).toEqual({ status: 404, body: apiError('NOT_FOUND') });
      }
      const emptyReason: [string, string] = ['reason', 'Nhập lý do hủy giao dịch.'];
      for (const [body, field] of [
        [undefined, emptyReason],
        [{ reason: '   ' }, emptyReason],
        [{ reason: 'a'.repeat(501) }, ['reason', 'Lý do tối đa 500 ký tự.']],
      ] as [object | undefined, [string, string]][]) {
        const req = asAdmin().post(voidUrl(d2.id));
        const res = await (body === undefined ? req : req.send(body));
        expect(reply(res)).toEqual({ status: 400, body: validationError(field) });
      }
      expect(await state([customer.id, gone.id], code.id)).toEqual(before);
    });

    it('gives the trial back when voiding the 1-month order that activated a trial customer (TCCN 6)', async () => {
      // Khách thử 3 ngày (mặc định) tạo hôm nay 08/01: hạn 11/01/2027 23:59:59 giờ VN.
      const created = await asA().post(CUSTOMERS_URL).send({
        fullName: 'Khách dùng thử',
        username: 'khach.thu',
        password: 'Mat-khau-khach-1',
        activation: 'TRIAL',
      });
      expect(reply(created)).toEqual({ status: 201, body: expect.anything() });
      const trial = created.body as CustomerCreateResult;
      expect(trial).toMatchObject({ isTrial: true, expiresAt: '2027-01-11T16:59:59.000Z' });
      const before = await customerRow(trial.id);

      const order = await pendingOrder(asA(), trial);
      expect(order.type).toBe('NEW');
      await confirmOk(asA(), order.id);
      expect(await customerRow(trial.id)).toMatchObject({
        isTrial: false,
        firstActivatedAt: NOW,
        currentPlanId: plan.id,
        expiresAt: new Date('2027-02-11T16:59:59.000Z'),
      });

      const res = await asAdmin().post(voidUrl(order.id)).send({ reason: 'Khách đổi ý' });

      expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
      expect(snapshotOf(await customerRow(trial.id))).toEqual({
        ...snapshotOf(before),
        isTrial: true,
        expiresAt: '2027-01-11T16:59:59.000Z',
        firstActivatedAt: null,
        currentPlanId: null,
      });
      expect(await detailOf(asA(), trial.id)).toMatchObject({
        status: 'TRIAL',
        isTrial: true,
        plan: null,
        firstActivatedAt: null,
        expiresAt: '2027-01-11T16:59:59.000Z',
      });
    });
  });

  describe('POST /customers/transfer-owner', () => {
    const transfer = (body: object) => asAdmin().post(TRANSFER_URL).send(body);
    const owners = async (ids: string[]) =>
      (await prisma.customer.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } })).map(
        (row) => [row.id, row.ownerId, row.createdById],
      );

    it('moves k1, k2 from A to B keeping A as creator, refuses an inactive C; A loses access and can be deleted (TCCN 3, 7)', async () => {
      const [a, c] = await Promise.all([toolsStaff('a'), toolsStaff('c', { isActive: false })]);
      const b = actors.staffB;
      const [k1, k2] = await Promise.all([
        createCustomer(prisma, { ownerId: a.id }),
        createCustomer(prisma, { ownerId: a.id }),
      ]);
      await asAdmin()
        .delete(`/api/admin/staff/${a.id}`)
        .expect(409)
        .expect(apiError('STAFF_HAS_CUSTOMERS', { customerCount: 2 }));

      const res = await transfer({ customerIds: [k1.id, k2.id.toUpperCase()], toStaffId: b.id });

      expect(reply(res)).toEqual({ status: 200, body: { transferred: 2 } });
      const ids = [k1.id, k2.id].sort();
      expect(await owners(ids)).toEqual(ids.map((id) => [id, b.id, a.id]));
      const logs = await auditRows();
      expect(
        logs.map((log) => [log.action, log.entityType, log.entityId, log.customerId, log.actorId]),
      ).toEqual(
        ids.map((id) => [
          AuditAction.CUSTOMER_TRANSFER_OWNER,
          AuditEntityType.CUSTOMER,
          id,
          id,
          actors.admin.id,
        ]),
      );
      for (const log of logs) {
        expect([log.before, log.after]).toEqual([{ ownerId: a.id }, { ownerId: b.id }]);
      }

      const refused = await transfer({ customerIds: [k1.id], toStaffId: c.id });
      expect(reply(refused)).toEqual({
        status: 400,
        body: validationError(['toStaffId', CUSTOMER_TRANSFER_TARGET_MESSAGE]),
      });
      expect((await customerRow(k1.id)).ownerId).toBe(b.id);
      expect(await auditRows()).toHaveLength(2);

      await actors.asStaff(a).get(detailUrl(k1.id)).expect(404).expect(apiError('NOT_FOUND'));
      await asB().get(detailUrl(k1.id)).expect(200);
      expect(await detailOf(asAdmin(), k1.id)).toMatchObject({
        owner: { id: b.id, fullName: b.fullName },
        createdBy: { id: a.id, fullName: a.fullName },
      });
      await asAdmin().delete(`/api/admin/staff/${a.id}`).expect(204);
    });

    it('refuses an ADMIN, deleted or unknown target with 400 on toStaffId, changing nothing', async () => {
      const gone = await toolsStaff('gone', { deletedAt: NOW });
      const k1 = await customerOfA();

      for (const toStaffId of [actors.admin.id, gone.id, UNKNOWN_ID]) {
        const res = await transfer({ customerIds: [k1.id], toStaffId });
        expect(reply(res)).toEqual({
          status: 400,
          body: validationError(['toStaffId', CUSTOMER_TRANSFER_TARGET_MESSAGE]),
        });
      }
      expect((await customerRow(k1.id)).ownerId).toBe(actors.staffA.id);
      expect(await auditRows()).toEqual([]);
    });

    it('refuses the whole request with 404 when a customer is unknown or deleted', async () => {
      const k1 = await customerOfA();
      const gone = await customerOfA({ deletedAt: NOW });

      for (const customerIds of [
        [k1.id, UNKNOWN_ID],
        [gone.id, k1.id],
      ]) {
        const res = await transfer({ customerIds, toStaffId: actors.staffB.id });
        expect(reply(res)).toEqual({ status: 404, body: apiError('NOT_FOUND') });
      }
      expect(await owners([k1.id, gone.id])).toEqual(
        [k1.id, gone.id].sort().map((id) => [id, actors.staffA.id, actors.staffA.id]),
      );
      expect(await auditRows()).toEqual([]);
    });

    it('answers 400 on customerIds for an empty list, more than 100, an element not a UUID, and a missing body', async () => {
      const k1 = await customerOfA();
      const toStaffId = actors.staffB.id;
      const many = Array.from({ length: 101 }, () => k1.id);

      const cases: [object | undefined, [string, string][]][] = [
        [{ customerIds: [], toStaffId }, [['customerIds', 'Chọn khách cần chuyển.']]],
        [{ customerIds: many, toStaffId }, [['customerIds', 'Chuyển tối đa 100 khách mỗi lần.']]],
        [{ customerIds: [k1.id, 'abc'], toStaffId }, [['customerIds.1', 'Khách không hợp lệ.']]],
        [
          undefined,
          [
            ['customerIds', 'Chọn khách cần chuyển.'],
            ['toStaffId', 'Chọn nhân viên nhận.'],
          ],
        ],
      ];
      for (const [body, fields] of cases) {
        const req = asAdmin().post(TRANSFER_URL);
        const res = await (body === undefined ? req : req.send(body));
        expect(reply(res)).toEqual({ status: 400, body: validationError(...fields) });
      }
      expect((await customerRow(k1.id)).ownerId).toBe(actors.staffA.id);
      expect(await auditRows()).toEqual([]);
    });

    it('merges repeated ids and skips customers already with the target, without auditing them', async () => {
      const k1 = await customerOfA();
      const k2 = await createCustomer(prisma, { ownerId: actors.staffB.id });
      const body = {
        customerIds: [k1.id, k2.id, k1.id.toUpperCase(), k1.id],
        toStaffId: actors.staffB.id,
      };

      expect(reply(await transfer(body))).toEqual({ status: 200, body: { transferred: 1 } });
      expect(reply(await transfer(body))).toEqual({ status: 200, body: { transferred: 0 } });

      expect((await customerRow(k1.id)).ownerId).toBe(actors.staffB.id);
      expect((await customerRow(k2.id)).ownerId).toBe(actors.staffB.id);
      const logs = await auditRows();
      expect(logs.map((log) => [log.action, log.entityId])).toEqual([
        [AuditAction.CUSTOMER_TRANSFER_OWNER, k1.id],
      ]);
    });

    it('moves 100 customers in one request', async () => {
      const customers = await Promise.all(Array.from({ length: 100 }, () => customerOfA()));

      const res = await transfer({
        customerIds: customers.map((customer) => customer.id),
        toStaffId: actors.staffB.id,
      });

      expect(reply(res)).toEqual({ status: 200, body: { transferred: 100 } });
      expect(await prisma.customer.count({ where: { ownerId: actors.staffB.id } })).toBe(100);
      expect(
        await prisma.auditLog.count({ where: { action: AuditAction.CUSTOMER_TRANSFER_OWNER } }),
      ).toBe(100);
    });
  });

  it('answers 403 FORBIDDEN to STAFF on the three routes, even with a wrong body, changing nothing', async () => {
    const customer = await renewingCustomer();
    const order = await confirmOk(asA(), (await pendingOrder(asA(), customer)).id);
    const before = {
      customer: await customerRow(customer.id),
      order: await orderRow(order.id),
      audit: await auditRows(),
    };

    for (const client of [asA(), asB()]) {
      const calls = [
        client.post(setExpiryUrl(customer.id)).send({ expiryDate: '2027-03-15', reason: 'Bù lỗi' }),
        client.post(setExpiryUrl(customer.id)).send({}),
        client.post(TRANSFER_URL).send({ customerIds: [customer.id], toStaffId: actors.staffB.id }),
        client.post(TRANSFER_URL).send({ customerIds: [] }),
        client.post(voidUrl(order.id)).send({ reason: 'Thử void' }),
        client.post(voidUrl(order.id)),
      ];
      for (const call of calls) {
        expect(reply(await call)).toEqual({ status: 403, body: apiError('FORBIDDEN') });
      }
    }
    expect({
      customer: await customerRow(customer.id),
      order: await orderRow(order.id),
      audit: await auditRows(),
    }).toEqual(before);
  });

  it('serializes a void of the latest order with a confirmation of another order of the customer (5 rounds)', async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < 5; round += 1) {
      const customer = await renewingCustomer();
      const d1 = await confirmOk(asA(), (await pendingOrder(asA(), customer)).id);
      const d2 = await pendingOrder(asA(), customer);
      const prevD1 = (await orderRow(d1.id)).prevState as unknown as Snapshot;
      const afterD1 = snapshotOf(await customerRow(customer.id));

      // Đổi thứ tự gửi mỗi vòng để cả hai thứ tự có cơ hội xảy ra.
      const sendVoid = () => asAdmin().post(voidUrl(d1.id)).send({ reason: 'Song song' });
      const sendConfirm = () => asA().post(confirmUrl(d2.id)).send(PAYMENT);
      const [voided, confirmed] =
        round % 2 === 0
          ? await Promise.all([sendVoid(), sendConfirm()])
          : (await Promise.all([sendConfirm(), sendVoid()])).reverse();

      expect(reply(confirmed)).toEqual({ status: 200, body: expect.anything() });
      const final = await customerRow(customer.id);
      const [rowD1, rowD2] = await Promise.all([orderRow(d1.id), orderRow(d2.id)]);
      expect(final.expiresAt).toEqual(rowD2.newExpiresAt);
      if (voided.status === 200) {
        // Void trước: khách về prevState của Đ1, rồi Đ2 cộng 1 tháng từ hạn đó.
        outcomes.push('void → confirm');
        expect(rowD1.status).toBe(OrderStatus.VOIDED);
        expect(rowD2.prevState).toEqual(prevD1);
        expect(final.expiresAt).toEqual(
          computeNewExpiry(new Date(prevD1.expiresAt!), NOW, 1, DurationUnit.MONTH),
        );
      } else {
        // Xác nhận trước: Đ1 không còn là đơn mới nhất, Đ2 nối tiếp từ hạn của Đ1.
        outcomes.push('confirm → void 409');
        expect(reply(voided)).toEqual({ status: 409, body: apiError('VOID_NOT_LATEST') });
        expect(rowD1.status).toBe(OrderStatus.COMPLETED);
        expect(rowD2.prevState).toEqual(afterD1);
        expect(final.expiresAt).toEqual(
          computeNewExpiry(rowD1.newExpiresAt, NOW, 1, DurationUnit.MONTH),
        );
      }
      expect(snapshotOf(final)).toMatchObject({ isTrial: false, currentPlanId: plan.id });
      expect(
        await prisma.auditLog.count({
          where: { customerId: customer.id, action: AuditAction.ORDER_VOID },
        }),
      ).toBe(voided.status === 200 ? 1 : 0);
    }
    expect(outcomes).toHaveLength(5);
  });
});
