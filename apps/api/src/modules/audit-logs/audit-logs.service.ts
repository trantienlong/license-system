import { Injectable } from '@nestjs/common';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_TYPE_LABELS,
  type AuditActor,
  type AuditLogItem,
  type AuditLogQuery,
  EXPORT_MAX_ROWS,
  type Paginated,
  auditActorText,
} from '@license-system/shared';
import type { Response } from 'express';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { AuditLog, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';

const ACTOR_SELECT = { id: true, username: true, fullName: true } as const;

const actorCollator = new Intl.Collator('vi');

function compareActors(a: AuditActor, b: AuditActor): number {
  return (
    actorCollator.compare(a.fullName, b.fullName) || actorCollator.compare(a.username, b.username)
  );
}

/** Mới nhất trước; cùng thời điểm thì `id` giảm dần. */
const ORDER_BY: Prisma.AuditLogOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];

/** Bộ lọc của `export`: như `list`, không có phân trang. */
type AuditLogFilters = Pick<
  AuditLogListQuery,
  'actorId' | 'action' | 'entityType' | 'from' | 'to' | 'customerId'
>;

/** Nhãn của mã có trong danh sách hằng số; mã lạ (dòng cũ có mã đã bỏ) giữ nguyên. */
function labelOf(labels: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(labels, code) ? (labels[code] ?? code) : code;
}

/** JSON của trường trước / sau; null khi không có. */
function jsonText(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

/** Cột của file `nhat-ky` (cột của trang Nhật ký, trước / sau dạng JSON). */
const EXPORT_COLUMNS: readonly ExportColumn<AuditLogItem>[] = [
  { header: 'ID', width: 10, value: (item) => item.id },
  { header: 'Thời gian', width: 18, type: 'datetime', value: (item) => new Date(item.createdAt) },
  { header: 'Người thực hiện', width: 28, value: (item) => auditActorText(item) },
  { header: 'Hành động', width: 28, value: (item) => labelOf(AUDIT_ACTION_LABELS, item.action) },
  {
    header: 'Đối tượng',
    width: 16,
    value: (item) => labelOf(AUDIT_ENTITY_TYPE_LABELS, item.entityType),
  },
  { header: 'Mã đối tượng', width: 38, value: (item) => item.entityId },
  { header: 'IP', width: 16, value: (item) => item.ip },
  { header: 'Trước', width: 40, value: (item) => jsonText(item.before) },
  { header: 'Sau', width: 40, value: (item) => jsonText(item.after) },
];

/**
 * Query của `list`: query của `GET /audit-logs` cộng `customerId` (chỉ dòng của một khách, cho
 * `GET /customers/:id/audit`; API `/audit-logs` không nhận khóa này).
 */
export type AuditLogListQuery = AuditLogQuery & { customerId?: string };

/** Điều kiện lọc. `from`, `to` là ngày VN, tính cả hai đầu: `[đầu ngày from, đầu ngày sau to)`. */
export function auditLogWhere(query: AuditLogFilters): Prisma.AuditLogWhereInput {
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

/**
 * Đọc nhật ký thao tác (FR-121). Chỉ đọc: không có hàm sửa hay xóa (FR-122). Xuất Excel (Story 6.1)
 * qua `ExportService`.
 */
@Injectable()
export class AuditLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly exports: ExportService,
  ) {}

  /** Trang nhật ký khớp bộ lọc, mới nhất trước (`createdAt` rồi `id` giảm dần). */
  async list(query: AuditLogListQuery): Promise<Paginated<AuditLogItem>> {
    const where = auditLogWhere(query);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: ORDER_BY,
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
   * File `nhat-ky` (Story 6.1, FR-121) của mọi dòng khớp bộ lọc, mới nhất trước: `GET
   * /audit-logs?format=xlsx` (chỉ ADMIN) và `GET /customers/:id/audit?format=xlsx` (`customerId`,
   * phạm vi đã kiểm ở `CustomersService`). Chụp danh sách id (tối đa `EXPORT_MAX_ROWS` + 1: vượt thì
   * 413 trước khi gửi byte nào), rồi đọc chi tiết và tên người thực hiện theo lô; `id` ghi dạng chuỗi.
   */
  async export(query: AuditLogFilters, res: Response): Promise<void> {
    const snapshot = await this.prisma.auditLog.findMany({
      where: auditLogWhere(query),
      orderBy: ORDER_BY,
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    await this.exports.stream(res, {
      fileName: 'nhat-ky',
      sheetName: 'Nhật ký',
      columns: EXPORT_COLUMNS,
      // id của dòng là chuỗi (như `AuditLogItem.id`), đổi lại BigInt khi truy vấn.
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id.toString()),
        async (chunk) => {
          const rows = await this.prisma.auditLog.findMany({
            where: { id: { in: chunk.map((id) => BigInt(id)) } },
          });
          const actors = await this.actorsById(rows.map((row) => row.actorId));
          return rows.map((row) => toItem(row, actors));
        },
        (item) => item.id,
      ),
    });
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
