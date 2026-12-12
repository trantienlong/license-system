import {
  ERROR_MESSAGES,
  ErrorCode,
  type AdminMe,
  type OrderConfirmPreview,
  type OrderListItem,
} from '@license-system/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app-providers';
import { useAuthStore } from '../auth/auth-store';
import {
  CANCELLED_ORDER,
  COMPLETED_ORDER,
  ORDER_CUSTOMER,
  PENDING_ORDER,
  VOIDED_ORDER,
} from '../test-orders';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  mockApi,
  type FakeApi,
  type FakeHandler,
} from '../test-utils';
import { OrderActions } from './order-actions';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PREVIEW: OrderConfirmPreview = {
  orderId: PENDING_ORDER.id,
  transferCode: PENDING_ORDER.transferCode,
  type: 'RENEWAL',
  customer: ORDER_CUSTOMER,
  planName: 'Gói 1 tháng',
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 500_000,
  discountAmount: 0,
  amountDue: 500_000,
  prevExpiresAt: '2027-01-03T16:59:59.000Z',
  newExpiresAt: '2027-02-03T16:59:59.000Z',
};

/** Handler theo `"<method> <url>"`; mặc định 404. */
type Routes = Partial<Record<string, FakeHandler>>;

function ordersApi(routes: Routes = {}): FakeApi {
  return mockApi((config) => {
    const handler = routes[`${config.method} ${config.url}`];
    return handler ? handler(config) : { status: 404, data: {} };
  });
}

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

function renderActions(order: OrderListItem, me: AdminMe = ADMIN_ME) {
  useAuthStore.getState().setSession('token-1', me);
  render(
    <AppProviders>
      <OrderActions order={order} />
    </AppProviders>,
  );
}

function buttonLabels(): string[] {
  return screen.queryAllByRole('button').map((button) => button.textContent ?? '');
}

/**
 * Modal (kể cả hộp xác nhận) có tiêu đề `title`. Chỉ xét chữ của tiêu đề: nút của dòng đơn có thể
 * trùng chữ (ví dụ [Xác nhận đã thu]).
 */
async function dialog(title: string): Promise<HTMLElement> {
  return waitFor(() => {
    const found = [
      ...document.querySelectorAll<HTMLElement>('.ant-modal-title, .ant-modal-confirm-title'),
    ].find((element) => element.textContent === title);
    const modal = found?.closest<HTMLElement>('.ant-modal');
    if (!modal) {
      throw new Error(`Không thấy hộp thoại ${title}`);
    }
    return modal;
  });
}

function footerOf(modal: HTMLElement): HTMLElement {
  const footer = modal.querySelector<HTMLElement>('.ant-modal-footer');
  if (!footer) {
    throw new Error('Không thấy chân hộp thoại');
  }
  return footer;
}

/** Cho các promise (nếu có request thì đã được gửi) chạy hết rồi mới kiểm. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

interface SavedFile {
  blob: Blob;
  download: string;
}

/**
 * Thay `URL.createObjectURL` và `click()` của link (jsdom không tải file được): trả các file đã lưu
 * (Blob và tên file của link `<a download>`).
 */
function captureDownloads(): SavedFile[] {
  const saved: SavedFile[] = [];
  const blobs = new Map<string, Blob>();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const url = `blob:test/${blobs.size}`;
    blobs.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const blob = blobs.get(this.href);
    if (blob) {
      saved.push({ blob, download: this.download });
    }
  });
  return saved;
}

function blobOf(text: string, type = 'application/json'): Blob {
  return new Blob([text], { type });
}

describe('OrderActions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('buttons by status and role (TCCN 2)', () => {
    it.each([
      ['PENDING', PENDING_ORDER, ADMIN_ME, ['Xem QR', 'Xác nhận đã thu', 'Hủy đơn']],
      ['PENDING', PENDING_ORDER, STAFF_ME, ['Xem QR', 'Xác nhận đã thu', 'Hủy đơn']],
      [
        'COMPLETED with an image',
        COMPLETED_ORDER,
        ADMIN_ME,
        ['Tải phiếu thu PDF', 'Hủy giao dịch', 'Xem ảnh biên lai'],
      ],
      [
        'COMPLETED with an image',
        COMPLETED_ORDER,
        STAFF_ME,
        ['Tải phiếu thu PDF', 'Xem ảnh biên lai'],
      ],
      [
        'COMPLETED without an image',
        { ...COMPLETED_ORDER, hasReceiptImage: false },
        ADMIN_ME,
        ['Tải phiếu thu PDF', 'Hủy giao dịch'],
      ],
      ['VOIDED', VOIDED_ORDER, ADMIN_ME, ['Tải phiếu thu PDF']],
      [
        'VOIDED with an image',
        { ...VOIDED_ORDER, hasReceiptImage: true },
        STAFF_ME,
        ['Tải phiếu thu PDF', 'Xem ảnh biên lai'],
      ],
      ['CANCELLED', CANCELLED_ORDER, ADMIN_ME, []],
    ] as const)('shows the buttons of a %s order to %s', (_n, order, me, labels) => {
      renderActions(order, me);
      expect(buttonLabels()).toEqual(labels);
    });
  });

  it('opens the QR modal of the order from [Xem QR]', async () => {
    const api = ordersApi({
      [`get /orders/${PENDING_ORDER.id}/payment-info`]: () => ({
        status: 200,
        data: {
          orderId: PENDING_ORDER.id,
          transferCode: PENDING_ORDER.transferCode,
          amountDue: 500_000,
          bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
        },
      }),
      [`get /orders/${PENDING_ORDER.id}/qr.png`]: () => ({
        status: 200,
        data: new Blob([PNG_BYTES], { type: 'image/png' }),
      }),
    });
    renderActions(PENDING_ORDER);

    fireEvent.click(screen.getByRole('button', { name: 'Xem QR' }));

    expect(await screen.findByText('Mã QR thanh toán')).toBeInTheDocument();
    expect(
      await screen.findByAltText(`Mã VietQR ${PENDING_ORDER.transferCode}`),
    ).toBeInTheDocument();
    expect(api.callsTo(`/orders/${PENDING_ORDER.id}/payment-info`)).toHaveLength(1);

    const modal = await dialog('Mã QR thanh toán');
    fireEvent.click(within(footerOf(modal)).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument());
  });

  it('opens the confirm dialog with its summary from [Xác nhận đã thu]', async () => {
    const api = ordersApi({
      [`get /orders/${PENDING_ORDER.id}/confirm-preview`]: () => ({ status: 200, data: PREVIEW }),
    });
    renderActions(PENDING_ORDER, STAFF_ME);

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã thu' }));

    const modal = await dialog('Xác nhận đã thu');
    expect(
      await within(modal).findByText(`Khách: ${ORDER_CUSTOMER.fullName} (${ORDER_CUSTOMER.code})`),
    ).toBeInTheDocument();
    expect(footerOf(modal).querySelector('.ant-btn-primary')).toHaveTextContent(
      'Xác nhận đã thu 500.000 ₫ & gia hạn',
    );
    expect(api.callsTo(`/orders/${PENDING_ORDER.id}/confirm-preview`)).toHaveLength(1);
  });

  describe('[Hủy đơn]', () => {
    const CANCEL_URL = `/orders/${PENDING_ORDER.id}/cancel`;

    it('cancels after confirming', async () => {
      const api = ordersApi({
        [`post ${CANCEL_URL}`]: () => ({
          status: 200,
          data: { ...PENDING_ORDER, status: 'CANCELLED' },
        }),
      });
      renderActions(PENDING_ORDER, STAFF_ME);

      fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }));
      const confirm = await dialog(`Hủy đơn ${PENDING_ORDER.transferCode}?`);
      const ok = within(confirm).getByRole('button', { name: 'Hủy đơn' });
      expect(ok).toHaveClass('ant-btn-dangerous');
      fireEvent.click(ok);

      expect(await screen.findByText('Đã hủy đơn.')).toBeInTheDocument();
      expect(api.callsTo(CANCEL_URL)).toHaveLength(1);
      expect(api.callsTo(CANCEL_URL)[0]!.method).toBe('post');
    });

    it('does not cancel when the confirmation is closed', async () => {
      const api = ordersApi();
      renderActions(PENDING_ORDER);

      fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }));
      const confirm = await dialog(`Hủy đơn ${PENDING_ORDER.transferCode}?`);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Đóng' }));

      await settle();
      expect(api.calls).toHaveLength(0);
      expect(screen.queryByText('Đã hủy đơn.')).not.toBeInTheDocument();
    });

    it('shows the API message when the order is no longer pending', async () => {
      ordersApi({ [`post ${CANCEL_URL}`]: () => apiError(409, ErrorCode.ORDER_NOT_PENDING) });
      renderActions(PENDING_ORDER);

      fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }));
      const confirm = await dialog(`Hủy đơn ${PENDING_ORDER.transferCode}?`);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy đơn' }));

      expect(await screen.findByText(ERROR_MESSAGES.ORDER_NOT_PENDING)).toBeInTheDocument();
      expect(screen.queryByText('Đã hủy đơn.')).not.toBeInTheDocument();
    });
  });

  describe('[Hủy giao dịch] (ADMIN)', () => {
    const VOID_URL = `/orders/${COMPLETED_ORDER.id}/void`;

    async function openVoid(): Promise<HTMLElement> {
      fireEvent.click(screen.getByRole('button', { name: 'Hủy giao dịch' }));
      return dialog(`Hủy giao dịch ${COMPLETED_ORDER.transferCode}`);
    }

    function submit(modal: HTMLElement) {
      fireEvent.click(within(footerOf(modal)).getByRole('button', { name: 'Hủy giao dịch' }));
    }

    it('asks for a reason, then voids with it and closes', async () => {
      const api = ordersApi({
        [`post ${VOID_URL}`]: () => ({
          status: 200,
          data: { ...COMPLETED_ORDER, status: 'VOIDED' },
        }),
      });
      renderActions(COMPLETED_ORDER);

      const modal = await openVoid();
      expect(within(modal).getByText('Khách trở về hạn 03/01/2027.')).toBeInTheDocument();
      const footer = footerOf(modal);
      expect(
        within(footer)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Đóng', 'Hủy giao dịch']);
      expect(within(footer).getByRole('button', { name: 'Hủy giao dịch' })).toHaveClass(
        'ant-btn-dangerous',
      );

      // Lý do trống: lỗi dưới ô, không gửi.
      submit(modal);
      expect(await within(modal).findByText('Nhập lý do hủy giao dịch.')).toBeInTheDocument();
      expect(api.callsTo(VOID_URL)).toHaveLength(0);

      fireEvent.change(within(modal).getByLabelText('Lý do'), {
        target: { value: '  Khách hoàn tiền  ' },
      });
      submit(modal);

      expect(await screen.findByText('Đã hủy giao dịch.')).toBeInTheDocument();
      expect(api.callsTo(VOID_URL)).toHaveLength(1);
      expect(body(api.callsTo(VOID_URL)[0]!)).toEqual({ reason: 'Khách hoàn tiền' });
      await waitFor(() =>
        expect(
          screen.queryByText(`Hủy giao dịch ${COMPLETED_ORDER.transferCode}`),
        ).not.toBeInTheDocument(),
      );
    });

    it('says the customer goes back to not activated when there was no previous expiry', async () => {
      ordersApi();
      renderActions({ ...COMPLETED_ORDER, prevExpiresAt: null });

      const modal = await openVoid();

      expect(within(modal).getByText('Khách trở về hạn chưa kích hoạt.')).toBeInTheDocument();
    });

    it('keeps the dialog open with the API message on 409 VOID_NOT_LATEST', async () => {
      ordersApi({ [`post ${VOID_URL}`]: () => apiError(409, ErrorCode.VOID_NOT_LATEST) });
      renderActions(COMPLETED_ORDER);

      const modal = await openVoid();
      fireEvent.change(within(modal).getByLabelText('Lý do'), { target: { value: 'Nhầm' } });
      submit(modal);

      expect(await screen.findByText(ERROR_MESSAGES.VOID_NOT_LATEST)).toBeInTheDocument();
      expect(screen.getByText(`Hủy giao dịch ${COMPLETED_ORDER.transferCode}`)).toBeInTheDocument();
      expect(screen.queryByText('Đã hủy giao dịch.')).not.toBeInTheDocument();
    });

    it('puts a reason error of the API under the field', async () => {
      ordersApi({
        [`post ${VOID_URL}`]: () => ({
          status: 400,
          data: {
            error: {
              code: ErrorCode.VALIDATION_ERROR,
              message: ERROR_MESSAGES.VALIDATION_ERROR,
              details: { fields: [{ field: 'reason', message: 'Lý do tối đa 500 ký tự.' }] },
            },
          },
        }),
      });
      renderActions(COMPLETED_ORDER);

      const modal = await openVoid();
      fireEvent.change(within(modal).getByLabelText('Lý do'), { target: { value: 'Nhầm' } });
      submit(modal);

      expect(await within(modal).findByText('Lý do tối đa 500 ký tự.')).toBeInTheDocument();
      expect(screen.queryByText(ERROR_MESSAGES.VALIDATION_ERROR)).not.toBeInTheDocument();
    });
  });

  describe('[Tải phiếu thu PDF]', () => {
    it('downloads the receipt PDF named after the receipt number', async () => {
      const saved = captureDownloads();
      const pdf = blobOf('%PDF-1.7', 'application/pdf');
      const api = ordersApi({
        [`get /orders/${COMPLETED_ORDER.id}/receipt.pdf`]: () => ({ status: 200, data: pdf }),
      });
      renderActions(COMPLETED_ORDER, STAFF_ME);

      fireEvent.click(screen.getByRole('button', { name: 'Tải phiếu thu PDF' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0]).toEqual({ blob: pdf, download: 'PT-202612-0001.pdf' });
      const call = api.callsTo(`/orders/${COMPLETED_ORDER.id}/receipt.pdf`)[0]!;
      expect(call.responseType).toBe('blob');
    });

    it('names the file after the transfer code when there is no receipt number', async () => {
      const saved = captureDownloads();
      const pdf = blobOf('%PDF-1.7', 'application/pdf');
      ordersApi({
        [`get /orders/${VOIDED_ORDER.id}/receipt.pdf`]: () => ({ status: 200, data: pdf }),
      });
      renderActions({ ...VOIDED_ORDER, receiptNo: null });

      fireEvent.click(screen.getByRole('button', { name: 'Tải phiếu thu PDF' }));

      await waitFor(() => expect(saved).toEqual([{ blob: pdf, download: 'LIC0VOID4.pdf' }]));
    });

    it('spins while downloading', async () => {
      captureDownloads();
      let finish: (value: { status: number; data: Blob }) => void = () => undefined;
      ordersApi({
        [`get /orders/${COMPLETED_ORDER.id}/receipt.pdf`]: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      });
      renderActions(COMPLETED_ORDER);

      const button = screen.getByRole('button', { name: 'Tải phiếu thu PDF' });
      fireEvent.click(button);

      await waitFor(() => expect(button).toHaveClass('ant-btn-loading'));
      finish({ status: 200, data: blobOf('%PDF') });
      await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'));
    });

    it('shows the API message read back from the blob error body', async () => {
      const error = {
        error: {
          code: ErrorCode.ORDER_NOT_COMPLETED,
          message: ERROR_MESSAGES.ORDER_NOT_COMPLETED,
          details: {},
        },
      };
      ordersApi({
        [`get /orders/${COMPLETED_ORDER.id}/receipt.pdf`]: () => ({
          status: 409,
          data: blobOf(JSON.stringify(error)),
        }),
      });
      const saved = captureDownloads();
      renderActions(COMPLETED_ORDER);

      fireEvent.click(screen.getByRole('button', { name: 'Tải phiếu thu PDF' }));

      expect(await screen.findByText(ERROR_MESSAGES.ORDER_NOT_COMPLETED)).toBeInTheDocument();
      expect(saved).toEqual([]);
    });
  });

  describe('[Xem ảnh biên lai]', () => {
    const IMAGE_URL = `/orders/${COMPLETED_ORDER.id}/receipt-image`;

    it('shows the receipt image of the order', async () => {
      const api = ordersApi({
        [`get ${IMAGE_URL}`]: () => ({
          status: 200,
          data: new Blob([PNG_BYTES], { type: 'image/png' }),
        }),
      });
      renderActions(COMPLETED_ORDER, STAFF_ME);

      fireEvent.click(screen.getByRole('button', { name: 'Xem ảnh biên lai' }));

      const modal = await dialog(`Ảnh biên lai ${COMPLETED_ORDER.transferCode}`);
      const image = await within(modal).findByAltText(
        `Ảnh biên lai ${COMPLETED_ORDER.transferCode}`,
      );
      expect(image.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
      expect(api.callsTo(IMAGE_URL)[0]!.responseType).toBe('blob');

      fireEvent.click(within(footerOf(modal)).getByRole('button', { name: 'Đóng' }));
      await waitFor(() =>
        expect(
          screen.queryByText(`Ảnh biên lai ${COMPLETED_ORDER.transferCode}`),
        ).not.toBeInTheDocument(),
      );
    });

    it('shows the API message when the image is gone', async () => {
      ordersApi({
        [`get ${IMAGE_URL}`]: () => ({
          status: 404,
          data: blobOf(
            JSON.stringify({
              error: { code: ErrorCode.NOT_FOUND, message: ERROR_MESSAGES.NOT_FOUND, details: {} },
            }),
          ),
        }),
      });
      renderActions(COMPLETED_ORDER);

      fireEvent.click(screen.getByRole('button', { name: 'Xem ảnh biên lai' }));

      const modal = await dialog(`Ảnh biên lai ${COMPLETED_ORDER.transferCode}`);
      expect(await within(modal).findByText(ERROR_MESSAGES.NOT_FOUND)).toBeInTheDocument();
      expect(modal.querySelector('img')).toBeNull();
    });
  });
});
