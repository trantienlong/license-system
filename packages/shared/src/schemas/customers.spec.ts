import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE,
  CUSTOMER_SORTS,
  CustomerStatus,
  CustomerStatusFilter,
  PLAN_MAX_DEVICES_MESSAGE,
  customerCreateSchema,
  customerListQuerySchema,
  customerPasswordSchema,
  customerUsernameSchema,
} from '../index';

const CREATE = {
  fullName: 'Nguyễn Văn Khách',
  username: 'khach.mot',
  password: 'Mat-khau-1',
};

const UUID = '6f1c0000-0000-4000-8000-00000000000a';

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

  it('rejects every activation value until stories 2.7, 2.9, 2.10 add them', () => {
    for (const activation of ['PENDING', 'ACTIVATE_NOW', 'TRIAL', null, '']) {
      const result = customerCreateSchema.safeParse({ ...CREATE, activation });
      expect(fields(result)).toEqual(['activation']);
      expect(messages(result)).toEqual([CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE]);
    }
    expect(customerCreateSchema.safeParse({ ...CREATE, activation: undefined }).success).toBe(true);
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
});
