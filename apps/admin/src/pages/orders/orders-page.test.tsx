import {
  ERROR_MESSAGES,
  ErrorCode,
  type CustomerDetail,
  type OrderListItem,
  type PlanItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CANCELLED_ORDER,
  COMPLETED_ORDER,
  CUSTOMER_ORDERS,
  ORDER_CUSTOMER,
  PENDING_ORDER,
  VOIDED_ORDER,
} from '../../test-orders';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  captureDownloads,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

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
const BINH = {
  id: '33333333-3333-4333-8333-333333333333',
  username: 'binh',
  fullName: 'Lê Văn Bình',
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 0,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 0,
  monthOrderCount: 0,
  monthRevenue: 0,
};
const DETAIL: CustomerDetail = {
  ...ORDER_CUSTOMER,
  username: 'khach.mot',
  phone: null,
  email: null,
  plan: null,
  expiresAt: null,
  daysLeft: null,
  status: 'PENDING_PAYMENT',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 0,
  lastLoginAt: null,
  createdAt: '2026-12-01T03:00:00.000Z',
  note: null,
  firstActivatedAt: null,
  lockedReason: null,
  lockedAt: null,
};

function page(items: readonly OrderListItem[], total = items.length): FakeReply {
  return { status: 200, data: { items, total, page: 1, pageSize: 20 } };
}

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `ordersApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function ordersApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /orders':
        return page(CUSTOMER_ORDERS, 45);
      case 'get /plans':
        return { status: 200, data: [PLAN] };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      case `get /customers/${ORDER_CUSTOMER.id}`:
        return { status: 200, data: DETAIL };
      case 'get /customers':
        return {
          status: 200,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            counts: {
              ALL: 0,
              ACTIVE: 0,
              TRIAL: 0,
              EXPIRING_SOON: 0,
              EXPIRED: 0,
              PENDING_PAYMENT: 0,
              LOCKED: 0,
            },
          },
        };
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

function listCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === 'get' && call.url === '/orders');
}

function lastListParams(api: FakeApi): Record<string, unknown> {
  const calls = listCalls(api);
  return calls[calls.length - 1]?.params as Record<string, unknown>;
}

async function renderLoaded(api: FakeApi = ordersApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/orders', { me });
  await screen.findByText(PENDING_ORDER.transferCode);
  return api;
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return row;
}

/** Chữ của từng ô trong dòng; khoảng trắng không ngắt của `formatVnd` đổi về dấu cách. */
function cellsOf(row: HTMLElement): (string | undefined)[] {
  return [...row.querySelectorAll('td')].map((td) => td.textContent?.replace(/\u00a0/g, ' '));
}

/**
 * Mở ô chọn có nhãn `label`, trả tiêu đề các mục của ô đó. Mỗi ô mở lần đầu gắn dropdown của nó vào
 * cuối `body`, nên dropdown cuối cùng là của ô vừa mở.
 */
async function openSelect(label: string): Promise<string[]> {
  const before = document.querySelectorAll('.ant-select-dropdown').length;
  fireEvent.mouseDown(screen.getByLabelText(label));
  return waitFor(() => {
    const dropdowns = document.querySelectorAll<HTMLElement>('.ant-select-dropdown');
    const dropdown = dropdowns.length > before ? dropdowns[dropdowns.length - 1] : undefined;
    const options = [...(dropdown?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? [])];
    if (options.length === 0) {
      throw new Error(`Ô ${label} chưa có mục nào`);
    }
    return options.map((option) => option.getAttribute('title') ?? '');
  });
}

/** Mở ô chọn có nhãn `label` rồi bấm mục có tiêu đề `title`. */
async function choose(label: string, title: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  const option = await waitFor(() => {
    const found = [
      ...document.querySelectorAll<HTMLElement>(`.ant-select-item-option[title="${title}"]`),
    ].pop();
    if (!found) {
      throw new Error(`Không thấy mục ${title}`);
    }
    return found;
  });
  fireEvent.click(option);
}

/** Gõ khoảng ngày `DD/MM/YYYY` vào RangePicker "Từ ngày" – "Đến ngày". */
async function pickRange(from: string, to: string) {
  const fromInput = screen.getByPlaceholderText('Từ ngày');
  fireEvent.mouseDown(fromInput);
  fireEvent.focus(fromInput);
  fireEvent.change(fromInput, { target: { value: from } });
  fireEvent.keyDown(fromInput, { key: 'Enter', code: 'Enter' });
  // Enter ở ô "Từ ngày" chuyển con trỏ sang ô "Đến ngày".
  const toInput = screen.getByPlaceholderText('Đến ngày');
  await waitFor(() => expect(toInput).toHaveFocus());
  fireEvent.change(toInput, { target: { value: to } });
  fireEvent.keyDown(toInput, { key: 'Enter', code: 'Enter' });
}

describe('OrdersPage', () => {
  it('lists the orders with the columns of UX 3.8, VND amounts and VN times (TCCN 5)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, dateField: 'createdAt' });
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Mã CK',
      'Khách',
      'Loại',
      'Gói / thời hạn',
      'Thực thu',
      'Trạng thái',
      'Người tạo',
      'Người xác nhận',
      'Ngày',
      'Thao tác',
    ]);
    expect(cellsOf(rowOf(COMPLETED_ORDER.transferCode)).slice(0, 9)).toEqual([
      'LIC0DONE2',
      `${ORDER_CUSTOMER.fullName}${ORDER_CUSTOMER.code}`,
      'Gia hạn',
      'Gói 1 tháng',
      '450.000 ₫',
      'Hoàn tất',
      STAFF_ME.fullName,
      ADMIN_ME.fullName,
      '12/12/2026 10:00Thu: 12/12/2026 11:30',
    ]);
    expect(cellsOf(rowOf(PENDING_ORDER.transferCode)).slice(4, 9)).toEqual([
      '—',
      'Chờ thanh toán',
      STAFF_ME.fullName,
      '—',
      '11/12/2026 10:00',
    ]);
    expect(cellsOf(rowOf(VOIDED_ORDER.transferCode))[5]).toBe('Đã hủy giao dịch');
    expect(cellsOf(rowOf(CANCELLED_ORDER.transferCode))[5]).toBe('Đã hủy');
    // Cột Thao tác dùng chung với tab Giao dịch.
    expect(
      within(rowOf(COMPLETED_ORDER.transferCode))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Tải phiếu thu PDF', 'Hủy giao dịch', 'Xem ảnh biên lai']);
    expect(screen.getByText('45 đơn')).toBeInTheDocument();
  });

  it('offers the status, date field, date range, plan and creator filters to ADMIN', async () => {
    await renderLoaded();

    for (const label of ['Trạng thái', 'Theo ngày', 'Gói', 'Người tạo']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByPlaceholderText('Từ ngày')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Đến ngày')).toBeInTheDocument();
    expect(await openSelect('Trạng thái')).toEqual([
      'Chờ thanh toán',
      'Hoàn tất',
      'Đã hủy',
      'Đã hủy giao dịch',
    ]);
    expect(await openSelect('Theo ngày')).toEqual(['Ngày tạo', 'Ngày thu']);
    expect(await openSelect('Người tạo')).toEqual([ADMIN_ME.fullName, BINH.fullName]);
  });

  it('has no creator filter for STAFF and never asks for the staff list', async () => {
    const api = await renderLoaded(ordersApi(), STAFF_ME);

    expect(screen.queryByLabelText('Người tạo')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Trạng thái')).toBeInTheDocument();
    expect(screen.getByLabelText('Gói')).toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);
    // STAFF không có [Hủy giao dịch].
    expect(
      within(rowOf(COMPLETED_ORDER.transferCode))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Tải phiếu thu PDF', 'Xem ảnh biên lai']);
  });

  it('sends every filter to GET /orders and goes back to page 1 on each change', async () => {
    const api = await renderLoaded();

    const toPage2 = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
      await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 2 }));
    };

    await toPage2();
    await choose('Trạng thái', 'Hoàn tất');
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        status: 'COMPLETED',
        dateField: 'createdAt',
      }),
    );

    await toPage2();
    await choose('Theo ngày', 'Ngày thu');
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        status: 'COMPLETED',
        dateField: 'paidAt',
      }),
    );

    await toPage2();
    await pickRange('09/01/2027', '10/01/2027');
    await waitFor(() =>
      expect(lastListParams(api)).toMatchObject({
        page: 1,
        dateField: 'paidAt',
        from: '2027-01-09',
        to: '2027-01-10',
      }),
    );

    await toPage2();
    await choose('Gói', PLAN.name);
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 1, planId: PLAN.id }));

    await toPage2();
    await choose('Người tạo', BINH.fullName);
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        status: 'COMPLETED',
        dateField: 'paidAt',
        from: '2027-01-09',
        to: '2027-01-10',
        planId: PLAN.id,
        createdById: BINH.id,
      }),
    );
  });

  describe('Xuất Excel (Story 6.1)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('exports the current filters without paging and saves the file under the server name (TCCN 6)', async () => {
      const saved = captureDownloads();
      const api = await renderLoaded(
        ordersApi({
          'get /orders': (config) =>
            (config.params as { format?: string }).format === 'xlsx'
              ? {
                  status: 200,
                  data: new Blob(['PK']),
                  headers: {
                    'content-disposition': 'attachment; filename="don-hang_2027-01-10.xlsx"',
                  },
                }
              : page(CUSTOMER_ORDERS, 45),
        }),
      );

      await choose('Trạng thái', 'Hoàn tất');
      await waitFor(() => expect(lastListParams(api)).toMatchObject({ status: 'COMPLETED' }));
      fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0]!.fileName).toBe('don-hang_2027-01-10.xlsx');
      const exports = listCalls(api).filter((call) => call.responseType === 'blob');
      expect(exports).toHaveLength(1);
      expect(exports[0]!.params).toEqual({
        status: 'COMPLETED',
        dateField: 'createdAt',
        format: 'xlsx',
      });
      expect(exports[0]!.params).not.toHaveProperty('page');
      expect(exports[0]!.params).not.toHaveProperty('pageSize');
    });
  });

  it('opens the customer detail when the customer name is clicked', async () => {
    await renderLoaded();

    fireEvent.click(within(rowOf(COMPLETED_ORDER.transferCode)).getByRole('link'));

    expect(
      await screen.findByRole('heading', { name: ORDER_CUSTOMER.fullName }),
    ).toBeInTheDocument();
  });

  it('shows a skeleton while the first page loads', async () => {
    ordersApi({ 'get /orders': () => new Promise<FakeReply>(() => undefined) });
    renderApp('/orders', { me: ADMIN_ME });

    expect(await screen.findByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('leads to the customer list when there is no order yet', async () => {
    ordersApi({ 'get /orders': () => page([]) });
    renderApp('/orders', { me: STAFF_ME });

    expect(
      await screen.findByText('Chưa có đơn nào. Đơn được tạo khi tạo khách hoặc gia hạn.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mở danh sách khách' }));

    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it('says no order matches when filters give nothing', async () => {
    const api = ordersApi({
      'get /orders': (config) =>
        (config.params as Record<string, unknown>).status ? page([]) : page(CUSTOMER_ORDERS),
    });
    await renderLoaded(api);

    await choose('Trạng thái', 'Đã hủy');

    expect(await screen.findByText('Không có đơn nào khớp bộ lọc.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mở danh sách khách' })).not.toBeInTheDocument();
  });

  it('shows the API error instead of an empty table', async () => {
    ordersApi({ 'get /orders': () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/orders', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });
});
