import { z } from 'zod';
import { formatPercent } from '../percent';
import { isCalendarDate } from './audit-logs';
import { EXPORT_FORMATS } from './paging';

/**
 * Thống kê (Epic 6, architecture 7.1). Story 6.3: query và phản hồi của `GET /stats/revenue`, cùng
 * các hàm về kỳ thống kê (ngày / tháng / năm theo giờ VN) mà API và web admin dùng chung. Story 6.8:
 * query, phản hồi và nhãn của `GET /stats/commission`. Story 6.5: query và phản hồi của
 * `GET /stats/usage`, `GET /customers/:id/usage`, cách đổi phút sang giờ. Chỉ import `zod`,
 * `../percent`, `./audit-logs`, `./paging`.
 */

/** Cách nhóm kỳ của thống kê theo thời gian. */
export const STATS_GROUP_BY = ['day', 'month', 'year'] as const;
export type StatsGroupBy = (typeof STATS_GROUP_BY)[number];

/** Nhãn tiếng Việt của cách nhóm (ô "Nhóm theo"). */
export const STATS_GROUP_BY_LABELS: Readonly<Record<StatsGroupBy, string>> = Object.freeze({
  day: 'Ngày',
  month: 'Tháng',
  year: 'Năm',
});

/**
 * Số kỳ tối đa của một lần thống kê (khoảng 13 năm khi nhóm theo ngày). Quyết định phòng thủ: chặn
 * request bắt server dựng hàng triệu dòng.
 */
export const STATS_MAX_PERIODS = 5000;

/** Tên của nhóm đơn không có gói (tự nhập thời hạn) trên biểu đồ, bảng. */
export const REVENUE_NO_PLAN_LABEL = 'Tự nhập';

export const STATS_RANGE_ORDER_MESSAGE = 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.';
export const STATS_RANGE_TOO_LONG_MESSAGE = `Khoảng thời gian quá dài (tối đa ${groupThousands(
  STATS_MAX_PERIODS,
)} kỳ). Chọn khoảng ngắn hơn hoặc nhóm theo tháng, năm.`;

const MS_PER_DAY = 86_400_000;

/** Nhóm nghìn bằng dấu chấm (`5000` → `5.000`, `'-1234'` → `-1.234`), không dùng `Intl`. */
function groupThousands(n: number | string): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

interface CalendarParts {
  year: number;
  month: number;
  day: number;
}

/** Năm, tháng, ngày của `YYYY-MM-DD` đã qua `isCalendarDate`. */
function partsOf(date: string): CalendarParts {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}

/** Số ngày kể từ 1970-01-01 (UTC) của một ngày lịch. `setUTCFullYear`: năm 0–99 giữ nguyên. */
function dayNumber({ year, month, day }: CalendarParts): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / MS_PER_DAY);
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, '0');
}

/**
 * Số kỳ trong `[from, to]` (tính cả hai đầu) theo `groupBy`, bằng phép tính lịch thuần (không phụ
 * thuộc múi giờ). `from > to` thì ≤ 0.
 */
export function statsPeriodCount(from: string, to: string, groupBy: StatsGroupBy): number {
  const start = partsOf(from);
  const end = partsOf(to);
  switch (groupBy) {
    case 'day':
      return dayNumber(end) - dayNumber(start) + 1;
    case 'month':
      return end.year * 12 + end.month - (start.year * 12 + start.month) + 1;
    case 'year':
      return end.year - start.year + 1;
  }
}

/**
 * Mã của mọi kỳ trong `[from, to]` (ngày VN `YYYY-MM-DD`, tính cả hai đầu), tăng dần: `YYYY-MM-DD`
 * (ngày), `YYYY-MM` (tháng), `YYYY` (năm). Phép tính lịch thuần (UTC), không phụ thuộc múi giờ.
 * `from > to` thì rỗng.
 *
 * @throws {RangeError} khi `from` hoặc `to` không phải ngày có thật, hoặc khi số kỳ vượt
 * `STATS_MAX_PERIODS`.
 */
export function statsPeriods(from: string, to: string, groupBy: StatsGroupBy): string[] {
  if (!isCalendarDate(from) || !isCalendarDate(to)) {
    throw new RangeError(`Ngày không hợp lệ: ${JSON.stringify(from)} – ${JSON.stringify(to)}`);
  }
  const count = statsPeriodCount(from, to, groupBy);
  if (count > STATS_MAX_PERIODS) {
    throw new RangeError(`Quá ${STATS_MAX_PERIODS} kỳ: ${count}`);
  }
  const start = partsOf(from);
  const periods: string[] = [];
  for (let i = 0; i < count; i += 1) {
    switch (groupBy) {
      case 'day': {
        const date = new Date((dayNumber(start) + i) * MS_PER_DAY);
        periods.push(
          `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
        );
        break;
      }
      case 'month': {
        const index = start.year * 12 + (start.month - 1) + i;
        periods.push(`${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`);
        break;
      }
      case 'year':
        periods.push(pad(start.year + i, 4));
        break;
    }
  }
  return periods;
}

/** Nhãn của mã kỳ: `DD/MM/YYYY` (ngày), `MM/YYYY` (tháng), `YYYY` (năm). */
export function formatStatsPeriod(period: string, groupBy: StatsGroupBy): string {
  switch (groupBy) {
    case 'day':
      return `${period.slice(8, 10)}/${period.slice(5, 7)}/${period.slice(0, 4)}`;
    case 'month':
      return `${period.slice(5, 7)}/${period.slice(0, 4)}`;
    case 'year':
      return period.slice(0, 4);
  }
}

const calendarDate = z
  .string()
  .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' });

/**
 * Query của `GET /stats/revenue` (Story 6.3, FR-104), dùng chung cho bộ lọc trang Doanh thu. `from`,
 * `to` là ngày theo giờ VN, bắt buộc, tính cả hai đầu; `groupBy` mặc định `day`. `staffId` (người
 * được tính doanh số) chỉ có tác dụng với ADMIN: STAFF luôn chỉ thấy số của chính mình. Số kỳ của
 * khoảng tối đa `STATS_MAX_PERIODS`. `format=xlsx` tải file Excel cùng bộ lọc (Story 6.1). Khóa lạ
 * bị bỏ. Lỗi khoảng ngày gắn vào `to`.
 */
export const revenueQuerySchema = z
  .object({
    from: calendarDate,
    to: calendarDate,
    groupBy: z.enum(STATS_GROUP_BY).default('day'),
    planId: z.uuid().toLowerCase().optional(),
    staffId: z.uuid().toLowerCase().optional(),
    format: z.enum(EXPORT_FORMATS).optional(),
  })
  .refine((query) => query.from <= query.to, {
    path: ['to'],
    error: STATS_RANGE_ORDER_MESSAGE,
  })
  .refine(
    (query) =>
      !isCalendarDate(query.from) ||
      !isCalendarDate(query.to) ||
      statsPeriodCount(query.from, query.to, query.groupBy) <= STATS_MAX_PERIODS,
    { path: ['to'], error: STATS_RANGE_TOO_LONG_MESSAGE },
  );
export type RevenueQueryInput = z.input<typeof revenueQuerySchema>;
export type RevenueQuery = z.output<typeof revenueQuerySchema>;

/** Các chỉ số doanh thu của một kỳ hoặc của cả khoảng. Tiền là số nguyên VND. */
export interface RevenueTotals {
  /** Số đơn hoàn tất. */
  orders: number;
  /** Số đơn `NEW` hoàn tất. */
  newCustomers: number;
  /** Số đơn `RENEWAL` hoàn tất. */
  renewals: number;
  /** Tổng giá gốc (Σ `listPrice`). */
  listTotal: number;
  /** Tổng giảm giá (Σ `discountAmount`). */
  discount: number;
  /** Tổng thực thu (Σ `amountReceived`). */
  revenue: number;
}

/** Một gói có đơn trong khoảng. `planId` null là đơn tự nhập thời hạn (`REVENUE_NO_PLAN_LABEL`). */
export interface RevenuePlanSeries {
  planId: string | null;
  /** Tên gói, kể cả gói đã xóa mềm; null khi `planId` null. */
  planName: string | null;
}

/** Thực thu của một gói trong một kỳ. */
export interface RevenuePlanAmount {
  planId: string | null;
  revenue: number;
}

/** Một kỳ: mã kỳ (`statsPeriods`), các chỉ số, thực thu theo gói (chỉ gói có đơn trong kỳ). */
export interface RevenueRow extends RevenueTotals {
  period: string;
  byPlan: RevenuePlanAmount[];
}

/**
 * Phản hồi của `GET /stats/revenue`: chỉ số tổng hợp, không có id hay tên khách, không có id đơn.
 * `rows` có đúng một dòng cho mỗi kỳ trong `[from, to]`, tăng dần (kỳ không có đơn có mọi số bằng
 * 0); `total` bằng Σ `rows`. `plans` là các gói có đơn trong khoảng, theo tên, "Tự nhập" cuối.
 */
export interface RevenueStats {
  from: string;
  to: string;
  groupBy: StatsGroupBy;
  total: RevenueTotals;
  rows: RevenueRow[];
  plans: RevenuePlanSeries[];
}

/**
 * Query của `GET /stats/commission` (Story 6.8, FR-106), dùng chung cho bộ lọc trang Hoa hồng.
 * `from`, `to` là ngày theo giờ VN, bắt buộc, tính cả hai đầu (theo `paidAt`). `staffId` (người được
 * tính doanh số) chỉ có tác dụng với ADMIN: STAFF luôn chỉ thấy dòng của chính mình. Không giới hạn
 * độ dài khoảng (mỗi người một dòng, không có kỳ). `format=xlsx` tải file Excel cùng bộ lọc
 * (Story 6.1). Khóa lạ bị bỏ. Lỗi khoảng ngày gắn vào `to`.
 */
export const commissionQuerySchema = z
  .object({
    from: calendarDate,
    to: calendarDate,
    staffId: z.uuid().toLowerCase().optional(),
    format: z.enum(EXPORT_FORMATS).optional(),
  })
  // Chỉ so sánh khi cả hai là ngày có thật: ngày sai dạng chỉ báo lỗi ở chính trường đó.
  .refine(
    (query) => !isCalendarDate(query.from) || !isCalendarDate(query.to) || query.from <= query.to,
    { path: ['to'], error: STATS_RANGE_ORDER_MESSAGE },
  );
export type CommissionQueryInput = z.input<typeof commissionQuerySchema>;
export type CommissionQuery = z.output<typeof commissionQuerySchema>;

/** Số đơn, thực thu và hoa hồng của một người hoặc của cả khoảng. Tiền là số nguyên VND. */
export interface CommissionTotals {
  /** Số đơn hoàn tất tính doanh số cho người đó. */
  orders: number;
  /** Tổng thực thu (Σ `amountReceived`). */
  revenue: number;
  /**
   * Tiền hoa hồng: một dòng là `floor(Σ(amountReceived × commissionRate đã chốt) / 100)` (làm tròn
   * xuống một lần cho cả dòng); tổng là Σ các dòng.
   */
  commission: number;
}

/** Một người được tính doanh số (`creditedToId`) có đơn hoàn tất trong khoảng. */
export interface CommissionRow extends CommissionTotals {
  staffId: string;
  /** Họ tên, kể cả người đã xóa mềm; rỗng khi không còn bản ghi người dùng. */
  fullName: string;
  /** Người đã xóa mềm (hoặc không còn bản ghi): nhãn kèm "(đã xóa)". */
  deleted: boolean;
  /** Tỉ lệ (%) đã chốt trên đơn, không trùng, tăng dần; đơn có tỉ lệ null tính 0. */
  rates: number[];
}

/**
 * Phản hồi của `GET /stats/commission`: chỉ số tổng hợp theo người, không có id hay tên khách, không
 * có id đơn. `rows` theo họ tên (tiếng Việt), cùng tên thì theo `staffId`; `total` bằng Σ `rows`.
 */
export interface CommissionStats {
  from: string;
  to: string;
  rows: CommissionRow[];
  total: CommissionTotals;
}

/** Nhãn cột Tỉ lệ (trang và file Hoa hồng): `12,5%`, nhiều mức thì `10% · 15%`. */
export function formatCommissionRates(rates: readonly number[]): string {
  return rates.map(formatPercent).join(' · ');
}

/**
 * Nhãn cột Nhân viên (trang và file Hoa hồng): họ tên, người đã xóa thì kèm "(đã xóa)" (không còn
 * bản ghi, tên rỗng: chỉ "(đã xóa)").
 */
export function commissionStaffLabel(row: Pick<CommissionRow, 'fullName' | 'deleted'>): string {
  if (!row.deleted) {
    return row.fullName;
  }
  return row.fullName === '' ? '(đã xóa)' : `${row.fullName} (đã xóa)`;
}

/** Số khách tối đa của bảng "Top khách dùng nhiều nhất" (Story 6.5, FR-101). */
export const USAGE_TOP_LIMIT = 20;

/** Nhãn của phiên không có phiên bản app hoặc hệ điều hành (giá trị `null`) trên biểu đồ. */
export const USAGE_UNKNOWN_LABEL = 'Không rõ';

/**
 * Query của `GET /stats/usage` (Story 6.5, FR-101), dùng chung cho bộ lọc trang Sử dụng. `from`,
 * `to` là ngày theo giờ VN, bắt buộc, tính cả hai đầu; số ngày tối đa `STATS_MAX_PERIODS`. `planId`
 * lọc theo gói hiện tại của khách; `staffId` (người phụ trách) chỉ có tác dụng với ADMIN: STAFF luôn
 * chỉ thấy khách của chính mình. `format=xlsx` tải file Excel cùng bộ lọc (Story 6.1). Khóa lạ bị
 * bỏ. Lỗi khoảng ngày gắn vào `to`.
 */
export const usageQuerySchema = z
  .object({
    from: calendarDate,
    to: calendarDate,
    planId: z.uuid().toLowerCase().optional(),
    staffId: z.uuid().toLowerCase().optional(),
    format: z.enum(EXPORT_FORMATS).optional(),
  })
  .refine((query) => query.from <= query.to, {
    path: ['to'],
    error: STATS_RANGE_ORDER_MESSAGE,
  })
  .refine(
    (query) =>
      !isCalendarDate(query.from) ||
      !isCalendarDate(query.to) ||
      statsPeriodCount(query.from, query.to, 'day') <= STATS_MAX_PERIODS,
    { path: ['to'], error: STATS_RANGE_TOO_LONG_MESSAGE },
  );
export type UsageQueryInput = z.input<typeof usageQuerySchema>;
export type UsageQuery = z.output<typeof usageQuerySchema>;

/** Số ngày của tab Sử dụng trong chi tiết khách (Story 6.5, FR-24, UX 3.5). */
export const CUSTOMER_USAGE_DAYS = [30, 90] as const;
export type CustomerUsageDays = (typeof CUSTOMER_USAGE_DAYS)[number];

/**
 * Query của `GET /customers/:id/usage` (Story 6.5): `days` là chuỗi `'30'` hoặc `'90'` (mặc định
 * `'30'`), đổi sang số. Khóa lạ bị bỏ.
 */
export const customerUsageQuerySchema = z.object({
  days: z
    .enum(['30', '90'])
    .default('30')
    .transform((days): CustomerUsageDays => (days === '90' ? 90 : 30)),
});
export type CustomerUsageQueryInput = z.input<typeof customerUsageQuerySchema>;
export type CustomerUsageQuery = z.output<typeof customerUsageQuerySchema>;

/**
 * Số có một chữ số thập phân theo kiểu Việt Nam: nhóm nghìn bằng dấu chấm, dấu phẩy thập phân, bỏ
 * `,0` (`3.5` → `3,5`, `10` → `10`, `20576.1` → `20.576,1`). Không dùng `Intl`.
 */
export function formatOneDecimal(value: number): string {
  const [whole = '0', fraction = '0'] = value.toFixed(1).split('.');
  const grouped = groupThousands(whole);
  return fraction === '0' ? grouped : `${grouped},${fraction}`;
}

/** Phút sang giờ, làm tròn một chữ số thập phân (`210` → `3.5`, `45` → `0.8`). */
export function minutesToHours(minutes: number): number {
  return Math.round(minutes / 6) / 10;
}

/** Giờ của `minutes` phút để hiển thị (`600` → `10`, `210` → `3,5`), dùng chung cho API và web. */
export function formatHours(minutes: number): string {
  return formatOneDecimal(minutesToHours(minutes));
}

/** Phút và số phiên của cả khoảng. `avgSessionMinutes` = Σ phút / Σ phiên, 1 chữ số; null khi 0 phiên. */
export interface UsageTotals {
  minutes: number;
  sessions: number;
  avgSessionMinutes: number | null;
}

/** Một ngày (`YYYY-MM-DD`, giờ VN): số khách hoạt động (DAU), phút, số phiên. */
export interface UsageDayRow {
  period: string;
  activeCustomers: number;
  minutes: number;
  sessions: number;
}

/** Một tháng (`YYYY-MM`): phút, số phiên. Không có DAU (không cộng dồn được qua các ngày). */
export interface UsageMonthRow {
  period: string;
  minutes: number;
  sessions: number;
}

/** Một khách trong top dùng nhiều nhất: tổng phút trong khoảng. */
export interface UsageTopCustomer {
  customerId: string;
  code: string;
  fullName: string;
  minutes: number;
}

/** Một mục của phân bố phiên bản app / hệ điều hành; `value` null là "Không rõ". */
export interface UsageShare {
  value: string | null;
  sessions: number;
}

/**
 * Phản hồi của `GET /stats/usage`. `days` có đúng một dòng cho mỗi ngày trong `[from, to]`, `months`
 * một dòng cho mỗi tháng chạm khoảng, tăng dần (không có dữ liệu thì mọi số bằng 0). `topCustomers`
 * tối đa `USAGE_TOP_LIMIT` khách, nhiều phút trước. Phân bố đếm số phiên bắt đầu trong khoảng, nhiều
 * phiên trước, mục `null` cuối.
 */
export interface UsageStats {
  from: string;
  to: string;
  total: UsageTotals;
  days: UsageDayRow[];
  months: UsageMonthRow[];
  topCustomers: UsageTopCustomer[];
  appVersions: UsageShare[];
  osList: UsageShare[];
}

/** Một ngày (`YYYY-MM-DD`, giờ VN) của tab Sử dụng. */
export interface CustomerUsagePoint {
  date: string;
  minutes: number;
  sessions: number;
}

/**
 * Phản hồi của `GET /customers/:id/usage`: `days` điểm, mỗi ngày của `[from, to]` một điểm (ngày
 * không dùng là 0), `to` là hôm nay giờ VN; `minutes`, `sessions` là tổng của các điểm.
 */
export interface CustomerUsage {
  days: CustomerUsageDays;
  from: string;
  to: string;
  points: CustomerUsagePoint[];
  minutes: number;
  sessions: number;
}
