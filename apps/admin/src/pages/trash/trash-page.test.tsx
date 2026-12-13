import {
  AdminRole,
  AnnouncementTarget,
  DiscountType,
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type TrashAnnouncementItem,
  type TrashCustomerItem,
  type TrashDiscountItem,
  type TrashItem,
  type TrashPlanItem,
  type TrashStaffItem,
  type TrashType,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { queryClient } from '../../api/query-client';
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

/** Xóa sau (đứng trước). Hạn 03/01/2027 23:59:59 giờ VN. */
const HOA: TrashCustomerItem = {
  id: '88888888-8888-4888-8888-888888888881',
  deletedAt: '2026-12-10T03:00:00.000Z',
  code: 'KH000123',
  fullName: 'Lê Thị Hoa',
  username: 'hoa.le',
  expiresAt: '2027-01-03T16:59:59.000Z',
  owner: { id: STAFF_ME.id, fullName: STAFF_ME.fullName },
};
/** Chưa kích hoạt. */
const NAM: TrashCustomerItem = {
  id: '88888888-8888-4888-8888-888888888882',
  deletedAt: '2026-12-09T03:00:00.000Z',
  code: 'KH000124',
  fullName: 'Phạm Văn Nam',
  username: 'nam.pham',
  expiresAt: null,
  owner: { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName },
};
const TU: TrashStaffItem = {
  id: '99999999-9999-4999-8999-999999999991',
  deletedAt: '2026-12-08T03:00:00.000Z',
  fullName: 'Đỗ Minh Tú',
  username: 'tu.do',
  role: AdminRole.STAFF,
};
const PLAN: TrashPlanItem = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  deletedAt: '2026-12-07T03:00:00.000Z',
  name: 'Gói 3 tháng',
  durationValue: 3,
  durationUnit: 'MONTH',
  price: 1_250_000,
};
const TET: TrashDiscountItem = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  deletedAt: '2026-12-06T03:00:00.000Z',
  code: 'TET2027',
  type: DiscountType.PERCENT,
  value: 15,
};
const GIAM: TrashDiscountItem = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  deletedAt: '2026-12-05T03:00:00.000Z',
  code: 'GIAM50K',
  type: DiscountType.FIXED,
  value: 50_000,
};
/** Nhắm theo một gói đã xóa hẳn, không hết hạn. */
const NOTICE: TrashAnnouncementItem = {
  id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  deletedAt: '2026-12-04T03:00:00.000Z',
  title: 'Bảo trì máy chủ',
  target: AnnouncementTarget.PLAN,
  planName: null,
  startsAt: '2026-12-12T01:00:00.000Z',
  endsAt: null,
};

type Lists = Record<TrashType, TrashItem[]>;

function defaultLists(): Lists {
  return {
    customer: [HOA, NAM],
    staff: [TU],
    plan: [PLAN],
    discount: [TET, GIAM],
    announcement: [NOTICE],
  };
}

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `trashApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

interface TrashApiOptions {
  lists?: Partial<Lists>;
  /** Số dòng báo về trong `total` (mặc định: số phần tử của danh sách). */
  total?: number;
  /** STAFF nhận khách không có khóa `owner`. */
  withoutOwner?: boolean;
  overrides?: Overrides;
}

const RESTORE_OR_PURGE = /^(post|delete) \/trash\/(\w+)\/([^/]+?)(\/restore)?$/;

/**
 * API thùng rác giả có trạng thái: khôi phục hoặc xóa vĩnh viễn thành công thì bỏ bản ghi khỏi
 * danh sách, lần `GET /trash` sau không còn dòng đó.
 */
function trashApi(options: TrashApiOptions = {}): FakeApi {
  const lists: Lists = { ...defaultLists(), ...options.lists };
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = options.overrides?.[key];
    if (override) {
      return override(config);
    }
    if (key === 'get /trash') {
      const params = config.params as { type: TrashType; page: number; pageSize: number };
      const items = lists[params.type].map((item) =>
        options.withoutOwner && 'owner' in item ? { ...item, owner: undefined } : item,
      );
      return {
        status: 200,
        data: {
          items,
          total: options.total ?? items.length,
          page: params.page,
          pageSize: params.pageSize,
        },
      };
    }
    const match = RESTORE_OR_PURGE.exec(key);
    const type = match?.[2] as TrashType | undefined;
    const isRestore = match?.[4] !== undefined;
    if (match && type && lists[type] && (match[1] === 'post') === isRestore) {
      lists[type] = lists[type].filter((item) => item.id !== match[3]);
      return { status: 204 };
    }
    return { status: 404, data: {} };
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

/** Tham số của các request `GET /trash`, theo thứ tự. */
function listParams(api: FakeApi): Record<string, unknown>[] {
  return callsOf(api, 'get', '/trash').map((call) => call.params as Record<string, unknown>);
}

function lastListParams(api: FakeApi): Record<string, unknown> | undefined {
  return listParams(api).at(-1);
}

async function renderLoaded(api: FakeApi = trashApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/trash', { me });
  await screen.findByText(HOA.code, { selector: 'td' });
  return api;
}

async function openTab(label: string): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: label }));
  await waitFor(() =>
    expect(screen.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true'),
  );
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

function skeleton(): Element | null {
  return document.querySelector('.ant-skeleton');
}

/** Chờ một nhịp để các request (nếu có) tới adapter rồi mới kiểm. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

const ACTIONS = 'Khôi phụcXóa vĩnh viễn';
const CUSTOMER_PURGE_CONTENT =
  'Đơn hàng, ảnh biên lai, thiết bị, phiên, lịch sử đăng nhập và sử dụng của khách sẽ mất; ' +
  'doanh thu cũ của khách không còn trong thống kê. Nhật ký vẫn giữ. Không hoàn tác được.';

describe('TrashPage (Story 7.1)', () => {
  it('shows ADMIN five tabs, the customers with every column and both actions on each row (TCCN 9)', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Thùng rác' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Khách hàng',
      'Nhân viên',
      'Gói & giá',
      'Mã giảm giá',
      'Thông báo app',
    ]);
    expect(screen.getByRole('tab', { name: 'Khách hàng' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const hoa = rowOf(HOA.code);
    expect(headersOf(hoa)).toEqual([
      'Mã',
      'Họ tên',
      'Username',
      'Hết hạn',
      'Người phụ trách',
      'Ngày xóa',
      'Thao tác',
    ]);
    expect(cellsOf(hoa)).toEqual([
      'KH000123',
      'Lê Thị Hoa',
      'hoa.le',
      '03/01/2027',
      STAFF_ME.fullName,
      '10/12/2026 10:00',
      ACTIONS,
    ]);
    expect(cellsOf(rowOf(NAM.code))).toEqual([
      'KH000124',
      'Phạm Văn Nam',
      'nam.pham',
      'Chưa kích hoạt',
      ADMIN_ME.fullName,
      '09/12/2026 10:00',
      ACTIONS,
    ]);
    for (const row of [hoa, rowOf(NAM.code)]) {
      expect(within(row).getByRole('button', { name: 'Khôi phục' })).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: 'Xóa vĩnh viễn' })).toHaveClass(
        'ant-btn-dangerous',
      );
    }
    expect(screen.getByText('2 dòng')).toBeInTheDocument();
    // Chỉ tab đang chọn gọi API.
    expect(listParams(api)).toEqual([{ type: 'customer', page: 1, pageSize: 20 }]);
    // Không có nút Xuất Excel trên trang.
    expect(screen.queryByRole('button', { name: 'Xuất Excel' })).not.toBeInTheDocument();
  });

  it.each([
    {
      label: 'Nhân viên',
      type: 'staff',
      first: TU.username,
      headers: ['Họ tên', 'Username', 'Vai trò', 'Ngày xóa', 'Thao tác'],
      rows: [['Đỗ Minh Tú', 'tu.do', 'Nhân viên', '08/12/2026 10:00', ACTIONS]],
    },
    {
      label: 'Gói & giá',
      type: 'plan',
      first: PLAN.name,
      headers: ['Tên', 'Thời hạn', 'Giá', 'Ngày xóa', 'Thao tác'],
      rows: [['Gói 3 tháng', '3 tháng', formatVnd(1_250_000), '07/12/2026 10:00', ACTIONS]],
    },
    {
      label: 'Mã giảm giá',
      type: 'discount',
      first: TET.code,
      headers: ['Mã', 'Loại', 'Giá trị', 'Ngày xóa', 'Thao tác'],
      rows: [
        ['TET2027', 'Phần trăm', '15%', '06/12/2026 10:00', ACTIONS],
        ['GIAM50K', 'Số tiền', formatVnd(50_000), '05/12/2026 10:00', ACTIONS],
      ],
    },
    {
      label: 'Thông báo app',
      type: 'announcement',
      first: NOTICE.title,
      headers: ['Tiêu đề', 'Đối tượng', 'Hiệu lực', 'Ngày xóa', 'Thao tác'],
      rows: [
        [
          'Bảo trì máy chủ',
          'Theo gói: gói đã xóa',
          '12/12/2026 08:00 – Không thời hạn',
          '04/12/2026 10:00',
          ACTIONS,
        ],
      ],
    },
  ])(
    'requests type=$type when the $label tab opens and shows its columns',
    async ({ label, type, first, headers, rows }) => {
      const api = await renderLoaded();

      await openTab(label);
      await screen.findByText(first, { selector: 'td' });
      const row = rowOf(first);

      expect(lastListParams(api)).toEqual({ type, page: 1, pageSize: 20 });
      expect(headersOf(row)).toEqual(headers);
      const body = within(row.closest('table')!).getAllByRole('row').slice(1);
      expect(body.map(cellsOf)).toEqual(rows);
      expect(screen.queryByText(HOA.code, { selector: 'td' })).not.toBeInTheDocument();
    },
  );

  it('shows the discount type labels and the other announcement targets', async () => {
    const owner: TrashAnnouncementItem = {
      ...NOTICE,
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
      title: 'Ưu đãi riêng',
      target: AnnouncementTarget.OWNER,
      endsAt: '2026-12-31T16:59:00.000Z',
    };
    const all: TrashAnnouncementItem = {
      ...NOTICE,
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
      title: 'Phiên bản mới',
      target: AnnouncementTarget.ALL,
    };
    const named: TrashAnnouncementItem = {
      ...NOTICE,
      id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
      title: 'Gói năm',
      planName: 'Gói 1 năm',
    };
    await renderLoaded(trashApi({ lists: { announcement: [owner, all, named] } }));

    await openTab('Thông báo app');
    await screen.findByText(owner.title, { selector: 'td' });

    expect(cellsOf(rowOf(owner.title)).slice(1, 3)).toEqual([
      'Khách của người tạo',
      '12/12/2026 08:00 – 31/12/2026 23:59',
    ]);
    expect(cellsOf(rowOf(all.title))[1]).toBe('Tất cả khách');
    expect(cellsOf(rowOf(named.title))[1]).toBe('Theo gói: Gói 1 năm');
  });

  it('shows STAFF only the customer table: no tabs, no owner column, no [Xóa vĩnh viễn] (TCCN 9)', async () => {
    const api = await renderLoaded(trashApi({ withoutOwner: true }), STAFF_ME);

    expect(screen.getByRole('heading', { name: 'Thùng rác' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    const hoa = rowOf(HOA.code);
    expect(headersOf(hoa)).toEqual(['Mã', 'Họ tên', 'Username', 'Hết hạn', 'Ngày xóa', 'Thao tác']);
    expect(cellsOf(hoa)).toEqual([
      'KH000123',
      'Lê Thị Hoa',
      'hoa.le',
      '03/01/2027',
      '10/12/2026 10:00',
      'Khôi phục',
    ]);
    expect(within(hoa).getByRole('button', { name: 'Khôi phục' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xóa vĩnh viễn' })).not.toBeInTheDocument();
    expect(screen.queryByText('Người phụ trách')).not.toBeInTheDocument();

    await settle();
    expect(listParams(api)).toEqual([{ type: 'customer', page: 1, pageSize: 20 }]);
    // Ngoài chuông thông báo, trang chỉ gọi danh sách khách.
    expect(
      api.calls.filter((call) => !isNotificationRequest(call)).map((call) => call.url),
    ).toEqual(['/trash']);
  });

  it('restores after confirming: POST restore, success message, the row disappears and the related lists reload (TCCN 9)', async () => {
    const customersKey = ['customers', 'list', { page: 1, pageSize: 20 }];
    queryClient.setQueryData(customersKey, { items: [], total: 0, page: 1, pageSize: 20 });
    const notificationsKey = ['notifications', 'list', { page: 1, pageSize: 20 }];
    queryClient.setQueryData(notificationsKey, { items: [], total: 0, page: 1, pageSize: 20 });
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(HOA.code)).getByRole('button', { name: 'Khôi phục' }));
    const confirm = await dialog(`Khôi phục khách ${HOA.code}?`);
    expect(
      within(confirm).getByText(
        'Khách giữ nguyên hạn dùng và thiết bị; phần mềm đang mở phải đăng nhập lại.',
      ),
    ).toBeInTheDocument();
    expect(within(confirm).getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
    const ok = within(confirm).getByRole('button', { name: 'Khôi phục' });
    expect(ok).not.toHaveClass('ant-btn-dangerous');
    const unreadCalls = () =>
      api.calls.filter((call) => call.url === '/notifications/unread-count').length;
    const unreadBefore = unreadCalls();
    fireEvent.click(ok);

    expect(await screen.findByText('Đã khôi phục.')).toBeInTheDocument();
    // Chuông thông báo tải lại số chưa đọc; danh sách thông báo bị đánh dấu cũ (thông báo về khách
    // hiện lại).
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(unreadBefore));
    expect(queryClient.getQueryState(notificationsKey)?.isInvalidated).toBe(true);
    expect(callsOf(api, 'post', `/trash/customer/${HOA.id}/restore`)).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByText(HOA.code, { selector: 'td' })).not.toBeInTheDocument(),
    );
    expect(rowOf(NAM.code)).toBeInTheDocument();
    expect(screen.getByText('1 dòng')).toBeInTheDocument();
    expect(listParams(api)).toHaveLength(2);
    expect(queryClient.getQueryState(customersKey)?.isInvalidated).toBe(true);
  });

  it('sends nothing when the restore is cancelled', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(HOA.code)).getByRole('button', { name: 'Khôi phục' }));
    const confirm = await dialog(`Khôi phục khách ${HOA.code}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Hủy' }));

    await settle();
    expect(api.calls.filter((call) => call.method !== 'get')).toHaveLength(0);
    expect(rowOf(HOA.code)).toBeInTheDocument();
  });

  it.each([
    ['USERNAME_TAKEN', ErrorCode.USERNAME_TAKEN],
    ['NOT_FOUND', ErrorCode.NOT_FOUND],
  ] as const)(
    'shows the server message when the restore fails with %s and keeps the row',
    async (_name, code) => {
      const status = code === ErrorCode.NOT_FOUND ? 404 : 409;
      const api = await renderLoaded(
        trashApi({
          overrides: {
            [`post /trash/customer/${HOA.id}/restore`]: (): FakeReply => apiError(status, code),
          },
        }),
      );

      fireEvent.click(within(rowOf(HOA.code)).getByRole('button', { name: 'Khôi phục' }));
      fireEvent.click(
        within(await dialog(`Khôi phục khách ${HOA.code}?`)).getByRole('button', {
          name: 'Khôi phục',
        }),
      );

      expect(await screen.findByText(ERROR_MESSAGES[code])).toBeInTheDocument();
      expect(screen.queryByText('Đã khôi phục.')).not.toBeInTheDocument();
      expect(callsOf(api, 'post', `/trash/customer/${HOA.id}/restore`)).toHaveLength(1);
      // Lỗi cũng tải lại thùng rác (dòng đã khôi phục nơi khác thì biến mất).
      await waitFor(() => expect(listParams(api)).toHaveLength(2));
      expect(rowOf(HOA.code)).toBeInTheDocument();
    },
  );

  it('purges a customer after a red confirmation naming what is lost (TCCN 9)', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(HOA.code)).getByRole('button', { name: 'Xóa vĩnh viễn' }));
    const confirm = await dialog(`Xóa vĩnh viễn khách ${HOA.code}?`);
    expect(within(confirm).getByText(CUSTOMER_PURGE_CONTENT)).toBeInTheDocument();
    expect(within(confirm).getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
    const ok = within(confirm).getByRole('button', { name: 'Xóa vĩnh viễn' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    expect(callsOf(api, 'delete', `/trash/customer/${HOA.id}`)).toHaveLength(0);
    fireEvent.click(ok);

    expect(await screen.findByText('Đã xóa vĩnh viễn.')).toBeInTheDocument();
    expect(callsOf(api, 'delete', `/trash/customer/${HOA.id}`)).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByText(HOA.code, { selector: 'td' })).not.toBeInTheDocument(),
    );
    expect(rowOf(NAM.code)).toBeInTheDocument();
  });

  it.each([
    {
      label: 'Nhân viên',
      type: 'staff',
      id: TU.id,
      cell: TU.username,
      restoreTitle: `Khôi phục nhân viên ${TU.fullName}?`,
      purgeTitle: `Xóa vĩnh viễn nhân viên ${TU.fullName}?`,
      purgeContent:
        'Tài khoản, phiên đăng nhập và thông báo của nhân viên sẽ mất. Nhật ký vẫn giữ. Không hoàn tác được.',
    },
    {
      label: 'Gói & giá',
      type: 'plan',
      id: PLAN.id,
      cell: PLAN.name,
      restoreTitle: `Khôi phục gói ${PLAN.name}?`,
      purgeTitle: `Xóa vĩnh viễn gói ${PLAN.name}?`,
      purgeContent: 'Gói sẽ mất khỏi hệ thống. Nhật ký vẫn giữ. Không hoàn tác được.',
    },
    {
      label: 'Mã giảm giá',
      type: 'discount',
      id: TET.id,
      cell: TET.code,
      restoreTitle: `Khôi phục mã ${TET.code}?`,
      purgeTitle: `Xóa vĩnh viễn mã ${TET.code}?`,
      purgeContent: 'Mã giảm giá sẽ mất khỏi hệ thống. Nhật ký vẫn giữ. Không hoàn tác được.',
    },
    {
      label: 'Thông báo app',
      type: 'announcement',
      id: NOTICE.id,
      cell: NOTICE.title,
      restoreTitle: `Khôi phục thông báo ${NOTICE.title}?`,
      purgeTitle: `Xóa vĩnh viễn thông báo ${NOTICE.title}?`,
      purgeContent: 'Thông báo sẽ mất khỏi hệ thống. Nhật ký vẫn giữ. Không hoàn tác được.',
    },
  ])(
    'asks before restoring or purging in the $label tab, then sends DELETE /trash/$type/:id',
    async ({ label, type, id, cell, restoreTitle, purgeTitle, purgeContent }) => {
      const api = await renderLoaded();
      await openTab(label);
      await screen.findByText(cell, { selector: 'td' });

      fireEvent.click(within(rowOf(cell)).getByRole('button', { name: 'Khôi phục' }));
      fireEvent.click(within(await dialog(restoreTitle)).getByRole('button', { name: 'Hủy' }));

      fireEvent.click(within(rowOf(cell)).getByRole('button', { name: 'Xóa vĩnh viễn' }));
      const confirm = await dialog(purgeTitle);
      expect(within(confirm).getByText(purgeContent)).toBeInTheDocument();
      const ok = within(confirm).getByRole('button', { name: 'Xóa vĩnh viễn' });
      expect(ok).toHaveClass('ant-btn-dangerous');
      fireEvent.click(ok);

      expect(await screen.findByText('Đã xóa vĩnh viễn.')).toBeInTheDocument();
      expect(callsOf(api, 'delete', `/trash/${type}/${id}`)).toHaveLength(1);
      expect(api.calls.filter((call) => call.method === 'post')).toHaveLength(0);
      await waitFor(() =>
        expect(screen.queryByText(cell, { selector: 'td' })).not.toBeInTheDocument(),
      );
    },
  );

  it('shows the server message when a purge is refused (409 PLAN_HAS_ORDERS) and keeps the row', async () => {
    const api = await renderLoaded(
      trashApi({
        overrides: {
          [`delete /trash/plan/${PLAN.id}`]: () => apiError(409, ErrorCode.PLAN_HAS_ORDERS),
        },
      }),
    );
    await openTab('Gói & giá');
    await screen.findByText(PLAN.name, { selector: 'td' });

    fireEvent.click(within(rowOf(PLAN.name)).getByRole('button', { name: 'Xóa vĩnh viễn' }));
    fireEvent.click(
      within(await dialog(`Xóa vĩnh viễn gói ${PLAN.name}?`)).getByRole('button', {
        name: 'Xóa vĩnh viễn',
      }),
    );

    expect(await screen.findByText(ERROR_MESSAGES.PLAN_HAS_ORDERS)).toBeInTheDocument();
    expect(screen.queryByText('Đã xóa vĩnh viễn.')).not.toBeInTheDocument();
    expect(callsOf(api, 'delete', `/trash/plan/${PLAN.id}`)).toHaveLength(1);
    expect(rowOf(PLAN.name)).toBeInTheDocument();
  });

  it('pages on the server and starts each tab on page 1', async () => {
    const api = await renderLoaded(trashApi({ total: 45 }));
    expect(screen.getByText('45 dòng')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ type: 'customer', page: 2, pageSize: 20 }),
    );

    await openTab('Nhân viên');
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ type: 'staff', page: 1, pageSize: 20 }),
    );
    await screen.findByText(TU.username, { selector: 'td' });

    await openTab('Khách hàng');
    await screen.findByText(HOA.code, { selector: 'td' });
    expect(lastListParams(api)).toEqual({ type: 'customer', page: 1, pageSize: 20 });
    expect(document.querySelector('.ant-pagination-item-active')).toHaveTextContent('1');
  });

  it('goes back to the previous page when the only row of the last page is restored', async () => {
    let total = 21;
    const api = await renderLoaded(
      trashApi({
        overrides: {
          'get /trash': (config) => {
            const { page } = config.params as { page: number };
            const items = page === 1 ? [HOA] : total > 20 ? [NAM] : [];
            return { status: 200, data: { items, total, page, pageSize: 20 } };
          },
          [`post /trash/customer/${NAM.id}/restore`]: () => {
            total = 20;
            return { status: 204 };
          },
        },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await screen.findByText(NAM.code, { selector: 'td' });
    fireEvent.click(within(rowOf(NAM.code)).getByRole('button', { name: 'Khôi phục' }));
    fireEvent.click(
      within(await dialog(`Khôi phục khách ${NAM.code}?`)).getByRole('button', {
        name: 'Khôi phục',
      }),
    );

    expect(await screen.findByText('Đã khôi phục.')).toBeInTheDocument();
    expect(await screen.findByText(HOA.code, { selector: 'td' })).toBeInTheDocument();
    expect(listParams(api).map((params) => params.page)).toEqual([1, 2, 2, 1]);
    expect(document.querySelector('.ant-pagination-item-active')).toHaveTextContent('1');
  });

  it('shows a Skeleton instead of the table on the first load', async () => {
    let release: () => void = () => {};
    trashApi({
      overrides: {
        'get /trash': () =>
          new Promise<FakeReply>((resolve) => {
            release = () =>
              resolve({ status: 200, data: { items: [HOA], total: 1, page: 1, pageSize: 20 } });
          }),
      },
    });
    renderApp('/trash', { me: ADMIN_ME });

    await waitFor(() => expect(skeleton()).toBeInTheDocument());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    release();
    expect(await screen.findByText(HOA.code, { selector: 'td' })).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('shows a light illustration and a lead sentence when the trash of a type is empty', async () => {
    trashApi({ lists: { customer: [], discount: [] } });
    renderApp('/trash', { me: ADMIN_ME });

    const text = await screen.findByText('Không có khách hàng nào trong thùng rác.');
    const table = screen.getByRole('table');
    expect(table).toContainElement(text);
    expect(table.querySelector('.ant-empty-normal')).toBeInTheDocument();
    expect(within(table).queryAllByRole('button')).toEqual([]);

    await openTab('Mã giảm giá');
    expect(await screen.findByText('Không có mã giảm giá nào trong thùng rác.')).toBeVisible();
  });

  it('shows the API error in an alert, without an empty table', async () => {
    trashApi({ overrides: { 'get /trash': () => apiError(500, ErrorCode.INTERNAL_ERROR) } });
    renderApp('/trash', { me: STAFF_ME });

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.INTERNAL_ERROR);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });
});
