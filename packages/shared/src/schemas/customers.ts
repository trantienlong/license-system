import { z } from 'zod';
import { CustomerStatus } from '../enums';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_PASSWORD_MIN_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
} from './admin-auth';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, type Paginated, isCalendarDate } from './audit-logs';
import {
  fullNameText,
  optionalEmail,
  optionalPhone,
  optionalText,
  trimmedText,
  usernameText,
} from './fields';
import { PLAN_MAX_DEVICES_MAX, PLAN_MAX_DEVICES_MESSAGE } from './plans';

/**
 * Khách hàng (Story 2.4, FR-20, FR-22, FR-23). Schema body và query của `/api/admin/customers`, dùng
 * chung cho Drawer Tạo khách và bộ lọc của trang Danh sách khách. `z.object` thường để form lấy
 * `.shape`. Khóa lạ bị bỏ. Username, họ tên, SĐT, email cùng quy tắc với nhân viên (`fields.ts`).
 */

export const CUSTOMER_FULL_NAME_MAX_LENGTH = 100;
export const CUSTOMER_PHONE_MAX_LENGTH = 30;
export const CUSTOMER_EMAIL_MAX_LENGTH = 254;
export const CUSTOMER_NOTE_MAX_LENGTH = 1000;
/** Độ dài tối đa của chuỗi tìm kiếm `q`. */
export const CUSTOMER_SEARCH_MAX_LENGTH = 100;
export const CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE = 'Chưa hỗ trợ kích hoạt khi tạo khách.';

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

/** Số máy tối đa. Ô trống (`undefined`, `null` của `InputNumber`) = theo `license.defaultMaxDevices`. */
const maxDevices = z
  .number({ error: PLAN_MAX_DEVICES_MESSAGE })
  .int({ error: PLAN_MAX_DEVICES_MESSAGE })
  .min(1, { error: PLAN_MAX_DEVICES_MESSAGE })
  .max(PLAN_MAX_DEVICES_MAX, { error: PLAN_MAX_DEVICES_MESSAGE })
  .nullish();

/**
 * Body của `POST /customers`: tạo khách chưa kích hoạt (chờ thanh toán, chưa có hạn). Thiếu SĐT,
 * email, ghi chú thì là `null`. `activation` chưa nhận giá trị nào: Story 2.7 (`PENDING`), 2.9
 * (`ACTIVATE_NOW`), 2.10 (`TRIAL`) thay bằng `z.enum` mà không đổi phần còn lại.
 */
export const customerCreateSchema = z.object({
  fullName: fullNameText(CUSTOMER_FULL_NAME_MAX_LENGTH),
  username: customerUsernameSchema,
  password: customerPasswordSchema,
  phone: optionalPhone(CUSTOMER_PHONE_MAX_LENGTH).default(null),
  email: optionalEmail(CUSTOMER_EMAIL_MAX_LENGTH).default(null),
  note: optionalText(trimmedText('Ghi chú', CUSTOMER_NOTE_MAX_LENGTH)).default(null),
  maxDevices,
  activation: z.never({ error: CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE }).optional(),
});
export type CustomerCreateInput = z.input<typeof customerCreateSchema>;
export type CustomerCreate = z.output<typeof customerCreateSchema>;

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

/**
 * Query của `GET /customers`. Số trang nhận chuỗi (query string) rồi đổi sang số. `q` được trim,
 * rỗng thì không lọc. `expiresFrom`, `expiresTo` là ngày theo giờ VN, tính cả hai đầu. `ownerId`
 * chỉ có tác dụng với ADMIN (STAFF luôn chỉ thấy khách của mình). Khóa lạ bị bỏ.
 */
export const customerListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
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
  })
  .refine(
    (query) => !query.expiresFrom || !query.expiresTo || query.expiresFrom <= query.expiresTo,
    { path: ['expiresTo'], error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' },
  );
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

/** Số khách trong phạm vi của từng thẻ lọc nhanh (không áp các bộ lọc khác). */
export type CustomerCounts = Record<'ALL' | CustomerStatusFilter, number>;

/** Phản hồi của `GET /customers`. */
export type CustomerList = Paginated<CustomerListItem> & { counts: CustomerCounts };
