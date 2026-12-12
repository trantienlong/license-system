import {
  LICENSE_PAYLOAD_VERSION,
  type LicenseLoginRejectionStatus,
  type LicensePayloadV1,
  type LicenseSettings,
  LicenseStatus,
} from '@license-system/shared';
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
 * `status` của envelope (architecture 8.1): `DELETED` > `LOCKED` > `PENDING_PAYMENT` (chưa kích
 * hoạt) / `EXPIRED` (`expiresAt <= now`) > `TRIAL` / `ACTIVE`. Không dùng `customerStatus()` và không
 * bao giờ trả `EXPIRING_SOON` (sắp hết hạn chỉ thể hiện qua `warn`). `UPDATE_REQUIRED`: Story 3.4.
 */
export function licenseStatus(
  customer: Pick<LicenseCustomer, 'deletedAt' | 'locked' | 'expiresAt' | 'isTrial'>,
  now: Date,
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
}

/**
 * Payload v1 của check / heartbeat (architecture 8.1). Object literal đúng thứ tự khóa 8.1 (thứ tự
 * khóa của JSON được ký, `LICENSE_PAYLOAD_KEYS`). Thời gian dạng `toISOString()`.
 * - `daysLeft` theo giờ VN, `null` khi chưa kích hoạt; `warn = daysLeft !== null && daysLeft <=
 *   warnDays` (khách `EXPIRED` cũng có thể `warn`, phần mềm chỉ dùng khi `ACTIVE` / `TRIAL`).
 * - `offlineValidUntil = min(now + offlineGraceHours, expiresAt)` chỉ với `ACTIVE` / `TRIAL`.
 * - `update: null` (chưa có thông tin cập nhật, Story 3.4 điền), `announcements: []` (Story 3.5).
 */
export function buildLicensePayload({
  customer,
  session,
  license,
  now,
  nonce,
}: BuildLicensePayloadInput): LicensePayloadV1 {
  const status = licenseStatus(customer, now);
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
    update: null,
    announcements: [],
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
 * theo khách (ví dụ `DEVICE_LIMIT` của khách còn hạn).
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
