import {
  AuditAction,
  AuditEntityType,
  DISCOUNT_REJECT_REASON_LABELS,
  DiscountRejectReason,
  ERROR_MESSAGES,
  ORDER_PLAN_UNAVAILABLE_MESSAGE,
  ORDER_TERMS_BOTH_MESSAGE,
  ORDER_TERMS_REQUIRED_MESSAGE,
  type LicenseSettingsInput,
  type OrderItem,
  type OrderQuoteResult,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  type Customer,
  DiscountType,
  DurationUnit,
  OrderStatus,
  type Plan,
} from '../src/generated/prisma/client';
import { TransferCodeGenerator } from '../src/modules/orders/transfer-code';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateDiscountCodeInput,
  createCustomer,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const ORDERS_URL = '/api/admin/orders';
const QUOTE_URL = `${ORDERS_URL}/quote`;
const cancelUrl = (id: string) => `${ORDERS_URL}/${id}/cancel`;

/** 08/01/2027 12:00 giờ VN (TCCN 1: "hôm nay 08/01"). Đồng hồ đứng yên trừ khi test tự đặt giờ. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** Mã chuyển khoản: tiền tố + 6 ký tự không có 0 O 1 I L. */
const TRANSFER_CODE = /^LIC[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

function validationError(field: string, message: string) {
  return apiError('VALIDATION_ERROR', { fields: [{ field, message }] });
}

function discountInvalid(reason: DiscountRejectReason) {
  return {
    error: {
      code: 'DISCOUNT_INVALID',
      message: DISCOUNT_REJECT_REASON_LABELS[reason],
      details: { reason },
    },
  };
}

describe('/api/admin/orders (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  /** Gói 1 tháng 500.000 ₫, đang bán. */
  let plan: Plan;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  // Mỗi test bắt đầu với bảng đơn, khách, mã, gói, nhật ký, cấu hình trống và đồng hồ ở NOW.
  beforeEach(async () => {
    setNow(NOW);
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
    plan = await createPlan(prisma, {
      name: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 500_000,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);
  function setNow(date: Date): void {
    clock.advance(date.getTime() - clock.now().getTime());
  }
  const customerOfA = (input: Partial<Parameters<typeof createCustomer>[1]> = {}) =>
    createCustomer(prisma, { ownerId: actors.staffA.id, ...input });
  const code = (input: CreateDiscountCodeInput = {}) => createDiscountCode(prisma, input);
  const giam50 = () => code({ code: 'GIAM50', type: DiscountType.FIXED, value: 50_000 });
  const orderCount = () => prisma.order.count();
  const customerRow = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });

  async function quote(client: ScopeClient, body: object): Promise<OrderQuoteResult> {
    const res = await client.post(QUOTE_URL).send(body);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as OrderQuoteResult;
  }

  async function createOk(client: ScopeClient, body: object): Promise<OrderItem> {
    const res = await client.post(ORDERS_URL).send(body);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: expect.anything(),
    });
    return res.body as OrderItem;
  }

  /** Số dòng của mọi bảng trong schema `public` (kể cả bảng sau này mới thêm). */
  async function rowCounts(): Promise<Record<string, number>> {
    const rows = await prisma.$queryRaw<{ table: string; rows: number }[]>`
      SELECT table_name::text AS "table",
             (xpath('/row/c/text()',
                    query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name),
                                 false, true, '')))[1]::text::int AS "rows"
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`;
    return Object.fromEntries(rows.map((row) => [row.table, row.rows]));
  }

  async function orderAudit() {
    return prisma.auditLog.findMany({
      where: { entityType: AuditEntityType.ORDER },
      orderBy: { id: 'asc' },
    });
  }

  it('requires a signed-in user', async () => {
    const customer = await customerOfA();
    const server = app.getHttpServer();
    await request(server).post(QUOTE_URL).send({ planId: plan.id }).expect(401);
    await request(server)
      .post(ORDERS_URL)
      .send({ customerId: customer.id, planId: plan.id })
      .expect(401);
    const pending = await createOrder(prisma, {
      customerId: customer.id,
      createdById: actors.staffA.id,
      status: OrderStatus.PENDING,
    });
    await request(server).post(cancelUrl(pending.id)).expect(401);
    expect(await orderCount()).toBe(1);
  });

  describe('POST /orders/quote', () => {
    it('quotes 500.000 − 50.000 and 10/01 → 10/02 without writing any row (TCCN 1)', async () => {
      const customer = await customerOfA({
        expiresAt: JAN_10_END,
        firstActivatedAt: new Date('2026-12-10T03:00:00.000Z'),
        currentPlanId: plan.id,
      });
      await giam50();
      const before = await rowCounts();

      const result = await quote(asA(), {
        customerId: customer.id.toUpperCase(),
        planId: plan.id,
        discountCode: ' giam50 ',
      });

      expect(result).toStrictEqual({
        listPrice: 500_000,
        discountAmount: 50_000,
        amountDue: 450_000,
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: '2027-02-10T16:59:59.000Z',
      });
      expect(Object.keys(before).length).toBeGreaterThan(5);
      expect(before).toHaveProperty('Order', 0);
      expect(await rowCounts()).toEqual(before);
    });

    it('matches the hand-computed boundary quotes', async () => {
      const active = await customerOfA({ expiresAt: JAN_10_END, firstActivatedAt: NOW });
      const pending = await customerOfA();

      // Còn hạn 1 giây: cộng từ ngày hết hạn 10/01 → 10/02/2027 23:59:59 giờ VN.
      setNow(new Date(JAN_10_END.getTime() - 1000));
      expect(await quote(asA(), { customerId: active.id, planId: plan.id })).toMatchObject({
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: '2027-02-10T16:59:59.000Z',
      });

      // Vừa hết hạn 1 giây (11/01 00:00:00 giờ VN): cộng từ hôm nay 11/01 → 11/02/2027.
      setNow(new Date(JAN_10_END.getTime() + 1000));
      expect(await quote(asA(), { customerId: active.id, planId: plan.id })).toMatchObject({
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: '2027-02-11T16:59:59.000Z',
      });

      // Chưa kích hoạt, và không gửi khách: cộng từ hôm nay 08/01 → 08/02/2027.
      setNow(NOW);
      for (const body of [{ customerId: pending.id, planId: plan.id }, { planId: plan.id }]) {
        expect(await quote(asA(), body)).toStrictEqual({
          listPrice: 500_000,
          discountAmount: 0,
          amountDue: 500_000,
          prevExpiresAt: null,
          newExpiresAt: '2027-02-08T16:59:59.000Z',
        });
      }

      // Tự nhập 15 ngày: 08/01 + 15 → 23/01/2027.
      expect(
        await quote(asA(), { durationValue: 15, durationUnit: 'DAY', listPrice: 120_000 }),
      ).toStrictEqual({
        listPrice: 120_000,
        discountAmount: 0,
        amountDue: 120_000,
        prevExpiresAt: null,
        newExpiresAt: '2027-01-23T16:59:59.000Z',
      });
    });

    it('answers 422 DISCOUNT_INVALID with the reason, like POST /orders', async () => {
      await code({ code: 'TAT', isActive: false });
      const res = await asA().post(QUOTE_URL).send({ planId: plan.id, discountCode: 'tat' });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 422,
        body: discountInvalid(DiscountRejectReason.INACTIVE),
      });
    });

    it('answers 400 on planId for a plan that is not on sale', async () => {
      const inactive = await createPlan(prisma, { isActive: false });
      const res = await asAdmin().post(QUOTE_URL).send({ planId: inactive.id });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError('planId', ORDER_PLAN_UNAVAILABLE_MESSAGE),
      });
    });
  });

  describe('POST /orders', () => {
    it('creates a NEW and a RENEWAL pending order with the quoted amounts and distinct codes (TCCN 2)', async () => {
      const k1 = await customerOfA();
      const k2 = await customerOfA({
        expiresAt: JAN_10_END,
        firstActivatedAt: new Date('2026-12-10T03:00:00.000Z'),
        currentPlanId: plan.id,
        maxDevices: 2,
      });
      const discount = await giam50();
      const k1Before = await customerRow(k1.id);
      const k2Before = await customerRow(k2.id);

      const quoted = await quote(asA(), {
        customerId: k2.id,
        planId: plan.id,
        discountCode: 'GIAM50',
      });
      const first = await createOk(asA(), {
        customerId: k1.id,
        planId: plan.id,
        discountCode: 'giam50',
      });
      const second = await createOk(asA(), {
        customerId: k2.id,
        planId: plan.id,
        discountCode: 'GIAM50',
        note: ' Gia hạn sớm ',
      });

      expect(first).toStrictEqual({
        id: expect.any(String) as string,
        customerId: k1.id,
        transferCode: expect.stringMatching(TRANSFER_CODE) as string,
        type: 'NEW',
        status: 'PENDING',
        planId: plan.id,
        durationValue: 1,
        durationUnit: 'MONTH',
        listPrice: 500_000,
        discountCodeId: discount.id,
        discountAmount: 50_000,
        amountDue: 450_000,
        note: null,
        createdById: actors.staffA.id,
        // Giờ của DB (`now()`), như `createdAt` của khách.
        createdAt: expect.any(String) as string,
        cancelledById: null,
        cancelledAt: null,
        amountReceived: null,
        paymentMethod: null,
        paidAt: null,
        receiptNo: null,
        prevExpiresAt: null,
        newExpiresAt: null,
        confirmedById: null,
        creditedToId: null,
        commissionRate: null,
        voidedById: null,
        voidedAt: null,
        voidReason: null,
      });
      expect(second).toMatchObject({
        customerId: k2.id,
        type: 'RENEWAL',
        status: 'PENDING',
        transferCode: expect.stringMatching(TRANSFER_CODE) as string,
        listPrice: quoted.listPrice,
        discountAmount: quoted.discountAmount,
        amountDue: quoted.amountDue,
        note: 'Gia hạn sớm',
      });
      expect(second.transferCode).not.toBe(first.transferCode);

      // Khách, mã giảm giá không đổi; đơn chưa có hạn trước / sau (Story 2.9 đặt lúc xác nhận).
      expect(await customerRow(k1.id)).toEqual(k1Before);
      expect(await customerRow(k2.id)).toEqual(k2Before);
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: discount.id } })).usedCount,
      ).toBe(0);
      const stored = await prisma.order.findUniqueOrThrow({ where: { id: second.id } });
      expect(stored).toMatchObject({
        prevExpiresAt: null,
        newExpiresAt: null,
        prevState: null,
        paidAt: null,
      });

      const logs = await orderAudit();
      expect(logs).toHaveLength(2);
      expect(logs.map((log) => [log.action, log.entityId, log.customerId, log.actorId])).toEqual([
        [AuditAction.ORDER_CREATE, first.id, k1.id, actors.staffA.id],
        [AuditAction.ORDER_CREATE, second.id, k2.id, actors.staffA.id],
      ]);
      expect(logs[0]!.after).toEqual(first);
    });

    it('uses the prefix saved in the license settings for the next orders', async () => {
      const customer = await customerOfA();
      const current = await asAdmin().get('/api/admin/settings/license').expect(200);
      await asAdmin()
        .put('/api/admin/settings/license')
        .send({ ...(current.body as LicenseSettingsInput), transferCodePrefix: 'gh2' })
        .expect(200);

      const order = await createOk(asA(), { customerId: customer.id, planId: plan.id });
      expect(order.transferCode).toMatch(/^GH2[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    });

    it('draws another code when the first one is already used (TCCN 3)', async () => {
      const customer = await customerOfA();
      const existing = await createOk(asA(), { customerId: customer.id, planId: plan.id });
      const suffix = jest
        .spyOn(app.get(TransferCodeGenerator), 'suffix')
        .mockReturnValueOnce(existing.transferCode.slice('LIC'.length));

      const order = await createOk(asA(), { customerId: customer.id, planId: plan.id });

      expect(suffix).toHaveBeenCalledTimes(2);
      expect(order.transferCode).toMatch(TRANSFER_CODE);
      expect(order.transferCode).not.toBe(existing.transferCode);
      expect(await orderCount()).toBe(2);
    });

    it('asks for the price of a manual duration, then creates an order without a plan (TCCN 4)', async () => {
      const customer = await customerOfA();
      const terms = { customerId: customer.id, durationValue: 15, durationUnit: 'DAY' };

      const missing = await asA().post(ORDERS_URL).send(terms);
      expect({ status: missing.status, body: missing.body as unknown }).toEqual({
        status: 400,
        body: validationError('listPrice', 'Nhập giá.'),
      });
      expect(await orderCount()).toBe(0);

      const order = await createOk(asA(), { ...terms, listPrice: 120_000 });
      expect(order).toMatchObject({
        planId: null,
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
        discountAmount: 0,
        amountDue: 120_000,
        type: 'NEW',
      });
    });

    it.each<[string, Record<string, unknown>, string]>([
      ['neither a plan nor a duration', {}, ORDER_TERMS_REQUIRED_MESSAGE],
      [
        'a plan and a duration',
        { durationValue: 15, durationUnit: 'DAY', listPrice: 1 },
        ORDER_TERMS_BOTH_MESSAGE,
      ],
    ])('answers 400 on planId for %s, creating nothing', async (_name, extra, message) => {
      const customer = await customerOfA();
      const body =
        message === ORDER_TERMS_BOTH_MESSAGE
          ? { customerId: customer.id, planId: plan.id, ...extra }
          : { customerId: customer.id, ...extra };
      const res = await asA().post(ORDERS_URL).send(body);
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError('planId', message),
      });
      expect(await orderCount()).toBe(0);
    });

    it('answers 400 on planId for a deleted, inactive or unknown plan, also for ADMIN', async () => {
      const customer = await customerOfA();
      const deleted = await createPlan(prisma, { deletedAt: new Date('2027-01-01T00:00:00Z') });
      const inactive = await createPlan(prisma, { isActive: false });
      for (const planId of [deleted.id, inactive.id, '9c4f0000-0000-4000-8000-000000000999']) {
        for (const client of [asA(), asAdmin()]) {
          const res = await client.post(ORDERS_URL).send({ customerId: customer.id, planId });
          expect({ status: res.status, body: res.body as unknown }).toEqual({
            status: 400,
            body: validationError('planId', ORDER_PLAN_UNAVAILABLE_MESSAGE),
          });
        }
      }
      expect(await orderCount()).toBe(0);
      expect(await orderAudit()).toEqual([]);
    });

    it('rejects every unusable code with its reason, creating nothing and keeping usedCount (TCCN 6)', async () => {
      const customer = await customerOfA();
      const other = await createPlan(prisma);
      await Promise.all([
        code({ code: 'TAT', isActive: false }),
        code({ code: 'CHUA', startsAt: new Date(NOW.getTime() + 1) }),
        code({ code: 'HET', endsAt: new Date(NOW.getTime() - 1) }),
        code({ code: 'HETLUOT', maxUses: 2, usedCount: 2 }),
        code({ code: 'GOIKHAC', planIds: [other.id] }),
        code({ code: 'XOA', deletedAt: new Date('2027-01-01T00:00:00Z') }),
      ]);
      const planTerms = { customerId: customer.id, planId: plan.id };
      const manualTerms = {
        customerId: customer.id,
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
      };
      const cases: [object, string, DiscountRejectReason][] = [
        [planTerms, 'KHONGCO', DiscountRejectReason.NOT_FOUND],
        [planTerms, 'XOA', DiscountRejectReason.NOT_FOUND],
        [planTerms, 'TAT', DiscountRejectReason.INACTIVE],
        [planTerms, 'CHUA', DiscountRejectReason.NOT_STARTED],
        [planTerms, 'HET', DiscountRejectReason.EXPIRED],
        [planTerms, 'HETLUOT', DiscountRejectReason.EXHAUSTED],
        [planTerms, 'GOIKHAC', DiscountRejectReason.PLAN_NOT_APPLICABLE],
        [manualTerms, 'GOIKHAC', DiscountRejectReason.PLAN_NOT_APPLICABLE],
      ];
      const usedBefore = await prisma.discountCode.findMany({
        select: { id: true, usedCount: true },
        orderBy: { id: 'asc' },
      });

      for (const [terms, discountCode, reason] of cases) {
        for (const url of [ORDERS_URL, QUOTE_URL]) {
          const res = await asA()
            .post(url)
            .send({ ...terms, discountCode });
          expect({ url, discountCode, status: res.status, body: res.body as unknown }).toEqual({
            url,
            discountCode,
            status: 422,
            body: discountInvalid(reason),
          });
        }
      }

      expect(await orderCount()).toBe(0);
      expect(await orderAudit()).toEqual([]);
      expect(
        await prisma.discountCode.findMany({
          select: { id: true, usedCount: true },
          orderBy: { id: 'asc' },
        }),
      ).toEqual(usedBefore);
    });

    it('keeps the code and the amounts fixed on the order after the code is turned off or ends (TCCN 6)', async () => {
      const customer = await customerOfA();
      const discount = await code({
        code: 'TET',
        type: DiscountType.PERCENT,
        value: 20,
        endsAt: new Date('2027-01-10T16:59:59.000Z'),
      });
      const order = await createOk(asA(), {
        customerId: customer.id,
        planId: plan.id,
        discountCode: 'TET',
      });
      expect(order).toMatchObject({
        discountCodeId: discount.id,
        discountAmount: 100_000,
        amountDue: 400_000,
      });

      await asAdmin()
        .patch(`/api/admin/discount-codes/${discount.id}`)
        .send({ isActive: false })
        .expect(200);
      setNow(new Date('2027-01-11T00:00:00.000Z'));

      expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        discountCodeId: discount.id,
        discountAmount: 100_000,
        amountDue: 400_000,
        status: OrderStatus.PENDING,
      });
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: discount.id } })).usedCount,
      ).toBe(0);
    });
  });

  describe('POST /orders/:id/cancel', () => {
    it('cancels a pending order by the caller at now, auditing ORDER_CANCEL (TCCN 5)', async () => {
      const customer = await customerOfA({ expiresAt: JAN_10_END, firstActivatedAt: NOW });
      const order = await createOk(asA(), { customerId: customer.id, planId: plan.id });
      const customerBefore = await customerRow(customer.id);
      setNow(new Date(NOW.getTime() + 60_000));

      const res = await asA().post(cancelUrl(order.id.toUpperCase()));
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 200,
        body: {
          ...order,
          status: 'CANCELLED',
          cancelledById: actors.staffA.id,
          cancelledAt: '2027-01-08T05:01:00.000Z',
        },
      });
      expect(await customerRow(customer.id)).toEqual(customerBefore);

      const logs = await orderAudit();
      expect(logs.map((log) => log.action)).toEqual([
        AuditAction.ORDER_CREATE,
        AuditAction.ORDER_CANCEL,
      ]);
      expect(logs[1]).toMatchObject({
        entityType: AuditEntityType.ORDER,
        entityId: order.id,
        customerId: customer.id,
        actorId: actors.staffA.id,
        before: { status: 'PENDING' },
        after: {
          status: 'CANCELLED',
          cancelledById: actors.staffA.id,
          cancelledAt: '2027-01-08T05:01:00.000Z',
        },
      });
    });

    it.each([OrderStatus.COMPLETED, OrderStatus.CANCELLED])(
      'answers 409 ORDER_NOT_PENDING for a %s order, changing nothing',
      async (status) => {
        const customer = await customerOfA();
        const order = await createOrder(prisma, {
          customerId: customer.id,
          createdById: actors.staffA.id,
          status,
        });

        const res = await asAdmin().post(cancelUrl(order.id));
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 409,
          body: apiError('ORDER_NOT_PENDING'),
        });
        expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toEqual(order);
        expect(await orderAudit()).toEqual([]);
      },
    );
  });

  describe('scope (TCCN 8)', () => {
    let customerA: Customer;

    beforeEach(async () => {
      customerA = await customerOfA({ expiresAt: JAN_10_END, firstActivatedAt: NOW });
    });

    it('answers 404 NOT_FOUND to STAFF B on every route for a customer or order of A, writing nothing', async () => {
      const order = await createOk(asA(), { customerId: customerA.id, planId: plan.id });
      const orderBefore = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      const auditBefore = await prisma.auditLog.count();

      for (const [url, body] of [
        [QUOTE_URL, { customerId: customerA.id, planId: plan.id }],
        [ORDERS_URL, { customerId: customerA.id, planId: plan.id }],
        [cancelUrl(order.id), undefined],
      ] as const) {
        const req = asB().post(url);
        const res = await (body === undefined ? req : req.send(body));
        expect({ url, status: res.status, body: res.body as unknown }).toEqual({
          url,
          status: 404,
          body: apiError('NOT_FOUND'),
        });
      }

      expect(await orderCount()).toBe(1);
      expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toEqual(
        orderBefore,
      );
      expect(await prisma.auditLog.count()).toBe(auditBefore);
      expect(await prisma.auditLog.count({ where: { actorId: actors.staffB.id } })).toBe(0);
    });

    it('answers 404 for a deleted customer, an unknown order and a malformed id', async () => {
      const deleted = await customerOfA({ deletedAt: new Date('2027-01-01T00:00:00Z') });
      for (const client of [asA(), asAdmin()]) {
        for (const [url, body] of [
          [QUOTE_URL, { customerId: deleted.id, planId: plan.id }],
          [ORDERS_URL, { customerId: deleted.id, planId: plan.id }],
          [cancelUrl('8b3e0000-0000-4000-8000-000000000999'), undefined],
          [cancelUrl('khong-phai-uuid'), undefined],
        ] as const) {
          const req = client.post(url);
          const res = await (body === undefined ? req : req.send(body));
          expect({ url, status: res.status, body: res.body as unknown }).toEqual({
            url,
            status: 404,
            body: apiError('NOT_FOUND'),
          });
        }
      }
      expect(await orderCount()).toBe(0);
      expect(await orderAudit()).toEqual([]);
    });

    it('lets ADMIN quote, create and cancel for a customer of A', async () => {
      await quote(asAdmin(), { customerId: customerA.id, planId: plan.id });
      const order = await createOk(asAdmin(), { customerId: customerA.id, planId: plan.id });
      expect(order).toMatchObject({ type: 'RENEWAL', createdById: actors.admin.id });
      await asAdmin().post(cancelUrl(order.id)).expect(200);
      expect((await orderAudit()).map((log) => [log.action, log.customerId])).toEqual([
        [AuditAction.ORDER_CREATE, customerA.id],
        [AuditAction.ORDER_CANCEL, customerA.id],
      ]);
    });
  });
});
