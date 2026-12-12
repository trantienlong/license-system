import {
  NotificationEvent,
  type NotificationItem,
  type NotificationType,
} from '@license-system/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../auth/auth-store';
import {
  ADMIN_ME,
  STAFF_ME,
  fakeSockets,
  latestSocket,
  mockApi,
  renderApp,
  type FakeApi,
} from '../test-utils';

const CUSTOMER_ID = '8b3e0000-0000-4000-8000-000000000001';
const MINUTE = 60_000;

/** Icon (aria-label của `@ant-design/icons`) theo loại. */
const ICON_LABELS: Record<NotificationType, string> = {
  EXPIRING_SOON: 'clock-circle',
  EXPIRED: 'exclamation-circle',
  ORDER_COMPLETED_BY_STAFF: 'check-circle',
  ORDER_PENDING_LONG: 'hourglass',
  SYSTEM: 'info-circle',
};
const TYPES = Object.keys(ICON_LABELS) as NotificationType[];

/** Thông báo thứ `n` (0 là mới nhất, tạo `5 + n` phút trước). Mục 0, 1, 2 chưa đọc. */
function item(n: number, overrides: Partial<NotificationItem> = {}): NotificationItem {
  const createdAt = new Date(Date.now() - (5 + n) * MINUTE).toISOString();
  return {
    id: `7a2d0000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
    type: TYPES[n % TYPES.length]!,
    title: `Tiêu đề ${n}`,
    body: `Nội dung ${n}`,
    customerId: n % 2 === 0 ? CUSTOMER_ID : null,
    orderId: null,
    customer: n % 2 === 0 ? { id: CUSTOMER_ID, code: 'KH000001', fullName: 'Khách Một' } : null,
    readAt: n < 3 ? null : createdAt,
    createdAt,
    ...overrides,
  };
}

/** API giả của chuông: 3 chưa đọc, 10 mục mới nhất (tổng 12). Đánh dấu đã đọc giảm số. */
function bellApi(): FakeApi {
  let unread = 3;
  const items = Array.from({ length: 10 }, (_, n) => item(n));
  return mockApi((config) => {
    const url = config.url ?? '';
    if (url === '/notifications/unread-count') {
      return { status: 200, data: { unread } };
    }
    if (url === '/notifications') {
      return { status: 200, data: { items, total: 12, page: 1, pageSize: 10 } };
    }
    if (config.method === 'post' && url === '/notifications/read-all') {
      unread = 0;
      return { status: 200, data: { unread } };
    }
    if (config.method === 'post' && /^\/notifications\/[^/]+\/read$/.test(url)) {
      unread -= 1;
      return { status: 200, data: { unread } };
    }
    return { status: 404, data: {} };
  });
}

/** Số trên badge của chuông; null khi không có badge (0 chưa đọc). */
function badgeCount(): string | null {
  const bell = screen.getByRole('button', { name: 'Thông báo' });
  return bell.querySelector('.ant-badge-count')?.getAttribute('title') ?? null;
}

async function openBell(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }));
  const panel = await screen.findByRole('dialog', { name: 'Thông báo' });
  await waitFor(() => expect(rows(panel)).toHaveLength(10));
  return panel;
}

function rows(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>('[data-notification-id]')];
}

function rowOf(panel: HTMLElement, n: number): HTMLElement {
  const row = rows(panel).find((element) => element.dataset.notificationId === item(n).id);
  if (!row) {
    throw new Error(`Không thấy mục ${n}`);
  }
  return row;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('NotificationBell', () => {
  it('shows the unread count and the 10 latest notifications in a 360px dropdown', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });

    await waitFor(() => expect(badgeCount()).toBe('3'));
    const panel = await openBell();

    expect(panel).toHaveStyle({ width: '360px' });
    expect(api.callsTo('/notifications')[0]?.params).toEqual({ page: 1, pageSize: 10 });
    const first = rowOf(panel, 0);
    expect(within(first).getByText('Tiêu đề 0')).toBeInTheDocument();
    expect(within(first).getByText('Nội dung 0')).toBeInTheDocument();
    expect(within(first).getByText('5 phút trước')).toBeInTheDocument();
    for (const [n, type] of TYPES.entries()) {
      expect(
        within(rowOf(panel, n)).getByRole('img', { name: ICON_LABELS[type] }),
      ).toBeInTheDocument();
    }
    // Mục chưa đọc nền nhạt, mục đã đọc nền trong suốt.
    expect(rowOf(panel, 2).style.backgroundColor).not.toMatch(/^(transparent)?$/);
    expect(rowOf(panel, 3).style.backgroundColor).toBe('transparent');
    expect(within(panel).getByRole('button', { name: 'Đọc tất cả' })).toBeEnabled();
    expect(within(panel).getByRole('button', { name: 'Xem tất cả' })).toBeEnabled();
  });

  it('marks an item read and opens its customer, the badge going down by one', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });
    await waitFor(() => expect(badgeCount()).toBe('3'));
    const panel = await openBell();

    fireEvent.click(rowOf(panel, 0));

    await waitFor(() => expect(api.callsTo(`/customers/${CUSTOMER_ID}`)).toHaveLength(1));
    expect(api.callsTo(`/notifications/${item(0).id}/read`)).toHaveLength(1);
    expect(api.callsTo(`/notifications/${item(0).id}/read`)[0]?.method).toBe('post');
    await waitFor(() => expect(badgeCount()).toBe('2'));
    expect(screen.queryByRole('heading', { name: 'Đơn hàng' })).not.toBeInTheDocument();
  });

  it('only marks read an item without a customer, staying on the page', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });
    const panel = await openBell();

    fireEvent.click(rowOf(panel, 1));

    await waitFor(() => expect(badgeCount()).toBe('2'));
    expect(api.callsTo(`/notifications/${item(1).id}/read`)).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Đơn hàng' })).toBeInTheDocument();
    expect(api.calls.some((call) => call.url?.startsWith('/customers'))).toBe(false);
  });

  it('opens the customer of a read item without marking it again', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });
    const panel = await openBell();

    fireEvent.click(rowOf(panel, 4));

    await waitFor(() => expect(api.callsTo(`/customers/${CUSTOMER_ID}`)).toHaveLength(1));
    expect(api.calls.filter((call) => call.method === 'post')).toEqual([]);
  });

  it('brings the badge to 0 with [Đọc tất cả]', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });
    await waitFor(() => expect(badgeCount()).toBe('3'));
    const panel = await openBell();

    fireEvent.click(within(panel).getByRole('button', { name: 'Đọc tất cả' }));

    await waitFor(() => expect(badgeCount()).toBeNull());
    expect(api.callsTo('/notifications/read-all')).toHaveLength(1);
  });

  it('opens the "Tất cả thông báo" page with [Xem tất cả]', async () => {
    const api = bellApi();
    renderApp('/orders', { me: ADMIN_ME });
    const panel = await openBell();

    fireEvent.click(within(panel).getByRole('button', { name: 'Xem tất cả' }));

    expect(await screen.findByRole('heading', { name: 'Tất cả thông báo' })).toBeInTheDocument();
    // Trang thật của Story 5.3 (không còn trang giữ chỗ): tải trang 1 với 20 dòng.
    expect(screen.queryByText('Trang đang được xây dựng.')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(api.callsTo('/notifications').map((call) => call.params)).toContainEqual({
        page: 1,
        pageSize: 20,
      }),
    );
  });

  it('shows "Chưa có thông báo nào" when there is none', async () => {
    // Chỉ trả lời API của chuông; trang `/orders` (Story 2.12) nhận 404 cho các API của nó.
    mockApi((config) => {
      if (config.url === '/notifications') {
        return { status: 200, data: { items: [], total: 0, page: 1, pageSize: 10 } };
      }
      if (config.url === '/notifications/unread-count') {
        return { status: 200, data: { unread: 0 } };
      }
      return { status: 404, data: {} };
    });
    renderApp('/orders', { me: STAFF_ME });

    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }));

    expect(await screen.findByText('Chưa có thông báo nào')).toBeInTheDocument();
    expect(badgeCount()).toBeNull();
    expect(screen.getByRole('button', { name: 'Đọc tất cả' })).toBeDisabled();
  });
});

describe('NotificationBell toast', () => {
  it('shows a top-right toast for notification:new and follows notification:count', async () => {
    const api = bellApi();
    renderApp('/orders', { me: STAFF_ME });
    await waitFor(() => expect(badgeCount()).toBe('3'));
    const socket = latestSocket();
    const fresh = item(0, { id: '7a2d0000-0000-4000-8000-0000000000aa', title: 'Đơn mới' });

    act(() => socket.serverEmit(NotificationEvent.NEW, { notification: fresh }));
    const notice = (await screen.findByText('Đơn mới')).closest<HTMLElement>(
      '.ant-notification-notice',
    );
    expect(notice).not.toBeNull();
    expect(within(notice!).getByText(fresh.body)).toBeInTheDocument();
    expect(notice!.closest('.ant-notification-topRight')).not.toBeNull();
    // Không tự cộng: badge giữ 3 tới khi có notification:count.
    expect(badgeCount()).toBe('3');
    act(() => socket.serverEmit(NotificationEvent.COUNT, { unread: 4 }));
    await waitFor(() => expect(badgeCount()).toBe('4'));

    fireEvent.click(notice!);

    await waitFor(() => expect(api.callsTo(`/customers/${CUSTOMER_ID}`)).toHaveLength(1));
    expect(api.callsTo(`/notifications/${fresh.id}/read`)).toHaveLength(1);
  });

  it('closes the toast by itself after 8 seconds', async () => {
    bellApi();
    renderApp('/orders', { me: STAFF_ME });
    await waitFor(() => expect(badgeCount()).toBe('3'));
    const socket = latestSocket();
    vi.useFakeTimers();
    /** Toast đang đóng: antd thêm class `leave` (jsdom không chạy hết hiệu ứng nên phần tử còn lại). */
    const closing = () =>
      screen
        .getByText('Tiêu đề 1')
        .closest('.ant-notification-notice')
        ?.classList.contains('ant-notification-fade-leave');

    act(() => socket.serverEmit(NotificationEvent.NEW, { notification: item(1) }));
    await act(() => vi.advanceTimersByTimeAsync(7_900));
    expect(closing()).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(200));

    expect(closing()).toBe(true);
  });
});

describe('NotificationBell socket lifetime', () => {
  it('opens one socket inside the layout and closes it on logout', async () => {
    mockApi((config) => {
      if (config.url === '/auth/logout') {
        return { status: 204 };
      }
      if (config.url === '/notifications/unread-count') {
        return { status: 200, data: { unread: 0 } };
      }
      return { status: 404, data: {} };
    });
    renderApp('/orders', { me: STAFF_ME });
    expect(fakeSockets).toHaveLength(1);
    const socket = latestSocket();

    fireEvent.click(screen.getByRole('button', { name: `${STAFF_ME.fullName} ▾` }));
    fireEvent.click(await screen.findByText('Đăng xuất'));

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(socket.disconnectCalls).toBe(1);
    expect(socket.listenerCount()).toBe(0);
    expect(fakeSockets).toHaveLength(1);
  });

  it('opens no socket while the user must change the password', async () => {
    mockApi(() => ({ status: 200, data: {} }));
    renderApp('/', { me: { ...STAFF_ME, mustChangePassword: true } });

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(fakeSockets).toHaveLength(0);
  });

  it('closes the socket when the session ends', async () => {
    mockApi(() => ({ status: 200, data: { unread: 0 } }));
    renderApp('/orders', { me: STAFF_ME });
    const socket = latestSocket();

    act(() => useAuthStore.getState().clear());

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(socket.disconnectCalls).toBe(1);
  });
});
