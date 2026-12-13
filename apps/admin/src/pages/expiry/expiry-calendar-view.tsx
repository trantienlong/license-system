import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { DEFAULT_PAGE_SIZE, type CustomerListQueryInput } from '@license-system/shared';
import { Alert, Badge, Button, Calendar, Flex, Skeleton, Typography, theme } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useCustomers } from '../../api/customers';
import { useExpiryCalendar } from '../../api/expiry';
import { ExportButton } from '../../components/export-button';
import { useWarnDays } from '../../hooks/use-warn-days';
import { apiErrorMessage } from '../../utils/api-error';
import { vnDateString, vnDay } from '../../utils/vn-time';
import { ExpiryCustomerTable } from './expiry-customer-table';
import { expiryDayColor } from './expiry-day-color';

const { Text, Title } = Typography;

const MONTH_FORMAT = 'YYYY-MM';
const DATE_FORMAT = 'YYYY-MM-DD';
const CALENDAR_WIDTH = 380;

interface ExpiryDayListProps {
  /** Ngày VN `YYYY-MM-DD`. */
  date: string;
  staffId: string | undefined;
  onRenew: (customerId: string) => void;
}

/**
 * Khách hết hạn trong một ngày (bấm ô của lịch): `GET /customers?expiresFrom=<ngày>&expiresTo=<ngày>`
 * (cùng phạm vi, gồm khách bị khóa, nên số dòng bằng badge của ô), theo mã; ADMIN chọn nhân viên thì
 * lọc `ownerId`. [Xuất Excel] tải file `khach-hang` cùng bộ lọc (Story 6.1).
 */
function ExpiryDayList({ date, staffId, onRenew }: ExpiryDayListProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const filters = {
    expiresFrom: date,
    expiresTo: date,
    ownerId: staffId,
    sort: 'code:asc',
  } satisfies CustomerListQueryInput;
  const customers = useCustomers({ ...filters, page, pageSize });

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 12 }}>
        <Title level={5} style={{ margin: 0 }}>
          {`Khách hết hạn ngày ${dayjs(date).format('DD/MM/YYYY')}`}
        </Title>
        <ExportButton path="/customers" params={filters} />
      </Flex>
      {customers.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(customers.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {customers.isPending && <Skeleton active title={false} paragraph={{ rows: 4 }} />}
      {customers.data && (
        <ExpiryCustomerTable
          data={customers.data}
          loading={customers.isFetching}
          page={page}
          pageSize={pageSize}
          onPageChange={(nextPage, nextPageSize) => {
            setPage(nextPage);
            setPageSize(nextPageSize);
          }}
          onRenew={onRenew}
        />
      )}
    </>
  );
}

export interface ExpiryCalendarViewProps {
  /** Người phụ trách ADMIN đã chọn; `undefined` là mọi khách trong phạm vi. */
  staffId: string | undefined;
  onRenew: (customerId: string) => void;
}

/**
 * Chế độ Lịch của trang Lịch hết hạn (Story 6.4, UX 3.9): Ant `Calendar` dạng tháng (mở ở tháng hiện
 * tại theo giờ VN), mỗi ô có khách hiện badge số khách (`GET /stats/expiry-calendar`), màu theo số
 * ngày còn lại của ngày đó (`expiryDayColor`). "Tháng trước" / "Tháng sau" đổi tháng và bỏ chọn ngày;
 * bấm một ô của tháng đang xem chọn ngày đó và hiện danh sách khách của ngày bên dưới. Ô của tháng
 * bên cạnh bị khóa (không có badge vì số chỉ của tháng đang xem).
 */
export function ExpiryCalendarView({ staffId, onRenew }: ExpiryCalendarViewProps) {
  const warnDays = useWarnDays();
  const { token } = theme.useToken();
  // `Dayjs` giờ máy mang ngày VN: ô của lịch là ngày VN.
  const [month, setMonth] = useState<Dayjs>(() => vnDay(new Date()));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const monthKey = month.format(MONTH_FORMAT);
  const calendar = useExpiryCalendar({ month: monthKey, staffId });
  // Chỉ vẽ badge khi số đã là của tháng và nhân viên đang xem (không vẽ số cũ khi đang tải).
  const counts = new Map(
    calendar.data?.month === monthKey && !calendar.isPlaceholderData
      ? calendar.data.days.map((day) => [day.date, day.count])
      : [],
  );
  const today = vnDateString(new Date());

  const changeMonth = (delta: number) => {
    setMonth((current) => current.add(delta, 'month'));
    setSelectedDate(null);
  };

  return (
    <>
      {calendar.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(calendar.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <div
        style={{
          maxWidth: CALENDAR_WIDTH,
          marginBottom: 16,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: token.borderRadiusLG,
        }}
      >
        <Calendar
          fullscreen={false}
          value={selectedDate ? dayjs(selectedDate) : month}
          disabledDate={(date) => !date.isSame(month, 'month')}
          headerRender={() => (
            <Flex justify="space-between" align="center" style={{ padding: 8 }}>
              <Button
                aria-label="Tháng trước"
                icon={<LeftOutlined />}
                onClick={() => changeMonth(-1)}
              />
              <Text strong>{`Tháng ${month.format('MM/YYYY')}`}</Text>
              <Button
                aria-label="Tháng sau"
                icon={<RightOutlined />}
                onClick={() => changeMonth(1)}
              />
            </Flex>
          )}
          cellRender={(date, info) => {
            if (info.type !== 'date') {
              return null;
            }
            const key = date.format(DATE_FORMAT);
            const count = counts.get(key);
            if (!count) {
              return null;
            }
            // Góc trên bên phải ô ngày (ô của lịch nhỏ chỉ cao một dòng chữ).
            return (
              <span style={{ position: 'absolute', top: -8, insetInlineEnd: -12, lineHeight: 1 }}>
                <Badge size="small" count={count} color={expiryDayColor(key, today, warnDays)} />
              </span>
            );
          }}
          onSelect={(date, { source }) => {
            if (source !== 'date') {
              return;
            }
            setSelectedDate(date.format(DATE_FORMAT));
            setMonth(date);
          }}
        />
      </div>
      {selectedDate && (
        <ExpiryDayList
          key={`${selectedDate}:${staffId ?? ''}`}
          date={selectedDate}
          staffId={staffId}
          onRenew={onRenew}
        />
      )}
    </>
  );
}
