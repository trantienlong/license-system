import { AdminRole, ErrorCode } from '@license-system/shared';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import type { AuditLog } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuditLogsService, auditLogWhere } from './audit-logs.service';

const ACTOR_A = '6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d';
const ACTOR_GONE = '0b7c3c4e-1f2a-4b3c-8d4e-5f6a7b8c9d0e';

function row(overrides: Partial<AuditLog>): AuditLog {
  return {
    id: 1n,
    actorId: null,
    actorRole: null,
    action: 'ADMIN_SEED',
    entityType: 'AdminUser',
    entityId: 'e1',
    customerId: null,
    before: null,
    after: null,
    ip: null,
    userAgent: null,
    createdAt: new Date('2026-12-02T01:00:00.000Z'),
    ...overrides,
  };
}

describe('auditLogWhere', () => {
  it('has no condition without filters', () => {
    expect(auditLogWhere({})).toEqual({});
  });

  it('filters by actor, action and entity type', () => {
    expect(
      auditLogWhere({ actorId: ACTOR_A, action: 'ADMIN_SEED', entityType: 'AdminUser' }),
    ).toEqual({ actorId: ACTOR_A, action: 'ADMIN_SEED', entityType: 'AdminUser' });
  });

  it('filters by customer when customerId is given', () => {
    const customerId = '7a2d0000-0000-4000-8000-000000000001';
    expect(auditLogWhere({ customerId })).toEqual({ customerId });
    expect(auditLogWhere({ customerId, action: 'CUSTOMER_LOCK' })).toEqual({
      customerId,
      action: 'CUSTOMER_LOCK',
    });
  });

  it('turns VN days into [00:00 VN of from, 00:00 VN of the day after to)', () => {
    expect(auditLogWhere({ from: '2026-12-02', to: '2026-12-02' })).toEqual({
      createdAt: {
        gte: new Date('2026-12-01T17:00:00.000Z'),
        lt: new Date('2026-12-02T17:00:00.000Z'),
      },
    });
  });

  it('keeps an open end open, across a month and a year', () => {
    expect(auditLogWhere({ from: '2027-01-01' })).toEqual({
      createdAt: { gte: new Date('2026-12-31T17:00:00.000Z') },
    });
    expect(auditLogWhere({ to: '2026-12-31' })).toEqual({
      createdAt: { lt: new Date('2026-12-31T17:00:00.000Z') },
    });
  });
});

describe('AuditLogsService', () => {
  function makeService(
    rows: AuditLog[],
    users: { id: string; username: string; fullName: string }[],
  ) {
    const count = jest.fn().mockResolvedValue(42);
    const findMany = jest.fn().mockResolvedValue(rows);
    const groupBy = jest.fn().mockResolvedValue([{ actorId: ACTOR_A }, { actorId: ACTOR_GONE }]);
    const findUsers = jest.fn().mockResolvedValue(users);
    const prisma = {
      auditLog: { count, findMany, groupBy },
      adminUser: { findMany: findUsers },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    } as unknown as PrismaService;
    const exported = exportStub();
    return {
      service: new AuditLogsService(prisma, exported.exports),
      count,
      findMany,
      groupBy,
      findUsers,
      exported,
    };
  }

  it('lists a page, newest first, with string ids, ISO dates and actor names', async () => {
    const userA = { id: ACTOR_A, username: 'an', fullName: 'Trần Văn An' };
    const { service, findMany, findUsers } = makeService(
      [
        row({ id: 9007199254740993n, actorId: ACTOR_A, actorRole: AdminRole.ADMIN, ip: '1.2.3.4' }),
        row({ id: 7n, actorId: ACTOR_GONE, actorRole: AdminRole.STAFF }),
        row({ id: 5n, after: { username: 'admin' } }),
        row({ id: 4n, actorId: ACTOR_A, action: 'OLD_ACTION', entityType: 'Legacy' }),
      ],
      [userA],
    );

    const page = await service.list({ page: 3, pageSize: 4, action: 'ADMIN_SEED' });

    expect(findMany).toHaveBeenCalledWith({
      where: { action: 'ADMIN_SEED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 8,
      take: 4,
    });
    // Một truy vấn tên cho cả trang, mỗi actor một lần, kể cả user đã xóa mềm (không lọc deletedAt).
    expect(findUsers).toHaveBeenCalledTimes(1);
    expect(findUsers).toHaveBeenCalledWith({
      where: { id: { in: [ACTOR_A, ACTOR_GONE] } },
      select: { id: true, username: true, fullName: true },
    });
    expect(page).toMatchObject({ total: 42, page: 3, pageSize: 4 });
    expect(page.items.map((item) => [item.id, item.actor])).toEqual([
      ['9007199254740993', userA],
      ['7', null],
      ['5', null],
      ['4', userA],
    ]);
    expect(page.items[0]).toEqual({
      id: '9007199254740993',
      createdAt: '2026-12-02T01:00:00.000Z',
      actorId: ACTOR_A,
      actorRole: 'ADMIN',
      actor: userA,
      action: 'ADMIN_SEED',
      entityType: 'AdminUser',
      entityId: 'e1',
      customerId: null,
      before: null,
      after: null,
      ip: '1.2.3.4',
      userAgent: null,
    });
    expect(page.items[3]).toMatchObject({ action: 'OLD_ACTION', entityType: 'Legacy' });
  });

  it('lists only the rows of one customer when customerId is given', async () => {
    const customerId = '7a2d0000-0000-4000-8000-000000000001';
    const { service, count, findMany } = makeService([row({ customerId })], []);

    await service.list({ page: 1, pageSize: 2, customerId });

    expect(count).toHaveBeenCalledWith({ where: { customerId } });
    expect(findMany).toHaveBeenCalledWith({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 2,
    });
  });

  it('does not query names when no row has an actor', async () => {
    const { service, findUsers } = makeService([row({})], []);

    await expect(service.list({ page: 1, pageSize: 20 })).resolves.toMatchObject({
      items: [{ actor: null }],
    });
    expect(findUsers).not.toHaveBeenCalled();
  });

  it('lists the actors found in the log, sorted by full name in Vietnamese order', async () => {
    const users = [
      { id: 'u3', username: 'z', fullName: 'Đỗ Văn Ba' },
      { id: 'u1', username: 'b', fullName: 'An Thị Hai' },
      { id: 'u2', username: 'a', fullName: 'An Thị Hai' },
      { id: 'u4', username: 'c', fullName: 'Ân Văn Một' },
    ];
    const { service, groupBy } = makeService([], users);

    const actors = await service.actors();

    expect(groupBy).toHaveBeenCalledWith({ by: ['actorId'], where: { actorId: { not: null } } });
    expect(actors.map((actor) => actor.id)).toEqual(['u2', 'u1', 'u4', 'u3']);
  });

  it('returns no actors without querying users when the log has none', async () => {
    const { service, groupBy, findUsers } = makeService([], []);
    groupBy.mockResolvedValue([]);

    await expect(service.actors()).resolves.toEqual([]);
    expect(findUsers).not.toHaveBeenCalled();
  });

  describe('export (Story 6.1)', () => {
    const RES = { fake: 'response' };

    it('snapshots the ids of the filters, newest first, then writes the nhat-ky file', async () => {
      const userA = { id: ACTOR_A, username: 'an', fullName: 'Trần Văn An' };
      const rows = [
        row({
          id: 9007199254740993n,
          actorId: ACTOR_A,
          action: 'STAFF_CREATE',
          entityType: 'AdminUser',
          entityId: 'staff-1',
          ip: '1.2.3.4',
          before: null,
          after: { username: 'an', nested: { a: 1 } },
          createdAt: new Date('2026-12-02T16:30:00.000Z'),
        }),
        row({ id: 7n, actorId: ACTOR_GONE, action: 'OLD_ACTION', entityType: 'Legacy' }),
        row({ id: 5n }),
      ];
      const { service, findMany, findUsers, exported } = makeService(rows, [userA]);
      findMany.mockResolvedValueOnce(rows.map((r) => ({ id: r.id })));

      await service.export({ action: 'STAFF_CREATE', from: '2026-12-02' }, RES as never);

      expect(findMany).toHaveBeenNthCalledWith(1, {
        where: {
          action: 'STAFF_CREATE',
          createdAt: { gte: new Date('2026-12-01T17:00:00.000Z') },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
        take: 50_001,
      });
      expect(findMany).toHaveBeenNthCalledWith(2, {
        where: { id: { in: [9007199254740993n, 7n, 5n] } },
      });
      expect(findUsers).toHaveBeenCalledTimes(1);
      expect(exported.captured).toEqual([
        {
          res: RES,
          fileName: 'nhat-ky',
          sheetName: 'Nhật ký',
          headers: [
            'ID',
            'Thời gian',
            'Người thực hiện',
            'Hành động',
            'Đối tượng',
            'Mã đối tượng',
            'IP',
            'Trước',
            'Sau',
          ],
          rows: [
            [
              '9007199254740993',
              new Date('2026-12-02T16:30:00.000Z'),
              'Trần Văn An (an)',
              'Tạo nhân viên',
              'Tài khoản admin',
              'staff-1',
              '1.2.3.4',
              null,
              '{"username":"an","nested":{"a":1}}',
            ],
            [
              '7',
              new Date('2026-12-02T01:00:00.000Z'),
              'Tài khoản đã xóa',
              'OLD_ACTION',
              'Legacy',
              'e1',
              null,
              null,
              null,
            ],
            [
              '5',
              new Date('2026-12-02T01:00:00.000Z'),
              'Hệ thống',
              'Tạo Admin đầu tiên',
              'Tài khoản admin',
              'e1',
              null,
              null,
              null,
            ],
          ],
        },
      ]);
    });

    it('exports only the rows of one customer when customerId is given', async () => {
      const customerId = '7a2d0000-0000-4000-8000-000000000001';
      const { service, findMany } = makeService([], []);

      await service.export({ customerId }, RES as never);

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { customerId }, take: 50_001 }),
      );
    });

    it('answers 413 EXPORT_TOO_LARGE before streaming when over 50.000 rows match', async () => {
      const { service, findMany, exported } = makeService([], []);
      findMany.mockResolvedValueOnce(Array.from({ length: 50_001 }, (_, i) => ({ id: BigInt(i) })));

      const err = await service.export({}, RES as never).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(413);
      expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
      expect((err as AppException).details).toEqual({ limit: 50_000 });
      expect(exported.stub.stream).not.toHaveBeenCalled();
      expect(findMany).toHaveBeenCalledTimes(1);
    });
  });
});
