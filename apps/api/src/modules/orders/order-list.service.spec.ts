import {
  type AdminMe,
  AdminRole,
  ErrorCode,
  type OrderListQuery,
  orderListQuerySchema,
} from '@license-system/shared';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { OrderListService, orderListFilters } from './order-list.service';
import type { ReceiptImageService } from './receipt-image.service';

const ADMIN: AdminMe = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'admin',
  fullName: 'Quản trị',
  role: AdminRole.ADMIN,
  mustChangePassword: false,
};
const STAFF_A: AdminMe = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'a',
  fullName: 'Nhân viên A',
  role: AdminRole.STAFF,
  mustChangePassword: false,
};
const STAFF_B_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_ID = '55555555-5555-4555-8555-555555555555';
const PLAN_ID = '66666666-6666-4666-8666-666666666666';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/** Phạm vi của STAFF A: khách chưa xóa mềm, do A phụ trách. */
const STAFF_A_SCOPE = { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] };
/** Phạm vi của ADMIN: mọi khách chưa xóa mềm. */
const ADMIN_SCOPE = { AND: [{ deletedAt: null }, {}] };

function query(input: Record<string, unknown> = {}): OrderListQuery {
  return orderListQuerySchema.parse(input);
}

/** Một dòng như Prisma trả với `LIST_SELECT`. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    customerId: CUSTOMER_ID,
    transferCode: 'LIC7K2Q9M',
    type: 'RENEWAL',
    status: 'COMPLETED',
    planId: PLAN_ID,
    durationValue: 1,
    durationUnit: 'MONTH',
    listPrice: 500_000,
    discountCodeId: '77777777-7777-4777-8777-777777777777',
    discountAmount: 50_000,
    amountDue: 450_000,
    note: null,
    createdById: STAFF_A.id,
    createdAt: new Date('2027-01-08T05:00:00.000Z'),
    cancelledById: null,
    cancelledAt: null,
    amountReceived: 450_000,
    paymentMethod: 'BANK_TRANSFER',
    paidAt: new Date('2027-01-08T05:30:00.000Z'),
    receiptNo: 'PT-202701-0001',
    prevExpiresAt: new Date('2027-01-10T16:59:59.000Z'),
    newExpiresAt: new Date('2027-02-10T16:59:59.000Z'),
    confirmedById: ADMIN.id,
    creditedToId: STAFF_B_ID,
    commissionRate: new Prisma.Decimal('10.5'),
    voidedById: null,
    voidedAt: null,
    voidReason: null,
    receiptImageKey: 'receipts/a.png',
    customer: { id: CUSTOMER_ID, code: 'KH000123', fullName: 'Nguyễn Văn B' },
    plan: { name: 'Gói 1 tháng' },
    ...overrides,
  };
}

const PEOPLE = [
  { id: STAFF_A.id, fullName: 'Nhân viên A' },
  { id: ADMIN.id, fullName: 'Quản trị' },
];

function setup(
  options: {
    rows?: ReturnType<typeof row>[];
    total?: number;
    customer?: object | null;
    order?: object | null;
    image?: { data: Buffer; contentType: string } | null;
  } = {},
) {
  const rows = options.rows ?? [row()];
  const order = {
    count: jest.fn().mockResolvedValue(options.total ?? rows.length),
    findMany: jest.fn().mockResolvedValue(rows),
    findFirst: jest
      .fn()
      .mockResolvedValue(options.order === undefined ? (rows[0] ?? null) : options.order),
  };
  const customer = {
    findFirst: jest
      .fn()
      .mockResolvedValue(options.customer === undefined ? { id: CUSTOMER_ID } : options.customer),
  };
  const adminUser = { findMany: jest.fn().mockResolvedValue(PEOPLE) };
  const prisma = {
    order,
    customer,
    adminUser,
    $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
  } as unknown as PrismaService;
  const receipts = {
    read: jest.fn().mockResolvedValue(options.image === undefined ? null : options.image),
  };
  const exported = exportStub();
  const service = new OrderListService(
    prisma,
    new CustomerScopeService(prisma),
    receipts as unknown as ReceiptImageService,
    exported.exports,
  );
  return { service, order, customer, adminUser, receipts, exported };
}

async function notFoundOf(promise: Promise<unknown>): Promise<void> {
  const err = await promise.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AppException);
  expect((err as AppException).getStatus()).toBe(404);
  expect((err as AppException).code).toBe(ErrorCode.NOT_FOUND);
}

describe('orderListFilters', () => {
  it('has no condition without filters', () => {
    expect(orderListFilters(query(), ADMIN)).toEqual([]);
  });

  it('filters by status, plan and creator for ADMIN', () => {
    expect(
      orderListFilters(
        query({ status: 'PENDING', planId: PLAN_ID, createdById: STAFF_B_ID }),
        ADMIN,
      ),
    ).toEqual([{ status: 'PENDING' }, { planId: PLAN_ID }, { createdById: STAFF_B_ID }]);
  });

  it('ignores the creator filter for STAFF, keeping the others', () => {
    expect(
      orderListFilters(query({ status: 'COMPLETED', createdById: STAFF_B_ID }), STAFF_A),
    ).toEqual([{ status: 'COMPLETED' }]);
  });

  it('turns VN days into [00:00 VN of from, 00:00 VN of the day after to) on createdAt', () => {
    expect(orderListFilters(query({ from: '2027-01-09', to: '2027-01-09' }), ADMIN)).toEqual([
      {
        createdAt: {
          gte: new Date('2027-01-08T17:00:00.000Z'),
          lt: new Date('2027-01-09T17:00:00.000Z'),
        },
      },
    ]);
  });

  it('compares paidAt when dateField is paidAt, keeping an open end open', () => {
    expect(orderListFilters(query({ dateField: 'paidAt', from: '2027-01-01' }), ADMIN)).toEqual([
      { paidAt: { gte: new Date('2026-12-31T17:00:00.000Z') } },
    ]);
    expect(orderListFilters(query({ dateField: 'paidAt', to: '2026-12-31' }), ADMIN)).toEqual([
      { paidAt: { lt: new Date('2026-12-31T17:00:00.000Z') } },
    ]);
  });

  it('ignores dateField alone, without a date', () => {
    expect(orderListFilters(query({ dateField: 'paidAt' }), ADMIN)).toEqual([]);
  });
});

describe('OrderListService.list', () => {
  it('pages the orders in scope that match every filter, newest first', async () => {
    const { service, order } = setup({ total: 42 });

    const result = await service.list(
      query({ page: '3', pageSize: '10', status: 'COMPLETED', planId: PLAN_ID }),
      ADMIN,
    );

    const where = {
      AND: [{ customer: ADMIN_SCOPE }, { AND: [{ status: 'COMPLETED' }, { planId: PLAN_ID }] }],
    };
    expect(order.count).toHaveBeenCalledWith({ where });
    expect(order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      }),
    );
    expect(result).toMatchObject({ total: 42, page: 3, pageSize: 10 });
    expect(result.items).toHaveLength(1);
  });

  it('keeps STAFF in their scope and drops their creator filter', async () => {
    const { service, order } = setup();

    await service.list(query({ createdById: STAFF_B_ID }), STAFF_A);

    expect(order.findMany.mock.calls[0]![0].where).toEqual({
      AND: [{ customer: STAFF_A_SCOPE }, { AND: [] }],
    });
  });

  it('builds each item: order fields, customer, plan name, people and image flag', async () => {
    const { service, adminUser } = setup();

    const { items } = await service.list(query(), ADMIN);

    expect(items[0]).toEqual({
      id: ORDER_ID,
      customerId: CUSTOMER_ID,
      transferCode: 'LIC7K2Q9M',
      type: 'RENEWAL',
      status: 'COMPLETED',
      planId: PLAN_ID,
      durationValue: 1,
      durationUnit: 'MONTH',
      listPrice: 500_000,
      discountCodeId: '77777777-7777-4777-8777-777777777777',
      discountAmount: 50_000,
      amountDue: 450_000,
      note: null,
      createdById: STAFF_A.id,
      createdAt: '2027-01-08T05:00:00.000Z',
      cancelledById: null,
      cancelledAt: null,
      amountReceived: 450_000,
      paymentMethod: 'BANK_TRANSFER',
      paidAt: '2027-01-08T05:30:00.000Z',
      receiptNo: 'PT-202701-0001',
      prevExpiresAt: '2027-01-10T16:59:59.000Z',
      newExpiresAt: '2027-02-10T16:59:59.000Z',
      confirmedById: ADMIN.id,
      creditedToId: STAFF_B_ID,
      commissionRate: 10.5,
      voidedById: null,
      voidedAt: null,
      voidReason: null,
      customer: { id: CUSTOMER_ID, code: 'KH000123', fullName: 'Nguyễn Văn B' },
      planName: 'Gói 1 tháng',
      createdBy: { id: STAFF_A.id, fullName: 'Nhân viên A' },
      confirmedBy: { id: ADMIN.id, fullName: 'Quản trị' },
      hasReceiptImage: true,
    });
    expect(items[0]).not.toHaveProperty('receiptImageKey');
    expect(items[0]).not.toHaveProperty('plan');
    // Một truy vấn tên cho cả trang, không lọc người dùng đã xóa mềm.
    expect(adminUser.findMany).toHaveBeenCalledTimes(1);
    expect(adminUser.findMany).toHaveBeenCalledWith({
      where: { id: { in: [STAFF_A.id, ADMIN.id] } },
      select: { id: true, fullName: true },
    });
  });

  it('reads each person once for the page and leaves unknown people and missing parts null', async () => {
    const { service, adminUser } = setup({
      rows: [
        row({ id: 'o1' }),
        row({
          id: 'o2',
          status: 'PENDING',
          planId: null,
          plan: null,
          confirmedById: null,
          receiptImageKey: null,
          createdById: STAFF_B_ID,
        }),
      ],
    });

    const { items } = await service.list(query(), ADMIN);

    expect(adminUser.findMany.mock.calls[0]![0].where.id.in).toEqual([
      STAFF_A.id,
      ADMIN.id,
      STAFF_B_ID,
    ]);
    expect(items[1]).toMatchObject({
      planName: null,
      createdBy: null,
      confirmedBy: null,
      hasReceiptImage: false,
    });
  });

  it('skips the people query on an empty page', async () => {
    const { service, adminUser } = setup({ rows: [], total: 0 });

    await expect(service.list(query(), STAFF_A)).resolves.toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    expect(adminUser.findMany).not.toHaveBeenCalled();
  });

  it('hides the credit and commission from STAFF when the order is credited to someone else', async () => {
    const { service } = setup({
      rows: [
        row({ id: 'o1', creditedToId: STAFF_B_ID }),
        row({ id: 'o2', creditedToId: null, commissionRate: null, status: 'PENDING' }),
        row({ id: 'o3', creditedToId: STAFF_A.id }),
      ],
    });

    const { items } = await service.list(query(), STAFF_A);

    expect(items[0]).not.toHaveProperty('creditedToId');
    expect(items[0]).not.toHaveProperty('commissionRate');
    expect(items[1]).not.toHaveProperty('creditedToId');
    expect(items[1]).not.toHaveProperty('commissionRate');
    expect(items[2]).toMatchObject({ creditedToId: STAFF_A.id, commissionRate: 10.5 });
  });

  it('shows the credit and commission of every order to ADMIN', async () => {
    const { service } = setup({ rows: [row({ creditedToId: STAFF_B_ID })] });

    const { items } = await service.list(query(), ADMIN);

    expect(items[0]).toMatchObject({ creditedToId: STAFF_B_ID, commissionRate: 10.5 });
  });
});

describe('OrderListService.listForCustomer', () => {
  it('pages the orders of a customer in scope, after checking the customer', async () => {
    const { service, customer, order } = setup();

    const result = await service.listForCustomer(
      CUSTOMER_ID.toUpperCase(),
      { page: 1, pageSize: 20 },
      STAFF_A,
    );

    expect(customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
    });
    expect(order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ customer: STAFF_A_SCOPE }, { customerId: CUSTOMER_ID }] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 0,
        take: 20,
      }),
    );
    expect(result).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(result.items[0]).not.toHaveProperty('creditedToId');
  });

  it.each([
    ['out of scope or unknown', UNKNOWN_ID],
    ['malformed', 'abc'],
  ])('answers 404 for a customer %s, without reading orders', async (_n, id) => {
    const { service, order } = setup({ customer: null });

    await notFoundOf(service.listForCustomer(id, { page: 1, pageSize: 20 }, STAFF_A));

    expect(order.count).not.toHaveBeenCalled();
    expect(order.findMany).not.toHaveBeenCalled();
  });
});

describe('OrderListService exports (Story 6.1)', () => {
  const RES = { fake: 'response' };
  const HEADERS = [
    'Mã CK',
    'Mã khách',
    'Khách',
    'Loại',
    'Gói / thời hạn',
    'Thực thu',
    'Trạng thái',
    'Người tạo',
    'Người xác nhận',
    'Ngày tạo',
    'Ngày thu',
  ];

  function findManyArgs(order: ReturnType<typeof setup>['order']): Record<string, unknown>[] {
    return (order.findMany.mock.calls as [Record<string, unknown>][]).map(([args]) => args);
  }

  it('snapshots every order of the list filters in scope, newest first, without paging', async () => {
    const { service, order } = setup();

    await service.exportList(
      query({ format: 'xlsx', status: 'COMPLETED', createdById: STAFF_B_ID, pageSize: '500' }),
      STAFF_A,
      RES as never,
    );

    const [snapshot, chunk] = findManyArgs(order);
    expect(snapshot).toEqual({
      where: { AND: [{ customer: STAFF_A_SCOPE }, { AND: [{ status: 'COMPLETED' }] }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
      take: 50_001,
    });
    expect(chunk!.where).toEqual({
      AND: [{ customer: STAFF_A_SCOPE }, { id: { in: [ORDER_ID] } }],
    });
    expect(chunk).not.toHaveProperty('skip');
  });

  it('writes the don-hang file with the labels, money and dates of the list items', async () => {
    const { service, exported } = setup({
      rows: [
        row(),
        row({
          id: 'b',
          transferCode: 'LICB',
          type: 'NEW',
          status: 'PENDING',
          planId: null,
          plan: null,
          durationValue: 3,
          durationUnit: 'MONTH',
          amountReceived: null,
          paidAt: null,
          confirmedById: null,
          createdById: UNKNOWN_ID,
        }),
      ],
    });

    await service.exportList(query({ format: 'xlsx' }), ADMIN, RES as never);

    expect(exported.captured).toEqual([
      {
        res: RES,
        fileName: 'don-hang',
        sheetName: 'Đơn hàng',
        headers: HEADERS,
        rows: [
          [
            'LIC7K2Q9M',
            'KH000123',
            'Nguyễn Văn B',
            'Gia hạn',
            'Gói 1 tháng',
            450_000,
            'Hoàn tất',
            'Nhân viên A',
            'Quản trị',
            new Date('2027-01-08T05:00:00.000Z'),
            new Date('2027-01-08T05:30:00.000Z'),
          ],
          [
            'LICB',
            'KH000123',
            'Nguyễn Văn B',
            'Mua mới',
            '3 tháng',
            null,
            'Chờ thanh toán',
            null,
            null,
            new Date('2027-01-08T05:00:00.000Z'),
            null,
          ],
        ],
      },
    ]);
  });

  it('answers 413 before streaming when over 50.000 orders match', async () => {
    const { service, order, exported } = setup();
    order.findMany.mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: String(i) })),
    );

    const err = await service
      .exportList(query({ format: 'xlsx' }), ADMIN, RES as never)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(413);
    expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.stream).not.toHaveBeenCalled();
  });

  it('exports the history of a customer in scope, after checking the customer', async () => {
    const { service, customer, order, exported } = setup();

    await service.exportForCustomer(CUSTOMER_ID.toUpperCase(), STAFF_A, RES as never);

    expect(customer.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { id: CUSTOMER_ID }] },
    });
    expect(findManyArgs(order)[0]!.where).toEqual({
      AND: [{ customer: STAFF_A_SCOPE }, { customerId: CUSTOMER_ID }],
    });
    expect(exported.captured[0]!.fileName).toBe('don-hang');
    expect(exported.captured[0]!.rows).toHaveLength(1);
  });

  it.each([UNKNOWN_ID, 'abc'])(
    'answers 404 for the history of customer %p out of scope, without reading orders',
    async (id) => {
      const { service, order, exported } = setup({ customer: null });

      await notFoundOf(service.exportForCustomer(id, STAFF_A, RES as never));

      expect(order.findMany).not.toHaveBeenCalled();
      expect(exported.stub.stream).not.toHaveBeenCalled();
    },
  );
});

describe('OrderListService.get', () => {
  it('returns one order in scope as a list item', async () => {
    const { service, order } = setup();

    const item = await service.get(ORDER_ID, STAFF_A);

    expect(order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ customer: STAFF_A_SCOPE }, { id: ORDER_ID }] },
      }),
    );
    expect(item).toMatchObject({ id: ORDER_ID, planName: 'Gói 1 tháng', hasReceiptImage: true });
    expect(item).not.toHaveProperty('creditedToId');
    expect(item).not.toHaveProperty('commissionRate');
  });

  it('answers 404 for an order out of scope or unknown', async () => {
    const { service } = setup({ order: null });
    await notFoundOf(service.get(UNKNOWN_ID, STAFF_A));
  });

  it('answers 404 for a malformed id without reading the DB', async () => {
    const { service, order } = setup();
    await notFoundOf(service.get('abc', ADMIN));
    expect(order.findFirst).not.toHaveBeenCalled();
  });
});

describe('OrderListService.receiptImage', () => {
  const IMAGE = { data: Buffer.from([0x89, 0x50]), contentType: 'image/png' };

  it('reads the stored image of an order in scope', async () => {
    const { service, order, receipts } = setup({
      order: { id: ORDER_ID, receiptImageKey: 'receipts/a.png' },
      image: IMAGE,
    });

    await expect(service.receiptImage(ORDER_ID, STAFF_A)).resolves.toBe(IMAGE);

    expect(order.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ customer: STAFF_A_SCOPE }, { id: ORDER_ID }] },
    });
    expect(receipts.read).toHaveBeenCalledWith('receipts/a.png');
  });

  it('answers 404 for an order without an image, without reading storage', async () => {
    const { service, receipts } = setup({ order: { id: ORDER_ID, receiptImageKey: null } });

    await notFoundOf(service.receiptImage(ORDER_ID, ADMIN));
    expect(receipts.read).not.toHaveBeenCalled();
  });

  it('answers 404 when the stored file is gone or not an image', async () => {
    const { service } = setup({
      order: { id: ORDER_ID, receiptImageKey: 'receipts/a.png' },
      image: null,
    });

    await notFoundOf(service.receiptImage(ORDER_ID, ADMIN));
  });

  it.each([
    ['out of scope or unknown', UNKNOWN_ID],
    ['malformed', 'abc'],
  ])('answers 404 for an order %s', async (_n, id) => {
    const { service, receipts } = setup({ order: null });

    await notFoundOf(service.receiptImage(id, STAFF_A));
    expect(receipts.read).not.toHaveBeenCalled();
  });
});
