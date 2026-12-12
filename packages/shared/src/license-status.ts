import type { AnnouncementLevel } from './enums';

/**
 * Trạng thái và payload của envelope license (architecture 8.1, 8.5), dùng chung cho api (xây và ký
 * payload) và tài liệu giao thức của phần mềm. Khác trạng thái hiển thị của web admin
 * (`CustomerStatus`): envelope không bao giờ có `EXPIRING_SOON`, sắp hết hạn chỉ thể hiện qua `warn`.
 */

/**
 * `status` của payload. Thứ tự ưu tiên khi xây payload: `DELETED` > `LOCKED` > `EXPIRED` /
 * `PENDING_PAYMENT` > `UPDATE_REQUIRED` (phần mềm cũ hơn bản tối thiểu, Story 3.4) > `TRIAL` /
 * `ACTIVE`: khách hết hạn luôn thấy màn hình gia hạn trước. `DEVICE_LIMIT`,
 * `TRIAL_USED_ON_DEVICE` chỉ có trong envelope kèm lỗi đăng nhập (8.1, 8.5; Story 3.2), không bao
 * giờ trong envelope của check / heartbeat.
 */
export const LicenseStatus = {
  ACTIVE: 'ACTIVE',
  TRIAL: 'TRIAL',
  EXPIRED: 'EXPIRED',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  LOCKED: 'LOCKED',
  DELETED: 'DELETED',
  UPDATE_REQUIRED: 'UPDATE_REQUIRED',
  DEVICE_LIMIT: 'DEVICE_LIMIT',
  TRIAL_USED_ON_DEVICE: 'TRIAL_USED_ON_DEVICE',
} as const;
export type LicenseStatus = (typeof LicenseStatus)[keyof typeof LicenseStatus];

/**
 * `status` của envelope kèm lỗi 403 khi đăng nhập phần mềm (architecture 8.5): cũng là mã lỗi
 * (`ErrorCode`) của lần từ chối đó.
 */
export type LicenseLoginRejectionStatus = Extract<
  LicenseStatus,
  'LOCKED' | 'DELETED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE'
>;

/** Phiên bản định dạng payload (`v`). Đổi định dạng thì tăng số này và cập nhật `PROTOCOL.md`. */
export const LICENSE_PAYLOAD_VERSION = 1;

/**
 * Envelope đã ký: `license` là base64url của JSON payload, `sig` là base64url (không padding) của
 * chữ ký Ed25519 64 byte trên các byte UTF-8 của chuỗi `license`, `kid` là mã khóa đã ký.
 */
export interface LicenseEnvelope {
  kid: string;
  license: string;
  sig: string;
}

/**
 * Khối `update` của payload (Story 3.4), luôn là object, đúng thứ tự khóa dưới đây. So sánh theo
 * semver với phiên bản phần mềm gửi lên (`X-App-Version` ở check, heartbeat; `appVersion` ở login).
 * Chưa cấu hình phiên bản thì `{ required: false, available: false, latest: null, min: null,
 * url: null, notes: null }`.
 */
export interface LicenseUpdateInfo {
  /** `min !== null && appVersion < min`, không phụ thuộc trạng thái (FR-71). */
  required: boolean;
  /** `latest !== null && appVersion < latest`. */
  available: boolean;
  /** Bản mới nhất Admin chọn, null khi chưa chọn. */
  latest: string | null;
  /** Bản tối thiểu Admin chọn, null khi chưa chọn. */
  min: string | null;
  /** Link tải của bản mới nhất, null khi chưa chọn hoặc không còn trong danh sách. */
  url: string | null;
  /** Ghi chú phát hành của bản mới nhất, null khi không có. */
  notes: string | null;
}

/** Các khóa của khối `update` đúng thứ tự (thứ tự khóa của JSON được ký). */
export const LICENSE_UPDATE_KEYS = [
  'required',
  'available',
  'latest',
  'min',
  'url',
  'notes',
] as const satisfies readonly (keyof LicenseUpdateInfo)[];

/**
 * Một thông báo app trong `announcements` (Story 3.5), đúng thứ tự khóa `LICENSE_ANNOUNCEMENT_KEYS`.
 * Danh sách là các thông báo đang hiệu lực khớp khách (`AnnouncementsService.activeFor`), sắp theo
 * `startsAt` tăng dần; có ở mọi trạng thái, phần mềm chỉ hiện khi `ACTIVE` / `TRIAL` (Story 4.6).
 */
export interface LicenseAnnouncement {
  id: string;
  title: string;
  /** Nội dung giữ nguyên xuống dòng (`\n`). */
  content: string;
  level: AnnouncementLevel;
}

/** Các khóa của một phần tử `announcements` đúng thứ tự (thứ tự khóa của JSON được ký). */
export const LICENSE_ANNOUNCEMENT_KEYS = [
  'id',
  'title',
  'content',
  'level',
] as const satisfies readonly (keyof LicenseAnnouncement)[];

/**
 * Payload v1 (architecture 8.1). Thời gian là chuỗi ISO-8601 UTC (`toISOString()`). `sessionId`,
 * `deviceId` là `null` chỉ trong envelope kèm lỗi đăng nhập (8.5, Story 3.2).
 */
export interface LicensePayloadV1 {
  v: typeof LICENSE_PAYLOAD_VERSION;
  status: LicenseStatus;
  /** Lý do khóa, chỉ khi `status` là `LOCKED`; còn lại `null`. */
  reason: string | null;
  customerId: string;
  customerCode: string;
  deviceId: string | null;
  /** Đúng chuỗi `X-Device-Fingerprint` (hex chữ thường 64 ký tự). */
  fingerprint: string;
  sessionId: string | null;
  /** `null` khi chưa kích hoạt. */
  expiresAt: string | null;
  /** Số ngày lịch còn lại theo giờ VN; `null` khi chưa kích hoạt. */
  daysLeft: number | null;
  /** `daysLeft !== null && daysLeft <= warnDays`. */
  warn: boolean;
  serverTime: string;
  /** `min(serverTime + offlineGraceHours, expiresAt)` khi `ACTIVE` / `TRIAL`, còn lại `null`. */
  offlineValidUntil: string | null;
  heartbeatSec: number;
  /** Lặp lại `nonce` client gửi. */
  nonce: string;
  /** Thông tin cập nhật phần mềm, luôn là object (Story 3.4). */
  update: LicenseUpdateInfo;
  announcements: LicenseAnnouncement[];
}

/**
 * Các khóa của payload v1 đúng thứ tự 8.1 (thứ tự khóa của JSON được ký). Test so thứ tự khóa của
 * payload với mảng này.
 */
export const LICENSE_PAYLOAD_KEYS = [
  'v',
  'status',
  'reason',
  'customerId',
  'customerCode',
  'deviceId',
  'fingerprint',
  'sessionId',
  'expiresAt',
  'daysLeft',
  'warn',
  'serverTime',
  'offlineValidUntil',
  'heartbeatSec',
  'nonce',
  'update',
  'announcements',
] as const satisfies readonly (keyof LicensePayloadV1)[];

/** Phản hồi 200 của `POST /api/client/license/check` và `/heartbeat`. */
export interface LicenseCheckResponse {
  envelope: LicenseEnvelope;
}
