import { z } from 'zod';
import { NotificationType } from '../enums';
import { PAGING_FIELDS, checkJsonPageSize } from './paging';

/**
 * Thông báo web admin (Story 5.2, FR-92; architecture 7.1). Dùng chung cho API
 * `/api/admin/notifications*`, gateway Socket.IO, chuông và trang Tất cả thông báo (Story 5.3).
 */

/** `path` của Socket.IO ở cả gateway và `socket.io-client` (namespace mặc định `/`). */
export const WS_PATH = '/ws';

/** Sự kiện server phát vào phòng `user:{id}` của người nhận. */
export const NotificationEvent = {
  /** Một thông báo mới, payload `NotificationNewPayload`. */
  NEW: 'notification:new',
  /** Số chưa đọc mới, payload `NotificationUnreadCount`. */
  COUNT: 'notification:count',
} as const;
export type NotificationEvent = (typeof NotificationEvent)[keyof typeof NotificationEvent];

/**
 * Query của `GET /notifications`. Số trang nhận chuỗi (query string) rồi đổi sang số; `format=xlsx`
 * tải file Excel (Story 6.1, `paging.ts`) theo cùng bộ lọc. Lọc tùy chọn (Story 5.3, FR-95): `type`
 * là một `NotificationType`, `read` là `true` (đã đọc) / `false` (chưa đọc), đổi sang boolean. Vắng
 * thì không lọc (không có khóa trong kết quả).
 */
export const notificationListQuerySchema = z
  .object({
    ...PAGING_FIELDS,
    type: z.enum(NotificationType).optional(),
    read: z
      .enum(['true', 'false'], { error: 'read chỉ nhận true hoặc false.' })
      .transform((value) => value === 'true')
      .optional(),
  })
  .superRefine(checkJsonPageSize);
export type NotificationListQueryInput = z.input<typeof notificationListQuerySchema>;
export type NotificationListQuery = z.output<typeof notificationListQuerySchema>;

/** Khách của thông báo (chỉ khi khách còn trong phạm vi của người nhận). */
export interface NotificationCustomer {
  id: string;
  code: string;
  fullName: string;
}

/** Một thông báo của `GET /notifications` (mới nhất trước) và của sự kiện `notification:new`. */
export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  customerId: string | null;
  orderId: string | null;
  /** null khi thông báo không gắn khách. */
  customer: NotificationCustomer | null;
  /** ISO 8601 (UTC); null khi chưa đọc. */
  readAt: string | null;
  /** ISO 8601 (UTC). */
  createdAt: string;
}

/**
 * Số thông báo chưa đọc: phản hồi của `GET /notifications/unread-count`,
 * `POST /notifications/:id/read`, `POST /notifications/read-all` và payload của `notification:count`.
 */
export interface NotificationUnreadCount {
  unread: number;
}

/**
 * Phản hồi của `GET /notifications/login-summary` (Story 5.3, FR-93): số khách trong phạm vi của
 * người gọi sắp hết hạn (cùng điều kiện với thẻ "Sắp hết hạn" của danh sách khách) và vừa hết hạn
 * (cùng điều kiện với thông báo `EXPIRED` của cron: chưa khóa, hết hạn trong 7 ngày qua).
 */
export interface NotificationLoginSummary {
  expiringSoon: number;
  expired: number;
}

/** Payload của sự kiện `notification:new`. */
export interface NotificationNewPayload {
  notification: NotificationItem;
}
