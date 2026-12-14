import { z } from 'zod';
import { MULTIPART_LIMITS, multipartBody, uploadLimits } from './multipart';

const schema = z.object({
  amount: z.number().int().min(0),
  note: z.string().optional(),
  payment: z.object({ amountReceived: z.number().int().min(0), method: z.string() }).optional(),
});
const body = multipartBody(schema, ['amount', 'payment.amountReceived', 'missing.path']);

/** Object như multer dựng từ multipart (prototype null, object lồng cũng vậy). */
function nullProto(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.assign(Object.create(null) as Record<string, unknown>, entries);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('multipartBody', () => {
  it('turns digit strings at the integer paths into numbers, also nested', () => {
    expect(
      body.parse(
        nullProto({
          amount: '450000',
          note: '123',
          payment: nullProto({ amountReceived: '007', method: '42' }),
        }),
      ),
    ).toEqual({ amount: 450_000, note: '123', payment: { amountReceived: 7, method: '42' } });
  });

  it('keeps numbers of a JSON body as they are', () => {
    expect(body.parse({ amount: 5, payment: { amountReceived: 0, method: 'x' } })).toEqual({
      amount: 5,
      payment: { amountReceived: 0, method: 'x' },
    });
  });

  it.each(['-1', '1.5', 'abc', '', ' 1', '1e3'])(
    'leaves %p unchanged so the schema reports the field',
    (value) => {
      const result = body.safeParse({
        amount: value,
        payment: { amountReceived: value, method: 'm' },
      });
      expect(fields(result)).toEqual(['amount', 'payment.amountReceived']);
    },
  );

  it('treats a missing body as an empty object', () => {
    expect(fields(body.safeParse(undefined))).toEqual(['amount']);
    expect(fields(body.safeParse(null))).toEqual(['amount']);
  });

  it('passes other bodies to the schema unchanged', () => {
    expect(body.safeParse('450000').success).toBe(false);
    expect(body.safeParse([1]).success).toBe(false);
    expect(
      multipartBody(schema, ['payment.amountReceived']).safeParse({ amount: 1, payment: '5' })
        .success,
    ).toBe(false);
  });

  it('does not change the object of the request', () => {
    const payment = { amountReceived: '10', method: 'm' };
    const input = { amount: '1', payment };
    body.parse(input);
    expect(input).toEqual({ amount: '1', payment: { amountReceived: '10', method: 'm' } });
    expect(input.payment).toBe(payment);
  });
});

describe('uploadLimits (Story 7.2)', () => {
  it('adds the file size to the shared multipart limits', () => {
    expect(uploadLimits(1_048_576)).toEqual({
      fields: 30,
      fieldSize: 102_400,
      parts: 32,
      files: 1,
      fileSize: 1_048_576,
    });
    expect(MULTIPART_LIMITS).toEqual({ fields: 30, fieldSize: 102_400, parts: 32, files: 1 });
    expect(Object.isFrozen(MULTIPART_LIMITS)).toBe(true);
  });
});
