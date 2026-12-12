import {
  ErrorCode,
  NotificationEvent,
  WS_PATH,
  type NotificationItem,
  type NotificationNewPayload,
  type NotificationUnreadCount,
} from '@license-system/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  endSession,
  markMustChangePassword,
  refreshAccessToken,
  rejectsSession,
  sessionEndReason,
} from '../api/http';
import { NOTIFICATIONS_KEY, UNREAD_COUNT_KEY } from '../api/notifications';
import { useAuthStore } from '../auth/auth-store';

/** Chờ trước khi thử kết nối lại sau lỗi tạm (làm mới token lỗi mạng / 5xx, mã lạ). */
export const SOCKET_RETRY_DELAY_MS = 5_000;

/** Server chủ động ngắt (tắt / xóa nhân viên): Socket.IO không tự kết nối lại. */
const SERVER_DISCONNECT = 'io server disconnect';

export interface UseSocketOptions {
  /** Gọi khi có thông báo mới (`notification:new`), ví dụ để hiện toast. */
  onNew?: (notification: NotificationItem) => void;
}

/** Mã lỗi trong `err.data.code` của `connect_error` (middleware bắt tay của server). */
function handshakeCode(err: unknown): unknown {
  if (typeof err !== 'object' || err === null || !('data' in err)) {
    return undefined;
  }
  const { data } = err as { data?: unknown };
  return typeof data === 'object' && data !== null && 'code' in data
    ? (data as { code?: unknown }).code
    : undefined;
}

/**
 * Socket.IO thông báo của web admin (Story 5.2, architecture 7.1). Kết nối khi component mount
 * (chuông trong `AdminLayout`: phiên đã đăng nhập, không bị buộc đổi mật khẩu), ngắt khi unmount
 * (đăng xuất, phiên kết thúc). Mỗi lần kết nối gửi access token hiện tại trong `auth.token`.
 * - `notification:count`: đặt số chưa đọc của badge. `notification:new`: tải lại danh sách rồi gọi
 *   `onNew`. Không tự cộng badge: số luôn lấy từ `notification:count` hoặc API.
 * - Bắt tay bị từ chối `UNAUTHORIZED` (token hết hạn) hoặc server ngắt (`io server disconnect`):
 *   làm mới token một lần rồi kết nối lại; làm mới bị từ chối thì kết thúc phiên như Story 1.5.
 *   `ACCOUNT_DISABLED` kết thúc phiên kèm lý do; `MUST_CHANGE_PASSWORD` chuyển sang đổi mật khẩu.
 *   Lỗi mạng thì Socket.IO tự thử lại; lỗi tạm khác thử lại sau 5 giây.
 * - Mỗi lần kết nối thành công (kể cả lần đầu) thì tải lại số chưa đọc và danh sách: lần tải lúc
 *   mount có thể đã lỗi, hoặc có thông báo được đẩy trước khi socket vào phòng.
 */
export function useSocket({ onNew }: UseSocketOptions = {}): void {
  const queryClient = useQueryClient();
  const onNewRef = useRef(onNew);
  useEffect(() => {
    onNewRef.current = onNew;
  });

  useEffect(() => {
    let refreshTried = false;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const socket = io({
      path: WS_PATH,
      // Hàm, không phải object: mỗi lần (kết nối lại) đọc access token mới nhất trong bộ nhớ.
      auth: (cb) => cb({ token: useAuthStore.getState().accessToken ?? '' }),
    });

    const retryLater = () => {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (!disposed) {
          socket.connect();
        }
      }, SOCKET_RETRY_DELAY_MS);
    };

    const refreshAndReconnect = () => {
      refreshTried = true;
      refreshAccessToken().then(
        () => {
          if (!disposed) {
            socket.connect();
          }
        },
        (err: unknown) => {
          if (disposed) {
            return;
          }
          if (rejectsSession(err)) {
            endSession(sessionEndReason(err));
          } else {
            // Chưa có token mới: lần bắt tay sau bị UNAUTHORIZED thì làm mới lại, không kết thúc phiên.
            refreshTried = false;
            retryLater();
          }
        },
      );
    };

    socket.on('connect', () => {
      refreshTried = false;
      void queryClient.invalidateQueries({ queryKey: UNREAD_COUNT_KEY });
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    });

    socket.on('connect_error', (err) => {
      // Lỗi mạng / server chưa lên: Socket.IO đang tự thử lại. Token mới chưa bị server từ chối, nên
      // UNAUTHORIZED sau đó (ví dụ mất mạng lâu hơn hạn token) được làm mới lại.
      if (socket.active) {
        refreshTried = false;
        return;
      }
      switch (handshakeCode(err)) {
        case ErrorCode.UNAUTHORIZED:
          if (refreshTried) {
            // Token vừa làm mới vẫn bị từ chối: không lặp vô hạn.
            endSession();
          } else {
            refreshAndReconnect();
          }
          break;
        case ErrorCode.ACCOUNT_DISABLED:
          endSession(ErrorCode.ACCOUNT_DISABLED);
          break;
        case ErrorCode.MUST_CHANGE_PASSWORD:
          markMustChangePassword();
          break;
        default:
          retryLater();
      }
    });

    socket.on('disconnect', (reason) => {
      if (reason === SERVER_DISCONNECT) {
        refreshAndReconnect();
      }
    });

    socket.on(NotificationEvent.COUNT, (payload: NotificationUnreadCount) => {
      queryClient.setQueryData(UNREAD_COUNT_KEY, payload);
    });

    socket.on(NotificationEvent.NEW, (payload: NotificationNewPayload) => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      onNewRef.current?.(payload.notification);
    });

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      socket.off();
      socket.disconnect();
    };
  }, [queryClient]);
}
