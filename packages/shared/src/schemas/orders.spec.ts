import { describe, expect, it } from 'vitest';
import {
  ORDER_CUSTOMER_INVALID_MESSAGE,
  ORDER_CUSTOMER_REQUIRED_MESSAGE,
  ORDER_DURATION_UNIT_MESSAGE,
  ORDER_PLAN_INVALID_MESSAGE,
  ORDER_TERMS_BOTH_MESSAGE,
  ORDER_TERMS_REQUIRED_MESSAGE,
  PLAN_DURATION_VALUE_MESSAGE,
  PLAN_PRICE_MESSAGE,
  orderCreateSchema,
  orderQuoteSchema,
  orderTermsSchema,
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
