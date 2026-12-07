import { Injectable } from '@nestjs/common';
import type { AuditActor, AuditLogItem, AuditLogQuery, Paginated } from '@license-system/shared';
import { DateTime } from 'luxon';
import type { AuditLog, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Zone nghiệp vụ (AGENTS.md quy tắc 5). Story 2.1 gom các helper ngày VN vào `common/time/vnTime.ts`. */
const VN_ZONE = 'Asia/Ho_Chi_Minh';

/** Đầu ngày `YYYY-MM-DD` theo giờ VN (00:00 VN = 17:00 UTC hôm trước). */
function startOfVnDay(date: string): Date {
  return DateTime.fromISO(date, { zone: VN_ZONE }).startOf('day').toJSDate();
}

/** Đầu ngày VN kế tiếp của `YYYY-MM-DD`: mốc loại trừ (`<`) của ngày đó. */
function startOfNextVnDay(date: string): Date {
  return DateTime.fromISO(date, { zone: VN_ZONE }).plus({ days: 1 }).startOf('day').toJSDate();
}

const ACTOR_SELECT = { id: true, username: true, fullName: true } as const;

const actorCollator = new Intl.Collator('vi');

function compareActors(a: AuditActor, b: AuditActor): number {
  return (
    actorCollator.compare(a.fullName, b.fullName) || actorCollator.compare(a.username, b.username)
  );
}

/** Điều kiện lọc. `from`, `to` là ngày VN, tính cả hai đầu: `[đầu ngày from, đầu ngày sau to)`. */
export function auditLogWhere(
  query: Pick<AuditLogQuery, 'actorId' | 'action' | 'entityType' | 'from' | 'to'>,
): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  if (query.actorId) where.actorId = query.actorId;
  if (query.action) where.action = query.action;
  if (query.entityType) where.entityType = query.entityType;
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from && { gte: startOfVnDay(query.from) }),
      ...(query.to && { lt: startOfNextVnDay(query.to) }),
    };
  }
  return where;
}

function toItem(row: AuditLog, actors: ReadonlyMap<string, AuditActor>): AuditLogItem {
  return {
    id: row.id.toString(),
    createdAt: row.createdAt.toISOString(),
    actorId: row.actorId,
    actorRole: row.actorRole,
    actor: row.actorId === null ? null : (actors.get(row.actorId) ?? null),
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    customerId: row.customerId,
    before: row.before,
    after: row.after,
    ip: row.ip,
    userAgent: row.userAgent,
  };
}

/** Đọc nhật ký thao tác (FR-121). Chỉ đọc: không có hàm sửa hay xóa (FR-122). */
@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Trang nhật ký khớp bộ lọc, mới nhất trước (`createdAt` rồi `id` giảm dần). */
  async list(query: AuditLogQuery): Promise<Paginated<AuditLogItem>> {
    const where = auditLogWhere(query);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const actors = await this.actorsById(rows.map((row) => row.actorId));
    return {
      items: rows.map((row) => toItem(row, actors)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * Người đã có dòng trong nhật ký (nguồn cho ô lọc "Người thực hiện"), kể cả user đã xóa mềm,
   * sắp theo họ tên. User đã bị xóa hẳn không còn tên nên không có trong danh sách.
   */
  async actors(): Promise<AuditActor[]> {
    const groups = await this.prisma.auditLog.groupBy({
      by: ['actorId'],
      where: { actorId: { not: null } },
    });
    const ids = groups.flatMap((group) => (group.actorId === null ? [] : [group.actorId]));
    if (ids.length === 0) {
      return [];
    }
    const users = await this.prisma.adminUser.findMany({
      where: { id: { in: ids } },
      select: ACTOR_SELECT,
    });
    return users.sort(compareActors);
  }

  /** Tên của các actor trong trang, đọc bằng một truy vấn (không có relation AuditLog → AdminUser). */
  private async actorsById(ids: readonly (string | null)[]): Promise<Map<string, AuditActor>> {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))];
    if (unique.length === 0) {
      return new Map();
    }
    const users = await this.prisma.adminUser.findMany({
      where: { id: { in: unique } },
      select: ACTOR_SELECT,
    });
    return new Map(users.map((user) => [user.id, user]));
  }
}
