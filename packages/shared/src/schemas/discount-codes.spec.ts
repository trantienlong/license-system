import { describe, expect, it } from 'vitest';
import {
  DISCOUNT_CODE_PATTERN_MESSAGE,
  DISCOUNT_DATE_MESSAGE,
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_FIXED_MESSAGE,
  DISCOUNT_MAX_USES_MESSAGE,
  DISCOUNT_PERCENT_MESSAGE,
  DISCOUNT_PLAN_DUPLICATE_MESSAGE,
  PLAN_PRICE_MESSAGE,
  discountCodeCreateSchema,
  discountCodeUpdateSchema,
  discountValidateSchema,
} from '../index';

const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
const G1_UPPER = G1.toUpperCase();

const CREATE = { code: 'GIAM50', type: 'PERCENT', value: 50 };

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('discountCodeCreateSchema (TCCN 1, 3)', () => {
  it('trims and upper-cases the code, fills defaults and drops unknown keys', () => {
    expect(
      discountCodeCreateSchema.parse({
        ...CREATE,
        code: ' giam50 ',
        usedCount: 9,
        deletedAt: null,
      }),
    ).toEqual({
      code: 'GIAM50',
      type: 'PERCENT',
      value: 50,
      startDate: null,
      endDate: null,
      maxUses: null,
      planIds: [],
      isActive: true,
    });
  });

  it('keeps every field of a full code and lower-cases plan ids', () => {
    expect(
      discountCodeCreateSchema.parse({
        code: 'tet-2027_a',
        type: 'FIXED',
        value: 30_000,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        maxUses: 10,
        planIds: [G1_UPPER, G2],
        isActive: false,
      }),
    ).toEqual({
      code: 'TET-2027_A',
      type: 'FIXED',
      value: 30_000,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      maxUses: 10,
      planIds: [G1, G2],
      isActive: false,
    });
  });

  it('requires a code of 1 to 30 letters, digits, - or _', () => {
    for (const code of [undefined, '', '   ']) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, code });
      expect(fields(result)).toEqual(['code']);
      expect(messages(result)).toEqual(['Nhập mã.']);
    }
    expect(discountCodeCreateSchema.safeParse({ ...CREATE, code: 'A'.repeat(30) }).success).toBe(
      true,
    );
    expect(
      messages(discountCodeCreateSchema.safeParse({ ...CREATE, code: 'A'.repeat(31) })),
    ).toEqual(['Mã tối đa 30 ký tự.']);
    for (const code of ['GIẢM50', 'GIAM 50', 'GIAM.50', 'GIAM@50', 'đ']) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, code });
      expect(fields(result)).toEqual(['code']);
      expect(messages(result)).toEqual([DISCOUNT_CODE_PATTERN_MESSAGE]);
    }
  });

  it('requires a known type', () => {
    for (const type of [undefined, 'percent', 'AMOUNT']) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, type });
      expect(fields(result)).toEqual(['type']);
    }
  });

  it.each([
    ['PERCENT', 1],
    ['PERCENT', 100],
    ['FIXED', 1],
    ['FIXED', 1_000_000_000],
  ])('accepts %s %s', (type, value) => {
    expect(discountCodeCreateSchema.safeParse({ ...CREATE, type, value }).success).toBe(true);
  });

  it.each([
    ['PERCENT', 0, DISCOUNT_PERCENT_MESSAGE],
    ['PERCENT', 101, DISCOUNT_PERCENT_MESSAGE],
    ['PERCENT', 12.5, DISCOUNT_PERCENT_MESSAGE],
    ['FIXED', 0, DISCOUNT_FIXED_MESSAGE],
    ['FIXED', -5, DISCOUNT_FIXED_MESSAGE],
    ['FIXED', 1000.5, DISCOUNT_FIXED_MESSAGE],
    ['FIXED', 1_000_000_001, DISCOUNT_FIXED_MESSAGE],
  ])('rejects %s %s with one issue on value', (type, value, message) => {
    const result = discountCodeCreateSchema.safeParse({ ...CREATE, type, value });
    expect(fields(result)).toEqual(['value']);
    expect(messages(result)).toEqual([message]);
  });

  it('asks for a missing value and does not check it against the type', () => {
    for (const value of [undefined, null]) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, value });
      expect(fields(result)).toEqual(['value']);
      expect(messages(result)).toEqual(['Nhập giá trị giảm.']);
    }
    expect(messages(discountCodeCreateSchema.safeParse({ ...CREATE, value: '50' }))).toEqual([
      'Giá trị giảm phải là số.',
    ]);
  });

  it('accepts a range of one day and open ends', () => {
    for (const range of [
      { startDate: '2026-12-01', endDate: '2026-12-01' },
      { startDate: '2026-12-01', endDate: null },
      { startDate: null, endDate: '2026-12-31' },
    ]) {
      expect(discountCodeCreateSchema.safeParse({ ...CREATE, ...range }).success).toBe(true);
    }
  });

  it('rejects an end date before the start date on endDate', () => {
    const result = discountCodeCreateSchema.safeParse({
      ...CREATE,
      startDate: '2026-12-31',
      endDate: '2026-12-01',
    });
    expect(fields(result)).toEqual(['endDate']);
    expect(messages(result)).toEqual([DISCOUNT_DATE_ORDER_MESSAGE]);
  });

  it('rejects dates that are not YYYY-MM-DD days, without comparing them', () => {
    for (const startDate of ['2026-02-30', '01/12/2026', '', '2026-12-01T00:00:00Z', 20261201]) {
      const result = discountCodeCreateSchema.safeParse({
        ...CREATE,
        startDate,
        endDate: '2026-01-01',
      });
      expect(fields(result)).toEqual(['startDate']);
      expect(messages(result)).toEqual([DISCOUNT_DATE_MESSAGE]);
    }
  });

  it('takes max uses as a whole number from 1, or null for no limit', () => {
    expect(discountCodeCreateSchema.parse({ ...CREATE, maxUses: 1 }).maxUses).toBe(1);
    expect(discountCodeCreateSchema.parse({ ...CREATE, maxUses: null }).maxUses).toBeNull();
    for (const maxUses of [0, -1, 2.5, 1_000_000_001, '10']) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, maxUses });
      expect(fields(result)).toEqual(['maxUses']);
      expect(messages(result)).toEqual([DISCOUNT_MAX_USES_MESSAGE]);
    }
  });

  it('rejects duplicate plans, also when they differ only in case', () => {
    for (const planIds of [
      [G1, G1],
      [G1, G1_UPPER],
    ]) {
      const result = discountCodeCreateSchema.safeParse({ ...CREATE, planIds });
      expect(fields(result)).toEqual(['planIds']);
      expect(messages(result)).toEqual([DISCOUNT_PLAN_DUPLICATE_MESSAGE]);
    }
  });

  it('rejects malformed plan ids and too many plans', () => {
    expect(fields(discountCodeCreateSchema.safeParse({ ...CREATE, planIds: ['abc'] }))).toEqual([
      'planIds.0',
    ]);
    expect(fields(discountCodeCreateSchema.safeParse({ ...CREATE, planIds: G1 }))).toEqual([
      'planIds',
    ]);
    const many = Array.from(
      { length: 501 },
      (_, i) => `6f1c0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    expect(fields(discountCodeCreateSchema.safeParse({ ...CREATE, planIds: many }))).toEqual([
      'planIds',
    ]);
  });

  it('reports every wrong field at once', () => {
    const result = discountCodeCreateSchema.safeParse({
      code: 'giảm',
      type: 'PERCENT',
      value: 101,
      startDate: '2026-12-31',
      endDate: '2026-12-01',
      maxUses: 0,
    });
    expect(fields(result).sort()).toEqual(['code', 'endDate', 'maxUses', 'value']);
  });
});

describe('discountCodeUpdateSchema', () => {
  it('turns an empty body into no change', () => {
    expect(discountCodeUpdateSchema.parse({})).toEqual({});
  });

  it('keeps only the fields sent, normalized like create', () => {
    expect(
      discountCodeUpdateSchema.parse({
        code: ' tet ',
        endDate: null,
        maxUses: null,
        planIds: [],
        usedCount: 0,
      }),
    ).toEqual({ code: 'TET', endDate: null, maxUses: null, planIds: [] });
  });

  it('checks value against type only when both are sent', () => {
    expect(discountCodeUpdateSchema.safeParse({ value: 101 }).success).toBe(true);
    expect(discountCodeUpdateSchema.safeParse({ type: 'PERCENT' }).success).toBe(true);
    const result = discountCodeUpdateSchema.safeParse({ type: 'PERCENT', value: 101 });
    expect(fields(result)).toEqual(['value']);
    expect(messages(result)).toEqual([DISCOUNT_PERCENT_MESSAGE]);
    expect(discountCodeUpdateSchema.safeParse({ type: 'FIXED', value: 101 }).success).toBe(true);
  });

  it('checks the date order only when both dates are sent', () => {
    expect(discountCodeUpdateSchema.safeParse({ endDate: '2026-01-01' }).success).toBe(true);
    const result = discountCodeUpdateSchema.safeParse({
      startDate: '2026-12-31',
      endDate: '2026-12-01',
    });
    expect(fields(result)).toEqual(['endDate']);
  });

  it('validates each field like create', () => {
    const result = discountCodeUpdateSchema.safeParse({
      code: 'A B',
      maxUses: 0,
      planIds: [G1, G1],
      isActive: 'yes',
    });
    expect(fields(result)).toEqual(['code', 'maxUses', 'planIds', 'isActive']);
  });
});

describe('discountValidateSchema', () => {
  it('trims and upper-cases the code without checking its characters', () => {
    expect(
      discountValidateSchema.parse({ code: ' giảm 50 ', planId: G1_UPPER, listPrice: 100_000 }),
    ).toEqual({ code: 'GIẢM 50', planId: G1, listPrice: 100_000 });
  });

  it('accepts a missing or null plan (order with a typed-in duration)', () => {
    expect(discountValidateSchema.parse({ code: 'm1', listPrice: 0 })).toEqual({
      code: 'M1',
      listPrice: 0,
    });
    expect(discountValidateSchema.parse({ code: 'm1', planId: null, listPrice: 0 }).planId).toBe(
      null,
    );
  });

  it('rejects an empty code, a malformed plan and a bad list price', () => {
    expect(fields(discountValidateSchema.safeParse({ code: ' ', listPrice: 1 }))).toEqual(['code']);
    expect(
      fields(discountValidateSchema.safeParse({ code: 'A', planId: 'abc', listPrice: 1 })),
    ).toEqual(['planId']);
    for (const listPrice of [-1, 1.5, 1_000_000_001, '100']) {
      const result = discountValidateSchema.safeParse({ code: 'A', listPrice });
      expect(fields(result)).toEqual(['listPrice']);
      expect(messages(result)).toEqual([PLAN_PRICE_MESSAGE]);
    }
    expect(messages(discountValidateSchema.safeParse({ code: 'A' }))).toEqual(['Nhập giá.']);
  });
});
