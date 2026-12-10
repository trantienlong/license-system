import { Injectable } from '@nestjs/common';
import type { AuditActor, AuditLogItem, AuditLogQuery, Paginated } from '@license-system/shared';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { AuditLog, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const ACTOR_SELECT = { id: true, username: true, fullName: true } as const;

const actorCollator = new Intl.Collator('vi');

function compareActors(a: AuditActor, b: AuditActor): number {
  return (
    actorCollator.compare(a.fullName, b.fullName) || actorCollator.compare(a.username, b.username)
  );
}

/**
 * Query của `list`: query của `GET /audit-logs` cộng `customerId` (chỉ dòng của một khách, cho
 * `GET /customers/:id/audit`; API `/audit-logs` không nhận khóa này).
 */
export type AuditLogListQuery = AuditLogQuery & { customerId?: string };

/** Điều kiện lọc. `from`, `to` là ngày VN, tính cả hai đầu: `[đầu ngày from, đầu ngày sau to)`. */
export function auditLogWhere(
  query: Pick<
    AuditLogListQuery,
    'actorId' | 'action' | 'entityType' | 'from' | 'to' | 'customerId'
  >,
): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  if (query.customerId) where.customerId = query.customerId;
  if (query.actorId) where.actorId = query.actorId;
  if (query.action) where.action = query.action;
  if (query.entityType) where.entityType = query.entityType;
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from && { gte: startOfVnDate(query.from) }),
      ...(query.to && { lt: vnStartOfDayAfter(startOfVnDate(query.to), 1) }),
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
  async list(query: AuditLogListQuery): Promise<Paginated<AuditLogItem>> {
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
