import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import {
  NETWORK_ERROR_MESSAGE,
  apiErrorCode,
  apiErrorDetails,
  apiErrorMessage,
  apiFieldErrors,
} from './api-error';

const config = { headers: {} } as InternalAxiosRequestConfig;

function httpError(status: number, data: unknown): AxiosError {
  const response = { status, data, statusText: '', headers: {}, config } as AxiosResponse;
  return new AxiosError('failed', AxiosError.ERR_BAD_REQUEST, config, {}, response);
}

describe('apiErrorCode / apiErrorMessage', () => {
  it('maps a known code to its Vietnamese message', () => {
    const err = httpError(423, {
      error: { code: 'ACCOUNT_TEMP_LOCKED', message: 'x', details: {} },
    });

    expect(apiErrorCode(err)).toBe(ErrorCode.ACCOUNT_TEMP_LOCKED);
    expect(apiErrorMessage(err)).toBe('Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.');
  });

  it('falls back to the server message for an unknown code', () => {
    const err = httpError(409, { error: { code: 'SOMETHING_NEW', message: 'Thông điệp server.' } });

    expect(apiErrorCode(err)).toBeNull();
    expect(apiErrorMessage(err)).toBe('Thông điệp server.');
  });

  it('reports a network error when there is no response', () => {
    const err = new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {});

    expect(apiErrorCode(err)).toBeNull();
    expect(apiErrorMessage(err)).toBe(NETWORK_ERROR_MESSAGE);
    expect(NETWORK_ERROR_MESSAGE).toBe('Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
  });

  it.each([
    ['a body without error', httpError(502, '<html>Bad gateway</html>')],
    ['an empty server message', httpError(500, { error: { message: ' ' } })],
    ['a non-axios error', new Error('boom')],
    ['a non-error value', 'boom'],
  ])('falls back to INTERNAL_ERROR for %s', (_name, err) => {
    expect(apiErrorCode(err)).toBeNull();
    expect(apiErrorMessage(err)).toBe(ERROR_MESSAGES.INTERNAL_ERROR);
  });
});

describe('apiFieldErrors', () => {
  it('returns the fields of a VALIDATION_ERROR', () => {
    const err = httpError(400, {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'x',
        details: {
          fields: [
            { field: 'bin', message: 'Ngân hàng không có trong danh sách.' },
            { field: 'items.0.name', message: 'Sai.' },
          ],
        },
      },
    });

    expect(apiFieldErrors(err)).toEqual([
      { field: 'bin', message: 'Ngân hàng không có trong danh sách.' },
      { field: 'items.0.name', message: 'Sai.' },
    ]);
  });

  it('skips malformed entries', () => {
    const err = httpError(400, {
      error: {
        code: 'VALIDATION_ERROR',
        details: {
          fields: [{ field: 'a', message: 'A.' }, { field: 1 }, null, 'x', { message: 'B' }],
        },
      },
    });

    expect(apiFieldErrors(err)).toEqual([{ field: 'a', message: 'A.' }]);
  });

  it.each([
    ['an error without details', httpError(403, { error: { code: 'FORBIDDEN', message: 'x' } })],
    ['empty details', httpError(413, { error: { code: 'PAYLOAD_TOO_LARGE', details: {} } })],
    [
      'non-array fields',
      httpError(400, { error: { code: 'VALIDATION_ERROR', details: { fields: 'x' } } }),
    ],
    ['a network error', new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {})],
    ['a non-axios error', new Error('boom')],
    ['undefined', undefined],
  ])('is empty for %s', (_name, err) => {
    expect(apiFieldErrors(err)).toEqual([]);
  });
});

describe('apiErrorDetails', () => {
  it('returns the details object of a standard error body', () => {
    const err = httpError(409, {
      error: { code: 'STAFF_HAS_CUSTOMERS', message: 'x', details: { customerCount: 2 } },
    });
    expect(apiErrorDetails(err)).toEqual({ customerCount: 2 });
  });

  it.each([
    ['no response', new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {})],
    [
      'details that is not an object',
      httpError(409, { error: { code: 'CONFLICT', details: 'x' } }),
    ],
    ['details that is an array', httpError(409, { error: { code: 'CONFLICT', details: [1] } })],
    ['a non-axios error', new Error('boom')],
  ])('returns an empty object for %s', (_name, err) => {
    expect(apiErrorDetails(err)).toEqual({});
  });
});
