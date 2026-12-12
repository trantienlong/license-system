import { describe, expect, it } from 'vitest';
import { staffCreateSchema, staffListQuerySchema, staffUpdateSchema } from '../index';

const CREATE = {
  fullName: 'Nguyễn Văn An',
  username: 'an.nguyen',
  password: 'Temp-Pass-1',
};

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('staffCreateSchema', () => {
  it('trims, lowercases the username and fills defaults', () => {
    expect(
      staffCreateSchema.parse({
        ...CREATE,
        fullName: '  Nguyễn Văn An ',
        username: ' An.Nguyen ',
        password: ' Temp-Pass-1 ',
        role: 'ADMIN',
      }),
    ).toEqual({
      fullName: 'Nguyễn Văn An',
      username: 'an.nguyen',
      password: ' Temp-Pass-1 ',
      phone: null,
      zalo: null,
      email: null,
      commissionRate: 0,
      isActive: true,
    });
  });

  it('turns empty optional text into null and keeps the rest', () => {
    expect(
      staffCreateSchema.parse({
        ...CREATE,
        phone: ' 0901 234 567 ',
        zalo: '',
        email: '',
        commissionRate: 10.5,
        isActive: false,
      }),
    ).toMatchObject({ phone: '0901 234 567', zalo: null, email: null, commissionRate: 10.5 });
    expect(staffCreateSchema.parse({ ...CREATE, email: null, phone: null }).email).toBeNull();
    expect(staffCreateSchema.parse({ ...CREATE, email: ' an@example.com ' }).email).toBe(
      'an@example.com',
    );
  });

  it('rejects a malformed email on the email field', () => {
    const result = staffCreateSchema.safeParse({ ...CREATE, email: 'abc' });
    expect(fields(result)).toEqual(['email']);
    expect(messages(result)).toEqual(['Email không đúng định dạng.']);
  });

  it('rejects usernames outside the allowed characters', () => {
    for (const username of ['an nguyen', 'nguyễn', '.an', 'an@x']) {
      const result = staffCreateSchema.safeParse({ ...CREATE, username });
      expect(messages(result)).toEqual(['Tên đăng nhập chỉ gồm chữ không dấu, số và . _ -']);
    }
    expect(messages(staffCreateSchema.safeParse({ ...CREATE, username: '   ' }))).toEqual([
      'Nhập tên đăng nhập.',
    ]);
    expect(staffCreateSchema.safeParse({ ...CREATE, username: 'a'.repeat(101) }).success).toBe(
      false,
    );
  });

  it('requires a temporary password of 8 to 256 characters', () => {
    expect(messages(staffCreateSchema.safeParse({ ...CREATE, password: '1234567' }))).toEqual([
      'Mật khẩu tạm phải có ít nhất 8 ký tự.',
    ]);
    expect(staffCreateSchema.safeParse({ ...CREATE, password: 'x'.repeat(256) }).success).toBe(
      true,
    );
    expect(staffCreateSchema.safeParse({ ...CREATE, password: 'x'.repeat(257) }).success).toBe(
      false,
    );
  });

  it('accepts a commission rate of 0 to 100 with at most 2 decimals', () => {
    for (const commissionRate of [0, 0.29, 10.55, 100]) {
      expect(staffCreateSchema.safeParse({ ...CREATE, commissionRate }).success).toBe(true);
    }
    for (const commissionRate of [-1, 100.01, 10.555, '10', null]) {
      const result = staffCreateSchema.safeParse({ ...CREATE, commissionRate });
      expect(messages(result)).toEqual([
        'Tỉ lệ hoa hồng phải từ 0 đến 100, tối đa 2 chữ số thập phân.',
      ]);
    }
  });

  it('asks for the full name when it is missing or blank', () => {
    for (const input of [
      { ...CREATE, fullName: undefined },
      { ...CREATE, fullName: '  ' },
    ]) {
      expect(messages(staffCreateSchema.safeParse(input))).toEqual(['Nhập họ tên.']);
    }
  });

  it('requires the full name and checks the phone pattern', () => {
    expect(fields(staffCreateSchema.safeParse({ ...CREATE, fullName: ' ' }))).toEqual(['fullName']);
    expect(fields(staffCreateSchema.safeParse({ ...CREATE, phone: '09x' }))).toEqual(['phone']);
  });
});

describe('staffUpdateSchema', () => {
  it('keeps only the fields sent and strips username, password, role', () => {
    expect(
      staffUpdateSchema.parse({
        fullName: ' An ',
        username: 'x',
        password: 'y',
        role: 'ADMIN',
      }),
    ).toEqual({ fullName: 'An' });
    expect(staffUpdateSchema.parse({})).toEqual({});
  });

  it('clears optional text with empty string or null', () => {
    expect(staffUpdateSchema.parse({ email: '', phone: null, isActive: false })).toEqual({
      email: null,
      phone: null,
      isActive: false,
    });
  });
});

describe('staffListQuerySchema', () => {
  it('coerces paging from the query string', () => {
    expect(staffListQuerySchema.parse({ page: '2', pageSize: '50' })).toEqual({
      page: 2,
      pageSize: 50,
    });
    expect(staffListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(staffListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });

  it('keeps format=xlsx without a page size cap (Story 6.1)', () => {
    expect(staffListQuerySchema.parse({ format: 'xlsx', pageSize: '101' })).toEqual({
      page: 1,
      pageSize: 101,
      format: 'xlsx',
    });
    expect(fields(staffListQuerySchema.safeParse({ format: 'csv' }))).toEqual(['format']);
    expect(fields(staffListQuerySchema.safeParse({ pageSize: '101' }))).toEqual(['pageSize']);
  });
});
