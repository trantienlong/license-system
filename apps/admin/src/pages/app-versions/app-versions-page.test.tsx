import {
  APP_VERSION_MESSAGE,
  APP_VERSION_NOT_LISTED_MESSAGE,
  APP_VERSION_ORDER_MESSAGE,
  DOWNLOAD_URL_MESSAGE,
  ERROR_MESSAGES,
  ErrorCode,
  type AppSettings,
  type AppVersionItem,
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
import { formatVnDate } from '../../utils/vn-time';

const CREATED_AT = '2026-12-01T03:00:00.000Z';
/** 01/12/2026, 05/12/2026 và 10/12/2026 00:00:00 giờ VN. */
const DEC_1_VN = '2026-11-30T17:00:00.000Z';
const DEC_5_VN = '2026-12-04T17:00:00.000Z';
const DEC_10_VN = '2026-12-09T17:00:00.000Z';

const V14: AppVersionItem = {
  id: 'a1444444-4444-4444-8444-444444444444',
  version: '1.4.0',
  releasedAt: DEC_5_VN,
  downloadUrl: 'https://example.com/app-1.4.0.dmg',
  releaseNotes: 'Sửa lỗi xuất video.',
  createdAt: CREATED_AT,
};
const V12: AppVersionItem = {
  id: 'a1222222-2222-4222-8222-222222222222',
  version: '1.2.0',
  releasedAt: DEC_1_VN,
  downloadUrl: 'https://example.com/app-1.2.0.dmg',
  releaseNotes: null,
  createdAt: CREATED_AT,
};
const V13: AppVersionItem = {
  ...V12,
  id: 'a1333333-3333-4333-8333-333333333333',
  version: '1.3.0',
  downloadUrl: 'https://example.com/app-1.3.0.dmg',
};
const NEW_ID = 'a1555555-5555-4555-8555-555555555555';
const CONFIG: AppSettings = { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' };
const EMPTY_TEXT = 'Chưa có phiên bản nào. Thêm phiên bản đầu tiên';
const DELETE_CONFIRM = 'Xóa phiên bản này?';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `versionsApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/** Cột lưu từ body tạo / sửa (ngày VN `YYYY-MM-DD` đổi sang 00:00 giờ VN như server). */
function columnsOf(input: Record<string, unknown>): Partial<AppVersionItem> {
  const { releasedDate, ...rest } = input;
  return {
    ...(rest as Partial<AppVersionItem>),
    ...(typeof releasedDate === 'string' && {
      releasedAt: new Date(`${releasedDate}T00:00:00+07:00`).toISOString(),
    }),
  };
}

/** API giả có trạng thái như server: thêm, sửa, xóa, lưu cấu hình đổi dữ liệu mà `GET` trả về. */
function versionsApi(
  initial: AppVersionItem[] = [V14, V13, V12],
  overrides: Overrides = {},
  initialConfig: AppSettings = CONFIG,
) {
  let versions = initial.map((item) => ({ ...item }));
  let config = { ...initialConfig };
  return mockApi((request): FakeReply | Promise<FakeReply> => {
    const key = `${request.method} ${request.url}`;
    const override = overrides[key];
    if (override) {
      return override(request);
    }
    if (key === 'get /app-versions') {
      return { status: 200, data: versions };
    }
    if (key === 'get /settings/app') {
      return { status: 200, data: config };
    }
    if (key === 'put /settings/app') {
      config = body(request) as unknown as AppSettings;
      return { status: 200, data: config };
    }
    if (key === 'post /app-versions') {
      const created = { ...V14, ...columnsOf(body(request)), id: NEW_ID } as AppVersionItem;
      versions = [created, ...versions];
      return { status: 201, data: created };
    }
    const match = /^(patch|delete) \/app-versions\/(.+)$/.exec(key);
    const target = match && versions.find((item) => item.id === match[2]);
    if (match && target) {
      if (match[1] === 'delete') {
        versions = versions.filter((item) => item.id !== target.id);
        return { status: 204 };
      }
      const updated = { ...target, ...columnsOf(body(request)) };
      versions = versions.map((item) => (item.id === target.id ? updated : item));
      return { status: 200, data: updated };
    }
    return { status: 404, data: {} };
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(api: FakeApi = versionsApi()): Promise<FakeApi> {
  renderApp('/app-versions', { me: ADMIN_ME });
  await screen.findByRole('table');
  await screen.findByText(V14.downloadUrl);
  return api;
}

function rowOf(item: AppVersionItem): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tbody tr[data-row-key="${item.id}"]`);
  if (!row) {
    throw new Error(`Không thấy dòng của ${item.version}`);
  }
  return row;
}

function rowWithVersion(version: string): HTMLElement {
  const cell = screen.getByText(version, { selector: 'td strong, td span' });
  const row = cell.closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng của ${version}`);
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

function configCard(): HTMLElement {
  const title = screen.getByText('Cấu hình phiên bản');
  const card = title.closest<HTMLElement>('.ant-card');
  if (!card) {
    throw new Error('Không thấy Card cấu hình');
  }
  return card;
}

/** Form.Item của ô có nhãn `label` trong `scope`. */
function formItem(scope: HTMLElement, label: string): HTMLElement {
  const item = within(scope).getByLabelText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

/** Gõ ngày `DD/MM/YYYY` vào ô chọn ngày rồi Enter. */
function pickDate(label: string, value: string) {
  const input = within(drawer()).getByLabelText(label);
  fireEvent.mouseDown(input);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
}

/** Popup của ô chọn `label` trong Card cấu hình (tìm qua listbox `${id}_list` của ô). */
function dropdownOf(label: string): HTMLElement | null {
  const input = within(configCard()).getByLabelText(label);
  return (
    document.getElementById(`${input.id}_list`)?.closest<HTMLElement>('.ant-select-dropdown') ??
    null
  );
}

/** Mở ô chọn có nhãn `label` trong Card cấu hình; trả các mục của popup ô đó. */
async function openSelect(label: string): Promise<string[]> {
  fireEvent.mouseDown(within(configCard()).getByLabelText(label));
  return waitFor(() => {
    const options = [
      ...(dropdownOf(label)?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? []),
    ].map((option) => option.getAttribute('title') ?? '');
    if (options.length === 0) {
      throw new Error(`Ô ${label} chưa mở`);
    }
    return options;
  });
}

/** Chọn mục `option` của ô chọn `label` trong Card cấu hình. */
async function choose(label: string, option: string) {
  await openSelect(label);
  const item = await waitFor(() => {
    const found = dropdownOf(label)?.querySelector<HTMLElement>(
      `.ant-select-item-option[title="${option}"]`,
    );
    if (!found) {
      throw new Error(`Không thấy mục ${option}`);
    }
    return found;
  });
  fireEvent.click(item);
}

/** Bỏ chọn ô `label` của Card cấu hình bằng nút xóa của ô. */
function clearSelect(label: string) {
  const clear = formItem(configCard(), label).querySelector<HTMLElement>('.ant-select-clear');
  if (!clear) {
    throw new Error(`Ô ${label} không có nút xóa`);
  }
  fireEvent.click(clear);
}

/** Bấm nút `name` trong popover xác nhận đang mở. */
async function confirm(title: string, name: string) {
  const popover = (await screen.findByText(title)).closest<HTMLElement>('.ant-popover');
  if (!popover) {
    throw new Error(`Không thấy hộp xác nhận ${title}`);
  }
  fireEvent.click(within(popover).getByRole('button', { name }));
}

async function openCreate() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Thêm phiên bản' })[0]!);
  await waitFor(() => expect(drawer()).toBeVisible());
}

describe('AppVersionsPage', () => {
  it('shows the table with the four columns and the chosen versions tagged', async () => {
    await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Phiên bản app' })).toBeInTheDocument();
    for (const title of ['Số phiên bản', 'Ngày phát hành', 'Link tải', 'Ghi chú', 'Thao tác']) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }

    const v14 = rowOf(V14);
    expect(within(v14).getByText('1.4.0')).toBeInTheDocument();
    expect(within(v14).getByText('Mới nhất')).toBeInTheDocument();
    expect(within(v14).queryByText('Tối thiểu')).not.toBeInTheDocument();
    expect(within(v14).getByText('05/12/2026')).toBeInTheDocument();
    const link = within(v14).getByRole('link', { name: V14.downloadUrl });
    expect(link).toHaveAttribute('href', V14.downloadUrl);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(v14).getByText(V14.releaseNotes!)).toBeInTheDocument();
    expect(within(v14).getByRole('button', { name: 'Sửa' })).toBeInTheDocument();
    expect(within(v14).getByRole('button', { name: 'Xóa' })).toBeInTheDocument();

    const v12 = rowOf(V12);
    expect(within(v12).getByText('Tối thiểu')).toBeInTheDocument();
    expect(within(v12).queryByText('Mới nhất')).not.toBeInTheDocument();
    expect(within(v12).getByText('01/12/2026')).toBeInTheDocument();
    expect(within(v12).getByText('–')).toBeInTheDocument();

    const v13 = rowOf(V13);
    expect(within(v13).queryByText('Mới nhất')).not.toBeInTheDocument();
    expect(within(v13).queryByText('Tối thiểu')).not.toBeInTheDocument();
  });

  it('shows the saved versions in the two config fields', async () => {
    await renderLoaded();

    expect(within(formItem(configCard(), 'Phiên bản mới nhất')).getByTitle('1.4.0')).toBeVisible();
    expect(within(formItem(configCard(), 'Phiên bản tối thiểu')).getByTitle('1.2.0')).toBeVisible();
  });

  it('shows a skeleton until both the list and the config are loaded', async () => {
    const api = versionsApi([V14], {
      'get /settings/app': () => new Promise<FakeReply>(() => {}),
    });
    renderApp('/app-versions', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/app-versions')).toHaveLength(1));
    await waitFor(() => expect(callsOf(api, 'get', '/settings/app')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Cấu hình phiên bản')).not.toBeInTheDocument();
  });

  it.each(['get /app-versions', 'get /settings/app'])(
    'shows the API error of %s without the card or the table',
    async (failing) => {
      versionsApi([V14], { [failing]: () => apiError(500, ErrorCode.INTERNAL_ERROR) });
      renderApp('/app-versions', { me: ADMIN_ME });

      expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByText('Cấu hình phiên bản')).not.toBeInTheDocument();
      expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
    },
  );

  it('shows the empty state with an add button', async () => {
    versionsApi([], {}, { latestVersion: null, minSupportedVersion: null });
    renderApp('/app-versions', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Thêm phiên bản' })).toHaveLength(2);
  });

  it('blocks invalid fields before sending, then adds a version with the date as YYYY-MM-DD', async () => {
    const api = await renderLoaded();

    await openCreate();
    expect(within(drawer()).getByLabelText('Ngày phát hành')).toHaveValue(formatVnDate(new Date()));
    type('Số phiên bản', '1.5');
    type('Link tải', 'ftp://example.com/a.dmg');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Thêm phiên bản' }));
    expect(await within(drawer()).findByText(APP_VERSION_MESSAGE)).toBeInTheDocument();
    expect(await within(drawer()).findByText(DOWNLOAD_URL_MESSAGE)).toBeInTheDocument();
    expect(callsOf(api, 'post', '/app-versions')).toHaveLength(0);

    type('Số phiên bản', ' 1.5.0 ');
    pickDate('Ngày phát hành', '10/12/2026');
    type('Link tải', 'https://example.com/app-1.5.0.dmg');
    type('Ghi chú phát hành', 'Thêm hiệu ứng chuyển cảnh.');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Thêm phiên bản' }));

    await waitFor(() => expect(callsOf(api, 'post', '/app-versions')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/app-versions')[0]!)).toEqual({
      version: '1.5.0',
      releasedDate: '2026-12-10',
      downloadUrl: 'https://example.com/app-1.5.0.dmg',
      releaseNotes: 'Thêm hiệu ứng chuyển cảnh.',
    });
    expect(await screen.findByText('Đã thêm phiên bản.')).toBeInTheDocument();
    const row = await waitFor(() => rowWithVersion('1.5.0'));
    expect(within(row).getByText(formatVnDate(DEC_10_VN))).toBeInTheDocument();
    expect(within(row).getByText('Thêm hiệu ứng chuyển cảnh.')).toBeInTheDocument();
  });

  it('shows a taken version under the version field', async () => {
    const api = await renderLoaded(
      versionsApi([V14], {
        'post /app-versions': () => apiError(409, ErrorCode.APP_VERSION_TAKEN),
      }),
    );

    await openCreate();
    type('Số phiên bản', '1.4.0');
    type('Link tải', 'https://example.com/again.dmg');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Thêm phiên bản' }));

    await waitFor(() => expect(callsOf(api, 'post', '/app-versions')).toHaveLength(1));
    const versionItem = formItem(drawer(), 'Số phiên bản');
    expect(
      await within(versionItem).findByText(ERROR_MESSAGES.APP_VERSION_TAKEN),
    ).toBeInTheDocument();
  });

  it('edits the download link, sending only the changed field, with the version locked', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(V14)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Link tải')).toHaveValue(V14.downloadUrl),
    );
    expect(within(drawer()).getByText('Sửa phiên bản')).toBeInTheDocument();
    expect(within(drawer()).getByLabelText('Số phiên bản')).toBeDisabled();
    expect(within(drawer()).getByLabelText('Số phiên bản')).toHaveValue('1.4.0');
    expect(within(drawer()).getByLabelText('Ngày phát hành')).toHaveValue('05/12/2026');
    type('Link tải', ' https://cdn.example.com/1.4.0.dmg ');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', `/app-versions/${V14.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/app-versions/${V14.id}`)[0]!)).toEqual({
      downloadUrl: 'https://cdn.example.com/1.4.0.dmg',
    });
    expect(await screen.findByText('Đã lưu phiên bản.')).toBeInTheDocument();
    expect(
      await within(rowOf(V14)).findByRole('link', { name: 'https://cdn.example.com/1.4.0.dmg' }),
    ).toBeInTheDocument();
  });

  it('closes the drawer without a request when nothing changes', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(V12)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Link tải')).toHaveValue(V12.downloadUrl),
    );
    type('Link tải', ` ${V12.downloadUrl} `);
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(document.querySelector('.ant-drawer-open')).not.toBeInTheDocument());
    expect(api.calls.filter((call) => call.method === 'patch')).toEqual([]);
  });

  it('deletes a version through the confirmation and removes its row', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(V13)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    await waitFor(() => expect(callsOf(api, 'delete', `/app-versions/${V13.id}`)).toHaveLength(1));
    expect(await screen.findByText('Đã xóa phiên bản.')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector(`tbody tr[data-row-key="${V13.id}"]`)).toBeNull(),
    );
    expect(rowOf(V14)).toBeInTheDocument();
  });

  it('shows the in-use error when a chosen version is deleted and keeps the row', async () => {
    const api = await renderLoaded(
      versionsApi([V14, V13, V12], {
        [`delete /app-versions/${V14.id}`]: () => apiError(409, ErrorCode.APP_VERSION_IN_USE),
      }),
    );

    fireEvent.click(within(rowOf(V14)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    await waitFor(() => expect(callsOf(api, 'delete', `/app-versions/${V14.id}`)).toHaveLength(1));
    expect(await screen.findByText(ERROR_MESSAGES.APP_VERSION_IN_USE)).toBeInTheDocument();
    expect(rowOf(V14)).toBeInTheDocument();
  });

  it('offers only the listed versions in both config fields and saves the chosen pair', async () => {
    const api = await renderLoaded();

    expect(await openSelect('Phiên bản mới nhất')).toEqual(['1.4.0', '1.3.0', '1.2.0']);
    fireEvent.keyDown(within(configCard()).getByLabelText('Phiên bản mới nhất'), {
      key: 'Escape',
      code: 'Escape',
    });
    expect(await openSelect('Phiên bản tối thiểu')).toEqual(['1.4.0', '1.3.0', '1.2.0']);
    await choose('Phiên bản tối thiểu', '1.3.0');
    fireEvent.click(within(configCard()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'put', '/settings/app')).toHaveLength(1));
    expect(body(callsOf(api, 'put', '/settings/app')[0]!)).toEqual({
      latestVersion: '1.4.0',
      minSupportedVersion: '1.3.0',
    });
    expect(await screen.findByText('Đã lưu cấu hình phiên bản.')).toBeInTheDocument();
    await waitFor(() => expect(within(rowOf(V13)).getByText('Tối thiểu')).toBeInTheDocument());
    expect(within(rowOf(V12)).queryByText('Tối thiểu')).not.toBeInTheDocument();
  });

  it('sends null for a cleared field', async () => {
    const api = await renderLoaded();

    clearSelect('Phiên bản tối thiểu');
    fireEvent.click(within(configCard()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'put', '/settings/app')).toHaveLength(1));
    expect(body(callsOf(api, 'put', '/settings/app')[0]!)).toEqual({
      latestVersion: '1.4.0',
      minSupportedVersion: null,
    });
  });

  it('shows a 400 field error under its config field', async () => {
    const api = await renderLoaded(
      versionsApi([V14, V13, V12], {
        'put /settings/app': () => ({
          status: 400,
          data: {
            error: {
              code: ErrorCode.VALIDATION_ERROR,
              message: ERROR_MESSAGES.VALIDATION_ERROR,
              details: {
                fields: [{ field: 'minSupportedVersion', message: APP_VERSION_ORDER_MESSAGE }],
              },
            },
          },
        }),
      }),
    );

    await choose('Phiên bản mới nhất', '1.2.0');
    await choose('Phiên bản tối thiểu', '1.4.0');
    fireEvent.click(within(configCard()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'put', '/settings/app')).toHaveLength(1));
    expect(body(callsOf(api, 'put', '/settings/app')[0]!)).toEqual({
      latestVersion: '1.2.0',
      minSupportedVersion: '1.4.0',
    });
    const minItem = formItem(configCard(), 'Phiên bản tối thiểu');
    expect(await within(minItem).findByText(APP_VERSION_ORDER_MESSAGE)).toBeInTheDocument();
    expect(await screen.findByText(ERROR_MESSAGES.VALIDATION_ERROR)).toBeInTheDocument();
  });

  it('reloads the list after a rejected save so a version deleted elsewhere disappears', async () => {
    const api = await renderLoaded(
      versionsApi([V14, V13, V12], {
        'put /settings/app': () => ({
          status: 400,
          data: {
            error: {
              code: ErrorCode.VALIDATION_ERROR,
              message: ERROR_MESSAGES.VALIDATION_ERROR,
              details: {
                fields: [{ field: 'latestVersion', message: APP_VERSION_NOT_LISTED_MESSAGE }],
              },
            },
          },
        }),
      }),
    );
    expect(callsOf(api, 'get', '/app-versions')).toHaveLength(1);

    await choose('Phiên bản mới nhất', '1.3.0');
    fireEvent.click(within(configCard()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'put', '/settings/app')).toHaveLength(1));
    const latestItem = formItem(configCard(), 'Phiên bản mới nhất');
    expect(await within(latestItem).findByText(APP_VERSION_NOT_LISTED_MESSAGE)).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/app-versions')).toHaveLength(2));
  });

  it('blocks STAFF with the 403 page and no request for versions or the config', async () => {
    const api = mockApi(() => ({ status: 200, data: [] }));
    renderApp('/app-versions', { me: STAFF_ME });

    expect(screen.getByText('Bạn không có quyền với dữ liệu này.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Phiên bản app' })).not.toBeInTheDocument();
    // Trang gọi API ngay khi render: chờ một nhịp để request (nếu có) tới adapter.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.callsTo('/app-versions')).toEqual([]);
    expect(api.callsTo('/settings/app')).toEqual([]);
  });
});
