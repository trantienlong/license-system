import {
  ERROR_MESSAGES,
  ErrorCode,
  type AuditLogItem,
  type CustomerDetail,
  type CustomerUsage,
  type StaffItem,
} from '@license-system/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app-providers';
import { useAuthStore } from '../../auth/auth-store';
import { AppRoutes } from '../../router';
import {
  COMPLETED_ORDER,
  CUSTOMER_ORDERS,
  PENDING_ORDER,
  VOIDED_ORDER,
  CANCELLED_ORDER,
} from '../../test-orders';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  isNotificationRequest,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const ADMIN_PERSON = { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName };
const AN_PERSON = { id: STAFF_ME.id, fullName: STAFF_ME.fullName };

const MOT: CustomerDetail = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: '0901 234 567',
  email: 'mot@example.com',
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
  createdBy: ADMIN_PERSON,
  owner: AN_PERSON,
  note: 'Khách quen',
  firstActivatedAt: '2026-12-03T02:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const LOCKED: CustomerDetail = {
  ...MOT,
  status: 'LOCKED',
  lockedReason: 'Nợ phí',
  lockedAt: '2026-12-14T03:00:00.000Z',
};
const DETAIL_URL = `/customers/${MOT.id}`;
const AUDIT_URL = `${DETAIL_URL}/audit`;
const ORDERS_URL = `${DETAIL_URL}/orders`;
const USAGE_URL = `${DETAIL_URL}/usage`;
const LOGINS_URL = `${DETAIL_URL}/logins`;
/** Tab Sử dụng (Story 6.5): 600 phút, 12 phiên trong 30 ngày. */
const USAGE: CustomerUsage = {
  days: 30,
  from: '2026-11-11',
  to: '2026-12-10',
  points: [{ date: '2026-12-10', minutes: 600, sessions: 12 }],
  minutes: 600,
  sessions: 12,
};
const TEMP_PASSWORD = 'Ab3dEf7hJk9m';

const AUDIT_ITEMS: AuditLogItem[] = [
  {
    id: '12',
    createdAt: '2026-12-14T03:00:00.000Z',
    actorId: STAFF_ME.id,
    actorRole: 'STAFF',
    actor: { id: STAFF_ME.id, username: STAFF_ME.username, fullName: STAFF_ME.fullName },
    action: 'CUSTOMER_LOCK',
    entityType: 'Customer',
    entityId: MOT.id,
    customerId: MOT.id,
    before: { locked: false, lockedReason: null, lockedAt: null },
    after: { locked: true, lockedReason: 'Nợ phí', lockedAt: '2026-12-14T03:00:00.000Z' },
    ip: '1.2.3.4',
    userAgent: null,
  },
  {
    id: '11',
    createdAt: '2026-12-13T03:00:00.000Z',
    actorId: ADMIN_ME.id,
    actorRole: 'ADMIN',
    actor: { id: ADMIN_ME.id, username: ADMIN_ME.username, fullName: ADMIN_ME.fullName },
    action: 'CUSTOMER_UPDATE',
    entityType: 'Customer',
    entityId: MOT.id,
    customerId: MOT.id,
    before: { fullName: 'Tên cũ' },
    after: { fullName: 'Nguyễn Văn Một' },
    ip: null,
    userAgent: null,
  },
];

/** Dòng như STAFF nhận: không có khóa người tạo, người phụ trách. */
function asStaffDetail(item: CustomerDetail): CustomerDetail {
  const detail = { ...item };
  delete detail.createdBy;
  delete detail.owner;
  return detail;
}

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `detailApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

function detailApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case `get ${DETAIL_URL}`:
        return { status: 200, data: MOT };
      case `patch ${DETAIL_URL}`:
        return { status: 200, data: { ...MOT, ...body(config) } };
      case `post ${DETAIL_URL}/lock`:
        return { status: 200, data: { ...LOCKED, lockedReason: body(config).reason } };
      case `post ${DETAIL_URL}/unlock`:
        return { status: 200, data: MOT };
      case `post ${DETAIL_URL}/reset-password`:
        return { status: 200, data: { tempPassword: TEMP_PASSWORD } };
      case `delete ${DETAIL_URL}`:
        return { status: 204 };
      case `get ${AUDIT_URL}`:
        return {
          status: 200,
          data: { items: AUDIT_ITEMS, total: AUDIT_ITEMS.length, page: 1, pageSize: 20 },
        };
      case `get ${ORDERS_URL}`:
        return {
          status: 200,
          data: { items: CUSTOMER_ORDERS, total: CUSTOMER_ORDERS.length, page: 1, pageSize: 20 },
        };
      case `get ${USAGE_URL}`:
        return { status: 200, data: USAGE };
      case `get ${LOGINS_URL}`:
        return { status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } };
      case 'get /customers':
        return {
          status: 200,
          data: {
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            counts: {
              ALL: 0,
              ACTIVE: 0,
              TRIAL: 0,
              EXPIRING_SOON: 0,
              EXPIRED: 0,
              PENDING_PAYMENT: 0,
              LOCKED: 0,
            },
          },
        };
      case 'get /plans':
        return { status: 200, data: [] };
      case 'get /staff':
        return { status: 200, data: { items: [], total: 0, page: 1, pageSize: 100 } };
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

async function renderLoaded(api: FakeApi = detailApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp(DETAIL_URL, { me });
  await screen.findByRole('heading', { name: MOT.fullName });
  return api;
}

/** Đường dẫn hiện tại của router (path + query), để test đọc `?tab=`. */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** Như `renderApp`, thêm `LocationProbe` cạnh các route. */
async function renderWithLocation(path: string, api: FakeApi = detailApi()): Promise<FakeApi> {
  useAuthStore.getState().setSession('token-1', ADMIN_ME);
  render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
  await screen.findByRole('heading', { name: MOT.fullName });
  return api;
}

function selectedTab(): string | null {
  return (
    screen.getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')
      ?.textContent ?? null
  );
}

/** Menu gốc của sidebar (menu con, dropdown cũng có role `menu`). */
function sidebar(): HTMLElement {
  const [root] = screen.getAllByRole('menu');
  if (!root) {
    throw new Error('Không thấy sidebar');
  }
  return root;
}

/** Dòng giá trị của một nhãn trong tab Thông tin. */
function infoValue(label: string): string | null | undefined {
  const text = screen.getByText(label, { selector: '.ant-descriptions-item-label > span' });
  return text.closest('th')?.nextElementSibling?.textContent;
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

function type(scope: HTMLElement, label: string, value: string) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

/**
 * Modal (kể cả hộp xác nhận) có tiêu đề `title`. Hộp xác nhận của antd có tiêu đề hai lần (tiêu đề
 * modal ẩn cho trình đọc màn hình và tiêu đề hiển thị), nên lấy phần tử đầu tiên.
 */
async function dialog(title: string): Promise<HTMLElement> {
  const [first] = await screen.findAllByText(title);
  const found = first?.closest<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error(`Không thấy hộp thoại ${title}`);
  }
  return found;
}

/** Mở menu ⋯ ở đầu trang rồi chọn mục `item`. */
async function chooseMore(item: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Thao tác khác' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

/** Mở menu ⋯ ở đầu trang, trả chữ của các mục (của dropdown, không phải sidebar). */
async function moreItems(): Promise<string[]> {
  fireEvent.click(screen.getByRole('button', { name: 'Thao tác khác' }));
  return waitFor(() => {
    const menu = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu',
    );
    if (!menu) {
      throw new Error('Không thấy menu ⋯');
    }
    return within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent ?? '');
  });
}

/** Chọn ngày `value` (`DD/MM/YYYY`) ở ô ngày có nhãn `label` bằng cách gõ rồi Enter. */
function pickDate(scope: HTMLElement, label: string, value: string) {
  const input = within(scope).getByLabelText(label);
  fireEvent.mouseDown(input);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
}

/** Ô `.ant-form-item` chứa ô có nhãn `label` trong `scope`. */
function formItemOf(scope: HTMLElement, label: string): HTMLElement {
  const item = within(scope).getByLabelText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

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
  customerCount: 1,
  monthOrderCount: 0,
  monthRevenue: 0,
};
const BINH: StaffItem = {
  ...AN,
  id: '33333333-3333-4333-8333-333333333333',
  username: 'binh',
  fullName: 'Lê Văn Bình',
  customerCount: 0,
};
/** Khách hết hạn 10/01/2027 23:59:59 giờ VN (Story 2.11 TCCN 1). */
const JAN_10: CustomerDetail = { ...MOT, expiresAt: '2027-01-10T16:59:59.000Z', daysLeft: 38 };

describe('CustomerDetailPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the header, the info tab with creator and owner, the seven tabs and the Khách hàng menu', async () => {
    const api = await renderLoaded();

    expect(callsOf(api, 'get', DETAIL_URL)).toHaveLength(1);
    const header = screen
      .getByRole('heading', { name: MOT.fullName })
      .closest<HTMLElement>('.ant-flex')!.parentElement!;
    expect(within(header).getByText(MOT.code)).toBeInTheDocument();
    expect(within(header).getByText('Đang hoạt động')).toBeInTheDocument();
    expect(within(header).getByText('Hết hạn 03/01/2027 · còn 31 ngày')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Khóa' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Thao tác khác' })).toBeInTheDocument();
    // [Gia hạn] (Story 2.9) là nút chính, đứng trước [Khóa] [⋯] (UX 3.5).
    const renew = within(header).getByRole('button', { name: 'Gia hạn' });
    expect(renew).toHaveClass('ant-btn-primary');
    expect(within(header).getAllByRole('button')[0]).toBe(renew);

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Thông tin',
      'Giao dịch',
      'Thiết bị',
      'Phiên đăng nhập',
      'Lịch sử đăng nhập',
      'Sử dụng',
      'Nhật ký',
    ]);
    expect(
      [
        'Mã',
        'Họ tên',
        'Username',
        'Số điện thoại',
        'Email',
        'Ghi chú',
        'Số máy tối đa',
        'Máy đang dùng',
        'Gói',
        'Người tạo',
        'Người phụ trách',
        'Ngày tạo',
        'Ngày kích hoạt đầu tiên',
        'Đăng nhập cuối',
      ].map((label) => [label, infoValue(label)]),
    ).toEqual([
      ['Mã', 'KH000001'],
      ['Họ tên', 'Nguyễn Văn Một'],
      ['Username', 'khach.mot'],
      ['Số điện thoại', '0901 234 567'],
      ['Email', 'mot@example.com'],
      ['Ghi chú', 'Khách quen'],
      ['Số máy tối đa', '2'],
      ['Máy đang dùng', '1'],
      ['Gói', 'Gói 1 tháng'],
      ['Người tạo', ADMIN_ME.fullName],
      ['Người phụ trách', STAFF_ME.fullName],
      ['Ngày tạo', '01/12/2026 10:00'],
      ['Ngày kích hoạt đầu tiên', '03/12/2026 09:00'],
      ['Đăng nhập cuối', '14/12/2026 10:00'],
    ]);
    expect(screen.getByRole('button', { name: 'Sửa thông tin' })).toBeInTheDocument();

    const customersItem = within(sidebar()).getByText('Khách hàng').closest('li');
    expect(customersItem).toHaveClass('ant-menu-item-selected');
  });

  it('hides the creator and the owner from STAFF', async () => {
    await renderLoaded(
      detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: asStaffDetail(MOT) }) }),
      STAFF_ME,
    );

    expect(screen.getByText('Ngày kích hoạt đầu tiên')).toBeInTheDocument();
    expect(screen.queryByText('Người tạo')).not.toBeInTheDocument();
    expect(screen.queryByText('Người phụ trách')).not.toBeInTheDocument();
  });

  it.each<[string, Partial<CustomerDetail>, string]>([
    [
      'not activated',
      { expiresAt: null, daysLeft: null, status: 'PENDING_PAYMENT' },
      'Chưa kích hoạt',
    ],
    [
      'expiring today',
      { daysLeft: 0, status: 'EXPIRING_SOON' },
      'Hết hạn 03/01/2027 · hết hạn hôm nay',
    ],
    ['overdue', { daysLeft: -2, status: 'EXPIRED' }, 'Hết hạn 03/01/2027 · quá hạn 2 ngày'],
  ])('shows the expiry line of a customer %s', async (_name, patch, text) => {
    await renderLoaded(
      detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: { ...MOT, ...patch } }) }),
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each<[string, Partial<CustomerDetail>, [string, string][]]>([
    [
      'a trial with 3 days left: blue Dùng thử (TCCN 3)',
      { status: 'TRIAL', daysLeft: 3 },
      [['Dùng thử', 'ant-tag-blue']],
    ],
    [
      'a trial with 1 day left: orange Sắp hết hạn and blue Dùng thử (TCCN 4)',
      { status: 'EXPIRING_SOON', daysLeft: 1 },
      [
        ['Sắp hết hạn', 'ant-tag-orange'],
        ['Dùng thử', 'ant-tag-blue'],
      ],
    ],
  ])('tags the header of %s', async (_name, patch, expected) => {
    const trial: CustomerDetail = {
      ...MOT,
      plan: null,
      isTrial: true,
      firstActivatedAt: null,
      ...patch,
    };
    await renderLoaded(detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: trial }) }));

    const header = screen
      .getByRole('heading', { name: MOT.fullName })
      .closest<HTMLElement>('.ant-flex')!.parentElement!;
    const tags = [...header.querySelectorAll<HTMLElement>('.ant-tag')];
    expect(tags.map((tag) => tag.textContent)).toEqual(expected.map(([text]) => text));
    tags.forEach((tag, i) => expect(tag).toHaveClass(expected[i]![1]));
  });

  it('shows "Không tìm thấy khách hàng." on 404 with a button back to the list', async () => {
    detailApi({ [`get ${DETAIL_URL}`]: () => apiError(404, ErrorCode.NOT_FOUND) });
    renderApp(DETAIL_URL, { me: ADMIN_ME });

    expect(await screen.findByText('Không tìm thấy khách hàng.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Về danh sách khách' }));
    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it('shows a skeleton while loading and an alert on other errors', async () => {
    const api = detailApi({ [`get ${DETAIL_URL}`]: () => new Promise<FakeReply>(() => {}) });
    renderApp(DETAIL_URL, { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', DETAIL_URL)).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
  });

  it('shows the API error when loading fails for another reason', async () => {
    detailApi({ [`get ${DETAIL_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp(DETAIL_URL, { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('edits the info from a 560px drawer and sends only the six editable keys', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Sửa thông tin' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Họ tên')).toHaveValue(MOT.fullName),
    );
    expect(within(drawer()).getByText('Sửa thông tin khách')).toBeInTheDocument();
    expect(document.querySelector('.ant-drawer-content-wrapper')).toHaveStyle({ width: '560px' });
    expect(within(drawer()).getByLabelText('Username')).toHaveValue(MOT.username);
    expect(within(drawer()).getByLabelText('Ghi chú')).toHaveValue(MOT.note);
    type(drawer(), 'Họ tên', 'Nguyễn Văn Một Mới');
    type(drawer(), 'Email', '');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', DETAIL_URL)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', DETAIL_URL)[0]!)).toEqual({
      fullName: 'Nguyễn Văn Một Mới',
      username: MOT.username,
      phone: MOT.phone,
      email: null,
      note: MOT.note,
      maxDevices: MOT.maxDevices,
    });
    expect(await screen.findByText('Đã lưu thông tin khách.')).toBeInTheDocument();
    await waitFor(() => expect(drawerOpen()).toBe(false));
  });

  it('puts USERNAME_TAKEN under the username field and keeps the drawer open', async () => {
    const api = await renderLoaded(
      detailApi({ [`patch ${DETAIL_URL}`]: () => apiError(409, ErrorCode.USERNAME_TAKEN) }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sửa thông tin' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Username')).toHaveValue(MOT.username),
    );
    type(drawer(), 'Username', 'khach.hai');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', DETAIL_URL)).toHaveLength(1));
    const item = within(drawer()).getByLabelText('Username').closest<HTMLElement>('.ant-form-item');
    expect(await within(item!).findByText(ERROR_MESSAGES.USERNAME_TAKEN)).toBeInTheDocument();
    expect(drawerOpen()).toBe(true);
  });

  it('asks for a reason before locking, then sends it', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Khóa' }));
    const modal = await dialog(`Khóa khách ${MOT.fullName}`);
    fireEvent.click(within(modal).getByRole('button', { name: 'Khóa' }));

    expect(await within(modal).findByText('Nhập lý do khóa.')).toBeInTheDocument();
    expect(callsOf(api, 'post', `${DETAIL_URL}/lock`)).toHaveLength(0);

    type(modal, 'Lý do', 'Nợ phí');
    fireEvent.click(within(modal).getByRole('button', { name: 'Khóa' }));

    await waitFor(() => expect(callsOf(api, 'post', `${DETAIL_URL}/lock`)).toHaveLength(1));
    expect(body(callsOf(api, 'post', `${DETAIL_URL}/lock`)[0]!)).toEqual({ reason: 'Nợ phí' });
    expect(await screen.findByText('Đã khóa khách.')).toBeInTheDocument();
  });

  it('shows the lock reason of a locked customer and unlocks after confirming', async () => {
    const api = await renderLoaded(
      detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: LOCKED }) }),
    );

    expect(screen.getByText('Đang bị khóa. Lý do: Nợ phí')).toBeInTheDocument();
    expect(screen.getByText('Bị khóa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Khóa' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mở khóa' }));
    const confirm = await dialog(`Mở khóa khách ${MOT.fullName}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mở khóa' }));

    await waitFor(() => expect(callsOf(api, 'post', `${DETAIL_URL}/unlock`)).toHaveLength(1));
    expect(await screen.findByText('Đã mở khóa khách.')).toBeInTheDocument();
  });

  it('resets the password, shows it once with a copy button and forgets it on close', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const api = await renderLoaded();

    await chooseMore('Reset mật khẩu');
    const confirm = await dialog(`Reset mật khẩu của ${MOT.fullName}?`);
    expect(
      within(confirm).getByText(
        'Mật khẩu cũ hết hiệu lực và mọi phiên phần mềm đang mở bị đăng xuất.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Reset mật khẩu' }));

    const modal = await dialog(`Mật khẩu tạm của ${MOT.fullName}`);
    expect(callsOf(api, 'post', `${DETAIL_URL}/reset-password`)).toHaveLength(1);
    expect(within(modal).getByText(TEMP_PASSWORD)).toBeInTheDocument();
    expect(
      within(modal).getByText(
        'Mật khẩu chỉ hiện một lần. Khách phải đổi mật khẩu khi đăng nhập phần mềm.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(modal).getByRole('button', { name: 'Sao chép' }));
    expect(writeText).toHaveBeenCalledWith(TEMP_PASSWORD);

    const footer = modal.querySelector<HTMLElement>('.ant-modal-footer');
    fireEvent.click(within(footer!).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByText(TEMP_PASSWORD)).not.toBeInTheDocument());
    expect(document.body.innerHTML).not.toContain(TEMP_PASSWORD);
  });

  it('deletes after confirming and goes back to the list', async () => {
    const api = await renderLoaded();

    await chooseMore('Xóa');
    const confirm = await dialog(`Xóa khách ${MOT.fullName}?`);
    expect(
      within(confirm).getByText('Khách không đăng nhập được nữa. Khôi phục được từ Thùng rác.'),
    ).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xóa' }));

    await waitFor(() => expect(callsOf(api, 'delete', DETAIL_URL)).toHaveLength(1));
    expect(await screen.findByText('Đã xóa khách.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
    // Khách vừa xóa không được tải lại (đã 404).
    expect(callsOf(api, 'get', DETAIL_URL)).toHaveLength(1);
  });

  it('does not delete when the confirmation is cancelled', async () => {
    const api = await renderLoaded();

    await chooseMore('Xóa');
    const confirm = await dialog(`Xóa khách ${MOT.fullName}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy' }));

    // Cho các promise (nếu có request thì đã được gửi) chạy hết rồi mới kiểm.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(callsOf(api, 'delete', DETAIL_URL)).toHaveLength(0);
    expect(screen.getByRole('heading', { name: MOT.fullName })).toBeInTheDocument();
  });

  describe('Admin tools (Story 2.11)', () => {
    it('offers Reset mật khẩu, Đặt hạn tùy chỉnh, Chuyển người phụ trách, Xóa in the ⋯ menu to ADMIN', async () => {
      await renderLoaded();

      expect(await moreItems()).toEqual([
        'Reset mật khẩu',
        'Đặt hạn tùy chỉnh',
        'Chuyển người phụ trách',
        'Xóa',
      ]);
    });

    it('gives STAFF neither Đặt hạn tùy chỉnh nor Chuyển người phụ trách, without asking for /staff (TCCN 8)', async () => {
      const api = await renderLoaded(
        detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: asStaffDetail(MOT) }) }),
        STAFF_ME,
      );

      expect(await moreItems()).toEqual(['Reset mật khẩu', 'Xóa']);
      expect(callsOf(api, 'get', '/staff')).toHaveLength(0);
    });

    it('opens Đặt hạn tùy chỉnh on the current expiry, date only, past dates allowed, and needs a reason (TCCN 3)', async () => {
      const api = await renderLoaded(
        detailApi({ [`get ${DETAIL_URL}`]: () => ({ status: 200, data: JAN_10 }) }),
      );

      await chooseMore('Đặt hạn tùy chỉnh');
      const modal = await dialog(`Đặt hạn tùy chỉnh cho ${MOT.fullName}`);
      expect(within(modal).getByLabelText('Ngày hết hạn')).toHaveValue('10/01/2027');
      expect(within(modal).getByText('Hết hạn lúc 23:59:59 ngày 10/01/2027')).toBeInTheDocument();
      // Ô chỉ chọn ngày: bảng chọn không có phần giờ.
      fireEvent.click(within(modal).getByLabelText('Ngày hết hạn'));
      await waitFor(() => expect(document.querySelector('.ant-picker-date-panel')).not.toBeNull());
      expect(document.querySelector('.ant-picker-time-panel')).toBeNull();

      // Ngày đã qua chọn được (không có ngày bị khóa).
      pickDate(modal, 'Ngày hết hạn', '01/01/2020');
      expect(
        await within(modal).findByText('Hết hạn lúc 23:59:59 ngày 01/01/2020'),
      ).toBeInTheDocument();
      pickDate(modal, 'Ngày hết hạn', '15/03/2027');
      expect(
        await within(modal).findByText('Hết hạn lúc 23:59:59 ngày 15/03/2027'),
      ).toBeInTheDocument();

      fireEvent.click(within(modal).getByRole('button', { name: 'Lưu' }));
      expect(
        await within(formItemOf(modal, 'Lý do')).findByText('Nhập lý do.'),
      ).toBeInTheDocument();
      expect(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)).toHaveLength(0);
    });

    it('saves the date and reason in one request, closes and shows the new expiry in the header', async () => {
      let current: CustomerDetail = JAN_10;
      const api = await renderLoaded(
        detailApi({
          [`get ${DETAIL_URL}`]: () => ({ status: 200, data: current }),
          [`post ${DETAIL_URL}/set-expiry`]: () => {
            current = { ...JAN_10, expiresAt: '2027-03-15T16:59:59.000Z', daysLeft: 102 };
            return { status: 200, data: current };
          },
        }),
      );

      await chooseMore('Đặt hạn tùy chỉnh');
      const modal = await dialog(`Đặt hạn tùy chỉnh cho ${MOT.fullName}`);
      pickDate(modal, 'Ngày hết hạn', '15/03/2027');
      type(modal, 'Lý do', '  Bù lỗi  ');
      fireEvent.click(within(modal).getByRole('button', { name: 'Lưu' }));

      await waitFor(() => expect(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)).toHaveLength(1));
      expect(body(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)[0]!)).toEqual({
        expiryDate: '2027-03-15',
        reason: 'Bù lỗi',
      });
      expect(await screen.findByText('Đã đặt hạn mới.')).toBeInTheDocument();
      expect(await screen.findByText('Hết hạn 15/03/2027 · còn 102 ngày')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByText(`Đặt hạn tùy chỉnh cho ${MOT.fullName}`)).not.toBeInTheDocument(),
      );
      expect(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)).toHaveLength(1);
    });

    it('puts a reason error of the API under Lý do and keeps the modal open', async () => {
      const api = await renderLoaded(
        detailApi({
          [`post ${DETAIL_URL}/set-expiry`]: () => ({
            status: 400,
            data: {
              error: {
                code: ErrorCode.VALIDATION_ERROR,
                message: ERROR_MESSAGES.VALIDATION_ERROR,
                details: { fields: [{ field: 'reason', message: 'Lý do tối đa 500 ký tự.' }] },
              },
            },
          }),
        }),
      );

      await chooseMore('Đặt hạn tùy chỉnh');
      const modal = await dialog(`Đặt hạn tùy chỉnh cho ${MOT.fullName}`);
      type(modal, 'Lý do', 'Bù lỗi');
      fireEvent.click(within(modal).getByRole('button', { name: 'Lưu' }));

      await waitFor(() => expect(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)).toHaveLength(1));
      // Ngày điền sẵn là hạn hiện tại (03/01/2027).
      expect(body(callsOf(api, 'post', `${DETAIL_URL}/set-expiry`)[0]!)).toEqual({
        expiryDate: '2027-01-03',
        reason: 'Bù lỗi',
      });
      expect(
        await within(formItemOf(modal, 'Lý do')).findByText('Lý do tối đa 500 ký tự.'),
      ).toBeInTheDocument();
      expect(screen.getByText(`Đặt hạn tùy chỉnh cho ${MOT.fullName}`)).toBeInTheDocument();
      expect(screen.queryByText('Đã đặt hạn mới.')).not.toBeInTheDocument();
    });

    it('transfers only this customer from Chuyển người phụ trách', async () => {
      const api = await renderLoaded(
        detailApi({
          'get /staff': () => ({
            status: 200,
            data: { items: [AN, BINH], total: 2, page: 1, pageSize: 100 },
          }),
          'post /customers/transfer-owner': () => ({ status: 200, data: { transferred: 1 } }),
        }),
      );

      await chooseMore('Chuyển người phụ trách');
      const modal = await dialog(`Chuyển người phụ trách của ${MOT.fullName}`);
      fireEvent.mouseDown(within(modal).getByLabelText('Nhân viên nhận'));
      const option = await waitFor(() => {
        const found = document.querySelector<HTMLElement>(
          '.ant-select-item-option[title="Lê Văn Bình (binh)"]',
        );
        if (!found) {
          throw new Error('Không thấy Lê Văn Bình');
        }
        return found;
      });
      fireEvent.click(option);
      fireEvent.click(within(modal).getByRole('button', { name: 'Chuyển' }));

      await waitFor(() =>
        expect(callsOf(api, 'post', '/customers/transfer-owner')).toHaveLength(1),
      );
      expect(body(callsOf(api, 'post', '/customers/transfer-owner')[0]!)).toEqual({
        customerIds: [MOT.id],
        toStaffId: BINH.id,
      });
      expect(await screen.findByText('Đã chuyển người phụ trách.')).toBeInTheDocument();
      // Chi tiết được tải lại (người phụ trách mới).
      await waitFor(() => expect(callsOf(api, 'get', DETAIL_URL).length).toBeGreaterThan(1));
    });
  });

  it('loads the audit tab only when opened, with Vietnamese action labels and a before / after table', async () => {
    const api = await renderLoaded();

    // Mỗi tab chỉ gọi API của mình khi được chọn (bỏ qua request của chuông thông báo trên
    // header). Lịch sử đăng nhập (Story 6.6): customer-logins-tab.test.tsx; Thiết bị, Phiên đăng
    // nhập (Story 3.7): customer-devices-tab.test.tsx; Sử dụng (Story 6.5):
    // customer-usage-tab.test.tsx.
    const pageCalls = () => api.calls.filter((call) => !isNotificationRequest(call));
    const before = pageCalls().length;
    expect(callsOf(api, 'get', LOGINS_URL)).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Lịch sử đăng nhập' }));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Lịch sử đăng nhập' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(await screen.findByText('Khách chưa có lượt đăng nhập nào.')).toBeInTheDocument();
    expect(
      pageCalls()
        .slice(before)
        .map((call) => call.url),
    ).toEqual([LOGINS_URL]);
    expect(callsOf(api, 'get', LOGINS_URL)[0]!.params).toEqual({ page: 1, pageSize: 20 });
    expect(callsOf(api, 'get', USAGE_URL)).toHaveLength(0);
    expect(callsOf(api, 'get', AUDIT_URL)).toHaveLength(0);
    expect(callsOf(api, 'get', ORDERS_URL)).toHaveLength(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký' }));
    await waitFor(() => expect(callsOf(api, 'get', AUDIT_URL)).toHaveLength(1));
    expect(callsOf(api, 'get', AUDIT_URL)[0]!.params).toEqual({ page: 1, pageSize: 20 });

    const lockRow = (await screen.findByText('Khóa khách')).closest<HTMLElement>('tr')!;
    const table = lockRow.closest('table')!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
        .filter(Boolean),
    ).toEqual(['Thời gian', 'Người thực hiện', 'Hành động']);
    expect(within(lockRow).getByText('14/12/2026 10:00')).toBeInTheDocument();
    expect(
      within(lockRow).getByText(`${STAFF_ME.fullName} (${STAFF_ME.username})`),
    ).toBeInTheDocument();
    expect(screen.getByText('Sửa khách')).toBeInTheDocument();

    fireEvent.click(within(lockRow).getByRole('button'));
    const reasonField = await screen.findByText('lockedReason');
    const diff = reasonField.closest('table')!;
    expect(
      within(diff)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Trường', 'Trước', 'Sau']);
    expect(
      within(reasonField.closest('tr')!)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['lockedReason', 'null', 'Nợ phí']);
  });

  describe('tab on the URL (Story 6.5, 6.6)', () => {
    it('opens the usage tab directly from /customers/:id?tab=usage', async () => {
      const api = await renderWithLocation(`${DETAIL_URL}?tab=usage`);

      expect(selectedTab()).toBe('Sử dụng');
      await waitFor(() => expect(callsOf(api, 'get', USAGE_URL)).toHaveLength(1));
      expect(callsOf(api, 'get', USAGE_URL)[0]!.params).toEqual({ days: 30 });
      expect(await screen.findByText('Số phiên')).toBeInTheDocument();
    });

    it('opens the login history tab directly from /customers/:id?tab=logins (Story 6.6)', async () => {
      const api = await renderWithLocation(`${DETAIL_URL}?tab=logins`);

      expect(selectedTab()).toBe('Lịch sử đăng nhập');
      await waitFor(() => expect(callsOf(api, 'get', LOGINS_URL)).toHaveLength(1));
      expect(callsOf(api, 'get', LOGINS_URL)[0]!.params).toEqual({ page: 1, pageSize: 20 });
      expect(await screen.findByText('Khách chưa có lượt đăng nhập nào.')).toBeInTheDocument();
      expect(callsOf(api, 'get', USAGE_URL)).toHaveLength(0);
      expect(callsOf(api, 'get', AUDIT_URL)).toHaveLength(0);
    });

    it('opens the info tab for an unknown or missing tab', async () => {
      const api = await renderWithLocation(`${DETAIL_URL}?tab=khong-co`);

      expect(selectedTab()).toBe('Thông tin');
      expect(infoValue('Mã')).toBe(MOT.code);
      expect(callsOf(api, 'get', USAGE_URL)).toHaveLength(0);
      expect(screen.getByTestId('location')).toHaveTextContent(`${DETAIL_URL}?tab=khong-co`);
    });

    it('writes ?tab=<key> when a tab is chosen, keeping the other parameters', async () => {
      const api = await renderWithLocation(`${DETAIL_URL}?from=list`);
      expect(selectedTab()).toBe('Thông tin');

      fireEvent.click(screen.getByRole('tab', { name: 'Sử dụng' }));
      await waitFor(() =>
        expect(screen.getByTestId('location')).toHaveTextContent(
          `${DETAIL_URL}?from=list&tab=usage`,
        ),
      );
      expect(selectedTab()).toBe('Sử dụng');
      await waitFor(() => expect(callsOf(api, 'get', USAGE_URL)).toHaveLength(1));

      fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký' }));
      await waitFor(() =>
        expect(screen.getByTestId('location')).toHaveTextContent(
          `${DETAIL_URL}?from=list&tab=audit`,
        ),
      );
      await waitFor(() => expect(callsOf(api, 'get', AUDIT_URL)).toHaveLength(1));

      fireEvent.click(screen.getByRole('tab', { name: 'Thông tin' }));
      await waitFor(() =>
        expect(screen.getByTestId('location')).toHaveTextContent(
          `${DETAIL_URL}?from=list&tab=info`,
        ),
      );
      expect(selectedTab()).toBe('Thông tin');
    });
  });

  describe('Giao dịch tab (Story 2.12)', () => {
    /** Dòng của bảng Giao dịch chứa mã chuyển khoản `transferCode`. */
    function orderRow(transferCode: string): HTMLElement {
      const row = screen.getByText(transferCode).closest<HTMLElement>('tr');
      if (!row) {
        throw new Error(`Không thấy dòng ${transferCode}`);
      }
      return row;
    }

    function buttonsOf(row: HTMLElement): string[] {
      return within(row)
        .queryAllByRole('button')
        .map((button) => button.textContent ?? '');
    }

    async function openOrdersTab(api: FakeApi): Promise<void> {
      fireEvent.click(screen.getByRole('tab', { name: 'Giao dịch' }));
      await waitFor(() => expect(callsOf(api, 'get', ORDERS_URL)).toHaveLength(1));
      await screen.findByText(PENDING_ORDER.transferCode);
    }

    it('lists the four orders newest first with every column, VND amounts and VN times (TCCN 1)', async () => {
      const api = await renderLoaded();

      // Chưa mở tab thì chưa gọi API lịch sử giao dịch.
      expect(callsOf(api, 'get', ORDERS_URL)).toHaveLength(0);
      await openOrdersTab(api);
      expect(callsOf(api, 'get', ORDERS_URL)[0]!.params).toEqual({ page: 1, pageSize: 20 });

      const table = orderRow(PENDING_ORDER.transferCode).closest('table')!;
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent),
      ).toEqual([
        'Ngày',
        'Loại',
        'Gói / thời hạn',
        'Giá gốc',
        'Giảm giá',
        'Thực thu',
        'Mã CK',
        'Người tạo',
        'Người xác nhận',
        'Hạn trước → hạn sau',
        'Ảnh biên lai',
        'Trạng thái',
        'Thao tác',
      ]);
      const codes = within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.querySelectorAll('td')[6]?.textContent);
      expect(codes).toEqual(CUSTOMER_ORDERS.map((order) => order.transferCode));

      // Chữ của từng ô; `formatVnd` dùng khoảng trắng không ngắt, đổi về dấu cách để so.
      const cells = (transferCode: string) =>
        [...orderRow(transferCode).querySelectorAll('td')].map((td) =>
          td.textContent?.replace(/\u00a0/g, ' '),
        );
      // Cột Thao tác (cuối) kiểm riêng theo nút.
      expect(cells(COMPLETED_ORDER.transferCode).slice(0, 12)).toEqual([
        '12/12/2026 10:00Thu: 12/12/2026 11:30',
        'Gia hạn',
        'Gói 1 tháng',
        '500.000 ₫',
        '50.000 ₫',
        '450.000 ₫',
        'LIC0DONE2',
        STAFF_ME.fullName,
        ADMIN_ME.fullName,
        '03/01/2027 → 03/02/2027',
        'Có',
        'Hoàn tất',
      ]);
      expect(cells(PENDING_ORDER.transferCode).slice(0, 12)).toEqual([
        '11/12/2026 10:00',
        'Gia hạn',
        'Gói 1 tháng',
        '500.000 ₫',
        '0 ₫',
        '—',
        'LIC0PEND1',
        STAFF_ME.fullName,
        '—',
        '—',
        '—',
        'Chờ thanh toán',
      ]);
      expect(cells(VOIDED_ORDER.transferCode).slice(0, 12)).toEqual([
        '14/12/2026 10:00Thu: 14/12/2026 10:15',
        'Mua mới',
        '15 ngày',
        '120.000 ₫',
        '0 ₫',
        '120.000 ₫',
        'LIC0VOID4',
        STAFF_ME.fullName,
        STAFF_ME.fullName,
        'Chưa kích hoạt → 29/12/2026',
        '—',
        'Đã hủy giao dịch',
      ]);
      expect(cells(CANCELLED_ORDER.transferCode)[11]).toBe('Đã hủy');
    });

    it('shows the buttons of each status, [Hủy giao dịch] only to ADMIN (TCCN 2)', async () => {
      const api = await renderLoaded();
      await openOrdersTab(api);

      expect(buttonsOf(orderRow(PENDING_ORDER.transferCode))).toEqual([
        'Xem QR',
        'Xác nhận đã thu',
        'Hủy đơn',
      ]);
      expect(buttonsOf(orderRow(COMPLETED_ORDER.transferCode))).toEqual([
        'Tải phiếu thu PDF',
        'Hủy giao dịch',
        'Xem ảnh biên lai',
      ]);
      expect(buttonsOf(orderRow(VOIDED_ORDER.transferCode))).toEqual(['Tải phiếu thu PDF']);
      expect(buttonsOf(orderRow(CANCELLED_ORDER.transferCode))).toEqual([]);
    });

    it('hides [Hủy giao dịch] from STAFF', async () => {
      const api = await renderLoaded(detailApi(), STAFF_ME);
      await openOrdersTab(api);

      expect(buttonsOf(orderRow(COMPLETED_ORDER.transferCode))).toEqual([
        'Tải phiếu thu PDF',
        'Xem ảnh biên lai',
      ]);
      expect(buttonsOf(orderRow(PENDING_ORDER.transferCode))).toEqual([
        'Xem QR',
        'Xác nhận đã thu',
        'Hủy đơn',
      ]);
    });

    it('says the customer has no orders yet', async () => {
      await renderLoaded(
        detailApi({
          [`get ${ORDERS_URL}`]: () => ({
            status: 200,
            data: { items: [], total: 0, page: 1, pageSize: 20 },
          }),
        }),
      );

      fireEvent.click(screen.getByRole('tab', { name: 'Giao dịch' }));

      expect(await screen.findByText('Khách chưa có giao dịch nào.')).toBeInTheDocument();
    });

    it('shows the API error when the history fails to load', async () => {
      await renderLoaded(
        detailApi({ [`get ${ORDERS_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) }),
      );

      fireEvent.click(screen.getByRole('tab', { name: 'Giao dịch' }));

      expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    });

    it('cancels a pending order after confirming, then reloads the table and the header (TCCN 2)', async () => {
      const cancelUrl = `/orders/${PENDING_ORDER.id}/cancel`;
      const api = await renderLoaded(
        detailApi({
          [`post ${cancelUrl}`]: () => ({
            status: 200,
            data: { ...PENDING_ORDER, status: 'CANCELLED' },
          }),
        }),
      );
      await openOrdersTab(api);
      const detailCalls = callsOf(api, 'get', DETAIL_URL).length;

      fireEvent.click(
        within(orderRow(PENDING_ORDER.transferCode)).getByRole('button', { name: 'Hủy đơn' }),
      );
      const confirm = await dialog(`Hủy đơn ${PENDING_ORDER.transferCode}?`);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy đơn' }));

      expect(await screen.findByText('Đã hủy đơn.')).toBeInTheDocument();
      expect(callsOf(api, 'post', cancelUrl)).toHaveLength(1);
      await waitFor(() => expect(callsOf(api, 'get', ORDERS_URL)).toHaveLength(2));
      await waitFor(() =>
        expect(callsOf(api, 'get', DETAIL_URL).length).toBeGreaterThan(detailCalls),
      );
    });
  });
});
