import {
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  type AnnouncementCreate,
  type AnnouncementUpdate,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  LICENSE_ANNOUNCEMENT_KEYS,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { AnnouncementsService } from './announcements.service';

const ID = '9c4f0000-0000-4000-8000-000000000001';
const NEW_ID = '9c4f0000-0000-4000-8000-0000000000aa';
const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
const STAFF_A: ScopeUser = { id: '5e0a0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const ADMIN: ScopeUser = { id: '5e0a0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const NOW = new Date('2026-12-12T05:00:00.000Z');
const CREATED_AT = new Date('2026-12-01T00:00:00.000Z');
const STARTS_AT = new Date('2026-12-10T01:00:00.000Z');
const ENDS_AT = new Date('2026-12-20T01:00:00.000Z');
const LOCK_SQL = 'SELECT id FROM "Announcement" WHERE id = ?::uuid FOR UPDATE';

function announcementRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    title: 'Bảo trì',
    content: 'Dòng 1\nDòng 2',
    level: 'INFO' as const,
    target: 'OWNER' as 'ALL' | 'PLAN' | 'OWNER',
    planId: null as string | null,
    createdById: STAFF_A.id,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT as Date | null,
    isActive: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

type AnnouncementRow = ReturnType<typeof announcementRow>;

interface SetupOptions {
  /** Thông báo trong phạm vi mà `findFirst` thấy (null: ngoài phạm vi, đã xóa, không có). */
  existing?: AnnouncementRow | null;
  /** Gói chưa xóa có tồn tại không. */
  planExists?: boolean;
  /** Dòng của `findMany` (danh sách, `activeFor`). */
  rows?: Record<string, unknown>[];
}

/** Service với Prisma và nhật ký giả. `steps` ghi thứ tự các bước. */
function setup({ existing = announcementRow(), planExists = true, rows = [] }: SetupOptions = {}) {
  const steps: string[] = [];
  const names = {
    plan: {
      count: jest.fn(() => {
        steps.push('check-plan');
        return Promise.resolve(planExists ? 1 : 0);
      }),
      findMany: jest.fn(({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(where.id.in.map((id) => ({ id, name: `Tên ${id.slice(-1)}` }))),
      ),
    },
    adminUser: {
      findMany: jest.fn(({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(where.id.in.map((id) => ({ id, fullName: `Người ${id.slice(-2)}` }))),
      ),
    },
  };
  const tx = {
    ...names,
    $queryRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      steps.push('lock');
      expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(LOCK_SQL);
      expect(values).toEqual([ID]);
      return Promise.resolve(existing ? [{ id: existing.id }] : []);
    }),
    announcement: {
      findFirst: jest.fn(() => Promise.resolve(existing)),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('create');
        return Promise.resolve(
          announcementRow({ ...data, id: NEW_ID, createdAt: NOW, updatedAt: NOW }),
        );
      }),
      update: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('update');
        return Promise.resolve({ ...existing, ...data, updatedAt: NOW });
      }),
      updateMany: jest.fn(() => {
        steps.push('soft-delete');
        return Promise.resolve({ count: existing ? 1 : 0 });
      }),
    },
  };
  const prisma = {
    ...names,
    announcement: {
      findMany: jest.fn(() => Promise.resolve(rows)),
      findFirst: jest.fn(() => Promise.resolve(existing)),
    },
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
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const service = new AnnouncementsService(
    prisma as unknown as PrismaService,
    scope,
    audit as unknown as AuditService,
    { now: () => NOW },
  );
  return { service, prisma, tx, audit, steps };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

function expectError(err: AppException, status: number, code: ErrorCode) {
  expect(err.getStatus()).toBe(status);
  expect(err.code).toBe(code);
}

function expectValidationError(err: AppException, field: string, message: string) {
  expectError(err, 400, ErrorCode.VALIDATION_ERROR);
  expect(err.details).toEqual({ fields: [{ field, message }] });
}

function auditEntry(audit: { log: jest.Mock }): Record<string, unknown> {
  expect(audit.log).toHaveBeenCalledTimes(1);
  const [entry] = audit.log.mock.calls[0] as [Record<string, unknown>];
  return entry;
}

function expectNoWrite(tx: ReturnType<typeof setup>['tx'], audit: { log: jest.Mock }) {
  expect(tx.announcement.create).not.toHaveBeenCalled();
  expect(tx.announcement.update).not.toHaveBeenCalled();
  expect(tx.announcement.updateMany).not.toHaveBeenCalled();
  expect(audit.log).not.toHaveBeenCalled();
}

const CREATE: AnnouncementCreate = {
  title: 'Bảo trì',
  content: 'Dòng 1\nDòng 2',
  level: 'WARNING',
  target: 'OWNER',
  isActive: true,
};

describe('AnnouncementsService.list', () => {
  it('reads the scoped live announcements, newest first, with plan and creator names', async () => {
    const rows = [
      announcementRow({ id: NEW_ID, target: 'PLAN', planId: G1, createdById: ADMIN.id }),
      announcementRow({ endsAt: null }),
    ];
    const { service, prisma } = setup({ rows });

    const items = await service.list(STAFF_A);

    expect(prisma.announcement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ deletedAt: null, createdById: STAFF_A.id }, {}] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(items).toEqual([
      {
        id: NEW_ID,
        title: 'Bảo trì',
        content: 'Dòng 1\nDòng 2',
        level: 'INFO',
        target: 'PLAN',
        planId: G1,
        planName: 'Tên 1',
        createdById: ADMIN.id,
        createdByName: 'Người ad',
        startsAt: STARTS_AT.toISOString(),
        endsAt: ENDS_AT.toISOString(),
        isActive: true,
        createdAt: CREATED_AT.toISOString(),
        updatedAt: CREATED_AT.toISOString(),
      },
      expect.objectContaining({
        id: ID,
        target: 'OWNER',
        planId: null,
        planName: null,
        createdByName: 'Người 0a',
        endsAt: null,
      }),
    ]);
  });

  it('lets ADMIN read every live announcement and skips the name reads when empty', async () => {
    const { service, prisma } = setup();

    expect(await service.list(ADMIN)).toEqual([]);
    expect(prisma.announcement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{ deletedAt: null }, {}] } }),
    );
    expect(prisma.adminUser.findMany).not.toHaveBeenCalled();
  });
});

describe('AnnouncementsService.get', () => {
  it('returns the scoped announcement with a lower-case id', async () => {
    const { service, prisma } = setup();

    const item = await service.get(STAFF_A, ID.toUpperCase());

    expect(item).toMatchObject({ id: ID, title: 'Bảo trì', createdByName: 'Người 0a' });
    expect(prisma.announcement.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ deletedAt: null, createdById: STAFF_A.id }, { id: ID }] },
      }),
    );
  });

  it.each(['abc', '', `${ID}x`])('answers 404 for the non-UUID id %p before the DB', async (id) => {
    const { service, prisma } = setup();
    expectError(await errorOf(service.get(ADMIN, id)), 404, ErrorCode.NOT_FOUND);
    expect(prisma.announcement.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 when nothing matches the scope', async () => {
    const { service } = setup({ existing: null });
    expectError(await errorOf(service.get(STAFF_A, ID)), 404, ErrorCode.NOT_FOUND);
  });
});

describe('AnnouncementsService.create', () => {
  it.each([
    ['ALL', { target: 'ALL' }],
    ['PLAN', { target: 'PLAN', planId: G1 }],
  ] as const)(
    'answers 403 to STAFF for %s without a transaction, write or audit',
    async (_n, body) => {
      const { service, prisma, tx, audit } = setup();

      const err = await errorOf(service.create(STAFF_A, { ...CREATE, ...body }));

      expectError(err, 403, ErrorCode.FORBIDDEN);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expectNoWrite(tx, audit);
    },
  );

  it('creates an OWNER announcement of STAFF with startsAt at CLOCK, planId null and audits it', async () => {
    const { service, tx, audit, steps } = setup();

    const item = await service.create(STAFF_A, { ...CREATE, planId: G1 });

    expect(tx.announcement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          title: 'Bảo trì',
          content: 'Dòng 1\nDòng 2',
          level: 'WARNING',
          target: 'OWNER',
          planId: null,
          createdById: STAFF_A.id,
          startsAt: NOW,
          endsAt: null,
          isActive: true,
        },
      }),
    );
    expect(tx.plan.count).not.toHaveBeenCalled();
    expect(steps).toEqual(['begin', 'create', 'audit', 'commit']);
    expect(item).toMatchObject({
      id: NEW_ID,
      target: 'OWNER',
      planId: null,
      planName: null,
      createdById: STAFF_A.id,
      startsAt: NOW.toISOString(),
      endsAt: null,
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.ANNOUNCEMENT_CREATE,
      entityType: AuditEntityType.ANNOUNCEMENT,
      entityId: NEW_ID,
      after: item,
    });
    expect(audit.log.mock.calls[0]).toContain(tx);
  });

  it('creates a PLAN announcement of ADMIN after checking the plan, with the given times', async () => {
    const { service, tx, steps } = setup();

    const item = await service.create(ADMIN, {
      ...CREATE,
      target: 'PLAN',
      planId: G1,
      startsAt: '2026-12-13T08:00:00+07:00',
      endsAt: ENDS_AT.toISOString(),
      isActive: false,
    });

    expect(tx.plan.count).toHaveBeenCalledWith({ where: { id: G1, deletedAt: null } });
    expect(steps).toEqual(['begin', 'check-plan', 'create', 'audit', 'commit']);
    expect(tx.announcement.create.mock.calls[0]![0].data).toMatchObject({
      target: 'PLAN',
      planId: G1,
      createdById: ADMIN.id,
      startsAt: new Date('2026-12-13T01:00:00.000Z'),
      endsAt: ENDS_AT,
      isActive: false,
    });
    expect(item).toMatchObject({ planId: G1, planName: 'Tên 1', createdByName: 'Người ad' });
  });

  it('answers 400 planId for an unknown or deleted plan, without writing', async () => {
    const { service, tx, audit } = setup({ planExists: false });

    const err = await errorOf(service.create(ADMIN, { ...CREATE, target: 'PLAN', planId: G2 }));

    expectValidationError(err, 'planId', ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it('answers 400 planId for PLAN without a plan (defensive, the schema blocks it first)', async () => {
    const { service, prisma } = setup();

    const err = await errorOf(service.create(ADMIN, { ...CREATE, target: 'PLAN' }));

    expectValidationError(err, 'planId', ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['equal to CLOCK when startsAt is missing', undefined, NOW.toISOString()],
    ['before CLOCK when startsAt is missing', undefined, '2026-12-12T04:59:59.000Z'],
    ['equal to startsAt', STARTS_AT.toISOString(), STARTS_AT.toISOString()],
  ])('answers 400 endsAt for an end %s', async (_name, startsAt, endsAt) => {
    const { service, prisma } = setup();

    const err = await errorOf(service.create(ADMIN, { ...CREATE, startsAt, endsAt }));

    expectValidationError(err, 'endsAt', ANNOUNCEMENT_TIME_ORDER_MESSAGE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('AnnouncementsService.update', () => {
  it.each(['abc', `${ID}0`])('answers 404 for the non-UUID id %p before the DB', async (id) => {
    const { service, prisma } = setup();
    expectError(await errorOf(service.update(ADMIN, id, { title: 'X' })), 404, ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('locks the row, reads it in scope and answers 404 out of scope without writing', async () => {
    const { service, tx, audit, steps } = setup({ existing: null });

    const err = await errorOf(service.update(STAFF_A, ID, { title: 'X' }));

    expectError(err, 404, ErrorCode.NOT_FOUND);
    expect(steps).toEqual(['begin', 'lock']);
    expect(tx.announcement.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ deletedAt: null, createdById: STAFF_A.id }, { id: ID }] },
      }),
    );
    expectNoWrite(tx, audit);
  });

  it.each<[string, AnnouncementRow, AnnouncementUpdate]>([
    ['own OWNER to ALL', announcementRow(), { target: 'ALL' }],
    ['own OWNER to PLAN', announcementRow(), { target: 'PLAN', planId: G1 }],
    [
      'own row stored as ALL, without target OWNER',
      announcementRow({ target: 'ALL' }),
      { title: 'X' },
    ],
    ['own row stored as PLAN, nothing sent', announcementRow({ target: 'PLAN', planId: G1 }), {}],
  ])('answers 403 to STAFF for %s, without writing', async (_name, existing, input) => {
    const { service, tx, audit } = setup({ existing });

    const err = await errorOf(service.update(STAFF_A, ID, input));

    expectError(err, 403, ErrorCode.FORBIDDEN);
    expect(tx.plan.count).not.toHaveBeenCalled();
    expectNoWrite(tx, audit);
  });

  it('lets STAFF move a row stored as ALL back to OWNER, dropping nothing else', async () => {
    const { service, tx, audit } = setup({ existing: announcementRow({ target: 'ALL' }) });

    await service.update(STAFF_A, ID, { target: 'OWNER', title: 'Mới' });

    expect(tx.announcement.update.mock.calls[0]![0].data).toEqual({
      title: 'Mới',
      target: 'OWNER',
    });
    expect(auditEntry(audit)).toMatchObject({ action: AuditAction.ANNOUNCEMENT_UPDATE });
  });

  it('writes nothing and audits nothing when nothing changes', async () => {
    const { service, tx, audit, steps } = setup();

    const item = await service.update(STAFF_A, ID, {
      title: 'Bảo trì',
      startsAt: '2026-12-10T08:00:00+07:00',
      endsAt: ENDS_AT.toISOString(),
      target: 'OWNER',
      planId: G1,
      isActive: true,
    });

    expect(steps).toEqual(['begin', 'lock', 'commit']);
    expectNoWrite(tx, audit);
    expect(item).toMatchObject({ id: ID, title: 'Bảo trì' });
  });

  it.each([
    [true, AuditAction.ANNOUNCEMENT_ACTIVATE],
    [false, AuditAction.ANNOUNCEMENT_DEACTIVATE],
  ])('audits isActive = %p alone as %s', async (isActive, action) => {
    const { service, audit } = setup({ existing: announcementRow({ isActive: !isActive }) });

    const item = await service.update(STAFF_A, ID, { isActive });

    expect(item.isActive).toBe(isActive);
    expect(auditEntry(audit)).toEqual({
      action,
      entityType: AuditEntityType.ANNOUNCEMENT,
      entityId: ID,
      before: { isActive: !isActive },
      after: { isActive },
    });
  });

  it('audits isActive with another field as ANNOUNCEMENT_UPDATE, times as ISO', async () => {
    const { service, audit, tx } = setup();
    const endsAt = '2026-12-25T01:00:00.000Z';

    await service.update(STAFF_A, ID, { isActive: false, endsAt });

    expect(tx.announcement.update.mock.calls[0]![0]).toMatchObject({
      where: { id: ID },
      data: { endsAt: new Date(endsAt), isActive: false },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.ANNOUNCEMENT_UPDATE,
      entityType: AuditEntityType.ANNOUNCEMENT,
      entityId: ID,
      before: { endsAt: ENDS_AT.toISOString(), isActive: true },
      after: { endsAt, isActive: false },
    });
  });

  it('sets planId to null when ADMIN moves a PLAN announcement to ALL', async () => {
    const { service, tx, audit } = setup({
      existing: announcementRow({ target: 'PLAN', planId: G1, createdById: ADMIN.id }),
    });

    await service.update(ADMIN, ID, { target: 'ALL' });

    expect(tx.announcement.update.mock.calls[0]![0].data).toEqual({
      target: 'ALL',
      planId: null,
    });
    expect(tx.plan.count).not.toHaveBeenCalled();
    expect(auditEntry(audit)).toMatchObject({
      before: { target: 'PLAN', planId: G1 },
      after: { target: 'ALL', planId: null },
    });
  });

  it('ignores a planId sent for a target other than PLAN', async () => {
    const { service, tx, audit } = setup();

    await service.update(ADMIN, ID, { planId: G1 });

    expectNoWrite(tx, audit);
  });

  it('checks the plan when ADMIN moves to PLAN or changes the plan', async () => {
    const toPlan = setup();
    await toPlan.service.update(ADMIN, ID, { target: 'PLAN', planId: G2 });
    expect(toPlan.tx.plan.count).toHaveBeenCalledWith({ where: { id: G2, deletedAt: null } });
    expect(toPlan.tx.announcement.update.mock.calls[0]![0].data).toEqual({
      target: 'PLAN',
      planId: G2,
    });

    const unknown = setup({
      existing: announcementRow({ target: 'PLAN', planId: G1 }),
      planExists: false,
    });
    const err = await errorOf(unknown.service.update(ADMIN, ID, { planId: G2 }));
    expectValidationError(err, 'planId', ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE);
    expectNoWrite(unknown.tx, unknown.audit);
  });

  it('does not re-check the stored plan when only the title changes', async () => {
    const { service, tx } = setup({ existing: announcementRow({ target: 'PLAN', planId: G1 }) });

    await service.update(ADMIN, ID, { title: 'Mới' });

    expect(tx.plan.count).not.toHaveBeenCalled();
  });

  it.each<[string, AnnouncementUpdate]>([
    ['PLAN without a plan', { target: 'PLAN' }],
    ['PLAN with a null plan', { target: 'PLAN', planId: null }],
  ])('answers 400 planId for %s', async (_name, input) => {
    const { service, tx, audit } = setup();

    const err = await errorOf(service.update(ADMIN, ID, input));

    expectValidationError(err, 'planId', ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it.each<[string, AnnouncementUpdate]>([
    ['an end before the stored start', { endsAt: '2026-12-09T00:00:00.000Z' }],
    ['an end equal to the stored start', { endsAt: STARTS_AT.toISOString() }],
    ['a start after the stored end', { startsAt: '2026-12-21T00:00:00.000Z' }],
  ])('answers 400 endsAt for %s', async (_name, input) => {
    const { service, tx, audit } = setup();

    const err = await errorOf(service.update(ADMIN, ID, input));

    expectValidationError(err, 'endsAt', ANNOUNCEMENT_TIME_ORDER_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it('accepts a start after the stored end when the end is cleared', async () => {
    const { service, tx } = setup();

    await service.update(ADMIN, ID, { startsAt: '2026-12-21T00:00:00.000Z', endsAt: null });

    expect(tx.announcement.update.mock.calls[0]![0].data).toEqual({
      startsAt: new Date('2026-12-21T00:00:00.000Z'),
      endsAt: null,
    });
  });
});

describe('AnnouncementsService.remove', () => {
  it('answers 404 for a non-UUID id before the DB', async () => {
    const { service, prisma } = setup();
    expectError(await errorOf(service.remove(ADMIN, 'abc')), 404, ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('soft-deletes in scope and audits the deletion', async () => {
    const { service, tx, audit, steps } = setup();

    await service.remove(STAFF_A, ID.toUpperCase());

    expect(tx.announcement.updateMany).toHaveBeenCalledWith({
      where: { AND: [{ deletedAt: null, createdById: STAFF_A.id }, { id: ID }] },
      data: { deletedAt: NOW },
    });
    expect(steps).toEqual(['begin', 'soft-delete', 'audit', 'commit']);
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.ANNOUNCEMENT_DELETE,
      entityType: AuditEntityType.ANNOUNCEMENT,
      entityId: ID,
      before: { deletedAt: null },
      after: { deletedAt: NOW },
    });
  });

  it('answers 404 out of scope without auditing', async () => {
    const { service, audit } = setup({ existing: null });

    expectError(await errorOf(service.remove(STAFF_A, ID)), 404, ErrorCode.NOT_FOUND);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('AnnouncementsService.activeFor', () => {
  const OWNER = '5e0a0000-0000-4000-8000-0000000000b0';
  const live = {
    deletedAt: null,
    isActive: true,
    startsAt: { lte: NOW },
  };

  it('asks the DB for the live announcements of the customer, PLAN included when it has a plan', async () => {
    const { service, prisma } = setup();

    await service.activeFor({ ownerId: OWNER, currentPlanId: G1 }, NOW);

    expect(prisma.announcement.findMany).toHaveBeenCalledWith({
      where: {
        ...live,
        AND: [
          { OR: [{ endsAt: null }, { endsAt: { gt: NOW } }] },
          {
            OR: [
              { target: 'ALL' },
              { target: 'PLAN', planId: G1 },
              { target: 'OWNER', createdById: OWNER },
            ],
          },
        ],
      },
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, content: true, level: true },
    });
  });

  it('leaves PLAN out for a customer without a plan', async () => {
    const { service, prisma } = setup();

    await service.activeFor({ ownerId: OWNER, currentPlanId: null }, NOW);

    const [args] = prisma.announcement.findMany.mock.calls[0] as unknown as [
      { where: { AND: [unknown, { OR: unknown[] }] } },
    ];
    expect(args.where.AND[1].OR).toEqual([
      { target: 'ALL' },
      { target: 'OWNER', createdById: OWNER },
    ]);
  });

  it('returns exactly the 4 keys in order, and uses the given client', async () => {
    const rows = [
      { level: 'WARNING', content: 'A\nB', title: 'Một', id: ID, target: 'ALL' },
      { id: NEW_ID, title: 'Hai', content: 'C', level: 'INFO' },
    ];
    const { service, prisma } = setup();
    const db = { announcement: { findMany: jest.fn(() => Promise.resolve(rows)) } };

    const items = await service.activeFor(
      { ownerId: OWNER, currentPlanId: null },
      NOW,
      db as never,
    );

    expect(prisma.announcement.findMany).not.toHaveBeenCalled();
    expect(items).toEqual([
      { id: ID, title: 'Một', content: 'A\nB', level: 'WARNING' },
      { id: NEW_ID, title: 'Hai', content: 'C', level: 'INFO' },
    ]);
    for (const item of items) {
      expect(Object.keys(item)).toEqual([...LICENSE_ANNOUNCEMENT_KEYS]);
    }
  });
});
