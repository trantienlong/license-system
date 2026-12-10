import {
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_FIXED_MESSAGE,
  DISCOUNT_PERCENT_MESSAGE,
  ERROR_MESSAGES,
  ErrorCode,
  type DiscountCodeItem,
  type PlanItem,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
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
const G2: PlanItem = { ...G1, id: '62222222-2222-4222-8222-222222222222', name: 'Gói 3 tháng' };
const DELETED_PLAN_ID = '69999999-9999-4999-8999-999999999999';

/** 01/12/2026 00:00:00 và 31/12/2026 23:59:59 giờ VN. */
const DEC_1_START = '2026-11-30T17:00:00.000Z';
const DEC_31_END = '2026-12-31T16:59:59.000Z';

const D1: DiscountCodeItem = {
  id: 'd1111111-1111-4111-8111-111111111111',
  code: 'GIAM15',
  type: 'PERCENT',
  value: 15,
  startsAt: DEC_1_START,
  endsAt: DEC_31_END,
  maxUses: 10,
  usedCount: 3,
  planIds: [G1.id],
  isActive: true,
  createdAt: TIME,
  updatedAt: TIME,
};
const D2: DiscountCodeItem = {
  ...D1,
  id: 'd2222222-2222-4222-8222-222222222222',
  code: 'TET30K',
  type: 'FIXED',
  value: 30_000,
  startsAt: null,
  endsAt: null,
  maxUses: null,
  usedCount: 0,
  planIds: [],
  isActive: false,
};
const D3: DiscountCodeItem = {
  ...D1,
  id: 'd3333333-3333-4333-8333-333333333333',
  code: 'TU',
  value: 5,
  endsAt: null,
  planIds: [G2.id, DELETED_PLAN_ID],
};
const D4: DiscountCodeItem = {
  ...D1,
  id: 'd4444444-4444-4444-8444-444444444444',
  code: 'DEN',
  startsAt: null,
};
const NEW_ID = 'd5555555-5555-4555-8555-555555555555';
const EMPTY_TEXT = 'Chưa có mã giảm giá nào. Tạo mã đầu tiên';
const DELETE_CONFIRM = 'Xóa mã này? Đơn đã dùng mã vẫn giữ số tiền đã giảm.';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `discountsApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/** Mốc lưu của ngày VN `YYYY-MM-DD` như server: 00:00:00 hoặc 23:59:59 giờ VN. */
function vnBound(date: unknown, time: string): string | null {
  return typeof date === 'string' ? new Date(`${date}T${time}+07:00`).toISOString() : null;
}

/** Cột lưu từ body tạo / sửa (ngày đổi sang mốc như server). */
function columnsOf(input: Record<string, unknown>): Partial<DiscountCodeItem> {
  const { startDate, endDate, ...rest } = input;
  return {
    ...(rest as Partial<DiscountCodeItem>),
    ...(startDate !== undefined && { startsAt: vnBound(startDate, '00:00:00') }),
    ...(endDate !== undefined && { endsAt: vnBound(endDate, '23:59:59') }),
  };
}

/** API giả có trạng thái như server: tạo, sửa, xóa đổi danh sách mà `GET` trả về. */
function discountsApi(
  initial: DiscountCodeItem[] = [D1, D2, D3, D4],
  overrides: Overrides = {},
  plans: PlanItem[] = [G1, G2],
) {
  let codes = initial.map((code) => ({ ...code }));
  return mockApi((config): FakeReply | Promise<FakeReply> => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    if (key === 'get /plans') {
      return { status: 200, data: plans };
    }
    if (key === 'get /discount-codes') {
      return { status: 200, data: codes };
    }
    if (key === 'post /discount-codes') {
      const created = {
        ...D1,
        ...columnsOf(body(config)),
        id: NEW_ID,
        usedCount: 0,
      } as DiscountCodeItem;
      codes = [created, ...codes];
      return { status: 201, data: created };
    }
    const match = /^(patch|delete) \/discount-codes\/(.+)$/.exec(key);
    const target = match && codes.find((code) => code.id === match[2]);
    if (match && target) {
      if (match[1] === 'delete') {
        codes = codes.filter((code) => code.id !== target.id);
        return { status: 204 };
      }
      const updated = { ...target, ...columnsOf(body(config)) };
      codes = codes.map((code) => (code.id === target.id ? updated : code));
      return { status: 200, data: updated };
    }
    return { status: 404, data: {} };
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

async function renderLoaded(api: FakeApi = discountsApi()): Promise<FakeApi> {
  renderApp('/discounts', { me: ADMIN_ME });
  await screen.findByText(D1.code);
  return api;
}

function rowOf(code: DiscountCodeItem): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tbody tr[data-row-key="${code.id}"]`);
  if (!row) {
    throw new Error(`Không thấy dòng của ${code.code}`);
  }
  return row;
}

function rowWithCode(code: string): HTMLElement {
  const cell = screen.getByText(code, { selector: 'td' });
  const row = cell.closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng của ${code}`);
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

/** Gõ ngày `DD/MM/YYYY` vào ô chọn ngày rồi Enter. */
function pickDate(label: string, value: string) {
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
  fireEvent.click(screen.getByRole('button', { name: 'Tạo mã' }));
  await waitFor(() => expect(drawer()).toBeVisible());
}

describe('DiscountsPage', () => {
  it('shows every column with the value, validity, usage and plans formatted', async () => {
    await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Mã giảm giá' })).toBeInTheDocument();
    for (const title of [
      'Mã',
      'Loại',
      'Giá trị',
      'Hiệu lực',
      'Đã dùng / Tối đa',
      'Gói áp dụng',
      'Bật',
      'Thao tác',
    ]) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }

    const d1 = rowOf(D1);
    expect(within(d1).getByText('Phần trăm')).toBeInTheDocument();
    expect(within(d1).getByText('15%')).toBeInTheDocument();
    expect(within(d1).getByText('01/12/2026 – 31/12/2026')).toBeInTheDocument();
    expect(within(d1).getByText('3 / 10')).toBeInTheDocument();
    expect(within(d1).getByText(G1.name)).toBeInTheDocument();
    expect(within(d1).getByRole('switch', { name: `Bật ${D1.code}` })).toBeChecked();
    expect(within(d1).getByRole('button', { name: 'Sửa' })).toBeInTheDocument();
    expect(within(d1).getByRole('button', { name: 'Xóa' })).toBeInTheDocument();

    const d2 = rowOf(D2);
    expect(within(d2).getByText('Số tiền')).toBeInTheDocument();
    expect(within(d2).getByText('30.000 ₫')).toBeInTheDocument();
    expect(within(d2).getByText('Không giới hạn')).toBeInTheDocument();
    expect(within(d2).getByText('0 / Không giới hạn')).toBeInTheDocument();
    expect(within(d2).getByText('Mọi gói')).toBeInTheDocument();
    expect(within(d2).getByRole('switch', { name: `Bật ${D2.code}` })).not.toBeChecked();

    const d3 = rowOf(D3);
    expect(within(d3).getByText('Từ 01/12/2026')).toBeInTheDocument();
    expect(within(d3).getByText(G2.name)).toBeInTheDocument();
    expect(within(d3).getByText('Gói đã xóa')).toBeInTheDocument();

    expect(within(rowOf(D4)).getByText('Đến 31/12/2026')).toBeInTheDocument();
  });

  it('shows the empty state with a create button', async () => {
    discountsApi([]);
    renderApp('/discounts', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Tạo mã' })).toHaveLength(2);
  });

  it.each(['get /discount-codes', 'get /plans'])(
    'shows the API error of %s without a table',
    async (failing) => {
      discountsApi([D1], { [failing]: () => apiError(500, ErrorCode.INTERNAL_ERROR) });
      renderApp('/discounts', { me: ADMIN_ME });

      expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
    },
  );

  it('shows a skeleton while loading', async () => {
    const api = discountsApi([], {
      'get /discount-codes': () => new Promise<FakeReply>(() => {}),
    });
    renderApp('/discounts', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/discount-codes')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('blocks empty and out-of-range fields before sending, then creates a normalized code', async () => {
    const api = await renderLoaded();

    await openCreate();
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));
    expect(await within(drawer()).findByText('Nhập mã.')).toBeInTheDocument();
    expect(await within(drawer()).findByText('Nhập giá trị giảm.')).toBeInTheDocument();

    type('Mã', ' giam50 ');
    type('Giá trị', '101');
    pickDate('Ngày bắt đầu', '31/12/2026');
    pickDate('Ngày kết thúc', '01/12/2026');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));
    expect(await within(drawer()).findByText(DISCOUNT_PERCENT_MESSAGE)).toBeInTheDocument();
    expect(await within(drawer()).findByText(DISCOUNT_DATE_ORDER_MESSAGE)).toBeInTheDocument();
    expect(callsOf(api, 'post', '/discount-codes')).toHaveLength(0);

    type('Giá trị', '50');
    pickDate('Ngày bắt đầu', '01/12/2026');
    pickDate('Ngày kết thúc', '31/12/2026');
    type('Lượt tối đa', '10');
    await choose('Gói áp dụng', G1.name);
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));

    await waitFor(() => expect(callsOf(api, 'post', '/discount-codes')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/discount-codes')[0]!)).toEqual({
      code: 'GIAM50',
      type: 'PERCENT',
      value: 50,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      maxUses: 10,
      planIds: [G1.id],
      isActive: true,
    });
    expect(await screen.findByText('Đã tạo mã giảm giá.')).toBeInTheDocument();
    const row = await waitFor(() => rowWithCode('GIAM50'));
    expect(within(row).getByText('50%')).toBeInTheDocument();
    expect(within(row).getByText('01/12/2026 – 31/12/2026')).toBeInTheDocument();
    expect(within(row).getByText('0 / 10')).toBeInTheDocument();
    expect(within(row).getByText(G1.name)).toBeInTheDocument();
  });

  it('creates a FIXED code for every plan without limits', async () => {
    const api = await renderLoaded();

    await openCreate();
    type('Mã', 'tet');
    fireEvent.click(within(drawer()).getByRole('radio', { name: 'Số tiền' }));
    type('Giá trị', '0');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));
    expect(await within(drawer()).findByText(DISCOUNT_FIXED_MESSAGE)).toBeInTheDocument();

    type('Giá trị', '30000');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));

    await waitFor(() => expect(callsOf(api, 'post', '/discount-codes')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/discount-codes')[0]!)).toEqual({
      code: 'TET',
      type: 'FIXED',
      value: 30_000,
      startDate: null,
      endDate: null,
      maxUses: null,
      planIds: [],
      isActive: true,
    });
    const row = await waitFor(() => rowWithCode('TET'));
    expect(within(row).getByText('30.000 ₫')).toBeInTheDocument();
    expect(within(row).getByText('Mọi gói')).toBeInTheDocument();
  });

  it('shows a taken code under the code field', async () => {
    const api = await renderLoaded(
      discountsApi([D1], {
        'post /discount-codes': () => apiError(409, ErrorCode.DISCOUNT_CODE_TAKEN),
      }),
    );

    await openCreate();
    type('Mã', 'giam15');
    type('Giá trị', '10');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo mã' }));

    await waitFor(() => expect(callsOf(api, 'post', '/discount-codes')).toHaveLength(1));
    expect(
      await within(drawer()).findByText(ERROR_MESSAGES.DISCOUNT_CODE_TAKEN),
    ).toBeInTheDocument();
  });

  it('edits a code and sends only the changed fields', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(D1)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() => expect(within(drawer()).getByLabelText('Mã')).toHaveValue(D1.code));
    expect(within(drawer()).getByText('Sửa mã giảm giá')).toBeInTheDocument();
    expect(within(drawer()).getByLabelText('Ngày bắt đầu')).toHaveValue('01/12/2026');
    expect(within(drawer()).getByLabelText('Ngày kết thúc')).toHaveValue('31/12/2026');
    type('Giá trị', '20');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(callsOf(api, 'patch', `/discount-codes/${D1.id}`)).toHaveLength(1));
    expect(body(callsOf(api, 'patch', `/discount-codes/${D1.id}`)[0]!)).toEqual({ value: 20 });
    expect(await screen.findByText('Đã lưu mã giảm giá.')).toBeInTheDocument();
    expect(await within(rowOf(D1)).findByText('20%')).toBeInTheDocument();
  });

  it('closes the drawer without a request when nothing changes', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(D3)).getByRole('button', { name: 'Sửa' }));
    await waitFor(() => expect(within(drawer()).getByLabelText('Mã')).toHaveValue(D3.code));
    type('Mã', ' tu ');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(document.querySelector('.ant-drawer-open')).not.toBeInTheDocument());
    expect(api.calls.filter((call) => call.method === 'patch')).toEqual([]);
  });

  it('turns a code off then on again with the switch', async () => {
    const api = await renderLoaded();
    const d1Switch = () => screen.getByRole('switch', { name: `Bật ${D1.code}` });
    const patches = () => callsOf(api, 'patch', `/discount-codes/${D1.id}`).map(body);

    fireEvent.click(d1Switch());
    await waitFor(() => expect(patches()).toEqual([{ isActive: false }]));
    expect(await screen.findByText('Đã tắt mã.')).toBeInTheDocument();
    await waitFor(() => expect(d1Switch()).not.toBeChecked());
    await waitFor(() => expect(d1Switch()).not.toHaveClass('ant-switch-loading'));

    fireEvent.click(d1Switch());
    await waitFor(() => expect(patches()).toEqual([{ isActive: false }, { isActive: true }]));
    expect(await screen.findByText('Đã bật mã.')).toBeInTheDocument();
    await waitFor(() => expect(d1Switch()).toBeChecked());
    // Mã khác không bị đổi.
    expect(screen.getByRole('switch', { name: `Bật ${D2.code}` })).not.toBeChecked();
  });

  it('deletes a code through the confirmation and removes its row', async () => {
    const api = await renderLoaded();

    fireEvent.click(within(rowOf(D2)).getByRole('button', { name: 'Xóa' }));
    await confirm(DELETE_CONFIRM, 'Xóa');

    await waitFor(() => expect(callsOf(api, 'delete', `/discount-codes/${D2.id}`)).toHaveLength(1));
    expect(await screen.findByText('Đã xóa mã.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(D2.code)).not.toBeInTheDocument());
    expect(rowOf(D1)).toBeInTheDocument();
  });
});
