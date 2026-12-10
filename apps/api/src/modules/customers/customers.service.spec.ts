import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  type CustomerCreate,
  type CustomerListQuery,
  CustomerStatus,
  CustomerStatusFilter,
  ErrorCode,
  customerListQuerySchema,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import { customerStatusWhere } from './customer-status';
import { CustomersService, customerCode } from './customers.service';

/** 15/12/2026 12:00 giờ VN. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const WARN_DAYS = 2;
const DEFAULT_MAX_DEVICES = 3;
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const PLAN_ID = '9c4f0000-0000-4000-8000-000000000001';

const STAFF_A: AdminMe = {
  id: '6f1c0000-0000-4000-8000-00000000000a',
  username: 'a',
  fullName: 'Nhân viên A',
  role: 'STAFF',
  mustChangePassword: false,
};
const STAFF_B_ID = '6f1c0000-0000-4000-8000-00000000000b';
const ADMIN: AdminMe = {
  id: '6f1c0000-0000-4000-8000-0000000000ad',
  username: 'admin',
  fullName: 'Quản trị viên',
  role: 'ADMIN',
  mustChangePassword: false,
};

const CREATE: CustomerCreate = {
  fullName: 'Nguyễn Văn Khách',
  username: 'khach.mot',
  password: 'Mat-khau-bi-mat-1',
  phone: '0901 234 567',
  email: 'khach@example.com',
  note: 'Khách quen',
};

/** Một dòng như Prisma trả với select của danh sách (người tạo, phụ trách chỉ khi ADMIN chọn). */
function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CUSTOMER_ID,
    code: 'KH000001',
    username: 'khach.mot',
    fullName: 'Nguyễn Văn Khách',
    phone: '0901 234 567',
    email: 'khach@example.com',
    // 20/12/2026 23:59:59 giờ VN: còn 5 ngày.
    expiresAt: new Date('2026-12-20T16:59:59.000Z'),
    isTrial: false,
    locked: false,
    deletedAt: null,
    maxDevices: 2,
    lastLoginAt: new Date('2026-12-14T03:00:00.000Z'),
    createdAt: new Date('2026-12-01T03:00:00.000Z'),
    plan: { id: PLAN_ID, name: 'Gói 1 tháng' },
    _count: { devices: 1 },
    ...overrides,
  };
}

const PEOPLE = {
  createdBy: { id: ADMIN.id, fullName: ADMIN.fullName },
  owner: { id: STAFF_A.id, fullName: STAFF_A.fullName },
};

interface CreateArgs {
  data: Record<string, unknown>;
  select: Record<string, unknown>;
}

function setup({
  existing = null as unknown,
  rows = [] as unknown[],
  nextval = 1n,
  createError = null as unknown,
} = {}) {
  const tx = {
    $queryRaw: jest.fn(() => Promise.resolve([{ n: nextval }])),
    customer: {
      create: jest.fn((args: CreateArgs) => {
        if (createError) {
          return Promise.reject(createError);
        }
        const people = 'createdBy' in args.select ? PEOPLE : {};
        return Promise.resolve({
          ...customerRow({
            id: CUSTOMER_ID,
            code: args.data.code,
            username: args.data.username,
            fullName: args.data.fullName,
            phone: args.data.phone,
            email: args.data.email,
            maxDevices: args.data.maxDevices,
            expiresAt: null,
            lastLoginAt: null,
            plan: null,
            _count: { devices: 0 },
          }),
          note: args.data.note,
          currentPlanId: null,
          ...people,
        });
      }),
    },
  };
  let countCall = 0;
  const prisma = {
    customer: {
      findFirst: jest.fn(() => Promise.resolve(existing)),
      // Lần gọi thứ i trả 100 + i, để kiểm số nào vào ô nào.
      count: jest.fn(() => Promise.resolve(100 + countCall++)),
      findMany: jest.fn(() => Promise.resolve(rows)),
    },
    $transaction: jest.fn((arg: unknown) =>
      Array.isArray(arg) ? Promise.all(arg) : (arg as (client: typeof tx) => Promise<unknown>)(tx),
    ),
  };
  const audit = { log: jest.fn(() => Promise.resolve()) };
  const settings = {
    get: jest.fn(() =>
      Promise.resolve({
        ...SETTING_DEFAULTS.license,
        warnDays: WARN_DAYS,
        defaultMaxDevices: DEFAULT_MAX_DEVICES,
      }),
    ),
  };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const service = new CustomersService(
    prisma as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
    { now: () => NOW },
  );
  return { service, prisma, tx, audit, settings, scope };
}

function query(input: Record<string, unknown> = {}): CustomerListQuery {
  return customerListQuerySchema.parse(input);
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

type FindManyArgs = {
  where: unknown;
  select: Record<string, unknown>;
  orderBy: unknown;
  skip: number;
  take: number;
};

function findManyArgs(prisma: ReturnType<typeof setup>['prisma']): FindManyArgs {
  const calls = prisma.customer.findMany.mock.calls as unknown as [FindManyArgs][];
  return calls[0]![0];
}

function countWheres(prisma: ReturnType<typeof setup>['prisma']): unknown[] {
  const calls = prisma.customer.count.mock.calls as unknown as [{ where: unknown }][];
  return calls.map(([args]) => args.where);
}

describe('CustomersService.list', () => {
  it('scopes STAFF to their own customers and ignores the ownerId of the query', async () => {
    const { service, prisma } = setup();
    await service.list(query({ ownerId: STAFF_B_ID, q: 'KH000001' }), STAFF_A);

    const wheres = [findManyArgs(prisma).where, ...countWheres(prisma)];
    expect(wheres).toHaveLength(9);
    for (const where of wheres) {
      expect(where).toMatchObject({ AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] });
      expect(JSON.stringify(where)).not.toContain(STAFF_B_ID);
    }
  });

  it('filters ADMIN by ownerId inside extra, next to the scope', async () => {
    const { service, prisma } = setup();
    await service.list(query({ ownerId: STAFF_B_ID }), ADMIN);

    expect(findManyArgs(prisma).where).toEqual({
      AND: [{ deletedAt: null }, { AND: [{ ownerId: STAFF_B_ID }] }],
    });
  });

  it('gives STAFF rows without the createdBy and owner keys', async () => {
    const { service, prisma } = setup({ rows: [customerRow()] });
    const list = await service.list(query(), STAFF_A);

    const { select } = findManyArgs(prisma);
    expect(select).not.toHaveProperty('createdBy');
    expect(select).not.toHaveProperty('owner');
    expect(list.items[0]).not.toHaveProperty('createdBy');
    expect(list.items[0]).not.toHaveProperty('owner');
  });

  it('gives ADMIN full rows with status and daysLeft computed at clock.now() with warnDays', async () => {
    const { service, prisma } = setup({
      rows: [
        customerRow({ ...PEOPLE }),
        customerRow({
          ...PEOPLE,
          id: 'b',
          // 16/12 23:59:59 VN: còn 1 ngày, khách thử.
          expiresAt: new Date('2026-12-16T16:59:59.000Z'),
          isTrial: true,
          plan: null,
          lastLoginAt: null,
        }),
        customerRow({ ...PEOPLE, id: 'c', expiresAt: null, plan: null }),
      ],
    });
    const list = await service.list(query(), ADMIN);

    const { select } = findManyArgs(prisma);
    expect(select).toMatchObject({
      createdBy: { select: { id: true, fullName: true } },
      owner: { select: { id: true, fullName: true } },
      _count: { select: { devices: { where: { revokedAt: null } } } },
    });
    expect(list.items[0]).toStrictEqual({
      id: CUSTOMER_ID,
      code: 'KH000001',
      username: 'khach.mot',
      fullName: 'Nguyễn Văn Khách',
      phone: '0901 234 567',
      email: 'khach@example.com',
      plan: { id: PLAN_ID, name: 'Gói 1 tháng' },
      expiresAt: '2026-12-20T16:59:59.000Z',
      daysLeft: 5,
      status: CustomerStatus.ACTIVE,
      isTrial: false,
      maxDevices: 2,
      activeDevices: 1,
      lastLoginAt: '2026-12-14T03:00:00.000Z',
      createdAt: '2026-12-01T03:00:00.000Z',
      createdBy: PEOPLE.createdBy,
      owner: PEOPLE.owner,
    });
    expect(list.items.slice(1).map((item) => [item.status, item.daysLeft, item.plan])).toEqual([
      [CustomerStatus.EXPIRING_SOON, 1, null],
      [CustomerStatus.PENDING_PAYMENT, null, null],
    ]);
  });

  it('counts every quick filter within the scope only, ignoring the other filters', async () => {
    const { service, prisma, scope } = setup();
    const list = await service.list(
      query({ q: 'x', status: 'EXPIRED', planId: PLAN_ID, expiresFrom: '2026-12-01' }),
      STAFF_A,
    );

    // count #0 là total của trang, #1 là Tất cả, rồi lần lượt từng bộ lọc trạng thái.
    expect(list.total).toBe(100);
    expect(list.counts).toEqual({
      ALL: 101,
      ACTIVE: 102,
      TRIAL: 103,
      EXPIRING_SOON: 104,
      EXPIRED: 105,
      PENDING_PAYMENT: 106,
      LOCKED: 107,
    });
    expect(countWheres(prisma).slice(1)).toEqual([
      scope.customerWhere(STAFF_A),
      ...Object.values(CustomerStatusFilter).map((filter) =>
        scope.customerWhere(STAFF_A, customerStatusWhere(filter, NOW, WARN_DAYS)),
      ),
    ]);
  });

  it('builds search, status, plan and VN expiry range filters', async () => {
    const { service, prisma } = setup();
    await service.list(
      query({
        q: ' Khach ',
        status: 'EXPIRING_SOON',
        planId: PLAN_ID.toUpperCase(),
        expiresFrom: '2026-12-01',
        expiresTo: '2026-12-31',
      }),
      ADMIN,
    );

    const contains = { contains: 'Khach', mode: 'insensitive' };
    expect(findManyArgs(prisma).where).toEqual({
      AND: [
        { deletedAt: null },
        {
          AND: [
            {
              OR: [
                { code: contains },
                { fullName: contains },
                { username: contains },
                { phone: contains },
              ],
            },
            customerStatusWhere(CustomerStatusFilter.EXPIRING_SOON, NOW, WARN_DAYS),
            { currentPlanId: PLAN_ID },
            {
              expiresAt: {
                gte: new Date('2026-11-30T17:00:00.000Z'),
                lt: new Date('2026-12-31T17:00:00.000Z'),
              },
            },
          ],
        },
      ],
    });
  });

  it('escapes LIKE wildcards so the search matches them literally', async () => {
    const { service, prisma } = setup();
    await service.list(query({ q: '50%_a\\b' }), ADMIN);

    expect(JSON.stringify(findManyArgs(prisma).where)).toContain(
      JSON.stringify({ contains: '50\\%\\_a\\\\b', mode: 'insensitive' }),
    );
  });

  it.each([
    ['createdAt:desc', [{ createdAt: 'desc' }, { id: 'desc' }]],
    ['code:asc', [{ code: 'asc' }, { id: 'asc' }]],
    ['fullName:desc', [{ fullName: 'desc' }, { id: 'desc' }]],
    ['expiresAt:asc', [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }]],
    ['lastLoginAt:desc', [{ lastLoginAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]],
  ])('sorts by %s with nulls last and the id as tie-breaker', async (sort, expected) => {
    const { service, prisma } = setup();
    await service.list(query({ sort }), ADMIN);
    expect(findManyArgs(prisma).orderBy).toEqual(expected);
  });

  it('pages with skip and take and echoes page and pageSize', async () => {
    const { service, prisma } = setup();
    const list = await service.list(query({ page: '3', pageSize: '10' }), ADMIN);
    expect(findManyArgs(prisma)).toMatchObject({ skip: 20, take: 10 });
    expect(list).toMatchObject({ page: 3, pageSize: 10, items: [] });
  });
});

describe('customerCode', () => {
  it('pads to six digits and never cuts longer numbers', () => {
    expect(customerCode(1n)).toBe('KH000001');
    expect(customerCode(999_999n)).toBe('KH999999');
    expect(customerCode(1_234_567n)).toBe('KH1234567');
  });
});

describe('CustomersService.create', () => {
  it('answers USERNAME_TAKEN without taking a code or writing when a live customer has the username', async () => {
    const { service, prisma, tx, audit } = setup({ existing: { id: CUSTOMER_ID } });
    const err = await errorOf(service.create(CREATE, STAFF_A));

    expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
    expect(err.getStatus()).toBe(409);
    expect(prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { username: 'khach.mot', deletedAt: null },
      select: { id: true },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique violation (P2002) to USERNAME_TAKEN', async () => {
    const { service } = setup({ createError: { code: 'P2002' } });
    const err = await errorOf(service.create(CREATE, STAFF_A));
    expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
  });

  it('rethrows other errors', async () => {
    const boom = new Error('boom');
    const { service } = setup({ createError: boom });
    await expect(service.create(CREATE, STAFF_A)).rejects.toBe(boom);
  });

  it.each([
    [1n, 'KH000001'],
    [1_234_567n, 'KH1234567'],
  ])('takes the code from customer_code_seq (%s → %s)', async (nextval, code) => {
    const { service, tx } = setup({ nextval });
    const item = await service.create(CREATE, STAFF_A);

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray];
    expect(strings.join('?')).toBe("SELECT nextval('customer_code_seq') AS n");
    expect(item.code).toBe(code);
  });

  it('creates a pending customer owned by the caller with an Argon2id hash and the default device count', async () => {
    const { service, tx } = setup();
    const item = await service.create(CREATE, STAFF_A);

    const { data, select } = (tx.customer.create.mock.calls[0] as unknown as [CreateArgs])[0];
    expect(data).toEqual({
      code: 'KH000001',
      username: 'khach.mot',
      passwordHash: expect.stringMatching(/^\$argon2id\$/) as string,
      fullName: CREATE.fullName,
      phone: CREATE.phone,
      email: CREATE.email,
      note: CREATE.note,
      maxDevices: DEFAULT_MAX_DEVICES,
      createdById: STAFF_A.id,
      ownerId: STAFF_A.id,
    });
    expect(select).not.toHaveProperty('createdBy');
    expect(item).toMatchObject({
      code: 'KH000001',
      status: CustomerStatus.PENDING_PAYMENT,
      expiresAt: null,
      daysLeft: null,
      maxDevices: DEFAULT_MAX_DEVICES,
    });
    expect(item).not.toHaveProperty('createdBy');
    expect(item).not.toHaveProperty('owner');
  });

  it('keeps the device count sent and gives ADMIN the creator and owner', async () => {
    const { service, tx } = setup();
    const item = await service.create({ ...CREATE, maxDevices: 5 }, ADMIN);

    const { data } = (tx.customer.create.mock.calls[0] as unknown as [CreateArgs])[0];
    expect(data).toMatchObject({ maxDevices: 5, createdById: ADMIN.id, ownerId: ADMIN.id });
    expect(item).toMatchObject({ maxDevices: 5, createdBy: PEOPLE.createdBy, owner: PEOPLE.owner });
  });

  it('audits CUSTOMER_CREATE in the transaction without the password or its hash', async () => {
    const { service, tx, audit } = setup();
    await service.create(CREATE, STAFF_A);

    expect(audit.log).toHaveBeenCalledTimes(1);
    const [entry, db] = audit.log.mock.calls[0] as unknown as [Record<string, unknown>, unknown];
    expect(db).toBe(tx);
    expect(entry).toMatchObject({
      action: AuditAction.CUSTOMER_CREATE,
      entityType: AuditEntityType.CUSTOMER,
      entityId: CUSTOMER_ID,
      customerId: CUSTOMER_ID,
      after: {
        code: 'KH000001',
        username: 'khach.mot',
        expiresAt: null,
        isTrial: false,
        currentPlanId: null,
        createdById: STAFF_A.id,
        ownerId: STAFF_A.id,
      },
    });
    const after = entry.after as Record<string, unknown>;
    expect(after).not.toHaveProperty('password');
    expect(after).not.toHaveProperty('passwordHash');
    const json = JSON.stringify(entry);
    expect(json).not.toContain(CREATE.password);
    expect(json).not.toContain('$argon2');
  });
});
