import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  ERROR_MESSAGES,
  formatVnd,
  type OrderConfirmPreview,
  type OrderItem,
  type StaffItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  AdminRole,
  type Customer,
  DiscountType,
  DurationUnit,
  OrderStatus,
  type Plan,
} from '../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../src/modules/settings/defaults';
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
 * Xác nhận đã thu (Story 2.9): `POST /orders/:id/confirm`, `POST /orders?confirm=true` (Gia hạn
 * nhanh), `GET /orders/:id/confirm-preview`. Đồng hồ giả đứng yên ở NOW; ảnh biên lai lưu dưới một
 * `UPLOAD_DIR` tạm riêng của file này.
 */

const ORDERS_URL = '/api/admin/orders';
const CONFIRM_NOW_URL = `${ORDERS_URL}?confirm=true`;
const confirmUrl = (id: string) => `${ORDERS_URL}/${id}/confirm`;
const previewUrl = (id: string) => `${ORDERS_URL}/${id}/confirm-preview`;
const LICENSE_SETTINGS_URL = '/api/admin/settings/license';

/** 08/01/2027 12:00 giờ VN (TCCN 1: "hôm nay 08/01"). */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 10/02/2027 23:59:59 giờ VN. */
const FEB_10_END = '2027-02-10T16:59:59.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;
const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;
const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

function validationError(field: string, message: string) {
  return apiError('VALIDATION_ERROR', { fields: [{ field, message }] });
}

/** Ảnh PNG giả (đúng magic bytes) dài `size` byte. */
function png(size = 64): Buffer {
  const data = Buffer.alloc(size, 5);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  return data;
}

/** Ảnh WebP giả (`RIFF` … `WEBP`) dài `size` byte. */
function webp(size: number): Buffer {
  const data = Buffer.alloc(size, 9);
  Buffer.from('RIFF', 'latin1').copy(data, 0);
  data.writeUInt32LE(size - 8, 4);
  Buffer.from('WEBPVP8 ', 'latin1').copy(data, 8);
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

describe('Order confirmation (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let uploadDir: string;
  /** Gói 1 tháng 500.000 ₫, 1 máy, đang bán. */
  let plan: Plan;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-orders-confirm-e2e-'));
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
    await prisma.adminUser.updateMany({
      where: { id: { in: [actors.staffA.id, actors.admin.id] } },
      data: { commissionRate: 0 },
    });
    await rm(join(uploadDir, 'receipts'), { recursive: true, force: true });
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
  function setNow(date: Date): void {
    clock.advance(date.getTime() - clock.now().getTime());
  }
  const customerOfA = (input: Partial<CreateCustomerInput> = {}) =>
    createCustomer(prisma, { ownerId: actors.staffA.id, ...input });
  /** Khách của A còn hạn tới 10/01/2027, đã kích hoạt từ trước. */
  const renewingCustomer = (input: Partial<CreateCustomerInput> = {}) =>
    customerOfA({
      expiresAt: JAN_10_END,
      firstActivatedAt: new Date('2026-12-10T03:00:00.000Z'),
      ...input,
    });
  const customerRow = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
  const orderRow = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

  async function requireReceipt(): Promise<void> {
    await asAdmin()
      .put(LICENSE_SETTINGS_URL)
      .send({ ...SETTING_DEFAULTS.license, requireReceiptImage: true })
      .expect(200);
  }

  /** Tạo đơn chờ qua API (người gọi là người tạo đơn). */
  async function pendingOrder(
    client: ScopeClient,
    customer: Pick<Customer, 'id'>,
    terms: object = { planId: plan.id },
  ): Promise<OrderItem> {
    const res = await client.post(ORDERS_URL).send({ customerId: customer.id, ...terms });
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: expect.anything(),
    });
    return res.body as OrderItem;
  }

  async function confirmOk(
    client: ScopeClient,
    id: string,
    body: object = PAYMENT,
  ): Promise<OrderItem> {
    const res = await client.post(confirmUrl(id)).send(body);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as OrderItem;
  }

  /** Số dòng của mọi bảng trong schema `public`. */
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

  /** Mọi thứ có thể đổi khi xác nhận: đơn, khách, số dòng các bảng, file đã lưu. */
  async function snapshot(orderId: string, customerId: string) {
    return {
      order: await orderRow(orderId),
      customer: await customerRow(customerId),
      rows: await rowCounts(),
      files: await listFiles(uploadDir),
    };
  }

  it('requires a signed-in user', async () => {
    const order = await pendingOrder(asA(), await renewingCustomer());
    const server = app.getHttpServer();
    await request(server).post(confirmUrl(order.id)).send(PAYMENT).expect(401);
    await request(server).get(previewUrl(order.id)).expect(401);
    expect((await orderRow(order.id)).status).toBe(OrderStatus.PENDING);
  });

  describe('POST /orders/:id/confirm', () => {
    it('completes a renewal 10/01 → 10/02 from multipart and snapshots the customer (TCCN 1)', async () => {
      const customer = await renewingCustomer({ isTrial: true, maxDevices: 1 });
      const order = await pendingOrder(asA(), customer);
      const before = await customerRow(customer.id);
      await prisma.auditLog.deleteMany();

      const res = await asA()
        .post(confirmUrl(order.id))
        .field('amountReceived', '450000')
        .field('paidAt', '2027-01-08T02:30:00.000Z')
        .field('paymentMethod', 'BANK_TRANSFER');
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 200,
        body: expect.anything(),
      });

      expect(res.body).toStrictEqual({
        ...order,
        status: 'COMPLETED',
        amountReceived: 450_000,
        paymentMethod: 'BANK_TRANSFER',
        paidAt: '2027-01-08T02:30:00.000Z',
        receiptNo: 'PT-202701-0001',
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: FEB_10_END,
        confirmedById: actors.staffA.id,
        creditedToId: actors.staffA.id,
        commissionRate: 0,
      });
      const stored = await orderRow(order.id);
      expect(stored.prevState).toEqual({
        expiresAt: before.expiresAt!.toISOString(),
        isTrial: true,
        currentPlanId: null,
        maxDevices: 1,
        firstActivatedAt: before.firstActivatedAt!.toISOString(),
      });
      expect(stored.receiptImageKey).toBeNull();
      expect(await customerRow(customer.id)).toEqual({
        ...before,
        expiresAt: new Date(FEB_10_END),
        isTrial: false,
        currentPlanId: plan.id,
        updatedAt: expect.any(Date) as Date,
      });
      expect(await prisma.counter.findMany()).toEqual([{ key: 'receipt:202701', value: 1 }]);

      const logs = await prisma.auditLog.findMany();
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.ORDER_CONFIRM,
        entityType: AuditEntityType.ORDER,
        entityId: order.id,
        customerId: customer.id,
        actorId: actors.staffA.id,
        before: { status: 'PENDING', customer: stored.prevState },
        after: {
          status: 'COMPLETED',
          receiptNo: 'PT-202701-0001',
          customer: { expiresAt: FEB_10_END, isTrial: false, currentPlanId: plan.id },
        },
      });
    });

    it('takes a JSON body and pays at now without paidAt', async () => {
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer);

      const item = await confirmOk(asA(), order.id.toUpperCase(), {
        amountReceived: 500_000,
        paymentMethod: 'CASH',
      });

      expect(item).toMatchObject({
        status: 'COMPLETED',
        amountReceived: 500_000,
        paymentMethod: 'CASH',
        paidAt: NOW.toISOString(),
      });
    });

    it.each<[string, (req: request.Test) => request.Test, string, string]>([
      [
        'a missing amount',
        (req) => req.send({ paymentMethod: 'CASH' }),
        'amountReceived',
        'Nhập số tiền thực nhận.',
      ],
      [
        'a negative amount',
        (req) => req.send({ ...PAYMENT, amountReceived: -1 }),
        'amountReceived',
        'Số tiền thực nhận phải là số nguyên VND từ 0 đến 1.000.000.000.',
      ],
      [
        'a text amount in multipart',
        (req) => req.field('amountReceived', 'abc').field('paymentMethod', 'CASH'),
        'amountReceived',
        'Số tiền thực nhận phải là số nguyên VND từ 0 đến 1.000.000.000.',
      ],
      [
        'an unknown method',
        (req) => req.send({ ...PAYMENT, paymentMethod: 'CARD' }),
        'paymentMethod',
        'Chọn phương thức: chuyển khoản hoặc tiền mặt.',
      ],
      [
        'a malformed paidAt',
        (req) => req.send({ ...PAYMENT, paidAt: '08/01/2027' }),
        'paidAt',
        'Ngày nhận không hợp lệ.',
      ],
      [
        'a paidAt after today (VN)',
        // 09/01/2027 00:00 giờ VN.
        (req) => req.send({ ...PAYMENT, paidAt: '2027-01-08T17:00:00.000Z' }),
        'paidAt',
        'Ngày nhận không được sau hôm nay.',
      ],
    ])('answers 400 for %s, changing nothing', async (_name, send, field, message) => {
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer);
      const before = await snapshot(order.id, customer.id);

      const res = await send(asA().post(confirmUrl(order.id)));

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError(field, message),
      });
      expect(await snapshot(order.id, customer.id)).toEqual(before);
    });

    it('accepts paidAt at 23:59:59 today (VN)', async () => {
      const order = await pendingOrder(asA(), await renewingCustomer());
      const item = await confirmOk(asA(), order.id, {
        ...PAYMENT,
        paidAt: '2027-01-08T23:59:59+07:00',
      });
      expect(item.paidAt).toBe('2027-01-08T16:59:59.000Z');

      // Cả mili giây cuối của ngày vẫn là hôm nay.
      const last = await pendingOrder(asA(), await renewingCustomer());
      const lastItem = await confirmOk(asA(), last.id, {
        ...PAYMENT,
        paidAt: '2027-01-08T23:59:59.999+07:00',
      });
      expect(lastItem.paidAt).toBe('2027-01-08T16:59:59.999Z');
    });

    it('checks the body before the id, then answers 404 for a malformed id', async () => {
      const bad = await asA().post(confirmUrl('khong-phai-uuid')).send({});
      expect(bad.status).toBe(400);
      const res = await asA().post(confirmUrl('khong-phai-uuid')).send(PAYMENT);
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 404,
        body: apiError('NOT_FOUND'),
      });
    });

    it.each([OrderStatus.COMPLETED, OrderStatus.CANCELLED])(
      'answers 409 ORDER_NOT_PENDING for a %s order, changing nothing',
      async (status) => {
        const customer = await renewingCustomer();
        const order = await createOrder(prisma, {
          customerId: customer.id,
          createdById: actors.staffA.id,
          status,
        });
        const before = await snapshot(order.id, customer.id);

        const res = await asAdmin().post(confirmUrl(order.id)).send(PAYMENT);
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 409,
          body: apiError('ORDER_NOT_PENDING'),
        });
        expect(await snapshot(order.id, customer.id)).toEqual(before);
      },
    );

    describe('receipt images (TCCN 2)', () => {
      let customer: Customer;
      let order: OrderItem;
      let before: Awaited<ReturnType<typeof snapshot>>;

      beforeEach(async () => {
        await requireReceipt();
        customer = await renewingCustomer();
        order = await pendingOrder(asA(), customer);
        before = await snapshot(order.id, customer.id);
      });

      const multipart = () =>
        asA()
          .post(confirmUrl(order.id))
          .field('amountReceived', '450000')
          .field('paymentMethod', 'BANK_TRANSFER');

      it('answers 422 RECEIPT_REQUIRED without an image', async () => {
        const res = await multipart();
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 422,
          body: apiError('RECEIPT_REQUIRED'),
        });
        expect(await snapshot(order.id, customer.id)).toEqual(before);
      });

      it('stores a 1 MB WebP under receipts/<uuid>.webp with the same bytes', async () => {
        const image = webp(1024 * 1024);
        const res = await multipart().attach('receiptImage', image, {
          filename: 'bien-lai.webp',
          contentType: 'image/webp',
        });
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 200,
          body: expect.objectContaining({ status: 'COMPLETED' }),
        });
        expect(res.body).not.toHaveProperty('receiptImageKey');

        const stored = await orderRow(order.id);
        expect(stored.receiptImageKey).toMatch(/^receipts\/[0-9a-f-]{36}\.webp$/);
        expect(await listFiles(uploadDir)).toEqual([stored.receiptImageKey]);
        expect(await readFile(join(uploadDir, stored.receiptImageKey!))).toEqual(image);
      });

      it('answers 413 for an image over 5 MB', async () => {
        const res = await multipart().attach('receiptImage', png(RECEIPT_MAX_BYTES + 1), {
          filename: 'lon.png',
          contentType: 'image/png',
        });
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 413,
          body: apiError('PAYLOAD_TOO_LARGE'),
        });
        expect(await snapshot(order.id, customer.id)).toEqual(before);
      });

      it('answers 400 on receiptImage for a text file named .png', async () => {
        const res = await multipart().attach('receiptImage', Buffer.from('khong phai anh'), {
          filename: 'bien-lai.png',
          contentType: 'image/png',
        });
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 400,
          body: validationError('receiptImage', 'Ảnh biên lai chỉ nhận JPEG, PNG hoặc WebP.'),
        });
        expect(await snapshot(order.id, customer.id)).toEqual(before);
      });

      it('removes the stored image when a later check fails (paidAt after today)', async () => {
        const res = await multipart()
          .field('paidAt', '2027-01-09T00:00:00+07:00')
          .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
        expect(res.status).toBe(400);
        expect(await snapshot(order.id, customer.id)).toEqual(before);
      });
    });

    it('lets exactly one of two concurrent confirmations of an order through (TCCN 3)', async () => {
      for (let round = 0; round < 5; round += 1) {
        const customer = await renewingCustomer();
        const order = await pendingOrder(asA(), customer);

        const responses = await Promise.all([
          asA().post(confirmUrl(order.id)).send(PAYMENT),
          asAdmin().post(confirmUrl(order.id)).send(PAYMENT),
        ]);

        expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
        const conflict = responses.find((res) => res.status === 409)!;
        expect(conflict.body).toEqual(apiError('ORDER_NOT_PENDING'));
        // Hạn chỉ cộng một lần, đơn có một số phiếu thu.
        expect((await customerRow(customer.id)).expiresAt).toEqual(new Date(FEB_10_END));
        const stored = await orderRow(order.id);
        expect(stored.receiptNo).toBe(`PT-202701-${String(round + 1).padStart(4, '0')}`);
        expect(
          await prisma.auditLog.count({
            where: { action: AuditAction.ORDER_CONFIRM, entityId: order.id },
          }),
        ).toBe(1);
      }
      expect(await prisma.counter.findMany()).toEqual([{ key: 'receipt:202701', value: 5 }]);
    });

    it('adds both months when two orders of a customer are confirmed at once (TCCN 4)', async () => {
      for (let round = 0; round < 5; round += 1) {
        const customer = await renewingCustomer();
        const first = await pendingOrder(asA(), customer);
        const second = await pendingOrder(asA(), customer);

        const responses = await Promise.all([
          asA().post(confirmUrl(first.id)).send(PAYMENT),
          asAdmin().post(confirmUrl(second.id)).send(PAYMENT),
        ]);

        expect(responses.map((res) => res.status)).toEqual([200, 200]);
        // 10/01 + 1 tháng + 1 tháng = 10/03/2027 23:59:59 giờ VN.
        expect((await customerRow(customer.id)).expiresAt).toEqual(
          new Date('2027-03-10T16:59:59.000Z'),
        );
        const items = responses.map((res) => res.body as OrderItem);
        expect(new Set(items.map((item) => item.receiptNo)).size).toBe(2);
        // Một đơn cộng từ 10/01, đơn kia cộng tiếp từ hạn mới của đơn đầu.
        expect(items.map((item) => item.newExpiresAt).sort()).toEqual([
          FEB_10_END,
          '2027-03-10T16:59:59.000Z',
        ]);
      }
    });

    it('never renews by itself while the order waits (TCCN 7)', async () => {
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer);
      const before = { customer: await customerRow(customer.id), order: await orderRow(order.id) };
      const active = await asA().get(`/api/admin/customers/${customer.id}`).expect(200);
      expect((active.body as { status: string }).status).not.toBe('EXPIRED');

      // 30 ngày sau (07/02/2027): hạn 10/01 đã qua, đơn vẫn chờ, không có gì tự gia hạn.
      setNow(new Date(NOW.getTime() + 30 * DAY_MS));

      expect(await customerRow(customer.id)).toEqual(before.customer);
      expect(await orderRow(order.id)).toEqual(before.order);
      const res = await asA().get(`/api/admin/customers/${customer.id}`).expect(200);
      expect((res.body as { status: string }).status).toBe('EXPIRED');
    });

    it('notifies each active ADMIN once when STAFF confirms, nobody when ADMIN does (TCCN 8)', async () => {
      const [secondAdmin, inactiveAdmin, deletedAdmin] = await Promise.all([
        createAdminUser(prisma, { username: 'confirm.admin.2', role: AdminRole.ADMIN }),
        createAdminUser(prisma, {
          username: 'confirm.admin.off',
          role: AdminRole.ADMIN,
          isActive: false,
        }),
        createAdminUser(prisma, {
          username: 'confirm.admin.gone',
          role: AdminRole.ADMIN,
          deletedAt: NOW,
        }),
      ]);
      try {
        const customer = await renewingCustomer({ fullName: 'Nguyễn Văn B', code: 'KH000123' });
        const d1 = await pendingOrder(asA(), customer);
        const d2 = await pendingOrder(asA(), customer);

        await confirmOk(asA(), d1.id);
        await confirmOk(asAdmin(), d2.id);

        const notes = await prisma.notification.findMany({ orderBy: { recipientId: 'asc' } });
        expect(notes.map((note) => note.recipientId).sort()).toEqual(
          [actors.admin.id, secondAdmin.id].sort(),
        );
        for (const note of notes) {
          expect(note).toMatchObject({
            type: 'ORDER_COMPLETED_BY_STAFF',
            orderId: d1.id,
            customerId: customer.id,
            dedupeKey: `ORDER_COMPLETED_BY_STAFF:${d1.id}`,
            title: 'Nhân viên xác nhận đã thu',
            body: `Nhân viên A đã xác nhận thu ${formatVnd(450_000)} của khách Nguyễn Văn B (KH000123), đơn ${d1.transferCode}.`,
            readAt: null,
          });
        }
        expect(
          await prisma.notification.count({
            where: { recipientId: { in: [inactiveAdmin.id, deletedAdmin.id] } },
          }),
        ).toBe(0);
        expect(await prisma.notification.count({ where: { orderId: d2.id } })).toBe(0);
      } finally {
        await prisma.notification.deleteMany();
        await prisma.adminUser.deleteMany({
          where: { id: { in: [secondAdmin.id, inactiveAdmin.id, deletedAdmin.id] } },
        });
      }
    });

    it('credits A with the rate at confirmation, kept after the rate changes (TCCN 9)', async () => {
      await prisma.adminUser.update({
        where: { id: actors.staffA.id },
        data: { commissionRate: 10 },
      });
      const customer = await renewingCustomer();
      const d1 = await pendingOrder(asA(), customer);
      const d2 = await pendingOrder(asA(), customer);

      const first = await confirmOk(asA(), d1.id, { ...PAYMENT, amountReceived: 450_000 });
      const second = await confirmOk(asAdmin(), d2.id, { ...PAYMENT, amountReceived: 500_000 });
      expect(first).toMatchObject({
        creditedToId: actors.staffA.id,
        commissionRate: 10,
        confirmedById: actors.staffA.id,
      });
      expect(second).toMatchObject({
        creditedToId: actors.staffA.id,
        commissionRate: 10,
        confirmedById: actors.admin.id,
      });

      await asAdmin()
        .patch(`/api/admin/staff/${actors.staffA.id}`)
        .send({ commissionRate: 15 })
        .expect(200);

      for (const id of [d1.id, d2.id]) {
        const stored = await orderRow(id);
        expect(stored.creditedToId).toBe(actors.staffA.id);
        expect(Number(stored.commissionRate)).toBe(10);
      }
      const staff = await asAdmin().get('/api/admin/staff').expect(200);
      const a = (staff.body as { items: StaffItem[] }).items.find(
        (item) => item.id === actors.staffA.id,
      );
      expect(a).toMatchObject({ commissionRate: 15, monthOrderCount: 2, monthRevenue: 950_000 });
    });

    it('keeps the credited person and rate out of the customer audit STAFF reads (FR-106)', async () => {
      await prisma.adminUser.update({
        where: { id: actors.admin.id },
        data: { commissionRate: 7 },
      });
      const customer = await renewingCustomer();
      // ADMIN tạo và xác nhận: đơn tính cho ADMIN, khách vẫn của A.
      const order = await pendingOrder(asAdmin(), customer);
      const item = await confirmOk(asAdmin(), order.id);
      expect(item).toMatchObject({ creditedToId: actors.admin.id, commissionRate: 7 });

      const res = await asA().get(`/api/admin/customers/${customer.id}/audit`).expect(200);
      const logs = (res.body as { items: AuditLogItem[] }).items;
      const confirmed = logs.find((log) => log.action === AuditAction.ORDER_CONFIRM);
      expect(confirmed?.after).toMatchObject({ status: 'COMPLETED', receiptNo: 'PT-202701-0001' });
      expect(confirmed?.after).not.toHaveProperty('creditedToId');
      expect(confirmed?.after).not.toHaveProperty('commissionRate');
    });

    it('rolls back and keeps no file when the code has no use left (TCCN 10)', async () => {
      const code = await createDiscountCode(prisma, {
        code: 'MOTLAN',
        type: DiscountType.FIXED,
        value: 50_000,
        maxUses: 1,
      });
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer, {
        planId: plan.id,
        discountCode: 'MOTLAN',
      });
      // Lượt cuối đã được dùng bởi đơn khác sau khi đơn này được tạo.
      await prisma.discountCode.update({ where: { id: code.id }, data: { usedCount: 1 } });
      const before = await snapshot(order.id, customer.id);

      const res = await asA()
        .post(confirmUrl(order.id))
        .field('amountReceived', '450000')
        .field('paymentMethod', 'BANK_TRANSFER')
        .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 422,
        body: apiError('DISCOUNT_EXHAUSTED'),
      });
      expect(await snapshot(order.id, customer.id)).toEqual(before);
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: code.id } })).usedCount,
      ).toBe(1);
    });

    it('raises the device count to the plan only, never lowers it (TCCN 11)', async () => {
      const [twoDevices, tenDevices] = await Promise.all([
        createPlan(prisma, { name: 'Gói 2 máy', maxDevices: 2 }),
        createPlan(prisma, { name: 'Gói 10 máy', maxDevices: 10 }),
      ]);
      const customer = await renewingCustomer({ maxDevices: 5 });

      await confirmOk(asA(), (await pendingOrder(asA(), customer, { planId: twoDevices.id })).id);
      expect((await customerRow(customer.id)).maxDevices).toBe(5);

      await confirmOk(asA(), (await pendingOrder(asA(), customer, { planId: tenDevices.id })).id);
      expect((await customerRow(customer.id)).maxDevices).toBe(10);

      const manual = await pendingOrder(asA(), customer, {
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
      });
      await confirmOk(asA(), manual.id);
      expect(await customerRow(customer.id)).toMatchObject({ maxDevices: 10, currentPlanId: null });
    });

    it('confirms an order whose code was later disabled and ended, but not an exhausted one (TCCN 12)', async () => {
      const [ended, limited] = await Promise.all([
        createDiscountCode(prisma, { code: 'TAT', type: DiscountType.FIXED, value: 50_000 }),
        createDiscountCode(prisma, {
          code: 'HETLUOT',
          type: DiscountType.FIXED,
          value: 50_000,
          maxUses: 3,
        }),
      ]);
      const customer = await renewingCustomer();
      const d1 = await pendingOrder(asA(), customer, { planId: plan.id, discountCode: 'TAT' });
      const d2 = await pendingOrder(asA(), customer, { planId: plan.id, discountCode: 'HETLUOT' });
      await prisma.discountCode.update({
        where: { id: ended.id },
        data: { isActive: false, endsAt: new Date(NOW.getTime() - DAY_MS) },
      });
      await prisma.discountCode.update({ where: { id: limited.id }, data: { usedCount: 3 } });

      await confirmOk(asA(), d1.id);
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: ended.id } })).usedCount,
      ).toBe(1);

      const res = await asA().post(confirmUrl(d2.id)).send(PAYMENT);
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 422,
        body: apiError('DISCOUNT_EXHAUSTED'),
      });
      expect((await orderRow(d2.id)).status).toBe(OrderStatus.PENDING);
      expect(
        (await prisma.discountCode.findUniqueOrThrow({ where: { id: limited.id } })).usedCount,
      ).toBe(3);
    });

    it('answers 404 to STAFF B for an order of A, changing nothing (TCCN 13)', async () => {
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer);
      const before = await snapshot(order.id, customer.id);

      const res = await asB().post(confirmUrl(order.id)).send(PAYMENT);
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 404,
        body: apiError('NOT_FOUND'),
      });
      expect(await snapshot(order.id, customer.id)).toEqual(before);
    });
  });

  describe('POST /orders?confirm=true (TCCN 5)', () => {
    it('creates and confirms in one request from JSON, auditing ORDER_CREATE then ORDER_CONFIRM', async () => {
      const customer = await renewingCustomer();
      await prisma.auditLog.deleteMany();

      const res = await asA()
        .post(CONFIRM_NOW_URL)
        .send({ customerId: customer.id, planId: plan.id, payment: PAYMENT });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: expect.anything(),
      });
      const item = res.body as OrderItem;
      expect(item).toMatchObject({
        customerId: customer.id,
        type: 'RENEWAL',
        status: 'COMPLETED',
        amountDue: 500_000,
        amountReceived: 450_000,
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: FEB_10_END,
        receiptNo: 'PT-202701-0001',
        createdById: actors.staffA.id,
        confirmedById: actors.staffA.id,
      });
      expect((await customerRow(customer.id)).expiresAt).toEqual(new Date(FEB_10_END));
      const logs = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
      expect(logs.map((log) => [log.action, log.entityId, log.customerId])).toEqual([
        [AuditAction.ORDER_CREATE, item.id, customer.id],
        [AuditAction.ORDER_CONFIRM, item.id, customer.id],
      ]);
    });

    it('takes multipart nested payment fields with a receipt image', async () => {
      await requireReceipt();
      const customer = await renewingCustomer();
      const res = await asA()
        .post(CONFIRM_NOW_URL)
        .field('customerId', customer.id)
        .field('planId', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .field('payment[paidAt]', '2027-01-08T01:00:00.000Z')
        .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 201,
        body: expect.objectContaining({
          status: 'COMPLETED',
          amountReceived: 500_000,
          paymentMethod: 'CASH',
          paidAt: '2027-01-08T01:00:00.000Z',
        }),
      });
      const stored = await orderRow((res.body as OrderItem).id);
      expect(await listFiles(uploadDir)).toEqual([stored.receiptImageKey]);
    });

    it('keeps no order and no file when the confirmation part fails', async () => {
      await requireReceipt();
      const customer = await renewingCustomer();
      const before = { rows: await rowCounts(), files: await listFiles(uploadDir) };

      const missing = await asA()
        .post(CONFIRM_NOW_URL)
        .send({ customerId: customer.id, planId: plan.id, payment: PAYMENT });
      expect({ status: missing.status, body: missing.body as unknown }).toEqual({
        status: 422,
        body: apiError('RECEIPT_REQUIRED'),
      });

      const future = await asA()
        .post(CONFIRM_NOW_URL)
        .field('customerId', customer.id)
        .field('planId', plan.id)
        .field('payment[amountReceived]', '500000')
        .field('payment[paymentMethod]', 'CASH')
        .field('payment[paidAt]', '2027-01-09T00:00:00+07:00')
        .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
      expect({ status: future.status, body: future.body as unknown }).toEqual({
        status: 400,
        body: validationError('payment.paidAt', 'Ngày nhận không được sau hôm nay.'),
      });

      expect({ rows: await rowCounts(), files: await listFiles(uploadDir) }).toEqual(before);
    });

    it.each<[string, string, 'json-payment' | 'json' | 'multipart-image', string, string]>([
      [
        'confirm=true without payment',
        CONFIRM_NOW_URL,
        'json',
        'payment',
        'Nhập thông tin đã thu.',
      ],
      [
        'payment without confirm',
        ORDERS_URL,
        'json-payment',
        'payment',
        'Chỉ gửi thông tin đã thu khi xác nhận ngay.',
      ],
      [
        'payment with confirm=false',
        `${ORDERS_URL}?confirm=false`,
        'json-payment',
        'payment',
        'Chỉ gửi thông tin đã thu khi xác nhận ngay.',
      ],
      [
        'a receipt image without confirm',
        ORDERS_URL,
        'multipart-image',
        'receiptImage',
        'Chỉ gửi ảnh biên lai khi xác nhận đã thu.',
      ],
      [
        'confirm=yes',
        `${ORDERS_URL}?confirm=yes`,
        'json-payment',
        'confirm',
        'confirm chỉ nhận true hoặc false.',
      ],
    ])('answers 400 for %s, creating nothing', async (_name, url, shape, field, message) => {
      const customer = await renewingCustomer();
      const before = { rows: await rowCounts(), files: await listFiles(uploadDir) };
      // Điều khoản hợp lệ để lỗi chỉ nằm ở phần đang kiểm.
      const terms = { customerId: customer.id, planId: plan.id };

      const req = asA().post(url);
      const res = await (shape === 'multipart-image'
        ? req
            .field('customerId', terms.customerId)
            .field('planId', terms.planId)
            .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' })
        : req.send(shape === 'json-payment' ? { ...terms, payment: PAYMENT } : terms));

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError(field, message),
      });
      expect({ rows: await rowCounts(), files: await listFiles(uploadDir) }).toEqual(before);
    });

    it('answers 404 to STAFF B for a customer of A, creating nothing (TCCN 13)', async () => {
      const customer = await renewingCustomer();
      const before = { rows: await rowCounts(), customer: await customerRow(customer.id) };

      const res = await asB()
        .post(CONFIRM_NOW_URL)
        .send({ customerId: customer.id, planId: plan.id, payment: PAYMENT });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 404,
        body: apiError('NOT_FOUND'),
      });
      expect({ rows: await rowCounts(), customer: await customerRow(customer.id) }).toEqual(before);
    });
  });

  describe('GET /orders/:id/confirm-preview', () => {
    it('summarizes the pending order with 10/01 → 10/02 at now, writing nothing', async () => {
      await createDiscountCode(prisma, { code: 'GIAM50', type: DiscountType.FIXED, value: 50_000 });
      const customer = await renewingCustomer({ fullName: 'Nguyễn Văn B', code: 'KH000123' });
      const order = await pendingOrder(asA(), customer, {
        planId: plan.id,
        discountCode: 'GIAM50',
      });
      const before = await snapshot(order.id, customer.id);

      const res = await asA().get(previewUrl(order.id)).expect(200);
      expect(res.body).toStrictEqual({
        orderId: order.id,
        transferCode: order.transferCode,
        type: 'RENEWAL',
        customer: { id: customer.id, code: 'KH000123', fullName: 'Nguyễn Văn B' },
        planName: 'Gói 1 tháng',
        durationValue: 1,
        durationUnit: 'MONTH',
        listPrice: 500_000,
        discountAmount: 50_000,
        amountDue: 450_000,
        prevExpiresAt: '2027-01-10T16:59:59.000Z',
        newExpiresAt: FEB_10_END,
      } satisfies OrderConfirmPreview);
      expect(await snapshot(order.id, customer.id)).toEqual(before);
    });

    it('starts from today for a customer never activated', async () => {
      const customer = await customerOfA();
      const order = await pendingOrder(asA(), customer, {
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
      });
      const res = await asAdmin().get(previewUrl(order.id)).expect(200);
      expect(res.body).toMatchObject({
        type: 'NEW',
        planName: null,
        prevExpiresAt: null,
        newExpiresAt: '2027-01-23T16:59:59.000Z',
      });
    });

    it('answers 409 for an order no longer pending and 404 out of scope', async () => {
      const customer = await renewingCustomer();
      const order = await pendingOrder(asA(), customer);
      await asB().get(previewUrl(order.id)).expect(404, apiError('NOT_FOUND'));
      await asA().get(previewUrl('khong-phai-uuid')).expect(404, apiError('NOT_FOUND'));
      await confirmOk(asA(), order.id);
      await asA().get(previewUrl(order.id)).expect(409, apiError('ORDER_NOT_PENDING'));
    });
  });
});
