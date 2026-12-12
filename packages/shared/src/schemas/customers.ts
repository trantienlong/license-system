import { z } from 'zod';
import { CustomerStatus } from '../enums';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_PASSWORD_MIN_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
} from './admin-auth';
import { isCalendarDate } from './audit-logs';
import {
  REASON_MAX_LENGTH,
  fullNameText,
  optionalEmail,
  optionalPhone,
  optionalText,
  reasonText,
  trimmedText,
  usernameText,
} from './fields';
import {
  ORDER_PAYMENT_REQUIRED_MESSAGE,
  type OrderItem,
  orderPaymentSchema,
  orderTermsSchema,
} from './orders';
import { MAX_PAGE_SIZE, PAGING_FIELDS, type Paginated, checkJsonPageSize } from './paging';
import { PLAN_MAX_DEVICES_MAX, PLAN_MAX_DEVICES_MESSAGE } from './plans';

/**
 * Khách hàng (Story 2.4, 2.5, FR-20 đến FR-27). Schema body và query của `/api/admin/customers`, dùng
 * chung cho Drawer Tạo / Sửa khách, Modal Khóa khách và bộ lọc của trang Danh sách khách. Schema là
 * object để form lấy `.shape`. Khóa lạ bị bỏ, trừ body sửa khách (bị từ chối). Username, họ tên,
 * SĐT, email cùng quy tắc với nhân viên (`fields.ts`).
 */

export const CUSTOMER_FULL_NAME_MAX_LENGTH = 100;
export const CUSTOMER_PHONE_MAX_LENGTH = 30;
export const CUSTOMER_EMAIL_MAX_LENGTH = 254;
export const CUSTOMER_NOTE_MAX_LENGTH = 1000;
/** Độ dài tối đa của chuỗi tìm kiếm `q`. */
export const CUSTOMER_SEARCH_MAX_LENGTH = 100;
/** Giá trị `activation` không thuộc `CustomerActivation`. */
export const CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE =
  'Chọn Chờ thanh toán, Kích hoạt ngay hoặc Dùng thử.';
/** `activation: PENDING` hoặc `ACTIVATE_NOW` mà không gửi `order`. */
export const CUSTOMER_ORDER_REQUIRED_MESSAGE = 'Chọn gói hoặc tự nhập thời hạn.';
/** Gửi `order` mà không chọn `activation: PENDING` hoặc `ACTIVATE_NOW` (kể cả `TRIAL`). */
export const CUSTOMER_ORDER_UNEXPECTED_MESSAGE =
  'Chỉ gửi đơn khi chọn Chờ thanh toán hoặc Kích hoạt ngay.';
/** Gửi `payment` mà không chọn `activation: ACTIVATE_NOW`. */
export const CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE =
  'Chỉ gửi thông tin đã thu khi chọn Kích hoạt ngay.';

/**
 * Chế độ kích hoạt khi tạo khách (FR-21, UX 3.4 phần 2). `PENDING` ("Chờ thanh toán", Story 2.7):
 * tạo khách chưa kích hoạt cùng một đơn chờ thanh toán. `ACTIVATE_NOW` ("Kích hoạt ngay", Story
 * 2.9): tạo khách, đơn và xác nhận đã thu (kèm `payment`) trong một transaction. `TRIAL` ("Dùng thử
 * N ngày", Story 2.10, FR-55): tạo khách dùng thử `license.trialDays` ngày, không có đơn (không gửi
 * `order`, `payment`).
 */
export const CustomerActivation = {
  PENDING: 'PENDING',
  ACTIVATE_NOW: 'ACTIVATE_NOW',
  TRIAL: 'TRIAL',
} as const;
export type CustomerActivation = (typeof CustomerActivation)[keyof typeof CustomerActivation];

/** Username của khách: trim, chữ thường, chữ không dấu, số và `. _ -`; duy nhất trong khách chưa xóa. */
export const customerUsernameSchema = usernameText(ADMIN_USERNAME_MAX_LENGTH);

/**
 * Mật khẩu đăng nhập phần mềm của khách: 8 đến 256 ký tự, không trim. Story 3.6 (đổi mật khẩu trong
 * phần mềm) dùng lại.
 */
export const customerPasswordSchema = z
  .string({ error: 'Nhập mật khẩu.' })
  .min(1, { error: 'Nhập mật khẩu.', abort: true })
  .min(ADMIN_PASSWORD_MIN_LENGTH, {
    error: `Mật khẩu phải có ít nhất ${ADMIN_PASSWORD_MIN_LENGTH} ký tự.`,
  })
  .max(ADMIN_PASSWORD_MAX_LENGTH, {
    error: `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
  });

/** Số máy tối đa: số nguyên 1 đến 100. */
const maxDevicesRequired = z
  .number({ error: PLAN_MAX_DEVICES_MESSAGE })
  .int({ error: PLAN_MAX_DEVICES_MESSAGE })
  .min(1, { error: PLAN_MAX_DEVICES_MESSAGE })
  .max(PLAN_MAX_DEVICES_MAX, { error: PLAN_MAX_DEVICES_MESSAGE });

/** Số máy tối đa khi tạo. Ô trống (`undefined`, `null` của `InputNumber`) = theo `license.defaultMaxDevices`. */
const maxDevices = maxDevicesRequired.nullish();

/** Chế độ kích hoạt có đơn đi kèm (`order` bắt buộc). `TRIAL` không có đơn. */
function withOrder(activation: CustomerActivation | undefined): boolean {
  return (
    activation === CustomerActivation.PENDING || activation === CustomerActivation.ACTIVATE_NOW
  );
}

/**
 * Body của `POST /customers`: tạo khách. Thiếu SĐT, email, ghi chú thì là `null`. Không có
 * `activation`: chỉ tạo khách chưa kích hoạt, chưa có hạn (Story 2.4). `activation: PENDING` kèm `order`
 * (điều khoản đơn, `orderTermsSchema`): tạo khách và đơn chờ thanh toán trong một transaction
 * (Story 2.7). `activation: ACTIVATE_NOW` kèm `order` và `payment` (`orderPaymentSchema`): tạo
 * khách, đơn và xác nhận đã thu trong một transaction (Story 2.9; multipart khi có ảnh biên lai).
 * `activation: TRIAL` (Story 2.10): tạo khách dùng thử, không có đơn, không gửi `order`, `payment`.
 * Giá trị `activation` khác: lỗi ở trường `activation`. Thiếu `order` khi có đơn, hoặc `order` khi
 * không có đơn (kể cả `TRIAL`): lỗi ở trường `order`; thiếu `payment` với `ACTIVATE_NOW`, hoặc
 * `payment` với chế độ khác: lỗi ở trường `payment`.
 */
export const customerCreateSchema = z
  .object({
    fullName: fullNameText(CUSTOMER_FULL_NAME_MAX_LENGTH),
    username: customerUsernameSchema,
    password: customerPasswordSchema,
    phone: optionalPhone(CUSTOMER_PHONE_MAX_LENGTH).default(null),
    email: optionalEmail(CUSTOMER_EMAIL_MAX_LENGTH).default(null),
    note: optionalText(trimmedText('Ghi chú', CUSTOMER_NOTE_MAX_LENGTH)).default(null),
    maxDevices,
    activation: z
      .enum(CustomerActivation, { error: CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE })
      .optional(),
    order: orderTermsSchema.optional(),
    payment: orderPaymentSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const hasOrder = withOrder(data.activation);
    if (hasOrder && data.order === undefined) {
      ctx.addIssue({ code: 'custom', path: ['order'], message: CUSTOMER_ORDER_REQUIRED_MESSAGE });
    }
    if (!hasOrder && data.order !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['order'], message: CUSTOMER_ORDER_UNEXPECTED_MESSAGE });
    }
    const activateNow = data.activation === CustomerActivation.ACTIVATE_NOW;
    if (activateNow && data.payment === undefined) {
      ctx.addIssue({ code: 'custom', path: ['payment'], message: ORDER_PAYMENT_REQUIRED_MESSAGE });
    }
    if (!activateNow && data.payment !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['payment'],
        message: CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE,
      });
    }
  });
export type CustomerCreateInput = z.input<typeof customerCreateSchema>;
export type CustomerCreate = z.output<typeof customerCreateSchema>;

/**
 * Body của `PATCH /customers/:id` (Story 2.5, FR-24): chỉ các trường gửi lên mới đổi. `z.strictObject`:
 * khóa khác (`code`, `createdById`, `ownerId`, `expiresAt`, `password`, …) bị từ chối thay vì bỏ qua,
 * để request sửa trường không được phép nhận 400. Username đổi thì kiểm tra trùng như khi tạo. Số máy
 * tối đa không để trống được (không có "theo cấu hình" sau khi tạo). Mật khẩu đổi bằng Reset mật khẩu.
 */
export const customerUpdateSchema = z.strictObject({
  fullName: fullNameText(CUSTOMER_FULL_NAME_MAX_LENGTH).optional(),
  username: customerUsernameSchema.optional(),
  phone: optionalPhone(CUSTOMER_PHONE_MAX_LENGTH).optional(),
  email: optionalEmail(CUSTOMER_EMAIL_MAX_LENGTH).optional(),
  note: optionalText(trimmedText('Ghi chú', CUSTOMER_NOTE_MAX_LENGTH)).optional(),
  maxDevices: maxDevicesRequired.optional(),
});
export type CustomerUpdateInput = z.input<typeof customerUpdateSchema>;
export type CustomerUpdate = z.output<typeof customerUpdateSchema>;

/**
 * Độ dài tối đa của lý do (khóa khách, đặt hạn tùy chỉnh, hủy giao dịch), sau khi trim. Cho ô Lý do
 * của các modal (`maxLength`).
 */
export { REASON_MAX_LENGTH };

/** Độ dài tối đa của lý do khóa khách (sau khi trim). */
export const CUSTOMER_LOCK_REASON_MAX_LENGTH = REASON_MAX_LENGTH;

/** Body của `POST /customers/:id/lock` (FR-25): lý do bắt buộc, trim, tối đa 500 ký tự. */
export const customerLockSchema = z.object({
  reason: reasonText('Nhập lý do khóa.'),
});
export type CustomerLockInput = z.input<typeof customerLockSchema>;
export type CustomerLock = z.output<typeof customerLockSchema>;

/**
 * Body của `POST /customers/:id/set-expiry` (Story 2.11, FR-47, chỉ ADMIN): ngày hết hạn mới dạng
 * `YYYY-MM-DD` (ngày có thật trên lịch, không có giờ; server đặt 23:59:59 giờ VN của ngày đó, được
 * chọn ngày đã qua) và lý do bắt buộc.
 */
export const customerSetExpirySchema = z.object({
  expiryDate: z
    .string({ error: 'Chọn ngày hết hạn.' })
    .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' }),
  reason: reasonText('Nhập lý do.'),
});
export type CustomerSetExpiryInput = z.input<typeof customerSetExpirySchema>;
export type CustomerSetExpiry = z.output<typeof customerSetExpirySchema>;

/** Số khách tối đa của một lần chuyển người phụ trách (= một trang danh sách tối đa). */
export const CUSTOMER_TRANSFER_MAX = 100;
/** Server báo ở trường `toStaffId` khi nhân viên nhận không phải STAFF đang hoạt động, chưa xóa. */
export const CUSTOMER_TRANSFER_TARGET_MESSAGE = 'Nhân viên nhận không tồn tại hoặc đã bị tắt.';

/**
 * Body của `POST /customers/transfer-owner` (Story 2.11, FR-13, chỉ ADMIN): 1 đến 100 id khách (id
 * lặp được gộp ở server) và nhân viên nhận. id đổi về chữ thường như trong DB.
 */
export const customerTransferOwnerSchema = z.object({
  customerIds: z
    .array(z.uuid({ error: 'Khách không hợp lệ.' }).toLowerCase(), {
      error: 'Chọn khách cần chuyển.',
    })
    .min(1, { error: 'Chọn khách cần chuyển.' })
    .max(CUSTOMER_TRANSFER_MAX, {
      error: `Chuyển tối đa ${CUSTOMER_TRANSFER_MAX} khách mỗi lần.`,
    }),
  toStaffId: z.uuid({ error: 'Chọn nhân viên nhận.' }).toLowerCase(),
});
export type CustomerTransferOwnerInput = z.input<typeof customerTransferOwnerSchema>;
export type CustomerTransferOwner = z.output<typeof customerTransferOwnerSchema>;

/** Phản hồi của `POST /customers/transfer-owner`: số khách đã đổi người phụ trách. */
export interface CustomerTransferOwnerResult {
  /** Không tính khách đã thuộc nhân viên nhận (không ghi gì cho khách đó). */
  transferred: number;
}

/**
 * Query của `GET /customers/:id/audit` (nhật ký của một khách). Số trang nhận chuỗi rồi đổi sang số;
 * `format=xlsx` tải file Excel (Story 6.1, `paging.ts`).
 */
export const customerAuditQuerySchema = z.object(PAGING_FIELDS).superRefine(checkJsonPageSize);
export type CustomerAuditQueryInput = z.input<typeof customerAuditQuerySchema>;
export type CustomerAuditQuery = z.output<typeof customerAuditQuerySchema>;

/**
 * Bộ lọc trạng thái của danh sách khách (thẻ lọc nhanh và ô Trạng thái), theo thứ tự hiển thị.
 * `TRIAL` là `isTrial` còn hạn, chưa khóa: gồm cả khách thử sắp hết hạn (architecture 6.2), nên các
 * thẻ không loại trừ nhau. Không có `DELETED` (khách đã xóa ở Thùng rác).
 */
export const CustomerStatusFilter = {
  ACTIVE: CustomerStatus.ACTIVE,
  TRIAL: CustomerStatus.TRIAL,
  EXPIRING_SOON: CustomerStatus.EXPIRING_SOON,
  EXPIRED: CustomerStatus.EXPIRED,
  PENDING_PAYMENT: CustomerStatus.PENDING_PAYMENT,
  LOCKED: CustomerStatus.LOCKED,
} as const;
export type CustomerStatusFilter = (typeof CustomerStatusFilter)[keyof typeof CustomerStatusFilter];

/** Nhãn tiếng Việt của trạng thái khách (thẻ lọc, Tag trạng thái, cột Trạng thái của file xuất). */
export const CUSTOMER_STATUS_LABELS: Readonly<Record<CustomerStatus, string>> = Object.freeze({
  ACTIVE: 'Đang hoạt động',
  TRIAL: 'Dùng thử',
  EXPIRING_SOON: 'Sắp hết hạn',
  EXPIRED: 'Hết hạn',
  LOCKED: 'Bị khóa',
  PENDING_PAYMENT: 'Chờ thanh toán',
  DELETED: 'Đã xóa',
});

/** Cách sắp xếp danh sách khách: `cột:chiều`. Khách chưa có hạn / chưa đăng nhập luôn ở cuối. */
export const CUSTOMER_SORTS = [
  'code:asc',
  'code:desc',
  'fullName:asc',
  'fullName:desc',
  'expiresAt:asc',
  'expiresAt:desc',
  'lastLoginAt:asc',
  'lastLoginAt:desc',
  'createdAt:asc',
  'createdAt:desc',
] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];
export const DEFAULT_CUSTOMER_SORT: CustomerSort = 'createdAt:desc';

const calendarDate = z
  .string()
  .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' });

/** Số khách tối đa của `ids` (xuất các khách đã chọn: tối đa một trang danh sách). */
export const CUSTOMER_EXPORT_IDS_MAX = MAX_PAGE_SIZE;
export const CUSTOMER_EXPORT_IDS_MESSAGE = 'Khách không hợp lệ.';

/**
 * `ids` của `GET /customers?format=xlsx` (xuất các khách đã chọn, Story 6.1): chuỗi id cách nhau dấu
 * phẩy (khoảng trắng hai bên mỗi id bị bỏ) thành mảng 1 đến `CUSTOMER_EXPORT_IDS_MAX` UUID chữ
 * thường. id sai dạng, rỗng hoặc quá nhiều id: lỗi ở `ids`.
 */
const exportIds = z
  .string({ error: CUSTOMER_EXPORT_IDS_MESSAGE })
  .transform((value) => value.split(',').map((id) => id.trim()))
  .pipe(
    z
      .array(z.uuid({ error: CUSTOMER_EXPORT_IDS_MESSAGE }).toLowerCase())
      .min(1, { error: CUSTOMER_EXPORT_IDS_MESSAGE })
      .max(CUSTOMER_EXPORT_IDS_MAX, {
        error: `Xuất tối đa ${CUSTOMER_EXPORT_IDS_MAX} khách đã chọn mỗi lần.`,
      }),
  );

/**
 * Query của `GET /customers`. Số trang nhận chuỗi (query string) rồi đổi sang số. `q` được trim,
 * rỗng thì không lọc. `expiresFrom`, `expiresTo` là ngày theo giờ VN, tính cả hai đầu. `ownerId`
 * chỉ có tác dụng với ADMIN (STAFF luôn chỉ thấy khách của mình). `format=xlsx` tải file Excel cùng
 * bộ lọc, phạm vi và `sort` (Story 6.1, `paging.ts`); `ids` (chuỗi id cách nhau dấu phẩy) chỉ có tác
 * dụng khi xuất: thêm điều kiện "id thuộc danh sách" (vẫn trong phạm vi). Khóa lạ bị bỏ.
 */
export const customerListQuerySchema = z
  .object({
    ...PAGING_FIELDS,
    q: z
      .string()
      .trim()
      .max(CUSTOMER_SEARCH_MAX_LENGTH, {
        error: `Từ khóa tìm kiếm tối đa ${CUSTOMER_SEARCH_MAX_LENGTH} ký tự.`,
      })
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    status: z.enum(CustomerStatusFilter).optional(),
    planId: z.uuid().toLowerCase().optional(),
    ownerId: z.uuid().toLowerCase().optional(),
    expiresFrom: calendarDate.optional(),
    expiresTo: calendarDate.optional(),
    sort: z.enum(CUSTOMER_SORTS).default(DEFAULT_CUSTOMER_SORT),
    ids: exportIds.optional(),
  })
  .refine(
    (query) => !query.expiresFrom || !query.expiresTo || query.expiresFrom <= query.expiresTo,
    { path: ['expiresTo'], error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' },
  )
  .superRefine(checkJsonPageSize);
export type CustomerListQueryInput = z.input<typeof customerListQuerySchema>;
export type CustomerListQuery = z.output<typeof customerListQuerySchema>;

/** Người tạo, người phụ trách của khách (chỉ ADMIN nhận). */
export interface CustomerPerson {
  id: string;
  fullName: string;
}

/**
 * Một khách của `GET /customers` (và phản hồi của `POST /customers`). `status`, `daysLeft` do server
 * tính theo giờ VN và `warnDays`. STAFF không nhận khóa `createdBy`, `owner`.
 */
export interface CustomerListItem {
  id: string;
  code: string;
  username: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  /** Gói hiện tại; null khi chưa có. */
  plan: { id: string; name: string } | null;
  /** ISO 8601 (UTC); null = chưa kích hoạt. */
  expiresAt: string | null;
  /** Số ngày lịch còn lại theo giờ VN; null khi chưa kích hoạt. */
  daysLeft: number | null;
  status: CustomerStatus;
  isTrial: boolean;
  maxDevices: number;
  /** Số máy đang dùng (chưa thu hồi). */
  activeDevices: number;
  /** ISO 8601 (UTC); null khi chưa đăng nhập. */
  lastLoginAt: string | null;
  /** ISO 8601 (UTC). */
  createdAt: string;
  createdBy?: CustomerPerson;
  owner?: CustomerPerson;
}

/**
 * Phản hồi của `GET /customers/:id` và các thao tác sửa, khóa, mở khóa (Story 2.5), đặt hạn tùy chỉnh
 * (Story 2.11): dòng danh sách cộng ghi chú, ngày kích hoạt đầu tiên và thông tin khóa. STAFF không
 * nhận khóa `createdBy`, `owner`.
 */
export interface CustomerDetail extends CustomerListItem {
  note: string | null;
  /** ISO 8601 (UTC); null khi chưa kích hoạt lần nào. */
  firstActivatedAt: string | null;
  /** Lý do khóa; null khi không bị khóa. */
  lockedReason: string | null;
  /** ISO 8601 (UTC); null khi không bị khóa. */
  lockedAt: string | null;
}

/**
 * Phản hồi của `POST /customers`: dòng danh sách của khách mới; tạo ở chế độ "Chờ thanh toán" thì
 * có thêm đơn chờ vừa tạo (`order`), "Kích hoạt ngay" thì có đơn đã hoàn tất (khách đã kích hoạt).
 * Không có `activation` hoặc "Dùng thử" (khách thử, có hạn, không đơn) thì không có khóa `order`.
 */
export type CustomerCreateResult = CustomerListItem & { order?: OrderItem };

/**
 * Phản hồi của `GET /customers/trial-days` (Story 2.10): số ngày dùng thử đang cấu hình
 * (`license.trialDays`), cho nhãn "Dùng thử N ngày" của Drawer Tạo khách. Mọi người đã đăng nhập
 * đọc được (`GET /settings/license` chỉ ADMIN, `GET /settings/public` không có `trialDays`).
 */
export interface CustomerTrialDays {
  trialDays: number;
}

/** Phản hồi của `POST /customers/:id/reset-password`: mật khẩu tạm, chỉ trả đúng một lần. */
export interface CustomerTempPassword {
  tempPassword: string;
}

/** Số khách trong phạm vi của từng thẻ lọc nhanh (không áp các bộ lọc khác). */
export type CustomerCounts = Record<'ALL' | CustomerStatusFilter, number>;

/** Phản hồi của `GET /customers`. */
export type CustomerList = Paginated<CustomerListItem> & { counts: CustomerCounts };
