import {
  type CustomerLoginsQuery,
  EXPORT_MAX_ROWS,
  ErrorCode,
  type LoginStatsQuery,
} from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  type LoginDayRawRow,
  type LoginEventRawRow,
  LoginsService,
  buildLoginDays,
  toLoginEventItem,
} from './logins.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const K1 = '7a2d0000-0000-4000-8000-000000000001';

const FROM_SQL = 'FROM "LoginEvent" e LEFT JOIN "Customer" c ON c.id = e."customerId"';
const SCOPE_SQL = 'c."deletedAt" IS NULL AND (?::uuid IS NULL OR c."ownerId" = ?::uuid)';
/** Phạm vi khi không thấy lượt không có khách (STAFF, ADMIN có `staffId`). */
const SCOPED = `WHERE (c.id IS NOT NULL AND ${SCOPE_SQL})`;
/** Phạm vi của ADMIN không lọc nhân viên: thêm lượt không có khách. */
const SCOPED_WITH_UNKNOWN = `WHERE ((c.id IS NOT NULL AND ${SCOPE_SQL}) OR e."customerId" IS NULL)`;

/** Thành công của K1 lúc 23:30 ngày 09/12 giờ VN. */
const K1_SUCCESS: LoginEventRawRow = {
  id: 12n,
  createdAt: new Date('2026-12-09T16:30:00.000Z'),
  customerId: K1,
  customerCode: 'KH000001',
  customerName: 'Nguyễn Văn Một',
  usernameAttempted: 'khach.mot',
  result: 'SUCCESS',
  reason: null,
  ip: '203.0.113.5',
  deviceName: 'MacBook của Một',
  os: 'macOS 15',
  appVersion: '1.2.0',
};
/** Lượt sai username "ghost" (không có khách), chỉ ADMIN thấy. */
const GHOST: LoginEventRawRow = {
  id: 9_007_199_254_740_993n,
  createdAt: new Date('2026-12-10T02:00:00.000Z'),
  customerId: null,
  customerCode: null,
  customerName: null,
  usernameAttempted: 'ghost',
  result: 'FAILED',
  reason: 'INVALID_CREDENTIALS',
  ip: null,
  deviceName: null,
  os: null,
  appVersion: null,
};

type Kind = 'days' | 'count' | 'page' | 'snapshot' | 'batch';

/** Câu SQL đã gộp fragment (`?` thay cho giá trị) và các giá trị của một lần `$queryRaw`. */
function flatten(call: unknown[]): { sql: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  const sql = Prisma.sql(strings, ...values);
  return { sql: sql.sql.replace(/\s+/g, ' ').trim(), values: sql.values };
}

/** Loại truy vấn theo nội dung câu SQL. */
function kindOf(sql: string): Kind {
  if (sql.includes('to_char')) {
    return 'days';
  }
  if (sql.includes('count(*) AS total')) {
    return 'count';
  }
  if (sql.includes('e.id IN (')) {
    return 'batch';
  }
  return sql.startsWith('SELECT e.id FROM') ? 'snapshot' : 'page';
}

interface RawData {
  days: LoginDayRawRow[];
  total: number;
  rows: LoginEventRawRow[];
}

function setup(raw: Partial<RawData> = {}) {
  const data: RawData = { days: [], total: 0, rows: [], ...raw };
  const queryRaw = jest.fn((...call: unknown[]) => {
    const { sql, values } = flatten(call);
    switch (kindOf(sql)) {
      case 'days':
        return Promise.resolve(data.days);
      case 'count':
        return Promise.resolve([{ total: BigInt(data.total) }]);
      case 'page':
        return Promise.resolve(data.rows);
      case 'snapshot':
        return Promise.resolve(data.rows.map((row) => ({ id: row.id })));
      case 'batch': {
        // Các id của lô là những giá trị cuối (sau giá trị của điều kiện).
        const ids = new Set(values.filter((value) => typeof value === 'string'));
        return Promise.resolve(data.rows.filter((row) => ids.has(row.id.toString())));
      }
    }
  });
  const findFirst = jest.fn();
  const prisma = { $queryRaw: queryRaw, customer: { findFirst } } as unknown as PrismaService;
  const exported = exportStub();
  const service = new LoginsService(prisma, new CustomerScopeService(prisma), exported.exports);
  /** Câu SQL và giá trị của truy vấn `kind` thứ `n`. */
  const call = (kind: Kind, n = 0) => {
    const found = queryRaw.mock.calls
      .map((item) => flatten(item))
      .filter((item) => kindOf(item.sql) === kind)[n];
    if (!found) {
      throw new Error(`Không có truy vấn ${kind} thứ ${n}`);
    }
    return found;
  };
  return { service, queryRaw, call, findFirst, exported };
}

function query(overrides: Partial<LoginStatsQuery> = {}): LoginStatsQuery {
  return { from: '2026-12-09', to: '2026-12-10', page: 1, pageSize: 20, ...overrides };
}

function customerQuery(overrides: Partial<CustomerLoginsQuery> = {}): CustomerLoginsQuery {
  return { page: 1, pageSize: 20, ...overrides };
}

/** `[00:00 VN của 09/12, 00:00 VN của 11/12)`, đúng với mọi múi giờ của máy. */
const RANGE_VALUES = [new Date('2026-12-08T17:00:00.000Z'), new Date('2026-12-10T17:00:00.000Z')];

describe('buildLoginDays', () => {
  it('has one zero row per day of the range', () => {
    expect(buildLoginDays({ from: '2026-11-30', to: '2026-12-02' }, [])).toEqual([
      { period: '2026-11-30', success: 0, failed: 0 },
      { period: '2026-12-01', success: 0, failed: 0 },
      { period: '2026-12-02', success: 0, failed: 0 },
    ]);
  });

  it('fills the days of A in TCCN 1 and converts the bigint counts', () => {
    expect(
      buildLoginDays({ from: '2026-12-09', to: '2026-12-10' }, [
        { day: '2026-12-10', success: 0n, failed: 1n },
        { day: '2026-12-09', success: 1n, failed: 0n },
      ]),
    ).toEqual([
      { period: '2026-12-09', success: 1, failed: 0 },
      { period: '2026-12-10', success: 0, failed: 1 },
    ]);
  });

  it('refuses a day outside [from, to] and an unsafe bigint', () => {
    expect(() =>
      buildLoginDays({ from: '2026-12-09', to: '2026-12-10' }, [
        { day: '2026-12-11', success: 1n, failed: 0n },
      ]),
    ).toThrow('Ngày 2026-12-11 nằm ngoài khoảng 2026-12-09 – 2026-12-10');
    expect(() =>
      buildLoginDays({ from: '2026-12-09', to: '2026-12-10' }, [
        { day: '2026-12-09', success: BigInt(Number.MAX_SAFE_INTEGER) + 1n, failed: 0n },
      ]),
    ).toThrow(RangeError);
  });
});

describe('toLoginEventItem', () => {
  it('turns the BigInt id into a string and the date into ISO 8601', () => {
    expect(toLoginEventItem(K1_SUCCESS)).toEqual({
      id: '12',
      createdAt: '2026-12-09T16:30:00.000Z',
      customerId: K1,
      customerCode: 'KH000001',
      customerName: 'Nguyễn Văn Một',
      usernameAttempted: 'khach.mot',
      result: 'SUCCESS',
      reason: null,
      ip: '203.0.113.5',
      deviceName: 'MacBook của Một',
      os: 'macOS 15',
      appVersion: '1.2.0',
    });
    // Lớn hơn Number.MAX_SAFE_INTEGER: chuỗi giữ đúng giá trị.
    expect(toLoginEventItem(GHOST).id).toBe('9007199254740993');
  });
});

describe('LoginsService.stats SQL', () => {
  it('runs the series, the count and the page with the same WHERE, every value as a parameter', async () => {
    const { service, queryRaw, call } = setup();

    await service.stats(
      query({ customerId: K1, staffId: STAFF_B, result: 'FAILED', reason: 'LOCKED' }),
      ADMIN,
    );

    expect(queryRaw).toHaveBeenCalledTimes(3);
    // Phần sau `FROM … JOIN …`: điều kiện (và GROUP BY / ORDER BY).
    const where = (sql: string) => sql.slice(sql.indexOf(FROM_SQL) + FROM_SQL.length + 1);
    const days = call('days');
    expect(days.sql).toContain(
      `SELECT to_char(e."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,`,
    );
    expect(days.sql).toContain(`count(*) FILTER (WHERE e.result = 'SUCCESS') AS success`);
    expect(days.sql).toContain(`count(*) FILTER (WHERE e.result = 'FAILED') AS failed`);
    expect(days.sql).toMatch(/GROUP BY 1$/);
    const count = call('count');
    const page = call('page');
    expect(page.sql).toContain(
      'ORDER BY e."createdAt" DESC, e.id DESC LIMIT ?::int OFFSET ?::bigint',
    );
    for (const item of [days, count, page]) {
      expect(item.sql).toContain(FROM_SQL);
      for (const text of [K1, STAFF_B, 'FAILED', 'LOCKED', '2026-12-09']) {
        expect(where(item.sql)).not.toContain(text);
      }
    }
    expect(where(count.sql)).toBe(
      `${SCOPED} AND e."createdAt" >= ? AND e."createdAt" < ? AND e."customerId" = ?::uuid` +
        ` AND e.result = ?::"LoginResult" AND e.reason = ?`,
    );
    expect(where(days.sql)).toBe(`${where(count.sql)} GROUP BY 1`);
    expect(where(page.sql)).toBe(
      `${where(count.sql)} ORDER BY e."createdAt" DESC, e.id DESC LIMIT ?::int OFFSET ?::bigint`,
    );
    const values = [STAFF_B, STAFF_B, ...RANGE_VALUES, K1, 'FAILED', 'LOCKED'];
    expect(days.values).toEqual(values);
    expect(count.values).toEqual(values);
    expect(page.values).toEqual([...values, 20, 0]);
  });

  it('counts the VN days from 00:00 VN of from to 00:00 VN after to', async () => {
    const { service, call } = setup();

    await service.stats(query({ from: '2026-11-30', to: '2026-12-09' }), STAFF_A);

    expect(call('count').values.slice(2, 4)).toEqual([
      new Date('2026-11-29T17:00:00.000Z'),
      new Date('2026-12-09T17:00:00.000Z'),
    ]);
  });

  it('limits STAFF to their own live customers, never rows without a customer, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.stats(query({ staffId: STAFF_B }), STAFF_A);
    await service.stats(query(), STAFF_A);

    for (const n of [0, 1]) {
      for (const kind of ['days', 'count', 'page'] as const) {
        const { sql, values } = call(kind, n);
        expect(sql).toContain(`${SCOPED} AND e."createdAt" >= ?`);
        expect(sql).not.toContain('e."customerId" IS NULL');
        expect(values.slice(0, 2)).toEqual([STAFF_A.id, STAFF_A.id]);
      }
    }
  });

  it('lets ADMIN without staffId see every live customer and the rows without a customer', async () => {
    const { service, call } = setup();

    await service.stats(query(), ADMIN);

    for (const kind of ['days', 'count', 'page'] as const) {
      const { sql, values } = call(kind);
      expect(sql).toContain(`${SCOPED_WITH_UNKNOWN} AND e."createdAt" >= ?`);
      expect(values.slice(0, 4)).toEqual([null, null, ...RANGE_VALUES]);
    }
  });

  it('drops the rows without a customer when ADMIN filters by a staff', async () => {
    const { service, call } = setup();

    await service.stats(query({ staffId: STAFF_B }), ADMIN);

    for (const kind of ['days', 'count', 'page'] as const) {
      const { sql, values } = call(kind);
      expect(sql).toContain(`${SCOPED} AND e."createdAt" >= ?`);
      expect(sql).not.toContain('e."customerId" IS NULL');
      expect(values.slice(0, 2)).toEqual([STAFF_B, STAFF_B]);
    }
  });

  it('adds each filter only when given', async () => {
    const { service, call } = setup();

    await service.stats(query({ customerId: K1 }), STAFF_A);
    await service.stats(query({ result: 'SUCCESS' }), STAFF_A);
    await service.stats(query({ reason: 'RATE_LIMITED' }), STAFF_A);

    const tail = (n: number) => {
      const { sql, values } = call('count', n);
      return [
        sql.slice(sql.indexOf('e."createdAt" < ?') + 'e."createdAt" < ?'.length),
        values.slice(4),
      ];
    };
    expect(tail(0)).toEqual([' AND e."customerId" = ?::uuid', [K1]]);
    expect(tail(1)).toEqual([' AND e.result = ?::"LoginResult"', ['SUCCESS']]);
    expect(tail(2)).toEqual([' AND e.reason = ?', ['RATE_LIMITED']]);
  });

  it('pages with LIMIT pageSize OFFSET (page - 1) * pageSize', async () => {
    const { service, call } = setup();

    await service.stats(query({ page: 2, pageSize: 20 }), STAFF_A);
    await service.stats(query({ page: 99, pageSize: 50 }), STAFF_A);

    expect(call('page', 0).values.slice(-2)).toEqual([20, 20]);
    expect(call('page', 1).values.slice(-2)).toEqual([50, 4900]);
  });

  it('answers the series, the page and the total, ids as strings', async () => {
    const { service } = setup({
      days: [
        { day: '2026-12-09', success: 1n, failed: 0n },
        { day: '2026-12-10', success: 1n, failed: 2n },
      ],
      total: 4,
      rows: [GHOST, K1_SUCCESS],
    });

    const stats = await service.stats(query({ pageSize: 2 }), ADMIN);

    expect(stats).toEqual({
      from: '2026-12-09',
      to: '2026-12-10',
      days: [
        { period: '2026-12-09', success: 1, failed: 0 },
        { period: '2026-12-10', success: 1, failed: 2 },
      ],
      items: [toLoginEventItem(GHOST), toLoginEventItem(K1_SUCCESS)],
      total: 4,
      page: 1,
      pageSize: 2,
    });
    expect(stats.items.map((item) => item.id)).toEqual(['9007199254740993', '12']);
  });
});

describe('LoginsService.customerLogins', () => {
  it('reads the logins of the customer in scope, without range nor staff, filtered by result', async () => {
    const { service, call, findFirst } = setup({ total: 1, rows: [K1_SUCCESS] });
    findFirst.mockResolvedValue({ id: K1, ownerId: STAFF_A.id, deletedAt: null });

    const page = await service.customerLogins(
      STAFF_A,
      K1.toUpperCase(),
      customerQuery({ result: 'SUCCESS', page: 1 }),
    );

    expect(findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: K1 }] },
    });
    const count = call('count');
    expect(count.sql).toBe(
      `SELECT count(*) AS total ${FROM_SQL} ${SCOPED} AND e."customerId" = ?::uuid` +
        ` AND e.result = ?::"LoginResult"`,
    );
    expect(count.values).toEqual([STAFF_A.id, STAFF_A.id, K1, 'SUCCESS']);
    expect(call('page').values).toEqual([STAFF_A.id, STAFF_A.id, K1, 'SUCCESS', 20, 0]);
    expect(page).toEqual({
      items: [toLoginEventItem(K1_SUCCESS)],
      total: 1,
      page: 1,
      pageSize: 20,
    });
  });

  it('lets ADMIN read any customer, the condition still on that customer only', async () => {
    const { service, call, findFirst } = setup();
    findFirst.mockResolvedValue({ id: K1, ownerId: STAFF_B, deletedAt: null });

    await service.customerLogins(ADMIN, K1, customerQuery({ page: 3, pageSize: 10 }));

    const page = call('page');
    expect(page.sql).toContain(`${SCOPED_WITH_UNKNOWN} AND e."customerId" = ?::uuid ORDER BY`);
    expect(page.values).toEqual([null, null, K1, 10, 20]);
  });

  it('answers 404 NOT_FOUND out of scope or for a malformed id, before reading logins', async () => {
    const { service, queryRaw, findFirst } = setup();
    findFirst.mockResolvedValue(null);

    for (const id of [K1, 'abc']) {
      const err = await service.customerLogins(STAFF_A, id, customerQuery()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).code).toBe(ErrorCode.NOT_FOUND);
    }
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('LoginsService export', () => {
  const HEADERS = [
    'Thời gian',
    'Mã khách',
    'Khách',
    'Kết quả',
    'Lý do',
    'IP',
    'Thiết bị',
    'Hệ điều hành',
    'Phiên bản',
  ];

  it('writes dang-nhap with labels, "Không xác định (ghost)", newest first, the WHERE of JSON', async () => {
    const { service, call, exported } = setup({ rows: [GHOST, K1_SUCCESS] });
    const res = {} as Response;

    await service.exportStats(query({ result: 'FAILED', page: 3, pageSize: 5 }), ADMIN, res);

    const snapshot = call('snapshot');
    expect(snapshot.sql).toBe(
      `SELECT e.id ${FROM_SQL} ${SCOPED_WITH_UNKNOWN} AND e."createdAt" >= ?` +
        ` AND e."createdAt" < ? AND e.result = ?::"LoginResult"` +
        ' ORDER BY e."createdAt" DESC, e.id DESC LIMIT ?::int',
    );
    expect(snapshot.values).toEqual([null, null, ...RANGE_VALUES, 'FAILED', EXPORT_MAX_ROWS + 1]);
    // Lô đọc lại với cùng điều kiện, id dạng chuỗi ép `bigint`.
    const batch = call('batch');
    expect(batch.sql).toContain(
      `${SCOPED_WITH_UNKNOWN} AND e."createdAt" >= ? AND e."createdAt" < ?` +
        ' AND e.result = ?::"LoginResult" AND e.id IN (?::bigint,?::bigint)',
    );
    expect(batch.values).toEqual([null, null, ...RANGE_VALUES, 'FAILED', '9007199254740993', '12']);
    expect(exported.stub.assertWithinLimit).toHaveBeenCalledWith(2);
    expect(exported.captured).toHaveLength(1);
    const file = exported.captured[0]!;
    expect(file.res).toBe(res);
    expect(file.fileName).toBe('dang-nhap');
    expect(file.sheetName).toBe('Đăng nhập');
    expect(file.headers).toEqual(HEADERS);
    expect(file.rows).toEqual([
      [
        new Date('2026-12-10T02:00:00.000Z'),
        null,
        'Không xác định (ghost)',
        'Thất bại',
        'Sai tên đăng nhập hoặc mật khẩu.',
        null,
        null,
        null,
        null,
      ],
      [
        new Date('2026-12-09T16:30:00.000Z'),
        'KH000001',
        'Nguyễn Văn Một',
        'Thành công',
        null,
        '203.0.113.5',
        'MacBook của Một',
        'macOS 15',
        '1.2.0',
      ],
    ]);
    const columns = exported.stub.stream.mock.calls[0]![1].columns;
    expect(columns.map((column) => column.type ?? 'text')).toEqual([
      'datetime',
      ...Array<string>(8).fill('text'),
    ]);
  });

  it('keeps STAFF in their own scope in the file, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.exportStats(query({ staffId: STAFF_B }), STAFF_A, {} as Response);

    expect(call('snapshot').sql).toContain(`${SCOPED} AND`);
    expect(call('snapshot').values.slice(0, 2)).toEqual([STAFF_A.id, STAFF_A.id]);
  });

  it('answers 413 EXPORT_TOO_LARGE before writing anything when more than 50.000 rows match', async () => {
    const rows = Array.from({ length: EXPORT_MAX_ROWS + 1 }, (_, index) => ({
      ...K1_SUCCESS,
      id: BigInt(index + 1),
    }));
    const { service, exported, queryRaw } = setup({ rows });

    const err = await service.exportStats(query(), ADMIN, {} as Response).then(
      () => null,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.stream).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('writes the file of one customer, 404 before any query out of scope', async () => {
    const { service, call, exported, findFirst, queryRaw } = setup({ rows: [K1_SUCCESS] });
    findFirst.mockResolvedValueOnce({ id: K1, ownerId: STAFF_A.id, deletedAt: null });

    await service.exportCustomerLogins(
      STAFF_A,
      K1,
      customerQuery({ result: 'SUCCESS' }),
      {} as Response,
    );

    expect(call('snapshot').values).toEqual([
      STAFF_A.id,
      STAFF_A.id,
      K1,
      'SUCCESS',
      EXPORT_MAX_ROWS + 1,
    ]);
    expect(exported.captured[0]!.fileName).toBe('dang-nhap');
    expect(exported.captured[0]!.rows).toHaveLength(1);

    queryRaw.mockClear();
    findFirst.mockResolvedValueOnce(null);
    const err = await service
      .exportCustomerLogins(STAFF_A, K1, customerQuery(), {} as Response)
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((err as AppException).code).toBe(ErrorCode.NOT_FOUND);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
