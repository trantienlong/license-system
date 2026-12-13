import {
  ERROR_MESSAGES,
  ErrorCode,
  type CustomerDetail,
  type LoginEventItem,
  type Paginated,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  STAFF_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
} from '../../test-utils';

const K1: CustomerDetail = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: null,
  email: null,
  plan: { id: '55555555-5555-4555-8555-555555555555', name: 'Gói 1 tháng' },
  // 03/01/2027 23:59:59 giờ VN.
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
const DETAIL_URL = `/customers/${K1.id}`;
const LOGINS_URL = `${DETAIL_URL}/logins`;

function event(overrides: Partial<LoginEventItem> & Pick<LoginEventItem, 'id'>): LoginEventItem {
  return {
    createdAt: '2026-12-01T03:00:00.000Z',
    customerId: K1.id,
    customerCode: K1.code,
    customerName: K1.fullName,
    usernameAttempted: K1.username,
    result: 'SUCCESS',
    reason: null,
    ip: '203.0.113.21',
    deviceName: 'MacBook của Một',
    os: 'macOS 15',
    appVersion: '1.2.0',
    ...overrides,
  };
}

/** TCCN 4: hai lượt thất bại của K1, mới nhất trước. */
const FAILED_LATEST = event({
  id: '15',
  createdAt: '2026-12-04T04:00:00.000Z',
  result: 'FAILED',
  reason: 'DEVICE_LIMIT',
  os: null,
});
const FAILED_EARLIER = event({
  id: '14',
  createdAt: '2026-12-02T04:00:00.000Z',
  result: 'FAILED',
  reason: 'LOCKED',
  ip: null,
});
const SUCCESS = event({ id: '13', createdAt: '2026-12-03T03:00:00.000Z' });

function page(items: LoginEventItem[], total = items.length): Paginated<LoginEventItem> {
  return { items, total, page: 1, pageSize: 20 };
}

/** Theo `result` của request: thất bại thì 2 lượt, không lọc thì 45 lượt (để có trang 2). */
function reply(config: { params?: unknown }) {
  const { result } = config.params as { result?: string };
  return {
    status: 200,
    data:
      result === 'FAILED'
        ? page([FAILED_LATEST, FAILED_EARLIER])
        : page([FAILED_LATEST, SUCCESS, FAILED_EARLIER], 45),
  };
}

function loginsApi(logins: FakeHandler = reply): FakeApi {
  return mockApi((config) => {
    switch (`${config.method} ${config.url}`) {
      case `get ${DETAIL_URL}`:
        return { status: 200, data: K1 };
      case `get ${LOGINS_URL}`:
        return logins(config);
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

/** Mở chi tiết khách rồi chọn tab Lịch sử đăng nhập. */
async function openLoginsTab(api: FakeApi = loginsApi()): Promise<FakeApi> {
  renderApp(DETAIL_URL, { me: STAFF_ME });
  fireEvent.click(await screen.findByRole('tab', { name: 'Lịch sử đăng nhập' }));
  return api;
}

/** Tham số của các lượt tải, bỏ giá trị `undefined` (axios không gửi). */
function params(api: FakeApi): Record<string, unknown>[] {
  return api
    .callsTo(LOGINS_URL)
    .map((call) =>
      Object.fromEntries(
        Object.entries(call.params as Record<string, unknown>).filter(([, v]) => v !== undefined),
      ),
    );
}

/** Chữ của từng ô trong dòng chứa `text`. */
function cellsOf(text: string): string[] {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return [...row.querySelectorAll('td')].map((td) => td.textContent ?? '');
}

describe('CustomerLoginsTab', () => {
  it('lists the logins of the customer with the columns of UX 3.5, newest first', async () => {
    const api = await openLoginsTab();

    expect(await screen.findByText('04/12/2026 11:00')).toBeInTheDocument();
    expect(params(api)).toEqual([{ page: 1, pageSize: 20 }]);
    const table = screen.getByText('04/12/2026 11:00').closest('table')!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Thời gian', 'Kết quả', 'Lý do', 'IP', 'Thiết bị', 'Hệ điều hành', 'Phiên bản']);
    expect(cellsOf('04/12/2026 11:00')).toEqual([
      '04/12/2026 11:00',
      'Thất bại',
      ERROR_MESSAGES.DEVICE_LIMIT,
      '203.0.113.21',
      'MacBook của Một',
      '—',
      '1.2.0',
    ]);
    expect(cellsOf('03/12/2026 10:00')).toEqual([
      '03/12/2026 10:00',
      'Thành công',
      '—',
      '203.0.113.21',
      'MacBook của Một',
      'macOS 15',
      '1.2.0',
    ]);
    expect(cellsOf('02/12/2026 11:00').slice(2, 4)).toEqual([ERROR_MESSAGES.LOCKED, '—']);
    expect(screen.getByText('45 lượt')).toBeInTheDocument();
    const filter = screen.getByLabelText('Kết quả');
    expect(
      [...filter.querySelectorAll('.ant-segmented-item-label')].map((item) => item.textContent),
    ).toEqual(['Tất cả', 'Thành công', 'Thất bại']);
  });

  it('asks for result=FAILED&page=1 when "Thất bại" is chosen, from page 2 (TCCN 4)', async () => {
    const api = await openLoginsTab();
    await screen.findByText('04/12/2026 11:00');

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(params(api).at(-1)).toEqual({ page: 2, pageSize: 20 }));

    fireEvent.click(within(screen.getByLabelText('Kết quả')).getByText('Thất bại'));

    await waitFor(() =>
      expect(params(api).at(-1)).toEqual({ result: 'FAILED', page: 1, pageSize: 20 }),
    );
    await waitFor(() => expect(screen.queryByText('03/12/2026 10:00')).not.toBeInTheDocument());
    expect(screen.getByText('2 lượt')).toBeInTheDocument();
    expect(screen.getAllByText('Thất bại', { selector: '.ant-tag' })).toHaveLength(2);

    fireEvent.click(within(screen.getByLabelText('Kết quả')).getByText('Tất cả'));
    await waitFor(() => expect(params(api).at(-1)).toEqual({ page: 1, pageSize: 20 }));
  });

  it('shows a Skeleton while loading, an empty text without logins, and the API error', async () => {
    let release: (() => void) | undefined;
    await openLoginsTab(
      loginsApi(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ status: 200, data: page([]) });
          }),
      ),
    );

    await waitFor(() => expect(document.querySelector('.ant-skeleton')).toBeInTheDocument());
    await waitFor(() => expect(release).toBeDefined());
    release!();
    expect(await screen.findByText('Khách chưa có lượt đăng nhập nào.')).toBeInTheDocument();
    expect(document.querySelector('.ant-skeleton')).toBeNull();
  });

  it('shows the message of the API when the logins cannot be read', async () => {
    await openLoginsTab(loginsApi(() => apiError(500, ErrorCode.INTERNAL_ERROR)));

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
  });
});
