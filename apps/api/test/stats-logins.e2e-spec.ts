import {
  ERROR_MESSAGES,
  EXPORT_MAX_ROWS,
  LOGIN_RESULT_LABELS,
  type LoginEventItem,
  type LoginStats,
  type Paginated,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  loginCustomerName,
  loginReasonLabel,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { Customer, LoginEvent } from '../src/generated/prisma/client';
import { excelVnDate } from '../src/modules/exports/export.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { type CreateLoginEventInput, createLoginEvent } from './support/login-events';
import { createCustomer } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, jsonBody, readXlsx } from './support/xlsx';

/*
 * Thống kê đăng nhập (Story 6.6): `GET /api/admin/stats/logins` và `GET /api/admin/customers/:id/logins`
 * trên PostgreSQL thật, e2e chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 10:00 ngày 10/12/2026 giờ VN. Mỗi
 * nhóm xóa hết `LoginEvent` rồi tạo dữ liệu của mình, nên số của nhóm này không lẫn sang nhóm khác.
 * `LoginEvent` tạo thẳng qua Prisma (cách ghi thuộc Story 3.2).
 */

// Nhóm 413 sinh 50.001 lượt bằng `INSERT … generate_series`; máy bận thì lâu hơn.
jest.setTimeout(60_000);

/** 2026-12-10T03:00:00Z = 10:00 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-10T03:00:00.000Z');
const URL = '/api/admin/stats/logins';
/** Khoảng của TCCN 1: ngày 09 và 10/12/2026 giờ VN. */
const RANGE = 'from=2026-12-09&to=2026-12-10';
const FILE_NAME = 'dang-nhap_2026-12-10.xlsx';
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

type Role = 'staffA' | 'staffB' | 'admin';

/** Chuỗi rút gọn: `[ngày, thành công, thất bại]`. */
function dayTuples(stats: LoginStats): [string, number, number][] {
  return stats.days.map((row) => [row.period, row.success, row.failed]);
}

/** Một dòng của file `dang-nhap` dựng từ JSON (ô ngày giờ đọc lại mang giờ VN). */
function fileRow(item: LoginEventItem): unknown[] {
  return [
    excelVnDate(new Date(item.createdAt)),
    item.customerCode,
    loginCustomerName(item),
    LOGIN_RESULT_LABELS[item.result],
    loginReasonLabel(item.reason),
    item.ip,
    item.deviceName,
    item.os,
    item.appVersion,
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

const NOT_FOUND_BODY = {
  error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
};

describe('Login stats (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/logins?<query>` bằng `role`, phải 200. */
  const stats = async (role: Role, query: string): Promise<LoginStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as LoginStats;
  };

  /** File của `GET /stats/logins?<query>&format=xlsx` bằng `role`, phải 200. */
  const exportFile = async (role: Role, query: string) => {
    const res = await asBuffer(clientOf(role).get(`${URL}?${query}&format=xlsx`));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_TYPE);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${FILE_NAME}"`);
    return readXlsx(res.body);
  };

  const login = (input: CreateLoginEventInput): Promise<LoginEvent> =>
    createLoginEvent(prisma, input);

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /stats/logins, TCCN 1, 2, 3, 6: series, scope, unknown customer, filters, Excel', () => {
    let k1: Customer;
    let k2: Customer;
    let deletedA: Customer;
    let k1Success: LoginEvent;
    let k1Failed: LoginEvent;
    let ghost: LoginEvent;
    let k2Success: LoginEvent;

    beforeAll(async () => {
      await prisma.loginEvent.deleteMany();
      const { staffA, staffB } = actors;
      k1 = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách K1' });
      k2 = await createCustomer(prisma, { ownerId: staffB.id, fullName: 'Khách K2' });
      deletedA = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khách A đã xóa',
        deletedAt: new Date('2026-12-09T01:00:00.000Z'),
      });

      // TCCN 1. K1: thành công 23:30 ngày 09/12 VN, thất bại 00:30 ngày 10/12 VN.
      k1Success = await login({
        customerId: k1.id,
        usernameAttempted: k1.username,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-09T16:30:00.000Z'),
        ip: '203.0.113.21',
        deviceName: 'MacBook của K1',
        os: 'macOS 15',
        appVersion: '1.2.0',
      });
      k1Failed = await login({
        customerId: k1.id,
        usernameAttempted: k1.username,
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        createdAt: new Date('2026-12-09T17:30:00.000Z'),
        ip: '203.0.113.22',
        deviceName: 'MacBook của K1',
        os: null,
        appVersion: '1.1.0',
      });
      // Sai username "ghost" (không có khách) ngày 10/12.
      ghost = await login({
        customerId: null,
        usernameAttempted: 'ghost',
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        createdAt: new Date('2026-12-10T01:00:00.000Z'),
        ip: '198.51.100.7',
        deviceName: 'Máy lạ',
      });
      k2Success = await login({
        customerId: k2.id,
        usernameAttempted: k2.username,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-10T02:00:00.000Z'),
      });
      // Khách của A đã xóa mềm: không ai thấy, kể cả ADMIN.
      await login({
        customerId: deletedA.id,
        usernameAttempted: deletedA.username,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-09T05:00:00.000Z'),
      });
      await login({
        customerId: deletedA.id,
        usernameAttempted: deletedA.username,
        result: 'FAILED',
        reason: 'DELETED',
        createdAt: new Date('2026-12-10T00:30:00.000Z'),
      });
      // Ngoài khoảng: 23:59 VN ngày 08/12 và 00:00 VN ngày 11/12.
      await login({
        customerId: k1.id,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-08T16:59:59.999Z'),
      });
      await login({
        customerId: k1.id,
        result: 'FAILED',
        reason: 'LOCKED',
        createdAt: new Date('2026-12-10T17:00:00.000Z'),
      });
    });

    it('gives A 09/12 1/0 and 10/12 0/1, two rows newest first with every field (TCCN 1)', async () => {
      const body = await stats('staffA', RANGE);

      expect(body).toMatchObject({ from: '2026-12-09', to: '2026-12-10', page: 1, pageSize: 20 });
      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 1, 0],
        ['2026-12-10', 0, 1],
      ]);
      expect(body.total).toBe(2);
      expect(body.items).toEqual([
        {
          id: k1Failed.id.toString(),
          createdAt: '2026-12-09T17:30:00.000Z',
          customerId: k1.id,
          customerCode: k1.code,
          customerName: 'Khách K1',
          usernameAttempted: k1.username,
          result: 'FAILED',
          reason: 'INVALID_CREDENTIALS',
          ip: '203.0.113.22',
          deviceName: 'MacBook của K1',
          os: null,
          appVersion: '1.1.0',
        },
        {
          id: k1Success.id.toString(),
          createdAt: '2026-12-09T16:30:00.000Z',
          customerId: k1.id,
          customerCode: k1.code,
          customerName: 'Khách K1',
          usernameAttempted: k1.username,
          result: 'SUCCESS',
          reason: null,
          ip: '203.0.113.21',
          deviceName: 'MacBook của K1',
          os: 'macOS 15',
          appVersion: '1.2.0',
        },
      ]);
    });

    it('gives B 09/12 0/0 and 10/12 1/0, the login of K2 only (TCCN 1)', async () => {
      const body = await stats('staffB', RANGE);

      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 0, 0],
        ['2026-12-10', 1, 0],
      ]);
      expect(body.total).toBe(1);
      expect(body.items.map((item) => item.id)).toEqual([k2Success.id.toString()]);
    });

    it('gives ADMIN 09/12 1/0 and 10/12 1/2, four rows newest first, ghost included (TCCN 1)', async () => {
      const body = await stats('admin', RANGE);

      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 1, 0],
        ['2026-12-10', 1, 2],
      ]);
      expect(body.total).toBe(4);
      expect(body.items.map((item) => item.id)).toEqual(
        [k2Success, ghost, k1Failed, k1Success].map((event) => event.id.toString()),
      );
      const text = JSON.stringify(body);
      expect(text).not.toContain(deletedA.id);
      expect(text).not.toContain(deletedA.code);
    });

    it('gives ADMIN with staffId of B the login of K2 only, without ghost (TCCN 1)', async () => {
      const body = await stats('admin', `${RANGE}&staffId=${actors.staffB.id}`);

      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 0, 0],
        ['2026-12-10', 1, 0],
      ]);
      expect(body.total).toBe(1);
      expect(body.items.map((item) => item.customerId)).toEqual([k2.id]);
    });

    it('gives A their own numbers with staffId of B, and B never sees K1 with staffId of A', async () => {
      expect(await stats('staffA', `${RANGE}&staffId=${actors.staffB.id}`)).toEqual(
        await stats('staffA', RANGE),
      );
      expect(await stats('staffB', `${RANGE}&staffId=${actors.staffA.id}`)).toEqual(
        await stats('staffB', RANGE),
      );
    });

    it('keeps the ghost out of every answer of A, JSON and file (TCCN 2)', async () => {
      const failed = await stats('staffA', `${RANGE}&result=FAILED`);
      expect(dayTuples(failed)).toEqual([
        ['2026-12-09', 0, 0],
        ['2026-12-10', 0, 1],
      ]);
      expect(failed.total).toBe(1);
      expect(failed.items.map((item) => item.id)).toEqual([k1Failed.id.toString()]);

      const invalid = await stats('staffA', `${RANGE}&reason=INVALID_CREDENTIALS`);
      expect(invalid).toEqual(failed);

      for (const body of [failed, invalid, await stats('staffA', RANGE)]) {
        expect(JSON.stringify(body)).not.toContain('ghost');
        expect(body.items.every((item) => item.customerId !== null)).toBe(true);
      }

      const sheet = await exportFile('staffA', `${RANGE}&result=FAILED`);
      expect(sheet.rows).toHaveLength(1);
      expect(JSON.stringify(sheet.rows)).not.toContain('ghost');
      expect(column(sheet, 'Mã khách')).toEqual([k1.code]);
    });

    it('shows ADMIN the ghost row without a customer, with the username typed (TCCN 2)', async () => {
      const body = await stats('admin', `${RANGE}&result=FAILED`);

      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 0, 0],
        ['2026-12-10', 0, 2],
      ]);
      expect(body.total).toBe(2);
      expect(body.items[0]).toEqual({
        id: ghost.id.toString(),
        createdAt: '2026-12-10T01:00:00.000Z',
        customerId: null,
        customerCode: null,
        customerName: null,
        usernameAttempted: 'ghost',
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        ip: '198.51.100.7',
        deviceName: 'Máy lạ',
        os: 'macOS 15',
        appVersion: '1.2.0',
      });
      expect(body.items[1]!.id).toBe(k1Failed.id.toString());

      const sheet = await exportFile('admin', `${RANGE}&result=FAILED`);
      expect(sheet.headers).toEqual(HEADERS);
      expect(sheet.rows).toEqual(body.items.map(fileRow));
      expect(sheet.rows[0]).toEqual([
        new Date('2026-12-10T08:00:00.000Z'),
        null,
        'Không xác định (ghost)',
        'Thất bại',
        'Sai tên đăng nhập hoặc mật khẩu.',
        '198.51.100.7',
        'Máy lạ',
        'macOS 15',
        '1.2.0',
      ]);
    });

    it('answers an empty page past the end, with the right total', async () => {
      const body = await stats('staffA', `${RANGE}&page=99`);
      expect(body).toMatchObject({ items: [], total: 2, page: 99, pageSize: 20 });
      expect(dayTuples(body)).toEqual([
        ['2026-12-09', 1, 0],
        ['2026-12-10', 0, 1],
      ]);
    });

    it('answers zeros for a range without logins', async () => {
      const body = await stats('admin', 'from=2026-12-01&to=2026-12-02');
      expect(body).toMatchObject({ items: [], total: 0 });
      expect(dayTuples(body)).toEqual([
        ['2026-12-01', 0, 0],
        ['2026-12-02', 0, 0],
      ]);
    });

    it('rejects from after to on to, and result=ABC, with 400 VALIDATION_ERROR (TCCN 3)', async () => {
      const order = await actors.asStaff(actors.staffA).get(`${URL}?from=2026-12-10&to=2026-12-09`);
      expect(order.status).toBe(400);
      expect(errorFields(order.body)).toEqual([
        { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
      ]);

      const result = await actors.asStaff(actors.staffA).get(`${URL}?${RANGE}&result=ABC`);
      expect(result.status).toBe(400);
      expect(errorFields(result.body).map((item) => item.field)).toEqual(['result']);
    });

    it.each([
      ['reason=FOO', `${RANGE}&reason=FOO`, 'reason'],
      ['reason=DELETED', `${RANGE}&reason=DELETED`, 'reason'],
      ['a missing from', 'to=2026-12-10', 'from'],
      ['a missing to', 'from=2026-12-09', 'to'],
      ['customerId=abc', `${RANGE}&customerId=abc`, 'customerId'],
      ['staffId=abc', `${RANGE}&staffId=abc`, 'staffId'],
      ['format=csv', `${RANGE}&format=csv`, 'format'],
      ['pageSize=101 in JSON', `${RANGE}&pageSize=101`, 'pageSize'],
    ])('rejects %s with 400 VALIDATION_ERROR', async (_name, query, field) => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
        expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      }
    });

    it('rejects more than 5.000 days on to, and allows 5.000', async () => {
      const res = await actors.asAdmin().get(`${URL}?from=2026-01-01&to=2039-09-10`).expect(400);
      expect(errorFields(res.body)).toEqual([
        { field: 'to', message: STATS_RANGE_TOO_LONG_MESSAGE },
      ]);
      const ok = await stats('admin', 'from=2026-01-01&to=2039-09-09');
      expect(ok.days).toHaveLength(5000);
      // Mọi lượt thấy được của ADMIN (cả hai lượt ngoài khoảng TCCN 1).
      expect(ok.total).toBe(6);
    });

    it('answers a JSON 400 and no file for invalid params with format=xlsx, but accepts pageSize=101', async () => {
      const res = await asBuffer(
        actors.asAdmin().get(`${URL}?from=2026-12-10&to=2026-12-09&format=xlsx`),
      );
      expect(res.status).toBe(400);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual([
        { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
      ]);

      const sheet = await exportFile('staffA', `${RANGE}&pageSize=101&page=7`);
      expect(sheet.rows).toHaveLength(2);
    });

    it('answers 401 without a token', async () => {
      await request(app.getHttpServer())
        .get(`${URL}?${RANGE}`)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });

    describe('with 30 more successful logins of K1 (TCCN 3, 6)', () => {
      beforeAll(async () => {
        // 07:00 tới 07:29 ngày 10/12 giờ VN.
        for (let i = 0; i < 30; i += 1) {
          await login({
            customerId: k1.id,
            usernameAttempted: k1.username,
            result: 'SUCCESS',
            createdAt: new Date(Date.UTC(2026, 11, 10, 0, i, 0)),
          });
        }
      });

      it('gives A page 2 of the successful logins of K1: 11 rows, total 31 (TCCN 3)', async () => {
        const body = await stats(
          'staffA',
          `${RANGE}&customerId=${k1.id}&result=SUCCESS&page=2&pageSize=20`,
        );

        expect(body).toMatchObject({ total: 31, page: 2, pageSize: 20 });
        expect(body.items).toHaveLength(11);
        expect(
          body.items.every((item) => item.customerId === k1.id && item.result === 'SUCCESS'),
        ).toBe(true);
        expect(body.items.at(-1)!.id).toBe(k1Success.id.toString());
        expect(dayTuples(body)).toEqual([
          ['2026-12-09', 1, 0],
          ['2026-12-10', 30, 0],
        ]);
        const first = await stats(
          'staffA',
          `${RANGE}&customerId=${k1.id}&result=SUCCESS&page=1&pageSize=20`,
        );
        const ids = [...first.items, ...body.items].map((item) => item.id);
        expect(new Set(ids).size).toBe(31);
        const times = [...first.items, ...body.items].map((item) => item.createdAt);
        expect(times).toEqual([...times].sort().reverse());
      });

      it('gives A an empty list and zero series for K2 of B (TCCN 3)', async () => {
        const body = await stats('staffA', `${RANGE}&customerId=${k2.id}`);

        expect(body).toMatchObject({ items: [], total: 0, page: 1, pageSize: 20 });
        expect(dayTuples(body)).toEqual([
          ['2026-12-09', 0, 0],
          ['2026-12-10', 0, 0],
        ]);
        const sheet = await exportFile('staffA', `${RANGE}&customerId=${k2.id}`);
        expect(sheet.rows).toEqual([]);
      });

      it('exports the 31 successful logins of K1 for A, newest first, the columns of the table (TCCN 6)', async () => {
        const query = `${RANGE}&customerId=${k1.id}&result=SUCCESS`;
        const sheet = await exportFile('staffA', query);
        const json = await stats('staffA', `${query}&pageSize=100`);

        expect(sheet.name).toBe('Đăng nhập');
        expect(sheet.headers).toEqual(HEADERS);
        expect(sheet.rows).toHaveLength(31);
        expect(sheet.rows).toEqual(json.items.map(fileRow));
        expect(new Set(column(sheet, 'Khách'))).toEqual(new Set(['Khách K1']));
        expect(new Set(column(sheet, 'Kết quả'))).toEqual(new Set(['Thành công']));
        expect(sheet.rows.at(-1)!.slice(0, 2)).toEqual([
          new Date('2026-12-09T23:30:00.000Z'),
          k1.code,
        ]);
        const text = JSON.stringify(sheet.rows);
        expect(text).not.toContain('ghost');
        expect(text).not.toContain(k2.code);
        for (let row = 2; row <= 3; row += 1) {
          expect(sheet.worksheet.getCell(row, 1).numFmt).toBe('dd/mm/yyyy hh:mm');
        }
      });

      it('never puts K2 or the ghost in the file of A, even with staffId of B (TCCN 6)', async () => {
        const sheet = await exportFile('staffA', `${RANGE}&staffId=${actors.staffB.id}`);

        expect(sheet.rows).toHaveLength(32);
        expect(new Set(column(sheet, 'Mã khách'))).toEqual(new Set([k1.code]));
      });
    });
  });

  describe('GET /stats/logins: the 00:00 VN boundary', () => {
    let k1: Customer;

    beforeAll(async () => {
      await prisma.loginEvent.deleteMany();
      k1 = await createCustomer(prisma, { ownerId: actors.staffA.id });
      await login({
        customerId: k1.id,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-09T16:59:59.999Z'),
      });
      await login({
        customerId: k1.id,
        result: 'FAILED',
        reason: 'LOCKED',
        createdAt: new Date('2026-12-09T17:00:00.000Z'),
      });
    });

    it('puts 16:59Z on 09/12 and 17:00Z on 10/12', async () => {
      expect(dayTuples(await stats('staffA', RANGE))).toEqual([
        ['2026-12-09', 1, 0],
        ['2026-12-10', 0, 1],
      ]);
      const only09 = await stats('staffA', 'from=2026-12-09&to=2026-12-09');
      expect(dayTuples(only09)).toEqual([['2026-12-09', 1, 0]]);
      expect(only09.items.map((item) => item.result)).toEqual(['SUCCESS']);
      const only10 = await stats('staffA', 'from=2026-12-10&to=2026-12-10&reason=LOCKED');
      expect(dayTuples(only10)).toEqual([['2026-12-10', 0, 1]]);
      expect(only10.items.map((item) => item.reason)).toEqual(['LOCKED']);
    });
  });

  describe('GET /customers/:id/logins, TCCN 4: the login history tab', () => {
    let k1: Customer;
    let deletedA: Customer;
    let failedLatest: LoginEvent;
    let failedEarlier: LoginEvent;
    const loginsUrl = (customer: Pick<Customer, 'id'> | string, query = '') =>
      `/api/admin/customers/${typeof customer === 'string' ? customer : customer.id}/logins${query}`;

    beforeAll(async () => {
      await prisma.loginEvent.deleteMany();
      const { staffA } = actors;
      k1 = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách K1 tab' });
      for (const day of [1, 2, 3]) {
        await login({
          customerId: k1.id,
          usernameAttempted: k1.username,
          result: 'SUCCESS',
          createdAt: new Date(Date.UTC(2026, 11, day, 3, 0, 0)),
        });
      }
      failedEarlier = await login({
        customerId: k1.id,
        usernameAttempted: k1.username,
        result: 'FAILED',
        reason: 'LOCKED',
        createdAt: new Date('2026-12-02T04:00:00.000Z'),
      });
      failedLatest = await login({
        customerId: k1.id,
        usernameAttempted: k1.username,
        result: 'FAILED',
        reason: 'DEVICE_LIMIT',
        createdAt: new Date('2026-12-04T04:00:00.000Z'),
      });
      // Không thuộc K1: khách khác của A, và lượt sai username trùng username của K1.
      const other = await createCustomer(prisma, { ownerId: staffA.id });
      await login({
        customerId: other.id,
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        createdAt: new Date('2026-12-05T04:00:00.000Z'),
      });
      await login({
        customerId: null,
        usernameAttempted: k1.username,
        result: 'FAILED',
        reason: 'INVALID_CREDENTIALS',
        createdAt: new Date('2026-12-06T04:00:00.000Z'),
      });
      deletedA = await createCustomer(prisma, {
        ownerId: staffA.id,
        deletedAt: new Date('2026-12-07T00:00:00.000Z'),
      });
      await login({
        customerId: deletedA.id,
        result: 'SUCCESS',
        createdAt: new Date('2026-12-06T04:00:00.000Z'),
      });
    });

    it('gives A the 2 failed logins of K1, newest first, as a page (TCCN 4)', async () => {
      const res = await actors
        .asStaff(actors.staffA)
        .get(loginsUrl(k1, '?result=FAILED&page=1'))
        .expect(200);
      const body = res.body as Paginated<LoginEventItem>;

      expect(body).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(Object.keys(body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
      expect(body.items.map((item) => [item.id, item.result, item.reason])).toEqual([
        [failedLatest.id.toString(), 'FAILED', 'DEVICE_LIMIT'],
        [failedEarlier.id.toString(), 'FAILED', 'LOCKED'],
      ]);
      expect(body.items[0]).toMatchObject({
        customerId: k1.id,
        customerCode: k1.code,
        customerName: 'Khách K1 tab',
        createdAt: '2026-12-04T04:00:00.000Z',
      });
    });

    it('lists the 5 logins of K1 only, for A and ADMIN alike', async () => {
      const a = await actors.asStaff(actors.staffA).get(loginsUrl(k1)).expect(200);
      const admin = await actors.asAdmin().get(loginsUrl(k1)).expect(200);

      expect(a.body).toEqual(admin.body);
      const body = a.body as Paginated<LoginEventItem>;
      expect(body.total).toBe(5);
      expect(body.items.every((item) => item.customerId === k1.id)).toBe(true);
      const success = await actors
        .asStaff(actors.staffA)
        .get(loginsUrl(k1, '?result=SUCCESS&pageSize=2&page=2'))
        .expect(200);
      expect(success.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
      expect((success.body as Paginated<LoginEventItem>).items).toHaveLength(1);
    });

    it('answers 404 to B like an id that does not exist, a deleted customer and a malformed id', async () => {
      const notFound = await actors
        .asStaff(actors.staffB)
        .get(loginsUrl('0f0e0000-0000-4000-8000-000000000000'))
        .expect(404);
      expect(notFound.body).toEqual(NOT_FOUND_BODY);
      const outOfScope = await actors.asStaff(actors.staffB).get(loginsUrl(k1)).expect(404);
      expect(outOfScope.body).toEqual(NOT_FOUND_BODY);
      for (const role of ['staffA', 'admin'] as const) {
        const deleted = await clientOf(role).get(loginsUrl(deletedA)).expect(404);
        expect(deleted.body).toEqual(NOT_FOUND_BODY);
      }
      const malformed = await actors.asAdmin().get(loginsUrl('abc')).expect(404);
      expect(malformed.body).toEqual(NOT_FOUND_BODY);
      const file = await asBuffer(actors.asStaff(actors.staffB).get(loginsUrl(k1, '?format=xlsx')));
      expect(file.status).toBe(404);
      expect(file.headers['content-disposition']).toBeUndefined();
      expect(jsonBody(file)).toEqual(NOT_FOUND_BODY);
    });

    it.each([
      ['result=ABC', '?result=ABC', 'result'],
      ['format=csv', '?format=csv', 'format'],
      ['pageSize=101', '?pageSize=101', 'pageSize'],
    ])('rejects %s with 400 VALIDATION_ERROR', async (_name, query, field) => {
      const res = await actors.asStaff(actors.staffA).get(loginsUrl(k1, query)).expect(400);
      expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
    });

    it('exports the failed logins of K1 as dang-nhap', async () => {
      const res = await asBuffer(
        actors.asStaff(actors.staffA).get(loginsUrl(k1, '?result=FAILED&format=xlsx')),
      );

      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toBe(`attachment; filename="${FILE_NAME}"`);
      const sheet = await readXlsx(res.body);
      expect(sheet.headers).toEqual(HEADERS);
      expect(column(sheet, 'Lý do')).toEqual([ERROR_MESSAGES.DEVICE_LIMIT, ERROR_MESSAGES.LOCKED]);
      expect(column(sheet, 'Khách')).toEqual(['Khách K1 tab', 'Khách K1 tab']);
    });
  });

  describe('GET /stats/logins?format=xlsx: more than 50.000 rows', () => {
    beforeAll(async () => {
      await prisma.loginEvent.deleteMany();
      const k = await createCustomer(prisma, { ownerId: actors.staffA.id });
      // 50.001 lượt thành công của một khách của A, từ 07:00 VN ngày 01/06/2026, mỗi lượt một giây.
      const inserted = await prisma.$executeRaw`
        INSERT INTO "LoginEvent" ("customerId", "usernameAttempted", "result", "createdAt")
        SELECT ${k.id}::uuid, ${k.username}, 'SUCCESS'::"LoginResult",
               ${new Date('2026-06-01T00:00:00.000Z')}::timestamptz + make_interval(secs => g)
        FROM generate_series(1, ${EXPORT_MAX_ROWS + 1}::int) AS g`;
      expect(inserted).toBe(EXPORT_MAX_ROWS + 1);
    });

    it('answers 413 EXPORT_TOO_LARGE in JSON, without a file, when 50.001 rows match', async () => {
      const query = 'from=2026-06-01&to=2026-06-30';
      expect((await stats('staffA', query)).total).toBe(EXPORT_MAX_ROWS + 1);

      const res = await asBuffer(actors.asStaff(actors.staffA).get(`${URL}?${query}&format=xlsx`));

      expect(res.status).toBe(413);
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(jsonBody(res)).toEqual({
        error: {
          code: 'EXPORT_TOO_LARGE',
          message: ERROR_MESSAGES.EXPORT_TOO_LARGE,
          details: { limit: EXPORT_MAX_ROWS },
        },
      });
    });
  });
});
