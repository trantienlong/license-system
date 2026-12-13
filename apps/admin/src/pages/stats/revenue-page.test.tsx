import { ErrorCode, type PlanItem, type RevenueStats } from '@license-system/shared';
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
const PLAN_YEAR_ID = '66666666-6666-4666-8666-666666666666';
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

const STATS: RevenueStats = {
  from: '2026-12-01',
  to: '2026-12-03',
  groupBy: 'day',
  total: {
    orders: 1234,
    newCustomers: 3,
    renewals: 1231,
    listTotal: 3_150_000,
    discount: 50_000,
    revenue: 3_100_000,
  },
  rows: [
    {
      period: '2026-12-01',
      orders: 2,
      newCustomers: 1,
      renewals: 1,
      listTotal: 2_550_000,
      discount: 50_000,
      revenue: 2_500_000,
      byPlan: [
        { planId: PLAN_YEAR_ID, revenue: 2_000_000 },
        { planId: PLAN_MONTH.id, revenue: 500_000 },
      ],
    },
    {
      period: '2026-12-02',
      orders: 0,
      newCustomers: 0,
      renewals: 0,
      listTotal: 0,
      discount: 0,
      revenue: 0,
      byPlan: [],
    },
    {
      period: '2026-12-03',
      orders: 1232,
      newCustomers: 2,
      renewals: 1230,
      listTotal: 600_000,
      discount: 0,
      revenue: 600_000,
      byPlan: [{ planId: null, revenue: 600_000 }],
    },
  ],
  plans: [
    { planId: PLAN_YEAR_ID, planName: '1 năm' },
    { planId: PLAN_MONTH.id, planName: '1 tháng' },
    { planId: null, planName: null },
  ],
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

function statsApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /stats/revenue':
        return { status: 200, data: STATS };
      case 'get /plans':
        return { status: 200, data: [PLAN_MONTH] };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Lượt tải JSON (không tính tải file Excel). */
function revenueCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/revenue').filter((call) => call.responseType !== 'blob');
}

/** Tham số của lượt tải JSON cuối, bỏ giá trị `undefined` (axios không gửi). */
function lastParams(api: FakeApi): Record<string, unknown> {
  const calls = revenueCalls(api);
  const params = (calls[calls.length - 1]?.params ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

async function renderLoaded(api: FakeApi = statsApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/stats/revenue', { me });
  await screen.findByText('01/12/2026');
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

/** Chữ của từng ô trong dòng; khoảng trắng không ngắt của `formatVnd` đổi về dấu cách. */
function cellsOf(text: string): (string | undefined)[] {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return [...row.querySelectorAll('td')].map((td) => td.textContent?.replace(/\u00a0/g, ' '));
}

/** Tiêu đề và giá trị của sáu thẻ tổng. */
function cards(): [string, string][] {
  return [...document.querySelectorAll<HTMLElement>('.ant-statistic')].map((card) => [
    card.querySelector('.ant-statistic-title')?.textContent ?? '',
    (card.querySelector('.ant-statistic-content')?.textContent ?? '').replace(/\u00a0/g, ' '),
  ]);
}

describe('RevenuePage', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 17:30 ngày 09/12 UTC là 00:30 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-09T17:30:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens on this VN month by day, with six cards, the chart and one row per period (TCCN 6)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Doanh thu' })).toBeInTheDocument();
    expect(lastParams(api)).toEqual({ from: '2026-12-01', to: '2026-12-10', groupBy: 'day' });
    expect(cards()).toEqual([
      ['Số đơn', '1.234'],
      ['Khách mới', '3'],
      ['Lượt gia hạn', '1.231'],
      ['Tổng gốc', '3.150.000 ₫'],
      ['Giảm giá', '50.000 ₫'],
      ['Thực thu', '3.100.000 ₫'],
    ]);
    expect(screen.getByText('Thực thu theo gói')).toBeInTheDocument();
    expect(document.querySelector('.recharts-responsive-container')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Kỳ',
      'Số đơn',
      'Khách mới',
      'Lượt gia hạn',
      'Tổng gốc',
      'Giảm giá',
      'Thực thu',
    ]);
    expect(cellsOf('01/12/2026')).toEqual([
      '01/12/2026',
      '2',
      '1',
      '1',
      '2.550.000 ₫',
      '50.000 ₫',
      '2.500.000 ₫',
    ]);
    expect(cellsOf('02/12/2026')).toEqual(['02/12/2026', '0', '0', '0', '0 ₫', '0 ₫', '0 ₫']);
    expect(cellsOf('03/12/2026')[1]).toBe('1.232');
  });

  it('offers the filter bar with the staff filter to ADMIN', async () => {
    await renderLoaded();

    expect(screen.getByLabelText('Khoảng thời gian')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Từ ngày')).toHaveValue('01/12/2026');
    expect(screen.getByPlaceholderText('Đến ngày')).toHaveValue('10/12/2026');
    const groupBy = screen.getByLabelText('Nhóm theo');
    expect(
      [...groupBy.querySelectorAll('.ant-segmented-item-label')].map((item) => item.textContent),
    ).toEqual(['Ngày', 'Tháng', 'Năm']);
    expect(screen.getByLabelText('Gói')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhân viên')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
  });

  it('sends from, to, groupBy, planId and staffId again on each filter change (TCCN 6)', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(screen.getByLabelText('Nhóm theo')).getByText('Tháng'));
    await waitFor(() =>
      expect(lastParams(api)).toEqual({ from: '2026-12-01', to: '2026-12-10', groupBy: 'month' }),
    );

    await choose('Gói', '1 tháng');
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        groupBy: 'month',
        planId: PLAN_MONTH.id,
      }),
    );

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        groupBy: 'month',
        planId: PLAN_MONTH.id,
        staffId: BINH.id,
      }),
    );

    fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('Tháng trước'));
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-11-01',
        to: '2026-11-30',
        groupBy: 'month',
        planId: PLAN_MONTH.id,
        staffId: BINH.id,
      }),
    );

    fireEvent.click(within(screen.getByLabelText('Nhóm theo')).getByText('Năm'));
    await waitFor(() => expect(lastParams(api)).toMatchObject({ groupBy: 'year' }));
  });

  it('has no staff filter for STAFF, never asks for the staff list nor sends staffId', async () => {
    const api = await renderLoaded(statsApi(), STAFF_ME);

    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Gói')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhóm theo')).toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);

    fireEvent.click(within(screen.getByLabelText('Nhóm theo')).getByText('Tháng'));
    await choose('Gói', '1 tháng');
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-12-01',
        to: '2026-12-10',
        groupBy: 'month',
        planId: PLAN_MONTH.id,
      }),
    );
  });

  it('shows a Skeleton while loading, then the numbers', async () => {
    let release: (() => void) | undefined;
    statsApi({
      'get /stats/revenue': () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, data: STATS });
        }),
    });
    renderApp('/stats/revenue', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Doanh thu' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-statistic')).toBeNull();
    expect(document.querySelector('.ant-table')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('01/12/2026')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows the message of the invalid field when the API refuses the range', async () => {
    statsApi({
      'get /stats/revenue': () => ({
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
    renderApp('/stats/revenue', { me: ADMIN_ME });

    expect(
      await screen.findByText('Khoảng thời gian quá dài (tối đa 5.000 kỳ).'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('exports the current filters with format=xlsx and saves the file under the server name (TCCN 7)', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      statsApi({
        'get /stats/revenue': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="doanh-thu_2026-12-10.xlsx"',
                },
              }
            : { status: 200, data: STATS },
      }),
    );
    fireEvent.click(within(screen.getByLabelText('Nhóm theo')).getByText('Tháng'));
    await choose('Gói', '1 tháng');
    await waitFor(() => expect(lastParams(api)).toMatchObject({ planId: PLAN_MONTH.id }));

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('doanh-thu_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/revenue').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      groupBy: 'month',
      planId: PLAN_MONTH.id,
      format: 'xlsx',
    });
  });
});
