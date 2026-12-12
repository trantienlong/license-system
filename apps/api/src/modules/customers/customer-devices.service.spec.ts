import { type AdminMe, AuditAction, AuditEntityType, ErrorCode } from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { buildAuditLogData } from '../../common/audit/audit-record';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { CustomerDevicesService } from './customer-devices.service';

/** 15/12/2026 12:00 giờ VN. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const CUSTOMER_ID = '7a2d0000-0000-4000-8000-000000000001';
const DEVICE_ID = '7a2d0000-0000-4000-8000-0000000000d1';
const OTHER_DEVICE_ID = '7a2d0000-0000-4000-8000-0000000000d2';
const SESSION_ID = '7a2d0000-0000-4000-8000-0000000000e1';
const LOCK_SQL = 'SELECT "id" FROM "Customer" WHERE "id" = ?::uuid FOR UPDATE';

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

interface FindArgs {
  where: Record<string, unknown>;
  select: Record<string, unknown>;
  orderBy?: unknown;
}

interface WriteArgs {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
  select?: Record<string, unknown>;
}

function setup({
  inScope = true,
  device = { id: DEVICE_ID, name: 'Máy 1', revokedAt: null } as Record<string, unknown> | null,
  session = { id: SESSION_ID, deviceId: DEVICE_ID, endedAt: null } as Record<
    string,
    unknown
  > | null,
  endedSessions = 2,
  devices = [] as unknown[],
  sessions = [] as unknown[],
} = {}) {
  const tx = {
    $queryRaw: jest.fn(() => Promise.resolve([])),
    customer: {
      findFirst: jest.fn<Promise<unknown>, [FindArgs]>(() =>
        Promise.resolve(inScope ? { id: CUSTOMER_ID } : null),
      ),
    },
    device: {
      findFirst: jest.fn<Promise<unknown>, [FindArgs]>(() => Promise.resolve(device)),
      update: jest.fn<Promise<unknown>, [WriteArgs]>(() => Promise.resolve({ id: DEVICE_ID })),
    },
    clientSession: {
      findFirst: jest.fn<Promise<unknown>, [FindArgs]>(() => Promise.resolve(session)),
      update: jest.fn<Promise<unknown>, [WriteArgs]>(() => Promise.resolve({ id: SESSION_ID })),
      updateMany: jest.fn<Promise<{ count: number }>, [WriteArgs]>(() =>
        Promise.resolve({ count: endedSessions }),
      ),
    },
  };
  const prisma = {
    customer: {
      findFirst: jest.fn<Promise<unknown>, [{ where: unknown }]>(() =>
        Promise.resolve(inScope ? { id: CUSTOMER_ID, ownerId: STAFF_A.id, deletedAt: null } : null),
      ),
    },
    device: { findMany: jest.fn<Promise<unknown[]>, [FindArgs]>(() => Promise.resolve(devices)) },
    clientSession: {
      findMany: jest.fn<Promise<unknown[]>, [FindArgs]>(() => Promise.resolve(sessions)),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const audit = { log: jest.fn<Promise<void>, [unknown, unknown?]>(() => Promise.resolve()) };
  const clock = { now: jest.fn(() => NOW) };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const service = new CustomerDevicesService(
    prisma as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    clock,
  );
  return { service, prisma, tx, audit, clock, scope };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

function expectNotFound(err: AppException): void {
  expect(err.getStatus()).toBe(404);
  expect(err.code).toBe(ErrorCode.NOT_FOUND);
  expect(err.details).toEqual({});
}

type Setup = ReturnType<typeof setup>;
type Op = (service: CustomerDevicesService, id: string, childId: string) => Promise<unknown>;

const READS: [string, Op][] = [
  ['listDevices', (service, id) => service.listDevices(id, STAFF_A)],
  ['listSessions', (service, id) => service.listSessions(id, STAFF_A)],
];
const WRITES: [string, Op][] = [
  ['revokeDevice', (service, id, childId) => service.revokeDevice(id, childId, STAFF_A)],
  ['revokeSession', (service, id, childId) => service.revokeSession(id, childId, STAFF_A)],
];

function expectNoWrite({ tx, audit }: Setup): void {
  expect(tx.device.update).not.toHaveBeenCalled();
  expect(tx.clientSession.update).not.toHaveBeenCalled();
  expect(tx.clientSession.updateMany).not.toHaveBeenCalled();
  expect(audit.log).not.toHaveBeenCalled();
}

describe('CustomerDevicesService', () => {
  it.each([...READS, ...WRITES])(
    '%s answers 404 for a malformed customer id before touching the DB',
    async (_name, op) => {
      const ctx = setup();
      for (const id of ['abc', '', `${CUSTOMER_ID}x`]) {
        expectNotFound(await errorOf(op(ctx.service, id, DEVICE_ID)));
      }
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.prisma.customer.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.device.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.clientSession.findMany).not.toHaveBeenCalled();
      expectNoWrite(ctx);
    },
  );

  it.each(WRITES)(
    '%s answers 404 for a malformed device / session id before touching the DB',
    async (_name, op) => {
      const ctx = setup();
      for (const childId of ['abc', '', `${DEVICE_ID}x`]) {
        expectNotFound(await errorOf(op(ctx.service, CUSTOMER_ID, childId)));
      }
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.$queryRaw).not.toHaveBeenCalled();
      expectNoWrite(ctx);
    },
  );

  it.each(READS)('%s answers 404 for a customer out of scope', async (_name, op) => {
    const ctx = setup({ inScope: false });
    expectNotFound(await errorOf(op(ctx.service, CUSTOMER_ID, DEVICE_ID)));

    const [args] = ctx.prisma.customer.findFirst.mock.calls[0]!;
    expect(args.where).toEqual(ctx.scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }));
    expect(ctx.prisma.device.findMany).not.toHaveBeenCalled();
    expect(ctx.prisma.clientSession.findMany).not.toHaveBeenCalled();
  });

  it.each(WRITES)(
    '%s locks the customer row, reads it back in scope and answers 404 without writing when out of scope',
    async (_name, op) => {
      const ctx = setup({ inScope: false });
      expectNotFound(await errorOf(op(ctx.service, CUSTOMER_ID.toUpperCase(), DEVICE_ID)));

      const [strings, id] = ctx.tx.$queryRaw.mock.calls[0] as unknown as [
        TemplateStringsArray,
        string,
      ];
      expect(strings.join('?')).toBe(LOCK_SQL);
      expect(id).toBe(CUSTOMER_ID);
      const [args] = ctx.tx.customer.findFirst.mock.calls[0]!;
      expect(args.where).toEqual(ctx.scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }));
      expect(args.select).toEqual({ id: true });
      expect(ctx.tx.device.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.clientSession.findFirst).not.toHaveBeenCalled();
      expectNoWrite(ctx);
    },
  );

  describe('listDevices', () => {
    it('reads every device of the customer in scope, active first, without the fingerprint', async () => {
      const { service, prisma, scope } = setup({
        devices: [
          {
            id: DEVICE_ID,
            name: 'Máy 1',
            os: 'macOS 15.1',
            appVersion: '1.2.0',
            firstSeenAt: new Date('2026-12-01T03:00:00.000Z'),
            lastSeenAt: new Date('2026-12-14T03:00:00.000Z'),
            revokedAt: null,
          },
          {
            id: OTHER_DEVICE_ID,
            name: 'Máy cũ',
            os: null,
            appVersion: null,
            firstSeenAt: new Date('2026-11-01T03:00:00.000Z'),
            lastSeenAt: new Date('2026-11-20T03:00:00.000Z'),
            revokedAt: new Date('2026-11-21T03:00:00.000Z'),
          },
        ],
      });

      const items = await service.listDevices(CUSTOMER_ID.toUpperCase(), STAFF_A);

      const [customerArgs] = prisma.customer.findFirst.mock.calls[0]!;
      expect(customerArgs.where).toEqual(scope.customerWhere(STAFF_A, { id: CUSTOMER_ID }));
      const [args] = prisma.device.findMany.mock.calls[0]!;
      expect(args.where).toEqual({ customerId: CUSTOMER_ID });
      expect(args.orderBy).toEqual([
        { revokedAt: { sort: 'desc', nulls: 'first' } },
        { lastSeenAt: 'desc' },
        { id: 'asc' },
      ]);
      expect(Object.keys(args.select).sort()).toEqual([
        'appVersion',
        'firstSeenAt',
        'id',
        'lastSeenAt',
        'name',
        'os',
        'revokedAt',
      ]);
      expect(items).toStrictEqual([
        {
          id: DEVICE_ID,
          name: 'Máy 1',
          os: 'macOS 15.1',
          appVersion: '1.2.0',
          firstSeenAt: '2026-12-01T03:00:00.000Z',
          lastSeenAt: '2026-12-14T03:00:00.000Z',
          revokedAt: null,
        },
        {
          id: OTHER_DEVICE_ID,
          name: 'Máy cũ',
          os: null,
          appVersion: null,
          firstSeenAt: '2026-11-01T03:00:00.000Z',
          lastSeenAt: '2026-11-20T03:00:00.000Z',
          revokedAt: '2026-11-21T03:00:00.000Z',
        },
      ]);
    });
  });

  describe('listSessions', () => {
    it('reads only the open sessions of the customer in scope, newest first, without the token hash', async () => {
      const { service, prisma } = setup({
        sessions: [
          {
            id: SESSION_ID,
            ip: '1.2.3.4',
            appVersion: '1.2.0',
            startedAt: new Date('2026-12-15T01:00:00.000Z'),
            lastHeartbeatAt: new Date('2026-12-15T04:55:00.000Z'),
            device: { id: DEVICE_ID, name: 'Máy 1' },
          },
        ],
      });

      const items = await service.listSessions(CUSTOMER_ID, ADMIN);

      const [args] = prisma.clientSession.findMany.mock.calls[0]!;
      expect(args.where).toEqual({ customerId: CUSTOMER_ID, endedAt: null });
      expect(args.orderBy).toEqual([{ startedAt: 'desc' }, { id: 'asc' }]);
      expect(args.select).not.toHaveProperty('tokenHash');
      expect(args.select).toEqual({
        id: true,
        ip: true,
        appVersion: true,
        startedAt: true,
        lastHeartbeatAt: true,
        device: { select: { id: true, name: true } },
      });
      expect(items).toStrictEqual([
        {
          id: SESSION_ID,
          deviceId: DEVICE_ID,
          deviceName: 'Máy 1',
          ip: '1.2.3.4',
          appVersion: '1.2.0',
          startedAt: '2026-12-15T01:00:00.000Z',
          lastHeartbeatAt: '2026-12-15T04:55:00.000Z',
        },
      ]);
    });
  });

  describe('revokeDevice', () => {
    it('revokes the device and ends only its open sessions, after locking the customer', async () => {
      const { service, tx, audit, clock } = setup();

      await expect(
        service.revokeDevice(CUSTOMER_ID.toUpperCase(), DEVICE_ID.toUpperCase(), STAFF_A),
      ).resolves.toBeUndefined();

      const [findArgs] = tx.device.findFirst.mock.calls[0]!;
      expect(findArgs.where).toEqual({ id: DEVICE_ID, customerId: CUSTOMER_ID });
      expect(tx.device.update).toHaveBeenCalledWith({
        where: { id: DEVICE_ID },
        data: { revokedAt: NOW, revokedById: STAFF_A.id },
        select: { id: true },
      });
      expect(tx.clientSession.updateMany).toHaveBeenCalledWith({
        where: { deviceId: DEVICE_ID, endedAt: null },
        data: { endedAt: NOW, endReason: 'DEVICE_REVOKED' },
      });
      expect(audit.log).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalledWith(
        {
          action: AuditAction.DEVICE_REVOKE,
          entityType: AuditEntityType.DEVICE,
          entityId: DEVICE_ID,
          customerId: CUSTOMER_ID,
          before: { name: 'Máy 1', revokedAt: null, revokedById: null },
          after: { name: 'Máy 1', revokedAt: NOW, revokedById: STAFF_A.id, endedSessions: 2 },
        },
        tx,
      );

      // Khóa khách trước mọi lệnh đọc / ghi khác; giờ đọc sau khi có khóa.
      const lockOrder = tx.$queryRaw.mock.invocationCallOrder[0]!;
      for (const mock of [
        tx.customer.findFirst,
        tx.device.findFirst,
        tx.device.update,
        tx.clientSession.updateMany,
        audit.log,
        clock.now,
      ]) {
        expect(mock.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
      }
      expect(tx.customer.findFirst.mock.invocationCallOrder[0]).toBeLessThan(
        tx.device.findFirst.mock.invocationCallOrder[0]!,
      );
    });

    it('answers 404 without writing when the device belongs to another customer', async () => {
      const ctx = setup({ device: null });
      expectNotFound(await errorOf(ctx.service.revokeDevice(CUSTOMER_ID, OTHER_DEVICE_ID, ADMIN)));

      const [findArgs] = ctx.tx.device.findFirst.mock.calls[0]!;
      expect(findArgs.where).toEqual({ id: OTHER_DEVICE_ID, customerId: CUSTOMER_ID });
      expectNoWrite(ctx);
    });

    it('does nothing for a device already revoked', async () => {
      const ctx = setup({
        device: { id: DEVICE_ID, name: 'Máy 1', revokedAt: new Date('2026-12-01T00:00:00.000Z') },
      });

      await expect(
        ctx.service.revokeDevice(CUSTOMER_ID, DEVICE_ID, STAFF_A),
      ).resolves.toBeUndefined();

      expectNoWrite(ctx);
      expect(ctx.clock.now).not.toHaveBeenCalled();
    });

    it('never puts a token or token hash in the audit row', async () => {
      const { service, audit } = setup();
      await service.revokeDevice(CUSTOMER_ID, DEVICE_ID, STAFF_A);

      const [entry] = audit.log.mock.calls[0]!;
      const json = JSON.stringify(buildAuditLogData(entry as never, null));
      expect(json).not.toMatch(/token/i);
    });
  });

  describe('revokeSession', () => {
    it('ends the open session with REVOKED_BY_ADMIN and keeps the device, after locking the customer', async () => {
      const { service, tx, audit, clock } = setup();

      await expect(
        service.revokeSession(CUSTOMER_ID, SESSION_ID.toUpperCase(), ADMIN),
      ).resolves.toBeUndefined();

      const [findArgs] = tx.clientSession.findFirst.mock.calls[0]!;
      expect(findArgs.where).toEqual({ id: SESSION_ID, customerId: CUSTOMER_ID });
      expect(findArgs.select).toEqual({ id: true, deviceId: true, endedAt: true });
      expect(tx.clientSession.update).toHaveBeenCalledWith({
        where: { id: SESSION_ID },
        data: { endedAt: NOW, endReason: 'REVOKED_BY_ADMIN' },
        select: { id: true },
      });
      expect(tx.device.update).not.toHaveBeenCalled();
      expect(tx.clientSession.updateMany).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalledWith(
        {
          action: AuditAction.SESSION_REVOKE,
          entityType: AuditEntityType.CLIENT_SESSION,
          entityId: SESSION_ID,
          customerId: CUSTOMER_ID,
          before: { deviceId: DEVICE_ID, endedAt: null, endReason: null },
          after: { deviceId: DEVICE_ID, endedAt: NOW, endReason: 'REVOKED_BY_ADMIN' },
        },
        tx,
      );

      const lockOrder = tx.$queryRaw.mock.invocationCallOrder[0]!;
      for (const mock of [
        tx.customer.findFirst,
        tx.clientSession.findFirst,
        tx.clientSession.update,
        audit.log,
        clock.now,
      ]) {
        expect(mock.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
      }
      const [args] = tx.customer.findFirst.mock.calls[0]!;
      expect(args.where).toEqual(
        new CustomerScopeService({} as PrismaService).customerWhere(ADMIN, { id: CUSTOMER_ID }),
      );
    });

    it('answers 404 without writing when the session belongs to another customer', async () => {
      const ctx = setup({ session: null });
      expectNotFound(await errorOf(ctx.service.revokeSession(CUSTOMER_ID, SESSION_ID, STAFF_A)));
      expectNoWrite(ctx);
    });

    it('does nothing for a session already ended', async () => {
      const ctx = setup({
        session: {
          id: SESSION_ID,
          deviceId: DEVICE_ID,
          endedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      });

      await expect(
        ctx.service.revokeSession(CUSTOMER_ID, SESSION_ID, STAFF_A),
      ).resolves.toBeUndefined();

      expectNoWrite(ctx);
      expect(ctx.clock.now).not.toHaveBeenCalled();
    });

    it('never selects nor logs a token or token hash', async () => {
      const { service, tx, audit } = setup();
      await service.revokeSession(CUSTOMER_ID, SESSION_ID, STAFF_A);

      const [findArgs] = tx.clientSession.findFirst.mock.calls[0]!;
      expect(findArgs.select).not.toHaveProperty('tokenHash');
      const [entry] = audit.log.mock.calls[0]!;
      const json = JSON.stringify(buildAuditLogData(entry as never, null));
      expect(json).not.toMatch(/token/i);
    });
  });
});
