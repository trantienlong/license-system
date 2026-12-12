import {
  ERROR_MESSAGES,
  ErrorCode,
  type CustomerDetail,
  type CustomerDeviceItem,
  type CustomerSessionItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const MOT: CustomerDetail = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: null,
  email: null,
  plan: { id: '55555555-5555-4555-8555-555555555555', name: 'Gói 1 tháng' },
  // 03/01/2027 23:59:59 giờ VN.
  expiresAt: '2027-01-03T16:59:59.000Z',
  daysLeft: 31,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 2,
  activeDevices: 1,
  lastLoginAt: '2026-12-14T03:00:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
  note: null,
  firstActivatedAt: '2026-12-03T02:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const DETAIL_URL = `/customers/${MOT.id}`;
const DEVICES_URL = `${DETAIL_URL}/devices`;
const SESSIONS_URL = `${DETAIL_URL}/sessions`;

/** Máy đang dùng. */
const M1: CustomerDeviceItem = {
  id: '77777777-7777-4777-8777-777777777771',
  name: 'MacBook của Một',
  os: 'macOS 15.1',
  appVersion: '1.2.0',
  firstSeenAt: '2026-12-01T03:00:00.000Z',
  lastSeenAt: '2026-12-14T03:00:00.000Z',
  revokedAt: null,
};
/** Máy đã gỡ, không rõ hệ điều hành. */
const M0: CustomerDeviceItem = {
  id: '77777777-7777-4777-8777-777777777770',
  name: 'Máy cũ',
  os: null,
  appVersion: null,
  firstSeenAt: '2026-11-01T03:00:00.000Z',
  lastSeenAt: '2026-11-20T03:00:00.000Z',
  revokedAt: '2026-11-21T03:00:00.000Z',
};
/** Thời điểm gỡ M1 mà API giả trả sau `DELETE`. */
const REVOKED_AT = '2026-12-15T05:00:00.000Z';

const S1: CustomerSessionItem = {
  id: '88888888-8888-4888-8888-888888888881',
  deviceId: M1.id,
  deviceName: M1.name,
  ip: '203.0.113.7',
  appVersion: '1.2.0',
  startedAt: '2026-12-15T01:00:00.000Z',
  lastHeartbeatAt: '2026-12-15T04:55:00.000Z',
};
const S2: CustomerSessionItem = {
  id: '88888888-8888-4888-8888-888888888882',
  deviceId: '77777777-7777-4777-8777-777777777772',
  deviceName: 'Máy văn phòng',
  ip: null,
  appVersion: null,
  startedAt: '2026-12-14T01:00:00.000Z',
  lastHeartbeatAt: '2026-12-14T02:00:00.000Z',
};

interface ApiState {
  customer: CustomerDetail;
  devices: CustomerDeviceItem[];
  sessions: CustomerSessionItem[];
}

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định. */
type Overrides = Partial<Record<string, FakeHandler>>;

/**
 * API giả có trạng thái: `DELETE` thiết bị đánh dấu máy đã gỡ, `DELETE` phiên bỏ phiên khỏi danh
 * sách; lần tải lại sau đó thấy dữ liệu mới (số máy đang dùng của chi tiết tính lại theo máy).
 */
function devicesApi(initial: Partial<ApiState> = {}, overrides: Overrides = {}): FakeApi {
  const state: ApiState = { customer: MOT, devices: [M1, M0], sessions: [S1, S2], ...initial };
  return mockApi((config): FakeReply | Promise<FakeReply> => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    if (key === `get ${DETAIL_URL}`) {
      const activeDevices = state.devices.filter((device) => device.revokedAt === null).length;
      return { status: 200, data: { ...state.customer, activeDevices } };
    }
    if (key === `get ${DEVICES_URL}`) {
      return { status: 200, data: state.devices };
    }
    if (key === `get ${SESSIONS_URL}`) {
      return { status: 200, data: state.sessions };
    }
    const device = state.devices.find((item) => key === `delete ${DEVICES_URL}/${item.id}`);
    if (device) {
      state.devices = state.devices.map((item) =>
        item.id === device.id ? { ...item, revokedAt: item.revokedAt ?? REVOKED_AT } : item,
      );
      state.sessions = state.sessions.filter((item) => item.deviceId !== device.id);
      return { status: 204 };
    }
    const session = state.sessions.find((item) => key === `delete ${SESSIONS_URL}/${item.id}`);
    if (session) {
      state.sessions = state.sessions.filter((item) => item.id !== session.id);
      return { status: 204 };
    }
    if (key === 'get /settings/public') {
      return {
        status: 200,
        data: {
          company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
          license: { warnDays: 2 },
        },
      };
    }
    return { status: 404, data: {} };
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(api: FakeApi = devicesApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp(DETAIL_URL, { me });
  await screen.findByRole('heading', { name: MOT.fullName });
  return api;
}

async function openTab(label: string): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: label }));
  await waitFor(() =>
    expect(screen.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true'),
  );
}

/**
 * Hộp xác nhận có tiêu đề `title`. Hộp xác nhận của antd có tiêu đề hai lần (tiêu đề ẩn cho trình
 * đọc màn hình và tiêu đề hiển thị), nên lấy phần tử đầu tiên.
 */
async function dialog(title: string): Promise<HTMLElement> {
  const [first] = await screen.findAllByText(title);
  const found = first?.closest<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error(`Không thấy hộp thoại ${title}`);
  }
  return found;
}

/** Dòng của bảng có ô chứa đúng chữ `text`. */
function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text, { selector: 'td' }).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng ${text}`);
  }
  return row;
}

function headersOf(row: HTMLElement): (string | null)[] {
  return within(row.closest('table')!)
    .getAllByRole('columnheader')
    .map((th) => th.textContent);
}

function cellsOf(row: HTMLElement): (string | null)[] {
  return [...row.querySelectorAll('td')].map((td) => td.textContent);
}

describe('Thiết bị tab (Story 3.7)', () => {
  it('loads the devices only when opened, with every column, the status and the active count (TCCN 1)', async () => {
    const api = await renderLoaded();

    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(0);
    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(0);
    await openTab('Thiết bị');
    await screen.findByText(M1.name);
    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(1);
    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(0);

    expect(screen.getByText('Máy đang dùng: 1 / 2')).toBeInTheDocument();
    const active = rowOf(M1.name);
    expect(headersOf(active)).toEqual([
      'Tên máy',
      'Hệ điều hành',
      'Lần đầu',
      'Lần cuối',
      'Trạng thái',
      'Thao tác',
    ]);
    // Máy đang dùng trước (thứ tự của API).
    const rows = within(active.closest('table')!).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.querySelector('td')?.textContent)).toEqual([M1.name, M0.name]);
    expect(cellsOf(active)).toEqual([
      'MacBook của Một',
      'macOS 15.1',
      '01/12/2026 10:00',
      '14/12/2026 10:00',
      'Đang dùng',
      'Gỡ máy',
    ]);
    expect(within(active).getByText('Đang dùng')).toHaveClass('ant-tag-green');
    const revoked = rowOf(M0.name);
    expect(cellsOf(revoked)).toEqual([
      'Máy cũ',
      '—',
      '01/11/2026 10:00',
      '20/11/2026 10:00',
      'Đã gỡ21/11/2026 10:00',
      '',
    ]);
    expect(within(revoked).getByText('Đã gỡ')).toHaveClass('ant-tag');
    expect(within(revoked).getByText('Đã gỡ')).not.toHaveClass('ant-tag-green');
    expect(within(revoked).queryByRole('button')).not.toBeInTheDocument();
  });

  it('revokes a device after confirming, then shows it revoked and the new count without a reload (TCCN 2)', async () => {
    const api = await renderLoaded(
      devicesApi({ customer: { ...MOT, maxDevices: 1 }, devices: [M1], sessions: [S1] }),
      STAFF_ME,
    );
    await openTab('Thiết bị');
    await screen.findByText('Máy đang dùng: 1 / 1');
    const detailCalls = callsOf(api, 'get', DETAIL_URL).length;

    fireEvent.click(within(rowOf(M1.name)).getByRole('button', { name: 'Gỡ máy' }));
    const confirm = await dialog(`Gỡ máy ${M1.name}?`);
    expect(
      within(confirm).getByText(
        'Phần mềm trên máy này bị đăng xuất và khách được dùng một máy khác thay thế.',
      ),
    ).toBeInTheDocument();
    expect(within(confirm).getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
    const ok = within(confirm).getByRole('button', { name: 'Gỡ máy' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    fireEvent.click(ok);

    expect(await screen.findByText('Đã gỡ máy.')).toBeInTheDocument();
    expect(callsOf(api, 'delete', `${DEVICES_URL}/${M1.id}`)).toHaveLength(1);
    expect(await screen.findByText('Máy đang dùng: 0 / 1')).toBeInTheDocument();
    expect(await within(rowOf(M1.name)).findByText('Đã gỡ')).toBeInTheDocument();
    expect(
      within(rowOf(M1.name)).queryByRole('button', { name: 'Gỡ máy' }),
    ).not.toBeInTheDocument();
    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(2);
    // Chi tiết khách (số máy đang dùng ở tab Thông tin, danh sách) cũng tải lại.
    await waitFor(() =>
      expect(callsOf(api, 'get', DETAIL_URL).length).toBeGreaterThan(detailCalls),
    );
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const api = await renderLoaded();
    await openTab('Thiết bị');
    await screen.findByText(M1.name);

    fireEvent.click(within(rowOf(M1.name)).getByRole('button', { name: 'Gỡ máy' }));
    const confirm = await dialog(`Gỡ máy ${M1.name}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy' }));

    // Cho các promise (nếu có request thì đã được gửi) chạy hết rồi mới kiểm.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls.filter((call) => call.method === 'delete')).toHaveLength(0);
    expect(within(rowOf(M1.name)).getByText('Đang dùng')).toBeInTheDocument();
    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(1);
  });

  it('shows the API error and keeps the table when revoking fails', async () => {
    const api = await renderLoaded(
      devicesApi(
        {},
        { [`delete ${DEVICES_URL}/${M1.id}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) },
      ),
    );
    await openTab('Thiết bị');
    await screen.findByText(M1.name);

    fireEvent.click(within(rowOf(M1.name)).getByRole('button', { name: 'Gỡ máy' }));
    fireEvent.click(
      within(await dialog(`Gỡ máy ${M1.name}?`)).getByRole('button', { name: 'Gỡ máy' }),
    );

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(callsOf(api, 'delete', `${DEVICES_URL}/${M1.id}`)).toHaveLength(1);
    expect(screen.queryByText('Đã gỡ máy.')).not.toBeInTheDocument();
    expect(within(rowOf(M1.name)).getByText('Đang dùng')).toBeInTheDocument();
    expect(screen.getByText('Máy đang dùng: 1 / 2')).toBeInTheDocument();
    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(1);
  });

  it('says the customer has not logged in on any device', async () => {
    await renderLoaded(devicesApi({ customer: { ...MOT, activeDevices: 0 }, devices: [] }));
    await openTab('Thiết bị');

    expect(await screen.findByText('Khách chưa đăng nhập trên máy nào.')).toBeInTheDocument();
    expect(screen.getByText('Máy đang dùng: 0 / 2')).toBeInTheDocument();
  });

  it('shows the API error when the devices fail to load', async () => {
    await renderLoaded(
      devicesApi({}, { [`get ${DEVICES_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) }),
    );
    await openTab('Thiết bị');

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByText(/Máy đang dùng:/)).not.toBeInTheDocument();
  });
});

describe('Phiên đăng nhập tab (Story 3.7)', () => {
  it('loads the open sessions only when opened, with IP, device, start, last heartbeat and [Đá phiên] (TCCN 3)', async () => {
    const api = await renderLoaded();

    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(0);
    await openTab('Phiên đăng nhập');
    await screen.findByText(S1.ip!);
    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(1);
    expect(callsOf(api, 'get', DEVICES_URL)).toHaveLength(0);

    const first = rowOf(S1.ip!);
    expect(headersOf(first)).toEqual(['IP', 'Máy', 'Bắt đầu', 'Heartbeat cuối', 'Thao tác']);
    expect(cellsOf(first)).toEqual([
      '203.0.113.7',
      'MacBook của Một',
      '15/12/2026 08:00',
      '15/12/2026 11:55',
      'Đá phiên',
    ]);
    expect(cellsOf(rowOf(S2.deviceName))).toEqual([
      '—',
      'Máy văn phòng',
      '14/12/2026 08:00',
      '14/12/2026 09:00',
      'Đá phiên',
    ]);
  });

  it('kicks a session after confirming, then drops it from the table (TCCN 4)', async () => {
    const api = await renderLoaded(devicesApi(), STAFF_ME);
    await openTab('Phiên đăng nhập');
    await screen.findByText(S1.ip!);

    fireEvent.click(within(rowOf(S1.ip!)).getByRole('button', { name: 'Đá phiên' }));
    const confirm = await dialog(`Đá phiên trên máy ${S1.deviceName}?`);
    expect(
      within(confirm).getByText('Phần mềm trên máy này bị đăng xuất. Khách đăng nhập lại được.'),
    ).toBeInTheDocument();
    expect(within(confirm).getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
    const ok = within(confirm).getByRole('button', { name: 'Đá phiên' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    fireEvent.click(ok);

    expect(await screen.findByText('Đã đá phiên.')).toBeInTheDocument();
    expect(callsOf(api, 'delete', `${SESSIONS_URL}/${S1.id}`)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(S1.ip!)).not.toBeInTheDocument());
    expect(rowOf(S2.deviceName)).toBeInTheDocument();
    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(2);

    // Đá nốt phiên còn lại: bảng rỗng hiện câu dẫn.
    fireEvent.click(within(rowOf(S2.deviceName)).getByRole('button', { name: 'Đá phiên' }));
    fireEvent.click(
      within(await dialog(`Đá phiên trên máy ${S2.deviceName}?`)).getByRole('button', {
        name: 'Đá phiên',
      }),
    );
    expect(await screen.findByText('Khách không có phiên nào đang mở.')).toBeInTheDocument();
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const api = await renderLoaded();
    await openTab('Phiên đăng nhập');
    await screen.findByText(S1.ip!);

    fireEvent.click(within(rowOf(S1.ip!)).getByRole('button', { name: 'Đá phiên' }));
    const confirm = await dialog(`Đá phiên trên máy ${S1.deviceName}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy' }));

    // Cho các promise (nếu có request thì đã được gửi) chạy hết rồi mới kiểm.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls.filter((call) => call.method === 'delete')).toHaveLength(0);
    expect(rowOf(S1.ip!)).toBeInTheDocument();
  });

  it('shows the API error and keeps the session when kicking fails', async () => {
    const api = await renderLoaded(
      devicesApi(
        {},
        { [`delete ${SESSIONS_URL}/${S1.id}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) },
      ),
    );
    await openTab('Phiên đăng nhập');
    await screen.findByText(S1.ip!);

    fireEvent.click(within(rowOf(S1.ip!)).getByRole('button', { name: 'Đá phiên' }));
    fireEvent.click(
      within(await dialog(`Đá phiên trên máy ${S1.deviceName}?`)).getByRole('button', {
        name: 'Đá phiên',
      }),
    );

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(callsOf(api, 'delete', `${SESSIONS_URL}/${S1.id}`)).toHaveLength(1);
    expect(screen.queryByText('Đã đá phiên.')).not.toBeInTheDocument();
    expect(rowOf(S1.ip!)).toBeInTheDocument();
    expect(callsOf(api, 'get', SESSIONS_URL)).toHaveLength(1);
  });

  it('says the customer has no open session', async () => {
    await renderLoaded(devicesApi({ sessions: [] }));
    await openTab('Phiên đăng nhập');

    expect(await screen.findByText('Khách không có phiên nào đang mở.')).toBeInTheDocument();
  });

  it('shows the API error when the sessions fail to load', async () => {
    await renderLoaded(
      devicesApi({}, { [`get ${SESSIONS_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) }),
    );
    await openTab('Phiên đăng nhập');

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
  });
});
