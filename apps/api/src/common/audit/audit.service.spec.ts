import type { Response } from 'express';
import { AdminRole, AuditAction, AuditEntityType } from '@license-system/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AdminRequest } from '../auth/admin-request';
import { REDACTED } from './audit-record';
import { type AuditDb, AuditService } from './audit.service';
import { RequestContextMiddleware } from './request-context';

const ADMIN_ID = '6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d';

function fakeDb(): { db: AuditDb; create: jest.Mock } {
  const create = jest.fn().mockResolvedValue({});
  return { db: { auditLog: { create } } as unknown as AuditDb, create };
}

function makeService() {
  const { db, create } = fakeDb();
  return { service: new AuditService(db as unknown as PrismaService), create };
}

function inRequest<T>(req: AdminRequest, work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    new RequestContextMiddleware().use(req, {} as Response, () => {
      work().then(resolve, reject);
    });
  });
}

describe('AuditService.log', () => {
  it('writes the actor, IP and user agent of the running request', async () => {
    const { service, create } = makeService();
    const req = {
      user: {
        id: ADMIN_ID,
        username: 'admin',
        fullName: 'Quản trị viên',
        role: AdminRole.ADMIN,
        mustChangePassword: false,
      },
      ips: ['203.0.113.9'],
      ip: '10.0.0.1',
      headers: { 'user-agent': 'UA test' },
    } as unknown as AdminRequest;

    await inRequest(req, () =>
      service.log({
        action: AuditAction.ADMIN_PASSWORD_RESET,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: ADMIN_ID,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true, tempPassword: 'abc' },
      }),
    );

    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'AdminUser',
        entityId: ADMIN_ID,
        customerId: null,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true, tempPassword: REDACTED },
        actorId: ADMIN_ID,
        actorRole: 'ADMIN',
        ip: '203.0.113.9',
        userAgent: 'UA test',
      },
    });
  });

  it('writes NULL actor, IP and user agent outside a request', async () => {
    const { service, create } = makeService();

    await service.log({
      action: AuditAction.ADMIN_SEED,
      entityType: AuditEntityType.ADMIN_USER,
      entityId: ADMIN_ID,
    });

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorId: null, actorRole: null, ip: null, userAgent: null }),
    });
  });

  it('writes through the transaction client when one is given', async () => {
    const { service, create } = makeService();
    const tx = fakeDb();

    await service.log(
      { action: AuditAction.ADMIN_SEED, entityType: AuditEntityType.ADMIN_USER, entityId: 'x' },
      tx.db,
    );

    expect(tx.create).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it('accepts only the constants of audit-actions.ts (checked by pnpm typecheck)', async () => {
    const { service, create } = makeService();

    await service.log({
      // @ts-expect-error: 'ORDER_HACK' không có trong AuditAction, typecheck phải báo lỗi.
      action: 'ORDER_HACK',
      entityType: AuditEntityType.ADMIN_USER,
      entityId: 'x',
    });
    await service.log({
      action: AuditAction.ADMIN_SEED,
      // @ts-expect-error: 'UnknownEntity' không có trong AuditEntityType.
      entityType: 'UnknownEntity',
      entityId: 'x',
    });

    // Lúc chạy không chặn: kiểm tra nằm ở typecheck.
    expect(create).toHaveBeenCalledTimes(2);
  });
});
