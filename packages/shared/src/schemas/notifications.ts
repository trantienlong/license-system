import { z } from 'zod';
import type { NotificationType } from '../enums';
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
 * tải file Excel (Story 6.1, `paging.ts`).
 */
export const notificationListQuerySchema = z.object(PAGING_FIELDS).superRefine(checkJsonPageSize);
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

/** Payload của sự kiện `notification:new`. */
export interface NotificationNewPayload {
  notification: NotificationItem;
}
