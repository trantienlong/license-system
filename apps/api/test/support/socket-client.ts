import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WS_PATH } from '@license-system/shared';
import { type Socket, io } from 'socket.io-client';

/** Một sự kiện server phát, theo thứ tự nhận. */
export interface ReceivedEvent {
  event: string;
  payload: unknown;
}

/** Socket Socket.IO đã kết nối, kèm sự kiện đã nhận và lý do bị ngắt (nếu có). */
export interface TestSocket {
  socket: Socket;
  events: ReceivedEvent[];
  /** Lý do `disconnect` lần đầu (ví dụ `io server disconnect`); undefined khi còn kết nối. */
  disconnectReason: string | undefined;
  /** Resolve với lý do khi socket bị ngắt. */
  disconnected: Promise<string>;
}

/** Bắt tay bị từ chối: `code` lấy từ `err.data.code` của `connect_error`. */
export class HandshakeRejected extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
  ) {
    super(message);
    this.name = 'HandshakeRejected';
  }
}

/** URL gốc của app đã `listen(0, '127.0.0.1')`. */
export function baseUrlOf(app: NestExpressApplication): string {
  const address = (
    app.getHttpServer() as { address(): AddressInfo | string | null }
  ).address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

/**
 * Kết nối Socket.IO tới `path: '/ws'` (namespace mặc định) như web admin, token trong `auth.token`.
 * Chỉ websocket, không tự kết nối lại, mỗi lần một kết nối riêng. Resolve khi `connect`; reject
 * `HandshakeRejected` khi `connect_error`.
 */
export function connectSocket(baseUrl: string, token?: string): Promise<TestSocket> {
  const socket = io(baseUrl, {
    path: WS_PATH,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    auth: token === undefined ? {} : { token },
  });
  const events: ReceivedEvent[] = [];
  socket.onAny((event: string, payload: unknown) => {
    events.push({ event, payload });
  });
  let markDisconnected: (reason: string) => void = () => undefined;
  const result: TestSocket = {
    socket,
    events,
    disconnectReason: undefined,
    disconnected: new Promise<string>((resolve) => {
      markDisconnected = resolve;
    }),
  };
  socket.on('disconnect', (reason) => {
    result.disconnectReason ??= reason;
    markDisconnected(reason);
  });

  return new Promise<TestSocket>((resolve, reject) => {
    socket.once('connect', () => resolve(result));
    socket.once('connect_error', (err: Error & { data?: { code?: string } }) => {
      socket.close();
      reject(new HandshakeRejected(err.message, err.data?.code));
    });
  });
}

/** Mã từ chối của một lần bắt tay phải bị từ chối (ném nếu kết nối được). */
export async function rejectionCode(baseUrl: string, token?: string): Promise<string | undefined> {
  try {
    const connected = await connectSocket(baseUrl, token);
    connected.socket.close();
  } catch (err) {
    if (err instanceof HandshakeRejected) {
      return err.code;
    }
    throw err;
  }
  throw new Error('Bắt tay lẽ ra phải bị từ chối nhưng đã kết nối được');
}

/** Chờ tới khi `socket` nhận ít nhất `count` sự kiện (tối đa `timeoutMs`). */
export async function waitForEvents(
  socket: TestSocket,
  count: number,
  timeoutMs = 3_000,
): Promise<ReceivedEvent[]> {
  const deadline = Date.now() + timeoutMs;
  while (socket.events.length < count) {
    if (Date.now() > deadline) {
      throw new Error(
        `Chờ ${count} sự kiện nhưng chỉ nhận ${socket.events.length}: ${JSON.stringify(socket.events)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return socket.events;
}

/** Chờ một khoảng ngắn để sự kiện (nếu có) kịp tới, dùng trước khi khẳng định "không nhận gì". */
export function settle(ms = 150): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Đóng mọi socket còn mở. */
export function closeAll(sockets: readonly TestSocket[]): void {
  for (const { socket } of sockets) {
    socket.close();
  }
}
