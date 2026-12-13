import {
  CustomerStatus,
  ErrorCode,
  type ExpiringQuery,
  type ExpiryCalendarQuery,
  EXPIRY_RANGES,
  expiringQuerySchema,
} from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { customerStatusWhere } from '../customers/customer-status';
import type { SettingsService } from '../settings/settings.service';
import {
  type ExpiryCalendarRawRow,
  ExpiryService,
  expiringOrderBy,
  expiringWhere,
} from './expiry.service';

/*
 * Lịch hết hạn (Story 6.4). Chạy cả với `TZ=UTC` (`pnpm test`) và `TZ=Asia/Ho_Chi_Minh`
 * (`test:vn-tz`): mốc ngày VN không phụ thuộc múi giờ của máy.
 */

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
/** 10:00 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-10T03:00:00.000Z');
const WARN_DAYS = 2;
const RES = { fake: 'response' } as unknown as Response;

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

const PEOPLE = {
  createdBy: { id: ADMIN.id, fullName: 'Quản trị viên' },
  owner: { id: STAFF_A.id, fullName: 'Nhân viên A' },
};

/** Một dòng như `CUSTOMER_ROW_SELECT` trả về. Mặc định hết hạn 23:59:59 VN ngày 11/12 (còn 1 ngày). */
function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    code: 'KH000001',
    username: 'khach.mot',
    fullName: 'Nguyễn Văn Khách',
    phone: null,
    email: null,
    expiresAt: new Date('2026-12-11T16:59:59.000Z'),
    isTrial: false,
    locked: false,
    deletedAt: null,
    maxDevices: 1,
    lastLoginAt: null,
    createdAt: new Date('2026-12-01T03:00:00.000Z'),
    plan: { id: 'p1', name: 'Gói 1 tháng' },
    _count: { devices: 0 },
    ...overrides,
  };
}

function expiringQuery(input: Record<string, unknown>): ExpiringQuery {
  return expiringQuerySchema.parse(input);
}

function calendarQuery(overrides: Partial<ExpiryCalendarQuery> = {}): ExpiryCalendarQuery {
  return { month: '2026-12', ...overrides };
}

interface SetupOptions {
  rows?: ReturnType<typeof customerRow>[];
  total?: number;
  raw?: ExpiryCalendarRawRow[];
}

function setup({ rows = [], total = rows.length, raw = [] }: SetupOptions = {}) {
  const prisma = {
    customer: {
      count: jest.fn(() => Promise.resolve(total)),
      findMany: jest.fn((): Promise<unknown[]> => Promise.resolve(rows)),
    },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    $queryRaw: jest.fn((): Promise<ExpiryCalendarRawRow[]> => Promise.resolve(raw)),
  };
  const settings = { get: jest.fn(() => Promise.resolve({ warnDays: WARN_DAYS })) };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const exported = exportStub();
  const service = new ExpiryService(
    prisma as unknown as PrismaService,
    scope,
    settings as unknown as SettingsService,
    exported.exports,
    { now: () => NOW },
  );
  /** Tham số của lần gọi `$queryRaw` thứ `n` (tagged template: phần chữ, rồi các giá trị). */
  const sqlCall = (n = 0) => {
    const [strings, ...values] = prisma.$queryRaw.mock.calls[n] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const [gte, lt, ownerId, ownerId2] = values;
    return { sql: strings.join('?'), values, gte, lt, ownerId, ownerId2 };
  };
  /** Tham số của các lần `customer.findMany`, theo thứ tự. */
  const findManyArgs = () =>
    (prisma.customer.findMany.mock.calls as unknown as [Record<string, unknown>][]).map(
      ([args]) => args,
    );
  return { service, prisma, scope, exported, settings, sqlCall, findManyArgs };
}

describe('expiringWhere', () => {
  it('keeps the unlocked customers expiring today, in 7 or in 30 days, up to 00:00 VN', () => {
    // 00:00 VN của ngày 11/12, 18/12 và 10/01/2027 = 17:00Z hôm trước.
    expect(expiringWhere('today', NOW, WARN_DAYS)).toEqual({
      locked: false,
      expiresAt: { gt: NOW, lt: new Date('2026-12-10T17:00:00.000Z') },
    });
    expect(expiringWhere('7d', NOW, WARN_DAYS)).toEqual({
      locked: false,
      expiresAt: { gt: NOW, lt: new Date('2026-12-17T17:00:00.000Z') },
    });
    expect(expiringWhere('30d', NOW, WARN_DAYS)).toEqual({
      locked: false,
      expiresAt: { gt: NOW, lt: new Date('2027-01-09T17:00:00.000Z') },
    });
  });

  it('uses the very conditions of the Sắp hết hạn and Hết hạn filters for warn and expired', () => {
    expect(expiringWhere('warn', NOW, WARN_DAYS)).toEqual(
      customerStatusWhere('EXPIRING_SOON', NOW, WARN_DAYS),
    );
    expect(expiringWhere('warn', NOW, WARN_DAYS)).toEqual({
      locked: false,
      expiresAt: { gt: NOW, lt: new Date('2026-12-12T17:00:00.000Z') },
    });
    expect(expiringWhere('warn', NOW, 5)).toEqual(customerStatusWhere('EXPIRING_SOON', NOW, 5));
    expect(expiringWhere('expired', NOW, WARN_DAYS)).toEqual(
      customerStatusWhere('EXPIRED', NOW, WARN_DAYS),
    );
    expect(expiringWhere('expired', NOW, WARN_DAYS)).toEqual({
      locked: false,
      expiresAt: { lte: NOW },
    });
  });

  it('follows the VN day around midnight VN, whatever the server time zone', () => {
    // 23:59:59 VN ngày 09/12: "hôm nay" kết thúc 00:00 VN ngày 10/12.
    const lateNight = new Date('2026-12-09T16:59:59.000Z');
    expect(expiringWhere('today', lateNight, WARN_DAYS)).toMatchObject({
      expiresAt: { lt: new Date('2026-12-09T17:00:00.000Z') },
    });
    // 00:00 VN ngày 10/12: "hôm nay" là 10/12.
    const midnight = new Date('2026-12-09T17:00:00.000Z');
    expect(expiringWhere('today', midnight, WARN_DAYS)).toMatchObject({
      expiresAt: { gt: midnight, lt: new Date('2026-12-10T17:00:00.000Z') },
    });
  });
});

describe('expiringOrderBy', () => {
  it('puts the nearest expiry first, the latest one first for expired, then the code', () => {
    for (const range of ['today', 'warn', '7d', '30d'] as const) {
      expect(expiringOrderBy(range)).toEqual([{ expiresAt: 'asc' }, { code: 'asc' }]);
    }
    expect(expiringOrderBy('expired')).toEqual([{ expiresAt: 'desc' }, { code: 'asc' }]);
  });
});

describe('ExpiryService.expiring', () => {
  it('scopes STAFF to their own live customers of the range and ignores staffId', async () => {
    const { service, prisma, scope, findManyArgs } = setup();
    await service.expiring(expiringQuery({ range: 'warn', staffId: STAFF_B }), STAFF_A);

    const expected = scope.customerWhere(STAFF_A, {
      AND: [{ ownerId: STAFF_A.id }, expiringWhere('warn', NOW, WARN_DAYS)],
    });
    expect(findManyArgs()[0]!.where).toEqual(expected);
    expect(prisma.customer.count).toHaveBeenCalledWith({ where: expected });
    expect(JSON.stringify(findManyArgs()[0])).not.toContain(STAFF_B);
    expect((expected.AND as unknown[])[0]).toEqual({ deletedAt: null, ownerId: STAFF_A.id });
  });

  it('lets ADMIN see every live customer, or the customers of staffId', async () => {
    const { service, scope, findManyArgs } = setup();
    await service.expiring(expiringQuery({ range: '7d' }), ADMIN);
    await service.expiring(expiringQuery({ range: '7d', staffId: STAFF_B }), ADMIN);

    expect(findManyArgs()[0]!.where).toEqual(
      scope.customerWhere(ADMIN, { AND: [{}, expiringWhere('7d', NOW, WARN_DAYS)] }),
    );
    expect(findManyArgs()[1]!.where).toEqual(
      scope.customerWhere(ADMIN, {
        AND: [{ ownerId: STAFF_B }, expiringWhere('7d', NOW, WARN_DAYS)],
      }),
    );
    expect((findManyArgs()[0]!.where as { AND: unknown[] }).AND[0]).toEqual({ deletedAt: null });
  });

  it('reads one page in the order of the tab, with the total, in one transaction', async () => {
    const { service, prisma, findManyArgs } = setup({ rows: [customerRow()], total: 41 });
    const list = await service.expiring(
      expiringQuery({ range: 'expired', page: '3', pageSize: '20' }),
      STAFF_A,
    );

    expect(findManyArgs()[0]).toMatchObject({
      orderBy: [{ expiresAt: 'desc' }, { code: 'asc' }],
      skip: 40,
      take: 20,
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(list).toMatchObject({ total: 41, page: 3, pageSize: 20 });
    expect(list.items).toHaveLength(1);
  });

  it('gives STAFF list rows without createdBy and owner, computed at clock.now() with warnDays', async () => {
    const { service, settings, findManyArgs } = setup({
      rows: [customerRow({ isTrial: true })],
    });
    const list = await service.expiring(expiringQuery({ range: 'warn' }), STAFF_A);

    expect(settings.get).toHaveBeenCalledWith('license');
    expect(findManyArgs()[0]!.select).not.toHaveProperty('owner');
    expect(findManyArgs()[0]!.select).not.toHaveProperty('createdBy');
    expect(list.items).toStrictEqual([
      {
        id: 'c1',
        code: 'KH000001',
        username: 'khach.mot',
        fullName: 'Nguyễn Văn Khách',
        phone: null,
        email: null,
        plan: { id: 'p1', name: 'Gói 1 tháng' },
        expiresAt: '2026-12-11T16:59:59.000Z',
        daysLeft: 1,
        status: CustomerStatus.EXPIRING_SOON,
        isTrial: true,
        maxDevices: 1,
        activeDevices: 0,
        lastLoginAt: null,
        createdAt: '2026-12-01T03:00:00.000Z',
      },
    ]);
  });

  it('gives ADMIN rows with createdBy and owner', async () => {
    const { service, findManyArgs } = setup({ rows: [customerRow({ ...PEOPLE })] });
    const list = await service.expiring(expiringQuery({ range: 'today' }), ADMIN);

    expect(findManyArgs()[0]!.select).toMatchObject({
      createdBy: { select: { id: true, fullName: true } },
      owner: { select: { id: true, fullName: true } },
    });
    expect(list.items[0]).toMatchObject(PEOPLE);
  });
});

describe('ExpiryService.calendar', () => {
  it('counts the month in VN days: [00:00 VN of day 1, 00:00 VN of day 1 of the next month)', async () => {
    const { service, sqlCall } = setup();
    await service.calendar(calendarQuery(), ADMIN);
    await service.calendar(calendarQuery({ month: '2027-01' }), ADMIN);
    await service.calendar(calendarQuery({ month: '2026-02' }), ADMIN);

    expect(sqlCall(0)).toMatchObject({
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2026-12-31T17:00:00.000Z'),
    });
    expect(sqlCall(1)).toMatchObject({
      gte: new Date('2026-12-31T17:00:00.000Z'),
      lt: new Date('2027-01-31T17:00:00.000Z'),
    });
    expect(sqlCall(2)).toMatchObject({
      gte: new Date('2026-01-31T17:00:00.000Z'),
      lt: new Date('2026-02-28T17:00:00.000Z'),
    });
  });

  it('groups live customers by their VN expiry day, with parameters only', async () => {
    const { service, sqlCall } = setup();
    await service.calendar(calendarQuery(), STAFF_A);

    const { sql, values } = sqlCall();
    expect(sql).toContain(`(c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`);
    expect(sql).toContain('c."deletedAt" IS NULL');
    expect(sql).toContain('GROUP BY 1');
    expect(sql).toContain('ORDER BY 1');
    expect(sql).not.toContain('locked');
    expect(sql).not.toContain('2026');
    expect(values).toHaveLength(4);
  });

  it('limits STAFF to their own customers, ignoring staffId', async () => {
    const { service, sqlCall } = setup();
    await service.calendar(calendarQuery({ staffId: STAFF_B }), STAFF_A);

    expect(sqlCall()).toMatchObject({ ownerId: STAFF_A.id, ownerId2: STAFF_A.id });
    expect(sqlCall().values).not.toContain(STAFF_B);
  });

  it('gives ADMIN every customer, or the customers of staffId', async () => {
    const { service, sqlCall } = setup();
    await service.calendar(calendarQuery(), ADMIN);
    await service.calendar(calendarQuery({ staffId: STAFF_B }), ADMIN);

    expect(sqlCall(0)).toMatchObject({ ownerId: null, ownerId2: null });
    expect(sqlCall(1)).toMatchObject({ ownerId: STAFF_B, ownerId2: STAFF_B });
  });

  it('turns the bigint counts into numbers, keeping the days of the SQL', async () => {
    const { service } = setup({
      raw: [
        { day: '2026-12-05', count: 1n },
        { day: '2026-12-15', count: 3n },
        { day: '2026-12-31', count: 1 },
      ],
    });

    expect(await service.calendar(calendarQuery(), ADMIN)).toEqual({
      month: '2026-12',
      days: [
        { date: '2026-12-05', count: 1 },
        { date: '2026-12-15', count: 3 },
        { date: '2026-12-31', count: 1 },
      ],
    });
  });

  it('answers an empty month with no day', async () => {
    const { service } = setup();
    expect(await service.calendar(calendarQuery({ month: '2026-02' }), STAFF_A)).toEqual({
      month: '2026-02',
      days: [],
    });
  });
});

describe('ExpiryService.exportExpiring', () => {
  it('snapshots the ids of the tab in its order for STAFF, ignoring staffId and paging', async () => {
    const { service, scope, exported, findManyArgs } = setup({ rows: [customerRow()] });
    await service.exportExpiring(
      expiringQuery({ range: '30d', staffId: STAFF_B, page: '3', pageSize: '500', format: 'xlsx' }),
      STAFF_A,
      RES,
    );

    const [snapshot, chunk] = findManyArgs();
    expect(snapshot).toEqual({
      where: scope.customerWhere(STAFF_A, {
        AND: [{ ownerId: STAFF_A.id }, expiringWhere('30d', NOW, WARN_DAYS)],
      }),
      orderBy: [{ expiresAt: 'asc' }, { code: 'asc' }],
      select: { id: true },
      take: 50_001,
    });
    expect(JSON.stringify(snapshot)).not.toContain(STAFF_B);
    // Đọc chi tiết theo lô, vẫn trong phạm vi, không có người tạo / người phụ trách.
    expect(chunk!.where).toEqual(scope.customerWhere(STAFF_A, { id: { in: ['c1'] } }));
    expect(chunk!.select).not.toHaveProperty('owner');
    expect(chunk).not.toHaveProperty('skip');
    expect(exported.stub.assertWithinLimit).toHaveBeenCalledWith(1);
  });

  it('writes the lich-het-han file of STAFF with the list columns, without creator and owner', async () => {
    const { service, exported } = setup({ rows: [customerRow()] });
    await service.exportExpiring(expiringQuery({ range: 'warn', format: 'xlsx' }), STAFF_A, RES);

    expect(exported.captured).toEqual([
      {
        res: RES,
        fileName: 'lich-het-han',
        sheetName: 'Lịch hết hạn',
        headers: STAFF_HEADERS,
        rows: [
          [
            'KH000001',
            'Nguyễn Văn Khách',
            'khach.mot',
            'Gói 1 tháng',
            new Date('2026-12-11T16:59:59.000Z'),
            1,
            'Sắp hết hạn',
            0,
            1,
            null,
          ],
        ],
      },
    ]);
  });

  it('adds the creator and owner columns for ADMIN and keeps the order of the snapshot', async () => {
    const rows = ['a', 'b', 'c'].map((id) => customerRow({ id, code: `KH-${id}`, ...PEOPLE }));
    const { service, prisma, exported, findManyArgs } = setup();
    prisma.customer.findMany
      .mockResolvedValueOnce(rows.map((row) => ({ id: row.id })))
      .mockResolvedValueOnce([rows[2], rows[0]]);
    await service.exportExpiring(
      expiringQuery({ range: 'expired', staffId: STAFF_B, format: 'xlsx' }),
      ADMIN,
      RES,
    );

    const [file] = exported.captured;
    expect(file!.headers).toEqual([...STAFF_HEADERS, 'Người tạo', 'Người phụ trách']);
    // `b` biến mất trong lúc xuất: bỏ qua, các dòng còn lại giữ thứ tự của snapshot.
    expect(file!.rows.map((row) => [row[0], row[10], row[11]])).toEqual([
      ['KH-a', 'Quản trị viên', 'Nhân viên A'],
      ['KH-c', 'Quản trị viên', 'Nhân viên A'],
    ]);
    expect(findManyArgs()[0]).toMatchObject({
      where: { AND: [{ deletedAt: null }, { AND: [{ ownerId: STAFF_B }, expect.anything()] }] },
      orderBy: [{ expiresAt: 'desc' }, { code: 'asc' }],
    });
    expect(findManyArgs()[1]!.select).toHaveProperty('owner');
  });

  it('answers 413 EXPORT_TOO_LARGE before streaming when the tab has over 50.000 rows', async () => {
    const { service, prisma, exported } = setup();
    prisma.customer.findMany.mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: String(i) })),
    );
    const err = await service
      .exportExpiring(expiringQuery({ range: 'expired', format: 'xlsx' }), ADMIN, RES)
      .then(
        () => null,
        (e: unknown) => e,
      );

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(413);
    expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.stream).not.toHaveBeenCalled();
    expect(prisma.customer.findMany).toHaveBeenCalledTimes(1);
  });

  it('exports every range', async () => {
    for (const range of EXPIRY_RANGES) {
      const { service, findManyArgs } = setup();
      await service.exportExpiring(expiringQuery({ range, format: 'xlsx' }), ADMIN, RES);
      expect(findManyArgs()[0]!.orderBy).toEqual(expiringOrderBy(range));
    }
  });
});
