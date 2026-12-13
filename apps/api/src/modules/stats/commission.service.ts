import { Injectable } from '@nestjs/common';
import {
  type CommissionQuery,
  type CommissionRow,
  type CommissionStats,
  type CommissionTotals,
  commissionStaffLabel,
  formatCommissionRates,
} from '@license-system/shared';
import type { Response } from 'express';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService } from '../exports/export.service';
import { toSafeNumber } from './revenue.service';

/**
 * Một người được tính doanh số của truy vấn hoa hồng. `count` / `sum` / `floor(…)::bigint` của
 * PostgreSQL là `bigint`; tỉ lệ là chuỗi của `numeric` (ví dụ `"12.50"`).
 */
export interface CommissionRawRow {
  staffId: string;
  /** Rỗng khi không còn bản ghi `AdminUser`. */
  fullName: string;
  deleted: boolean;
  orders: bigint | number;
  revenue: bigint | number;
  /** Tỉ lệ (%) đã chốt trên đơn, không trùng, tăng dần, dạng chuỗi `numeric`. */
  rates: readonly string[];
  /** `floor(Σ(amountReceived × commissionRate) / 100)`, tính bằng `numeric`. */
  commission: bigint | number;
}

/** Dòng "Tổng" ở cuối file Excel. */
const TOTAL_LABEL = 'Tổng';

/** Tỉ lệ của SQL (`"10.00"`) sang số, chỉ để hiển thị (tiền không qua đây). */
function toRate(text: string): number {
  const rate = Number(text);
  if (text.trim() === '' || !Number.isFinite(rate)) {
    throw new RangeError(`Tỉ lệ hoa hồng không hợp lệ: ${JSON.stringify(text)}`);
  }
  return rate;
}

/** Họ tên (`localeCompare` tiếng Việt), cùng tên thì theo `staffId`. */
function compareRows(a: CommissionRow, b: CommissionRow): number {
  return a.fullName.localeCompare(b.fullName, 'vi') || a.staffId.localeCompare(b.staffId);
}

/**
 * Gộp các dòng của SQL thành phản hồi: mỗi người một dòng theo họ tên, `rates` là số không trùng
 * tăng dần, `total` bằng Σ các dòng (cả hoa hồng: cộng tay cột Hoa hồng khớp dòng tổng). Số không
 * phải số nguyên an toàn thì ném lỗi, không làm tròn.
 */
export function buildCommissionStats(
  query: Pick<CommissionQuery, 'from' | 'to'>,
  raw: readonly CommissionRawRow[],
): CommissionStats {
  const rows = raw
    .map((item): CommissionRow => ({
      staffId: item.staffId,
      fullName: item.fullName,
      deleted: item.deleted,
      orders: toSafeNumber(item.orders),
      revenue: toSafeNumber(item.revenue),
      rates: [...new Set(item.rates.map(toRate))].sort((a, b) => a - b),
      commission: toSafeNumber(item.commission),
    }))
    .sort(compareRows);
  const total: CommissionTotals = { orders: 0, revenue: 0, commission: 0 };
  for (const row of rows) {
    total.orders = toSafeNumber(total.orders + row.orders);
    total.revenue = toSafeNumber(total.revenue + row.revenue);
    total.commission = toSafeNumber(total.commission + row.commission);
  }
  return { from: query.from, to: query.to, rows, total };
}

/** Một dòng của file `hoa-hong`: người (đã ghi nhãn) hoặc "Tổng", tỉ lệ (dòng tổng để trống), số. */
interface CommissionFileRow {
  label: string;
  rates: string | null;
  totals: CommissionTotals;
}

/** Cột của file `hoa-hong` (Story 6.8 TCCN 6): như bảng trang Hoa hồng. */
const EXPORT_COLUMNS: readonly ExportColumn<CommissionFileRow>[] = [
  { header: 'Nhân viên', width: 28, value: (row) => row.label },
  { header: 'Số đơn', width: 10, type: 'int', value: (row) => row.totals.orders },
  { header: 'Thực thu', width: 16, type: 'money', value: (row) => row.totals.revenue },
  { header: 'Tỉ lệ', width: 16, value: (row) => row.rates },
  { header: 'Hoa hồng', width: 16, type: 'money', value: (row) => row.totals.commission },
];

/** Các dòng của file: mỗi người một dòng theo thứ tự của `rows`, rồi dòng "Tổng". */
async function* commissionFileRows(stats: CommissionStats): AsyncGenerator<CommissionFileRow> {
  for (const row of stats.rows) {
    yield {
      label: commissionStaffLabel(row),
      rates: formatCommissionRates(row.rates),
      totals: row,
    };
  }
  yield { label: TOTAL_LABEL, rates: null, totals: stats.total };
}

/**
 * Doanh số và hoa hồng theo người được tính doanh số (Story 6.8, FR-106, architecture mục 10). Chỉ
 * đơn `COMPLETED` có `creditedToId` và `paidAt` trong `[00:00 VN của from, 00:00 VN của ngày sau
 * to)`, nhóm theo `creditedToId`. Tỉ lệ lấy từ `Order.commissionRate` đã chốt lúc xác nhận (null tính
 * 0), không đọc tỉ lệ hiện tại của nhân viên: đổi tỉ lệ không làm đổi số cũ. Lọc người qua
 * `CustomerScopeService.creditedStaffId` (STAFF luôn chính mình), không qua điều kiện khách: đơn của
 * khách đã xóa mềm vẫn được tính, thực thu mỗi người khớp `GET /stats/revenue?staffId=` (ngoại lệ
 * AGENTS.md quy tắc 1, chỉ trả số tổng hợp theo người). Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class CommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly exports: ExportService,
  ) {}

  /** `GET /stats/commission`: mỗi người được tính doanh số một dòng, và dòng tổng. */
  async commission(query: CommissionQuery, user: ScopeUser): Promise<CommissionStats> {
    const gte = startOfVnDate(query.from);
    const lt = vnStartOfDayAfter(startOfVnDate(query.to), 1);
    const staffId = this.scope.creditedStaffId(user, query.staffId);
    // Một truy vấn, nhóm theo người. Hoa hồng tính bằng `numeric` và làm tròn xuống một lần mỗi
    // người (không làm tròn từng đơn), rồi mới đổi sang `bigint`: không qua float. `LEFT JOIN`: đơn
    // của người không còn bản ghi vẫn được tính (tên rỗng, `deleted`). Tỉ lệ về dạng chuỗi.
    const raw = await this.prisma.$queryRaw<CommissionRawRow[]>`
      SELECT o."creditedToId" AS "staffId",
             coalesce(u."fullName", '') AS "fullName",
             (u.id IS NULL OR u."deletedAt" IS NOT NULL) AS deleted,
             count(*) AS orders,
             coalesce(sum(o."amountReceived"), 0) AS revenue,
             array_agg(DISTINCT coalesce(o."commissionRate", 0)
                       ORDER BY coalesce(o."commissionRate", 0))::text[] AS rates,
             floor(coalesce(sum(o."amountReceived" * coalesce(o."commissionRate", 0)), 0) / 100)::bigint
               AS commission
      FROM "Order" o
      LEFT JOIN "AdminUser" u ON u.id = o."creditedToId"
      WHERE o.status = 'COMPLETED'
        AND o."creditedToId" IS NOT NULL
        AND o."paidAt" >= ${gte}
        AND o."paidAt" < ${lt}
        AND (${staffId}::uuid IS NULL OR o."creditedToId" = ${staffId}::uuid)
      GROUP BY o."creditedToId", u.id`;
    return buildCommissionStats(query, raw);
  }

  /**
   * `GET /stats/commission?format=xlsx`: file `hoa-hong`, mỗi người một dòng và dòng "Tổng" ở cuối,
   * số lấy từ chính `commission()` nên khớp JSON cùng tham số. Mỗi người một dòng (ít hơn nhiều so
   * với `EXPORT_MAX_ROWS`), nên không cần `assertWithinLimit`.
   */
  async exportCommission(query: CommissionQuery, user: ScopeUser, res: Response): Promise<void> {
    const stats = await this.commission(query, user);
    await this.exports.stream(res, {
      fileName: 'hoa-hong',
      sheetName: 'Hoa hồng',
      columns: EXPORT_COLUMNS,
      rowsIterator: commissionFileRows(stats),
    });
  }
}
