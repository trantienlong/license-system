import { CustomerStatus } from '@license-system/shared';

/** Màu preset của antd `Tag`. `gold` thay cho `yellow` vì `yellow` khó đọc trên nền sáng. */
export type CustomerColor = 'red' | 'orange' | 'gold' | 'green' | 'blue' | 'default';

/** Còn từ chừng này ngày trở xuống thì tô vàng (UX mục 1, nguyên tắc 2). */
const SOON_DAYS = 7;

/**
 * Màu của khách theo trạng thái và số ngày còn lại (cả hai do server trả). `StatusTag` và
 * `DaysLeftTag` cùng dùng hàm này nên một khách luôn cùng một màu.
 */
export function customerColor(
  status: CustomerStatus,
  daysLeft: number | null,
  warnDays: number,
): CustomerColor {
  switch (status) {
    case CustomerStatus.EXPIRED:
    case CustomerStatus.LOCKED:
      return 'red';
    case CustomerStatus.EXPIRING_SOON:
      return 'orange';
    case CustomerStatus.TRIAL:
      return 'blue';
    case CustomerStatus.PENDING_PAYMENT:
    case CustomerStatus.DELETED:
      return 'default';
    case CustomerStatus.ACTIVE:
      if (daysLeft !== null && daysLeft <= warnDays) {
        return 'orange';
      }
      if (daysLeft !== null && daysLeft <= SOON_DAYS) {
        return 'gold';
      }
      return 'green';
  }
}

export const CUSTOMER_STATUS_LABELS: Readonly<Record<CustomerStatus, string>> = {
  ACTIVE: 'Đang hoạt động',
  TRIAL: 'Dùng thử',
  EXPIRING_SOON: 'Sắp hết hạn',
  EXPIRED: 'Hết hạn',
  LOCKED: 'Bị khóa',
  PENDING_PAYMENT: 'Chờ thanh toán',
  DELETED: 'Đã xóa',
};

export const TRIAL_LABEL = CUSTOMER_STATUS_LABELS.TRIAL;

/** Nhãn số ngày còn lại: "Còn 3 ngày", "Hết hạn hôm nay", "Quá hạn 2 ngày", "Chưa kích hoạt". */
export function daysLeftLabel(status: CustomerStatus, daysLeft: number | null): string {
  if (daysLeft === null) {
    return 'Chưa kích hoạt';
  }
  if (daysLeft < 0) {
    return `Quá hạn ${-daysLeft} ngày`;
  }
  if (status === CustomerStatus.EXPIRED) {
    return 'Hết hạn';
  }
  if (daysLeft === 0) {
    return 'Hết hạn hôm nay';
  }
  return `Còn ${daysLeft} ngày`;
}
