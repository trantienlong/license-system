import { Injectable } from '@nestjs/common';
import {
  type CustomerLoginsQuery,
  EXPORT_MAX_ROWS,
  LOGIN_RESULT_LABELS,
  type LoginDayRow,
  type LoginEventItem,
  type LoginResult,
  type LoginStats,
  type LoginStatsQuery,
  type Paginated,
  loginCustomerName,
  loginReasonLabel,
  statsPeriods,
} from '@license-system/shared';
import type { Response } from 'express';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import { toSafeNumber } from './revenue.service';

/** Một ngày (giờ VN) của chuỗi thành công / thất bại. `count` của PostgreSQL là `bigint`. */
export interface LoginDayRawRow {
  /** `YYYY-MM-DD` (ngày VN, đọc bằng `to_char`). */
  day: string;
  success: bigint | number;
  failed: bigint | number;
}

/** Một lượt đăng nhập đọc bằng SQL thô (`LoginEvent LEFT JOIN "Customer"`). */
export interface LoginEventRawRow {
  id: bigint;
  createdAt: Date;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  usernameAttempted: string;
  result: LoginResult;
  reason: string | null;
  ip: string | null;
  deviceName: string | null;
  os: string | null;
  appVersion: string | null;
}

/** Số dòng khớp điều kiện. */
interface LoginCountRawRow {
  total: bigint | number;
}

/** Bộ lọc của mọi truy vấn lượt đăng nhập (chuỗi, đếm, trang, file). */
export interface LoginFilters {
  /** Khoảng ngày VN theo `createdAt`, tính cả hai đầu; không có thì mọi lúc. */
  range?: { from: string; to: string };
  customerId?: string;
  /** Người phụ trách của khách (chỉ ADMIN; bỏ qua với vai trò khác). */
  staffId?: string;
  result?: LoginResult;
  reason?: string;
}

/** Bảng và alias cố định: `e` là lượt, `c` là khách (null khi lượt không có khách). */
const FROM = Prisma.sql`"LoginEvent" e LEFT JOIN "Customer" c ON c.id = e."customerId"`;

/** Cột của một `LoginEventRawRow`. */
const ITEM_COLUMNS = Prisma.sql`e.id, e."createdAt", e."customerId",
  c.code AS "customerCode", c."fullName" AS "customerName", e."usernameAttempted",
  e.result::text AS result, e.reason, e.ip, e."deviceName", e.os, e."appVersion"`;

/** Mới nhất trước; cùng thời điểm thì `id` giảm dần. */
const ORDER_BY = Prisma.sql`e."createdAt" DESC, e.id DESC`;

/**
 * Mỗi ngày của `[from, to]` đúng một dòng, tăng dần (ngày không có lượt là 0 / 0). Ngày nằm ngoài
 * khoảng thì ném lỗi thay vì bỏ qua (SQL đã lọc theo khoảng).
 */
export function buildLoginDays(
  range: { from: string; to: string },
  raw: readonly LoginDayRawRow[],
): LoginDayRow[] {
  const { from, to } = range;
  const days = statsPeriods(from, to, 'day').map((period): LoginDayRow => ({
    period,
    success: 0,
    failed: 0,
  }));
  const dayByPeriod = new Map(days.map((row) => [row.period, row]));
  for (const item of raw) {
    const row = dayByPeriod.get(item.day);
    if (!row) {
      throw new Error(`Ngày ${item.day} nằm ngoài khoảng ${from} – ${to}`);
    }
    row.success = toSafeNumber(row.success + toSafeNumber(item.success));
    row.failed = toSafeNumber(row.failed + toSafeNumber(item.failed));
  }
  return days;
}

/** Dòng SQL sang phản hồi: `id` (BigInt) dạng chuỗi, `createdAt` ISO 8601 (UTC). */
export function toLoginEventItem(row: LoginEventRawRow): LoginEventItem {
  return {
    id: row.id.toString(),
    createdAt: row.createdAt.toISOString(),
    customerId: row.customerId,
    customerCode: row.customerCode,
    customerName: row.customerName,
    usernameAttempted: row.usernameAttempted,
    result: row.result,
    reason: row.reason,
    ip: row.ip,
    deviceName: row.deviceName,
    os: row.os,
    appVersion: row.appVersion,
  };
}

/** Cột của file `dang-nhap` (cột của bảng trên trang Đăng nhập). */
const EXPORT_COLUMNS: readonly ExportColumn<LoginEventItem>[] = [
  { header: 'Thời gian', width: 18, type: 'datetime', value: (item) => new Date(item.createdAt) },
  { header: 'Mã khách', width: 12, value: (item) => item.customerCode },
  { header: 'Khách', width: 28, value: (item) => loginCustomerName(item) },
  { header: 'Kết quả', width: 12, value: (item) => LOGIN_RESULT_LABELS[item.result] },
  { header: 'Lý do', width: 40, value: (item) => loginReasonLabel(item.reason) },
  { header: 'IP', width: 18, value: (item) => item.ip },
  { header: 'Thiết bị', width: 24, value: (item) => item.deviceName },
  { header: 'Hệ điều hành', width: 18, value: (item) => item.os },
  { header: 'Phiên bản', width: 12, value: (item) => item.appVersion },
];

/** Bộ lọc của `GET /stats/logins` (JSON và file cùng một bộ). */
function statsFilters(query: LoginStatsQuery): LoginFilters {
  return {
    range: { from: query.from, to: query.to },
    customerId: query.customerId,
    staffId: query.staffId,
    result: query.result,
    reason: query.reason,
  };
}

/**
 * Thống kê đăng nhập phần mềm (Story 6.6, FR-24, FR-102). Đọc `LoginEvent` mà Story 3.2 ghi; bảng
 * chưa có quan hệ Prisma tới `Customer` nên đọc bằng SQL thô có tham số `LEFT JOIN "Customer"`.
 * Phạm vi: lượt có khách chỉ thấy khi khách trong phạm vi (`customerScopeSql`: chưa xóa mềm, đúng
 * người phụ trách); lượt không có khách (sai username) chỉ ADMIN không lọc nhân viên thấy
 * (`seesUnknownCustomer`). Chuỗi, bảng, số đếm và file dùng cùng một điều kiện. Chỉ đọc: không ghi
 * nhật ký.
 */
@Injectable()
export class LoginsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly exports: ExportService,
  ) {}

  /**
   * Điều kiện `WHERE` (alias `e`, `c` của `FROM`) cho phạm vi của `user` và mọi bộ lọc. `customerId`
   * ngoài phạm vi chỉ cho kết quả rỗng. Mọi giá trị là tham số.
   */
  private where(user: ScopeUser, filters: LoginFilters): Prisma.Sql {
    const scope = this.scope.customerScopeSql(user, filters.staffId);
    const parts: Prisma.Sql[] = [
      this.scope.seesUnknownCustomer(user, filters.staffId)
        ? Prisma.sql`((c.id IS NOT NULL AND ${scope}) OR e."customerId" IS NULL)`
        : Prisma.sql`(c.id IS NOT NULL AND ${scope})`,
    ];
    if (filters.range) {
      // `[00:00 VN của from, 00:00 VN của ngày sau to)`.
      const gte = startOfVnDate(filters.range.from);
      const lt = vnStartOfDayAfter(startOfVnDate(filters.range.to), 1);
      parts.push(Prisma.sql`e."createdAt" >= ${gte} AND e."createdAt" < ${lt}`);
    }
    if (filters.customerId !== undefined) {
      parts.push(Prisma.sql`e."customerId" = ${filters.customerId}::uuid`);
    }
    if (filters.result !== undefined) {
      parts.push(Prisma.sql`e.result = ${filters.result}::"LoginResult"`);
    }
    if (filters.reason !== undefined) {
      parts.push(Prisma.sql`e.reason = ${filters.reason}`);
    }
    return Prisma.join(parts, ' AND ');
  }

  /**
   * `GET /stats/logins`: chuỗi thành công / thất bại theo ngày VN của `[from, to]` và một trang lượt
   * khớp bộ lọc (mới nhất trước). Ba truy vấn song song, cùng điều kiện.
   */
  async stats(query: LoginStatsQuery, user: ScopeUser): Promise<LoginStats> {
    const where = this.where(user, statsFilters(query));
    const [days, page] = await Promise.all([
      this.prisma.$queryRaw<LoginDayRawRow[]>`
        SELECT to_char(e."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
               count(*) FILTER (WHERE e.result = 'SUCCESS') AS success,
               count(*) FILTER (WHERE e.result = 'FAILED') AS failed
        FROM ${FROM}
        WHERE ${where}
        GROUP BY 1`,
      this.page(where, query),
    ]);
    return { from: query.from, to: query.to, days: buildLoginDays(query, days), ...page };
  }

  /**
   * `GET /stats/logins?format=xlsx`: file `dang-nhap` của mọi lượt khớp bộ lọc (không phân trang),
   * cùng điều kiện với JSON.
   */
  async exportStats(query: LoginStatsQuery, user: ScopeUser, res: Response): Promise<void> {
    await this.export(this.where(user, statsFilters(query)), res);
  }

  /**
   * `GET /customers/:id/logins` (tab Lịch sử đăng nhập, FR-24): một trang lượt của khách, mới nhất
   * trước, lọc `result`. Khách ngoài phạm vi, đã xóa, không tồn tại, id sai dạng: 404 `NOT_FOUND`.
   */
  async customerLogins(
    user: ScopeUser,
    rawId: string,
    query: CustomerLoginsQuery,
  ): Promise<Paginated<LoginEventItem>> {
    const where = await this.customerWhere(user, rawId, query);
    return this.page(where, query);
  }

  /** `GET /customers/:id/logins?format=xlsx`: file `dang-nhap` của mọi lượt của khách khớp `result`. */
  async exportCustomerLogins(
    user: ScopeUser,
    rawId: string,
    query: CustomerLoginsQuery,
    res: Response,
  ): Promise<void> {
    const where = await this.customerWhere(user, rawId, query);
    await this.export(where, res);
  }

  /** Khách trong phạm vi (không thì 404) rồi điều kiện của lượt của khách: không khoảng, không `staffId`. */
  private async customerWhere(
    user: ScopeUser,
    rawId: string,
    query: CustomerLoginsQuery,
  ): Promise<Prisma.Sql> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    return this.where(user, { customerId: customer.id, result: query.result });
  }

  /** Số dòng khớp `where` và trang `page` của chúng, mới nhất trước. */
  private async page(
    where: Prisma.Sql,
    paging: { page: number; pageSize: number },
  ): Promise<Paginated<LoginEventItem>> {
    const { page, pageSize } = paging;
    const [count, rows] = await Promise.all([
      this.prisma.$queryRaw<LoginCountRawRow[]>`
        SELECT count(*) AS total
        FROM ${FROM}
        WHERE ${where}`,
      this.prisma.$queryRaw<LoginEventRawRow[]>`
        SELECT ${ITEM_COLUMNS}
        FROM ${FROM}
        WHERE ${where}
        ORDER BY ${ORDER_BY}
        LIMIT ${pageSize}::int OFFSET ${(page - 1) * pageSize}::bigint`,
    ]);
    return {
      items: rows.map(toLoginEventItem),
      total: toSafeNumber(count[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  /**
   * File `dang-nhap` (Story 6.1): chụp id của mọi dòng khớp `where` (tối đa `EXPORT_MAX_ROWS` + 1:
   * vượt thì 413 trước khi gửi byte nào), rồi đọc chi tiết theo lô với cùng điều kiện (dòng ra khỏi
   * phạm vi trong lúc xuất bị bỏ). `id` dạng chuỗi.
   */
  private async export(where: Prisma.Sql, res: Response): Promise<void> {
    const snapshot = await this.prisma.$queryRaw<{ id: bigint }[]>`
      SELECT e.id
      FROM ${FROM}
      WHERE ${where}
      ORDER BY ${ORDER_BY}
      LIMIT ${EXPORT_MAX_ROWS + 1}::int`;
    this.exports.assertWithinLimit(snapshot.length);
    await this.exports.stream(res, {
      fileName: 'dang-nhap',
      sheetName: 'Đăng nhập',
      columns: EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id.toString()),
        async (chunk) => {
          const rows = await this.prisma.$queryRaw<LoginEventRawRow[]>`
            SELECT ${ITEM_COLUMNS}
            FROM ${FROM}
            WHERE ${where}
              AND e.id IN (${Prisma.join(chunk.map((id) => Prisma.sql`${id}::bigint`))})`;
          return rows.map(toLoginEventItem);
        },
        (item) => item.id,
      ),
    });
  }
}
