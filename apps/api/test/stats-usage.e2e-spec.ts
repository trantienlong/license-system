import {
  type CustomerUsage,
  ERROR_MESSAGES,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  type UsageDayRow,
  type UsageStats,
  formatStatsPeriod,
  minutesToHours,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { Customer, Device, Plan } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateClientSessionInput,
  createClientSession,
  createCustomer,
  createDevice,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, jsonBody, readXlsx } from './support/xlsx';

/*
 * Thống kê sử dụng (Story 6.5): `GET /api/admin/stats/usage` và `GET /api/admin/customers/:id/usage`
 * trên PostgreSQL thật, e2e chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 00:30 ngày 10/12/2026 giờ VN. Mỗi
 * nhóm TCCN xóa hết `UsageDaily` (và phiên) rồi tạo dữ liệu của mình, nên số của nhóm này không lẫn
 * sang nhóm khác. `UsageDaily`, `Device`, `ClientSession` tạo thẳng qua Prisma (cách ghi thuộc Story
 * 3.2, 3.3).
 */

/** 2026-12-09T17:30:00Z = 00:30 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-09T17:30:00.000Z');
const URL = '/api/admin/stats/usage';
/** Khoảng của TCCN 1: ngày 08 và 09/12/2026 giờ VN. */
const RANGE = 'from=2026-12-08&to=2026-12-09';

type Role = 'staffA' | 'staffB' | 'admin';

/** Một dòng ngày rút gọn: `[ngày, DAU, phút, phiên]`. */
function dayTuples(stats: UsageStats): [string, number, number, number][] {
  return stats.days.map((row) => [row.period, row.activeCustomers, row.minutes, row.sessions]);
}

/** Một dòng của file `su-dung` dựng từ JSON: ngày, DAU, giờ (`minutesToHours`), phiên. */
function fileRow(row: UsageDayRow): unknown[] {
  return [
    formatStatsPeriod(row.period, 'day'),
    row.activeCustomers,
    minutesToHours(row.minutes),
    row.sessions,
  ];
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): { field: string; message: string }[] {
  const error = (
    body as {
      error: {
        code: string;
        message: string;
        details: { fields: { field: string; message: string }[] };
      };
    }
  ).error;
  expect(error.code).toBe('VALIDATION_ERROR');
  expect(error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  return error.details.fields.map(({ field, message }) => ({ field, message }));
}

describe('Usage stats (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/usage?<query>` bằng `role`, phải 200. */
  const stats = async (role: Role, query: string): Promise<UsageStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as UsageStats;
  };

  /** Một dòng `UsageDaily` (ngày VN `YYYY-MM-DD`). */
  const usage = (customer: Customer, date: string, minutes: number, sessions: number) =>
    prisma.usageDaily.create({
      data: { customerId: customer.id, date: new Date(`${date}T00:00:00.000Z`), minutes, sessions },
    });

  /** Xóa mọi số liệu sử dụng: dòng `UsageDaily` và phiên. */
  const clearUsage = async () => {
    await prisma.usageDaily.deleteMany();
    await prisma.clientSession.deleteMany();
  };

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /stats/usage, TCCN 1, 3, 4, 7: days, months, scope, versions, OS, plan, Excel', () => {
    let planMonth: Plan;
    let planYear: Plan;
    let k1: Customer;
    let k2: Customer;
    let k3: Customer;
    let deletedA: Customer;

    beforeAll(async () => {
      await clearUsage();
      const { staffA, staffB } = actors;
      planMonth = await createPlan(prisma, { name: '1 tháng' });
      planYear = await createPlan(prisma, {
        name: '1 năm',
        durationValue: 1,
        durationUnit: 'YEAR',
      });
      k1 = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khách K1',
        currentPlanId: planMonth.id,
      });
      k2 = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khách K2',
        currentPlanId: planYear.id,
      });
      k3 = await createCustomer(prisma, { ownerId: staffB.id, fullName: 'Khách K3' });
      deletedA = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khách A đã xóa',
        currentPlanId: planMonth.id,
        deletedAt: new Date('2026-12-09T05:00:00.000Z'),
      });

      // TCCN 1.
      await usage(k1, '2026-12-08', 120, 2);
      await usage(k1, '2026-12-09', 60, 1);
      await usage(k2, '2026-12-09', 30, 1);
      await usage(k3, '2026-12-09', 90, 3);
      await usage(k1, '2026-11-30', 45, 1);
      // Khách đã xóa mềm: không có trong số nào.
      await usage(deletedA, '2026-12-08', 500, 5);
      await usage(deletedA, '2026-12-09', 400, 4);

      // TCCN 3: phiên trong [00:00 VN 08/12, 00:00 VN 10/12) = [07/12 17:00Z, 09/12 17:00Z).
      const macOs14: Device = await createDevice(prisma, { customerId: k1.id, os: 'macOS 14' });
      const macOs15: Device = await createDevice(prisma, { customerId: k2.id, os: 'macOS 15' });
      const deviceB: Device = await createDevice(prisma, { customerId: k3.id, os: null });
      const deviceDeleted: Device = await createDevice(prisma, {
        customerId: deletedA.id,
        os: 'Windows 11',
      });
      const session = (input: CreateClientSessionInput & { startedAt: Date }) =>
        createClientSession(prisma, input);
      // 3 phiên 1.2.0 trên macOS 14; phiên đầu đúng 00:00 VN ngày 08/12 (được đếm).
      for (const startedAt of [
        '2026-12-07T17:00:00.000Z',
        '2026-12-08T03:00:00.000Z',
        '2026-12-09T16:59:59.999Z',
      ]) {
        await session({
          customerId: k1.id,
          deviceId: macOs14.id,
          appVersion: '1.2.0',
          startedAt: new Date(startedAt),
        });
      }
      // 1 phiên 1.1.0 và 1 phiên không có phiên bản trên macOS 15.
      await session({
        customerId: k2.id,
        deviceId: macOs15.id,
        appVersion: '1.1.0',
        startedAt: new Date('2026-12-08T05:00:00.000Z'),
      });
      await session({
        customerId: k2.id,
        deviceId: macOs15.id,
        appVersion: null,
        startedAt: new Date('2026-12-09T02:00:00.000Z'),
      });
      // 1.0.0: 23:59 VN ngày 07/12 (trước khoảng) và 00:00 VN ngày 10/12 (sau khoảng).
      await session({
        customerId: k1.id,
        deviceId: macOs14.id,
        appVersion: '1.0.0',
        startedAt: new Date('2026-12-07T16:59:00.000Z'),
      });
      await session({
        customerId: k1.id,
        deviceId: macOs14.id,
        appVersion: '1.0.0',
        startedAt: new Date('2026-12-09T17:00:00.000Z'),
      });
      // Khách của B: phiên bản là chuỗi trắng, máy không rõ hệ điều hành.
      await session({
        customerId: k3.id,
        deviceId: deviceB.id,
        appVersion: '  ',
        startedAt: new Date('2026-12-08T04:00:00.000Z'),
      });
      // Khách của A đã xóa mềm: không đếm.
      await session({
        customerId: deletedA.id,
        deviceId: deviceDeleted.id,
        appVersion: '9.9.9',
        startedAt: new Date('2026-12-08T04:00:00.000Z'),
      });
    });

    it('gives A DAU 1 then 2, 120 then 90 minutes and 52.5 minutes per session (TCCN 1)', async () => {
      const body = await stats('staffA', RANGE);

      expect(body).toMatchObject({ from: '2026-12-08', to: '2026-12-09' });
      expect(dayTuples(body)).toEqual([
        ['2026-12-08', 1, 120, 2],
        ['2026-12-09', 2, 90, 2],
      ]);
      expect(body.months).toEqual([{ period: '2026-12', minutes: 210, sessions: 4 }]);
      expect(body.total).toEqual({ minutes: 210, sessions: 4, avgSessionMinutes: 52.5 });
      expect(body.topCustomers).toEqual([
        { customerId: k1.id, code: k1.code, fullName: 'Khách K1', minutes: 180 },
        { customerId: k2.id, code: k2.code, fullName: 'Khách K2', minutes: 30 },
      ]);
    });

    it('gives ADMIN every live customer: DAU 3 and 180 minutes on 09/12, 42.9 per session (TCCN 1)', async () => {
      const body = await stats('admin', RANGE);

      expect(dayTuples(body)).toEqual([
        ['2026-12-08', 1, 120, 2],
        ['2026-12-09', 3, 180, 5],
      ]);
      expect(body.total).toEqual({ minutes: 300, sessions: 7, avgSessionMinutes: 42.9 });
      expect(body.topCustomers.map((item) => [item.code, item.minutes])).toEqual([
        [k1.code, 180],
        [k3.code, 90],
        [k2.code, 30],
      ]);
    });

    it('gives ADMIN with staffId of B the numbers of K3 only (TCCN 1)', async () => {
      const body = await stats('admin', `${RANGE}&staffId=${actors.staffB.id}`);

      expect(dayTuples(body)).toEqual([
        ['2026-12-08', 0, 0, 0],
        ['2026-12-09', 1, 90, 3],
      ]);
      expect(body.total).toEqual({ minutes: 90, sessions: 3, avgSessionMinutes: 30 });
      expect(body.topCustomers.map((item) => item.customerId)).toEqual([k3.id]);
      expect(body.appVersions).toEqual([{ value: null, sessions: 1 }]);
      expect(body.osList).toEqual([{ value: null, sessions: 1 }]);
    });

    it('never gives B the minutes of K1, K2, even with staffId of A', async () => {
      const own = await stats('staffB', RANGE);
      const withA = await stats('staffB', `${RANGE}&staffId=${actors.staffA.id}`);

      expect(withA).toEqual(own);
      expect(dayTuples(own)).toEqual([
        ['2026-12-08', 0, 0, 0],
        ['2026-12-09', 1, 90, 3],
      ]);
      const text = JSON.stringify(own);
      for (const customer of [k1, k2, deletedA]) {
        expect(text).not.toContain(customer.id);
        expect(text).not.toContain(customer.code);
      }
    });

    it('gives A their own numbers with staffId of B', async () => {
      expect(await stats('staffA', `${RANGE}&staffId=${actors.staffB.id}`)).toEqual(
        await stats('staffA', RANGE),
      );
    });

    it('sums 45 minutes in 11/2026 and 210 in 12/2026, with ten day rows (TCCN 1)', async () => {
      const body = await stats('staffA', 'from=2026-11-30&to=2026-12-09');

      expect(body.months).toEqual([
        { period: '2026-11', minutes: 45, sessions: 1 },
        { period: '2026-12', minutes: 210, sessions: 4 },
      ]);
      expect(body.days).toHaveLength(10);
      expect(dayTuples(body)).toEqual([
        ['2026-11-30', 1, 45, 1],
        ['2026-12-01', 0, 0, 0],
        ['2026-12-02', 0, 0, 0],
        ['2026-12-03', 0, 0, 0],
        ['2026-12-04', 0, 0, 0],
        ['2026-12-05', 0, 0, 0],
        ['2026-12-06', 0, 0, 0],
        ['2026-12-07', 0, 0, 0],
        ['2026-12-08', 1, 120, 2],
        ['2026-12-09', 2, 90, 2],
      ]);
      expect(body.total.minutes).toBe(255);
    });

    it('answers zeros and no average for a range without usage', async () => {
      const body = await stats('staffA', 'from=2026-12-01&to=2026-12-02');
      expect(body.total).toEqual({ minutes: 0, sessions: 0, avgSessionMinutes: null });
      expect(dayTuples(body)).toEqual([
        ['2026-12-01', 0, 0, 0],
        ['2026-12-02', 0, 0, 0],
      ]);
      expect(body.topCustomers).toEqual([]);
    });

    it('counts versions and OS of A sessions started in the VN range only (TCCN 3)', async () => {
      const body = await stats('staffA', RANGE);

      expect(body.appVersions).toEqual([
        { value: '1.2.0', sessions: 3 },
        { value: '1.1.0', sessions: 1 },
        { value: null, sessions: 1 },
      ]);
      expect(body.osList).toEqual([
        { value: 'macOS 14', sessions: 3 },
        { value: 'macOS 15', sessions: 2 },
      ]);
    });

    it('puts a blank version and an unknown OS under null for ADMIN (TCCN 3)', async () => {
      const body = await stats('admin', RANGE);

      expect(body.appVersions).toEqual([
        { value: '1.2.0', sessions: 3 },
        { value: '1.1.0', sessions: 1 },
        { value: null, sessions: 2 },
      ]);
      expect(body.osList).toEqual([
        { value: 'macOS 14', sessions: 3 },
        { value: 'macOS 15', sessions: 2 },
        { value: null, sessions: 1 },
      ]);
    });

    it('keeps the 00:00 VN boundary of the sessions', async () => {
      // 08/12 giờ VN: 2 phiên 1.2.0 (07/12 17:00Z, 08/12 03:00Z), 1.1.0, phiên trống của B.
      expect((await stats('admin', 'from=2026-12-08&to=2026-12-08')).appVersions).toEqual([
        { value: '1.2.0', sessions: 2 },
        { value: '1.1.0', sessions: 1 },
        { value: null, sessions: 1 },
      ]);
      // 07/12 giờ VN: chỉ phiên 1.0.0 lúc 16:59Z.
      expect((await stats('staffA', 'from=2026-12-07&to=2026-12-07')).appVersions).toEqual([
        { value: '1.0.0', sessions: 1 },
      ]);
      // 10/12 giờ VN: phiên 1.0.0 lúc 17:00Z ngày 09/12.
      expect((await stats('staffA', 'from=2026-12-10&to=2026-12-10')).appVersions).toEqual([
        { value: '1.0.0', sessions: 1 },
      ]);
    });

    it('filters by the current plan of the customer: K1 only for 1 tháng (TCCN 4)', async () => {
      const body = await stats('staffA', `${RANGE}&planId=${planMonth.id}`);

      expect(dayTuples(body)).toEqual([
        ['2026-12-08', 1, 120, 2],
        ['2026-12-09', 1, 60, 1],
      ]);
      expect(body.total).toEqual({ minutes: 180, sessions: 3, avgSessionMinutes: 60 });
      expect(body.topCustomers.map((item) => item.customerId)).toEqual([k1.id]);
      expect(body.appVersions).toEqual([{ value: '1.2.0', sessions: 3 }]);
      expect(body.osList).toEqual([{ value: 'macOS 14', sessions: 3 }]);

      const year = await stats('admin', `${RANGE}&planId=${planYear.id}`);
      expect(dayTuples(year)).toEqual([
        ['2026-12-08', 0, 0, 0],
        ['2026-12-09', 1, 30, 1],
      ]);
    });

    it('rejects from after to on to, with 400 VALIDATION_ERROR (TCCN 4)', async () => {
      const res = await actors.asStaff(actors.staffA).get(`${URL}?from=2026-12-10&to=2026-12-09`);
      expect(res.status).toBe(400);
      expect(errorFields(res.body)).toEqual([{ field: 'to', message: STATS_RANGE_ORDER_MESSAGE }]);
    });

    it.each([
      ['a missing from', 'to=2026-12-31', 'from'],
      ['a missing to', 'from=2026-12-01', 'to'],
      ['a date that does not exist', 'from=2026-02-30&to=2026-12-31', 'from'],
      ['staffId=abc', 'from=2026-12-01&to=2026-12-31&staffId=abc', 'staffId'],
      ['planId=abc', 'from=2026-12-01&to=2026-12-31&planId=abc', 'planId'],
      ['format=csv', 'from=2026-12-01&to=2026-12-31&format=csv', 'format'],
    ])('rejects %s with 400 VALIDATION_ERROR (TCCN 4)', async (_name, query, field) => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
        expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      }
    });

    it('rejects more than 5.000 days on to', async () => {
      const res = await actors.asAdmin().get(`${URL}?from=2026-01-01&to=2039-09-10`).expect(400);
      expect(errorFields(res.body)).toEqual([
        { field: 'to', message: STATS_RANGE_TOO_LONG_MESSAGE },
      ]);
      const ok = await stats('admin', 'from=2026-01-01&to=2039-09-09');
      expect(ok.days).toHaveLength(5000);
      expect(ok.total.minutes).toBe(345);
    });

    it('answers 401 without a token', async () => {
      await request(app.getHttpServer())
        .get(`${URL}?${RANGE}`)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });

    it('exports su-dung with one row per day, hours with one decimal, the numbers of JSON (TCCN 7)', async () => {
      const json = await stats('staffA', RANGE);
      const res = await asBuffer(actors.asStaff(actors.staffA).get(`${URL}?${RANGE}&format=xlsx`));

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="su-dung_2026-12-10.xlsx"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Sử dụng');
      expect(sheet.headers).toEqual(['Ngày', 'Số khách hoạt động', 'Tổng giờ', 'Số phiên']);
      expect(sheet.rows).toEqual([
        ['08/12/2026', 1, 2, 2],
        ['09/12/2026', 2, 1.5, 2],
      ]);
      expect(sheet.rows).toEqual(json.days.map(fileRow));
      for (let row = 2; row <= 3; row += 1) {
        expect(sheet.worksheet.getCell(row, 2).numFmt).toBe('0');
        expect(sheet.worksheet.getCell(row, 3).numFmt).toBe('0.0');
        expect(sheet.worksheet.getCell(row, 4).numFmt).toBe('0');
      }
    });

    it('exports only the numbers of B for B, even with staffId of A (TCCN 7)', async () => {
      const res = await asBuffer(
        actors
          .asStaff(actors.staffB)
          .get(`${URL}?${RANGE}&staffId=${actors.staffA.id}&format=xlsx`),
      );

      expect(res.status).toBe(200);
      const sheet = await readXlsx(res.body);
      expect(sheet.rows).toEqual([
        ['08/12/2026', 0, 0, 0],
        ['09/12/2026', 1, 1.5, 3],
      ]);
    });

    it('answers a JSON 400 and no file for invalid params with format=xlsx', async () => {
      const res = await asBuffer(
        actors.asAdmin().get(`${URL}?from=2026-12-10&to=2026-12-09&format=xlsx`),
      );
      expect(res.status).toBe(400);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual([
        { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
      ]);
    });
  });

  describe('GET /stats/usage, TCCN 2: top 20 customers', () => {
    const TOP_RANGE = 'from=2026-12-01&to=2026-12-09';
    let customersA: Customer[];
    let topB: Customer;

    beforeAll(async () => {
      await clearUsage();
      const { staffA, staffB } = actors;
      // 25 khách của A: 10, 20, …, 250 phút, chia trên hai ngày.
      customersA = [];
      for (let i = 1; i <= 25; i += 1) {
        const customer = await createCustomer(prisma, {
          ownerId: staffA.id,
          fullName: `Khách top ${i}`,
        });
        customersA.push(customer);
        await usage(customer, '2026-12-02', 5 * i, 1);
        await usage(customer, '2026-12-05', 5 * i, 1);
      }
      // Khách của B dùng nhiều nhất.
      topB = await createCustomer(prisma, { ownerId: staffB.id, fullName: 'Khách top B' });
      await usage(topB, '2026-12-03', 1000, 4);
      // Khách của A đã xóa (nhiều phút hơn mọi khách) và khách chỉ có phiên, 0 phút: không có trong top.
      const deleted = await createCustomer(prisma, {
        ownerId: staffA.id,
        deletedAt: new Date('2026-12-06T00:00:00.000Z'),
      });
      await usage(deleted, '2026-12-03', 5000, 1);
      const idle = await createCustomer(prisma, { ownerId: staffA.id });
      await usage(idle, '2026-12-03', 0, 1);
      // Ngoài khoảng: không tính.
      await usage(customersA[0]!, '2026-12-10', 10_000, 1);
    });

    it('gives A exactly 20 of their customers, most minutes first, with code, name and minutes', async () => {
      const body = await stats('staffA', TOP_RANGE);

      expect(body.topCustomers).toHaveLength(20);
      const expected = customersA
        .slice()
        .reverse()
        .slice(0, 20)
        .map((customer, index) => ({
          customerId: customer.id,
          code: customer.code,
          fullName: customer.fullName,
          minutes: 10 * (25 - index),
        }));
      expect(body.topCustomers).toEqual(expected);
      expect(body.topCustomers.map((item) => item.minutes)).toEqual(
        Array.from({ length: 20 }, (_, index) => 250 - 10 * index),
      );
      expect(body.topCustomers.map((item) => item.customerId)).not.toContain(topB.id);
    });

    it('puts the customer of B first for ADMIN', async () => {
      const body = await stats('admin', TOP_RANGE);

      expect(body.topCustomers).toHaveLength(20);
      expect(body.topCustomers[0]).toEqual({
        customerId: topB.id,
        code: topB.code,
        fullName: 'Khách top B',
        minutes: 1000,
      });
      expect(body.topCustomers.slice(1).map((item) => item.minutes)).toEqual(
        Array.from({ length: 19 }, (_, index) => 250 - 10 * index),
      );
    });
  });

  describe('GET /customers/:id/usage, TCCN 5: the usage tab', () => {
    let k1: Customer;
    let deletedA: Customer;
    const usageUrl = (customer: Pick<Customer, 'id'> | string, query = '') =>
      `/api/admin/customers/${typeof customer === 'string' ? customer : customer.id}/usage${query}`;

    beforeAll(async () => {
      await clearUsage();
      const { staffA } = actors;
      k1 = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách K1 tab' });
      // 30 ngày gần nhất (11/11 → 10/12): 600 phút, 12 phiên, cả hai đầu khoảng.
      await usage(k1, '2026-11-11', 100, 2);
      await usage(k1, '2026-11-25', 200, 4);
      await usage(k1, '2026-12-10', 300, 6);
      // 40 ngày trước (31/10): 100 phút, 2 phiên; chỉ có trong 90 ngày.
      await usage(k1, '2026-10-31', 100, 2);
      // 91 ngày trước (10/09): ngoài cả 90 ngày.
      await usage(k1, '2026-09-10', 1000, 9);
      // Khách khác của A cùng ngày: không lẫn vào K1.
      const k2 = await createCustomer(prisma, { ownerId: staffA.id });
      await usage(k2, '2026-12-10', 999, 9);
      deletedA = await createCustomer(prisma, {
        ownerId: staffA.id,
        deletedAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      await usage(deletedA, '2026-12-10', 50, 1);
    });

    it('answers 30 VN days ending 10/12, 600 minutes and 12 sessions, zero on other days', async () => {
      const res = await actors.asStaff(actors.staffA).get(usageUrl(k1, '?days=30')).expect(200);
      const body = res.body as CustomerUsage;

      expect(body).toMatchObject({
        days: 30,
        from: '2026-11-11',
        to: '2026-12-10',
        minutes: 600,
        sessions: 12,
      });
      expect(body.points).toHaveLength(30);
      expect(body.points[0]).toEqual({ date: '2026-11-11', minutes: 100, sessions: 2 });
      expect(body.points[29]).toEqual({ date: '2026-12-10', minutes: 300, sessions: 6 });
      expect(body.points.map((point) => point.date)).toEqual(
        Array.from({ length: 30 }, (_, index) =>
          new Date(Date.UTC(2026, 10, 11 + index)).toISOString().slice(0, 10),
        ),
      );
      expect(body.points.filter((point) => point.minutes === 0)).toHaveLength(27);
      expect(minutesToHours(body.minutes)).toBe(10);
    });

    it('answers 90 points, 700 minutes and 14 sessions with days=90', async () => {
      const res = await actors.asStaff(actors.staffA).get(usageUrl(k1, '?days=90')).expect(200);
      const body = res.body as CustomerUsage;

      expect(body).toMatchObject({
        days: 90,
        from: '2026-09-12',
        to: '2026-12-10',
        minutes: 700,
        sessions: 14,
      });
      expect(body.points).toHaveLength(90);
    });

    it('defaults to 30 days, and ADMIN gets the same numbers', async () => {
      const a = await actors.asStaff(actors.staffA).get(usageUrl(k1)).expect(200);
      const admin = await actors.asAdmin().get(usageUrl(k1, '?days=30')).expect(200);

      expect((a.body as CustomerUsage).days).toBe(30);
      expect(a.body).toEqual(admin.body);
    });

    it('answers 404 to B like an id that does not exist, a deleted customer and a malformed id', async () => {
      const notFound = await actors
        .asStaff(actors.staffB)
        .get(usageUrl('0f0e0000-0000-4000-8000-000000000000', '?days=30'))
        .expect(404);
      expect(notFound.body).toEqual({
        error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
      });
      const outOfScope = await actors
        .asStaff(actors.staffB)
        .get(usageUrl(k1, '?days=30'))
        .expect(404);
      expect(outOfScope.body).toEqual(notFound.body);
      for (const role of ['staffA', 'admin'] as const) {
        const deleted = await clientOf(role).get(usageUrl(deletedA, '?days=30')).expect(404);
        expect(deleted.body).toEqual(notFound.body);
      }
      const malformed = await actors.asAdmin().get(usageUrl('abc', '?days=30')).expect(404);
      expect(malformed.body).toEqual(notFound.body);
    });

    it.each([['7'], ['abc'], ['']])('rejects days=%s with 400 VALIDATION_ERROR', async (days) => {
      const res = await actors
        .asStaff(actors.staffA)
        .get(usageUrl(k1, `?days=${days}`))
        .expect(400);
      expect(errorFields(res.body).map((item) => item.field)).toEqual(['days']);
    });
  });
});
