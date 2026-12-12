import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  DISCOUNT_REJECT_REASON_LABELS,
  DiscountRejectReason,
  ErrorCode,
  ORDER_PLAN_UNAVAILABLE_MESSAGE,
  type OrderCreate,
  OrderStatus,
  OrderType,
  orderCreateSchema,
  orderQuoteSchema,
} from '@license-system/shared';
import { Logger } from '@nestjs/common';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { FileStorage } from '../files/file-storage';
import type {
  CreatedNotification,
  NotificationsService,
} from '../notifications/notifications.service';
import type { SettingsService } from '../settings/settings.service';
import {
  ORDER_COMPLETED_BY_STAFF_TITLE,
  OrdersService,
  TRANSFER_CODE_LOCK_NS,
} from './orders.service';
import { ReceiptImageService } from './receipt-image.service';
import type { TransferCodeGenerator } from './transfer-code';

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN. */
const EXPIRES_AT = new Date('2027-01-10T16:59:59.000Z');
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const PLAN_ID = '9c4f0000-0000-4000-8000-000000000001';
const ORDER_ID = '8b3e0000-0000-4000-8000-000000000001';
const DISCOUNT_ID = 'dc000000-0000-4000-8000-000000000001';

const STAFF_A: AdminMe = {
  id: '6f1c0000-0000-4000-8000-00000000000a',
  username: 'a',
  fullName: 'Nhân viên A',
  role: 'STAFF',
  mustChangePassword: false,
};
const ADMIN: AdminMe = {
  id: '6f1c0000-0000-4000-8000-0000000000ad',
  username: 'admin',
  fullName: 'Quản trị viên',
  role: 'ADMIN',
  mustChangePassword: false,
};

const PLAN_ROW = { id: PLAN_ID, durationValue: 1, durationUnit: 'MONTH', price: 500_000 };

/** Mã FIXED 50.000 ₫, mọi gói, không giới hạn. */
function discountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DISCOUNT_ID,
    type: 'FIXED',
    value: 50_000,
    isActive: true,
    startsAt: null,
    endsAt: null,
    maxUses: null,
    usedCount: 0,
    planIds: [] as string[],
    ...overrides,
  };
}

/** Một đơn như Prisma trả với select của `OrderItem`. */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    customerId: CUSTOMER_ID,
    transferCode: 'LIC7K2Q9M',
    type: OrderType.NEW,
    status: OrderStatus.PENDING,
    planId: PLAN_ID,
    durationValue: 1,
    durationUnit: 'MONTH',
    listPrice: 500_000,
    discountCodeId: null,
    discountAmount: 0,
    amountDue: 500_000,
    note: null,
    createdById: STAFF_A.id,
    createdAt: NOW,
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
    ...overrides,
  };
}

interface CreateArgs {
  data: Record<string, unknown>;
  select: Record<string, unknown>;
}

/** Lệnh ghi giả của một model: test kiểm không lệnh nào được gọi. */
function writes() {
  return {
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    upsert: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
  };
}

function setup({
  plan = PLAN_ROW as Record<string, unknown> | null,
  discount = null as Record<string, unknown> | null,
  customer = { id: CUSTOMER_ID, firstActivatedAt: null } as Record<string, unknown> | null,
  quoteCustomer = { expiresAt: EXPIRES_AT } as Record<string, unknown> | null,
  takenCodes = [] as string[],
  suffixes = ['7K2Q9M'],
  current = orderRow() as Record<string, unknown> | null,
  prefix = 'LIC',
  now = NOW,
  requireReceiptImage = false,
  counter = 1,
  discountRows = 1,
  admins = [{ id: ADMIN.id }] as { id: string }[],
  commissionRate = 10 as unknown,
  planMaxDevices = 1,
  /** Các đơn hoàn tất khác của khách mà void đọc (số phiếu thu). */
  otherCompleted = [] as { receiptNo: string | null }[],
} = {}) {
  const customerWrites = writes();
  const discountWrites = writes();
  /** Thứ tự commit của transaction và lần đẩy realtime. */
  const events: string[] = [];
  /** Đường ghi thông báo giả: trả mỗi dòng dữ liệu một thông báo "vừa chèn". */
  const notifications = {
    create: jest.fn(
      (_client: unknown, data: { recipientId: string }[]): Promise<CreatedNotification[]> =>
        Promise.resolve(
          data.map((row, index) => ({
            id: `notification-${index + 1}`,
            recipientId: row.recipientId,
          })),
        ),
    ),
    publish: jest.fn<Promise<void>, [readonly CreatedNotification[]]>(() => {
      events.push('publish');
      return Promise.resolve();
    }),
  };
  const tx = {
    $queryRaw: jest.fn((strings: TemplateStringsArray) =>
      Promise.resolve(strings.join('?').includes('"Counter"') ? [{ value: counter }] : []),
    ),
    $executeRaw: jest.fn((strings: TemplateStringsArray) =>
      Promise.resolve(strings.join('?').includes('"DiscountCode"') ? discountRows : 1),
    ),
    plan: {
      findFirst: jest.fn(() => Promise.resolve(plan)),
      findUnique: jest.fn(() =>
        Promise.resolve({ maxDevices: planMaxDevices, name: 'Gói 1 tháng' }),
      ),
    },
    adminUser: {
      findUnique: jest.fn(() => Promise.resolve({ commissionRate })),
      findMany: jest.fn(() => Promise.resolve(admins)),
    },
    discountCode: { findFirst: jest.fn(() => Promise.resolve(discount)), ...discountWrites },
    customer: { findFirst: jest.fn(() => Promise.resolve(customer)), ...customerWrites },
    order: {
      findUnique: jest.fn((args: { where: { transferCode: string } }) =>
        Promise.resolve(takenCodes.includes(args.where.transferCode) ? { id: 'other' } : null),
      ),
      findFirst: jest.fn(() => Promise.resolve(current)),
      findMany: jest.fn(() => Promise.resolve(otherCompleted)),
      create: jest.fn((args: CreateArgs) =>
        Promise.resolve(
          orderRow({
            ...args.data,
            discountAmount: args.data.discountAmount ?? 0,
            note: args.data.note ?? null,
          }),
        ),
      ),
      update: jest.fn((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...current, ...args.data }),
      ),
    },
  };
  /** Thứ tự các lệnh SQL thô và lệnh ghi, để kiểm thứ tự khóa dòng. */
  const sqlOf = () =>
    [...tx.$queryRaw.mock.calls, ...tx.$executeRaw.mock.calls]
      .map((call, index) => ({
        sql: (call[0] as unknown as TemplateStringsArray).join('?').replace(/\s+/g, ' ').trim(),
        order:
          index < tx.$queryRaw.mock.calls.length
            ? tx.$queryRaw.mock.invocationCallOrder[index]!
            : tx.$executeRaw.mock.invocationCallOrder[index - tx.$queryRaw.mock.calls.length]!,
      }))
      .sort((a, b) => a.order - b.order)
      .map((entry) => entry.sql);
  const prisma = {
    plan: tx.plan,
    discountCode: tx.discountCode,
    customer: { findFirst: jest.fn(() => Promise.resolve(quoteCustomer)), ...customerWrites },
    order: tx.order,
    adminUser: tx.adminUser,
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    // Ghi `commit` khi callback xong (transaction commit), để kiểm publish chạy sau commit.
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => {
      const result = await fn(tx);
      events.push('commit');
      return result;
    }),
  };
  const audit = { log: jest.fn(() => Promise.resolve()) };
  const settings = {
    get: jest.fn(() =>
      Promise.resolve({
        ...SETTING_DEFAULTS.license,
        transferCodePrefix: prefix,
        requireReceiptImage,
      }),
    ),
  };
  const storage = {
    put: jest.fn((): Promise<void> => Promise.resolve()),
    get: jest.fn(),
    delete: jest.fn((): Promise<void> => Promise.resolve()),
  };
  const receipts = new ReceiptImageService(storage as unknown as FileStorage);
  const suffix = jest.fn();
  for (const value of suffixes) {
    suffix.mockReturnValueOnce(value);
  }
  suffix.mockReturnValue('ZZZZZZ');
  const codes = { suffix };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const service = new OrdersService(
    prisma as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
    codes as unknown as TransferCodeGenerator,
    receipts,
    notifications as unknown as NotificationsService,
    { now: () => now },
  );
  return {
    service,
    prisma,
    tx,
    audit,
    settings,
    codes,
    customerWrites,
    discountWrites,
    storage,
    sqlOf,
    notifications,
    events,
  };
}

type Setup = ReturnType<typeof setup>;

function create(input: Record<string, unknown>): OrderCreate {
  return orderCreateSchema.parse({ customerId: CUSTOMER_ID, ...input });
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

function createArgs(tx: Setup['tx']): CreateArgs {
  return (tx.order.create.mock.calls[0] as unknown as [CreateArgs])[0];
}

/** Không có lệnh ghi nào lên khách và mã giảm giá (hạn, gói, `usedCount` không đổi). */
function expectNoCustomerOrDiscountWrite({ customerWrites, discountWrites }: Setup): void {
  for (const fn of [...Object.values(customerWrites), ...Object.values(discountWrites)]) {
    expect(fn).not.toHaveBeenCalled();
  }
}

describe('OrdersService.quote', () => {
  it('prices a plan with a FIXED code and adds the duration from the current expiry (TCCN 1)', async () => {
    const ctx = setup({ discount: discountRow() });
    const quote = await ctx.service.quote(
      orderQuoteSchema.parse({ customerId: CUSTOMER_ID, planId: PLAN_ID, discountCode: 'giam50' }),
      STAFF_A,
    );

    expect(quote).toEqual({
      listPrice: 500_000,
      discountAmount: 50_000,
      amountDue: 450_000,
      prevExpiresAt: '2027-01-10T16:59:59.000Z',
      newExpiresAt: '2027-02-10T16:59:59.000Z',
    });
    expect(ctx.prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
      select: { expiresAt: true },
    });
    expect(ctx.tx.plan.findFirst).toHaveBeenCalledWith({
      where: { id: PLAN_ID, deletedAt: null, isActive: true },
      select: { id: true, durationValue: true, durationUnit: true, price: true },
    });
    expect(ctx.tx.discountCode.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: 'GIAM50', deletedAt: null } }),
    );
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.order.create).not.toHaveBeenCalled();
    expect(ctx.audit.log).not.toHaveBeenCalled();
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it('counts from today without a customer, with no previous expiry', async () => {
    const ctx = setup();
    const quote = await ctx.service.quote(orderQuoteSchema.parse({ planId: PLAN_ID }), ADMIN);

    expect(quote).toEqual({
      listPrice: 500_000,
      discountAmount: 0,
      amountDue: 500_000,
      prevExpiresAt: null,
      newExpiresAt: '2027-02-08T16:59:59.000Z',
    });
    expect(ctx.prisma.customer.findFirst).not.toHaveBeenCalled();
  });

  it('prices a manual duration with its own price', async () => {
    const ctx = setup({ quoteCustomer: { expiresAt: null } });
    const quote = await ctx.service.quote(
      orderQuoteSchema.parse({
        customerId: CUSTOMER_ID,
        durationValue: 15,
        durationUnit: 'DAY',
        listPrice: 120_000,
      }),
      ADMIN,
    );

    expect(quote).toEqual({
      listPrice: 120_000,
      discountAmount: 0,
      amountDue: 120_000,
      prevExpiresAt: null,
      newExpiresAt: '2027-01-23T16:59:59.000Z',
    });
    expect(ctx.tx.plan.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 for a customer out of scope before pricing', async () => {
    const ctx = setup({ quoteCustomer: null });
    const err = await errorOf(
      ctx.service.quote(
        orderQuoteSchema.parse({ customerId: CUSTOMER_ID, planId: PLAN_ID }),
        STAFF_A,
      ),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(ctx.tx.plan.findFirst).not.toHaveBeenCalled();
  });

  it('answers 422 DISCOUNT_INVALID with the reason for a rejected code', async () => {
    const ctx = setup({ discount: discountRow({ isActive: false }) });
    const err = await errorOf(
      ctx.service.quote(orderQuoteSchema.parse({ planId: PLAN_ID, discountCode: 'TAT' }), ADMIN),
    );

    expect(err.getStatus()).toBe(422);
    expect(err.code).toBe(ErrorCode.DISCOUNT_INVALID);
    expect(err.details).toEqual({ reason: DiscountRejectReason.INACTIVE });
    expect(err.message).toBe(DISCOUNT_REJECT_REASON_LABELS.INACTIVE);
  });
});

describe('OrdersService.create', () => {
  it.each([
    [null, OrderType.NEW],
    [new Date('2026-06-01T03:00:00.000Z'), OrderType.RENEWAL],
  ])(
    'locks the customer, reads it in scope and makes a pending order (firstActivatedAt %s → %s)',
    async (firstActivatedAt, type) => {
      const ctx = setup({ customer: { id: CUSTOMER_ID, firstActivatedAt } });
      const item = await ctx.service.create(create({ planId: PLAN_ID }), STAFF_A);

      const [strings, id] = ctx.tx.$queryRaw.mock.calls[0] as unknown as [
        TemplateStringsArray,
        string,
      ];
      expect(strings.join('?')).toBe('SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE');
      expect(id).toBe(CUSTOMER_ID);
      expect(ctx.tx.customer.findFirst).toHaveBeenCalledWith({
        where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
        select: { id: true, firstActivatedAt: true },
      });
      expect(createArgs(ctx.tx).data).toEqual({
        transferCode: 'LIC7K2Q9M',
        customerId: CUSTOMER_ID,
        type,
        planId: PLAN_ID,
        durationValue: 1,
        durationUnit: 'MONTH',
        listPrice: 500_000,
        discountCodeId: null,
        discountAmount: 0,
        amountDue: 500_000,
        status: OrderStatus.PENDING,
        note: null,
        createdById: STAFF_A.id,
      });
      expect(item).toMatchObject({ type, status: 'PENDING', createdAt: NOW.toISOString() });
      expectNoCustomerOrDiscountWrite(ctx);
    },
  );

  it('takes the duration and the price of the plan, and fixes the discount code on the order', async () => {
    const ctx = setup({ discount: discountRow({ type: 'PERCENT', value: 10 }) });
    const item = await ctx.service.create(
      create({ planId: PLAN_ID, discountCode: 'giam10', note: ' Gọi lại ' }),
      STAFF_A,
    );

    expect(createArgs(ctx.tx).data).toMatchObject({
      planId: PLAN_ID,
      durationValue: 1,
      durationUnit: 'MONTH',
      listPrice: 500_000,
      discountCodeId: DISCOUNT_ID,
      discountAmount: 50_000,
      amountDue: 450_000,
      note: 'Gọi lại',
    });
    expect(item).toMatchObject({ discountCodeId: DISCOUNT_ID, amountDue: 450_000 });
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it('keeps a manual duration and price without a plan', async () => {
    const ctx = setup();
    await ctx.service.create(
      create({ durationValue: 15, durationUnit: 'DAY', listPrice: 120_000 }),
      ADMIN,
    );

    expect(createArgs(ctx.tx).data).toMatchObject({
      planId: null,
      durationValue: 15,
      durationUnit: 'DAY',
      listPrice: 120_000,
      amountDue: 120_000,
    });
    expect(ctx.tx.plan.findFirst).not.toHaveBeenCalled();
  });

  it('answers 400 on planId for a deleted, inactive or unknown plan, writing nothing', async () => {
    const ctx = setup({ plan: null });
    const err = await errorOf(ctx.service.create(create({ planId: PLAN_ID }), ADMIN));

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(err.details).toEqual({
      fields: [{ field: 'planId', message: ORDER_PLAN_UNAVAILABLE_MESSAGE }],
    });
    expect(ctx.tx.order.create).not.toHaveBeenCalled();
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown code', null, DiscountRejectReason.NOT_FOUND],
    ['an inactive code', discountRow({ isActive: false }), DiscountRejectReason.INACTIVE],
    [
      'a code that has not started',
      discountRow({ startsAt: new Date('2027-01-09T00:00:00.000Z') }),
      DiscountRejectReason.NOT_STARTED,
    ],
    [
      'an expired code',
      discountRow({ endsAt: new Date('2027-01-08T04:59:59.999Z') }),
      DiscountRejectReason.EXPIRED,
    ],
    [
      'an exhausted code',
      discountRow({ maxUses: 3, usedCount: 3 }),
      DiscountRejectReason.EXHAUSTED,
    ],
    [
      'a code for other plans',
      discountRow({ planIds: ['9c4f0000-0000-4000-8000-000000000009'] }),
      DiscountRejectReason.PLAN_NOT_APPLICABLE,
    ],
  ])('answers 422 DISCOUNT_INVALID for %s, writing nothing', async (_name, discount, reason) => {
    const ctx = setup({ discount });
    const err = await errorOf(
      ctx.service.create(create({ planId: PLAN_ID, discountCode: 'MA' }), STAFF_A),
    );

    expect(err.getStatus()).toBe(422);
    expect(err.code).toBe(ErrorCode.DISCOUNT_INVALID);
    expect(err.details).toEqual({ reason });
    expect(err.message).toBe(DISCOUNT_REJECT_REASON_LABELS[reason]);
    expect(ctx.tx.order.create).not.toHaveBeenCalled();
    expect(ctx.audit.log).not.toHaveBeenCalled();
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it('rejects a code limited to plans for an order without a plan', async () => {
    const ctx = setup({ discount: discountRow({ planIds: [PLAN_ID] }) });
    const err = await errorOf(
      ctx.service.create(
        create({ durationValue: 15, durationUnit: 'DAY', listPrice: 120_000, discountCode: 'MA' }),
        STAFF_A,
      ),
    );

    expect(err.details).toEqual({ reason: DiscountRejectReason.PLAN_NOT_APPLICABLE });
  });

  it('answers 404 for a customer out of scope before checking the plan', async () => {
    const ctx = setup({ customer: null });
    const err = await errorOf(ctx.service.create(create({ planId: PLAN_ID }), STAFF_A));

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(ctx.tx.plan.findFirst).not.toHaveBeenCalled();
    expect(ctx.tx.order.create).not.toHaveBeenCalled();
  });

  it('takes the configured prefix and draws again when the first code is taken (TCCN 3)', async () => {
    const ctx = setup({
      prefix: 'GH',
      suffixes: ['AAAAAA', 'BBBBBB'],
      takenCodes: ['GHAAAAAA'],
    });
    const item = await ctx.service.create(create({ planId: PLAN_ID }), STAFF_A);

    expect(ctx.codes.suffix).toHaveBeenCalledTimes(2);
    expect(ctx.tx.order.findUnique).toHaveBeenCalledTimes(2);
    expect(ctx.tx.order.findUnique.mock.calls.map(([args]) => args.where.transferCode)).toEqual([
      'GHAAAAAA',
      'GHBBBBBB',
    ]);
    // Một khóa advisory cho mỗi mã thử, trong không gian khóa riêng của mã chuyển khoản.
    expect(ctx.tx.$executeRaw).toHaveBeenCalledTimes(2);
    const [strings, ns, code] = ctx.tx.$executeRaw.mock.calls[1] as unknown as [
      TemplateStringsArray,
      number,
      string,
    ];
    expect(strings.join('?')).toBe('SELECT pg_advisory_xact_lock(?::int4, hashtext(?))');
    expect([ns, code]).toEqual([TRANSFER_CODE_LOCK_NS, 'GHBBBBBB']);
    expect(createArgs(ctx.tx).data.transferCode).toBe('GHBBBBBB');
    expect(item.transferCode).toBe('GHBBBBBB');
  });

  it('fails after ten taken codes without creating', async () => {
    const ctx = setup({ suffixes: [], takenCodes: ['LICZZZZZZ'] });
    await expect(ctx.service.create(create({ planId: PLAN_ID }), STAFF_A)).rejects.toThrow(
      /10 lần/,
    );
    expect(ctx.tx.order.findUnique).toHaveBeenCalledTimes(10);
    expect(ctx.tx.order.create).not.toHaveBeenCalled();
  });

  it('audits ORDER_CREATE with the customer in the transaction', async () => {
    const ctx = setup();
    const item = await ctx.service.create(create({ planId: PLAN_ID }), STAFF_A);

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const [entry, db] = ctx.audit.log.mock.calls[0] as unknown as [
      Record<string, unknown>,
      unknown,
    ];
    expect(db).toBe(ctx.tx);
    expect(entry).toEqual({
      action: AuditAction.ORDER_CREATE,
      entityType: AuditEntityType.ORDER,
      entityId: ORDER_ID,
      customerId: CUSTOMER_ID,
      after: item,
    });
  });
});

describe('OrdersService.createForCustomer', () => {
  it('names the plan field with the prefix of the caller', async () => {
    const ctx = setup({ plan: null });
    const err = await errorOf(
      ctx.service.createForCustomer(
        ctx.tx as never,
        { id: CUSTOMER_ID, firstActivatedAt: null },
        { planId: PLAN_ID },
        STAFF_A,
        'order.',
      ),
    );

    expect(err.details).toEqual({
      fields: [{ field: 'order.planId', message: ORDER_PLAN_UNAVAILABLE_MESSAGE }],
    });
  });
});

describe('OrdersService.cancel', () => {
  it('answers 404 for a malformed id without touching the DB', async () => {
    const ctx = setup();
    const err = await errorOf(ctx.service.cancel('khong-phai-uuid', ADMIN));

    expect(err.getStatus()).toBe(404);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('locks the order, reads it in scope and cancels it at clock.now() by the caller', async () => {
    const ctx = setup();
    const item = await ctx.service.cancel(ORDER_ID.toUpperCase(), STAFF_A);

    const [strings, id] = ctx.tx.$queryRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      string,
    ];
    expect(strings.join('?')).toBe('SELECT "id" FROM "Order" WHERE "id" = ?::uuid FOR UPDATE');
    expect(id).toBe(ORDER_ID);
    expect(ctx.tx.order.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
          { id: ORDER_ID },
        ],
      },
      select: { id: true, customerId: true, status: true },
    });
    expect(ctx.tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ORDER_ID },
        data: { status: OrderStatus.CANCELLED, cancelledById: STAFF_A.id, cancelledAt: NOW },
      }),
    );
    expect(item).toMatchObject({
      status: 'CANCELLED',
      cancelledById: STAFF_A.id,
      cancelledAt: NOW.toISOString(),
    });
    expect(ctx.audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.ORDER_CANCEL,
        entityType: AuditEntityType.ORDER,
        entityId: ORDER_ID,
        customerId: CUSTOMER_ID,
        before: { status: OrderStatus.PENDING },
        after: { status: OrderStatus.CANCELLED, cancelledById: STAFF_A.id, cancelledAt: NOW },
      },
      ctx.tx,
    );
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it.each([OrderStatus.COMPLETED, OrderStatus.CANCELLED, OrderStatus.VOIDED])(
    'answers 409 ORDER_NOT_PENDING for a %s order without writing',
    async (status) => {
      const ctx = setup({ current: orderRow({ status }) });
      const err = await errorOf(ctx.service.cancel(ORDER_ID, ADMIN));

      expect(err.getStatus()).toBe(409);
      expect(err.code).toBe(ErrorCode.ORDER_NOT_PENDING);
      expect(ctx.tx.order.update).not.toHaveBeenCalled();
      expect(ctx.audit.log).not.toHaveBeenCalled();
    },
  );

  it('answers 404 for an order out of scope without writing', async () => {
    const ctx = setup({ current: null });
    const err = await errorOf(ctx.service.cancel(ORDER_ID, STAFF_A));

    expect(err.getStatus()).toBe(404);
    expect(ctx.tx.order.update).not.toHaveBeenCalled();
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });
});

/** Khách của đơn khi xác nhận: còn hạn tới 10/01/2027, đang dùng thử, đã sửa tay lên 5 máy. */
const CONFIRM_CUSTOMER = {
  expiresAt: EXPIRES_AT,
  isTrial: true,
  currentPlanId: null,
  maxDevices: 5,
  firstActivatedAt: new Date('2026-06-01T03:00:00.000Z'),
  fullName: 'Nguyễn Văn B',
  code: 'KH000123',
};
const PAYMENT = { amountReceived: 450_000, paymentMethod: 'BANK_TRANSFER' } as const;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function confirmSetup(overrides: Parameters<typeof setup>[0] = {}) {
  return setup({
    customer: CONFIRM_CUSTOMER,
    current: orderRow({ type: OrderType.RENEWAL, discountCodeId: DISCOUNT_ID }),
    ...overrides,
  });
}

function orderUpdate(tx: Setup['tx']): Record<string, unknown> {
  return (tx.order.update.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
}

function customerUpdate(tx: Setup['tx']): Record<string, unknown> {
  return (tx.customer.update.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0]
    .data;
}

describe('OrdersService.confirm', () => {
  it('answers 404 for a malformed id without touching the DB or storing the receipt', async () => {
    const ctx = confirmSetup();
    const err = await errorOf(
      ctx.service.confirm('khong-phai-uuid', PAYMENT, { buffer: PNG, size: PNG.length }, STAFF_A),
    );

    expect(err.getStatus()).toBe(404);
    expect(ctx.settings.get).not.toHaveBeenCalled();
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.storage.put).not.toHaveBeenCalled();
  });

  it('locks Order, then Customer, then counts the discount, then takes the receipt number', async () => {
    const ctx = confirmSetup();
    await ctx.service.confirm(ORDER_ID.toUpperCase(), PAYMENT, undefined, STAFF_A);

    expect(ctx.sqlOf()).toEqual([
      'SELECT "id" FROM "Order" WHERE "id" = ?::uuid FOR UPDATE',
      'SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE',
      'UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1 WHERE "id" = ?::uuid AND ("maxUses" IS NULL OR "usedCount" < "maxUses")',
      'INSERT INTO "Counter" ("key", "value") VALUES (?, 1) ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1 RETURNING "value"',
    ]);
    const [, orderId] = ctx.tx.$queryRaw.mock.calls[0] as unknown as [unknown, string];
    expect(orderId).toBe(ORDER_ID);
    const [, discountId] = ctx.tx.$executeRaw.mock.calls[0] as unknown as [unknown, string];
    expect(discountId).toBe(DISCOUNT_ID);
    // Đơn và khách đọc lại trong phạm vi sau khi khóa.
    expect(ctx.tx.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
            { id: ORDER_ID },
          ],
        },
      }),
    );
    expect(ctx.tx.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
      }),
    );
    expect(ctx.tx.order.findFirst.mock.invocationCallOrder[0]).toBeGreaterThan(
      ctx.tx.$queryRaw.mock.invocationCallOrder[0]!,
    );
  });

  it('completes the order and renews the customer from its current expiry (TCCN 1)', async () => {
    const ctx = confirmSetup();
    const item = await ctx.service.confirm(
      ORDER_ID,
      { ...PAYMENT, paidAt: '2027-01-08T02:00:00.000Z' },
      undefined,
      STAFF_A,
    );

    expect(customerUpdate(ctx.tx)).toEqual({
      expiresAt: new Date('2027-02-10T16:59:59.000Z'),
      firstActivatedAt: CONFIRM_CUSTOMER.firstActivatedAt,
      isTrial: false,
      currentPlanId: PLAN_ID,
      maxDevices: 5,
    });
    expect(orderUpdate(ctx.tx)).toEqual({
      status: OrderStatus.COMPLETED,
      amountReceived: 450_000,
      paidAt: new Date('2027-01-08T02:00:00.000Z'),
      paymentMethod: 'BANK_TRANSFER',
      receiptImageKey: null,
      receiptNo: 'PT-202701-0001',
      prevExpiresAt: EXPIRES_AT,
      newExpiresAt: new Date('2027-02-10T16:59:59.000Z'),
      prevState: {
        expiresAt: EXPIRES_AT.toISOString(),
        isTrial: true,
        currentPlanId: null,
        maxDevices: 5,
        firstActivatedAt: '2026-06-01T03:00:00.000Z',
      },
      creditedToId: STAFF_A.id,
      commissionRate: 10,
      confirmedById: STAFF_A.id,
    });
    expect(item).toMatchObject({
      status: 'COMPLETED',
      paidAt: '2027-01-08T02:00:00.000Z',
      prevExpiresAt: '2027-01-10T16:59:59.000Z',
      newExpiresAt: '2027-02-10T16:59:59.000Z',
      receiptNo: 'PT-202701-0001',
      commissionRate: 10,
    });
    expect(ctx.tx.adminUser.findUnique).toHaveBeenCalledWith({
      where: { id: STAFF_A.id },
      select: { commissionRate: true },
    });
    const [strings, key] = ctx.tx.$queryRaw.mock.calls[2] as unknown as [unknown, string];
    expect(strings).toBeDefined();
    expect(key).toBe('receipt:202701');
  });

  it('pays now when paidAt is absent or null, and sets firstActivatedAt for a new customer', async () => {
    const ctx = confirmSetup({
      customer: { ...CONFIRM_CUSTOMER, expiresAt: null, firstActivatedAt: null, isTrial: false },
    });
    await ctx.service.confirm(ORDER_ID, { ...PAYMENT, paidAt: null }, undefined, ADMIN);

    expect(orderUpdate(ctx.tx)).toMatchObject({ paidAt: NOW, prevExpiresAt: null });
    expect(customerUpdate(ctx.tx)).toMatchObject({
      // Chưa kích hoạt: cộng từ hôm nay (08/01) theo giờ VN.
      expiresAt: new Date('2027-02-08T16:59:59.000Z'),
      firstActivatedAt: NOW,
    });
  });

  it('credits the creator of the order with its rate when an ADMIN confirms, without notifying', async () => {
    const ctx = confirmSetup({ commissionRate: 12.5 });
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, ADMIN);

    expect(orderUpdate(ctx.tx)).toMatchObject({
      creditedToId: STAFF_A.id,
      commissionRate: 12.5,
      confirmedById: ADMIN.id,
    });
    expect(ctx.tx.adminUser.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: STAFF_A.id } }),
    );
    expect(ctx.notifications.create).not.toHaveBeenCalled();
    expect(ctx.tx.adminUser.findMany).not.toHaveBeenCalled();
    // Không có thông báo nào: publish nhận danh sách rỗng (không phát gì).
    expect(ctx.notifications.publish).toHaveBeenCalledWith([]);
  });

  it('takes a 0 rate when the credited user is gone', async () => {
    const ctx = confirmSetup();
    ctx.tx.adminUser.findUnique.mockResolvedValueOnce(null as never);
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);
    expect(orderUpdate(ctx.tx).commissionRate).toBe(0);
  });

  it('notifies every active ADMIN once when a STAFF confirms (FR-94)', async () => {
    const other = '6f1c0000-0000-4000-8000-0000000000ae';
    const ctx = confirmSetup({ admins: [{ id: ADMIN.id }, { id: other }] });
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);

    expect(ctx.tx.adminUser.findMany).toHaveBeenCalledWith({
      where: { role: 'ADMIN', isActive: true, deletedAt: null },
      select: { id: true },
    });
    const body =
      'Nhân viên A đã xác nhận thu 450.000 ₫ của khách Nguyễn Văn B (KH000123), đơn LIC7K2Q9M.';
    // Ghi qua đường ghi dùng chung, trong transaction (bỏ dòng trùng ở NotificationsService.create).
    expect(ctx.notifications.create).toHaveBeenCalledTimes(1);
    expect(ctx.notifications.create).toHaveBeenCalledWith(
      ctx.tx,
      [ADMIN.id, other].map((recipientId) => ({
        recipientId,
        type: 'ORDER_COMPLETED_BY_STAFF',
        customerId: CUSTOMER_ID,
        orderId: ORDER_ID,
        title: ORDER_COMPLETED_BY_STAFF_TITLE,
        body,
        dedupeKey: `ORDER_COMPLETED_BY_STAFF:${ORDER_ID}`,
      })),
    );
    expect(ORDER_COMPLETED_BY_STAFF_TITLE).toBe('Nhân viên xác nhận đã thu');
  });

  it('publishes the notifications just inserted after the transaction commits (Story 5.1)', async () => {
    const other = '6f1c0000-0000-4000-8000-0000000000ae';
    const ctx = confirmSetup({ admins: [{ id: ADMIN.id }, { id: other }] });
    const item = await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);

    expect(item.status).toBe('COMPLETED');
    expect(item).not.toHaveProperty('notifications');
    expect(ctx.notifications.publish).toHaveBeenCalledTimes(1);
    expect(ctx.notifications.publish).toHaveBeenCalledWith([
      { id: 'notification-1', recipientId: ADMIN.id },
      { id: 'notification-2', recipientId: other },
    ]);
    expect(ctx.events).toEqual(['commit', 'publish']);
  });

  it('publishes only the rows really inserted (a duplicate is skipped)', async () => {
    const ctx = confirmSetup();
    ctx.notifications.create.mockResolvedValueOnce([]);
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);

    expect(ctx.notifications.publish).toHaveBeenCalledWith([]);
  });

  it.each([
    ['ORDER_NOT_PENDING', { current: orderRow({ status: OrderStatus.COMPLETED }) }],
    ['RECEIPT_REQUIRED', { requireReceiptImage: true }],
    ['DISCOUNT_EXHAUSTED', { discountRows: 0 }],
  ])('publishes nothing when the transaction fails with %s', async (code, overrides) => {
    const ctx = confirmSetup(overrides);
    const err = await errorOf(ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A));

    expect(err.code).toBe(code);
    expect(ctx.notifications.publish).not.toHaveBeenCalled();
    expect(ctx.events).toEqual([]);
  });

  it('keeps the receipt image of the committed order when publishing fails', async () => {
    const ctx = confirmSetup();
    // publish thật không ném; nếu có ném thì ảnh của đơn đã commit vẫn không bị xóa.
    ctx.notifications.publish.mockRejectedValueOnce(new Error('socket down'));
    await expect(
      ctx.service.confirm(ORDER_ID, PAYMENT, { buffer: PNG, size: PNG.length }, STAFF_A),
    ).rejects.toThrow('socket down');
    expect(ctx.storage.put).toHaveBeenCalledTimes(1);
    expect(ctx.storage.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['a smaller plan keeps the higher device count', 2, 5],
    ['a bigger plan raises it', 10, 10],
  ])('takes the max of the devices: %s', async (_name, planMaxDevices, expected) => {
    const ctx = confirmSetup({ planMaxDevices });
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);
    expect(ctx.tx.plan.findUnique).toHaveBeenCalledWith({
      where: { id: PLAN_ID },
      select: { maxDevices: true },
    });
    expect(customerUpdate(ctx.tx).maxDevices).toBe(expected);
  });

  it('keeps the devices and clears the plan for a manual-duration order', async () => {
    const ctx = confirmSetup({
      current: orderRow({ planId: null, durationValue: 15, durationUnit: 'DAY' }),
    });
    await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);

    expect(ctx.tx.plan.findUnique).not.toHaveBeenCalled();
    expect(customerUpdate(ctx.tx)).toMatchObject({
      maxDevices: 5,
      currentPlanId: null,
      expiresAt: new Date('2027-01-25T16:59:59.000Z'),
    });
    // Không có mã giảm giá: không đụng DiscountCode.
    expect(ctx.tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('numbers receipts by the VN month of the confirmation, padded to 4 digits', async () => {
    // 01/01/2027 00:30 giờ VN, vẫn là 31/12/2026 theo UTC.
    const ctx = confirmSetup({ now: new Date('2026-12-31T17:30:00.000Z'), counter: 1 });
    const item = await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);

    const [, key] = ctx.tx.$queryRaw.mock.calls[2] as unknown as [unknown, string];
    expect(key).toBe('receipt:202701');
    expect(item.receiptNo).toBe('PT-202701-0001');

    const later = confirmSetup({ counter: 12345 });
    expect((await later.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A)).receiptNo).toBe(
      'PT-202701-12345',
    );
  });

  it('audits ORDER_CONFIRM with the customer before and after, in the transaction', async () => {
    const ctx = confirmSetup();
    const item = await ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A);
    // Nhật ký không lưu người được tính doanh số, tỉ lệ hoa hồng (tab Nhật ký mở cho STAFF, FR-106).
    const { creditedToId, commissionRate, ...audited } = item;
    expect([creditedToId, commissionRate]).toEqual([STAFF_A.id, 10]);

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const [entry, db] = ctx.audit.log.mock.calls[0] as unknown as [
      Record<string, unknown>,
      unknown,
    ];
    expect(db).toBe(ctx.tx);
    expect(entry).toEqual({
      action: AuditAction.ORDER_CONFIRM,
      entityType: AuditEntityType.ORDER,
      entityId: ORDER_ID,
      customerId: CUSTOMER_ID,
      before: {
        status: OrderStatus.PENDING,
        customer: {
          expiresAt: EXPIRES_AT.toISOString(),
          isTrial: true,
          currentPlanId: null,
          maxDevices: 5,
          firstActivatedAt: '2026-06-01T03:00:00.000Z',
        },
      },
      after: {
        ...audited,
        customer: {
          expiresAt: '2027-02-10T16:59:59.000Z',
          isTrial: false,
          currentPlanId: PLAN_ID,
          maxDevices: 5,
          firstActivatedAt: '2026-06-01T03:00:00.000Z',
        },
      },
    });
  });

  it('answers 400 on paidAt after today (VN) before locking anything', async () => {
    const ctx = confirmSetup();
    // 08/01/2027 23:59:59 và 23:59:59.999 giờ VN được; 09/01 00:00 giờ VN thì không.
    await ctx.service.confirm(
      ORDER_ID,
      { ...PAYMENT, paidAt: '2027-01-08T16:59:59.000Z' },
      undefined,
      STAFF_A,
    );
    await confirmSetup().service.confirm(
      ORDER_ID,
      { ...PAYMENT, paidAt: '2027-01-08T23:59:59.999+07:00' },
      undefined,
      STAFF_A,
    );
    // Không gửi ngày nhận trong giây cuối của ngày (VN): ngày nhận = bây giờ, vẫn là hôm nay.
    await confirmSetup({ now: new Date('2027-01-08T16:59:59.500Z') }).service.confirm(
      ORDER_ID,
      PAYMENT,
      undefined,
      STAFF_A,
    );
    const late = confirmSetup();
    const err = await errorOf(
      late.service.confirm(
        ORDER_ID,
        { ...PAYMENT, paidAt: '2027-01-09T00:00:00+07:00' },
        { buffer: PNG, size: PNG.length },
        STAFF_A,
      ),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual({
      fields: [{ field: 'paidAt', message: 'Ngày nhận không được sau hôm nay.' }],
    });
    expect(late.tx.$queryRaw).not.toHaveBeenCalled();
    expect(late.tx.order.update).not.toHaveBeenCalled();
    // Ảnh đã ghi trước transaction bị xóa.
    const [key] = late.storage.put.mock.calls[0] as unknown as [string];
    expect(late.storage.delete).toHaveBeenCalledWith(key);
  });

  it.each([OrderStatus.COMPLETED, OrderStatus.CANCELLED, OrderStatus.VOIDED])(
    'answers 409 ORDER_NOT_PENDING for a %s order before locking the customer',
    async (status) => {
      const ctx = confirmSetup({ current: orderRow({ status }) });
      const err = await errorOf(ctx.service.confirm(ORDER_ID, PAYMENT, undefined, ADMIN));

      expect(err.getStatus()).toBe(409);
      expect(err.code).toBe(ErrorCode.ORDER_NOT_PENDING);
      expect(ctx.tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(ctx.tx.order.update).not.toHaveBeenCalled();
      expect(ctx.audit.log).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['the order', { current: null }],
    ['the customer', { customer: null }],
  ])('answers 404 when %s is out of scope, writing nothing', async (_name, overrides) => {
    const ctx = confirmSetup(overrides);
    const err = await errorOf(ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A));

    expect(err.getStatus()).toBe(404);
    expect(ctx.tx.order.update).not.toHaveBeenCalled();
    expect(ctx.tx.$executeRaw).not.toHaveBeenCalled();
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it('answers 422 RECEIPT_REQUIRED without an image when required, writing nothing', async () => {
    const ctx = confirmSetup({ requireReceiptImage: true });
    const err = await errorOf(ctx.service.confirm(ORDER_ID, PAYMENT, undefined, STAFF_A));

    expect(err.getStatus()).toBe(422);
    expect(err.code).toBe(ErrorCode.RECEIPT_REQUIRED);
    expect(ctx.tx.$executeRaw).not.toHaveBeenCalled();
    expect(ctx.tx.order.update).not.toHaveBeenCalled();
    expect(ctx.tx.customer.update).not.toHaveBeenCalled();
  });

  it('stores a required receipt image and keeps its key on the order', async () => {
    const ctx = confirmSetup({ requireReceiptImage: true });
    await ctx.service.confirm(ORDER_ID, PAYMENT, { buffer: PNG, size: PNG.length }, STAFF_A);

    const [key] = ctx.storage.put.mock.calls[0] as unknown as [string];
    expect(key).toMatch(/^receipts\/.+\.png$/);
    expect(orderUpdate(ctx.tx).receiptImageKey).toBe(key);
    expect(ctx.storage.delete).not.toHaveBeenCalled();
  });

  it('answers 422 DISCOUNT_EXHAUSTED when the code has no use left, and deletes the image', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const ctx = confirmSetup({ discountRows: 0 });
    const err = await errorOf(
      ctx.service.confirm(ORDER_ID, PAYMENT, { buffer: PNG, size: PNG.length }, STAFF_A),
    );

    expect(err.getStatus()).toBe(422);
    expect(err.code).toBe(ErrorCode.DISCOUNT_EXHAUSTED);
    expect(ctx.tx.order.update).not.toHaveBeenCalled();
    expect(ctx.tx.customer.update).not.toHaveBeenCalled();
    expect(ctx.storage.delete).toHaveBeenCalledTimes(1);
  });
});

/** 10/02/2027 23:59:59 giờ VN: hạn sau đơn hoàn tất mới nhất (Đ2), bằng hạn hiện tại của khách. */
const FEB_10_END = new Date('2027-02-10T16:59:59.000Z');
/** Khách trước khi xác nhận Đ2 (`prevState`): hạn 10/01, đang dùng thử, chưa có gói. */
const PREV_STATE = {
  expiresAt: EXPIRES_AT.toISOString(),
  isTrial: true,
  currentPlanId: null,
  maxDevices: 3,
  firstActivatedAt: '2026-06-01T03:00:00.000Z',
};
/** Khách sau khi xác nhận Đ2. */
const VOID_CUSTOMER = {
  expiresAt: FEB_10_END,
  isTrial: false,
  currentPlanId: PLAN_ID,
  maxDevices: 5,
  firstActivatedAt: new Date('2026-06-01T03:00:00.000Z'),
};
const VOID_INPUT = { reason: 'Khách hoàn tiền' };

/** Đơn hoàn tất mới nhất của khách (`newExpiresAt` bằng hạn của khách), có mã giảm giá. */
function completedRow(overrides: Record<string, unknown> = {}) {
  return orderRow({
    type: OrderType.RENEWAL,
    status: OrderStatus.COMPLETED,
    discountCodeId: DISCOUNT_ID,
    discountAmount: 50_000,
    amountDue: 450_000,
    amountReceived: 450_000,
    paymentMethod: 'BANK_TRANSFER',
    paidAt: NOW,
    receiptNo: 'PT-202701-0001',
    prevExpiresAt: EXPIRES_AT,
    newExpiresAt: FEB_10_END,
    prevState: PREV_STATE,
    confirmedById: STAFF_A.id,
    creditedToId: STAFF_A.id,
    commissionRate: 10,
    ...overrides,
  });
}

function voidSetup(overrides: Parameters<typeof setup>[0] = {}) {
  return setup({ customer: VOID_CUSTOMER, current: completedRow(), ...overrides });
}

/** Không có lệnh ghi nào: khách, mã giảm giá, đơn, nhật ký. */
function expectNothingWritten(ctx: Setup): void {
  expectNoCustomerOrDiscountWrite(ctx);
  expect(ctx.tx.$executeRaw).not.toHaveBeenCalled();
  expect(ctx.tx.order.update).not.toHaveBeenCalled();
  expect(ctx.audit.log).not.toHaveBeenCalled();
}

describe('OrdersService.void (Story 2.11)', () => {
  it('answers 404 for a malformed id without touching the DB', async () => {
    const ctx = voidSetup();
    const err = await errorOf(ctx.service.void('khong-phai-uuid', VOID_INPUT, ADMIN));

    expect(err.getStatus()).toBe(404);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('locks Order, then Customer, then gives the discount use back, reading each in scope after its lock', async () => {
    const ctx = voidSetup();
    await ctx.service.void(ORDER_ID.toUpperCase(), VOID_INPUT, ADMIN);

    expect(ctx.sqlOf()).toEqual([
      'SELECT "id" FROM "Order" WHERE "id" = ?::uuid FOR UPDATE',
      'SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE',
      'UPDATE "DiscountCode" SET "usedCount" = "usedCount" - 1 WHERE "id" = ?::uuid AND "usedCount" > 0',
    ]);
    const [, orderId] = ctx.tx.$queryRaw.mock.calls[0] as unknown as [unknown, string];
    expect(orderId).toBe(ORDER_ID);
    const [, customerId] = ctx.tx.$queryRaw.mock.calls[1] as unknown as [unknown, string];
    expect(customerId).toBe(CUSTOMER_ID);
    const [, discountId] = ctx.tx.$executeRaw.mock.calls[0] as unknown as [unknown, string];
    expect(discountId).toBe(DISCOUNT_ID);
    expect(ctx.tx.order.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ customer: { AND: [{ deletedAt: null }, {}] } }, { id: ORDER_ID }] },
      select: {
        id: true,
        customerId: true,
        status: true,
        newExpiresAt: true,
        prevState: true,
        discountCodeId: true,
        receiptNo: true,
      },
    });
    expect(ctx.tx.customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null }, { id: CUSTOMER_ID }] },
      select: {
        expiresAt: true,
        isTrial: true,
        currentPlanId: true,
        maxDevices: true,
        firstActivatedAt: true,
      },
    });
    expect(ctx.tx.order.findFirst.mock.invocationCallOrder[0]).toBeGreaterThan(
      ctx.tx.$queryRaw.mock.invocationCallOrder[0]!,
    );
    expect(ctx.tx.customer.findFirst.mock.invocationCallOrder[0]).toBeGreaterThan(
      ctx.tx.$queryRaw.mock.invocationCallOrder[1]!,
    );
    // Lượt mã trả lại trước khi ghi khách và đơn.
    expect(ctx.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.customerWrites.update.mock.invocationCallOrder[0]!,
    );
  });

  it('restores the five fields of prevState and voids the order at clock.now(), keeping the receipt (TCCN 4)', async () => {
    const ctx = voidSetup();
    const item = await ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN);

    expect(ctx.customerWrites.update).toHaveBeenCalledTimes(1);
    expect(ctx.customerWrites.update).toHaveBeenCalledWith({
      where: { id: CUSTOMER_ID },
      data: {
        expiresAt: EXPIRES_AT,
        isTrial: true,
        currentPlanId: null,
        maxDevices: 3,
        firstActivatedAt: new Date('2026-06-01T03:00:00.000Z'),
      },
      select: { id: true },
    });
    expect(ctx.tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ORDER_ID },
        data: {
          status: OrderStatus.VOIDED,
          voidedById: ADMIN.id,
          voidedAt: NOW,
          voidReason: 'Khách hoàn tiền',
        },
      }),
    );
    expect(item).toMatchObject({
      id: ORDER_ID,
      status: 'VOIDED',
      voidedById: ADMIN.id,
      voidedAt: NOW.toISOString(),
      voidReason: 'Khách hoàn tiền',
      receiptNo: 'PT-202701-0001',
      amountReceived: 450_000,
      prevExpiresAt: EXPIRES_AT.toISOString(),
      newExpiresAt: FEB_10_END.toISOString(),
      confirmedById: STAFF_A.id,
    });
  });

  it('brings a customer activated by the order back to never activated, with no expiry', async () => {
    const ctx = voidSetup({
      current: completedRow({
        discountCodeId: null,
        prevState: {
          expiresAt: null,
          isTrial: false,
          currentPlanId: null,
          maxDevices: 1,
          firstActivatedAt: null,
        },
      }),
    });
    await ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN);

    expect(ctx.customerWrites.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          expiresAt: null,
          isTrial: false,
          currentPlanId: null,
          maxDevices: 1,
          firstActivatedAt: null,
        },
      }),
    );
    // Đơn không có mã: không đụng DiscountCode.
    expect(ctx.tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('audits ORDER_VOID with the customer before and after, without credit or commission', async () => {
    const ctx = voidSetup();
    await ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN);

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const [entry, db] = ctx.audit.log.mock.calls[0] as unknown as [
      Record<string, unknown>,
      unknown,
    ];
    expect(db).toBe(ctx.tx);
    expect(entry).toEqual({
      action: AuditAction.ORDER_VOID,
      entityType: AuditEntityType.ORDER,
      entityId: ORDER_ID,
      customerId: CUSTOMER_ID,
      before: {
        status: OrderStatus.COMPLETED,
        customer: {
          expiresAt: FEB_10_END.toISOString(),
          isTrial: false,
          currentPlanId: PLAN_ID,
          maxDevices: 5,
          firstActivatedAt: '2026-06-01T03:00:00.000Z',
        },
      },
      after: {
        status: OrderStatus.VOIDED,
        voidedById: ADMIN.id,
        voidedAt: NOW,
        voidReason: 'Khách hoàn tiền',
        customer: PREV_STATE,
      },
    });
    const json = JSON.stringify(entry);
    expect(json).not.toContain('creditedToId');
    expect(json).not.toContain('commissionRate');
  });

  it.each([OrderStatus.PENDING, OrderStatus.CANCELLED, OrderStatus.VOIDED])(
    'answers 409 VOID_NOT_LATEST for a %s order before locking the customer',
    async (status) => {
      const ctx = voidSetup({ current: completedRow({ status }) });
      const err = await errorOf(ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN));

      expect(err.getStatus()).toBe(409);
      expect(err.code).toBe(ErrorCode.VOID_NOT_LATEST);
      expect(ctx.tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(ctx.tx.customer.findFirst).not.toHaveBeenCalled();
      expectNothingWritten(ctx);
    },
  );

  it.each([
    [
      'an earlier order (a later one moved the expiry)',
      { expiresAt: new Date('2027-03-10T16:59:59.000Z') },
    ],
    [
      'a customer whose expiry was set by hand on the same day',
      { expiresAt: new Date('2027-02-10T16:59:58.000Z') },
    ],
    ['a customer with no expiry', { expiresAt: null }],
  ])('answers 409 VOID_NOT_LATEST for %s, writing nothing', async (_name, patch) => {
    const ctx = voidSetup({ customer: { ...VOID_CUSTOMER, ...patch } });
    const err = await errorOf(ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.VOID_NOT_LATEST);
    expect(ctx.tx.$queryRaw).toHaveBeenCalledTimes(2);
    expectNothingWritten(ctx);
  });

  it.each([
    ['later in the same month', 'PT-202701-0002'],
    ['in a later month', 'PT-202702-0001'],
    ['with a five-digit number', 'PT-202701-10000'],
  ])(
    'answers 409 VOID_NOT_LATEST when another completed order with the same expiry was confirmed %s',
    async (_name, receiptNo) => {
      const ctx = voidSetup({
        otherCompleted: [{ receiptNo: 'PT-202612-0007' }, { receiptNo }],
      });
      const err = await errorOf(ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN));

      expect(err.getStatus()).toBe(409);
      expect(err.code).toBe(ErrorCode.VOID_NOT_LATEST);
      expect(ctx.tx.order.findMany).toHaveBeenCalledWith({
        where: { customerId: CUSTOMER_ID, status: OrderStatus.COMPLETED, id: { not: ORDER_ID } },
        select: { receiptNo: true },
      });
      // Đọc các đơn khác sau khi đã khóa khách.
      expect(ctx.tx.order.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(
        ctx.tx.$queryRaw.mock.invocationCallOrder[1]!,
      );
      expectNothingWritten(ctx);
    },
  );

  it('voids when every other completed order was confirmed before it', async () => {
    const ctx = voidSetup({
      current: completedRow({ receiptNo: 'PT-202701-0010' }),
      otherCompleted: [{ receiptNo: 'PT-202612-9999' }, { receiptNo: 'PT-202701-0009' }],
    });
    const item = await ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN);

    expect(item.status).toBe('VOIDED');
    expect(ctx.customerWrites.update).toHaveBeenCalledTimes(1);
  });

  it('answers 409 VOID_NOT_LATEST for a completed order without newExpiresAt', async () => {
    const ctx = voidSetup({ current: completedRow({ newExpiresAt: null }) });
    const err = await errorOf(ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN));

    expect(err.code).toBe(ErrorCode.VOID_NOT_LATEST);
    expectNothingWritten(ctx);
  });

  it.each([
    ['the order', { current: null }],
    ['the customer', { customer: null }],
  ])(
    'answers 404 when %s is out of scope or deleted, writing nothing',
    async (_name, overrides) => {
      const ctx = voidSetup(overrides);
      const err = await errorOf(ctx.service.void(ORDER_ID, VOID_INPUT, STAFF_A));

      expect(err.getStatus()).toBe(404);
      expectNothingWritten(ctx);
    },
  );

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', [PREV_STATE]],
    ['missing a field', { ...PREV_STATE, maxDevices: undefined }],
    ['a device count as text', { ...PREV_STATE, maxDevices: '3' }],
    ['a broken date', { ...PREV_STATE, expiresAt: 'hôm qua' }],
    ['a trial flag as text', { ...PREV_STATE, isTrial: 'true' }],
    ['a numeric plan id', { ...PREV_STATE, currentPlanId: 7 }],
  ])('fails without writing for a prevState that is %s', async (_name, prevState) => {
    const ctx = voidSetup({ current: completedRow({ prevState }) });
    const err = await ctx.service.void(ORDER_ID, VOID_INPUT, ADMIN).then(
      () => null,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(AppException);
    expectNothingWritten(ctx);
  });
});

describe('OrdersService.create with confirm', () => {
  it('creates then confirms the order in one transaction, naming payment fields with payment.', async () => {
    const ctx = confirmSetup({ current: orderRow({ type: OrderType.RENEWAL }) });
    const createForCustomer = jest.spyOn(ctx.service, 'createForCustomer');
    const confirmInTx = jest.spyOn(ctx.service, 'confirmInTx');

    const item = await ctx.service.create(create({ planId: PLAN_ID, payment: PAYMENT }), STAFF_A, {
      confirm: true,
    });

    expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(createForCustomer).toHaveBeenCalledWith(
      ctx.tx,
      CONFIRM_CUSTOMER,
      expect.not.objectContaining({ payment: expect.anything() }),
      STAFF_A,
    );
    expect(confirmInTx).toHaveBeenCalledWith(ctx.tx, ORDER_ID, {
      payment: PAYMENT,
      receiptKey: null,
      requireReceipt: false,
      user: STAFF_A,
      fieldPrefix: 'payment.',
    });
    expect(item.status).toBe('COMPLETED');
    // Trả đơn (không phải kết quả của confirmInTx) và đẩy thông báo sau commit.
    expect(item).not.toHaveProperty('notifications');
    expect(ctx.notifications.publish).toHaveBeenCalledWith([
      { id: 'notification-1', recipientId: ADMIN.id },
    ]);
    expect(ctx.events).toEqual(['commit', 'publish']);
    const err = await errorOf(
      confirmSetup().service.create(
        create({ planId: PLAN_ID, payment: { ...PAYMENT, paidAt: '2027-01-10T00:00:00.000Z' } }),
        STAFF_A,
        { confirm: true },
      ),
    );
    expect(err.details).toEqual({
      fields: [{ field: 'payment.paidAt', message: 'Ngày nhận không được sau hôm nay.' }],
    });
  });

  it('answers 400 on payment for confirm without payment, before touching the DB', async () => {
    const ctx = confirmSetup();
    const err = await errorOf(
      ctx.service.create(create({ planId: PLAN_ID }), STAFF_A, {
        confirm: true,
        receiptImage: { buffer: PNG, size: PNG.length },
      }),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual({
      fields: [{ field: 'payment', message: 'Nhập thông tin đã thu.' }],
    });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.storage.put).not.toHaveBeenCalled();
  });

  it('answers 400 on payment and receiptImage when sent without confirm', async () => {
    const ctx = confirmSetup();
    const err = await errorOf(
      ctx.service.create(create({ planId: PLAN_ID, payment: PAYMENT }), STAFF_A, {
        receiptImage: { buffer: PNG, size: PNG.length },
      }),
    );

    expect(err.details).toEqual({
      fields: [
        { field: 'payment', message: 'Chỉ gửi thông tin đã thu khi xác nhận ngay.' },
        { field: 'receiptImage', message: 'Chỉ gửi ảnh biên lai khi xác nhận đã thu.' },
      ],
    });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.storage.put).not.toHaveBeenCalled();
  });
});

describe('OrdersService.confirmPreview', () => {
  function previewSetup(
    order: Record<string, unknown> | null,
    customer: unknown = CONFIRM_CUSTOMER,
  ) {
    const ctx = setup();
    const prisma = ctx.prisma as unknown as {
      order: { findFirst: jest.Mock };
      customer: { findFirst: jest.Mock };
    };
    prisma.order.findFirst.mockResolvedValue(order);
    prisma.customer.findFirst.mockResolvedValue(
      customer === null ? null : { id: CUSTOMER_ID, ...(customer as object) },
    );
    return ctx;
  }

  it('summarizes the pending order with the expiry before and after confirming now, writing nothing', async () => {
    const ctx = previewSetup(orderRow({ discountAmount: 50_000, amountDue: 450_000 }));
    const preview = await ctx.service.confirmPreview(ORDER_ID, STAFF_A);

    expect(preview).toEqual({
      orderId: ORDER_ID,
      transferCode: 'LIC7K2Q9M',
      type: 'NEW',
      customer: { id: CUSTOMER_ID, code: 'KH000123', fullName: 'Nguyễn Văn B' },
      planName: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: 'MONTH',
      listPrice: 500_000,
      discountAmount: 50_000,
      amountDue: 450_000,
      prevExpiresAt: '2027-01-10T16:59:59.000Z',
      newExpiresAt: '2027-02-10T16:59:59.000Z',
    });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.tx.order.update).not.toHaveBeenCalled();
    expectNoCustomerOrDiscountWrite(ctx);
  });

  it('has no plan name for a manual order and no previous expiry for a new customer', async () => {
    const ctx = previewSetup(orderRow({ planId: null, durationValue: 15, durationUnit: 'DAY' }), {
      ...CONFIRM_CUSTOMER,
      expiresAt: null,
    });
    const preview = await ctx.service.confirmPreview(ORDER_ID, ADMIN);
    expect(preview).toMatchObject({
      planName: null,
      prevExpiresAt: null,
      newExpiresAt: '2027-01-23T16:59:59.000Z',
    });
    expect(ctx.tx.plan.findUnique).not.toHaveBeenCalled();
  });

  it('answers 409 for an order no longer pending and 404 out of scope or malformed', async () => {
    const done = previewSetup(orderRow({ status: OrderStatus.COMPLETED }));
    expect((await errorOf(done.service.confirmPreview(ORDER_ID, ADMIN))).code).toBe(
      ErrorCode.ORDER_NOT_PENDING,
    );
    const missing = previewSetup(null);
    expect((await errorOf(missing.service.confirmPreview(ORDER_ID, STAFF_A))).getStatus()).toBe(
      404,
    );
    expect((await errorOf(missing.service.confirmPreview('x', STAFF_A))).getStatus()).toBe(404);
    const noCustomer = previewSetup(orderRow(), null);
    expect((await errorOf(noCustomer.service.confirmPreview(ORDER_ID, STAFF_A))).getStatus()).toBe(
      404,
    );
  });
});
