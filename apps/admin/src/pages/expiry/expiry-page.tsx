import {
  AdminRole,
  DEFAULT_PAGE_SIZE,
  expiryRangeLabel,
  type ExpiringQueryInput,
  type ExpiryRange,
} from '@license-system/shared';
import { Alert, Flex, Skeleton, Tabs, Typography } from 'antd';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useExpiring } from '../../api/expiry';
import { ExportButton } from '../../components/export-button';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { useWarnDays } from '../../hooks/use-warn-days';
import { apiErrorMessage } from '../../utils/api-error';
import { ExpiryCalendarView } from './expiry-calendar-view';
import { ExpiryCustomerTable } from './expiry-customer-table';
import { ExpiryRenewModal } from './expiry-renew-modal';
import { CALENDAR_TAB, EXPIRY_TABS, parseExpiryTab } from './expiry-tabs';

const { Title } = Typography;

const CALENDAR_LABEL = 'Lịch';

interface ExpiryRangeListProps {
  range: ExpiryRange;
  staffId: string | undefined;
  onRenew: (customerId: string) => void;
}

/** Một tab danh sách: `GET /stats/expiring?range=…`, phân trang ở server. */
function ExpiryRangeList({ range, staffId, onRenew }: ExpiryRangeListProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const list = useExpiring({ range, staffId, page, pageSize });

  return (
    <>
      {list.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(list.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {list.isPending && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng. */}
      {list.data && (
        <ExpiryCustomerTable
          data={list.data}
          loading={list.isFetching}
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

/** Khách đang gia hạn: giữ lại sau khi đóng (Modal QR của "Tạo đơn chờ thanh toán" còn mở). */
interface RenewTarget {
  id: string;
  open: boolean;
  /** Tăng mỗi lần bấm [Gia hạn]: mount lại Modal để tải lại chi tiết khách (kể cả sau một lần lỗi). */
  seq: number;
}

/**
 * Trang Lịch hết hạn `/expiry` (Story 6.4, FR-105, UX 3.9): tab Hôm nay · Trong `warnDays` ngày · 7
 * ngày · 30 ngày · Đã hết hạn chưa gia hạn (`GET /stats/expiring`) và Lịch (lịch tháng, bấm một ngày
 * để xem khách của ngày đó). Tab đang mở nằm trên URL (`?tab=warn`; thiếu hoặc lạ: Hôm nay), chỉ tab
 * đó được tải. ADMIN lọc theo nhân viên phụ trách; STAFF chỉ thấy khách của mình. Mỗi dòng có
 * [Gia hạn] (`RenewModal` của Story 2.9); gia hạn xong thì tab, lịch và danh sách theo ngày tải lại
 * (khóa query dưới `CUSTOMERS_KEY`). [Xuất Excel] ở tab danh sách tải file `lich-het-han` của tab.
 */
export function ExpiryPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const warnDays = useWarnDays();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseExpiryTab(searchParams.get('tab'));
  const [staffId, setStaffId] = useState<string>();
  const [renew, setRenew] = useState<RenewTarget | null>(null);
  const ownerId = isAdmin ? staffId : undefined;

  const openRenew = useCallback(
    (id: string) => setRenew((current) => ({ id, open: true, seq: (current?.seq ?? 0) + 1 })),
    [],
  );
  const closeRenew = useCallback(
    () => setRenew((current) => current && { ...current, open: false }),
    [],
  );

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Lịch hết hạn
        </Title>
        {tab !== CALENDAR_TAB && (
          <ExportButton
            path="/stats/expiring"
            params={{ range: tab, staffId: ownerId } satisfies ExpiringQueryInput}
          />
        )}
      </Flex>
      {isAdmin && me && (
        <Flex wrap gap={12} style={{ marginBottom: 16 }}>
          <StaffSelect me={me} label="Nhân viên" value={staffId} onChange={setStaffId} />
        </Flex>
      )}
      <Tabs
        activeKey={tab}
        onChange={(key) => setSearchParams({ tab: key })}
        items={EXPIRY_TABS.map((key) => ({
          key,
          label: key === CALENDAR_TAB ? CALENDAR_LABEL : expiryRangeLabel(key, warnDays),
        }))}
      />
      {tab === CALENDAR_TAB ? (
        <ExpiryCalendarView staffId={ownerId} onRenew={openRenew} />
      ) : (
        // Đổi tab hoặc nhân viên: về trang 1.
        <ExpiryRangeList
          key={`${tab}:${ownerId ?? ''}`}
          range={tab}
          staffId={ownerId}
          onRenew={openRenew}
        />
      )}
      {renew && (
        <ExpiryRenewModal
          key={renew.seq}
          customerId={renew.id}
          open={renew.open}
          onClose={closeRenew}
        />
      )}
    </>
  );
}
