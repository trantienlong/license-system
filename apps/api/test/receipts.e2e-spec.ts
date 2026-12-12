import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_MESSAGES, type OrderItem } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import {
  type Customer,
  DiscountType,
  DurationUnit,
  type Plan,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { pdfBody, readPdf } from './support/pdf-text';
import { corruptIdatPng, crashingPngs, rgbaPng, tinyInterlacedPng } from './support/png-images';
import {
  type CreateCustomerInput,
  createCustomer,
  createDiscountCode,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Phiếu thu PDF (Story 2.13): `GET /orders/:id/receipt.pdf`. Đồng hồ giả đứng yên ở NOW (08/01/2027
 * 12:00 giờ VN). Đơn được tạo, xác nhận, hủy, void qua API như người dùng làm; logo lưu dưới một
 * `UPLOAD_DIR` tạm riêng của file này.
 */

// Mỗi phiếu thu dựng bằng pdfmake rồi trích chữ ở một tiến trình Node riêng (`readPdf`).
jest.setTimeout(30_000);

const ORDERS_URL = '/api/admin/orders';
const COMPANY_URL = '/api/admin/settings/company';
const LOGO_URL = '/api/admin/settings/company/logo';
const PUBLIC_SETTINGS_URL = '/api/admin/settings/public';
const confirmUrl = (id: string) => `${ORDERS_URL}/${id}/confirm`;
const cancelUrl = (id: string) => `${ORDERS_URL}/${id}/cancel`;
const voidUrl = (id: string) => `${ORDERS_URL}/${id}/void`;
const receiptUrl = (id: string) => `${ORDERS_URL}/${id}/receipt.pdf`;

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 01/01/2027 23:59:59 giờ VN. */
const JAN_01_END = new Date('2027-01-01T16:59:59.000Z');
const ACTIVATED_AT = new Date('2026-12-10T03:00:00.000Z');
const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;
/** UUID hợp lệ không thuộc bản ghi nào. */
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const COMPANY = {
  name: 'Công ty TNHH Phần mềm Việt',
  address: '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
  phone: '028 3822 1234',
  zalo: '0909 123 456',
};

/** Chữ của phiếu thu đơn hoàn tất ở TCCN 1, 2 (khoảng trắng đã gộp, NBSP thành dấu cách). */
const RECEIPT_TEXTS = [
  COMPANY.name,
  COMPANY.address,
  `Điện thoại: ${COMPANY.phone}`,
  `Zalo: ${COMPANY.zalo}`,
  'PHIẾU THU',
  'Số: PT-202701-0001',
  'Nguyễn Văn B (KH000123)',
  '1 tháng',
  'Từ 10/01/2027 đến 10/02/2027',
  '500.000 ₫',
  '50.000 ₫',
  '450.000 ₫',
  'Bốn trăm năm mươi nghìn đồng',
  'Chuyển khoản',
  'Nhân viên A',
  '08/01/2027',
];

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Status và body của một phản hồi, để lỗi sai status in ra cả body. */
function reply(res: request.Response): { status: number; body: unknown } {
  return { status: res.status, body: res.body as unknown };
}

describe('Receipt PDF (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let uploadDir: string;
  /** Gói "1 tháng" 500.000 ₫. */
  let plan: Plan;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-receipts-e2e-'));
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
    clock.advance(NOW.getTime() - clock.now().getTime());
    await prisma.notification.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.discountCode.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.counter.deleteMany();
    await rm(join(uploadDir, 'logos'), { recursive: true, force: true });
    plan = await createPlan(prisma, {
      name: '1 tháng',
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 500_000,
    });
    await createDiscountCode(prisma, { code: 'GIAM50', type: DiscountType.FIXED, value: 50_000 });
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);
  const auditCount = () => prisma.auditLog.count();

  /** Khách "Nguyễn Văn B" (KH000123) của A, còn hạn tới 10/01/2027. */
  const customerB = (input: Partial<CreateCustomerInput> = {}) =>
    createCustomer(prisma, {
      ownerId: actors.staffA.id,
      code: 'KH000123',
      fullName: 'Nguyễn Văn B',
      expiresAt: JAN_10_END,
      firstActivatedAt: ACTIVATED_AT,
      ...input,
    });

  async function saveCompany(): Promise<void> {
    const res = await asAdmin().put(COMPANY_URL).send(COMPANY);
    expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
  }

  async function uploadLogo(data: Buffer): Promise<void> {
    const res = await asAdmin()
      .post(LOGO_URL)
      .attach('file', data, { filename: 'logo.png', contentType: 'image/png' });
    expect(reply(res)).toEqual({ status: 200, body: expect.anything() });
  }

  /** Tạo đơn chờ qua API bởi A. */
  async function pendingOrder(
    customer: Pick<Customer, 'id'>,
    terms: object = { planId: plan.id, discountCode: 'GIAM50' },
  ): Promise<OrderItem> {
    const res = await asA()
      .post(ORDERS_URL)
      .send({ customerId: customer.id, ...terms });
    expect(reply(res)).toEqual({ status: 201, body: expect.anything() });
    return res.body as OrderItem;
  }

  /** Tạo rồi xác nhận đã thu qua API bởi A (450.000 ₫, chuyển khoản, ngày nhận là hôm nay). */
  async function completedOrder(
    customer: Pick<Customer, 'id'>,
    terms?: object,
    payment: object = PAYMENT,
  ): Promise<OrderItem> {
    const order = await pendingOrder(customer, terms);
    const res = await asA().post(confirmUrl(order.id)).send(payment);
    expect(reply(res)).toEqual({
      status: 200,
      body: expect.objectContaining({ status: 'COMPLETED' }),
    });
    return res.body as OrderItem;
  }

  /** `GET receipt.pdf`, thân phản hồi luôn gom thành Buffer. */
  function getReceipt(client: ScopeClient, id: string): request.Test {
    return client.get(receiptUrl(id)).buffer(true).parse(pdfBody);
  }

  /** Phiếu thu tải được: kiểm header rồi trả byte và chữ trích ra. */
  async function receiptOk(client: ScopeClient, order: Pick<OrderItem, 'id' | 'receiptNo'>) {
    const res = await getReceipt(client, order.id);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(`inline; filename="${order.receiptNo}.pdf"`);
    expect(res.headers['cache-control']).toBe('no-store');
    const pdf = res.body as Buffer;
    expect(Number(res.headers['content-length'])).toBe(pdf.length);
    return { pdf, raw: pdf.toString('latin1'), ...readPdf(pdf) };
  }

  /** Lỗi JSON của route (parser PDF gom byte, nên đọc lại thành JSON). */
  async function receiptError(client: ScopeClient, id: string) {
    const res = await getReceipt(client, id);
    return {
      status: res.status,
      body: JSON.parse((res.body as Buffer).toString('utf8')) as unknown,
    };
  }

  it('prints a one-page A5 receipt of a completed order with exact Vietnamese text (TCCN 1, 2)', async () => {
    await saveCompany();
    const order = await completedOrder(await customerB());
    expect(order.receiptNo).toBe('PT-202701-0001');

    const before = await auditCount();
    const { raw, text, pages } = await receiptOk(asA(), order);
    expect(await auditCount()).toBe(before);

    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(raw).toContain('/MediaBox [0 0 419.53 595.28]');
    expect(raw).toContain('/FontFile2');
    expect(raw).toContain('Roboto');
    expect(raw).not.toMatch(/\/BaseFont \/(Helvetica|Times|Courier)/);
    expect(pages).toBe(1);
    for (const expected of RECEIPT_TEXTS) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('ĐÃ HỦY');
    // Chỉ đọc: số phiếu không đổi.
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.receiptNo).toBe('PT-202701-0001');
  });

  it('prints a voided order with ĐÃ HỦY and the void reason, same receipt number (TCCN 3)', async () => {
    await saveCompany();
    const order = await completedOrder(await customerB());
    expect((await receiptOk(asA(), order)).text).not.toContain('ĐÃ HỦY');

    const voided = await asAdmin().post(voidUrl(order.id)).send({ reason: 'Nhập nhầm' });
    expect(reply(voided)).toEqual({
      status: 200,
      body: expect.objectContaining({ status: 'VOIDED', receiptNo: 'PT-202701-0001' }),
    });

    const before = await auditCount();
    for (const client of [asA(), asAdmin()]) {
      const { text, pages } = await receiptOk(client, order);
      expect(pages).toBe(1);
      expect(text).toContain('Số: PT-202701-0001');
      expect(text).toContain('ĐÃ HỦY');
      expect(text).toContain('Lý do: Nhập nhầm');
      expect(text).toContain('Bốn trăm năm mươi nghìn đồng');
    }
    expect(await auditCount()).toBe(before);
  });

  it('rejects a pending and a cancelled order with 409 ORDER_NOT_COMPLETED (FR-52)', async () => {
    const customer = await customerB();
    const pending = await pendingOrder(customer);
    const cancelled = await pendingOrder(customer);
    const cancel = await asA().post(cancelUrl(cancelled.id));
    expect(reply(cancel)).toEqual({
      status: 200,
      body: expect.objectContaining({ status: 'CANCELLED' }),
    });

    const before = await auditCount();
    for (const id of [pending.id, cancelled.id]) {
      for (const client of [asA(), asAdmin()]) {
        expect(await receiptError(client, id)).toEqual({
          status: 409,
          body: apiError('ORDER_NOT_COMPLETED'),
        });
      }
    }
    expect(ERROR_MESSAGES.ORDER_NOT_COMPLETED).toBe(
      'Đơn chưa hoàn tất nên chưa in được phiếu thu.',
    );
    expect(await auditCount()).toBe(before);
  });

  it('answers the same 404 to staff B and for an unknown id; A and ADMIN download (TCCN 6)', async () => {
    const order = await completedOrder(await customerB());

    const outOfScope = await receiptError(asB(), order.id);
    const unknownForB = await receiptError(asB(), UNKNOWN_ID);
    const unknownForAdmin = await receiptError(asAdmin(), UNKNOWN_ID);
    const malformed = await receiptError(asA(), 'abc');
    expect(outOfScope).toEqual({ status: 404, body: apiError('NOT_FOUND') });
    expect(unknownForB).toEqual(outOfScope);
    expect(unknownForAdmin).toEqual(outOfScope);
    expect(malformed).toEqual(outOfScope);

    for (const client of [asA(), asAdmin()]) {
      expect((await receiptOk(client, order)).pages).toBe(1);
    }
  });

  it('prints the manual term from the payment date for an expired customer', async () => {
    const order = await completedOrder(
      await customerB({ expiresAt: JAN_01_END }),
      { durationValue: 3, durationUnit: 'MONTH', listPrice: 900_000 },
      { amountReceived: 900_000, paymentMethod: 'CASH' },
    );
    expect(order.planId).toBeNull();

    const { text } = await receiptOk(asA(), order);
    expect(text).toContain('3 tháng');
    expect(text).toContain('Từ 08/01/2027 đến 08/04/2027');
    expect(text).toContain('900.000 ₫');
    expect(text).toContain('Chín trăm nghìn đồng');
    expect(text).toContain('Tiền mặt');
  });

  it('prints without empty lines or dangling labels when the company is not configured', async () => {
    const order = await completedOrder(await customerB());

    const { raw, text, pages } = await receiptOk(asA(), order);
    expect(pages).toBe(1);
    expect(text.startsWith('PHIẾU THU Số: PT-202701-0001')).toBe(true);
    expect(text).not.toContain('Điện thoại');
    expect(text).not.toContain('Zalo');
    expect(raw).not.toContain('/Subtype /Image');
  });

  it.each([
    ['an RGBA', rgbaPng()],
    // png-js của pdfkit đọc sai ảnh interlace rộng ≤ 4 px và làm sập tiến trình nếu nhận nguyên ảnh.
    ['a tiny interlaced', tinyInterlacedPng()],
  ])('puts %s PNG company logo at the top of the receipt', async (_name, logo) => {
    await saveCompany();
    await uploadLogo(logo);
    const order = await completedOrder(await customerB());

    const { raw, text, pages } = await receiptOk(asA(), order);
    expect(raw).toContain('/Subtype /Image');
    expect(pages).toBe(1);
    expect(text.startsWith(COMPANY.name)).toBe(true);
  });

  it.each<[string, Buffer]>([
    ['has a wrong IDAT CRC', corruptIdatPng()],
    ...Object.entries(crashingPngs).map(([name, make]): [string, Buffer] => [
      `has ${name}`,
      make(),
    ]),
  ])(
    'prints without the logo, and keeps serving, when the stored PNG logo %s',
    async (_name, logo) => {
      await saveCompany();
      // Đúng magic bytes (tải lên được), dữ liệu IDAT hỏng: nếu tới tay pdfkit thì lỗi zlib bất đồng bộ
      // làm sập tiến trình.
      await uploadLogo(logo);
      const order = await completedOrder(await customerB());

      for (const client of [asA(), asAdmin()]) {
        const { raw, text } = await receiptOk(client, order);
        expect(raw).not.toContain('/Subtype /Image');
        expect(text).toContain('Nguyễn Văn B (KH000123)');
      }
      // Tiến trình vẫn sống: một request khác sau đó vẫn được phục vụ.
      const after = await asA().get(PUBLIC_SETTINGS_URL);
      expect(after.status).toBe(200);
    },
  );
});
