import {
  AdminRole,
  DASHBOARD_CARDS,
  type DashboardCardKey,
  type DashboardCards,
  type DashboardQueryInput,
} from '@license-system/shared';
import { Alert, Card, Col, Flex, Row, Skeleton, Statistic, Typography, theme } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router';
import { useDashboard } from '../../api/dashboard';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';
import { DashboardCharts } from './dashboard-charts';
import { dashboardCardValue, revenueChangeText } from './dashboard-chart-data';
import { DashboardLists } from './dashboard-lists';

const { Title, Text } = Typography;

/** Thẻ bấm được: sang Lịch hết hạn ở đúng tab (UX 3.2). */
const CARD_LINKS: Readonly<Partial<Record<DashboardCardKey, string>>> = {
  expiringSoon: '/expiry?tab=warn',
  expired: '/expiry?tab=expired',
};

/** Hàng 10 thẻ số theo thứ tự UX 3.2 (4 cột, xuống dòng). */
function DashboardCardRow({ cards }: { cards: DashboardCards }) {
  const { token } = theme.useToken();
  const colors: Partial<Record<DashboardCardKey, string>> = {
    expiringSoon: token.orange,
    expired: token.colorError,
  };
  const change = revenueChangeText(cards.revenueMonthChange);

  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      {DASHBOARD_CARDS.map((card) => {
        const link = CARD_LINKS[card.key];
        const color = colors[card.key];
        const content = (
          <Card size="small" hoverable={link !== undefined} style={{ height: '100%' }}>
            <Statistic
              title={card.label}
              value={cards[card.key]}
              formatter={() => dashboardCardValue(card, cards)}
              styles={color ? { content: { color } } : undefined}
            />
            {card.key === 'revenueMonth' && change !== null && (
              <Text type="secondary">{change}</Text>
            )}
          </Card>
        );
        return (
          <Col key={card.key} xs={24} sm={12} lg={6}>
            {link ? (
              <Link to={link} style={{ display: 'block', height: '100%' }}>
                {content}
              </Link>
            ) : (
              content
            )}
          </Col>
        );
      })}
    </Row>
  );
}

/**
 * Trang Dashboard `/` (Story 6.2, FR-100, UX 3.2): 10 thẻ số, lưới biểu đồ hai cột và hai bảng nhỏ
 * "Sắp hết hạn" / "Đơn chờ thanh toán" (`GET /stats/dashboard`). Thẻ "Sắp hết hạn" và "Đã hết hạn"
 * mở Lịch hết hạn ở tab tương ứng. ADMIN lọc cả trang theo một nhân viên ("Nhân viên: Tất cả");
 * STAFF luôn chỉ thấy số của mình và không có biểu đồ "Top 5 nhân viên". Không có nút Xuất Excel.
 */
export function DashboardPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const [staffId, setStaffId] = useState<string>();
  const query = { staffId: isAdmin ? staffId : undefined } satisfies DashboardQueryInput;
  const dashboard = useDashboard(query);

  return (
    <>
      <Flex justify="space-between" align="center" wrap gap={12} style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Dashboard
        </Title>
        {isAdmin && me && (
          <Flex align="center" gap={8}>
            <Text>Nhân viên:</Text>
            <StaffSelect
              me={me}
              label="Nhân viên"
              placeholder="Tất cả"
              value={staffId}
              onChange={setStaffId}
            />
          </Flex>
        )}
      </Flex>
      {dashboard.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(dashboard.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {dashboard.isPending && (
        <>
          <Skeleton active title={false} paragraph={{ rows: 5 }} style={{ marginBottom: 16 }} />
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </>
      )}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {dashboard.data && (
        <>
          <DashboardCardRow cards={dashboard.data.cards} />
          <DashboardCharts summary={dashboard.data} />
          <DashboardLists
            expiringSoon={dashboard.data.expiringSoon}
            pendingOrders={dashboard.data.pendingOrders}
            loading={dashboard.isFetching}
          />
        </>
      )}
    </>
  );
}
