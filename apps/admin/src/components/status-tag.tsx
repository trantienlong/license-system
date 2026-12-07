import { CustomerStatus } from '@license-system/shared';
import { Tag } from 'antd';
import { CUSTOMER_STATUS_LABELS, TRIAL_LABEL, customerColor } from './customer-color';

export interface StatusTagProps {
  status: CustomerStatus;
  daysLeft: number | null;
  /** Ngưỡng "sắp hết hạn" (`warn_days`, Story 1.9 truyền giá trị thật). */
  warnDays: number;
  /** Khách đang dùng thử. Khi sắp hết hạn thì hiện thêm Tag "Dùng thử". */
  isTrial?: boolean;
}

/** Tag trạng thái khách, màu theo `customerColor`. */
export function StatusTag({ status, daysLeft, warnDays, isTrial = false }: StatusTagProps) {
  const tag = (
    <Tag color={customerColor(status, daysLeft, warnDays)}>{CUSTOMER_STATUS_LABELS[status]}</Tag>
  );
  if (status === CustomerStatus.EXPIRING_SOON && isTrial) {
    return (
      <>
        {tag}
        <Tag color="blue">{TRIAL_LABEL}</Tag>
      </>
    );
  }
  return tag;
}
