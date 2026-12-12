import type { SecureStore } from './store.ts';

/**
 * Kiểu của giao thức license (architecture 7.2, 8) và của `LicenseClient`. Thư viện đứng riêng,
 * không import `packages/shared` lúc chạy: các kiểu dưới đây là bản sao, `test/api-compat.types.ts`
 * khẳng định bằng kiểu chúng bằng đúng kiểu của `packages/shared` khi `pnpm typecheck`.
 */

/** `status` của payload (architecture 8.1, 8.5). */
export type LicenseStatus =
  | 'ACTIVE'
  | 'TRIAL'
  | 'EXPIRED'
  | 'PENDING_PAYMENT'
  | 'LOCKED'
  | 'DELETED'
  | 'UPDATE_REQUIRED'
  | 'DEVICE_LIMIT'
  | 'TRIAL_USED_ON_DEVICE';

/** `status` của envelope kèm lỗi 403 khi đăng nhập, cũng là mã lỗi của lần từ chối đó (8.5). */
export type LicenseLoginRejectionStatus =
  'LOCKED' | 'DELETED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE';

/** Envelope đã ký (8.1): `license` là base64url của JSON payload, `sig` là base64url 64 byte. */
export interface LicenseEnvelope {
  kid: string;
  license: string;
  sig: string;
}

/** Khối `update` của payload (Story 3.4). */
export interface LicenseUpdateInfo {
  required: boolean;
  available: boolean;
  latest: string | null;
  min: string | null;
  url: string | null;
  notes: string | null;
}

/** Một thông báo app trong `announcements` (Story 3.5). */
export interface LicenseAnnouncement {
  id: string;
  title: string;
  content: string;
  level: 'INFO' | 'WARNING';
}

/** Payload v1 (architecture 8.1). Thời gian là chuỗi ISO-8601 UTC. */
export interface LicensePayloadV1 {
  v: 1;
  status: LicenseStatus;
  reason: string | null;
  customerId: string;
  customerCode: string;
  deviceId: string | null;
  fingerprint: string;
  sessionId: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  warn: boolean;
  serverTime: string;
  offlineValidUntil: string | null;
  heartbeatSec: number;
  nonce: string;
  update: LicenseUpdateInfo;
  announcements: LicenseAnnouncement[];
}

/** Một máy trong `details.devices` của lỗi 403 `DEVICE_LIMIT`. */
export interface ClientDeviceSummary {
  name: string;
  lastSeenAt: string;
}

/** Người phụ trách của khách. */
export interface ClientSupportContact {
  name: string;
  phone: string | null;
  zalo: string | null;
}

/** Trạng thái ở `GET /account` (không bao giờ `UPDATE_REQUIRED`). */
export type ClientAccountStatus =
  'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'PENDING_PAYMENT' | 'LOCKED' | 'DELETED';

export type DurationUnit = 'DAY' | 'MONTH' | 'YEAR';

/** Một lần gia hạn trong `ClientAccount.renewals`. */
export interface ClientRenewalItem {
  paidAt: string;
  planName: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  amount: number;
  newExpiresAt: string | null;
}

export interface ClientAccountDevices {
  used: number;
  max: number;
  currentName: string;
}

/** `GET /api/client/account` (FR-69). */
export interface ClientAccount {
  fullName: string;
  code: string;
  username: string;
  planName: string | null;
  firstActivatedAt: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  status: ClientAccountStatus;
  devices: ClientAccountDevices;
  renewals: ClientRenewalItem[];
  support: ClientSupportContact;
}

export interface ClientRenewalPlan {
  id: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  price: number;
  maxDevices: number;
}

export interface ClientBankInfo {
  bankName: string;
  accountNo: string;
  accountName: string;
}

/** `GET /api/client/renewal-info` (FR-70). */
export interface ClientRenewalInfo {
  plans: ClientRenewalPlan[];
  bank: ClientBankInfo | null;
  transferContent: string;
  defaultPlanId: string | null;
  qrPngBase64: string | null;
  qrPayload: string | null;
  support: ClientSupportContact;
}

/** `GET /api/client/meta` (công khai). `logoUrl` tương đối (`/api/client/logo`) hoặc null. */
export interface ClientMeta {
  supportPhone: string;
  supportZalo: string;
  companyName: string;
  logoUrl: string | null;
}

/** Phản hồi 200 của `POST /api/client/auth/login`. */
export interface ClientLoginResponse {
  sessionToken: string;
  mustChangePassword: boolean;
  envelope: LicenseEnvelope;
}

/** Lý do của trạng thái `noConnection`. */
export type NoConnectionReason =
  'NETWORK' | 'OFFLINE_EXPIRED' | 'CLOCK_TAMPERED' | 'INVALID_RESPONSE';

/**
 * Trạng thái mà `onStateChange` phát sau mỗi lần đánh giá (gate, heartbeat, thử lại, login,
 * logout). App ở Story 4.2, 4.3 giữ cùng tên để dễ đối chiếu.
 * - `loginRequired`: chưa đăng nhập, hoặc phiên kết thúc (`code` là mã lỗi 401, `null` khi không có).
 * - `mustChangePassword`: phải đổi mật khẩu trước (UX 4.8); token vẫn giữ.
 * - `open`: vào app chính. `offline` true khi đang dùng envelope đã lưu, `remainingMs` là thời gian
 *   offline còn lại (null khi online).
 * - `updateRequired`, `expired`, `locked`: màn hình chặn theo `status` đã xác minh.
 * - `noConnection`: không mở app (`NETWORK`: mất mạng và không có envelope dùng được;
 *   `OFFLINE_EXPIRED`: hết hạn offline; `CLOCK_TAMPERED`: giờ hệ thống bất thường;
 *   `INVALID_RESPONSE`: server trả phản hồi không tin được).
 */
export type LicenseState =
  | { type: 'loginRequired'; code: string | null }
  | { type: 'mustChangePassword' }
  | {
      type: 'open';
      status: 'ACTIVE' | 'TRIAL';
      offline: boolean;
      remainingMs: number | null;
      warn: boolean;
      daysLeft: number | null;
      expiresAt: string | null;
      heartbeatSec: number;
      update: LicenseUpdateInfo;
      announcements: LicenseAnnouncement[];
    }
  | { type: 'updateRequired'; update: LicenseUpdateInfo }
  | { type: 'expired'; status: 'EXPIRED' | 'PENDING_PAYMENT'; expiresAt: string | null }
  | { type: 'locked'; status: 'LOCKED' | 'DELETED'; reason: string | null }
  | { type: 'noConnection'; reason: NoConnectionReason };

/** Bộ hẹn giờ (mặc định `globalThis.setTimeout` / `clearTimeout`); test truyền đồng hồ giả. */
export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Tham số dựng `LicenseClient`. */
export interface LicenseClientOptions {
  /** Gốc Client API, gồm cả tiền tố: ví dụ `https://license.example.com/api/client`. */
  apiUrl: string;
  /** Khóa công khai nhúng trong app: `{ kid: base64 chuẩn của 32 byte }` (8.2, 8.3). */
  publicKeys: Readonly<Record<string, string>>;
  store: SecureStore;
  /** Nguồn ID máy thô (8.4). Chỉ dùng để băm dấu vân tay, không log, không gửi. */
  machineId: () => string | Promise<string>;
  /** Salt riêng của app: `fingerprint = sha256(appSalt + rawId)`. */
  appSalt: string;
  /** Phiên bản app (semver), gửi ở `X-App-Version` và body login. */
  appVersion: string;
  deviceName: string;
  os: string;
  fetch?: typeof fetch;
  /** Đồng hồ hệ thống (ms từ epoch). Mặc định `Date.now`. */
  now?: () => number;
  /** Đồng hồ đơn điệu (ms). Mặc định `performance.now`. */
  monotonicNow?: () => number;
  timers?: Timers;
  /** Nguồn byte ngẫu nhiên. Mặc định `crypto.getRandomValues`. */
  randomBytes?: (length: number) => Uint8Array;
  /** Thời gian chờ mỗi request (ms). Mặc định 15 000. */
  requestTimeoutMs?: number;
}

/** Kết quả của `login()`: trạng thái theo envelope và cờ buộc đổi mật khẩu. */
export interface LoginResult {
  state: LicenseState;
  mustChangePassword: boolean;
}

/** Body của `changePassword()`. `currentPassword` bỏ qua khi khách đang bị buộc đổi. */
export interface ChangePasswordInput {
  currentPassword?: string;
  newPassword: string;
}
