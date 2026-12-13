import {
  ErrorCode,
  type CustomerDetail,
  type CustomerUsage,
  type PlanItem,
  type UsageStats,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ME,
  STAFF_ME,
  captureDownloads,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
} from '../../test-utils';

const PLAN_MONTH: PlanItem = {
  id: '55555555-5555-4555-8555-555555555555',
  name: '1 tháng',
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
const K1_ID = '66666666-6666-4666-8666-666666666661';
const K2_ID = '66666666-6666-4666-8666-666666666662';

/** Số của nhân viên A ở TCCN 1: 210 phút, 4 phiên. */
const STATS: UsageStats = {
  from: '2026-12-08',
  to: '2026-12-09',
  total: { minutes: 210, sessions: 4, avgSessionMinutes: 52.5 },
  days: [
    { period: '2026-12-08', activeCustomers: 1, minutes: 120, sessions: 2 },
    { period: '2026-12-09', activeCustomers: 2, minutes: 90, sessions: 2 },
  ],
  months: [{ period: '2026-12', minutes: 210, sessions: 4 }],
  topCustomers: [
    { customerId: K1_ID, code: 'KH000001', fullName: 'Nguyễn Văn Một', minutes: 180 },
    { customerId: K2_ID, code: 'KH000002', fullName: 'Trần Thị Hai', minutes: 30 },
  ],
  appVersions: [
    { value: '1.2.0', sessions: 3 },
    { value: '1.1.0', sessions: 1 },
    { value: null, sessions: 1 },
  ],
  osList: [
    { value: 'macOS 14', sessions: 3 },
    { value: 'macOS 15', sessions: 2 },
  ],
};

/** Khoảng không có phiên: không có trung bình, hai biểu đồ tròn trống. */
const NO_SESSIONS: UsageStats = {
  ...STATS,
  total: { minutes: 0, sessions: 0, avgSessionMinutes: null },
  days: STATS.days.map((row) => ({ ...row, activeCustomers: 0, minutes: 0, sessions: 0 })),
  months: [{ period: '2026-12', minutes: 0, sessions: 0 }],
  topCustomers: [],
  appVersions: [],
  osList: [],
};

const K1: CustomerDetail = {
  id: K1_ID,
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: null,
  email: null,
  plan: { id: PLAN_MONTH.id, name: PLAN_MONTH.name },
  expiresAt: '2027-01-03T16:59:59.000Z',
  daysLeft: 24,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 1,
  lastLoginAt: '2026-12-09T03:00:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
  note: null,
  firstActivatedAt: '2026-12-03T02:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const K1_USAGE: CustomerUsage = {
  days: 30,
  from: '2026-11-11',
  to: '2026-12-10',
  points: [{ date: '2026-12-10', minutes: 600, sessions: 12 }],
  minutes: 600,
  sessions: 12,
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

function usageApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /stats/usage':
        return { status: 200, data: STATS };
      case 'get /plans':
        return { status: 200, data: [PLAN_MONTH] };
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
function usageCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/usage').filter((call) => call.responseType !== 'blob');
}

/** Tham số của lượt tải JSON cuối, bỏ giá trị `undefined` (axios không gửi). */
function lastParams(api: FakeApi): Record<string, unknown> {
  const calls = usageCalls(api);
  const params = (calls[calls.length - 1]?.params ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

async function renderLoaded(api: FakeApi = usageApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/stats/usage', { me });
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

/** Chữ của từng ô trong dòng chứa `text`. */
function cellsOf(text: string): (string | undefined)[] {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return [...row.querySelectorAll('td')].map((td) => td.textContent ?? undefined);
}

/** Tiêu đề và giá trị của các thẻ tổng. */
function cards(): [string, string][] {
  return [...document.querySelectorAll<HTMLElement>('.ant-statistic')].map((card) => [
    card.querySelector('.ant-statistic-title')?.textContent ?? '',
    card.querySelector('.ant-statistic-content')?.textContent ?? '',
  ]);
}

/** Tiêu đề của các Card có tiêu đề, theo thứ tự trên trang. */
function cardTitles(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.ant-card-head-title')].map(
    (title) => title.textContent ?? '',
  );
}

describe('UsagePage', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 17:30 ngày 09/12 UTC là 00:30 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-09T17:30:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens on this VN month with the two cards, the charts, the top table and the pies (TCCN 6)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Sử dụng' })).toBeInTheDocument();
    expect(lastParams(api)).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(cards()).toEqual([
      ['Tổng giờ', '3,5'],
      ['Trung bình mỗi phiên', '52,5 phút'],
    ]);
    expect(cardTitles()).toEqual([
      'Khách hoạt động mỗi ngày',
      'Tổng giờ',
      'Top khách dùng nhiều nhất',
      'Phiên bản app',
      'Hệ điều hành',
    ]);
    // Biểu đồ đường DAU, cột tổng giờ, hai biểu đồ tròn (jsdom không vẽ, chỉ có khung).
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(4);
    const table = screen.getByText('KH000001').closest('table')!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Mã', 'Họ tên', 'Tổng giờ']);
    expect(cellsOf('KH000001')).toEqual(['KH000001', 'Nguyễn Văn Một', '3']);
    expect(cellsOf('KH000002')).toEqual(['KH000002', 'Trần Thị Hai', '0,5']);
  });

  it('switches the hours chart between days and months without a new request', async () => {
    const api = await renderLoaded();
    const before = usageCalls(api).length;

    const hoursBy = screen.getByLabelText('Tổng giờ theo');
    expect(
      [...hoursBy.querySelectorAll('.ant-segmented-item-label')].map((item) => item.textContent),
    ).toEqual(['Ngày', 'Tháng']);
    fireEvent.click(within(hoursBy).getByText('Tháng'));
    await waitFor(() =>
      expect(within(hoursBy).getByText('Tháng').closest('.ant-segmented-item')).toHaveClass(
        'ant-segmented-item-selected',
      ),
    );
    expect(usageCalls(api)).toHaveLength(before);
  });

  it('offers the filter bar with the staff filter to ADMIN', async () => {
    await renderLoaded();

    expect(screen.getByLabelText('Khoảng thời gian')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Từ ngày')).toHaveValue('01/12/2026');
    expect(screen.getByPlaceholderText('Đến ngày')).toHaveValue('10/12/2026');
    expect(screen.getByLabelText('Gói')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhân viên')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nhóm theo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
  });

  it('sends from, to, planId and staffId again on each filter change (TCCN 6)', async () => {
    const api = await renderLoaded();

    await choose('Gói', '1 tháng');
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        planId: PLAN_MONTH.id,
      }),
    );

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        planId: PLAN_MONTH.id,
        staffId: BINH.id,
      }),
    );

    fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('Tháng trước'));
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-11-01',
        to: '2026-11-30',
        planId: PLAN_MONTH.id,
        staffId: BINH.id,
      }),
    );

    fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('7 ngày'));
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-04',
        to: '2026-12-10',
        planId: PLAN_MONTH.id,
        staffId: BINH.id,
      }),
    );
  });

  it('has no staff filter for STAFF, never asks for the staff list nor sends staffId', async () => {
    const api = await renderLoaded(usageApi(), STAFF_ME);

    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Gói')).toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);

    await choose('Gói', '1 tháng');
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        planId: PLAN_MONTH.id,
      }),
    );
  });

  it('shows a Skeleton while loading, then the numbers', async () => {
    let release: (() => void) | undefined;
    usageApi({
      'get /stats/usage': () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, data: STATS });
        }),
    });
    renderApp('/stats/usage', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Sử dụng' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-statistic')).toBeNull();
    expect(document.querySelector('.ant-table')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('KH000001')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows a dash for the average and empty pies when there is no session', async () => {
    usageApi({ 'get /stats/usage': () => ({ status: 200, data: NO_SESSIONS }) });
    renderApp('/stats/usage', { me: ADMIN_ME });

    await waitFor(() =>
      expect(cards()).toEqual([
        ['Tổng giờ', '0'],
        ['Trung bình mỗi phiên', '—'],
      ]),
    );
    expect(screen.getAllByText('Không có phiên nào trong khoảng này.')).toHaveLength(2);
    // DAU và tổng giờ vẫn có khung biểu đồ; hai biểu đồ tròn thay bằng Empty.
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(2);
  });

  it('opens the customer detail on the usage tab when a top row is clicked (TCCN 6)', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByText('Nguyễn Văn Một'));

    expect(await screen.findByRole('heading', { name: K1.fullName })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Sử dụng' })).toHaveAttribute('aria-selected', 'true'),
    );
    await waitFor(() => expect(api.callsTo(`/customers/${K1_ID}/usage`)).toHaveLength(1));
    expect(api.callsTo(`/customers/${K1_ID}/usage`)[0]!.params).toEqual({ days: 30 });
  });

  it('shows the message of the invalid field when the API refuses the range', async () => {
    usageApi({
      'get /stats/usage': () => ({
        status: 400,
        data: {
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Dữ liệu không hợp lệ.',
            details: {
              fields: [{ field: 'to', message: 'Khoảng thời gian quá dài (tối đa 5.000 kỳ).' }],
            },
          },
        },
      }),
    });
    renderApp('/stats/usage', { me: ADMIN_ME });

    expect(
      await screen.findByText('Khoảng thời gian quá dài (tối đa 5.000 kỳ).'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('exports the current filters with format=xlsx and saves the file under the server name (TCCN 7)', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      usageApi({
        'get /stats/usage': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="su-dung_2026-12-10.xlsx"',
                },
              }
            : { status: 200, data: STATS },
      }),
    );
    await choose('Gói', '1 tháng');
    await choose('Nhân viên', BINH.fullName);
    await waitFor(() => expect(lastParams(api)).toMatchObject({ staffId: BINH.id }));

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('su-dung_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/usage').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      planId: PLAN_MONTH.id,
      staffId: BINH.id,
      format: 'xlsx',
    });
  });
});
