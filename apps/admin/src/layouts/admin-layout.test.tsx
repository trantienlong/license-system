import { ErrorCode } from '@license-system/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryClient } from '../api/query-client';
import { useAuthStore } from '../auth/auth-store';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  authHeader,
  isNotificationRequest,
  mockApi,
  renderApp,
} from '../test-utils';

/** Menu gốc của sidebar (menu con mở ra cũng có role `menu`). */
function sidebar(): HTMLElement {
  const [root] = screen.getAllByRole('menu');
  if (!root) {
    throw new Error('Không thấy sidebar');
  }
  return root;
}

function logOut(fullName: string) {
  fireEvent.click(screen.getByRole('button', { name: `${fullName} ▾` }));
  return screen.findByText('Đăng xuất').then((item) => fireEvent.click(item));
}

function openStatsMenu() {
  fireEvent.click(within(sidebar()).getByText('Thống kê'));
}

function menuItem(label: string): HTMLElement {
  const item = within(sidebar()).getByText(label).closest('li');
  if (!item) {
    throw new Error(`Không thấy mục menu ${label}`);
  }
  return item;
}

describe('AdminLayout', () => {
  it('shows the logo, the user name and the page title', () => {
    renderApp('/', { me: ADMIN_ME });

    expect(screen.getByText('License Admin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${ADMIN_ME.fullName} ▾` })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('shows STAFF the main group, Thùng rác and Hoa hồng but no Admin group', () => {
    renderApp('/', { me: STAFF_ME });
    const menu = sidebar();

    for (const label of [
      'Dashboard',
      'Khách hàng',
      'Đơn hàng',
      'Lịch hết hạn',
      'Thống kê',
      'Thông báo app',
      'Thùng rác',
    ]) {
      expect(within(menu).getByText(label)).toBeInTheDocument();
    }
    for (const label of [
      'Admin',
      'Nhân viên',
      'Gói & giá',
      'Mã giảm giá',
      'Phiên bản app',
      'Nhật ký',
      'Cấu hình',
    ]) {
      expect(within(menu).queryByText(label)).not.toBeInTheDocument();
    }
    openStatsMenu();
    expect(within(menu).getByText('Hoa hồng')).toBeInTheDocument();
  });

  it('shows ADMIN the Admin group with every admin page', () => {
    renderApp('/', { me: ADMIN_ME });
    const menu = sidebar();

    expect(within(menu).getByText('Admin')).toHaveClass('ant-menu-item-group-title');
    for (const label of [
      'Nhân viên',
      'Gói & giá',
      'Mã giảm giá',
      'Phiên bản app',
      'Nhật ký',
      'Thùng rác',
      'Cấu hình',
    ]) {
      expect(within(menu).getByText(label)).toBeInTheDocument();
    }
    openStatsMenu();
    expect(within(menu).getByText('Hoa hồng')).toBeInTheDocument();
  });

  it('blocks STAFF from /staff with a 403 result', () => {
    renderApp('/staff', { me: STAFF_ME });

    expect(screen.queryByRole('heading', { name: 'Nhân viên' })).not.toBeInTheDocument();
    expect(screen.getByText('Bạn không có quyền với dữ liệu này.')).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
  });

  it.each(['/plans', '/discounts', '/app-versions', '/audit', '/settings'])(
    'blocks STAFF from the admin page %s',
    (path) => {
      renderApp(path, { me: STAFF_ME });

      expect(screen.getByText('Bạn không có quyền với dữ liệu này.')).toBeInTheDocument();
      expect(screen.queryByText('Trang đang được xây dựng.')).not.toBeInTheDocument();
    },
  );

  it('blocks STAFF from /plans without requesting the plans', async () => {
    const api = mockApi(() => ({ status: 200, data: [] }));
    renderApp('/plans', { me: STAFF_ME });

    expect(screen.getByText('Bạn không có quyền với dữ liệu này.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Gói & giá' })).not.toBeInTheDocument();
    // Trang Gói & giá gọi `GET /plans` ngay khi render: chờ một nhịp để request (nếu có) tới adapter.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.callsTo('/plans')).toEqual([]);
  });

  it.each([
    ['/trash', 'Thùng rác'],
    ['/stats/commission', 'Hoa hồng'],
  ])('lets STAFF open %s', (path, title) => {
    renderApp(path, { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('lets ADMIN open /staff', () => {
    mockApi(() => ({ status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } }));
    renderApp('/staff', { me: ADMIN_ME });

    expect(screen.getByRole('heading', { name: 'Nhân viên' })).toBeInTheDocument();
    expect(screen.queryByText('Bạn không có quyền với dữ liệu này.')).not.toBeInTheDocument();
  });

  it('shows a 404 inside the layout for an unknown path', () => {
    renderApp('/abc', { me: STAFF_ME });

    expect(screen.getByText('Không tìm thấy trang.')).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
  });

  it('selects the menu item of the current page and opens its submenu', () => {
    renderApp('/stats/revenue', { me: ADMIN_ME });

    expect(menuItem('Doanh thu')).toHaveClass('ant-menu-item-selected');
    expect(menuItem('Dashboard')).not.toHaveClass('ant-menu-item-selected');
    expect(screen.getByRole('heading', { name: 'Doanh thu' })).toBeInTheDocument();
  });

  it('navigates when a menu item is clicked', async () => {
    renderApp('/', { me: STAFF_ME });

    fireEvent.click(within(sidebar()).getByText('Đơn hàng'));

    expect(await screen.findByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    expect(menuItem('Đơn hàng')).toHaveClass('ant-menu-item-selected');
  });

  it('puts "Đổi mật khẩu" before "Đăng xuất" in the user menu and opens /change-password', async () => {
    const api = mockApi(() => ({ status: 404, data: {} }));
    // Mọi trang trong khung đã là trang thật (Story 7.1 thay trang giữ chỗ cuối cùng): chỉ đếm request
    // phát sinh sau khi bấm "Đổi mật khẩu".
    renderApp('/trash', { me: STAFF_ME });

    fireEvent.click(screen.getByRole('button', { name: `${STAFF_ME.fullName} ▾` }));
    const item = await screen.findByText('Đổi mật khẩu');
    const labels = [...document.querySelectorAll('.ant-dropdown-menu-item')].map(
      (element) => element.textContent,
    );
    expect(labels).toEqual(['Đổi mật khẩu', 'Đăng xuất']);
    const before = api.calls.length;
    fireEvent.click(item);

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Thùng rác' })).not.toBeInTheDocument();
    expect(screen.queryByText('License Admin')).not.toBeInTheDocument();
    // Bỏ qua request của chuông thông báo (có ở mọi trang trong khung).
    expect(api.calls.slice(before).filter((call) => !isNotificationRequest(call))).toHaveLength(0);
  });

  it.each([
    ['204', { status: 204 }],
    ['an error', apiError(500, ErrorCode.INTERNAL_ERROR)],
  ] as const)(
    'logs out (logout returns %s): POST logout, back to /login, cache cleared',
    async (_name, reply) => {
      queryClient.setQueryData(['customers'], ['cached']);
      const api = mockApi(() => reply);
      renderApp('/customers', { me: ADMIN_ME });

      await logOut(ADMIN_ME.fullName);

      expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
      expect(api.callsTo('/auth/logout')).toHaveLength(1);
      expect(api.callsTo('/auth/logout')[0]?.method).toBe('post');
      expect(useAuthStore.getState()).toMatchObject({
        status: 'anonymous',
        accessToken: null,
        me: null,
        signedOut: true,
      });
      expect(queryClient.getQueryData(['customers'])).toBeUndefined();
    },
  );

  it('logs out to /login without remembering the page, so the next user lands on the Dashboard', async () => {
    const STAFF_TOKEN = 'staff-token';
    const api = mockApi((config) => {
      switch (config.url) {
        case '/auth/logout':
          return { status: 204 };
        case '/auth/login':
          return { status: 200, data: { accessToken: STAFF_TOKEN, expiresIn: 900 } };
        case '/auth/me':
          return authHeader(config) === `Bearer ${STAFF_TOKEN}`
            ? { status: 200, data: STAFF_ME }
            : apiError(401, ErrorCode.UNAUTHORIZED);
        default:
          return { status: 404, data: {} };
      }
    });
    renderApp('/settings', { me: ADMIN_ME });
    expect(screen.getByRole('heading', { name: 'Cấu hình' })).toBeInTheDocument();

    await logOut(ADMIN_ME.fullName);
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'an' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'Mật khẩu 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText(`${STAFF_ME.fullName} ▾`)).toBeInTheDocument();
    expect(screen.queryByText('Bạn không có quyền với dữ liệu này.')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cấu hình' })).not.toBeInTheDocument();
    expect(api.callsTo('/auth/logout')).toHaveLength(1);
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
  });
});
