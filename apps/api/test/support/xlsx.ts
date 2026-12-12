import type { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import type { Response as TestResponse, Test } from 'supertest';

/** `Content-Type` của file `.xlsx`. */
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Parser của superagent: gom cả body thành một `Buffer`, với mọi `Content-Type`. Ở Node, superagent
 * truyền vào stream của phản hồi (`IncomingMessage`).
 */
function collectBuffer(res: unknown, callback: (err: Error | null, body: Buffer) => void): void {
  const stream = res as Readable;
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  stream.on('end', () => callback(null, Buffer.concat(chunks)));
  stream.on('error', (err: Error) => callback(err, Buffer.concat(chunks)));
}

/** Gửi request và giữ body dạng `Buffer` (file Excel hay JSON lỗi đều vậy). */
export function asBuffer(req: Test): Test {
  return req.buffer(true).parse(collectBuffer);
}

/** Body JSON (ví dụ lỗi API) của một phản hồi đã gom bằng `asBuffer`. */
export function jsonBody(res: TestResponse): unknown {
  return JSON.parse((res.body as Buffer).toString('utf8'));
}

/** Một sheet đã đọc: tên, tiêu đề (dòng 1) và các dòng dữ liệu (giá trị ô, cột A là phần tử 0). */
export interface XlsxSheet {
  name: string;
  headers: string[];
  rows: unknown[][];
  worksheet: ExcelJS.Worksheet;
}

/** Đọc file Excel (body `Buffer`) bằng `exceljs`; file phải có đúng một sheet. */
export async function readXlsx(body: unknown): Promise<XlsxSheet> {
  if (!Buffer.isBuffer(body)) {
    throw new Error('Body không phải Buffer: gửi request qua asBuffer().');
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(body as unknown as ExcelJS.Buffer);
  if (workbook.worksheets.length !== 1) {
    throw new Error(`File có ${workbook.worksheets.length} sheet, mong đợi 1.`);
  }
  const worksheet = workbook.worksheets[0]!;
  const width = worksheet.getRow(1).cellCount;
  const valuesOf = (row: ExcelJS.Row): unknown[] =>
    Array.from({ length: width }, (_, i) => row.getCell(i + 1).value ?? null);
  const rows: unknown[][] = [];
  for (let n = 2; n <= worksheet.rowCount; n += 1) {
    rows.push(valuesOf(worksheet.getRow(n)));
  }
  return {
    name: worksheet.name,
    headers: valuesOf(worksheet.getRow(1)).map(String),
    rows,
    worksheet,
  };
}

/** Giá trị của cột có tiêu đề `header` trong mọi dòng. */
export function column(sheet: XlsxSheet, header: string): unknown[] {
  const index = sheet.headers.indexOf(header);
  if (index < 0) {
    throw new Error(`Không có cột ${header}: ${sheet.headers.join(', ')}`);
  }
  return sheet.rows.map((row) => row[index]);
}
