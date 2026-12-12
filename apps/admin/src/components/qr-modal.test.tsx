import {
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type OrderConfirmPreview,
  type OrderPaymentInfo,
} from '@license-system/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../api/query-client';
import { AppProviders } from '../app-providers';
import { apiError, mockApi, type FakeApi, type FakeHandler } from '../test-utils';
import { QrModal } from './qr-modal';

const ORDER_ID = '77777777-7777-4777-8777-777777777777';
const INFO: OrderPaymentInfo = {
  orderId: ORDER_ID,
  transferCode: 'LIC7K2Q9M',
  amountDue: 450_000,
  bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
};
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const INFO_URL = `/orders/${ORDER_ID}/payment-info`;
const QR_URL = `/orders/${ORDER_ID}/qr.png`;
const PREVIEW_URL = `/orders/${ORDER_ID}/confirm-preview`;
const CONFIRM_URL = `/orders/${ORDER_ID}/confirm`;
/** Đơn NEW 450.000 ₫ của khách chưa kích hoạt (Story 2.9). */
const PREVIEW: OrderConfirmPreview = {
  orderId: ORDER_ID,
  transferCode: INFO.transferCode,
  type: 'NEW',
  customer: {
    id: '66666666-6666-4666-8666-666666666661',
    code: 'KH000123',
    fullName: 'Nguyễn Văn B',
  },
  planName: 'Gói 1 tháng',
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 450_000,
  discountAmount: 0,
  amountDue: 450_000,
  prevExpiresAt: null,
  newExpiresAt: '2027-02-08T16:59:59.000Z',
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `qrApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function qrApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case `get ${INFO_URL}`:
        return { status: 200, data: INFO };
      case `get ${QR_URL}`:
        return { status: 200, data: new Blob([PNG_BYTES], { type: 'image/png' }) };
      case `get ${PREVIEW_URL}`:
        return { status: 200, data: PREVIEW };
      case `post ${CONFIRM_URL}`:
        return { status: 200, data: { orderId: ORDER_ID } };
      default:
        return { status: 404, data: {} };
    }
  });
}

function renderModal(orderId: string | null = ORDER_ID, onClose = vi.fn()) {
  render(
    <AppProviders>
      <QrModal orderId={orderId} onClose={onClose} />
    </AppProviders>,
  );
  return onClose;
}

function mockClipboard(writeText = vi.fn(() => Promise.resolve())) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}

describe('QrModal', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });

  it('shows the 280px QR of the order with the bank, amount and transfer code (TCCN 4)', async () => {
    const api = qrApi();
    renderModal();

    expect(await screen.findByText('Mã QR thanh toán')).toBeInTheDocument();
    const image = await screen.findByAltText('Mã VietQR LIC7K2Q9M');
    expect(image.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    expect(image).toHaveAttribute('width', '280');
    expect(image).toHaveAttribute('height', '280');
    for (const text of ['Vietcombank', '0123456789', 'CONG TY ABC', 'LIC7K2Q9M']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    // `formatVnd` dùng khoảng trắng không ngắt; Testing Library đưa khoảng trắng của DOM về dấu cách.
    expect(formatVnd(450_000)).toBe('450.000\u00a0₫');
    expect(screen.getByText('450.000 ₫')).toBeInTheDocument();
    for (const label of ['Ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'Số tiền', 'Nội dung']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    expect(api.callsTo(INFO_URL)).toHaveLength(1);
    expect(api.callsTo(QR_URL)).toHaveLength(1);
    expect(api.callsTo(QR_URL)[0]!.responseType).toBe('blob');
    // Chân Modal (UX 3.7): [Tải ảnh QR] [Đóng] [Xác nhận đã thu] (nút chính).
    const footer = document.querySelector<HTMLElement>('.ant-modal-footer')!;
    expect(
      within(footer)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Đóng', 'Xác nhận đã thu']);
    expect(within(footer).getByRole('link', { name: 'Tải ảnh QR' })).toBeInTheDocument();
    expect(within(footer).getByRole('button', { name: 'Xác nhận đã thu' })).toHaveClass(
      'ant-btn-primary',
    );
    expect(within(footer).getByRole('button', { name: 'Đóng' })).not.toHaveClass('ant-btn-primary');
    expect(api.callsTo(PREVIEW_URL)).toHaveLength(0);
  });

  it('copies the account number, the amount digits and the transfer code', async () => {
    const writeText = mockClipboard();
    qrApi();
    renderModal();
    await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    fireEvent.click(screen.getByRole('button', { name: 'Sao chép số tài khoản' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Đã sao chép số tài khoản.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép số tiền' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép nội dung' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(3));

    expect(writeText.mock.calls).toEqual([['0123456789'], ['450000'], ['LIC7K2Q9M']]);
    expect(await screen.findByText('Đã sao chép nội dung.')).toBeInTheDocument();
  });

  it('offers the QR image as a download named after the transfer code', async () => {
    qrApi();
    renderModal();
    const image = await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    const link = screen.getByRole('link', { name: 'Tải ảnh QR' });
    expect(link).toHaveAttribute('download', 'LIC7K2Q9M.png');
    expect(link).toHaveAttribute('href', image.getAttribute('src'));
  });

  it('reports a copy failure, also without a clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    qrApi();
    renderModal();
    await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    fireEvent.click(screen.getByRole('button', { name: 'Sao chép nội dung' }));
    expect(
      await screen.findByText('Không sao chép được. Chọn nội dung rồi sao chép thủ công.'),
    ).toBeInTheDocument();

    const writeText = mockClipboard(vi.fn(() => Promise.reject(new Error('denied'))));
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép số tiền' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('450000'));
    expect(screen.queryByText('Đã sao chép số tiền.')).not.toBeInTheDocument();
  });

  it.each([
    [
      '409 BANK_NOT_CONFIGURED',
      apiError(409, ErrorCode.BANK_NOT_CONFIGURED),
      ErrorCode.BANK_NOT_CONFIGURED,
      // Chưa cấu hình ngân hàng: vẫn xác nhận được (khách trả tiền mặt).
      true,
    ],
    [
      '409 ORDER_NOT_PENDING',
      apiError(409, ErrorCode.ORDER_NOT_PENDING),
      ErrorCode.ORDER_NOT_PENDING,
      false,
    ],
  ] as const)(
    'shows the message of %s without an image',
    async (_name, reply, code, canConfirm) => {
      qrApi({ [`get ${INFO_URL}`]: () => reply, [`get ${QR_URL}`]: () => reply });
      renderModal();

      expect(await screen.findByText(ERROR_MESSAGES[code])).toBeInTheDocument();
      expect(document.querySelector('img')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Tải ảnh QR' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tải ảnh QR' })).toBeDisabled();
      const confirm = screen.getByRole('button', { name: 'Xác nhận đã thu' });
      if (canConfirm) {
        expect(confirm).toBeEnabled();
      } else {
        expect(confirm).toBeDisabled();
      }
    },
  );

  it('shows the bank details with the image error when only the image fails', async () => {
    qrApi({
      [`get ${QR_URL}`]: () => apiError(409, ErrorCode.ORDER_NOT_PENDING),
    });
    renderModal();

    expect(await screen.findByText(ERROR_MESSAGES.ORDER_NOT_PENDING)).toBeInTheDocument();
    expect(screen.getByText('0123456789')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('hides the cached QR and its download when reloading the order fails', async () => {
    // Modal đã mở đơn này trước đó (dữ liệu còn trong cache), sau đó đơn bị hủy.
    queryClient.setQueryData(['orders', ORDER_ID, 'payment-info'], INFO);
    queryClient.setQueryData(['orders', ORDER_ID, 'qr'], 'data:image/png;base64,b2xk');
    const reply = apiError(409, ErrorCode.ORDER_NOT_PENDING);
    const api = qrApi({ [`get ${INFO_URL}`]: () => reply, [`get ${QR_URL}`]: () => reply });
    renderModal();

    await waitFor(() => expect(api.callsTo(QR_URL)).toHaveLength(1));
    expect(await screen.findByText(ERROR_MESSAGES.ORDER_NOT_PENDING)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('img')).toBeNull());
    expect(screen.queryByRole('link', { name: 'Tải ảnh QR' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải ảnh QR' })).toBeDisabled();
  });

  it('calls no API while closed', async () => {
    const api = qrApi();
    renderModal(null);

    // Chờ một nhịp để request (nếu có) kịp đi tới adapter.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls).toEqual([]);
    expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument();
  });

  it('closes with Đóng', async () => {
    qrApi();
    const onClose = renderModal();
    await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    // Nút Đóng ở chân Modal (nút × ở góc cũng có nhãn "Đóng").
    const footer = document.querySelector<HTMLElement>('.ant-modal-footer');
    fireEvent.click(within(footer!).getByRole('button', { name: 'Đóng' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the confirmation with the summary from the server, then closes both after confirming (TCCN 5)', async () => {
    const api = qrApi();
    const onClose = renderModal();
    await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã thu' }));

    expect(
      await screen.findByText('Hạn hiện tại: Chưa kích hoạt → Hạn mới: 08/02/2027'),
    ).toBeInTheDocument();
    expect(screen.getByText('Khách: Nguyễn Văn B (KH000123)')).toBeInTheDocument();
    expect(api.callsTo(PREVIEW_URL)).toHaveLength(1);
    const submit = await screen.findByRole('button', {
      name: `Xác nhận đã thu ${formatVnd(450_000)} & kích hoạt`,
    });
    fireEvent.click(submit);

    await waitFor(() => expect(api.callsTo(CONFIRM_URL)).toHaveLength(1));
    const sent = api.callsTo(CONFIRM_URL)[0]!.data as FormData;
    expect([...sent.keys()]).toEqual(['amountReceived', 'paidAt', 'paymentMethod']);
    expect(sent.get('amountReceived')).toBe('450000');
    expect(sent.get('paymentMethod')).toBe('BANK_TRANSFER');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('keeps the confirmation open with the error under Ảnh biên lai on RECEIPT_REQUIRED', async () => {
    const api = qrApi({
      [`post ${CONFIRM_URL}`]: () => apiError(422, ErrorCode.RECEIPT_REQUIRED),
    });
    const onClose = renderModal();
    await screen.findByAltText('Mã VietQR LIC7K2Q9M');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã thu' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(450_000)} & kích hoạt`,
      }),
    );

    await waitFor(() => expect(api.callsTo(CONFIRM_URL)).toHaveLength(1));
    const field = screen.getByText('Ảnh biên lai').closest<HTMLElement>('.ant-form-item')!;
    expect(await within(field).findByText(ERROR_MESSAGES.RECEIPT_REQUIRED)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
