import { z } from 'zod';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_PASSWORD_MIN_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
} from './admin-auth';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './audit-logs';
import { PHONE_PATTERN, PHONE_PATTERN_MESSAGE, trimmedText } from './fields';

/**
 * Nhân viên (Story 1.10, FR-10 đến FR-12, FR-14). Schema body của `/api/admin/staff`, dùng chung cho
 * Drawer tạo / sửa của trang Nhân viên. Khóa lạ (kể cả `role`) bị bỏ. Thông điệp viết sẵn ở đây để
 * API và form báo giống nhau.
 */

/** Tên đăng nhập sau khi trim và đổi chữ thường: chữ không dấu, số, `.`, `_`, `-`; bắt đầu bằng chữ hoặc số. */
export const STAFF_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
export const STAFF_FULL_NAME_MAX_LENGTH = 100;
export const STAFF_PHONE_MAX_LENGTH = 30;
export const STAFF_ZALO_MAX_LENGTH = 100;
export const STAFF_EMAIL_MAX_LENGTH = 254;
export const STAFF_COMMISSION_RATE_MAX = 100;

const COMMISSION_RATE_MESSAGE = 'Tỉ lệ hoa hồng phải từ 0 đến 100, tối đa 2 chữ số thập phân.';
const emailSchema = z.email();

/** Chuỗi tùy chọn: `''` hoặc `null` thành `null`. */
function optionalText<T extends z.ZodType<string, string>>(schema: T) {
  return schema.nullable().transform((value) => (value === '' ? null : value));
}

// Không dùng `trimmedText`: thiếu họ tên (ô trống của form là `undefined`) phải báo "Nhập họ tên.".
const fullName = z
  .string({ error: 'Nhập họ tên.' })
  .trim()
  .min(1, { error: 'Nhập họ tên.' })
  .max(STAFF_FULL_NAME_MAX_LENGTH, {
    error: `Họ tên tối đa ${STAFF_FULL_NAME_MAX_LENGTH} ký tự.`,
  });

const username = z
  .string({ error: 'Nhập tên đăng nhập.' })
  .trim()
  .toLowerCase()
  .min(1, { error: 'Nhập tên đăng nhập.', abort: true })
  .max(ADMIN_USERNAME_MAX_LENGTH, {
    error: `Tên đăng nhập tối đa ${ADMIN_USERNAME_MAX_LENGTH} ký tự.`,
  })
  .regex(STAFF_USERNAME_PATTERN, {
    error: 'Tên đăng nhập chỉ gồm chữ không dấu, số và . _ -',
  });

const password = z
  .string({ error: 'Nhập mật khẩu tạm.' })
  .min(ADMIN_PASSWORD_MIN_LENGTH, {
    error: `Mật khẩu tạm phải có ít nhất ${ADMIN_PASSWORD_MIN_LENGTH} ký tự.`,
  })
  .max(ADMIN_PASSWORD_MAX_LENGTH, {
    error: `Mật khẩu tạm tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
  });

const phone = optionalText(
  trimmedText('Số điện thoại', STAFF_PHONE_MAX_LENGTH).regex(PHONE_PATTERN, {
    error: PHONE_PATTERN_MESSAGE,
  }),
);

const zalo = optionalText(trimmedText('Zalo', STAFF_ZALO_MAX_LENGTH));

const email = optionalText(
  trimmedText('Email', STAFF_EMAIL_MAX_LENGTH).refine(
    (value) => value === '' || emailSchema.safeParse(value).success,
    { error: 'Email không đúng định dạng.' },
  ),
);

/** Phần trăm hoa hồng 0–100, tối đa 2 chữ số thập phân (cột `Decimal(5, 2)`). */
const commissionRate = z
  .number({ error: COMMISSION_RATE_MESSAGE })
  .min(0, { error: COMMISSION_RATE_MESSAGE })
  .max(STAFF_COMMISSION_RATE_MAX, { error: COMMISSION_RATE_MESSAGE })
  .refine((value) => Math.round(value * 100) / 100 === value, { error: COMMISSION_RATE_MESSAGE });

const isActive = z.boolean({ error: 'Chọn bật hoặc tắt.' });

/** Body của `POST /staff`. Thiếu SĐT, Zalo, email thì là `null`; tỉ lệ mặc định 0; mặc định kích hoạt. */
export const staffCreateSchema = z.object({
  fullName,
  username,
  password,
  phone: phone.default(null),
  zalo: zalo.default(null),
  email: email.default(null),
  commissionRate: commissionRate.default(0),
  isActive: isActive.default(true),
});
export type StaffCreateInput = z.input<typeof staffCreateSchema>;
export type StaffCreate = z.output<typeof staffCreateSchema>;

/**
 * Body của `PATCH /staff/:id`: chỉ các trường gửi lên mới đổi. Không sửa được tên đăng nhập, mật
 * khẩu (dùng reset), vai trò.
 */
export const staffUpdateSchema = z.object({
  fullName: fullName.optional(),
  phone: phone.optional(),
  zalo: zalo.optional(),
  email: email.optional(),
  commissionRate: commissionRate.optional(),
  isActive: isActive.optional(),
});
export type StaffUpdateInput = z.input<typeof staffUpdateSchema>;
export type StaffUpdate = z.output<typeof staffUpdateSchema>;

/** Query của `GET /staff`. Số trang nhận chuỗi (query string) rồi đổi sang số. */
export const staffListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type StaffListQuery = z.infer<typeof staffListQuerySchema>;

/**
 * Một nhân viên của `GET /staff` (sắp `createdAt` giảm dần). Số đơn và doanh thu là của tháng hiện
 * tại theo giờ VN, tính theo người được tính doanh số (`Order.creditedToId`); số khách là khách chưa
 * xóa đang phụ trách.
 */
export interface StaffItem {
  id: string;
  username: string;
  fullName: string;
  phone: string | null;
  zalo: string | null;
  email: string | null;
  /** Phần trăm, ví dụ `10.5`. */
  commissionRate: number;
  isActive: boolean;
  /** ISO 8601 (UTC). */
  createdAt: string;
  customerCount: number;
  monthOrderCount: number;
  /** VND, số nguyên. */
  monthRevenue: number;
}

/** Phản hồi của `POST /staff/:id/reset-password`: mật khẩu tạm, chỉ trả đúng một lần. */
export interface StaffTempPassword {
  tempPassword: string;
}

/** `details` của lỗi `STAFF_HAS_CUSTOMERS`. */
export interface StaffHasCustomersDetails {
  customerCount: number;
}
