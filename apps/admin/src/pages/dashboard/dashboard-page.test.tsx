import {
  formatVnd,
  type AdminMe,
  type CustomerDetail,
  type CustomerListItem,
  type DashboardCards,
  type DashboardPendingOrder,
  type DashboardStats,
  type ExpiringList,
  type OrderConfirmPreview,
  type OrderItem,
  type OrderQuoteResult,
  type PlanItem,
} from '@license-system/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app-providers';
import { useAuthStore } from '../../auth/auth-store';
import { AppRoutes } from '../../router';
import {
  ADMIN_ME,
  STAFF_ME,
  mockApi,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

/*
 * Trang Dashboard `/` (Story 6.2 TCCN 6, 7, 4). Máy test chạy ở UTC, đồng hồ đứng ở 10:00 ngày
 * 10/12/2026 giờ VN; `warnDays` = 2.
 */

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

const CARDS: DashboardCards = {
  totalCustomers: 1234,
  active: 2,
  trial: 1,
  expiringSoon: 2,
  expired: 3,
  pendingPayment: 1,
  online: 2,
  revenueToday: 700_000,
  revenueMonth: 900_000,
  revenuePrevMonth: 400_000,
  revenueMonthChange: 125,
  ordersMonth: 4,
};

/** Khách sắp hết hạn: hết hạn 23:59:59 hôm nay giờ VN. */
const H1: CustomerListItem = {
  id: '44444444-4444-4444-8444-000000000001',
  code: 'H1',
  username: 'khach.h1',
  fullName: 'Khách H1',
  phone: null,
  email: null,
  plan: { id: 'p1', name: 'Gói 1 tháng' },
  expiresAt: '2026-12-10T16:59:59.000Z',
  daysLeft: 0,
  status: 'EXPIRING_SOON',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 0,
  lastLoginAt: null,
  createdAt: '2026-12-01T03:00:00.000Z',
};

const PENDING: DashboardPendingOrder = {
  id: '77777777-7777-4777-8777-777777777701',
  transferCode: 'LICP01AAA',
  customer: { id: '66666666-6666-4666-8666-666666666601', code: 'P01', fullName: 'Khách P01' },
  planName: null,
  durationValue: 3,
  durationUnit: 'MONTH',
  amountDue: 450_000,
  createdAt: '2026-12-09T03:00:00.000Z',
};

const STAFF_STATS: DashboardStats = {
  cards: CARDS,
  revenueDays: [
    { period: '2026-12-09', value: 0 },
    { period: '2026-12-10', value: 700_000 },
  ],
  revenueMonths: [
    { period: '2026-11', value: 400_000 },
    { period: '2026-12', value: 900_000 },
  ],
  newCustomerMonths: [
    { period: '2026-11', value: 0 },
    { period: '2026-12', value: 1 },
  ],
  loginDays: [
    { period: '2026-12-09', value: 2 },
    { period: '2026-12-10', value: 0 },
  ],
  planShare: [{ planId: null, planName: null, revenue: 900_000 }],
  expiringSoon: [H1],
  pendingOrders: [PENDING],
};

const ADMIN_STATS: DashboardStats = {
  ...STAFF_STATS,
  expiringSoon: [{ ...H1, owner: { id: STAFF_ME.id, fullName: STAFF_ME.fullName } }],
  topStaff: [
    {
      staffId: STAFF_ME.id,
      fullName: STAFF_ME.fullName,
      deleted: false,
      orders: 3,
      revenue: 900_000,
    },
  ],
};

const CARD_LABELS = [
  'Tổng khách',
  'Đang hoạt động',
  'Dùng thử',
  'Sắp hết hạn',
  'Đã hết hạn',
  'Chờ thanh toán',
  'Đang online',
  'Doanh thu hôm nay',
  'Doanh thu tháng',
  'Số đơn tháng',
];

const CHART_TITLES = [
  'Doanh thu 30 ngày',
  'Doanh thu 12 tháng',
  'Khách mới theo tháng',
  'Lượt đăng nhập 30 ngày',
  'Tỉ trọng doanh thu theo gói',
];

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

const QUOTE: OrderQuoteResult = {
  listPrice: 500_000,
  discountAmount: 0,
  amountDue: 500_000,
  prevExpiresAt: H1.expiresAt,
  newExpiresAt: '2027-01-10T16:59:59.000Z',
};

const PREVIEW: OrderConfirmPreview = {
  orderId: PENDING.id,
  transferCode: PENDING.transferCode,
  type: 'NEW',
  customer: PENDING.customer,
  planName: null,
  durationValue: 3,
  durationUnit: 'MONTH',
  listPrice: 450_000,
  discountAmount: 0,
  amountDue: 450_000,
  prevExpiresAt: null,
  newExpiresAt: '2027-03-10T16:59:59.000Z',
};

/** Đơn hoàn tất trả về sau khi xác nhận hoặc gia hạn. */
function completedOrder(id: string, customerId: string): OrderItem {
  return {
    id,
    customerId,
    transferCode: 'LIC7K2Q9M',
    type: 'RENEWAL',
    status: 'COMPLETED',
    planId: PLAN.id,
    durationValue: 1,
    durationUnit: 'MONTH',
    listPrice: 500_000,
    discountCodeId: null,
    discountAmount: 0,
    amountDue: 500_000,
    note: null,
    createdById: STAFF_ME.id,
    createdAt: '2026-12-10T03:00:00.000Z',
    cancelledById: null,
    cancelledAt: null,
    amountReceived: 500_000,
    paymentMethod: 'BANK_TRANSFER',
    paidAt: '2026-12-10T03:00:00.000Z',
    receiptNo: 'PT-202612-0001',
    prevExpiresAt: H1.expiresAt,
    newExpiresAt: QUOTE.newExpiresAt,
    confirmedById: STAFF_ME.id,
    creditedToId: STAFF_ME.id,
    commissionRate: 0,
    voidedById: null,
    voidedAt: null,
    voidReason: null,
  };
}

function detailOf(item: CustomerListItem): CustomerDetail {
  return {
    ...item,
    note: null,
    firstActivatedAt: '2026-11-10T03:00:00.000Z',
    lockedReason: null,
    lockedAt: null,
  };
}

type Overrides = Partial<Record<string, FakeHandler>>;

interface ApiOptions {
  admin?: boolean;
  stats?: DashboardStats;
  overrides?: Overrides;
}

function dashboardApi({ admin = false, stats, overrides = {} }: ApiOptions = {}): FakeApi {
  const data = stats ?? (admin ? ADMIN_STATS : STAFF_STATS);
  return mockApi((config): FakeReply | Promise<FakeReply> => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    const params = (config.params ?? {}) as Record<string, unknown>;
    switch (key) {
      case 'get /stats/dashboard':
        return { status: 200, data };
      case 'get /settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays: 2 },
          },
        };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      case `get /customers/${H1.id}`:
        return { status: 200, data: detailOf(H1) };
      case 'get /plans':
        return { status: 200, data: [PLAN] };
      case 'post /orders/quote':
        return { status: 200, data: QUOTE };
      case 'post /orders':
        return { status: 201, data: completedOrder('77777777-7777-4777-8777-777777777799', H1.id) };
      case `get /orders/${PENDING.id}/confirm-preview`:
        return { status: 200, data: PREVIEW };
      case `post /orders/${PENDING.id}/confirm`:
        return { status: 200, data: completedOrder(PENDING.id, PENDING.customer.id) };
      case 'get /stats/expiring': {
        const list: ExpiringList = {
          items: params.range === 'warn' ? [H1] : [],
          total: params.range === 'warn' ? 1 : 0,
          page: params.page as number,
          pageSize: params.pageSize as number,
        };
        return { status: 200, data: list };
      }
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Hiện đường dẫn hiện tại của router. */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderDashboard(me: AdminMe = ADMIN_ME) {
  useAuthStore.getState().setSession('token-1', me);
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function location(): string {
  return screen.getByTestId('location').textContent ?? '';
}

/** Lượt tải `GET /stats/dashboard`. */
function dashboardCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/dashboard').filter((call) => call.method === 'get');
}

/** Tham số của các lượt tải Dashboard, bỏ giá trị `undefined` (axios không gửi). */
function dashboardParams(api: FakeApi): Record<string, unknown>[] {
  return dashboardCalls(api).map((call) =>
    Object.fromEntries(
      Object.entries((call.params ?? {}) as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    ),
  );
}

/** Nhãn của các thẻ số, theo thứ tự trên trang. */
function cardLabels(): string[] {
  return [...document.querySelectorAll('.ant-statistic-title')].map((el) => el.textContent ?? '');
}

/** Giá trị của các thẻ số, theo thứ tự trên trang. */
function cardValues(): string[] {
  return [...document.querySelectorAll('.ant-statistic-content')].map((el) => el.textContent ?? '');
}

/** Thẻ số có nhãn `label`. */
function card(label: string): HTMLElement {
  const title = [...document.querySelectorAll<HTMLElement>('.ant-statistic-title')].find(
    (el) => el.textContent === label,
  );
  const found = title?.closest<HTMLElement>('.ant-card');
  if (!found) {
    throw new Error(`Không thấy thẻ ${label}`);
  }
  return found;
}

/** Giá trị (chữ) của thẻ số `label`. */
function cardValue(label: string): string {
  return card(label).querySelector('.ant-statistic-content')?.textContent ?? '';
}

/** Tiêu đề các khung (biểu đồ, bảng), theo thứ tự trên trang. */
function panelTitles(): string[] {
  return [...document.querySelectorAll('.ant-card-head-title')].map((el) => el.textContent ?? '');
}

/** Khung (Card có tiêu đề) `title`. */
function panel(title: string): HTMLElement {
  const head = [...document.querySelectorAll<HTMLElement>('.ant-card-head-title')].find(
    (el) => el.textContent === title,
  );
  const found = head?.closest<HTMLElement>('.ant-card');
  if (!found) {
    throw new Error(`Không thấy khung ${title}`);
  }
  return found;
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng ${text}`);
  }
  return row;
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

function modalTitled(title: string): HTMLElement {
  const head = [...document.querySelectorAll<HTMLElement>('.ant-modal-title')].find(
    (el) => el.textContent === title,
  );
  const found = head?.closest<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error(`Không thấy hộp ${title}`);
  }
  return found;
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-10T03:00:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the heading at once and skeletons while loading (TCCN 6)', async () => {
    let reply: (value: FakeReply) => void = () => {};
    dashboardApi({
      admin: true,
      overrides: {
        'get /stats/dashboard': () =>
          new Promise<FakeReply>((resolve) => {
            reply = resolve;
          }),
      },
    });
    renderDashboard();

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelectorAll('.ant-skeleton').length).toBeGreaterThan(0),
    );
    expect(cardLabels()).toEqual([]);

    reply({ status: 200, data: ADMIN_STATS });
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows ADMIN the 10 cards, the six charts, two tables and no Excel button (TCCN 6, 7)', async () => {
    const api = dashboardApi({ admin: true });
    renderDashboard();

    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));
    expect(cardValues()).toEqual([
      '1.234',
      '2',
      '1',
      '2',
      '3',
      '1',
      '2',
      formatVnd(700_000),
      formatVnd(900_000),
      '4',
    ]);
    // Doanh thu tháng thấy ngay, 0 cú bấm.
    expect(cardValue('Doanh thu tháng')).toBe(formatVnd(900_000));
    expect(
      within(card('Doanh thu tháng')).getByText('+125% so với tháng trước'),
    ).toBeInTheDocument();
    expect(panelTitles()).toEqual([
      ...CHART_TITLES,
      'Top 5 nhân viên',
      'Sắp hết hạn',
      'Đơn chờ thanh toán',
    ]);
    expect(document.querySelectorAll('.ant-table')).toHaveLength(2);
    expect(within(panel('Sắp hết hạn')).getByText('H1')).toBeInTheDocument();
    expect(within(panel('Đơn chờ thanh toán')).getByText('LICP01AAA')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xuất Excel/ })).not.toBeInTheDocument();
    expect(screen.getByText('Nhân viên:')).toBeInTheDocument();
    expect(screen.getByText('Tất cả')).toBeInTheDocument();
    expect(dashboardParams(api)).toEqual([{}]);
  });

  it('colors the expiring card orange and the expired card red', async () => {
    dashboardApi({ admin: true });
    renderDashboard();
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    const colorOf = (label: string) =>
      card(label).querySelector<HTMLElement>('.ant-statistic-content')?.style.color;
    expect(colorOf('Sắp hết hạn')).not.toBe('');
    expect(colorOf('Đã hết hạn')).not.toBe('');
    expect(colorOf('Sắp hết hạn')).not.toBe(colorOf('Đã hết hạn'));
    expect(colorOf('Tổng khách') ?? '').toBe('');
  });

  it('shows no percent when the previous month is 0', async () => {
    dashboardApi({
      stats: {
        ...STAFF_STATS,
        cards: { ...CARDS, revenuePrevMonth: 0, revenueMonthChange: null },
      },
    });
    renderDashboard(STAFF_ME);
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    expect(cardValue('Doanh thu tháng')).toBe(formatVnd(900_000));
    expect(screen.queryByText(/so với tháng trước/)).not.toBeInTheDocument();
  });

  it('sends staffId of the chosen staff for the whole page (TCCN 6)', async () => {
    const api = dashboardApi({ admin: true });
    renderDashboard();
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() => expect(dashboardParams(api).at(-1)).toEqual({ staffId: BINH.id }));
  });

  it('shows STAFF no staff filter, no Top 5 chart, and sends no staffId (TCCN 6)', async () => {
    const api = dashboardApi();
    renderDashboard(STAFF_ME);
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(screen.queryByText('Nhân viên:')).not.toBeInTheDocument();
    expect(panelTitles()).toEqual([...CHART_TITLES, 'Sắp hết hạn', 'Đơn chờ thanh toán']);
    expect(screen.queryByText('Top 5 nhân viên')).not.toBeInTheDocument();
    expect(dashboardParams(api)).toEqual([{}]);
    expect(api.callsTo('/staff')).toHaveLength(0);
  });

  it('opens Lịch hết hạn on the warn tab with one click on Sắp hết hạn (TCCN 6, 7)', async () => {
    dashboardApi({ admin: true });
    renderDashboard();
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));
    expect(cardValue('Doanh thu tháng')).toBe(formatVnd(900_000));

    fireEvent.click(within(card('Sắp hết hạn')).getByText('Sắp hết hạn'));

    await waitFor(() => expect(location()).toBe('/expiry?tab=warn'));
    expect(await screen.findByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
  });

  it('opens Lịch hết hạn on the expired tab with one click on Đã hết hạn (TCCN 6)', async () => {
    dashboardApi({ admin: true });
    renderDashboard();
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    fireEvent.click(within(card('Đã hết hạn')).getByText('Đã hết hạn'));

    await waitFor(() => expect(location()).toBe('/expiry?tab=expired'));
    expect(await screen.findByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
  });

  it('says there is nothing in empty lists', async () => {
    dashboardApi({ stats: { ...STAFF_STATS, expiringSoon: [], pendingOrders: [] } });
    renderDashboard(STAFF_ME);

    expect(await screen.findByText('Không có khách nào.')).toBeInTheDocument();
    expect(screen.getByText('Không có đơn nào.')).toBeInTheDocument();
  });

  it('renews the customer of a row, then reloads the dashboard (TCCN 4)', async () => {
    const api = dashboardApi();
    renderDashboard(STAFF_ME);
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));

    const modal = await waitFor(() => modalTitled('Gia hạn'));
    expect(api.callsTo(`/customers/${H1.id}`)).toHaveLength(1);
    expect(await within(modal).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }));
    expect(await within(modal).findByText('Khách: Khách H1 (H1)')).toBeInTheDocument();
    const before = dashboardCalls(api).length;
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn`,
      }),
    );

    expect(await screen.findByText('Đã gia hạn.')).toBeInTheDocument();
    const orders = api.calls.filter((call) => call.method === 'post' && call.url === '/orders');
    expect(orders).toHaveLength(1);
    expect(orders[0]!.params).toEqual({ confirm: 'true' });
    await waitFor(() => expect(dashboardCalls(api).length).toBeGreaterThan(before));
  });

  it('confirms the pending order of a row with the summary, then reloads the dashboard (TCCN 4)', async () => {
    const api = dashboardApi();
    renderDashboard(STAFF_ME);
    await waitFor(() => expect(cardLabels()).toEqual(CARD_LABELS));
    expect(within(rowOf('LICP01AAA')).getByText('3 tháng')).toBeInTheDocument();
    expect(rowOf('LICP01AAA').textContent).toContain(formatVnd(450_000));

    fireEvent.click(within(rowOf('LICP01AAA')).getByRole('button', { name: 'Xác nhận' }));

    const modal = await waitFor(() => modalTitled('Xác nhận đã thu'));
    expect(await within(modal).findByText('Khách: Khách P01 (P01)')).toBeInTheDocument();
    expect(
      within(modal).getByText('Hạn hiện tại: Chưa kích hoạt → Hạn mới: 10/03/2027'),
    ).toBeInTheDocument();
    expect(api.callsTo(`/orders/${PENDING.id}/confirm-preview`)).toHaveLength(1);
    const before = dashboardCalls(api).length;
    fireEvent.click(
      await within(modal).findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(450_000)} & kích hoạt`,
      }),
    );

    expect(await screen.findByText('Đã xác nhận đã thu.')).toBeInTheDocument();
    expect(
      api.calls.filter(
        (call) => call.method === 'post' && call.url === `/orders/${PENDING.id}/confirm`,
      ),
    ).toHaveLength(1);
    await waitFor(() => expect(dashboardCalls(api).length).toBeGreaterThan(before));
  });
});
