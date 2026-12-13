import type { CustomerListItem } from '@license-system/shared';
import { Select } from 'antd';
import { useEffect, useState } from 'react';
import { useCustomerOptions } from '../api/customers';

/** Thời gian chờ sau lần gõ cuối rồi mới tìm (ms). */
const SEARCH_DELAY_MS = 300;

const LABEL = 'Khách';
const NOT_FOUND_TEXT = 'Không tìm thấy khách.';

interface CustomerOption {
  value: string;
  label: string;
}

function toOption(customer: Pick<CustomerListItem, 'id' | 'code' | 'fullName'>): CustomerOption {
  return { value: customer.id, label: `${customer.code} · ${customer.fullName}` };
}

export interface CustomerSelectProps {
  value: string | undefined;
  onChange: (customerId: string | undefined) => void;
}

/**
 * Ô chọn một khách (bộ lọc của trang Đăng nhập, Story 6.6): tìm ở server qua `GET /customers?q=`
 * (chỉ khách trong phạm vi của người dùng), từ khóa gửi sau khi ngừng gõ 300 ms, tối đa 20 khách.
 * Nhãn `<mã> · <họ tên>`; khách đang chọn giữ nhãn khi danh sách đổi theo từ khóa. Xóa được.
 */
export function CustomerSelect({ value, onChange }: CustomerSelectProps) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<CustomerOption>();
  const customers = useCustomerOptions(q);

  useEffect(() => {
    const timer = setTimeout(() => setQ(search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const options = (customers.data?.items ?? []).map(toOption);
  if (
    value !== undefined &&
    chosen?.value === value &&
    !options.some((option) => option.value === value)
  ) {
    // Khách đang chọn không có trong kết quả tìm hiện tại: vẫn hiện đúng nhãn.
    options.unshift(chosen);
  }

  return (
    <Select<string, CustomerOption>
      aria-label={LABEL}
      allowClear
      showSearch={{ filterOption: false, onSearch: setSearch }}
      placeholder={LABEL}
      options={options}
      loading={customers.isFetching}
      notFoundContent={customers.isFetching ? null : NOT_FOUND_TEXT}
      value={value}
      onChange={(customerId?: string, option?: CustomerOption | CustomerOption[]) => {
        setChosen(option === undefined || Array.isArray(option) ? undefined : option);
        // Ô tìm tự xóa chữ khi chọn: lần mở sau liệt kê lại từ đầu.
        setSearch('');
        onChange(customerId);
      }}
      style={{ width: 260 }}
    />
  );
}
