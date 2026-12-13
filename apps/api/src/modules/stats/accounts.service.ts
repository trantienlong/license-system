import { Injectable } from '@nestjs/common';
import {
  type AccountSort,
  type AccountSortField,
  type AccountStatsItem,
  type AccountStatsQuery,
  EXPORT_MAX_ROWS,
  type Paginated,
  minutesToHours,
} from '@license-system/shared';
import type { Response } from 'express';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService } from '../exports/export.service';
import { toSafeNumber } from './revenue.service';

/**
 * Một khách đọc bằng SQL thô (`accountsSql`). `sum` / `count` của PostgreSQL là `bigint`; cột ngày
 * `timestamptz` là `Date` hoặc null.
 */
export interface AccountRawRow {
  id: string;
  code: string;
  fullName: string;
  firstActivatedAt: Date | null;
  expiresAt: Date | null;
  lastSeenAt: Date | null;
  totalPaid: bigint | number;
  renewals: bigint | number;
  usageMinutes: bigint | number;
  loginCount: bigint | number;
}

/** Số khách khớp phạm vi. */
interface AccountCountRawRow {
  total: bigint | number;
}

/**
 * Biểu thức `ORDER BY` cố định của từng cột (alias `c` là khách, `o` là tổng đơn hoàn tất, `u` là tổng
 * `UsageDaily`). Không có chuỗi nào từ người dùng: `sort` đã được Zod giới hạn trong `ACCOUNT_SORTS`.
 */
const SORT_EXPR: Readonly<Record<AccountSortField, Prisma.Sql>> = {
  code: Prisma.sql`c.code`,
  fullName: Prisma.sql`c."fullName"`,
  totalPaid: Prisma.sql`coalesce(o."totalPaid", 0)`,
  renewals: Prisma.sql`coalesce(o.renewals, 0)`,
  firstActivatedAt: Prisma.sql`c."firstActivatedAt"`,
  expiresAt: Prisma.sql`c."expiresAt"`,
  usageMinutes: Prisma.sql`coalesce(u.minutes, 0)`,
  loginCount: Prisma.sql`coalesce(u.sessions, 0)`,
  lastSeenAt: Prisma.sql`c."lastSeenAt"`,
};

const ASC = Prisma.sql`ASC`;
const DESC = Prisma.sql`DESC`;

/** Cột và chiều của `sort` (`cột:chiều`). */
function parseSort(sort: AccountSort): { field: AccountSortField; dir: 'asc' | 'desc' } {
  const [field, dir] = sort.split(':') as [AccountSortField, 'asc' | 'desc'];
  return { field, dir };
}

/**
 * Câu SQL của bảng Tài khoản (Story 6.7, FR-103): mỗi khách trong `scope` (điều kiện trên alias `c`
 * của `CustomerScopeService.customerScopeSql`) một dòng, ghép tổng đơn `COMPLETED` (Σ
 * `amountReceived`, số đơn `RENEWAL`; ai được tính doanh số cũng vậy) và tổng `UsageDaily` (Σ phút, Σ
 * phiên) theo `customerId`. Sắp theo `sort`, ngày trống luôn cuối (`NULLS LAST` cả hai chiều), cùng
 * giá trị thì theo mã tăng dần; rồi `LIMIT` / `OFFSET`. Mọi giá trị là tham số.
 */
export function accountsSql(
  scope: Prisma.Sql,
  sort: AccountSort,
  limit: number,
  offset: number,
): Prisma.Sql {
  const { field, dir } = parseSort(sort);
  return Prisma.sql`
    SELECT c.id, c.code, c."fullName", c."firstActivatedAt", c."expiresAt", c."lastSeenAt",
           coalesce(o."totalPaid", 0) AS "totalPaid", coalesce(o.renewals, 0) AS renewals,
           coalesce(u.minutes, 0) AS "usageMinutes", coalesce(u.sessions, 0) AS "loginCount"
    FROM "Customer" c
    LEFT JOIN (
      SELECT o."customerId", sum(o."amountReceived") AS "totalPaid",
             count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals
      FROM "Order" o
      WHERE o.status = 'COMPLETED'
      GROUP BY o."customerId"
    ) o ON o."customerId" = c.id
    LEFT JOIN (
      SELECT u."customerId", sum(u.minutes) AS minutes, sum(u.sessions) AS sessions
      FROM "UsageDaily" u
      GROUP BY u."customerId"
    ) u ON u."customerId" = c.id
    WHERE ${scope}
    ORDER BY ${SORT_EXPR[field]} ${dir === 'asc' ? ASC : DESC} NULLS LAST, c.code ASC
    LIMIT ${limit}::int OFFSET ${offset}::bigint`;
}

/** Dòng SQL sang phản hồi: số `bigint` qua `toSafeNumber`, ngày ISO 8601 (UTC) hoặc null. */
export function toAccountStatsItem(row: AccountRawRow): AccountStatsItem {
  return {
    customerId: row.id,
    code: row.code,
    fullName: row.fullName,
    totalPaid: toSafeNumber(row.totalPaid),
    renewals: toSafeNumber(row.renewals),
    firstActivatedAt: row.firstActivatedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    usageMinutes: toSafeNumber(row.usageMinutes),
    loginCount: toSafeNumber(row.loginCount),
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  };
}

function dateOrNull(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

/** Cột của file `tai-khoan` (cột của bảng trên trang Tài khoản). */
const EXPORT_COLUMNS: readonly ExportColumn<AccountStatsItem>[] = [
  { header: 'Mã', width: 12, value: (item) => item.code },
  { header: 'Họ tên', width: 28, value: (item) => item.fullName },
  { header: 'Tổng đã trả', width: 16, type: 'money', value: (item) => item.totalPaid },
  { header: 'Số lần gia hạn', width: 16, type: 'int', value: (item) => item.renewals },
  {
    header: 'Kích hoạt đầu',
    width: 18,
    type: 'datetime',
    value: (item) => dateOrNull(item.firstActivatedAt),
  },
  { header: 'Hết hạn', width: 18, type: 'datetime', value: (item) => dateOrNull(item.expiresAt) },
  {
    header: 'Tổng giờ dùng',
    width: 14,
    type: 'decimal',
    value: (item) => minutesToHours(item.usageMinutes),
  },
  { header: 'Số lần đăng nhập', width: 18, type: 'int', value: (item) => item.loginCount },
  {
    header: 'Lần cuối online',
    width: 18,
    type: 'datetime',
    value: (item) => dateOrNull(item.lastSeenAt),
  },
];

async function* accountFileRows(
  items: readonly AccountStatsItem[],
): AsyncGenerator<AccountStatsItem> {
  for (const item of items) {
    yield item;
  }
}

/**
 * Thống kê theo tài khoản (Story 6.7, FR-103, NFR-02): mỗi khách trong phạm vi một dòng với tổng đã
 * trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online; số
 * cộng dồn từ trước tới nay. Đọc tổng có sẵn (`Order`, `UsageDaily` mà Story 2.9, 3.2, 3.3 ghi) bằng
 * SQL thô có tham số (`UsageDaily` không có quan hệ Prisma). Phạm vi theo người phụ trách hiện tại
 * (`CustomerScopeService.customerScopeSql`: chưa xóa mềm; ADMIN lọc `staffId` nếu có, vai trò khác
 * luôn là chính mình). Bảng, `total` và file cùng một điều kiện. Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly exports: ExportService,
  ) {}

  /** `GET /stats/accounts`: số khách trong phạm vi và trang `page` theo `sort`, song song. */
  async accounts(query: AccountStatsQuery, user: ScopeUser): Promise<Paginated<AccountStatsItem>> {
    const { page, pageSize, sort } = query;
    const scope = this.scope.customerScopeSql(user, query.staffId);
    const [count, rows] = await Promise.all([
      this.prisma.$queryRaw<AccountCountRawRow[]>`
        SELECT count(*) AS total
        FROM "Customer" c
        WHERE ${scope}`,
      this.prisma.$queryRaw<AccountRawRow[]>(
        accountsSql(scope, sort, pageSize, (page - 1) * pageSize),
      ),
    ]);
    return {
      items: rows.map(toAccountStatsItem),
      total: toSafeNumber(count[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  /**
   * `GET /stats/accounts?format=xlsx`: file `tai-khoan` của mọi khách trong phạm vi theo `sort` (bỏ
   * qua `page`, `pageSize`), cùng câu SQL với JSON. Đọc tối đa `EXPORT_MAX_ROWS` + 1 dòng: vượt thì 413
   * `EXPORT_TOO_LARGE` trước khi gửi byte nào.
   */
  async exportAccounts(query: AccountStatsQuery, user: ScopeUser, res: Response): Promise<void> {
    const scope = this.scope.customerScopeSql(user, query.staffId);
    const rows = await this.prisma.$queryRaw<AccountRawRow[]>(
      accountsSql(scope, query.sort, EXPORT_MAX_ROWS + 1, 0),
    );
    this.exports.assertWithinLimit(rows.length);
    await this.exports.stream(res, {
      fileName: 'tai-khoan',
      sheetName: 'Tài khoản',
      columns: EXPORT_COLUMNS,
      rowsIterator: accountFileRows(rows.map(toAccountStatsItem)),
    });
  }
}
