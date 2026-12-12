import { z } from 'zod';
import { AnnouncementLevel, AnnouncementTarget } from '../enums';

/**
 * Thông báo app (Story 3.5, FR-110, FR-111). Schema body của `/api/admin/announcements`, dùng chung
 * cho Drawer tạo / sửa của trang Thông báo app. `z.object` thường để form lấy `.shape`; điều kiện
 * giữa các trường là refine ở cấp object, issue gắn `path` của trường. Khóa lạ bị bỏ (kể cả
 * `createdById`: người tạo luôn là người gọi, không bao giờ đổi).
 *
 * Mốc thời gian là ISO 8601 có múi giờ (form chọn theo giờ VN rồi gửi ISO UTC). `startsAt` vắng khi
 * tạo là lúc tạo (server dùng `CLOCK`); `endsAt` null là không hết hạn.
 */

export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 200;
export const ANNOUNCEMENT_CONTENT_MAX_LENGTH = 5000;

export const ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE = 'Nhập tiêu đề.';
export const ANNOUNCEMENT_TITLE_MAX_MESSAGE = `Tiêu đề tối đa ${ANNOUNCEMENT_TITLE_MAX_LENGTH} ký tự.`;
export const ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE = 'Nhập nội dung.';
export const ANNOUNCEMENT_CONTENT_MAX_MESSAGE = 'Nội dung tối đa 5.000 ký tự.';
export const ANNOUNCEMENT_LEVEL_MESSAGE = 'Chọn mức độ: thông tin hoặc cảnh báo.';
export const ANNOUNCEMENT_TARGET_MESSAGE =
  'Chọn đối tượng: tất cả khách, theo gói hoặc khách của tôi.';
export const ANNOUNCEMENT_PLAN_INVALID_MESSAGE = 'Mã gói không hợp lệ.';
export const ANNOUNCEMENT_STARTS_AT_MESSAGE = 'Thời điểm bắt đầu không hợp lệ.';
export const ANNOUNCEMENT_ENDS_AT_MESSAGE = 'Thời điểm kết thúc không hợp lệ.';
export const ANNOUNCEMENT_IS_ACTIVE_MESSAGE = 'Chọn bật hoặc tắt thông báo.';
/** Đối tượng "Theo gói" mà không chọn gói (schema và server, trường `planId`). */
export const ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE = 'Chọn gói cho thông báo theo gói.';
/** Server báo ở trường `planId` khi gói không tồn tại hoặc đã xóa mềm. */
export const ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE = 'Gói không tồn tại hoặc đã bị xóa.';
/** `endsAt <= startsAt` (schema khi có cả hai, server trên giá trị đã gộp; trường `endsAt`). */
export const ANNOUNCEMENT_TIME_ORDER_MESSAGE = 'Thời điểm kết thúc phải sau thời điểm bắt đầu.';

/** Nhãn tiếng Việt của mức độ (bảng, form, xem trước). */
export const ANNOUNCEMENT_LEVEL_LABELS: Readonly<Record<AnnouncementLevel, string>> = Object.freeze(
  {
    INFO: 'Thông tin',
    WARNING: 'Cảnh báo',
  },
);

/** Nhãn tiếng Việt của đối tượng (form). Bảng hiện `OWNER` theo người tạo. */
export const ANNOUNCEMENT_TARGET_LABELS: Readonly<Record<AnnouncementTarget, string>> =
  Object.freeze({
    ALL: 'Tất cả khách',
    PLAN: 'Theo gói',
    OWNER: 'Khách của tôi',
  });

/** Tiêu đề: trim, 1–200 ký tự. */
const title = z
  .string({ error: ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE })
  .trim()
  .min(1, { error: ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE })
  .max(ANNOUNCEMENT_TITLE_MAX_LENGTH, { error: ANNOUNCEMENT_TITLE_MAX_MESSAGE });

/** Nội dung: chỉ trim hai đầu (xuống dòng ở giữa giữ nguyên), 1–5.000 ký tự. */
const content = z
  .string({ error: ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE })
  .trim()
  .min(1, { error: ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE })
  .max(ANNOUNCEMENT_CONTENT_MAX_LENGTH, { error: ANNOUNCEMENT_CONTENT_MAX_MESSAGE });

const level = z.enum(AnnouncementLevel, { error: ANNOUNCEMENT_LEVEL_MESSAGE });

const target = z.enum(AnnouncementTarget, { error: ANNOUNCEMENT_TARGET_MESSAGE });

/** id gói chữ thường như trong DB. */
const planId = z.uuid({ error: ANNOUNCEMENT_PLAN_INVALID_MESSAGE }).toLowerCase();

/** Mốc ISO 8601 có múi giờ (`Z` hoặc `+07:00`); thiếu múi giờ thì sai. */
function instant(message: string) {
  return z.iso.datetime({ offset: true, error: message });
}

const startsAt = instant(ANNOUNCEMENT_STARTS_AT_MESSAGE);
const endsAt = instant(ANNOUNCEMENT_ENDS_AT_MESSAGE);

const isActive = z.boolean({ error: ANNOUNCEMENT_IS_ACTIVE_MESSAGE });

interface CrossFields {
  target?: AnnouncementTarget;
  planId?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
}

/** Thứ tự hai mốc, chỉ khi cả hai có mặt (path `endsAt`). Không chạy khi một mốc đã sai dạng. */
function checkTimeOrder(data: CrossFields, ctx: z.RefinementCtx<CrossFields>): void {
  const { startsAt: start, endsAt: end } = data;
  if (typeof start === 'string' && typeof end === 'string') {
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: ANNOUNCEMENT_TIME_ORDER_MESSAGE });
    }
  }
}

/**
 * Body của `POST /announcements`. `PLAN` phải có `planId` (path `planId`); `planId` của đối tượng
 * khác bị bỏ (server lưu null). `startsAt` vắng / null là lúc tạo; `endsAt` vắng / null là không
 * hết hạn; mặc định bật.
 */
export const announcementCreateSchema = z
  .object({
    title,
    content,
    level,
    target,
    planId: planId.nullish(),
    startsAt: startsAt.nullish(),
    endsAt: endsAt.nullish(),
    isActive: isActive.default(true),
  })
  .superRefine((data, ctx) => {
    if (data.target === AnnouncementTarget.PLAN && !data.planId) {
      ctx.addIssue({
        code: 'custom',
        path: ['planId'],
        message: ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
      });
    }
    checkTimeOrder(data, ctx);
  });
export type AnnouncementCreateInput = z.input<typeof announcementCreateSchema>;
export type AnnouncementCreate = z.output<typeof announcementCreateSchema>;

/**
 * Body của `PATCH /announcements/:id`: chỉ các trường gửi lên mới đổi (`PATCH {}` không đổi gì).
 * `startsAt` không nhận null (thông báo luôn có mốc bắt đầu); `endsAt: null` bỏ mốc kết thúc. Thứ tự
 * hai mốc kiểm khi cả hai có mặt; server kiểm lại `planId`, thứ tự mốc và quyền STAFF trên giá trị
 * đã gộp với thông báo đang lưu.
 */
export const announcementUpdateSchema = z
  .object({
    title: title.optional(),
    content: content.optional(),
    level: level.optional(),
    target: target.optional(),
    planId: planId.nullable().optional(),
    startsAt: startsAt.optional(),
    endsAt: endsAt.nullable().optional(),
    isActive: isActive.optional(),
  })
  .superRefine(checkTimeOrder);
export type AnnouncementUpdateInput = z.input<typeof announcementUpdateSchema>;
export type AnnouncementUpdate = z.output<typeof announcementUpdateSchema>;

/** Một thông báo của `GET /announcements` (chưa xóa, trong phạm vi người gọi, mới tạo trước). */
export interface AnnouncementItem {
  id: string;
  title: string;
  /** Giữ nguyên xuống dòng. */
  content: string;
  level: AnnouncementLevel;
  target: AnnouncementTarget;
  /** Chỉ khi `target` là `PLAN`; còn lại null. */
  planId: string | null;
  /** Tên gói (kể cả gói đã xóa mềm); null khi không có gói. */
  planName: string | null;
  /** Người tạo; với `OWNER` là người phụ trách các khách nhận thông báo. */
  createdById: string;
  createdByName: string;
  /** ISO 8601 (UTC). */
  startsAt: string;
  /** ISO 8601 (UTC); null là không hết hạn. */
  endsAt: string | null;
  isActive: boolean;
  /** ISO 8601 (UTC). */
  createdAt: string;
  /** ISO 8601 (UTC). */
  updatedAt: string;
}
