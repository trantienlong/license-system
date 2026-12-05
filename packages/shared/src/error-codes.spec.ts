import { describe, expect, it } from 'vitest';
import { ERROR_MESSAGES, ErrorCode } from './index';

describe('ErrorCode', () => {
  it('has values equal to keys', () => {
    for (const [key, value] of Object.entries(ErrorCode)) {
      expect(value).toBe(key);
    }
  });

  it('uses UPPER_SNAKE codes', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(code).toMatch(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/);
    }
  });

  it('covers the codes the API filter maps to', () => {
    expect(Object.values(ErrorCode)).toEqual(
      expect.arrayContaining([
        'VALIDATION_ERROR',
        'BAD_REQUEST',
        'UNAUTHORIZED',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'PAYLOAD_TOO_LARGE',
        'RATE_LIMITED',
        'INTERNAL_ERROR',
      ]),
    );
  });
});

describe('ERROR_MESSAGES', () => {
  it('has a non-empty message for every code and nothing else', () => {
    expect(Object.keys(ERROR_MESSAGES).sort()).toEqual(Object.values(ErrorCode).sort());
    for (const code of Object.values(ErrorCode)) {
      expect(ERROR_MESSAGES[code].trim()).not.toBe('');
    }
  });

  it('uses the validation message of the API contract', () => {
    expect(ERROR_MESSAGES.VALIDATION_ERROR).toBe('Dữ liệu không hợp lệ.');
  });
});
