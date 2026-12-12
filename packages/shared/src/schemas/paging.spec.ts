import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DEFAULT_PAGE_SIZE,
  EXPORT_FORMATS,
  EXPORT_MAX_ROWS,
  MAX_PAGE_SIZE,
  PAGING_FIELDS,
  checkJsonPageSize,
} from '../index';

const schema = z.object(PAGING_FIELDS).superRefine(checkJsonPageSize);

describe('paging (Story 6.1)', () => {
  it('has the limits of architecture 7', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(20);
    expect(MAX_PAGE_SIZE).toBe(100);
    expect(EXPORT_MAX_ROWS).toBe(50_000);
    expect(EXPORT_FORMATS).toEqual(['xlsx']);
  });

  it('fills the defaults without a format', () => {
    expect(schema.parse({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });

  it('accepts any page size for an export', () => {
    expect(schema.parse({ format: 'xlsx', page: '3', pageSize: '5000' })).toEqual({
      page: 3,
      pageSize: 5000,
      format: 'xlsx',
    });
  });

  it('reports a JSON page size over the cap on pageSize, with the message of .max', () => {
    const result = schema.safeParse({ pageSize: String(MAX_PAGE_SIZE + 1) });
    const expected = z.coerce
      .number()
      .max(MAX_PAGE_SIZE)
      .safeParse(MAX_PAGE_SIZE + 1);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        code: 'too_big',
        path: ['pageSize'],
        message: expected.error?.issues[0]?.message,
      }),
    ]);
    expect(schema.safeParse({ pageSize: String(MAX_PAGE_SIZE) }).success).toBe(true);
  });

  it.each(['csv', 'XLSX', 'pdf', ''])('rejects format %p', (format) => {
    const result = schema.safeParse({ format });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['format']);
  });
});
