import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../test-utils';
import { apiErrorCode, apiErrorMessage } from '../utils/api-error';
import { fetchBlob, fetchImageDataUrl } from './image';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('fetchImageDataUrl', () => {
  it('gets the image as a blob with the params and returns a data URL', async () => {
    const api = mockApi(() => ({
      status: 200,
      data: new Blob([PNG_BYTES], { type: 'image/png' }),
    }));

    const url = await fetchImageDataUrl('/vietqr/preview.png', { bin: '970436', accountNo: '1' });

    expect(url).toMatch(/^data:image\/png;base64,/);
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.url).toBe('/vietqr/preview.png');
    expect(api.calls[0]!.responseType).toBe('blob');
    expect(api.calls[0]!.params).toStrictEqual({ bin: '970436', accountNo: '1' });
  });

  it('reads back the JSON error body that arrives as a blob', async () => {
    const body = {
      error: {
        code: ErrorCode.BANK_NOT_CONFIGURED,
        message: ERROR_MESSAGES.BANK_NOT_CONFIGURED,
        details: {},
      },
    };
    mockApi(() => ({
      status: 409,
      data: new Blob([JSON.stringify(body)], { type: 'application/json' }),
    }));

    const err: unknown = await fetchImageDataUrl('/orders/x/qr.png').catch((e: unknown) => e);

    expect(apiErrorCode(err)).toBe(ErrorCode.BANK_NOT_CONFIGURED);
    expect(apiErrorMessage(err)).toBe(ERROR_MESSAGES.BANK_NOT_CONFIGURED);
  });

  it('keeps a non-JSON error body and reports a system error', async () => {
    mockApi(() => ({ status: 502, data: new Blob(['<html>Bad gateway</html>']) }));

    const err: unknown = await fetchImageDataUrl('/orders/x/qr.png').catch((e: unknown) => e);

    expect(apiErrorCode(err)).toBeNull();
    expect(apiErrorMessage(err)).toBe(ERROR_MESSAGES.INTERNAL_ERROR);
  });
});

describe('fetchBlob', () => {
  it('gets the file as a blob with the params, as it came', async () => {
    const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const api = mockApi(() => ({ status: 200, data: pdf }));

    const blob = await fetchBlob('/orders/x/receipt.pdf', { a: '1' });

    expect(blob).toBe(pdf);
    expect(api.calls[0]!.url).toBe('/orders/x/receipt.pdf');
    expect(api.calls[0]!.responseType).toBe('blob');
    expect(api.calls[0]!.params).toStrictEqual({ a: '1' });
  });

  it('reads back the JSON error body that arrives as a blob', async () => {
    const body = {
      error: {
        code: ErrorCode.ORDER_NOT_COMPLETED,
        message: ERROR_MESSAGES.ORDER_NOT_COMPLETED,
        details: {},
      },
    };
    mockApi(() => ({
      status: 409,
      data: new Blob([JSON.stringify(body)], { type: 'application/json' }),
    }));

    const err: unknown = await fetchBlob('/orders/x/receipt.pdf').catch((e: unknown) => e);

    expect(apiErrorCode(err)).toBe(ErrorCode.ORDER_NOT_COMPLETED);
    expect(apiErrorMessage(err)).toBe(ERROR_MESSAGES.ORDER_NOT_COMPLETED);
  });
});
