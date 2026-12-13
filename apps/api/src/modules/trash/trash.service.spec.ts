import { Logger } from '@nestjs/common';
import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  TRASH_TYPES,
  type TrashType,
  formatVnd,
} from '@license-system/shared';
import type { Response } from 'express';
import type { AuditService } from '../../common/audit/audit.service';
import type { AdminUserCache } from '../../common/auth/admin-user.cache';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ExportService } from '../exports/export.service';
import type { FileStorage } from '../files/file-storage';
import { TrashService, discountValueText } from './trash.service';

const NOW = new Date('2026-12-15T05:00:00.000Z');
const DELETED_AT = new Date('2026-12-10T03:00:00.000Z');
const ID = '7a2d0000-0000-4000-8000-000000000001';

const STAFF: AdminMe = {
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

/** Một model Prisma giả: mọi hàm là `jest.fn`, mặc định trả giá trị "không có gì". */
function model() {
  return {
    count: jest.fn<Promise<number>, [unknown?]>(() => Promise.resolve(0)),
    findMany: jest.fn<Promise<unknown[]>, [unknown?]>(() => Promise.resolve([])),
    findFirst: jest.fn<Promise<unknown>, [unknown?]>(() => Promise.resolve(null)),
    findUniqueOrThrow: jest.fn<Promise<unknown>, [unknown?]>(() => Promise.resolve({})),
    aggregate: jest.fn<Promise<{ _max: { sortOrder: number | null } }>, [unknown?]>(() =>
      Promise.resolve({ _max: { sortOrder: null } }),
    ),
    update: jest.fn<Promise<unknown>, [unknown?]>(() => Promise.resolve({ id: ID })),
    updateMany: jest.fn<Promise<{ count: number }>, [unknown?]>(() =>
      Promise.resolve({ count: 0 }),
    ),
    delete: jest.fn<Promise<unknown>, [unknown?]>(() => Promise.resolve({ id: ID })),
    deleteMany: jest.fn<Promise<{ count: number }>, [unknown?]>(() =>
      Promise.resolve({ count: 0 }),
    ),
  };
}

function setup() {
  const events: string[] = [];
  const db = {
    $queryRaw: jest.fn<Promise<unknown[]>, unknown[]>(() => Promise.resolve([{ id: ID }])),
    $executeRaw: jest.fn<Promise<number>, unknown[]>(() => Promise.resolve(0)),
    customer: model(),
    adminUser: model(),
    plan: model(),
    discountCode: model(),
    announcement: model(),
    order: model(),
    notification: model(),
    clientSession: model(),
    device: model(),
    loginEvent: model(),
    usageDaily: model(),
    refreshToken: model(),
    passwordResetToken: model(),
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      events.push('transaction:start');
      const result = await fn(db);
      events.push('transaction:commit');
      return result;
    }),
  };
  const audit = { log: jest.fn<Promise<void>, [unknown, unknown?]>(() => Promise.resolve()) };
  const users = { invalidate: jest.fn() };
  const exportService = {
    assertWithinLimit: jest.fn(),
    stream: jest.fn<Promise<void>, [unknown, unknown]>(() => Promise.resolve()),
  };
  const files = {
    put: jest.fn(),
    get: jest.fn(),
    delete: jest.fn((key: string) => {
      events.push(`file:${key}`);
      return Promise.resolve();
    }),
  };
  const clock = { now: jest.fn(() => NOW) };
  const scope = new CustomerScopeService(db as unknown as PrismaService);
  const service = new TrashService(
    db as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    users as unknown as AdminUserCache,
    exportService as unknown as ExportService,
    files as unknown as FileStorage,
    clock,
  );
  return { service, db, audit, users, exportService, files, events };
}

type Db = ReturnType<typeof setup>['db'];

/** Mọi hàm của DB giả đã được gọi chưa (kể cả `$transaction`, `$queryRaw`). */
function dbTouched(db: Db): boolean {
  return Object.values(db).some((value) =>
    typeof value === 'function'
      ? (value as jest.Mock).mock.calls.length > 0
      : Object.values(value as Record<string, jest.Mock>).some((fn) => fn.mock.calls.length > 0),
  );
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

function expectError(err: AppException, status: number, code: ErrorCode, details: object = {}) {
  expect({ status: err.getStatus(), code: err.code, details: err.details }).toEqual({
    status,
    code,
    details,
  });
}

const RES = {} as Response;
const P2002 = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

describe('TrashService: STAFF and the other types', () => {
  const others = TRASH_TYPES.filter((type) => type !== 'customer');

  it.each(others)(
    'answers 403 for type=%s on list, export and restore before touching the DB',
    async (type) => {
      const { service, db } = setup();
      const query = { type, page: 1, pageSize: 20 };
      expectError(await errorOf(service.list(query, STAFF)), 403, ErrorCode.FORBIDDEN);
      expectError(
        await errorOf(service.export({ ...query, format: 'xlsx' }, STAFF, RES)),
        403,
        ErrorCode.FORBIDDEN,
      );
      // Id sai dạng: 403 vẫn đứng trước 404.
      expectError(
        await errorOf(service.restore({ type, id: 'not-a-uuid' }, STAFF)),
        403,
        ErrorCode.FORBIDDEN,
      );
      expectError(
        await errorOf(service.restore({ type, id: ID }, STAFF)),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(dbTouched(db)).toBe(false);
    },
  );

  it.each(TRASH_TYPES)('answers 403 to a purge of type=%s by STAFF (fail closed)', async (type) => {
    const { service, db } = setup();
    expectError(await errorOf(service.purge({ type, id: ID }, STAFF)), 403, ErrorCode.FORBIDDEN);
    expect(dbTouched(db)).toBe(false);
  });

  it('fails closed for an unknown role', async () => {
    const { service, db } = setup();
    const auditor = { ...STAFF, role: 'AUDITOR' } as unknown as AdminMe;
    expectError(
      await errorOf(service.list({ type: 'plan', page: 1, pageSize: 20 }, auditor)),
      403,
      ErrorCode.FORBIDDEN,
    );
    expect(dbTouched(db)).toBe(false);
  });
});

describe('TrashService.list', () => {
  it('scopes STAFF to their own soft-deleted customers, newest deletion first, without owner', async () => {
    const { service, db } = setup();
    db.customer.count.mockResolvedValue(2);
    db.customer.findMany.mockResolvedValueOnce([{ id: 'b' }, { id: 'a' }]).mockResolvedValueOnce([
      {
        id: 'a',
        code: 'KH000001',
        fullName: 'Khách A',
        username: 'a',
        expiresAt: null,
        deletedAt: DELETED_AT,
      },
      {
        id: 'b',
        code: 'KH000002',
        fullName: 'Khách B',
        username: 'b',
        expiresAt: NOW,
        deletedAt: NOW,
      },
    ]);

    const page = await service.list({ type: 'customer', page: 2, pageSize: 2 }, STAFF);

    expect(page).toEqual({
      total: 2,
      page: 2,
      pageSize: 2,
      items: [
        {
          id: 'b',
          code: 'KH000002',
          fullName: 'Khách B',
          username: 'b',
          expiresAt: NOW.toISOString(),
          deletedAt: NOW.toISOString(),
        },
        {
          id: 'a',
          code: 'KH000001',
          fullName: 'Khách A',
          username: 'a',
          expiresAt: null,
          deletedAt: DELETED_AT.toISOString(),
        },
      ],
    });
    const where = { AND: [{ ownerId: STAFF.id }, { AND: [{ deletedAt: { not: null } }, {}] }] };
    expect(db.customer.count).toHaveBeenCalledWith({ where });
    expect(db.customer.findMany).toHaveBeenNthCalledWith(1, {
      where,
      orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
      skip: 2,
      take: 2,
      select: { id: true },
    });
    expect(page.items.every((item) => !('owner' in item))).toBe(true);
  });

  it('gives ADMIN every trashed customer with the owner', async () => {
    const { service, db } = setup();
    db.customer.count.mockResolvedValue(1);
    db.customer.findMany.mockResolvedValueOnce([{ id: 'a' }]).mockResolvedValueOnce([
      {
        id: 'a',
        code: 'KH000001',
        fullName: 'Khách A',
        username: 'a',
        expiresAt: null,
        deletedAt: DELETED_AT,
        owner: { id: STAFF.id, fullName: STAFF.fullName },
      },
    ]);
    const page = await service.list({ type: 'customer', page: 1, pageSize: 20 }, ADMIN);
    expect(page.items).toEqual([
      expect.objectContaining({ owner: { id: STAFF.id, fullName: STAFF.fullName } }),
    ]);
    expect(db.customer.count).toHaveBeenCalledWith({
      where: { AND: [{}, { AND: [{ deletedAt: { not: null } }, {}] }] },
    });
  });

  it('names the plan of a PLAN announcement, deleted plans included', async () => {
    const { service, db } = setup();
    db.announcement.count.mockResolvedValue(1);
    db.announcement.findMany.mockResolvedValueOnce([{ id: 'n' }]).mockResolvedValueOnce([
      {
        id: 'n',
        title: 'Bảo trì',
        target: 'PLAN',
        planId: 'p',
        startsAt: DELETED_AT,
        endsAt: null,
        deletedAt: NOW,
      },
    ]);
    db.plan.findMany.mockResolvedValue([{ id: 'p', name: 'Gói năm' }]);
    const page = await service.list({ type: 'announcement', page: 1, pageSize: 20 }, ADMIN);
    expect(page.items).toEqual([
      {
        id: 'n',
        title: 'Bảo trì',
        target: 'PLAN',
        planName: 'Gói năm',
        startsAt: DELETED_AT.toISOString(),
        endsAt: null,
        deletedAt: NOW.toISOString(),
      },
    ]);
    expect(db.plan.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['p'] } },
      select: { id: true, name: true },
    });
  });
});

describe('TrashService.export', () => {
  it('snapshots the ids, checks the limit, then streams thung-rac with a "Ngày xóa" column', async () => {
    const { service, db, exportService } = setup();
    db.plan.findMany.mockResolvedValueOnce([{ id: 'p1' }, { id: 'p2' }]);
    await service.export({ type: 'plan', page: 1, pageSize: 20, format: 'xlsx' }, ADMIN, RES);
    expect(db.plan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 50_001, select: { id: true } }),
    );
    expect(exportService.assertWithinLimit).toHaveBeenCalledWith(2);
    const options = exportService.stream.mock.calls[0]![1] as {
      fileName: string;
      sheetName: string;
      columns: { header: string }[];
    };
    expect(options.fileName).toBe('thung-rac');
    expect(options.sheetName).toBe('Thùng rác');
    expect(options.columns.map((column) => column.header)).toEqual([
      'Tên',
      'Thời hạn',
      'Giá',
      'Ngày xóa',
    ]);
  });

  it.each<[AdminMe, string[]]>([
    [STAFF, ['Mã', 'Họ tên', 'Username', 'Hết hạn', 'Ngày xóa']],
    [ADMIN, ['Mã', 'Họ tên', 'Username', 'Hết hạn', 'Người phụ trách', 'Ngày xóa']],
  ])('gives the customer file of %o the columns of the page', async (user, headers) => {
    const { service, exportService } = setup();
    await service.export({ type: 'customer', page: 1, pageSize: 20, format: 'xlsx' }, user, RES);
    const options = exportService.stream.mock.calls[0]![1] as { columns: { header: string }[] };
    expect(options.columns.map((column) => column.header)).toEqual(headers);
  });
});

describe('TrashService: id and existence', () => {
  it.each(TRASH_TYPES)(
    'answers 404 for a non-UUID id of type=%s before touching the DB',
    async (type) => {
      const { service, db } = setup();
      expectError(
        await errorOf(service.restore({ type, id: 'abc' }, ADMIN)),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await errorOf(service.purge({ type, id: 'abc' }, ADMIN)),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(dbTouched(db)).toBe(false);
    },
  );

  it('answers 404 when the customer is not in the trash or out of scope, writing nothing', async () => {
    const { service, db, audit } = setup();
    expectError(
      await errorOf(service.restore({ type: 'customer', id: ID }, STAFF)),
      404,
      ErrorCode.NOT_FOUND,
    );
    expect(db.customer.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [{ ownerId: STAFF.id }, { id: ID, deletedAt: { not: null } }],
      },
      select: { id: true, code: true, fullName: true, username: true, deletedAt: true },
    });
    expect(db.customer.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('TrashService.restore', () => {
  const trashedCustomer = {
    id: ID,
    code: 'KH000001',
    fullName: 'Khách A',
    username: 'an01',
    deletedAt: DELETED_AT,
  };

  it('restores a customer, ends the open sessions with ACCOUNT_DELETED and audits once', async () => {
    const { service, db, audit } = setup();
    db.customer.findFirst.mockResolvedValueOnce(trashedCustomer).mockResolvedValueOnce(null);
    db.clientSession.updateMany.mockResolvedValue({ count: 1 });

    await service.restore({ type: 'customer', id: ID.toUpperCase() }, STAFF);

    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.customer.findFirst).toHaveBeenNthCalledWith(2, {
      where: { username: 'an01', deletedAt: null },
      select: { id: true },
    });
    expect(db.customer.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { deletedAt: null },
      select: { id: true },
    });
    expect(db.clientSession.updateMany).toHaveBeenCalledWith({
      where: {
        endedAt: null,
        customer: { AND: [{ deletedAt: null, ownerId: STAFF.id }, { id: ID }] },
      },
      data: { endedAt: NOW, endReason: 'ACCOUNT_DELETED' },
    });
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.CUSTOMER_RESTORE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: ID,
        customerId: ID,
        before: { deletedAt: DELETED_AT },
        after: { deletedAt: null, endedSessions: 1 },
      },
      db,
    );
  });

  it('answers 409 USERNAME_TAKEN when a live customer has the username, writing nothing', async () => {
    const { service, db, audit } = setup();
    db.customer.findFirst.mockResolvedValueOnce(trashedCustomer).mockResolvedValueOnce({ id: 'x' });
    expectError(
      await errorOf(service.restore({ type: 'customer', id: ID }, ADMIN)),
      409,
      ErrorCode.USERNAME_TAKEN,
    );
    expect(db.customer.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it.each<[TrashType, ErrorCode]>([
    ['customer', ErrorCode.USERNAME_TAKEN],
    ['staff', ErrorCode.USERNAME_TAKEN],
    ['discount', ErrorCode.DISCOUNT_CODE_TAKEN],
  ])('turns a concurrent unique violation (P2002) on type=%s into 409 %s', async (type, code) => {
    const { service, db, users } = setup();
    db.customer.findFirst.mockResolvedValueOnce(trashedCustomer);
    db.adminUser.findFirst.mockResolvedValueOnce({
      id: ID,
      username: 'nv01',
      fullName: 'Nhân viên',
      role: 'STAFF',
      deletedAt: DELETED_AT,
    });
    db.discountCode.findUniqueOrThrow.mockResolvedValueOnce({ id: ID, code: 'TET2027' });
    db.customer.update.mockRejectedValue(P2002);
    db.adminUser.update.mockRejectedValue(P2002);
    db.discountCode.update.mockRejectedValue(P2002);
    expectError(await errorOf(service.restore({ type, id: ID }, ADMIN)), 409, code);
    expect(users.invalidate).not.toHaveBeenCalled();
  });

  it('restores a staff account and clears the guard cache after the commit', async () => {
    const { service, db, users, audit, events } = setup();
    db.adminUser.findFirst.mockResolvedValueOnce({
      id: ID,
      username: 'nv01',
      fullName: 'Nhân viên',
      role: 'STAFF',
      deletedAt: DELETED_AT,
    });
    users.invalidate.mockImplementation(() => events.push('invalidate'));
    await service.restore({ type: 'staff', id: ID }, ADMIN);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.adminUser.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { deletedAt: null },
      select: { id: true },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.STAFF_RESTORE, entityId: ID }),
      db,
    );
    expect(events).toEqual(['transaction:start', 'transaction:commit', 'invalidate']);
  });

  it('puts a restored plan last and keeps its default flag when no other plan has it', async () => {
    const { service, db, audit } = setup();
    db.plan.findFirst.mockResolvedValueOnce({
      id: ID,
      sortOrder: 0,
      isDefaultRenewal: true,
      deletedAt: DELETED_AT,
    });
    db.plan.aggregate.mockResolvedValue({ _max: { sortOrder: 4 } });
    await service.restore({ type: 'plan', id: ID }, ADMIN);
    expect(db.plan.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { deletedAt: null, sortOrder: 5, isDefaultRenewal: true },
      select: { id: true },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.PLAN_RESTORE,
        after: { deletedAt: null, sortOrder: 5, isDefaultRenewal: true },
      }),
      db,
    );
  });

  it('drops the default flag of a restored plan when another plan has it, first plan gets 0', async () => {
    const { service, db } = setup();
    db.plan.findFirst
      .mockResolvedValueOnce({
        id: ID,
        sortOrder: 3,
        isDefaultRenewal: true,
        deletedAt: DELETED_AT,
      })
      .mockResolvedValueOnce({ id: 'other' });
    await service.restore({ type: 'plan', id: ID }, ADMIN);
    expect(db.plan.findFirst).toHaveBeenNthCalledWith(2, {
      where: { isDefaultRenewal: true, id: { not: ID } },
      select: { id: true },
    });
    expect(db.plan.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { deletedAt: null, sortOrder: 0, isDefaultRenewal: false },
      select: { id: true },
    });
  });
});

describe('TrashService.purge', () => {
  it('deletes a customer and its rows in one transaction, then the receipt images', async () => {
    const { service, db, audit, events } = setup();
    db.customer.findFirst.mockResolvedValueOnce({
      id: ID,
      code: 'KH000001',
      fullName: 'Khách A',
      username: 'an01',
      deletedAt: DELETED_AT,
    });
    db.order.findMany.mockResolvedValue([
      { id: 'o1', receiptImageKey: 'receipts/o1.png' },
      { id: 'o2', receiptImageKey: null },
    ]);
    db.order.deleteMany.mockResolvedValue({ count: 2 });
    db.usageDaily.deleteMany.mockResolvedValue({ count: 4 });
    db.customer.delete.mockImplementation(() => {
      events.push('customer:delete');
      return Promise.resolve({ id: ID });
    });

    await service.purge({ type: 'customer', id: ID }, ADMIN);

    expect(db.notification.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ customer: { AND: [{}, { id: ID }] } }, { orderId: { in: ['o1', 'o2'] } }],
      },
    });
    expect(db.loginEvent.deleteMany).toHaveBeenCalledWith({ where: { customerId: ID } });
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.CUSTOMER_PURGE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: ID,
        customerId: ID,
        before: {
          code: 'KH000001',
          fullName: 'Khách A',
          username: 'an01',
          deleted: {
            notifications: 0,
            clientSessions: 0,
            devices: 0,
            orders: 2,
            loginEvents: 0,
            usageDaily: 4,
          },
        },
      },
      db,
    );
    expect(events).toEqual([
      'transaction:start',
      'customer:delete',
      'transaction:commit',
      'file:receipts/o1.png',
    ]);
  });

  it('only logs a warning when a receipt image cannot be deleted after the commit', async () => {
    const { service, db, files } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db.customer.findFirst.mockResolvedValueOnce({
      id: ID,
      code: 'KH000001',
      fullName: 'Khách A',
      username: 'an01',
      deletedAt: DELETED_AT,
    });
    db.order.findMany.mockResolvedValue([
      { id: 'o1', receiptImageKey: 'receipts/o1.png' },
      { id: 'o2', receiptImageKey: 'receipts/o2.png' },
    ]);
    files.delete.mockRejectedValueOnce(new Error('EACCES'));

    await expect(service.purge({ type: 'customer', id: ID }, ADMIN)).resolves.toBeUndefined();

    expect(files.delete).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('EACCES');
    warn.mockRestore();
  });

  it('does not delete any file when the transaction fails', async () => {
    const { service, db, files } = setup();
    db.customer.findFirst.mockResolvedValueOnce({
      id: ID,
      code: 'KH000001',
      fullName: 'Khách A',
      username: 'an01',
      deletedAt: DELETED_AT,
    });
    db.order.findMany.mockResolvedValue([{ id: 'o1', receiptImageKey: 'receipts/o1.png' }]);
    db.usageDaily.deleteMany.mockRejectedValue(new Error('boom'));
    await expect(service.purge({ type: 'customer', id: ID }, ADMIN)).rejects.toThrow('boom');
    expect(files.delete).not.toHaveBeenCalled();
  });

  it('answers 409 STAFF_IN_USE with the kinds of records still pointing at the staff', async () => {
    const { service, db, audit, users } = setup();
    db.adminUser.findFirst.mockResolvedValueOnce({
      id: ID,
      username: 'nv02',
      fullName: 'Y',
      role: 'STAFF',
      deletedAt: DELETED_AT,
    });
    db.customer.count.mockResolvedValue(1);
    db.order.count.mockResolvedValue(3);
    expectError(
      await errorOf(service.purge({ type: 'staff', id: ID }, ADMIN)),
      409,
      ErrorCode.STAFF_IN_USE,
      { references: ['CUSTOMER', 'ORDER'] },
    );
    expect(db.order.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { customer: { AND: [{}, {}] } },
          { OR: [{ createdById: ID }, { confirmedById: ID }, { creditedToId: ID }] },
        ],
      },
    });
    expect(db.adminUser.delete).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(users.invalidate).not.toHaveBeenCalled();
  });

  it('purges an unreferenced staff with its tokens and notifications, clearing createdById', async () => {
    const { service, db, audit, users } = setup();
    db.adminUser.findFirst.mockResolvedValueOnce({
      id: ID,
      username: 'nv01',
      fullName: 'X',
      role: 'STAFF',
      deletedAt: DELETED_AT,
    });
    db.adminUser.updateMany.mockResolvedValue({ count: 1 });
    db.refreshToken.deleteMany.mockResolvedValue({ count: 2 });
    await service.purge({ type: 'staff', id: ID }, ADMIN);
    expect(db.adminUser.updateMany).toHaveBeenCalledWith({
      where: { createdById: ID },
      data: { createdById: null },
    });
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { adminUserId: ID } });
    expect(db.notification.deleteMany).toHaveBeenCalledWith({ where: { recipientId: ID } });
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.STAFF_PURGE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: ID,
        before: {
          username: 'nv01',
          fullName: 'X',
          role: 'STAFF',
          clearedCreatedBy: 1,
          deleted: { refreshTokens: 2, passwordResetTokens: 0, notifications: 0 },
        },
      },
      db,
    );
    expect(users.invalidate).toHaveBeenCalledWith(ID);
  });

  it.each(['order', 'customer'] as const)(
    'answers 409 PLAN_HAS_ORDERS for a plan referenced by a %s',
    async (referencedBy) => {
      const { service, db } = setup();
      db.plan.findFirst.mockResolvedValueOnce({ id: ID, name: 'Gói', deletedAt: DELETED_AT });
      db[referencedBy].count.mockResolvedValue(1);
      expectError(
        await errorOf(service.purge({ type: 'plan', id: ID }, ADMIN)),
        409,
        ErrorCode.PLAN_HAS_ORDERS,
      );
      expect(db.plan.delete).not.toHaveBeenCalled();
    },
  );

  it('answers 409 DISCOUNT_CODE_HAS_ORDERS for a code used by an order', async () => {
    const { service, db } = setup();
    db.order.count.mockResolvedValue(1);
    expectError(
      await errorOf(service.purge({ type: 'discount', id: ID }, ADMIN)),
      409,
      ErrorCode.DISCOUNT_CODE_HAS_ORDERS,
    );
    expect(db.discountCode.delete).not.toHaveBeenCalled();
  });

  it('answers 404 for a discount code that is not in the trash', async () => {
    const { service, db } = setup();
    db.$queryRaw.mockResolvedValue([]);
    expectError(
      await errorOf(service.purge({ type: 'discount', id: ID }, ADMIN)),
      404,
      ErrorCode.NOT_FOUND,
    );
    expect(db.discountCode.delete).not.toHaveBeenCalled();
  });
});

describe('trash text helpers', () => {
  it('formats the discount value as a percent or VND', () => {
    expect(discountValueText({ type: 'PERCENT', value: 15 })).toBe('15%');
    expect(discountValueText({ type: 'FIXED', value: 50_000 })).toBe(formatVnd(50_000));
  });
});
