import { type AdminMe, AuditAction, AuditEntityType, ErrorCode } from '@license-system/shared';
import { exportStub } from '../../../test/support/export-stub';
import type { AuditService } from '../../common/audit/audit.service';
import type { AdminUserCache } from '../../common/auth/admin-user.cache';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RefreshTokensService } from '../admin-auth/refresh-tokens.service';
import type { NotificationsGateway } from '../notifications/notifications.gateway';
import { StaffService } from './staff.service';

const STAFF_ID = '6f1c0000-0000-4000-8000-000000000002';
const ACTOR_ID = '6f1c0000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-15T05:00:00Z');
/** Người gọi: route `/staff` chỉ cho ADMIN. */
const ADMIN: AdminMe = {
  id: ACTOR_ID,
  username: 'admin',
  fullName: 'Quản trị viên',
  role: 'ADMIN',
  mustChangePassword: false,
};

function staffRow(overrides: Record<string, unknown> = {}) {
  return {
    id: STAFF_ID,
    username: 'an.nguyen',
    fullName: 'Nguyễn Văn An',
    phone: null,
    zalo: null,
    email: null,
    commissionRate: new Prisma.Decimal('10.50'),
    isActive: true,
    mustChangePassword: false,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

/** Service với Prisma, nhật ký, token, cache, gateway giả. `steps` ghi thứ tự các bước. */
function setup({ existing = staffRow() as unknown, createError = null as unknown } = {}) {
  const steps: string[] = [];
  const tx = {
    $executeRaw: jest.fn(() => {
      steps.push('lock');
      return Promise.resolve(0);
    }),
    adminUser: {
      create: jest.fn(() => {
        steps.push('create');
        return createError ? Promise.reject(createError) : Promise.resolve(staffRow());
      }),
      updateMany: jest.fn(() => {
        steps.push('update');
        return Promise.resolve({ count: 1 });
      }),
      findFirst: jest.fn(() => Promise.resolve(existing)),
      findUniqueOrThrow: jest.fn(() => Promise.resolve(existing)),
    },
    customer: { count: jest.fn(() => Promise.resolve(0)) },
    passwordResetToken: {
      updateMany: jest.fn(() => {
        steps.push('invalidate-reset');
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  const prisma = {
    adminUser: {
      findFirst: jest.fn(() => Promise.resolve(existing)),
      findMany: jest.fn(() => Promise.resolve([] as unknown[])),
    },
    order: { groupBy: jest.fn(() => Promise.resolve([] as unknown[])) },
    customer: { groupBy: jest.fn(() => Promise.resolve([] as unknown[])) },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => {
      steps.push('begin');
      return fn(tx).then((result) => {
        steps.push('commit');
        return result;
      });
    }),
  };
  const audit = {
    log: jest.fn(() => {
      steps.push('audit');
      return Promise.resolve();
    }),
  };
  const refreshTokens = {
    revokeUserTokensIn: jest.fn(() => {
      steps.push('revoke');
      return Promise.resolve(1);
    }),
  };
  const users = { invalidate: jest.fn(() => steps.push('invalidate')) };
  const gateway = { disconnectUser: jest.fn(() => steps.push('disconnect')) };
  const exported = exportStub();
  const service = new StaffService(
    prisma as unknown as PrismaService,
    new CustomerScopeService(prisma as unknown as PrismaService),
    audit as unknown as AuditService,
    refreshTokens as unknown as RefreshTokensService,
    users as unknown as AdminUserCache,
    { now: () => NOW },
    gateway as unknown as NotificationsGateway,
    exported.exports,
  );
  return { service, prisma, tx, audit, refreshTokens, users, gateway, steps, exported };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

const CREATE = {
  fullName: 'Nguyễn Văn An',
  username: 'an.nguyen',
  password: 'Temp-Pass-1',
  phone: null,
  zalo: null,
  email: null,
  commissionRate: 10.5,
  isActive: true,
};

describe('StaffService.export (Story 6.1)', () => {
  const RES = { fake: 'response' };
  const OTHER_ID = '6f1c0000-0000-4000-8000-000000000003';

  it('writes the nhan-vien file of every staff of the list, newest first, with the month stats', async () => {
    const { service, prisma, exported } = setup();
    const rows = [
      staffRow(),
      staffRow({
        id: OTHER_ID,
        username: 'binh',
        fullName: 'Lê Văn Bình',
        phone: '0901 234 567',
        isActive: false,
        commissionRate: new Prisma.Decimal('7.25'),
      }),
    ];
    prisma.adminUser.findMany
      .mockResolvedValueOnce(rows.map((row) => ({ id: row.id })))
      .mockResolvedValueOnce([rows[1], rows[0]]);
    prisma.order.groupBy.mockResolvedValueOnce([
      { creditedToId: STAFF_ID, _count: { _all: 3 }, _sum: { amountReceived: 1_234_567 } },
    ]);
    prisma.customer.groupBy.mockResolvedValueOnce([{ ownerId: OTHER_ID, _count: { _all: 4 } }]);

    await service.export(ADMIN, RES as never);

    const calls = prisma.adminUser.findMany.mock.calls as unknown as [Record<string, unknown>][];
    expect(calls[0]![0]).toEqual({
      where: { role: 'STAFF', deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
      take: 50_001,
    });
    expect(calls[1]![0]).toMatchObject({
      where: { AND: [{ role: 'STAFF', deletedAt: null }, { id: { in: [STAFF_ID, OTHER_ID] } }] },
    });
    expect(exported.captured).toEqual([
      {
        res: RES,
        fileName: 'nhan-vien',
        sheetName: 'Nhân viên',
        headers: [
          'Họ tên',
          'Tên đăng nhập',
          'SĐT',
          'Kích hoạt',
          'Tỉ lệ HH',
          'Số khách',
          'Số đơn tháng',
          'Doanh thu tháng',
        ],
        rows: [
          ['Nguyễn Văn An', 'an.nguyen', null, 'Bật', '10,5%', 0, 3, 1_234_567],
          ['Lê Văn Bình', 'binh', '0901 234 567', 'Tắt', '7,25%', 4, 0, 0],
        ],
      },
    ]);
  });

  it('answers 413 before streaming when over 50.000 staff match', async () => {
    const { service, prisma, exported } = setup();
    prisma.adminUser.findMany.mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: String(i) })),
    );

    const err = await service.export(ADMIN, RES as never).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.stream).not.toHaveBeenCalled();
  });
});

describe('StaffService.create', () => {
  it('answers USERNAME_TAKEN without hashing or writing when a live account has the username', async () => {
    const { service, prisma } = setup();
    const err = await errorOf(service.create(CREATE, ACTOR_ID));
    expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
    expect(err.getStatus()).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique violation (P2002) to USERNAME_TAKEN', async () => {
    const { service } = setup({ existing: null, createError: { code: 'P2002' } });
    const err = await errorOf(service.create(CREATE, ACTOR_ID));
    expect(err.code).toBe(ErrorCode.USERNAME_TAKEN);
  });

  it('rethrows other errors', async () => {
    const boom = new Error('boom');
    const { service } = setup({ existing: null, createError: boom });
    await expect(service.create(CREATE, ACTOR_ID)).rejects.toBe(boom);
  });

  it('creates a STAFF that must change password and audits it without the password', async () => {
    const { service, tx, audit } = setup({ existing: null });
    const item = await service.create(CREATE, ACTOR_ID);
    expect(item).toMatchObject({ username: 'an.nguyen', commissionRate: 10.5, monthRevenue: 0 });
    expect(tx.adminUser.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          role: 'STAFF',
          mustChangePassword: true,
          createdById: ACTOR_ID,
        }),
      }),
    );
    const [entry] = audit.log.mock.calls[0] as unknown as [{ after: Record<string, unknown> }];
    expect(entry).toMatchObject({ action: AuditAction.STAFF_CREATE, entityId: STAFF_ID });
    expect(entry.after).toMatchObject({ mustChangePassword: true, username: 'an.nguyen' });
    expect(JSON.stringify(entry)).not.toContain('Temp-Pass-1');
    expect(entry.after).not.toHaveProperty('customerCount');
  });
});

describe('StaffService.update', () => {
  it('does not write or audit when nothing changes (decimal compared as a number)', async () => {
    const { service, prisma, audit, users, gateway } = setup();
    const item = await service.update(
      STAFF_ID,
      {
        fullName: 'Nguyễn Văn An',
        commissionRate: 10.5,
        email: null,
        isActive: true,
      },
      ADMIN,
    );
    expect(item.commissionRate).toBe(10.5);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(users.invalidate).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('audits only the changed fields as STAFF_UPDATE and invalidates the cache after commit', async () => {
    const { service, audit, steps, refreshTokens, gateway } = setup();
    await service.update(STAFF_ID, { fullName: 'An', phone: '0901', commissionRate: 10.5 }, ADMIN);
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.STAFF_UPDATE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: STAFF_ID,
        before: { fullName: 'Nguyễn Văn An', phone: null },
        after: { fullName: 'An', phone: '0901' },
      },
      expect.anything(),
    );
    expect(refreshTokens.revokeUserTokensIn).not.toHaveBeenCalled();
    // Sửa tên, SĐT không ngắt socket thông báo (Story 5.2 TCCN 9).
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
    expect(steps).toEqual(['begin', 'update', 'audit', 'commit', 'invalidate']);
  });

  it('deactivates with STAFF_DEACTIVATE, revoking tokens inside the locked transaction and disconnecting sockets after commit', async () => {
    const { service, audit, steps, gateway } = setup();
    await service.update(STAFF_ID, { isActive: false }, ADMIN);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.STAFF_DEACTIVATE,
        before: { isActive: true },
        after: { isActive: false },
      }),
      expect.anything(),
    );
    expect(steps).toEqual([
      'begin',
      'lock',
      'update',
      'revoke',
      'invalidate-reset',
      'audit',
      'commit',
      'invalidate',
      'disconnect',
    ]);
    expect(gateway.disconnectUser).toHaveBeenCalledWith(STAFF_ID);
  });

  // Story 7.2 (TCCN 12): đổi email vô hiệu link đặt lại cũ, khóa theo user, không thu hồi phiên.
  it('invalidates unused reset links when the email changes, under the user lock', async () => {
    const { service, tx, steps, refreshTokens, gateway } = setup();
    await service.update(STAFF_ID, { email: 'moi@example.com' }, ADMIN);
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { adminUserId: STAFF_ID, usedAt: null },
      data: { usedAt: NOW },
    });
    expect(refreshTokens.revokeUserTokensIn).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
    expect(steps).toEqual([
      'begin',
      'lock',
      'update',
      'invalidate-reset',
      'audit',
      'commit',
      'invalidate',
    ]);
  });

  it('activates with STAFF_ACTIVATE without disconnecting sockets', async () => {
    const { service, audit, refreshTokens, gateway } = setup({
      existing: staffRow({ isActive: false }),
    });
    await service.update(STAFF_ID, { isActive: true }, ADMIN);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.STAFF_ACTIVATE }),
      expect.anything(),
    );
    expect(refreshTokens.revokeUserTokensIn).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('uses STAFF_UPDATE when isActive changes along with other fields', async () => {
    const { service, audit, refreshTokens, gateway } = setup();
    await service.update(STAFF_ID, { isActive: false, zalo: 'an' }, ADMIN);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.STAFF_UPDATE }),
      expect.anything(),
    );
    expect(refreshTokens.revokeUserTokensIn).toHaveBeenCalled();
    expect(gateway.disconnectUser).toHaveBeenCalledWith(STAFF_ID);
  });

  it('does not disconnect sockets when the update fails', async () => {
    const { service, tx, gateway } = setup();
    tx.adminUser.updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await errorOf(service.update(STAFF_ID, { isActive: false }, ADMIN))).code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });
});

describe('StaffService not found', () => {
  it.each(['not-a-uuid', '123', `${STAFF_ID}x`])(
    'answers 404 for id %s without touching the DB',
    async (id) => {
      const { service, prisma } = setup();
      for (const call of [
        service.get(id, ADMIN),
        service.update(id, { fullName: 'x' }, ADMIN),
        service.resetPassword(id),
        service.remove(id, ADMIN),
      ]) {
        expect((await errorOf(call)).code).toBe(ErrorCode.NOT_FOUND);
      }
      expect(prisma.adminUser.findFirst).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );
});

describe('StaffService id case', () => {
  it('uses the lowercase id for the token lock, the guard cache, the socket room and the audit row', async () => {
    const { service, tx, users, audit, gateway } = setup();
    await service.update(STAFF_ID.toUpperCase(), { isActive: false }, ADMIN);
    expect(tx.$executeRaw).toHaveBeenCalledWith(expect.anything(), expect.anything(), STAFF_ID);
    expect(users.invalidate).toHaveBeenCalledWith(STAFF_ID);
    expect(gateway.disconnectUser).toHaveBeenCalledWith(STAFF_ID);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: STAFF_ID }),
      expect.anything(),
    );
  });

  it('removes and resets with the lowercase id', async () => {
    const { service, users, refreshTokens, gateway } = setup();
    await service.resetPassword(STAFF_ID.toUpperCase());
    await service.remove(STAFF_ID.toUpperCase(), ADMIN);
    expect(users.invalidate.mock.calls).toEqual([[STAFF_ID], [STAFF_ID]]);
    expect(gateway.disconnectUser.mock.calls).toEqual([[STAFF_ID]]);
    expect(
      refreshTokens.revokeUserTokensIn.mock.calls.map((call) => (call as unknown[])[1]),
    ).toEqual([STAFF_ID, STAFF_ID]);
  });
});

describe('StaffService.resetPassword', () => {
  it('returns a 12-character password, revokes tokens and audits only mustChangePassword', async () => {
    const { service, audit, steps, tx, gateway } = setup();
    const { tempPassword } = await service.resetPassword(STAFF_ID);
    expect(tempPassword).toHaveLength(12);
    expect(tx.adminUser.updateMany).toHaveBeenCalledWith({
      where: { id: STAFF_ID, role: 'STAFF', deletedAt: null },
      data: { passwordHash: expect.any(String) as string, mustChangePassword: true },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.STAFF_PASSWORD_RESET,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true },
      }),
      expect.anything(),
    );
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain(tempPassword);
    // Reset mật khẩu không ngắt socket (Story 5.2): lần bắt tay sau mới bị MUST_CHANGE_PASSWORD.
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
    expect(steps).toEqual([
      'begin',
      'lock',
      'update',
      'revoke',
      'invalidate-reset',
      'audit',
      'commit',
      'invalidate',
    ]);
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { adminUserId: STAFF_ID, usedAt: null },
      data: { usedAt: NOW },
    });
  });
});

describe('StaffService.remove', () => {
  it('answers STAFF_HAS_CUSTOMERS with the count and changes nothing', async () => {
    const { service, tx, users, gateway } = setup();
    tx.customer.count.mockResolvedValueOnce(2);
    const err = await errorOf(service.remove(STAFF_ID, ADMIN));
    expect(err.code).toBe(ErrorCode.STAFF_HAS_CUSTOMERS);
    expect(err.getStatus()).toBe(409);
    expect(err.details).toEqual({ customerCount: 2 });
    // Đếm trong transaction bằng điều kiện của CustomerScopeService (khách chưa xóa của nhân viên).
    expect(tx.customer.count).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null }, { ownerId: STAFF_ID }] },
    });
    expect(tx.adminUser.updateMany).not.toHaveBeenCalled();
    expect(users.invalidate).not.toHaveBeenCalled();
    expect(gateway.disconnectUser).not.toHaveBeenCalled();
  });

  it('soft-deletes at the clock time, revokes tokens, audits and disconnects sockets after commit', async () => {
    const { service, tx, audit, steps, gateway } = setup();
    await service.remove(STAFF_ID, ADMIN);
    expect(tx.adminUser.updateMany).toHaveBeenCalledWith({
      where: { id: STAFF_ID, role: 'STAFF', deletedAt: null },
      data: { deletedAt: NOW },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.STAFF_DELETE,
        before: { deletedAt: null },
        after: { deletedAt: NOW },
      }),
      expect.anything(),
    );
    expect(steps).toEqual([
      'begin',
      'lock',
      'update',
      'revoke',
      'invalidate-reset',
      'audit',
      'commit',
      'invalidate',
      'disconnect',
    ]);
    expect(gateway.disconnectUser).toHaveBeenCalledWith(STAFF_ID);
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { adminUserId: STAFF_ID, usedAt: null },
      data: { usedAt: NOW },
    });
  });
});

describe('StaffService stats', () => {
  it('counts customers with the scope condition and orders by creditedToId', async () => {
    const { service, prisma } = setup();
    await service.get(STAFF_ID, ADMIN);
    expect(prisma.customer.groupBy).toHaveBeenCalledWith({
      by: ['ownerId'],
      where: { AND: [{ deletedAt: null }, { ownerId: { in: [STAFF_ID] } }] },
      _count: { _all: true },
    });
    // Số đơn và doanh thu vẫn theo người được tính doanh số (ngoại lệ AGENTS.md quy tắc 1).
    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['creditedToId'],
        where: expect.objectContaining({ creditedToId: { in: [STAFF_ID] } }) as unknown,
      }),
    );
  });
});
