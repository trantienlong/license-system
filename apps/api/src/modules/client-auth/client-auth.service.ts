import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  AuditAction,
  AuditEntityType,
  CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
  CURRENT_PASSWORD_REQUIRED_MESSAGE,
  type ClientChangePasswordInput,
  type ClientDeviceSummary,
  type ClientLoginInput,
  type ClientLoginResponse,
  ErrorCode,
  type LicenseLoginRejectionStatus,
  type LicenseSettings,
  LicenseStatus,
  NEW_PASSWORD_SAME_MESSAGE,
  SessionPolicy,
  deviceLimitMessage,
  lockedMessage,
} from '@license-system/shared';
import type { Request } from 'express';
import { AuditService } from '../../common/audit/audit.service';
import {
  type ClientSessionContext,
  hashSessionToken,
  sessionEndedCode,
} from '../../common/auth/client-request';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { clientIp } from '../../common/http/client-ip';
import { CLOCK, type Clock } from '../../common/time/clock';
import { vnDate } from '../../common/time/vnTime';
import { LoginResult, type Prisma, SessionEndReason } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AnnouncementAudience,
  AnnouncementsService,
} from '../announcements/announcements.service';
import { AppVersionsService } from '../app-versions/app-versions.service';
import {
  type AppUpdateConfig,
  type LicenseCustomer,
  type LoginRejectionPayloadInput,
  buildLicensePayload,
  buildLoginRejectionPayload,
  licenseUpdate,
} from '../license/license-payload';
import { LicenseSigner } from '../license/license-signer';
import { SettingsService } from '../settings/settings.service';
import { ClientLoginAttempts } from './client-login-attempts';

const MINUTE_MS = 60_000;
/** Token phiên: 32 byte ngẫu nhiên, base64url (architecture 7.3 bước 6). */
const SESSION_TOKEN_BYTES = 32;
/** `clientIp(req, 128)` thêm hậu tố này cho IPv6 (như `auditIp` của `common/audit/audit-record.ts`). */
const IPV6_FULL_SUFFIX = '/128';

/** Phần của request mà đăng nhập đọc (IP client sau proxy). */
export type ClientLoginRequest = Pick<Request, 'ips' | 'ip'>;

/**
 * Địa chỉ trần của client để lưu (`LoginEvent.ip`, `ClientSession.ip`): chuẩn hóa như `clientIp`
 * (IPv4-mapped IPv6 thành IPv4) nhưng không gộp IPv6 theo /64. Bộ đếm sai mật khẩu vẫn dùng
 * `clientIp(req)` (/64, như throttler) làm khóa.
 */
function clientAddress(req: ClientLoginRequest): string {
  const ip = clientIp(req, 128);
  return ip.endsWith(IPV6_FULL_SUFFIX) ? ip.slice(0, -IPV6_FULL_SUFFIX.length) : ip;
}

/** Khách tìm theo username, ngoài transaction (trước khi kiểm mật khẩu). */
interface FoundCustomer {
  id: string;
  passwordHash: string;
}

/**
 * Dòng khách đọc dưới khóa (`SELECT … FOR UPDATE`), kể cả khách đã xóa mềm. Người phụ trách và gói
 * cho bộ lọc thông báo của envelope (Story 3.5).
 */
interface LockedCustomer extends LicenseCustomer, AnnouncementAudience {
  passwordHash: string;
  maxDevices: number;
  mustChangePassword: boolean;
}

/** Cột của khách đọc dưới khóa khi đổi mật khẩu. */
interface PasswordRow {
  passwordHash: string;
  mustChangePassword: boolean;
}

/** 400 `VALIDATION_ERROR` ở `newPassword`: mật khẩu mới trùng mật khẩu đang dùng. */
function samePasswordError(): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
    fields: [{ field: 'newPassword', message: NEW_PASSWORD_SAME_MESSAGE }],
  });
}

/** Các cột chung của `LoginEvent` cho một lần đăng nhập. Không bao giờ có token phiên. */
interface LoginEventFields {
  usernameAttempted: string;
  customerId: string | null;
  ip: string;
  deviceName: string;
  fingerprintHash: string;
  os: string | null;
  appVersion: string;
}

/**
 * Đăng nhập phần mềm (`POST /api/client/auth/login`, architecture 7.3; Story 3.2), đổi mật khẩu và
 * đăng xuất (Story 3.6). Đăng nhập, đăng xuất không ghi `AuditLog`: mỗi lần đăng nhập (trừ body sai,
 * 400) để lại đúng một `LoginEvent`; đổi mật khẩu ghi `CUSTOMER_PASSWORD_CHANGE`.
 */
@Injectable()
export class ClientAuthService implements OnModuleInit {
  /** Hash giả cho username không tồn tại, để thời gian phản hồi tương đương khách có thật. */
  private dummyHash!: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly appVersions: AppVersionsService,
    private readonly announcements: AnnouncementsService,
    private readonly signer: LicenseSigner,
    private readonly attempts: ClientLoginAttempts,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.dummyHash = hashPassword(randomBytes(32).toString('base64url'));
    // Lỗi (nếu có) hiện ra ở lần đăng nhập dùng tới hash này, không thành unhandled rejection.
    this.dummyHash.catch(() => undefined);
  }

  /**
   * Thứ tự (architecture 7.3):
   * 1. Tìm khách theo username (đã trim, chữ thường): ưu tiên khách chưa xóa, không có thì khách đã
   *    xóa gần nhất. Tìm trước khi kiểm khóa tạm chỉ để `LoginEvent` `RATE_LIMITED` mang `customerId`.
   *    Đang khóa tạm (`username + clientIp(req)`, IPv6 gộp /64): 429 `RATE_LIMITED`, không kiểm mật
   *    khẩu, không đếm thêm. Không khóa thì đếm lần thử ngay (đồng bộ, trước khi chờ Argon2), để
   *    nhiều request song song không cùng lọt qua `isLocked` rồi cùng được kiểm mật khẩu quá 5 lần.
   *    Không có khách hoặc sai mật khẩu (username lạ vẫn chạy Argon2 với hash giả): 401
   *    `INVALID_CREDENTIALS` (lần sai đã được đếm). Mật khẩu đúng thì xóa bộ đếm, kể cả khi sau đó
   *    bị từ chối vì lý do khác. Argon2 chạy ngoài transaction để không giữ khóa dòng.
   * 2–6. `loginLocked` trong một transaction khóa dòng khách.
   * Lần bị từ chối (`AppException`) ghi `LoginEvent` FAILED (`reason` = mã lỗi) ngoài transaction,
   * sau khi rollback. Lỗi khác (DB, lỗi lập trình) không ghi gì.
   * Cấu hình `license` và cấu hình phiên bản (khối `update` của envelope, kể cả envelope kèm lỗi;
   * Story 3.4) đọc song song trước transaction; `input.appVersion` đã qua `appVersionSchema`.
   */
  async login(input: ClientLoginInput, req: ClientLoginRequest): Promise<ClientLoginResponse> {
    const { username, password } = input;
    const ip = clientIp(req);
    const [license, versions] = await Promise.all([
      this.settings.get('license'),
      this.appVersions.updateConfig(),
    ]);
    const found = await this.prisma.customer.findFirst({
      where: { username },
      orderBy: { deletedAt: { sort: 'desc', nulls: 'first' } },
      select: { id: true, passwordHash: true },
    });
    const event: LoginEventFields = {
      usernameAttempted: username,
      customerId: found?.id ?? null,
      ip: clientAddress(req),
      deviceName: input.deviceName,
      fingerprintHash: input.fingerprint,
      os: input.os === '' ? null : input.os,
      appVersion: input.appVersion,
    };

    try {
      if (this.attempts.isLocked(username, ip)) {
        throw new AppException(
          HttpStatus.TOO_MANY_REQUESTS,
          ErrorCode.RATE_LIMITED,
          {},
          CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
        );
      }
      // Không có `await` giữa `isLocked` và `registerFailure`.
      this.attempts.registerFailure(username, ip);
      const passwordOk = await verifyPassword(
        found?.passwordHash ?? (await this.dummyHash),
        password,
      );
      if (!found || !passwordOk) {
        throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS);
      }
      this.attempts.clear(username, ip);
      return await this.prisma.$transaction((tx) =>
        this.loginLocked(tx, found, input, event, license, versions),
      );
    } catch (err) {
      if (err instanceof AppException) {
        await this.prisma.loginEvent.create({
          data: {
            ...event,
            result: LoginResult.FAILED,
            reason: err.code,
            createdAt: this.clock.now(),
          },
          select: { id: true },
        });
      }
      throw err;
    }
  }

  /**
   * Bước 2–6 của architecture 7.3, trong transaction. Khóa dòng khách (`SELECT … FOR UPDATE`, cùng
   * thứ tự khóa với check / heartbeat và reset mật khẩu): các lần đăng nhập của một khách xếp hàng ở
   * đây, nên đếm suất máy và ghi không bị chen. `now` đọc sau khi có khóa. Bước 2–5 chỉ đọc; bị từ
   * chối thì ném lỗi và rollback, không thiết bị nào chiếm suất.
   * - `passwordHash` đã đổi so với lúc kiểm (reset / đổi mật khẩu xen giữa): `INVALID_CREDENTIALS`.
   * - 2. `deletedAt`: 403 `DELETED`; `locked`: 403 `LOCKED` (thông điệp kèm lý do). Kèm envelope.
   * - 3. Thiết bị `(customerId, fingerprint)` có và chưa thu hồi thì dùng lại, không tốn suất. Chưa
   *   có hoặc đã thu hồi thì cần suất: số thiết bị chưa thu hồi `>= maxDevices` thì 403
   *   `DEVICE_LIMIT` kèm `devices` (chưa thu hồi, `lastSeenAt` giảm dần) và envelope.
   * - 4. Khách `isTrial` (kể cả hết hạn) mà máy đã dùng thử với khách khác: 403
   *   `TRIAL_USED_ON_DEVICE` kèm envelope.
   * - 5. `REJECT_NEW`: có phiên mở trên thiết bị khác máy này với heartbeat trong `2 × interval`:
   *   409 `SESSION_ACTIVE_ELSEWHERE` (không envelope). Phiên mở trên chính máy này không chặn.
   * - 6. Ghi: thiết bị (tạo, hoặc cập nhật và bỏ thu hồi), `TrialDeviceUsage` (chỉ khách dùng thử),
   *   kết thúc mọi phiên đang mở của khách (`KICKED_BY_NEW_LOGIN`, cả hai chính sách), phiên mới,
   *   `lastLoginAt`, `UsageDaily.sessions += 1`, `LoginEvent` SUCCESS. Trả token và envelope
   *   (`EXPIRED` / `PENDING_PAYMENT` / `UPDATE_REQUIRED` vẫn 200).
   * Mọi envelope (thành công và kèm lỗi 403) mang cùng khối `update` tính từ `input.appVersion` và
   * cùng danh sách thông báo đang hiệu lực (Story 3.5), đọc trong transaction ngay sau khi có `now`
   * theo người phụ trách, gói của dòng khách đã khóa.
   */
  private async loginLocked(
    tx: Prisma.TransactionClient,
    found: FoundCustomer,
    input: ClientLoginInput,
    event: LoginEventFields,
    license: LicenseSettings,
    versions: AppUpdateConfig,
  ): Promise<ClientLoginResponse> {
    const [customer] = await tx.$queryRaw<LockedCustomer[]>`
      SELECT "id", "code", "passwordHash", "deletedAt", "locked", "lockedReason", "expiresAt",
             "isTrial", "maxDevices", "mustChangePassword", "ownerId", "currentPlanId"
      FROM "Customer" WHERE "id" = ${found.id}::uuid FOR UPDATE`;
    if (!customer || customer.passwordHash !== found.passwordHash) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS);
    }
    const now = this.clock.now();
    const announcements = await this.announcements.activeFor(customer, now, tx);
    const { fingerprint, nonce, appVersion } = input;
    const update = licenseUpdate(appVersion, versions);
    const rejection: LoginRejectionPayloadInput = {
      customer,
      fingerprint,
      license,
      now,
      nonce,
      update,
      announcements,
    };

    if (customer.deletedAt !== null) {
      throw this.reject(LicenseStatus.DELETED, rejection);
    }
    if (customer.locked) {
      throw this.reject(LicenseStatus.LOCKED, rejection, {}, lockedMessage(customer.lockedReason));
    }

    const device = await tx.device.findUnique({
      where: {
        customerId_fingerprintHash: { customerId: customer.id, fingerprintHash: fingerprint },
      },
      select: { id: true, revokedAt: true },
    });
    if (!device || device.revokedAt !== null) {
      const inUse = await tx.device.findMany({
        where: { customerId: customer.id, revokedAt: null },
        orderBy: { lastSeenAt: 'desc' },
        select: { name: true, lastSeenAt: true },
      });
      if (inUse.length >= customer.maxDevices) {
        const devices: ClientDeviceSummary[] = inUse.map((d) => ({
          name: d.name,
          lastSeenAt: d.lastSeenAt.toISOString(),
        }));
        throw this.reject(
          LicenseStatus.DEVICE_LIMIT,
          rejection,
          { devices },
          deviceLimitMessage(
            customer.maxDevices,
            devices.map((d) => d.name),
          ),
        );
      }
    }

    if (customer.isTrial) {
      const owner = await trialOwner(tx, fingerprint);
      if (owner !== null && owner !== customer.id) {
        throw this.reject(LicenseStatus.TRIAL_USED_ON_DEVICE, rejection);
      }
    }

    if (license.sessionPolicy === SessionPolicy.REJECT_NEW) {
      const activeSince = new Date(
        now.getTime() - 2 * license.heartbeatIntervalMinutes * MINUTE_MS,
      );
      const activeElsewhere = await tx.clientSession.findFirst({
        where: {
          customerId: customer.id,
          endedAt: null,
          lastHeartbeatAt: { gte: activeSince },
          ...(device ? { deviceId: { not: device.id } } : {}),
        },
        select: { id: true },
      });
      if (activeElsewhere) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.SESSION_ACTIVE_ELSEWHERE);
      }
    }

    const deviceData = { name: event.deviceName, os: event.os, appVersion, lastSeenAt: now };
    const { id: deviceId } = device
      ? await tx.device.update({
          where: { id: device.id },
          data: { ...deviceData, revokedAt: null, revokedById: null },
          select: { id: true },
        })
      : await tx.device.create({
          data: {
            ...deviceData,
            customerId: customer.id,
            fingerprintHash: fingerprint,
            firstSeenAt: now,
          },
          select: { id: true },
        });
    if (customer.isTrial) {
      // Hai khách dùng thử khác nhau đăng nhập cùng máy song song: khóa dòng khách không chặn được,
      // khóa chính của `TrialDeviceUsage` chặn. Dòng đã có (của khách này thì thôi, của khách khác
      // thì từ chối và rollback toàn bộ).
      const { count } = await tx.trialDeviceUsage.createMany({
        data: [{ fingerprintHash: fingerprint, customerId: customer.id, firstUsedAt: now }],
        skipDuplicates: true,
      });
      if (count === 0 && (await trialOwner(tx, fingerprint)) !== customer.id) {
        throw this.reject(LicenseStatus.TRIAL_USED_ON_DEVICE, rejection);
      }
    }
    await tx.clientSession.updateMany({
      where: { customerId: customer.id, endedAt: null },
      data: { endedAt: now, endReason: SessionEndReason.KICKED_BY_NEW_LOGIN },
    });
    const sessionToken = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
    const session = await tx.clientSession.create({
      data: {
        customerId: customer.id,
        deviceId,
        tokenHash: hashSessionToken(sessionToken),
        startedAt: now,
        lastHeartbeatAt: now,
        ip: event.ip,
        appVersion,
      },
      select: { id: true },
    });
    await tx.customer.update({
      where: { id: customer.id },
      data: { lastLoginAt: now },
      select: { id: true },
    });
    await tx.$executeRaw`
      INSERT INTO "UsageDaily" ("customerId", "date", "sessions")
      VALUES (${customer.id}::uuid, ${vnDate(now)}::date, 1)
      ON CONFLICT ("customerId", "date")
      DO UPDATE SET "sessions" = "UsageDaily"."sessions" + 1`;
    await tx.loginEvent.create({
      data: { ...event, result: LoginResult.SUCCESS, reason: null, createdAt: now },
      select: { id: true },
    });

    const payload = buildLicensePayload({
      customer,
      session: { sessionId: session.id, deviceId, fingerprint },
      license,
      now,
      nonce,
      update,
      announcements,
    });
    return {
      sessionToken,
      mustChangePassword: customer.mustChangePassword,
      envelope: this.signer.sign(payload),
    };
  }

  /**
   * `POST /api/client/auth/change-password` (Story 3.6, FR-73, UX 4.8): khách của phiên tự đổi mật
   * khẩu, kể cả khi bị buộc đổi (route được miễn bước 5 của `ClientSessionGuard`). Không xét
   * `locked` / `deletedAt`: khách bị buộc đổi rồi bị khóa / xóa mềm đổi xong mới thấy màn hình khóa
   * qua check.
   * 1. Đọc hash và cờ của khách (ngoài transaction). Không bị buộc đổi: thiếu hoặc `''`
   *    `currentPassword` thì 400 `VALIDATION_ERROR` ở `currentPassword`; sai thì 400
   *    `INVALID_CURRENT_PASSWORD` (không phải 401, để phần mềm không coi là mất phiên). Bị buộc đổi:
   *    bỏ qua `currentPassword`. Mật khẩu mới trùng mật khẩu đang dùng (so chuỗi với mật khẩu hiện
   *    tại vừa kiểm, hoặc so với hash khi bị buộc đổi, để mật khẩu tạm của người bán không còn
   *    dùng được) thì 400 `VALIDATION_ERROR` ở `newPassword`.
   * 2. Băm mật khẩu mới ngoài transaction (Argon2 chậm, không giữ khóa).
   * 3. Transaction khóa dòng khách (`SELECT … FOR UPDATE`, cùng thứ tự với reset mật khẩu, login,
   *    check) rồi đọc phiên: phiên đã kết thúc (ví dụ reset mật khẩu xen giữa) thì 401 theo
   *    `endReason`; hash đã khác lần đọc ở bước 1 (request khác vừa đổi) thì 409 `CONFLICT`. Còn lại
   *    ghi hash mới, tắt `mustChangePassword` và nhật ký `CUSTOMER_PASSWORD_CHANGE` (actor null,
   *    `before` / `after` chỉ có `mustChangePassword`) trong cùng transaction.
   * Phiên hiện tại và phiên khác của khách giữ nguyên.
   */
  async changePassword(ctx: ClientSessionContext, input: ClientChangePasswordInput): Promise<void> {
    const current = await this.prisma.customer.findUniqueOrThrow({
      where: { id: ctx.customerId },
      select: { passwordHash: true, mustChangePassword: true },
    });
    if (!current.mustChangePassword) {
      if (!input.currentPassword) {
        throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
          fields: [{ field: 'currentPassword', message: CURRENT_PASSWORD_REQUIRED_MESSAGE }],
        });
      }
      if (!(await verifyPassword(current.passwordHash, input.currentPassword))) {
        throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.INVALID_CURRENT_PASSWORD);
      }
      if (input.newPassword === input.currentPassword) {
        throw samePasswordError();
      }
    } else if (await verifyPassword(current.passwordHash, input.newPassword)) {
      throw samePasswordError();
    }

    const passwordHash = await hashPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<PasswordRow[]>`
        SELECT "passwordHash", "mustChangePassword"
        FROM "Customer" WHERE "id" = ${ctx.customerId}::uuid FOR UPDATE`;
      const session = await tx.clientSession.findUnique({
        where: { id: ctx.sessionId },
        select: { endedAt: true, endReason: true },
      });
      if (!locked || !session || session.endedAt !== null) {
        throw new AppException(
          HttpStatus.UNAUTHORIZED,
          sessionEndedCode(session?.endReason ?? null),
        );
      }
      if (locked.passwordHash !== current.passwordHash) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT);
      }
      await tx.customer.update({
        where: { id: ctx.customerId },
        data: { passwordHash, mustChangePassword: false },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_PASSWORD_CHANGE,
          entityType: AuditEntityType.CUSTOMER,
          entityId: ctx.customerId,
          customerId: ctx.customerId,
          before: { mustChangePassword: locked.mustChangePassword },
          after: { mustChangePassword: false },
        },
        tx,
      );
    });
  }

  /**
   * `POST /api/client/auth/logout` (Story 3.6, FR-74): kết thúc phiên của request (`LOGOUT`,
   * `endedAt` = now) nếu còn mở. Một lệnh ghi có điều kiện `endedAt IS NULL`, không khóa khách:
   * phiên vừa kết thúc vì lý do khác (giữa guard và lệnh này) giữ nguyên `endReason`, vẫn 204.
   * Không ghi nhật ký (thao tác của phần mềm, Notes của epic).
   */
  async logout(ctx: ClientSessionContext): Promise<void> {
    await this.prisma.clientSession.updateMany({
      where: { id: ctx.sessionId, endedAt: null },
      data: { endedAt: this.clock.now(), endReason: SessionEndReason.LOGOUT },
    });
  }

  /** Lỗi 403 kèm envelope ký ở `details.envelope` (8.5); mã lỗi bằng `status` của envelope. */
  private reject(
    status: LicenseLoginRejectionStatus,
    input: LoginRejectionPayloadInput,
    details: Record<string, unknown> = {},
    message?: string,
  ): AppException {
    const envelope = this.signer.sign(buildLoginRejectionPayload(input, status));
    return new AppException(HttpStatus.FORBIDDEN, status, { ...details, envelope }, message);
  }
}

/** Khách đã dùng thử trên máy `fingerprint` (`TrialDeviceUsage`), `null` khi chưa có. */
async function trialOwner(
  tx: Prisma.TransactionClient,
  fingerprint: string,
): Promise<string | null> {
  const usage = await tx.trialDeviceUsage.findUnique({
    where: { fingerprintHash: fingerprint },
    select: { customerId: true },
  });
  return usage?.customerId ?? null;
}
