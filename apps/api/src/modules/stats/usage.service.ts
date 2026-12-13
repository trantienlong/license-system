import { Inject, Injectable } from '@nestjs/common';
import {
  type CustomerUsage,
  type CustomerUsageDays,
  type CustomerUsagePoint,
  USAGE_TOP_LIMIT,
  type UsageDayRow,
  type UsageMonthRow,
  type UsageQuery,
  type UsageShare,
  type UsageStats,
  type UsageTopCustomer,
  formatStatsPeriod,
  minutesToHours,
  statsPeriods,
} from '@license-system/shared';
import type { Response } from 'express';
import { DateTime } from 'luxon';
import { Prisma } from '../../generated/prisma/client';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { startOfVnDate, vnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService } from '../exports/export.service';
import { toSafeNumber } from './revenue.service';

/** Một ngày của `UsageDaily` trong phạm vi. `count` / `sum` của PostgreSQL là `bigint`. */
export interface UsageDayRawRow {
  /** `YYYY-MM-DD` (ngày VN, đọc bằng `to_char`). */
  day: string;
  activeCustomers: bigint | number;
  minutes: bigint | number;
  sessions: bigint | number;
}

/** Một khách của top dùng nhiều nhất. */
export interface UsageTopRawRow {
  customerId: string;
  code: string;
  fullName: string;
  minutes: bigint | number;
}

/** Một mục của phân bố phiên bản app / hệ điều hành (null: không có hoặc chuỗi rỗng). */
export interface UsageShareRawRow {
  value: string | null;
  sessions: bigint | number;
}

/** Kết quả của bốn truy vấn của `GET /stats/usage`. */
export interface UsageRawData {
  days: readonly UsageDayRawRow[];
  top: readonly UsageTopRawRow[];
  appVersions: readonly UsageShareRawRow[];
  osList: readonly UsageShareRawRow[];
}

/** Một dòng `UsageDaily` của một khách (Prisma trả `date` là 00:00 UTC của ngày VN). */
export interface CustomerUsageDailyRow {
  date: Date;
  minutes: number;
  sessions: number;
}

/** Trung bình phút mỗi phiên, một chữ số thập phân; không có phiên thì null. */
function averageMinutes(minutes: number, sessions: number): number | null {
  return sessions === 0 ? null : Math.round((minutes * 10) / sessions) / 10;
}

/** Nhiều phiên trước, cùng số phiên thì theo `value` (so chuỗi thô), mục `null` luôn cuối. */
function compareShares(a: UsageShare, b: UsageShare): number {
  if (a.value === null || b.value === null) {
    return a.value === b.value ? 0 : a.value === null ? 1 : -1;
  }
  if (a.sessions !== b.sessions) {
    return b.sessions - a.sessions;
  }
  return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
}

function buildShares(raw: readonly UsageShareRawRow[]): UsageShare[] {
  return raw
    .map((item) => ({ value: item.value, sessions: toSafeNumber(item.sessions) }))
    .sort(compareShares);
}

/**
 * Gộp kết quả SQL thành phản hồi: mỗi ngày của `[from, to]` đúng một dòng, mỗi tháng chạm khoảng
 * đúng một dòng, tăng dần (không có dữ liệu thì mọi số bằng 0). Tháng và tổng cộng từ các dòng ngày;
 * `avgSessionMinutes` = Σ phút / Σ phiên. Ngày nằm ngoài khoảng thì ném lỗi thay vì bỏ qua.
 */
export function buildUsageStats(
  query: Pick<UsageQuery, 'from' | 'to'>,
  raw: UsageRawData,
): UsageStats {
  const { from, to } = query;
  const days = statsPeriods(from, to, 'day').map((period): UsageDayRow => ({
    period,
    activeCustomers: 0,
    minutes: 0,
    sessions: 0,
  }));
  const dayByPeriod = new Map(days.map((row) => [row.period, row]));
  for (const item of raw.days) {
    const row = dayByPeriod.get(item.day);
    if (!row) {
      // SQL đã lọc theo `[from, to]` nên ngày luôn có trong danh sách.
      throw new Error(`Ngày ${item.day} nằm ngoài khoảng ${from} – ${to}`);
    }
    row.activeCustomers = toSafeNumber(row.activeCustomers + toSafeNumber(item.activeCustomers));
    row.minutes = toSafeNumber(row.minutes + toSafeNumber(item.minutes));
    row.sessions = toSafeNumber(row.sessions + toSafeNumber(item.sessions));
  }
  const months = statsPeriods(from, to, 'month').map((period): UsageMonthRow => ({
    period,
    minutes: 0,
    sessions: 0,
  }));
  const monthByPeriod = new Map(months.map((row) => [row.period, row]));
  let minutes = 0;
  let sessions = 0;
  for (const day of days) {
    const month = monthByPeriod.get(day.period.slice(0, 7))!;
    month.minutes = toSafeNumber(month.minutes + day.minutes);
    month.sessions = toSafeNumber(month.sessions + day.sessions);
    minutes = toSafeNumber(minutes + day.minutes);
    sessions = toSafeNumber(sessions + day.sessions);
  }
  const topCustomers = raw.top.map((item): UsageTopCustomer => ({
    customerId: item.customerId,
    code: item.code,
    fullName: item.fullName,
    minutes: toSafeNumber(item.minutes),
  }));
  return {
    from,
    to,
    total: { minutes, sessions, avgSessionMinutes: averageMinutes(minutes, sessions) },
    days,
    months,
    topCustomers,
    appVersions: buildShares(raw.appVersions),
    osList: buildShares(raw.osList),
  };
}

/** `[from, to]` của tab Sử dụng: `days` ngày VN kết thúc ở `today` (tính cả hai đầu). */
export function customerUsageRange(
  today: string,
  days: CustomerUsageDays,
): { from: string; to: string } {
  const from = DateTime.fromISO(today, { zone: 'UTC' })
    .minus({ days: days - 1 })
    .toISODate();
  if (from === null) {
    throw new RangeError(`Ngày không hợp lệ: ${JSON.stringify(today)}`);
  }
  return { from, to: today };
}

/**
 * Dựng phản hồi của `GET /customers/:id/usage`: mỗi ngày của `[from, to]` đúng một điểm (ngày không
 * dùng là 0), tổng phút và phiên của các điểm. Ngày của dòng đọc bằng thành phần UTC (Prisma trả cột
 * `@db.Date` lúc 00:00 UTC). Dòng ngoài khoảng thì ném lỗi.
 */
export function buildCustomerUsage(
  range: { days: CustomerUsageDays; from: string; to: string },
  rows: readonly CustomerUsageDailyRow[],
): CustomerUsage {
  const { days, from, to } = range;
  const points = statsPeriods(from, to, 'day').map((date): CustomerUsagePoint => ({
    date,
    minutes: 0,
    sessions: 0,
  }));
  const pointByDate = new Map(points.map((point) => [point.date, point]));
  for (const row of rows) {
    const date = row.date.toISOString().slice(0, 10);
    const point = pointByDate.get(date);
    if (!point) {
      throw new Error(`Ngày ${date} nằm ngoài khoảng ${from} – ${to}`);
    }
    point.minutes = toSafeNumber(point.minutes + row.minutes);
    point.sessions = toSafeNumber(point.sessions + row.sessions);
  }
  let minutes = 0;
  let sessions = 0;
  for (const point of points) {
    minutes = toSafeNumber(minutes + point.minutes);
    sessions = toSafeNumber(sessions + point.sessions);
  }
  return { days, from, to, points, minutes, sessions };
}

/** Cột của file `su-dung` (Story 6.5 TCCN 7): mỗi ngày một dòng. */
const EXPORT_COLUMNS: readonly ExportColumn<UsageDayRow>[] = [
  { header: 'Ngày', width: 14, value: (row) => formatStatsPeriod(row.period, 'day') },
  { header: 'Số khách hoạt động', width: 20, type: 'int', value: (row) => row.activeCustomers },
  { header: 'Tổng giờ', width: 12, type: 'decimal', value: (row) => minutesToHours(row.minutes) },
  { header: 'Số phiên', width: 12, type: 'int', value: (row) => row.sessions },
];

async function* usageFileRows(stats: UsageStats): AsyncGenerator<UsageDayRow> {
  for (const row of stats.days) {
    yield row;
  }
}

/**
 * Thống kê sử dụng phần mềm (Story 6.5, FR-101, FR-24). Đọc `UsageDaily` (ngày VN, phút, phiên) và
 * `ClientSession` / `Device` (phiên bản, hệ điều hành) mà Story 3.2, 3.3 ghi. Phạm vi theo người phụ
 * trách hiện tại của khách (`CustomerScopeService.customerScopeSql`, khách đã xóa mềm không tính),
 * lọc gói theo gói hiện tại của khách. Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class UsageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly exports: ExportService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `GET /stats/usage`: DAU, phút và phiên theo ngày và tháng, trung bình mỗi phiên, top
   * `USAGE_TOP_LIMIT` khách, phân bố phiên bản app và hệ điều hành của các phiên bắt đầu trong
   * khoảng. Bốn truy vấn chạy song song, mọi giá trị là tham số.
   */
  async usage(query: UsageQuery, user: ScopeUser): Promise<UsageStats> {
    const scope = this.scope.customerScopeSql(user, query.staffId);
    const planId = query.planId ?? null;
    const plan = Prisma.sql`(${planId}::uuid IS NULL OR c."currentPlanId" = ${planId}::uuid)`;
    // `UsageDaily.date` đã là ngày VN: so thẳng với `from`, `to`. Phiên lọc theo `startedAt` trong
    // `[00:00 VN của from, 00:00 VN của ngày sau to)`.
    const gte = startOfVnDate(query.from);
    const lt = vnStartOfDayAfter(startOfVnDate(query.to), 1);
    const usageWhere = Prisma.sql`u.date BETWEEN ${query.from}::date AND ${query.to}::date
        AND ${scope}
        AND ${plan}`;
    const sessionWhere = Prisma.sql`s."startedAt" >= ${gte}
        AND s."startedAt" < ${lt}
        AND ${scope}
        AND ${plan}`;
    const [days, top, appVersions, osList] = await Promise.all([
      // `to_char` trả chuỗi: cột `date` không bị đọc thành `Date`. PK là (customerId, date) nên
      // `count(*)` là số khách hoạt động trong ngày.
      this.prisma.$queryRaw<UsageDayRawRow[]>`
        SELECT to_char(u.date, 'YYYY-MM-DD') AS day,
               count(*) AS "activeCustomers",
               coalesce(sum(u.minutes), 0) AS minutes,
               coalesce(sum(u.sessions), 0) AS sessions
        FROM "UsageDaily" u
        JOIN "Customer" c ON c.id = u."customerId"
        WHERE ${usageWhere}
        GROUP BY u.date`,
      this.prisma.$queryRaw<UsageTopRawRow[]>`
        SELECT c.id AS "customerId", c.code AS code, c."fullName" AS "fullName",
               sum(u.minutes) AS minutes
        FROM "UsageDaily" u
        JOIN "Customer" c ON c.id = u."customerId"
        WHERE ${usageWhere}
        GROUP BY c.id, c.code, c."fullName"
        HAVING sum(u.minutes) > 0
        ORDER BY sum(u.minutes) DESC, c.code
        LIMIT ${USAGE_TOP_LIMIT}::int`,
      this.prisma.$queryRaw<UsageShareRawRow[]>`
        SELECT nullif(btrim(s."appVersion"), '') AS value, count(*) AS sessions
        FROM "ClientSession" s
        JOIN "Customer" c ON c.id = s."customerId"
        WHERE ${sessionWhere}
        GROUP BY 1`,
      this.prisma.$queryRaw<UsageShareRawRow[]>`
        SELECT nullif(btrim(d.os), '') AS value, count(*) AS sessions
        FROM "ClientSession" s
        JOIN "Device" d ON d.id = s."deviceId"
        JOIN "Customer" c ON c.id = s."customerId"
        WHERE ${sessionWhere}
        GROUP BY 1`,
    ]);
    return buildUsageStats(query, { days, top, appVersions, osList });
  }

  /**
   * `GET /stats/usage?format=xlsx`: file `su-dung`, mỗi ngày một dòng (Ngày, Số khách hoạt động, Tổng
   * giờ, Số phiên), số lấy từ chính `usage()` nên khớp JSON cùng tham số. Không có dòng tổng: DAU
   * không cộng dồn được. Tối đa `STATS_MAX_PERIODS` dòng, nên không cần `assertWithinLimit`.
   */
  async exportUsage(query: UsageQuery, user: ScopeUser, res: Response): Promise<void> {
    const stats = await this.usage(query, user);
    await this.exports.stream(res, {
      fileName: 'su-dung',
      sheetName: 'Sử dụng',
      columns: EXPORT_COLUMNS,
      rowsIterator: usageFileRows(stats),
    });
  }

  /**
   * `GET /customers/:id/usage` (tab Sử dụng, FR-24): phút và phiên mỗi ngày của `days` ngày VN gần
   * nhất, kết thúc hôm nay. Khách ngoài phạm vi, đã xóa, không tồn tại, id sai dạng: 404 `NOT_FOUND`.
   */
  async customerUsage(
    user: ScopeUser,
    rawId: string,
    days: CustomerUsageDays,
  ): Promise<CustomerUsage> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    const range = { days, ...customerUsageRange(vnDate(this.clock.now()), days) };
    const rows = await this.prisma.usageDaily.findMany({
      where: {
        customerId: customer.id,
        date: {
          gte: new Date(`${range.from}T00:00:00Z`),
          lte: new Date(`${range.to}T00:00:00Z`),
        },
      },
      select: { date: true, minutes: true, sessions: true },
    });
    return buildCustomerUsage(range, rows);
  }
}
