import { Inject, Injectable } from '@nestjs/common';
import {
  AdminRole,
  CustomerStatusFilter,
  EXPORT_MAX_ROWS,
  type ExpiringList,
  type ExpiringQuery,
  type ExpiryCalendar,
  type ExpiryCalendarQuery,
  type ExpiryRange,
} from '@license-system/shared';
import type { Response } from 'express';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { startOfVnDate, vnMonthRange, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { customerStatusWhere } from '../customers/customer-status';
import {
  CUSTOMER_ADMIN_EXPORT_COLUMNS,
  CUSTOMER_ADMIN_ROW_SELECT,
  CUSTOMER_EXPORT_COLUMNS,
  CUSTOMER_ROW_SELECT,
  toCustomerListItem,
} from '../customers/customers.service';
import { ExportService, rowsInIdOrder } from '../exports/export.service';
import { SettingsService } from '../settings/settings.service';
import { toSafeNumber } from './revenue.service';

/** Một ngày của truy vấn lịch. `count(*)` của PostgreSQL là `bigint`. */
export interface ExpiryCalendarRawRow {
  /** `YYYY-MM-DD`, ngày theo giờ VN. */
  day: string;
  count: bigint | number;
}

/** Số ngày (sau hôm nay, theo giờ VN) của các tab "trong N ngày"; `warn`, `expired` theo trạng thái. */
const UPCOMING_DAYS = { today: 0, '7d': 7, '30d': 30 } as const;

/**
 * Còn hạn, chưa khóa, hết hạn trước 00:00 VN của ngày thứ `days + 1` sau hôm nay: hết hạn trong hôm
 * nay hoặc `days` ngày tới (như `customerStatusWhere(EXPIRING_SOON)` với `warnDays = days`).
 */
function upcomingWhere(now: Date, days: number): Prisma.CustomerWhereInput {
  return { locked: false, expiresAt: { gt: now, lt: vnStartOfDayAfter(now, days + 1) } };
}

/**
 * Điều kiện Prisma của một tab (Story 6.4, ngoài phạm vi): `warn`, `expired` dùng đúng điều kiện của
 * bộ lọc "Sắp hết hạn", "Hết hạn" của danh sách khách (số dòng bằng `counts` của `GET /customers`);
 * `today`, `7d`, `30d` là khách còn hạn, chưa khóa, hết hạn trong hôm nay / 7 / 30 ngày tới theo giờ
 * VN. Khách dùng thử được tính; khách bị khóa, chờ thanh toán (`expiresAt` null) không ở tab nào.
 * Không có điều kiện khách đã xóa: truyền làm `extra` của `CustomerScopeService.customerWhere`.
 */
export function expiringWhere(
  range: ExpiryRange,
  now: Date,
  warnDays: number,
): Prisma.CustomerWhereInput {
  switch (range) {
    case 'warn':
      return customerStatusWhere(CustomerStatusFilter.EXPIRING_SOON, now, warnDays);
    case 'expired':
      return customerStatusWhere(CustomerStatusFilter.EXPIRED, now, warnDays);
    case 'today':
    case '7d':
    case '30d':
      return upcomingWhere(now, UPCOMING_DAYS[range]);
  }
}

/**
 * Thứ tự của một tab: tab sắp hết hạn theo hạn gần nhất trước, tab `expired` theo hạn mới nhất trước
 * (vừa hết hạn lên đầu); cùng hạn thì theo mã (duy nhất). Mọi dòng của tab đều có hạn.
 */
export function expiringOrderBy(range: ExpiryRange): Prisma.CustomerOrderByWithRelationInput[] {
  return [{ expiresAt: range === 'expired' ? 'desc' : 'asc' }, { code: 'asc' }];
}

/**
 * Lịch hết hạn (Story 6.4, FR-105, architecture 7.1, 10). Phạm vi: STAFF chỉ khách mình phụ trách
 * (`staffId` bị bỏ qua), ADMIN mọi khách hoặc khách của `staffId` (`CustomerScopeService`); khách đã
 * xóa mềm không bao giờ được tính. Trạng thái, số ngày còn lại tính với `now` của `CLOCK` và
 * `license.warnDays`, dòng dựng như danh sách khách. Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class ExpiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly settings: SettingsService,
    private readonly exports: ExportService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `GET /stats/expiry-calendar`: số khách hết hạn theo từng ngày VN của `month` (SQL của architecture
   * mục 10), chỉ ngày có khách, tăng dần. Gồm cả khách bị khóa, để số của một ngày bằng số dòng của
   * `GET /customers?expiresFrom=<ngày>&expiresTo=<ngày>` cùng phạm vi.
   */
  async calendar(query: ExpiryCalendarQuery, user: ScopeUser): Promise<ExpiryCalendar> {
    const { gte, lt } = vnMonthRange(startOfVnDate(`${query.month}-01`));
    const ownerId = this.scope.customerOwnerId(user, query.staffId);
    // `to_char` trả chuỗi: `date` không bị đọc thành `Date` UTC.
    const rows = await this.prisma.$queryRaw<ExpiryCalendarRawRow[]>`
      SELECT to_char((c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day,
             count(*) AS count
      FROM "Customer" c
      WHERE c."deletedAt" IS NULL
        AND c."expiresAt" >= ${gte}
        AND c."expiresAt" < ${lt}
        AND (${ownerId}::uuid IS NULL OR c."ownerId" = ${ownerId}::uuid)
      GROUP BY 1
      ORDER BY 1`;
    return {
      month: query.month,
      days: rows.map((row) => ({ date: row.day, count: toSafeNumber(row.count) })),
    };
  }

  /**
   * `GET /stats/expiring`: một trang khách của tab `range` trong phạm vi, cùng `total`; trang và tổng
   * đọc trong một transaction để nhất quán.
   */
  async expiring(query: ExpiringQuery, user: ScopeUser): Promise<ExpiringList> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const isAdmin = user.role === AdminRole.ADMIN;
    const where = this.where(query, user, now, warnDays);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: expiringOrderBy(query.range),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: isAdmin ? CUSTOMER_ADMIN_ROW_SELECT : CUSTOMER_ROW_SELECT,
      }),
    ]);
    return {
      items: rows.map((row) => toCustomerListItem(row, now, warnDays)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * `GET /stats/expiring?format=xlsx` (Story 6.1): file `lich-het-han` của mọi khách của tab, cùng
   * phạm vi và thứ tự với JSON, không phân trang. Như `CustomersService.export`: chụp danh sách id
   * trước (tối đa `EXPORT_MAX_ROWS` + 1: vượt thì 413 trước khi gửi byte nào), rồi đọc chi tiết theo
   * lô trong phạm vi, dòng dựng với cùng `now` và `warnDays`. Cột như file `khach-hang`; STAFF không
   * có cột Người tạo, Người phụ trách.
   */
  async exportExpiring(query: ExpiringQuery, user: ScopeUser, res: Response): Promise<void> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const isAdmin = user.role === AdminRole.ADMIN;
    const snapshot = await this.prisma.customer.findMany({
      where: this.where(query, user, now, warnDays),
      orderBy: expiringOrderBy(query.range),
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    const select = isAdmin ? CUSTOMER_ADMIN_ROW_SELECT : CUSTOMER_ROW_SELECT;
    await this.exports.stream(res, {
      fileName: 'lich-het-han',
      sheetName: 'Lịch hết hạn',
      columns: isAdmin ? CUSTOMER_ADMIN_EXPORT_COLUMNS : CUSTOMER_EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id),
        async (chunk) => {
          const rows = await this.prisma.customer.findMany({
            where: this.scope.customerWhere(user, { id: { in: chunk } }),
            select,
          });
          return rows.map((row) => toCustomerListItem(row, now, warnDays));
        },
        (item) => item.id,
      ),
    });
  }

  /** Khách của tab trong phạm vi, thu hẹp theo người phụ trách (`staffId` chỉ có tác dụng với ADMIN). */
  private where(
    query: ExpiringQuery,
    user: ScopeUser,
    now: Date,
    warnDays: number,
  ): Prisma.CustomerWhereInput {
    const ownerId = this.scope.customerOwnerId(user, query.staffId);
    return this.scope.customerWhere(user, {
      AND: [ownerId === null ? {} : { ownerId }, expiringWhere(query.range, now, warnDays)],
    });
  }
}
