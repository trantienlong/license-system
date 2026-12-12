import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE,
  CUSTOMER_EXPORT_IDS_MAX,
  CUSTOMER_EXPORT_IDS_MESSAGE,
  CUSTOMER_LOCK_REASON_MAX_LENGTH,
  CUSTOMER_ORDER_REQUIRED_MESSAGE,
  CUSTOMER_ORDER_UNEXPECTED_MESSAGE,
  CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE,
  CUSTOMER_SORTS,
  CUSTOMER_STATUS_LABELS,
  CUSTOMER_TRANSFER_MAX,
  CUSTOMER_TRANSFER_TARGET_MESSAGE,
  CustomerActivation,
  CustomerStatus,
  CustomerStatusFilter,
  ORDER_PAYMENT_REQUIRED_MESSAGE,
  PLAN_MAX_DEVICES_MESSAGE,
  REASON_MAX_LENGTH,
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerPasswordSchema,
  customerSetExpirySchema,
  customerTransferOwnerSchema,
  customerUpdateSchema,
  customerUsernameSchema,
} from '../index';

const CREATE = {
  fullName: 'Nguyễn Văn Khách',
  username: 'khach.mot',
  password: 'Mat-khau-1',
};

const UUID = '6f1c0000-0000-4000-8000-00000000000a';
const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('customerCreateSchema', () => {
  it('trims, lowercases the username, fills null optional text and drops unknown keys', () => {
    const parsed = customerCreateSchema.parse({
      ...CREATE,
      fullName: '  Nguyễn Văn Khách ',
      username: ' Khach.Mot ',
      password: ' Mat-khau-1 ',
      ownerId: UUID,
      expiresAt: '2027-01-01T00:00:00Z',
    });
    expect(parsed).toEqual({
      fullName: 'Nguyễn Văn Khách',
      username: 'khach.mot',
      password: ' Mat-khau-1 ',
      phone: null,
      email: null,
      note: null,
    });
    expect(parsed).not.toHaveProperty('activation');
    expect(parsed).not.toHaveProperty('maxDevices');
  });

  it('keeps every field sent and turns empty or null optional values into null', () => {
    expect(
      customerCreateSchema.parse({
        ...CREATE,
        phone: ' 0901 234 567 ',
        email: ' khach@example.com ',
        note: ' Khách quen ',
        maxDevices: 3,
      }),
    ).toEqual({
      ...CREATE,
      phone: '0901 234 567',
      email: 'khach@example.com',
      note: 'Khách quen',
      maxDevices: 3,
    });
    expect(
      customerCreateSchema.parse({ ...CREATE, phone: '', email: null, note: '', maxDevices: null }),
    ).toEqual({ ...CREATE, phone: null, email: null, note: null, maxDevices: null });
  });

  it('accepts the length boundaries and rejects one character more', () => {
    const ok = {
      fullName: 'a'.repeat(100),
      username: 'a'.repeat(100),
      password: 'x'.repeat(256),
      phone: '0'.repeat(30),
      email: `${'a'.repeat(242)}@example.com`,
      note: 'n'.repeat(1000),
    };
    expect(customerCreateSchema.safeParse({ ...CREATE, ...ok }).success).toBe(true);
    expect(customerCreateSchema.safeParse({ ...CREATE, password: 'x'.repeat(8) }).success).toBe(
      true,
    );
    for (const [field, value, message] of [
      ['fullName', 'a'.repeat(101), 'Họ tên tối đa 100 ký tự.'],
      ['username', 'a'.repeat(101), 'Tên đăng nhập tối đa 100 ký tự.'],
      ['password', 'x'.repeat(257), 'Mật khẩu tối đa 256 ký tự.'],
      ['password', 'x'.repeat(7), 'Mật khẩu phải có ít nhất 8 ký tự.'],
      ['phone', '0'.repeat(31), 'Số điện thoại tối đa 30 ký tự.'],
      ['email', `${'a'.repeat(243)}@example.com`, 'Email tối đa 254 ký tự.'],
      ['note', 'n'.repeat(1001), 'Ghi chú tối đa 1000 ký tự.'],
    ] as const) {
      const result = customerCreateSchema.safeParse({ ...CREATE, [field]: value });
      expect(fields(result)).toEqual([field]);
      expect(messages(result)).toContain(message);
    }
  });

  it('asks for the full name, the username and the password when missing or blank', () => {
    for (const [input, field, message] of [
      [{ ...CREATE, fullName: undefined }, 'fullName', 'Nhập họ tên.'],
      [{ ...CREATE, fullName: '  ' }, 'fullName', 'Nhập họ tên.'],
      [{ ...CREATE, username: undefined }, 'username', 'Nhập tên đăng nhập.'],
      [{ ...CREATE, username: '   ' }, 'username', 'Nhập tên đăng nhập.'],
      [{ ...CREATE, password: undefined }, 'password', 'Nhập mật khẩu.'],
      [{ ...CREATE, password: '' }, 'password', 'Nhập mật khẩu.'],
    ] as const) {
      const result = customerCreateSchema.safeParse(input);
      expect(fields(result)).toEqual([field]);
      expect(messages(result)).toEqual([message]);
    }
  });

  it('rejects usernames with spaces, Vietnamese marks or other characters', () => {
    for (const username of ['khach mot', 'khách', '.khach', 'khach@x', 'khach/1']) {
      const result = customerCreateSchema.safeParse({ ...CREATE, username });
      expect(fields(result)).toEqual(['username']);
      expect(messages(result)).toEqual(['Tên đăng nhập chỉ gồm chữ không dấu, số và . _ -']);
    }
    expect(customerCreateSchema.parse({ ...CREATE, username: 'a_b-c.9' }).username).toBe('a_b-c.9');
  });

  it('checks the email and the phone pattern', () => {
    let result = customerCreateSchema.safeParse({ ...CREATE, email: 'abc' });
    expect(fields(result)).toEqual(['email']);
    expect(messages(result)).toEqual(['Email không đúng định dạng.']);
    result = customerCreateSchema.safeParse({ ...CREATE, phone: '09x' });
    expect(fields(result)).toEqual(['phone']);
  });

  it('accepts 1 to 100 devices and rejects the rest with one message', () => {
    for (const maxDevices of [1, 100]) {
      expect(customerCreateSchema.safeParse({ ...CREATE, maxDevices }).success).toBe(true);
    }
    for (const maxDevices of [0, 101, 1.5, -1, '2']) {
      const result = customerCreateSchema.safeParse({ ...CREATE, maxDevices });
      expect(fields(result)).toEqual(['maxDevices']);
      expect(messages(result)).toEqual([PLAN_MAX_DEVICES_MESSAGE]);
    }
  });

  it('accepts PENDING with order terms and ACTIVATE_NOW with order and payment, rejects the rest', () => {
    expect(
      customerCreateSchema.parse({
        ...CREATE,
        activation: 'PENDING',
        order: { planId: UUID.toUpperCase(), discountCode: ' giam50 ' },
      }),
    ).toMatchObject({
      activation: CustomerActivation.PENDING,
      order: { planId: UUID, discountCode: 'GIAM50' },
    });
    expect(
      customerCreateSchema.parse({
        ...CREATE,
        activation: 'ACTIVATE_NOW',
        order: { planId: UUID },
        payment: { ...PAYMENT, paidAt: '2027-01-08T05:00:00.000Z' },
      }),
    ).toMatchObject({
      activation: CustomerActivation.ACTIVATE_NOW,
      order: { planId: UUID },
      payment: { ...PAYMENT, paidAt: '2027-01-08T05:00:00.000Z' },
    });
    expect(CustomerActivation).toEqual({
      PENDING: 'PENDING',
      ACTIVATE_NOW: 'ACTIVATE_NOW',
      TRIAL: 'TRIAL',
    });
    for (const activation of ['BOGUS', null, '']) {
      const result = customerCreateSchema.safeParse({ ...CREATE, activation });
      expect(fields(result)).toEqual(['activation']);
      expect(messages(result)).toEqual([CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE]);
    }
    expect(CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE).toBe(
      'Chọn Chờ thanh toán, Kích hoạt ngay hoặc Dùng thử.',
    );
    expect(customerCreateSchema.safeParse({ ...CREATE, activation: undefined }).success).toBe(true);
  });

  it('accepts TRIAL without order or payment, and refuses them on their own field', () => {
    const parsed = customerCreateSchema.parse({ ...CREATE, activation: 'TRIAL', maxDevices: 2 });
    expect(parsed).toMatchObject({ activation: CustomerActivation.TRIAL, maxDevices: 2 });
    expect(parsed).not.toHaveProperty('order');
    expect(parsed).not.toHaveProperty('payment');

    let result = customerCreateSchema.safeParse({
      ...CREATE,
      activation: 'TRIAL',
      order: { planId: UUID },
    });
    expect(fields(result)).toEqual(['order']);
    expect(messages(result)).toEqual([CUSTOMER_ORDER_UNEXPECTED_MESSAGE]);

    result = customerCreateSchema.safeParse({ ...CREATE, activation: 'TRIAL', payment: PAYMENT });
    expect(fields(result)).toEqual(['payment']);
    expect(messages(result)).toEqual([CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE]);
  });

  it('asks for order terms with PENDING or ACTIVATE_NOW and refuses them without, on order', () => {
    let result = customerCreateSchema.safeParse({ ...CREATE, activation: 'PENDING' });
    expect(fields(result)).toEqual(['order']);
    expect(messages(result)).toEqual([CUSTOMER_ORDER_REQUIRED_MESSAGE]);
    expect(CUSTOMER_ORDER_REQUIRED_MESSAGE).toBe('Chọn gói hoặc tự nhập thời hạn.');

    result = customerCreateSchema.safeParse({
      ...CREATE,
      activation: 'ACTIVATE_NOW',
      payment: PAYMENT,
    });
    expect(fields(result)).toEqual(['order']);
    expect(messages(result)).toEqual([CUSTOMER_ORDER_REQUIRED_MESSAGE]);

    result = customerCreateSchema.safeParse({ ...CREATE, order: { planId: UUID } });
    expect(fields(result)).toEqual(['order']);
    expect(messages(result)).toEqual([CUSTOMER_ORDER_UNEXPECTED_MESSAGE]);
    expect(CUSTOMER_ORDER_UNEXPECTED_MESSAGE).toBe(
      'Chỉ gửi đơn khi chọn Chờ thanh toán hoặc Kích hoạt ngay.',
    );
  });

  it('asks for the payment with ACTIVATE_NOW only, on payment', () => {
    let result = customerCreateSchema.safeParse({
      ...CREATE,
      activation: 'ACTIVATE_NOW',
      order: { planId: UUID },
    });
    expect(fields(result)).toEqual(['payment']);
    expect(messages(result)).toEqual([ORDER_PAYMENT_REQUIRED_MESSAGE]);
    expect(ORDER_PAYMENT_REQUIRED_MESSAGE).toBe('Nhập thông tin đã thu.');

    for (const extra of [{ activation: 'PENDING', order: { planId: UUID } }, {}]) {
      result = customerCreateSchema.safeParse({ ...CREATE, ...extra, payment: PAYMENT });
      expect(fields(result)).toEqual(['payment']);
      expect(messages(result)).toEqual([CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE]);
    }
    expect(CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE).toBe(
      'Chỉ gửi thông tin đã thu khi chọn Kích hoạt ngay.',
    );

    result = customerCreateSchema.safeParse({
      ...CREATE,
      activation: 'ACTIVATE_NOW',
      order: { planId: UUID },
      payment: { paymentMethod: 'CARD' },
    });
    expect(fields(result)).toEqual(['payment.amountReceived', 'payment.paymentMethod']);
  });

  it('checks the order terms under order.*', () => {
    const base = { ...CREATE, activation: 'PENDING' };
    let result = customerCreateSchema.safeParse({
      ...base,
      order: { durationValue: 15, durationUnit: 'DAY' },
    });
    expect(fields(result)).toEqual(['order.listPrice']);
    expect(messages(result)).toEqual(['Nhập giá.']);
    result = customerCreateSchema.safeParse({ ...base, order: {} });
    expect(fields(result)).toEqual(['order.planId']);
    expect(
      customerCreateSchema.parse({
        ...base,
        order: { durationValue: 15, durationUnit: 'DAY', listPrice: 120000 },
      }).order,
    ).toEqual({ durationValue: 15, durationUnit: 'DAY', listPrice: 120000 });
  });

  it('keeps .shape for the form fields', () => {
    expect(customerCreateSchema.shape.order).toBeDefined();
    expect(customerCreateSchema.shape.activation).toBeDefined();
    expect(customerCreateSchema.shape.payment).toBeDefined();
  });

  it('exports the username and password rules for reuse (Story 3.6)', () => {
    expect(customerUsernameSchema.parse(' KHACH.Mot ')).toBe('khach.mot');
    expect(customerPasswordSchema.safeParse('1234567').success).toBe(false);
    expect(customerPasswordSchema.parse(' 12345678 ')).toBe(' 12345678 ');
  });
});

describe('customerListQuerySchema', () => {
  it('fills defaults and coerces paging from the query string', () => {
    expect(customerListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
    expect(customerListQuerySchema.parse({ page: '2', pageSize: '10' })).toMatchObject({
      page: 2,
      pageSize: 10,
    });
  });

  it('trims the search and drops it when empty', () => {
    expect(customerListQuerySchema.parse({ q: '  KH000001 ' }).q).toBe('KH000001');
    for (const q of ['', '   ']) {
      expect(customerListQuerySchema.parse({ q }).q).toBeUndefined();
    }
  });

  it('accepts every status filter and nothing else', () => {
    expect(Object.values(CustomerStatusFilter)).toEqual([
      'ACTIVE',
      'TRIAL',
      'EXPIRING_SOON',
      'EXPIRED',
      'PENDING_PAYMENT',
      'LOCKED',
    ]);
    for (const status of Object.values(CustomerStatusFilter)) {
      expect(customerListQuerySchema.parse({ status }).status).toBe(status);
    }
    for (const status of [CustomerStatus.DELETED, 'active', 'ALL']) {
      expect(fields(customerListQuerySchema.safeParse({ status }))).toEqual(['status']);
    }
  });

  it('lowercases planId and ownerId and rejects non-UUIDs', () => {
    expect(
      customerListQuerySchema.parse({ planId: UUID.toUpperCase(), ownerId: UUID.toUpperCase() }),
    ).toMatchObject({ planId: UUID, ownerId: UUID });
    expect(fields(customerListQuerySchema.safeParse({ planId: 'abc', ownerId: '' }))).toEqual([
      'planId',
      'ownerId',
    ]);
  });

  it('takes calendar dates and rejects expiresFrom after expiresTo on expiresTo', () => {
    expect(
      customerListQuerySchema.parse({ expiresFrom: '2026-12-01', expiresTo: '2026-12-01' }),
    ).toMatchObject({ expiresFrom: '2026-12-01', expiresTo: '2026-12-01' });
    expect(
      fields(customerListQuerySchema.safeParse({ expiresFrom: '2026-02-30', expiresTo: 'x' })),
    ).toEqual(['expiresFrom', 'expiresTo']);
    const result = customerListQuerySchema.safeParse({
      expiresFrom: '2026-12-03',
      expiresTo: '2026-12-02',
    });
    expect(fields(result)).toEqual(['expiresTo']);
    expect(messages(result)).toEqual(['Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.']);
  });

  it('accepts the listed sorts only', () => {
    expect(CUSTOMER_SORTS).toHaveLength(10);
    for (const sort of CUSTOMER_SORTS) {
      expect(customerListQuerySchema.parse({ sort }).sort).toBe(sort);
    }
    for (const sort of ['passwordHash:asc', 'code', 'expiresAt:up', '']) {
      expect(fields(customerListQuerySchema.safeParse({ sort }))).toEqual(['sort']);
    }
  });

  it('caps pageSize at 100 and the search at 100 characters', () => {
    expect(fields(customerListQuerySchema.safeParse({ pageSize: '101' }))).toEqual(['pageSize']);
    expect(customerListQuerySchema.safeParse({ q: 'a'.repeat(100) }).success).toBe(true);
    expect(fields(customerListQuerySchema.safeParse({ q: 'a'.repeat(101) }))).toEqual(['q']);
  });

  describe('export (Story 6.1)', () => {
    const IDS = [
      '6f1c0000-0000-4000-8000-00000000000a',
      '6f1c0000-0000-4000-8000-00000000000b',
      '6f1c0000-0000-4000-8000-00000000000c',
    ];

    it('keeps format=xlsx with the filters and lifts the page size cap only for it', () => {
      expect(
        customerListQuerySchema.parse({ format: 'xlsx', status: 'EXPIRING_SOON', pageSize: '500' }),
      ).toEqual({
        page: 1,
        pageSize: 500,
        sort: 'createdAt:desc',
        status: 'EXPIRING_SOON',
        format: 'xlsx',
      });
      expect(fields(customerListQuerySchema.safeParse({ pageSize: '500' }))).toEqual(['pageSize']);
    });

    it.each(['csv', 'XLSX', '', 'xls'])('rejects format %p', (format) => {
      expect(fields(customerListQuerySchema.safeParse({ format }))).toEqual(['format']);
    });

    it('splits ids on commas into lower-case UUIDs, in the given order', () => {
      expect(
        customerListQuerySchema.parse({
          format: 'xlsx',
          ids: `${IDS[2]!.toUpperCase()}, ${IDS[0]},${IDS[1]}`,
        }).ids,
      ).toEqual([IDS[2], IDS[0], IDS[1]]);
    });

    it('accepts up to the export limit of ids', () => {
      const many = Array.from(
        { length: CUSTOMER_EXPORT_IDS_MAX },
        (_, i) => `6f1c0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      );
      expect(customerListQuerySchema.parse({ ids: many.join(',') }).ids).toHaveLength(100);
      const result = customerListQuerySchema.safeParse({
        ids: [...many, IDS[0]].join(','),
      });
      expect(fields(result)).toEqual(['ids']);
      expect(messages(result)).toEqual(['Xuất tối đa 100 khách đã chọn mỗi lần.']);
    });

    it.each([
      ['an empty list', ''],
      ['a non-UUID', `${IDS[0]},abc`],
      ['a trailing comma', `${IDS[0]},`],
    ])('rejects %s', (_name, ids) => {
      const result = customerListQuerySchema.safeParse({ format: 'xlsx', ids });
      expect(fields(result).every((field) => field.startsWith('ids'))).toBe(true);
      expect(messages(result)).toContain(CUSTOMER_EXPORT_IDS_MESSAGE);
    });

    it('rejects a repeated ids parameter (array)', () => {
      expect(fields(customerListQuerySchema.safeParse({ ids: [IDS[0], IDS[1]] }))).toEqual(['ids']);
    });
  });
});

describe('CUSTOMER_STATUS_LABELS', () => {
  it('labels every customer status in Vietnamese, frozen', () => {
    expect(CUSTOMER_STATUS_LABELS).toEqual({
      ACTIVE: 'Đang hoạt động',
      TRIAL: 'Dùng thử',
      EXPIRING_SOON: 'Sắp hết hạn',
      EXPIRED: 'Hết hạn',
      LOCKED: 'Bị khóa',
      PENDING_PAYMENT: 'Chờ thanh toán',
      DELETED: 'Đã xóa',
    });
    expect(Object.keys(CUSTOMER_STATUS_LABELS).sort()).toEqual(
      Object.values(CustomerStatus).sort(),
    );
    expect(Object.isFrozen(CUSTOMER_STATUS_LABELS)).toBe(true);
  });
});

describe('customerUpdateSchema', () => {
  it('accepts an empty body (nothing to change)', () => {
    expect(customerUpdateSchema.parse({})).toEqual({});
  });

  it('trims, lowercases the username and turns empty optional text into null', () => {
    expect(
      customerUpdateSchema.parse({
        fullName: '  Tên mới ',
        username: ' Khach.Moi ',
        phone: ' 0909 000 111 ',
        email: '',
        note: ' Ghi chú mới ',
        maxDevices: 3,
      }),
    ).toEqual({
      fullName: 'Tên mới',
      username: 'khach.moi',
      phone: '0909 000 111',
      email: null,
      note: 'Ghi chú mới',
      maxDevices: 3,
    });
    expect(customerUpdateSchema.parse({ phone: null, note: '' })).toEqual({
      phone: null,
      note: null,
    });
  });

  it('rejects unknown and forbidden keys instead of dropping them', () => {
    for (const extra of [
      { code: 'KH000009' },
      { createdById: UUID },
      { ownerId: UUID },
      { expiresAt: '2027-01-01T00:00:00Z' },
      { password: 'Mat-khau-1' },
      { fullName: 'X', ownerId: UUID },
      { locked: true },
    ]) {
      const result = customerUpdateSchema.safeParse(extra);
      expect({ extra, success: result.success }).toEqual({ extra, success: false });
      expect(result.error?.issues.some((issue) => issue.code === 'unrecognized_keys')).toBe(true);
    }
  });

  it('asks for the full name and the username when sent blank', () => {
    let result = customerUpdateSchema.safeParse({ fullName: '   ' });
    expect(fields(result)).toEqual(['fullName']);
    expect(messages(result)).toEqual(['Nhập họ tên.']);
    result = customerUpdateSchema.safeParse({ username: '' });
    expect(fields(result)).toEqual(['username']);
    expect(messages(result)).toEqual(['Nhập tên đăng nhập.']);
    result = customerUpdateSchema.safeParse({ username: 'khách' });
    expect(fields(result)).toEqual(['username']);
  });

  it('rejects null, 0 and out-of-range device counts with one message', () => {
    for (const maxDevices of [null, 0, 101, 1.5, '2']) {
      const result = customerUpdateSchema.safeParse({ maxDevices });
      expect(fields(result)).toEqual(['maxDevices']);
      expect(messages(result)).toEqual([PLAN_MAX_DEVICES_MESSAGE]);
    }
    expect(customerUpdateSchema.parse({ maxDevices: 1 })).toEqual({ maxDevices: 1 });
    expect(customerUpdateSchema.parse({ maxDevices: 100 })).toEqual({ maxDevices: 100 });
  });

  it('checks the email, the phone and the lengths like the create schema', () => {
    expect(fields(customerUpdateSchema.safeParse({ email: 'abc' }))).toEqual(['email']);
    expect(fields(customerUpdateSchema.safeParse({ phone: '09x' }))).toEqual(['phone']);
    expect(fields(customerUpdateSchema.safeParse({ note: 'n'.repeat(1001) }))).toEqual(['note']);
    expect(fields(customerUpdateSchema.safeParse({ fullName: 'a'.repeat(101) }))).toEqual([
      'fullName',
    ]);
  });
});

describe('customerLockSchema', () => {
  it('trims the reason', () => {
    expect(customerLockSchema.parse({ reason: '  Nợ phí  ' })).toEqual({ reason: 'Nợ phí' });
  });

  it('asks for a reason when missing, empty or only spaces', () => {
    for (const input of [{}, { reason: '' }, { reason: '   ' }, { reason: null }]) {
      const result = customerLockSchema.safeParse(input);
      expect(fields(result)).toEqual(['reason']);
      expect(messages(result)).toEqual(['Nhập lý do khóa.']);
    }
  });

  it('accepts 500 characters and rejects one more', () => {
    expect(CUSTOMER_LOCK_REASON_MAX_LENGTH).toBe(500);
    expect(CUSTOMER_LOCK_REASON_MAX_LENGTH).toBe(REASON_MAX_LENGTH);
    expect(customerLockSchema.safeParse({ reason: 'a'.repeat(500) }).success).toBe(true);
    const result = customerLockSchema.safeParse({ reason: 'a'.repeat(501) });
    expect(fields(result)).toEqual(['reason']);
    expect(messages(result)).toEqual(['Lý do tối đa 500 ký tự.']);
  });
});

describe('customerSetExpirySchema (Story 2.11)', () => {
  it('accepts a calendar date with a trimmed reason, dropping unknown keys', () => {
    expect(
      customerSetExpirySchema.parse({
        expiryDate: '2027-03-15',
        reason: '  Bù lỗi  ',
        expiresAt: '2030-01-01T00:00:00.000Z',
      }),
    ).toEqual({ expiryDate: '2027-03-15', reason: 'Bù lỗi' });
    // Ngày đã qua và 29/02 năm nhuận đều hợp lệ (server không chặn ngày quá khứ).
    expect(
      customerSetExpirySchema.safeParse({ expiryDate: '2020-01-07', reason: 'x' }).success,
    ).toBe(true);
    expect(
      customerSetExpirySchema.safeParse({ expiryDate: '2028-02-29', reason: 'x' }).success,
    ).toBe(true);
  });

  it('asks for a date when missing and rejects anything but a real YYYY-MM-DD', () => {
    const missing = customerSetExpirySchema.safeParse({ reason: 'Bù lỗi' });
    expect(fields(missing)).toEqual(['expiryDate']);
    expect(messages(missing)).toEqual(['Chọn ngày hết hạn.']);
    for (const expiryDate of [
      '2027-02-30',
      '15/03/2027',
      '2027-03-15T10:00',
      '2027-3-15',
      '',
      20270315,
      null,
    ]) {
      const result = customerSetExpirySchema.safeParse({ expiryDate, reason: 'Bù lỗi' });
      expect(fields(result)).toEqual(['expiryDate']);
    }
    expect(
      messages(customerSetExpirySchema.safeParse({ expiryDate: '2027-02-30', reason: 'x' })),
    ).toEqual(['Ngày không hợp lệ, cần dạng YYYY-MM-DD.']);
  });

  it('asks for a reason when missing, empty or only spaces, and caps it at 500 characters', () => {
    for (const reason of [undefined, '', '   ', null]) {
      const result = customerSetExpirySchema.safeParse({ expiryDate: '2027-03-15', reason });
      expect(fields(result)).toEqual(['reason']);
      expect(messages(result)).toEqual(['Nhập lý do.']);
    }
    expect(REASON_MAX_LENGTH).toBe(500);
    expect(
      customerSetExpirySchema.safeParse({ expiryDate: '2027-03-15', reason: 'a'.repeat(500) })
        .success,
    ).toBe(true);
    const long = customerSetExpirySchema.safeParse({
      expiryDate: '2027-03-15',
      reason: 'a'.repeat(501),
    });
    expect(fields(long)).toEqual(['reason']);
    expect(messages(long)).toEqual(['Lý do tối đa 500 ký tự.']);
  });

  it('reports both fields of an empty body and keeps .shape for the form', () => {
    expect(fields(customerSetExpirySchema.safeParse({}))).toEqual(['expiryDate', 'reason']);
    expect(Object.keys(customerSetExpirySchema.shape)).toEqual(['expiryDate', 'reason']);
  });
});

describe('customerTransferOwnerSchema (Story 2.11)', () => {
  const OTHER = '7a2d0000-0000-4000-8000-000000000001';

  it('lower-cases every id, keeps duplicates for the server and drops unknown keys', () => {
    expect(
      customerTransferOwnerSchema.parse({
        customerIds: [UUID.toUpperCase(), OTHER, UUID],
        toStaffId: OTHER.toUpperCase(),
        ownerId: UUID,
      }),
    ).toEqual({ customerIds: [UUID, OTHER, UUID], toStaffId: OTHER });
  });

  it('asks for at least one and at most 100 customers', () => {
    expect(CUSTOMER_TRANSFER_MAX).toBe(100);
    for (const customerIds of [undefined, [], null, 'abc']) {
      const result = customerTransferOwnerSchema.safeParse({ customerIds, toStaffId: UUID });
      expect(fields(result)).toEqual(['customerIds']);
      expect(messages(result)).toEqual(['Chọn khách cần chuyển.']);
    }
    const max = Array.from({ length: 100 }, () => UUID);
    expect(
      customerTransferOwnerSchema.safeParse({ customerIds: max, toStaffId: OTHER }).success,
    ).toBe(true);
    const tooMany = customerTransferOwnerSchema.safeParse({
      customerIds: [...max, UUID],
      toStaffId: OTHER,
    });
    expect(fields(tooMany)).toEqual(['customerIds']);
    expect(messages(tooMany)).toEqual(['Chuyển tối đa 100 khách mỗi lần.']);
  });

  it('rejects an element that is not a UUID on its own index', () => {
    const result = customerTransferOwnerSchema.safeParse({
      customerIds: [UUID, 'abc', 12],
      toStaffId: OTHER,
    });
    expect(fields(result)).toEqual(['customerIds.1', 'customerIds.2']);
    expect(messages(result)).toEqual(['Khách không hợp lệ.', 'Khách không hợp lệ.']);
  });

  it('asks for the receiving staff when missing or not a UUID', () => {
    for (const toStaffId of [undefined, '', 'abc', null]) {
      const result = customerTransferOwnerSchema.safeParse({ customerIds: [UUID], toStaffId });
      expect(fields(result)).toEqual(['toStaffId']);
      expect(messages(result)).toEqual(['Chọn nhân viên nhận.']);
    }
    expect(CUSTOMER_TRANSFER_TARGET_MESSAGE).toBe('Nhân viên nhận không tồn tại hoặc đã bị tắt.');
  });
});

describe('customerAuditQuerySchema', () => {
  it('fills defaults and coerces paging from the query string', () => {
    expect(customerAuditQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(customerAuditQuerySchema.parse({ page: '2', pageSize: '5' })).toEqual({
      page: 2,
      pageSize: 5,
    });
  });

  it('caps pageSize at 100 and rejects page 0', () => {
    expect(customerAuditQuerySchema.safeParse({ pageSize: '100' }).success).toBe(true);
    expect(fields(customerAuditQuerySchema.safeParse({ pageSize: '101' }))).toEqual(['pageSize']);
    expect(fields(customerAuditQuerySchema.safeParse({ page: '0' }))).toEqual(['page']);
  });

  it('keeps format=xlsx without a page size cap (Story 6.1)', () => {
    expect(customerAuditQuerySchema.parse({ format: 'xlsx', pageSize: '101' })).toEqual({
      page: 1,
      pageSize: 101,
      format: 'xlsx',
    });
    expect(fields(customerAuditQuerySchema.safeParse({ format: 'csv' }))).toEqual(['format']);
  });
});
