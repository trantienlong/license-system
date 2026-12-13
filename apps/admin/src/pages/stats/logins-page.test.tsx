import { ErrorCode, type LoginEventItem, type LoginStats } from '@license-system/shared';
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
  commissionRate: 0,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 0,
  monthOrderCount: 0,
  monthRevenue: 0,
};
const K1_ID = '66666666-6666-4666-8666-666666666661';

/** Thất bại của K1 lúc 00:30 ngày 10/12 giờ VN. */
const K1_FAILED: LoginEventItem = {
  id: '12',
  createdAt: '2026-12-09T17:30:00.000Z',
  customerId: K1_ID,
  customerCode: 'KH000001',
  customerName: 'Nguyễn Văn Một',
  usernameAttempted: 'khach.mot',
  result: 'FAILED',
  reason: 'INVALID_CREDENTIALS',
  ip: '203.0.113.22',
  deviceName: 'MacBook của Một',
  os: null,
  appVersion: '1.1.0',
};
/** Thành công của K1 lúc 23:30 ngày 09/12 giờ VN. */
const K1_SUCCESS: LoginEventItem = {
  ...K1_FAILED,
  id: '11',
  createdAt: '2026-12-09T16:30:00.000Z',
  result: 'SUCCESS',
  reason: null,
  os: 'macOS 15',
  appVersion: '1.2.0',
};
/** Sai username "ghost" (chỉ ADMIN nhận). */
const GHOST: LoginEventItem = {
  id: '13',
  createdAt: '2026-12-10T01:00:00.000Z',
  customerId: null,
  customerCode: null,
  customerName: null,
  usernameAttempted: 'ghost',
  result: 'FAILED',
  reason: 'RATE_LIMITED',
  ip: '198.51.100.7',
  deviceName: 'Máy lạ',
  os: 'Windows 11',
  appVersion: '1.2.0',
};

/** Trang 1 của 45 lượt (để có trang 2). */
const STATS: LoginStats = {
  from: '2026-12-01',
  to: '2026-12-10',
  days: [
    { period: '2026-12-09', success: 1, failed: 0 },
    { period: '2026-12-10', success: 0, failed: 2 },
  ],
  items: [GHOST, K1_FAILED, K1_SUCCESS],
  total: 45,
  page: 1,
  pageSize: 20,
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

function loginsApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /stats/logins':
        return { status: 200, data: STATS };
      case 'get /customers':
        return {
          status: 200,
          data: {
            items: [{ id: K1_ID, code: 'KH000001', fullName: 'Nguyễn Văn Một' }],
            total: 1,
            page: 1,
            pageSize: 20,
            counts: {},
          },
        };
      case 'get /staff':
        return { status: 200, data: { items: [BINH], total: 1, page: 1, pageSize: 100 } };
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
function loginCalls(api: FakeApi): InternalAxiosRequestConfig[] {
  return api.callsTo('/stats/logins').filter((call) => call.responseType !== 'blob');
}

/** Tham số của lượt tải JSON cuối, bỏ giá trị `undefined` (axios không gửi). */
function lastParams(api: FakeApi): Record<string, unknown> {
  const calls = loginCalls(api);
  const params = (calls[calls.length - 1]?.params ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

async function renderLoaded(api: FakeApi = loginsApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/stats/logins', { me });
  await screen.findByText('ghost');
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

/** Chữ của từng ô trong dòng chứa `text`. */
function cellsOf(text: string): string[] {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return [...row.querySelectorAll('td')].map((td) => td.textContent ?? '');
}

const BASE = { from: '2026-12-01', to: '2026-12-10', pageSize: 20 };

describe('LoginsPage', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 03:00 ngày 10/12 UTC là 10:00 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-10T03:00:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens on this VN month with the filters, the stacked chart and the table (TCCN 5)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(lastParams(api)).toEqual({ ...BASE, page: 1 });
    expect(screen.getByLabelText('Khoảng thời gian')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Từ ngày')).toHaveValue('01/12/2026');
    expect(screen.getByPlaceholderText('Đến ngày')).toHaveValue('10/12/2026');
    for (const label of ['Khách', 'Kết quả', 'Lý do', 'Nhân viên']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
    expect(screen.getByText('Thành công / thất bại theo ngày')).toBeInTheDocument();
    // Biểu đồ cột chồng (jsdom không vẽ, chỉ có khung).
    expect(document.querySelectorAll('.recharts-responsive-container')).toHaveLength(1);
    const table = screen.getByText('ghost').closest('table')!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Thời gian',
      'Khách',
      'Kết quả',
      'Lý do',
      'IP',
      'Thiết bị',
      'Hệ điều hành',
      'Phiên bản',
    ]);
    expect(screen.getByText('45 lượt')).toBeInTheDocument();
  });

  it('shows the unknown customer with the username, labels, and links the customer to its tab', async () => {
    await renderLoaded();

    expect(cellsOf('ghost')).toEqual([
      '10/12/2026 08:00',
      'Không xác địnhghost',
      'Thất bại',
      'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.',
      '198.51.100.7',
      'Máy lạ',
      'Windows 11',
      '1.2.0',
    ]);
    expect(cellsOf('10/12/2026 00:30')).toEqual([
      '10/12/2026 00:30',
      'Nguyễn Văn MộtKH000001',
      'Thất bại',
      'Sai tên đăng nhập hoặc mật khẩu.',
      '203.0.113.22',
      'MacBook của Một',
      '—',
      '1.1.0',
    ]);
    expect(cellsOf('09/12/2026 23:30').slice(2, 4)).toEqual(['Thành công', '—']);
    const successTag = within(screen.getByText('09/12/2026 23:30').closest('tr')!).getByText(
      'Thành công',
    );
    expect(successTag).toHaveClass('ant-tag-green');
    expect(within(screen.getByText('ghost').closest('tr')!).getByText('Thất bại')).toHaveClass(
      'ant-tag-red',
    );
    const links = screen.getAllByRole('link', { name: 'Nguyễn Văn Một' });
    expect(links[0]).toHaveAttribute('href', `/customers/${K1_ID}?tab=logins`);
  });

  it.each([
    ['ADMIN', ADMIN_ME],
    ['STAFF', STAFF_ME],
  ] as const)(
    'sends every filter again and goes back to page 1 on each change for %s (TCCN 5)',
    async (_role, me) => {
      const isAdmin = me === ADMIN_ME;
      const api = await renderLoaded(loginsApi(), me);

      await goToPage2(api);
      expect(lastParams(api)).toEqual({ ...BASE, page: 2 });

      await choose('Kết quả', 'Thất bại');
      await waitFor(() => expect(lastParams(api)).toEqual({ ...BASE, page: 1, result: 'FAILED' }));

      await goToPage2(api);
      await choose('Lý do', 'Sai tên đăng nhập hoặc mật khẩu.');
      await waitFor(() =>
        expect(lastParams(api)).toEqual({
          ...BASE,
          page: 1,
          result: 'FAILED',
          reason: 'INVALID_CREDENTIALS',
        }),
      );

      await goToPage2(api);
      await choose('Khách', 'KH000001 · Nguyễn Văn Một');
      await waitFor(() =>
        expect(lastParams(api)).toEqual({
          ...BASE,
          page: 1,
          result: 'FAILED',
          reason: 'INVALID_CREDENTIALS',
          customerId: K1_ID,
        }),
      );

      // Ô Nhân viên chỉ có với ADMIN.
      const staff = isAdmin ? { staffId: BINH.id } : {};
      if (isAdmin) {
        await goToPage2(api);
        await choose('Nhân viên', BINH.fullName);
        await waitFor(() =>
          expect(lastParams(api)).toEqual({
            ...BASE,
            page: 1,
            result: 'FAILED',
            reason: 'INVALID_CREDENTIALS',
            customerId: K1_ID,
            ...staff,
          }),
        );
      } else {
        expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
      }

      await goToPage2(api);
      fireEvent.click(within(screen.getByLabelText('Khoảng thời gian')).getByText('Tháng trước'));
      await waitFor(() =>
        expect(lastParams(api)).toEqual({
          from: '2026-11-01',
          to: '2026-11-30',
          pageSize: 20,
          page: 1,
          result: 'FAILED',
          reason: 'INVALID_CREDENTIALS',
          customerId: K1_ID,
          ...staff,
        }),
      );

      if (!isAdmin) {
        // STAFF không bao giờ gửi staffId.
        expect(
          loginCalls(api).some(
            (call) => (call.params as Record<string, unknown>).staffId !== undefined,
          ),
        ).toBe(false);
      }
    },
  );

  it('offers every failure reason with its Vietnamese label', async () => {
    await renderLoaded();

    fireEvent.mouseDown(screen.getByLabelText('Lý do'));
    await waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>('.ant-select-item-option')].map((option) =>
          option.getAttribute('title'),
        ),
      ).toEqual([
        'Sai tên đăng nhập hoặc mật khẩu.',
        'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.',
        'Tài khoản đã bị khóa. Liên hệ người bán.',
        'Tài khoản đã dùng hết số máy cho phép. Liên hệ người bán để gỡ bớt máy.',
        'Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục.',
        'Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại.',
      ]),
    );
  });

  it('has no staff filter for STAFF, never asks for the staff list nor sends staffId', async () => {
    const api = await renderLoaded(loginsApi(), STAFF_ME);

    expect(screen.queryByLabelText('Nhân viên')).not.toBeInTheDocument();
    for (const label of ['Khách', 'Kết quả', 'Lý do']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(api.callsTo('/staff')).toHaveLength(0);

    await choose('Kết quả', 'Thành công');
    await waitFor(() => expect(lastParams(api)).toEqual({ ...BASE, page: 1, result: 'SUCCESS' }));
  });

  it('pages on the server with a size changer', async () => {
    const api = await renderLoaded();

    await goToPage2(api);
    expect(lastParams(api)).toEqual({ ...BASE, page: 2 });
    expect(document.querySelector('.ant-pagination-options-size-changer')).toBeInTheDocument();
  });

  it('shows a Skeleton while loading, then the chart and the table', async () => {
    let release: (() => void) | undefined;
    loginsApi({
      'get /stats/logins': () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, data: STATS });
        }),
    });
    renderApp('/stats/logins', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    expect(document.querySelector('.ant-table')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('ghost')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows the message of the invalid field when the API refuses the range', async () => {
    loginsApi({
      'get /stats/logins': () => ({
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
    renderApp('/stats/logins', { me: ADMIN_ME });

    expect(
      await screen.findByText('Khoảng thời gian quá dài (tối đa 5.000 kỳ).'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });

  it('exports the current filters with format=xlsx, without page, under the server name (TCCN 6)', async () => {
    const saved = captureDownloads();
    const api = await renderLoaded(
      loginsApi({
        'get /stats/logins': (config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="dang-nhap_2026-12-10.xlsx"',
                },
              }
            : { status: 200, data: STATS },
      }),
    );
    await choose('Kết quả', 'Thành công');
    await choose('Khách', 'KH000001 · Nguyễn Văn Một');
    await waitFor(() => expect(lastParams(api)).toMatchObject({ customerId: K1_ID }));
    await goToPage2(api);

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.fileName).toBe('dang-nhap_2026-12-10.xlsx');
    const exports = api.callsTo('/stats/logins').filter((call) => call.responseType === 'blob');
    expect(exports).toHaveLength(1);
    expect(exports[0]!.params).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      customerId: K1_ID,
      result: 'SUCCESS',
      format: 'xlsx',
    });
  });
});
