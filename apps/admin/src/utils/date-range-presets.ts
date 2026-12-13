import dayjs, { type Dayjs } from 'dayjs';
import { vnDateString } from './vn-time';

/**
 * Bộ lọc thời gian dùng chung của các trang thống kê (FR-107): Hôm nay · 7 ngày · Tháng này · Tháng
 * trước · Năm nay · Tùy chọn. Khoảng là ngày theo giờ VN (`YYYY-MM-DD`, tính cả hai đầu), dù máy
 * người dùng ở múi giờ nào. File riêng (không nằm trong component) vì quy tắc `react-refresh`.
 */
export type DateRangePreset =
  'today' | 'last7Days' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom';

/** Các mốc theo thứ tự hiển thị. */
export const DATE_RANGE_PRESETS: readonly DateRangePreset[] = [
  'today',
  'last7Days',
  'thisMonth',
  'lastMonth',
  'thisYear',
  'custom',
];

export const DATE_RANGE_PRESET_LABELS: Readonly<Record<DateRangePreset, string>> = {
  today: 'Hôm nay',
  last7Days: '7 ngày',
  thisMonth: 'Tháng này',
  lastMonth: 'Tháng trước',
  thisYear: 'Năm nay',
  custom: 'Tùy chọn',
};

/** Khoảng ngày theo giờ VN, `YYYY-MM-DD`, tính cả hai đầu. */
export interface DateRange {
  from: string;
  to: string;
}

/** Giá trị của `DateRangeFilter`: mốc đang chọn và khoảng của nó. */
export interface DateRangeValue extends DateRange {
  preset: DateRangePreset;
}

const DATE_FORMAT = 'YYYY-MM-DD';

function range(from: Dayjs, to: Dayjs): DateRange {
  return { from: from.format(DATE_FORMAT), to: to.format(DATE_FORMAT) };
}

/**
 * Khoảng của một mốc tại `now`: "Hôm nay" là ngày VN của `now`; "7 ngày" là hôm nay và 6 ngày trước;
 * "Tháng này", "Năm nay" từ ngày đầu tháng / năm tới hôm nay; "Tháng trước" là cả tháng trước. Tính
 * lịch ở UTC từ ngày VN của `now` (không lệch theo múi giờ hay giờ mùa hè của máy).
 */
export function presetRange(
  preset: Exclude<DateRangePreset, 'custom'>,
  now: Date = new Date(),
): DateRange {
  const today = dayjs.utc(vnDateString(now));
  switch (preset) {
    case 'today':
      return range(today, today);
    case 'last7Days':
      return range(today.subtract(6, 'day'), today);
    case 'thisMonth':
      return range(today.startOf('month'), today);
    case 'lastMonth': {
      const lastMonth = today.subtract(1, 'month');
      return range(lastMonth.startOf('month'), lastMonth.endOf('month'));
    }
    case 'thisYear':
      return range(today.startOf('year'), today);
  }
}

/** Giá trị mặc định khi mở trang thống kê: "Tháng này". */
export function defaultDateRange(now: Date = new Date()): DateRangeValue {
  return { preset: 'thisMonth', ...presetRange('thisMonth', now) };
}
