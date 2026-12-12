import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_MESSAGES, type OrderListItem, type Paginated } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import {
  type AdminUser,
  type Customer,
  type Order,
  OrderStatus,
  OrderType,
  PaymentMethod,
  type Plan,
} from '../src/generated/prisma/client';
import { FILE_STORAGE, type FileStorage } from '../src/modules/files/file-storage';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
// Parser gom byte phản hồi thành Buffer, dùng được cho mọi `Content-Type` (ở đây: ảnh).
import { pdfBody } from './support/pdf-text';
import { rgbaPng } from './support/png-images';
import {
  type CreateCustomerInput,
  type CreateOrderInput,
  createCustomer,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Lịch sử giao dịch và danh sách đơn (Story 2.12): `GET /customers/:id/orders`, `GET /orders`,
 * `GET /orders/:id`, `GET /orders/:id/receipt-image`. Đơn tạo thẳng qua Prisma với thời điểm tạo cố
 * định; ảnh biên lai ghi qua `FILE_STORAGE` dưới một `UPLOAD_DIR` tạm riêng của file này.
 */

const ORDERS_URL = '/api/admin/orders';
const customerOrdersUrl = (id: string) => `/api/admin/customers/${id}/orders`;
const orderUrl = (id: string) => `${ORDERS_URL}/${id}`;
const imageUrl = (id: string) => `${ORDERS_URL}/${id}/receipt-image`;

/** UUID hợp lệ không thuộc bản ghi nào. */
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
/** JPEG nhỏ: chỉ cần đúng magic bytes (route trả nguyên byte, không giải mã). */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

const NOT_FOUND_BODY = {
  error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
};

/** Status và body của một phản hồi, để lỗi sai status in ra cả body. */
function reply(res: request.Response): { status: number; body: unknown } {
  return { status: res.status, body: res.body as unknown };
}

function page(res: request.Response): Paginated<OrderListItem> {
  return res.body as Paginated<OrderListItem>;
}

function ids(res: request.Response): string[] {
  return page(res).items.map((item) => item.id);
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(res: request.Response): string[] {
  const body = res.body as { error: { code: string; details: { fields: { field: string }[] } } };
  expect(body.error.code).toBe('VALIDATION_ERROR');
  return body.error.details.fields.map((item) => item.field);
}

describe('Order history and order list (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let storage: FileStorage;
  let actors: ScopeActors;
  let uploadDir: string;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-orders-list-e2e-'));
    // ENV đọc process.env khi app được dựng, nên phải đặt trước createTestApp.
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    storage = app.get<FileStorage>(FILE_STORAGE);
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
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await rm(join(uploadDir, 'receipts'), { recursive: true, force: true });
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  const customerOf = (owner: AdminUser, extra: Omit<CreateCustomerInput, 'ownerId'> = {}) =>
    createCustomer(prisma, { ownerId: owner.id, ...extra });

  const orderOf = (customer: Customer, input: Partial<CreateOrderInput> = {}) =>
    createOrder(prisma, {
      customerId: customer.id,
      createdById: customer.ownerId,
      status: OrderStatus.PENDING,
      ...input,
    });

  /** Ghi ảnh biên lai qua FileStorage, trả khóa. */
  async function storeImage(name: string, data: Buffer): Promise<string> {
    const key = `receipts/${name}`;
    await storage.put(key, data);
    return key;
  }

  describe('GET /customers/:id/orders (TCCN 1)', () => {
    /** Khách K của A có bốn đơn PENDING, COMPLETED (mã giảm, ảnh), CANCELLED, VOIDED. */
    async function historyOfK() {
      const plan = await createPlan(prisma, { name: 'Gói 1 tháng', price: 500_000 });
      const code = await createDiscountCode(prisma, { code: 'GIAM50' });
      const k = await customerOf(actors.staffA, { code: 'KH000123', fullName: 'Nguyễn Văn B' });
      const imageKey = await storeImage('k.png', rgbaPng());
      const pending = await orderOf(k, {
        planId: plan.id,
        createdAt: new Date('2027-01-08T01:00:00.000Z'),
        amountDue: 500_000,
      });
      const completed = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        type: OrderType.RENEWAL,
        planId: plan.id,
        discountCodeId: code.id,
        listPrice: 500_000,
        discountAmount: 50_000,
        amountDue: 450_000,
        amountReceived: 450_000,
        paidAt: new Date('2027-01-08T03:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        receiptNo: 'PT-202701-0001',
        confirmedById: actors.admin.id,
        creditedToId: actors.staffA.id,
        commissionRate: 10,
        prevExpiresAt: new Date('2027-01-10T16:59:59.000Z'),
        newExpiresAt: new Date('2027-02-10T16:59:59.000Z'),
        receiptImageKey: imageKey,
        createdAt: new Date('2027-01-08T02:00:00.000Z'),
      });
      // Hai đơn cùng thời điểm tạo: đơn có id lớn hơn đứng trước.
      const sameTime = new Date('2027-01-08T04:00:00.000Z');
      const cancelled = await orderOf(k, {
        status: OrderStatus.CANCELLED,
        cancelledById: actors.staffA.id,
        cancelledAt: new Date('2027-01-08T04:30:00.000Z'),
        createdAt: sameTime,
      });
      const voided = await orderOf(k, {
        status: OrderStatus.VOIDED,
        amountReceived: 100_000,
        paidAt: new Date('2027-01-08T04:10:00.000Z'),
        receiptNo: 'PT-202701-0002',
        confirmedById: actors.staffA.id,
        voidedById: actors.admin.id,
        voidedAt: new Date('2027-01-08T05:00:00.000Z'),
        voidReason: 'Khách hoàn tiền',
        createdAt: sameTime,
      });
      const tied = [cancelled, voided].sort((a, b) => (a.id < b.id ? 1 : -1));
      return {
        plan,
        code,
        k,
        pending,
        completed,
        cancelled,
        voided,
        newestFirst: [...tied, completed, pending],
      };
    }

    it.each([
      ['ADMIN', () => asAdmin()],
      ['staff A (owner)', () => asA()],
    ])(
      'lists the four orders of K newest first for %s, each with its extra fields',
      async (_n, client) => {
        const { plan, code, k, pending, completed, cancelled, voided, newestFirst } =
          await historyOfK();

        const res = await client().get(customerOrdersUrl(k.id));

        expect(res.status).toBe(200);
        expect(page(res)).toMatchObject({ total: 4, page: 1, pageSize: 20 });
        expect(ids(res)).toEqual(newestFirst.map((order: Order) => order.id));
        const byId = new Map(page(res).items.map((item) => [item.id, item]));
        const customer = { id: k.id, code: 'KH000123', fullName: 'Nguyễn Văn B' };
        const staffA = { id: actors.staffA.id, fullName: actors.staffA.fullName };
        const admin = { id: actors.admin.id, fullName: actors.admin.fullName };
        expect(byId.get(pending.id)).toMatchObject({
          status: 'PENDING',
          type: 'NEW',
          customer,
          planName: plan.name,
          createdBy: staffA,
          confirmedBy: null,
          hasReceiptImage: false,
          amountReceived: null,
          createdAt: '2027-01-08T01:00:00.000Z',
        });
        expect(byId.get(completed.id)).toEqual({
          id: completed.id,
          customerId: k.id,
          transferCode: completed.transferCode,
          type: 'RENEWAL',
          status: 'COMPLETED',
          planId: plan.id,
          durationValue: 1,
          durationUnit: 'MONTH',
          listPrice: 500_000,
          discountCodeId: code.id,
          discountAmount: 50_000,
          amountDue: 450_000,
          note: null,
          createdById: actors.staffA.id,
          createdAt: '2027-01-08T02:00:00.000Z',
          cancelledById: null,
          cancelledAt: null,
          amountReceived: 450_000,
          paymentMethod: 'BANK_TRANSFER',
          paidAt: '2027-01-08T03:00:00.000Z',
          receiptNo: 'PT-202701-0001',
          prevExpiresAt: '2027-01-10T16:59:59.000Z',
          newExpiresAt: '2027-02-10T16:59:59.000Z',
          confirmedById: actors.admin.id,
          creditedToId: actors.staffA.id,
          commissionRate: 10,
          voidedById: null,
          voidedAt: null,
          voidReason: null,
          customer,
          planName: plan.name,
          createdBy: staffA,
          confirmedBy: admin,
          hasReceiptImage: true,
        });
        expect(byId.get(cancelled.id)).toMatchObject({
          status: 'CANCELLED',
          cancelledById: actors.staffA.id,
          cancelledAt: '2027-01-08T04:30:00.000Z',
          planName: null,
          confirmedBy: null,
        });
        expect(byId.get(voided.id)).toMatchObject({
          status: 'VOIDED',
          receiptNo: 'PT-202701-0002',
          confirmedBy: staffA,
          voidedById: actors.admin.id,
          voidReason: 'Khách hoàn tiền',
        });
        // Không lộ khóa ảnh biên lai.
        expect(byId.get(completed.id)).not.toHaveProperty('receiptImageKey');
      },
    );

    it('pages the history and keeps the name of a soft-deleted creator', async () => {
      const k = await customerOf(actors.staffA);
      const gone = await createAdminUser(prisma, {
        username: 'orders.list.gone',
        fullName: 'Nhân viên đã nghỉ',
        deletedAt: new Date('2027-01-01T00:00:00.000Z'),
      });
      const orders: Order[] = [];
      for (let i = 0; i < 3; i += 1) {
        orders.push(
          await orderOf(k, {
            createdById: gone.id,
            createdAt: new Date(Date.UTC(2027, 0, 1 + i)),
          }),
        );
      }

      const res = await asA().get(customerOrdersUrl(k.id)).query({ page: 2, pageSize: 2 });

      expect(res.status).toBe(200);
      expect(page(res)).toMatchObject({ total: 3, page: 2, pageSize: 2 });
      expect(ids(res)).toEqual([orders[0]!.id]);
      expect(page(res).items[0]!.createdBy).toEqual({ id: gone.id, fullName: 'Nhân viên đã nghỉ' });
    });

    it('answers the same 404 to staff B, an unknown id and a malformed id', async () => {
      const k = await customerOf(actors.staffA);
      await orderOf(k);

      for (const res of [
        await asB().get(customerOrdersUrl(k.id)),
        await asB().get(customerOrdersUrl(UNKNOWN_ID)),
        await asB().get(customerOrdersUrl('abc')),
        await asAdmin().get(customerOrdersUrl(UNKNOWN_ID)),
      ]) {
        expect(reply(res)).toEqual({ status: 404, body: NOT_FOUND_BODY });
      }
    });

    it('answers 404 for a soft-deleted customer, even to ADMIN', async () => {
      const k = await customerOf(actors.staffA, {
        deletedAt: new Date('2027-01-01T00:00:00.000Z'),
      });
      await orderOf(k);

      expect(reply(await asAdmin().get(customerOrdersUrl(k.id)))).toEqual({
        status: 404,
        body: NOT_FOUND_BODY,
      });
    });

    it('answers 400 on pageSize above 100', async () => {
      const k = await customerOf(actors.staffA);
      const res = await asA().get(customerOrdersUrl(k.id)).query({ pageSize: 101 });
      expect(res.status).toBe(400);
      expect(errorFields(res)).toEqual(['pageSize']);
    });
  });

  describe('GET /orders filters (TCCN 3)', () => {
    it('counts a VN day whole: 23:30 on 09/01 is in, 00:30 on 10/01 is out', async () => {
      const k = await customerOf(actors.staffA);
      // 09/01/2027 23:30 giờ VN và 10/01/2027 00:30 giờ VN.
      const late = await orderOf(k, { createdAt: new Date('2027-01-09T16:30:00.000Z') });
      const nextDay = await orderOf(k, { createdAt: new Date('2027-01-09T17:30:00.000Z') });

      const day9 = await asAdmin().get(ORDERS_URL).query({ from: '2027-01-09', to: '2027-01-09' });
      const day10 = await asAdmin()
        .get(ORDERS_URL)
        .query({ dateField: 'createdAt', from: '2027-01-10', to: '2027-01-10' });

      expect(day9.status).toBe(200);
      expect(ids(day9)).toEqual([late.id]);
      expect(page(day9).total).toBe(1);
      expect(ids(day10)).toEqual([nextDay.id]);
    });

    it('compares paidAt when dateField is paidAt, leaving unpaid orders out', async () => {
      const k = await customerOf(actors.staffA);
      const unpaid = await orderOf(k, { createdAt: new Date('2027-01-09T03:00:00.000Z') });
      const paidThatDay = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        createdAt: new Date('2027-01-01T03:00:00.000Z'),
        // 09/01/2027 23:59 giờ VN.
        paidAt: new Date('2027-01-09T16:59:00.000Z'),
      });
      await orderOf(k, {
        status: OrderStatus.COMPLETED,
        createdAt: new Date('2027-01-09T04:00:00.000Z'),
        // 10/01/2027 00:00 giờ VN.
        paidAt: new Date('2027-01-09T17:00:00.000Z'),
      });

      const byPaid = await asA()
        .get(ORDERS_URL)
        .query({ dateField: 'paidAt', from: '2027-01-09', to: '2027-01-09' });
      const byCreated = await asA()
        .get(ORDERS_URL)
        .query({ dateField: 'createdAt', from: '2027-01-09', to: '2027-01-09' });

      expect(ids(byPaid)).toEqual([paidThatDay.id]);
      expect(ids(byCreated)).not.toContain(paidThatDay.id);
      expect(ids(byCreated)).toContain(unpaid.id);
    });

    it('returns only the orders matching every filter, with paging', async () => {
      const [planA, planB] = await Promise.all([createPlan(prisma), createPlan(prisma)]);
      const ka = await customerOf(actors.staffA);
      const kb = await customerOf(actors.staffB);
      const inRange = (day: number) => new Date(Date.UTC(2027, 0, day, 3));
      const match = async (day: number) =>
        orderOf(ka, {
          status: OrderStatus.COMPLETED,
          planId: planA.id,
          createdById: actors.staffA.id,
          createdAt: inRange(day),
        });
      const m1 = await match(10);
      const m2 = await match(11);
      const m3 = await match(12);
      // Mỗi đơn sau lệch đúng một bộ lọc.
      await orderOf(ka, { planId: planA.id, createdAt: inRange(11) });
      await orderOf(ka, {
        status: OrderStatus.COMPLETED,
        planId: planB.id,
        createdAt: inRange(11),
      });
      await orderOf(kb, {
        status: OrderStatus.COMPLETED,
        planId: planA.id,
        createdById: actors.staffB.id,
        createdAt: inRange(11),
      });
      await orderOf(ka, {
        status: OrderStatus.COMPLETED,
        planId: planA.id,
        createdAt: inRange(20),
      });
      const filters = {
        status: 'COMPLETED',
        planId: planA.id.toUpperCase(),
        createdById: actors.staffA.id,
        from: '2027-01-10',
        to: '2027-01-15',
      };

      const all = await asAdmin().get(ORDERS_URL).query(filters);
      const second = await asAdmin()
        .get(ORDERS_URL)
        .query({ ...filters, page: 2, pageSize: 2 });

      expect(all.status).toBe(200);
      expect(ids(all)).toEqual([m3.id, m2.id, m1.id]);
      expect(page(all)).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      expect(ids(second)).toEqual([m1.id]);
      expect(page(second)).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    });

    it.each([
      ['from after to', { from: '2027-01-10', to: '2027-01-09' }, 'to'],
      ['an unknown status', { status: 'FOO' }, 'status'],
      ['an unknown date field', { dateField: 'x' }, 'dateField'],
      ['pageSize above 100', { pageSize: 101 }, 'pageSize'],
      ['a planId that is not a UUID', { planId: 'abc' }, 'planId'],
      ['a malformed date', { from: '2027-02-30' }, 'from'],
    ])('answers 400 VALIDATION_ERROR for %s', async (_n, query, field) => {
      const res = await asAdmin().get(ORDERS_URL).query(query);
      expect(res.status).toBe(400);
      expect(errorFields(res)).toEqual([field]);
    });
  });

  describe('scope of the order list (TCCN 4)', () => {
    it('shows staff A only the orders of their customers, even when filtering by B as creator', async () => {
      const k1 = await customerOf(actors.staffA);
      const k2 = await customerOf(actors.staffB);
      const deleted = await customerOf(actors.staffA, {
        deletedAt: new Date('2027-01-01T00:00:00.000Z'),
      });
      const byA = await orderOf(k1, { createdAt: new Date('2027-01-05T03:00:00.000Z') });
      // Đơn của khách A do B tạo (trước khi khách được chuyển cho A).
      const byB = await orderOf(k1, {
        createdById: actors.staffB.id,
        createdAt: new Date('2027-01-04T03:00:00.000Z'),
      });
      const ofK2 = await orderOf(k2, { createdAt: new Date('2027-01-06T03:00:00.000Z') });
      await orderOf(deleted, { createdAt: new Date('2027-01-07T03:00:00.000Z') });

      const plain = await asA().get(ORDERS_URL);
      const filtered = await asA().get(ORDERS_URL).query({ createdById: actors.staffB.id });
      const admin = await asAdmin().get(ORDERS_URL);
      const adminByB = await asAdmin().get(ORDERS_URL).query({ createdById: actors.staffB.id });

      expect(ids(plain)).toEqual([byA.id, byB.id]);
      expect(page(plain).total).toBe(2);
      expect(reply(filtered)).toEqual(reply(plain));
      // ADMIN thấy mọi đơn (trừ khách đã xóa mềm) và lọc được theo người tạo.
      expect(ids(admin)).toEqual([ofK2.id, byA.id, byB.id]);
      expect(ids(adminByB)).toEqual([ofK2.id, byB.id]);
    });

    it('answers the same 404 for an order of another staff, an unknown and a malformed id', async () => {
      const k1 = await customerOf(actors.staffA);
      const order = await orderOf(k1);

      const own = await asA().get(orderUrl(order.id));
      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({ id: order.id, customer: { id: k1.id } });
      for (const res of [
        await asB().get(orderUrl(order.id)),
        await asB().get(orderUrl(UNKNOWN_ID)),
        await asB().get(orderUrl('abc')),
      ]) {
        expect(reply(res)).toEqual({ status: 404, body: NOT_FOUND_BODY });
      }
    });
  });

  describe('credit and commission (FR-106)', () => {
    async function creditedOrders() {
      const k = await customerOf(actors.staffA);
      const toB = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        creditedToId: actors.staffB.id,
        commissionRate: 10,
        createdAt: new Date('2027-01-05T03:00:00.000Z'),
      });
      const toA = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        creditedToId: actors.staffA.id,
        commissionRate: 5,
        createdAt: new Date('2027-01-06T03:00:00.000Z'),
      });
      return { k, toB, toA };
    }

    it('hides the credit and commission of an order credited to B from staff A on all three routes', async () => {
      const { k, toB, toA } = await creditedOrders();

      const lists = [await asA().get(customerOrdersUrl(k.id)), await asA().get(ORDERS_URL)];
      for (const res of lists) {
        const byId = new Map(page(res).items.map((item) => [item.id, item]));
        expect(byId.get(toB.id)).not.toHaveProperty('creditedToId');
        expect(byId.get(toB.id)).not.toHaveProperty('commissionRate');
        expect(byId.get(toA.id)).toMatchObject({
          creditedToId: actors.staffA.id,
          commissionRate: 5,
        });
      }
      const one = await asA().get(orderUrl(toB.id));
      expect(one.status).toBe(200);
      expect(one.body).not.toHaveProperty('creditedToId');
      expect(one.body).not.toHaveProperty('commissionRate');
      expect((await asA().get(orderUrl(toA.id))).body).toMatchObject({
        creditedToId: actors.staffA.id,
        commissionRate: 5,
      });
    });

    it('shows every credit and commission to ADMIN', async () => {
      const { k, toB } = await creditedOrders();

      for (const res of [
        await asAdmin().get(customerOrdersUrl(k.id)),
        await asAdmin().get(ORDERS_URL),
      ]) {
        expect(page(res).items.find((item) => item.id === toB.id)).toMatchObject({
          creditedToId: actors.staffB.id,
          commissionRate: 10,
        });
      }
      expect((await asAdmin().get(orderUrl(toB.id))).body).toMatchObject({
        creditedToId: actors.staffB.id,
        commissionRate: 10,
      });
    });
  });

  describe('GET /orders/:id/receipt-image (TCCN 6)', () => {
    it.each([
      ['PNG', 'a.png', rgbaPng(), 'image/png'],
      ['JPEG', 'a.jpg', JPEG, 'image/jpeg'],
    ])(
      'serves the %s bytes to ADMIN and staff A, private and not cached',
      async (_n, name, data, type) => {
        const k = await customerOf(actors.staffA);
        const order = await orderOf(k, {
          status: OrderStatus.COMPLETED,
          receiptImageKey: await storeImage(name, data),
        });

        for (const client of [asAdmin(), asA()]) {
          const res = await client.get(imageUrl(order.id)).buffer(true).parse(pdfBody);

          expect({
            status: res.status,
            contentType: res.headers['content-type'],
            cacheControl: res.headers['cache-control'],
          }).toEqual({ status: 200, contentType: type, cacheControl: 'private, no-store' });
          expect(Buffer.compare(res.body as Buffer, data)).toBe(0);
        }
      },
    );

    it('answers staff B, an order without image, a missing file and a non-image file with the 404 of an unknown id', async () => {
      const k = await customerOf(actors.staffA);
      const withImage = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        receiptImageKey: await storeImage('b.png', rgbaPng()),
      });
      const without = await orderOf(k, { status: OrderStatus.COMPLETED });
      const missing = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        receiptImageKey: 'receipts/missing.png',
      });
      const notImage = await orderOf(k, {
        status: OrderStatus.COMPLETED,
        receiptImageKey: await storeImage('c.png', Buffer.from('not an image')),
      });

      const unknown = await asAdmin().get(imageUrl(UNKNOWN_ID));
      expect(reply(unknown)).toEqual({ status: 404, body: NOT_FOUND_BODY });
      for (const res of [
        await asB().get(imageUrl(withImage.id)),
        await asB().get(imageUrl('abc')),
        await asA().get(imageUrl(without.id)),
        await asAdmin().get(imageUrl(missing.id)),
        await asAdmin().get(imageUrl(notImage.id)),
      ]) {
        expect(reply(res)).toEqual(reply(unknown));
      }
    });
  });

  it('keeps the plan name of an order whose plan was soft-deleted', async () => {
    const plan: Plan = await createPlan(prisma, {
      name: 'Gói cũ',
      deletedAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    const k = await customerOf(actors.staffA);
    const order = await orderOf(k, { planId: plan.id });

    const res = await asA().get(orderUrl(order.id));

    expect(res.body).toMatchObject({ id: order.id, planId: plan.id, planName: 'Gói cũ' });
  });
});
