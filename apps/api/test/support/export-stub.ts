import {
  ExportService,
  type ExportCellValue,
  type ExportOptions,
} from '../../src/modules/exports/export.service';

/** Một lần `ExportService.stream` mà stub nhận: tên file, sheet, tiêu đề cột và giá trị từng ô. */
export interface CapturedExport {
  res: unknown;
  fileName: string;
  sheetName: string;
  headers: string[];
  /** Giá trị ô (trước khi đổi sang giờ VN của Excel), theo thứ tự dòng của file. */
  rows: ExportCellValue[][];
}

/**
 * `ExportService` giả cho unit test của các service danh sách (Story 6.1): `assertWithinLimit` như
 * thật, `stream` không ghi file mà đọc hết `rowsIterator` và giữ lại giá trị từng ô trong `captured`.
 */
export function exportStub() {
  const real = new ExportService({ now: () => new Date() });
  const captured: CapturedExport[] = [];
  const stub = {
    assertWithinLimit: jest.fn((count: number) => real.assertWithinLimit(count)),
    stream: jest.fn(async (res: unknown, options: ExportOptions<unknown>): Promise<void> => {
      const rows: ExportCellValue[][] = [];
      for await (const row of options.rowsIterator) {
        rows.push(options.columns.map((column) => column.value(row)));
      }
      captured.push({
        res,
        fileName: options.fileName,
        sheetName: options.sheetName,
        headers: options.columns.map((column) => column.header),
        rows,
      });
    }),
  };
  return { exports: stub as unknown as ExportService, stub, captured };
}
