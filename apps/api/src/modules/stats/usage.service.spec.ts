import { ErrorCode, type UsageQuery } from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  type CustomerUsageDailyRow,
  type UsageDayRawRow,
  type UsageRawData,
  type UsageShareRawRow,
  type UsageTopRawRow,
  UsageService,
  buildCustomerUsage,
  buildUsageStats,
  customerUsageRange,
} from './usage.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const PLAN_MONTH = '8b3e0000-0000-4000-8000-000000000001';
const K1 = '7a2d0000-0000-4000-8000-000000000001';
const K2 = '7a2d0000-0000-4000-8000-000000000002';
/** 00:30 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-09T17:30:00.000Z');

const EMPTY: UsageRawData = { days: [], top: [], appVersions: [], osList: [] };

function day(overrides: Partial<UsageDayRawRow> & Pick<UsageDayRawRow, 'day'>): UsageDayRawRow {
  return { activeCustomers: 1n, minutes: 0n, sessions: 0n, ...overrides };
}

function query(overrides: Partial<UsageQuery> = {}): UsageQuery {
  return { from: '2026-12-08', to: '2026-12-09', ...overrides };
}

/** Câu SQL đã gộp fragment (`?` thay cho giá trị) và các giá trị của một lần `$queryRaw`. */
function flatten(call: unknown[]): { sql: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  const sql = Prisma.sql(strings, ...values);
  return { sql: sql.sql.replace(/\s+/g, ' '), values: sql.values };
}

/** Loại truy vấn theo nội dung câu SQL. */
function kindOf(sql: string): keyof UsageRawData {
  if (sql.includes('HAVING')) {
    return 'top';
  }
  if (sql.includes('"UsageDaily"')) {
    return 'days';
  }
  return sql.includes('d.os') ? 'osList' : 'appVersions';
}

function setup(raw: Partial<UsageRawData> = {}) {
  const data: UsageRawData = { ...EMPTY, ...raw };
  const queryRaw = jest.fn((...call: unknown[]) =>
    Promise.resolve(data[kindOf(flatten(call).sql)]),
  );
  const findFirst = jest.fn();
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    $queryRaw: queryRaw,
    customer: { findFirst },
    usageDaily: { findMany },
  } as unknown as PrismaService;
  const exported = exportStub();
  const service = new UsageService(prisma, new CustomerScopeService(prisma), exported.exports, {
    now: () => NOW,
  });
  /** Câu SQL và giá trị của truy vấn `kind` trong lần gọi `usage()` thứ `n`. */
  const call = (kind: keyof UsageRawData, n = 0) => {
    const calls = queryRaw.mock.calls.map((item) => flatten(item));
    const found = calls.filter((item) => kindOf(item.sql) === kind)[n];
    if (!found) {
      throw new Error(`Không có truy vấn ${kind} thứ ${n}`);
    }
    return found;
  };
  return { service, queryRaw, call, findFirst, findMany, exported };
}

describe('UsageService.usage SQL', () => {
  it('runs four queries, every value as a parameter, scoped through "Customer" c', async () => {
    const { service, queryRaw, call } = setup();

    await service.usage(query({ planId: PLAN_MONTH, staffId: STAFF_B }), ADMIN);

    expect(queryRaw).toHaveBeenCalledTimes(4);
    for (const kind of ['days', 'top', 'appVersions', 'osList'] as const) {
      const { sql } = call(kind);
      expect(sql).toContain('JOIN "Customer" c ON c.id = ');
      expect(sql).toContain('c."deletedAt" IS NULL AND (?::uuid IS NULL OR c."ownerId" = ?::uuid)');
      expect(sql).toContain('(?::uuid IS NULL OR c."currentPlanId" = ?::uuid)');
      for (const text of [PLAN_MONTH, STAFF_B, '2026-12-08', '2026-12-09']) {
        expect(sql).not.toContain(text);
      }
    }
    expect(call('days').sql).toContain("to_char(u.date, 'YYYY-MM-DD')");
    expect(call('top').sql).toContain('ORDER BY sum(u.minutes) DESC, c.code LIMIT ?::int');
    expect(call('top').values.at(-1)).toBe(20);
    expect(call('appVersions').sql).toContain(`nullif(btrim(s."appVersion"), '')`);
    expect(call('osList').sql).toContain('JOIN "Device" d ON d.id = s."deviceId"');
    expect(call('osList').sql).toContain(`nullif(btrim(d.os), '')`);
  });

  it('compares UsageDaily days with from and to, and sessions with [00:00 VN of from, 00:00 VN after to)', async () => {
    const { service, call } = setup();

    await service.usage(query({ from: '2026-11-30', to: '2026-12-09' }), STAFF_A);

    const days = call('days');
    expect(days.sql).toContain('u.date BETWEEN ?::date AND ?::date');
    expect(days.values.slice(0, 2)).toEqual(['2026-11-30', '2026-12-09']);
    expect(call('top').values.slice(0, 2)).toEqual(['2026-11-30', '2026-12-09']);
    for (const kind of ['appVersions', 'osList'] as const) {
      const sessions = call(kind);
      expect(sessions.sql).toContain('s."startedAt" >= ? AND s."startedAt" < ?');
      expect(sessions.values.slice(0, 2)).toEqual([
        new Date('2026-11-29T17:00:00.000Z'),
        new Date('2026-12-09T17:00:00.000Z'),
      ]);
    }
  });

  it('limits STAFF to their own customers, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.usage(query({ staffId: STAFF_B }), STAFF_A);
    await service.usage(query(), STAFF_A);

    for (const n of [0, 1]) {
      for (const kind of ['days', 'top', 'appVersions', 'osList'] as const) {
        // [from/gte, to/lt, ownerId, ownerId, planId, planId, (limit)].
        expect(call(kind, n).values.slice(2, 6)).toEqual([STAFF_A.id, STAFF_A.id, null, null]);
      }
    }
  });

  it('lets ADMIN filter by an owner and a plan, or see every customer', async () => {
    const { service, call } = setup();

    await service.usage(query({ staffId: STAFF_B, planId: PLAN_MONTH }), ADMIN);
    await service.usage(query(), ADMIN);

    for (const kind of ['days', 'top', 'appVersions', 'osList'] as const) {
      expect(call(kind, 0).values.slice(2, 6)).toEqual([STAFF_B, STAFF_B, PLAN_MONTH, PLAN_MONTH]);
      expect(call(kind, 1).values.slice(2, 6)).toEqual([null, null, null, null]);
    }
  });
});

describe('buildUsageStats', () => {
  it('has one zero row per day and per month touched, and no average without sessions', () => {
    expect(buildUsageStats(query({ from: '2026-11-29', to: '2026-12-02' }), EMPTY)).toEqual({
      from: '2026-11-29',
      to: '2026-12-02',
      total: { minutes: 0, sessions: 0, avgSessionMinutes: null },
      days: ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map((period) => ({
        period,
        activeCustomers: 0,
        minutes: 0,
        sessions: 0,
      })),
      months: [
        { period: '2026-11', minutes: 0, sessions: 0 },
        { period: '2026-12', minutes: 0, sessions: 0 },
      ],
      topCustomers: [],
      appVersions: [],
      osList: [],
    });
  });

  it('gives A of TCCN 1 DAU 1 then 2, 120 then 90 minutes and 52.5 minutes per session', () => {
    const stats = buildUsageStats(query(), {
      ...EMPTY,
      days: [
        day({ day: '2026-12-09', activeCustomers: 2n, minutes: 90n, sessions: 2n }),
        day({ day: '2026-12-08', activeCustomers: 1n, minutes: 120n, sessions: 2n }),
      ],
    });

    expect(stats.days).toEqual([
      { period: '2026-12-08', activeCustomers: 1, minutes: 120, sessions: 2 },
      { period: '2026-12-09', activeCustomers: 2, minutes: 90, sessions: 2 },
    ]);
    expect(stats.months).toEqual([{ period: '2026-12', minutes: 210, sessions: 4 }]);
    expect(stats.total).toEqual({ minutes: 210, sessions: 4, avgSessionMinutes: 52.5 });
  });

  it('rounds the average to one decimal (300 / 7 = 42.9)', () => {
    const stats = buildUsageStats(query(), {
      ...EMPTY,
      days: [
        day({ day: '2026-12-08', minutes: 120n, sessions: 2n }),
        day({ day: '2026-12-09', activeCustomers: 3n, minutes: 180n, sessions: 5n }),
      ],
    });
    expect(stats.total).toEqual({ minutes: 300, sessions: 7, avgSessionMinutes: 42.9 });
  });

  it('has no average when there are minutes but no session', () => {
    const stats = buildUsageStats(query(), {
      ...EMPTY,
      days: [day({ day: '2026-12-08', minutes: 15n, sessions: 0n })],
    });
    expect(stats.total).toEqual({ minutes: 15, sessions: 0, avgSessionMinutes: null });
  });

  it('sums days into months: 45 minutes in 11/2026, 210 in 12/2026, ten day rows', () => {
    const stats = buildUsageStats(query({ from: '2026-11-30', to: '2026-12-09' }), {
      ...EMPTY,
      days: [
        day({ day: '2026-11-30', minutes: 45n, sessions: 1n }),
        day({ day: '2026-12-08', minutes: 120n, sessions: 2n }),
        day({ day: '2026-12-09', activeCustomers: 2n, minutes: 90n, sessions: 2n }),
      ],
    });

    expect(stats.days).toHaveLength(10);
    expect(stats.days.filter((row) => row.minutes === 0)).toHaveLength(7);
    expect(stats.days[1]).toEqual({
      period: '2026-12-01',
      activeCustomers: 0,
      minutes: 0,
      sessions: 0,
    });
    expect(stats.months).toEqual([
      { period: '2026-11', minutes: 45, sessions: 1 },
      { period: '2026-12', minutes: 210, sessions: 4 },
    ]);
    expect(stats.total.minutes).toBe(255);
  });

  it('keeps the top in SQL order and converts minutes', () => {
    const top: UsageTopRawRow[] = [
      { customerId: K2, code: 'KH000002', fullName: 'Khách Hai', minutes: 300n },
      { customerId: K1, code: 'KH000001', fullName: 'Khách Một', minutes: 120n },
    ];
    expect(buildUsageStats(query(), { ...EMPTY, top }).topCustomers).toEqual([
      { customerId: K2, code: 'KH000002', fullName: 'Khách Hai', minutes: 300 },
      { customerId: K1, code: 'KH000001', fullName: 'Khách Một', minutes: 120 },
    ]);
  });

  it('sorts shares by sessions, then by value, the unknown value always last', () => {
    const appVersions: UsageShareRawRow[] = [
      { value: null, sessions: 9n },
      { value: '1.1.0', sessions: 1n },
      { value: '1.2.0', sessions: 3n },
      { value: '1.0.0', sessions: 1n },
    ];
    const osList: UsageShareRawRow[] = [
      { value: 'macOS 15', sessions: 2n },
      { value: 'macOS 14', sessions: 3n },
    ];
    const stats = buildUsageStats(query(), { ...EMPTY, appVersions, osList });

    expect(stats.appVersions).toEqual([
      { value: '1.2.0', sessions: 3 },
      { value: '1.0.0', sessions: 1 },
      { value: '1.1.0', sessions: 1 },
      { value: null, sessions: 9 },
    ]);
    expect(stats.osList).toEqual([
      { value: 'macOS 14', sessions: 3 },
      { value: 'macOS 15', sessions: 2 },
    ]);
  });

  it('refuses a day outside [from, to] and an unsafe bigint', () => {
    expect(() =>
      buildUsageStats(query(), { ...EMPTY, days: [day({ day: '2026-12-10' })] }),
    ).toThrow('Ngày 2026-12-10 nằm ngoài khoảng 2026-12-08 – 2026-12-09');
    expect(() =>
      buildUsageStats(query(), {
        ...EMPTY,
        days: [day({ day: '2026-12-08', minutes: BigInt(Number.MAX_SAFE_INTEGER) + 1n })],
      }),
    ).toThrow(RangeError);
  });
});

describe('UsageService.exportUsage', () => {
  it('writes su-dung with one row per day, hours from minutesToHours, the same numbers as JSON', async () => {
    const raw = {
      days: [
        day({ day: '2026-12-08', activeCustomers: 1n, minutes: 120n, sessions: 2n }),
        day({ day: '2026-12-09', activeCustomers: 2n, minutes: 90n, sessions: 2n }),
      ],
    };
    const { service, exported, call } = setup(raw);
    const res = {} as Response;

    const json = await service.usage(query(), STAFF_A);
    await service.exportUsage(query({ staffId: STAFF_B }), STAFF_A, res);

    // Cùng phạm vi với JSON: STAFF lọc theo chính mình.
    expect(call('days', 1).values.slice(2, 4)).toEqual([STAFF_A.id, STAFF_A.id]);
    expect(exported.captured).toHaveLength(1);
    const file = exported.captured[0]!;
    expect(file.res).toBe(res);
    expect(file.fileName).toBe('su-dung');
    expect(file.sheetName).toBe('Sử dụng');
    expect(file.headers).toEqual(['Ngày', 'Số khách hoạt động', 'Tổng giờ', 'Số phiên']);
    expect(file.rows).toEqual([
      ['08/12/2026', 1, 2, 2],
      ['09/12/2026', 2, 1.5, 2],
    ]);
    expect(file.rows.map((row) => row[1])).toEqual(json.days.map((row) => row.activeCustomers));
    const columns = exported.stub.stream.mock.calls[0]![1].columns;
    expect(columns.map((column) => column.type ?? 'text')).toEqual([
      'text',
      'int',
      'decimal',
      'int',
    ]);
  });

  it('writes a zero row for each day without usage, and no total row', async () => {
    const { service, exported } = setup();

    await service.exportUsage(
      query({ from: '2026-12-30', to: '2027-01-01' }),
      ADMIN,
      {} as Response,
    );

    expect(exported.captured[0]!.rows).toEqual([
      ['30/12/2026', 0, 0, 0],
      ['31/12/2026', 0, 0, 0],
      ['01/01/2027', 0, 0, 0],
    ]);
  });
});

describe('customerUsageRange', () => {
  it('ends today and counts both ends', () => {
    expect(customerUsageRange('2026-12-10', 30)).toEqual({ from: '2026-11-11', to: '2026-12-10' });
    expect(customerUsageRange('2026-12-10', 90)).toEqual({ from: '2026-09-12', to: '2026-12-10' });
    // 2028 là năm nhuận (29/02), 2027 thì không.
    expect(customerUsageRange('2028-03-01', 30)).toEqual({ from: '2028-02-01', to: '2028-03-01' });
    expect(customerUsageRange('2027-03-01', 30)).toEqual({ from: '2027-01-31', to: '2027-03-01' });
    expect(customerUsageRange('2027-01-05', 30)).toEqual({ from: '2026-12-07', to: '2027-01-05' });
  });
});

describe('buildCustomerUsage', () => {
  const RANGE = { days: 30 as const, from: '2026-11-11', to: '2026-12-10' };

  it('has one point per day, zero on days without usage, and the totals', () => {
    const rows: CustomerUsageDailyRow[] = [
      { date: new Date('2026-12-10T00:00:00.000Z'), minutes: 300, sessions: 6 },
      { date: new Date('2026-11-11T00:00:00.000Z'), minutes: 100, sessions: 2 },
      { date: new Date('2026-11-25T00:00:00.000Z'), minutes: 200, sessions: 4 },
    ];
    const usage = buildCustomerUsage(RANGE, rows);

    expect(usage).toMatchObject({ ...RANGE, minutes: 600, sessions: 12 });
    expect(usage.points).toHaveLength(30);
    expect(usage.points[0]).toEqual({ date: '2026-11-11', minutes: 100, sessions: 2 });
    expect(usage.points[1]).toEqual({ date: '2026-11-12', minutes: 0, sessions: 0 });
    expect(usage.points[14]).toEqual({ date: '2026-11-25', minutes: 200, sessions: 4 });
    expect(usage.points[29]).toEqual({ date: '2026-12-10', minutes: 300, sessions: 6 });
  });

  it('refuses a row outside the range', () => {
    expect(() =>
      buildCustomerUsage(RANGE, [
        { date: new Date('2026-11-10T00:00:00.000Z'), minutes: 1, sessions: 1 },
      ]),
    ).toThrow('Ngày 2026-11-10 nằm ngoài khoảng 2026-11-11 – 2026-12-10');
  });
});

describe('UsageService.customerUsage', () => {
  it('reads the rows of the customer for the last 30 or 90 VN days, ending today', async () => {
    const { service, findFirst, findMany } = setup();
    findFirst.mockResolvedValue({ id: K1, ownerId: STAFF_A.id, deletedAt: null });
    findMany.mockResolvedValueOnce([
      { date: new Date('2026-12-10T00:00:00.000Z'), minutes: 60, sessions: 1 },
    ]);

    const usage = await service.customerUsage(STAFF_A, K1.toUpperCase(), 30);

    expect(findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: K1 }] },
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        customerId: K1,
        date: {
          gte: new Date('2026-11-11T00:00:00.000Z'),
          lte: new Date('2026-12-10T00:00:00.000Z'),
        },
      },
      select: { date: true, minutes: true, sessions: true },
    });
    expect(usage).toMatchObject({ days: 30, from: '2026-11-11', to: '2026-12-10', minutes: 60 });

    const ninety = await service.customerUsage(STAFF_A, K1, 90);
    expect(ninety).toMatchObject({ days: 90, from: '2026-09-12', minutes: 0, sessions: 0 });
    expect(ninety.points).toHaveLength(90);
  });

  it('answers 404 NOT_FOUND out of scope or for a malformed id, before reading usage', async () => {
    const { service, findFirst, findMany } = setup();
    findFirst.mockResolvedValue(null);

    for (const id of [K1, 'abc']) {
      const err = await service.customerUsage(STAFF_A, id, 30).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).code).toBe(ErrorCode.NOT_FOUND);
    }
    expect(findMany).not.toHaveBeenCalled();
  });
});
