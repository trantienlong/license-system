import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app-providers';
import { captureDownloads, mockApi, type FakeReply } from '../test-utils';
import { ExportButton } from './export-button';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FILE_REPLY: FakeReply = {
  status: 200,
  data: new Blob(['PK'], { type: XLSX }),
  headers: { 'content-disposition': 'attachment; filename="don-hang_2026-12-04.xlsx"' },
};

function renderButton(params?: Record<string, unknown>, label?: string) {
  return render(
    <AppProviders>
      <ExportButton path="/orders" params={params}>
        {label}
      </ExportButton>
    </AppProviders>,
  );
}

describe('ExportButton', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('downloads the list with its params and format=xlsx, saving the file under the server name', async () => {
    const saved = captureDownloads();
    const api = mockApi(() => FILE_REPLY);
    renderButton({ status: 'COMPLETED', dateField: 'createdAt' });

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('don-hang_2026-12-04.xlsx');
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.url).toBe('/orders');
    expect(api.calls[0]!.params).toEqual({
      status: 'COMPLETED',
      dateField: 'createdAt',
      format: 'xlsx',
    });
  });

  it('spins and ignores clicks while the file is downloading', async () => {
    const saved = captureDownloads();
    let finish: (reply: FakeReply) => void = () => undefined;
    const api = mockApi(
      () =>
        new Promise<FakeReply>((resolve) => {
          finish = resolve;
        }),
    );
    renderButton();
    const button = screen.getByRole('button', { name: 'Xuất Excel' });

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveClass('ant-btn-loading'));
    fireEvent.click(button);
    fireEvent.click(button);
    expect(api.calls).toHaveLength(1);

    finish(FILE_REPLY);
    await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'));
    expect(saved).toHaveLength(1);
  });

  it('shows the Vietnamese message of the server and saves nothing when the export is too large', async () => {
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
    renderButton();

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    expect(
      await screen.findByText('File xuất tối đa 50.000 dòng. Thu hẹp bộ lọc rồi xuất lại.'),
    ).toBeInTheDocument();
    expect(saved).toEqual([]);
  });

  it('takes another label', () => {
    mockApi(() => FILE_REPLY);
    renderButton({}, 'Xuất các khách đã chọn');

    expect(screen.getByRole('button', { name: 'Xuất các khách đã chọn' })).toBeInTheDocument();
  });
});
