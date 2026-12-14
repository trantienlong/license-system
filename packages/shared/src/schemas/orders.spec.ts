import { describe, expect, it } from 'vitest';
import {
  ORDER_DATE_FIELDS,
  ORDER_STATUS_LABELS,
  ORDER_TYPE_LABELS,
  OrderStatus,
  OrderType,
  customerOrdersQuerySchema,
  orderListQuerySchema,
  ORDER_CUSTOMER_INVALID_MESSAGE,
  PAYMENT_METHOD_LABELS,
  RECEIPT_IMAGE_MAX_BYTES,
  ORDER_CUSTOMER_REQUIRED_MESSAGE,
  ORDER_DURATION_UNIT_MESSAGE,
  ORDER_PLAN_INVALID_MESSAGE,
  ORDER_TERMS_BOTH_MESSAGE,
  ORDER_TERMS_REQUIRED_MESSAGE,
  PLAN_DURATION_VALUE_MESSAGE,
  PLAN_PRICE_MESSAGE,
  orderCreateQuerySchema,
  orderCreateSchema,
  orderPaymentSchema,
  orderQuoteSchema,
  orderTermsSchema,
  orderVoidSchema,
} from '../index';

const PLAN_ID = '6f1c0000-0000-4000-8000-00000000000a';
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const MANUAL = { durationValue: 15, durationUnit: 'DAY', listPrice: 120000 } as const;

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('orderTermsSchema', () => {
  it('accepts a plan alone, lower-casing its id and dropping unknown keys', () => {
    expect(
      orderTermsSchema.parse({ planId: PLAN_ID.toUpperCase(), status: 'COMPLETED', usedCount: 3 }),
    ).toEqual({ planId: PLAN_ID });
  });

  it('accepts a manual duration with its price, without a plan', () => {
    expect(orderTermsSchema.parse(MANUAL)).toEqual(MANUAL);
    expect(orderTermsSchema.parse({ ...MANUAL, planId: null, listPrice: 0 })).toEqual({
      ...MANUAL,
      planId: null,
      listPrice: 0,
    });
  });

  it('asks for the price of a manual duration on listPrice', () => {
    const result = orderTermsSchema.safeParse({ durationValue: 15, durationUnit: 'DAY' });
    expect(fields(result)).toEqual(['listPrice']);
    expect(messages(result)).toEqual(['Nhập giá.']);
  });

  it('asks for every missing manual field on its own path', () => {
    const result = orderTermsSchema.safeParse({ listPrice: 120000 });
    expect(fields(result)).toEqual(['durationValue', 'durationUnit']);
    expect(messages(result)).toEqual(['Nhập thời hạn.', ORDER_DURATION_UNIT_MESSAGE]);
  });

  it('asks for a plan or a manual duration on planId when neither is sent', () => {
    for (const input of [{}, { planId: null, durationValue: null }, { discountCode: 'GIAM50' }]) {
      const result = orderTermsSchema.safeParse(input);
      expect(fields(result)).toEqual(['planId']);
      expect(messages(result)).toEqual([ORDER_TERMS_REQUIRED_MESSAGE]);
    }
    expect(ORDER_TERMS_REQUIRED_MESSAGE).toBe('Chọn gói hoặc tự nhập thời hạn.');
  });

  it('rejects a plan together with any manual field on planId', () => {
    for (const extra of [
      MANUAL,
      { durationValue: 1 },
      { listPrice: 0 },
      { durationUnit: 'YEAR' },
    ]) {
      const result = orderTermsSchema.safeParse({ planId: PLAN_ID, ...extra });
      expect(fields(result)).toEqual(['planId']);
      expect(messages(result)).toEqual([ORDER_TERMS_BOTH_MESSAGE]);
    }
  });

  it('checks the ranges of the manual fields and the plan id', () => {
    for (const [input, field, message] of [
      [{ ...MANUAL, durationValue: 0 }, 'durationValue', PLAN_DURATION_VALUE_MESSAGE],
      [{ ...MANUAL, durationValue: 3651 }, 'durationValue', PLAN_DURATION_VALUE_MESSAGE],
      [{ ...MANUAL, durationValue: 1.5 }, 'durationValue', PLAN_DURATION_VALUE_MESSAGE],
      [{ ...MANUAL, durationUnit: 'WEEK' }, 'durationUnit', ORDER_DURATION_UNIT_MESSAGE],
      [{ ...MANUAL, listPrice: -1 }, 'listPrice', PLAN_PRICE_MESSAGE],
      [{ ...MANUAL, listPrice: 1_000_000_001 }, 'listPrice', PLAN_PRICE_MESSAGE],
      [{ ...MANUAL, listPrice: '120000' }, 'listPrice', PLAN_PRICE_MESSAGE],
      [{ planId: 'abc' }, 'planId', ORDER_PLAN_INVALID_MESSAGE],
    ] as const) {
      const result = orderTermsSchema.safeParse(input);
      expect(fields(result)).toEqual([field]);
      expect(messages(result)).toEqual([message]);
    }
  });

  it('trims and upper-cases the discount code, and turns an empty one into null', () => {
    expect(orderTermsSchema.parse({ planId: PLAN_ID, discountCode: ' giam50 ' })).toEqual({
      planId: PLAN_ID,
      discountCode: 'GIAM50',
    });
    for (const discountCode of ['', '   ', null]) {
      expect(orderTermsSchema.parse({ planId: PLAN_ID, discountCode }).discountCode).toBeNull();
    }
    expect(orderTermsSchema.parse({ planId: PLAN_ID })).not.toHaveProperty('discountCode');
    const result = orderTermsSchema.safeParse({ planId: PLAN_ID, discountCode: 'A'.repeat(31) });
    expect(fields(result)).toEqual(['discountCode']);
    expect(messages(result)).toEqual(['Mã tối đa 30 ký tự.']);
  });

  it('keeps .shape for the form fields', () => {
    expect(Object.keys(orderTermsSchema.shape).sort()).toEqual([
      'discountCode',
      'durationUnit',
      'durationValue',
      'listPrice',
      'planId',
    ]);
  });
});

describe('orderQuoteSchema', () => {
  it('takes an optional customer, lower-cased', () => {
    expect(orderQuoteSchema.parse({ planId: PLAN_ID })).toEqual({ planId: PLAN_ID });
    expect(orderQuoteSchema.parse({ planId: PLAN_ID, customerId: null })).toEqual({
      planId: PLAN_ID,
      customerId: null,
    });
    expect(
      orderQuoteSchema.parse({ planId: PLAN_ID, customerId: CUSTOMER_ID.toUpperCase() }),
    ).toEqual({ planId: PLAN_ID, customerId: CUSTOMER_ID });
    const result = orderQuoteSchema.safeParse({ planId: PLAN_ID, customerId: 'x' });
    expect(fields(result)).toEqual(['customerId']);
    expect(messages(result)).toEqual([ORDER_CUSTOMER_INVALID_MESSAGE]);
  });

  it('checks the terms like orderTermsSchema', () => {
    const result = orderQuoteSchema.safeParse({ customerId: CUSTOMER_ID });
    expect(fields(result)).toEqual(['planId']);
    expect(fields(orderQuoteSchema.safeParse({ durationValue: 15, durationUnit: 'DAY' }))).toEqual([
      'listPrice',
    ]);
  });
});

describe('orderCreateSchema', () => {
  it('requires the customer, lower-cased, and fills a null note', () => {
    expect(
      orderCreateSchema.parse({ customerId: CUSTOMER_ID.toUpperCase(), planId: PLAN_ID }),
    ).toEqual({ customerId: CUSTOMER_ID, planId: PLAN_ID, note: null });
    for (const customerId of [undefined, null]) {
      const result = orderCreateSchema.safeParse({ customerId, planId: PLAN_ID });
      expect(fields(result)).toEqual(['customerId']);
      expect(messages(result)).toEqual([ORDER_CUSTOMER_REQUIRED_MESSAGE]);
    }
    expect(messages(orderCreateSchema.safeParse({ customerId: 'abc', planId: PLAN_ID }))).toEqual([
      ORDER_CUSTOMER_INVALID_MESSAGE,
    ]);
  });

  it('trims the note, turns an empty one into null and caps it at 1000 characters', () => {
    const base = { customerId: CUSTOMER_ID, ...MANUAL };
    expect(orderCreateSchema.parse({ ...base, note: ' Gia hạn sớm ' }).note).toBe('Gia hạn sớm');
    expect(orderCreateSchema.parse({ ...base, note: '' }).note).toBeNull();
    expect(orderCreateSchema.safeParse({ ...base, note: 'n'.repeat(1000) }).success).toBe(true);
    expect(fields(orderCreateSchema.safeParse({ ...base, note: 'n'.repeat(1001) }))).toEqual([
      'note',
    ]);
  });

  it('asks for the price of a manual duration and rejects a plan with a manual duration', () => {
    const missing = orderCreateSchema.safeParse({
      customerId: CUSTOMER_ID,
      durationValue: 15,
      durationUnit: 'DAY',
    });
    expect(fields(missing)).toEqual(['listPrice']);
    expect(messages(missing)).toEqual(['Nhập giá.']);
    expect(
      fields(orderCreateSchema.safeParse({ customerId: CUSTOMER_ID, planId: PLAN_ID, ...MANUAL })),
    ).toEqual(['planId']);
  });
});

const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;

describe('orderPaymentSchema', () => {
  it('accepts a payment, with paidAt absent, null or an ISO time with an offset', () => {
    expect(orderPaymentSchema.parse(PAYMENT)).toEqual(PAYMENT);
    expect(orderPaymentSchema.parse({ ...PAYMENT, paidAt: null })).toEqual({
      ...PAYMENT,
      paidAt: null,
    });
    for (const paidAt of ['2027-01-08T05:00:00.000Z', '2027-01-08T12:00:00+07:00']) {
      expect(orderPaymentSchema.parse({ ...PAYMENT, paymentMethod: 'CASH', paidAt })).toEqual({
        ...PAYMENT,
        paymentMethod: 'CASH',
        paidAt,
      });
    }
    expect(orderPaymentSchema.parse({ ...PAYMENT, amountReceived: 0 }).amountReceived).toBe(0);
    expect(orderPaymentSchema.parse({ ...PAYMENT, extra: 1 })).not.toHaveProperty('extra');
  });

  it('asks for the amount and the method when missing', () => {
    const result = orderPaymentSchema.safeParse({});
    expect(fields(result)).toEqual(['amountReceived', 'paymentMethod']);
    expect(messages(result)).toEqual([
      'Nhập số tiền thực nhận.',
      'Chọn phương thức: chuyển khoản hoặc tiền mặt.',
    ]);
    expect(fields(orderPaymentSchema.safeParse({ ...PAYMENT, amountReceived: null }))).toEqual([
      'amountReceived',
    ]);
  });

  it('rejects each wrong field on its own path', () => {
    const range = 'Số tiền thực nhận phải là số nguyên VND từ 0 đến 1.000.000.000.';
    for (const [input, field, message] of [
      [{ ...PAYMENT, amountReceived: -1 }, 'amountReceived', range],
      [{ ...PAYMENT, amountReceived: 1.5 }, 'amountReceived', range],
      [{ ...PAYMENT, amountReceived: 1_000_000_001 }, 'amountReceived', range],
      [{ ...PAYMENT, amountReceived: 'abc' }, 'amountReceived', range],
      [{ ...PAYMENT, amountReceived: '450000' }, 'amountReceived', range],
      [
        { ...PAYMENT, paymentMethod: 'CARD' },
        'paymentMethod',
        'Chọn phương thức: chuyển khoản hoặc tiền mặt.',
      ],
      [{ ...PAYMENT, paidAt: '08/01/2027' }, 'paidAt', 'Ngày nhận không hợp lệ.'],
      [{ ...PAYMENT, paidAt: '2027-01-08T05:00:00' }, 'paidAt', 'Ngày nhận không hợp lệ.'],
      [{ ...PAYMENT, paidAt: '' }, 'paidAt', 'Ngày nhận không hợp lệ.'],
      [{ ...PAYMENT, paidAt: '0000-01-08T05:00:00.000Z' }, 'paidAt', 'Ngày nhận không hợp lệ.'],
    ] as const) {
      const result = orderPaymentSchema.safeParse(input);
      expect(fields(result)).toEqual([field]);
      expect(messages(result)).toEqual([message]);
    }
  });

  it('labels the methods and caps receipt images at 5 MB', () => {
    expect(PAYMENT_METHOD_LABELS).toEqual({ BANK_TRANSFER: 'Chuyển khoản', CASH: 'Tiền mặt' });
    expect(RECEIPT_IMAGE_MAX_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe('orderCreateSchema with payment', () => {
  it('keeps an optional payment and checks it under payment.*', () => {
    const base = { customerId: CUSTOMER_ID, planId: PLAN_ID };
    expect(orderCreateSchema.parse(base)).not.toHaveProperty('payment');
    expect(orderCreateSchema.parse({ ...base, payment: PAYMENT }).payment).toEqual(PAYMENT);
    const result = orderCreateSchema.safeParse({ ...base, payment: { amountReceived: -1 } });
    expect(fields(result)).toEqual(['payment.amountReceived', 'payment.paymentMethod']);
  });
});

describe('orderCreateQuerySchema', () => {
  it('turns confirm into a boolean, false when absent', () => {
    expect(orderCreateQuerySchema.parse({ confirm: 'true' })).toEqual({ confirm: true });
    expect(orderCreateQuerySchema.parse({ confirm: 'false' })).toEqual({ confirm: false });
    expect(orderCreateQuerySchema.parse({})).toEqual({ confirm: false });
    expect(orderCreateQuerySchema.parse({ other: 'x' })).toEqual({ confirm: false });
  });

  it('rejects any other value on confirm', () => {
    for (const confirm of ['yes', '1', 'TRUE', '']) {
      const result = orderCreateQuerySchema.safeParse({ confirm });
      expect(fields(result)).toEqual(['confirm']);
      expect(messages(result)).toEqual(['confirm chỉ nhận true hoặc false.']);
    }
  });
});

describe('orderVoidSchema (Story 2.11)', () => {
  it('trims the reason and drops unknown keys', () => {
    expect(orderVoidSchema.parse({ reason: '  Khách hoàn tiền  ', status: 'PENDING' })).toEqual({
      reason: 'Khách hoàn tiền',
    });
  });

  it('asks for a reason when missing, empty or only spaces, and caps it at 500 characters', () => {
    for (const input of [{}, { reason: '' }, { reason: '   ' }, { reason: null }, { reason: 5 }]) {
      const result = orderVoidSchema.safeParse(input);
      expect(fields(result)).toEqual(['reason']);
      expect(messages(result)).toEqual(['Nhập lý do hủy giao dịch.']);
    }
    expect(orderVoidSchema.safeParse({ reason: 'a'.repeat(500) }).success).toBe(true);
    const long = orderVoidSchema.safeParse({ reason: 'a'.repeat(501) });
    expect(fields(long)).toEqual(['reason']);
    expect(messages(long)).toEqual(['Lý do tối đa 500 ký tự.']);
  });
});

describe('order labels (Story 2.12)', () => {
  it('labels every status and type in Vietnamese, frozen', () => {
    expect(ORDER_STATUS_LABELS).toEqual({
      PENDING: 'Chờ thanh toán',
      COMPLETED: 'Hoàn tất',
      CANCELLED: 'Đã hủy',
      VOIDED: 'Đã hủy giao dịch',
    });
    expect(Object.keys(ORDER_STATUS_LABELS)).toEqual(Object.values(OrderStatus));
    expect(ORDER_TYPE_LABELS).toEqual({ NEW: 'Mua mới', RENEWAL: 'Gia hạn' });
    expect(Object.keys(ORDER_TYPE_LABELS)).toEqual(Object.values(OrderType));
    expect(Object.isFrozen(ORDER_STATUS_LABELS)).toBe(true);
    expect(Object.isFrozen(ORDER_TYPE_LABELS)).toBe(true);
    expect(ORDER_DATE_FIELDS).toEqual(['createdAt', 'paidAt']);
  });
});

describe('orderListQuerySchema (Story 2.12)', () => {
  const STAFF_ID = '2b3c0000-0000-4000-8000-000000000002';

  it('fills paging and date field defaults, dropping unknown keys', () => {
    expect(orderListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      dateField: 'createdAt',
    });
    expect(orderListQuerySchema.parse({ customerId: CUSTOMER_ID })).toEqual({
      page: 1,
      pageSize: 20,
      dateField: 'createdAt',
    });
  });

  it('keeps format=xlsx and lifts the page size cap only for it (Story 6.1)', () => {
    expect(orderListQuerySchema.parse({ format: 'xlsx', pageSize: '500' })).toEqual({
      page: 1,
      pageSize: 500,
      dateField: 'createdAt',
      format: 'xlsx',
    });
    expect(fields(orderListQuerySchema.safeParse({ pageSize: '500' }))).toEqual(['pageSize']);
    expect(fields(orderListQuerySchema.safeParse({ format: 'csv' }))).toEqual(['format']);
  });

  it('coerces paging and keeps every filter, lower-casing ids', () => {
    expect(
      orderListQuerySchema.parse({
        page: '3',
        pageSize: '50',
        status: 'COMPLETED',
        planId: PLAN_ID.toUpperCase(),
        createdById: STAFF_ID.toUpperCase(),
        dateField: 'paidAt',
        from: '2027-01-09',
        to: '2027-01-09',
      }),
    ).toEqual({
      page: 3,
      pageSize: 50,
      status: 'COMPLETED',
      planId: PLAN_ID,
      createdById: STAFF_ID,
      dateField: 'paidAt',
      from: '2027-01-09',
      to: '2027-01-09',
    });
  });

  it('accepts one open end of the date range', () => {
    expect(orderListQuerySchema.parse({ from: '2027-01-01' }).from).toBe('2027-01-01');
    expect(orderListQuerySchema.parse({ to: '2027-01-31' }).to).toBe('2027-01-31');
  });

  it('reports a range that ends before it starts on to', () => {
    const result = orderListQuerySchema.safeParse({ from: '2027-01-10', to: '2027-01-09' });
    expect(fields(result)).toEqual(['to']);
    expect(messages(result)).toEqual(['Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.']);
  });

  it.each([
    ['status', { status: 'FOO' }],
    ['status', { status: 'pending' }],
    ['dateField', { dateField: 'x' }],
    ['dateField', { dateField: 'updatedAt' }],
    ['pageSize', { pageSize: '101' }],
    ['page', { page: '0' }],
    ['planId', { planId: 'abc' }],
    ['createdById', { createdById: '123' }],
    ['from', { from: '2027-02-30' }],
    ['to', { to: '09/01/2027' }],
  ])('rejects a bad %s', (field, input) => {
    expect(fields(orderListQuerySchema.safeParse(input))).toEqual([field]);
  });

  it('caps pageSize at 100', () => {
    expect(orderListQuerySchema.safeParse({ pageSize: '100' }).success).toBe(true);
  });
});

describe('customerOrdersQuerySchema (Story 2.12)', () => {
  it('fills paging defaults, coerces strings and drops other keys', () => {
    expect(customerOrdersQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(
      customerOrdersQuerySchema.parse({ page: '2', pageSize: '5', status: 'PENDING' }),
    ).toEqual({ page: 2, pageSize: 5 });
  });

  it('keeps format=xlsx without a page size cap (Story 6.1)', () => {
    expect(customerOrdersQuerySchema.parse({ format: 'xlsx', pageSize: '1000' })).toEqual({
      page: 1,
      pageSize: 1000,
      format: 'xlsx',
    });
    expect(fields(customerOrdersQuerySchema.safeParse({ format: 'XLSX' }))).toEqual(['format']);
  });

  it('caps pageSize at 100 and rejects page 0', () => {
    expect(customerOrdersQuerySchema.safeParse({ pageSize: '100' }).success).toBe(true);
    expect(fields(customerOrdersQuerySchema.safeParse({ pageSize: '101' }))).toEqual(['pageSize']);
    expect(fields(customerOrdersQuerySchema.safeParse({ page: '0' }))).toEqual(['page']);
  });
});
