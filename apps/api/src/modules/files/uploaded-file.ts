/**
 * Phần của một file multer (lưu trong bộ nhớ) mà các route tải lên dùng: logo công ty, ảnh biên lai.
 * Khai báo tại chỗ, không cần `@types/multer`.
 */
export interface MemoryFile {
  buffer: Buffer;
  size: number;
}
