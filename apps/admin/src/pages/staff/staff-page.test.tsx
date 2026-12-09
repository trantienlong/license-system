import { ERROR_MESSAGES, ErrorCode, type StaffItem } from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
} from '../../test-utils';
import { formatPercent } from './format-percent';

const AN: StaffItem = {
  id: '33333333-3333-4333-8333-333333333333',
  username: 'an.nguyen',
  fullName: 'Nguyễn Văn An',
  phone: '0901 234 567',
  zalo: '0901234567',
  email: 'an@example.com',
  commissionRate: 10.5,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 2,
  monthOrderCount: 2,
  monthRevenue: 1_250_000,
};
const BINH: StaffItem = {
  ...AN,
  id: '44444444-4444-4444-8444-444444444444',
  username: 'binh',
  fullName: 'Trần Thị Bình',
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 0,
  isActive: false,
  customerCount: 0,
  monthOrderCount: 0,
  monthRevenue: 0,
};
const TEMP_PASSWORD = 'Ab3dEf7hJk9m';
const HAS_CUSTOMERS_TEXT =
  'Nhân viên còn 2 khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `staffApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

function listReply(items: StaffItem[]) {
  return { status: 200, data: { items, total: items.length, page: 1, pageSize: 20 } };
}

function staffApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /staff':
        return listReply([AN, BINH]);
      case 'post /staff':
        return { status: 201, data: { ...BINH, ...body(config) } };
      case `patch /staff/${AN.id}`:
        return { status: 200, data: { ...AN, ...body(config) } };
      case `post /staff/${AN.id}/reset-password`:
        return { status: 200, data: { tempPassword: TEMP_PASSWORD } };
      case `delete /staff/${BINH.id}`:
        return { status: 204 };
      default:
        return { status: 404, data: {} };
    }
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(api: FakeApi = staffApi()): Promise<FakeApi> {
  renderApp('/staff', { me: ADMIN_ME });
  await screen.findByText(AN.fullName);
  return api;
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return row;
}

function drawer(): HTMLElement {
  const found = document.querySelector<HTMLElement>('.ant-drawer-section');
  if (!found) {
    throw new Error('Không thấy Drawer');
  }
  return found;
}

/** Bấm nút `name` trong popover xác nhận đang mở. */
async function confirm(title: string, name: string) {
  const popover = (await screen.findByText(title)).closest<HTMLElement>('.ant-popover');
  if (!popover) {
    throw new Error(`Không thấy hộp xác nhận ${title}`);
  }
  fireEvent.click(within(popover).getByRole('button', { name }));
}

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

describe('StaffPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats the commission rate with a Vietnamese decimal comma', () => {
    expect(formatPercent(10.5)).toBe('10,5%');
    expect(formatPercent(7.25)).toBe('7,25%');
    expect(formatPercent(0)).toBe('0%');
  });

  it('shows every column with the stats, the money and the active switch', async () => {
    await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Nhân viên' })).toBeInTheDocument();
    for (const title of [
      'Họ tên',
      'Tên đăng nhập',
      'SĐT',
      'Kích hoạt',
      'Tỉ lệ HH',
      'Số khách',
      'Số đơn tháng',
      'Doanh thu tháng',
    ]) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }
    const an = rowOf(AN.fullName);
    expect(within(an).getByText('an.nguyen')).toBeInTheDocument();
    expect(within(an).getByText('10,5%')).toBeInTheDocument();
    expect(within(an).getByText('1.250.000 ₫')).toBeInTheDocument();
    expect(within(an).getByRole('switch', { name: `Kích hoạt ${AN.fullName}` })).toBeChecked();
    expect(
      within(rowOf(BINH.fullName)).getByRole('switch', { name: `Kích hoạt ${BINH.fullName}` }),
    ).not.toBeChecked();
  });

  it('shows the empty state with a create button', async () => {
    staffApi({ 'get /staff': () => listReply([]) });
    renderApp('/staff', { me: ADMIN_ME });

    expect(await screen.findByText('Chưa có nhân viên nào. Tạo nhân viên đầu tiên')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Tạo nhân viên' })).toHaveLength(2);
  });

  it('shows the API error when the list fails', async () => {
    staffApi({ 'get /staff': () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/staff', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Chưa có nhân viên nào. Tạo nhân viên đầu tiên'),
    ).not.toBeInTheDocument();
  });

  it('validates the email before sending, then creates with a lowercase username and a null email', async () => {
    const api = await renderLoaded();
    const listCalls = callsOf(api, 'get', '/staff').length;

    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhân viên' }));
    await waitFor(() => expect(drawer()).toBeVisible());
    expect(within(drawer()).getByText('Dùng để nhận link quên mật khẩu.')).toBeInTheDocument();
    type('Họ tên', 'Lê Văn Cường');
    type('Tên đăng nhập', 'An.Nguyen');
    type('Mật khẩu tạm', 'Mat-khau-tam-1');
    type('Email', 'abc');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo nhân viên' }));

    expect(await within(drawer()).findByText('Email không đúng định dạng.')).toBeInTheDocument();
    expect(callsOf(api, 'post', '/staff')).toHaveLength(0);

    type('Email', '');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo nhân viên' }));

    await waitFor(() => expect(callsOf(api, 'post', '/staff')).toHaveLength(1));
    const [create] = callsOf(api, 'post', '/staff');
    expect(body(create!)).toEqual({
      fullName: 'Lê Văn Cường',
      username: 'an.nguyen',
      password: 'Mat-khau-tam-1',
      phone: null,
      zalo: null,
      email: null,
      commissionRate: 0,
      isActive: true,
    });
    expect(await screen.findByText('Đã tạo nhân viên.')).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/staff').length).toBeGreaterThan(listCalls));
  });

  it('puts USERNAME_TAKEN under the username field', async () => {
    const api = await renderLoaded(
      staffApi({ 'post /staff': () => apiError(409, ErrorCode.USERNAME_TAKEN) }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhân viên' }));
    await waitFor(() => expect(drawer()).toBeVisible());
    type('Họ tên', 'Trùng Tên');
    type('Tên đăng nhập', 'an.nguyen');
    type('Mật khẩu tạm', 'Mat-khau-tam-1');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo nhân viên' }));

    await waitFor(() => expect(callsOf(api, 'post', '/staff')).toHaveLength(1));
    const username = within(drawer()).getByLabelText('Tên đăng nhập');
    const item = username.closest<HTMLElement>('.ant-form-item');
    expect(await within(item!).findByText('Tên đăng nhập đã được dùng.')).toBeInTheDocument();
  });

  it('edits a staff with the username read-only and sends the editable fields', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(AN.fullName)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() => expect(within(drawer()).getByLabelText('Họ tên')).toHaveValue(AN.fullName));
    expect(within(drawer()).getByText('Sửa nhân viên')).toBeInTheDocument();
    expect(within(drawer()).getByLabelText('Tên đăng nhập')).toBeDisabled();
    expect(within(drawer()).queryByLabelText('Mật khẩu tạm')).not.toBeInTheDocument();
    type('Họ tên', 'Nguyễn Văn An Mới');
    type('Zalo', '');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', `/staff/${AN.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/staff/${AN.id}`)[0]!)).toEqual({
      fullName: 'Nguyễn Văn An Mới',
      phone: AN.phone,
      zalo: null,
      email: AN.email,
      commissionRate: AN.commissionRate,
    });
    expect(await screen.findByText('Đã lưu nhân viên.')).toBeInTheDocument();
  });

  it('turns a staff off with the switch', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('switch', { name: `Kích hoạt ${AN.fullName}` }));

    await waitFor(() => expect(callsOf(api, 'patch', `/staff/${AN.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/staff/${AN.id}`)[0]!)).toEqual({ isActive: false });
    expect(await screen.findByText('Đã tắt nhân viên.')).toBeInTheDocument();
  });

  it('shows the temporary password once with a copy button and forgets it on close', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(AN.fullName)).getByRole('button', { name: 'Reset mật khẩu' }));
    await confirm(`Reset mật khẩu của ${AN.fullName}?`, 'Reset mật khẩu');

    const modal = (await screen.findByText(`Mật khẩu tạm của ${AN.fullName}`)).closest<HTMLElement>(
      '.ant-modal',
    );
    expect(callsOf(api, 'post', `/staff/${AN.id}/reset-password`)).toHaveLength(1);
    expect(within(modal!).getByText(TEMP_PASSWORD)).toBeInTheDocument();
    expect(
      within(modal!).getByText(
        'Mật khẩu chỉ hiện một lần. Nhân viên phải đổi mật khẩu khi đăng nhập.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(modal!).getByRole('button', { name: 'Sao chép' }));
    expect(writeText).toHaveBeenCalledWith(TEMP_PASSWORD);
    expect(await screen.findByText('Đã sao chép mật khẩu tạm.')).toBeInTheDocument();

    const footer = modal!.querySelector<HTMLElement>('.ant-modal-footer');
    fireEvent.click(within(footer!).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByText(TEMP_PASSWORD)).not.toBeInTheDocument());
    expect(document.body.innerHTML).not.toContain(TEMP_PASSWORD);
  });

  it('explains STAFF_HAS_CUSTOMERS with the customer count', async () => {
    const api = await renderLoaded(
      staffApi({
        [`delete /staff/${AN.id}`]: () => ({
          status: 409,
          data: {
            error: {
              code: ErrorCode.STAFF_HAS_CUSTOMERS,
              message: ERROR_MESSAGES.STAFF_HAS_CUSTOMERS,
              details: { customerCount: 2 },
            },
          },
        }),
      }),
    );

    fireEvent.click(within(rowOf(AN.fullName)).getByRole('button', { name: 'Xóa' }));
    await confirm(`Xóa nhân viên ${AN.fullName}?`, 'Xóa');

    expect(await screen.findByText(HAS_CUSTOMERS_TEXT)).toBeInTheDocument();
    expect(callsOf(api, 'delete', `/staff/${AN.id}`)).toHaveLength(1);
  });

  it('deletes a staff without customers and reloads the table', async () => {
    const api = await renderLoaded();
    const listCalls = callsOf(api, 'get', '/staff').length;

    fireEvent.click(within(rowOf(BINH.fullName)).getByRole('button', { name: 'Xóa' }));
    await confirm(`Xóa nhân viên ${BINH.fullName}?`, 'Xóa');

    expect(await screen.findByText('Đã xóa nhân viên.')).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/staff').length).toBeGreaterThan(listCalls));
  });
});
