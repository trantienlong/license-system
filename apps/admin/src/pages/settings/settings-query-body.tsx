import type { UseQueryResult } from '@tanstack/react-query';
import { Alert, Skeleton } from 'antd';
import type { ReactNode } from 'react';
import { apiErrorMessage } from '../../utils/api-error';

export interface SettingsQueryBodyProps<T> {
  query: UseQueryResult<T>;
  /** Nội dung khi đã có dữ liệu (form của Card, dựng với `initialValues` từ dữ liệu này). */
  children: (data: T) => ReactNode;
}

/**
 * Thân một Card cấu hình: đang tải thì Skeleton, tải lỗi thì Alert (UX mục 5), có dữ liệu thì form.
 * Form chỉ dựng từ dữ liệu tải sau khi Card mở (`isFetchedAfterMount`), không từ cache cũ: antd
 * Form không áp lại `initialValues` sau khi dựng, nên dữ liệu cũ sẽ đè cấu hình mới hơn khi lưu
 * (ví dụ gửi `pass: ''` xóa mật khẩu SMTP vừa đặt ở tab khác). Sau khi lưu, `setQueryData` vẫn
 * cập nhật dữ liệu mà không dựng lại form.
 */
export function SettingsQueryBody<T>({ query, children }: SettingsQueryBodyProps<T>) {
  if (query.isPending || !query.isFetchedAfterMount) {
    return <Skeleton active title={false} paragraph={{ rows: 4 }} />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={apiErrorMessage(query.error)} />;
  }
  return <>{children(query.data)}</>;
}
