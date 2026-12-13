import {
  LOGIN_RESULT_LABELS,
  LOGIN_UNKNOWN_CUSTOMER_LABEL,
  LoginResult,
  loginReasonLabel,
  type LoginEventItem,
} from '@license-system/shared';
import { Flex, Tag, Typography, type TableColumnType, type TableColumnsType } from 'antd';
import { Link } from 'react-router';
import { formatVnDateTime } from '../utils/vn-time';

const { Text } = Typography;

const EMPTY = '—';

function orEmpty(value: string | null): string {
  return value === null || value === '' ? EMPTY : value;
}

/**
 * Khách của lượt: họ tên (link tới tab Lịch sử đăng nhập của khách) và mã; lượt không xác định được
 * khách thì "Không xác định" và username đã nhập.
 */
const CUSTOMER_COLUMN: TableColumnType<LoginEventItem> = {
  title: 'Khách',
  key: 'customer',
  render: (_, item) =>
    item.customerId === null ? (
      <Flex vertical>
        <span>{LOGIN_UNKNOWN_CUSTOMER_LABEL}</span>
        <Text type="secondary">{item.usernameAttempted}</Text>
      </Flex>
    ) : (
      <Flex vertical>
        <Link to={`/customers/${item.customerId}?tab=logins`}>{orEmpty(item.customerName)}</Link>
        <Text type="secondary">{orEmpty(item.customerCode)}</Text>
      </Flex>
    ),
};

export interface LoginEventColumnsOptions {
  /** Có cột Khách (trang Đăng nhập); tab của một khách thì không. */
  withCustomer: boolean;
}

/**
 * Cột của bảng lượt đăng nhập phần mềm (Story 6.6): trang Đăng nhập và tab Lịch sử đăng nhập của chi
 * tiết khách. Thời gian theo giờ VN, kết quả là Tag xanh / đỏ, lý do bằng nhãn tiếng Việt
 * (`loginReasonLabel`), ô trống là "—".
 */
export function loginEventColumns({
  withCustomer,
}: LoginEventColumnsOptions): TableColumnsType<LoginEventItem> {
  return [
    {
      title: 'Thời gian',
      key: 'createdAt',
      render: (_, item) => formatVnDateTime(item.createdAt),
    },
    ...(withCustomer ? [CUSTOMER_COLUMN] : []),
    {
      title: 'Kết quả',
      key: 'result',
      render: (_, item) => (
        <Tag color={item.result === LoginResult.SUCCESS ? 'green' : 'red'}>
          {LOGIN_RESULT_LABELS[item.result]}
        </Tag>
      ),
    },
    {
      title: 'Lý do',
      key: 'reason',
      render: (_, item) => loginReasonLabel(item.reason) ?? EMPTY,
    },
    { title: 'IP', key: 'ip', render: (_, item) => orEmpty(item.ip) },
    { title: 'Thiết bị', key: 'deviceName', render: (_, item) => orEmpty(item.deviceName) },
    { title: 'Hệ điều hành', key: 'os', render: (_, item) => orEmpty(item.os) },
    { title: 'Phiên bản', key: 'appVersion', render: (_, item) => orEmpty(item.appVersion) },
  ];
}
