import {
  ACCOUNT_SORTS,
  type AccountSort,
  type AccountStatsQuery,
  EXPORT_MAX_ROWS,
  ErrorCode,
  minutesToHours,
} from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  type AccountRawRow,
  AccountsService,
  accountsSql,
  toAccountStatsItem,
} from './accounts.service';

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const K1 = '7a2d0000-0000-4000-8000-000000000001';
const K2 = '7a2d0000-0000-4000-8000-000000000002';

const SCOPE_SQL = 'c."deletedAt" IS NULL AND (?::uuid IS NULL OR c."ownerId" = ?::uuid)';

/** Phần trước `ORDER BY`, giống nhau với mọi `sort`. */
const SELECT_SQL =
  'SELECT c.id, c.code, c."fullName", c."firstActivatedAt", c."expiresAt", c."lastSeenAt",' +
  ' coalesce(o."totalPaid", 0) AS "totalPaid", coalesce(o.renewals, 0) AS renewals,' +
  ' coalesce(u.minutes, 0) AS "usageMinutes", coalesce(u.sessions, 0) AS "loginCount"' +
  ' FROM "Customer" c' +
  ' LEFT JOIN ( SELECT o."customerId", sum(o."amountReceived") AS "totalPaid",' +
  ` count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals FROM "Order" o` +
  ` WHERE o.status = 'COMPLETED' GROUP BY o."customerId" ) o ON o."customerId" = c.id` +
  ' LEFT JOIN ( SELECT u."customerId", sum(u.minutes) AS minutes, sum(u.sessions) AS sessions' +
  ' FROM "UsageDaily" u GROUP BY u."customerId" ) u ON u."customerId" = c.id' +
  ` WHERE ${SCOPE_SQL}`;

/** Biểu thức `ORDER BY` mong đợi của từng cột (viết lại độc lập với service). */
const EXPECTED_EXPR: Readonly<Record<string, string>> = {
  code: 'c.code',
  fullName: 'c."fullName"',
  totalPaid: 'coalesce(o."totalPaid", 0)',
  renewals: 'coalesce(o.renewals, 0)',
  firstActivatedAt: 'c."firstActivatedAt"',
  expiresAt: 'c."expiresAt"',
  usageMinutes: 'coalesce(u.minutes, 0)',
  loginCount: 'coalesce(u.sessions, 0)',
  lastSeenAt: 'c."lastSeenAt"',
};

/** K1 của TCCN 1: 1.000.000 ₫, 1 lần gia hạn, 150 phút, 3 phiên, online 21:00 ngày 09/12 giờ VN. */
const K1_ROW: AccountRawRow = {
  id: K1,
  code: 'KH000001',
  fullName: 'Nguyễn Văn Một',
  firstActivatedAt: new Date('2026-09-30T17:00:00.000Z'),
  expiresAt: new Date('2027-01-31T16:59:59.000Z'),
  lastSeenAt: new Date('2026-12-09T14:00:00.000Z'),
  totalPaid: 1_000_000n,
  renewals: 1n,
  usageMinutes: 150n,
  loginCount: 3n,
};
/** K2 của TCCN 1: chưa có gì. */
const K2_ROW: AccountRawRow = {
  id: K2,
  code: 'KH000002',
  fullName: 'Trần Thị Hai',
  firstActivatedAt: null,
  expiresAt: null,
  lastSeenAt: null,
  totalPaid: 0n,
  renewals: 0n,
  usageMinutes: 0n,
  loginCount: 0n,
};

type Kind = 'count' | 'rows';

/**
 * Câu SQL đã gộp fragment (`?` thay cho giá trị, khoảng trắng gộp) và các giá trị của một lần
 * `$queryRaw`: dạng template (`$queryRaw\`…\``) hoặc một `Prisma.Sql` (`$queryRaw(sql)`).
 */
function flatten(call: unknown[]): { sql: string; values: unknown[] } {
  const [first, ...rest] = call;
  const sql =
    first instanceof Prisma.Sql ? first : Prisma.sql(first as TemplateStringsArray, ...rest);
  return { sql: sql.sql.replace(/\s+/g, ' ').trim(), values: sql.values };
}

function kindOf(sql: string): Kind {
  return sql.startsWith('SELECT count(*) AS total') ? 'count' : 'rows';
}

function setup(data: { total?: number; rows?: AccountRawRow[] } = {}) {
  const queryRaw = jest.fn((...call: unknown[]) =>
    Promise.resolve(
      kindOf(flatten(call).sql) === 'count'
        ? [{ total: BigInt(data.total ?? 0) }]
        : (data.rows ?? []),
    ),
  );
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  const exported = exportStub();
  const service = new AccountsService(prisma, new CustomerScopeService(prisma), exported.exports);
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
  return { service, queryRaw, call, exported };
}

function query(overrides: Partial<AccountStatsQuery> = {}): AccountStatsQuery {
  return { page: 1, pageSize: 20, sort: 'code:asc', ...overrides };
}

/** Phạm vi `scope` của `customerScopeSql` cho `user`, `staffId`. */
function scopeOf(user: ScopeUser, staffId?: string): Prisma.Sql {
  return new CustomerScopeService({} as PrismaService).customerScopeSql(user, staffId);
}

describe('accountsSql', () => {
  it('joins the completed orders and the usage per customer, then sorts, limits and offsets', () => {
    const { sql, values } = flatten([accountsSql(scopeOf(STAFF_A), 'code:asc', 20, 40)]);

    expect(sql).toBe(
      `${SELECT_SQL} ORDER BY c.code ASC NULLS LAST, c.code ASC LIMIT ?::int OFFSET ?::bigint`,
    );
    expect(values).toEqual([STAFF_A.id, STAFF_A.id, 20, 40]);
  });

  it.each(ACCOUNT_SORTS.map((sort) => [sort]))(
    'maps %s to its fixed ORDER BY, nulls last and ties by code, without the sort text',
    (sort: AccountSort) => {
      const [field, dir] = sort.split(':') as [string, string];
      const { sql, values } = flatten([accountsSql(scopeOf(ADMIN, STAFF_B), sort, 10, 0)]);

      expect(sql).toBe(
        `${SELECT_SQL} ORDER BY ${EXPECTED_EXPR[field]} ${dir.toUpperCase()} NULLS LAST,` +
          ' c.code ASC LIMIT ?::int OFFSET ?::bigint',
      );
      expect(sql).not.toContain(sort);
      expect(values).toEqual([STAFF_B, STAFF_B, 10, 0]);
    },
  );

  it('has a distinct ORDER BY for each of the 18 sorts', () => {
    const orderBys = ACCOUNT_SORTS.map((sort) => {
      const { sql } = flatten([accountsSql(scopeOf(ADMIN), sort, 20, 0)]);
      return sql.slice(sql.indexOf('ORDER BY'));
    });
    expect(new Set(orderBys).size).toBe(18);
  });
});

describe('toAccountStatsItem', () => {
  it('turns the bigint sums into numbers and the dates into ISO 8601', () => {
    expect(toAccountStatsItem(K1_ROW)).toEqual({
      customerId: K1,
      code: 'KH000001',
      fullName: 'Nguyễn Văn Một',
      totalPaid: 1_000_000,
      renewals: 1,
      firstActivatedAt: '2026-09-30T17:00:00.000Z',
      expiresAt: '2027-01-31T16:59:59.000Z',
      usageMinutes: 150,
      loginCount: 3,
      lastSeenAt: '2026-12-09T14:00:00.000Z',
    });
  });

  it('keeps the missing dates as null and zeros as 0, numbers as they are', () => {
    expect(toAccountStatsItem({ ...K2_ROW, totalPaid: 0, renewals: 0 })).toEqual({
      customerId: K2,
      code: 'KH000002',
      fullName: 'Trần Thị Hai',
      totalPaid: 0,
      renewals: 0,
      firstActivatedAt: null,
      expiresAt: null,
      usageMinutes: 0,
      loginCount: 0,
      lastSeenAt: null,
    });
  });

  it('refuses an unsafe bigint', () => {
    expect(() =>
      toAccountStatsItem({ ...K1_ROW, totalPaid: BigInt(Number.MAX_SAFE_INTEGER) + 1n }),
    ).toThrow(RangeError);
  });
});

describe('AccountsService.accounts', () => {
  it('runs the count and the page with the same scope, every value as a parameter', async () => {
    const { service, queryRaw, call } = setup({ total: 25, rows: [K1_ROW, K2_ROW] });

    const page = await service.accounts(
      query({ staffId: STAFF_B, sort: 'totalPaid:desc', page: 2, pageSize: 10 }),
      ADMIN,
    );

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(call('count')).toEqual({
      sql: `SELECT count(*) AS total FROM "Customer" c WHERE ${SCOPE_SQL}`,
      values: [STAFF_B, STAFF_B],
    });
    expect(call('rows')).toEqual(
      flatten([accountsSql(scopeOf(ADMIN, STAFF_B), 'totalPaid:desc', 10, 10)]),
    );
    expect(page).toEqual({
      items: [toAccountStatsItem(K1_ROW), toAccountStatsItem(K2_ROW)],
      total: 25,
      page: 2,
      pageSize: 10,
    });
  });

  it('limits STAFF to their own customers, ignoring staffId', async () => {
    const { service, call } = setup();

    await service.accounts(query({ staffId: STAFF_B }), STAFF_A);
    await service.accounts(query(), STAFF_A);

    for (const n of [0, 1]) {
      expect(call('count', n).values).toEqual([STAFF_A.id, STAFF_A.id]);
      expect(call('rows', n).values).toEqual([STAFF_A.id, STAFF_A.id, 20, 0]);
    }
  });

  it('lets ADMIN see every live customer without staffId', async () => {
    const { service, call } = setup();

    await service.accounts(query(), ADMIN);

    expect(call('count').values).toEqual([null, null]);
    expect(call('rows').values).toEqual([null, null, 20, 0]);
  });

  it('pages with LIMIT pageSize OFFSET (page - 1) * pageSize', async () => {
    const { service, call } = setup();

    await service.accounts(query({ page: 2, pageSize: 10 }), STAFF_A);
    await service.accounts(query({ page: 99, pageSize: 50 }), STAFF_A);

    expect(call('rows', 0).values.slice(-2)).toEqual([10, 10]);
    expect(call('rows', 1).values.slice(-2)).toEqual([50, 4900]);
  });

  it('answers an empty page past the end with the total', async () => {
    const { service } = setup({ total: 25 });

    expect(await service.accounts(query({ page: 9, pageSize: 10 }), STAFF_A)).toEqual({
      items: [],
      total: 25,
      page: 9,
      pageSize: 10,
    });
  });
});

describe('AccountsService.exportAccounts', () => {
  const HEADERS = [
    'Mã',
    'Họ tên',
    'Tổng đã trả',
    'Số lần gia hạn',
    'Kích hoạt đầu',
    'Hết hạn',
    'Tổng giờ dùng',
    'Số lần đăng nhập',
    'Lần cuối online',
  ];

  it('writes tai-khoan with every row in the order of the SQL, ignoring page and pageSize', async () => {
    const { service, call, exported, queryRaw } = setup({ rows: [K1_ROW, K2_ROW] });
    const res = {} as Response;

    await service.exportAccounts(
      query({ sort: 'lastSeenAt:desc', page: 3, pageSize: 5 }),
      STAFF_A,
      res,
    );

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(call('rows')).toEqual(
      flatten([accountsSql(scopeOf(STAFF_A), 'lastSeenAt:desc', EXPORT_MAX_ROWS + 1, 0)]),
    );
    expect(exported.stub.assertWithinLimit).toHaveBeenCalledWith(2);
    expect(exported.captured).toHaveLength(1);
    const file = exported.captured[0]!;
    expect(file.res).toBe(res);
    expect(file.fileName).toBe('tai-khoan');
    expect(file.sheetName).toBe('Tài khoản');
    expect(file.headers).toEqual(HEADERS);
    expect(file.rows).toEqual([
      [
        'KH000001',
        'Nguyễn Văn Một',
        1_000_000,
        1,
        new Date('2026-09-30T17:00:00.000Z'),
        new Date('2027-01-31T16:59:59.000Z'),
        2.5,
        3,
        new Date('2026-12-09T14:00:00.000Z'),
      ],
      ['KH000002', 'Trần Thị Hai', 0, 0, null, null, 0, 0, null],
    ]);
    expect(minutesToHours(150)).toBe(2.5);
    const columns = exported.stub.stream.mock.calls[0]![1].columns;
    expect(columns.map((column) => column.type ?? 'text')).toEqual([
      'text',
      'text',
      'money',
      'int',
      'datetime',
      'datetime',
      'decimal',
      'int',
      'datetime',
    ]);
  });

  it('keeps STAFF in their own scope in the file, and ADMIN filters by staffId', async () => {
    const { service, call } = setup();

    await service.exportAccounts(query({ staffId: STAFF_B }), STAFF_A, {} as Response);
    await service.exportAccounts(query({ staffId: STAFF_B }), ADMIN, {} as Response);

    expect(call('rows', 0).values.slice(0, 2)).toEqual([STAFF_A.id, STAFF_A.id]);
    expect(call('rows', 1).values.slice(0, 2)).toEqual([STAFF_B, STAFF_B]);
  });

  it('answers 413 EXPORT_TOO_LARGE before writing anything when 50.001 rows come back', async () => {
    const rows = Array.from({ length: EXPORT_MAX_ROWS + 1 }, () => K2_ROW);
    const { service, exported } = setup({ rows });

    const err = await service.exportAccounts(query(), ADMIN, {} as Response).then(
      () => null,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.assertWithinLimit).toHaveBeenCalledWith(EXPORT_MAX_ROWS + 1);
    expect(exported.stub.stream).not.toHaveBeenCalled();
  });
});
