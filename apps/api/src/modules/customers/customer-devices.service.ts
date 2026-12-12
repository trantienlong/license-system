import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  type CustomerDeviceItem,
  type CustomerSessionItem,
  ErrorCode,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { parseUuid } from '../../common/validation/uuid';
import { type Prisma, SessionEndReason } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Cột của một thiết bị trả ra API (không có `fingerprintHash`, `revokedById`). */
const DEVICE_SELECT = {
  id: true,
  name: true,
  os: true,
  appVersion: true,
  firstSeenAt: true,
  lastSeenAt: true,
  revokedAt: true,
} as const satisfies Prisma.DeviceSelect;

/** Cột của một phiên đang mở trả ra API. Không bao giờ chọn `tokenHash`. */
const SESSION_SELECT = {
  id: true,
  ip: true,
  appVersion: true,
  startedAt: true,
  lastHeartbeatAt: true,
  device: { select: { id: true, name: true } },
} as const satisfies Prisma.ClientSessionSelect;

type DeviceRow = Prisma.DeviceGetPayload<{ select: typeof DEVICE_SELECT }>;
type SessionRow = Prisma.ClientSessionGetPayload<{ select: typeof SESSION_SELECT }>;

/** Ngoài phạm vi, đã xóa, không tồn tại, sai dạng, không thuộc khách: cùng một lỗi. */
function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

/** id của URL ở dạng chữ thường như trong DB. Không phải UUID thì 404 trước khi chạm DB. */
function parseId(raw: string): string {
  const id = parseUuid(raw);
  if (id === null) {
    throw notFound();
  }
  return id;
}

function toDeviceItem(row: DeviceRow): CustomerDeviceItem {
  return {
    id: row.id,
    name: row.name,
    os: row.os,
    appVersion: row.appVersion,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

function toSessionItem(row: SessionRow): CustomerSessionItem {
  return {
    id: row.id,
    deviceId: row.device.id,
    deviceName: row.device.name,
    ip: row.ip,
    appVersion: row.appVersion,
    startedAt: row.startedAt.toISOString(),
    lastHeartbeatAt: row.lastHeartbeatAt.toISOString(),
  };
}

/**
 * Thiết bị và phiên phần mềm của một khách trên web admin (Story 3.7, FR-24, FR-65). Mọi thao tác
 * theo phạm vi (`CustomerScopeService`): khách ngoài phạm vi, đã xóa mềm, không tồn tại, id sai
 * dạng, hoặc thiết bị / phiên không thuộc khách của đường dẫn: 404 `NOT_FOUND`, không ghi gì.
 *
 * Thao tác ghi khóa dòng khách (`SELECT … FOR UPDATE`) trước mọi lệnh khác, cùng thứ tự khóa với
 * đăng nhập, check / heartbeat và reset mật khẩu, nên xếp hàng với chúng và không deadlock. `now`
 * đọc sau khi có khóa. Máy đã gỡ, phiên đã kết thúc: không đổi gì, không ghi nhật ký lần hai.
 */
@Injectable()
export class CustomerDevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Mọi thiết bị của khách, kể cả đã gỡ: máy đang dùng trước, rồi lần cuối mới nhất trước. */
  async listDevices(rawId: string, user: AdminMe): Promise<CustomerDeviceItem[]> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    const rows = await this.prisma.device.findMany({
      where: { customerId: customer.id },
      select: DEVICE_SELECT,
      orderBy: [
        { revokedAt: { sort: 'desc', nulls: 'first' } },
        { lastSeenAt: 'desc' },
        { id: 'asc' },
      ],
    });
    return rows.map(toDeviceItem);
  }

  /** Các phiên đang mở của khách (phiên đã kết thúc thuộc Lịch sử đăng nhập), mới nhất trước. */
  async listSessions(rawId: string, user: AdminMe): Promise<CustomerSessionItem[]> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    const rows = await this.prisma.clientSession.findMany({
      where: { customerId: customer.id, endedAt: null },
      select: SESSION_SELECT,
      orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(toSessionItem);
  }

  /**
   * Gỡ máy (FR-65): đặt `revokedAt`, `revokedById` và kết thúc mọi phiên đang mở trên máy đó với
   * `DEVICE_REVOKED`, trong một transaction. Máy trả lại một suất: khách đăng nhập được từ máy khác
   * (Story 3.2). Máy đã gỡ: không đổi gì.
   */
  async revokeDevice(rawId: string, rawDeviceId: string, user: AdminMe): Promise<void> {
    const id = parseId(rawId);
    const deviceId = parseId(rawDeviceId);
    await this.prisma.$transaction(async (tx) => {
      await this.lockInScope(tx, user, id);
      const device = await tx.device.findFirst({
        where: { id: deviceId, customerId: id },
        select: { id: true, name: true, revokedAt: true },
      });
      if (!device) {
        throw notFound();
      }
      if (device.revokedAt !== null) {
        return;
      }
      const now = this.clock.now();
      await tx.device.update({
        where: { id: deviceId },
        data: { revokedAt: now, revokedById: user.id },
        select: { id: true },
      });
      const { count } = await tx.clientSession.updateMany({
        where: { deviceId, endedAt: null },
        data: { endedAt: now, endReason: SessionEndReason.DEVICE_REVOKED },
      });
      await this.audit.log(
        {
          action: AuditAction.DEVICE_REVOKE,
          entityType: AuditEntityType.DEVICE,
          entityId: deviceId,
          customerId: id,
          before: { name: device.name, revokedAt: null, revokedById: null },
          after: { name: device.name, revokedAt: now, revokedById: user.id, endedSessions: count },
        },
        tx,
      );
    });
  }

  /**
   * Đá một phiên đang mở (FR-65): kết thúc với `REVOKED_BY_ADMIN`; thiết bị của phiên giữ nguyên,
   * khách đăng nhập lại trên máy đó được. Phiên đã kết thúc: không đổi gì.
   */
  async revokeSession(rawId: string, rawSessionId: string, user: AdminMe): Promise<void> {
    const id = parseId(rawId);
    const sessionId = parseId(rawSessionId);
    await this.prisma.$transaction(async (tx) => {
      await this.lockInScope(tx, user, id);
      const session = await tx.clientSession.findFirst({
        where: { id: sessionId, customerId: id },
        select: { id: true, deviceId: true, endedAt: true },
      });
      if (!session) {
        throw notFound();
      }
      if (session.endedAt !== null) {
        return;
      }
      const now = this.clock.now();
      await tx.clientSession.update({
        where: { id: sessionId },
        data: { endedAt: now, endReason: SessionEndReason.REVOKED_BY_ADMIN },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: AuditAction.SESSION_REVOKE,
          entityType: AuditEntityType.CLIENT_SESSION,
          entityId: sessionId,
          customerId: id,
          before: { deviceId: session.deviceId, endedAt: null, endReason: null },
          after: {
            deviceId: session.deviceId,
            endedAt: now,
            endReason: SessionEndReason.REVOKED_BY_ADMIN,
          },
        },
        tx,
      );
    });
  }

  /**
   * Khóa dòng khách (`SELECT … FOR UPDATE`) rồi đọc lại trong phạm vi của `user`. Không có, đã xóa
   * mềm hoặc ngoài phạm vi thì 404 (transaction rollback, không ghi gì). Cùng mẫu với
   * `CustomersService` (hàm đó private và chọn cột chi tiết), giữ riêng ở đây để không sửa file
   * dùng chung.
   */
  private async lockInScope(
    tx: Prisma.TransactionClient,
    user: AdminMe,
    id: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const row = await tx.customer.findFirst({
      where: this.scope.customerWhere(user, { id }),
      select: { id: true },
    });
    if (!row) {
      throw notFound();
    }
  }
}
