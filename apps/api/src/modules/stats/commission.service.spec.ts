import type { CommissionQuery } from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  type CommissionRawRow,
  CommissionService,
  buildCommissionStats,
} from './commission.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const STAFF_C = '6f1c0000-0000-4000-8000-00000000000c';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };

function raw(overrides: Partial<CommissionRawRow> & Pick<CommissionRawRow, 'staffId'>) {
  return {
    fullName: 'Nhân viên',
    deleted: false,
    orders: 1n,
    revenue: 100_000n,
    rates: ['10.00'],
    commission: 10_000n,
    ...overrides,
  } satisfies CommissionRawRow;
}

/** Dữ liệu TCCN 1 của story, như SQL trả về (chưa sắp xếp). */
const STORY_ROWS: CommissionRawRow[] = [
  raw({
    staffId: STAFF_B,
    fullName: 'Nhân viên B',
    orders: 1n,
    revenue: 1_000_001n,
    rates: ['12.50'],
    commission: 125_000n,
  }),
  raw({
    staffId: ADMIN.id,
    fullName: 'Quản trị viên',
    orders: 1n,
    revenue: 400_000n,
    rates: ['0.00'],
    commission: 0n,
  }),
  raw({
    staffId: STAFF_A.id,
    fullName: 'Nhân viên A',
    orders: 4n,
    revenue: 1_133_340n,
    rates: ['10.00', '15.00'],
    commission: 123_334n,
  }),
];

function query(overrides: Partial<CommissionQuery> = {}): CommissionQuery {
  return { from: '2026-12-01', to: '2026-12-31', ...overrides };
}

function setup(rows: CommissionRawRow[] = []) {
  const queryRaw = jest.fn().mockResolvedValue(rows);
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  const exported = exportStub();
  const service = new CommissionService(prisma, new CustomerScopeService(prisma), exported.exports);
  /** Tham số của lần gọi `$queryRaw` thứ `n` (tagged template: phần chữ, rồi các giá trị). */
  const call = (n = 0) => {
    const [strings, ...values] = queryRaw.mock.calls[n] as [TemplateStringsArray, ...unknown[]];
    const [gte, lt, staffId, staffId2] = values;
    return { sql: strings.join('?'), values, gte, lt, staffId, staffId2 };
  };
  return { service, queryRaw, call, exported };
}

describe('CommissionService.commission SQL parameters', () => {
  it('turns VN days into [00:00 VN of from, 00:00 VN of the day after to)', async () => {
    const { service, call } = setup();

    await service.commission(query(), ADMIN);
    expect(call()).toMatchObject({
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2026-12-31T17:00:00.000Z'),
    });

    await service.commission(query({ from: '2026-11-30', to: '2026-11-30' }), ADMIN);
    expect(call(1)).toMatchObject({
      gte: new Date('2026-11-29T17:00:00.000Z'),
      lt: new Date('2026-11-30T17:00:00.000Z'),
    });
  });

  it('passes every value as a parameter and computes the commission in numeric', async () => {
    const { service, call } = setup();

    await service.commission(query({ staffId: STAFF_B }), ADMIN);

    const { sql, values } = call();
    expect(values).toHaveLength(4);
    expect(sql).toContain("o.status = 'COMPLETED'");
    expect(sql).toContain('o."creditedToId" IS NOT NULL');
    expect(sql).toContain('o."creditedToId" = ?::uuid');
    expect(sql).toContain('GROUP BY o."creditedToId", u.id');
    // Tỉ lệ đã chốt trên đơn (null tính 0), làm tròn xuống một lần cho cả người, rồi mới `bigint`.
    expect(sql).toContain(
      'floor(coalesce(sum(o."amountReceived" * coalesce(o."commissionRate", 0)), 0) / 100)::bigint',
    );
    expect(sql).toContain('::text[] AS rates');
    // Không đọc tỉ lệ hiện tại của nhân viên, không qua điều kiện khách.
    expect(sql).not.toContain('u."commissionRate"');
    expect(sql).not.toContain('"Customer"');
    for (const text of [STAFF_B, '2026-12-01', '2026-12-31']) {
      expect(sql).not.toContain(text);
    }
  });

  it('filters STAFF by themselves, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.commission(query({ staffId: STAFF_B }), STAFF_A);
    expect(call()).toMatchObject({ staffId: STAFF_A.id, staffId2: STAFF_A.id });

    await service.commission(query(), STAFF_A);
    expect(call(1)).toMatchObject({ staffId: STAFF_A.id, staffId2: STAFF_A.id });
  });

  it('lets ADMIN filter by a credited staff, or see everyone', async () => {
    const { service, call } = setup();

    await service.commission(query({ staffId: STAFF_B }), ADMIN);
    expect(call()).toMatchObject({ staffId: STAFF_B, staffId2: STAFF_B });

    await service.commission(query(), ADMIN);
    expect(call(1)).toMatchObject({ staffId: null, staffId2: null });
  });

  it('answers the built stats of the SQL rows', async () => {
    const { service } = setup(STORY_ROWS);

    const stats = await service.commission(query(), ADMIN);

    expect(stats).toEqual(buildCommissionStats(query(), STORY_ROWS));
    expect(stats.total).toEqual({ orders: 6, revenue: 2_533_341, commission: 248_334 });
  });
});

describe('buildCommissionStats', () => {
  it('has no row and zero totals without orders', () => {
    expect(buildCommissionStats(query(), [])).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      rows: [],
      total: { orders: 0, revenue: 0, commission: 0 },
    });
  });

  it('sorts by Vietnamese name, turns numeric rates into numbers and sums the rows (TCCN 1)', () => {
    const stats = buildCommissionStats(query(), STORY_ROWS);

    expect(stats.rows).toEqual([
      {
        staffId: STAFF_A.id,
        fullName: 'Nhân viên A',
        deleted: false,
        orders: 4,
        revenue: 1_133_340,
        rates: [10, 15],
        commission: 123_334,
      },
      {
        staffId: STAFF_B,
        fullName: 'Nhân viên B',
        deleted: false,
        orders: 1,
        revenue: 1_000_001,
        rates: [12.5],
        commission: 125_000,
      },
      {
        staffId: ADMIN.id,
        fullName: 'Quản trị viên',
        deleted: false,
        orders: 1,
        revenue: 400_000,
        rates: [0],
        commission: 0,
      },
    ]);
    // Tổng hoa hồng = Σ các dòng (không tính lại từ Σ thực thu × tỉ lệ).
    expect(stats.total).toEqual({ orders: 6, revenue: 2_533_341, commission: 248_334 });
  });

  it('orders names the Vietnamese way, then by staffId for the same name', () => {
    const stats = buildCommissionStats(query(), [
      raw({ staffId: STAFF_C, fullName: 'Đặng Văn Đức' }),
      raw({ staffId: STAFF_B, fullName: 'Lê Văn Bình' }),
      raw({ staffId: STAFF_A.id, fullName: 'Lê Văn Bình' }),
      raw({ staffId: ADMIN.id, fullName: 'Dương Thị Dung' }),
      raw({ staffId: '6f1c0000-0000-4000-8000-0000000000e1', fullName: 'Ân Văn Ẩn' }),
    ]);

    expect(stats.rows.map((row) => [row.fullName, row.staffId])).toEqual([
      ['Ân Văn Ẩn', '6f1c0000-0000-4000-8000-0000000000e1'],
      ['Dương Thị Dung', ADMIN.id],
      ['Đặng Văn Đức', STAFF_C],
      ['Lê Văn Bình', STAFF_A.id],
      ['Lê Văn Bình', STAFF_B],
    ]);
  });

  it('keeps a deleted staff, de-duplicates and sorts the rates numerically', () => {
    const stats = buildCommissionStats(query(), [
      raw({
        staffId: STAFF_C,
        fullName: 'Nhân viên C',
        deleted: true,
        rates: ['15.00', '7.25', '0', '0.00', '100.00', '10'],
      }),
    ]);

    expect(stats.rows).toEqual([
      expect.objectContaining({
        staffId: STAFF_C,
        fullName: 'Nhân viên C',
        deleted: true,
        rates: [0, 7.25, 10, 15, 100],
      }),
    ]);
  });

  it('accepts plain numbers from the driver', () => {
    const stats = buildCommissionStats(query(), [
      raw({ staffId: STAFF_B, orders: 2, revenue: 300_000, commission: 30_000 }),
    ]);
    expect(stats.total).toEqual({ orders: 2, revenue: 300_000, commission: 30_000 });
  });

  it('throws on an unsafe bigint or a bad rate instead of rounding it', () => {
    expect(() =>
      buildCommissionStats(query(), [raw({ staffId: STAFF_B, revenue: 9_007_199_254_740_992n })]),
    ).toThrow(RangeError);
    expect(() =>
      buildCommissionStats(query(), [
        raw({ staffId: STAFF_B, commission: 9_007_199_254_740_992n }),
      ]),
    ).toThrow(RangeError);
    // Từng dòng an toàn nhưng tổng thì không.
    const half = BigInt(Number.MAX_SAFE_INTEGER) / 2n + 1n;
    expect(() =>
      buildCommissionStats(query(), [
        raw({ staffId: STAFF_A.id, commission: half }),
        raw({ staffId: STAFF_B, commission: half }),
      ]),
    ).toThrow(RangeError);
    expect(() =>
      buildCommissionStats(query(), [raw({ staffId: STAFF_B, rates: ['abc'] })]),
    ).toThrow(RangeError);
    expect(() => buildCommissionStats(query(), [raw({ staffId: STAFF_B, rates: [''] })])).toThrow(
      RangeError,
    );
  });
});

describe('CommissionService.exportCommission', () => {
  it('writes hoa-hong with one row per person and a total row, the same numbers as JSON (TCCN 6)', async () => {
    const { service, exported, call } = setup([
      ...STORY_ROWS,
      raw({
        staffId: STAFF_C,
        fullName: 'Nhân viên C',
        deleted: true,
        orders: 2n,
        revenue: 300_000n,
        rates: ['10.00'],
        commission: 30_000n,
      }),
    ]);
    const res = {} as Response;

    await service.exportCommission(query({ format: 'xlsx' }), ADMIN, res);

    expect(call()).toMatchObject({ staffId: null });
    expect(exported.captured).toHaveLength(1);
    const file = exported.captured[0]!;
    expect(file.res).toBe(res);
    expect(file.fileName).toBe('hoa-hong');
    expect(file.sheetName).toBe('Hoa hồng');
    expect(file.headers).toEqual(['Nhân viên', 'Số đơn', 'Thực thu', 'Tỉ lệ', 'Hoa hồng']);
    expect(file.rows).toEqual([
      ['Nhân viên A', 4, 1_133_340, '10% · 15%', 123_334],
      ['Nhân viên B', 1, 1_000_001, '12,5%', 125_000],
      ['Nhân viên C (đã xóa)', 2, 300_000, '10%', 30_000],
      ['Quản trị viên', 1, 400_000, '0%', 0],
      ['Tổng', 8, 2_833_341, null, 278_334],
    ]);
    // Cộng tay cột Hoa hồng các dòng bằng dòng Tổng.
    const commissions = file.rows.map((row) => row[4] as number);
    expect(commissions.slice(0, -1).reduce((sum, value) => sum + value, 0)).toBe(
      commissions.at(-1),
    );
    const columns = exported.stub.stream.mock.calls[0]![1].columns;
    expect(columns.map((column) => column.type ?? 'text')).toEqual([
      'text',
      'int',
      'money',
      'text',
      'money',
    ]);
  });

  it('exports only the row of STAFF, even with staffId of someone else', async () => {
    const { service, exported, call } = setup([STORY_ROWS[2]!]);

    await service.exportCommission(
      query({ staffId: STAFF_B, format: 'xlsx' }),
      STAFF_A,
      {} as Response,
    );

    expect(call()).toMatchObject({ staffId: STAFF_A.id, staffId2: STAFF_A.id });
    expect(exported.captured[0]!.rows).toEqual([
      ['Nhân viên A', 4, 1_133_340, '10% · 15%', 123_334],
      ['Tổng', 4, 1_133_340, null, 123_334],
    ]);
  });

  it('writes only the total row when there is no order', async () => {
    const { service, exported } = setup();

    await service.exportCommission(query(), ADMIN, {} as Response);

    expect(exported.captured[0]!.rows).toEqual([['Tổng', 0, 0, null, 0]]);
  });
});
