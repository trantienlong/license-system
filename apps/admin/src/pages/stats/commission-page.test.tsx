import { type CommissionStats, ErrorCode } from '@license-system/shared';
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

const BINH = {
  id: '33333333-3333-4333-8333-333333333333',
  username: 'binh',
  fullName: 'Lê Văn Bình',
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 12.5,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 0,
  monthOrderCount: 0,
  monthRevenue: 0,
};
const CUONG_ID = '44444444-4444-4444-8444-444444444444';

const STATS: CommissionStats = {
  from: '2026-12-01',
  to: '2026-12-10',
  rows: [
    {
      staffId: BINH.id,
      fullName: 'Lê Văn Bình',
      deleted: false,
      orders: 1,
      revenue: 1_000_001,
      rates: [12.5],
      commission: 125_000,
    },
    {
      staffId: ADMIN_ME.id,
      fullName: 'Nguyễn Quản Trị',
      deleted: false,
      orders: 1,
      revenue: 400_000,
      rates: [0],
      commission: 0,
    },
    {
      staffId: CUONG_ID,
      fullName: 'Phạm Văn Cường',
      deleted: true,
      orders: 1234,
      revenue: 300_000,
      rates: [10],
      commission: 30_000,
    },
    {
      staffId: STAFF_ME.id,
      fullName: 'Trần Văn An',
      deleted: false,
      orders: 4,
      revenue: 1_133_340,
      rates: [10, 15],
      commission: 123_334,
    },
  ],
  total: { orders: 1240, revenue: 2_833_341, commission: 278_334 },
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

function commissionApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /stats/commission':
        return { status: 200, data: STATS };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Lượt tải JSON (không tính tải file Excel). */
function commissionCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/commission').filter((call) => call.responseType !== 'blob');
}

/** Tham số của lượt tải JSON cuối, bỏ giá trị `undefined` (axios không gửi). */
function lastParams(api: FakeApi): Record<string, unknown> {
  const calls = commissionCalls(api);
  const params = (calls[calls.length - 1]?.params ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

async function renderLoaded(api: FakeApi = commissionApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/stats/commission', { me });
  await screen.findByText('Lê Văn Bình');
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

describe('CommissionPage', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 17:30 ngày 09/12 UTC là 00:30 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-09T17:30:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens on this VN month with one row per person and a total row (TCCN 5)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Hoa hồng' })).toBeInTheDocument();
    expect(lastParams(api)).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Nhân viên',
      'Số đơn',
      'Thực thu',
      'Tỉ lệ',
      'Hoa hồng',
    ]);
    expect(cellsOf('Lê Văn Bình')).toEqual([
      'Lê Văn Bình',
      '1',
      '1.000.001 ₫',
      '12,5%',
      '125.000 ₫',
    ]);
    expect(cellsOf('Nguyễn Quản Trị')).toEqual(['Nguyễn Quản Trị', '1', '400.000 ₫', '0%', '0 ₫']);
    // Nhân viên đã xóa vẫn có dòng, tên kèm "(đã xóa)".
    expect(cellsOf('Phạm Văn Cường (đã xóa)')).toEqual([
      'Phạm Văn Cường (đã xóa)',
      '1.234',
      '300.000 ₫',
      '10%',
      '30.000 ₫',
    ]);
    // Nhiều mức tỉ lệ trong kỳ: tăng dần, nối bằng " · ".
    expect(cellsOf('Trần Văn An')).toEqual([
      'Trần Văn An',
      '4',
      '1.133.340 ₫',
      '10% · 15%',
      '123.334 ₫',
    ]);
    // Dòng tổng ở cuối, theo đúng thứ tự của API.
    expect(cellsOf('Tổng')).toEqual(['Tổng', '1.240', '2.833.341 ₫', '', '278.334 ₫']);
    const names = [...document.querySelectorAll('tbody tr.ant-table-row')].map(
      (row) => row.querySelector('td')?.textContent,
    );
    expect(names).toEqual([
      'Lê Văn Bình',
      'Nguyễn Quản Trị',
      'Phạm Văn Cường (đã xóa)',
      'Trần Văn An',
    ]);
  });

  it('offers the date range, the staff filter and Xuất Excel to ADMIN (TCCN 5)', async () => {
    await renderLoaded();

    expect(screen.getByLabelText('Khoảng thời gian')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Từ ngày')).toHaveValue('01/12/2026');
    expect(screen.getByPlaceholderText('Đến ngày')).toHaveValue('10/12/2026');
    expect(screen.getByLabelText('Nhân viên')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
  });

  it('sends from, to and staffId again on each filter change', async () => {
    const api = await renderLoaded();

    await choose('Nhân viên', BINH.fullName);
    await waitFor(() =>
      expect(lastParams(api)).toEqual({ from: '2026-12-01', to: '2026-12-10', staffId: BINH.id }),
    );

    fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('Tháng trước'));
    await waitFor(() =>
      expect(lastParams(api)).toEqual({ from: '2026-11-01', to: '2026-11-30', staffId: BINH.id }),
    );

    await choose('Nhân viên', ADMIN_ME.fullName);
    await waitFor(() =>
      expect(lastParams(api)).toEqual({
        from: '2026-11-01',
        to: '2026-11-30',
        staffId: ADMIN_ME.id,
      }),
    );
  });

  it('has no staff filter for STAFF, never asks for the staff list nor sends staffId (TCCN 5)', async () => {
    const own: CommissionStats = {
      ...STATS,
      rows: [STATS.rows[3]!],
      total: { orders: 4, revenue: 1_133_340, commission: 123_334 },
    };
    const api = commissionApi({ 'get /stats/commission': () => ({ status: 200, data: own }) });
    renderApp('/stats/commission', { me: STAFF_ME });
    await screen.findByText('Trần Văn An');

    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Khoảng thời gian')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
    expect(api.callsTo('/staff')).toHaveLength(0);
    expect(cellsOf('Tổng')).toEqual(['Tổng', '4', '1.133.340 ₫', '', '123.334 ₫']);

    fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('Tháng trước'));
    await waitFor(() => expect(lastParams(api)).toEqual({ from: '2026-11-01', to: '2026-11-30' }));
  });

  it('shows a Skeleton while loading, then the table', async () => {
    let release: (() => void) | undefined;
    commissionApi({
      'get /stats/commission': () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, data: STATS });
        }),
    });
    renderApp('/stats/commission', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Hoa hồng' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-table')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('Lê Văn Bình')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('says there is no order in the range, without a total row', async () => {
    commissionApi({
      'get /stats/commission': () => ({
        status: 200,
        data: { ...STATS, rows: [], total: { orders: 0, revenue: 0, commission: 0 } },
      }),
    });
    renderApp('/stats/commission', { me: ADMIN_ME });

    expect(await screen.findByText('Không có đơn nào trong khoảng này.')).toBeInTheDocument();
    expect(screen.queryByText('Tổng')).not.toBeInTheDocument();
  });

  it('shows the message of the invalid field when the API refuses the range', async () => {
    commissionApi({
      'get /stats/commission': () => ({
        status: 400,
        data: {
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Dữ liệu không hợp lệ.',
            details: {
              fields: [{ field: 'to', message: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' }],
            },
          },
        },
      }),
    });
    renderApp('/stats/commission', { me: ADMIN_ME });

    expect(
      await screen.findByText('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('exports the current filters with format=xlsx and saves the file under the server name (TCCN 6)', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      commissionApi({
        'get /stats/commission': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="hoa-hong_2026-12-10.xlsx"',
                },
              }
            : { status: 200, data: STATS },
      }),
    );
    await choose('Nhân viên', BINH.fullName);
    await waitFor(() => expect(lastParams(api)).toMatchObject({ staffId: BINH.id }));

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('hoa-hong_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/commission').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      staffId: BINH.id,
      format: 'xlsx',
    });
  });

  it('exports without staffId for STAFF', async () => {
    const saved = captureDownloads();
    const api = commissionApi({
      'get /stats/commission': (config) =>
        (config.params as { format?: string }).format === 'xlsx'
          ? {
              status: 200,
              data: new Blob(['PK']),
              headers: {
                'content-disposition': 'attachment; filename="hoa-hong_2026-12-10.xlsx"',
              },
            }
          : { status: 200, data: STATS },
    });
    await renderLoaded(api, STAFF_ME);

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    const exports = api.callsTo('/stats/commission').filter((call) => call.responseType === 'blob');
    expect(
      Object.fromEntries(
        Object.entries(exports[0]!.params as Record<string, unknown>).filter(
          ([, value]) => value !== undefined,
        ),
      ),
    ).toEqual({ from: '2026-12-01', to: '2026-12-10', format: 'xlsx' });
  });
});
