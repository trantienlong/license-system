import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuditAction,
  AuditEntityType,
  CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE,
  CUSTOMER_ORDER_REQUIRED_MESSAGE,
  CUSTOMER_ORDER_UNEXPECTED_MESSAGE,
  CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE,
  CustomerStatus,
  CustomerStatusFilter,
  DISCOUNT_REJECT_REASON_LABELS,
  ERROR_MESSAGES,
  ORDER_PAYMENT_REQUIRED_MESSAGE,
  ORDER_PLAN_UNAVAILABLE_MESSAGE,
  type AuditLogItem,
  type CustomerCreateResult,
  type CustomerList,
  type CustomerListItem,
  type OrderQuoteResult,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { verifyPassword } from '../src/common/auth/password';
import { endOfVnDay } from '../src/common/time/vnTime';
import { DiscountType, DurationUnit } from '../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../src/modules/settings/defaults';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateCustomerInput,
  createCustomer,
  createDiscountCode,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const CUSTOMERS_URL = '/api/admin/customers';
const LICENSE_SETTINGS_URL = '/api/admin/settings/license';
const CUSTOMER_AUDIT_URL = `/api/admin/audit-logs?entityType=${AuditEntityType.CUSTOMER}&pageSize=100`;
/** Đồng hồ đứng yên: 15/12/2026 12:00 giờ VN. `warnDays` mặc định 2: sắp hết hạn tới hết 17/12. */
const NOW = new Date('2026-12-15T05:00:00.000Z');

const FIRST_BODY = {
  fullName: 'Nguyễn Văn Một',
  username: 'Khach.Mot',
  password: 'Mat-khau-bi-mat-1',
  phone: '0901 234 567',
  email: 'mot@example.com',
  note: 'Khách quen',
  maxDevices: 2,
};

let bodyCounter = 0;

/** Body tạo khách hợp lệ, mỗi lần một username mới. */
function body(overrides: Record<string, unknown> = {}) {
  bodyCounter += 1;
  return {
    fullName: 'Khách mới',
    username: `khach.moi.${bodyCounter}`,
    password: 'Mat-khau-1',
    ...overrides,
  };
}

/** Ảnh PNG giả (đúng magic bytes) dài `size` byte. */
function png(size = 64): Buffer {
  const data = Buffer.alloc(size, 3);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  return data;
}

/** Mọi file dưới `dir`, đường dẫn tương đối, đã sắp xếp. */
async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
}

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(resBody: unknown): { field: string; message: string }[] {
  return (resBody as { error: { details: { fields: { field: string; message: string }[] } } }).error
    .details.fields;
}

describe('/api/admin/customers (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let uploadDir: string;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-customers-e2e-'));
    // ENV đọc process.env khi app được dựng, nên phải đặt trước createTestApp.
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);
  const customerCount = () => prisma.customer.count();
  const customer = (input: CreateCustomerInput) => createCustomer(prisma, input);

  async function listOf(client: ScopeClient, query: Record<string, string> = {}) {
    const res = await client.get(CUSTOMERS_URL).query(query);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as CustomerList;
  }

  const namesOf = (list: CustomerList) => list.items.map((item) => item.fullName);

  async function clearSales(): Promise<void> {
    await prisma.device.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
  }

  it('requires a signed-in user', async () => {
    await request(app.getHttpServer()).get(CUSTOMERS_URL).expect(401);
    await request(app.getHttpServer()).post(CUSTOMERS_URL).send(FIRST_BODY).expect(401);
    expect(await customerCount()).toBe(0);
  });

  describe('POST /customers', () => {
    it('creates a pending customer KH000001 owned by STAFF A, then KH000002', async () => {
      const res = await asA().post(CUSTOMERS_URL).send(FIRST_BODY);
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: {
          id: expect.any(String) as string,
          code: 'KH000001',
          username: 'khach.mot',
          fullName: 'Nguyễn Văn Một',
          phone: '0901 234 567',
          email: 'mot@example.com',
          plan: null,
          expiresAt: null,
          daysLeft: null,
          status: CustomerStatus.PENDING_PAYMENT,
          isTrial: false,
          maxDevices: 2,
          activeDevices: 0,
          lastLoginAt: null,
          createdAt: expect.any(String) as string,
        },
      });
      const item = res.body as CustomerListItem;
      expect(item).not.toHaveProperty('createdBy');
      expect(item).not.toHaveProperty('owner');

      const row = await prisma.customer.findUniqueOrThrow({ where: { id: item.id } });
      expect(row).toMatchObject({
        createdById: actors.staffA.id,
        ownerId: actors.staffA.id,
        expiresAt: null,
        firstActivatedAt: null,
        currentPlanId: null,
        isTrial: false,
        locked: false,
        note: 'Khách quen',
        deletedAt: null,
      });
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      expect(await verifyPassword(row.passwordHash, FIRST_BODY.password)).toBe(true);

      const second = await asAdmin()
        .post(CUSTOMERS_URL)
        .send(body({ fullName: 'Khách hai' }))
        .expect(201);
      expect(second.body).toMatchObject({
        code: 'KH000002',
        createdBy: { id: actors.admin.id, fullName: actors.admin.fullName },
        owner: { id: actors.admin.id, fullName: actors.admin.fullName },
      });
    });

    it('takes license.defaultMaxDevices when maxDevices is missing or null', async () => {
      await prisma.setting.create({ data: { key: 'license', value: { defaultMaxDevices: 3 } } });
      try {
        for (const extra of [{}, { maxDevices: null }]) {
          const res = await asA().post(CUSTOMERS_URL).send(body(extra)).expect(201);
          expect((res.body as CustomerListItem).maxDevices).toBe(3);
        }
      } finally {
        await prisma.setting.deleteMany();
      }
    });

    it('answers 409 USERNAME_TAKEN for a live username in any case, but frees a soft-deleted one', async () => {
      // Tự dựng dữ liệu của test (không dựa vào khách của test trước): khách chưa xóa `khach.mot`
      // của A và khách đã xóa mềm `binh`.
      await prisma.customer.deleteMany({ where: { username: { in: ['khach.mot', 'binh'] } } });
      await customer({ ownerId: actors.staffA.id, username: 'khach.mot' });
      await customer({ ownerId: actors.staffB.id, username: 'binh', deletedAt: NOW });
      const before = await customerCount();

      // Username duy nhất trên mọi khách chưa xóa, kể cả khách của nhân viên khác.
      const taken = await asB()
        .post(CUSTOMERS_URL)
        .send(body({ username: 'KHACH.MOT' }));
      expect({ status: taken.status, body: taken.body as unknown }).toEqual({
        status: 409,
        body: apiError('USERNAME_TAKEN'),
      });
      expect(await customerCount()).toBe(before);

      const reused = await asA()
        .post(CUSTOMERS_URL)
        .send(body({ username: 'binh' }))
        .expect(201);
      expect((reused.body as CustomerListItem).username).toBe('binh');
      expect(await customerCount()).toBe(before + 1);
    });

    it('creates without activation and rejects an unknown activation, order terms or payment without their activation', async () => {
      const plan = await createPlan(prisma);
      const created = await asA().post(CUSTOMERS_URL).send(body()).expect(201);
      expect(created.body).not.toHaveProperty('order');
      const before = await customerCount();
      const auditBefore = await prisma.auditLog.count();
      const payment = { amountReceived: 100_000, paymentMethod: 'CASH' };

      const cases: [Record<string, unknown>, string, string][] = [
        // TRIAL (Story 2.10) không có đơn: gửi order thì lỗi ở order.
        [
          { activation: 'TRIAL', order: { planId: plan.id } },
          'order',
          CUSTOMER_ORDER_UNEXPECTED_MESSAGE,
        ],
        [{ activation: 'BOGUS' }, 'activation', CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE],
        [{ activation: 'PENDING' }, 'order', CUSTOMER_ORDER_REQUIRED_MESSAGE],
        [{ order: { planId: plan.id } }, 'order', CUSTOMER_ORDER_UNEXPECTED_MESSAGE],
        [
          { activation: 'PENDING', order: { durationValue: 15, durationUnit: 'DAY' } },
          'order.listPrice',
          'Nhập giá.',
        ],
        // "Body tạo khách sai" (Story 2.9): ACTIVATE_NOW thiếu order / payment, payment với PENDING.
        [{ activation: 'ACTIVATE_NOW', payment }, 'order', CUSTOMER_ORDER_REQUIRED_MESSAGE],
        [
          { activation: 'ACTIVATE_NOW', order: { planId: plan.id } },
          'payment',
          ORDER_PAYMENT_REQUIRED_MESSAGE,
        ],
        [
          { activation: 'PENDING', order: { planId: plan.id }, payment },
          'payment',
          CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE,
        ],
        [
          {
            activation: 'ACTIVATE_NOW',
            order: { planId: plan.id },
            payment: { ...payment, paymentMethod: 'CARD' },
          },
          'payment.paymentMethod',
          'Chọn phương thức: chuyển khoản hoặc tiền mặt.',
        ],
      ];
      for (const [extra, field, message] of cases) {
        const res = await asA().post(CUSTOMERS_URL).send(body(extra));
        expect({ extra, status: res.status, body: res.body as unknown }).toEqual({
          extra,
          status: 400,
          body: apiError('VALIDATION_ERROR', { fields: [{ field, message }] }),
        });
      }
      expect(await customerCount()).toBe(before);
      expect(await prisma.order.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(auditBefore);
    });

    it.each<[string, Record<string, unknown>, string]>([
      ['a missing full name', { fullName: undefined }, 'fullName'],
      ['a username with a space', { username: 'khach ba' }, 'username'],
      ['a username with Vietnamese marks', { username: 'khách' }, 'username'],
      ['a password under 8 characters', { password: '1234567' }, 'password'],
      ['a malformed email', { email: 'abc' }, 'email'],
      ['zero devices', { maxDevices: 0 }, 'maxDevices'],
    ])('answers 400 VALIDATION_ERROR for %s without writing', async (_name, overrides, field) => {
      const before = await customerCount();
      const auditBefore = await prisma.auditLog.count();

      const res = await asA().post(CUSTOMERS_URL).send(body(overrides)).expect(400);

      expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
      expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      expect(await customerCount()).toBe(before);
      expect(await prisma.auditLog.count()).toBe(auditBefore);
    });

    it('writes exactly one CUSTOMER_CREATE for the customer, without the password or its hash', async () => {
      await prisma.auditLog.deleteMany();
      const password = 'Mot-mat-khau-rat-rieng-9';
      const res = await asA().post(CUSTOMERS_URL).send(body({ password })).expect(201);
      const item = res.body as CustomerListItem;

      const audit = await asAdmin().get(CUSTOMER_AUDIT_URL).expect(200);
      const logs = (audit.body as Paginated<AuditLogItem>).items;
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.CUSTOMER_CREATE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: item.id,
        customerId: item.id,
        actorId: actors.staffA.id,
        before: null,
        after: {
          id: item.id,
          code: item.code,
          username: item.username,
          fullName: item.fullName,
          expiresAt: null,
          ownerId: actors.staffA.id,
          createdById: actors.staffA.id,
        },
      });
      const json = JSON.stringify(audit.body);
      expect(json).not.toContain(password);
      expect(json).not.toContain('passwordHash');
      expect(json).not.toContain('$argon2');
    });
  });

  describe('POST /customers with activation PENDING (TCCN 7)', () => {
    beforeEach(async () => {
      await prisma.order.deleteMany();
      await prisma.discountCode.deleteMany();
    });

    /** Gói 1 tháng 500.000 ₫ đang bán và mã GIAM50 giảm 50.000 ₫. */
    async function sales() {
      const plan = await createPlan(prisma, {
        name: 'Gói 1 tháng',
        durationValue: 1,
        durationUnit: DurationUnit.MONTH,
        price: 500_000,
      });
      const discount = await createDiscountCode(prisma, {
        code: 'GIAM50',
        type: DiscountType.FIXED,
        value: 50_000,
      });
      return { plan, discount };
    }

    it('creates the customer and its pending NEW order in one transaction, with the quoted amounts', async () => {
      const { plan, discount } = await sales();
      await prisma.auditLog.deleteMany();
      const quote = await asA()
        .post('/api/admin/orders/quote')
        .send({ planId: plan.id, discountCode: 'GIAM50' })
        .expect(200);

      const res = await asA()
        .post(CUSTOMERS_URL)
        .send(
          body({
            fullName: 'Khách chờ thanh toán',
            activation: 'PENDING',
            order: { planId: plan.id, discountCode: ' giam50 ' },
          }),
        );
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: expect.anything(),
      });
      const created = res.body as CustomerCreateResult;
      expect(created).toMatchObject({
        fullName: 'Khách chờ thanh toán',
        status: CustomerStatus.PENDING_PAYMENT,
        expiresAt: null,
        plan: null,
      });
      expect(created.order).toStrictEqual({
        id: expect.any(String) as string,
        customerId: created.id,
        transferCode: expect.stringMatching(/^LIC[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/) as string,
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
      expect(created.order).toMatchObject(
        (({ listPrice, discountAmount, amountDue }: OrderQuoteResult) => ({
          listPrice,
          discountAmount,
          amountDue,
        }))(quote.body as OrderQuoteResult),
      );

      // Khách vẫn chưa kích hoạt; mã giảm giá chưa tính lượt (Story 2.9 tính lúc xác nhận).
      expect(await prisma.customer.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
        expiresAt: null,
        firstActivatedAt: null,
        currentPlanId: null,
        isTrial: false,
      });
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: discount.id } })).usedCount,
      ).toBe(0);
      const logs = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
      expect(logs.map((log) => [log.action, log.entityType, log.entityId, log.customerId])).toEqual(
        [
          [AuditAction.CUSTOMER_CREATE, AuditEntityType.CUSTOMER, created.id, created.id],
          [AuditAction.ORDER_CREATE, AuditEntityType.ORDER, created.order!.id, created.id],
        ],
      );
    });

    it('creates a manual-duration order without a plan', async () => {
      const res = await asA()
        .post(CUSTOMERS_URL)
        .send(
          body({
            activation: 'PENDING',
            order: { durationValue: 15, durationUnit: 'DAY', listPrice: 120_000 },
          }),
        )
        .expect(201);
      expect((res.body as CustomerCreateResult).order).toMatchObject({
        planId: null,
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
        amountDue: 120_000,
      });
    });

    it('creates no customer, order or audit when the order part fails, and frees the username', async () => {
      const { plan } = await sales();
      const inactive = await createPlan(prisma, { isActive: false });
      await createDiscountCode(prisma, { code: 'HET', endsAt: new Date(NOW.getTime() - 1) });
      const before = {
        customers: await customerCount(),
        orders: await prisma.order.count(),
        audit: await prisma.auditLog.count(),
      };
      const username = 'khach.loi.don';

      const expired = await asA()
        .post(CUSTOMERS_URL)
        .send(
          body({
            username,
            activation: 'PENDING',
            order: { planId: plan.id, discountCode: 'het' },
          }),
        );
      expect({ status: expired.status, body: expired.body as unknown }).toEqual({
        status: 422,
        body: {
          error: {
            code: 'DISCOUNT_INVALID',
            message: DISCOUNT_REJECT_REASON_LABELS.EXPIRED,
            details: { reason: 'EXPIRED' },
          },
        },
      });

      const stopped = await asA()
        .post(CUSTOMERS_URL)
        .send(body({ username, activation: 'PENDING', order: { planId: inactive.id } }));
      expect({ status: stopped.status, body: stopped.body as unknown }).toEqual({
        status: 400,
        body: apiError('VALIDATION_ERROR', {
          fields: [{ field: 'order.planId', message: ORDER_PLAN_UNAVAILABLE_MESSAGE }],
        }),
      });

      expect({
        customers: await customerCount(),
        orders: await prisma.order.count(),
        audit: await prisma.auditLog.count(),
      }).toEqual(before);

      const ok = await asA()
        .post(CUSTOMERS_URL)
        .send(body({ username, activation: 'PENDING', order: { planId: plan.id } }))
        .expect(201);
      expect(ok.body).toMatchObject({ username, order: { status: 'PENDING', amountDue: 500_000 } });
    });
  });

  describe('POST /customers with activation ACTIVATE_NOW (Story 2.9 TCCN 5)', () => {
    const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' };

    beforeEach(async () => {
      await prisma.notification.deleteMany();
      await prisma.order.deleteMany();
      await prisma.discountCode.deleteMany();
      await prisma.setting.deleteMany();
      await prisma.counter.deleteMany();
      await rm(join(uploadDir, 'receipts'), { recursive: true, force: true });
    });

    /** Gói 1 tháng 500.000 ₫, 3 máy, đang bán. */
    const monthPlan = () =>
      createPlan(prisma, {
        name: 'Gói 1 tháng',
        durationValue: 1,
        durationUnit: DurationUnit.MONTH,
        price: 500_000,
        maxDevices: 3,
      });

    async function requireReceipt(): Promise<void> {
      await asAdmin()
        .put(LICENSE_SETTINGS_URL)
        .send({ ...SETTING_DEFAULTS.license, requireReceiptImage: true })
        .expect(200);
    }

    function counts() {
      return Promise.all([
        customerCount(),
        prisma.order.count(),
        prisma.auditLog.count(),
        prisma.counter.count(),
        listFiles(uploadDir),
      ]);
    }

    it('creates an activated customer with a completed NEW order from a JSON body', async () => {
      const plan = await monthPlan();
      await createDiscountCode(prisma, { code: 'GIAM50', type: DiscountType.FIXED, value: 50_000 });
      await prisma.auditLog.deleteMany();

      const res = await asA()
        .post(CUSTOMERS_URL)
        .send(
          body({
            fullName: 'Khách kích hoạt ngay',
            maxDevices: 1,
            activation: 'ACTIVATE_NOW',
            order: { planId: plan.id, discountCode: 'giam50' },
            payment: PAYMENT,
          }),
        );
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: expect.anything(),
      });
      const created = res.body as CustomerCreateResult;
      // Hôm nay 15/12/2026 (giờ VN) + 1 tháng = 15/01/2027 23:59:59 giờ VN.
      expect(created).toMatchObject({
        fullName: 'Khách kích hoạt ngay',
        status: CustomerStatus.ACTIVE,
        expiresAt: '2027-01-15T16:59:59.000Z',
        daysLeft: 31,
        isTrial: false,
        plan: { id: plan.id, name: 'Gói 1 tháng' },
        maxDevices: 3,
      });
      expect(created.order).toMatchObject({
        customerId: created.id,
        type: 'NEW',
        status: 'COMPLETED',
        amountDue: 450_000,
        amountReceived: 450_000,
        paymentMethod: 'BANK_TRANSFER',
        paidAt: NOW.toISOString(),
        receiptNo: 'PT-202612-0001',
        prevExpiresAt: null,
        newExpiresAt: '2027-01-15T16:59:59.000Z',
        confirmedById: actors.staffA.id,
        creditedToId: actors.staffA.id,
        commissionRate: 0,
      });
      expect(await prisma.customer.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
        expiresAt: new Date('2027-01-15T16:59:59.000Z'),
        firstActivatedAt: NOW,
        currentPlanId: plan.id,
        isTrial: false,
        maxDevices: 3,
      });
      expect((await prisma.discountCode.findFirstOrThrow()).usedCount).toBe(1);
      const logs = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
      expect(logs.map((log) => [log.action, log.customerId])).toEqual([
        [AuditAction.CUSTOMER_CREATE, created.id],
        [AuditAction.ORDER_CREATE, created.id],
        [AuditAction.ORDER_CONFIRM, created.id],
      ]);
      // Nhân viên xác nhận: Admin được báo.
      expect(
        await prisma.notification.count({
          where: { recipientId: actors.admin.id, orderId: created.order!.id },
        }),
      ).toBe(1);
    });

    it('takes a multipart body with nested fields and a receipt image', async () => {
      const plan = await monthPlan();
      await requireReceipt();
      const image = png(2048);

      const res = await asA()
        .post(CUSTOMERS_URL)
        .field('fullName', 'Khách multipart')
        .field('username', 'khach.multipart')
        .field('password', 'Mat-khau-1')
        .field('maxDevices', '2')
        .field('activation', 'ACTIVATE_NOW')
        .field('order[planId]', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .field('payment[paidAt]', '2026-12-15T01:00:00.000Z')
        .attach('receiptImage', image, { filename: 'bien-lai.png', contentType: 'image/png' });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: expect.anything(),
      });
      const created = res.body as CustomerCreateResult;
      expect(created).toMatchObject({
        username: 'khach.multipart',
        maxDevices: 3,
        status: CustomerStatus.ACTIVE,
      });
      expect(created.order).toMatchObject({
        status: 'COMPLETED',
        amountReceived: 500_000,
        paymentMethod: 'CASH',
        paidAt: '2026-12-15T01:00:00.000Z',
      });
      const stored = await prisma.order.findUniqueOrThrow({ where: { id: created.order!.id } });
      expect(stored.receiptImageKey).toMatch(/^receipts\/[0-9a-f-]{36}\.png$/);
      expect(await listFiles(uploadDir)).toEqual([stored.receiptImageKey]);
    });

    it('creates no customer, order, audit or file when the confirmation fails, and frees the username', async () => {
      const plan = await monthPlan();
      await requireReceipt();
      const before = await counts();
      const username = 'khach.loi.xac.nhan';

      const missing = await asA()
        .post(CUSTOMERS_URL)
        .send(
          body({
            username,
            activation: 'ACTIVATE_NOW',
            order: { planId: plan.id },
            payment: PAYMENT,
          }),
        );
      expect({ status: missing.status, body: missing.body as unknown }).toEqual({
        status: 422,
        body: apiError('RECEIPT_REQUIRED'),
      });

      // Ảnh hợp lệ nhưng ngày nhận sau hôm nay: ảnh đã ghi bị xóa.
      const future = await asA()
        .post(CUSTOMERS_URL)
        .field('fullName', 'Khách lỗi')
        .field('username', username)
        .field('password', 'Mat-khau-1')
        .field('activation', 'ACTIVATE_NOW')
        .field('order[planId]', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .field('payment[paidAt]', '2026-12-15T17:00:00.000Z')
        .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
      expect({ status: future.status, body: future.body as unknown }).toEqual({
        status: 400,
        body: apiError('VALIDATION_ERROR', {
          fields: [{ field: 'payment.paidAt', message: 'Ngày nhận không được sau hôm nay.' }],
        }),
      });

      expect(await counts()).toEqual(before);

      const ok = await asA()
        .post(CUSTOMERS_URL)
        .field('fullName', 'Khách lỗi')
        .field('username', username)
        .field('password', 'Mat-khau-1')
        .field('activation', 'ACTIVATE_NOW')
        .field('order[planId]', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
      expect({ status: ok.status, body: ok.body as unknown }).toEqual({
        status: 201,
        body: expect.objectContaining({
          username,
          order: expect.objectContaining({ status: 'COMPLETED' }),
        }),
      });
    });

    it.each([
      ['without activation', {}],
      ['with PENDING', { activation: 'PENDING' }],
    ])('answers 400 on receiptImage for a file %s, creating nothing', async (_name, extra) => {
      const plan = await monthPlan();
      const before = await counts();
      let req = asA()
        .post(CUSTOMERS_URL)
        .field('fullName', 'Khách có ảnh')
        .field('username', 'khach.co.anh')
        .field('password', 'Mat-khau-1');
      for (const [key, value] of Object.entries(extra)) {
        req = req.field(key, value);
      }
      if ('activation' in extra) {
        req = req.field('order[planId]', plan.id);
      }
      const res = await req.attach('receiptImage', png(), {
        filename: 'a.png',
        contentType: 'image/png',
      });

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: apiError('VALIDATION_ERROR', {
          fields: [{ field: 'receiptImage', message: 'Chỉ gửi ảnh biên lai khi xác nhận đã thu.' }],
        }),
      });
      expect(await counts()).toEqual(before);
    });

    it('answers 413 for a receipt image over 5 MB, creating nothing', async () => {
      const plan = await monthPlan();
      const before = await counts();
      const res = await asA()
        .post(CUSTOMERS_URL)
        .field('fullName', 'Khách ảnh lớn')
        .field('username', 'khach.anh.lon')
        .field('password', 'Mat-khau-1')
        .field('activation', 'ACTIVATE_NOW')
        .field('order[planId]', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .attach('receiptImage', png(5 * 1024 * 1024 + 1), {
          filename: 'a.png',
          contentType: 'image/png',
        });

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 413,
        body: apiError('PAYLOAD_TOO_LARGE'),
      });
      expect(await counts()).toEqual(before);
    });
  });

  describe('GET /customers', () => {
    beforeEach(async () => {
      await clearSales();
    });

    it('filters and counts each status like customerStatus(), trials expiring soon in both', async () => {
      const a = actors.staffA.id;
      const at = (date: string) => endOfVnDay(date);
      const fixtures: [string, Omit<CreateCustomerInput, 'ownerId'>][] = [
        ['pending', {}],
        ['expiredNow', { expiresAt: NOW }],
        ['expiredOld', { expiresAt: at('2026-12-10') }],
        ['soonToday', { expiresAt: at('2026-12-15') }],
        ['soonEdge', { expiresAt: at('2026-12-17') }],
        ['activeEdge', { expiresAt: at('2026-12-18') }],
        ['active', { expiresAt: at('2026-12-31') }],
        ['trialSoon', { expiresAt: at('2026-12-16'), isTrial: true }],
        ['trial', { expiresAt: at('2026-12-25'), isTrial: true }],
        ['trialExpired', { expiresAt: at('2026-12-14'), isTrial: true }],
        ['lockedExpired', { expiresAt: at('2026-12-10'), locked: true }],
        ['lockedActive', { expiresAt: at('2026-12-31'), locked: true }],
        ['deleted', { expiresAt: at('2026-12-31'), deletedAt: NOW }],
      ];
      for (const [fullName, input] of fixtures) {
        await customer({ ownerId: a, fullName, ...input });
      }
      const expected: Record<CustomerStatusFilter, string[]> = {
        ACTIVE: ['active', 'activeEdge'],
        TRIAL: ['trial', 'trialSoon'],
        EXPIRING_SOON: ['soonEdge', 'soonToday', 'trialSoon'],
        EXPIRED: ['expiredNow', 'expiredOld', 'trialExpired'],
        PENDING_PAYMENT: ['pending'],
        LOCKED: ['lockedActive', 'lockedExpired'],
      };

      const all = await listOf(asA(), { pageSize: '100' });
      const byName = new Map(all.items.map((item) => [item.fullName, item]));
      expect(all.total).toBe(12);
      expect(byName.has('deleted')).toBe(false);
      expect(
        ['soonToday', 'soonEdge', 'activeEdge', 'trialSoon', 'pending'].map((name) => [
          name,
          byName.get(name)?.status,
          byName.get(name)?.daysLeft,
        ]),
      ).toEqual([
        ['soonToday', CustomerStatus.EXPIRING_SOON, 0],
        ['soonEdge', CustomerStatus.EXPIRING_SOON, 2],
        ['activeEdge', CustomerStatus.ACTIVE, 3],
        ['trialSoon', CustomerStatus.EXPIRING_SOON, 1],
        ['pending', CustomerStatus.PENDING_PAYMENT, null],
      ]);
      expect(all.counts).toEqual({
        ALL: 12,
        ACTIVE: 2,
        TRIAL: 2,
        EXPIRING_SOON: 3,
        EXPIRED: 3,
        PENDING_PAYMENT: 1,
        LOCKED: 2,
      });

      for (const status of Object.values(CustomerStatusFilter)) {
        const list = await listOf(asA(), { status, pageSize: '100' });
        expect({ status, names: namesOf(list).sort() }).toEqual({
          status,
          names: expected[status].sort(),
        });
        expect(list.total).toBe(expected[status].length);
        expect(list.counts[status]).toBe(list.total);
        for (const item of list.items) {
          // Mỗi dòng mang trạng thái của customerStatus(); thẻ Dùng thử gồm cả khách thử sắp hết hạn.
          if (status === CustomerStatusFilter.TRIAL) {
            expect(item.isTrial).toBe(true);
            expect([CustomerStatus.TRIAL, CustomerStatus.EXPIRING_SOON]).toContain(item.status);
          } else {
            expect(item.status).toBe(status);
          }
        }
      }
    });

    describe('search, filters, sort and paging', () => {
      const code = (i: number) => `KH5000${String(i).padStart(2, '0')}`;
      let p1: string;
      let p2: string;

      beforeEach(async () => {
        [p1, p2] = (await Promise.all([createPlan(prisma), createPlan(prisma)])).map((p) => p.id);
        // 25 khách của hai nhân viên (lẻ: A, chẵn: B), hai gói, hạn 01/01 đến 20/01/2027;
        // 21–24 nằm sát ranh giới ngày VN của bộ lọc hạn, 25 chưa kích hoạt.
        const edges: Record<number, Date | null> = {
          21: new Date('2027-01-04T17:00:00.000Z'), // 05/01 00:00 VN
          22: new Date('2027-01-04T16:59:59.999Z'), // 04/01 23:59:59.999 VN
          23: new Date('2027-01-07T16:59:59.999Z'), // 07/01 23:59:59.999 VN
          24: new Date('2027-01-07T17:00:00.000Z'), // 08/01 00:00 VN
          25: null,
        };
        for (let i = 1; i <= 25; i += 1) {
          await customer({
            ownerId: i % 2 === 1 ? actors.staffA.id : actors.staffB.id,
            code: code(i),
            username: i === 4 ? 'zeta.four' : `user${i}`,
            fullName: i === 3 ? 'Trần Thị Hoa' : `Khách số ${i}`,
            phone: i === 5 ? '0988 777 666' : `0900 000 ${String(i).padStart(3, '0')}`,
            currentPlanId: i % 3 === 0 ? p1 : i % 3 === 1 ? p2 : null,
            expiresAt: i in edges ? edges[i]! : endOfVnDay(`2027-01-${String(i).padStart(2, '0')}`),
          });
        }
      });

      it.each<[string, Record<string, string>, string[]]>([
        ['an exact code', { q: code(7) }, [code(7)]],
        [
          'a lowercase partial code',
          { q: 'kh50001' },
          [10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(code),
        ],
        ['a name in another case', { q: 'hoa' }, [code(3)]],
        ['a username in another case', { q: 'ZETA' }, [code(4)]],
        ['part of a phone number', { q: '777 6' }, [code(5)]],
        ['a plan', { planId: '' }, [3, 6, 9, 12, 15, 18, 21, 24].map(code)],
        ['an owner', { ownerId: '' }, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24].map(code)],
        [
          'an expiry range, both VN days included',
          { expiresFrom: '2027-01-05', expiresTo: '2027-01-07' },
          [5, 6, 7, 21, 23].map(code),
        ],
        ['an owner and a plan together', { ownerId: '', planId: '' }, [6, 12, 18, 24].map(code)],
      ])('finds by %s', async (_name, query, codes) => {
        // Id của gói, nhân viên chỉ có lúc chạy: `''` trong bảng được thay bằng id thật.
        const resolved: Record<string, string> = { ...query, sort: 'code:asc', pageSize: '100' };
        if ('planId' in query) resolved.planId = p1;
        if ('ownerId' in query) resolved.ownerId = actors.staffB.id;
        const list = await listOf(asAdmin(), resolved);
        expect(list.items.map((item) => item.code)).toEqual(codes);
        expect(list.total).toBe(codes.length);
      });

      it('puts customers without expiry last whichever way it sorts by expiry', async () => {
        const asc = await listOf(asAdmin(), { sort: 'expiresAt:asc', pageSize: '100' });
        const times = asc.items.map((item) => item.expiresAt);
        expect(times.at(-1)).toBeNull();
        const dated = times.slice(0, -1) as string[];
        expect(dated).toEqual([...dated].sort());
        expect(asc.items[0]!.code).toBe(code(1));

        const desc = await listOf(asAdmin(), { sort: 'expiresAt:desc', pageSize: '100' });
        expect(desc.items.at(-1)!.expiresAt).toBeNull();
        expect(desc.items[0]!.code).toBe(code(20));
      });

      it('pages on the server and counts every match in total', async () => {
        const list = await listOf(asAdmin(), { sort: 'code:asc', page: '2', pageSize: '10' });
        expect(list).toMatchObject({ total: 25, page: 2, pageSize: 10 });
        expect(list.items.map((item) => item.code)).toEqual(
          [11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(code),
        );
        // Số đếm chỉ theo phạm vi, không theo trang hay bộ lọc.
        expect(list.counts.ALL).toBe(25);
        const filtered = await listOf(asAdmin(), { q: code(7) });
        expect(filtered.counts.ALL).toBe(25);
      });

      it.each<[string, Record<string, string>, string]>([
        ['an unknown sort', { sort: 'passwordHash:asc' }, 'sort'],
        ['pageSize over 100', { pageSize: '101' }, 'pageSize'],
        [
          'expiresFrom after expiresTo',
          { expiresFrom: '2027-01-08', expiresTo: '2027-01-07' },
          'expiresTo',
        ],
        ['an unknown status', { status: 'DELETED' }, 'status'],
      ])('answers 400 VALIDATION_ERROR for %s', async (_name, query, field) => {
        const res = await asAdmin().get(CUSTOMERS_URL).query(query).expect(400);
        expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
        expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      });
    });

    it('matches % and _ literally', async () => {
      const a = actors.staffA.id;
      await customer({ ownerId: a, username: 'a_b', fullName: 'Có gạch dưới' });
      await customer({ ownerId: a, username: 'axb', fullName: 'Không gạch' });
      await customer({ ownerId: a, username: 'phantram', fullName: 'Giảm 50% phí' });
      await customer({ ownerId: a, username: 'khongphantram', fullName: 'Giảm 50 phí' });
      await customer({ ownerId: a, username: 'nguoc', fullName: 'Dấu \\ ngược' });

      expect(namesOf(await listOf(asA(), { q: '_' }))).toEqual(['Có gạch dưới']);
      expect(namesOf(await listOf(asA(), { q: '%' }))).toEqual(['Giảm 50% phí']);
      expect(namesOf(await listOf(asA(), { q: '0%' }))).toEqual(['Giảm 50% phí']);
      expect(namesOf(await listOf(asA(), { q: '\\' }))).toEqual(['Dấu \\ ngược']);
    });

    it('never shows STAFF B a customer of A, in the list, the search or the counts', async () => {
      const ofA = await customer({
        ownerId: actors.staffA.id,
        code: 'KH700001',
        username: 'rieng.a',
        fullName: 'Rieng cua A',
      });
      await customer({
        ownerId: actors.staffB.id,
        code: 'KH700002',
        username: 'cua.b',
        fullName: 'Khach cua B',
      });
      const onlyB = { ALL: 1, PENDING_PAYMENT: 1, ACTIVE: 0, TRIAL: 0, EXPIRING_SOON: 0 };

      const list = await listOf(asB());
      expect(list.items.map((item) => item.code)).toEqual(['KH700002']);
      expect(list.counts).toMatchObject(onlyB);
      for (const q of [ofA.code, 'Rieng', ofA.username]) {
        const found = await listOf(asB(), { q });
        expect({ q, items: found.items, total: found.total }).toEqual({ q, items: [], total: 0 });
        expect(found.counts).toMatchObject(onlyB);
      }
      // STAFF gửi ownerId của A: bị bỏ qua, vẫn chỉ khách của B.
      const owned = await listOf(asB(), { ownerId: actors.staffA.id });
      expect(owned.items.map((item) => item.code)).toEqual(['KH700002']);
      expect(owned.items[0]).not.toHaveProperty('createdBy');
      expect(owned.items[0]).not.toHaveProperty('owner');
    });

    it('gives ADMIN every live customer with creator, owner and active devices', async () => {
      const plan = await createPlan(prisma, { name: 'Gói 1 tháng' });
      const ofA = await customer({
        ownerId: actors.staffA.id,
        createdById: actors.admin.id,
        fullName: 'Khách của A',
        currentPlanId: plan.id,
        expiresAt: endOfVnDay('2026-12-25'),
        maxDevices: 2,
        lastLoginAt: new Date('2026-12-14T03:00:00.000Z'),
      });
      await customer({ ownerId: actors.staffB.id, fullName: 'Khách của B' });
      await customer({ ownerId: actors.admin.id, fullName: 'Khách của Admin' });
      await customer({ ownerId: actors.staffB.id, fullName: 'Khách đã xóa', deletedAt: NOW });
      await prisma.device.createMany({
        data: [
          { customerId: ofA.id, fingerprintHash: 'f'.repeat(64), name: 'Máy 1' },
          { customerId: ofA.id, fingerprintHash: 'e'.repeat(64), name: 'Máy 2', revokedAt: NOW },
        ],
      });

      const list = await listOf(asAdmin(), { sort: 'fullName:asc' });
      expect(namesOf(list)).toEqual(['Khách của A', 'Khách của Admin', 'Khách của B']);
      expect(list.items[0]).toStrictEqual({
        id: ofA.id,
        code: ofA.code,
        username: ofA.username,
        fullName: 'Khách của A',
        phone: null,
        email: null,
        plan: { id: plan.id, name: 'Gói 1 tháng' },
        expiresAt: '2026-12-25T16:59:59.000Z',
        daysLeft: 10,
        status: CustomerStatus.ACTIVE,
        isTrial: false,
        maxDevices: 2,
        activeDevices: 1,
        lastLoginAt: '2026-12-14T03:00:00.000Z',
        createdAt: ofA.createdAt.toISOString(),
        createdBy: { id: actors.admin.id, fullName: actors.admin.fullName },
        owner: { id: actors.staffA.id, fullName: actors.staffA.fullName },
      });
      const person = { id: expect.any(String) as string, fullName: expect.any(String) as string };
      for (const item of list.items) {
        expect(item.createdBy).toEqual(person);
        expect(item.owner).toEqual(person);
      }

      const ofB = await listOf(asAdmin(), { ownerId: actors.staffB.id });
      expect(namesOf(ofB)).toEqual(['Khách của B']);
      expect(ofB.items[0]!.owner).toEqual({
        id: actors.staffB.id,
        fullName: actors.staffB.fullName,
      });
    });
  });
});
