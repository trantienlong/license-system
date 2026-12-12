import axios from 'axios';
import { http } from './http';

function readBlob(blob: Blob, as: 'dataUrl' | 'text'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Không đọc được dữ liệu ảnh.'));
    if (as === 'dataUrl') {
      reader.readAsDataURL(blob);
    } else {
      reader.readAsText(blob);
    }
  });
}

/**
 * Request `responseType: 'blob'` lỗi thì body lỗi JSON của API cũng là Blob: đọc lại thành object
 * để `apiErrorCode` / `apiErrorMessage` hiểu được. Không đọc được thì giữ nguyên.
 */
export async function parseBlobError(err: unknown): Promise<void> {
  if (!axios.isAxiosError(err) || !err.response || !(err.response.data instanceof Blob)) {
    return;
  }
  try {
    err.response.data = JSON.parse(await readBlob(err.response.data, 'text')) as unknown;
  } catch {
    // Body không phải JSON: để nguyên, `apiErrorMessage` báo lỗi hệ thống.
  }
}

/**
 * `GET url` của một file cần Bearer (ảnh, phiếu thu PDF: không dùng thẳng URL làm `src` / `href`
 * được), trả nội dung dạng `Blob`. Lỗi có body JSON của API thì body được đọc lại trước khi ném tiếp,
 * để `apiErrorMessage` báo đúng câu của API.
 */
export async function fetchBlob(url: string, params?: object): Promise<Blob> {
  try {
    const { data } = await http.get<Blob>(url, { params, responseType: 'blob' });
    return data;
  } catch (err) {
    await parseBlobError(err);
    throw err;
  }
}

/**
 * `GET url` của một ảnh cần Bearer, trả data URL để đặt vào `img` hoặc link tải về. Lỗi như
 * `fetchBlob`.
 */
export async function fetchImageDataUrl(url: string, params?: object): Promise<string> {
  return readBlob(await fetchBlob(url, params), 'dataUrl');
}
