import { type AdminMe, ErrorCode, OrderStatus } from '@license-system/shared';
import { HttpStatus, Logger } from '@nestjs/common';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { PNG } from 'pngjs';
import {
  blackBitmapPng,
  corruptIdatPng,
  crashingPngs,
  pngHeader,
  rgbaPng,
  tinyInterlacedPng,
} from '../../../test/support/png-images';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import type { ReceiptPdfRenderer } from './receipt-pdf';
import { ReceiptsService } from './receipts.service';

/** 08/01/2027 12:00 giờ VN. */
const PAID_AT = new Date('2027-01-08T05:00:00.000Z');
const ORDER_ID = '8b3e0000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const PLAN_ID = '9c4f0000-0000-4000-8000-000000000001';
const PDF = Buffer.from('%PDF-1.3 fake');

const STAFF_A: AdminMe = {
  id: '6f1c0000-0000-4000-8000-00000000000a',
  username: 'a',
  fullName: 'Nhân viên A',
  role: 'STAFF',
  mustChangePassword: false,
};

const PNG_BYTES = rgbaPng();
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.from([4, 0, 0, 0]),
  Buffer.from('WEBPVP8 ', 'latin1'),
]);

/** Đơn hoàn tất như Prisma trả (đủ cột). */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    transferCode: 'LIC7K2Q9M',
    customerId: CUSTOMER_ID,
    type: 'RENEWAL',
    planId: PLAN_ID,
    durationValue: 1,
    durationUnit: 'MONTH',
    listPrice: 500_000,
    discountCodeId: null,
    discountAmount: 50_000,
    amountDue: 450_000,
    amountReceived: 450_000,
    paymentMethod: 'BANK_TRANSFER',
    paidAt: PAID_AT,
    receiptImageKey: null,
    receiptNo: 'PT-202701-0001',
    status: OrderStatus.COMPLETED,
    prevExpiresAt: new Date('2027-01-10T16:59:59.000Z'),
    newExpiresAt: new Date('2027-02-10T16:59:59.000Z'),
    prevState: null,
    commissionRate: null,
    note: null,
    createdById: STAFF_A.id,
    confirmedById: STAFF_A.id,
    creditedToId: STAFF_A.id,
    cancelledById: null,
    cancelledAt: null,
    voidedById: null,
    voidedAt: null,
    voidReason: null,
    createdAt: PAID_AT,
    updatedAt: PAID_AT,
    ...overrides,
  };
}

function setup({
  order = orderRow(),
  customer = { code: 'KH000123', fullName: 'Nguyễn Văn B' } as object | null,
  logoKey = null as string | null,
  readCompanyLogo = jest.fn(async () => ({ data: PNG_BYTES, contentType: 'image/png' })),
} = {}) {
  const prisma = {
    order: { findFirst: jest.fn(async () => order) },
    customer: { findFirst: jest.fn(async () => customer) },
    plan: { findUnique: jest.fn(async () => ({ name: '1 tháng' })) },
    adminUser: { findUnique: jest.fn(async () => ({ fullName: 'Nhân viên A' })) },
  };
  const settings = {
    get: jest.fn(async () => ({
      ...SETTING_DEFAULTS.company,
      name: 'Công ty TNHH Phần mềm Việt',
      logoKey,
    })),
    readCompanyLogo,
  };
  const renderer = {
    render: jest.fn<Promise<Buffer>, [TDocumentDefinitions]>(() => Promise.resolve(PDF)),
  };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const service = new ReceiptsService(
    prisma as unknown as PrismaService,
    scope,
    settings as unknown as SettingsService,
    renderer as unknown as ReceiptPdfRenderer,
  );
  /** Định nghĩa pdfmake đã gửi cho renderer ở lần gọi đầu. */
  const renderedDoc = (): TDocumentDefinitions => renderer.render.mock.calls[0][0];
  return { service, prisma, settings, renderer, renderedDoc };
}

async function expectAppError(promise: Promise<unknown>, status: number, code: ErrorCode) {
  const err: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  expect({ status: (err as AppException).getStatus(), code: (err as AppException).code }).toEqual({
    status,
    code,
  });
}

describe('ReceiptsService.receiptPdf', () => {
  it('renders the receipt of a completed order in scope, named after the receipt number', async () => {
    const { service, prisma, settings, renderer, renderedDoc } = setup();

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toEqual({
      fileName: 'PT-202701-0001.pdf',
      pdf: PDF,
    });
    expect(prisma.order.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
          { id: ORDER_ID },
        ],
      },
    });
    expect(prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
      select: { code: true, fullName: true },
    });
    expect(prisma.plan.findUnique).toHaveBeenCalledWith({
      where: { id: PLAN_ID },
      select: { name: true },
    });
    expect(prisma.adminUser.findUnique).toHaveBeenCalledWith({
      where: { id: STAFF_A.id },
      select: { fullName: true },
    });
    expect(settings.get).toHaveBeenCalledWith('company');
    expect(settings.readCompanyLogo).not.toHaveBeenCalled();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(renderedDoc()).toMatchObject({ info: { title: 'Phiếu thu PT-202701-0001' } });
    expect(renderedDoc().watermark).toBeUndefined();
    expect(renderedDoc().images).toBeUndefined();
  });

  it('renders a voided order with the ĐÃ HỦY watermark and the same receipt number', async () => {
    const { service, renderedDoc } = setup({
      order: orderRow({
        status: OrderStatus.VOIDED,
        voidedAt: new Date('2027-01-09T02:00:00.000Z'),
        voidReason: 'Nhập nhầm',
      }),
    });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toEqual({
      fileName: 'PT-202701-0001.pdf',
      pdf: PDF,
    });
    expect(renderedDoc().watermark).toMatchObject({ text: 'ĐÃ HỦY' });
  });

  it.each([OrderStatus.PENDING, OrderStatus.CANCELLED])(
    'rejects a %s order with 409 ORDER_NOT_COMPLETED without reading anything else',
    async (status) => {
      const { service, prisma, settings, renderer } = setup({ order: orderRow({ status }) });

      await expectAppError(
        service.receiptPdf(ORDER_ID, STAFF_A),
        HttpStatus.CONFLICT,
        ErrorCode.ORDER_NOT_COMPLETED,
      );
      expect(prisma.customer.findFirst).not.toHaveBeenCalled();
      expect(prisma.plan.findUnique).not.toHaveBeenCalled();
      expect(prisma.adminUser.findUnique).not.toHaveBeenCalled();
      expect(settings.get).not.toHaveBeenCalled();
      expect(settings.readCompanyLogo).not.toHaveBeenCalled();
      expect(renderer.render).not.toHaveBeenCalled();
    },
  );

  it('answers 404 for a malformed id before touching the database', async () => {
    const { service, prisma } = setup();

    await expectAppError(
      service.receiptPdf('abc', STAFF_A),
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 for an order out of scope or unknown', async () => {
    const { service, prisma } = setup({ order: null as unknown as ReturnType<typeof orderRow> });

    await expectAppError(
      service.receiptPdf(ORDER_ID, STAFF_A),
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 when the customer of the order is not visible', async () => {
    const { service, renderer } = setup({ customer: null });

    await expectAppError(
      service.receiptPdf(ORDER_ID, STAFF_A),
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
    );
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('skips the plan and the confirmer lookups when the order has none', async () => {
    const { service, prisma } = setup({ order: orderRow({ planId: null, confirmedById: null }) });

    await service.receiptPdf(ORDER_ID, STAFF_A);
    expect(prisma.plan.findUnique).not.toHaveBeenCalled();
    expect(prisma.adminUser.findUnique).not.toHaveBeenCalled();
  });

  it('names the file after the transfer code when the receipt number is missing', async () => {
    const { service } = setup({ order: orderRow({ receiptNo: null }) });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toMatchObject({
      fileName: 'LIC7K2Q9M.pdf',
    });
  });

  it('embeds a JPEG logo as a data URL of its own bytes', async () => {
    const readCompanyLogo = jest.fn(async () => ({ data: JPEG_BYTES, contentType: 'image/jpeg' }));
    const { service, renderedDoc } = setup({ logoKey: 'logos/x.jpg', readCompanyLogo });

    await service.receiptPdf(ORDER_ID, STAFF_A);
    expect(readCompanyLogo).toHaveBeenCalledTimes(1);
    expect(renderedDoc().images).toEqual({
      logo: `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`,
    });
  });

  /** Byte PNG của logo đã gửi cho renderer (data URL `image/png`). */
  function embeddedPng(doc: TDocumentDefinitions): Buffer {
    const logo = (doc.images as Record<string, string> | undefined)?.logo ?? '';
    const prefix = 'data:image/png;base64,';
    expect(logo.startsWith(prefix)).toBe(true);
    return Buffer.from(logo.slice(prefix.length), 'base64');
  }

  it.each([
    ['an RGBA', PNG_BYTES, 8, 8],
    ['a tiny interlaced', tinyInterlacedPng(), 4, 1],
  ])(
    'embeds %s PNG logo rewritten as non-interlaced RGB on white',
    async (_name, data, width, height) => {
      const readCompanyLogo = jest.fn(async () => ({ data, contentType: 'image/png' }));
      const { service, renderedDoc } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

      await service.receiptPdf(ORDER_ID, STAFF_A);
      const png = embeddedPng(renderedDoc());
      // pdfkit nhúng thẳng PNG RGB không interlace, không giải nén bất đồng bộ.
      expect(pngHeader(png)).toEqual({ width, height, colorType: 2, interlace: 0 });
      // Màu 200 với alpha 200 trộn lên nền trắng.
      const pixel = PNG.sync.read(png).data.subarray(0, 4);
      expect([...pixel]).toEqual([212, 212, 212, 255]);
    },
  );

  it('embeds a PNG logo of exactly 2048 × 2048 pixels', async () => {
    const readCompanyLogo = jest.fn(async () => ({
      data: blackBitmapPng(4096, 1024),
      contentType: 'image/png',
    }));
    const { service, renderedDoc } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

    await service.receiptPdf(ORDER_ID, STAFF_A);
    expect(pngHeader(embeddedPng(renderedDoc()))).toMatchObject({ width: 4096, height: 1024 });
  });

  it('prints without the logo when the logo file is missing (404)', async () => {
    const readCompanyLogo = jest.fn(async () => {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    });
    const { service, renderedDoc } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toMatchObject({ pdf: PDF });
    expect(renderedDoc().images).toBeUndefined();
  });

  it.each([
    ['WebP', WEBP_BYTES],
    ['unknown', Buffer.from('/etc/passwd', 'latin1')],
  ])('prints without the logo when the logo bytes are %s', async (_name, data) => {
    const readCompanyLogo = jest.fn(async () => ({ data, contentType: 'image/png' }));
    const { service, renderedDoc } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toMatchObject({ pdf: PDF });
    expect(renderedDoc().images).toBeUndefined();
  });

  it.each<[string, Buffer]>([
    ['has a wrong IDAT CRC', corruptIdatPng()],
    ...Object.entries(crashingPngs).map(([name, make]): [string, Buffer] => [
      `has ${name}`,
      make(),
    ]),
    ['is larger than 2048 × 2048 pixels', blackBitmapPng(4097, 1024)],
    ['is cut inside a chunk', rgbaPng().subarray(0, 40)],
    ['has no IHDR size', rgbaPng().subarray(0, 20)],
  ])('prints without the logo, rendering once, when the PNG logo %s', async (_name, data) => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const readCompanyLogo = jest.fn(async () => ({ data, contentType: 'image/png' }));
    const { service, renderer, renderedDoc } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toMatchObject({ pdf: PDF });
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(renderedDoc().images).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('prints again without the logo when the logo image is corrupt', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service, renderer } = setup({ logoKey: 'logos/x.png' });
    renderer.render.mockRejectedValueOnce(new Error('Invalid image: corrupt PNG'));

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).resolves.toMatchObject({ pdf: PDF });
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(renderer.render.mock.calls[0][0].images).toEqual({ logo: expect.any(String) });
    expect(renderer.render.mock.calls[1][0].images).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('lets a render failure without a logo through', async () => {
    const failure = new Error('boom');
    const { service, renderer } = setup();
    renderer.render.mockRejectedValueOnce(failure);

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).rejects.toBe(failure);
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it('lets an unexpected logo read failure through', async () => {
    const failure = new Error('EIO');
    const readCompanyLogo = jest.fn(async () => {
      throw failure;
    });
    const { service, renderer } = setup({ logoKey: 'logos/x.png', readCompanyLogo });

    await expect(service.receiptPdf(ORDER_ID, STAFF_A)).rejects.toBe(failure);
    expect(renderer.render).not.toHaveBeenCalled();
  });
});
