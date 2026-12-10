import { ERROR_MESSAGES, ErrorCode, type PlanItem } from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { queryClient } from '../../api/query-client';
import {
  ADMIN_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const TIME = '2026-12-01T03:00:00.000Z';
const G1: PlanItem = {
  id: '61111111-1111-4111-8111-111111111111',
  name: 'Gói 1 tháng',
  description: 'Dùng thử nghiêm túc',
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 500_000,
  maxDevices: 1,
  sortOrder: 0,
  isActive: true,
  isDefaultRenewal: true,
  createdAt: TIME,
  updatedAt: TIME,
};
const G2: PlanItem = {
  ...G1,
  id: '62222222-2222-4222-8222-222222222222',
  name: 'Gói 3 tháng',
  description: null,
  durationValue: 3,
  price: 1_250_000,
  maxDevices: 2,
  sortOrder: 1,
  isDefaultRenewal: false,
};
const G3: PlanItem = {
  ...G1,
  id: '63333333-3333-4333-8333-333333333333',
  name: 'Gói năm',
  description: null,
  durationValue: 1,
  durationUnit: 'YEAR',
  price: 4_000_000,
  sortOrder: 2,
  isActive: false,
  isDefaultRenewal: false,
};
const NEW_ID = '64444444-4444-4444-8444-444444444444';
const EMPTY_TEXT = 'Chưa có gói nào. Tạo gói đầu tiên';
const DELETE_CONFIRM = 'Xóa gói này? Đơn cũ vẫn giữ gói.';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `plansApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/**
 * API giả có trạng thái như server: tạo, sửa (đặt mặc định bỏ cờ gói khác), xóa, sắp xếp đổi danh
 * sách mà `GET /plans` trả về.
 */
function plansApi(initial: PlanItem[] = [G1, G2, G3], overrides: Overrides = {}) {
  let plans = initial.map((plan) => ({ ...plan }));
  const api = mockApi((config): FakeReply | Promise<FakeReply> => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    if (key === 'get /plans') {
      return { status: 200, data: plans };
    }
    if (key === 'post /plans') {
      const created = {
        ...G1,
        isDefaultRenewal: false,
        ...body(config),
        id: NEW_ID,
        sortOrder: plans.length,
      } as PlanItem;
      plans = [...plans, created];
      return { status: 201, data: created };
    }
    if (key === 'post /plans/reorder') {
      const ids = body(config).ids as string[];
      plans = ids.map((id, index) => ({
        ...plans.find((plan) => plan.id === id)!,
        sortOrder: index,
      }));
      return { status: 200, data: plans };
    }
    const match = /^(patch|delete) \/plans\/(.+)$/.exec(key);
    const target = match && plans.find((plan) => plan.id === match[2]);
    if (match && target) {
      if (match[1] === 'delete') {
        plans = plans.filter((plan) => plan.id !== target.id);
        return { status: 204 };
      }
      const input = body(config);
      if (input.isDefaultRenewal === true) {
        plans = plans.map((plan) => ({ ...plan, isDefaultRenewal: false }));
      }
      plans = plans.map((plan) => (plan.id === target.id ? { ...plan, ...input } : plan));
      return { status: 200, data: plans.find((plan) => plan.id === target.id) };
    }
    return { status: 404, data: {} };
  });
  return api;
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(api: FakeApi = plansApi()): Promise<FakeApi> {
  renderApp('/plans', { me: ADMIN_ME });
  await screen.findByText(G1.name);
  return api;
}

/** id các dòng của bảng theo thứ tự hiển thị (`data-row-key` của antd). */
function rowIds(): (string | null)[] {
  return Array.from(document.querySelectorAll('tbody tr.ant-table-row')).map((row) =>
    row.getAttribute('data-row-key'),
  );
}

function rowOf(plan: PlanItem): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tbody tr[data-row-key="${plan.id}"]`);
  if (!row) {
    throw new Error(`Không thấy dòng của ${plan.name}`);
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

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

/** Bấm nút `name` trong popover xác nhận đang mở. */
async function confirm(title: string, name: string) {
  const popover = (await screen.findByText(title)).closest<HTMLElement>('.ant-popover');
  if (!popover) {
    throw new Error(`Không thấy hộp xác nhận ${title}`);
  }
  fireEvent.click(within(popover).getByRole('button', { name }));
}

/** Kéo dòng `from` rồi thả lên dòng `to`. */
function drag(from: PlanItem, to: PlanItem) {
  fireEvent.dragStart(rowOf(from));
  fireEvent.dragEnter(rowOf(to));
  fireEvent.dragOver(rowOf(to));
  fireEvent.drop(rowOf(to));
  fireEvent.dragEnd(rowOf(from));
}

describe('PlansPage', () => {
  it('shows every column in the API order with money, duration and flags', async () => {
    await renderLoaded(plansApi([G3, G1, G2]));

    expect(screen.getByRole('heading', { name: 'Gói & giá' })).toBeInTheDocument();
    for (const title of [
      'Tên gói',
      'Thời hạn',
      'Giá',
      'Số máy',
      'Đang bán',
      'Mặc định khi gia hạn',
      'Thao tác',
    ]) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }
    expect(rowIds()).toEqual([G3.id, G1.id, G2.id]);

    const g2 = rowOf(G2);
    expect(within(g2).getByText('1.250.000 ₫')).toBeInTheDocument();
    expect(within(g2).getByText('3 tháng')).toBeInTheDocument();
    expect(within(g2).getByText('2')).toBeInTheDocument();
    expect(within(g2).getByRole('button', { name: 'Đặt làm mặc định' })).toBeInTheDocument();
    expect(within(g2).getByRole('switch', { name: `Đang bán ${G2.name}` })).toBeChecked();

    const g1 = rowOf(G1);
    expect(within(g1).getByText(G1.description!)).toBeInTheDocument();
    expect(within(g1).getByText('500.000 ₫')).toBeInTheDocument();
    expect(within(g1).getByText('Mặc định')).toBeInTheDocument();
    expect(within(g1).queryByRole('button', { name: 'Đặt làm mặc định' })).not.toBeInTheDocument();

    const g3 = rowOf(G3);
    expect(within(g3).getByText('1 năm')).toBeInTheDocument();
    expect(within(g3).getByRole('switch', { name: `Đang bán ${G3.name}` })).not.toBeChecked();
    expect(within(g3).getByTitle('Kéo để đổi thứ tự')).toHaveTextContent('⠿');
  });

  it('shows the empty state with a create button', async () => {
    plansApi([]);
    renderApp('/plans', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Tạo gói' })).toHaveLength(2);
  });

  it('shows the API error without a table', async () => {
    plansApi([], { 'get /plans': () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/plans', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
  });

  it('shows a skeleton while loading', async () => {
    const api = plansApi([], { 'get /plans': () => new Promise<FakeReply>(() => {}) });
    renderApp('/plans', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/plans')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('blocks an empty name before sending, then creates a plan and shows it', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo gói' }));
    await waitFor(() => expect(drawer()).toBeVisible());
    type('Thời hạn', '');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo gói' }));

    expect(await within(drawer()).findByText('Nhập tên gói.')).toBeInTheDocument();
    expect(await within(drawer()).findByText('Nhập giá.')).toBeInTheDocument();
    // Lỗi của ô con `noStyle` hiện dưới hàng "Thời hạn".
    const durationRow = within(drawer())
      .getByLabelText('Thời hạn')
      .closest<HTMLElement>('.ant-form-item:not(.ant-form-item-no-style)');
    expect(await within(durationRow!).findByText('Nhập thời hạn.')).toBeInTheDocument();
    expect(callsOf(api, 'post', '/plans')).toHaveLength(0);

    type('Tên gói', '  Gói 6 tháng ');
    type('Mô tả', '');
    type('Thời hạn', '6');
    type('Giá', '2400000');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo gói' }));

    await waitFor(() => expect(callsOf(api, 'post', '/plans')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/plans')[0]!)).toEqual({
      name: 'Gói 6 tháng',
      description: null,
      durationValue: 6,
      durationUnit: 'MONTH',
      price: 2_400_000,
      maxDevices: 1,
      isActive: true,
      isDefaultRenewal: false,
    });
    expect(await screen.findByText('Đã tạo gói.')).toBeInTheDocument();
    const created = await screen.findByText('Gói 6 tháng');
    const row = created.closest<HTMLElement>('tr')!;
    expect(within(row).getByText('6 tháng')).toBeInTheDocument();
    expect(within(row).getByText('2.400.000 ₫')).toBeInTheDocument();
  });

  it('edits a plan and sends only the changed fields', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(G2)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() => expect(within(drawer()).getByLabelText('Tên gói')).toHaveValue(G2.name));
    expect(within(drawer()).getByText('Sửa gói')).toBeInTheDocument();
    type('Giá', '1300000');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', `/plans/${G2.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/plans/${G2.id}`)[0]!)).toEqual({ price: 1_300_000 });
    expect(await screen.findByText('Đã lưu gói.')).toBeInTheDocument();
    expect(await within(rowOf(G2)).findByText('1.300.000 ₫')).toBeInTheDocument();
  });

  it('takes a plan off sale with the switch', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('switch', { name: `Đang bán ${G1.name}` }));

    await waitFor(() => expect(callsOf(api, 'patch', `/plans/${G1.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/plans/${G1.id}`)[0]!)).toEqual({ isActive: false });
    expect(await screen.findByText('Đã ngừng bán gói.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: `Đang bán ${G1.name}` })).not.toBeChecked(),
    );
  });

  it('moves the default tag to the plan set as default', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(G2)).getByRole('button', { name: 'Đặt làm mặc định' }));

    await waitFor(() => expect(callsOf(api, 'patch', `/plans/${G2.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/plans/${G2.id}`)[0]!)).toEqual({ isDefaultRenewal: true });
    expect(await screen.findByText('Đã đặt gói mặc định khi gia hạn.')).toBeInTheDocument();
    expect(await within(rowOf(G2)).findByText('Mặc định')).toBeInTheDocument();
    expect(within(rowOf(G1)).queryByText('Mặc định')).not.toBeInTheDocument();
    expect(within(rowOf(G1)).getByRole('button', { name: 'Đặt làm mặc định' })).toBeInTheDocument();
  });

  it('reorders by dragging G3 onto G1, at once and after reloading the app', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let serverPlans: PlanItem[] = [G1, G2, G3];
    const api = plansApi(serverPlans, {
      'post /plans/reorder': async (config) => {
        await held;
        const ids = body(config).ids as string[];
        serverPlans = ids.map((id) => serverPlans.find((plan) => plan.id === id)!);
        return { status: 200, data: serverPlans };
      },
      'get /plans': () => ({ status: 200, data: serverPlans }),
    });
    const view = renderApp('/plans', { me: ADMIN_ME });
    await screen.findByText(G1.name);
    expect(rowIds()).toEqual([G1.id, G2.id, G3.id]);

    drag(G3, G1);

    await waitFor(() => expect(callsOf(api, 'post', '/plans/reorder')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/plans/reorder')[0]!)).toEqual({
      ids: [G3.id, G1.id, G2.id],
    });
    // Bảng đổi thứ tự ngay, trước khi server trả lời.
    await waitFor(() => expect(rowIds()).toEqual([G3.id, G1.id, G2.id]));

    release();
    expect(await screen.findByText('Đã lưu thứ tự gói.')).toBeInTheDocument();
    expect(rowIds()).toEqual([G3.id, G1.id, G2.id]);

    view.unmount();
    queryClient.clear();
    renderApp('/plans', { me: ADMIN_ME });
    await screen.findByText(G1.name);
    expect(rowIds()).toEqual([G3.id, G1.id, G2.id]);
  });

  it('restores the old order when the reorder fails', async () => {
    const api = await renderLoaded(
      plansApi([G1, G2, G3], {
        'post /plans/reorder': () => apiError(409, ErrorCode.CONFLICT),
      }),
    );

    drag(G3, G1);

    await waitFor(() => expect(callsOf(api, 'post', '/plans/reorder')).toHaveLength(1));
    expect(await screen.findByText(ERROR_MESSAGES.CONFLICT)).toBeInTheDocument();
    await waitFor(() => expect(rowIds()).toEqual([G1.id, G2.id, G3.id]));
  });

  it('ignores a drop on the dragged row itself', async () => {
    const api = await renderLoaded();

    drag(G2, G2);

    expect(callsOf(api, 'post', '/plans/reorder')).toHaveLength(0);
    expect(rowIds()).toEqual([G1.id, G2.id, G3.id]);
  });

  it('deletes a plan through the confirmation and removes its row', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(G2)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    await waitFor(() => expect(callsOf(api, 'delete', `/plans/${G2.id}`)).toHaveLength(1));
    expect(await screen.findByText('Đã xóa gói.')).toBeInTheDocument();
    await waitFor(() => expect(rowIds()).toEqual([G1.id, G3.id]));
  });

  it('reloads the list when a plan was already deleted elsewhere (404)', async () => {
    let served = [G1, G2, G3];
    const api = await renderLoaded(
      plansApi([G1, G2, G3], {
        'get /plans': () => ({ status: 200, data: served }),
        [`delete /plans/${G2.id}`]: () => {
          served = [G1, G3];
          return apiError(404, ErrorCode.NOT_FOUND);
        },
      }),
    );

    fireEvent.click(within(rowOf(G2)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    expect(await screen.findByText(ERROR_MESSAGES.NOT_FOUND)).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/plans').length).toBeGreaterThan(1));
    await waitFor(() => expect(rowIds()).toEqual([G1.id, G3.id]));
  });
});
