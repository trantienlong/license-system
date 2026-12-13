import { z } from 'zod';
import type { DurationUnit } from '../enums';
import type { CustomerListItem } from './customers';
import { EXPORT_FORMATS } from './paging';

/**
 * Dashboard (Story 6.2, FR-100, UX 3.2, architecture 10): query và phản hồi của
 * `GET /stats/dashboard`, thứ tự và nhãn các thẻ số (dùng cho trang và file Excel), cách tính và ghi
 * phần trăm so với tháng trước. Chỉ import `zod`, `./paging`, kiểu từ `./customers` và `../enums`.
 */

/** Số dòng tối đa của mỗi danh sách nhanh ("Sắp hết hạn", "Đơn chờ thanh toán"). */
export const DASHBOARD_LIST_LIMIT = 10;
/** Số người tối đa của biểu đồ "Top 5 nhân viên" (chỉ ADMIN). */
export const DASHBOARD_TOP_STAFF_LIMIT = 5;
/** Số ngày (giờ VN, kết thúc hôm nay) của "Doanh thu 30 ngày" và "Lượt đăng nhập 30 ngày". */
export const DASHBOARD_DAYS = 30;
/** Số tháng (giờ VN, kết thúc tháng này) của "Doanh thu 12 tháng" và "Khách mới theo tháng". */
export const DASHBOARD_MONTHS = 12;
/** "Đang online": khách có phiên chưa kết thúc với heartbeat cuối trong số phút này (architecture 10). */
export const DASHBOARD_ONLINE_MINUTES = 10;

/**
 * Query của `GET /stats/dashboard`: `staffId` lọc cả trang theo một nhân viên, chỉ có tác dụng với
 * ADMIN (STAFF luôn là chính mình, `staffId` bị bỏ qua); `format=xlsx` tải file các thẻ số (Story 6.1
 * TCCN 2). `staffId` về chữ thường trước khi làm khóa cache. Khóa lạ bị bỏ.
 */
export const dashboardQuerySchema = z.object({
  staffId: z.uuid().toLowerCase().optional(),
  format: z.enum(EXPORT_FORMATS).optional(),
});
export type DashboardQueryInput = z.input<typeof dashboardQuerySchema>;
export type DashboardQuery = z.output<typeof dashboardQuerySchema>;

/**
 * Các số của hàng thẻ. Số về khách theo người phụ trách hiện tại, cùng điều kiện với `counts` của
 * `GET /customers` (Story 2.4); số tiền và số đơn tính từ đơn hoàn tất theo người được tính doanh số
 * (`creditedToId`, như `GET /stats/revenue`). Tiền là số nguyên VND; tháng theo giờ VN.
 */
export interface DashboardCards {
  /** Tổng khách (`counts.ALL`). */
  totalCustomers: number;
  /** Đang hoạt động (`counts.ACTIVE`). */
  active: number;
  /** Dùng thử (`counts.TRIAL`). */
  trial: number;
  /** Sắp hết hạn (`counts.EXPIRING_SOON`). */
  expiringSoon: number;
  /** Đã hết hạn (`counts.EXPIRED`). */
  expired: number;
  /** Chờ thanh toán (`counts.PENDING_PAYMENT`). */
  pendingPayment: number;
  /** Số khách có ít nhất một phiên chưa kết thúc với heartbeat trong `DASHBOARD_ONLINE_MINUTES` phút. */
  online: number;
  /** Thực thu hôm nay. */
  revenueToday: number;
  /** Thực thu tháng này. */
  revenueMonth: number;
  /** Thực thu cả tháng trước. */
  revenuePrevMonth: number;
  /** `revenueChange(revenueMonth, revenuePrevMonth)`: % nguyên, null khi tháng trước bằng 0. */
  revenueMonthChange: number | null;
  /** Số đơn hoàn tất tháng này. */
  ordersMonth: number;
}

/** Khóa của một thẻ trên trang (tháng trước và phần trăm chỉ là phần phụ của "Doanh thu tháng"). */
export type DashboardCardKey = Exclude<
  keyof DashboardCards,
  'revenuePrevMonth' | 'revenueMonthChange'
>;

export interface DashboardCardDef {
  key: DashboardCardKey;
  /** Nhãn thẻ trên trang, cũng là cột "Chỉ số" của file Excel. */
  label: string;
  /** Số tiền (`formatVnd`); còn lại là số đếm. */
  money: boolean;
}

/** Đúng 10 thẻ, theo thứ tự UX 3.2 (trang và file Excel dùng chung). */
export const DASHBOARD_CARDS: readonly DashboardCardDef[] = Object.freeze([
  { key: 'totalCustomers', label: 'Tổng khách', money: false },
  { key: 'active', label: 'Đang hoạt động', money: false },
  { key: 'trial', label: 'Dùng thử', money: false },
  { key: 'expiringSoon', label: 'Sắp hết hạn', money: false },
  { key: 'expired', label: 'Đã hết hạn', money: false },
  { key: 'pendingPayment', label: 'Chờ thanh toán', money: false },
  { key: 'online', label: 'Đang online', money: false },
  { key: 'revenueToday', label: 'Doanh thu hôm nay', money: true },
  { key: 'revenueMonth', label: 'Doanh thu tháng', money: true },
  { key: 'ordersMonth', label: 'Số đơn tháng', money: false },
] as const satisfies readonly DashboardCardDef[]);

/**
 * Phần trăm thay đổi của `current` so với `previous`, làm tròn tới số nguyên (`Math.round`, nửa thì
 * lên): `(900.000, 400.000)` → 125, `(320.000, 400.000)` → -20. Tháng trước không có thực thu
 * (`previous` ≤ 0) thì null (không hiện phần trăm).
 */
export function revenueChange(current: number, previous: number): number | null {
  if (previous <= 0) {
    return null;
  }
  const change = Math.round(((current - previous) * 100) / previous);
  // `Math.round(-0.4)` là `-0`: ghi 0.
  return change === 0 ? 0 : change;
}

/** Phần trăm của `revenueChange` có dấu: `+125%`, `-20%`, `0%`, `+1.250%` (nhóm nghìn bằng dấu chấm). */
export function formatRevenueChange(change: number): string {
  const sign = change > 0 ? '+' : change < 0 ? '-' : '';
  const digits = String(Math.abs(change)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${digits}%`;
}

/** Một điểm của biểu đồ: kỳ `YYYY-MM-DD` (ngày VN) hoặc `YYYY-MM` (tháng VN) và giá trị. */
export interface DashboardPoint {
  period: string;
  value: number;
}

/** Thực thu tháng này của một gói; `planId` null là đơn tự nhập thời hạn ("Tự nhập"). */
export interface DashboardPlanShare {
  planId: string | null;
  /** Tên gói, kể cả gói đã xóa mềm; null khi `planId` null. */
  planName: string | null;
  revenue: number;
}

/** Một người của "Top 5 nhân viên": số đơn và thực thu tháng này tính cho người đó. */
export interface DashboardTopStaff {
  staffId: string;
  /** Họ tên, kể cả người đã xóa mềm; rỗng khi không còn bản ghi người dùng. */
  fullName: string;
  /** Người đã xóa mềm (hoặc không còn bản ghi): nhãn kèm "(đã xóa)". */
  deleted: boolean;
  orders: number;
  revenue: number;
}

/**
 * Phần thẻ và biểu đồ của Dashboard, được cache 60 giây theo người gọi (architecture 10).
 * `revenueDays`, `loginDays`: đúng `DASHBOARD_DAYS` điểm, tăng dần, điểm cuối là hôm nay (giờ VN);
 * `revenueMonths`, `newCustomerMonths`: đúng `DASHBOARD_MONTHS` điểm, điểm cuối là tháng này. Kỳ
 * không có dữ liệu là 0. `newCustomerMonths` đếm đơn `NEW` hoàn tất. `planShare`: thực thu tháng này
 * theo gói (thứ tự như `GET /stats/revenue`, "Tự nhập" cuối). `topStaff` chỉ có khi người gọi là
 * ADMIN: tối đa `DASHBOARD_TOP_STAFF_LIMIT` người, thực thu tháng này giảm dần.
 */
export interface DashboardSummary {
  cards: DashboardCards;
  revenueDays: DashboardPoint[];
  revenueMonths: DashboardPoint[];
  newCustomerMonths: DashboardPoint[];
  loginDays: DashboardPoint[];
  planShare: DashboardPlanShare[];
  topStaff?: DashboardTopStaff[];
}

/** Một dòng của danh sách nhanh "Đơn chờ thanh toán". */
export interface DashboardPendingOrder {
  id: string;
  transferCode: string;
  customer: { id: string; code: string; fullName: string };
  /** Tên gói của đơn; null khi đơn tự nhập thời hạn. */
  planName: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  amountDue: number;
  /** ISO 8601 (UTC). */
  createdAt: string;
}

/**
 * Phản hồi của `GET /stats/dashboard`: phần thẻ và biểu đồ (cache) cùng hai danh sách nhanh đọc mới
 * mỗi lần gọi. `expiringSoon`: tối đa `DASHBOARD_LIST_LIMIT` khách "Sắp hết hạn" (như tab `warn` của
 * Lịch hết hạn), hạn gần nhất trước. `pendingOrders`: tối đa `DASHBOARD_LIST_LIMIT` đơn chờ của khách
 * trong phạm vi, tạo sớm nhất trước.
 */
export interface DashboardStats extends DashboardSummary {
  expiringSoon: CustomerListItem[];
  pendingOrders: DashboardPendingOrder[];
}
