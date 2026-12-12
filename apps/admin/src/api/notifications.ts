import {
  notificationListQuerySchema,
  type NotificationItem,
  type NotificationListQueryInput,
  type NotificationUnreadCount,
  type Paginated,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { http } from './http';

/**
 * Khóa gốc của danh sách thông báo (chuông, trang Tất cả thông báo của Story 5.3). Tách khỏi số chưa
 * đọc: làm mới danh sách không gọi lại `unread-count` (số đó theo sự kiện `notification:count`).
 */
export const NOTIFICATIONS_KEY = ['notifications'] as const;
/** Khóa của số chưa đọc (badge của chuông). */
export const UNREAD_COUNT_KEY = ['notifications-unread-count'] as const;

/** Trang 10 thông báo mới nhất của dropdown chuông (UX 3.11). */
export const LATEST_NOTIFICATIONS_QUERY = { page: 1, pageSize: 10 } as const;

/** `GET /notifications`: thông báo của chính mình, mới nhất trước. */
export async function fetchNotifications(
  query: NotificationListQueryInput,
): Promise<Paginated<NotificationItem>> {
  const { data } = await http.get<Paginated<NotificationItem>>('/notifications', {
    params: notificationListQuerySchema.parse(query),
  });
  return data;
}

/** `GET /notifications/unread-count`. */
export async function fetchUnreadCount(): Promise<NotificationUnreadCount> {
  const { data } = await http.get<NotificationUnreadCount>('/notifications/unread-count');
  return data;
}

/** `POST /notifications/:id/read`: trả số chưa đọc mới. */
export async function markNotificationRead(id: string): Promise<NotificationUnreadCount> {
  const { data } = await http.post<NotificationUnreadCount>(`/notifications/${id}/read`);
  return data;
}

/** `POST /notifications/read-all`: trả số chưa đọc mới. */
export async function markAllNotificationsRead(): Promise<NotificationUnreadCount> {
  const { data } = await http.post<NotificationUnreadCount>('/notifications/read-all');
  return data;
}

/** Số chưa đọc của badge. Socket cập nhật số này bằng `setQueryData` khi nhận `notification:count`. */
export function useUnreadCount() {
  return useQuery({ queryKey: UNREAD_COUNT_KEY, queryFn: fetchUnreadCount });
}

/** 10 thông báo mới nhất, chỉ tải khi `enabled` (dropdown chuông đang mở). */
export function useLatestNotifications(enabled: boolean) {
  return useQuery({
    queryKey: [...NOTIFICATIONS_KEY, 'list', LATEST_NOTIFICATIONS_QUERY],
    queryFn: () => fetchNotifications(LATEST_NOTIFICATIONS_QUERY),
    enabled,
  });
}

/** Sau khi đánh dấu: đặt badge bằng số server trả, tải lại danh sách. */
function applyUnreadCount(queryClient: QueryClient, data: NotificationUnreadCount): void {
  queryClient.setQueryData(UNREAD_COUNT_KEY, data);
  void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markNotificationRead,
    onSuccess: (data) => applyUnreadCount(queryClient, data),
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: (data) => applyUnreadCount(queryClient, data),
  });
}
