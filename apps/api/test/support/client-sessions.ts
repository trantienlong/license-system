import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CLIENT_HEADER, type LicenseSettings } from '@license-system/shared';
import request from 'supertest';
import { hashSessionToken } from '../../src/common/auth/client-request';
import type {
  ClientSession,
  Device,
  Prisma,
  SessionEndReason,
} from '../../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../../src/modules/settings/defaults';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { createDevice } from './sales-data';

/** Phiên bản phần mềm mặc định gửi trong `X-App-Version`. */
export const DEFAULT_APP_VERSION = '1.2.0';

export interface OpenClientSessionInput {
  customerId: string;
  /** Mặc định giờ của DB lúc tạo (`now()`). */
  lastHeartbeatAt?: Date;
  /** null = phiên đang mở (mặc định). */
  endedAt?: Date | null;
  endReason?: SessionEndReason | null;
  /** Thu hồi thiết bị của phiên (mặc định không). */
  deviceRevokedAt?: Date | null;
}

export interface OpenedClientSession {
  /** Token phiên thô (32 byte base64url) gửi trong `Authorization: Bearer`. */
  token: string;
  session: ClientSession;
  device: Device;
  /** `fingerprintHash` của thiết bị, gửi trong `X-Device-Fingerprint`. */
  fingerprint: string;
}

/**
 * Tạo thiết bị và phiên thẳng qua Prisma như login sẽ tạo (architecture 7.3 bước 6; login có từ
 * Story 3.2): token 32 byte ngẫu nhiên base64url, DB lưu `hashSessionToken(token)`.
 */
export async function openClientSession(
  prisma: PrismaService,
  {
    customerId,
    lastHeartbeatAt,
    endedAt = null,
    endReason = null,
    deviceRevokedAt = null,
  }: OpenClientSessionInput,
): Promise<OpenedClientSession> {
  const device = await createDevice(prisma, { customerId, revokedAt: deviceRevokedAt });
  const token = randomBytes(32).toString('base64url');
  const session = await prisma.clientSession.create({
    data: {
      customerId,
      deviceId: device.id,
      tokenHash: hashSessionToken(token),
      lastHeartbeatAt,
      endedAt,
      endReason,
    },
  });
  return { token, session, device, fingerprint: device.fingerprintHash };
}

/** `nonce` hợp lệ: base64url của 16 byte ngẫu nhiên (22 ký tự). */
export function randomNonce(): string {
  return randomBytes(16).toString('base64url');
}

let ipCounter = 0;

/**
 * IP riêng cho mỗi request (dải tài liệu 198.51.100.0/24, quay vòng 1 đến 254), để các test gọi
 * nhiều không chạm giới hạn 300 request / phút / IP (app đặt `trust proxy` 1).
 */
export function nextClientIp(): string {
  ipCounter = (ipCounter % 254) + 1;
  return `198.51.100.${ipCounter}`;
}

/**
 * Tùy chọn của `clientLicenseCall`. `undefined` dùng mặc định hợp lệ (trừ `token`, `fingerprint`:
 * không có mặc định, thường trải từ `OpenedClientSession`); `null` bỏ hẳn header / trường đó.
 */
export interface ClientLicenseCallOptions {
  token?: string | null;
  fingerprint?: string | null;
  appVersion?: string | null;
  nonce?: string | null;
  /** `X-Forwarded-For`; mặc định `nextClientIp()`. */
  ip?: string;
}

/**
 * `POST /api/client/license/<mode>` như phần mềm gọi: `Authorization: Bearer <token>`,
 * `X-Device-Fingerprint`, `X-App-Version` (mặc định `DEFAULT_APP_VERSION`), body `{ nonce }`
 * (mặc định `randomNonce()`).
 */
export function clientLicenseCall(
  app: NestExpressApplication,
  mode: 'check' | 'heartbeat',
  { token, fingerprint, appVersion, nonce, ip = nextClientIp() }: ClientLicenseCallOptions = {},
): request.Test {
  let call = request(app.getHttpServer())
    .post(`/api/client/license/${mode}`)
    .set('X-Forwarded-For', ip);
  if (token != null) {
    call = call.set('Authorization', `Bearer ${token}`);
  }
  if (fingerprint != null) {
    call = call.set(CLIENT_HEADER.FINGERPRINT, fingerprint);
  }
  if (appVersion !== null) {
    call = call.set(CLIENT_HEADER.APP_VERSION, appVersion ?? DEFAULT_APP_VERSION);
  }
  return call.send(nonce === null ? {} : { nonce: nonce ?? randomNonce() });
}

/** Ghi nhóm cấu hình `license`: `partial` gộp lên giá trị đang lưu (hoặc mặc định). */
export async function setLicenseSettings(
  prisma: PrismaService,
  partial: Partial<LicenseSettings>,
): Promise<void> {
  const row = await prisma.setting.findUnique({ where: { key: 'license' } });
  const stored =
    row?.value && typeof row.value === 'object' && !Array.isArray(row.value) ? row.value : {};
  const value = {
    ...SETTING_DEFAULTS.license,
    ...stored,
    ...partial,
  } as Prisma.InputJsonObject;
  await prisma.setting.upsert({
    where: { key: 'license' },
    create: { key: 'license', value },
    update: { value },
  });
}
