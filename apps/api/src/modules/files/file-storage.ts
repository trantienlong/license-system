/**
 * Nơi lưu file tải lên (logo công ty; ảnh biên lai ở Story 2.9). Khóa là đường dẫn tương đối dạng
 * `logos/<uuid>.png`, do server sinh, không lấy từ tên file người dùng gửi. Bản hiện tại lưu trên
 * đĩa (`LocalFileStorage`); bản S3 sau này cài cùng interface.
 */
export interface FileStorage {
  /** Ghi (hoặc ghi đè) file của `key`. */
  put(key: string, data: Buffer): Promise<void>;
  /** Nội dung file của `key`; null khi không có file. */
  get(key: string): Promise<Buffer | null>;
  /** Xóa file của `key`. Không có file thì bỏ qua, không lỗi. */
  delete(key: string): Promise<void>;
}

/** Token inject `FileStorage` (`FilesModule`). */
export const FILE_STORAGE = Symbol('FILE_STORAGE');
