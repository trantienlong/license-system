import { defaultRandomBytes, fingerprintOf, randomNonce } from './crypto.ts';
import { CHECK_STATUSES, isEnvelopeShape, isIsoTime, verifyEnvelope } from './envelope.ts';
import { LicenseClientError, clientError } from './errors.ts';
import { STORE_KEY, type SecureStore } from './store.ts';
import type {
  ChangePasswordInput,
  ClientAccount,
  ClientDeviceSummary,
  ClientMeta,
  ClientRenewalInfo,
  LicenseEnvelope,
  LicenseLoginRejectionStatus,
  LicensePayloadV1,
  LicenseState,
  LicenseClientOptions,
  LicenseStatus,
  LoginResult,
  Timers,
} from './types.ts';

/** Thử lại online mỗi 60 giây khi đang mở app offline (architecture 8.3). */
export const OFFLINE_RETRY_MS = 60_000;
/** Dung sai đồng hồ: lệch hơn 5 phút là `CLOCK_TAMPERED` (architecture 8.3, FR-67). */
export const CLOCK_TOLERANCE_MS = 5 * 60_000;
/** Chu kỳ heartbeat khi chưa có envelope để đọc `heartbeatSec`. */
export const DEFAULT_HEARTBEAT_SEC = 300;
/** Thời gian chờ mặc định của mỗi request. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

/** Header phần mềm gửi kèm mọi request (architecture 7.2). */
export const CLIENT_HEADER = {
  APP_VERSION: 'X-App-Version',
  FINGERPRINT: 'X-Device-Fingerprint',
} as const;

const CHECK_PATH = '/license/check';
const HEARTBEAT_PATH = '/license/heartbeat';

const LOGIN_REJECTION_CODES: readonly string[] = [
  'LOCKED',
  'DELETED',
  'DEVICE_LIMIT',
  'TRIAL_USED_ON_DEVICE',
] satisfies readonly LicenseLoginRejectionStatus[];

/** Kết quả một request: không có phản hồi, hoặc mã HTTP kèm body JSON (`undefined` khi rỗng / hỏng). */
type HttpOutcome = { kind: 'network' } | { kind: 'http'; status: number; body: unknown };

interface ApiError {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

/** Mốc đồng hồ đơn điệu của lần nhận `serverTime` gần nhất, chỉ trong bộ nhớ instance. */
interface ClockAnchor {
  serverTimeMs: number;
  mono: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** `{ error: { code, message, details } }` (architecture 7); không đúng dạng thì `null`. */
function apiErrorOf(body: unknown): ApiError | null {
  if (!isRecord(body) || !isRecord(body.error)) {
    return null;
  }
  const { code, message, details } = body.error;
  if (typeof code !== 'string' || code === '') {
    return null;
  }
  return {
    code,
    message: typeof message === 'string' ? message : code,
    details: isRecord(details) ? details : {},
  };
}

function isServerError(status: number): boolean {
  return status >= 500 && status <= 599;
}

/** Lỗi khi không có body lỗi đọc được: 5xx là mất kết nối, còn lại là phản hồi không tin được. */
function unreadableError(status: number): LicenseClientError {
  return clientError(isServerError(status) ? 'NETWORK' : 'INVALID_RESPONSE', status);
}

function apiErrorToClientError(error: ApiError, status: number): LicenseClientError {
  return new LicenseClientError({ ...error, status });
}

function deviceSummaries(value: unknown): ClientDeviceSummary[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter(
      (item): item is ClientDeviceSummary =>
        isRecord(item) && typeof item.name === 'string' && typeof item.lastSeenAt === 'string',
    )
    .map(({ name, lastSeenAt }) => ({ name, lastSeenAt }));
}

/** ISO lớn hơn trong hai mốc; mốc cũ không đọc được thì lấy mốc mới. */
function laterIso(previous: string | null, next: string): string {
  return isIsoTime(previous) && Date.parse(previous) > Date.parse(next) ? previous : next;
}

function timeoutError(): DOMException {
  return new DOMException('Hết thời gian chờ máy chủ bản quyền.', 'TimeoutError');
}

const defaultTimers: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
};

/**
 * Client tham chiếu của giao thức license (architecture 8.3). Một instance là "một lần chạy" của
 * app: mốc đồng hồ đơn điệu chỉ giữ trong bộ nhớ instance.
 *
 * Mỗi lần đánh giá còn hiện hành (gate, heartbeat, thử lại, login, logout) phát đúng một trạng
 * thái qua `onStateChange`, kể cả khi trùng trạng thái trước. Lần bị thay thế giữa chừng (một lần
 * đánh giá mới hơn đã bắt đầu, hoặc phiên đã đổi) không ghi store và không phát: `gate()` khi đó
 * trả kết quả của lần mới nhất, hoặc trạng thái đã phát gần nhất. `onStateChange` là nguồn sự thật.
 * Store chỉ giữ ba khóa `STORE_KEY`.
 */
export class LicenseClient {
  readonly #apiUrl: string;
  readonly #publicKeys: Readonly<Record<string, string>>;
  readonly #store: SecureStore;
  readonly #machineId: () => string | Promise<string>;
  readonly #appSalt: string;
  readonly #appVersion: string;
  readonly #deviceName: string;
  readonly #os: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #monotonicNow: () => number;
  readonly #timers: Timers;
  readonly #randomBytes: (length: number) => Uint8Array;
  readonly #requestTimeoutMs: number;

  readonly #listeners = new Set<(state: LicenseState) => void>();
  #current: LicenseState = { type: 'loginRequired', code: null };
  #fingerprintPromise: Promise<string> | null = null;
  #anchor: ClockAnchor | null = null;
  /** Tăng khi phiên cục bộ đổi (xóa dữ liệu, đăng nhập mới): kết quả đang bay của phiên cũ bị bỏ. */
  #generation = 0;
  /** Tăng khi dừng hẹn giờ (`stopHeartbeat`, xóa dữ liệu): đánh giá đang bay không hẹn tiếp. */
  #timerEpoch = 0;
  /** Số thứ tự của lần đánh giá check / heartbeat mới nhất: kết quả của lần cũ hơn bị bỏ. */
  #evaluationSeq = 0;
  /** Lần đánh giá mới nhất: lần cũ hơn bị thay thế trả kết quả của nó. */
  #latest: { seq: number; result: Promise<LicenseState> } | null = null;
  #heartbeatOn = false;
  #timer: { handle: unknown } | null = null;
  #storeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: LicenseClientOptions) {
    this.#apiUrl = options.apiUrl.replace(/\/+$/, '');
    this.#publicKeys = options.publicKeys;
    this.#store = options.store;
    this.#machineId = options.machineId;
    this.#appSalt = options.appSalt;
    this.#appVersion = options.appVersion;
    this.#deviceName = options.deviceName;
    this.#os = options.os;
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#now = options.now ?? (() => Date.now());
    this.#monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.#timers = options.timers ?? defaultTimers;
    this.#randomBytes = options.randomBytes ?? defaultRandomBytes;
    this.#requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  /** Đăng ký nhận trạng thái; trả hàm hủy đăng ký. */
  onStateChange(listener: (state: LicenseState) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * `POST /auth/login` (architecture 7.2, 7.3). Thành công: xác minh envelope (chữ ký, `nonce` vừa
   * gửi, dấu vân tay, `status` của check), lưu token, envelope, `lastServerTime`, đặt mốc đồng hồ,
   * phát `mustChangePassword` nếu cờ bật, không thì trạng thái theo envelope. Thất bại: ném
   * `LicenseClientError`, không ghi gì vào store. Bị thay thế giữa chừng (đăng xuất, đăng nhập
   * khác) thì không lưu, không phát, trả trạng thái đã phát gần nhất.
   */
  async login(username: string, password: string): Promise<LoginResult> {
    const fingerprint = await this.#fingerprint();
    const nonce = randomNonce(this.#randomBytes);
    const outcome = await this.#send('POST', '/auth/login', {
      body: {
        username,
        password,
        fingerprint,
        deviceName: this.#deviceName,
        os: this.#os,
        appVersion: this.#appVersion,
        nonce,
      },
    });
    if (outcome.kind === 'network') {
      throw clientError('NETWORK');
    }
    if (outcome.status !== 200) {
      throw this.#loginError(outcome.status, outcome.body, nonce, fingerprint);
    }

    const { body } = outcome;
    const envelope = isRecord(body) ? body.envelope : undefined;
    const payload = verifyEnvelope(envelope, {
      publicKeys: this.#publicKeys,
      fingerprint,
      expectedNonce: nonce,
      allowedStatuses: CHECK_STATUSES,
    });
    if (
      payload === null ||
      !isEnvelopeShape(envelope) ||
      !isRecord(body) ||
      typeof body.sessionToken !== 'string' ||
      body.sessionToken === '' ||
      typeof body.mustChangePassword !== 'boolean'
    ) {
      throw clientError('INVALID_RESPONSE', outcome.status);
    }

    // Phiên mới: bỏ kết quả đang bay và hẹn giờ của phiên trước.
    this.#resetSession();
    const generation = this.#generation;
    const committed = await this.#commit(
      () => generation === this.#generation,
      envelope,
      payload,
      body.sessionToken,
    );
    if (!committed || generation !== this.#generation) {
      return { state: this.#current, mustChangePassword: false };
    }
    const state = this.#route(payload, false, null);
    const mustChangePassword = body.mustChangePassword;
    this.#emit(mustChangePassword ? { type: 'mustChangePassword' } : state);
    return { state, mustChangePassword };
  }

  /**
   * License gate (architecture 8.3 `licenseGate()`): `POST /license/check`. Hủy hẹn giờ đang chờ
   * trước khi gọi; phát và trả trạng thái. Lỗi store hay nguồn ID máy: phát `noConnection NETWORK`
   * rồi ném lỗi.
   */
  async gate(): Promise<LicenseState> {
    this.#cancelTimer();
    return this.#run(CHECK_PATH);
  }

  /**
   * Bật heartbeat: hẹn `POST /license/heartbeat` sau `heartbeatSec` của envelope đã lưu (mặc định
   * 300 giây), hoặc sau 60 giây khi đang mở app offline.
   */
  async startHeartbeat(): Promise<void> {
    this.#heartbeatOn = true;
    const generation = this.#generation;
    const epoch = this.#timerEpoch;
    const delayMs = await this.#heartbeatDelay();
    if (!this.#heartbeatOn || generation !== this.#generation || epoch !== this.#timerEpoch) {
      return;
    }
    this.#schedule('heartbeat', delayMs);
  }

  /** Tắt heartbeat và hủy mọi hẹn giờ (heartbeat và thử lại offline). */
  stopHeartbeat(): void {
    this.#heartbeatOn = false;
    this.#timerEpoch += 1;
    this.#cancelTimer();
  }

  /** `GET /account` (FR-69). */
  async getAccount(): Promise<ClientAccount> {
    return (await this.#sessionRequest('GET', '/account')) as ClientAccount;
  }

  /** `GET /renewal-info` (FR-70). */
  async getRenewalInfo(): Promise<ClientRenewalInfo> {
    return (await this.#sessionRequest('GET', '/renewal-info')) as ClientRenewalInfo;
  }

  /** `GET /meta` (công khai, không gửi token): liên hệ hỗ trợ, tên công ty, link logo. */
  async getMeta(): Promise<ClientMeta> {
    const outcome = await this.#send('GET', '/meta', {});
    if (outcome.kind === 'network') {
      throw clientError('NETWORK');
    }
    if (outcome.status === 200 && isRecord(outcome.body)) {
      return outcome.body as unknown as ClientMeta;
    }
    throw this.#httpError(outcome.status, outcome.body);
  }

  /**
   * `POST /auth/change-password` (FR-73, UX 4.8). Được gọi cả khi đang bị buộc đổi mật khẩu
   * (`currentPassword` khi đó bị bỏ qua). Lỗi `400` có `details.fields` cho từng trường.
   */
  async changePassword(input: ChangePasswordInput): Promise<void> {
    const body: Record<string, string> = {};
    if (input.currentPassword !== undefined) {
      body.currentPassword = input.currentPassword;
    }
    body.newPassword = input.newPassword;
    await this.#sessionRequest('POST', '/auth/change-password', body);
  }

  /**
   * Đăng xuất (FR-74): xóa token, envelope, `lastServerTime`, phát `loginRequired`, rồi gọi
   * `POST /auth/logout` và bỏ qua mọi lỗi (mất mạng vẫn xóa dữ liệu cục bộ).
   */
  async logout(): Promise<void> {
    const token = await this.#store.get(STORE_KEY.SESSION_TOKEN);
    try {
      await this.#clearLocal();
    } finally {
      // Xóa store lỗi vẫn phát `loginRequired` và báo server, rồi mới ném lỗi xóa.
      this.#emit({ type: 'loginRequired', code: null });
      if (token !== null) {
        // Bỏ qua lỗi: phiên phía server sẽ bị đá ở lần đăng nhập sau hoặc do Admin.
        await this.#send('POST', '/auth/logout', { token }).catch(() => undefined);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Đánh giá check / heartbeat (architecture 8.3)
  // ---------------------------------------------------------------------------------------------

  /**
   * Một lần đánh giá check / heartbeat. Phân loại phản hồi:
   * - fetch ném / hết thời gian chờ / `5xx` / `429` → offline gate;
   * - `401` → xóa dữ liệu cục bộ, `loginRequired` kèm mã lỗi;
   * - `403 MUST_CHANGE_PASSWORD` → `mustChangePassword`, giữ token;
   * - `200` xác minh được → lưu envelope, `lastServerTime = max`, đặt mốc, `route(p)`;
   * - còn lại (200 không xác minh được, `400`, `404`, `3xx`, `403` khác, body hỏng) →
   *   `noConnection INVALID_RESPONSE`, không offline, không ghi store.
   * Kết quả bị bỏ (không ghi store, không phát, không hẹn; trả `null`) khi phiên đã bị xóa
   * (logout, 401, đăng nhập mới giữa chừng) hoặc một lần đánh giá khác đã bắt đầu sau nó (ví dụ
   * `gate()` trong lúc heartbeat đang bay). Chỉ gọi qua `#run`.
   */
  async #evaluate(path: string, seq: number): Promise<LicenseState | null> {
    const generation = this.#generation;
    const epoch = this.#timerEpoch;
    const isCurrent = () => generation === this.#generation && seq === this.#evaluationSeq;
    const token = await this.#store.get(STORE_KEY.SESSION_TOKEN);
    if (!isCurrent()) {
      return null;
    }
    if (token === null) {
      return this.#finish(isCurrent, epoch, { type: 'loginRequired', code: null });
    }

    const fingerprint = await this.#fingerprint();
    const nonce = randomNonce(this.#randomBytes);
    const outcome = await this.#send('POST', path, { token, body: { nonce } });
    if (!isCurrent()) {
      return null;
    }

    if (outcome.kind === 'network' || outcome.status === 429 || isServerError(outcome.status)) {
      return this.#finish(isCurrent, epoch, await this.#offlineState(fingerprint));
    }
    if (outcome.status === 401) {
      const state: LicenseState = {
        type: 'loginRequired',
        code: apiErrorOf(outcome.body)?.code ?? null,
      };
      try {
        await this.#clearLocal();
      } finally {
        // Xóa store lỗi vẫn phát `loginRequired` (không để app mở), rồi mới ném lỗi xóa.
        this.#emit(state);
      }
      return state;
    }
    if (outcome.status === 403 && apiErrorOf(outcome.body)?.code === 'MUST_CHANGE_PASSWORD') {
      return this.#finish(isCurrent, epoch, { type: 'mustChangePassword' });
    }
    if (outcome.status === 200) {
      const envelope = isRecord(outcome.body) ? outcome.body.envelope : undefined;
      const payload = verifyEnvelope(envelope, {
        publicKeys: this.#publicKeys,
        fingerprint,
        expectedNonce: nonce,
        allowedStatuses: CHECK_STATUSES,
      });
      if (payload !== null && isEnvelopeShape(envelope)) {
        if (!(await this.#commit(isCurrent, envelope, payload))) {
          return null;
        }
        return this.#finish(isCurrent, epoch, this.#route(payload, false, null));
      }
    }
    return this.#finish(isCurrent, epoch, { type: 'noConnection', reason: 'INVALID_RESPONSE' });
  }

  /**
   * Chạy một lần đánh giá mới (`gate()`, heartbeat, thử lại offline); mọi lần cũ hơn đang bay trở
   * thành lỗi thời. Lần bị thay thế trả kết quả của lần mới nhất (không có lần mới hơn, ví dụ phiên
   * vừa bị xóa: trạng thái đã phát gần nhất). Lỗi store hay nguồn ID máy mà chưa bị thay thế thì
   * phát `noConnection NETWORK` (tắt heartbeat, không hẹn tiếp: không để app mở mãi) rồi ném lại.
   */
  #run(path: string): Promise<LicenseState> {
    const generation = this.#generation;
    const epoch = this.#timerEpoch;
    this.#evaluationSeq += 1;
    const seq = this.#evaluationSeq;
    const isCurrent = () => generation === this.#generation && seq === this.#evaluationSeq;
    const result = this.#evaluate(path, seq).then(
      (state) => state ?? this.#superseded(seq),
      (error: unknown) => {
        this.#finish(isCurrent, epoch, { type: 'noConnection', reason: 'NETWORK' });
        throw error;
      },
    );
    this.#latest = { seq, result };
    return result;
  }

  /** Kết quả cho lần đánh giá `seq` đã bị thay thế. */
  #superseded(seq: number): LicenseState | Promise<LicenseState> {
    const latest = this.#latest;
    if (latest !== null && latest.seq > seq) {
      return latest.result.catch(() => this.#current);
    }
    return this.#current;
  }

  /**
   * Offline gate (architecture 8.3 `offlineGate()`), theo đúng thứ tự: envelope đã lưu → xác minh
   * (bỏ qua nonce) → trạng thái từ chối thì `route(p)` → giờ lùi quá 5 phút so với
   * `lastServerTime` → cùng lần chạy: lệch quá 5 phút giữa đồng hồ hệ thống và đồng hồ đơn điệu →
   * hết hạn offline (`now > offlineValidUntil`; bằng thì còn mở).
   */
  async #offlineState(fingerprint: string): Promise<LicenseState> {
    const payload = await this.#storedPayload(fingerprint);
    if (payload === null) {
      return { type: 'noConnection', reason: 'NETWORK' };
    }
    if (payload.status !== 'ACTIVE' && payload.status !== 'TRIAL') {
      return this.#route(payload, false, null);
    }

    const now = this.#now();
    const storedLast = await this.#store.get(STORE_KEY.LAST_SERVER_TIME);
    const lastServerTime = Date.parse(laterIso(storedLast, payload.serverTime));
    if (now < lastServerTime - CLOCK_TOLERANCE_MS) {
      return { type: 'noConnection', reason: 'CLOCK_TAMPERED' };
    }
    const anchor = this.#anchor;
    if (anchor !== null) {
      const wallElapsed = now - anchor.serverTimeMs;
      const monoElapsed = this.#monotonicNow() - anchor.mono;
      if (Math.abs(wallElapsed - monoElapsed) > CLOCK_TOLERANCE_MS) {
        return { type: 'noConnection', reason: 'CLOCK_TAMPERED' };
      }
    }
    if (payload.offlineValidUntil === null) {
      return { type: 'noConnection', reason: 'OFFLINE_EXPIRED' };
    }
    const validUntil = Date.parse(payload.offlineValidUntil);
    if (now > validUntil) {
      return { type: 'noConnection', reason: 'OFFLINE_EXPIRED' };
    }
    return this.#route(payload, true, validUntil - now);
  }

  /** Envelope đã lưu, xác minh lại (không so nonce); không có hoặc hỏng thì `null`. */
  async #storedPayload(fingerprint: string): Promise<LicensePayloadV1 | null> {
    const raw = await this.#store.get(STORE_KEY.ENVELOPE);
    if (raw === null) {
      return null;
    }
    return verifyEnvelope(parseJson(raw), {
      publicKeys: this.#publicKeys,
      fingerprint,
      expectedNonce: null,
      allowedStatuses: CHECK_STATUSES,
    });
  }

  /** `route(p)` của 8.3: trạng thái hiển thị theo `status` đã xác minh. */
  #route(payload: LicensePayloadV1, offline: boolean, remainingMs: number | null): LicenseState {
    const status: LicenseStatus = payload.status;
    switch (status) {
      case 'ACTIVE':
      case 'TRIAL':
        return {
          type: 'open',
          status,
          offline,
          remainingMs: offline ? remainingMs : null,
          warn: payload.warn,
          daysLeft: payload.daysLeft,
          expiresAt: payload.expiresAt,
          heartbeatSec: payload.heartbeatSec,
          update: payload.update,
          announcements: payload.announcements,
        };
      case 'UPDATE_REQUIRED':
        return { type: 'updateRequired', update: payload.update };
      case 'EXPIRED':
      case 'PENDING_PAYMENT':
        return { type: 'expired', status, expiresAt: payload.expiresAt };
      case 'LOCKED':
      case 'DELETED':
        return { type: 'locked', status, reason: payload.reason };
      default:
        return { type: 'noConnection', reason: 'INVALID_RESPONSE' };
    }
  }

  /**
   * Lưu kết quả đã xác minh (cùng hàng đợi ghi store với `#clearLocal`): envelope, `lastServerTime =
   * max(cũ, serverTime)`, token (khi đăng nhập), rồi đặt mốc đồng hồ đơn điệu. Kết quả không còn
   * hiện hành (`isCurrent()` sai: phiên đã đổi, hoặc lần đánh giá mới hơn đã bắt đầu) thì không ghi
   * gì và trả `false`.
   */
  async #commit(
    isCurrent: () => boolean,
    envelope: LicenseEnvelope,
    payload: LicensePayloadV1,
    sessionToken?: string,
  ): Promise<boolean> {
    return this.#serialStore(async () => {
      if (!isCurrent()) {
        return false;
      }
      const lastServerTime = laterIso(
        await this.#store.get(STORE_KEY.LAST_SERVER_TIME),
        payload.serverTime,
      );
      if (sessionToken !== undefined) {
        await this.#store.set(STORE_KEY.SESSION_TOKEN, sessionToken);
      }
      const { kid, license, sig } = envelope;
      await this.#store.set(STORE_KEY.ENVELOPE, JSON.stringify({ kid, license, sig }));
      await this.#store.set(STORE_KEY.LAST_SERVER_TIME, lastServerTime);
      this.#anchor = { serverTimeMs: Date.parse(lastServerTime), mono: this.#monotonicNow() };
      return isCurrent();
    });
  }

  /** Phát trạng thái và hẹn giờ theo kết quả, trừ khi kết quả không còn hiện hành (khi đó trả `null`). */
  #finish(isCurrent: () => boolean, epoch: number, state: LicenseState): LicenseState | null {
    if (!isCurrent()) {
      return null;
    }
    this.#emit(state);
    if (epoch === this.#timerEpoch) {
      this.#scheduleAfter(state);
    }
    return state;
  }

  /**
   * Lập lịch sau mỗi đánh giá (một timer duy nhất): `open` offline → thử lại sau 60 giây (heartbeat
   * nếu đang bật, không thì check); `open` online và heartbeat bật → heartbeat sau `heartbeatSec`;
   * trạng thái khác → tắt heartbeat, không hẹn.
   */
  #scheduleAfter(state: LicenseState): void {
    this.#cancelTimer();
    if (state.type !== 'open') {
      this.#heartbeatOn = false;
      return;
    }
    if (state.offline) {
      this.#schedule(this.#heartbeatOn ? 'heartbeat' : 'check', OFFLINE_RETRY_MS);
    } else if (this.#heartbeatOn) {
      this.#schedule('heartbeat', state.heartbeatSec * 1000);
    }
  }

  async #heartbeatDelay(): Promise<number> {
    if (this.#current.type === 'open' && this.#current.offline) {
      return OFFLINE_RETRY_MS;
    }
    const payload = await this.#storedPayload(await this.#fingerprint());
    return (payload?.heartbeatSec ?? DEFAULT_HEARTBEAT_SEC) * 1000;
  }

  #schedule(kind: 'check' | 'heartbeat', delayMs: number): void {
    this.#cancelTimer();
    const timer: { handle: unknown } = { handle: null };
    timer.handle = this.#timers.setTimeout(() => {
      if (this.#timer !== timer) {
        return;
      }
      this.#timer = null;
      // Lỗi đã được phát thành `noConnection NETWORK` trong `#run`; không ai chờ lần chạy nền.
      this.#run(kind === 'heartbeat' ? HEARTBEAT_PATH : CHECK_PATH).catch(() => undefined);
    }, delayMs);
    this.#timer = timer;
  }

  #cancelTimer(): void {
    if (this.#timer !== null) {
      this.#timers.clearTimeout(this.#timer.handle);
      this.#timer = null;
    }
  }

  /** Bắt đầu phiên cục bộ mới: bỏ mọi kết quả đang bay, hẹn giờ, heartbeat và mốc đồng hồ cũ. */
  #resetSession(): void {
    this.#generation += 1;
    this.#timerEpoch += 1;
    this.#cancelTimer();
    this.#heartbeatOn = false;
    this.#anchor = null;
  }

  /** `clearLocal()` của 8.3: xóa token, envelope, `lastServerTime` và trạng thái trong bộ nhớ. */
  async #clearLocal(): Promise<void> {
    this.#resetSession();
    await this.#serialStore(async () => {
      await this.#store.delete(STORE_KEY.SESSION_TOKEN);
      await this.#store.delete(STORE_KEY.ENVELOPE);
      await this.#store.delete(STORE_KEY.LAST_SERVER_TIME);
    });
  }

  /** Ghi store tuần tự: xóa dữ liệu luôn chạy sau các lần ghi đã xếp hàng trước nó. */
  #serialStore<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#storeQueue.then(task, task);
    this.#storeQueue = run.catch(() => undefined);
    return run;
  }

  #emit(state: LicenseState): void {
    this.#current = state;
    for (const listener of [...this.#listeners]) {
      try {
        listener(state);
      } catch {
        // Lỗi của listener không được làm hỏng vòng license.
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // HTTP
  // ---------------------------------------------------------------------------------------------

  /** Dấu vân tay tính một lần rồi giữ trong bộ nhớ (ID máy thô không được giữ lại). */
  #fingerprint(): Promise<string> {
    if (this.#fingerprintPromise === null) {
      this.#fingerprintPromise = Promise.resolve()
        .then(() => this.#machineId())
        .then((rawId) => fingerprintOf(this.#appSalt, rawId))
        .catch((error: unknown) => {
          this.#fingerprintPromise = null;
          throw error;
        });
    }
    return this.#fingerprintPromise;
  }

  /**
   * Gửi một request kèm `X-App-Version`, `X-Device-Fingerprint` (và `Authorization` khi có token),
   * hết giờ chờ bằng `AbortController` + `timers`. Không theo chuyển hướng (3xx là phản hồi lạ).
   */
  async #send(
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string; body?: unknown },
  ): Promise<HttpOutcome> {
    const headers: Record<string, string> = {
      [CLIENT_HEADER.APP_VERSION]: this.#appVersion,
      [CLIENT_HEADER.FINGERPRINT]: await this.#fingerprint(),
    };
    if (options.token !== undefined) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    let body: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    const controller = new AbortController();
    const handle = this.#timers.setTimeout(
      () => controller.abort(timeoutError()),
      this.#requestTimeoutMs,
    );
    try {
      const response = await this.#fetch(`${this.#apiUrl}${path}`, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: controller.signal,
      });
      const text = await response.text();
      return {
        kind: 'http',
        status: response.status,
        body: text === '' ? undefined : parseJson(text),
      };
    } catch {
      return { kind: 'network' };
    } finally {
      this.#timers.clearTimeout(handle);
    }
  }

  /**
   * Request cần phiên (account, renewal-info, change-password). `401` cũng xóa dữ liệu cục bộ và
   * phát `loginRequired` kèm mã rồi ném lỗi.
   */
  async #sessionRequest(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const generation = this.#generation;
    const token = await this.#store.get(STORE_KEY.SESSION_TOKEN);
    if (token === null) {
      throw clientError('NOT_LOGGED_IN');
    }
    const outcome = await this.#send(method, path, { token, body });
    if (outcome.kind === 'network') {
      throw clientError('NETWORK');
    }
    const { status } = outcome;
    if (method === 'GET' && status === 200 && isRecord(outcome.body)) {
      return outcome.body;
    }
    if (method === 'POST' && status >= 200 && status <= 299) {
      return outcome.body;
    }
    if (status === 401 && generation === this.#generation) {
      try {
        await this.#clearLocal();
      } finally {
        // Xóa store lỗi vẫn phát `loginRequired`, rồi mới ném lỗi xóa.
        this.#emit({ type: 'loginRequired', code: apiErrorOf(outcome.body)?.code ?? null });
      }
    }
    throw this.#httpError(status, outcome.body);
  }

  #httpError(status: number, body: unknown): LicenseClientError {
    const error = apiErrorOf(body);
    if (error === null || (status >= 200 && status <= 299)) {
      return unreadableError(status);
    }
    return apiErrorToClientError(error, status);
  }

  /**
   * Lỗi đăng nhập. Mã `LOCKED / DELETED / DEVICE_LIMIT / TRIAL_USED_ON_DEVICE` (api trả 403, nhưng
   * kiểm với mọi mã HTTP) phải kèm `details.envelope` xác minh được (nonce của request, dấu vân tay, `status === code`); khi đó
   * mới trả `reason` (LOCKED) và `devices` (DEVICE_LIMIT). Envelope sai hoặc thiếu thì
   * `INVALID_RESPONSE` không kèm lý do.
   */
  #loginError(
    status: number,
    body: unknown,
    nonce: string,
    fingerprint: string,
  ): LicenseClientError {
    const error = apiErrorOf(body);
    if (error === null) {
      return unreadableError(status);
    }
    if (!LOGIN_REJECTION_CODES.includes(error.code)) {
      return apiErrorToClientError(error, status);
    }
    const payload = verifyEnvelope(error.details.envelope, {
      publicKeys: this.#publicKeys,
      fingerprint,
      expectedNonce: nonce,
      allowedStatuses: [error.code as LicenseLoginRejectionStatus],
    });
    if (payload === null) {
      return clientError('INVALID_RESPONSE', status);
    }
    return new LicenseClientError({
      ...error,
      status,
      reason: error.code === 'LOCKED' ? payload.reason : undefined,
      devices: error.code === 'DEVICE_LIMIT' ? deviceSummaries(error.details.devices) : undefined,
    });
  }
}
