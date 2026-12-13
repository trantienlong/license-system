import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ACCOUNT_SORTS, type AccountStatsItem, type Paginated } from '@license-system/shared';
import { AccessTokenService } from '../../src/common/auth/access-token.service';
import {
  CustomerScopeService,
  type ScopeUser,
} from '../../src/common/scope/customer-scope.service';
import { type AdminUser, Prisma } from '../../src/generated/prisma/client';
import { accountsSql } from '../../src/modules/stats/accounts.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createTestApp } from '../support/create-test-app';

/**
 * Đo `GET /api/admin/stats/accounts` (Story 6.7 TCCN 5, NFR-02): 50.000 khách sinh bằng
 * `generate_series` (5 nhân viên chia đều; mỗi khách thứ 20 chưa kích hoạt, thứ 10 chưa online; mỗi
 * khách đơn `NEW` và `RENEWAL` hoàn tất, một `RENEWAL` đã void, 30 dòng `UsageDaily`), rồi gọi
 * `?page=1&pageSize=20` bằng ADMIN và một nhân viên với đủ 18 cách sắp xếp, sau một lượt làm nóng.
 * Mọi lượt phải dưới 1 giây. In bảng thời gian và `EXPLAIN (ANALYZE, BUFFERS)` của `accountsSql`
 * (`totalPaid:desc`, `lastSeenAt:desc`, phạm vi ADMIN và nhân viên).
 *
 * Chỉ chạy khi bật tường minh `STATS_ACCOUNTS_LOAD=1`; không có biến này thì cả bộ bị bỏ qua
 * (`describe.skip`), kể cả trong `pnpm --filter api test:load` (Story 3.3, 3.5, 3.6 chạy lệnh đó trên
 * `postgres-test`). Không nằm trong `pnpm test` hay `test:e2e`:
 * `cd apps/api && STATS_ACCOUNTS_LOAD=1 TEST_DATABASE_URL=<DB đo> TZ=UTC npx jest
 * --config ./test/jest-load.json --runInBand stats-accounts`.
 *
 * CẢNH BÁO: chỉ chạy trên một DB riêng của lần đo, lưu trên đĩa (ví dụ `license_perf`), không bao giờ
 * trên `postgres-test`: 1,5 triệu dòng `UsageDaily` làm đầy tmpfs của container đó và làm sập nó cho
 * mọi phiên đang dùng chung. Global setup xóa schema của `TEST_DATABASE_URL`, nên cũng không bao giờ
 * trỏ vào DB dev `license`.
 */

/** Bật bộ đo này (`STATS_ACCOUNTS_LOAD=1`); không bật thì bỏ qua. */
const LOAD_ENABLED = process.env.STATS_ACCOUNTS_LOAD === '1';

// Sinh 1,5 triệu dòng `UsageDaily` mất vài chục giây trên máy bận.
jest.setTimeout(600_000);

const CUSTOMERS = 50_000;
const STAFF_COUNT = 5;
const USAGE_DAYS = 30;
const PAGE_SIZE = 20;
const LIMIT_MS = 1_000;
/** Mốc của dữ liệu sinh ra: 00:00 ngày 10/12/2026 giờ VN. */
const BASE = new Date('2026-12-09T17:00:00.000Z');
/** Tiền tố username của mọi người dùng, khách sinh ra (để xóa lại). */
const PREFIX = 'perf';

interface Measure {
  sort: string;
  role: 'ADMIN' | 'STAFF';
  ms: number;
}

/** Bảng thời gian: mỗi `sort` một dòng, cột ADMIN và STAFF (ms). */
function formatTable(measures: readonly Measure[]): string {
  const lines = ['| sort | ADMIN (ms) | STAFF (ms) |', '|---|---:|---:|'];
  for (const sort of ACCOUNT_SORTS) {
    const of = (role: Measure['role']) =>
      measures.find((item) => item.sort === sort && item.role === role)!.ms.toFixed(0);
    lines.push(`| \`${sort}\` | ${of('ADMIN')} | ${of('STAFF')} |`);
  }
  const all = measures.map((item) => item.ms).sort((a, b) => a - b);
  lines.push('', `min ${all[0]!.toFixed(0)} ms, max ${all.at(-1)!.toFixed(0)} ms`);
  return lines.join('\n');
}

/** 1 ADMIN và `STAFF_COUNT` nhân viên, mật khẩu giả (token ký thẳng, không đăng nhập). */
async function seedUsers(prisma: PrismaService): Promise<{ admin: AdminUser; staff: AdminUser[] }> {
  await prisma.$executeRaw`
    INSERT INTO "AdminUser" ("id", "username", "passwordHash", "fullName", "role", "updatedAt")
    SELECT gen_random_uuid(),
           CASE WHEN g = 0 THEN ${`${PREFIX}.admin`}::text ELSE ${`${PREFIX}.staff.`}::text || g END,
           'not-a-real-hash',
           CASE WHEN g = 0 THEN 'Quản trị đo tải' ELSE 'Nhân viên đo tải ' || g END,
           (CASE WHEN g = 0 THEN 'ADMIN' ELSE 'STAFF' END)::"AdminRole",
           now()
    FROM generate_series(0, ${STAFF_COUNT}::int) AS g`;
  const users = await prisma.adminUser.findMany({
    where: { username: { startsWith: `${PREFIX}.` } },
    orderBy: { username: 'asc' },
  });
  const admin = users.find((user) => user.role === 'ADMIN')!;
  return { admin, staff: users.filter((user) => user.role === 'STAFF') };
}

/**
 * 50.000 khách chia đều cho các nhân viên (`g % 5`), mã `KH` + 6 số. Mỗi khách thứ 20 chưa kích hoạt
 * (không có kích hoạt đầu, hết hạn), mỗi khách thứ 10 chưa từng online (không có `lastSeenAt`).
 */
async function seedCustomers(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Customer" ("id", "code", "username", "passwordHash", "fullName",
                            "firstActivatedAt", "expiresAt", "lastSeenAt",
                            "createdById", "ownerId", "updatedAt")
    SELECT gen_random_uuid(), 'KH' || lpad(g::text, 6, '0'), ${PREFIX}::text || g, 'not-a-real-hash',
           'Khách đo tải ' || lpad(((g * 7919) % ${CUSTOMERS}::int)::text, 5, '0'),
           CASE WHEN g % 20 = 0 THEN NULL
                ELSE ${BASE}::timestamptz - make_interval(days => g % 365, mins => g % 1440) END,
           CASE WHEN g % 20 = 0 THEN NULL
                ELSE ${BASE}::timestamptz + make_interval(days => g % 400, secs => 86399) END,
           CASE WHEN g % 10 = 0 THEN NULL
                ELSE ${BASE}::timestamptz - make_interval(mins => (g * 37) % 129600) END,
           s.id, s.id, now()
    FROM generate_series(1, ${CUSTOMERS}::int) AS g
    JOIN (
      SELECT id, row_number() OVER (ORDER BY username) - 1 AS n
      FROM "AdminUser"
      WHERE role = 'STAFF' AND username LIKE ${`${PREFIX}.staff.%`}
    ) s ON s.n = g % ${STAFF_COUNT}::int`;
}

/** Mỗi khách: `NEW` và `RENEWAL` hoàn tất, một `RENEWAL` đã void (150.000 đơn). */
async function seedOrders(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Order" ("id", "transferCode", "customerId", "type", "durationValue",
                         "durationUnit", "listPrice", "amountDue", "amountReceived", "paidAt",
                         "status", "createdById", "creditedToId", "voidedAt", "updatedAt")
    SELECT gen_random_uuid(), 'PF' || c.code || '-' || k.n, c.id, k.type::"OrderType", 1,
           'MONTH'::"DurationUnit", a.amount, a.amount, a.amount,
           ${BASE}::timestamptz - make_interval(days => 40 * k.n), k.status::"OrderStatus",
           c."ownerId", c."ownerId",
           CASE WHEN k.status = 'VOIDED' THEN ${BASE}::timestamptz END, now()
    FROM "Customer" c
    CROSS JOIN (VALUES (1, 'NEW', 'COMPLETED'), (2, 'RENEWAL', 'COMPLETED'),
                       (3, 'RENEWAL', 'VOIDED')) AS k(n, type, status)
    CROSS JOIN LATERAL (
      SELECT 100000 * (1 + (substr(c.code, 3)::int * k.n) % 50) AS amount
    ) a
    WHERE c.username LIKE ${`${PREFIX}%`}`;
}

/** Mỗi khách 30 dòng `UsageDaily` (1,5 triệu dòng), 30 ngày VN kết thúc ở hôm qua của `BASE`. */
async function seedUsage(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "UsageDaily" ("customerId", "date", "minutes", "sessions")
    SELECT c.id, DATE '2026-11-10' + d,
           5 + (substr(c.code, 3)::int + d * 13) % 240,
           1 + (substr(c.code, 3)::int + d) % 4
    FROM "Customer" c
    CROSS JOIN generate_series(0, ${USAGE_DAYS - 1}::int) AS d
    WHERE c.username LIKE ${`${PREFIX}%`}`;
}

(LOAD_ENABLED ? describe : describe.skip)('Account stats load (NFR-02)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let baseUrl: string;
  let admin: AdminUser;
  let staff: AdminUser;
  let ipCounter = 0;

  /** `GET` có token của `user`, mỗi request một `X-Forwarded-For` (giới hạn tần suất vẫn bật). */
  const get = async (user: AdminUser, path: string) => {
    ipCounter = (ipCounter % 250) + 1;
    const token = app.get(AccessTokenService).sign(user.id);
    const res = await fetch(`${baseUrl}${path}`, {
      headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': `198.18.2.${ipCounter}` },
    });
    return { status: res.status, body: (await res.json()) as Paginated<AccountStatsItem> };
  };

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
    prisma = app.get(PrismaService);

    const started = performance.now();
    const users = await seedUsers(prisma);
    admin = users.admin;
    staff = users.staff[0]!;
    await seedCustomers(prisma);
    await seedOrders(prisma);
    await seedUsage(prisma);
    await prisma.$executeRaw`ANALYZE "AdminUser", "Customer", "Order", "UsageDaily"`;
    console.log(`Sinh dữ liệu: ${((performance.now() - started) / 1000).toFixed(1)} s`);

    expect(users.staff).toHaveLength(STAFF_COUNT);
    expect(await prisma.customer.count()).toBe(CUSTOMERS);
    expect(await prisma.customer.count({ where: { ownerId: staff.id } })).toBe(
      CUSTOMERS / STAFF_COUNT,
    );
    expect(await prisma.customer.count({ where: { firstActivatedAt: null } })).toBe(CUSTOMERS / 20);
    expect(await prisma.customer.count({ where: { lastSeenAt: null } })).toBe(CUSTOMERS / 10);
    expect(await prisma.order.count({ where: { status: 'COMPLETED' } })).toBe(CUSTOMERS * 2);
    expect(await prisma.order.count({ where: { status: 'VOIDED' } })).toBe(CUSTOMERS);
    expect(await prisma.usageDaily.count()).toBe(CUSTOMERS * USAGE_DAYS);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$executeRaw`
        DELETE FROM "UsageDaily" u USING "Customer" c
        WHERE u."customerId" = c.id AND c.username LIKE ${`${PREFIX}%`}`;
      await prisma.$executeRaw`
        DELETE FROM "Order" o USING "Customer" c
        WHERE o."customerId" = c.id AND c.username LIKE ${`${PREFIX}%`}`;
      await prisma.$executeRaw`DELETE FROM "Customer" WHERE username LIKE ${`${PREFIX}%`}`;
      await prisma.$executeRaw`DELETE FROM "AdminUser" WHERE username LIKE ${`${PREFIX}.%`}`;
    }
    await app?.close();
  });

  it(`answers page 1 of ${PAGE_SIZE} for every sort, ADMIN and staff, under ${LIMIT_MS} ms`, async () => {
    const roles = [
      { role: 'ADMIN' as const, user: admin, total: CUSTOMERS },
      { role: 'STAFF' as const, user: staff, total: CUSTOMERS / STAFF_COUNT },
    ];
    const path = (sort: string) =>
      `/api/admin/stats/accounts?page=1&pageSize=${PAGE_SIZE}&sort=${sort}`;

    // Lượt làm nóng: đủ 18 cách sắp xếp × 2 vai trò.
    for (const { user } of roles) {
      for (const sort of ACCOUNT_SORTS) {
        expect((await get(user, path(sort))).status).toBe(200);
      }
    }

    const measures: Measure[] = [];
    for (const sort of ACCOUNT_SORTS) {
      for (const { role, user, total } of roles) {
        const started = performance.now();
        const res = await get(user, path(sort));
        const ms = performance.now() - started;
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(total);
        expect(res.body.items).toHaveLength(PAGE_SIZE);
        measures.push({ sort, role, ms });
      }
    }
    console.log(
      `GET /api/admin/stats/accounts?page=1&pageSize=${PAGE_SIZE}\n${formatTable(measures)}`,
    );

    const scope = new CustomerScopeService(prisma);
    for (const sort of ['totalPaid:desc', 'lastSeenAt:desc'] as const) {
      for (const user of [admin, staff]) {
        const scopeUser: ScopeUser = { id: user.id, role: user.role };
        const plan = await prisma.$queryRaw<{ 'QUERY PLAN': string }[]>(
          Prisma.sql`EXPLAIN (ANALYZE, BUFFERS) ${accountsSql(
            scope.customerScopeSql(scopeUser),
            sort,
            PAGE_SIZE,
            0,
          )}`,
        );
        console.log(
          `EXPLAIN (ANALYZE, BUFFERS) sort=${sort}, ${user.role}\n` +
            plan.map((row) => row['QUERY PLAN']).join('\n'),
        );
      }
    }

    const slow = measures.filter((item) => item.ms >= LIMIT_MS);
    expect(slow).toEqual([]);
  });
});
