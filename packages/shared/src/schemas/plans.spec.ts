import { describe, expect, it } from 'vitest';
import {
  PLAN_DURATION_VALUE_MESSAGE,
  PLAN_MAX_DEVICES_MESSAGE,
  PLAN_PRICE_MESSAGE,
  PLAN_REORDER_DUPLICATE_MESSAGE,
  planCreateSchema,
  planReorderSchema,
  planUpdateSchema,
} from '../index';

const CREATE = {
  name: 'Gói 3 tháng',
  durationValue: 3,
  durationUnit: 'MONTH',
  price: 1_250_000,
};

const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
const G3_UPPER = '6F1C0000-0000-4000-8000-00000000000A';

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('planCreateSchema', () => {
  it('trims the name, fills defaults and drops unknown keys', () => {
    expect(
      planCreateSchema.parse({ ...CREATE, name: '  Gói 3 tháng ', sortOrder: 7, deletedAt: null }),
    ).toEqual({
      name: 'Gói 3 tháng',
      description: null,
      durationValue: 3,
      durationUnit: 'MONTH',
      price: 1_250_000,
      maxDevices: 1,
      isActive: true,
      isDefaultRenewal: false,
    });
  });

  it('turns an empty description into null and trims the rest', () => {
    expect(planCreateSchema.parse({ ...CREATE, description: '' }).description).toBeNull();
    expect(planCreateSchema.parse({ ...CREATE, description: null }).description).toBeNull();
    expect(planCreateSchema.parse({ ...CREATE, description: ' Dùng cho 2 máy ' }).description).toBe(
      'Dùng cho 2 máy',
    );
  });

  it('keeps explicit flags and device count', () => {
    expect(
      planCreateSchema.parse({
        ...CREATE,
        maxDevices: 3,
        isActive: false,
        isDefaultRenewal: true,
      }),
    ).toMatchObject({ maxDevices: 3, isActive: false, isDefaultRenewal: true });
  });

  it('requires a name of 1 to 100 characters', () => {
    for (const name of [undefined, '', '   ']) {
      const result = planCreateSchema.safeParse({ ...CREATE, name });
      expect(fields(result)).toEqual(['name']);
      expect(messages(result)).toEqual(['Nhập tên gói.']);
    }
    expect(planCreateSchema.safeParse({ ...CREATE, name: 'a'.repeat(100) }).success).toBe(true);
    expect(messages(planCreateSchema.safeParse({ ...CREATE, name: 'a'.repeat(101) }))).toEqual([
      'Tên gói tối đa 100 ký tự.',
    ]);
  });

  it('limits the description to 500 characters', () => {
    expect(planCreateSchema.safeParse({ ...CREATE, description: 'a'.repeat(500) }).success).toBe(
      true,
    );
    expect(
      messages(planCreateSchema.safeParse({ ...CREATE, description: 'a'.repeat(501) })),
    ).toEqual(['Mô tả tối đa 500 ký tự.']);
  });

  it('accepts a whole duration of 1 to 3650 in DAY, MONTH or YEAR', () => {
    for (const durationUnit of ['DAY', 'MONTH', 'YEAR']) {
      expect(planCreateSchema.safeParse({ ...CREATE, durationUnit }).success).toBe(true);
    }
    expect(planCreateSchema.safeParse({ ...CREATE, durationValue: 1 }).success).toBe(true);
    expect(planCreateSchema.safeParse({ ...CREATE, durationValue: 3650 }).success).toBe(true);
    for (const durationValue of [0, -1, 3651, 1.5, '3']) {
      const result = planCreateSchema.safeParse({ ...CREATE, durationValue });
      expect(fields(result)).toEqual(['durationValue']);
      expect(messages(result)).toEqual([PLAN_DURATION_VALUE_MESSAGE]);
    }
    for (const durationValue of [undefined, null]) {
      expect(messages(planCreateSchema.safeParse({ ...CREATE, durationValue }))).toEqual([
        'Nhập thời hạn.',
      ]);
    }
  });

  it('rejects an unknown duration unit', () => {
    for (const durationUnit of ['WEEK', 'month', undefined]) {
      const result = planCreateSchema.safeParse({ ...CREATE, durationUnit });
      expect(fields(result)).toEqual(['durationUnit']);
      expect(messages(result)).toEqual(['Chọn đơn vị thời hạn: ngày, tháng hoặc năm.']);
    }
  });

  it('accepts a whole VND price from 0 to 1.000.000.000', () => {
    expect(planCreateSchema.safeParse({ ...CREATE, price: 0 }).success).toBe(true);
    expect(planCreateSchema.safeParse({ ...CREATE, price: 1_000_000_000 }).success).toBe(true);
    for (const price of [-1, 1_000_000_001, 99.5, Number.NaN, Infinity, '1000']) {
      const result = planCreateSchema.safeParse({ ...CREATE, price });
      expect(fields(result)).toEqual(['price']);
      expect(messages(result)).toEqual([PLAN_PRICE_MESSAGE]);
    }
    expect(messages(planCreateSchema.safeParse({ ...CREATE, price: null }))).toEqual(['Nhập giá.']);
  });

  it('accepts 1 to 100 devices', () => {
    expect(planCreateSchema.safeParse({ ...CREATE, maxDevices: 100 }).success).toBe(true);
    for (const maxDevices of [0, 101, 1.5]) {
      const result = planCreateSchema.safeParse({ ...CREATE, maxDevices });
      expect(fields(result)).toEqual(['maxDevices']);
      expect(messages(result)).toEqual([PLAN_MAX_DEVICES_MESSAGE]);
    }
    expect(messages(planCreateSchema.safeParse({ ...CREATE, maxDevices: null }))).toEqual([
      'Nhập số máy.',
    ]);
  });

  it('reports every wrong field at once', () => {
    const result = planCreateSchema.safeParse({ durationUnit: 'WEEK', price: -1, maxDevices: 0 });
    expect(fields(result).sort()).toEqual(
      ['durationUnit', 'durationValue', 'maxDevices', 'name', 'price'].sort(),
    );
  });

  it('exposes a plain object shape for form rules', () => {
    expect(planCreateSchema.shape.name.safeParse('').success).toBe(false);
    expect(planCreateSchema.shape.price.safeParse(0).success).toBe(true);
  });
});

describe('planUpdateSchema', () => {
  it('keeps an empty body empty (no default re-activates the plan)', () => {
    expect(planUpdateSchema.parse({})).toEqual({});
  });

  it('keeps only the sent fields, trimmed, and drops unknown keys', () => {
    expect(
      planUpdateSchema.parse({ name: ' Gói năm ', description: '', sortOrder: 3, deletedAt: null }),
    ).toEqual({ name: 'Gói năm', description: null });
    expect(planUpdateSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(planUpdateSchema.parse({ isDefaultRenewal: true })).toEqual({ isDefaultRenewal: true });
  });

  it('validates the sent fields with the create messages', () => {
    const result = planUpdateSchema.safeParse({ name: '', price: 1.5, isActive: 'yes' });
    expect(fields(result)).toEqual(['name', 'price', 'isActive']);
    expect(messages(result)).toEqual([
      'Nhập tên gói.',
      PLAN_PRICE_MESSAGE,
      'Chọn đang bán hoặc ngừng bán.',
    ]);
  });
});

describe('planReorderSchema', () => {
  it('lowercases the ids and keeps their order', () => {
    expect(planReorderSchema.parse({ ids: [G3_UPPER, G1, G2] })).toEqual({
      ids: [G3_UPPER.toLowerCase(), G1, G2],
    });
  });

  it('rejects duplicate ids, also after lowercasing, on the ids field', () => {
    for (const ids of [
      [G1, G2, G1],
      [G3_UPPER, G3_UPPER.toLowerCase()],
    ]) {
      const result = planReorderSchema.safeParse({ ids });
      expect(fields(result)).toEqual(['ids']);
      expect(messages(result)).toEqual([PLAN_REORDER_DUPLICATE_MESSAGE]);
    }
  });

  it('requires 1 to 500 UUIDs', () => {
    expect(messages(planReorderSchema.safeParse({ ids: [] }))).toEqual(['Chọn ít nhất một gói.']);
    expect(fields(planReorderSchema.safeParse({}))).toEqual(['ids']);
    expect(fields(planReorderSchema.safeParse({ ids: [G1, 'abc'] }))).toEqual(['ids.1']);
    expect(messages(planReorderSchema.safeParse({ ids: [G1, 'abc'] }))).toEqual([
      'Mã gói không hợp lệ.',
    ]);
    const many = Array.from(
      { length: 501 },
      (_, i) => `6f1c0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    expect(planReorderSchema.safeParse({ ids: many.slice(0, 500) }).success).toBe(true);
    expect(messages(planReorderSchema.safeParse({ ids: many }))).toEqual(['Tối đa 500 gói.']);
  });
});
