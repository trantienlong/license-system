import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NotificationType, OrderStatus, PaymentMethod } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { createCustomer, createDiscountCode, createOrder, createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Ma trận phạm vi (AGENTS.md quy tắc 1, architecture 6.3 và 13). Mỗi dòng của ROWS là một test
 * riêng, tên `${METHOD} ${path} as ${vai trò} → ${status}` (dòng có `label`: `${path} [${label}]`).
 *
 * Thêm endpoint mới: chỉ thêm `...rows(method, path, { staffA, staffB, admin }, body?)` vào ROWS.
 * Đăng nhập, ký token và IP riêng mỗi request đã có trong `createScopeActors`.
 * - `:name` trong path được thay bằng id của fixture cùng tên lúc chạy (xem `Fixtures`). `body` có
 *   thể là hàm nhận fixture, ví dụ `(fx) => ({ customerId: fx.customerB })`. Cần đích mới thì thêm
 *   khóa vào `Fixtures` và tạo nó trong `beforeAll`.
 * - Endpoint dữ liệu khách, đơn và mọi thứ treo dưới khách: STAFF ngoài phạm vi nhận 404
 *   `NOT_FOUND` (giống id không tồn tại, không phải 403). Ví dụ khách của A:
 *   `...rows('GET', '/api/admin/customers/:customerA', { staffA: 200, staffB: 404, admin: 200 })`.
 * - Endpoint chỉ ADMIN: STAFF nhận 403 `FORBIDDEN` (RolesGuard).
 * - Với 403 và 404, thân lỗi cũng được kiểm (`FORBIDDEN`, `NOT_FOUND`, `details` rỗng).
 * - Test chạy theo thứ tự khai báo trên cùng fixture: route ghi cần đích riêng (như
 *   `staffToDelete`) hoặc lặp lại được. Không nhắm route ghi vào các actor (admin, staffA, staffB).
 * - Route ghi mà nhiều vai trò cùng thành công (ví dụ `POST /customers` 201 cho cả ba vai trò cần
 *   username khác nhau, `DELETE /customers/:id` 204 cho staffA và admin cần đích khác nhau): không
 *   dùng `rows()` (gửi cùng path và body cho mọi vai trò, request thứ hai nhận 409 hoặc 404), mà
 *   khai báo trong ROWS một `ScopeRow` cho mỗi vai trò `{ method, path, role, status, body }`, mỗi
 *   dòng có fixture đích và / hoặc body riêng.
 * - Chỉ phần path trước `?` được thay `:name`; query string giữ nguyên.
 */

// Các dòng VietQR vẽ ảnh PNG, mất ~2 s mỗi ảnh trong sandbox vm của Jest (bước lọc dòng của
// `pngjs`): nới thời gian chờ để máy bận không làm test chập chờn.
jest.setTimeout(30_000);

type Role = 'staffA' | 'staffB' | 'admin';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** id của các đích dùng trong path (`:name`) và trong `body`. */
interface Fixtures {
  /** Nhân viên đích của GET / PATCH / reset mật khẩu. */
  staff: string;
  /** Nhân viên đích của DELETE (không có khách). */
  staffToDelete: string;
  /** Khách của nhân viên A. */
  customerA: string;
  /** Khách của nhân viên B. */
  customerB: string;
  /** Khách của nhân viên A, đích của DELETE bởi A. */
  customerToDeleteByA: string;
  /** Khách của nhân viên B, đích của DELETE bởi admin. */
  customerToDeleteByAdmin: string;
  /** Gói đích của PATCH. */
  plan: string;
  /** Gói đích của DELETE. */
  planToDelete: string;
  /** Mã giảm giá đích của PATCH (mã `DISCOUNT_CODE`). */
  discountCode: string;
  /** Mã giảm giá đích của DELETE. */
  discountCodeToDelete: string;
  /** Đơn chờ của khách A: đích của hủy đơn bởi B (404, không đổi). */
  orderA: string;
  /** Đơn chờ của khách A, đích của hủy đơn bởi A. */
  orderToCancelByA: string;
  /** Đơn chờ của khách B, đích của hủy đơn bởi admin. */
  orderToCancelByAdmin: string;
  /** Đơn chờ của khách A, đích của xác nhận đã thu bởi A (Story 2.9). */
  orderToConfirmByA: string;
  /** Đơn chờ của khách B, đích của xác nhận đã thu bởi admin. */
  orderToConfirmByAdmin: string;
  /** Thông báo của nhân viên A (về khách A), của nhân viên B (về khách B), của admin (Story 5.2). */
  notificationA: string;
  notificationB: string;
  notificationAdmin: string;
  /** Khách của nhân viên B, đích của chuyển người phụ trách sang `staff` bởi admin (Story 2.11). */
  customerToTransfer: string;
  /** Khách của nhân viên B có hạn bằng hạn mới của `orderToVoid` (Story 2.11). */
  customerWithVoid: string;
  /** Đơn hoàn tất mới nhất của `customerWithVoid`, đích của hủy giao dịch bởi admin. */
  orderToVoid: string;
  /** Đơn hoàn tất của khách A có số phiếu thu, đích của phiếu thu PDF (Story 2.13). */
  orderCompletedA: string;
}

/** Mã của fixture `discountCode`, dùng trong body của `validate`. */
const DISCOUNT_CODE = 'SCOPE10';

/** Thông tin đã thu khi xác nhận đơn (Story 2.9). */
const CONFIRM_BODY = { amountReceived: 100_000, paymentMethod: 'BANK_TRANSFER' };

/** Hạn của `customerWithVoid`, bằng `newExpiresAt` của `orderToVoid` (Story 2.11). */
const VOID_EXPIRES_AT = new Date('2030-06-30T16:59:59.000Z');

type Body = object | ((fx: Fixtures) => object);

interface ScopeRow {
  method: Method;
  path: string;
  role: Role;
  status: number;
  body?: Body;
  /** Phân biệt hai dòng cùng method, path, vai trò (ví dụ `TRIAL`): nối vào tên test `[label]`. */
  label?: string;
}

const ROLES: readonly Role[] = ['staffA', 'staffB', 'admin'];
const ROLE_LABELS: Record<Role, string> = { staffA: 'staff A', staffB: 'staff B', admin: 'admin' };

/** Mã lỗi mong đợi theo HTTP status. */
const ERROR_CODES: Partial<Record<number, ErrorCode>> = {
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
};

/** Một dòng khai báo cho mỗi vai trò: cùng method, path, body; status theo vai trò. */
function rows(method: Method, path: string, expected: Record<Role, number>, body?: Body) {
  return ROLES.map((role): ScopeRow => ({ method, path, role, status: expected[role], body }));
}

const ROWS: ScopeRow[] = [
  // Nhân viên (Story 1.10): chỉ ADMIN.
  ...rows('GET', '/api/admin/staff', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'POST',
    '/api/admin/staff',
    { staffA: 403, staffB: 403, admin: 201 },
    { fullName: 'Nhân viên mới', username: 'scope.new', password: 'Mat-khau-tam-1' },
  ),
  ...rows('GET', '/api/admin/staff/:staff', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'PATCH',
    '/api/admin/staff/:staff',
    { staffA: 403, staffB: 403, admin: 200 },
    { fullName: 'Tên mới' },
  ),
  ...rows('DELETE', '/api/admin/staff/:staffToDelete', { staffA: 403, staffB: 403, admin: 204 }),
  ...rows('POST', '/api/admin/staff/:staff/reset-password', {
    staffA: 403,
    staffB: 403,
    admin: 200,
  }),

  // Gói (Story 2.3): mọi người đọc (STAFF chỉ gói đang bán), chỉ ADMIN ghi. Gói không phải dữ liệu
  // khách nên không có 404 ngoài phạm vi.
  ...rows('GET', '/api/admin/plans', { staffA: 200, staffB: 200, admin: 200 }),
  // Sắp xếp phải gửi đúng tập gói chưa xóa (khác thì 409), nên đứng trước các dòng tạo / xóa gói:
  // lúc này chỉ có hai gói của fixture.
  ...rows('POST', '/api/admin/plans/reorder', { staffA: 403, staffB: 403, admin: 200 }, (fx) => ({
    ids: [fx.planToDelete, fx.plan],
  })),
  ...rows(
    'PATCH',
    '/api/admin/plans/:plan',
    { staffA: 403, staffB: 403, admin: 200 },
    { name: 'Gói đã đổi tên' },
  ),
  ...rows(
    'POST',
    '/api/admin/plans',
    { staffA: 403, staffB: 403, admin: 201 },
    { name: 'Gói mới', durationValue: 1, durationUnit: 'MONTH', price: 100000 },
  ),
  ...rows('DELETE', '/api/admin/plans/:planToDelete', { staffA: 403, staffB: 403, admin: 204 }),

  // Khách (Story 2.4): mọi người đọc và tạo, danh sách theo phạm vi (nội dung kiểm ở
  // customers.e2e-spec.ts). Tạo khách thành công cho cả ba vai trò nên mỗi vai trò một dòng với
  // username riêng.
  ...rows('GET', '/api/admin/customers', { staffA: 200, staffB: 200, admin: 200 }),
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/customers',
    role,
    status: 201,
    body: {
      fullName: `Khách mới của ${ROLE_LABELS[role]}`,
      username: `scope.customer.${role.toLowerCase()}`,
      password: 'Mat-khau-khach-1',
    },
  })),
  // Khách dùng thử (Story 2.10): mọi vai trò tạo được, mỗi vai trò một username riêng.
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/customers',
    role,
    status: 201,
    label: 'TRIAL',
    body: {
      fullName: `Khách thử của ${ROLE_LABELS[role]}`,
      username: `scope.trial.${role.toLowerCase()}`,
      password: 'Mat-khau-khach-1',
      activation: 'TRIAL',
    },
  })),
  // Số ngày dùng thử cho nhãn Drawer Tạo khách: mọi người đã đăng nhập, không có dữ liệu khách.
  ...rows('GET', '/api/admin/customers/trial-days', { staffA: 200, staffB: 200, admin: 200 }),

  // Chi tiết khách và thao tác trên một khách (Story 2.5): STAFF ngoài phạm vi nhận 404. Các route
  // ghi lặp lại được trên cùng khách của A (sửa, khóa, mở khóa, reset mật khẩu).
  ...rows('GET', '/api/admin/customers/:customerA', { staffA: 200, staffB: 404, admin: 200 }),
  ...rows(
    'PATCH',
    '/api/admin/customers/:customerA',
    { staffA: 200, staffB: 404, admin: 200 },
    { fullName: 'Khách đã sửa' },
  ),
  ...rows(
    'POST',
    '/api/admin/customers/:customerA/lock',
    { staffA: 200, staffB: 404, admin: 200 },
    { reason: 'Kiểm tra phạm vi' },
  ),
  ...rows('POST', '/api/admin/customers/:customerA/unlock', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('POST', '/api/admin/customers/:customerA/reset-password', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:customerA/audit', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  // Xóa thành công cho staffA và admin nên mỗi vai trò một dòng với khách đích riêng.
  {
    method: 'DELETE',
    path: '/api/admin/customers/:customerToDeleteByA',
    role: 'staffA',
    status: 204,
  },
  { method: 'DELETE', path: '/api/admin/customers/:customerA', role: 'staffB', status: 404 },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:customerToDeleteByAdmin',
    role: 'admin',
    status: 204,
  },
  // Công cụ Admin trên khách (Story 2.11): chỉ ADMIN, STAFF nhận 403 trước cả phạm vi. Đặt hạn tùy
  // chỉnh lặp lại được trên khách của A; chuyển người phụ trách chỉ admin thành công một lần.
  ...rows(
    'POST',
    '/api/admin/customers/:customerA/set-expiry',
    { staffA: 403, staffB: 403, admin: 200 },
    { expiryDate: '2030-01-01', reason: 'Kiểm tra phạm vi' },
  ),
  ...rows(
    'POST',
    '/api/admin/customers/transfer-owner',
    { staffA: 403, staffB: 403, admin: 200 },
    (fx) => ({ customerIds: [fx.customerToTransfer], toStaffId: fx.staff }),
  ),
  // Mã giảm giá (Story 2.6): CRUD chỉ ADMIN, mọi người kiểm tra mã (người tạo đơn). Mã không phải
  // dữ liệu khách nên không có 404 ngoài phạm vi.
  ...rows('GET', '/api/admin/discount-codes', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'POST',
    '/api/admin/discount-codes/validate',
    { staffA: 200, staffB: 200, admin: 200 },
    { code: DISCOUNT_CODE, listPrice: 100000 },
  ),
  ...rows(
    'PATCH',
    '/api/admin/discount-codes/:discountCode',
    { staffA: 403, staffB: 403, admin: 200 },
    { value: 20 },
  ),
  ...rows(
    'POST',
    '/api/admin/discount-codes',
    { staffA: 403, staffB: 403, admin: 201 },
    { code: 'SCOPE-NEW', type: 'PERCENT', value: 10 },
  ),
  ...rows('DELETE', '/api/admin/discount-codes/:discountCodeToDelete', {
    staffA: 403,
    staffB: 403,
    admin: 204,
  }),

  // Đơn hàng (Story 2.7): mọi người báo giá, tạo, hủy đơn trong phạm vi; STAFF ngoài phạm vi nhận
  // 404. Báo giá không ghi gì; tạo đơn lặp lại được (mỗi lần một đơn chờ mới cho khách của A).
  ...rows('POST', '/api/admin/orders/quote', { staffA: 200, staffB: 404, admin: 200 }, (fx) => ({
    customerId: fx.customerA,
    planId: fx.plan,
  })),
  ...rows('POST', '/api/admin/orders', { staffA: 201, staffB: 404, admin: 201 }, (fx) => ({
    customerId: fx.customerA,
    planId: fx.plan,
  })),
  // Hủy thành công cho staffA và admin nên mỗi vai trò một dòng với đơn đích riêng.
  {
    method: 'POST',
    path: '/api/admin/orders/:orderToCancelByA/cancel',
    role: 'staffA',
    status: 200,
  },
  { method: 'POST', path: '/api/admin/orders/:orderA/cancel', role: 'staffB', status: 404 },
  {
    method: 'POST',
    path: '/api/admin/orders/:orderToCancelByAdmin/cancel',
    role: 'admin',
    status: 200,
  },

  // VietQR (Story 2.8): ảnh QR và thông tin chuyển khoản của đơn chờ theo phạm vi (STAFF ngoài phạm
  // vi nhận 404); QR mẫu của trang Cấu hình chỉ ADMIN. Chỉ đọc. Ngân hàng nhận lưu trong `beforeAll`.
  ...rows('GET', '/api/admin/orders/:orderA/qr.png', { staffA: 200, staffB: 404, admin: 200 }),
  ...rows('GET', '/api/admin/orders/:orderA/payment-info', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),

  // Xác nhận đã thu (Story 2.9): theo phạm vi như hủy đơn, mỗi vai trò thành công một đơn đích riêng.
  // Gia hạn nhanh (`?confirm=true`) tạo và xác nhận một đơn mới mỗi lần nên lặp lại được; xem trước
  // chỉ đọc.
  {
    method: 'POST',
    path: '/api/admin/orders/:orderToConfirmByA/confirm',
    role: 'staffA',
    status: 200,
    body: CONFIRM_BODY,
  },
  {
    method: 'POST',
    path: '/api/admin/orders/:orderA/confirm',
    role: 'staffB',
    status: 404,
    body: CONFIRM_BODY,
  },
  {
    method: 'POST',
    path: '/api/admin/orders/:orderToConfirmByAdmin/confirm',
    role: 'admin',
    status: 200,
    body: CONFIRM_BODY,
  },
  ...rows(
    'POST',
    '/api/admin/orders?confirm=true',
    { staffA: 201, staffB: 404, admin: 201 },
    (fx) => ({
      customerId: fx.customerA,
      planId: fx.plan,
      payment: CONFIRM_BODY,
    }),
  ),
  ...rows('GET', '/api/admin/orders/:orderA/confirm-preview', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  // Hủy giao dịch (Story 2.11): chỉ ADMIN; admin void đơn hoàn tất mới nhất của khách B một lần.
  ...rows(
    'POST',
    '/api/admin/orders/:orderToVoid/void',
    { staffA: 403, staffB: 403, admin: 200 },
    { reason: 'Kiểm tra phạm vi' },
  ),
  // Phiếu thu PDF (Story 2.13): chỉ đọc, theo phạm vi (STAFF ngoài phạm vi nhận 404).
  ...rows('GET', '/api/admin/orders/:orderCompletedA/receipt.pdf', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/vietqr/preview.png?bin=970436&accountNo=0123456789', {
    staffA: 403,
    staffB: 403,
    admin: 200,
  }),

  // Khóa công khai license (Story 3.1): chỉ ADMIN, chỉ đọc, không dính dữ liệu khách.
  ...rows('GET', '/api/admin/settings/public-key', { staffA: 403, staffB: 403, admin: 200 }),

  // Thông báo web (Story 5.2): mọi người đã đăng nhập, chỉ thông báo của chính mình (kể cả ADMIN).
  // Đánh dấu đã đọc: mỗi vai trò 200 với thông báo của mình (lặp lại được), 404 với của người khác.
  ...rows('GET', '/api/admin/notifications', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/notifications/unread-count', { staffA: 200, staffB: 200, admin: 200 }),
  // Hộp thoại tóm tắt khi đăng nhập (Story 5.3): mọi vai trò 200, số chỉ đếm khách trong phạm vi
  // (đúng số theo vai trò ở notifications-login-summary.e2e-spec.ts).
  ...rows('GET', '/api/admin/notifications/login-summary', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/notifications?type=EXPIRED&read=false', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationA/read',
    role: 'staffA',
    status: 200,
  },
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationB/read',
    role: 'staffA',
    status: 404,
  },
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationB/read',
    role: 'staffB',
    status: 200,
  },
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationA/read',
    role: 'staffB',
    status: 404,
  },
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationAdmin/read',
    role: 'admin',
    status: 200,
  },
  {
    method: 'POST',
    path: '/api/admin/notifications/:notificationA/read',
    role: 'admin',
    status: 404,
  },
  ...rows('POST', '/api/admin/notifications/read-all', { staffA: 200, staffB: 200, admin: 200 }),
];

/** Thay `:name` bằng id fixture, chỉ trong phần path trước `?` (query string giữ nguyên). */
function resolvePath(path: string, fx: Fixtures): string {
  const queryStart = path.indexOf('?');
  const pathname = queryStart === -1 ? path : path.slice(0, queryStart);
  const query = queryStart === -1 ? '' : path.slice(queryStart);
  const resolved = pathname.replace(/:(\w+)/g, (_match, name: string) => {
    const id = (fx as unknown as Record<string, string | undefined>)[name];
    if (id === undefined) {
      throw new Error(`Không có fixture "${name}" cho ${path}`);
    }
    return id;
  });
  return resolved + query;
}

describe('Scope matrix (e2e)', () => {
  let app: NestExpressApplication;
  let actors: ScopeActors;
  let fx: Fixtures;

  beforeAll(async () => {
    app = await createTestApp();
    const prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const [
      staff,
      staffToDelete,
      customerA,
      customerB,
      customerToDeleteByA,
      customerToDeleteByAdmin,
      plan,
      planToDelete,
      discountCode,
      discountCodeToDelete,
      customerToTransfer,
      customerWithVoid,
    ] = await Promise.all([
      createAdminUser(prisma, { username: 'scope.target', fullName: 'Nhân viên đích' }),
      createAdminUser(prisma, { username: 'scope.target.delete', fullName: 'Nhân viên sẽ xóa' }),
      createCustomer(prisma, { ownerId: actors.staffA.id }),
      createCustomer(prisma, { ownerId: actors.staffB.id }),
      createCustomer(prisma, { ownerId: actors.staffA.id }),
      createCustomer(prisma, { ownerId: actors.staffB.id }),
      createPlan(prisma, { name: 'Gói đích', sortOrder: 0 }),
      createPlan(prisma, { name: 'Gói sẽ xóa', sortOrder: 1 }),
      createDiscountCode(prisma, { code: DISCOUNT_CODE }),
      createDiscountCode(prisma, { code: 'SCOPE-DELETE' }),
      createCustomer(prisma, { ownerId: actors.staffB.id }),
      createCustomer(prisma, {
        ownerId: actors.staffB.id,
        expiresAt: VOID_EXPIRES_AT,
        firstActivatedAt: VOID_EXPIRES_AT,
      }),
      // Ngân hàng nhận tiền, để route QR của đơn trả 200 (chưa cấu hình thì 409).
      prisma.setting.create({
        data: {
          key: 'bank',
          value: {
            bin: '970436',
            bankName: 'Vietcombank',
            accountNo: '0123456789',
            accountName: 'CONG TY ABC',
          },
        },
      }),
    ]);
    const notification = (recipientId: string, customerId: string | null, key: string) =>
      prisma.notification.create({
        data: {
          recipientId,
          customerId,
          type: NotificationType.SYSTEM,
          title: 'Thông báo phạm vi',
          body: `Thông báo ${key}`,
          dedupeKey: `SCOPE:${key}`,
        },
      });
    const [notificationA, notificationB, notificationAdmin] = await Promise.all([
      notification(actors.staffA.id, customerA.id, 'A'),
      notification(actors.staffB.id, customerB.id, 'B'),
      notification(actors.admin.id, null, 'admin'),
    ]);
    const [
      orderA,
      orderToCancelByA,
      orderToCancelByAdmin,
      orderToConfirmByA,
      orderToConfirmByAdmin,
    ] = await Promise.all(
      [customerA, customerA, customerB, customerA, customerB].map((customer) =>
        createOrder(prisma, {
          customerId: customer.id,
          createdById: customer.ownerId,
          status: OrderStatus.PENDING,
        }),
      ),
    );
    const orderToVoid = await createOrder(prisma, {
      customerId: customerWithVoid.id,
      createdById: customerWithVoid.ownerId,
      status: OrderStatus.COMPLETED,
      newExpiresAt: VOID_EXPIRES_AT,
      prevState: {
        expiresAt: null,
        isTrial: false,
        currentPlanId: null,
        maxDevices: 1,
        firstActivatedAt: null,
      },
    });
    const orderCompletedA = await createOrder(prisma, {
      customerId: customerA.id,
      createdById: actors.staffA.id,
      status: OrderStatus.COMPLETED,
      receiptNo: 'PT-203001-0001',
      paidAt: new Date('2030-01-15T03:00:00.000Z'),
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      confirmedById: actors.staffA.id,
    });
    fx = {
      staff: staff.id,
      staffToDelete: staffToDelete.id,
      customerA: customerA.id,
      customerB: customerB.id,
      customerToDeleteByA: customerToDeleteByA.id,
      customerToDeleteByAdmin: customerToDeleteByAdmin.id,
      plan: plan.id,
      planToDelete: planToDelete.id,
      discountCode: discountCode.id,
      discountCodeToDelete: discountCodeToDelete.id,
      orderA: orderA.id,
      orderToCancelByA: orderToCancelByA.id,
      orderToCancelByAdmin: orderToCancelByAdmin.id,
      orderToConfirmByA: orderToConfirmByA.id,
      orderToConfirmByAdmin: orderToConfirmByAdmin.id,
      notificationA: notificationA.id,
      notificationB: notificationB.id,
      notificationAdmin: notificationAdmin.id,
      customerToTransfer: customerToTransfer.id,
      customerWithVoid: customerWithVoid.id,
      orderToVoid: orderToVoid.id,
      orderCompletedA: orderCompletedA.id,
    };
  });

  afterAll(async () => {
    await app.close();
  });

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  for (const row of ROWS) {
    const label = row.label === undefined ? '' : ` [${row.label}]`;
    it(`${row.method} ${row.path}${label} as ${ROLE_LABELS[row.role]} → ${row.status}`, async () => {
      const method = row.method.toLowerCase() as keyof ScopeClient;
      const req = clientOf(row.role)[method](resolvePath(row.path, fx));
      const body = typeof row.body === 'function' ? row.body(fx) : row.body;
      const res = await (body === undefined ? req : req.send(body));

      const code = ERROR_CODES[row.status];
      // So cả thân phản hồi để lỗi sai mã in ra lý do.
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: row.status,
        body: code
          ? { error: { code, message: ERROR_MESSAGES[code], details: {} } }
          : expect.anything(),
      });
    });
  }
});
