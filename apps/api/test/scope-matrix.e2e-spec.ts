import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_MESSAGES, ErrorCode, TRASH_TYPES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { NotificationType, OrderStatus, PaymentMethod } from '../src/generated/prisma/client';
import { REFRESH_COOKIE } from '../src/modules/admin-auth/refresh-cookie';
import { FILE_STORAGE, type FileStorage } from '../src/modules/files/file-storage';
import { SETTING_DEFAULTS } from '../src/modules/settings/defaults';
import { PrismaService } from '../src/prisma/prisma.service';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createAnnouncement } from './support/announcements';
import { createAppVersion } from './support/app-versions';
import { DEFAULT_APP_VERSION, randomFingerprint, randomNonce } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { rgbaPng } from './support/png-images';
import { listRoutes, matchRoute, routeKey } from './support/routes';
import {
  createClientSession,
  createCustomer,
  createDevice,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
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
 * - Story 7.2: mỗi cặp method + path của ROWS tự có thêm một dòng "chưa đăng nhập" (không có
 *   `Authorization`) → 401 `UNAUTHORIZED`. Route công khai và Client API (ngoài phạm vi nhân viên)
 *   khai báo ở `OUTSIDE_SCOPE` với mã mong đợi khi thiếu hoặc sai token. Test cuối so danh sách route
 *   đã đăng ký của app (router Express, `listRoutes`) với ROWS ∪ OUTSIDE_SCOPE: route mới chưa có
 *   dòng nào thì test trượt và in tên route.
 * - Dòng có `code`: thân lỗi phải có đúng mã đó (ví dụ 400 `INVALID_CURRENT_PASSWORD`).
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
  /** Khách của nhân viên B, đích của chuyển người phụ trách sang `staff` bởi admin (Story 2.11). */
  customerToTransfer: string;
  /** Khách của nhân viên B có hạn bằng hạn mới của `orderToVoid` (Story 2.11). */
  customerWithVoid: string;
  /** Đơn hoàn tất mới nhất của `customerWithVoid`, đích của hủy giao dịch bởi admin. */
  orderToVoid: string;
  /** Đơn hoàn tất của khách A có số phiếu thu, đích của phiếu thu PDF (Story 2.13). */
  orderCompletedA: string;
  /** Đơn hoàn tất của khách A có ảnh biên lai PNG đã ghi, đích của ảnh biên lai (Story 2.12). */
  orderWithImageA: string;
  /** Phiên bản app đích của PATCH (Story 3.4). */
  appVersion: string;
  /** Phiên bản app đích của DELETE (không được chọn làm bản mới nhất / tối thiểu). */
  appVersionToDelete: string;
  /** Thông báo app `OWNER` của nhân viên A: đích của GET / PATCH, và DELETE bởi B (404). */
  announcementA: string;
  /** Thông báo app `ALL` của ADMIN: ngoài phạm vi của cả hai nhân viên. */
  announcementAdmin: string;
  /** Thông báo app `OWNER` của nhân viên A, đích của DELETE bởi A. */
  announcementToDeleteByA: string;
  /** Thông báo app `OWNER` của nhân viên B, đích của DELETE bởi admin. */
  announcementToDeleteByAdmin: string;
  /** Thông báo của nhân viên A (về khách A), của nhân viên B (về khách B), của admin (Story 5.2). */
  notificationA: string;
  notificationB: string;
  notificationAdmin: string;
  /**
   * Khách của nhân viên A cho thiết bị và phiên (Story 3.7). Không route nào khác chạm khách này
   * (reset mật khẩu của `customerA` kết thúc phiên).
   */
  deviceCustomerA: string;
  /** Máy đang dùng của `deviceCustomerA`: đích của gỡ máy bởi B (404, không đổi). */
  deviceA: string;
  /** Máy của `deviceCustomerA`, đích của gỡ máy bởi A. */
  deviceToRevokeByA: string;
  /** Máy của `deviceCustomerA`, đích của gỡ máy bởi admin. */
  deviceToRevokeByAdmin: string;
  /** Phiên đang mở trên `deviceA`: đích của đá phiên bởi B (404, không đổi). */
  sessionA: string;
  /** Phiên đang mở trên `deviceA`, đích của đá phiên bởi A. */
  sessionToRevokeByA: string;
  /** Phiên đang mở trên `deviceA`, đích của đá phiên bởi admin. */
  sessionToRevokeByAdmin: string;
  /** Khách đã xóa mềm của nhân viên A: đích của khôi phục bởi B (404, không đổi) (Story 7.1). */
  trashCustomerA: string;
  /** Khách đã xóa mềm của nhân viên A, đích của khôi phục bởi A. */
  trashCustomerRestoreByA: string;
  /** Khách đã xóa mềm của nhân viên B, đích của khôi phục bởi admin. */
  trashCustomerRestoreByAdmin: string;
  /** Nhân viên, gói, mã giảm giá, thông báo app đã xóa mềm: đích của khôi phục bởi admin. */
  trashStaffRestore: string;
  trashPlanRestore: string;
  trashDiscountRestore: string;
  trashAnnouncementRestore: string;
  /** Bản ghi đã xóa mềm không bị trỏ tới, mỗi loại một: đích của xóa vĩnh viễn bởi admin. */
  trashCustomerPurge: string;
  trashStaffPurge: string;
  trashPlanPurge: string;
  trashDiscountPurge: string;
  trashAnnouncementPurge: string;
}

/** Path của thùng rác theo loại (`:name` là fixture), Story 7.1. */
const TRASH_FIXTURE: Record<Exclude<(typeof TRASH_TYPES)[number], 'customer'>, string> = {
  staff: 'Staff',
  plan: 'Plan',
  discount: 'Discount',
  announcement: 'Announcement',
};

/** Mã của fixture `discountCode`, dùng trong body của `validate`. */
const DISCOUNT_CODE = 'SCOPE10';

/** Body tạo thông báo app (Story 3.5); `target` thêm theo dòng. */
const ANNOUNCEMENT_BODY = { title: 'Thông báo phạm vi', content: 'Dòng 1\nDòng 2', level: 'INFO' };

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
  /** Mã lỗi mong đợi khi status không phải 403 / 404 (ví dụ 400 `SMTP_NOT_CONFIGURED`). */
  code?: ErrorCode;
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

/** Thông tin công ty của fixture (Story 7.2): `PUT /settings/company` gửi lại đúng giá trị này. */
const COMPANY = {
  name: 'Công ty phạm vi',
  address: '1 Lê Lợi, Quận 1',
  phone: '0901 234 567',
  zalo: '0901234567',
};
/** Logo của fixture: `GET /settings/company/logo` và `GET /api/client/logo` trả 200. */
const LOGO_KEY = 'logos/scope-matrix-logo.png';
/** Ngân hàng nhận tiền của fixture (route QR của đơn cần); `PUT /settings/bank` gửi lại đúng nó. */
const BANK = {
  bin: '970436',
  bankName: 'Vietcombank',
  accountNo: '0123456789',
  accountName: 'CONG TY ABC',
};
/** Body của `PUT /settings/bank`: tên ngân hàng server lấy theo `bin`. */
const BANK_INPUT = { bin: BANK.bin, accountNo: BANK.accountNo, accountName: BANK.accountName };

/** Mật khẩu hiện tại sai: đổi mật khẩu trả 400 cho mọi vai trò, không đổi gì. */
const WRONG_CHANGE_PASSWORD = {
  currentPassword: 'mat-khau-sai-999',
  newPassword: 'Mat-khau-moi-123',
};

const ROWS: ScopeRow[] = [
  // Nhân viên (Story 1.10): chỉ ADMIN. File Excel (Story 6.1) cùng quyền.
  ...rows('GET', '/api/admin/staff', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('GET', '/api/admin/staff?format=xlsx', { staffA: 403, staffB: 403, admin: 200 }),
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
  // File Excel của danh sách khách (Story 6.1): cùng phạm vi, nội dung kiểm ở exports.e2e-spec.ts.
  ...rows('GET', '/api/admin/customers?format=xlsx', { staffA: 200, staffB: 200, admin: 200 }),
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
  ...rows('GET', '/api/admin/customers/:customerA/audit?format=xlsx', {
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
  // Lịch sử giao dịch (Story 2.12): chỉ đọc, theo phạm vi. Danh sách đơn trả 200 cho mọi vai trò
  // (STAFF chỉ thấy đơn của khách mình, nội dung kiểm ở orders-list.e2e-spec.ts); lịch sử của một
  // khách, một đơn và ảnh biên lai ngoài phạm vi nhận 404.
  ...rows('GET', '/api/admin/customers/:customerA/orders', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:customerA/orders?format=xlsx', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/orders', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/orders?format=xlsx', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/orders/:orderA', { staffA: 200, staffB: 404, admin: 200 }),
  ...rows('GET', '/api/admin/orders/:orderWithImageA/receipt-image', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/vietqr/preview.png?bin=970436&accountNo=0123456789', {
    staffA: 403,
    staffB: 403,
    admin: 200,
  }),

  // Nhật ký (Story 1.8): chỉ ADMIN. File Excel (Story 6.1) cùng quyền. Danh sách người thực hiện cho
  // bộ lọc (Story 1.8), dòng JSON và `actors` thêm ở Story 7.2.
  ...rows('GET', '/api/admin/audit-logs', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('GET', '/api/admin/audit-logs?format=xlsx', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('GET', '/api/admin/audit-logs/actors', { staffA: 403, staffB: 403, admin: 200 }),

  // Phiên đăng nhập web admin (Story 1.4, 1.6; dòng thêm ở Story 7.2): mọi người đã đăng nhập. Đổi
  // mật khẩu với mật khẩu hiện tại sai: 400 cho cả ba vai trò, không đổi gì (actor vẫn dùng được).
  ...rows('GET', '/api/admin/auth/me', { staffA: 200, staffB: 200, admin: 200 }),
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/auth/change-password',
    role,
    status: 400,
    code: ErrorCode.INVALID_CURRENT_PASSWORD,
    body: WRONG_CHANGE_PASSWORD,
  })),

  // Cấu hình hệ thống (Story 1.9; dòng thêm ở Story 7.2): chỉ ADMIN, trừ `GET public` cho mọi người
  // đã đăng nhập. Ghi bằng đúng giá trị của fixture (lặp lại được, không đổi cấu hình mà route khác
  // cần). Tải logo không kèm file: 400. Gửi email thử khi chưa cấu hình SMTP: 400
  // `SMTP_NOT_CONFIGURED`. Danh sách ngân hàng (Story 1.9) cùng quyền.
  ...rows('GET', '/api/admin/settings/public', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/settings/company', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('PUT', '/api/admin/settings/company', { staffA: 403, staffB: 403, admin: 200 }, COMPANY),
  ...rows('GET', '/api/admin/settings/company/logo', { staffA: 403, staffB: 403, admin: 200 }),
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/settings/company/logo',
    role,
    status: role === 'admin' ? 400 : 403,
    ...(role === 'admin' && { code: ErrorCode.VALIDATION_ERROR }),
  })),
  ...rows('GET', '/api/admin/settings/bank', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('PUT', '/api/admin/settings/bank', { staffA: 403, staffB: 403, admin: 200 }, BANK_INPUT),
  ...rows('GET', '/api/admin/settings/license', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'PUT',
    '/api/admin/settings/license',
    { staffA: 403, staffB: 403, admin: 200 },
    SETTING_DEFAULTS.license,
  ),
  ...rows('GET', '/api/admin/settings/smtp', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'PUT',
    '/api/admin/settings/smtp',
    { staffA: 403, staffB: 403, admin: 200 },
    SETTING_DEFAULTS.smtp,
  ),
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/settings/smtp/test',
    role,
    status: role === 'admin' ? 400 : 403,
    ...(role === 'admin' && { code: ErrorCode.SMTP_NOT_CONFIGURED }),
    body: { to: 'nhan@example.com' },
  })),
  ...rows('GET', '/api/admin/banks', { staffA: 403, staffB: 403, admin: 200 }),

  // Khóa công khai license (Story 3.1): chỉ ADMIN, chỉ đọc, không dính dữ liệu khách.
  ...rows('GET', '/api/admin/settings/public-key', { staffA: 403, staffB: 403, admin: 200 }),

  // Phiên bản app và cấu hình phiên bản (Story 3.4): chỉ ADMIN, không dính dữ liệu khách.
  ...rows('GET', '/api/admin/app-versions', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'POST',
    '/api/admin/app-versions',
    { staffA: 403, staffB: 403, admin: 201 },
    {
      version: '3.0.0',
      releasedDate: '2026-12-01',
      downloadUrl: 'https://example.com/app-3.0.0.dmg',
    },
  ),
  ...rows(
    'PATCH',
    '/api/admin/app-versions/:appVersion',
    { staffA: 403, staffB: 403, admin: 200 },
    { downloadUrl: 'https://example.com/app-new.dmg' },
  ),
  ...rows('DELETE', '/api/admin/app-versions/:appVersionToDelete', {
    staffA: 403,
    staffB: 403,
    admin: 204,
  }),
  ...rows('GET', '/api/admin/settings/app', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows(
    'PUT',
    '/api/admin/settings/app',
    { staffA: 403, staffB: 403, admin: 200 },
    { latestVersion: null, minSupportedVersion: null },
  ),

  // Thông báo app (Story 3.5): mọi vai trò, STAFF chỉ thông báo do mình tạo (ngoài phạm vi 404) và
  // chỉ đối tượng `OWNER` (đối tượng khác 403). Tạo `OWNER` lặp lại được (mỗi lần một thông báo).
  ...rows('GET', '/api/admin/announcements', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows(
    'POST',
    '/api/admin/announcements',
    { staffA: 201, staffB: 201, admin: 201 },
    { ...ANNOUNCEMENT_BODY, target: 'OWNER' },
  ),
  ...ROLES.map((role): ScopeRow => ({
    method: 'POST',
    path: '/api/admin/announcements',
    role,
    status: role === 'admin' ? 201 : 403,
    label: 'ALL',
    body: { ...ANNOUNCEMENT_BODY, target: 'ALL' },
  })),
  ...rows('GET', '/api/admin/announcements/:announcementA', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows(
    'PATCH',
    '/api/admin/announcements/:announcementA',
    { staffA: 200, staffB: 404, admin: 200 },
    { title: 'Thông báo đã sửa' },
  ),
  ...ROLES.map((role): ScopeRow => ({
    method: 'GET',
    path: '/api/admin/announcements/:announcementAdmin',
    role,
    status: role === 'admin' ? 200 : 404,
    label: 'của ADMIN',
  })),
  // Xóa thành công cho staffA và admin nên mỗi vai trò một dòng với thông báo đích riêng.
  {
    method: 'DELETE',
    path: '/api/admin/announcements/:announcementA',
    role: 'staffB',
    status: 404,
  },
  {
    method: 'DELETE',
    path: '/api/admin/announcements/:announcementToDeleteByA',
    role: 'staffA',
    status: 204,
  },
  {
    method: 'DELETE',
    path: '/api/admin/announcements/:announcementToDeleteByAdmin',
    role: 'admin',
    status: 204,
  },
  // Thiết bị và phiên của khách (Story 3.7): theo phạm vi, STAFF ngoài phạm vi nhận 404. Gỡ máy và
  // đá phiên thành công cho staffA và admin nên mỗi vai trò một dòng với đích riêng.
  ...rows('GET', '/api/admin/customers/:deviceCustomerA/devices', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:deviceCustomerA/sessions', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/devices/:deviceA',
    role: 'staffB',
    status: 404,
  },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/devices/:deviceToRevokeByA',
    role: 'staffA',
    status: 204,
  },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/devices/:deviceToRevokeByAdmin',
    role: 'admin',
    status: 204,
  },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/sessions/:sessionA',
    role: 'staffB',
    status: 404,
  },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/sessions/:sessionToRevokeByA',
    role: 'staffA',
    status: 204,
  },
  {
    method: 'DELETE',
    path: '/api/admin/customers/:deviceCustomerA/sessions/:sessionToRevokeByAdmin',
    role: 'admin',
    status: 204,
  },
  // Thông báo web (Story 5.2): mọi người đã đăng nhập, chỉ thông báo của chính mình (kể cả ADMIN).
  // Đánh dấu đã đọc: mỗi vai trò 200 với thông báo của mình (lặp lại được), 404 với của người khác.
  ...rows('GET', '/api/admin/notifications', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/notifications?format=xlsx', { staffA: 200, staffB: 200, admin: 200 }),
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

  // Thùng rác (Story 7.1): STAFF chỉ `type=customer` (khách của mình; nội dung kiểm ở
  // trash.e2e-spec.ts), loại khác 403; file Excel cùng quyền. Khôi phục khách theo phạm vi (STAFF
  // ngoài phạm vi 404), mỗi vai trò thành công một khách đích riêng; khôi phục loại khác chỉ ADMIN
  // (STAFF 403); xóa vĩnh viễn chỉ ADMIN (`@Roles`). Đứng sau mọi dòng gói: gói khôi phục đổi tập gói
  // của `reorder`.
  ...TRASH_TYPES.flatMap((type) => {
    const expected =
      type === 'customer'
        ? { staffA: 200, staffB: 200, admin: 200 }
        : { staffA: 403, staffB: 403, admin: 200 };
    return [
      ...rows('GET', `/api/admin/trash?type=${type}`, expected),
      ...rows('GET', `/api/admin/trash?type=${type}&format=xlsx`, expected),
    ];
  }),
  {
    method: 'POST',
    path: '/api/admin/trash/customer/:trashCustomerA/restore',
    role: 'staffB',
    status: 404,
  },
  {
    method: 'POST',
    path: '/api/admin/trash/customer/:trashCustomerRestoreByA/restore',
    role: 'staffA',
    status: 204,
  },
  {
    method: 'POST',
    path: '/api/admin/trash/customer/:trashCustomerRestoreByAdmin/restore',
    role: 'admin',
    status: 204,
  },
  ...Object.entries(TRASH_FIXTURE).flatMap(([type, name]) =>
    rows('POST', `/api/admin/trash/${type}/:trash${name}Restore/restore`, {
      staffA: 403,
      staffB: 403,
      admin: 204,
    }),
  ),
  ...rows('DELETE', '/api/admin/trash/customer/:trashCustomerPurge', {
    staffA: 403,
    staffB: 403,
    admin: 204,
  }),
  ...Object.entries(TRASH_FIXTURE).flatMap(([type, name]) =>
    rows('DELETE', `/api/admin/trash/${type}/:trash${name}Purge`, {
      staffA: 403,
      staffB: 403,
      admin: 204,
    }),
  ),
  // Doanh thu (Story 6.3): mọi người đã đăng nhập; STAFF chỉ nhận số tổng hợp của đơn tính doanh số
  // cho chính mình (`creditedToId`, ngoại lệ AGENTS.md quy tắc 1; đúng số theo vai trò ở
  // stats-revenue.e2e-spec.ts).
  ...rows('GET', '/api/admin/stats/revenue?from=2026-12-01&to=2026-12-31', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/revenue?from=2026-12-01&to=2026-12-31&format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  // Hoa hồng (Story 6.8): mọi người đã đăng nhập; STAFF chỉ nhận dòng của chính mình (người được tính
  // doanh số `creditedToId`, ngoại lệ AGENTS.md quy tắc 1, chỉ số tổng hợp theo người; đúng số theo
  // vai trò ở stats-commission.e2e-spec.ts).
  ...rows('GET', '/api/admin/stats/commission?from=2026-12-01&to=2026-12-31', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/commission?from=2026-12-01&to=2026-12-31&format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  // Lịch hết hạn (Story 6.4): mọi người đã đăng nhập; STAFF chỉ thấy khách mình phụ trách (`staffId`
  // bị bỏ qua), ADMIN mọi khách hoặc khách của `staffId` (đúng số, đúng dòng theo vai trò ở
  // stats-expiry-calendar, stats-expiring, stats-expiring-export.e2e-spec.ts).
  ...rows('GET', '/api/admin/stats/expiry-calendar?month=2026-12', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/expiring?range=30d', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/expiring?range=30d&format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  // Sử dụng (Story 6.5): mọi người đã đăng nhập; STAFF chỉ nhận số của khách mình phụ trách
  // (`CustomerScopeService.customerScopeSql`; đúng số theo vai trò ở stats-usage.e2e-spec.ts). Tab
  // Sử dụng của một khách: ngoài phạm vi 404 như id không tồn tại.
  ...rows('GET', '/api/admin/stats/usage?from=2026-12-01&to=2026-12-31', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/usage?from=2026-12-01&to=2026-12-31&format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:customerA/usage?days=30', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  // Dashboard (Story 6.2): mọi người đã đăng nhập; STAFF chỉ nhận số của khách mình phụ trách và của
  // đơn tính doanh số cho mình (`staffId` bị bỏ qua), cache theo người gọi (đúng số theo vai trò ở
  // stats-dashboard, stats-dashboard-revenue, stats-dashboard-cache.e2e-spec.ts).
  ...rows('GET', '/api/admin/stats/dashboard', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/stats/dashboard?format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  // Đăng nhập (Story 6.6): mọi người đã đăng nhập; STAFF chỉ nhận lượt của khách mình phụ trách, lượt
  // không có khách (sai username) chỉ ADMIN không lọc nhân viên thấy (đúng số theo vai trò ở
  // stats-logins.e2e-spec.ts). Tab Lịch sử đăng nhập của một khách: ngoài phạm vi 404 như id không
  // tồn tại.
  ...rows('GET', '/api/admin/stats/logins?from=2026-12-01&to=2026-12-31', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/stats/logins?from=2026-12-01&to=2026-12-31&format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:customerA/logins', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  ...rows('GET', '/api/admin/customers/:customerA/logins?format=xlsx', {
    staffA: 200,
    staffB: 404,
    admin: 200,
  }),
  // Theo tài khoản (Story 6.7): mọi người đã đăng nhập; STAFF chỉ nhận dòng của khách mình phụ trách
  // (`CustomerScopeService.customerScopeSql`, `staffId` bị bỏ qua; đúng dòng theo vai trò ở
  // stats-accounts.e2e-spec.ts).
  ...rows('GET', '/api/admin/stats/accounts', { staffA: 200, staffB: 200, admin: 200 }),
  ...rows('GET', '/api/admin/stats/accounts?format=xlsx', {
    staffA: 200,
    staffB: 200,
    admin: 200,
  }),
];

/**
 * Cách gửi credential của một request ngoài phạm vi: không gửi gì; token sai (chuỗi không phải token
 * nào); access token web admin của ADMIN (Client API không nhận); cookie refresh sai.
 */
type Credential = 'none' | 'wrong-token' | 'admin-token' | 'wrong-cookie';

interface OutsideRequest {
  credential: Credential;
  status: number;
  /** Mã lỗi mong đợi (thân lỗi `{ error: { code, message, details } }`); không có khi thành công. */
  code?: ErrorCode;
  body?: object;
}

/**
 * Route ngoài phạm vi nhân viên (Story 7.2, TCCN 1): route công khai của web admin, Client API của
 * phần mềm và `/api/health`. Mỗi dòng có request thiếu token và (route có guard) token sai, với mã
 * mong đợi theo architecture 7, 8.5. Client API không có phiên trả 401 `SESSION_REVOKED` (không
 * envelope), kể cả khi gửi access token của web admin.
 */
interface OutsideRow {
  method: Method;
  path: string;
  requests: OutsideRequest[];
}

const CLIENT_LOGIN_UNKNOWN = {
  username: 'scope.nobody',
  password: 'mat-khau-sai',
  fingerprint: randomFingerprint(),
  deviceName: 'Máy thử',
  os: 'macOS 15.1',
  appVersion: DEFAULT_APP_VERSION,
  nonce: randomNonce(),
};

/** Route của Client API cần phiên: thiếu, sai token hay token web admin đều 401 `SESSION_REVOKED`. */
function clientSessionRow(method: Method, path: string, body?: object): OutsideRow {
  const rejected = (credential: Credential): OutsideRequest => ({
    credential,
    status: 401,
    code: ErrorCode.SESSION_REVOKED,
    body,
  });
  return {
    method,
    path,
    requests: [rejected('none'), rejected('wrong-token'), rejected('admin-token')],
  };
}

const OUTSIDE_SCOPE: OutsideRow[] = [
  // Công khai của web admin (Story 1.4, 1.7): không có guard JWT.
  {
    method: 'POST',
    path: '/api/admin/auth/login',
    requests: [
      {
        credential: 'none',
        status: 401,
        code: ErrorCode.INVALID_CREDENTIALS,
        body: { username: 'scope.nobody', password: 'mat-khau-sai' },
      },
    ],
  },
  {
    method: 'POST',
    path: '/api/admin/auth/refresh',
    requests: [
      { credential: 'none', status: 401, code: ErrorCode.UNAUTHORIZED },
      { credential: 'wrong-cookie', status: 401, code: ErrorCode.UNAUTHORIZED },
    ],
  },
  {
    method: 'POST',
    path: '/api/admin/auth/logout',
    requests: [
      { credential: 'none', status: 204 },
      { credential: 'wrong-cookie', status: 204 },
    ],
  },
  {
    method: 'GET',
    path: '/api/admin/auth/forgot-password/status',
    requests: [{ credential: 'none', status: 200 }],
  },
  {
    method: 'POST',
    path: '/api/admin/auth/forgot-password',
    requests: [{ credential: 'none', status: 204, body: { username: 'scope.nobody' } }],
  },
  {
    method: 'POST',
    path: '/api/admin/auth/reset-password',
    requests: [
      {
        credential: 'none',
        status: 400,
        code: ErrorCode.RESET_TOKEN_INVALID,
        body: { token: 'khong-co-link-nay', newPassword: 'Mat-khau-moi-123' },
      },
    ],
  },
  { method: 'GET', path: '/api/health', requests: [{ credential: 'none', status: 200 }] },

  // Client API (Story 3.2, 3.3, 3.6): đăng nhập, thông tin công khai, route cần phiên.
  {
    method: 'POST',
    path: '/api/client/auth/login',
    requests: [
      {
        credential: 'none',
        status: 401,
        code: ErrorCode.INVALID_CREDENTIALS,
        body: CLIENT_LOGIN_UNKNOWN,
      },
    ],
  },
  { method: 'GET', path: '/api/client/meta', requests: [{ credential: 'none', status: 200 }] },
  { method: 'GET', path: '/api/client/logo', requests: [{ credential: 'none', status: 200 }] },
  clientSessionRow('GET', '/api/client/account'),
  clientSessionRow('GET', '/api/client/renewal-info'),
  clientSessionRow('POST', '/api/client/auth/change-password', {
    currentPassword: 'matkhau123',
    newPassword: 'matkhau456',
  }),
  clientSessionRow('POST', '/api/client/auth/logout'),
  clientSessionRow('POST', '/api/client/license/check', { nonce: randomNonce() }),
  clientSessionRow('POST', '/api/client/license/heartbeat', { nonce: randomNonce() }),
];

/** Mỗi cặp method + path của ROWS một lần (dòng "chưa đăng nhập"). */
function anonymousRows(): { method: Method; path: string }[] {
  const seen = new Map<string, { method: Method; path: string }>();
  for (const { method, path } of ROWS) {
    seen.set(`${method} ${path}`, { method, path });
  }
  return [...seen.values()];
}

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
  let uploadDir: string;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    // Ảnh biên lai của fixture ghi dưới một `UPLOAD_DIR` tạm, không để file trong `uploads/`. ENV đọc
    // process.env khi app được dựng, nên phải đặt trước createTestApp.
    uploadDir = await mkdtemp(join(tmpdir(), 'license-scope-matrix-e2e-'));
    process.env.UPLOAD_DIR = uploadDir;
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
      appVersion,
      appVersionToDelete,
      announcementA,
      announcementAdmin,
      announcementToDeleteByA,
      announcementToDeleteByAdmin,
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
      createAppVersion(prisma, { version: '1.2.0' }),
      createAppVersion(prisma, { version: '1.1.0' }),
      createAnnouncement(prisma, { createdById: actors.staffA.id, target: 'OWNER' }),
      createAnnouncement(prisma, { createdById: actors.admin.id, target: 'ALL' }),
      createAnnouncement(prisma, { createdById: actors.staffA.id, target: 'OWNER' }),
      createAnnouncement(prisma, { createdById: actors.staffB.id, target: 'OWNER' }),
      // Ngân hàng nhận tiền, để route QR của đơn trả 200 (chưa cấu hình thì 409).
      prisma.setting.create({ data: { key: 'bank', value: BANK } }),
      // Công ty có logo (Story 7.2): route logo của web admin và của phần mềm trả 200.
      prisma.setting.create({
        data: { key: 'company', value: { ...COMPANY, logoKey: LOGO_KEY } },
      }),
    ]);
    await app.get<FileStorage>(FILE_STORAGE).put(LOGO_KEY, rgbaPng());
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
    const imageKey = 'receipts/scope-matrix.png';
    await app.get<FileStorage>(FILE_STORAGE).put(imageKey, rgbaPng());
    // Thiết bị và phiên (Story 3.7): ba phiên đang mở cùng trên `deviceA` (không bao giờ bị gỡ).
    const deviceCustomerA = await createCustomer(prisma, { ownerId: actors.staffA.id });
    const [deviceA, deviceToRevokeByA, deviceToRevokeByAdmin] = await Promise.all(
      [1, 2, 3].map(() => createDevice(prisma, { customerId: deviceCustomerA.id })),
    );
    const [sessionA, sessionToRevokeByA, sessionToRevokeByAdmin] = await Promise.all(
      [1, 2, 3].map(() =>
        createClientSession(prisma, { customerId: deviceCustomerA.id, deviceId: deviceA!.id }),
      ),
    );
    const orderWithImageA = await createOrder(prisma, {
      customerId: customerA.id,
      createdById: actors.staffA.id,
      status: OrderStatus.COMPLETED,
      paidAt: new Date('2030-01-16T03:00:00.000Z'),
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      confirmedById: actors.staffA.id,
      receiptImageKey: imageKey,
    });
    // Thùng rác (Story 7.1): bản ghi đã xóa mềm, không bị bản ghi nào khác trỏ tới.
    const trashedAt = new Date('2026-12-01T00:00:00.000Z');
    const [
      trashCustomerA,
      trashCustomerRestoreByA,
      trashCustomerRestoreByAdmin,
      trashStaffRestore,
      trashPlanRestore,
      trashDiscountRestore,
      trashAnnouncementRestore,
      trashCustomerPurge,
      trashStaffPurge,
      trashPlanPurge,
      trashDiscountPurge,
      trashAnnouncementPurge,
    ] = await Promise.all([
      createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: trashedAt }),
      createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: trashedAt }),
      createCustomer(prisma, { ownerId: actors.staffB.id, deletedAt: trashedAt }),
      createAdminUser(prisma, { username: 'scope.trash.restore', deletedAt: trashedAt }),
      createPlan(prisma, { name: 'Gói trong thùng rác', deletedAt: trashedAt }),
      createDiscountCode(prisma, { code: 'SCOPE-TRASH-R', deletedAt: trashedAt }),
      createAnnouncement(prisma, { createdById: actors.admin.id, deletedAt: trashedAt }),
      createCustomer(prisma, { ownerId: actors.staffB.id, deletedAt: trashedAt }),
      createAdminUser(prisma, { username: 'scope.trash.purge', deletedAt: trashedAt }),
      createPlan(prisma, { name: 'Gói xóa vĩnh viễn', deletedAt: trashedAt }),
      createDiscountCode(prisma, { code: 'SCOPE-TRASH-P', deletedAt: trashedAt }),
      createAnnouncement(prisma, {
        createdById: actors.staffA.id,
        target: 'OWNER',
        deletedAt: trashedAt,
      }),
    ]);
    fx = {
      trashCustomerA: trashCustomerA.id,
      trashCustomerRestoreByA: trashCustomerRestoreByA.id,
      trashCustomerRestoreByAdmin: trashCustomerRestoreByAdmin.id,
      trashStaffRestore: trashStaffRestore.id,
      trashPlanRestore: trashPlanRestore.id,
      trashDiscountRestore: trashDiscountRestore.id,
      trashAnnouncementRestore: trashAnnouncementRestore.id,
      trashCustomerPurge: trashCustomerPurge.id,
      trashStaffPurge: trashStaffPurge.id,
      trashPlanPurge: trashPlanPurge.id,
      trashDiscountPurge: trashDiscountPurge.id,
      trashAnnouncementPurge: trashAnnouncementPurge.id,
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
      orderWithImageA: orderWithImageA.id,
      appVersion: appVersion.id,
      appVersionToDelete: appVersionToDelete.id,
      announcementA: announcementA.id,
      announcementAdmin: announcementAdmin.id,
      announcementToDeleteByA: announcementToDeleteByA.id,
      announcementToDeleteByAdmin: announcementToDeleteByAdmin.id,
      deviceCustomerA: deviceCustomerA.id,
      deviceA: deviceA!.id,
      deviceToRevokeByA: deviceToRevokeByA!.id,
      deviceToRevokeByAdmin: deviceToRevokeByAdmin!.id,
      sessionA: sessionA!.id,
      sessionToRevokeByA: sessionToRevokeByA!.id,
      sessionToRevokeByAdmin: sessionToRevokeByAdmin!.id,
    };
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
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
          : row.code
            ? { error: expect.objectContaining({ code: row.code }) as unknown }
            : expect.anything(),
      });
    });
  }

  // Story 7.2 (TCCN 1): chưa đăng nhập thì mọi route của ROWS trả 401 `UNAUTHORIZED` (guard JWT chạy
  // trước kiểm tra quyền, phạm vi, body, file).
  for (const row of anonymousRows()) {
    it(`${row.method} ${row.path} as anonymous → 401`, async () => {
      const method = row.method.toLowerCase() as keyof ScopeClient;
      const res = await actors.asAnonymous()[method](resolvePath(row.path, fx));

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 401,
        body: {
          error: {
            code: ErrorCode.UNAUTHORIZED,
            message: ERROR_MESSAGES[ErrorCode.UNAUTHORIZED],
            details: {},
          },
        },
      });
    });
  }

  for (const row of OUTSIDE_SCOPE) {
    for (const outside of row.requests) {
      it(`${row.method} ${row.path} outside staff scope with ${outside.credential} → ${outside.status}`, async () => {
        const method = row.method.toLowerCase() as keyof ScopeClient;
        let req = actors.asAnonymous()[method](row.path);
        if (outside.credential === 'wrong-token') {
          req = req.set('Authorization', 'Bearer khong-phai-token-nao');
        } else if (outside.credential === 'admin-token') {
          const login = await request(app.getHttpServer())
            .post('/api/admin/auth/login')
            .set('X-Forwarded-For', '192.0.2.1')
            .send({ username: actors.admin.username, password: TEST_PASSWORD });
          const { accessToken } = login.body as { accessToken: string };
          req = req.set('Authorization', `Bearer ${accessToken}`);
        } else if (outside.credential === 'wrong-cookie') {
          req = req.set('Cookie', `${REFRESH_COOKIE}=khong-phai-refresh-token`);
        }
        const res = await (outside.body === undefined ? req : req.send(outside.body));

        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: outside.status,
          body: outside.code
            ? {
                error: {
                  code: outside.code,
                  message: ERROR_MESSAGES[outside.code],
                  details: expect.any(Object) as unknown,
                },
              }
            : expect.anything(),
        });
      });
    }
  }

  // Story 7.2 (TCCN 1): mọi route HTTP đã đăng ký (router Express của app đầy đủ) có ít nhất một dòng
  // trong ROWS hoặc OUTSIDE_SCOPE, và mọi dòng trỏ tới một route có thật.
  it('every registered route has a matrix row', () => {
    const routes = listRoutes(app);
    const declared = [...ROWS, ...OUTSIDE_SCOPE];
    const covered = new Set<string>();
    const unknown: string[] = [];
    for (const { method, path } of declared) {
      const route = matchRoute(method, path, routes);
      if (route) {
        covered.add(routeKey(route));
      } else {
        unknown.push(`${method} ${path}`);
      }
    }
    const missing = routes.map(routeKey).filter((key) => !covered.has(key));

    expect(routes.length).toBeGreaterThan(100);
    expect({ missing, unknown: [...new Set(unknown)] }).toEqual({ missing: [], unknown: [] });
  });
});
