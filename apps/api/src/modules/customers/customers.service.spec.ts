import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  type CustomerCreate,
  type CustomerListQuery,
  CustomerStatus,
  CustomerStatusFilter,
  ErrorCode,
  type OrderItem,
  customerListQuerySchema,
} from '@license-system/shared';
import { exportStub } from '../../../test/support/export-stub';
import type { AuditService } from '../../common/audit/audit.service';
import { TEMP_PASSWORD_ALPHABET, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { FileStorage } from '../files/file-storage';
import type {
  CreatedNotification,
  NotificationsService,
} from '../notifications/notifications.service';
import type { OrdersService } from '../orders/orders.service';
import { ReceiptImageService } from '../orders/receipt-image.service';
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

/** Đơn chờ mà `OrdersService.createForCustomer` (giả) trả về. */
const ORDER_ITEM: OrderItem = {
  id: '8b3e0000-0000-4000-8000-000000000001',
  customerId: CUSTOMER_ID,
  transferCode: 'LIC7K2Q9M',
  type: 'NEW',
  status: 'PENDING',
  planId: PLAN_ID,
  durationValue: 1,
  durationUnit: 'MONTH',
  listPrice: 500_000,
  discountCodeId: null,
  discountAmount: 0,
  amountDue: 500_000,
  note: null,
  createdById: '6f1c0000-0000-4000-8000-00000000000a',
  createdAt: '2026-12-15T05:00:00.000Z',
  cancelledById: null,
  cancelledAt: null,
  amountReceived: null,
  paymentMethod: null,
  paidAt: null,
  receiptNo: null,
  prevExpiresAt: null,
  newExpiresAt: null,
  confirmedById: null,
  creditedToId: null,
  commissionRate: null,
  voidedById: null,
  voidedAt: null,
  voidReason: null,
};

/** Đơn đã hoàn tất mà `OrdersService.confirmInTx` (giả) trả về. */
const COMPLETED_ITEM: OrderItem = {
  ...ORDER_ITEM,
  status: 'COMPLETED',
  amountReceived: 500_000,
  paymentMethod: 'BANK_TRANSFER',
  paidAt: '2026-12-15T05:00:00.000Z',
  receiptNo: 'PT-202612-0001',
  newExpiresAt: '2027-01-15T16:59:59.000Z',
  confirmedById: '6f1c0000-0000-4000-8000-00000000000a',
  creditedToId: '6f1c0000-0000-4000-8000-00000000000a',
  commissionRate: 10,
};
const PAYMENT = { amountReceived: 500_000, paymentMethod: 'BANK_TRANSFER' } as const;
/** Thông báo `ORDER_COMPLETED_BY_STAFF` mà `confirmInTx` (giả) vừa chèn. */
const CREATED_NOTIFICATIONS: CreatedNotification[] = [
  { id: 'notification-1', recipientId: '6f1c0000-0000-4000-8000-0000000000ad' },
];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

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
const PEOPLE_SELECT = { select: { id: true, fullName: true } };

interface CreateArgs {
  data: Record<string, unknown>;
  select: Record<string, unknown>;
}

/** Một dòng như Prisma trả với select của chi tiết (thêm ghi chú, khóa, buộc đổi mật khẩu). */
function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    ...customerRow(),
    note: 'Khách quen',
    firstActivatedAt: new Date('2026-12-02T03:00:00.000Z'),
    lockedReason: null,
    lockedAt: null,
    mustChangePassword: false,
    ...overrides,
  };
}

interface UpdateArgs {
  where: { id: string };
  data: Record<string, unknown>;
  select: Record<string, unknown>;
}

interface FindFirstArgs {
  where: Record<string, unknown>;
  select: Record<string, unknown>;
}

function setup({
  existing = null as unknown,
  rows = [] as unknown[],
  nextval = 1n,
  createError = null as unknown,
  current = detailRow() as Record<string, unknown> | null,
  taken = null as unknown,
  updateError = null as unknown,
  endedSessions = 2,
  orderError = null as unknown,
  confirmError = null as unknown,
  now = NOW,
  license = {} as Partial<typeof SETTING_DEFAULTS.license>,
  target = { id: STAFF_B_ID } as { id: string } | null,
  transferRows = [] as { id: string; ownerId: string }[],
} = {}) {
  const tx = {
    $queryRaw: jest.fn(() => Promise.resolve([{ n: nextval }])),
    clientSession: {
      updateMany: jest.fn(() => Promise.resolve({ count: endedSessions })),
    },
    // Nhân viên nhận khi chuyển người phụ trách (Story 2.11).
    adminUser: { findFirst: jest.fn(() => Promise.resolve(target)) },
    customer: {
      findMany: jest.fn(() => Promise.resolve(transferRows)),
      updateMany: jest.fn((args: { where: { id: { in: string[] } } }) =>
        Promise.resolve({ count: args.where.id.in.length }),
      ),
      // Lần đọc trong phạm vi (sau khi khóa dòng) trả `current`; lần kiểm tra username trả `taken`.
      findFirst: jest.fn((args: FindFirstArgs) => {
        if ('username' in args.where) {
          return Promise.resolve(taken);
        }
        if (!current) {
          return Promise.resolve(null);
        }
        return Promise.resolve({ ...current, ...('createdBy' in args.select ? PEOPLE : {}) });
      }),
      update: jest.fn((args: UpdateArgs) => {
        if (updateError) {
          return Promise.reject(updateError);
        }
        const people = 'createdBy' in args.select ? PEOPLE : {};
        return Promise.resolve({ ...current, ...args.data, ...people });
      }),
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
            // Khách thử (Story 2.10) có hạn và cờ thử ngay khi tạo; còn lại chưa kích hoạt.
            expiresAt: args.data.expiresAt ?? null,
            isTrial: args.data.isTrial ?? false,
            lastLoginAt: null,
            plan: null,
            _count: { devices: 0 },
          }),
          note: args.data.note,
          currentPlanId: null,
          ...people,
        });
      }),
      // Đọc lại khách sau khi xác nhận ("Kích hoạt ngay"): đã kích hoạt tới 15/01/2027.
      findFirstOrThrow: jest.fn((args: FindFirstArgs) =>
        Promise.resolve({
          ...customerRow({
            expiresAt: new Date('2027-01-15T16:59:59.000Z'),
            plan: { id: PLAN_ID, name: 'Gói 1 tháng' },
            _count: { devices: 0 },
            lastLoginAt: null,
          }),
          note: CREATE.note,
          currentPlanId: PLAN_ID,
          ...('createdBy' in args.select ? PEOPLE : {}),
        }),
      ),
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
        ...license,
      }),
    ),
  };
  const auditPage = { items: [], total: 0, page: 1, pageSize: 20 };
  const auditLogs = {
    list: jest.fn(() => Promise.resolve(auditPage)),
    export: jest.fn((): Promise<void> => Promise.resolve()),
  };
  const orders = {
    createForCustomer: jest.fn(() =>
      orderError ? Promise.reject(orderError) : Promise.resolve(ORDER_ITEM),
    ),
    confirmInTx: jest.fn(() =>
      confirmError
        ? Promise.reject(confirmError)
        : Promise.resolve({ order: COMPLETED_ITEM, notifications: CREATED_NOTIFICATIONS }),
    ),
  };
  const notifications = {
    publish: jest.fn<Promise<void>, [readonly CreatedNotification[]]>(() => Promise.resolve()),
  };
  const storage = {
    put: jest.fn((): Promise<void> => Promise.resolve()),
    get: jest.fn(),
    delete: jest.fn((): Promise<void> => Promise.resolve()),
  };
  const receipts = new ReceiptImageService(storage as unknown as FileStorage);
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const exported = exportStub();
  const service = new CustomersService(
    prisma as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
    auditLogs as unknown as AuditLogsService,
    orders as unknown as OrdersService,
    receipts,
    notifications as unknown as NotificationsService,
    { now: () => now },
    exported.exports,
  );
  return {
    service,
    exported,
    prisma,
    tx,
    audit,
    settings,
    scope,
    auditLogs,
    auditPage,
    orders,
    storage,
    notifications,
  };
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

  it.each([
    ['without activation', {}, null],
    ['with PENDING', { activation: 'PENDING' as const, order: { planId: PLAN_ID } }, 'PENDING'],
    [
      'with ACTIVATE_NOW',
      { activation: 'ACTIVATE_NOW' as const, order: { planId: PLAN_ID }, payment: PAYMENT },
      'ACTIVATE_NOW',
    ],
    ['with TRIAL', { activation: 'TRIAL' as const }, 'TRIAL'],
  ])('audits the activation mode of a customer created %s', async (_name, extra, activation) => {
    const { service, audit } = setup();
    await service.create({ ...CREATE, ...extra }, STAFF_A);

    expect(audit.log).toHaveBeenCalledTimes(1);
    const [entry] = audit.log.mock.calls[0] as unknown as [{ after: Record<string, unknown> }];
    expect(entry.after.activation).toBe(activation);
    expect(entry.after).not.toHaveProperty('password');
    expect(entry.after).not.toHaveProperty('passwordHash');
  });

  it('creates no order and returns no order key without activation', async () => {
    const { service, orders } = setup();
    const item = await service.create(CREATE, STAFF_A);

    expect(orders.createForCustomer).not.toHaveBeenCalled();
    expect(item).not.toHaveProperty('order');
  });

  describe('with activation TRIAL (Story 2.10)', () => {
    /** 08/01/2027 00:30 giờ VN: ngày VN đã sang 08/01 trong khi ngày UTC vẫn là 07/01. */
    const JAN_8_EARLY = new Date('2027-01-07T17:30:00.000Z');

    it.each([
      [3, '2027-01-11T16:59:59.000Z'],
      [5, '2027-01-13T16:59:59.000Z'],
    ])(
      'writes a trial of license.trialDays %s days ending %s, without an order',
      async (trialDays, expiresAt) => {
        const { service, tx, audit, orders, storage, settings } = setup({
          now: JAN_8_EARLY,
          license: { trialDays },
        });
        const item = await service.create({ ...CREATE, activation: 'TRIAL' }, STAFF_A);

        expect(settings.get).toHaveBeenCalledWith('license');
        const { data } = (tx.customer.create.mock.calls[0] as unknown as [CreateArgs])[0];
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
          isTrial: true,
          expiresAt: new Date(expiresAt),
        });
        expect(data).not.toHaveProperty('firstActivatedAt');
        expect(data).not.toHaveProperty('currentPlanId');
        expect(orders.createForCustomer).not.toHaveBeenCalled();
        expect(orders.confirmInTx).not.toHaveBeenCalled();
        expect(storage.put).not.toHaveBeenCalled();
        expect(item).toMatchObject({
          status: CustomerStatus.TRIAL,
          isTrial: true,
          expiresAt,
          daysLeft: trialDays,
          plan: null,
        });
        expect(item).not.toHaveProperty('order');
        const [entry] = audit.log.mock.calls[0] as unknown as [{ after: Record<string, unknown> }];
        expect(entry.after).toMatchObject({
          activation: 'TRIAL',
          isTrial: true,
          expiresAt: new Date(expiresAt),
          currentPlanId: null,
        });
      },
    );

    it('keeps the device count sent for a trial', async () => {
      const { service, tx } = setup();
      await service.create({ ...CREATE, activation: 'TRIAL', maxDevices: 4 }, ADMIN);

      const { data } = (tx.customer.create.mock.calls[0] as unknown as [CreateArgs])[0];
      expect(data).toMatchObject({ maxDevices: 4, isTrial: true });
    });
  });

  it('creates the pending order of activation PENDING in the same transaction and returns it', async () => {
    const { service, tx, audit, orders, notifications } = setup();
    const order = { planId: PLAN_ID, discountCode: 'GIAM50' };
    const item = await service.create({ ...CREATE, activation: 'PENDING', order }, STAFF_A);

    expect(orders.createForCustomer).toHaveBeenCalledTimes(1);
    expect(orders.createForCustomer).toHaveBeenCalledWith(
      tx,
      { id: CUSTOMER_ID, firstActivatedAt: null },
      order,
      STAFF_A,
      'order.',
    );
    // Khách được ghi (và nhật ký CUSTOMER_CREATE) trước khi tạo đơn.
    expect(tx.customer.create.mock.invocationCallOrder[0]).toBeLessThan(
      orders.createForCustomer.mock.invocationCallOrder[0]!,
    );
    expect(audit.log.mock.invocationCallOrder[0]).toBeLessThan(
      orders.createForCustomer.mock.invocationCallOrder[0]!,
    );
    expect(item).toMatchObject({
      id: CUSTOMER_ID,
      status: CustomerStatus.PENDING_PAYMENT,
      expiresAt: null,
      order: ORDER_ITEM,
    });
    expect(item).not.toHaveProperty('notifications');
    // Không xác nhận: không có thông báo để đẩy.
    expect(notifications.publish).toHaveBeenCalledWith([]);
  });

  it('lets an error of the order part through, not as USERNAME_TAKEN', async () => {
    const discountInvalid = new AppException(422, ErrorCode.DISCOUNT_INVALID, {
      reason: 'EXPIRED',
    });
    const { service } = setup({ orderError: discountInvalid });
    await expect(
      service.create(
        { ...CREATE, activation: 'PENDING', order: { planId: PLAN_ID, discountCode: 'HET' } },
        STAFF_A,
      ),
    ).rejects.toBe(discountInvalid);
  });

  it('creates and confirms the order of ACTIVATE_NOW in the same transaction, returning the activated customer', async () => {
    const { service, tx, orders, storage, scope, notifications } = setup();
    const order = { planId: PLAN_ID };
    const item = await service.create(
      { ...CREATE, activation: 'ACTIVATE_NOW', order, payment: PAYMENT },
      STAFF_A,
      { buffer: PNG, size: PNG.length },
    );

    expect(orders.createForCustomer).toHaveBeenCalledWith(
      tx,
      { id: CUSTOMER_ID, firstActivatedAt: null },
      order,
      STAFF_A,
      'order.',
    );
    const [key] = storage.put.mock.calls[0] as unknown as [string];
    expect(key).toMatch(/^receipts\/.+\.png$/);
    expect(orders.confirmInTx).toHaveBeenCalledWith(tx, ORDER_ITEM.id, {
      payment: PAYMENT,
      receiptKey: key,
      requireReceipt: SETTING_DEFAULTS.license.requireReceiptImage,
      user: STAFF_A,
      fieldPrefix: 'payment.',
    });
    expect(orders.createForCustomer.mock.invocationCallOrder[0]).toBeLessThan(
      orders.confirmInTx.mock.invocationCallOrder[0]!,
    );
    expect(storage.put.mock.invocationCallOrder[0]).toBeLessThan(
      tx.customer.create.mock.invocationCallOrder[0]!,
    );
    // Khách đọc lại trong transaction sau khi xác nhận: đã kích hoạt.
    expect(tx.customer.findFirstOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }) }),
    );
    expect(tx.customer.findFirstOrThrow.mock.invocationCallOrder[0]).toBeGreaterThan(
      orders.confirmInTx.mock.invocationCallOrder[0]!,
    );
    expect(item).toMatchObject({
      id: CUSTOMER_ID,
      status: CustomerStatus.ACTIVE,
      expiresAt: '2027-01-15T16:59:59.000Z',
      plan: { id: PLAN_ID, name: 'Gói 1 tháng' },
      order: COMPLETED_ITEM,
    });
    expect(item).not.toHaveProperty('notifications');
    expect(storage.delete).not.toHaveBeenCalled();
    // Story 5.1: thông báo vừa chèn khi xác nhận được đẩy sau khi transaction commit.
    expect(notifications.publish).toHaveBeenCalledTimes(1);
    expect(notifications.publish).toHaveBeenCalledWith(CREATED_NOTIFICATIONS);
    expect(notifications.publish.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.customer.findFirstOrThrow.mock.invocationCallOrder[0]!,
    );
  });

  it('confirms ACTIVATE_NOW without a receipt key when no file is sent', async () => {
    const { service, orders, storage } = setup();
    await service.create(
      { ...CREATE, activation: 'ACTIVATE_NOW', order: { planId: PLAN_ID }, payment: PAYMENT },
      ADMIN,
    );

    expect(storage.put).not.toHaveBeenCalled();
    expect(orders.confirmInTx).toHaveBeenCalledWith(
      expect.anything(),
      ORDER_ITEM.id,
      expect.objectContaining({ receiptKey: null, user: ADMIN }),
    );
  });

  it.each([
    ['without activation', {}],
    ['with PENDING', { activation: 'PENDING' as const, order: { planId: PLAN_ID } }],
    ['with TRIAL', { activation: 'TRIAL' as const }],
  ])('answers 400 on receiptImage for a file %s before touching the DB', async (_name, extra) => {
    const { service, prisma, tx, storage, orders } = setup();
    const err = await errorOf(
      service.create({ ...CREATE, ...extra }, STAFF_A, { buffer: PNG, size: PNG.length }),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(err.details).toEqual({
      fields: [{ field: 'receiptImage', message: 'Chỉ gửi ảnh biên lai khi xác nhận đã thu.' }],
    });
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.customer.create).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
    expect(orders.createForCustomer).not.toHaveBeenCalled();
  });

  it('lets an error of the confirmation through, not as USERNAME_TAKEN, and deletes the receipt', async () => {
    const required = new AppException(422, ErrorCode.RECEIPT_REQUIRED);
    const { service, storage, notifications } = setup({ confirmError: required });
    await expect(
      service.create(
        { ...CREATE, activation: 'ACTIVATE_NOW', order: { planId: PLAN_ID }, payment: PAYMENT },
        STAFF_A,
        { buffer: PNG, size: PNG.length },
      ),
    ).rejects.toBe(required);
    const [key] = storage.put.mock.calls[0] as unknown as [string];
    expect(storage.delete).toHaveBeenCalledWith(key);
    // Transaction lỗi: không đẩy gì.
    expect(notifications.publish).not.toHaveBeenCalled();
  });

  it('deletes the receipt and maps P2002 to USERNAME_TAKEN for ACTIVATE_NOW', async () => {
    const { service, storage } = setup({ createError: { code: 'P2002' } });
    const err = await errorOf(
      service.create(
        { ...CREATE, activation: 'ACTIVATE_NOW', order: { planId: PLAN_ID }, payment: PAYMENT },
        STAFF_A,
        { buffer: PNG, size: PNG.length },
      ),
    );
    expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
    expect(storage.delete).toHaveBeenCalledTimes(1);
  });
});

type AuditEntryArg = Record<string, unknown> & { before?: unknown; after?: unknown };

function auditEntries(audit: ReturnType<typeof setup>['audit']): [AuditEntryArg, unknown][] {
  return audit.log.mock.calls as unknown as [AuditEntryArg, unknown][];
}

function updateCalls(tx: ReturnType<typeof setup>['tx']): UpdateArgs[] {
  return (tx.customer.update.mock.calls as unknown as [UpdateArgs][]).map(([args]) => args);
}

describe('CustomersService write operations', () => {
  const ops: [string, (service: CustomersService, id: string) => Promise<unknown>][] = [
    ['get', (service, id) => service.get(id, STAFF_A)],
    ['update', (service, id) => service.update(id, { fullName: 'X' }, STAFF_A)],
    ['lock', (service, id) => service.lock(id, { reason: 'Nợ phí' }, STAFF_A)],
    ['unlock', (service, id) => service.unlock(id, STAFF_A)],
    ['resetPassword', (service, id) => service.resetPassword(id, STAFF_A)],
    ['remove', (service, id) => service.remove(id, STAFF_A)],
    ['auditLog', (service, id) => service.auditLog(id, { page: 1, pageSize: 20 }, STAFF_A)],
  ];

  it.each(ops)('%s answers 404 for a malformed id before touching the DB', async (_name, op) => {
    const { service, prisma, tx, audit, auditLogs } = setup();
    for (const id of ['abc', '', `${CUSTOMER_ID}x`]) {
      const err = await errorOf(op(service, id));
      expect(err.getStatus()).toBe(404);
      expect(err.code).toBe(ErrorCode.NOT_FOUND);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(auditLogs.list).not.toHaveBeenCalled();
  });

  it.each(ops.filter(([name]) => !['get', 'auditLog'].includes(name)))(
    '%s locks the row, reads it back in scope and answers 404 without writing when out of scope',
    async (_name, op) => {
      const { service, tx, audit, scope } = setup({ current: null });
      const err = await errorOf(op(service, CUSTOMER_ID.toUpperCase()));
      expect(err.code).toBe(ErrorCode.NOT_FOUND);

      const [strings, id] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
      expect(strings.join('?')).toBe('SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE');
      expect(id).toBe(CUSTOMER_ID);
      const [args] = tx.customer.findFirst.mock.calls[0] as unknown as [FindFirstArgs];
      expect(args.where).toEqual(scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }));
      expect(tx.customer.update).not.toHaveBeenCalled();
      expect(tx.clientSession.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  describe('get', () => {
    it('reads in scope and gives STAFF the detail without createdBy and owner', async () => {
      const { service, prisma, scope } = setup();
      prisma.customer.findFirst.mockResolvedValue(detailRow() as never);
      const detail = await service.get(CUSTOMER_ID, STAFF_A);

      const [args] = prisma.customer.findFirst.mock.calls[0] as unknown as [FindFirstArgs];
      expect(args.where).toEqual(scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }));
      expect(args.select).not.toHaveProperty('createdBy');
      expect(args.select).not.toHaveProperty('owner');
      expect(detail).toStrictEqual({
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
        note: 'Khách quen',
        firstActivatedAt: '2026-12-02T03:00:00.000Z',
        lockedReason: null,
        lockedAt: null,
      });
    });

    it('gives ADMIN the creator and owner, and a locked customer its reason', async () => {
      const { service, prisma } = setup();
      const lockedAt = new Date('2026-12-14T03:00:00.000Z');
      prisma.customer.findFirst.mockResolvedValue(
        detailRow({ ...PEOPLE, locked: true, lockedReason: 'Nợ phí', lockedAt }) as never,
      );
      const detail = await service.get(CUSTOMER_ID, ADMIN);

      const [args] = prisma.customer.findFirst.mock.calls[0] as unknown as [FindFirstArgs];
      expect(args.select).toMatchObject({ createdBy: PEOPLE_SELECT, owner: PEOPLE_SELECT });
      expect(detail).toMatchObject({
        status: CustomerStatus.LOCKED,
        lockedReason: 'Nợ phí',
        lockedAt: lockedAt.toISOString(),
        createdBy: PEOPLE.createdBy,
        owner: PEOPLE.owner,
      });
      expect(detail).not.toHaveProperty('mustChangePassword');
    });

    it('answers 404 when the customer is not in scope', async () => {
      const { service } = setup();
      const err = await errorOf(service.get(CUSTOMER_ID, STAFF_A));
      expect(err.code).toBe(ErrorCode.NOT_FOUND);
    });
  });

  describe('update', () => {
    it('writes nothing and audits nothing when no field changes', async () => {
      const { service, tx, audit } = setup();
      for (const input of [
        {},
        {
          fullName: 'Nguyễn Văn Khách',
          username: 'khach.mot',
          phone: '0901 234 567',
          email: 'khach@example.com',
          note: 'Khách quen',
          maxDevices: 2,
        },
      ]) {
        const detail = await service.update(CUSTOMER_ID, input, STAFF_A);
        expect(detail).toMatchObject({ fullName: 'Nguyễn Văn Khách', maxDevices: 2 });
      }
      expect(tx.customer.update).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('saves the changed fields and audits only them, in the transaction', async () => {
      const { service, tx, audit } = setup();
      const detail = await service.update(
        CUSTOMER_ID,
        { fullName: 'Tên mới', phone: '0901 234 567', email: null, maxDevices: 3 },
        STAFF_A,
      );

      expect(updateCalls(tx)).toEqual([
        {
          where: { id: CUSTOMER_ID },
          data: { fullName: 'Tên mới', email: null, maxDevices: 3 },
          select: expect.not.objectContaining({ createdBy: expect.anything() }) as object,
        },
      ]);
      expect(detail).toMatchObject({ fullName: 'Tên mới', email: null, maxDevices: 3 });
      expect(detail).not.toHaveProperty('createdBy');
      const [[entry, db]] = auditEntries(audit);
      expect(db).toBe(tx);
      expect(entry).toEqual({
        action: AuditAction.CUSTOMER_UPDATE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        before: { fullName: 'Nguyễn Văn Khách', email: 'khach@example.com', maxDevices: 2 },
        after: { fullName: 'Tên mới', email: null, maxDevices: 3 },
      });
    });

    it('checks a new username against the other live customers only', async () => {
      const { service, tx } = setup();
      await service.update(CUSTOMER_ID, { username: 'khach.moi' }, STAFF_A);

      const [, check] = tx.customer.findFirst.mock.calls as unknown as [
        [FindFirstArgs],
        [FindFirstArgs],
      ];
      expect(check[0]).toEqual({
        where: { username: 'khach.moi', deletedAt: null, id: { not: CUSTOMER_ID } },
        select: { id: true },
      });
      expect(updateCalls(tx)[0]!.data).toEqual({ username: 'khach.moi' });
    });

    it('answers USERNAME_TAKEN without writing when another live customer has the username', async () => {
      const { service, tx, audit } = setup({ taken: { id: 'other' } });
      const err = await errorOf(service.update(CUSTOMER_ID, { username: 'khach.hai' }, STAFF_A));

      expect(err.getStatus()).toBe(409);
      expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
      expect(tx.customer.update).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('maps a concurrent unique violation (P2002) to USERNAME_TAKEN and rethrows the rest', async () => {
      let { service } = setup({ updateError: { code: 'P2002' } });
      const err = await errorOf(service.update(CUSTOMER_ID, { username: 'khach.hai' }, STAFF_A));
      expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);

      const boom = new Error('boom');
      ({ service } = setup({ updateError: boom }));
      await expect(service.update(CUSTOMER_ID, { fullName: 'X' }, STAFF_A)).rejects.toBe(boom);
    });
  });

  describe('lock and unlock', () => {
    it('locks with the reason and clock.now(), auditing the lock fields before and after', async () => {
      const { service, tx, audit } = setup();
      const detail = await service.lock(CUSTOMER_ID, { reason: 'Nợ phí' }, ADMIN);

      const next = { locked: true, lockedReason: 'Nợ phí', lockedAt: NOW };
      expect(updateCalls(tx)[0]).toMatchObject({ where: { id: CUSTOMER_ID }, data: next });
      expect(detail).toMatchObject({
        status: CustomerStatus.LOCKED,
        lockedReason: 'Nợ phí',
        lockedAt: NOW.toISOString(),
        createdBy: PEOPLE.createdBy,
      });
      expect(tx.clientSession.updateMany).not.toHaveBeenCalled();
      const [[entry, db]] = auditEntries(audit);
      expect(db).toBe(tx);
      expect(entry).toEqual({
        action: AuditAction.CUSTOMER_LOCK,
        entityType: AuditEntityType.CUSTOMER,
        entityId: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        before: { locked: false, lockedReason: null, lockedAt: null },
        after: next,
      });
    });

    it('locks again with a new reason and a new time', async () => {
      const lockedAt = new Date('2026-12-01T00:00:00.000Z');
      const { service, tx, audit } = setup({
        current: detailRow({ locked: true, lockedReason: 'Cũ', lockedAt }),
      });
      await service.lock(CUSTOMER_ID, { reason: 'Mới' }, STAFF_A);

      expect(updateCalls(tx)[0]!.data).toEqual({
        locked: true,
        lockedReason: 'Mới',
        lockedAt: NOW,
      });
      expect(auditEntries(audit)[0]![0]).toMatchObject({
        before: { locked: true, lockedReason: 'Cũ', lockedAt },
        after: { locked: true, lockedReason: 'Mới', lockedAt: NOW },
      });
    });

    it('unlocks a locked customer back to its expiry status', async () => {
      const lockedAt = new Date('2026-12-01T00:00:00.000Z');
      const { service, tx, audit } = setup({
        current: detailRow({ locked: true, lockedReason: 'Nợ phí', lockedAt }),
      });
      const detail = await service.unlock(CUSTOMER_ID, STAFF_A);

      const next = { locked: false, lockedReason: null, lockedAt: null };
      expect(updateCalls(tx)[0]!.data).toEqual(next);
      expect(detail).toMatchObject({ status: CustomerStatus.ACTIVE, lockedReason: null });
      expect(auditEntries(audit)[0]![0]).toEqual({
        action: AuditAction.CUSTOMER_UNLOCK,
        entityType: AuditEntityType.CUSTOMER,
        entityId: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        before: { locked: true, lockedReason: 'Nợ phí', lockedAt },
        after: next,
      });
    });

    it('writes nothing when unlocking a customer that is not locked', async () => {
      const { service, tx, audit } = setup();
      const detail = await service.unlock(CUSTOMER_ID, STAFF_A);

      expect(detail).toMatchObject({ status: CustomerStatus.ACTIVE });
      expect(tx.customer.update).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('sets an Argon2id hash of a 12-character temporary password and forces a change', async () => {
      const { service, tx } = setup();
      const { tempPassword } = await service.resetPassword(CUSTOMER_ID, STAFF_A);

      expect(tempPassword).toHaveLength(12);
      for (const char of tempPassword) {
        expect(TEMP_PASSWORD_ALPHABET).toContain(char);
      }
      const { data } = updateCalls(tx)[0]!;
      expect(data).toEqual({
        passwordHash: expect.any(String) as string,
        mustChangePassword: true,
      });
      expect(await verifyPassword(data.passwordHash as string, tempPassword)).toBe(true);
    });

    it('ends every open session of the customer in scope with PASSWORD_RESET', async () => {
      const { service, tx, scope } = setup();
      await service.resetPassword(CUSTOMER_ID, STAFF_A);

      expect(tx.clientSession.updateMany).toHaveBeenCalledWith({
        where: { endedAt: null, customer: scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }) },
        data: { endedAt: NOW, endReason: 'PASSWORD_RESET' },
      });
    });

    it('audits the reset with the ended session count but never the temporary password', async () => {
      const { service, tx, audit } = setup({ endedSessions: 2 });
      const { tempPassword } = await service.resetPassword(CUSTOMER_ID, STAFF_A);

      const [[entry, db]] = auditEntries(audit);
      expect(db).toBe(tx);
      expect(entry).toEqual({
        action: AuditAction.CUSTOMER_PASSWORD_RESET,
        entityType: AuditEntityType.CUSTOMER,
        entityId: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true, endedSessions: 2 },
      });
      const json = JSON.stringify(entry);
      expect(json).not.toContain(tempPassword);
      expect(json).not.toContain('$argon2');
    });
  });

  describe('remove', () => {
    it('soft-deletes at clock.now() without touching sessions', async () => {
      const { service, tx, audit } = setup();
      await expect(service.remove(CUSTOMER_ID, STAFF_A)).resolves.toBeUndefined();

      expect(updateCalls(tx)[0]).toMatchObject({
        where: { id: CUSTOMER_ID },
        data: { deletedAt: NOW },
      });
      expect(tx.clientSession.updateMany).not.toHaveBeenCalled();
      expect(auditEntries(audit)[0]![0]).toEqual({
        action: AuditAction.CUSTOMER_DELETE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        before: { deletedAt: null },
        after: { deletedAt: NOW },
      });
    });
  });

  describe('auditLog', () => {
    it('checks the scope, then lists the rows of the customer only', async () => {
      const { service, prisma, scope, auditLogs, auditPage } = setup();
      prisma.customer.findFirst.mockResolvedValue({ id: CUSTOMER_ID } as never);
      const page = await service.auditLog(
        CUSTOMER_ID.toUpperCase(),
        { page: 2, pageSize: 5 },
        STAFF_A,
      );

      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }),
        select: { id: true },
      });
      expect(auditLogs.list).toHaveBeenCalledWith({
        page: 2,
        pageSize: 5,
        customerId: CUSTOMER_ID,
      });
      expect(page).toBe(auditPage);
    });

    it('answers 404 without reading the log when the customer is not in scope', async () => {
      const { service, auditLogs } = setup();
      const err = await errorOf(service.auditLog(CUSTOMER_ID, { page: 1, pageSize: 20 }, STAFF_A));
      expect(err.code).toBe(ErrorCode.NOT_FOUND);
      expect(auditLogs.list).not.toHaveBeenCalled();
    });
  });

  describe('exportAuditLog (Story 6.1)', () => {
    const RES = { fake: 'response' };

    it('checks the scope, then exports the rows of the customer only', async () => {
      const { service, prisma, scope, auditLogs } = setup();
      prisma.customer.findFirst.mockResolvedValue({ id: CUSTOMER_ID } as never);
      await service.exportAuditLog(CUSTOMER_ID.toUpperCase(), STAFF_A, RES as never);

      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }),
        select: { id: true },
      });
      expect(auditLogs.export).toHaveBeenCalledWith({ customerId: CUSTOMER_ID }, RES);
    });

    it.each([CUSTOMER_ID, 'abc'])(
      'answers 404 without exporting when %p is not a customer in scope',
      async (id) => {
        const { service, auditLogs } = setup();
        const err = await errorOf(service.exportAuditLog(id, STAFF_A, RES as never));
        expect(err.code).toBe(ErrorCode.NOT_FOUND);
        expect(auditLogs.export).not.toHaveBeenCalled();
      },
    );
  });
});

describe('CustomersService.export (Story 6.1)', () => {
  const RES = { fake: 'response' };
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

  function exportQuery(input: Record<string, unknown> = {}): CustomerListQuery {
    return query({ format: 'xlsx', ...input });
  }

  function snapshotArgs(prisma: ReturnType<typeof setup>['prisma']) {
    const calls = prisma.customer.findMany.mock.calls as unknown as [Record<string, unknown>][];
    return calls.map(([args]) => args);
  }

  it('snapshots the ids of the list filters and sort for STAFF, ignoring ownerId and paging', async () => {
    const { service, prisma, scope, exported } = setup({ rows: [customerRow()] });
    await service.export(
      exportQuery({ ownerId: STAFF_B_ID, status: 'ACTIVE', page: '3', pageSize: '500' }),
      STAFF_A,
      RES as never,
    );

    const [snapshot, chunk] = snapshotArgs(prisma);
    expect(snapshot).toEqual({
      where: scope.customerWhere(STAFF_A, {
        AND: [customerStatusWhere('ACTIVE', NOW, WARN_DAYS)],
      }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
      take: 50_001,
    });
    expect(JSON.stringify(snapshot)).not.toContain(STAFF_B_ID);
    // Đọc chi tiết theo lô, vẫn trong phạm vi, không có người tạo / người phụ trách.
    expect(chunk!.where).toEqual(scope.customerWhere(STAFF_A, { id: { in: [CUSTOMER_ID] } }));
    expect(chunk!.select).not.toHaveProperty('createdBy');
    expect(chunk).not.toHaveProperty('skip');
    expect(exported.stub.assertWithinLimit).toHaveBeenCalledWith(1);
  });

  it('writes the khach-hang file of STAFF without the creator and owner columns', async () => {
    const { service, exported } = setup({ rows: [customerRow()] });
    await service.export(exportQuery(), STAFF_A, RES as never);

    expect(exported.captured).toEqual([
      {
        res: RES,
        fileName: 'khach-hang',
        sheetName: 'Khách hàng',
        headers: STAFF_HEADERS,
        rows: [
          [
            'KH000001',
            'Nguyễn Văn Khách',
            'khach.mot',
            'Gói 1 tháng',
            new Date('2026-12-20T16:59:59.000Z'),
            5,
            'Đang hoạt động',
            1,
            2,
            new Date('2026-12-14T03:00:00.000Z'),
          ],
        ],
      },
    ]);
  });

  it('adds the creator and owner columns for ADMIN, with the status and days left of the list', async () => {
    const rows = [
      customerRow({ ...PEOPLE }),
      customerRow({
        ...PEOPLE,
        id: 'b',
        code: 'KH000002',
        expiresAt: new Date('2026-12-16T16:59:59.000Z'),
        isTrial: true,
        plan: null,
        lastLoginAt: null,
      }),
      customerRow({ ...PEOPLE, id: 'c', code: 'KH000003', expiresAt: null, plan: null }),
    ];
    const { service, prisma, exported } = setup({ rows });
    const list = await service.list(query(), ADMIN);
    prisma.customer.findMany.mockClear();
    await service.export(exportQuery(), ADMIN, RES as never);

    const [file] = exported.captured;
    expect(file!.headers).toEqual([...STAFF_HEADERS, 'Người tạo', 'Người phụ trách']);
    expect(file!.rows.map((row) => [row[0], row[5], row[6], row[10], row[11]])).toEqual([
      ['KH000001', 5, 'Đang hoạt động', ADMIN.fullName, STAFF_A.fullName],
      ['KH000002', 1, 'Sắp hết hạn', ADMIN.fullName, STAFF_A.fullName],
      ['KH000003', null, 'Chờ thanh toán', ADMIN.fullName, STAFF_A.fullName],
    ]);
    // Trạng thái và số ngày còn lại giống hệt danh sách JSON cùng lúc.
    expect(list.items.map((item) => item.daysLeft)).toEqual(file!.rows.map((row) => row[5]));
    expect(file!.rows[1]![3]).toBeNull();
    expect(file!.rows[2]![4]).toBeNull();
  });

  it('keeps the snapshot order even when a batch comes back in another order', async () => {
    const rows = ['a', 'b', 'c'].map((id) => customerRow({ id, code: `KH-${id}` }));
    const { service, prisma, exported } = setup();
    prisma.customer.findMany
      .mockResolvedValueOnce(rows.map((row) => ({ id: row.id })) as never)
      .mockResolvedValueOnce([rows[2], rows[0]] as never);
    await service.export(exportQuery({ sort: 'code:asc' }), STAFF_A, RES as never);

    // `b` biến mất trong lúc xuất: bỏ qua, các dòng còn lại giữ thứ tự của snapshot.
    expect(exported.captured[0]!.rows.map((row) => row[0])).toEqual(['KH-a', 'KH-c']);
    expect(snapshotArgs(prisma)[0]!.orderBy).toEqual([{ code: 'asc' }, { id: 'asc' }]);
  });

  it('limits the export to the given ids, inside the scope', async () => {
    const ids = [CUSTOMER_ID, STAFF_B_ID];
    const { service, prisma, scope } = setup();
    await service.export(exportQuery({ ids: ids.join(',') }), STAFF_A, RES as never);

    expect(snapshotArgs(prisma)[0]!.where).toEqual(
      scope.customerWhere(STAFF_A, { AND: [{ AND: [] }, { id: { in: ids } }] }),
    );
  });

  it('answers 413 EXPORT_TOO_LARGE before streaming when the filters match over 50.000 rows', async () => {
    const { service, prisma, exported } = setup();
    prisma.customer.findMany.mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: String(i) })) as never,
    );
    const err = await errorOf(service.export(exportQuery(), ADMIN, RES as never));

    expect(err.getStatus()).toBe(413);
    expect(err.code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(err.details).toEqual({ limit: 50_000 });
    expect(exported.stub.stream).not.toHaveBeenCalled();
    expect(prisma.customer.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('CustomersService.setExpiry (Story 2.11)', () => {
  const INPUT = { expiryDate: '2027-03-15', reason: 'Bù lỗi' };
  /** 15/03/2027 23:59:59 giờ VN. */
  const MARCH_15_END = new Date('2027-03-15T16:59:59.000Z');

  it('answers 404 for a malformed id before touching the DB', async () => {
    const { service, prisma, tx, audit } = setup();
    for (const id of ['abc', '', `${CUSTOMER_ID}x`]) {
      const err = await errorOf(service.setExpiry(id, INPUT, ADMIN));
      expect(err.getStatus()).toBe(404);
      expect(err.code).toBe(ErrorCode.NOT_FOUND);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('locks the row, reads it back in scope and answers 404 without writing when gone', async () => {
    const { service, tx, audit, scope } = setup({ current: null });
    const err = await errorOf(service.setExpiry(CUSTOMER_ID.toUpperCase(), INPUT, ADMIN));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);

    const [strings, id] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, string];
    expect(strings.join('?')).toBe('SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE');
    expect(id).toBe(CUSTOMER_ID);
    const [args] = tx.customer.findFirst.mock.calls[0] as unknown as [FindFirstArgs];
    expect(args.where).toEqual(scope.customerWhere(ADMIN, { id: CUSTOMER_ID }));
    expect(tx.customer.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('sets 23:59:59 VN of the date, writing only expiresAt, and audits before / after with the reason', async () => {
    const { service, tx, audit } = setup();
    const detail = await service.setExpiry(CUSTOMER_ID, INPUT, ADMIN);

    expect(updateCalls(tx)).toEqual([
      {
        where: { id: CUSTOMER_ID },
        data: { expiresAt: MARCH_15_END },
        select: expect.objectContaining({ createdBy: PEOPLE_SELECT }) as object,
      },
    ]);
    expect(detail).toMatchObject({
      expiresAt: '2027-03-15T16:59:59.000Z',
      status: CustomerStatus.ACTIVE,
      isTrial: false,
      firstActivatedAt: '2026-12-02T03:00:00.000Z',
      createdBy: PEOPLE.createdBy,
      owner: PEOPLE.owner,
    });
    const [[entry, db]] = auditEntries(audit);
    expect(db).toBe(tx);
    expect(entry).toEqual({
      action: AuditAction.CUSTOMER_SET_EXPIRY,
      entityType: AuditEntityType.CUSTOMER,
      entityId: CUSTOMER_ID,
      customerId: CUSTOMER_ID,
      before: { expiresAt: new Date('2026-12-20T16:59:59.000Z') },
      after: { expiresAt: MARCH_15_END, reason: 'Bù lỗi' },
    });
  });

  it('still writes and audits when the date is the current expiry day', async () => {
    const { service, tx, audit } = setup({ current: detailRow({ expiresAt: MARCH_15_END }) });
    await service.setExpiry(CUSTOMER_ID, INPUT, ADMIN);

    expect(updateCalls(tx)).toHaveLength(1);
    expect(auditEntries(audit)[0]![0]).toMatchObject({
      before: { expiresAt: MARCH_15_END },
      after: { expiresAt: MARCH_15_END, reason: 'Bù lỗi' },
    });
  });

  it('expires the customer at once for a past date (status at clock.now())', async () => {
    const { service, tx } = setup();
    // NOW là 15/12/2026; 14/12/2026 23:59:59 giờ VN đã qua.
    const detail = await service.setExpiry(
      CUSTOMER_ID,
      { expiryDate: '2026-12-14', reason: 'Thu hồi' },
      ADMIN,
    );

    expect(updateCalls(tx)[0]!.data).toEqual({ expiresAt: new Date('2026-12-14T16:59:59.000Z') });
    expect(detail).toMatchObject({ status: CustomerStatus.EXPIRED, daysLeft: -1 });
  });

  it('keeps firstActivatedAt null and isTrial, touching nothing but expiresAt', async () => {
    for (const current of [
      detailRow({ expiresAt: null, firstActivatedAt: null, plan: null }),
      detailRow({ isTrial: true, firstActivatedAt: null, plan: null }),
    ]) {
      const { service, tx } = setup({ current });
      const detail = await service.setExpiry(CUSTOMER_ID, INPUT, ADMIN);

      expect(Object.keys(updateCalls(tx)[0]!.data)).toEqual(['expiresAt']);
      expect(detail).toMatchObject({
        expiresAt: '2027-03-15T16:59:59.000Z',
        firstActivatedAt: null,
        isTrial: current.isTrial,
        status: current.isTrial ? CustomerStatus.TRIAL : CustomerStatus.ACTIVE,
      });
    }
  });
});

describe('CustomersService.transferOwner (Story 2.11)', () => {
  const K1 = '7a2d0000-0000-4000-8000-000000000011';
  const K2 = '7a2d0000-0000-4000-8000-000000000012';
  const K3 = '7a2d0000-0000-4000-8000-000000000013';

  type Ctx = ReturnType<typeof setup>;

  function lockedIds(tx: Ctx['tx']): string[] {
    return (tx.$queryRaw.mock.calls as unknown as [TemplateStringsArray, string][]).map(
      ([strings, id]) => {
        expect(strings.join('?')).toBe(
          'SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE',
        );
        return id;
      },
    );
  }

  it('checks the target is an active, live STAFF before locking, answering 400 on toStaffId', async () => {
    const { service, tx, audit } = setup({ target: null });
    const err = await errorOf(
      service.transferOwner({ customerIds: [K1], toStaffId: STAFF_B_ID }, ADMIN),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(err.details).toEqual({
      fields: [{ field: 'toStaffId', message: 'Nhân viên nhận không tồn tại hoặc đã bị tắt.' }],
    });
    expect(tx.adminUser.findFirst).toHaveBeenCalledWith({
      where: { id: STAFF_B_ID, role: 'STAFF', isActive: true, deletedAt: null },
      select: { id: true },
    });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.customer.findMany).not.toHaveBeenCalled();
    expect(tx.customer.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('locks each customer once in ascending id order, then reads them back in scope', async () => {
    const { service, tx, scope } = setup({
      transferRows: [K1, K2, K3].map((id) => ({ id, ownerId: STAFF_A.id })),
    });
    await service.transferOwner({ customerIds: [K3, K1, K3, K2], toStaffId: STAFF_B_ID }, ADMIN);

    expect(lockedIds(tx)).toEqual([K1, K2, K3]);
    expect(tx.adminUser.findFirst.mock.invocationCallOrder[0]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder[0]!,
    );
    expect(tx.customer.findMany).toHaveBeenCalledWith({
      where: scope.customerWhere(ADMIN, { id: { in: [K1, K2, K3] } }),
      select: { id: true, ownerId: true },
      orderBy: { id: 'asc' },
    });
    expect(tx.customer.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.$queryRaw.mock.invocationCallOrder[2]!,
    );
  });

  it('answers 404 without updating anything when a customer is missing or deleted', async () => {
    const { service, tx, audit } = setup({
      transferRows: [K1, K2].map((id) => ({ id, ownerId: STAFF_A.id })),
    });
    const err = await errorOf(
      service.transferOwner({ customerIds: [K1, K2, K3], toStaffId: STAFF_B_ID }, ADMIN),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(tx.customer.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('moves only the owner of customers not yet with the target, auditing each one', async () => {
    const { service, tx, audit } = setup({
      transferRows: [
        { id: K1, ownerId: STAFF_A.id },
        { id: K2, ownerId: STAFF_B_ID },
        { id: K3, ownerId: ADMIN.id },
      ],
    });
    const result = await service.transferOwner(
      { customerIds: [K1, K2, K3], toStaffId: STAFF_B_ID },
      ADMIN,
    );

    expect(result).toStrictEqual({ transferred: 2 });
    // Chỉ đổi người phụ trách: không có createdById.
    expect(tx.customer.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.customer.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [K1, K3] } },
      data: { ownerId: STAFF_B_ID },
    });
    expect(tx.customer.update).not.toHaveBeenCalled();
    const entries = auditEntries(audit);
    expect(entries.map(([, db]) => db)).toEqual([tx, tx]);
    expect(entries.map(([entry]) => entry)).toEqual(
      [
        [K1, STAFF_A.id],
        [K3, ADMIN.id],
      ].map(([id, ownerId]) => ({
        action: AuditAction.CUSTOMER_TRANSFER_OWNER,
        entityType: AuditEntityType.CUSTOMER,
        entityId: id,
        customerId: id,
        before: { ownerId },
        after: { ownerId: STAFF_B_ID },
      })),
    );
  });

  it('writes nothing and answers 0 when every customer already belongs to the target', async () => {
    const { service, tx, audit } = setup({ transferRows: [{ id: K1, ownerId: STAFF_B_ID }] });
    const result = await service.transferOwner(
      { customerIds: [K1, K1], toStaffId: STAFF_B_ID },
      ADMIN,
    );

    expect(result).toStrictEqual({ transferred: 0 });
    expect(lockedIds(tx)).toEqual([K1]);
    expect(tx.customer.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('CustomersService.trialDays', () => {
  it('answers exactly the trialDays of the license settings', async () => {
    const { service, settings, prisma } = setup({ license: { trialDays: 5 } });

    await expect(service.trialDays()).resolves.toStrictEqual({ trialDays: 5 });
    expect(settings.get).toHaveBeenCalledWith('license');
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    expect(prisma.customer.findMany).not.toHaveBeenCalled();
  });
});
