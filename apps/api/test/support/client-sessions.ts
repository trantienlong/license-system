import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CLIENT_HEADER, type LicenseSettings } from '@license-system/shared';
import request from 'supertest';
import { hashSessionToken } from '../../src/common/auth/client-request';
import { hashPassword } from '../../src/common/auth/password';
import type {
  ClientSession,
  Customer,
  Device,
  Prisma,
  SessionEndReason,
} from '../../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../../src/modules/settings/defaults';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { type CreateCustomerInput, createCustomer, createDevice } from './sales-data';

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

/**
 * Tùy chọn của `clientApiCall`. `token`, `fingerprint`: không có mặc định, `undefined` hay `null` thì
 * bỏ header. `appVersion`: `undefined` dùng `DEFAULT_APP_VERSION`, `null` bỏ header. `body`: chỉ gửi
 * khi có. `ip`: `X-Forwarded-For`, mặc định `nextClientIp()`, `null` bỏ header.
 */
export interface ClientApiCallOptions {
  token?: string | null;
  fingerprint?: string | null;
  appVersion?: string | null;
  body?: object;
  ip?: string | null;
}

/**
 * Gọi một route Client API như phần mềm (Story 3.6): `method` lên `/api/client${path}` (`path` bắt
 * đầu bằng `/`, ví dụ `/account`, `/auth/logout`) kèm `Authorization: Bearer <token>`,
 * `X-Device-Fingerprint`, `X-App-Version`, `X-Forwarded-For`.
 */
export function clientApiCall(
  app: NestExpressApplication,
  method: 'get' | 'post',
  path: string,
  { token, fingerprint, appVersion, body, ip = nextClientIp() }: ClientApiCallOptions = {},
): request.Test {
  let call = request(app.getHttpServer())[method](`/api/client${path}`);
  if (ip !== null) {
    call = call.set('X-Forwarded-For', ip);
  }
  if (token != null) {
    call = call.set('Authorization', `Bearer ${token}`);
  }
  if (fingerprint != null) {
    call = call.set(CLIENT_HEADER.FINGERPRINT, fingerprint);
  }
  if (appVersion !== null) {
    call = call.set(CLIENT_HEADER.APP_VERSION, appVersion ?? DEFAULT_APP_VERSION);
  }
  return body === undefined ? call : call.send(body);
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

/** Dấu vân tay hợp lệ mới (hex chữ thường 64 ký tự của 32 byte ngẫu nhiên): mỗi lần một máy mới. */
export function randomFingerprint(): string {
  return randomBytes(32).toString('hex');
}

/** Mật khẩu mặc định của khách tạo bằng `createLoginCustomer`. */
export const DEFAULT_CLIENT_PASSWORD = 'matkhau123';

/** Hash Argon2 theo mật khẩu, băm một lần cho cả file test (Argon2 chậm). */
const passwordHashes = new Map<string, Promise<string>>();

function passwordHashOf(password: string): Promise<string> {
  let hash = passwordHashes.get(password);
  if (!hash) {
    hash = hashPassword(password);
    passwordHashes.set(password, hash);
  }
  return hash;
}

/**
 * Khách đăng nhập được bằng `password` (mặc định `DEFAULT_CLIENT_PASSWORD`): `createCustomer` rồi
 * đặt `passwordHash` thật (Argon2, như API tạo khách).
 */
export async function createLoginCustomer(
  prisma: PrismaService,
  { password = DEFAULT_CLIENT_PASSWORD, ...input }: CreateCustomerInput & { password?: string },
): Promise<Customer> {
  const [customer, passwordHash] = await Promise.all([
    createCustomer(prisma, input),
    passwordHashOf(password),
  ]);
  return prisma.customer.update({ where: { id: customer.id }, data: { passwordHash } });
}

/**
 * Tùy chọn của `clientLogin`. `undefined` dùng mặc định hợp lệ; `null` bỏ hẳn trường đó khỏi body.
 * Mặc định: `password` `DEFAULT_CLIENT_PASSWORD`, `fingerprint` một máy mới (`randomFingerprint()`),
 * `deviceName` `Máy thử`, `os` `macOS 15.1`, `appVersion` `DEFAULT_APP_VERSION`, `nonce`
 * `randomNonce()`.
 */
export interface ClientLoginOptions {
  username: string | null;
  password?: string | null;
  fingerprint?: string | null;
  deviceName?: string | null;
  os?: string | null;
  appVersion?: string | null;
  nonce?: string | null;
  /** `X-Forwarded-For`; mặc định `nextClientIp()`. */
  ip?: string;
}

/** `POST /api/client/auth/login` như phần mềm gọi (không có token phiên). */
export function clientLogin(
  app: NestExpressApplication,
  { ip = nextClientIp(), ...fields }: ClientLoginOptions,
): request.Test {
  const defaults: Record<string, string> = {
    password: DEFAULT_CLIENT_PASSWORD,
    fingerprint: randomFingerprint(),
    deviceName: 'Máy thử',
    os: 'macOS 15.1',
    appVersion: DEFAULT_APP_VERSION,
    nonce: randomNonce(),
  };
  const body: Record<string, string> = {};
  for (const key of [
    'username',
    'password',
    'fingerprint',
    'deviceName',
    'os',
    'appVersion',
    'nonce',
  ] as const) {
    const value = fields[key];
    if (value !== null) {
      const resolved = value ?? defaults[key];
      if (resolved !== undefined) {
        body[key] = resolved;
      }
    }
  }
  return request(app.getHttpServer())
    .post('/api/client/auth/login')
    .set('X-Forwarded-For', ip)
    .send(body);
}
