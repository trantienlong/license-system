import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ErrorCode, RECEIPT_IMAGE_TYPE_MESSAGE } from '@license-system/shared';
import { AppException } from '../../common/errors/app.exception';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { type ImageType, detectImageType } from '../files/image-type';
import type { MemoryFile } from '../files/uploaded-file';

/** Thư mục (tiền tố khóa) của ảnh biên lai trong FileStorage. */
export const RECEIPT_KEY_PREFIX = 'receipts/';

const RECEIPT_EXTENSIONS: Readonly<Record<ImageType, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Ảnh biên lai đã lưu: nội dung và loại ảnh theo magic bytes (làm `Content-Type`). */
export interface ReceiptImage {
  data: Buffer;
  contentType: ImageType;
}

/**
 * Ảnh biên lai khi xác nhận đã thu (Story 2.9, architecture 6.4): kiểm tra loại theo magic bytes
 * (JPEG, PNG, WebP), ghi qua `FileStorage` trước khi mở transaction với khóa do server sinh
 * (`receipts/<uuid>.<đuôi>`), và xóa file khi phần việc sau đó lỗi, để không còn file mồ côi. Đọc lại
 * ảnh cho `GET /orders/:id/receipt-image` (Story 2.12) bằng `read`.
 */
@Injectable()
export class ReceiptImageService {
  private readonly logger = new Logger(ReceiptImageService.name);

  constructor(@Inject(FILE_STORAGE) private readonly storage: FileStorage) {}

  /**
   * Không có file: chạy `work(null)`. Có file: loại không phải ảnh JPEG / PNG / WebP thì 400 ở
   * trường `receiptImage` (không ghi gì, không chạy `work`); ngược lại ghi file rồi chạy `work(khóa)`.
   * `work` lỗi thì xóa file vừa ghi (xóa lỗi chỉ ghi log) rồi ném lại lỗi gốc.
   */
  async run<T>(file: MemoryFile | undefined, work: (key: string | null) => Promise<T>): Promise<T> {
    if (!file) {
      return work(null);
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
        fields: [{ field: 'receiptImage', message: RECEIPT_IMAGE_TYPE_MESSAGE }],
      });
    }
    const key = `${RECEIPT_KEY_PREFIX}${randomUUID()}.${RECEIPT_EXTENSIONS[type]}`;
    await this.storage.put(key, file.buffer);
    try {
      return await work(key);
    } catch (err) {
      await this.deleteQuietly(key);
      throw err;
    }
  }

  /**
   * Ảnh của `key` và loại ảnh theo magic bytes. Không có file, hoặc nội dung không phải ảnh JPEG / PNG
   * / WebP (không dựa vào đuôi của khóa): null.
   */
  async read(key: string): Promise<ReceiptImage | null> {
    const data = await this.storage.get(key);
    if (data === null) {
      return null;
    }
    const contentType = detectImageType(data);
    return contentType === null ? null : { data, contentType };
  }

  /** Xóa file, lỗi chỉ ghi log cảnh báo (không có nội dung file trong log). */
  private async deleteQuietly(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch (err) {
      this.logger.warn(
        `Không xóa được file ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
