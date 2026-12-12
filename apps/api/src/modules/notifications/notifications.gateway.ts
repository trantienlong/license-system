import { Logger } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  ERROR_MESSAGES,
  ErrorCode,
  type NotificationEvent,
  type NotificationNewPayload,
  type NotificationUnreadCount,
  WS_PATH,
} from '@license-system/shared';
import type { DefaultEventsMap, ExtendedError, Server, Socket } from 'socket.io';
import { AccessTokenService } from '../../common/auth/access-token.service';
import { AdminUserCache } from '../../common/auth/admin-user.cache';

/** Dữ liệu gắn vào socket sau khi bắt tay thành công. */
export interface NotificationSocketData {
  userId: string;
}

export type NotificationsServer = Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  NotificationSocketData
>;
export type NotificationsSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  NotificationSocketData
>;

/** Payload của từng sự kiện server phát cho web admin (architecture 7.1). */
export interface NotificationEventPayloads {
  'notification:new': NotificationNewPayload;
  'notification:count': NotificationUnreadCount;
}

/** Mã từ chối khi bắt tay, cùng mã với `JwtAdminGuard`. */
export type HandshakeRejection =
  | typeof ErrorCode.UNAUTHORIZED
  | typeof ErrorCode.ACCOUNT_DISABLED
  | typeof ErrorCode.MUST_CHANGE_PASSWORD;

export type HandshakeResult = { userId: string } | { code: HandshakeRejection };

/** Phòng của một người dùng: mọi socket (mọi tab) của người đó. */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/** Lỗi trả cho client qua `connect_error`: `message` tiếng Việt, `data.code` là mã lỗi. */
function handshakeError(code: HandshakeRejection): ExtendedError {
  return Object.assign(new Error(ERROR_MESSAGES[code]), { data: { code } });
}

/**
 * Gateway Socket.IO của web admin (Story 5.2, architecture 7.1): `path: '/ws'`, namespace mặc định.
 * - Bắt tay bằng access token trong `auth.token` (không nhận query string), theo đúng thứ tự của
 *   `JwtAdminGuard`. Từ chối trong middleware nên client nhận `connect_error` có `data.code`
 *   (`UNAUTHORIZED`, `ACCOUNT_DISABLED`, `MUST_CHANGE_PASSWORD`) và không vào phòng nào.
 * - Qua thì socket vào phòng `user:{id}`. Sự kiện chỉ phát vào phòng của người nhận, không broadcast.
 * - Chỉ kiểm tra token lúc bắt tay: socket không bị ngắt khi access token hết hạn. Tắt hoặc xóa nhân
 *   viên thì `StaffService` gọi `disconnectUser`.
 * Không có handler `@SubscribeMessage` (client không gửi gì), nên guard HTTP toàn cục không chạy ở đây.
 * Không ghi token vào log.
 */
@WebSocketGateway({ path: WS_PATH, serveClient: false })
export class NotificationsGateway
  implements OnGatewayInit<NotificationsServer>, OnGatewayConnection<NotificationsSocket>
{
  @WebSocketServer()
  server!: NotificationsServer;

  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(
    private readonly accessTokens: AccessTokenService,
    private readonly users: AdminUserCache,
  ) {}

  afterInit(server: NotificationsServer): void {
    server.use((socket, next) => {
      void this.authenticate(socket.handshake.auth?.token).then((result) => {
        if ('userId' in result) {
          socket.data.userId = result.userId;
          next();
        } else {
          next(handshakeError(result.code));
        }
      });
    });
  }

  handleConnection(socket: NotificationsSocket): void {
    void socket.join(userRoom(socket.data.userId));
  }

  /**
   * Quy tắc của `JwtAdminGuard` cho bắt tay: thiếu token, token sai hoặc hết hạn, user không tồn tại
   * thì `UNAUTHORIZED`; đã tắt hoặc đã xóa mềm thì `ACCOUNT_DISABLED`; đang bị buộc đổi mật khẩu thì
   * `MUST_CHANGE_PASSWORD`. Lỗi bất ngờ (ví dụ DB) cũng từ chối `UNAUTHORIZED`, không ném ra ngoài.
   */
  async authenticate(token: unknown): Promise<HandshakeResult> {
    const payload =
      typeof token === 'string' && token !== '' ? this.accessTokens.verify(token) : null;
    if (!payload) {
      return { code: ErrorCode.UNAUTHORIZED };
    }

    let user: Awaited<ReturnType<AdminUserCache['get']>>;
    try {
      user = await this.users.get(payload.sub);
    } catch (err) {
      this.logger.error(
        `Không đọc được người dùng khi bắt tay WebSocket: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { code: ErrorCode.UNAUTHORIZED };
    }
    if (!user) {
      return { code: ErrorCode.UNAUTHORIZED };
    }
    if (!user.isActive || user.deletedAt !== null) {
      return { code: ErrorCode.ACCOUNT_DISABLED };
    }
    if (user.mustChangePassword) {
      return { code: ErrorCode.MUST_CHANGE_PASSWORD };
    }
    return { userId: user.id };
  }

  /** Phát `event` cho mọi socket của `userId` (phòng `user:{id}`), không ai khác nhận. */
  emitToUser<E extends NotificationEvent>(
    userId: string,
    event: E,
    payload: NotificationEventPayloads[E],
  ): void {
    this.server.to(userRoom(userId)).emit(event, payload);
  }

  /**
   * Ngắt ngay mọi socket của `userId` (đóng cả kết nối bên dưới). Client nhận `disconnect` với lý do
   * `io server disconnect` và không tự kết nối lại. Gọi sau khi đã xóa cache của `JwtAdminGuard`, để
   * lần bắt tay lại đọc trạng thái mới.
   */
  disconnectUser(userId: string): void {
    this.server.in(userRoom(userId)).disconnectSockets(true);
  }
}
