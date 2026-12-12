import {
  AdminRole,
  ERROR_MESSAGES,
  ErrorCode,
  type AuditActor,
  type AuditLogItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  captureDownloads,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeReply,
} from '../../test-utils';

const ADMIN_ACTOR: AuditActor = { id: ADMIN_ME.id, username: 'admin', fullName: 'Nguyễn Quản Trị' };
const STAFF_ACTOR: AuditActor = { id: STAFF_ME.id, username: 'an', fullName: 'Trần Văn An' };

const ITEMS: AuditLogItem[] = [
  {
    id: '12',
    createdAt: '2026-12-02T03:04:00.000Z',
    actorId: ADMIN_ME.id,
    actorRole: AdminRole.ADMIN,
    actor: ADMIN_ACTOR,
    action: 'ADMIN_PASSWORD_RESET',
    entityType: 'AdminUser',
    entityId: STAFF_ME.id,
    customerId: null,
    before: { mustChangePassword: false, fullName: 'Trần Văn An' },
    after: { mustChangePassword: true, fullName: 'Trần Văn An' },
    ip: '203.0.113.5',
    userAgent: 'UA',
  },
  {
    id: '11',
    createdAt: '2026-12-01T17:00:00.000Z',
    actorId: null,
    actorRole: null,
    actor: null,
    action: 'ADMIN_SEED',
    entityType: 'AdminUser',
    entityId: ADMIN_ME.id,
    customerId: null,
    before: null,
    after: { username: 'admin', role: 'ADMIN' },
    ip: null,
    userAgent: null,
  },
  {
    id: '10',
    createdAt: '2026-11-30T10:00:00.000Z',
    actorId: STAFF_ME.id,
    actorRole: AdminRole.STAFF,
    actor: STAFF_ACTOR,
    action: 'LEGACY_ACTION',
    entityType: 'LegacyEntity',
    entityId: 'c-1',
    customerId: 'c-1',
    before: { a: 1 },
    after: { a: 1 },
    ip: '198.51.100.7',
    userAgent: null,
  },
  {
    // User đã bị xóa hẳn: actorId còn, API trả actor null.
    id: '9',
    createdAt: '2026-11-29T10:00:00.000Z',
    actorId: '33333333-3333-4333-8333-333333333333',
    actorRole: AdminRole.STAFF,
    actor: null,
    action: 'ADMIN_SEED',
    entityType: 'AdminUser',
    entityId: 'e-9',
    customerId: null,
    before: null,
    after: { username: 'cu' },
    ip: '198.51.100.9',
    userAgent: null,
  },
];

const EMPTY_TEXT = 'Không có nhật ký nào khớp bộ lọc.';

function skeleton(): Element | null {
  return document.querySelector('.ant-skeleton');
}

type ListHandler = (config: InternalAxiosRequestConfig) => FakeReply | Promise<FakeReply>;

const listOk: ListHandler = (config) => ({
  status: 200,
  data: { items: ITEMS, total: 45, page: config.params?.page, pageSize: config.params?.pageSize },
});

function auditApi(list: ListHandler = listOk): FakeApi {
  return mockApi((config) => {
    switch (config.url) {
      case '/audit-logs':
        return list(config);
      case '/audit-logs/actors':
        return { status: 200, data: [STAFF_ACTOR, ADMIN_ACTOR] };
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Tham số của request `/audit-logs` gần nhất. */
function lastListParams(api: FakeApi): Record<string, unknown> {
  const calls = api.callsTo('/audit-logs');
  return calls[calls.length - 1]?.params as Record<string, unknown>;
}

/** Bảng nhật ký (bảng đầu tiên; dòng mở rộng có bảng con riêng). */
function mainTable(): HTMLElement {
  const [table] = screen.getAllByRole('table');
  if (!table) {
    throw new Error('Không thấy bảng nhật ký');
  }
  return table;
}

/** Dòng của bảng chứa `text`. */
function rowWith(text: string): HTMLElement {
  const row = within(mainTable()).getByText(text).closest('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return row;
}

/** Mở ô chọn có nhãn `label` rồi chọn mục `option`. */
async function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  const item = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${option}"]`);
    if (!found) {
      throw new Error(`Không thấy mục ${option}`);
    }
    return found;
  });
  fireEvent.click(item);
}

async function renderLoaded(api: FakeApi = auditApi()) {
  renderApp('/audit', { me: ADMIN_ME });
  await screen.findByText('Nguyễn Quản Trị (admin)', { selector: 'td' });
  return api;
}

describe('AuditPage', () => {
  it('shows the rows of the API in a read-only table, without edit or delete actions', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Nhật ký' })).toBeInTheDocument();
    const table = mainTable();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['', 'Thời gian', 'Người thực hiện', 'Hành động', 'Đối tượng', 'IP']);

    const first = rowWith('Nguyễn Quản Trị (admin)');
    expect(first).toHaveTextContent('02/12/2026 10:04');
    expect(first).toHaveTextContent('Đặt lại mật khẩu Admin');
    expect(first).toHaveTextContent(`Tài khoản admin${STAFF_ME.id}`);
    expect(first).toHaveTextContent('203.0.113.5');

    const system = rowWith('Hệ thống');
    expect(system).toHaveTextContent('02/12/2026 00:00');
    expect(system).toHaveTextContent('Tạo Admin đầu tiên');
    expect(system).toHaveTextContent('—');

    // actorId còn nhưng user đã bị xóa hẳn: không quy cho hệ thống.
    const deleted = rowWith('Tài khoản đã xóa');
    expect(deleted).toHaveTextContent('198.51.100.9');
    expect(deleted).not.toHaveTextContent('Hệ thống');
    expect(within(table).getAllByText('Hệ thống')).toHaveLength(1);

    // Mã không còn trong hằng số (dòng cũ) hiện nguyên mã.
    const legacy = rowWith('Trần Văn An (an)');
    expect(legacy).toHaveTextContent('LEGACY_ACTION');
    expect(legacy).toHaveTextContent('LegacyEntityc-1');

    // Chỉ có nút mở rộng dòng, không có nút hay liên kết sửa, xóa.
    expect(within(table).queryAllByRole('link')).toEqual([]);
    for (const button of within(table).getAllByRole('button')) {
      expect(button).toHaveAccessibleName('Mở rộng dòng');
    }
    expect(screen.queryByRole('button', { name: /sửa|xóa/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/thao tác/i)).not.toBeInTheDocument();

    expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20 });
    expect(screen.getByText('45 dòng')).toBeInTheDocument();
  });

  it('sends the chosen action with page=1, and the expanded row shows each changed field before and after', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(lastListParams(api)).toEqual({ page: 2, pageSize: 20 }));

    await choose('Hành động', 'Đặt lại mật khẩu Admin');

    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        action: 'ADMIN_PASSWORD_RESET',
      }),
    );

    fireEvent.click(within(rowWith('Nguyễn Quản Trị (admin)')).getByRole('button'));

    const diffRow = await screen.findByText('mustChangePassword');
    const diff = diffRow.closest('table');
    if (!diff) {
      throw new Error('Không thấy bảng thay đổi');
    }
    expect(
      within(diff)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Trường', 'Trước', 'Sau']);
    const cells = within(diffRow.closest('tr')!).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual(['mustChangePassword', 'false', 'true']);
    // fullName không đổi nên không hiện.
    expect(within(diff).queryByText('fullName')).not.toBeInTheDocument();
  });

  it('shows the added fields of a creation, with an empty before', async () => {
    await renderLoaded();

    fireEvent.click(within(rowWith('Hệ thống')).getByRole('button'));

    const username = await screen.findByText('username');
    expect(
      within(username.closest('tr')!)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['username', '—', 'admin']);
  });

  it('shows "Không có thay đổi" when before and after are equal', async () => {
    await renderLoaded();

    fireEvent.click(within(rowWith('Trần Văn An (an)')).getByRole('button'));

    expect(await screen.findByText('Không có thay đổi')).toBeInTheDocument();
  });

  it('filters by actor with "Họ tên (username)" options from the log', async () => {
    const api = await renderLoaded();

    await choose('Người thực hiện', 'Trần Văn An (an)');

    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, actorId: STAFF_ME.id }),
    );
    expect(api.callsTo('/audit-logs/actors')).toHaveLength(1);
  });

  it('filters by entity type', async () => {
    const api = await renderLoaded();

    await choose('Đối tượng', 'Tài khoản admin');

    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, entityType: 'AdminUser' }),
    );
  });

  it('filters by a range of days typed as DD/MM/YYYY, sent as YYYY-MM-DD', async () => {
    const api = await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 3 }));

    const from = screen.getByPlaceholderText('Từ ngày');
    fireEvent.mouseDown(from);
    fireEvent.focus(from);
    fireEvent.change(from, { target: { value: '01/12/2026' } });
    fireEvent.keyDown(from, { key: 'Enter', code: 'Enter' });
    // Enter ở ô "Từ ngày" chuyển con trỏ sang ô "Đến ngày".
    const to = screen.getByPlaceholderText('Đến ngày');
    await waitFor(() => expect(to).toHaveFocus());
    fireEvent.change(to, { target: { value: '02/12/2026' } });
    fireEvent.keyDown(to, { key: 'Enter', code: 'Enter' });

    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        from: '2026-12-01',
        to: '2026-12-02',
      }),
    );
  });

  describe('Xuất Excel (Story 6.1)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('exports the chosen action and range without paging (TCCN 6)', async () => {
      const saved = captureDownloads();
      const api = await renderLoaded(
        auditApi((config) =>
          (config.params as { format?: string }).format === 'xlsx'
            ? {
                status: 200,
                data: new Blob(['PK']),
                headers: {
                  'content-disposition': 'attachment; filename="nhat-ky_2026-12-04.xlsx"',
                },
              }
            : listOk(config),
        ),
      );

      await choose('Hành động', 'Tạo nhân viên');
      const from = screen.getByPlaceholderText('Từ ngày');
      fireEvent.mouseDown(from);
      fireEvent.focus(from);
      fireEvent.change(from, { target: { value: '01/12/2026' } });
      fireEvent.keyDown(from, { key: 'Enter', code: 'Enter' });
      const to = screen.getByPlaceholderText('Đến ngày');
      await waitFor(() => expect(to).toHaveFocus());
      fireEvent.change(to, { target: { value: '02/12/2026' } });
      fireEvent.keyDown(to, { key: 'Enter', code: 'Enter' });
      await waitFor(() =>
        expect(lastListParams(api)).toMatchObject({
          action: 'STAFF_CREATE',
          from: '2026-12-01',
          to: '2026-12-02',
        }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0]!.fileName).toBe('nhat-ky_2026-12-04.xlsx');
      const exports = api.callsTo('/audit-logs').filter((call) => call.responseType === 'blob');
      expect(exports).toHaveLength(1);
      expect(exports[0]!.params).toEqual({
        action: 'STAFF_CREATE',
        from: '2026-12-01',
        to: '2026-12-02',
        format: 'xlsx',
      });
      expect(exports[0]!.params).not.toHaveProperty('page');
      expect(exports[0]!.params).not.toHaveProperty('pageSize');
    });
  });

  it('keeps the current rows on screen while the next page loads', async () => {
    let releasePage2: () => void = () => {};
    const api = auditApi((config) =>
      config.params?.page === 2
        ? new Promise<FakeReply>((resolve) => {
            releasePage2 = () =>
              resolve({ status: 200, data: { items: [], total: 45, page: 2, pageSize: 20 } });
          })
        : listOk(config),
    );
    await renderLoaded(api);

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 2 }));

    expect(rowWith('Nguyễn Quản Trị (admin)')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
    releasePage2();
    await waitFor(() =>
      expect(within(mainTable()).queryByText('Nguyễn Quản Trị (admin)')).not.toBeInTheDocument(),
    );
  });

  it('shows a Skeleton instead of the table on the first load', async () => {
    let release: () => void = () => {};
    auditApi(
      (config) =>
        new Promise<FakeReply>((resolve) => {
          release = () => resolve(listOk(config));
        }),
    );
    renderApp('/audit', { me: ADMIN_ME });

    await waitFor(() => expect(skeleton()).toBeInTheDocument());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    release();
    expect(
      await screen.findByText('Nguyễn Quản Trị (admin)', { selector: 'td' }),
    ).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('shows a light illustration and a lead sentence when no row matches', async () => {
    auditApi(() => ({ status: 200, data: { items: [], total: 0, page: 1, pageSize: 20 } }));
    renderApp('/audit', { me: ADMIN_ME });

    const text = await screen.findByText(EMPTY_TEXT);
    const table = mainTable();
    expect(table).toContainElement(text);
    expect(table.querySelector('.ant-empty-normal')).toBeInTheDocument();
    expect(within(table).queryAllByRole('button')).toEqual([]);
  });

  it('shows the API error message in an alert', async () => {
    auditApi(() => apiError(500, ErrorCode.INTERNAL_ERROR));
    renderApp('/audit', { me: ADMIN_ME });

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.INTERNAL_ERROR);
  });

  it('shows STAFF the 403 page without calling the audit API', async () => {
    const api = auditApi();
    renderApp('/audit', { me: STAFF_ME });

    expect(screen.getByText(ERROR_MESSAGES.FORBIDDEN)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Nhật ký' })).not.toBeInTheDocument();
    // Chờ một nhịp để chắc không có request nào được gửi sau render.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.callsTo('/audit-logs')).toHaveLength(0);
    expect(api.callsTo('/audit-logs/actors')).toHaveLength(0);
  });
});
