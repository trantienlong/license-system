/**
 * `socket.io-client` giả cho test (Vitest), thay module thật trong `setup-tests.ts`: không mở kết nối
 * nào. Test điều khiển phía server bằng `serverConnect`, `serverConnectError`, `serverDisconnect`,
 * `serverEmit` (bọc trong `act` khi component đang render). Không import gì của app, để mock nạp
 * được trước mọi module khác.
 */

type Listener = (...args: unknown[]) => void;
type AuthCallback = (data: object) => void;

export interface FakeSocketOptions {
  path?: string;
  auth?: object | ((cb: AuthCallback) => void);
  [key: string]: unknown;
}

export class FakeSocket {
  readonly options: FakeSocketOptions;
  /** Như socket thật: `io()` tự kết nối, nên ban đầu là đang hoạt động (đang thử kết nối). */
  active = true;
  connected = false;
  connectCalls = 0;
  disconnectCalls = 0;
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(options: FakeSocketOptions = {}) {
    this.options = options;
  }

  on(event: string, listener: Listener): this {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return this;
  }

  /** Không đối số: bỏ mọi listener (như socket thật). */
  off(event?: string, listener?: Listener): this {
    if (event === undefined) {
      this.listeners.clear();
    } else if (listener === undefined) {
      this.listeners.delete(event);
    } else {
      this.listeners.get(event)?.delete(listener);
    }
    return this;
  }

  connect(): this {
    this.connectCalls += 1;
    this.active = true;
    return this;
  }

  disconnect(): this {
    this.disconnectCalls += 1;
    this.active = false;
    this.connected = false;
    return this;
  }

  /** Số listener của `event` (không đối số: tổng mọi sự kiện). */
  listenerCount(event?: string): number {
    if (event !== undefined) {
      return this.listeners.get(event)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }

  /** `auth` mà client sẽ gửi ở lần bắt tay này (gọi hàm `auth` như socket thật). */
  resolveAuth(): Promise<object> {
    const { auth } = this.options;
    if (typeof auth === 'function') {
      return new Promise((resolve) => auth(resolve));
    }
    return Promise.resolve(auth ?? {});
  }

  /** Bắt tay thành công. */
  serverConnect(): void {
    this.active = true;
    this.connected = true;
    this.fire('connect');
  }

  /**
   * Bắt tay thất bại. Middleware từ chối (`code` có giá trị) thì socket ngừng hoạt động; lỗi mạng
   * (`code` undefined, mặc định `active` true) thì Socket.IO đang tự thử lại.
   */
  serverConnectError(code?: string, active = code === undefined): void {
    this.active = active;
    this.connected = false;
    const err = Object.assign(new Error(code ?? 'xhr poll error'), code ? { data: { code } } : {});
    this.fire('connect_error', err);
  }

  /** Mất kết nối. `io server disconnect`: server chủ động ngắt, socket không tự kết nối lại. */
  serverDisconnect(reason: string): void {
    this.connected = false;
    this.active = reason !== 'io server disconnect' && reason !== 'io client disconnect';
    this.fire('disconnect', reason);
  }

  /** Server phát một sự kiện cho socket này. */
  serverEmit(event: string, payload: unknown): void {
    this.fire(event, payload);
  }

  private fire(event: string, ...args: unknown[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }
}

/** Mọi socket đã tạo từ lần `resetFakeSockets` gần nhất, theo thứ tự. */
export const fakeSockets: FakeSocket[] = [];

/** Thay `io` của `socket.io-client`: `io(options)` hoặc `io(url, options)`. */
export function fakeIo(
  urlOrOptions?: string | FakeSocketOptions,
  options?: FakeSocketOptions,
): FakeSocket {
  const socket = new FakeSocket(typeof urlOrOptions === 'string' ? options : urlOrOptions);
  fakeSockets.push(socket);
  return socket;
}

/** Socket tạo gần nhất (ném lỗi nếu chưa có). */
export function latestSocket(): FakeSocket {
  const socket = fakeSockets.at(-1);
  if (!socket) {
    throw new Error('Chưa có socket nào được tạo');
  }
  return socket;
}

export function resetFakeSockets(): void {
  fakeSockets.length = 0;
}
