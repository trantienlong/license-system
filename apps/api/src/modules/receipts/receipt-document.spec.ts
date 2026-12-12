import {
  CUSTOMER_FULL_NAME_MAX_LENGTH,
  DurationUnit,
  OrderStatus,
  PLAN_NAME_MAX_LENGTH,
  PaymentMethod,
  REASON_MAX_LENGTH,
  STAFF_FULL_NAME_MAX_LENGTH,
} from '@license-system/shared';
import { PNG } from 'pngjs';
import { readPdf } from '../../../test/support/pdf-text';
import {
  type ReceiptCompany,
  type ReceiptInput,
  type ReceiptOrder,
  receiptDocument,
  receiptView,
} from './receipt-document';
import { ReceiptPdfRenderer } from './receipt-pdf';

/** 08/01/2027 12:00 giờ VN. */
const PAID_AT = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 10/02/2027 23:59:59 giờ VN. */
const FEB_10_END = new Date('2027-02-10T16:59:59.000Z');
/** 01/01/2027 23:59:59 giờ VN. */
const JAN_01_END = new Date('2027-01-01T16:59:59.000Z');
/** 08/04/2027 23:59:59 giờ VN. */
const APR_08_END = new Date('2027-04-08T16:59:59.000Z');
/** 09/01/2027 09:00 giờ VN. */
const VOIDED_AT = new Date('2027-01-09T02:00:00.000Z');

/** Số tiền như `formatVnd` in: dấu cách trước `₫` là NBSP. */
const vnd = (digits: string) => `${digits}\u00a0₫`;

/** Thời gian chờ của test dựng PDF thật (pdfmake + tiến trình `pdf-parse` riêng). */
const RENDER_TIMEOUT_MS = 30_000;

const COMPANY: ReceiptCompany = {
  name: 'Công ty TNHH Phần mềm Việt',
  address: '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
  phone: '028 3822 1234',
  zalo: '0909 123 456',
};
const EMPTY_COMPANY: ReceiptCompany = { name: '', address: '', phone: '', zalo: '' };

function order(overrides: Partial<ReceiptOrder> = {}): ReceiptOrder {
  return {
    status: OrderStatus.COMPLETED,
    receiptNo: 'PT-202701-0001',
    transferCode: 'LIC7K2Q9M',
    planId: '9c4f0000-0000-4000-8000-000000000001',
    durationValue: 1,
    durationUnit: DurationUnit.MONTH,
    listPrice: 500_000,
    discountAmount: 50_000,
    amountDue: 450_000,
    amountReceived: 450_000,
    paymentMethod: PaymentMethod.BANK_TRANSFER,
    paidAt: PAID_AT,
    prevExpiresAt: JAN_10_END,
    newExpiresAt: FEB_10_END,
    voidedAt: null,
    voidReason: null,
    ...overrides,
  };
}

function input(overrides: Partial<ReceiptInput> = {}): ReceiptInput {
  return {
    order: order(),
    customer: { code: 'KH000123', fullName: 'Nguyễn Văn B' },
    planName: '1 tháng',
    confirmerName: 'Nhân viên A',
    company: COMPANY,
    ...overrides,
  };
}

/** Giá trị của dòng có nhãn `label`. */
function row(input: ReceiptInput, label: string): string | undefined {
  return receiptView(input).rows.find(([name]) => name === label)?.[1];
}

/**
 * Chuỗi dài đúng `length` ký tự: chữ hoa có dấu (rộng hơn chữ thường, ca xấu nhất còn thực tế) và có
 * khoảng trắng để xuống dòng như tên thật.
 */
function long(length: number): string {
  return 'NGUYỄN HOÀNG MƯỜNG ĐỨC '.repeat(Math.ceil(length / 23)).slice(0, length);
}

/** Ảnh PNG thật 8 × 8. */
function png(): Buffer {
  return PNG.sync.write(new PNG({ width: 8, height: 8 }));
}

describe('receiptView', () => {
  it('lists the receipt rows in order with formatted values', () => {
    const view = receiptView(input());
    expect(view).toEqual({
      company: {
        name: 'Công ty TNHH Phần mềm Việt',
        lines: [
          '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
          'Điện thoại: 028 3822 1234',
          'Zalo: 0909 123 456',
        ],
      },
      receiptNo: 'PT-202701-0001',
      rows: [
        ['Khách hàng', 'Nguyễn Văn B (KH000123)'],
        ['Gói', '1 tháng'],
        ['Thời hạn áp dụng', 'Từ 10/01/2027 đến 10/02/2027'],
        ['Giá', vnd('500.000')],
        ['Giảm giá', vnd('50.000')],
        ['Thực thu', vnd('450.000')],
        ['Bằng chữ', 'Bốn trăm năm mươi nghìn đồng'],
        ['Phương thức', 'Chuyển khoản'],
        ['Người thu', 'Nhân viên A'],
        ['Ngày thu', '08/01/2027'],
      ],
      collector: 'Nhân viên A',
      voided: null,
    });
  });

  it('starts the applied term at the previous expiry when it is after the payment date', () => {
    expect(row(input(), 'Thời hạn áp dụng')).toBe('Từ 10/01/2027 đến 10/02/2027');
  });

  it('starts the applied term at the payment date when there was no previous expiry', () => {
    const value = row(input({ order: order({ prevExpiresAt: null }) }), 'Thời hạn áp dụng');
    expect(value).toBe('Từ 08/01/2027 đến 10/02/2027');
  });

  it('starts the applied term at the payment date when the customer had already expired', () => {
    const expired = order({
      planId: null,
      durationValue: 3,
      prevExpiresAt: JAN_01_END,
      newExpiresAt: APR_08_END,
    });
    const view = receiptView(input({ order: expired, planName: null }));
    expect(view.rows.slice(1, 3)).toEqual([
      ['Gói', '3 tháng'],
      ['Thời hạn áp dụng', 'Từ 08/01/2027 đến 08/04/2027'],
    ]);
  });

  it('starts the applied term at the previous expiry when the payment date is missing', () => {
    expect(row(input({ order: order({ paidAt: null }) }), 'Thời hạn áp dụng')).toBe(
      'Từ 10/01/2027 đến 10/02/2027',
    );
  });

  it('uses the Vietnam calendar day at the UTC day boundary', () => {
    // 07/01/2027 17:30 UTC = 08/01/2027 00:30 giờ VN.
    const late = order({ paidAt: new Date('2027-01-07T17:30:00.000Z'), prevExpiresAt: null });
    expect(row(input({ order: late }), 'Ngày thu')).toBe('08/01/2027');
    expect(row(input({ order: late }), 'Thời hạn áp dụng')).toBe('Từ 08/01/2027 đến 10/02/2027');
  });

  it('reads a manual term without a plan as the duration', () => {
    const manual = order({ planId: null, durationValue: 3, durationUnit: DurationUnit.MONTH });
    expect(row(input({ order: manual, planName: null }), 'Gói')).toBe('3 tháng');
  });

  it('falls back to the amount due when the received amount is missing', () => {
    const view = receiptView(
      input({ order: order({ amountReceived: null, amountDue: 1_000_005 }) }),
    );
    expect(view.rows.slice(5, 7)).toEqual([
      ['Thực thu', vnd('1.000.005')],
      ['Bằng chữ', 'Một triệu không trăm lẻ năm đồng'],
    ]);
  });

  it('prints a dash for missing payment method, collector and dates', () => {
    const view = receiptView(
      input({
        order: order({
          paymentMethod: null,
          paidAt: null,
          prevExpiresAt: null,
          newExpiresAt: null,
        }),
        confirmerName: null,
      }),
    );
    expect(view.rows.slice(7)).toEqual([
      ['Phương thức', '—'],
      ['Người thu', '—'],
      ['Ngày thu', '—'],
    ]);
    expect(view.rows[2]).toEqual(['Thời hạn áp dụng', 'Từ — đến —']);
    expect(view.collector).toBeNull();
  });

  it('reads the cash payment label', () => {
    expect(row(input({ order: order({ paymentMethod: PaymentMethod.CASH }) }), 'Phương thức')).toBe(
      'Tiền mặt',
    );
  });

  it('collapses whitespace and line breaks in every user-entered string', () => {
    const view = receiptView(
      input({
        order: order({
          status: OrderStatus.VOIDED,
          voidedAt: VOIDED_AT,
          voidReason: ' Nhập\n\u0085nhầm\t ',
        }),
        customer: { code: ' KH000123\n', fullName: 'Nguyễn\nVăn  B ' },
        planName: 'Gói\u00851 tháng',
        confirmerName: '\nNhân viên\nA',
        company: {
          name: 'Công ty\nViệt',
          address: '12\nNguyễn Huệ',
          phone: '\n',
          zalo: '0909\n123',
        },
      }),
    );
    expect(view.company).toEqual({
      name: 'Công ty Việt',
      lines: ['12 Nguyễn Huệ', 'Zalo: 0909 123'],
    });
    expect(view.rows[0]).toEqual(['Khách hàng', 'Nguyễn Văn B (KH000123)']);
    expect(view.rows[1]).toEqual(['Gói', 'Gói 1 tháng']);
    expect(view.rows[8]).toEqual(['Người thu', 'Nhân viên A']);
    expect(view.collector).toBe('Nhân viên A');
    expect(view.voided).toEqual({ date: '09/01/2027', reason: 'Nhập nhầm' });
  });

  it('drops empty company lines and the empty company name', () => {
    expect(receiptView(input({ company: EMPTY_COMPANY })).company).toEqual({ name: '', lines: [] });
    expect(receiptView(input({ company: { ...EMPTY_COMPANY, phone: '0909' } })).company).toEqual({
      name: '',
      lines: ['Điện thoại: 0909'],
    });
  });

  it('falls back to the transfer code without a receipt number', () => {
    expect(receiptView(input({ order: order({ receiptNo: null }) })).receiptNo).toBe('LIC7K2Q9M');
  });

  it('marks a voided order with the void date and reason', () => {
    const voided = order({
      status: OrderStatus.VOIDED,
      voidedAt: VOIDED_AT,
      voidReason: 'Nhập nhầm',
    });
    expect(receiptView(input({ order: voided })).voided).toEqual({
      date: '09/01/2027',
      reason: 'Nhập nhầm',
    });
  });
});

describe('receiptDocument', () => {
  it('builds an A5 portrait page with Roboto and no logo or watermark by default', () => {
    const doc = receiptDocument(receiptView(input()), null);
    expect(doc).toMatchObject({
      pageSize: 'A5',
      pageMargins: [20, 20, 20, 20],
      defaultStyle: { font: 'Roboto', fontSize: 9 },
      info: { title: 'Phiếu thu PT-202701-0001' },
    });
    expect(doc.images).toBeUndefined();
    expect(doc.watermark).toBeUndefined();
  });

  it('adds the watermark of a voided order', () => {
    const voided = order({ status: OrderStatus.VOIDED, voidedAt: VOIDED_AT, voidReason: 'Nhầm' });
    expect(receiptDocument(receiptView(input({ order: voided })), null).watermark).toEqual({
      text: 'ĐÃ HỦY',
      color: '#cf1322',
      opacity: 0.2,
      bold: true,
    });
  });

  it('puts the logo data URL only in the images dictionary', () => {
    const dataUrl = `data:image/png;base64,${png().toString('base64')}`;
    expect(receiptDocument(receiptView(input()), dataUrl).images).toEqual({ logo: dataUrl });
  });
});

describe('receipt PDF (pdfmake + Roboto)', () => {
  const renderer = new ReceiptPdfRenderer();

  async function render(receipt: ReceiptInput, logo: string | null = null): Promise<Buffer> {
    return renderer.render(receiptDocument(receiptView(receipt), logo));
  }

  it(
    'renders one A5 page with embedded Roboto and the exact Vietnamese text (TCCN 1, 2)',
    async () => {
      const pdf = await render(input());
      const raw = pdf.toString('latin1');
      expect(raw.startsWith('%PDF-')).toBe(true);
      expect(raw).toContain('/MediaBox [0 0 419.53 595.28]');
      expect(raw).toContain('/FontFile2');
      expect(raw).toContain('Roboto');
      expect(raw).not.toMatch(/\/BaseFont \/(Helvetica|Times|Courier)/);
      expect(raw).not.toContain('/Subtype /Image');

      const { text, pages } = readPdf(pdf);
      expect(pages).toBe(1);
      for (const expected of [
        'Công ty TNHH Phần mềm Việt',
        '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
        'Điện thoại: 028 3822 1234',
        'Zalo: 0909 123 456',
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
        'Người nộp tiền',
        'Người thu tiền',
        '(Ký, ghi rõ họ tên)',
      ]) {
        expect(text).toContain(expected);
      }
      expect(text).not.toContain('ĐÃ HỦY');
    },
    RENDER_TIMEOUT_MS,
  );

  it(
    'stamps ĐÃ HỦY with the void reason on a voided order (TCCN 3)',
    async () => {
      const voided = order({
        status: OrderStatus.VOIDED,
        voidedAt: VOIDED_AT,
        voidReason: 'Nhập nhầm',
      });
      const { text, pages } = readPdf(await render(input({ order: voided })));
      expect(pages).toBe(1);
      expect(text).toContain('ĐÃ HỦY ngày 09/01/2027. Lý do: Nhập nhầm');
      expect(text).toContain('Số: PT-202701-0001');
    },
    RENDER_TIMEOUT_MS,
  );

  it(
    'prints without empty lines or dangling labels when the company is not configured',
    async () => {
      const { text, pages } = readPdf(await render(input({ company: EMPTY_COMPANY })));
      expect(pages).toBe(1);
      expect(text.startsWith('PHIẾU THU')).toBe(true);
      expect(text).not.toContain('Điện thoại');
      expect(text).not.toContain('Zalo');
    },
    RENDER_TIMEOUT_MS,
  );

  it(
    'embeds the logo image at the top',
    async () => {
      const pdf = await render(input(), `data:image/png;base64,${png().toString('base64')}`);
      expect(pdf.toString('latin1')).toContain('/Subtype /Image');
      expect(readPdf(pdf).pages).toBe(1);
    },
    RENDER_TIMEOUT_MS,
  );

  it('rejects with an Error when the logo bytes are a corrupt image', async () => {
    const corrupt = Buffer.alloc(64, 5);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(corrupt);
    await expect(
      render(input(), `data:image/png;base64,${corrupt.toString('base64')}`),
    ).rejects.toThrow(/Invalid image/);
  });

  it(
    'stays on one page when every field has its maximum length',
    async () => {
      const longest = input({
        order: order({
          status: OrderStatus.VOIDED,
          voidedAt: VOIDED_AT,
          voidReason: long(REASON_MAX_LENGTH),
          listPrice: 999_999_999,
          discountAmount: 0,
          amountDue: 999_999_999,
          amountReceived: 999_999_999,
        }),
        customer: { code: 'KH999999', fullName: long(CUSTOMER_FULL_NAME_MAX_LENGTH) },
        planName: long(PLAN_NAME_MAX_LENGTH),
        confirmerName: long(STAFF_FULL_NAME_MAX_LENGTH),
        company: { name: long(200), address: long(500), phone: '0'.repeat(30), zalo: long(100) },
      });
      const pdf = await render(longest, `data:image/png;base64,${png().toString('base64')}`);
      const { text, pages } = readPdf(pdf);
      expect(pages).toBe(1);
      expect(text).toContain('Chín trăm chín mươi chín triệu');
      expect(text).toContain('Người thu tiền');
    },
    RENDER_TIMEOUT_MS,
  );

  it.each([
    ['\\n', '\n'],
    ['U+0085 (NEL)', '\u0085'],
  ])(
    'stays on one page when maximum-length fields are full of %s line breaks',
    async (_name, newline) => {
      /** `length` ký tự, cứ hai ký tự lại một ngắt dòng (pdfmake coi mỗi ngắt dòng là bắt buộc). */
      const broken = (length: number) => `X${newline}`.repeat(length / 2);
      const longest = input({
        order: order({
          status: OrderStatus.VOIDED,
          voidedAt: VOIDED_AT,
          voidReason: broken(REASON_MAX_LENGTH),
        }),
        customer: { code: 'KH999999', fullName: broken(CUSTOMER_FULL_NAME_MAX_LENGTH) },
        planName: broken(PLAN_NAME_MAX_LENGTH),
        confirmerName: broken(STAFF_FULL_NAME_MAX_LENGTH),
        company: {
          name: broken(200),
          address: broken(500),
          phone: `0${newline}`.repeat(15),
          zalo: broken(100),
        },
      });
      const pdf = await render(longest, `data:image/png;base64,${png().toString('base64')}`);
      const { text, pages } = readPdf(pdf);
      expect(pages).toBe(1);
      expect(text).toContain('Người thu tiền');
    },
    RENDER_TIMEOUT_MS,
  );
});
