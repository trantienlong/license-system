import type { ExpiringList } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/prisma/prisma.service';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, readXlsx } from './support/xlsx';

/*
 * Xuất Excel của Lịch hết hạn (Story 6.4 TCCN 4): `GET /api/admin/stats/expiring?format=xlsx` và
 * danh sách theo ngày `GET /customers?expiresFrom&expiresTo&format=xlsx` trên PostgreSQL thật, e2e
 * chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 10:00 ngày 10/12/2026 giờ VN, `warnDays` = 2.
 */

const URL = '/api/admin/stats/expiring';
/** 10:00 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-10T03:00:00.000Z');
const FILE_NAME = 'lich-het-han_2026-12-10.xlsx';
const STAFF_HEADERS = [
  'Mã',
  'Họ tên',
  'Username',
  'Gói',
  'Hết hạn',
  'Số ngày còn lại',
  'Trạng thái',
  'Máy đang dùng',
  'Máy tối đa',
  'Đăng nhập cuối',
];

/** 23:59:59 giờ VN của ngày `day`/12/2026. */
function endOfDecember(day: number): Date {
  return new Date(`2026-12-${String(day).padStart(2, '0')}T16:59:59.000Z`);
}

interface Seeded {
  code: string;
  expiresAt: Date;
}

/** Thứ tự của tab sắp hết hạn: hạn tăng dần, cùng hạn theo mã. */
function byExpiryThenCode(a: Seeded, b: Seeded): number {
  return a.expiresAt.getTime() - b.expiresAt.getTime() || a.code.localeCompare(b.code);
}

describe('GET /api/admin/stats/expiring?format=xlsx (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  /** 25 khách của A trong tab 30 ngày, theo thứ tự của tab. */
  let aIn30d: Seeded[];

  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });
    const a = actors.staffA.id;
    // 25 khách của A hết hạn từ 10/12 tới 22/12 (vài khách cùng ngày); mã không theo thứ tự tạo.
    aIn30d = Array.from({ length: 25 }, (_, i) => ({
      code: `A${String((i * 7) % 25).padStart(2, '0')}`,
      expiresAt: endOfDecember(10 + (i % 13)),
    }));
    await Promise.all([
      ...aIn30d.map(({ code, expiresAt }) =>
        createCustomer(prisma, { ownerId: a, code, expiresAt }),
      ),
      // Của A ngoài tab 30 ngày: đã hết hạn, còn quá 30 ngày, bị khóa.
      createCustomer(prisma, { ownerId: a, code: 'AX1', expiresAt: endOfDecember(9) }),
      createCustomer(prisma, {
        ownerId: a,
        code: 'AX2',
        expiresAt: new Date('2027-02-01T16:59:59.000Z'),
      }),
      createCustomer(prisma, {
        ownerId: a,
        code: 'AX3',
        expiresAt: endOfDecember(15),
        locked: true,
        lockedReason: 'Thử',
        lockedAt: NOW,
      }),
      // Của B: ba khách trong tab 30 ngày, một khách cùng ngày 15/12.
      createCustomer(prisma, {
        ownerId: actors.staffB.id,
        code: 'B1',
        expiresAt: endOfDecember(11),
      }),
      createCustomer(prisma, {
        ownerId: actors.staffB.id,
        code: 'B2',
        expiresAt: endOfDecember(15),
      }),
      createCustomer(prisma, {
        ownerId: actors.staffB.id,
        code: 'B3',
        expiresAt: endOfDecember(28),
      }),
    ]);
    aIn30d.sort(byExpiryThenCode);
  });

  afterAll(async () => {
    await app.close();
  });

  it('downloads the 25 rows of the 30-day tab of A in the order of the tab (TCCN 4)', async () => {
    const json = (await asA().get(`${URL}?range=30d&pageSize=100`).expect(200))
      .body as ExpiringList;
    const res = await asBuffer(asA().get(`${URL}?range=30d&format=xlsx`));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_TYPE);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${FILE_NAME}"`);
    expect(res.headers['cache-control']).toBe('no-store');
    const sheet = await readXlsx(res.body);
    expect(sheet.name).toBe('Lịch hết hạn');
    expect(sheet.headers).toEqual(STAFF_HEADERS);
    expect(sheet.rows).toHaveLength(25);
    expect(json.total).toBe(25);
    expect(column(sheet, 'Mã')).toEqual(json.items.map((item) => item.code));
    expect(column(sheet, 'Mã')).toEqual(aIn30d.map((item) => item.code));
    expect(column(sheet, 'Số ngày còn lại')).toEqual(json.items.map((item) => item.daysLeft));
  });

  it('ignores page and pageSize when exporting', async () => {
    const res = await asBuffer(asA().get(`${URL}?range=30d&page=3&pageSize=2&format=xlsx`));
    expect(res.status).toBe(200);
    expect(column(await readXlsx(res.body), 'Mã')).toEqual(aIn30d.map((item) => item.code));
  });

  it('gives B a file without any customer of A, even with staffId of A (TCCN 4)', async () => {
    const res = await asBuffer(
      asB().get(`${URL}?range=30d&staffId=${actors.staffA.id}&format=xlsx`),
    );
    expect(res.status).toBe(200);
    const sheet = await readXlsx(res.body);
    expect(column(sheet, 'Mã')).toEqual(['B1', 'B2', 'B3']);
    expect(sheet.headers).not.toContain('Người phụ trách');
  });

  it('adds the creator and owner columns for ADMIN, and follows staffId', async () => {
    const all = await readXlsx(
      (await asBuffer(actors.asAdmin().get(`${URL}?range=30d&format=xlsx`))).body,
    );
    expect(all.headers).toEqual([...STAFF_HEADERS, 'Người tạo', 'Người phụ trách']);
    expect(all.rows).toHaveLength(28);
    const ofB = await readXlsx(
      (
        await asBuffer(
          actors.asAdmin().get(`${URL}?range=30d&staffId=${actors.staffB.id}&format=xlsx`),
        )
      ).body,
    );
    expect(column(ofB, 'Mã')).toEqual(['B1', 'B2', 'B3']);
    expect(column(ofB, 'Người phụ trách')).toEqual(Array(3).fill(actors.staffB.fullName));
  });

  it('exports the customers of one day of the calendar through GET /customers (TCCN 4)', async () => {
    const day = '2026-12-15';
    const res = await asBuffer(
      asA().get(
        `/api/admin/customers?expiresFrom=${day}&expiresTo=${day}&sort=code:asc&format=xlsx`,
      ),
    );

    expect(res.status).toBe(200);
    const sheet = await readXlsx(res.body);
    const expected = [
      ...aIn30d.filter((item) => item.expiresAt.getTime() === endOfDecember(15).getTime()),
      { code: 'AX3', expiresAt: endOfDecember(15) },
    ]
      .map((item) => item.code)
      .sort();
    expect(expected.length).toBeGreaterThan(1);
    expect(column(sheet, 'Mã')).toEqual(expected);
    // Bằng badge của ngày đó trên lịch.
    const calendar = await asA().get('/api/admin/stats/expiry-calendar?month=2026-12').expect(200);
    expect(
      (calendar.body as { days: { date: string; count: number }[] }).days.find(
        (item) => item.date === day,
      )?.count,
    ).toBe(expected.length);
  });
});
