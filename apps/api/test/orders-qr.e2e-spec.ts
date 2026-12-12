import {
  ERROR_MESSAGES,
  UNKNOWN_BANK_MESSAGE,
  VIETQR_PREVIEW_AMOUNT,
  VIETQR_PREVIEW_CONTENT,
  type OrderPaymentInfo,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { type Customer, type Order, OrderStatus } from '../src/generated/prisma/client';
import { VietQrService } from '../src/modules/vietqr/vietqr.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { decodeQrPng } from './support/qr-image';
import { createCustomer, createOrder } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const ORDERS_URL = '/api/admin/orders';
const qrUrl = (id: string) => `${ORDERS_URL}/${id}/qr.png`;
const paymentInfoUrl = (id: string) => `${ORDERS_URL}/${id}/payment-info`;
const PREVIEW_URL = '/api/admin/vietqr/preview.png';

/** Ngân hàng nhận đã lưu (dạng lưu của Setting `bank`). */
const BANK = {
  bin: '970436',
  bankName: 'Vietcombank',
  accountNo: '0123456789',
  accountName: 'CONG TY ABC',
};

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

function validationError(field: string, message: string) {
  return apiError('VALIDATION_ERROR', { fields: [{ field, message }] });
}

// Mỗi ảnh PNG mất ~2 s trong sandbox vm của Jest (bước lọc dòng của `pngjs` chậm ~100 lần so với
// Node thường), có test vẽ hai ảnh: nới thời gian chờ để máy bận không làm test chập chờn.
jest.setTimeout(30_000);

describe('VietQR of orders and settings preview (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let vietQr: VietQrService;
  let customerA: Customer;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    vietQr = app.get(VietQrService);
    actors = await createScopeActors(app);
  });

  // Mỗi test bắt đầu với ngân hàng đã lưu, một khách của A, không đơn, không nhật ký.
  beforeEach(async () => {
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
    await saveBank(BANK);
    customerA = await createCustomer(prisma, { ownerId: actors.staffA.id });
  });

  afterAll(async () => {
    await app.close();
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  function saveBank(value: Partial<typeof BANK>) {
    return prisma.setting.upsert({
      where: { key: 'bank' },
      create: { key: 'bank', value },
      update: { value },
    });
  }

  function orderOfA(status: OrderStatus = OrderStatus.PENDING, amountDue = 450_000) {
    return createOrder(prisma, {
      customerId: customerA.id,
      createdById: actors.staffA.id,
      status,
      amountDue,
    });
  }

  /** Số dòng `Order` và `AuditLog`: các route này chỉ đọc. */
  async function counts() {
    return { orders: await prisma.order.count(), audit: await prisma.auditLog.count() };
  }

  /** GET một ảnh PNG: trả status, header và chuỗi giải mã được. */
  async function getPng(client: ScopeClient, url: string, query: object = {}) {
    const res = await client.get(url).query(query).buffer(true);
    expect({ status: res.status, body: Buffer.isBuffer(res.body) ? 'png' : res.body }).toEqual({
      status: 200,
      body: 'png',
    });
    return {
      contentType: res.headers['content-type'],
      cacheControl: res.headers['cache-control'],
      decoded: decodeQrPng(res.body as Buffer),
    };
  }

  function payloadOf(order: Order): string {
    return vietQr.buildPayload({
      bin: BANK.bin,
      accountNo: BANK.accountNo,
      amount: order.amountDue,
      content: order.transferCode,
    });
  }

  async function expectError(
    req: request.Test,
    status: number,
    body: ReturnType<typeof apiError>,
  ): Promise<void> {
    const res = await req;
    expect({ status: res.status, body: res.body as unknown }).toEqual({ status, body });
  }

  it('requires a signed-in user', async () => {
    const order = await orderOfA();
    const server = app.getHttpServer();
    await request(server).get(qrUrl(order.id)).expect(401);
    await request(server).get(paymentInfoUrl(order.id)).expect(401);
    await request(server).get(PREVIEW_URL).query({ bin: BANK.bin, accountNo: '1' }).expect(401);
  });

  describe('GET /orders/:id/qr.png', () => {
    it('returns a 560×560 PNG of the amount due and transfer code of the order (TCCN 3)', async () => {
      const order = await orderOfA();
      const before = await counts();

      for (const client of [asA(), asAdmin()]) {
        const png = await getPng(client, qrUrl(order.id));

        expect(png).toEqual({
          contentType: 'image/png',
          cacheControl: 'no-store',
          decoded: { width: 560, height: 560, text: payloadOf(order) },
        });
      }
      expect(payloadOf(order)).toContain(`5406450000`);
      expect(payloadOf(order)).toContain(`0809${order.transferCode}`);
      expect(await counts()).toEqual(before);
    });

    it('uses the bank saved at the time of the request', async () => {
      const order = await orderOfA(OrderStatus.PENDING, 100_000);
      await saveBank({ ...BANK, bin: '970418', bankName: 'BIDV', accountNo: 'ABC123' });

      const png = await getPng(asA(), qrUrl(order.id));

      expect(png.decoded.text).toBe(
        vietQr.buildPayload({
          bin: '970418',
          accountNo: 'ABC123',
          amount: 100_000,
          content: order.transferCode,
        }),
      );
    });
  });

  describe('GET /orders/:id/payment-info', () => {
    it('returns the bank, the amount due and the transfer code of the order', async () => {
      const order = await orderOfA();
      const before = await counts();

      for (const client of [asA(), asAdmin()]) {
        const res = await client.get(paymentInfoUrl(order.id)).expect(200);
        expect(res.body as OrderPaymentInfo).toStrictEqual({
          orderId: order.id,
          transferCode: order.transferCode,
          amountDue: 450_000,
          bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
        });
      }
      expect(await counts()).toEqual(before);
    });
  });

  describe('errors of both order routes', () => {
    const routes = [
      ['qr.png', qrUrl],
      ['payment-info', paymentInfoUrl],
    ] as const;

    it.each(routes)(
      '%s answers 409 BANK_NOT_CONFIGURED without a bank row or account number',
      async (_name, url) => {
        const order = await orderOfA();
        await prisma.setting.deleteMany();
        await expectError(asA().get(url(order.id)), 409, apiError('BANK_NOT_CONFIGURED'));

        await saveBank({ ...BANK, accountNo: '' });
        await expectError(asA().get(url(order.id)), 409, apiError('BANK_NOT_CONFIGURED'));

        await saveBank({ ...BANK, bin: '', bankName: '' });
        await expectError(asAdmin().get(url(order.id)), 409, apiError('BANK_NOT_CONFIGURED'));
      },
    );

    it.each(routes)(
      '%s answers 409 ORDER_NOT_PENDING for a completed or cancelled order, before the bank check',
      async (_name, url) => {
        const completed = await orderOfA(OrderStatus.COMPLETED);
        const cancelled = await orderOfA(OrderStatus.CANCELLED);
        for (const order of [completed, cancelled]) {
          await expectError(asA().get(url(order.id)), 409, apiError('ORDER_NOT_PENDING'));
        }

        await prisma.setting.deleteMany();
        await expectError(asAdmin().get(url(completed.id)), 409, apiError('ORDER_NOT_PENDING'));
      },
    );

    it.each(routes)(
      '%s answers 404 NOT_FOUND out of scope, for a deleted customer, an unknown or a malformed id (TCCN 6)',
      async (_name, url) => {
        const order = await orderOfA();
        const deleted = await createCustomer(prisma, {
          ownerId: actors.staffA.id,
          deletedAt: new Date('2026-12-01T00:00:00Z'),
        });
        const ofDeleted = await createOrder(prisma, {
          customerId: deleted.id,
          createdById: actors.staffA.id,
          status: OrderStatus.PENDING,
        });
        const before = await counts();

        await expectError(asB().get(url(order.id)), 404, apiError('NOT_FOUND'));
        for (const client of [asA(), asAdmin()]) {
          for (const id of [ofDeleted.id, '8b3e0000-0000-4000-8000-000000000999', 'khong-uuid']) {
            await expectError(client.get(url(id)), 404, apiError('NOT_FOUND'));
          }
        }
        // 404 đứng trước lỗi ngân hàng: không lộ đơn có tồn tại.
        await prisma.setting.deleteMany();
        await expectError(asB().get(url(order.id)), 404, apiError('NOT_FOUND'));
        expect(await counts()).toEqual(before);
      },
    );
  });

  describe('GET /vietqr/preview.png', () => {
    it('returns the sample QR of the typed bank and account number, saving nothing (TCCN 5)', async () => {
      await prisma.setting.deleteMany();
      const before = await counts();

      const png = await getPng(asAdmin(), PREVIEW_URL, { bin: '970436', accountNo: '0123456789' });

      expect(png).toEqual({
        contentType: 'image/png',
        cacheControl: 'no-store',
        decoded: {
          width: 560,
          height: 560,
          text: vietQr.buildPayload({
            bin: '970436',
            accountNo: '0123456789',
            amount: VIETQR_PREVIEW_AMOUNT,
            content: VIETQR_PREVIEW_CONTENT,
          }),
        },
      });
      expect(await counts()).toEqual(before);
      expect(await prisma.setting.count()).toBe(0);
    });

    it.each([
      [
        'a missing account number',
        { bin: '970436' },
        validationError('accountNo', 'Nhập số tài khoản.'),
      ],
      [
        'an account number with a space',
        { bin: '970436', accountNo: '0123 456' },
        validationError('accountNo', 'Số tài khoản gồm 1 đến 19 chữ số hoặc chữ cái không dấu.'),
      ],
      [
        'a BIN of 5 digits',
        { bin: '97043', accountNo: '0123456789' },
        validationError('bin', 'Chọn ngân hàng.'),
      ],
      [
        'a BIN outside the bank list',
        { bin: '999999', accountNo: '0123456789' },
        validationError('bin', UNKNOWN_BANK_MESSAGE),
      ],
    ])('answers 400 VALIDATION_ERROR for %s', async (_name, query, body) => {
      await expectError(asAdmin().get(PREVIEW_URL).query(query), 400, body);
    });

    it('answers 403 FORBIDDEN to STAFF', async () => {
      for (const client of [asA(), asB()]) {
        await expectError(
          client.get(PREVIEW_URL).query({ bin: '970436', accountNo: '0123456789' }),
          403,
          apiError('FORBIDDEN'),
        );
      }
    });
  });
});
