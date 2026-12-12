import {
  LICENSE_PAYLOAD_VERSION,
  type LicenseAnnouncement,
  type LicenseLoginRejectionStatus,
  type LicensePayloadV1,
  type LicenseSettings,
  LicenseStatus,
  type LicenseUpdateInfo,
} from '@license-system/shared';
import { lt } from 'semver';
import { daysLeft } from '../../common/time/vnTime';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Các cột của khách mà payload cần (đọc dưới khóa dòng, kể cả khách đã xóa mềm). */
export interface LicenseCustomer {
  id: string;
  code: string;
  deletedAt: Date | null;
  locked: boolean;
  lockedReason: string | null;
  expiresAt: Date | null;
  isTrial: boolean;
}

/**
 * Cấu hình phiên bản cho khối `update` (Story 3.4), đọc bằng `AppVersionsService.updateConfig()`.
 * `latest` là bản mới nhất Admin chọn kèm link tải, ghi chú của dòng `AppVersion` (null khi dòng
 * không còn); `min` là bản tối thiểu. null = chưa chọn.
 */
export interface AppUpdateConfig {
  latest: { version: string; downloadUrl: string | null; releaseNotes: string | null } | null;
  min: string | null;
}

/**
 * Khối `update` của envelope (architecture 8.1, FR-71), đúng thứ tự khóa `LICENSE_UPDATE_KEYS`. So
 * sánh bằng `semver` (không so chuỗi: `1.10.0` mới hơn `1.9.0`, `1.2.0-beta.1` cũ hơn `1.2.0`).
 * `appVersion` đã qua `appVersionSchema` (header `X-App-Version` hoặc body login).
 * - `required = min !== null && appVersion < min`, không phụ thuộc trạng thái khách.
 * - `available = latest !== null && appVersion < latest`.
 * - `url`, `notes` của bản mới nhất; null khi chưa chọn hoặc dòng không còn.
 */
export function licenseUpdate(
  appVersion: string,
  { latest, min }: AppUpdateConfig,
): LicenseUpdateInfo {
  return {
    required: min !== null && lt(appVersion, min),
    available: latest !== null && lt(appVersion, latest.version),
    latest: latest?.version ?? null,
    min,
    url: latest?.downloadUrl ?? null,
    notes: latest?.releaseNotes ?? null,
  };
}

/**
 * `status` của envelope (architecture 8.1): `DELETED` > `LOCKED` > `PENDING_PAYMENT` (chưa kích
 * hoạt) / `EXPIRED` (`expiresAt <= now`) > `UPDATE_REQUIRED` (`updateRequired`, tức
 * `licenseUpdate(...).required`) > `TRIAL` / `ACTIVE`. Không dùng `customerStatus()` và không bao
 * giờ trả `EXPIRING_SOON` (sắp hết hạn chỉ thể hiện qua `warn`).
 */
export function licenseStatus(
  customer: Pick<LicenseCustomer, 'deletedAt' | 'locked' | 'expiresAt' | 'isTrial'>,
  now: Date,
  updateRequired: boolean,
): LicenseStatus {
  if (customer.deletedAt !== null) {
    return LicenseStatus.DELETED;
  }
  if (customer.locked) {
    return LicenseStatus.LOCKED;
  }
  if (customer.expiresAt === null) {
    return LicenseStatus.PENDING_PAYMENT;
  }
  if (customer.expiresAt.getTime() <= now.getTime()) {
    return LicenseStatus.EXPIRED;
  }
  if (updateRequired) {
    return LicenseStatus.UPDATE_REQUIRED;
  }
  return customer.isTrial ? LicenseStatus.TRIAL : LicenseStatus.ACTIVE;
}

/**
 * Phiên và thiết bị của envelope. `sessionId`, `deviceId` là `null` chỉ trong envelope kèm lỗi đăng
 * nhập (`buildLoginRejectionPayload`); `fingerprint` luôn là chuỗi client gửi.
 */
export interface LicensePayloadSession {
  sessionId: string | null;
  deviceId: string | null;
  fingerprint: string;
}

export interface BuildLicensePayloadInput {
  customer: LicenseCustomer;
  session: LicensePayloadSession;
  license: Pick<LicenseSettings, 'warnDays' | 'offlineGraceHours' | 'heartbeatIntervalMinutes'>;
  now: Date;
  nonce: string;
  /** Khối `update` (`licenseUpdate`); `update.required` quyết định `UPDATE_REQUIRED`. */
  update: LicenseUpdateInfo;
  /**
   * Thông báo đang hiệu lực khớp khách (Story 3.5), lấy bằng
   * `AnnouncementsService.activeFor({ ownerId, currentPlanId }, now)`; mỗi phần tử đúng thứ tự khóa
   * `LICENSE_ANNOUNCEMENT_KEYS`. Có ở mọi trạng thái.
   */
  announcements: LicenseAnnouncement[];
}

/**
 * Payload v1 của check / heartbeat (architecture 8.1). Object literal đúng thứ tự khóa 8.1 (thứ tự
 * khóa của JSON được ký, `LICENSE_PAYLOAD_KEYS`). Thời gian dạng `toISOString()`.
 * - `daysLeft` theo giờ VN, `null` khi chưa kích hoạt; `warn = daysLeft !== null && daysLeft <=
 *   warnDays` (khách `EXPIRED` cũng có thể `warn`, phần mềm chỉ dùng khi `ACTIVE` / `TRIAL`).
 * - `offlineValidUntil = min(now + offlineGraceHours, expiresAt)` chỉ với `ACTIVE` / `TRIAL` (null
 *   với `UPDATE_REQUIRED`).
 * - `update` như nhận vào (luôn là object, Story 3.4), `announcements` như nhận vào (Story 3.5).
 */
export function buildLicensePayload({
  customer,
  session,
  license,
  now,
  nonce,
  update,
  announcements,
}: BuildLicensePayloadInput): LicensePayloadV1 {
  const status = licenseStatus(customer, now, update.required);
  const { expiresAt } = customer;
  const left = expiresAt === null ? null : daysLeft(expiresAt, now);
  const usable = status === LicenseStatus.ACTIVE || status === LicenseStatus.TRIAL;
  const offlineValidUntil =
    usable && expiresAt !== null
      ? new Date(Math.min(now.getTime() + license.offlineGraceHours * HOUR_MS, expiresAt.getTime()))
      : null;

  return {
    v: LICENSE_PAYLOAD_VERSION,
    status,
    reason: status === LicenseStatus.LOCKED ? customer.lockedReason : null,
    customerId: customer.id,
    customerCode: customer.code,
    deviceId: session.deviceId,
    fingerprint: session.fingerprint,
    sessionId: session.sessionId,
    expiresAt: expiresAt === null ? null : expiresAt.toISOString(),
    daysLeft: left,
    warn: left !== null && left <= license.warnDays,
    serverTime: now.toISOString(),
    offlineValidUntil: offlineValidUntil === null ? null : offlineValidUntil.toISOString(),
    heartbeatSec: license.heartbeatIntervalMinutes * 60,
    nonce,
    update,
    announcements,
  };
}

/** Đầu vào của envelope kèm lỗi đăng nhập: như `buildLicensePayload`, chỉ có `fingerprint` của request. */
export type LoginRejectionPayloadInput = Omit<BuildLicensePayloadInput, 'session'> & {
  fingerprint: string;
};

/**
 * Payload của envelope kèm lỗi 403 khi đăng nhập (architecture 8.1, 8.5; Story 3.2): như
 * `buildLicensePayload` (cùng thứ tự khóa `LICENSE_PAYLOAD_KEYS`, gán lại khóa đã có không đổi thứ
 * tự) với `status` bằng mã lỗi, `sessionId`, `deviceId`, `offlineValidUntil` là `null`, `fingerprint`
 * và `nonce` của request; `reason` là lý do khóa chỉ khi `LOCKED`. `expiresAt`, `daysLeft`, `warn` vẫn
 * theo khách (ví dụ `DEVICE_LIMIT` của khách còn hạn); `update` (Story 3.4) và `announcements`
 * (Story 3.5) như nhận vào.
 */
export function buildLoginRejectionPayload(
  { fingerprint, ...input }: LoginRejectionPayloadInput,
  status: LicenseLoginRejectionStatus,
): LicensePayloadV1 {
  return {
    ...buildLicensePayload({ ...input, session: { sessionId: null, deviceId: null, fingerprint } }),
    status,
    reason: status === LicenseStatus.LOCKED ? input.customer.lockedReason : null,
    offlineValidUntil: null,
  };
}

/**
 * Số phút heartbeat cộng vào `UsageDaily` (architecture 7.4): `delta = now - lastHeartbeatAt`, âm
 * thì 0, chặn ở `2 × interval` (app tắt lâu không được tính), rồi làm tròn tới phút gần nhất
 * (2 phút 30 giây thành 3).
 */
export function heartbeatMinutes(
  lastHeartbeatAt: Date,
  now: Date,
  intervalMinutes: number,
): number {
  const deltaMs = Math.min(
    Math.max(now.getTime() - lastHeartbeatAt.getTime(), 0),
    2 * intervalMinutes * MINUTE_MS,
  );
  return Math.round(deltaMs / MINUTE_MS);
}
