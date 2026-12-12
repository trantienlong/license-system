import { useMutation } from '@tanstack/react-query';
import { AxiosHeaders } from 'axios';
import { saveBlob } from '../utils/save-blob';
import { http } from './http';
import { parseBlobError } from './image';

/** Tên file khi phản hồi không có `Content-Disposition` đọc được. */
export const FALLBACK_EXPORT_FILE_NAME = 'export.xlsx';

/** Tham số của một lần tải: đường dẫn danh sách và bộ lọc đang áp dụng (không có `page`, `pageSize`). */
export interface DownloadXlsxInput {
  /** Đường dẫn của danh sách, ví dụ `/customers`. */
  path: string;
  /** Bộ lọc gửi kèm; giá trị `undefined` bị bỏ. */
  params?: Readonly<Record<string, unknown>>;
}

/**
 * Tên file trong `Content-Disposition: attachment; filename="…"` (server đặt, ví dụ
 * `khach-hang_2026-12-04.xlsx`); không có thì `FALLBACK_EXPORT_FILE_NAME`.
 */
export function exportFileName(disposition: unknown): string {
  if (typeof disposition !== 'string') {
    return FALLBACK_EXPORT_FILE_NAME;
  }
  const match = /filename="([^"]+)"|filename=([^;\s]+)/i.exec(disposition);
  const name = match?.[1] ?? match?.[2];
  return name ? name.trim() : FALLBACK_EXPORT_FILE_NAME;
}

/**
 * Tải file Excel của một danh sách (Story 6.1): `GET path?…params&format=xlsx` qua `http` (có Bearer
 * và tự làm mới token như mọi request, không dùng `window.open`), rồi lưu với tên server đặt. Lỗi
 * (ví dụ 413 `EXPORT_TOO_LARGE`) có body JSON trong Blob: đọc lại trước khi ném tiếp để
 * `apiErrorMessage` báo đúng câu của server; không lưu file.
 */
export async function downloadXlsx({ path, params }: DownloadXlsxInput): Promise<void> {
  try {
    const response = await http.get<Blob>(path, {
      params: { ...params, format: 'xlsx' },
      responseType: 'blob',
    });
    const disposition = AxiosHeaders.from(response.headers as AxiosHeaders).get(
      'Content-Disposition',
    );
    saveBlob(response.data, exportFileName(disposition));
  } catch (err) {
    await parseBlobError(err);
    throw err;
  }
}

/** Tải file Excel (chỉ đọc: không tải lại query nào); `isPending` cho nút đang tải. */
export function useDownloadXlsx() {
  return useMutation({ mutationFn: downloadXlsx });
}
