import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { EXPORT_MAX_ROWS, ErrorCode } from '@license-system/shared';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { DateTime } from 'luxon';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { VN_ZONE, vnDate } from '../../common/time/vnTime';

/** `Content-Type` của file `.xlsx`. */
export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Số ký tự tối đa của một ô Excel; chuỗi dài hơn bị cắt. */
export const EXCEL_CELL_MAX_LENGTH = 32_767;

/** Số dòng đọc chi tiết mỗi lô khi xuất. */
export const EXPORT_BATCH_SIZE = 1000;

/**
 * Kiểu ô: chữ (`@`), số nguyên (`0`), số một chữ số thập phân (`0.0`, ví dụ tổng giờ), tiền VND số
 * nguyên (`#,##0`), ngày (`dd/mm/yyyy`), ngày giờ (`dd/mm/yyyy hh:mm`). Ngày giờ ghi theo giờ VN.
 */
export type ExportCellType = 'text' | 'int' | 'decimal' | 'money' | 'date' | 'datetime';

export type ExportCellValue = string | number | Date | null;

export interface ExportColumn<T> {
  /** Tiêu đề cột (dòng 1), tiếng Việt. */
  header: string;
  /** Độ rộng cột (số ký tự). */
  width?: number;
  /** Mặc định `text`. */
  type?: ExportCellType;
  /** Giá trị ô của một dòng; `null` là ô trống. */
  value: (row: T) => ExportCellValue;
}

export interface ExportOptions<T> {
  /** Tên danh sách viết thường không dấu, ví dụ `khach-hang`: file là `khach-hang_YYYY-MM-DD.xlsx`. */
  fileName: string;
  /** Tên sheet (duy nhất). */
  sheetName: string;
  columns: readonly ExportColumn<T>[];
  /** Các dòng theo đúng thứ tự của file, đọc dần (ví dụ `rowsInIdOrder`). */
  rowsIterator: AsyncIterable<T>;
}

const NUM_FMT: Readonly<Record<ExportCellType, string>> = {
  text: '@',
  int: '0',
  decimal: '0.0',
  money: '#,##0',
  date: 'dd/mm/yyyy',
  datetime: 'dd/mm/yyyy hh:mm',
};

/**
 * Mốc `d` dạng ô ngày của Excel mang giờ VN: exceljs ghi `Date` theo giờ UTC của nó, nên trả `Date`
 * có giờ UTC bằng giờ VN của `d` (không phụ thuộc múi giờ của máy chủ).
 */
export function excelVnDate(d: Date): Date {
  return DateTime.fromJSDate(d, { zone: VN_ZONE })
    .setZone('UTC', { keepLocalTime: true })
    .toJSDate();
}

/**
 * Đọc dần các dòng của `ids` (danh sách id đã chụp theo đúng thứ tự của file), mỗi lô `batchSize` id
 * một lần `load`, rồi trả các dòng theo đúng thứ tự của `ids`. id không còn trong kết quả của `load`
 * (dòng đã bị xóa hoặc ra khỏi phạm vi trong lúc xuất) bị bỏ qua.
 */
export async function* rowsInIdOrder<Id, Row>(
  ids: readonly Id[],
  load: (chunk: Id[]) => Promise<readonly Row[]>,
  idOf: (row: Row) => Id,
  batchSize = EXPORT_BATCH_SIZE,
): AsyncGenerator<Row, void, undefined> {
  for (let start = 0; start < ids.length; start += batchSize) {
    const chunk = ids.slice(start, start + batchSize);
    const rows = await load(chunk);
    const byId = new Map(rows.map((row) => [idOf(row), row]));
    for (const id of chunk) {
      const row = byId.get(id);
      if (row !== undefined) {
        yield row;
      }
    }
  }
}

function cellValue<T>(column: ExportColumn<T>, row: T): ExportCellValue {
  const value = column.value(row);
  if (value instanceof Date) {
    return excelVnDate(value);
  }
  if (typeof value === 'string' && value.length > EXCEL_CELL_MAX_LENGTH) {
    return value.slice(0, EXCEL_CELL_MAX_LENGTH);
  }
  return value;
}

/**
 * Xuất danh sách ra file Excel (Story 6.1, architecture mục 7): một sheet, dòng 1 là tiêu đề in đậm,
 * ghi theo stream thẳng vào response (`exceljs` streaming writer), tối đa `EXPORT_MAX_ROWS` dòng.
 * Người gọi chụp danh sách id (`take: EXPORT_MAX_ROWS + 1`), gọi `assertWithinLimit` rồi mới gọi
 * `stream`: lỗi trước đó (quyền, 404, 413) là JSON lỗi bình thường, không byte file nào được gửi.
 * Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class ExportService {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Nhiều hơn `EXPORT_MAX_ROWS` dòng: 413 `EXPORT_TOO_LARGE`, `details: { limit }`. */
  assertWithinLimit(count: number): void {
    if (count > EXPORT_MAX_ROWS) {
      throw new AppException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.EXPORT_TOO_LARGE, {
        limit: EXPORT_MAX_ROWS,
      });
    }
  }

  /**
   * Ghi file vào `res`: đặt header (tên file `<fileName>_<ngày VN hôm nay>.xlsx`, tải về, không
   * cache), dòng tiêu đề, rồi từng dòng của `rowsIterator` (dừng nếu người dùng đã đóng kết nối).
   * Chỉ resolve khi response đã kết thúc. Lỗi sau khi bắt đầu ghi: hủy response (`res.destroy`) rồi
   * ném lại (filter thấy header đã gửi nên không gửi JSON).
   */
  async stream<T>(res: Response, options: ExportOptions<T>): Promise<void> {
    const fileName = `${options.fileName}_${vnDate(this.clock.now())}.xlsx`;
    res.status(HttpStatus.OK);
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    // Theo dõi từ trước khi ghi: response kết thúc, hoặc người dùng đóng kết nối giữa chừng (bị từ
    // chối). Gắn sẵn một handler để lần từ chối lúc chưa `await` không thành lỗi không bắt.
    const done = finished(res);
    done.catch(() => undefined);
    try {
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: res,
        useStyles: true,
        useSharedStrings: false,
      });
      const sheet = workbook.addWorksheet(options.sheetName);
      // Định dạng số theo cột: ô dữ liệu nhận định dạng của cột.
      sheet.columns = options.columns.map((column) => ({
        width: column.width,
        style: { numFmt: NUM_FMT[column.type ?? 'text'] },
      }));
      const header = sheet.addRow(options.columns.map((column) => column.header));
      header.eachCell((cell) => {
        cell.style = { font: { bold: true } };
      });
      header.commit();
      for await (const row of options.rowsIterator) {
        if (res.destroyed) {
          // Người dùng đã đóng kết nối: không còn ai nhận file, dừng đọc.
          return;
        }
        if (res.writableNeedDrain) {
          // Người dùng tải chậm: exceljs đệm không giới hạn, nên chờ response nhận hết phần đang đệm
          // rồi mới thêm dòng. Kết nối đóng trong lúc chờ thì `done` bị từ chối, kết thúc như dưới.
          await Promise.race([once(res, 'drain'), done]);
          if (res.destroyed) {
            return;
          }
        }
        sheet.addRow(options.columns.map((column) => cellValue(column, row))).commit();
      }
      sheet.commit();
      // `workbook.commit()` chờ stream đích `finish`: nếu kết nối đóng giữa chừng thì `done` bị từ
      // chối trước, không chờ mãi.
      await Promise.all([workbook.commit(), done]);
    } catch (err) {
      if (isPrematureClose(err)) {
        // Người dùng đóng kết nối khi file đang ghi: không phải lỗi hệ thống.
        return;
      }
      if (!res.destroyed) {
        res.destroy(err instanceof Error ? err : undefined);
      }
      throw err;
    }
  }
}

/** Lỗi của `finished(res)` khi response đóng trước khi ghi xong (người dùng hủy tải). */
function isPrematureClose(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'ERR_STREAM_PREMATURE_CLOSE'
  );
}
