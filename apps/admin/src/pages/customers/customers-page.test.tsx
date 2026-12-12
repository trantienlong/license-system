import {
  CUSTOMER_SEARCH_MAX_LENGTH,
  ERROR_MESSAGES,
  ErrorCode,
  formatVnd,
  type CustomerCounts,
  type CustomerDetail,
  type CustomerListItem,
  type OrderItem,
  type OrderPaymentInfo,
  type OrderQuoteResult,
  type PlanItem,
  type StaffItem,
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
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const PLAN: PlanItem = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Gói 1 tháng',
  description: null,
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 100_000,
  maxDevices: 1,
  sortOrder: 0,
  isActive: true,
  isDefaultRenewal: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  updatedAt: '2026-12-01T03:00:00.000Z',
};

/** Gói 1 tháng 500.000 ₫ đang bán (TCCN 7). */
const PLAN_500: PlanItem = {
  ...PLAN,
  id: '55555555-5555-4555-8555-555555555556',
  name: 'Gói tháng',
  price: 500_000,
  sortOrder: 1,
  isDefaultRenewal: false,
};
/** Gói ngừng bán: ADMIN nhận trong `GET /plans` nhưng không bán được. */
const STOPPED_PLAN: PlanItem = {
  ...PLAN,
  id: '55555555-5555-4555-8555-555555555557',
  name: 'Gói cũ',
  price: 300_000,
  sortOrder: 2,
  isActive: false,
  isDefaultRenewal: false,
};

/** Báo giá mặc định của `POST /orders/quote` (gói 100.000 ₫, không mã). */
const QUOTE: OrderQuoteResult = {
  listPrice: 100_000,
  discountAmount: 0,
  amountDue: 100_000,
  prevExpiresAt: null,
  newExpiresAt: '2027-01-15T16:59:59.000Z',
};

const AN: StaffItem = {
  id: STAFF_ME.id,
  username: STAFF_ME.username,
  fullName: STAFF_ME.fullName,
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 0,
  isActive: true,
  createdAt: '2026-12-01T03:00:00.000Z',
  customerCount: 2,
  monthOrderCount: 0,
  monthRevenue: 0,
};

/** Nhân viên đang hoạt động khác (đích của chuyển người phụ trách, Story 2.11). */
const BINH: StaffItem = {
  ...AN,
  id: '33333333-3333-4333-8333-333333333333',
  username: 'binh',
  fullName: 'Lê Văn Bình',
  customerCount: 0,
};
/** Nhân viên đã bị tắt: không có trong ô Nhân viên nhận. */
const CUONG: StaffItem = {
  ...AN,
  id: '44444444-4444-4444-8444-444444444444',
  username: 'cuong',
  fullName: 'Phạm Văn Cường',
  isActive: false,
  customerCount: 0,
};
const TRANSFER_URL = '/customers/transfer-owner';

const ADMIN_PERSON = { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName };
const AN_PERSON = { id: STAFF_ME.id, fullName: STAFF_ME.fullName };

const MOT: CustomerListItem = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: '0901 234 567',
  email: 'mot@example.com',
  plan: { id: PLAN.id, name: PLAN.name },
  expiresAt: '2027-01-03T16:59:59.000Z',
  daysLeft: 19,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 2,
  activeDevices: 1,
  lastLoginAt: '2026-12-14T03:00:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
  createdBy: ADMIN_PERSON,
  owner: AN_PERSON,
};
const HAI: CustomerListItem = {
  ...MOT,
  id: '66666666-6666-4666-8666-666666666662',
  code: 'KH000002',
  username: 'khach.hai',
  fullName: 'Lê Thị Hai',
  plan: null,
  expiresAt: '2026-12-16T16:59:59.000Z',
  daysLeft: 1,
  status: 'EXPIRING_SOON',
  isTrial: true,
  activeDevices: 0,
  maxDevices: 1,
  lastLoginAt: null,
  createdBy: AN_PERSON,
};
const BA: CustomerListItem = {
  ...MOT,
  id: '66666666-6666-4666-8666-666666666663',
  code: 'KH000003',
  username: 'khach.ba',
  fullName: 'Phạm Văn Ba',
  plan: null,
  expiresAt: null,
  daysLeft: null,
  status: 'PENDING_PAYMENT',
  activeDevices: 0,
  maxDevices: 1,
  lastLoginAt: null,
};

const LOCKED_HAI: CustomerListItem = { ...HAI, status: 'LOCKED', isTrial: false };
/** Khách dùng thử còn 3 ngày (`warnDays` 2): Tag "Dùng thử" xanh dương (Story 2.10 TCCN 3). */
const BON: CustomerListItem = {
  ...MOT,
  id: '66666666-6666-4666-8666-666666666664',
  code: 'KH000004',
  username: 'khach.bon',
  fullName: 'Trần Thị Bốn',
  plan: null,
  expiresAt: '2027-01-11T16:59:59.000Z',
  daysLeft: 3,
  status: 'TRIAL',
  isTrial: true,
  activeDevices: 0,
  maxDevices: 1,
  lastLoginAt: null,
};
/** Số ngày dùng thử mà `GET /customers/trial-days` trả mặc định. */
const TRIAL_DAYS = 5;

/** Đơn chờ mà `POST /customers` ("Chờ thanh toán") trả kèm khách vừa tạo. */
const PENDING_ORDER: OrderItem = {
  id: '77777777-7777-4777-8777-777777777771',
  customerId: BA.id,
  transferCode: 'LIC7K2Q9M',
  type: 'NEW',
  status: 'PENDING',
  planId: PLAN.id,
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 100_000,
  discountCodeId: null,
  discountAmount: 0,
  amountDue: 100_000,
  note: null,
  createdById: ADMIN_ME.id,
  createdAt: '2026-12-15T03:00:00.000Z',
  cancelledById: null,
  cancelledAt: null,
  amountReceived: null,
  paymentMethod: null,
  paidAt: null,
  receiptNo: null,
  prevExpiresAt: null,
  newExpiresAt: null,
  confirmedById: null,
  creditedToId: null,
  commissionRate: null,
  voidedById: null,
  voidedAt: null,
  voidReason: null,
};
const PAYMENT_INFO: OrderPaymentInfo = {
  orderId: PENDING_ORDER.id,
  transferCode: PENDING_ORDER.transferCode,
  amountDue: PENDING_ORDER.amountDue,
  bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
};
const PAYMENT_INFO_URL = `/orders/${PENDING_ORDER.id}/payment-info`;
const ORDER_QR_URL = `/orders/${PENDING_ORDER.id}/qr.png`;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Chi tiết của một dòng danh sách (`GET /customers/:id`). */
function detailOf(item: CustomerListItem): CustomerDetail {
  return { ...item, note: null, firstActivatedAt: null, lockedReason: null, lockedAt: null };
}

/** Dòng như STAFF nhận: không có khóa người tạo, người phụ trách. */
function asStaffRow(item: CustomerListItem): CustomerListItem {
  const row = { ...item };
  delete row.createdBy;
  delete row.owner;
  return row;
}

const COUNTS: CustomerCounts = {
  ALL: 45,
  ACTIVE: 30,
  TRIAL: 4,
  EXPIRING_SOON: 3,
  EXPIRED: 5,
  PENDING_PAYMENT: 6,
  LOCKED: 1,
};
const TOTAL = 45;
const EMPTY_TEXT = 'Chưa có khách nào. Tạo khách đầu tiên';
const CREATE_BUTTON = '+ Tạo khách';

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `customersApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/** Phản hồi của `POST /customers`: khách vừa tạo (thông tin đã gửi) kèm đơn chờ `PENDING_ORDER`. */
function createdReply(config: InternalAxiosRequestConfig): FakeReply {
  const fields = body(config);
  delete fields.order;
  return { status: 201, data: { ...BA, ...fields, order: PENDING_ORDER } };
}

function listReply(items: object[], total = items.length): FakeHandler {
  return (config) => {
    const { page, pageSize } = config.params as { page: number; pageSize: number };
    return { status: 200, data: { items, total, page, pageSize, counts: COUNTS } };
  };
}

function customersApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /customers':
        return listReply([MOT, HAI, BA], TOTAL)(config);
      case 'post /customers':
        return createdReply(config);
      case `get ${PAYMENT_INFO_URL}`:
        return { status: 200, data: PAYMENT_INFO };
      case `get ${ORDER_QR_URL}`:
        return { status: 200, data: new Blob([PNG_BYTES], { type: 'image/png' }) };
      case 'post /orders/quote':
        return { status: 200, data: QUOTE };
      case 'get /plans':
        return { status: 200, data: [PLAN] };
      case 'get /customers/trial-days':
        return { status: 200, data: { trialDays: TRIAL_DAYS } };
      case 'get /staff':
        return { status: 200, data: { items: [AN], total: 1, page: 1, pageSize: 100 } };
      case 'get /settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays: 2 },
          },
        };
      default:
        return { status: 404, data: {} };
    }
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

function lastListParams(api: FakeApi): Record<string, unknown> {
  const calls = callsOf(api, 'get', '/customers');
  return calls[calls.length - 1]?.params as Record<string, unknown>;
}

async function renderLoaded(api: FakeApi = customersApi(), me = ADMIN_ME): Promise<FakeApi> {
  renderApp('/customers', { me });
  await screen.findByText(MOT.fullName);
  return api;
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>('tr');
  if (!row) {
    throw new Error(`Không thấy dòng chứa ${text}`);
  }
  return row;
}

function headers(): string[] {
  return screen.getAllByRole('columnheader').map((th) => th.textContent ?? '');
}

function drawer(): HTMLElement {
  const found = document.querySelector<HTMLElement>('.ant-drawer-section');
  if (!found) {
    throw new Error('Không thấy Drawer');
  }
  return found;
}

function drawerOpen(): boolean {
  return document.querySelector('.ant-drawer-open') !== null;
}

function type(label: string, value: string) {
  fireEvent.change(within(drawer()).getByLabelText(label), { target: { value } });
}

async function openDrawer() {
  fireEvent.click(screen.getByRole('button', { name: CREATE_BUTTON }));
  await waitFor(() => expect(drawer()).toBeVisible());
}

function submitDrawer() {
  fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo khách' }));
}

/** Chọn mục có tiêu đề `option` của ô chọn có nhãn `label` trong Drawer. */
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

/** Nhãn của gói trong ô Gói: tên — giá. */
function planLabel(plan: PlanItem): string {
  return `${plan.name} — ${formatVnd(plan.price)}`;
}

/** Ô `.ant-form-item` chứa ô nhập có nhãn `label` trong Drawer. */
function formItem(label: string): HTMLElement {
  const item = within(drawer()).getByLabelText(label).closest<HTMLElement>('.ant-form-item');
  if (!item) {
    throw new Error(`Không thấy ô ${label}`);
  }
  return item;
}

/** Điền đủ phần Thông tin bắt buộc. */
function fillRequired(username = 'khach.nam') {
  type('Họ tên', 'Khách Năm');
  type('Username', username);
  type('Mật khẩu', 'Mat-khau-1');
}

const RECEIPT_PNG = new File([PNG_BYTES], 'bien-lai.png', { type: 'image/png' });

/** Chọn ảnh biên lai trong Drawer ("Kích hoạt ngay"). */
function chooseReceipt(file: File) {
  const input = drawer().querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error('Không thấy ô chọn ảnh biên lai');
  }
  fireEvent.change(input, { target: { files: [file] } });
}

/** Gõ mã giảm giá rồi rời ô (mã áp vào báo giá khi rời ô). */
function enterDiscountCode(value: string) {
  const input = within(drawer()).getByLabelText('Mã giảm giá');
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

/** Tag (`.ant-tag`) chứa đúng chữ `text` trong `scope`. */
function tagOf(scope: HTMLElement, text: string): HTMLElement {
  const tag = within(scope).getByText(text).closest<HTMLElement>('.ant-tag');
  if (!tag) {
    throw new Error(`Không thấy Tag ${text}`);
  }
  return tag;
}

/** Mở menu ⋯ của một dòng, trả các mục của menu vừa mở. */
async function openRowMenu(row: HTMLElement): Promise<HTMLElement[]> {
  fireEvent.click(within(row).getByRole('button', { name: 'Thao tác khác' }));
  return waitFor(() => {
    const menus = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu',
    );
    const menu = menus[menus.length - 1];
    if (!menu) {
      throw new Error('Không thấy menu ⋯');
    }
    return within(menu).getAllByRole('menuitem');
  });
}

/** Modal (kể cả hộp xác nhận) có tiêu đề `title`. */
async function dialog(title: string): Promise<HTMLElement> {
  const [first] = await screen.findAllByText(title);
  const found = first?.closest<HTMLElement>('.ant-modal');
  if (!found) {
    throw new Error(`Không thấy hộp thoại ${title}`);
  }
  return found;
}

/** Mở ô chọn có nhãn `label` trong `scope`, trả tiêu đề của các mục đang hiện. */
async function openSelect(scope: HTMLElement, label: string): Promise<string[]> {
  fireEvent.mouseDown(within(scope).getByLabelText(label));
  return waitFor(() => {
    const options = [...document.querySelectorAll<HTMLElement>('.ant-select-item-option')];
    if (options.length === 0) {
      throw new Error(`Ô ${label} chưa có mục nào`);
    }
    return options.map((option) => option.getAttribute('title') ?? '');
  });
}

/** Bấm mục có tiêu đề `title` của ô chọn đang mở. */
function pickOption(title: string) {
  const option = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${title}"]`);
  if (!option) {
    throw new Error(`Không thấy mục ${title}`);
  }
  fireEvent.click(option);
}

/** Tick ô chọn của dòng chứa `text`. */
function selectRow(text: string) {
  fireEvent.click(within(rowOf(text)).getByRole('checkbox'));
}

describe('CustomersPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows every column, the ADMIN-only creator and owner, and the owner filter', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
    expect(headers()).toEqual([
      // Cột chọn dòng (chỉ ADMIN, Story 2.11): ô "chọn tất cả", không có chữ.
      '',
      'Mã',
      'Họ tên / username',
      'Gói',
      'Hết hạn',
      'Trạng thái',
      'Máy',
      'Đăng nhập cuối',
      'Người tạo',
      'Người phụ trách',
      'Thao tác',
    ]);

    const mot = rowOf(MOT.fullName);
    for (const text of [
      'KH000001',
      'khach.mot',
      'Gói 1 tháng',
      '03/01/2027',
      'Còn 19 ngày',
      'Đang hoạt động',
      '1/2',
      '14/12/2026 10:00',
      ADMIN_ME.fullName,
      STAFF_ME.fullName,
    ]) {
      expect(within(mot).getByText(text)).toBeInTheDocument();
    }
    expect(within(mot).getByRole('link', { name: 'Xem' })).toHaveAttribute(
      'href',
      `/customers/${MOT.id}`,
    );

    // Khách thử sắp hết hạn: hai Tag; chưa có gói, chưa đăng nhập thì "—".
    const hai = rowOf(HAI.fullName);
    expect(within(hai).getByText('Sắp hết hạn')).toBeInTheDocument();
    expect(within(hai).getByText('Dùng thử')).toBeInTheDocument();
    expect(within(hai).getByText('Còn 1 ngày')).toBeInTheDocument();
    expect(within(hai).getAllByText('—')).toHaveLength(2);

    const ba = rowOf(BA.fullName);
    expect(within(ba).getByText('Chưa kích hoạt')).toBeInTheDocument();
    expect(within(ba).getByText('Chờ thanh toán')).toBeInTheDocument();

    expect(screen.getByLabelText('Người phụ trách')).toBeInTheDocument();
    await waitFor(() => expect(callsOf(api, 'get', '/staff')).toHaveLength(1));
    expect(callsOf(api, 'get', '/staff')[0]!.params).toEqual({ page: 1, pageSize: 100 });
    expect(screen.getByText(`${TOTAL} khách`)).toBeInTheDocument();
    expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' });
  });

  it('hides the creator, the owner and the owner filter from STAFF without asking for /staff', async () => {
    const api = customersApi({
      'get /customers': listReply([MOT, HAI, BA].map(asStaffRow), TOTAL),
    });
    await renderLoaded(api, STAFF_ME);

    expect(headers()).toEqual([
      'Mã',
      'Họ tên / username',
      'Gói',
      'Hết hạn',
      'Trạng thái',
      'Máy',
      'Đăng nhập cuối',
      'Thao tác',
    ]);
    expect(screen.queryByLabelText('Người phụ trách')).not.toBeInTheDocument();
    expect(callsOf(api, 'get', '/staff')).toHaveLength(0);
  });

  it('gives STAFF no row selection and no Chuyển người phụ trách in the ⋯ menu, without asking for /staff (TCCN 8)', async () => {
    const api = customersApi({
      'get /customers': listReply([MOT, LOCKED_HAI].map(asStaffRow), 2),
    });
    await renderLoaded(api, STAFF_ME);

    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByText(/^Đã chọn/)).not.toBeInTheDocument();
    const motItems = await openRowMenu(rowOf(MOT.fullName));
    expect(motItems.map((item) => item.textContent)).toEqual(['Khóa', 'Reset mật khẩu', 'Xóa']);
    const haiItems = await openRowMenu(rowOf(LOCKED_HAI.fullName));
    expect(haiItems.map((item) => item.textContent)).toEqual(['Mở khóa', 'Reset mật khẩu', 'Xóa']);
    expect(screen.queryByText('Chuyển người phụ trách')).not.toBeInTheDocument();
    expect(callsOf(api, 'get', '/staff')).toHaveLength(0);
  });

  it('shows the counts on the quick filters and filters by status from page 1', async () => {
    const api = await renderLoaded();

    for (const label of [
      'Tất cả (45)',
      'Đang hoạt động (30)',
      'Dùng thử (4)',
      'Sắp hết hạn (3)',
      'Hết hạn (5)',
      'Chờ thanh toán (6)',
      'Bị khóa (1)',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ page: 2 }));

    fireEvent.click(screen.getByText('Sắp hết hạn (3)'));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
        status: 'EXPIRING_SOON',
      }),
    );

    fireEvent.click(screen.getByText('Tất cả (45)'));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' }),
    );
  });

  it('starts filtered by a status of the URL with its quick filter selected (Story 5.3 TCCN 4)', async () => {
    const api = customersApi();
    renderApp('/customers?status=EXPIRING_SOON', { me: ADMIN_ME });
    await screen.findByText(MOT.fullName);

    // Ngay request đầu tiên đã lọc.
    expect(callsOf(api, 'get', '/customers').map((call) => call.params)).toEqual([
      { page: 1, pageSize: 20, sort: 'createdAt:desc', status: 'EXPIRING_SOON' },
    ]);
    expect(screen.getByRole('radio', { name: 'Sắp hết hạn (3)' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Tất cả (45)' })).not.toBeChecked();

    // Bộ lọc vẫn đổi được như thường.
    fireEvent.click(screen.getByText('Tất cả (45)'));
    await waitFor(() =>
      expect(lastListParams(api)).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' }),
    );
  });

  it('ignores an unknown status of the URL (Story 5.3 TCCN 4)', async () => {
    const api = customersApi();
    renderApp('/customers?status=FOO', { me: ADMIN_ME });
    await screen.findByText(MOT.fullName);

    expect(callsOf(api, 'get', '/customers').map((call) => call.params)).toEqual([
      { page: 1, pageSize: 20, sort: 'createdAt:desc' },
    ]);
    expect(screen.getByRole('radio', { name: 'Tất cả (45)' })).toBeChecked();
  });

  it('searches when Enter is pressed', async () => {
    const api = await renderLoaded();

    const search = screen.getByPlaceholderText('Tìm theo mã, tên, username, SĐT');
    fireEvent.change(search, { target: { value: ' KH000001 ' } });
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });

    await waitFor(() => expect(lastListParams(api)).toMatchObject({ q: 'KH000001', page: 1 }));
    // Ô tìm không nhận dài hơn giới hạn của API (dài hơn thì schema chặn trước khi gửi request).
    expect(search).toHaveAttribute('maxlength', String(CUSTOMER_SEARCH_MAX_LENGTH));
  });

  it('sorts on the server from the column header', async () => {
    const api = await renderLoaded();

    fireEvent.click(screen.getByRole('columnheader', { name: 'Hết hạn' }));
    await waitFor(() => expect(lastListParams(api)).toMatchObject({ sort: 'expiresAt:asc' }));
  });

  it('shows the empty state with a create button', async () => {
    customersApi({ 'get /customers': listReply([]) });
    renderApp('/customers', { me: ADMIN_ME });

    expect(await screen.findByText(EMPTY_TEXT)).toBeVisible();
    expect(screen.getAllByRole('button', { name: CREATE_BUTTON })).toHaveLength(2);
  });

  it('shows a skeleton while loading', async () => {
    const api = customersApi({ 'get /customers': () => new Promise<FakeReply>(() => {}) });
    renderApp('/customers', { me: ADMIN_ME });

    await waitFor(() => expect(callsOf(api, 'get', '/customers')).toHaveLength(1));
    expect(document.querySelector('.ant-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the API error without a table', async () => {
    customersApi({ 'get /customers': () => apiError(500, ErrorCode.INTERNAL_ERROR) });
    renderApp('/customers', { me: ADMIN_ME });

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY_TEXT)).not.toBeInTheDocument();
  });

  it('creates a customer from a 560px drawer, then opens the QR modal of its pending order', async () => {
    const api = await renderLoaded();

    await openDrawer();
    expect(document.querySelector('.ant-drawer-content-wrapper')).toHaveStyle({ width: '560px' });
    type('Họ tên', 'Phạm Văn Bốn');
    type('Username', 'Khach.Bon');
    type('Mật khẩu', 'Mat-khau-1');
    type('Số điện thoại', '0909 000 444');
    type('Email', 'bon@example.com');
    type('Ghi chú', 'Giới thiệu từ khách Một');
    type('Số máy tối đa', '2');
    await choose('Gói', planLabel(PLAN));
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = body(callsOf(api, 'post', '/customers')[0]!);
    expect(sent).toEqual({
      fullName: 'Phạm Văn Bốn',
      username: 'khach.bon',
      password: 'Mat-khau-1',
      phone: '0909 000 444',
      email: 'bon@example.com',
      note: 'Giới thiệu từ khách Một',
      maxDevices: 2,
      activation: 'PENDING',
      order: { planId: PLAN.id },
    });
    expect(await screen.findByText('Đã tạo khách.')).toBeInTheDocument();
    // "Chờ thanh toán": Drawer đóng, Modal QR của đơn vừa tạo mở, ở lại danh sách (UX 3.4 bước 3).
    await waitFor(() => expect(drawerOpen()).toBe(false));
    const modal = await dialog('Mã QR thanh toán');
    expect(await within(modal).findByAltText('Mã VietQR LIC7K2Q9M')).toBeInTheDocument();
    expect(within(modal).getByText('0123456789')).toBeInTheDocument();
    expect(callsOf(api, 'get', PAYMENT_INFO_URL)).toHaveLength(1);
    expect(callsOf(api, 'get', ORDER_QR_URL)).toHaveLength(1);
    expect(callsOf(api, 'get', `/customers/${BA.id}`)).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it('opens the detail page of the new customer when the API returns no order', async () => {
    const created = { ...BA, fullName: 'Phạm Văn Bốn', username: 'khach.bon' };
    const api = await renderLoaded(
      customersApi({
        'post /customers': () => ({ status: 201, data: created }),
        [`get /customers/${BA.id}`]: () => ({ status: 200, data: detailOf(created) }),
      }),
    );

    await openDrawer();
    fillRequired('khach.bon');
    await choose('Gói', planLabel(PLAN));
    submitDrawer();

    expect(await screen.findByRole('heading', { name: 'Phạm Văn Bốn' })).toBeInTheDocument();
    expect(callsOf(api, 'get', `/customers/${BA.id}`)).toHaveLength(1);
    expect(callsOf(api, 'get', PAYMENT_INFO_URL)).toHaveLength(0);
    expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument();
    await waitFor(() => expect(drawerOpen()).toBe(false));
  });

  it('puts USERNAME_TAKEN under the username field and keeps the drawer open', async () => {
    const api = await renderLoaded(
      customersApi({ 'post /customers': () => apiError(409, ErrorCode.USERNAME_TAKEN) }),
    );

    await openDrawer();
    type('Họ tên', 'Trùng Tên');
    type('Username', 'khach.mot');
    type('Mật khẩu', 'Mat-khau-1');
    await choose('Gói', planLabel(PLAN));
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const item = within(drawer()).getByLabelText('Username').closest<HTMLElement>('.ant-form-item');
    expect(await within(item!).findByText(ERROR_MESSAGES.USERNAME_TAKEN)).toBeInTheDocument();
    expect(drawerOpen()).toBe(true);
  });

  it('does not send without a full name, and Hủy closes the drawer without creating', async () => {
    const api = await renderLoaded();

    await openDrawer();
    type('Username', 'khach.nam');
    type('Mật khẩu', 'Mat-khau-1');
    submitDrawer();

    expect(await within(drawer()).findByText('Nhập họ tên.')).toBeInTheDocument();
    expect(callsOf(api, 'post', '/customers')).toHaveLength(0);

    fireEvent.click(within(drawer()).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(callsOf(api, 'post', '/customers')).toHaveLength(0);
  });

  it('starts the Kích hoạt part on Chờ thanh toán with the plans on sale only, without quoting yet', async () => {
    const api = await renderLoaded(
      customersApi({
        'get /plans': () => ({ status: 200, data: [PLAN, PLAN_500, STOPPED_PLAN] }),
      }),
    );

    await openDrawer();
    expect(within(drawer()).getByRole('radio', { name: 'Chờ thanh toán' })).toBeChecked();
    fireEvent.mouseDown(within(drawer()).getByLabelText('Gói'));
    const options = await waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('.ant-select-item-option')];
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    expect(options.map((option) => option.getAttribute('title'))).toEqual([
      planLabel(PLAN),
      planLabel(PLAN_500),
    ]);
    expect(planLabel(PLAN_500)).toBe('Gói tháng — 500.000\u00a0₫');
    expect(callsOf(api, 'post', '/orders/quote')).toHaveLength(0);
  });

  it('quotes the chosen plan with the code applied on blur and shows the discount, total and expiry', async () => {
    const api = await renderLoaded(
      customersApi({
        'get /plans': () => ({ status: 200, data: [PLAN, PLAN_500] }),
        'post /orders/quote': (config) => ({
          status: 200,
          data:
            body(config).discountCode === 'GIAM50'
              ? {
                  listPrice: 500_000,
                  discountAmount: 50_000,
                  amountDue: 450_000,
                  prevExpiresAt: null,
                  newExpiresAt: '2027-02-08T16:59:59.000Z',
                }
              : { ...QUOTE, listPrice: 500_000, amountDue: 500_000 },
        }),
      }),
    );

    await openDrawer();
    await choose('Gói', planLabel(PLAN_500));
    expect(await within(drawer()).findByText('Phải trả: 500.000 ₫')).toBeInTheDocument();
    type('Mã giảm giá', 'giam50');
    // Đang gõ: chưa báo giá lại.
    expect(callsOf(api, 'post', '/orders/quote')).toHaveLength(1);
    enterDiscountCode('giam50');

    expect(await within(drawer()).findByText('Giảm 50.000 ₫')).toBeInTheDocument();
    expect(within(drawer()).getByText('Phải trả: 450.000 ₫')).toBeInTheDocument();
    expect(within(drawer()).getByText('Hết hạn dự kiến: 08/02/2027')).toBeInTheDocument();
    const quotes = callsOf(api, 'post', '/orders/quote');
    expect(quotes.map(body)).toEqual([
      { planId: PLAN_500.id },
      { planId: PLAN_500.id, discountCode: 'GIAM50' },
    ]);
    expect(within(drawer()).getByLabelText<HTMLInputElement>('Mã giảm giá').value).toBe('GIAM50');
  });

  it('shows the reason of a rejected code under the discount field, from the quote and from the create', async () => {
    const rejected = (reason: string, message: string) => () => ({
      status: 422,
      data: { error: { code: ErrorCode.DISCOUNT_INVALID, message, details: { reason } } },
    });
    const api = await renderLoaded(
      customersApi({
        'post /orders/quote': (config) =>
          body(config).discountCode === 'HET'
            ? rejected('EXPIRED', 'Mã giảm giá đã hết hạn.')()
            : { status: 200, data: QUOTE },
        'post /customers': rejected('EXHAUSTED', 'Mã giảm giá đã hết lượt.'),
      }),
    );

    await openDrawer();
    fillRequired();
    await choose('Gói', planLabel(PLAN));
    enterDiscountCode('het');
    expect(
      await within(formItem('Mã giảm giá')).findByText('Mã giảm giá đã hết hạn.'),
    ).toBeInTheDocument();
    expect(within(drawer()).queryByText(/Phải trả/)).not.toBeInTheDocument();

    enterDiscountCode('vip');
    await waitFor(() =>
      expect(within(formItem('Mã giảm giá')).queryByText('Mã giảm giá đã hết hạn.')).toBeNull(),
    );
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/customers')[0]!).order).toEqual({
      planId: PLAN.id,
      discountCode: 'VIP',
    });
    expect(
      await within(formItem('Mã giảm giá')).findByText('Mã giảm giá đã hết lượt.'),
    ).toBeInTheDocument();
    expect(drawerOpen()).toBe(true);
    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it('asks for the price of a manual duration before sending, then sends it without a plan', async () => {
    const api = await renderLoaded();

    await openDrawer();
    fillRequired();
    fireEvent.click(within(drawer()).getByRole('switch', { name: 'Tự nhập thời hạn' }));
    expect(within(drawer()).queryByLabelText('Gói')).not.toBeInTheDocument();
    type('Số lượng', '15');
    await choose('Đơn vị thời hạn', 'ngày');
    submitDrawer();

    expect(await within(drawer()).findByText('Nhập giá.')).toBeInTheDocument();
    expect(callsOf(api, 'post', '/customers')).toHaveLength(0);
    expect(callsOf(api, 'post', '/orders/quote')).toHaveLength(0);

    type('Giá', '120000');
    await waitFor(() => expect(callsOf(api, 'post', '/orders/quote')).toHaveLength(1));
    expect(body(callsOf(api, 'post', '/orders/quote')[0]!)).toEqual({
      durationValue: 15,
      durationUnit: 'DAY',
      listPrice: 120_000,
    });
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = body(callsOf(api, 'post', '/customers')[0]!);
    expect(sent).toMatchObject({ activation: 'PENDING' });
    expect(sent.order).toEqual({ durationValue: 15, durationUnit: 'DAY', listPrice: 120_000 });
  });

  it('activates now: prefills the amount with the total, sends multipart with the receipt image, then opens the new customer (TCCN 5)', async () => {
    const created: CustomerListItem & { order: OrderItem } = {
      ...BA,
      fullName: 'Khách Năm',
      username: 'khach.nam',
      status: 'ACTIVE',
      expiresAt: QUOTE.newExpiresAt,
      daysLeft: 31,
      order: { ...PENDING_ORDER, status: 'COMPLETED', amountReceived: 100_000 },
    };
    const api = await renderLoaded(
      customersApi({
        'post /customers': () => ({ status: 201, data: created }),
        [`get /customers/${BA.id}`]: () => ({ status: 200, data: detailOf(created) }),
      }),
    );

    await openDrawer();
    fillRequired();
    fireEvent.click(within(drawer()).getByRole('radio', { name: 'Kích hoạt ngay' }));
    await choose('Gói', planLabel(PLAN));
    expect(await within(drawer()).findByText('Phải trả: 100.000 ₫')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(drawer()).getByLabelText<HTMLInputElement>('Số tiền thực nhận').value).toBe(
        '100000',
      ),
    );
    chooseReceipt(RECEIPT_PNG);
    expect(await within(drawer()).findByText('bien-lai.png')).toBeInTheDocument();
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = callsOf(api, 'post', '/customers')[0]!.data as FormData;
    expect(sent).toBeInstanceOf(FormData);
    const fields = Object.fromEntries(
      [...sent.entries()].filter(([key]) => key !== 'payment[paidAt]' && key !== 'receiptImage'),
    );
    expect(fields).toEqual({
      fullName: 'Khách Năm',
      username: 'khach.nam',
      password: 'Mat-khau-1',
      activation: 'ACTIVATE_NOW',
      'order[planId]': PLAN.id,
      'payment[amountReceived]': '100000',
      'payment[paymentMethod]': 'BANK_TRANSFER',
    });
    expect(sent.get('payment[paidAt]')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect((sent.get('receiptImage') as File).name).toBe('bien-lai.png');

    expect(await screen.findByRole('heading', { name: 'Khách Năm' })).toBeInTheDocument();
    expect(callsOf(api, 'get', PAYMENT_INFO_URL)).toHaveLength(0);
    expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument();
  });

  it('keeps the drawer open with RECEIPT_REQUIRED under Ảnh biên lai', async () => {
    const api = await renderLoaded(
      customersApi({ 'post /customers': () => apiError(422, ErrorCode.RECEIPT_REQUIRED) }),
    );

    await openDrawer();
    fillRequired();
    fireEvent.click(within(drawer()).getByRole('radio', { name: 'Kích hoạt ngay' }));
    await choose('Gói', planLabel(PLAN));
    await waitFor(() =>
      expect(within(drawer()).getByLabelText<HTMLInputElement>('Số tiền thực nhận').value).toBe(
        '100000',
      ),
    );
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const item = within(drawer()).getByText('Ảnh biên lai').closest<HTMLElement>('.ant-form-item')!;
    expect(await within(item).findByText(ERROR_MESSAGES.RECEIPT_REQUIRED)).toBeInTheDocument();
    expect(drawerOpen()).toBe(true);
  });

  it('sends Chờ thanh toán as JSON without payment fields', async () => {
    const api = await renderLoaded();

    await openDrawer();
    fillRequired();
    expect(within(drawer()).queryByLabelText('Số tiền thực nhận')).not.toBeInTheDocument();
    await choose('Gói', planLabel(PLAN));
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = body(callsOf(api, 'post', '/customers')[0]!);
    expect(sent).toMatchObject({ activation: 'PENDING', order: { planId: PLAN.id } });
    expect(sent).not.toHaveProperty('payment');
    expect(sent).not.toHaveProperty('receiptImage');
  });

  it.each<[string, FakeHandler, string]>([
    [
      'labels the trial with the configured days',
      () => ({ status: 200, data: { trialDays: TRIAL_DAYS } }),
      `Dùng thử ${TRIAL_DAYS} ngày`,
    ],
    [
      'falls back to Dùng thử when trial-days fails',
      () => apiError(500, ErrorCode.INTERNAL_ERROR),
      'Dùng thử',
    ],
  ])('offers three activation modes and %s', async (_name, trialDays, trialLabel) => {
    const api = await renderLoaded(customersApi({ 'get /customers/trial-days': trialDays }));

    await openDrawer();
    await waitFor(() => expect(callsOf(api, 'get', '/customers/trial-days')).toHaveLength(1));
    const trial = await within(drawer()).findByRole('radio', { name: trialLabel });
    const radios = within(drawer()).getAllByRole('radio');
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Chờ thanh toán',
      'Kích hoạt ngay',
      trialLabel,
    ]);
    expect(radios[2]).toBe(trial);
  });

  it('creates a trial: no order fields, one JSON POST with activation TRIAL only, then the new customer (TCCN 1)', async () => {
    const created: CustomerListItem = {
      ...BA,
      fullName: 'Khách Năm',
      username: 'khach.nam',
      status: 'TRIAL',
      isTrial: true,
      expiresAt: '2027-01-13T16:59:59.000Z',
      daysLeft: TRIAL_DAYS,
    };
    const api = await renderLoaded(
      customersApi({
        'post /customers': () => ({ status: 201, data: created }),
        [`get /customers/${BA.id}`]: () => ({ status: 200, data: detailOf(created) }),
      }),
    );

    await openDrawer();
    fillRequired();
    // Đã chọn gói ở "Chờ thanh toán" rồi đổi sang dùng thử: điều khoản đơn không được gửi.
    await choose('Gói', planLabel(PLAN));
    fireEvent.click(
      await within(drawer()).findByRole('radio', { name: `Dùng thử ${TRIAL_DAYS} ngày` }),
    );
    await waitFor(() => expect(within(drawer()).queryByLabelText('Gói')).not.toBeInTheDocument());
    expect(within(drawer()).queryByLabelText('Mã giảm giá')).not.toBeInTheDocument();
    expect(within(drawer()).queryByLabelText('Số tiền thực nhận')).not.toBeInTheDocument();
    expect(within(drawer()).queryByText(/Phải trả/)).not.toBeInTheDocument();
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const call = callsOf(api, 'post', '/customers')[0]!;
    expect(typeof call.data).toBe('string');
    const sent = body(call);
    expect(sent).toEqual({
      fullName: 'Khách Năm',
      username: 'khach.nam',
      password: 'Mat-khau-1',
      phone: null,
      email: null,
      note: null,
      activation: 'TRIAL',
    });
    expect(sent).not.toHaveProperty('order');
    expect(sent).not.toHaveProperty('payment');

    expect(await screen.findByRole('heading', { name: 'Khách Năm' })).toBeInTheDocument();
    await waitFor(() => expect(drawerOpen()).toBe(false));
    expect(callsOf(api, 'post', '/customers')).toHaveLength(1);
    expect(callsOf(api, 'get', PAYMENT_INFO_URL)).toHaveLength(0);
    expect(screen.queryByText('Mã QR thanh toán')).not.toBeInTheDocument();
  });

  it('drops an applied discount code when switching to the trial and back, so it is never sent unquoted', async () => {
    const api = await renderLoaded(
      customersApi({
        'post /orders/quote': (config) => ({
          status: 200,
          data:
            body(config).discountCode === 'GIAM50'
              ? { ...QUOTE, discountAmount: 50_000, amountDue: 50_000 }
              : QUOTE,
        }),
      }),
    );

    await openDrawer();
    fillRequired();
    await choose('Gói', planLabel(PLAN));
    enterDiscountCode('giam50');
    expect(await within(drawer()).findByText('Giảm 50.000 ₫')).toBeInTheDocument();

    fireEvent.click(
      await within(drawer()).findByRole('radio', { name: `Dùng thử ${TRIAL_DAYS} ngày` }),
    );
    await waitFor(() =>
      expect(within(drawer()).queryByLabelText('Mã giảm giá')).not.toBeInTheDocument(),
    );
    fireEvent.click(within(drawer()).getByRole('radio', { name: 'Chờ thanh toán' }));

    const code = await within(drawer()).findByLabelText<HTMLInputElement>('Mã giảm giá');
    expect(code.value).toBe('');
    expect(within(drawer()).queryByText('Giảm 50.000 ₫')).not.toBeInTheDocument();
    await choose('Gói', planLabel(PLAN));
    expect(await within(drawer()).findByText('Phải trả: 100.000 ₫')).toBeInTheDocument();
    submitDrawer();

    await waitFor(() => expect(callsOf(api, 'post', '/customers')).toHaveLength(1));
    const sent = body(callsOf(api, 'post', '/customers')[0]!);
    expect(sent).toMatchObject({ activation: 'PENDING', order: { planId: PLAN.id } });
    expect(sent.order).not.toHaveProperty('discountCode');
  });

  it('tags a trial row blue, and a trial expiring soon orange plus blue (TCCN 3, 4)', async () => {
    await renderLoaded(customersApi({ 'get /customers': listReply([MOT, BON, HAI]) }));

    const bon = rowOf(BON.fullName);
    expect(tagOf(bon, 'Dùng thử')).toHaveClass('ant-tag-blue');
    expect(within(bon).queryByText('Sắp hết hạn')).not.toBeInTheDocument();

    const hai = rowOf(HAI.fullName);
    expect(tagOf(hai, 'Sắp hết hạn')).toHaveClass('ant-tag-orange');
    expect(tagOf(hai, 'Dùng thử')).toHaveClass('ant-tag-blue');
  });

  it('generates a 12-character password and copies it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await renderLoaded();

    await openDrawer();
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Tạo ngẫu nhiên' }));

    const password = within(drawer()).getByLabelText<HTMLInputElement>('Mật khẩu');
    await waitFor(() => expect(password.value).toHaveLength(12));
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Sao chép' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(password.value));
    expect(await screen.findByText('Đã sao chép mật khẩu.')).toBeInTheDocument();
  });

  it('offers Khóa, Reset mật khẩu, Chuyển người phụ trách, Xóa in the ⋯ menu of a row to ADMIN, and Mở khóa for a locked customer', async () => {
    await renderLoaded(customersApi({ 'get /customers': listReply([MOT, LOCKED_HAI], 2) }));

    const motItems = await openRowMenu(rowOf(MOT.fullName));
    expect(motItems.map((item) => item.textContent)).toEqual([
      'Khóa',
      'Reset mật khẩu',
      'Chuyển người phụ trách',
      'Xóa',
    ]);

    const haiItems = await openRowMenu(rowOf(LOCKED_HAI.fullName));
    expect(haiItems.map((item) => item.textContent)).toEqual([
      'Mở khóa',
      'Reset mật khẩu',
      'Chuyển người phụ trách',
      'Xóa',
    ]);
  });

  it('locks a customer from its row with a reason', async () => {
    const api = await renderLoaded(
      customersApi({
        [`post /customers/${MOT.id}/lock`]: (config) => ({
          status: 200,
          data: { ...detailOf(MOT), status: 'LOCKED', lockedReason: body(config).reason },
        }),
      }),
    );
    const listCalls = callsOf(api, 'get', '/customers').length;

    const items = await openRowMenu(rowOf(MOT.fullName));
    fireEvent.click(items.find((item) => item.textContent === 'Khóa')!);
    const modal = await dialog(`Khóa khách ${MOT.fullName}`);
    fireEvent.change(within(modal).getByLabelText('Lý do'), { target: { value: 'Nợ phí' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Khóa' }));

    await waitFor(() => expect(callsOf(api, 'post', `/customers/${MOT.id}/lock`)).toHaveLength(1));
    expect(body(callsOf(api, 'post', `/customers/${MOT.id}/lock`)[0]!)).toEqual({
      reason: 'Nợ phí',
    });
    expect(await screen.findByText('Đã khóa khách.')).toBeInTheDocument();
    await waitFor(() =>
      expect(callsOf(api, 'get', '/customers').length).toBeGreaterThan(listCalls),
    );
  });

  it('deletes a customer from its row, stays on the list and reloads it', async () => {
    const api = await renderLoaded(
      customersApi({ [`delete /customers/${HAI.id}`]: () => ({ status: 204 }) }),
    );
    const listCalls = callsOf(api, 'get', '/customers').length;

    const items = await openRowMenu(rowOf(HAI.fullName));
    fireEvent.click(items.find((item) => item.textContent === 'Xóa')!);
    const confirm = await dialog(`Xóa khách ${HAI.fullName}?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xóa' }));

    await waitFor(() => expect(callsOf(api, 'delete', `/customers/${HAI.id}`)).toHaveLength(1));
    expect(await screen.findByText('Đã xóa khách.')).toBeInTheDocument();
    await waitFor(() =>
      expect(callsOf(api, 'get', '/customers').length).toBeGreaterThan(listCalls),
    );
    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  describe('transfer owner (Story 2.11)', () => {
    const staffReply: FakeHandler = () => ({
      status: 200,
      data: { items: [AN, BINH, CUONG], total: 3, page: 1, pageSize: 100 },
    });

    it('transfers the ticked rows to an active staff in one request, then clears the selection and reloads (TCCN 8)', async () => {
      const api = await renderLoaded(
        customersApi({
          'get /staff': staffReply,
          [`post ${TRANSFER_URL}`]: () => ({ status: 200, data: { transferred: 2 } }),
        }),
      );
      expect(screen.queryByText(/^Đã chọn/)).not.toBeInTheDocument();

      selectRow(MOT.fullName);
      selectRow(HAI.fullName);
      expect(await screen.findByText('Đã chọn 2 khách')).toBeInTheDocument();
      const listCalls = callsOf(api, 'get', '/customers').length;
      const staffCalls = callsOf(api, 'get', '/staff').length;
      fireEvent.click(screen.getByRole('button', { name: 'Chuyển người phụ trách' }));

      const modal = await dialog('Chuyển người phụ trách của 2 khách');
      expect(within(modal).getByText('Người tạo khách giữ nguyên.')).toBeInTheDocument();
      // [Chuyển] khi chưa chọn nhân viên: không gửi.
      fireEvent.click(within(modal).getByRole('button', { name: 'Chuyển' }));
      expect(await within(modal).findByText('Chọn nhân viên nhận.')).toBeInTheDocument();
      expect(callsOf(api, 'post', TRANSFER_URL)).toHaveLength(0);

      // Nhân viên đã tắt (Cường) không có trong danh sách.
      expect(await openSelect(modal, 'Nhân viên nhận')).toEqual([
        'Trần Văn An (an)',
        'Lê Văn Bình (binh)',
      ]);
      pickOption('Lê Văn Bình (binh)');
      fireEvent.click(within(modal).getByRole('button', { name: 'Chuyển' }));

      await waitFor(() => expect(callsOf(api, 'post', TRANSFER_URL)).toHaveLength(1));
      expect(body(callsOf(api, 'post', TRANSFER_URL)[0]!)).toEqual({
        customerIds: [MOT.id, HAI.id],
        toStaffId: BINH.id,
      });
      expect(await screen.findByText('Đã chuyển người phụ trách.')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByText('Chuyển người phụ trách của 2 khách')).not.toBeInTheDocument(),
      );
      expect(screen.queryByText(/^Đã chọn/)).not.toBeInTheDocument();
      expect(within(rowOf(MOT.fullName)).getByRole('checkbox')).not.toBeChecked();
      expect(within(rowOf(HAI.fullName)).getByRole('checkbox')).not.toBeChecked();
      expect(callsOf(api, 'get', '/customers').length).toBeGreaterThan(listCalls);
      expect(callsOf(api, 'get', '/staff').length).toBeGreaterThan(staffCalls);
    });

    it('keeps the modal open with the toStaffId error of the API under Nhân viên nhận', async () => {
      const message = 'Nhân viên nhận không tồn tại hoặc đã bị tắt.';
      const api = await renderLoaded(
        customersApi({
          'get /staff': staffReply,
          [`post ${TRANSFER_URL}`]: () => ({
            status: 400,
            data: {
              error: {
                code: ErrorCode.VALIDATION_ERROR,
                message: ERROR_MESSAGES.VALIDATION_ERROR,
                details: { fields: [{ field: 'toStaffId', message }] },
              },
            },
          }),
        }),
      );

      selectRow(BA.fullName);
      fireEvent.click(await screen.findByRole('button', { name: 'Chuyển người phụ trách' }));
      // Một dòng đã chọn: tiêu đề có tên khách.
      const modal = await dialog(`Chuyển người phụ trách của ${BA.fullName}`);
      await openSelect(modal, 'Nhân viên nhận');
      pickOption('Lê Văn Bình (binh)');
      fireEvent.click(within(modal).getByRole('button', { name: 'Chuyển' }));

      await waitFor(() => expect(callsOf(api, 'post', TRANSFER_URL)).toHaveLength(1));
      const item = within(modal)
        .getByLabelText('Nhân viên nhận')
        .closest<HTMLElement>('.ant-form-item');
      expect(await within(item!).findByText(message)).toBeInTheDocument();
      expect(screen.getByText(`Chuyển người phụ trách của ${BA.fullName}`)).toBeInTheDocument();
      expect(screen.queryByText('Đã chuyển người phụ trách.')).not.toBeInTheDocument();
      expect(screen.getByText('Đã chọn 1 khách')).toBeInTheDocument();
    });

    it('transfers a single customer from the ⋯ menu of its row', async () => {
      const api = await renderLoaded(
        customersApi({
          'get /staff': staffReply,
          [`post ${TRANSFER_URL}`]: () => ({ status: 200, data: { transferred: 1 } }),
        }),
      );

      const items = await openRowMenu(rowOf(HAI.fullName));
      fireEvent.click(items.find((item) => item.textContent === 'Chuyển người phụ trách')!);
      const modal = await dialog(`Chuyển người phụ trách của ${HAI.fullName}`);
      await openSelect(modal, 'Nhân viên nhận');
      pickOption('Lê Văn Bình (binh)');
      fireEvent.click(within(modal).getByRole('button', { name: 'Chuyển' }));

      await waitFor(() => expect(callsOf(api, 'post', TRANSFER_URL)).toHaveLength(1));
      expect(body(callsOf(api, 'post', TRANSFER_URL)[0]!)).toEqual({
        customerIds: [HAI.id],
        toStaffId: BINH.id,
      });
      expect(await screen.findByText('Đã chuyển người phụ trách.')).toBeInTheDocument();
    });

    it('clears the selection when a filter changes', async () => {
      await renderLoaded();

      selectRow(MOT.fullName);
      expect(await screen.findByText('Đã chọn 1 khách')).toBeInTheDocument();
      fireEvent.click(screen.getByText(`Dùng thử (${COUNTS.TRIAL})`));

      await waitFor(() => expect(screen.queryByText(/^Đã chọn/)).not.toBeInTheDocument());
      expect(within(rowOf(MOT.fullName)).getByRole('checkbox')).not.toBeChecked();
    });
  });

  describe('Xuất Excel (Story 6.1)', () => {
    const FILE_NAME = 'khach-hang_2026-12-04.xlsx';
    const FILE_REPLY: FakeReply = {
      status: 200,
      data: new Blob(['PK'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      headers: { 'content-disposition': `attachment; filename="${FILE_NAME}"` },
    };

    /** `GET /customers`: file khi có `format=xlsx`, không thì trang danh sách mặc định. */
    function listOrFile(file: FakeReply = FILE_REPLY): FakeHandler {
      return (config) =>
        (config.params as { format?: string }).format === 'xlsx'
          ? file
          : listReply([MOT, HAI, BA], TOTAL)(config);
    }

    function exportCalls(api: FakeApi): InternalAxiosRequestConfig[] {
      return callsOf(api, 'get', '/customers').filter((call) => call.responseType === 'blob');
    }

    it('exports the quick filter, the search and the sort without paging, saving the server file name (TCCN 6)', async () => {
      const saved = captureDownloads();
      const api = await renderLoaded(customersApi({ 'get /customers': listOrFile() }));

      fireEvent.click(screen.getByText('Sắp hết hạn (3)'));
      const search = screen.getByPlaceholderText('Tìm theo mã, tên, username, SĐT');
      fireEvent.change(search, { target: { value: 'an' } });
      fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });
      await waitFor(() =>
        expect(lastListParams(api)).toMatchObject({ status: 'EXPIRING_SOON', q: 'an' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0]!.fileName).toBe(FILE_NAME);
      const [call] = exportCalls(api);
      expect(exportCalls(api)).toHaveLength(1);
      expect(call!.params).toEqual({
        sort: 'createdAt:desc',
        q: 'an',
        status: 'EXPIRING_SOON',
        format: 'xlsx',
      });
      expect(call!.params).not.toHaveProperty('page');
      expect(call!.params).not.toHaveProperty('pageSize');
    });

    it('spins while downloading and ignores another click', async () => {
      captureDownloads();
      let finish: (reply: FakeReply) => void = () => undefined;
      const api = await renderLoaded(
        customersApi({
          'get /customers': (config) =>
            (config.params as { format?: string }).format === 'xlsx'
              ? new Promise<FakeReply>((resolve) => {
                  finish = resolve;
                })
              : listReply([MOT, HAI, BA], TOTAL)(config),
        }),
      );
      const button = screen.getByRole('button', { name: 'Xuất Excel' });

      fireEvent.click(button);
      await waitFor(() => expect(button).toHaveClass('ant-btn-loading'));
      fireEvent.click(button);
      expect(exportCalls(api)).toHaveLength(1);

      finish(FILE_REPLY);
      await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'));
    });

    it('shows the Vietnamese message of the server and saves nothing on 413', async () => {
      const saved = captureDownloads();
      const body = {
        error: {
          code: ErrorCode.EXPORT_TOO_LARGE,
          message: ERROR_MESSAGES.EXPORT_TOO_LARGE,
          details: { limit: 50_000 },
        },
      };
      await renderLoaded(
        customersApi({
          'get /customers': listOrFile({
            status: 413,
            data: new Blob([JSON.stringify(body)], { type: 'application/json' }),
          }),
        }),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

      expect(
        await screen.findByText('File xuất tối đa 50.000 dòng. Thu hẹp bộ lọc rồi xuất lại.'),
      ).toBeInTheDocument();
      expect(saved).toEqual([]);
    });

    it('exports the ticked rows of ADMIN in display order with the current sort (TCCN 7)', async () => {
      const saved = captureDownloads();
      const api = await renderLoaded(customersApi({ 'get /customers': listOrFile() }));

      selectRow(BA.fullName);
      selectRow(MOT.fullName);
      selectRow(HAI.fullName);
      const bar = (await screen.findByText('Đã chọn 3 khách')).parentElement!;
      fireEvent.click(within(bar).getByRole('button', { name: 'Xuất Excel' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(exportCalls(api)[0]!.params).toEqual({
        ids: `${MOT.id},${HAI.id},${BA.id}`,
        sort: 'createdAt:desc',
        format: 'xlsx',
      });
    });

    it('gives STAFF the export of the filters, without row selection', async () => {
      const saved = captureDownloads();
      const api = await renderLoaded(customersApi({ 'get /customers': listOrFile() }), STAFF_ME);

      expect(within(rowOf(MOT.fullName)).queryByRole('checkbox')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(exportCalls(api)[0]!.params).toEqual({ sort: 'createdAt:desc', format: 'xlsx' });
    });
  });
});
