import {
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type OrderConfirmPreview,
  type OrderItem,
} from '@license-system/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app-providers';
import { apiError, mockApi, type FakeApi, type FakeHandler } from '../test-utils';
import { OrderConfirmModal } from './order-confirm-modal';

const ORDER_ID = '77777777-7777-4777-8777-777777777777';
const PREVIEW_URL = `/orders/${ORDER_ID}/confirm-preview`;
const CONFIRM_URL = `/orders/${ORDER_ID}/confirm`;

/** Đơn NEW 450.000 ₫ của khách chưa kích hoạt. */
const PREVIEW: OrderConfirmPreview = {
  orderId: ORDER_ID,
  transferCode: 'LIC7K2Q9M',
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

const COMPLETED: OrderItem = {
  id: ORDER_ID,
  customerId: PREVIEW.customer.id,
  transferCode: PREVIEW.transferCode,
  type: 'NEW',
  status: 'COMPLETED',
  planId: '55555555-5555-4555-8555-555555555555',
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 450_000,
  discountCodeId: null,
  discountAmount: 0,
  amountDue: 450_000,
  note: null,
  createdById: '11111111-1111-4111-8111-111111111111',
  createdAt: '2027-01-08T03:00:00.000Z',
  cancelledById: null,
  cancelledAt: null,
  amountReceived: 450_000,
  paymentMethod: 'BANK_TRANSFER',
  paidAt: '2027-01-08T05:00:00.000Z',
  receiptNo: 'PT-202701-0001',
  prevExpiresAt: null,
  newExpiresAt: PREVIEW.newExpiresAt,
  confirmedById: '11111111-1111-4111-8111-111111111111',
  creditedToId: '11111111-1111-4111-8111-111111111111',
  commissionRate: 0,
  voidedById: null,
  voidedAt: null,
  voidReason: null,
};

type Overrides = Partial<Record<string, FakeHandler>>;

function confirmApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case `get ${PREVIEW_URL}`:
        return { status: 200, data: PREVIEW };
      case `post ${CONFIRM_URL}`:
        return { status: 200, data: COMPLETED };
      default:
        return { status: 404, data: {} };
    }
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

function renderModal(orderId: string | null = ORDER_ID) {
  const onClose = vi.fn();
  const onConfirmed = vi.fn();
  render(
    <AppProviders>
      <OrderConfirmModal orderId={orderId} onClose={onClose} onConfirmed={onConfirmed} />
    </AppProviders>,
  );
  return { onClose, onConfirmed };
}

function modal(): HTMLElement {
  const found = document.querySelector<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error('Không thấy hộp xác nhận');
  }
  return found;
}

function formItem(label: string): HTMLElement {
  const item = within(modal()).getByText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

function chooseReceipt(file: File) {
  const input = modal().querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error('Không thấy ô chọn ảnh biên lai');
  }
  fireEvent.change(input, { target: { files: [file] } });
}

/** Tên nút chính như trình đọc màn hình thấy (số tiền có khoảng trắng không ngắt). */
function confirmName(amount: number, verb: 'kích hoạt' | 'gia hạn'): string {
  return `Xác nhận đã thu ${formatVnd(amount)} & ${verb}`;
}

const PNG = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], 'bien-lai.png', {
  type: 'image/png',
});

describe('OrderConfirmModal', () => {
  it('summarizes a NEW order from the preview and offers to confirm and activate (TCCN 5)', async () => {
    const api = confirmApi();
    renderModal();

    expect(await screen.findByText('Khách: Nguyễn Văn B (KH000123)')).toBeInTheDocument();
    expect(screen.getByText('Gói: Gói 1 tháng — 450.000 ₫')).toBeInTheDocument();
    expect(screen.queryByText(/^Giảm:/)).not.toBeInTheDocument();
    expect(screen.getByText('Thực thu: 450.000 ₫')).toBeInTheDocument();
    expect(
      screen.getByText('Hạn hiện tại: Chưa kích hoạt → Hạn mới: 08/02/2027'),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: confirmName(450_000, 'kích hoạt') }),
    ).toBeEnabled();
    expect(within(modal()).getByLabelText<HTMLInputElement>('Số tiền thực nhận').value).toBe(
      '450000',
    );
    expect(within(modal()).getByRole('radio', { name: 'Chuyển khoản' })).toBeChecked();
    expect(callsOf(api, 'get', PREVIEW_URL)).toHaveLength(1);
  });

  it('sends a flat FormData with the receipt image, then closes', async () => {
    const api = confirmApi();
    const { onClose, onConfirmed } = renderModal();
    const button = await screen.findByRole('button', {
      name: confirmName(450_000, 'kích hoạt'),
    });

    fireEvent.change(within(modal()).getByLabelText('Số tiền thực nhận'), {
      target: { value: '400000' },
    });
    fireEvent.click(within(modal()).getByRole('radio', { name: 'Tiền mặt' }));
    chooseReceipt(PNG);
    expect(await within(modal()).findByText('bien-lai.png')).toBeInTheDocument();
    expect(screen.getByText('Thực thu: 400.000 ₫')).toBeInTheDocument();
    expect(button).toHaveTextContent('Xác nhận đã thu 400.000 ₫ & kích hoạt');
    fireEvent.click(button);

    await waitFor(() => expect(callsOf(api, 'post', CONFIRM_URL)).toHaveLength(1));
    const sent = callsOf(api, 'post', CONFIRM_URL)[0]!.data as FormData;
    expect(sent).toBeInstanceOf(FormData);
    expect([...sent.keys()]).toEqual(['amountReceived', 'paidAt', 'paymentMethod', 'receiptImage']);
    expect(sent.get('amountReceived')).toBe('400000');
    expect(sent.get('paymentMethod')).toBe('CASH');
    expect(sent.get('paidAt')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect((sent.get('receiptImage') as File).name).toBe('bien-lai.png');

    expect(await screen.findByText('Đã xác nhận đã thu.')).toBeInTheDocument();
    expect(onConfirmed).toHaveBeenCalledWith(COMPLETED);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('puts RECEIPT_REQUIRED under the receipt field and stays open', async () => {
    const api = confirmApi({
      [`post ${CONFIRM_URL}`]: () => apiError(422, ErrorCode.RECEIPT_REQUIRED),
    });
    const { onClose } = renderModal();
    fireEvent.click(await screen.findByRole('button', { name: confirmName(450_000, 'kích hoạt') }));

    await waitFor(() => expect(callsOf(api, 'post', CONFIRM_URL)).toHaveLength(1));
    expect(
      await within(formItem('Ảnh biên lai')).findByText(ERROR_MESSAGES.RECEIPT_REQUIRED),
    ).toBeInTheDocument();
    expect([...(callsOf(api, 'post', CONFIRM_URL)[0]!.data as FormData).keys()]).not.toContain(
      'receiptImage',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('puts a paidAt error of the API under Ngày nhận', async () => {
    confirmApi({
      [`post ${CONFIRM_URL}`]: () => ({
        status: 400,
        data: {
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: ERROR_MESSAGES.VALIDATION_ERROR,
            details: {
              fields: [{ field: 'paidAt', message: 'Ngày nhận không được sau hôm nay.' }],
            },
          },
        },
      }),
    });
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: confirmName(450_000, 'kích hoạt') }));

    expect(
      await within(formItem('Ngày nhận')).findByText('Ngày nhận không được sau hôm nay.'),
    ).toBeInTheDocument();
  });

  it('refuses a receipt image over 5 MB before sending', async () => {
    const api = confirmApi();
    renderModal();
    const button = await screen.findByRole('button', {
      name: confirmName(450_000, 'kích hoạt'),
    });
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'lon.png', { type: 'image/png' });

    chooseReceipt(big);
    fireEvent.click(button);

    expect(
      await within(formItem('Ảnh biên lai')).findByText('Ảnh biên lai tối đa 5 MB.'),
    ).toBeInTheDocument();
    expect(callsOf(api, 'post', CONFIRM_URL)).toHaveLength(0);
  });

  it('says gia hạn and shows the discount for a renewal', async () => {
    confirmApi({
      [`get ${PREVIEW_URL}`]: () => ({
        status: 200,
        data: {
          ...PREVIEW,
          type: 'RENEWAL',
          listPrice: 500_000,
          discountAmount: 50_000,
          prevExpiresAt: '2027-01-10T16:59:59.000Z',
          newExpiresAt: '2027-02-10T16:59:59.000Z',
        },
      }),
    });
    renderModal();

    expect(await screen.findByText('Giảm: 50.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('Hạn hiện tại: 10/01/2027 → Hạn mới: 10/02/2027')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: confirmName(450_000, 'gia hạn') }),
    ).toBeInTheDocument();
  });

  it('shows the API error of the preview and cannot confirm', async () => {
    const api = confirmApi({
      [`get ${PREVIEW_URL}`]: () => apiError(409, ErrorCode.ORDER_NOT_PENDING),
    });
    renderModal();

    expect(await screen.findByText(ERROR_MESSAGES.ORDER_NOT_PENDING)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác nhận đã thu/ })).toBeDisabled();
    expect(callsOf(api, 'post', CONFIRM_URL)).toHaveLength(0);
  });

  it('calls no API while closed', async () => {
    const api = confirmApi();
    renderModal(null);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls).toEqual([]);
  });
});
