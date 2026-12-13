import {
  ErrorCode,
  type AdminMe,
  type CustomerCounts,
  type DashboardStats,
  type NotificationLoginSummary,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAuthStore } from '../auth/auth-store';
import {
  STAFF_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeReply,
} from '../test-utils';

const SUMMARY_URL = '/notifications/login-summary';
const EXPIRING_URL = '/stats/expiring';
const TOKEN = 'login-token';
const TITLE = 'Nhắc gia hạn';
const FORCED_ME: AdminMe = { ...STAFF_ME, mustChangePassword: true };
const COUNTS: CustomerCounts = {
  ALL: 12,
  ACTIVE: 6,
  TRIAL: 1,
  EXPIRING_SOON: 3,
  EXPIRED: 2,
  PENDING_PAYMENT: 1,
  LOCKED: 0,
};

/** Dashboard (trang `/` sau khi đăng nhập) không có số nào. */
const EMPTY_DASHBOARD: DashboardStats = {
  cards: {
    totalCustomers: 0,
    active: 0,
    trial: 0,
    expiringSoon: 0,
    expired: 0,
    pendingPayment: 0,
    online: 0,
    revenueToday: 0,
    revenueMonth: 0,
    revenuePrevMonth: 0,
    revenueMonthChange: null,
    ordersMonth: 0,
  },
  revenueDays: [],
  revenueMonths: [],
  newCustomerMonths: [],
  loginDays: [],
  planShare: [],
  expiringSoon: [],
  pendingOrders: [],
};

function summaryReply(expiringSoon: number, expired: number): FakeReply {
  const data: NotificationLoginSummary = { expiringSoon, expired };
  return { status: 200, data };
}

interface SummaryApiOptions {
  summary?: FakeReply;
  /** Người dùng mà `GET /auth/me` trả (đổi mật khẩu xong thì thành `STAFF_ME`). */
  me?: AdminMe;
  /** Phản hồi của `POST /auth/refresh` (khôi phục phiên khi tải lại trang). Mặc định 401. */
  refresh?: FakeReply;
}

/**
 * API giả của đăng nhập, khung web admin, Dashboard, danh sách khách, Lịch hết hạn và
 * `login-summary`.
 */
function summaryApi({
  summary = summaryReply(3, 1),
  me = STAFF_ME,
  refresh = apiError(401, ErrorCode.UNAUTHORIZED),
}: SummaryApiOptions = {}): FakeApi {
  let currentMe = me;
  return mockApi((config) => {
    switch (config.url) {
      case '/auth/login':
        return { status: 200, data: { accessToken: TOKEN, expiresIn: 900 } };
      case '/auth/me':
        return { status: 200, data: currentMe };
      case '/auth/refresh':
        return refresh;
      case '/auth/logout':
        return { status: 204 };
      case '/auth/change-password':
        currentMe = { ...currentMe, mustChangePassword: false };
        return { status: 200, data: currentMe };
      case '/auth/forgot-password/status':
        return { status: 200, data: { enabled: false } };
      case SUMMARY_URL:
        return summary;
      case '/notifications/unread-count':
        return { status: 200, data: { unread: 0 } };
      case '/settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays: 2 },
          },
        };
      case '/customers': {
        const { page, pageSize } = config.params as { page: number; pageSize: number };
        return { status: 200, data: { items: [], total: 0, page, pageSize, counts: COUNTS } };
      }
      case EXPIRING_URL: {
        const { page, pageSize } = config.params as { page: number; pageSize: number };
        return { status: 200, data: { items: [], total: 0, page, pageSize } };
      }
      case '/stats/dashboard':
        return { status: 200, data: EMPTY_DASHBOARD };
      default:
        return { status: 404, data: {} };
    }
  });
}

function logIn(username = 'an', password = 'Mật khẩu 1') {
  fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}

function logOut() {
  fireEvent.click(screen.getByRole('button', { name: `${STAFF_ME.fullName} ▾` }));
  return screen.findByText('Đăng xuất').then((item) => fireEvent.click(item));
}

/**
 * Modal tóm tắt (tìm theo tiêu đề: trong jsdom `aria-labelledby` của Modal là `test-id`, trùng id của
 * phần tử khác trên trang Khách hàng, nên không tìm theo tên của role `dialog` được).
 */
function querySummary(): HTMLElement | null {
  return (
    screen
      .queryAllByText(TITLE)
      .map((title) => title.closest<HTMLElement>('.ant-modal'))
      .find((modal) => modal !== null) ?? null
  );
}

function findSummary(): Promise<HTMLElement> {
  return waitFor(() => {
    const modal = querySummary();
    if (!modal) {
      throw new Error(`Không thấy hộp thoại ${TITLE}`);
    }
    return modal;
  });
}

/** Chữ của các nút ở chân Modal, theo thứ tự. */
function footerButtons(modal: HTMLElement): string[] {
  return [...modal.querySelectorAll('.ant-modal-footer button')].map(
    (button) => button.textContent ?? '',
  );
}

/** Tham số của request `GET /stats/expiring` gần nhất, bỏ giá trị `undefined` (axios không gửi). */
function lastExpiringParams(api: FakeApi): Record<string, unknown> | undefined {
  const calls = api.callsTo(EXPIRING_URL);
  const params = calls[calls.length - 1]?.params as Record<string, unknown> | undefined;
  return params && Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
}

/** Chữ của tab đang chọn trên trang Lịch hết hạn. */
function activeTab(): string | undefined {
  return (
    screen.queryAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')
      ?.textContent ?? undefined
  );
}

/** Chờ một nhịp để request (nếu có) tới adapter. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

describe('LoginSummaryModal', () => {
  it('shows the summary once after logging in at /login, and again after logging out and in (TCCN 2)', async () => {
    const api = summaryApi();
    renderApp('/login');

    logIn();

    const modal = await findSummary();
    expect(modal).toHaveAttribute('role', 'dialog');
    expect(modal).toHaveTextContent(
      '3 tài khoản sắp hết hạn trong 2 ngày · 1 tài khoản đã hết hạn',
    );
    expect(footerButtons(modal)).toEqual(['Xem danh sách', 'Để sau']);
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();

    fireEvent.click(within(modal).getByRole('button', { name: 'Để sau' }));
    await waitFor(() => expect(querySummary()).not.toBeInTheDocument());
    expect(useAuthStore.getState().loginSummaryPending).toBe(false);

    // Chuyển trang: không hiện lại, không gọi lại.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đơn hàng' }));
    expect(await screen.findByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    await settle();
    expect(querySummary()).not.toBeInTheDocument();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(1);

    // Đăng xuất rồi đăng nhập lại: hiện lại, số được tải lại.
    await logOut();
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    logIn();

    expect(await findSummary()).toHaveTextContent(
      '3 tài khoản sắp hết hạn trong 2 ngày · 1 tài khoản đã hết hạn',
    );
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(2);
  });

  it('closes with the X button like [Để sau]', async () => {
    summaryApi();
    renderApp('/login');
    logIn();
    const modal = await findSummary();

    const close = modal.querySelector<HTMLElement>('.ant-modal-close');
    expect(close).not.toBeNull();
    fireEvent.click(close!);

    await waitFor(() => expect(querySummary()).not.toBeInTheDocument());
    expect(useAuthStore.getState().loginSummaryPending).toBe(false);
  });

  it('neither shows nor loads the summary when the session is restored on reload', async () => {
    const api = summaryApi({
      refresh: { status: 200, data: { accessToken: TOKEN, expiresIn: 900 } },
    });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(api.callsTo('/auth/me')).toHaveLength(1);
    await settle();
    expect(querySummary()).not.toBeInTheDocument();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(0);
  });

  it('neither shows nor loads the summary for a session that already exists', async () => {
    const api = summaryApi();
    renderApp('/', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await settle();
    expect(querySummary()).not.toBeInTheDocument();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(0);
  });

  it('shows nothing when there is nothing to remind, and does not ask again (TCCN 3)', async () => {
    const api = summaryApi({ summary: summaryReply(0, 0) });
    renderApp('/login');

    logIn();

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(SUMMARY_URL)).toHaveLength(1));
    await waitFor(() => expect(useAuthStore.getState().loginSummaryPending).toBe(false));
    expect(querySummary()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Đơn hàng' }));
    expect(await screen.findByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    await settle();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(1);
  });

  it('writes only the expired part when nothing expires soon (TCCN 3)', async () => {
    summaryApi({ summary: summaryReply(0, 2) });
    renderApp('/login');

    logIn();

    const modal = await findSummary();
    expect(modal.querySelector('.ant-modal-body')).toHaveTextContent(/^2 tài khoản đã hết hạn$/);
  });

  it('writes only the expiring part when nothing has expired', async () => {
    summaryApi({ summary: summaryReply(4, 0) });
    renderApp('/login');

    logIn();

    const modal = await findSummary();
    expect(modal.querySelector('.ant-modal-body')).toHaveTextContent(
      /^4 tài khoản sắp hết hạn trong 2 ngày$/,
    );
  });

  it('ignores a failed summary silently', async () => {
    const api = summaryApi({ summary: apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/login');

    logIn();

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(SUMMARY_URL)).toHaveLength(1));
    await waitFor(() => expect(useAuthStore.getState().loginSummaryPending).toBe(false));
    expect(querySummary()).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('[Xem danh sách] (TCCN 4; Story 6.4 TCCN 5)', () => {
    it('opens the Trong 2 ngày tab of Lịch hết hạn when some expire soon', async () => {
      const api = summaryApi();
      renderApp('/login');
      logIn();
      const modal = await findSummary();

      fireEvent.click(within(modal).getByRole('button', { name: 'Xem danh sách' }));

      expect(await screen.findByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
      await waitFor(() => expect(querySummary()).not.toBeInTheDocument());
      await waitFor(() => expect(activeTab()).toBe('Trong 2 ngày'));
      await waitFor(() =>
        expect(lastExpiringParams(api)).toEqual({ range: 'warn', page: 1, pageSize: 20 }),
      );
      expect(api.callsTo(EXPIRING_URL)).toHaveLength(1);
      // Không còn mở Danh sách khách đã lọc.
      expect(api.callsTo('/customers')).toHaveLength(0);
      expect(useAuthStore.getState().loginSummaryPending).toBe(false);
    });

    it('opens the Đã hết hạn chưa gia hạn tab when only expired ones remain', async () => {
      const api = summaryApi({ summary: summaryReply(0, 2) });
      renderApp('/login');
      logIn();
      const modal = await findSummary();

      fireEvent.click(within(modal).getByRole('button', { name: 'Xem danh sách' }));

      expect(await screen.findByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
      await waitFor(() => expect(activeTab()).toBe('Đã hết hạn chưa gia hạn'));
      await waitFor(() =>
        expect(lastExpiringParams(api)).toEqual({ range: 'expired', page: 1, pageSize: 20 }),
      );
      expect(querySummary()).not.toBeInTheDocument();
      expect(api.callsTo('/customers')).toHaveLength(0);
    });

    it('switches the tab of Lịch hết hạn that is already open after logging in from it', async () => {
      const api = summaryApi();
      renderApp('/expiry');

      // Không có phiên: về /login (nhớ /expiry), đăng nhập xong quay lại tab Hôm nay.
      expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
      logIn();
      expect(await screen.findByRole('heading', { name: 'Lịch hết hạn' })).toBeInTheDocument();
      const modal = await findSummary();
      await waitFor(() =>
        expect(lastExpiringParams(api)).toEqual({ range: 'today', page: 1, pageSize: 20 }),
      );
      expect(activeTab()).toBe('Hôm nay');

      fireEvent.click(within(modal).getByRole('button', { name: 'Xem danh sách' }));

      await waitFor(() =>
        expect(lastExpiringParams(api)).toEqual({ range: 'warn', page: 1, pageSize: 20 }),
      );
      await waitFor(() => expect(activeTab()).toBe('Trong 2 ngày'));
      expect(querySummary()).not.toBeInTheDocument();
      expect(api.callsTo('/customers')).toHaveLength(0);
    });
  });

  it('waits for the forced password change, then shows the summary once in the shell (TCCN 5)', async () => {
    const api = summaryApi({ me: FORCED_ME });
    renderApp('/login');

    logIn('an', 'Tam-123456');

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    await settle();
    expect(querySummary()).not.toBeInTheDocument();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
      target: { value: 'Tam-123456' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), {
      target: { value: 'mat-khau-moi-1' },
    });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
      target: { value: 'mat-khau-moi-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    const modal = await findSummary();
    expect(modal).toHaveTextContent(
      '3 tài khoản sắp hết hạn trong 2 ngày · 1 tài khoản đã hết hạn',
    );
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(1);

    fireEvent.click(within(modal).getByRole('button', { name: 'Để sau' }));
    await waitFor(() => expect(querySummary()).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đơn hàng' }));
    expect(await screen.findByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    await settle();
    expect(querySummary()).not.toBeInTheDocument();
    expect(api.callsTo(SUMMARY_URL)).toHaveLength(1);
  });
});
