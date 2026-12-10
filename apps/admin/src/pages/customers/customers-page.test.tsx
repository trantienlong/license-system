import {
  CUSTOMER_SEARCH_MAX_LENGTH,
  ERROR_MESSAGES,
  ErrorCode,
  type CustomerCounts,
  type CustomerListItem,
  type PlanItem,
  type StaffItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

const PLAN: PlanItem = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Gói 1 tháng',
  description: null,
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 100_000,
  maxDevices: 1,
  sortOrder: 0,
  isActive: true,
  isDefaultRenewal: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  updatedAt: '2026-12-01T03:00:00.000Z',
};

const AN: StaffItem = {
  id: STAFF_ME.id,
  username: STAFF_ME.username,
  fullName: STAFF_ME.fullName,
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 0,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 2,
  monthOrderCount: 0,
  monthRevenue: 0,
};

const ADMIN_PERSON = { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName };
const AN_PERSON = { id: STAFF_ME.id, fullName: STAFF_ME.fullName };

const MOT: CustomerListItem = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: '0901 234 567',
  email: 'mot@example.com',
  plan: { id: PLAN.id, name: PLAN.name },
  expiresAt: '2027-01-03T16:59:59.000Z',
  daysLeft: 19,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 2,
  activeDevices: 1,
  lastLoginAt: '2026-12-14T03:00:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
  createdBy: ADMIN_PERSON,
  owner: AN_PERSON,
};
const HAI: CustomerListItem = {
  ...MOT,
  id: '66666666-6666-4666-8666-666666666662',
  code: 'KH000002',
  username: 'khach.hai',
  fullName: 'Lê Thị Hai',
  plan: null,
  expiresAt: '2026-12-16T16:59:59.000Z',
  daysLeft: 1,
  status: 'EXPIRING_SOON',
  isTrial: true,
  activeDevices: 0,
  maxDevices: 1,
  lastLoginAt: null,
  createdBy: AN_PERSON,
};
const BA: CustomerListItem = {
  ...MOT,
  id: '66666666-6666-4666-8666-666666666663',
  code: 'KH000003',
  username: 'khach.ba',
  fullName: 'Phạm Văn Ba',
  plan: null,
  expiresAt: null,
  daysLeft: null,
  status: 'PENDING_PAYMENT',
  activeDevices: 0,
  maxDevices: 1,
  lastLoginAt: null,
};

/** Dòng như STAFF nhận: không có khóa người tạo, người phụ trách. */
function asStaffRow(item: CustomerListItem): CustomerListItem {
  const row = { ...item };
  delete row.createdBy;
  delete row.owner;
  return row;
}

const COUNTS: CustomerCounts = {
  ALL: 45,
  ACTIVE: 30,
  TRIAL: 4,
  EXPIRING_SOON: 3,
  EXPIRED: 5,
  PENDING_PAYMENT: 6,
  LOCKED: 1,
};
const TOTAL = 45;
const EMPTY_TEXT = 'Chưa có khách nào. Tạo khách đầu tiên';
const CREATE_BUTTON = '+ Tạo khách';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `customersApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

function listReply(items: object[], total = items.length): FakeHandler {
  return (config) => {
    const { page, pageSize } = config.params as { page: number; pageSize: number };
    return { status: 200, data: { items, total, page, pageSize, counts: COUNTS } };
  };
}

function customersApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /customers':
        return listReply([MOT, HAI, BA], TOTAL)(config);
      case 'post /customers':
        return { status: 201, data: { ...BA, ...body(config) } };
      case 'get /plans':
        return { status: 200, data: [PLAN] };
      case 'get /staff':
        return { status: 200, data: { items: [AN], total: 1, page: 1, pageSize: 100 } };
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

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

function lastListParams(api: FakeApi): Record<string, unknown> {
  const calls = callsOf(api, 'get', '/customers');
  return calls[calls.length - 1]?.params as Record<string, unknown>;
}

async function renderLoaded(api: FakeApi = customersApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/customers', { me });
  await screen.findByText(MOT.fullName);
  return api;
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return row;
}

function headers(): string[] {
  return screen.getAllByRole('columnheader').map((th) => th.textContent ?? '');
}

function drawer(): HTMLElement {
  const found = document.querySelector<HTMLElement>('.ant-drawer-section');
  if (!found) {
    throw new Error('Không thấy Drawer');
  }
  return found;
}

function drawerOpen(): boolean {
  return document.querySelector('.ant-drawer-open') !== null;
}

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

async function openDrawer() {
  fireEvent.click(screen.getByRole('button', { name: CREATE_BUTTON }));
  await waitFor(() => expect(drawer()).toBeVisible());
}

function submitDrawer() {
  fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo khách' }));
}

describe('CustomersPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows every column, the ADMIN-only creator and owner, and the owner filter', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
    expect(headers()).toEqual([
      'Mã',
      'Họ tên / username',
      'Gói',
      'Hết hạn',
      'Trạng thái',
      'Máy',
      'Đăng nhập cuối',
      'Người tạo',
      'Người phụ trách',
      'Thao tác',
    ]);

    const mot = rowOf(MOT.fullName);
    for (const text of [
      'KH000001',
      'khach.mot',
      'Gói 1 tháng',
      '03/01/2027',
      'Còn 19 ngày',
      'Đang hoạt động',
      '1/2',
      '14/12/2026 10:00',
      ADMIN_ME.fullName,
      STAFF_ME.fullName,
    ]) {
      expect(within(mot).getByText(text)).toBeInTheDocument();
    }
    expect(within(mot).getByRole('link', { name: 'Xem' })).toHaveAttribute(
      'href',
      `/customers/${MOT.id}`,
    );

    // Khách thử sắp hết hạn: hai Tag; chưa có gói, chưa đăng nhập thì "—".
    const hai = rowOf(HAI.fullName);
    expect(within(hai).getByText('Sắp hết hạn')).toBeInTheDocument();
    expect(within(hai).getByText('Dùng thử')).toBeInTheDocument();
    expect(within(hai).getByText('Còn 1 ngày')).toBeInTheDocument();
    expect(within(hai).getAllByText('—')).toHaveLength(2);

    const ba = rowOf(BA.fullName);
    expect(within(ba).getByText('Chưa kích hoạt')).toBeInTheDocument();
    expect(within(ba).getByText('Chờ thanh toán')).toBeInTheDocument();

    expect(screen.getByLabelText('Người phụ trách')).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/staff')).toHaveLength(1));
    expect(callsOf(api, 'get', '/staff')[0]!.params).toEqual({ page: 1, pageSize: 100 });
    expect(screen.getByText(`${TOTAL} khách`)).toBeInTheDocument();
    expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' });
  });

  it('hides the creator, the owner and the owner filter from STAFF without asking for /staff', async () => {
    const api = customersApi({
      'get /customers': listReply([MOT, HAI, BA].map(asStaffRow), TOTAL),
    });
    await renderLoaded(api, STAFF_ME);

    expect(headers()).toEqual([
      'Mã',
      'Họ tên / username',
      'Gói',
      'Hết hạn',
      'Trạng thái',
      'Máy',
      'Đăng nhập cuối',
      'Thao tác',
    ]);
    expect(screen.queryByLabelText('Người phụ trách')).not.toBeInTheDocument();
    expect(callsOf(api, 'get', '/staff')).toHaveLength(0);
  });

  it('shows the counts on the quick filters and filters by status from page 1', async () => {
    const api = await renderLoaded();

    for (const label of [
      'Tất cả (45)',
      'Đang hoạt động (30)',
      'Dùng thử (4)',
      'Sắp hết hạn (3)',
      'Hết hạn (5)',
      'Chờ thanh toán (6)',
      'Bị khóa (1)',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 2 }));

    fireEvent.click(screen.getByText('Sắp hết hạn (3)'));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
        status: 'EXPIRING_SOON',
      }),
    );

    fireEvent.click(screen.getByText('Tất cả (45)'));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' }),
    );
  });

  it('searches when Enter is pressed', async () => {
    const api = await renderLoaded();

    const search = screen.getByPlaceholderText('Tìm theo mã, tên, username, SĐT');
    fireEvent.change(search, { target: { value: ' KH000001 ' } });
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });

    await waitFor(() => expect(lastListParams(api)).toMatchObject({ q: 'KH000001', page: 1 }));
    // Ô tìm không nhận dài hơn giới hạn của API (dài hơn thì schema chặn trước khi gửi request).
    expect(search).toHaveAttribute('maxlength', String(CUSTOMER_SEARCH_MAX_LENGTH));
  });

  it('sorts on the server from the column header', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('columnheader', { name: 'Hết hạn' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ sort: 'expiresAt:asc' }));
  });

  it('shows the empty state with a create button', async () => {
    customersApi({ 'get /customers': listReply([]) });
    renderApp('/customers', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: CREATE_BUTTON })).toHaveLength(2);
  });

  it('shows a skeleton while loading', async () => {
    const api = customersApi({ 'get /customers': () => new Promise<FakeReply>(() => {}) });
    renderApp('/customers', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/customers')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the API error without a table', async () => {
    customersApi({ 'get /customers': () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/customers', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
  });

  it('creates a customer from a 560px drawer, closes it and reloads the list', async () => {
    const api = await renderLoaded();
    const listCalls = callsOf(api, 'get', '/customers').length;

    await openDrawer();
    expect(document.querySelector('.ant-drawer-content-wrapper')).toHaveStyle({ width: '560px' });
    type('Họ tên', 'Phạm Văn Bốn');
    type('Username', 'Khach.Bon');
    type('Mật khẩu', 'Mat-khau-1');
    type('Số điện thoại', '0909 000 444');
    type('Email', 'bon@example.com');
    type('Ghi chú', 'Giới thiệu từ khách Một');
    type('Số máy tối đa', '2');
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = body(callsOf(api, 'post', '/customers')[0]!);
    expect(sent).toEqual({
      fullName: 'Phạm Văn Bốn',
      username: 'khach.bon',
      password: 'Mat-khau-1',
      phone: '0909 000 444',
      email: 'bon@example.com',
      note: 'Giới thiệu từ khách Một',
      maxDevices: 2,
    });
    expect(sent).not.toHaveProperty('activation');
    expect(await screen.findByText('Đã tạo khách.')).toBeInTheDocument();
    await waitFor(() => expect(drawerOpen()).toBe(false));
    await waitFor(() =>
      expect(callsOf(api, 'get', '/customers').length).toBeGreaterThan(listCalls),
    );
  });

  it('puts USERNAME_TAKEN under the username field and keeps the drawer open', async () => {
    const api = await renderLoaded(
      customersApi({ 'post /customers': () => apiError(409, ErrorCode.USERNAME_TAKEN) }),
    );

    await openDrawer();
    type('Họ tên', 'Trùng Tên');
    type('Username', 'khach.mot');
    type('Mật khẩu', 'Mat-khau-1');
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const item = within(drawer()).getByLabelText('Username').closest<HTMLElement>('.ant-form-item');
    expect(await within(item!).findByText(ERROR_MESSAGES.USERNAME_TAKEN)).toBeInTheDocument();
    expect(drawerOpen()).toBe(true);
  });

  it('does not send without a full name, and Hủy closes the drawer without creating', async () => {
    const api = await renderLoaded();

    await openDrawer();
    type('Username', 'khach.nam');
    type('Mật khẩu', 'Mat-khau-1');
    submitDrawer();

    expect(await within(drawer()).findByText('Nhập họ tên.')).toBeInTheDocument();
    expect(callsOf(api, 'post', '/customers')).toHaveLength(0);

    fireEvent.click(within(drawer()).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(callsOf(api, 'post', '/customers')).toHaveLength(0);
  });

  it('generates a 12-character password and copies it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await renderLoaded();

    await openDrawer();
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo ngẫu nhiên' }));

    const password = within(drawer()).getByLabelText<HTMLInputElement>('Mật khẩu');
    await waitFor(() => expect(password.value).toHaveLength(12));
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Sao chép' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(password.value));
    expect(await screen.findByText('Đã sao chép mật khẩu.')).toBeInTheDocument();
  });
});
