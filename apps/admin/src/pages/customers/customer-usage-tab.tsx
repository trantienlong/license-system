import {
  CUSTOMER_USAGE_DAYS,
  formatHours,
  formatOneDecimal,
  type CustomerUsageDays,
} from '@license-system/shared';
import { Alert, Card, Col, Flex, Row, Segmented, Skeleton, Statistic } from 'antd';
import { useState } from 'react';
import { useCustomerUsage } from '../../api/stats';
import { apiErrorMessage } from '../../utils/api-error';
import { CustomerMinutesChart } from './customer-usage-chart';

const DAY_OPTIONS = CUSTOMER_USAGE_DAYS.map((days) => ({ value: days, label: `${days} ngày` }));

export interface CustomerUsageTabProps {
  customerId: string;
}

/**
 * Tab Sử dụng của chi tiết khách (Story 6.5, FR-24, UX 3.5): biểu đồ cột phút dùng mỗi ngày trong 30
 * (mặc định) hoặc 90 ngày gần nhất theo giờ VN, tổng giờ và số phiên. Đổi số ngày thì hiện Skeleton
 * tới khi có số mới. Chỉ render khi tab được chọn.
 */
export function CustomerUsageTab({ customerId }: CustomerUsageTabProps) {
  const [days, setDays] = useState<CustomerUsageDays>(30);
  const usage = useCustomerUsage(customerId, days);

  return (
    <Flex vertical gap={16}>
      <Segmented<CustomerUsageDays>
        aria-label="Số ngày"
        options={DAY_OPTIONS}
        value={days}
        onChange={setDays}
        style={{ alignSelf: 'flex-start' }}
      />
      {usage.isPending && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {usage.error && <Alert type="error" showIcon title={apiErrorMessage(usage.error)} />}
      {usage.data && (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={12} md={8} xl={6}>
              <Card size="small">
                <Statistic
                  title="Tổng giờ"
                  value={usage.data.minutes}
                  formatter={(value) => formatHours(Number(value))}
                />
              </Card>
            </Col>
            <Col xs={12} md={8} xl={6}>
              <Card size="small">
                <Statistic
                  title="Số phiên"
                  value={usage.data.sessions}
                  formatter={(value) => formatOneDecimal(Number(value))}
                />
              </Card>
            </Col>
          </Row>
          <Card size="small" title="Phút sử dụng mỗi ngày">
            <CustomerMinutesChart usage={usage.data} />
          </Card>
        </>
      )}
    </Flex>
  );
}
