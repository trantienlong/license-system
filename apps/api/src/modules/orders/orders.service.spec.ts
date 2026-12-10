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
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import { OrdersService, TRANSFER_CODE_LOCK_NS } from './orders.service';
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
} = {}) {
  const customerWrites = writes();
  const discountWrites = writes();
  const tx = {
    $queryRaw: jest.fn(() => Promise.resolve([])),
    $executeRaw: jest.fn(() => Promise.resolve(1)),
    plan: { findFirst: jest.fn(() => Promise.resolve(plan)) },
    discountCode: { findFirst: jest.fn(() => Promise.resolve(discount)), ...discountWrites },
    customer: { findFirst: jest.fn(() => Promise.resolve(customer)), ...customerWrites },
    order: {
      findUnique: jest.fn((args: { where: { transferCode: string } }) =>
        Promise.resolve(takenCodes.includes(args.where.transferCode) ? { id: 'other' } : null),
      ),
      findFirst: jest.fn(() => Promise.resolve(current)),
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
  const prisma = {
    plan: tx.plan,
    discountCode: tx.discountCode,
    customer: { findFirst: jest.fn(() => Promise.resolve(quoteCustomer)), ...customerWrites },
    order: tx.order,
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const audit = { log: jest.fn(() => Promise.resolve()) };
  const settings = {
    get: jest.fn(() =>
      Promise.resolve({ ...SETTING_DEFAULTS.license, transferCodePrefix: prefix }),
    ),
  };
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
    { now: () => NOW },
  );
  return { service, prisma, tx, audit, settings, codes, customerWrites, discountWrites };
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
