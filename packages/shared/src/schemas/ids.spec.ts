import { describe, expect, it } from 'vitest';
import { MIN_YEAR, UUID_PATTERN, entityIdSchema, isoInstant } from '../index';

describe('entityIdSchema (Story 7.2)', () => {
  it('accepts a UUID of any version and returns it in lower case', () => {
    expect(entityIdSchema.parse('6F1C0000-0000-4000-8000-00000000000A')).toBe(
      '6f1c0000-0000-4000-8000-00000000000a',
    );
    expect(entityIdSchema.parse('00000000-0000-0000-0000-000000000000')).toBe(
      '00000000-0000-0000-0000-000000000000',
    );
  });

  it.each([
    'khong-phai-uuid',
    '-1',
    '9'.repeat(40),
    'a'.repeat(3000),
    '',
    ' 6f1c0000-0000-4000-8000-00000000000a',
    '6f1c0000-0000-4000-8000-00000000000a\n',
    '6f1c00000000400080000000000000a0',
    42,
    null,
  ])('rejects %p', (value) => {
    expect(entityIdSchema.safeParse(value).success).toBe(false);
  });

  it('uses the same pattern as UUID_PATTERN', () => {
    expect(UUID_PATTERN.test('6f1c0000-0000-4000-8000-00000000000a')).toBe(true);
    expect(UUID_PATTERN.test('6f1c0000-0000-4000-8000-00000000000g')).toBe(false);
  });
});

describe('isoInstant (Story 7.2)', () => {
  const schema = isoInstant('Thời điểm không hợp lệ.');

  it('accepts an ISO time with a time zone from the year 1000', () => {
    expect(MIN_YEAR).toBe(1000);
    for (const value of [
      '2026-12-14T05:00:00.000Z',
      '2026-12-14T12:00:00+07:00',
      '1000-01-01T00:00:00Z',
    ]) {
      expect(schema.parse(value)).toBe(value);
    }
  });

  it.each(['0000-01-01T00:00:00Z', '0001-01-01T00:00:00Z', '0999-12-31T23:59:59+07:00'])(
    'rejects the year below 1000 in %p with the message',
    (value) => {
      const result = schema.safeParse(value);
      expect(result.error?.issues.map((issue) => issue.message)).toEqual([
        'Thời điểm không hợp lệ.',
      ]);
    },
  );

  it.each(['2026-12-14T05:00:00', '2026-12-14', 'abc', 1_765_501_200_000])(
    'rejects %p (no time zone or not ISO)',
    (value) => {
      expect(schema.safeParse(value).success).toBe(false);
    },
  );
});
