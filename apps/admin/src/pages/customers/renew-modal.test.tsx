import {
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type CustomerDetail,
  type OrderItem,
  type OrderPaymentInfo,
  type OrderQuoteResult,
  type PlanItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

/** Khách còn hạn tới 10/01/2027 23:59:59 giờ VN (TCCN 6). */
const KHACH_B: CustomerDetail = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000123',
  username: 'khach.b',
  fullName: 'Nguyễn Văn B',
  phone: null,
  email: null,
  plan: null,
  expiresAt: '2027-01-10T16:59:59.000Z',
  daysLeft: 2,
  status: 'EXPIRING_SOON',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 0,
  lastLoginAt: null,
  createdAt: '2026-12-01T03:00:00.000Z',
  createdBy: { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName },
  owner: { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName },
  note: null,
  firstActivatedAt: '2026-12-10T03:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const DETAIL_URL = `/customers/${KHACH_B.id}`;

/** Gói gia hạn mặc định: 1 tháng 500.000 ₫. */
const PLAN: PlanItem = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Gói 1 tháng',
  description: null,
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 500_000,
  maxDevices: 1,
  sortOrder: 0,
  isActive: true,
  isDefaultRenewal: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  updatedAt: '2026-12-01T03:00:00.000Z',
};
const OTHER_PLAN: PlanItem = {
  ...PLAN,
  id: '55555555-5555-4555-8555-555555555556',
  name: 'Gói 1 năm',
  durationUnit: 'YEAR',
  price: 5_000_000,
  sortOrder: 1,
  isDefaultRenewal: false,
};

const QUOTE: OrderQuoteResult = {
  listPrice: 500_000,
  discountAmount: 0,
  amountDue: 500_000,
  prevExpiresAt: KHACH_B.expiresAt,
  newExpiresAt: '2027-02-10T16:59:59.000Z',
};
const QUOTE_GIAM50: OrderQuoteResult = { ...QUOTE, discountAmount: 50_000, amountDue: 450_000 };

const ORDER: OrderItem = {
  id: '77777777-7777-4777-8777-777777777771',
  customerId: KHACH_B.id,
  transferCode: 'LIC7K2Q9M',
  type: 'RENEWAL',
  status: 'PENDING',
  planId: PLAN.id,
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 500_000,
  discountCodeId: null,
  discountAmount: 0,
  amountDue: 500_000,
  note: null,
  createdById: ADMIN_ME.id,
  createdAt: '2027-01-08T05:00:00.000Z',
  cancelledById: null,
  cancelledAt: null,
  amountReceived: null,
  paymentMethod: null,
  paidAt: null,
  receiptNo: null,
  prevExpiresAt: null,
  newExpiresAt: null,
  confirmedById: null,
  creditedToId: null,
  commissionRate: null,
  voidedById: null,
  voidedAt: null,
  voidReason: null,
};
const PAYMENT_INFO: OrderPaymentInfo = {
  orderId: ORDER.id,
  transferCode: ORDER.transferCode,
  amountDue: ORDER.amountDue,
  bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
};
const PAYMENT_INFO_URL = `/orders/${ORDER.id}/payment-info`;

type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

function renewApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case `get ${DETAIL_URL}`:
        return { status: 200, data: KHACH_B };
      case 'get /plans':
        return { status: 200, data: [PLAN, OTHER_PLAN] };
      case 'post /orders/quote':
        return {
          status: 200,
          data: body(config).discountCode === 'GIAM50' ? QUOTE_GIAM50 : QUOTE,
        };
      case 'post /orders':
        return config.params
          ? { status: 201, data: { ...ORDER, status: 'COMPLETED' } }
          : { status: 201, data: ORDER };
      case `get ${PAYMENT_INFO_URL}`:
        return { status: 200, data: PAYMENT_INFO };
      case 'get /settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays: 2 },
          },
        };
      default:
        return { status: 404, data: {} };
    }
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

function renewModal(): HTMLElement {
  const title = screen
    .getAllByText('Gia hạn')
    .find((element) => element.classList.contains('ant-modal-title'));
  const found = title?.closest<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error('Không thấy Modal Gia hạn');
  }
  return found;
}

/**
 * Modal Gia hạn đang mở. Đóng thì antd chạy hiệu ứng `ant-zoom-leave` (jsdom không kết thúc hiệu
 * ứng nên phần tử còn trong DOM).
 */
function renewOpen(): boolean {
  return [...document.querySelectorAll('.ant-modal-title')].some(
    (title) =>
      title.textContent === 'Gia hạn' &&
      !title.closest('.ant-modal')?.classList.contains('ant-zoom-leave'),
  );
}

function formItem(label: string): HTMLElement {
  const item = within(renewModal()).getByText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

/** Mở trang chi tiết, bấm [Gia hạn], chờ gói mặc định được chọn và báo giá. */
async function openRenew(api: FakeApi = renewApi()): Promise<FakeApi> {
  renderApp(DETAIL_URL, { me: ADMIN_ME });
  await screen.findByRole('heading', { name: KHACH_B.fullName });
  fireEvent.click(screen.getByRole('button', { name: 'Gia hạn' }));
  await waitFor(() => renewModal());
  expect(await within(renewModal()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
  return api;
}

function enterDiscountCode(value: string) {
  const input = within(renewModal()).getByLabelText('Mã giảm giá');
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

/** Phản hồi chờ tới khi test gọi `release`. */
function deferred(reply: FakeReply) {
  let release = () => {};
  const promise = new Promise<FakeReply>((resolve) => {
    release = () => resolve(reply);
  });
  return { handler: () => promise, release: () => release() };
}

const CONFIRM_NAME = `Xác nhận đã thu ${formatVnd(450_000)} & gia hạn`;

describe('RenewModal', () => {
  it('quotes the default renewal plan with the code and summarizes the quick renewal (TCCN 6)', async () => {
    const api = await openRenew();

    expect(callsOf(api, 'post', '/orders/quote').map(body)).toEqual([
      { planId: PLAN.id, customerId: KHACH_B.id },
    ]);
    expect(
      within(renewModal()).getByRole('radio', { name: 'Tạo đơn chờ thanh toán' }),
    ).toBeChecked();
    enterDiscountCode('giam50');
    expect(await within(renewModal()).findByText('Phải trả: 450.000 ₫')).toBeInTheDocument();
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );

    const modal = renewModal();
    expect(await within(modal).findByText('Khách: Nguyễn Văn B (KH000123)')).toBeInTheDocument();
    expect(within(modal).getByText('Gói: Gói 1 tháng — 500.000 ₫')).toBeInTheDocument();
    expect(within(modal).getByText('Giảm: 50.000 ₫')).toBeInTheDocument();
    expect(within(modal).getByText('Thực thu: 450.000 ₫')).toBeInTheDocument();
    expect(
      within(modal).getByText('Hạn hiện tại: 10/01/2027 → Hạn mới: 10/02/2027'),
    ).toBeInTheDocument();
    expect(within(modal).getByLabelText<HTMLInputElement>('Số tiền thực nhận').value).toBe(
      '450000',
    );
    expect(await screen.findByRole('button', { name: CONFIRM_NAME })).toBeInTheDocument();
    expect(callsOf(api, 'post', '/orders/quote').map(body)).toEqual([
      { planId: PLAN.id, customerId: KHACH_B.id },
      { planId: PLAN.id, discountCode: 'GIAM50', customerId: KHACH_B.id },
    ]);
  });

  it('sends one POST /orders?confirm=true on a double click, then closes and reloads the customer (TCCN 5)', async () => {
    const create = deferred({ status: 201, data: { ...ORDER, status: 'COMPLETED' } });
    const api = await openRenew(renewApi({ 'post /orders': create.handler }));
    enterDiscountCode('giam50');
    expect(await within(renewModal()).findByText('Phải trả: 450.000 ₫')).toBeInTheDocument();
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );
    const button = await screen.findByRole('button', { name: CONFIRM_NAME });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(callsOf(api, 'post', '/orders')).toHaveLength(1));
    await waitFor(() => expect(button).toHaveClass('ant-btn-loading'));
    const call = callsOf(api, 'post', '/orders')[0]!;
    expect(call.params).toEqual({ confirm: 'true' });
    const sent = call.data as FormData;
    expect(sent).toBeInstanceOf(FormData);
    expect(
      Object.fromEntries([...sent.entries()].filter(([key]) => key !== 'payment[paidAt]')),
    ).toEqual({
      customerId: KHACH_B.id,
      planId: PLAN.id,
      discountCode: 'GIAM50',
      'payment[amountReceived]': '450000',
      'payment[paymentMethod]': 'BANK_TRANSFER',
    });
    expect(sent.get('payment[paidAt]')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    const detailCalls = callsOf(api, 'get', DETAIL_URL).length;
    create.release();
    expect(await screen.findByText('Đã gia hạn.')).toBeInTheDocument();
    await waitFor(() => expect(renewOpen()).toBe(false));
    await waitFor(() =>
      expect(callsOf(api, 'get', DETAIL_URL).length).toBeGreaterThan(detailCalls),
    );
    expect(callsOf(api, 'post', '/orders')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: KHACH_B.fullName })).toBeInTheDocument();
    expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument();
  });

  it('keeps the quick renewal disabled while the quote reloads, so the summary is always shown', async () => {
    const requote = deferred({ status: 200, data: QUOTE_GIAM50 });
    const api = await openRenew(
      renewApi({
        'post /orders/quote': (config) =>
          body(config).discountCode === 'GIAM50' ? requote.handler() : { status: 200, data: QUOTE },
      }),
    );
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );
    const before = await screen.findByRole('button', {
      name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn`,
    });
    expect(before).toBeEnabled();

    enterDiscountCode('giam50');

    await waitFor(() =>
      expect(within(renewModal()).queryByText(/^Thực thu:/)).not.toBeInTheDocument(),
    );
    const waiting = screen.getByRole('button', { name: /^Xác nhận đã thu/ });
    expect(waiting).toBeDisabled();
    fireEvent.click(waiting);
    expect(callsOf(api, 'post', '/orders')).toHaveLength(0);

    requote.release();
    expect(await within(renewModal()).findByText('Thực thu: 450.000 ₫')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: CONFIRM_NAME })).toBeEnabled();
  });

  it('creates a pending order as JSON, then opens its QR modal (TCCN 6)', async () => {
    const api = await openRenew();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn chờ thanh toán' }));

    await waitFor(() => expect(callsOf(api, 'post', '/orders')).toHaveLength(1));
    const call = callsOf(api, 'post', '/orders')[0]!;
    expect(call.params).toBeUndefined();
    expect(body(call)).toEqual({ customerId: KHACH_B.id, planId: PLAN.id, note: null });
    expect(await screen.findByText('Mã QR thanh toán')).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', PAYMENT_INFO_URL)).toHaveLength(1));
    await waitFor(() => expect(renewOpen()).toBe(false));
  });

  it('puts RECEIPT_REQUIRED under Ảnh biên lai and keeps the modal open', async () => {
    const api = await openRenew(
      renewApi({ 'post /orders': () => apiError(422, ErrorCode.RECEIPT_REQUIRED) }),
    );
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn`,
      }),
    );

    await waitFor(() => expect(callsOf(api, 'post', '/orders')).toHaveLength(1));
    expect(
      await within(formItem('Ảnh biên lai')).findByText(ERROR_MESSAGES.RECEIPT_REQUIRED),
    ).toBeInTheDocument();
    expect(renewOpen()).toBe(true);
  });

  it('says kích hoạt for a customer never activated', async () => {
    const fresh: CustomerDetail = {
      ...KHACH_B,
      expiresAt: null,
      daysLeft: null,
      status: 'PENDING_PAYMENT',
      firstActivatedAt: null,
    };
    await openRenew(
      renewApi({
        [`get ${DETAIL_URL}`]: () => ({ status: 200, data: fresh }),
        'post /orders/quote': () => ({
          status: 200,
          data: { ...QUOTE, prevExpiresAt: null, newExpiresAt: '2027-02-08T16:59:59.000Z' },
        }),
      }),
    );
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );

    expect(
      await within(renewModal()).findByText('Hạn hiện tại: Chưa kích hoạt → Hạn mới: 08/02/2027'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Xác nhận đã thu ${formatVnd(500_000)} & kích hoạt` }),
    ).toBeInTheDocument();
  });

  it('says kích hoạt for a trial customer: it has an expiry but its first paid order is NEW', async () => {
    const trial: CustomerDetail = {
      ...KHACH_B,
      daysLeft: 3,
      status: 'TRIAL',
      isTrial: true,
      firstActivatedAt: null,
    };
    await openRenew(renewApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: trial }) }));
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );

    expect(
      await within(renewModal()).findByText('Hạn hiện tại: 10/01/2027 → Hạn mới: 10/02/2027'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Xác nhận đã thu ${formatVnd(500_000)} & kích hoạt` }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn` }),
    ).not.toBeInTheDocument();
  });
});
