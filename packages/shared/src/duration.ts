import type { DurationUnit } from './enums';

/** Nhãn tiếng Việt (chữ thường) của đơn vị thời hạn, cho cột Thời hạn và ô chọn đơn vị. */
export const DURATION_UNIT_LABELS: Readonly<Record<DurationUnit, string>> = Object.freeze({
  DAY: 'ngày',
  MONTH: 'tháng',
  YEAR: 'năm',
});

/** Thời hạn dạng chữ: `formatDuration(3, 'MONTH')` → `3 tháng`. */
export function formatDuration(value: number, unit: DurationUnit): string {
  return `${value} ${DURATION_UNIT_LABELS[unit]}`;
}
