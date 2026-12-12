import { App, Button } from 'antd';
import type { ReactNode } from 'react';
import { useDownloadXlsx } from '../api/exports';
import { apiErrorMessage } from '../utils/api-error';

export interface ExportButtonProps {
  /** Đường dẫn của danh sách, ví dụ `/customers`. */
  path: string;
  /** Bộ lọc đang áp dụng (không có `page`, `pageSize`); `format=xlsx` được thêm khi gửi. */
  params?: Readonly<Record<string, unknown>>;
  children?: ReactNode;
}

/**
 * Nút [Xuất Excel] (Story 6.1, UX 3.3, 3.8): tải file của `path` với `params`, lưu với tên server
 * đặt. Đang tải thì nút quay (Spin) và không bấm lại được; lỗi (ví dụ quá 50.000 dòng) hiện
 * `message.error` với thông điệp của server. Không biết gì về trang: chỉ nhận `path` và `params`.
 */
export function ExportButton({ path, params, children = 'Xuất Excel' }: ExportButtonProps) {
  const { message } = App.useApp();
  const download = useDownloadXlsx();

  const onClick = () => {
    download.mutate(
      { path, params },
      { onError: (err) => void message.error(apiErrorMessage(err)) },
    );
  };

  return (
    <Button loading={download.isPending} onClick={onClick}>
      {children}
    </Button>
  );
}
