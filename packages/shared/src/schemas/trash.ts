import { z } from 'zod';
import { type AdminRole, AnnouncementTarget, type DiscountType, type DurationUnit } from '../enums';
import { ANNOUNCEMENT_TARGET_LABELS } from './announcements';
import { PAGING_FIELDS, type Paginated, checkJsonPageSize } from './paging';

/**
 * Thùng rác (Story 7.1, FR-125, FR-126; architecture 7.1). Hợp đồng dùng chung cho API
 * `/api/admin/trash` và trang Thùng rác: loại bản ghi, query, tham số đường dẫn, phần tử danh sách
 * theo loại, `details` của lỗi `STAFF_IN_USE`.
 */

/** Loại bản ghi đã xóa mềm có trong thùng rác (giá trị của `type`). */
export const TrashType = {
  CUSTOMER: 'customer',
  STAFF: 'staff',
  PLAN: 'plan',
  DISCOUNT: 'discount',
  ANNOUNCEMENT: 'announcement',
} as const;
export type TrashType = (typeof TrashType)[keyof typeof TrashType];

/** Mọi loại, theo thứ tự tab của trang Thùng rác. */
export const TRASH_TYPES: readonly TrashType[] = Object.freeze([
  TrashType.CUSTOMER,
  TrashType.STAFF,
  TrashType.PLAN,
  TrashType.DISCOUNT,
  TrashType.ANNOUNCEMENT,
]);

/** Nhãn tiếng Việt của từng loại (tab của trang Thùng rác, tên menu tương ứng). */
export const TRASH_TYPE_LABELS: Readonly<Record<TrashType, string>> = Object.freeze({
  customer: 'Khách hàng',
  staff: 'Nhân viên',
  plan: 'Gói & giá',
  discount: 'Mã giảm giá',
  announcement: 'Thông báo app',
});

/** Nhãn tiếng Việt của vai trò người dùng web admin (cột Vai trò). */
export const ADMIN_ROLE_LABELS: Readonly<Record<AdminRole, string>> = Object.freeze({
  ADMIN: 'Admin',
  STAFF: 'Nhân viên',
});

export const TRASH_TYPE_MESSAGE = 'Chọn loại: customer, staff, plan, discount hoặc announcement.';

const trashType = z.enum(TrashType, { error: TRASH_TYPE_MESSAGE });

/**
 * Query của `GET /trash`: `type` bắt buộc, phân trang như mọi danh sách; `format=xlsx` tải file
 * Excel `thung-rac` (Story 6.1, `paging.ts`) cùng loại, cùng phạm vi, cùng thứ tự.
 */
export const trashListQuerySchema = z
  .object({ type: trashType, ...PAGING_FIELDS })
  .superRefine(checkJsonPageSize);
export type TrashListQueryInput = z.input<typeof trashListQuerySchema>;
export type TrashListQuery = z.output<typeof trashListQuerySchema>;

/**
 * Tham số đường dẫn của `POST /trash/:type/:id/restore` và `DELETE /trash/:type/:id`. `id` là chuỗi:
 * id sai dạng UUID trả 404 `NOT_FOUND` như id không tồn tại (server kiểm).
 */
export const trashParamsSchema = z.object({ type: trashType, id: z.string() });
export type TrashParams = z.output<typeof trashParamsSchema>;

/** Phần chung của mọi phần tử thùng rác. */
export interface TrashItemBase {
  id: string;
  /** Thời điểm xóa mềm, ISO 8601 (UTC). */
  deletedAt: string;
}

/** Người phụ trách của khách đã xóa (chỉ ADMIN nhận). */
export interface TrashCustomerOwner {
  id: string;
  fullName: string;
}

export interface TrashCustomerItem extends TrashItemBase {
  code: string;
  fullName: string;
  username: string;
  /** ISO 8601 (UTC); null khi chưa kích hoạt. */
  expiresAt: string | null;
  /** Chỉ ADMIN nhận khóa này (STAFF không có khóa, không phải null). */
  owner?: TrashCustomerOwner;
}

export interface TrashStaffItem extends TrashItemBase {
  fullName: string;
  username: string;
  role: AdminRole;
}

export interface TrashPlanItem extends TrashItemBase {
  name: string;
  durationValue: number;
  durationUnit: DurationUnit;
  /** VND, số nguyên. */
  price: number;
}

export interface TrashDiscountItem extends TrashItemBase {
  code: string;
  type: DiscountType;
  /** % (1–100) hoặc VND. */
  value: number;
}

export interface TrashAnnouncementItem extends TrashItemBase {
  title: string;
  target: AnnouncementTarget;
  /** Tên gói khi `target` là `PLAN` (kể cả gói đã xóa mềm); null khi không có. */
  planName: string | null;
  /** ISO 8601 (UTC). */
  startsAt: string;
  /** ISO 8601 (UTC); null là không hết hạn. */
  endsAt: string | null;
}

/** Tên gói của thông báo `PLAN` khi gói đã bị xóa hẳn. */
export const TRASH_DELETED_PLAN_TEXT = 'gói đã xóa';
/**
 * Đối tượng `OWNER` trong thùng rác: phần tử không có người tạo và người xem (ADMIN) thường không
 * phải người tạo, nên không dùng nhãn "Khách của tôi".
 */
export const TRASH_OWNER_TARGET_TEXT = 'Khách của người tạo';

/**
 * Cột Đối tượng của thông báo app trong thùng rác (trang và file): nhãn, kèm tên gói khi `PLAN`
 * (`Theo gói: Gói 1 năm`).
 */
export function trashAnnouncementTargetText(
  item: Pick<TrashAnnouncementItem, 'target' | 'planName'>,
): string {
  if (item.target === AnnouncementTarget.PLAN) {
    return `${ANNOUNCEMENT_TARGET_LABELS.PLAN}: ${item.planName ?? TRASH_DELETED_PLAN_TEXT}`;
  }
  if (item.target === AnnouncementTarget.OWNER) {
    return TRASH_OWNER_TARGET_TEXT;
  }
  return ANNOUNCEMENT_TARGET_LABELS[item.target];
}

/** Phần tử của `GET /trash?type=<loại>` theo loại. */
export interface TrashItemMap {
  customer: TrashCustomerItem;
  staff: TrashStaffItem;
  plan: TrashPlanItem;
  discount: TrashDiscountItem;
  announcement: TrashAnnouncementItem;
}
export type TrashItem = TrashItemMap[TrashType];

/** Trang của `GET /trash?type=<loại>`: xóa sau đứng trước (`deletedAt`, rồi `id` giảm dần). */
export type TrashList<T extends TrashType = TrashType> = Paginated<TrashItemMap[T]>;

/** Loại bản ghi còn trỏ tới nhân viên, chặn xóa vĩnh viễn (`STAFF_IN_USE`). */
export const StaffReference = {
  CUSTOMER: 'CUSTOMER',
  ORDER: 'ORDER',
  ANNOUNCEMENT: 'ANNOUNCEMENT',
} as const;
export type StaffReference = (typeof StaffReference)[keyof typeof StaffReference];

/** `details` của lỗi `STAFF_IN_USE`: các loại bản ghi còn trỏ tới nhân viên, theo thứ tự trên. */
export interface StaffInUseDetails {
  references: StaffReference[];
}
