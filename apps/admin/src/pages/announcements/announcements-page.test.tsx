import {
  ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE,
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE,
  ERROR_MESSAGES,
  ErrorCode,
  type AnnouncementItem,
  type PlanItem,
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
  type TestSession,
} from '../../test-utils';
import { formatVnDateTime } from '../../utils/vn-time';

const TIME = '2026-12-01T03:00:00.000Z';
/** 12/12/2026 08:00 và 20/12/2026 23:59 giờ VN. */
const DEC_12_8AM = '2026-12-12T01:00:00.000Z';
const DEC_20_LATE = '2026-12-20T16:59:00.000Z';
const NEW_ID = 'a5555555-5555-4555-8555-555555555555';
const EMPTY_TEXT = 'Chưa có thông báo nào. Tạo thông báo đầu tiên';
const DELETE_CONFIRM = 'Xóa thông báo này?';
const MULTILINE = 'Tối nay 22:00 bảo trì.\nDự kiến 30 phút.\n\nLưu dự án trước giờ đó.';

const PLAN_G: PlanItem = {
  id: '61111111-1111-4111-8111-111111111111',
  name: 'Gói G',
  description: null,
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 500_000,
  maxDevices: 1,
  sortOrder: 0,
  isActive: true,
  isDefaultRenewal: false,
  createdAt: TIME,
  updatedAt: TIME,
};

const ALL: AnnouncementItem = {
  id: 'a1111111-1111-4111-8111-111111111111',
  title: 'Bảo trì máy chủ',
  content: MULTILINE,
  level: 'INFO',
  target: 'ALL',
  planId: null,
  planName: null,
  createdById: ADMIN_ME.id,
  createdByName: ADMIN_ME.fullName,
  startsAt: DEC_12_8AM,
  endsAt: null,
  isActive: true,
  createdAt: TIME,
  updatedAt: TIME,
};
const BY_PLAN: AnnouncementItem = {
  ...ALL,
  id: 'a2222222-2222-4222-8222-222222222222',
  title: 'Ưu đãi gói G',
  content: 'Gia hạn hôm nay giảm 10%.',
  level: 'WARNING',
  target: 'PLAN',
  planId: PLAN_G.id,
  planName: PLAN_G.name,
  endsAt: DEC_20_LATE,
};
const OWNER_STAFF: AnnouncementItem = {
  ...ALL,
  id: 'a3333333-3333-4333-8333-333333333333',
  title: 'Khách của An',
  content: 'Liên hệ Zalo An.',
  target: 'OWNER',
  createdById: STAFF_ME.id,
  createdByName: STAFF_ME.fullName,
  isActive: false,
};
const OWNER_ADMIN: AnnouncementItem = {
  ...OWNER_STAFF,
  id: 'a4444444-4444-4444-8444-444444444444',
  title: 'Khách của Admin',
  createdById: ADMIN_ME.id,
  createdByName: ADMIN_ME.fullName,
  isActive: true,
};

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `announcementsApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/** API giả có trạng thái như server: tạo, sửa, xóa đổi dữ liệu mà `GET` trả về. */
function announcementsApi(
  initial: AnnouncementItem[] = [ALL, BY_PLAN, OWNER_STAFF, OWNER_ADMIN],
  overrides: Overrides = {},
  me = ADMIN_ME,
) {
  let items = initial.map((item) => ({ ...item }));
  return mockApi((request): FakeReply | Promise<FakeReply> => {
    const key = `${request.method} ${request.url}`;
    const override = overrides[key];
    if (override) {
      return override(request);
    }
    if (key === 'get /announcements') {
      return { status: 200, data: items };
    }
    if (key === 'get /plans') {
      return { status: 200, data: [PLAN_G] };
    }
    if (key === 'post /announcements') {
      const input = body(request);
      const created: AnnouncementItem = {
        ...ALL,
        ...(input as Partial<AnnouncementItem>),
        id: NEW_ID,
        planName: input.planId === PLAN_G.id ? PLAN_G.name : null,
        createdById: me.id,
        createdByName: me.fullName,
      };
      items = [created, ...items];
      return { status: 201, data: created };
    }
    const match = /^(patch|delete) \/announcements\/(.+)$/.exec(key);
    const target = match && items.find((item) => item.id === match[2]);
    if (match && target) {
      if (match[1] === 'delete') {
        items = items.filter((item) => item.id !== target.id);
        return { status: 204 };
      }
      const updated = { ...target, ...(body(request) as Partial<AnnouncementItem>) };
      items = items.map((item) => (item.id === target.id ? updated : item));
      return { status: 200, data: updated };
    }
    return { status: 404, data: {} };
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(
  api: FakeApi = announcementsApi(),
  session: TestSession = { me: ADMIN_ME },
  firstTitle = ALL.title,
): Promise<FakeApi> {
  renderApp('/announcements', session);
  await screen.findByRole('table');
  await screen.findByText(firstTitle);
  return api;
}

function rowOf(item: AnnouncementItem): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tbody tr[data-row-key="${item.id}"]`);
  if (!row) {
    throw new Error(`Không thấy dòng của ${item.title}`);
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

/** Form.Item của ô có nhãn `label` trong Drawer. */
function formItem(label: string): HTMLElement {
  const item = within(drawer()).getByLabelText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

/** Form.Item của nhóm Radio có nhãn `label` (nhãn của Form.Item, không gắn với một ô nhập). */
function radioGroup(label: string): HTMLElement {
  const title = within(drawer()).getByText(label, { selector: 'label' });
  const item = title.closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy nhóm ${label}`);
  }
  return item;
}

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

/** Gõ ngày giờ `DD/MM/YYYY HH:mm` vào ô chọn rồi Enter. */
function pickDateTime(label: string, value: string) {
  const input = within(drawer()).getByLabelText(label);
  fireEvent.mouseDown(input);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
}

/** Chọn mục `option` của ô chọn có nhãn `label` trong Drawer. */
async function choose(label: string, option: string) {
  fireEvent.mouseDown(within(drawer()).getByLabelText(label));
  const item = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${option}"]`);
    if (!found) {
      throw new Error(`Không thấy mục ${option}`);
    }
    return found;
  });
  fireEvent.click(item);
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
  fireEvent.click(screen.getAllByRole('button', { name: 'Tạo thông báo' })[0]!);
  await waitFor(() => expect(drawer()).toBeVisible());
}

function submitButton(name: string): HTMLElement {
  const footer = document.querySelector<HTMLElement>('.ant-drawer-footer');
  if (!footer) {
    throw new Error('Không thấy chân Drawer');
  }
  return within(footer).getByRole('button', { name });
}

function preview(): HTMLElement {
  return within(drawer()).getByRole('region', { name: 'Xem trước' });
}

function previewBox(): HTMLElement {
  return within(preview()).getByTestId('preview-box');
}

describe('AnnouncementsPage', () => {
  it('shows every column with the level tag, target, creator, validity and switch', async () => {
    await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Thông báo app' })).toBeInTheDocument();
    for (const title of [
      'Tiêu đề',
      'Mức độ',
      'Đối tượng',
      'Người tạo',
      'Hiệu lực',
      'Bật',
      'Thao tác',
    ]) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }

    const all = rowOf(ALL);
    expect(within(all).getByText('Bảo trì máy chủ')).toBeInTheDocument();
    const info = within(all).getByText('Thông tin');
    expect(info.closest('.ant-tag')).toHaveClass('ant-tag-blue');
    expect(within(all).getByText('Tất cả khách')).toBeInTheDocument();
    expect(within(all).getByText(ADMIN_ME.fullName)).toBeInTheDocument();
    expect(within(all).getByText('12/12/2026 08:00 – Không thời hạn')).toBeInTheDocument();
    expect(within(all).getByRole('switch', { name: `Bật ${ALL.title}` })).toBeChecked();
    expect(within(all).getByRole('button', { name: 'Sửa' })).toBeInTheDocument();
    expect(within(all).getByRole('button', { name: 'Xóa' })).toBeInTheDocument();

    const byPlan = rowOf(BY_PLAN);
    expect(within(byPlan).getByText('Cảnh báo').closest('.ant-tag')).toHaveClass('ant-tag-orange');
    expect(within(byPlan).getByText('Gói: Gói G')).toBeInTheDocument();
    expect(within(byPlan).getByText('12/12/2026 08:00 – 20/12/2026 23:59')).toBeInTheDocument();

    const ownerStaff = rowOf(OWNER_STAFF);
    expect(within(ownerStaff).getByText(`Khách của ${STAFF_ME.fullName}`)).toBeInTheDocument();
    expect(
      within(ownerStaff).getByRole('switch', { name: `Bật ${OWNER_STAFF.title}` }),
    ).not.toBeChecked();
    expect(within(rowOf(OWNER_ADMIN)).getByText('Khách của tôi')).toBeInTheDocument();
  });

  it('shows a skeleton while the list loads', async () => {
    const api = announcementsApi([ALL], {
      'get /announcements': () => new Promise<FakeReply>(() => {}),
    });
    renderApp('/announcements', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/announcements')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the API error without the table or the empty state', async () => {
    announcementsApi([ALL], {
      'get /announcements': () => apiError(500, ErrorCode.INTERNAL_ERROR),
    });
    renderApp('/announcements', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(document.querySelector('.ant-alert-error')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
  });

  it('shows the empty state with a create button', async () => {
    announcementsApi([]);
    renderApp('/announcements', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Tạo thông báo' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Tạo thông báo' })[1]!);
    await waitFor(() => expect(drawer()).toBeVisible());
  });

  it('blocks empty fields, then creates with a multi-line content and ISO times', async () => {
    const api = await renderLoaded();

    const openedAt = new Date();
    await openCreate();
    // Mặc định là bây giờ theo giờ VN (tròn phút); chấp nhận phút kế tiếp nếu đồng hồ vừa qua phút.
    expect([formatVnDateTime(openedAt), formatVnDateTime(new Date())]).toContain(
      (within(drawer()).getByLabelText('Bắt đầu') as HTMLInputElement).value,
    );
    expect(
      within(drawer()).getByText('Tạo thông báo', { selector: '.ant-drawer-title' }),
    ).toBeInTheDocument();
    expect(within(radioGroup('Mức độ')).getByLabelText('Thông tin')).toBeChecked();
    expect(within(radioGroup('Đối tượng')).getByLabelText('Tất cả khách')).toBeChecked();
    expect(within(drawer()).getByLabelText('Kết thúc')).toHaveValue('');
    expect(within(drawer()).getByLabelText('Kết thúc')).toHaveAttribute(
      'placeholder',
      'Không thời hạn',
    );
    expect(within(drawer()).getByRole('switch', { name: 'Bật' })).toBeChecked();

    fireEvent.click(submitButton('Tạo thông báo'));
    expect(
      await within(drawer()).findByText(ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE),
    ).toBeInTheDocument();
    expect(
      await within(drawer()).findByText(ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE),
    ).toBeInTheDocument();
    expect(callsOf(api, 'post', '/announcements')).toHaveLength(0);

    type('Tiêu đề', '  Bảo trì tối nay ');
    type('Nội dung', `${MULTILINE}\n`);
    fireEvent.click(within(radioGroup('Mức độ')).getByLabelText('Cảnh báo'));
    pickDateTime('Bắt đầu', '13/12/2026 08:00');
    pickDateTime('Kết thúc', '20/12/2026 23:59');
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Kết thúc')).toHaveValue('20/12/2026 23:59'),
    );
    fireEvent.click(submitButton('Tạo thông báo'));

    await waitFor(() => expect(callsOf(api, 'post', '/announcements')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/announcements')[0]!)).toEqual({
      title: 'Bảo trì tối nay',
      content: MULTILINE,
      level: 'WARNING',
      target: 'ALL',
      planId: null,
      startsAt: '2026-12-13T01:00:00.000Z',
      endsAt: DEC_20_LATE,
      isActive: true,
    });
    expect(await screen.findByText('Đã tạo thông báo.')).toBeInTheDocument();
    await waitFor(() => expect(within(rowOf({ ...ALL, id: NEW_ID })).getByText('Bảo trì tối nay')));
  });

  it('blocks an end not after the start before sending', async () => {
    const api = await renderLoaded();

    await openCreate();
    type('Tiêu đề', 'Bảo trì');
    type('Nội dung', 'Nội dung');
    pickDateTime('Bắt đầu', '13/12/2026 08:00');
    pickDateTime('Kết thúc', '13/12/2026 08:00');
    fireEvent.click(submitButton('Tạo thông báo'));

    expect(
      await within(formItem('Kết thúc')).findByText(ANNOUNCEMENT_TIME_ORDER_MESSAGE),
    ).toBeInTheDocument();
    expect(callsOf(api, 'post', '/announcements')).toHaveLength(0);
  });

  it('lets ADMIN choose "Theo gói", requiring a plan', async () => {
    const api = await renderLoaded();

    await openCreate();
    expect(within(drawer()).queryByLabelText('Gói')).not.toBeInTheDocument();
    expect(callsOf(api, 'get', '/plans')).toHaveLength(0);
    for (const label of ['Tất cả khách', 'Theo gói', 'Khách của tôi']) {
      expect(within(radioGroup('Đối tượng')).getByLabelText(label)).toBeInTheDocument();
    }
    type('Tiêu đề', 'Ưu đãi');
    type('Nội dung', 'Giảm 10%.');
    fireEvent.click(within(radioGroup('Đối tượng')).getByLabelText('Theo gói'));
    await waitFor(() => expect(within(drawer()).getByLabelText('Gói')).toBeInTheDocument());
    await waitFor(() => expect(callsOf(api, 'get', '/plans')).toHaveLength(1));

    fireEvent.click(submitButton('Tạo thông báo'));
    expect(
      await within(formItem('Gói')).findByText(ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE),
    ).toBeInTheDocument();
    expect(callsOf(api, 'post', '/announcements')).toHaveLength(0);

    await choose('Gói', PLAN_G.name);
    fireEvent.click(submitButton('Tạo thông báo'));
    await waitFor(() => expect(callsOf(api, 'post', '/announcements')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/announcements')[0]!)).toMatchObject({
      target: 'PLAN',
      planId: PLAN_G.id,
    });
  });

  it('puts a 400 field error of the API under its field', async () => {
    const api = await renderLoaded(
      announcementsApi(undefined, {
        'post /announcements': () => ({
          status: 400,
          data: {
            error: {
              code: ErrorCode.VALIDATION_ERROR,
              message: ERROR_MESSAGES.VALIDATION_ERROR,
              details: { fields: [{ field: 'endsAt', message: ANNOUNCEMENT_TIME_ORDER_MESSAGE }] },
            },
          },
        }),
      }),
    );

    await openCreate();
    type('Tiêu đề', 'Bảo trì');
    type('Nội dung', 'Nội dung');
    fireEvent.click(submitButton('Tạo thông báo'));

    await waitFor(() => expect(callsOf(api, 'post', '/announcements')).toHaveLength(1));
    expect(
      await within(formItem('Kết thúc')).findByText(ANNOUNCEMENT_TIME_ORDER_MESSAGE),
    ).toBeInTheDocument();
    expect(drawer()).toBeVisible();
  });

  it('labels "Khách của …" with the creator when ADMIN edits an OWNER announcement of a staff member', async () => {
    await renderLoaded();

    fireEvent.click(within(rowOf(OWNER_STAFF)).getByRole('button', { name: 'Sửa' }));
    const label = `Khách của ${STAFF_ME.fullName}`;
    await waitFor(() =>
      expect(within(radioGroup('Đối tượng')).getByLabelText(label)).toBeChecked(),
    );
    expect(
      within(radioGroup('Đối tượng')).queryByLabelText('Khách của tôi'),
    ).not.toBeInTheDocument();
  });

  it('edits only the changed fields', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(BY_PLAN)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Tiêu đề')).toHaveValue(BY_PLAN.title),
    );
    expect(
      within(drawer()).getByText('Sửa thông báo', { selector: '.ant-drawer-title' }),
    ).toBeInTheDocument();
    expect(within(radioGroup('Mức độ')).getByLabelText('Cảnh báo')).toBeChecked();
    expect(within(radioGroup('Đối tượng')).getByLabelText('Theo gói')).toBeChecked();
    expect(await within(formItem('Gói')).findByTitle(PLAN_G.name)).toBeInTheDocument();
    expect(within(drawer()).getByLabelText('Bắt đầu')).toHaveValue('12/12/2026 08:00');
    expect(within(drawer()).getByLabelText('Kết thúc')).toHaveValue('20/12/2026 23:59');

    type('Nội dung', ` Dòng 1\nDòng 2 `);
    fireEvent.click(submitButton('Lưu'));

    await waitFor(() =>
      expect(callsOf(api, 'patch', `/announcements/${BY_PLAN.id}`)).toHaveLength(1),
    );
    expect(body(callsOf(api, 'patch', `/announcements/${BY_PLAN.id}`)[0]!)).toEqual({
      content: 'Dòng 1\nDòng 2',
    });
    expect(await screen.findByText('Đã lưu thông báo.')).toBeInTheDocument();
  });

  it('sends a cleared end as null', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(BY_PLAN)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText('Kết thúc')).toHaveValue('20/12/2026 23:59'),
    );
    const clear = formItem('Kết thúc').querySelector<HTMLElement>('.ant-picker-clear');
    if (!clear) {
      throw new Error('Ô Kết thúc không có nút xóa');
    }
    fireEvent.mouseDown(clear);
    fireEvent.mouseUp(clear);
    fireEvent.click(clear);
    await waitFor(() => expect(within(drawer()).getByLabelText('Kết thúc')).toHaveValue(''));
    fireEvent.click(submitButton('Lưu'));

    await waitFor(() =>
      expect(callsOf(api, 'patch', `/announcements/${BY_PLAN.id}`)).toHaveLength(1),
    );
    expect(body(callsOf(api, 'patch', `/announcements/${BY_PLAN.id}`)[0]!)).toEqual({
      endsAt: null,
    });
  });

  it('closes the drawer without a request when nothing changes', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(ALL)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() => expect(within(drawer()).getByLabelText('Tiêu đề')).toHaveValue(ALL.title));
    type('Tiêu đề', ` ${ALL.title} `);
    fireEvent.click(submitButton('Lưu'));

    await waitFor(() => expect(document.querySelector('.ant-drawer-open')).not.toBeInTheDocument());
    expect(api.calls.filter((call) => call.method === 'patch')).toEqual([]);
  });

  it('turns an announcement off with the switch, sending only isActive', async () => {
    const api = await renderLoaded();
    const allSwitch = () => screen.getByRole('switch', { name: `Bật ${ALL.title}` });

    fireEvent.click(allSwitch());

    await waitFor(() =>
      expect(callsOf(api, 'patch', `/announcements/${ALL.id}`).map(body)).toEqual([
        { isActive: false },
      ]),
    );
    expect(await screen.findByText('Đã tắt thông báo.')).toBeInTheDocument();
    await waitFor(() => expect(allSwitch()).not.toBeChecked());
  });

  it('deletes an announcement through the confirmation and removes its row', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(OWNER_STAFF)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    await waitFor(() =>
      expect(callsOf(api, 'delete', `/announcements/${OWNER_STAFF.id}`)).toHaveLength(1),
    );
    expect(await screen.findByText('Đã xóa thông báo.')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector(`tbody tr[data-row-key="${OWNER_STAFF.id}"]`)).toBeNull(),
    );
  });

  it('previews the announcement like the in-app box: title, line breaks, level color, button', async () => {
    await renderLoaded();

    await openCreate();
    expect(previewBox()).toHaveAttribute('data-level', 'INFO');
    expect(within(preview()).getByTestId('preview-title-bar')).toHaveStyle({
      backgroundColor: '#1677ff',
    });
    expect(previewBox()).toHaveStyle({ borderColor: '#1677ff' });

    type('Tiêu đề', 'Bảo trì tối nay');
    // Dòng trống ở hai đầu bị bỏ như khi lưu; xuống dòng ở giữa giữ nguyên.
    type('Nội dung', `\n\n  ${MULTILINE}  \n\n`);
    await waitFor(() => expect(within(preview()).getByText('Bảo trì tối nay')).toBeInTheDocument());
    const content = within(preview()).getByTestId('preview-content');
    expect(content.textContent).toBe(MULTILINE);
    expect(content).toHaveStyle({ whiteSpace: 'pre-wrap' });
    expect(within(preview()).getByText('Thông tin')).toBeInTheDocument();
    expect(within(preview()).getByRole('button', { name: 'Đã hiểu' })).toBeInTheDocument();

    fireEvent.click(within(radioGroup('Mức độ')).getByLabelText('Cảnh báo'));
    await waitFor(() => expect(previewBox()).toHaveAttribute('data-level', 'WARNING'));
    expect(within(preview()).getByTestId('preview-title-bar')).toHaveStyle({
      backgroundColor: '#fa8c16',
    });
    expect(within(preview()).getByText('Cảnh báo')).toBeInTheDocument();

    // [Đã hiểu] chỉ để xem: không đóng Drawer, không gửi gì.
    fireEvent.click(within(preview()).getByRole('button', { name: 'Đã hiểu' }));
    expect(drawer()).toBeVisible();
  });

  describe('as STAFF', () => {
    const session: TestSession = { me: STAFF_ME };

    it('shows only "Khách của tôi" and never requests the plans', async () => {
      const api = announcementsApi([OWNER_STAFF], {}, STAFF_ME);
      await renderLoaded(api, session, OWNER_STAFF.title);

      expect(within(rowOf(OWNER_STAFF)).getByText('Khách của tôi')).toBeInTheDocument();
      await openCreate();
      const target = radioGroup('Đối tượng');
      expect(within(target).getAllByRole('radio')).toHaveLength(1);
      expect(within(target).getByLabelText('Khách của tôi')).toBeChecked();
      expect(within(target).queryByLabelText('Tất cả khách')).not.toBeInTheDocument();
      expect(within(target).queryByLabelText('Theo gói')).not.toBeInTheDocument();

      type('Tiêu đề', 'Của An');
      type('Nội dung', 'Dòng 1\nDòng 2');
      fireEvent.click(submitButton('Tạo thông báo'));

      await waitFor(() => expect(callsOf(api, 'post', '/announcements')).toHaveLength(1));
      expect(body(callsOf(api, 'post', '/announcements')[0]!)).toMatchObject({
        target: 'OWNER',
        planId: null,
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(api.callsTo('/plans')).toEqual([]);
    });

    it('moves an announcement that ADMIN set to ALL back to "Khách của tôi" when saving', async () => {
      const movedByAdmin = { ...OWNER_STAFF, target: 'ALL' as const };
      const api = announcementsApi([movedByAdmin], {}, STAFF_ME);
      await renderLoaded(api, session, OWNER_STAFF.title);

      fireEvent.click(within(rowOf(movedByAdmin)).getByRole('button', { name: 'Sửa' }));
      await waitFor(() =>
        expect(within(radioGroup('Đối tượng')).getByLabelText('Khách của tôi')).toBeChecked(),
      );
      fireEvent.click(submitButton('Lưu'));

      await waitFor(() =>
        expect(callsOf(api, 'patch', `/announcements/${OWNER_STAFF.id}`)).toHaveLength(1),
      );
      expect(body(callsOf(api, 'patch', `/announcements/${OWNER_STAFF.id}`)[0]!)).toEqual({
        target: 'OWNER',
      });
      expect(api.callsTo('/plans')).toEqual([]);
    });
  });
});
