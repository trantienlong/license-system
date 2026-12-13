import {
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type AdminMe,
  type CustomerDetail,
  type CustomerListItem,
  type ExpiringList,
  type ExpiryCalendar,
  type ExpiryRange,
  type OrderItem,
  type OrderPaymentInfo,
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
  apiError,
  captureDownloads,
  mockApi,
  type FakeApi,
  type FakeHandler,
} from '../../test-utils';

/*
 * Trang Lịch hết hạn (Story 6.4 TCCN 3, 4, 5). Máy test chạy ở UTC, đồng hồ đứng ở 10:00 ngày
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

/** 23:59:59 giờ VN của ngày `YYYY-MM-DD`. */
function endOfVnDay(date: string): string {
  return `${date}T16:59:59.000Z`;
}

let nextId = 0;

/** Dòng danh sách khách (của STAFF: không có `createdBy`, `owner`). */
function customer(
  code: string,
  overrides: Partial<CustomerListItem> & Pick<CustomerListItem, 'expiresAt'>,
): CustomerListItem {
  nextId += 1;
  return {
    id: `44444444-4444-4444-8444-${String(nextId).padStart(12, '0')}`,
    code,
    username: `khach.${code.toLowerCase()}`,
    fullName: `Khách ${code}`,
    phone: null,
    email: null,
    plan: { id: 'p1', name: 'Gói 1 tháng' },
    daysLeft: 0,
    status: 'EXPIRING_SOON',
    isTrial: false,
    maxDevices: 1,
    activeDevices: 0,
    lastLoginAt: null,
    createdAt: '2026-12-01T03:00:00.000Z',
    ...overrides,
  };
}

const H1 = customer('H1', { expiresAt: endOfVnDay('2026-12-10'), daysLeft: 0 });
const H2 = customer('H2', { expiresAt: endOfVnDay('2026-12-12'), daysLeft: 2 });
const H3 = customer('H3', {
  expiresAt: endOfVnDay('2026-12-11'),
  daysLeft: 1,
  isTrial: true,
  plan: null,
});
const H4 = customer('H4', { expiresAt: endOfVnDay('2026-12-15'), daysLeft: 5, status: 'ACTIVE' });
const H5 = customer('H5', { expiresAt: endOfVnDay('2026-12-30'), daysLeft: 20, status: 'ACTIVE' });
const H7 = customer('H7', { expiresAt: endOfVnDay('2026-12-09'), daysLeft: -1, status: 'EXPIRED' });
const H8 = customer('H8', {
  expiresAt: endOfVnDay('2026-11-10'),
  daysLeft: -30,
  status: 'EXPIRED',
});
const K2 = customer('K2', { expiresAt: endOfVnDay('2026-12-15'), daysLeft: 5, status: 'ACTIVE' });
const K3 = customer('K3', { expiresAt: endOfVnDay('2026-12-15'), daysLeft: 5, status: 'LOCKED' });

const TABS: Readonly<Record<ExpiryRange, CustomerListItem[]>> = {
  today: [H1],
  warn: [H1, H3, H2],
  '7d': [H1, H3, H2, H4],
  '30d': [H1, H3, H2, H4, H5],
  expired: [H7, H8],
};

/** Khách hết hạn ngày 15/12 (badge 3 của lịch). */
const DAY_15 = [H4, K2, K3];

const CALENDARS: Readonly<Record<string, ExpiryCalendar>> = {
  '2026-12': {
    month: '2026-12',
    days: [
      { date: '2026-12-05', count: 1 },
      { date: '2026-12-11', count: 2 },
      { date: '2026-12-15', count: 3 },
      { date: '2026-12-28', count: 1 },
    ],
  },
  '2027-01': { month: '2027-01', days: [{ date: '2027-01-01', count: 4 }] },
};

const OWNER = { id: STAFF_ME.id, fullName: STAFF_ME.fullName };

function detailOf(item: CustomerListItem): CustomerDetail {
  return {
    ...item,
    note: null,
    firstActivatedAt: '2026-11-10T03:00:00.000Z',
    lockedReason: null,
    lockedAt: null,
  };
}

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

const ORDER: OrderItem = {
  id: '77777777-7777-4777-8777-777777777771',
  customerId: H1.id,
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
  createdById: STAFF_ME.id,
  createdAt: '2026-12-10T03:00:00.000Z',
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

/** Danh sách theo vai trò: ADMIN nhận thêm `owner`. */
function rowsFor(items: CustomerListItem[], admin: boolean): CustomerListItem[] {
  return admin ? items.map((item) => ({ ...item, owner: OWNER, createdBy: OWNER })) : items;
}

const XLSX_REPLY = (fileName: string) => ({
  status: 200,
  data: new Blob(['PK']),
  headers: { 'content-disposition': `attachment; filename="${fileName}"` },
});

type Overrides = Partial<Record<string, FakeHandler>>;

interface ApiOptions {
  admin?: boolean;
  warnDays?: number;
  overrides?: Overrides;
}

function expiryApi({ admin = false, warnDays = 2, overrides = {} }: ApiOptions = {}): FakeApi {
  const all = [H1, H2, H3, H4, H5, H7, H8, K2, K3];
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    const params = (config.params ?? {}) as Record<string, unknown>;
    const detail = all.find((item) => config.url === `/customers/${item.id}`);
    if (config.method === 'get' && detail) {
      return { status: 200, data: detailOf(detail) };
    }
    switch (key) {
      case 'get /settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays },
          },
        };
      case 'get /stats/expiring': {
        if (params.format === 'xlsx') {
          return XLSX_REPLY('lich-het-han_2026-12-10.xlsx');
        }
        const items = rowsFor(TABS[params.range as ExpiryRange] ?? [], admin);
        const data: ExpiringList = {
          items,
          total: items.length,
          page: params.page as number,
          pageSize: params.pageSize as number,
        };
        return { status: 200, data };
      }
      case 'get /stats/expiry-calendar':
        return {
          status: 200,
          data: CALENDARS[params.month as string] ?? { month: params.month, days: [] },
        };
      case 'get /customers': {
        if (params.format === 'xlsx') {
          return XLSX_REPLY('khach-hang_2026-12-10.xlsx');
        }
        const items = rowsFor(params.expiresFrom === '2026-12-15' ? DAY_15 : [], admin);
        return {
          status: 200,
          data: {
            items,
            total: items.length,
            page: params.page,
            pageSize: params.pageSize,
            counts: {
              ALL: 9,
              ACTIVE: 3,
              TRIAL: 1,
              EXPIRING_SOON: 3,
              EXPIRED: 2,
              PENDING_PAYMENT: 0,
              LOCKED: 1,
            },
          },
        };
      }
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      case 'get /plans':
        return { status: 200, data: [PLAN] };
      case 'post /orders/quote':
        return { status: 200, data: QUOTE };
      case 'post /orders':
        return config.params
          ? { status: 201, data: { ...ORDER, status: 'COMPLETED' } }
          : { status: 201, data: ORDER };
      case `get /orders/${ORDER.id}/payment-info`:
        return { status: 200, data: PAYMENT_INFO };
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Hiện đường dẫn hiện tại của router (kiểm `?tab=` trên URL). */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderExpiry(path: string, me: AdminMe = STAFF_ME) {
  useAuthStore.getState().setSession('token-1', me);
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function location(): string {
  return screen.getByTestId('location').textContent ?? '';
}

/** Chờ một nhịp để request (nếu có) tới adapter. */
async function flushRequests(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Lượt tải JSON (không tính tải file Excel) tới `url`. */
function jsonCalls(api: FakeApi, url: string): InternalAxiosRequestConfig[] {
  return api.callsTo(url).filter((call) => call.method === 'get' && call.responseType !== 'blob');
}

/** Tham số của các lượt tải JSON tới `url`, bỏ giá trị `undefined` (axios không gửi). */
function paramsOf(api: FakeApi, url: string): Record<string, unknown>[] {
  return jsonCalls(api, url).map((call) =>
    Object.fromEntries(
      Object.entries((call.params ?? {}) as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    ),
  );
}

function lastParams(api: FakeApi, url: string): Record<string, unknown> | undefined {
  const all = paramsOf(api, url);
  return all[all.length - 1];
}

function tabLabels(): string[] {
  return screen.getAllByRole('tab').map((tab) => tab.textContent ?? '');
}

function activeTab(): string {
  return (
    screen.getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')
      ?.textContent ?? ''
  );
}

/** Mã khách của các dòng trong bảng, theo thứ tự. */
function rowCodes(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row')].map(
    (row) => row.querySelector('td')?.textContent ?? '',
  );
}

function rowOf(code: string): HTMLElement {
  const row = screen.getByText(code).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng ${code}`);
  }
  return row;
}

/** Ô ngày `YYYY-MM-DD` của lịch. */
function cell(date: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`td[title="${date}"]`);
  if (!found) {
    throw new Error(`Không thấy ô ${date}`);
  }
  return found;
}

/** Badge của ô ngày: số và màu, null khi không có. */
function badgeOf(date: string): { count: string; color: string | undefined } | null {
  const sup = cell(date).querySelector<HTMLElement>('.ant-badge sup');
  if (!sup) {
    return null;
  }
  const color = [...sup.classList]
    .find((name) => name.startsWith('ant-badge-color-'))
    ?.replace('ant-badge-color-', '');
  return { count: sup.getAttribute('title') ?? '', color };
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

function renewOpen(): boolean {
  return [...document.querySelectorAll('.ant-modal-title')].some(
    (title) =>
      title.textContent === 'Gia hạn' &&
      !title.closest('.ant-modal')?.classList.contains('ant-zoom-leave'),
  );
}

async function openCalendar() {
  fireEvent.click(screen.getByRole('tab', { name: 'Lịch' }));
  await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());
}

describe('ExpiryPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-10T03:00:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the six tabs, loads only the open one and keeps it on the URL (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry');

    expect(screen.getByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
    expect(await screen.findByText('H1')).toBeInTheDocument();
    expect(tabLabels()).toEqual([
      'Hôm nay',
      'Trong 2 ngày',
      '7 ngày',
      '30 ngày',
      'Đã hết hạn chưa gia hạn',
      'Lịch',
    ]);
    expect(activeTab()).toBe('Hôm nay');
    expect(paramsOf(api, '/stats/expiring')).toEqual([{ range: 'today', page: 1, pageSize: 20 }]);
    expect(api.callsTo('/stats/expiry-calendar')).toHaveLength(0);

    const steps: [string, ExpiryRange, string[]][] = [
      ['Trong 2 ngày', 'warn', ['H1', 'H3', 'H2']],
      ['7 ngày', '7d', ['H1', 'H3', 'H2', 'H4']],
      ['30 ngày', '30d', ['H1', 'H3', 'H2', 'H4', 'H5']],
      ['Đã hết hạn chưa gia hạn', 'expired', ['H7', 'H8']],
      ['Hôm nay', 'today', ['H1']],
    ];
    for (const [label, range, codes] of steps) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
      await waitFor(() => expect(location()).toBe(`/expiry?tab=${range}`));
      await waitFor(() => expect(rowCodes()).toEqual(codes));
      expect(lastParams(api, '/stats/expiring')).toEqual({ range, page: 1, pageSize: 20 });
      expect(activeTab()).toBe(label);
    }

    fireEvent.click(screen.getByRole('tab', { name: 'Lịch' }));
    await waitFor(() => expect(location()).toBe('/expiry?tab=calendar'));
    await waitFor(() =>
      expect(paramsOf(api, '/stats/expiry-calendar')).toEqual([{ month: '2026-12' }]),
    );
    expect(screen.queryByRole('button', { name: 'Xuất Excel' })).not.toBeInTheDocument();
    expect(paramsOf(api, '/stats/expiring')).toHaveLength(6);
  });

  it('labels the warn tab with warnDays of the settings', async () => {
    expiryApi({ warnDays: 5 });
    renderExpiry('/expiry');

    expect(await screen.findByRole('tab', { name: 'Trong 5 ngày' })).toBeInTheDocument();
  });

  it('opens the tab of the URL (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=expired');

    expect(await screen.findByText('H7')).toBeInTheDocument();
    expect(activeTab()).toBe('Đã hết hạn chưa gia hạn');
    expect(paramsOf(api, '/stats/expiring')).toEqual([{ range: 'expired', page: 1, pageSize: 20 }]);
  });

  it('opens Hôm nay for an unknown tab (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=abc');

    expect(await screen.findByText('H1')).toBeInTheDocument();
    expect(activeTab()).toBe('Hôm nay');
    expect(paramsOf(api, '/stats/expiring')).toEqual([{ range: 'today', page: 1, pageSize: 20 }]);
  });

  it('shows the list columns to STAFF without the staff filter nor the owner column', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=warn');
    await screen.findByText('H3');

    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Mã',
      'Họ tên / username',
      'Gói',
      'Hết hạn',
      'Trạng thái',
      'Thao tác',
    ]);
    const cells = [...rowOf('H3').querySelectorAll('td')].map((td) => td.textContent);
    expect(cells).toEqual([
      'H3',
      'Khách H3khach.h3',
      '—',
      '11/12/2026Còn 1 ngày',
      'Sắp hết hạnDùng thử',
      'Gia hạnXem',
    ]);
    expect(within(rowOf('H3')).getByRole('link', { name: 'Xem' })).toHaveAttribute(
      'href',
      `/customers/${H3.id}`,
    );
    expect(screen.getByText('3 khách')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);
  });

  it('says there is no customer in an empty tab', async () => {
    expiryApi({
      overrides: {
        'get /stats/expiring': (config) => ({
          status: 200,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: (config.params as { pageSize: number }).pageSize,
          },
        }),
      },
    });
    renderExpiry('/expiry');

    expect(await screen.findByText('Không có khách nào.')).toBeInTheDocument();
  });

  it('sends staffId of the chosen staff to the tabs and the calendar, ownerId to the day list (TCCN 3)', async () => {
    const api = expiryApi({ admin: true });
    renderExpiry('/expiry?tab=30d', ADMIN_ME);
    await screen.findByText('H5');

    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toContain(
      'Người phụ trách',
    );
    expect(within(rowOf('H5')).getByText(STAFF_ME.fullName)).toBeInTheDocument();

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() =>
      expect(lastParams(api, '/stats/expiring')).toEqual({
        range: '30d',
        staffId: BINH.id,
        page: 1,
        pageSize: 20,
      }),
    );

    await openCalendar();
    expect(lastParams(api, '/stats/expiry-calendar')).toEqual({
      month: '2026-12',
      staffId: BINH.id,
    });
    fireEvent.click(cell('2026-12-15'));
    await waitFor(() =>
      expect(lastParams(api, '/customers')).toEqual({
        expiresFrom: '2026-12-15',
        expiresTo: '2026-12-15',
        ownerId: BINH.id,
        sort: 'code:asc',
        page: 1,
        pageSize: 20,
      }),
    );
  });

  it('moves between months, colors the badges and lists the customers of a day (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=calendar');
    await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    // Đã qua: đỏ; còn ≤ 2 ngày: cam; ≤ 7 ngày: vàng; > 7 ngày: xanh lá.
    expect(badgeOf('2026-12-05')).toEqual({ count: '1', color: 'red' });
    expect(badgeOf('2026-12-11')).toEqual({ count: '2', color: 'orange' });
    expect(badgeOf('2026-12-15')).toEqual({ count: '3', color: 'gold' });
    expect(badgeOf('2026-12-28')).toEqual({ count: '1', color: 'green' });
    expect(badgeOf('2026-12-14')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 01/2027')).toBeInTheDocument();
    await waitFor(() => expect(badgeOf('2027-01-01')).toEqual({ count: '4', color: 'green' }));

    fireEvent.click(screen.getByRole('button', { name: 'Tháng trước' }));
    expect(await screen.findByText('Tháng 12/2026')).toBeInTheDocument();
    await waitFor(() => expect(paramsOf(api, '/stats/expiry-calendar')).toHaveLength(3));
    expect(paramsOf(api, '/stats/expiry-calendar')).toEqual([
      { month: '2026-12' },
      { month: '2027-01' },
      { month: '2026-12' },
    ]);

    fireEvent.click(cell('2026-12-15'));
    expect(await screen.findByText('Khách hết hạn ngày 15/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(rowCodes()).toEqual(['H4', 'K2', 'K3']));
    expect(badgeOf('2026-12-15')?.count).toBe(String(rowCodes().length));
    expect(paramsOf(api, '/customers')).toEqual([
      {
        expiresFrom: '2026-12-15',
        expiresTo: '2026-12-15',
        sort: 'code:asc',
        page: 1,
        pageSize: 20,
      },
    ]);
    expect(paramsOf(api, '/stats/expiry-calendar')).toHaveLength(3);

    // Đổi tháng: bỏ chọn ngày.
    fireEvent.click(screen.getByRole('button', { name: 'Tháng sau' }));
    await waitFor(() =>
      expect(screen.queryByText('Khách hết hạn ngày 15/12/2026')).not.toBeInTheDocument(),
    );
  });

  it('locks the cells of the next month, which have no badge', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=calendar');
    await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());

    expect(cell('2027-01-01')).toHaveClass('ant-picker-cell-disabled');
    expect(cell('2026-12-15')).not.toHaveClass('ant-picker-cell-disabled');
    fireEvent.click(cell('2027-01-01'));
    await flushRequests();

    expect(screen.queryByText('Khách hết hạn ngày 01/01/2027')).not.toBeInTheDocument();
    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(jsonCalls(api, '/customers')).toHaveLength(0);
    expect(paramsOf(api, '/stats/expiry-calendar')).toEqual([{ month: '2026-12' }]);
  });

  it('shows no badge of the previous staff while the calendar of the new one loads', async () => {
    let releaseBinh: () => void = () => {};
    const binhLoaded = new Promise<void>((resolve) => {
      releaseBinh = resolve;
    });
    expiryApi({
      admin: true,
      overrides: {
        'get /stats/expiry-calendar': async (config) => {
          const { staffId } = (config.params ?? {}) as { staffId?: string };
          if (staffId === BINH.id) {
            await binhLoaded;
            return {
              status: 200,
              data: { month: '2026-12', days: [{ date: '2026-12-20', count: 7 }] },
            };
          }
          return { status: 200, data: CALENDARS['2026-12'] };
        },
      },
    });
    renderExpiry('/expiry?tab=calendar', ADMIN_ME);
    await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() => expect(badgeOf('2026-12-15')).toBeNull());
    expect(badgeOf('2026-12-20')).toBeNull();

    releaseBinh();
    await waitFor(() => expect(badgeOf('2026-12-20')).toEqual({ count: '7', color: 'green' }));
    expect(badgeOf('2026-12-15')).toBeNull();
  });

  it('renews a customer of a tab, then reloads the tab (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=warn');
    await screen.findByText('H1');

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));

    await waitFor(() => renewModal());
    expect(api.callsTo(`/customers/${H1.id}`)).toHaveLength(1);
    expect(await within(renewModal()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );
    expect(await within(renewModal()).findByText('Khách: Khách H1 (H1)')).toBeInTheDocument();
    const before = jsonCalls(api, '/stats/expiring').length;
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn`,
      }),
    );

    expect(await screen.findByText('Đã gia hạn.')).toBeInTheDocument();
    await waitFor(() => expect(renewOpen()).toBe(false));
    const orders = api.calls.filter((call) => call.method === 'post' && call.url === '/orders');
    expect(orders).toHaveLength(1);
    expect(orders[0]!.params).toEqual({ confirm: 'true' });
    await waitFor(() => expect(jsonCalls(api, '/stats/expiring').length).toBeGreaterThan(before));
    expect(lastParams(api, '/stats/expiring')).toEqual({ range: 'warn', page: 1, pageSize: 20 });
  });

  it('renews a customer of the day list, then reloads the calendar and the day list (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry?tab=calendar');
    await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());
    fireEvent.click(cell('2026-12-15'));
    await waitFor(() => expect(rowCodes()).toEqual(['H4', 'K2', 'K3']));

    fireEvent.click(within(rowOf('K2')).getByRole('button', { name: 'Gia hạn' }));
    await waitFor(() => renewModal());
    expect(api.callsTo(`/customers/${K2.id}`)).toHaveLength(1);
    expect(await within(renewModal()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
    fireEvent.click(
      within(renewModal()).getByRole('radio', { name: 'Đã nhận tiền, gia hạn ngay' }),
    );
    expect(await within(renewModal()).findByText('Khách: Khách K2 (K2)')).toBeInTheDocument();
    const calendarBefore = jsonCalls(api, '/stats/expiry-calendar').length;
    const dayBefore = jsonCalls(api, '/customers').length;
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xác nhận đã thu ${formatVnd(500_000)} & gia hạn`,
      }),
    );

    expect(await screen.findByText('Đã gia hạn.')).toBeInTheDocument();
    await waitFor(() => expect(renewOpen()).toBe(false));
    await waitFor(() =>
      expect(jsonCalls(api, '/stats/expiry-calendar').length).toBeGreaterThan(calendarBefore),
    );
    await waitFor(() => expect(jsonCalls(api, '/customers').length).toBeGreaterThan(dayBefore));
    expect(lastParams(api, '/customers')).toMatchObject({ expiresFrom: '2026-12-15' });
  });

  it('still opens the QR modal after Tạo đơn chờ thanh toán (TCCN 3)', async () => {
    const api = expiryApi();
    renderExpiry('/expiry');
    await screen.findByText('H1');

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));
    await waitFor(() => renewModal());
    expect(await within(renewModal()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn chờ thanh toán' }));

    expect(await screen.findByText('Mã QR thanh toán')).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(`/orders/${ORDER.id}/payment-info`)).toHaveLength(1));
    await waitFor(() => expect(renewOpen()).toBe(false));
  });

  it('reports a customer that cannot be loaded and opens no modal', async () => {
    expiryApi({
      overrides: { [`get /customers/${H1.id}`]: () => apiError(404, ErrorCode.NOT_FOUND) },
    });
    renderExpiry('/expiry');
    await screen.findByText('H1');

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));

    expect(await screen.findByText(ERROR_MESSAGES.NOT_FOUND)).toBeInTheDocument();
    expect(renewOpen()).toBe(false);
  });

  it('loads the customer again on the next [Gia hạn] after a failed load', async () => {
    let detailCalls = 0;
    const api = expiryApi({
      overrides: {
        [`get /customers/${H1.id}`]: () => {
          detailCalls += 1;
          return detailCalls === 1
            ? apiError(500, ErrorCode.INTERNAL_ERROR)
            : { status: 200, data: detailOf(H1) };
        },
      },
    });
    renderExpiry('/expiry');
    await screen.findByText('H1');

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));
    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(renewOpen()).toBe(false);

    fireEvent.click(within(rowOf('H1')).getByRole('button', { name: 'Gia hạn' }));

    await waitFor(() => renewModal());
    expect(api.callsTo(`/customers/${H1.id}`)).toHaveLength(2);
    expect(await within(renewModal()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
  });

  it('exports the open tab with format=xlsx, without paging (TCCN 4)', async () => {
    const saved = captureDownloads();
    const api = expiryApi();
    renderExpiry('/expiry?tab=30d');
    await screen.findByText('H5');

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('lich-het-han_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/expiring').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({ range: '30d', format: 'xlsx' });
  });

  it('exports the day list of the calendar through GET /customers (TCCN 4)', async () => {
    const saved = captureDownloads();
    const api = expiryApi();
    renderExpiry('/expiry?tab=calendar');
    await waitFor(() => expect(badgeOf('2026-12-15')).not.toBeNull());
    fireEvent.click(cell('2026-12-15'));
    await waitFor(() => expect(rowCodes()).toEqual(['H4', 'K2', 'K3']));

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('khach-hang_2026-12-10.xlsx');
    const exports = api.callsTo('/customers').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      expiresFrom: '2026-12-15',
      expiresTo: '2026-12-15',
      sort: 'code:asc',
      format: 'xlsx',
    });
  });
});
