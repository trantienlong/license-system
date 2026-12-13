import { Writable } from 'node:stream';
import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { AppException } from '../../common/errors/app.exception';
import {
  EXCEL_CELL_MAX_LENGTH,
  type ExportColumn,
  ExportService,
  XLSX_CONTENT_TYPE,
  excelVnDate,
  rowsInIdOrder,
} from './export.service';

/** 00:30 ngày 04/12/2026 giờ VN. */
const NOW = new Date('2026-12-03T17:30:00.000Z');

/** Response giả: ghi lại status, header và các byte đã gửi. */
class FakeResponse extends Writable {
  statusCode = 0;
  readonly headers: Record<string, string> = {};
  private readonly chunks: Buffer[] = [];

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, value: string): this {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }

  body(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

interface Row {
  name: string;
  count: number | null;
  amount: number;
  at: Date | null;
  day: Date;
}

const COLUMNS: readonly ExportColumn<Row>[] = [
  { header: 'Tên', width: 20, value: (row) => row.name },
  { header: 'Số lượng', type: 'int', value: (row) => row.count },
  { header: 'Thực thu', type: 'money', value: (row) => row.amount },
  { header: 'Lúc', type: 'datetime', value: (row) => row.at },
  { header: 'Ngày', type: 'date', value: (row) => row.day },
];

async function* fromArray<T>(rows: readonly T[]): AsyncGenerator<T> {
  for (const row of rows) {
    yield row;
  }
}

function makeService(): ExportService {
  return new ExportService({ now: () => NOW });
}

async function readSheets(res: FakeResponse): Promise<ExcelJS.Worksheet[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(res.body() as unknown as ExcelJS.Buffer);
  return workbook.worksheets;
}

async function exportRows(rows: readonly Row[]): Promise<{
  res: FakeResponse;
  sheet: ExcelJS.Worksheet;
}> {
  const res = new FakeResponse();
  await makeService().stream(res as unknown as Response, {
    fileName: 'khach-hang',
    sheetName: 'Khách hàng',
    columns: COLUMNS,
    rowsIterator: fromArray(rows),
  });
  const sheets = await readSheets(res);
  expect(sheets).toHaveLength(1);
  return { res, sheet: sheets[0]! };
}

const ROW: Row = {
  name: 'Nguyễn Văn Một',
  count: 3,
  amount: 1_234_567,
  at: new Date('2026-12-03T16:59:59.000Z'),
  day: new Date('2026-12-02T17:00:00.000Z'),
};

describe('ExportService', () => {
  it('sends a download with the VN date of the clock in the file name, not cached', async () => {
    const { res } = await exportRows([]);

    expect(res.statusCode).toBe(200);
    expect(res.headers).toEqual({
      'content-type': XLSX_CONTENT_TYPE,
      'content-disposition': 'attachment; filename="khach-hang_2026-12-04.xlsx"',
      'cache-control': 'no-store',
    });
    expect(res.writableFinished).toBe(true);
  });

  it('writes one sheet with a bold Vietnamese header row, then one row per item in order', async () => {
    const { sheet } = await exportRows([ROW, { ...ROW, name: 'Lê Thị Hai', count: 1 }]);

    expect(sheet.name).toBe('Khách hàng');
    expect(sheet.rowCount).toBe(3);
    const header = sheet.getRow(1);
    expect(header.values).toEqual([undefined, 'Tên', 'Số lượng', 'Thực thu', 'Lúc', 'Ngày']);
    header.eachCell((cell) => expect(cell.font?.bold).toBe(true));
    expect(sheet.getCell('A2').value).toBe('Nguyễn Văn Một');
    expect(sheet.getCell('A3').value).toBe('Lê Thị Hai');
    expect(sheet.getCell('B3').value).toBe(1);
    expect(sheet.getColumn(1).width).toBe(20);
  });

  it('formats money, integers, text, VN date-times and dates (TZ=UTC)', async () => {
    expect(process.env.TZ).toBe('UTC');
    const { sheet } = await exportRows([ROW]);

    const text = sheet.getCell('A2');
    expect(text.numFmt).toBe('@');
    const count = sheet.getCell('B2');
    expect(count.value).toBe(3);
    expect(count.numFmt).toBe('0');
    const money = sheet.getCell('C2');
    expect(money.value).toBe(1_234_567);
    expect(money.numFmt).toBe('#,##0');
    // 16:59:59Z = 23:59:59 ngày 03/12 giờ VN: ô ngày giờ Excel mang giờ VN.
    const at = sheet.getCell('D2');
    expect(at.numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(at.value).toEqual(new Date('2026-12-03T23:59:59.000Z'));
    // 17:00Z ngày 02/12 = 00:00 ngày 03/12 giờ VN.
    const day = sheet.getCell('E2');
    expect(day.numFmt).toBe('dd/mm/yyyy');
    expect(day.value).toEqual(new Date('2026-12-03T00:00:00.000Z'));
  });

  it('writes decimal cells as numbers with one decimal digit (0.0)', async () => {
    const res = new FakeResponse();
    await makeService().stream(res as unknown as Response, {
      fileName: 'su-dung',
      sheetName: 'Sử dụng',
      columns: [
        { header: 'Ngày', value: (row: { day: string; hours: number }) => row.day },
        { header: 'Tổng giờ', type: 'decimal', value: (row) => row.hours },
      ],
      rowsIterator: fromArray([
        { day: '08/12/2026', hours: 3.5 },
        { day: '09/12/2026', hours: 10 },
      ]),
    });
    const [sheet] = await readSheets(res);

    expect(sheet!.getCell('B2').value).toBe(3.5);
    expect(sheet!.getCell('B2').numFmt).toBe('0.0');
    expect(sheet!.getCell('B3').value).toBe(10);
    expect(sheet!.getCell('B3').numFmt).toBe('0.0');
  });

  it('leaves null values as empty cells', async () => {
    const { sheet } = await exportRows([{ ...ROW, count: null, at: null }]);

    expect(sheet.getCell('B2').value).toBeNull();
    expect(sheet.getCell('D2').value).toBeNull();
    expect(sheet.getCell('C2').value).toBe(1_234_567);
  });

  it(`cuts text longer than ${EXCEL_CELL_MAX_LENGTH} characters (Excel cell limit)`, async () => {
    const long = 'á'.repeat(EXCEL_CELL_MAX_LENGTH + 10);
    const { sheet } = await exportRows([{ ...ROW, name: long }]);

    expect(sheet.getCell('A2').value).toBe(long.slice(0, EXCEL_CELL_MAX_LENGTH));
  });

  it('destroys the response and rethrows when reading rows fails after the header was sent', async () => {
    const res = new FakeResponse();
    const failure = new Error('db down');
    async function* failing(): AsyncGenerator<Row> {
      yield ROW;
      throw failure;
    }

    await expect(
      makeService().stream(res as unknown as Response, {
        fileName: 'nhat-ky',
        sheetName: 'Nhật ký',
        columns: COLUMNS,
        rowsIterator: failing(),
      }),
    ).rejects.toBe(failure);
    expect(res.destroyed).toBe(true);
    expect(res.writableFinished).toBe(false);
  });

  it('stops reading rows when the client closed the connection, without an error', async () => {
    const res = new FakeResponse();
    let read = 0;
    async function* rows(): AsyncGenerator<Row> {
      for (let i = 0; i < 10; i += 1) {
        read += 1;
        if (i === 2) {
          res.destroy();
        }
        yield ROW;
      }
    }

    await expect(
      makeService().stream(res as unknown as Response, {
        fileName: 'don-hang',
        sheetName: 'Đơn hàng',
        columns: COLUMNS,
        rowsIterator: rows(),
      }),
    ).resolves.toBeUndefined();
    expect(read).toBe(3);
  });

  it('adds no more rows while the response needs to drain, then goes on after drain', async () => {
    const res = new FakeResponse();
    let needDrain = false;
    Object.defineProperty(res, 'writableNeedDrain', { get: () => needDrain });
    let read = 0;
    async function* rows(): AsyncGenerator<Row> {
      for (let i = 0; i < 5; i += 1) {
        read += 1;
        if (i === 2) {
          needDrain = true;
        }
        yield { ...ROW, name: `Dòng ${i}` };
      }
    }
    let settled = false;
    const streaming = makeService()
      .stream(res as unknown as Response, {
        fileName: 'nhat-ky',
        sheetName: 'Nhật ký',
        columns: COLUMNS,
        rowsIterator: rows(),
      })
      .finally(() => {
        settled = true;
      });

    for (let i = 0; i < 10; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    // Dòng thứ 3 đã đọc nhưng chưa được thêm; không đọc thêm dòng nào khi chưa drain.
    expect(read).toBe(3);
    expect(settled).toBe(false);

    needDrain = false;
    res.emit('drain');
    await streaming;

    expect(read).toBe(5);
    const [sheet] = await readSheets(res);
    expect(sheet!.rowCount).toBe(6);
    expect(sheet!.getCell('A4').value).toBe('Dòng 2');
  });

  describe('assertWithinLimit', () => {
    it('accepts up to 50.000 rows', () => {
      expect(() => makeService().assertWithinLimit(0)).not.toThrow();
      expect(() => makeService().assertWithinLimit(50_000)).not.toThrow();
    });

    it('rejects more than 50.000 rows with 413 EXPORT_TOO_LARGE and the limit', () => {
      let caught: unknown;
      try {
        makeService().assertWithinLimit(50_001);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppException);
      const err = caught as AppException;
      expect(err.getStatus()).toBe(413);
      expect(err.code).toBe(ErrorCode.EXPORT_TOO_LARGE);
      expect(err.details).toEqual({ limit: 50_000 });
      expect(err.message).toBe(ERROR_MESSAGES.EXPORT_TOO_LARGE);
    });
  });
});

describe('excelVnDate', () => {
  it.each([
    ['2026-12-03T16:59:59.000Z', '2026-12-03T23:59:59.000Z'],
    ['2026-12-03T17:30:00.000Z', '2026-12-04T00:30:00.000Z'],
    ['2026-12-31T20:00:00.123Z', '2027-01-01T03:00:00.123Z'],
  ])('shifts %s to the VN wall clock time %s', (input, expected) => {
    expect(excelVnDate(new Date(input)).toISOString()).toBe(expected);
  });
});

describe('rowsInIdOrder', () => {
  async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
    const out: T[] = [];
    for await (const item of iterable) {
      out.push(item);
    }
    return out;
  }

  it('loads in batches and yields rows in the order of the ids, whatever order load returns', async () => {
    const chunks: string[][] = [];
    const rows = await collect(
      rowsInIdOrder(
        ['e', 'a', 'd', 'b', 'c'],
        (chunk) => {
          chunks.push(chunk);
          return Promise.resolve([...chunk].sort().map((id) => ({ id, label: id.toUpperCase() })));
        },
        (row) => row.id,
        2,
      ),
    );

    expect(chunks).toEqual([['e', 'a'], ['d', 'b'], ['c']]);
    expect(rows.map((row) => row.label)).toEqual(['E', 'A', 'D', 'B', 'C']);
  });

  it('skips ids whose row disappeared during the export', async () => {
    const rows = await collect(
      rowsInIdOrder(
        [3n, 2n, 1n],
        (chunk) => Promise.resolve(chunk.filter((id) => id !== 2n).map((id) => ({ id }))),
        (row) => row.id,
      ),
    );

    expect(rows).toEqual([{ id: 3n }, { id: 1n }]);
  });

  it('does not call load without ids', async () => {
    const load = jest.fn(() => Promise.resolve([] as { id: string }[]));
    expect(await collect(rowsInIdOrder([], load, (row) => row.id))).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
});
