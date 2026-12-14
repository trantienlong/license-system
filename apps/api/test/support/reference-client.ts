import {
  LicenseClient,
  type LicenseEnvelope,
  type LicenseState,
  MemoryStore,
  type Timers,
} from '../../../../client-sdk/reference-ts/src/index.ts';
import { DEFAULT_APP_VERSION, nextClientIp } from './client-sessions';
import type { FakeClock } from './fake-clock';

/**
 * Hẹn giờ từ mức này trở lên (heartbeat 300 s, thử lại offline 60 s) được giữ lại để test bắn bằng
 * tay; hẹn ngắn hơn (thời gian chờ 15 s của mỗi request) chạy bằng `setTimeout` thật.
 */
const MANUAL_TIMER_MIN_MS = 60_000;

/** Một request mà client đã gửi: đường dẫn, mã HTTP và body JSON (`undefined` khi rỗng). */
export interface RecordedCall {
  path: string;
  status: number;
  body: unknown;
}

export interface CreateReferenceClientOptions {
  /** Gốc HTTP của app đang `listen`, ví dụ `http://127.0.0.1:54321`. */
  origin: string;
  /** Đồng hồ của server: `now` và `monotonicNow` của client cùng đọc nó. */
  clock: FakeClock;
  /** Khóa công khai nhúng trong app: `{ k1: '<base64 32 byte>' }`. */
  publicKeys: Readonly<Record<string, string>>;
}

export interface ReferenceClient {
  client: LicenseClient;
  store: MemoryStore;
  /** Mọi request đã gửi, theo thứ tự. */
  calls: RecordedCall[];
  /** Mọi trạng thái `onStateChange` đã phát, theo thứ tự. */
  states: LicenseState[];
  /** Số hẹn giờ dài (heartbeat, thử lại) đang chờ. */
  pendingHeartbeats(): number;
  /**
   * Bắn hẹn giờ dài đầu tiên: tua đồng hồ tới `at` (mặc định thêm đúng thời gian hẹn), chạy
   * callback, rồi trả trạng thái mà lượt đó phát ra.
   */
  fireHeartbeat(options?: { at?: Date }): Promise<LicenseState>;
  /** Envelope của phản hồi có envelope gần nhất (login, check, heartbeat). */
  lastEnvelope(): LicenseEnvelope;
}

interface PendingTimer {
  callback: () => void;
  ms: number;
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

function isEnvelopeBody(body: unknown): body is { envelope: LicenseEnvelope } {
  return typeof body === 'object' && body !== null && 'envelope' in body;
}

/**
 * Client tham chiếu của Story 4.1 (`client-sdk/reference-ts`) như một lần chạy của phần mềm: store
 * trong bộ nhớ, ID máy cố định, `fetch` thật (thêm `X-Forwarded-For` vì app đặt `trust proxy` 1, và
 * ghi lại từng phản hồi), đồng hồ đọc `FakeClock` của server, hẹn giờ dài bắn bằng tay.
 */
export function createReferenceClient({
  origin,
  clock,
  publicKeys,
}: CreateReferenceClientOptions): ReferenceClient {
  const calls: RecordedCall[] = [];
  const states: LicenseState[] = [];
  const pending: PendingTimer[] = [];
  const ip = nextClientIp();

  const timers: Timers = {
    setTimeout(callback, ms) {
      if (ms < MANUAL_TIMER_MIN_MS) {
        return setTimeout(callback, ms);
      }
      const timer: PendingTimer = { callback, ms };
      pending.push(timer);
      return timer;
    },
    clearTimeout(handle) {
      const index = pending.indexOf(handle as PendingTimer);
      if (index >= 0) {
        pending.splice(index, 1);
      } else {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      }
    },
  };

  const recordingFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('X-Forwarded-For', ip);
    const response = await fetch(input, { ...init, headers });
    const text = await response.clone().text();
    calls.push({
      path: new URL(urlOf(input)).pathname,
      status: response.status,
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
    });
    return response;
  };

  const store = new MemoryStore();
  const client = new LicenseClient({
    apiUrl: `${origin}/api/client`,
    publicKeys,
    store,
    machineId: () => 'acceptance-machine-0001',
    appSalt: 'acceptance-journey-salt',
    appVersion: DEFAULT_APP_VERSION,
    deviceName: 'Máy nghiệm thu',
    os: 'macOS 15.1',
    fetch: recordingFetch,
    now: () => clock.now().getTime(),
    monotonicNow: () => clock.now().getTime(),
    timers,
  });
  client.onStateChange((state) => {
    states.push(state);
  });

  return {
    client,
    store,
    calls,
    states,
    pendingHeartbeats: () => pending.length,
    fireHeartbeat({ at } = {}) {
      const timer = pending[0];
      if (timer === undefined) {
        throw new Error('Không có heartbeat nào đang chờ.');
      }
      const advanceMs = at === undefined ? timer.ms : at.getTime() - clock.now().getTime();
      if (advanceMs < timer.ms) {
        throw new Error(`Đồng hồ phải tiến ít nhất ${timer.ms} ms, nhận ${advanceMs} ms.`);
      }
      pending.shift();
      const next = new Promise<LicenseState>((resolve) => {
        const off = client.onStateChange((state) => {
          off();
          resolve(state);
        });
      });
      clock.advance(advanceMs);
      timer.callback();
      return next;
    },
    lastEnvelope() {
      const call = calls.findLast((item) => item.status === 200 && isEnvelopeBody(item.body));
      if (call === undefined || !isEnvelopeBody(call.body)) {
        throw new Error('Chưa có phản hồi nào kèm envelope.');
      }
      return call.body.envelope;
    },
  };
}
