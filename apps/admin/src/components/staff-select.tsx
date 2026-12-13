import type { AdminMe } from '@license-system/shared';
import { Select } from 'antd';
import { useStaffList } from '../api/staff';

/** Số nhân viên tối đa của ô chọn (một trang `GET /staff`). */
const STAFF_OPTIONS_PAGE_SIZE = 100;

export interface StaffSelectProps {
  /** Người đang đăng nhập (ADMIN): luôn là lựa chọn đầu tiên. */
  me: AdminMe;
  /** Nhãn của ô (đọc màn hình) và chữ gợi ý, ví dụ "Người phụ trách", "Người tạo". */
  label: string;
  /** Chữ gợi ý khi chưa chọn ai (ví dụ "Tất cả" của Dashboard); mặc định là `label`. */
  placeholder?: string;
  value: string | undefined;
  onChange: (staffId: string | undefined) => void;
}

/**
 * Ô lọc theo người dùng web admin (chỉ ADMIN: `GET /staff` là route chỉ ADMIN): chính mình và các
 * nhân viên, tìm theo tên, xóa được. Dùng cho "Người phụ trách" (danh sách khách) và "Người tạo"
 * (trang Đơn hàng). Chỉ render cho ADMIN.
 */
export function StaffSelect({ me, label, placeholder, value, onChange }: StaffSelectProps) {
  const staff = useStaffList({ page: 1, pageSize: STAFF_OPTIONS_PAGE_SIZE });
  const options = [
    { value: me.id, label: me.fullName },
    ...(staff.data?.items ?? []).map((item) => ({ value: item.id, label: item.fullName })),
  ];
  return (
    <Select
      aria-label={label}
      allowClear
      showSearch={{ optionFilterProp: 'label' }}
      placeholder={placeholder ?? label}
      options={options}
      loading={staff.isLoading}
      value={value}
      onChange={(staffId?: string) => onChange(staffId)}
      style={{ width: 200 }}
    />
  );
}
