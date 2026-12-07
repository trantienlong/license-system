import type { CustomerStatus } from '@license-system/shared';
import { Tag } from 'antd';
import { customerColor, daysLeftLabel } from './customer-color';

export interface DaysLeftTagProps {
  status: CustomerStatus;
  /** Số ngày còn lại do server tính. `null` khi chưa kích hoạt. */
  daysLeft: number | null;
  warnDays: number;
}

/** Tag "Còn N ngày", cùng màu với `StatusTag` của cùng khách. */
export function DaysLeftTag({ status, daysLeft, warnDays }: DaysLeftTagProps) {
  return (
    <Tag color={customerColor(status, daysLeft, warnDays)}>{daysLeftLabel(status, daysLeft)}</Tag>
  );
}
