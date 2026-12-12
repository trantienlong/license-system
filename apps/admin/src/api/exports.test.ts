import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureDownloads, mockApi } from '../test-utils';
import { apiErrorCode, apiErrorMessage } from '../utils/api-error';
import { FALLBACK_EXPORT_FILE_NAME, downloadXlsx, exportFileName } from './exports';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('exportFileName', () => {
  it.each([
    ['attachment; filename="khach-hang_2026-12-04.xlsx"', 'khach-hang_2026-12-04.xlsx'],
    ['attachment; filename=don-hang_2026-12-04.xlsx', 'don-hang_2026-12-04.xlsx'],
    ['ATTACHMENT; FILENAME="nhat-ky_2026-12-04.xlsx"', 'nhat-ky_2026-12-04.xlsx'],
    ['attachment', FALLBACK_EXPORT_FILE_NAME],
    [undefined, FALLBACK_EXPORT_FILE_NAME],
    [null, FALLBACK_EXPORT_FILE_NAME],
  ])('reads %p as %p', (header, name) => {
    expect(exportFileName(header)).toBe(name);
  });
});

describe('downloadXlsx', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gets the list as a blob with the filters and format=xlsx, then saves it under the server name', async () => {
    const saved = captureDownloads();
    const file = new Blob(['PK'], { type: XLSX });
    const api = mockApi(() => ({
      status: 200,
      data: file,
      headers: { 'content-disposition': 'attachment; filename="khach-hang_2026-12-04.xlsx"' },
    }));

    await downloadXlsx({ path: '/customers', params: { status: 'EXPIRING_SOON', q: undefined } });

    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.method).toBe('get');
    expect(api.calls[0]!.url).toBe('/customers');
    expect(api.calls[0]!.responseType).toBe('blob');
    expect(api.calls[0]!.params).toEqual({ status: 'EXPIRING_SOON', format: 'xlsx' });
    expect(saved).toEqual([{ fileName: 'khach-hang_2026-12-04.xlsx', blob: file }]);
  });

  it('falls back to export.xlsx without Content-Disposition', async () => {
    const saved = captureDownloads();
    mockApi(() => ({ status: 200, data: new Blob(['PK'], { type: XLSX }) }));

    await downloadXlsx({ path: '/orders' });

    expect(saved.map((file) => file.fileName)).toEqual(['export.xlsx']);
  });

  it('reads back the JSON error of a blob response and saves nothing', async () => {
    const saved = captureDownloads();
    const body = {
      error: {
        code: ErrorCode.EXPORT_TOO_LARGE,
        message: ERROR_MESSAGES.EXPORT_TOO_LARGE,
        details: { limit: 50_000 },
      },
    };
    mockApi(() => ({
      status: 413,
      data: new Blob([JSON.stringify(body)], { type: 'application/json' }),
    }));

    const err: unknown = await downloadXlsx({ path: '/audit-logs' }).catch((e: unknown) => e);

    expect(apiErrorCode(err)).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(apiErrorMessage(err)).toBe('File xuất tối đa 50.000 dòng. Thu hẹp bộ lọc rồi xuất lại.');
    expect(saved).toEqual([]);
  });
});
