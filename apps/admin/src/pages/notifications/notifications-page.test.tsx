import type { NotificationItem, NotificationType } from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { http } from '../../api/http';
import { STAFF_ME, mockApi, renderApp, type FakeApi } from '../../test-utils';

const CUSTOMER_ID = '8b3e0000-0000-4000-8000-000000000001';
const MINUTE = 60_000;
const LIST_URL = '/notifications';
const OTHER_TYPES: NotificationType[] = [
  'EXPIRED',
  'ORDER_COMPLETED_BY_STAFF',
  'ORDER_PENDING_LONG',
  'SYSTEM',
];

/**
 * Thông báo thứ `n` (0 là mới nhất, tạo `5 + n` phút trước). 0–9: `EXPIRING_SOON`, 3 chưa đọc
 * (0, 1, 2); 10–24: loại khác, 2 chưa đọc (10, 11). Số chẵn gắn khách.
 */
function item(n: number): NotificationItem {
  const createdAt = new Date(Date.now() - (5 + n) * MINUTE).toISOString();
  const soon = n < 10;
  const unread = soon ? n < 3 : n < 12;
  return {
    id: `7a2d0000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
    type: soon ? 'EXPIRING_SOON' : OTHER_TYPES[n % OTHER_TYPES.length]!,
    title: `Tiêu đề ${n}`,
    body: `Nội dung ${n}`,
    customerId: n % 2 === 0 ? CUSTOMER_ID : null,
    orderId: null,
    customer: n % 2 === 0 ? { id: CUSTOMER_ID, code: 'KH000001', fullName: 'Khách Một' } : null,
    readAt: unread ? null : createdAt,
    createdAt,
  };
}

interface ListParams {
  page: number;
  pageSize: number;
  type?: NotificationType;
  read?: boolean;
}

/** API giả: lọc và phân trang `items` như server; đánh dấu đã đọc cập nhật số chưa đọc. */
function notificationsApi(
  items: NotificationItem[] = Array.from({ length: 25 }, (_, n) => item(n)),
) {
  let all = items;
  const unread = () => all.filter((row) => row.readAt === null).length;
  return mockApi((config) => {
    const url = config.url ?? '';
    if (url === LIST_URL) {
      const { page, pageSize, type, read } = config.params as ListParams;
      const matched = all.filter(
        (row) =>
          (type === undefined || row.type === type) &&
          (read === undefined || (row.readAt !== null) === read),
      );
      const start = (page - 1) * pageSize;
      return {
        status: 200,
        data: {
          items: matched.slice(start, start + pageSize),
          total: matched.length,
          page,
          pageSize,
        },
      };
    }
    if (url === '/notifications/unread-count') {
      return { status: 200, data: { unread: unread() } };
    }
    if (config.method === 'post' && url === '/notifications/read-all') {
      const now = new Date().toISOString();
      all = all.map((row) => ({ ...row, readAt: row.readAt ?? now }));
      return { status: 200, data: { unread: 0 } };
    }
    const markRead = /^\/notifications\/([^/]+)\/read$/.exec(url);
    if (config.method === 'post' && markRead) {
      const now = new Date().toISOString();
      all = all.map((row) =>
        row.id === markRead[1] ? { ...row, readAt: row.readAt ?? now } : row,
      );
      return { status: 200, data: { unread: unread() } };
    }
    return { status: 404, data: {} };
  });
}

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row')];
}

function rowOf(n: number): HTMLElement {
  const row = rows().find((element) => element.dataset.rowKey === item(n).id);
  if (!row) {
    throw new Error(`Không thấy dòng ${n}`);
  }
  return row;
}

function listParams(api: FakeApi): unknown[] {
  return api.callsTo(LIST_URL).map((call) => call.params);
}

/** Số trên badge của chuông; null khi không có badge (0 chưa đọc). */
function badgeCount(): string | null {
  const bell = screen.getByRole('button', { name: 'Thông báo' });
  return bell.querySelector('.ant-badge-count')?.getAttribute('title') ?? null;
}

async function chooseType(label: string) {
  fireEvent.mouseDown(screen.getByLabelText('Loại'));
  const option = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${label}"]`);
    if (!found) {
      throw new Error(`Không thấy mục ${label}`);
    }
    return found;
  });
  fireEvent.click(option);
}

describe('NotificationsPage', () => {
  it('pages and filters by type and read state, sending each filter to the API (TCCN 6)', async () => {
    const api = notificationsApi();
    renderApp('/notifications', { me: STAFF_ME });

    expect(screen.getByRole('heading', { name: 'Tất cả thông báo' })).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(20));
    expect(screen.getByText('25 thông báo')).toBeInTheDocument();
    expect(listParams(api)).toEqual([{ page: 1, pageSize: 20 }]);
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Loại',
      'Nội dung',
      'Khách',
      'Thời gian',
    ]);
    // Icon loại, nội dung (tiêu đề đậm khi chưa đọc), khách, thời gian tương đối.
    const first = rowOf(0);
    expect(within(first).getByRole('img', { name: 'Sắp hết hạn' })).toBeInTheDocument();
    expect(within(first).getByText('Tiêu đề 0').closest('strong')).not.toBeNull();
    expect(within(first).getByText('Nội dung 0')).toBeInTheDocument();
    expect(within(first).getByText('Khách Một (KH000001)')).toBeInTheDocument();
    expect(within(first).getByText('5 phút trước')).toBeInTheDocument();
    expect(within(rowOf(1)).getByText('—')).toBeInTheDocument();
    expect(within(rowOf(3)).getByText('Tiêu đề 3').closest('strong')).toBeNull();
    expect(within(rowOf(12)).getByRole('img', { name: 'Hết hạn' })).toBeInTheDocument();
    expect(
      within(rowOf(10)).getByRole('img', { name: 'Đơn chờ thanh toán lâu' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(listParams(api).at(-1)).toEqual({ page: 2, pageSize: 20 });

    await chooseType('Sắp hết hạn');
    await waitFor(() => expect(rows()).toHaveLength(10));
    expect(listParams(api).at(-1)).toEqual({ page: 1, pageSize: 20, type: 'EXPIRING_SOON' });

    fireEvent.click(screen.getByText('Chưa đọc'));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(listParams(api)).toEqual([
      { page: 1, pageSize: 20 },
      { page: 2, pageSize: 20 },
      { page: 1, pageSize: 20, type: 'EXPIRING_SOON' },
      { page: 1, pageSize: 20, type: 'EXPIRING_SOON', read: false },
    ]);
    // `read` đi trong query string dạng `read=false`, như API nhận.
    expect(http.getUri(api.callsTo(LIST_URL).at(-1))).toBe(
      '/api/admin/notifications?page=1&pageSize=20&type=EXPIRING_SOON&read=false',
    );

    fireEvent.click(screen.getByText('Đã đọc'));
    await waitFor(() => expect(rows()).toHaveLength(7));
    expect(listParams(api).at(-1)).toEqual({
      page: 1,
      pageSize: 20,
      type: 'EXPIRING_SOON',
      read: true,
    });
  });

  it('marks a row read and opens its customer (TCCN 6)', async () => {
    const api = notificationsApi();
    renderApp('/notifications', { me: STAFF_ME });
    await waitFor(() => expect(rows()).toHaveLength(20));
    await waitFor(() => expect(badgeCount()).toBe('5'));

    fireEvent.click(rowOf(0));

    await waitFor(() => expect(api.callsTo(`/customers/${CUSTOMER_ID}`)).toHaveLength(1));
    const marks = api.callsTo(`/notifications/${item(0).id}/read`);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.method).toBe('post');
    expect(screen.queryByRole('heading', { name: 'Tất cả thông báo' })).not.toBeInTheDocument();
    await waitFor(() => expect(badgeCount()).toBe('4'));
  });

  it('only marks read a row without a customer, staying on the page', async () => {
    const api = notificationsApi();
    renderApp('/notifications', { me: STAFF_ME });
    await waitFor(() => expect(rows()).toHaveLength(20));

    fireEvent.click(rowOf(1));

    await waitFor(() => expect(api.callsTo(`/notifications/${item(1).id}/read`)).toHaveLength(1));
    expect(screen.getByRole('heading', { name: 'Tất cả thông báo' })).toBeInTheDocument();
    expect(api.calls.some((call) => call.url?.startsWith('/customers'))).toBe(false);
  });

  it('brings the bell badge to 0 with [Đọc tất cả], then disables it (TCCN 6)', async () => {
    const api = notificationsApi();
    renderApp('/notifications', { me: STAFF_ME });
    await waitFor(() => expect(badgeCount()).toBe('5'));
    const readAll = screen.getByRole('button', { name: 'Đọc tất cả' });
    expect(readAll).toBeEnabled();

    fireEvent.click(readAll);

    await waitFor(() => expect(badgeCount()).toBeNull());
    expect(api.callsTo('/notifications/read-all')).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Đọc tất cả' })).toBeDisabled());
    // Danh sách được tải lại: không còn tiêu đề đậm.
    await waitFor(() =>
      expect(within(rowOf(0)).getByText('Tiêu đề 0').closest('strong')).toBeNull(),
    );
  });

  it('shows "Chưa có thông báo nào" when there is none (TCCN 6)', async () => {
    notificationsApi([]);
    renderApp('/notifications', { me: STAFF_ME });

    expect(await screen.findByText('Chưa có thông báo nào')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đọc tất cả' })).toBeDisabled();
  });

  it('says that nothing matches the filters', async () => {
    notificationsApi([item(3), item(4)]);
    renderApp('/notifications', { me: STAFF_ME });
    await waitFor(() => expect(rows()).toHaveLength(2));

    fireEvent.click(screen.getByText('Chưa đọc'));

    expect(await screen.findByText('Không có thông báo nào khớp bộ lọc.')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có thông báo nào')).not.toBeInTheDocument();
  });

  it('shows the API error without a table', async () => {
    mockApi((config) =>
      config.url === LIST_URL
        ? { status: 500, data: { error: { code: 'INTERNAL_ERROR', message: 'Lỗi', details: {} } } }
        : { status: 200, data: { unread: 0 } },
    );
    renderApp('/notifications', { me: STAFF_ME });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
