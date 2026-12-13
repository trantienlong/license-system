import {
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type AccountStatsItem,
  type CustomerDetail,
  type CustomerUsage,
  type Paginated,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  captureDownloads,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
} from '../../test-utils';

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
const K1_ID = '66666666-6666-4666-8666-666666666661';
const K2_ID = '66666666-6666-4666-8666-666666666662';

/** K1 của TCCN 1: 1.000.000 ₫, 1 lần gia hạn, 150 phút, 3 lần đăng nhập, online 21:00 ngày 09/12 VN. */
const K1_ROW: AccountStatsItem = {
  customerId: K1_ID,
  code: 'KH000001',
  fullName: 'Nguyễn Văn Một',
  totalPaid: 1_000_000,
  renewals: 1,
  firstActivatedAt: '2026-10-01T03:00:00.000Z',
  expiresAt: '2027-01-31T16:59:59.000Z',
  usageMinutes: 150,
  loginCount: 3,
  lastSeenAt: '2026-12-09T14:00:00.000Z',
};
/** K2: chưa có gì. */
const K2_ROW: AccountStatsItem = {
  customerId: K2_ID,
  code: 'KH000002',
  fullName: 'Trần Thị Hai',
  totalPaid: 0,
  renewals: 0,
  firstActivatedAt: null,
  expiresAt: null,
  usageMinutes: 0,
  loginCount: 0,
  lastSeenAt: null,
};

/** Trang 1 của 45 khách (để có trang 2). */
const PAGE: Paginated<AccountStatsItem> = {
  items: [K1_ROW, K2_ROW],
  total: 45,
  page: 1,
  pageSize: 20,
};

const K1: CustomerDetail = {
  id: K1_ID,
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: null,
  email: null,
  plan: null,
  expiresAt: '2027-01-31T16:59:59.000Z',
  daysLeft: 52,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 1,
  lastLoginAt: '2026-12-09T03:00:00.000Z',
  createdAt: '2026-09-30T03:00:00.000Z',
  note: null,
  firstActivatedAt: '2026-10-01T03:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const K1_USAGE: CustomerUsage = {
  days: 30,
  from: '2026-11-11',
  to: '2026-12-10',
  points: [{ date: '2026-12-09', minutes: 150, sessions: 3 }],
  minutes: 150,
  sessions: 3,
};

const HEADERS = [
  'Mã',
  'Họ tên',
  'Tổng đã trả',
  'Số lần gia hạn',
  'Kích hoạt đầu',
  'Hết hạn',
  'Tổng giờ dùng',
  'Số lần đăng nhập',
  'Lần cuối online',
];

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

function accountsApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /stats/accounts':
        return { status: 200, data: PAGE };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      case `get /customers/${K1_ID}`:
        return { status: 200, data: K1 };
      case `get /customers/${K1_ID}/usage`:
        return { status: 200, data: K1_USAGE };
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

/** Lượt tải JSON (không tính tải file Excel). */
function accountCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/accounts').filter((call) => call.responseType !== 'blob');
}

/** Tham số của lượt tải JSON cuối, bỏ giá trị `undefined` (axios không gửi). */
function lastParams(api: FakeApi): Record<string, unknown> {
  const calls = accountCalls(api);
  const params = (calls[calls.length - 1]?.params ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

async function renderLoaded(api: FakeApi = accountsApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/stats/accounts', { me });
  await screen.findByText('KH000001');
  return api;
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

/** Sang trang 2 của bảng rồi chờ request của trang 2. */
async function goToPage2(api: FakeApi) {
  fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
  await waitFor(() => expect(lastParams(api)).toMatchObject({ page: 2 }));
}

/** Bấm tiêu đề cột `title` rồi chờ request trang 1 có `sort` (và `extra`, ví dụ `staffId`). */
async function clickHeader(
  api: FakeApi,
  title: string,
  sort: string,
  extra: Record<string, unknown> = {},
) {
  fireEvent.click(screen.getByRole('columnheader', { name: title }));
  await waitFor(() => expect(lastParams(api)).toEqual({ ...BASE, sort, page: 1, ...extra }));
}

/** Chữ của từng ô trong dòng chứa `text`. */
function cellsOf(text: string): string[] {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return [...row.querySelectorAll('td')].map((td) => td.textContent ?? '');
}

const BASE = { pageSize: 20 };

describe('AccountsPage', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 17:30 ngày 09/12 UTC là 00:30 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-09T17:30:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the nine columns with money, hours, VN dates and dashes, sorted by code (TCCN 3)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Tài khoản' })).toBeInTheDocument();
    expect(lastParams(api)).toEqual({ ...BASE, sort: 'code:asc', page: 1 });
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
    // Không có khoảng thời gian: số cộng dồn từ trước tới nay.
    expect(screen.queryByLabelText('Khoảng thời gian')).not.toBeInTheDocument();
    const table = screen.getByText('KH000001').closest('table')!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(HEADERS);
    expect(cellsOf('KH000001')).toEqual([
      'KH000001',
      'Nguyễn Văn Một',
      formatVnd(1_000_000),
      '1',
      '01/10/2026',
      '31/01/2027',
      '2,5',
      '3',
      '09/12/2026 21:00',
    ]);
    expect(cellsOf('KH000002')).toEqual([
      'KH000002',
      'Trần Thị Hai',
      formatVnd(0),
      '0',
      '—',
      '—',
      '0',
      '0',
      '—',
    ]);
    expect(screen.getByText('45 khách')).toBeInTheDocument();
  });

  it.each([
    ['ADMIN', ADMIN_ME],
    ['STAFF', STAFF_ME],
  ] as const)(
    'sends the sort of a clicked header, asc then desc then by code, back to page 1 for %s (TCCN 3)',
    async (_role, me) => {
      const api = await renderLoaded(accountsApi(), me);

      await goToPage2(api);
      expect(lastParams(api)).toEqual({ ...BASE, sort: 'code:asc', page: 2 });

      await clickHeader(api, 'Tổng đã trả', 'totalPaid:asc');
      await goToPage2(api);
      await clickHeader(api, 'Tổng đã trả', 'totalPaid:desc');
      // Lần bấm thứ ba bỏ sắp xếp: về theo mã tăng dần.
      await clickHeader(api, 'Tổng đã trả', 'code:asc');

      await clickHeader(api, 'Lần cuối online', 'lastSeenAt:asc');
      await clickHeader(api, 'Lần cuối online', 'lastSeenAt:desc');
      await clickHeader(api, 'Họ tên', 'fullName:asc');
    },
  );

  it.each([
    ['Mã', 'code:desc'],
    ['Họ tên', 'fullName:asc'],
    ['Tổng đã trả', 'totalPaid:asc'],
    ['Số lần gia hạn', 'renewals:asc'],
    ['Kích hoạt đầu', 'firstActivatedAt:asc'],
    ['Hết hạn', 'expiresAt:asc'],
    ['Tổng giờ dùng', 'usageMinutes:asc'],
    ['Số lần đăng nhập', 'loginCount:asc'],
    ['Lần cuối online', 'lastSeenAt:asc'],
  ])('sorts by %s on the server with %s', async (title, sort) => {
    // Bảng mở theo mã tăng dần, nên lần bấm đầu vào Mã là giảm dần.
    const api = await renderLoaded();

    await clickHeader(api, title, sort);
  });

  it('pages on the server with a size changer', async () => {
    const api = await renderLoaded();

    await goToPage2(api);
    expect(lastParams(api)).toEqual({ ...BASE, sort: 'code:asc', page: 2 });
    expect(document.querySelector('.ant-pagination-options-size-changer')).toBeInTheDocument();
  });

  it('lets ADMIN filter by staff, back to page 1 (TCCN 3)', async () => {
    const api = await renderLoaded();

    await goToPage2(api);
    await choose('Nhân viên', BINH.fullName);
    await waitFor(() =>
      expect(lastParams(api)).toEqual({ ...BASE, sort: 'code:asc', page: 1, staffId: BINH.id }),
    );
    await goToPage2(api);
    await clickHeader(api, 'Số lần gia hạn', 'renewals:asc', { staffId: BINH.id });
  });

  it('has no staff filter for STAFF, never asks for the staff list nor sends staffId (TCCN 3)', async () => {
    const api = await renderLoaded(accountsApi(), STAFF_ME);

    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);
    await clickHeader(api, 'Tổng giờ dùng', 'usageMinutes:asc');
    expect(
      accountCalls(api).some(
        (call) => (call.params as Record<string, unknown>).staffId !== undefined,
      ),
    ).toBe(false);
  });

  it('shows a Skeleton while loading, then the table', async () => {
    let release: (() => void) | undefined;
    accountsApi({
      'get /stats/accounts': () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, data: PAGE });
        }),
    });
    renderApp('/stats/accounts', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Tài khoản' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-table')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('KH000001')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows an Alert when the API fails, without a table', async () => {
    accountsApi({
      'get /stats/accounts': () => apiError(500, ErrorCode.INTERNAL_ERROR),
    });
    renderApp('/stats/accounts', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(document.querySelector('.ant-alert-error')).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('says there is no customer when the page is empty', async () => {
    accountsApi({
      'get /stats/accounts': () => ({
        status: 200,
        data: { items: [], total: 0, page: 1, pageSize: 20 },
      }),
    });
    renderApp('/stats/accounts', { me: STAFF_ME });

    expect(await screen.findByText('Chưa có khách nào.')).toBeInTheDocument();
  });

  it('opens the customer detail on the usage tab when a row is clicked (TCCN 3)', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByText('Nguyễn Văn Một'));

    expect(await screen.findByRole('heading', { name: K1.fullName })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Sử dụng' })).toHaveAttribute('aria-selected', 'true'),
    );
    await waitFor(() => expect(api.callsTo(`/customers/${K1_ID}/usage`)).toHaveLength(1));
  });

  it('exports the sort and the staff with format=xlsx, without page nor pageSize (TCCN 4)', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      accountsApi({
        'get /stats/accounts': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="tai-khoan_2026-12-10.xlsx"',
                },
              }
            : { status: 200, data: PAGE },
      }),
    );
    await choose('Nhân viên', BINH.fullName);
    await waitFor(() => expect(lastParams(api)).toMatchObject({ staffId: BINH.id }));
    await clickHeader(api, 'Tổng đã trả', 'totalPaid:asc', { staffId: BINH.id });
    await clickHeader(api, 'Tổng đã trả', 'totalPaid:desc', { staffId: BINH.id });
    await goToPage2(api);

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('tai-khoan_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/accounts').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      staffId: BINH.id,
      sort: 'totalPaid:desc',
      format: 'xlsx',
    });
    expect(Object.keys(exports[0]!.params as object)).not.toContain('page');
    expect(Object.keys(exports[0]!.params as object)).not.toContain('pageSize');
  });

  it('exports for STAFF without staffId', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      accountsApi({
        'get /stats/accounts': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? { status: 200, data: new Blob(['PK']) }
            : { status: 200, data: PAGE },
      }),
      STAFF_ME,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    const exports = api.callsTo('/stats/accounts').filter((call) => call.responseType === 'blob');
    const params = Object.fromEntries(
      Object.entries(exports[0]!.params as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    expect(params).toEqual({ sort: 'code:asc', format: 'xlsx' });
  });
});
