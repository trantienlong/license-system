import type { RevenueQuery } from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  RevenueService,
  type RevenueRawRow,
  buildRevenueStats,
  toSafeNumber,
} from './revenue.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const PLAN_MONTH = '8b3e0000-0000-4000-8000-000000000001';
const PLAN_YEAR = '8b3e0000-0000-4000-8000-000000000002';

const ZERO = { orders: 0, newCustomers: 0, renewals: 0, listTotal: 0, discount: 0, revenue: 0 };

function raw(overrides: Partial<RevenueRawRow> & Pick<RevenueRawRow, 'bucket'>): RevenueRawRow {
  return {
    planId: null,
    planName: null,
    orders: 1n,
    newCustomers: 1n,
    renewals: 0n,
    listTotal: 100_000n,
    discount: 0n,
    revenue: 100_000n,
    ...overrides,
  };
}

function query(overrides: Partial<RevenueQuery> = {}): RevenueQuery {
  return { from: '2026-12-09', to: '2026-12-10', groupBy: 'day', ...overrides };
}

function setup(rows: RevenueRawRow[] = []) {
  const queryRaw = jest.fn().mockResolvedValue(rows);
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  const exported = exportStub();
  const service = new RevenueService(prisma, new CustomerScopeService(prisma), exported.exports);
  /** Tham số của lần gọi `$queryRaw` thứ `n` (tagged template: phần chữ, rồi các giá trị). */
  const call = (n = 0) => {
    const [strings, ...values] = queryRaw.mock.calls[n] as [TemplateStringsArray, ...unknown[]];
    const [groupBy, gte, lt, staffId, staffId2, planId, planId2] = values;
    return { sql: strings.join('?'), values, groupBy, gte, lt, staffId, staffId2, planId, planId2 };
  };
  return { service, queryRaw, call, exported };
}

describe('RevenueService.revenue SQL parameters', () => {
  it('turns VN days into [00:00 VN of from, 00:00 VN of the day after to)', async () => {
    const { service, call } = setup();

    await service.revenue(query(), ADMIN);

    const { gte, lt, groupBy } = call();
    expect(gte).toEqual(new Date('2026-12-08T17:00:00.000Z'));
    expect(lt).toEqual(new Date('2026-12-10T17:00:00.000Z'));
    expect(groupBy).toBe('day');
  });

  it('keeps the VN range across a month and a year', async () => {
    const { service, call } = setup();

    await service.revenue(query({ from: '2026-12-01', to: '2027-01-31', groupBy: 'month' }), ADMIN);
    expect(call()).toMatchObject({
      groupBy: 'month',
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2027-01-31T17:00:00.000Z'),
    });

    await service.revenue(query({ from: '2026-01-01', to: '2026-12-31', groupBy: 'year' }), ADMIN);
    expect(call(1)).toMatchObject({
      groupBy: 'year',
      gte: new Date('2025-12-31T17:00:00.000Z'),
      lt: new Date('2026-12-31T17:00:00.000Z'),
    });
  });

  it('passes every value as a parameter, never in the SQL text', async () => {
    const { service, call } = setup();

    await service.revenue(query({ planId: PLAN_MONTH, staffId: STAFF_B }), ADMIN);

    const { sql, values } = call();
    expect(values).toHaveLength(7);
    expect(sql).toContain('date_trunc(?::text, o."paidAt" AT TIME ZONE \'Asia/Ho_Chi_Minh\')');
    expect(sql).toContain("o.status = 'COMPLETED'");
    expect(sql).toContain('o."creditedToId" = ?::uuid');
    expect(sql).not.toContain('"Customer"');
    for (const text of [PLAN_MONTH, STAFF_B, 'day']) {
      expect(sql).not.toContain(text);
    }
  });

  it('filters STAFF by themselves, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.revenue(query({ staffId: STAFF_B }), STAFF_A);
    expect(call()).toMatchObject({ staffId: STAFF_A.id, staffId2: STAFF_A.id });

    await service.revenue(query(), STAFF_A);
    expect(call(1)).toMatchObject({ staffId: STAFF_A.id, staffId2: STAFF_A.id });
  });

  it('lets ADMIN filter by a credited staff, or count every order', async () => {
    const { service, call } = setup();

    await service.revenue(query({ staffId: STAFF_B, planId: PLAN_YEAR }), ADMIN);
    expect(call()).toMatchObject({
      staffId: STAFF_B,
      staffId2: STAFF_B,
      planId: PLAN_YEAR,
      planId2: PLAN_YEAR,
    });

    await service.revenue(query(), ADMIN);
    expect(call(1)).toMatchObject({ staffId: null, staffId2: null, planId: null, planId2: null });
  });
});

describe('buildRevenueStats', () => {
  it('has one zero row per period without orders, ascending', () => {
    expect(buildRevenueStats(query({ from: '2026-12-29', to: '2027-01-02' }), [])).toEqual({
      from: '2026-12-29',
      to: '2027-01-02',
      groupBy: 'day',
      total: ZERO,
      rows: ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map(
        (period) => ({ period, ...ZERO, byPlan: [] }),
      ),
      plans: [],
    });
  });

  it('cuts the bucket to the period code and sums plans into each row and the total', () => {
    const stats = buildRevenueStats(
      query({ from: '2026-12-01', to: '2027-01-31', groupBy: 'month' }),
      [
        raw({
          bucket: '2027-01-01',
          planId: PLAN_MONTH,
          planName: '1 tháng',
          orders: 2n,
          newCustomers: 1n,
          renewals: 1n,
          listTotal: 1_100_000n,
          discount: 100_000n,
          revenue: 1_000_000n,
        }),
        raw({
          bucket: '2026-12-01',
          planId: null,
          orders: 1n,
          newCustomers: 0n,
          renewals: 1n,
          listTotal: 300_000n,
          revenue: 300_000n,
        }),
        raw({
          bucket: '2026-12-01',
          planId: PLAN_YEAR,
          planName: '1 năm',
          listTotal: 2_000_000n,
          revenue: 2_000_000n,
        }),
        raw({
          bucket: '2026-12-01',
          planId: PLAN_MONTH,
          planName: '1 tháng',
          listTotal: 550_000n,
          discount: 50_000n,
          revenue: 500_000n,
        }),
      ],
    );

    // Theo tên (tiếng Việt), "Tự nhập" (planId null) cuối.
    expect(stats.plans).toEqual([
      { planId: PLAN_YEAR, planName: '1 năm' },
      { planId: PLAN_MONTH, planName: '1 tháng' },
      { planId: null, planName: null },
    ]);
    expect(stats.rows).toEqual([
      {
        period: '2026-12',
        orders: 3,
        newCustomers: 2,
        renewals: 1,
        listTotal: 2_850_000,
        discount: 50_000,
        revenue: 2_800_000,
        byPlan: [
          { planId: PLAN_YEAR, revenue: 2_000_000 },
          { planId: PLAN_MONTH, revenue: 500_000 },
          { planId: null, revenue: 300_000 },
        ],
      },
      {
        period: '2027-01',
        orders: 2,
        newCustomers: 1,
        renewals: 1,
        listTotal: 1_100_000,
        discount: 100_000,
        revenue: 1_000_000,
        byPlan: [{ planId: PLAN_MONTH, revenue: 1_000_000 }],
      },
    ]);
    expect(stats.total).toEqual({
      orders: 5,
      newCustomers: 3,
      renewals: 2,
      listTotal: 3_950_000,
      discount: 150_000,
      revenue: 3_800_000,
    });
  });

  it('groups by year with the 4-character code', () => {
    const stats = buildRevenueStats(
      query({ from: '2026-01-01', to: '2027-12-31', groupBy: 'year' }),
      [
        raw({ bucket: '2027-01-01', revenue: 100_000n }),
        raw({ bucket: '2026-01-01', revenue: 200_000n }),
      ],
    );
    expect(stats.rows.map((row) => [row.period, row.revenue])).toEqual([
      ['2026', 200_000],
      ['2027', 100_000],
    ]);
  });

  it('refuses a period outside [from, to] instead of dropping it', () => {
    expect(() => buildRevenueStats(query(), [raw({ bucket: '2026-12-11' })])).toThrow(
      'Kỳ 2026-12-11 nằm ngoài khoảng 2026-12-09 – 2026-12-10',
    );
  });

  it('throws on an unsafe bigint instead of rounding it', () => {
    expect(() =>
      buildRevenueStats(query(), [raw({ bucket: '2026-12-09', revenue: 9_007_199_254_740_992n })]),
    ).toThrow(RangeError);
    // Từng nhóm an toàn nhưng tổng thì không.
    const half = BigInt(Number.MAX_SAFE_INTEGER) / 2n + 1n;
    expect(() =>
      buildRevenueStats(query(), [
        raw({ bucket: '2026-12-09', revenue: half }),
        raw({ bucket: '2026-12-10', revenue: half }),
      ]),
    ).toThrow(RangeError);
  });
});

describe('toSafeNumber', () => {
  it('converts safe integers and refuses the rest', () => {
    expect(toSafeNumber(0n)).toBe(0);
    expect(toSafeNumber(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(toSafeNumber(3_500_000_000)).toBe(3_500_000_000);
    expect(() => toSafeNumber(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toThrow(RangeError);
    expect(() => toSafeNumber(1.5)).toThrow(RangeError);
  });
});

describe('RevenueService.exportRevenue', () => {
  it('writes doanh-thu with one row per period and a total row, the same numbers as JSON', async () => {
    const rows = [
      raw({
        bucket: '2026-12-09',
        planId: PLAN_MONTH,
        planName: '1 tháng',
        listTotal: 550_000n,
        discount: 50_000n,
        revenue: 500_000n,
      }),
      raw({
        bucket: '2026-12-10',
        newCustomers: 0n,
        renewals: 1n,
        listTotal: 300_000n,
        revenue: 300_000n,
      }),
    ];
    const { service, exported, call } = setup(rows);
    const res = {} as Response;

    await service.exportRevenue(query({ staffId: STAFF_B }), STAFF_A, res);

    // Cùng truy vấn với JSON, cùng phạm vi (STAFF lọc theo chính mình).
    expect(call()).toMatchObject({ staffId: STAFF_A.id, groupBy: 'day' });
    expect(exported.captured).toHaveLength(1);
    const file = exported.captured[0]!;
    expect(file.res).toBe(res);
    expect(file.fileName).toBe('doanh-thu');
    expect(file.sheetName).toBe('Doanh thu');
    expect(file.headers).toEqual([
      'Kỳ',
      'Số đơn',
      'Khách mới',
      'Lượt gia hạn',
      'Tổng gốc',
      'Giảm giá',
      'Thực thu',
    ]);
    expect(file.rows).toEqual([
      ['09/12/2026', 1, 1, 0, 550_000, 50_000, 500_000],
      ['10/12/2026', 1, 0, 1, 300_000, 0, 300_000],
      ['Tổng', 2, 1, 1, 850_000, 50_000, 800_000],
    ]);
    const columns = exported.stub.stream.mock.calls[0]![1].columns;
    expect(columns.map((column) => column.type ?? 'text')).toEqual([
      'text',
      'int',
      'int',
      'int',
      'money',
      'money',
      'money',
    ]);
  });

  it('labels months and years in the file', async () => {
    const { service, exported } = setup([raw({ bucket: '2026-12-01' })]);

    await service.exportRevenue(
      query({ from: '2026-11-15', to: '2027-01-15', groupBy: 'month' }),
      ADMIN,
      {} as Response,
    );
    await service.exportRevenue(
      query({ from: '2026-11-15', to: '2027-01-15', groupBy: 'year' }),
      ADMIN,
      {} as Response,
    );

    expect(exported.captured[0]!.rows.map((row) => row[0])).toEqual([
      '11/2026',
      '12/2026',
      '01/2027',
      'Tổng',
    ]);
    expect(exported.captured[1]!.rows.map((row) => row[0])).toEqual(['2026', '2027', 'Tổng']);
  });
});
