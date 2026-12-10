import {
  AdminRole,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  type PlanCreate,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import { PLAN_LOCK_NS, PlansService } from './plans.service';

const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
const G3 = '6f1c0000-0000-4000-8000-000000000003';
const NEW_ID = '6f1c0000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-15T05:00:00Z');
const CREATED_AT = new Date('2026-12-01T00:00:00Z');
const PLAN_ORDER = [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }];

function planRow(overrides: Record<string, unknown> = {}) {
  return {
    id: G1,
    name: 'Gói 3 tháng',
    description: null,
    durationValue: 3,
    durationUnit: 'MONTH',
    price: 1_250_000,
    maxDevices: 1,
    sortOrder: 0,
    isActive: true,
    isDefaultRenewal: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

interface SetupOptions {
  /** Gói chưa xóa mà `findFirst` theo id trả về (null: không có / đã xóa). */
  existing?: ReturnType<typeof planRow> | null;
  /** id gói đang có cờ mặc định khi gia hạn (ngoài gói đang sửa), hoặc null. */
  defaultPlanId?: string | null;
  /** `_max.sortOrder` của gói chưa xóa. */
  maxSortOrder?: number | null;
  /** Gói chưa xóa (theo thứ tự hiện tại) cho reorder. */
  live?: { id: string; sortOrder: number }[];
}

type Where = Record<string, unknown>;

/** Service với Prisma và nhật ký giả. `steps` ghi thứ tự các bước. */
function setup({
  existing = planRow(),
  defaultPlanId = null,
  maxSortOrder = null,
  live = [],
}: SetupOptions = {}) {
  const steps: string[] = [];
  let updated: Record<string, unknown> = {};
  const tx = {
    $executeRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      steps.push('lock');
      expect(strings.join('?')).toBe('SELECT pg_advisory_xact_lock(?::int4, 0)');
      expect(values).toEqual([PLAN_LOCK_NS]);
      return Promise.resolve(0);
    }),
    plan: {
      aggregate: jest.fn(() => Promise.resolve({ _max: { sortOrder: maxSortOrder } })),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('create');
        return Promise.resolve(planRow({ ...data, id: NEW_ID }));
      }),
      findFirst: jest.fn(({ where }: { where: Where }) => {
        if (where.isDefaultRenewal === true) {
          return Promise.resolve(defaultPlanId ? { id: defaultPlanId } : null);
        }
        return Promise.resolve(existing);
      }),
      updateMany: jest.fn(({ where, data }: { where: Where; data: Record<string, unknown> }) => {
        if (where.isDefaultRenewal === true) {
          steps.push('clear-default');
          return Promise.resolve({ count: 1 });
        }
        steps.push('update');
        updated = data;
        return Promise.resolve({ count: existing ? 1 : 0 });
      }),
      update: jest.fn(({ where }: { where: { id: string } }) => {
        steps.push(`sort ${where.id}`);
        return Promise.resolve(planRow({ id: where.id }));
      }),
      // Lần đọc tập id của reorder chọn `{ id, sortOrder }`; lần đọc danh sách chọn đủ cột.
      findMany: jest.fn(({ select }: { select: Record<string, boolean> }) =>
        Promise.resolve(select.name ? live.map((row) => planRow(row)) : live),
      ),
      findUniqueOrThrow: jest.fn(() => Promise.resolve({ ...existing, ...updated })),
    },
  };
  const prisma = {
    plan: { findMany: jest.fn(() => Promise.resolve([planRow()])) },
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
  const service = new PlansService(
    prisma as unknown as PrismaService,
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

function auditEntry(audit: { log: jest.Mock }): Record<string, unknown> {
  expect(audit.log).toHaveBeenCalledTimes(1);
  const [entry] = audit.log.mock.calls[0] as [Record<string, unknown>];
  return entry;
}

const CREATE: PlanCreate = {
  name: 'Gói năm',
  description: null,
  durationValue: 1,
  durationUnit: 'YEAR',
  price: 4_000_000,
  maxDevices: 2,
  isActive: true,
  isDefaultRenewal: false,
};

describe('PlansService.list', () => {
  it('shows ADMIN every live plan in display order', async () => {
    const { service, prisma } = setup();
    const items = await service.list({ role: AdminRole.ADMIN });
    expect(prisma.plan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null }, orderBy: PLAN_ORDER }),
    );
    expect(items).toEqual([
      {
        ...planRow(),
        createdAt: CREATED_AT.toISOString(),
        updatedAt: CREATED_AT.toISOString(),
      },
    ]);
  });

  it('shows STAFF (and any other role, fail closed) only live plans on sale', async () => {
    for (const role of [AdminRole.STAFF, 'OTHER']) {
      const { service, prisma } = setup();
      await service.list({ role: role as AdminRole });
      expect(prisma.plan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletedAt: null, isActive: true },
          orderBy: PLAN_ORDER,
        }),
      );
    }
  });
});

describe('PlansService ids', () => {
  it.each(['abc', `${G1}x`, ''])(
    'answers 404 for the malformed id "%s" without touching Prisma',
    async (rawId) => {
      const { service, prisma } = setup();
      for (const call of [service.update(rawId, { name: 'X' }), service.remove(rawId)]) {
        const err = await errorOf(call);
        expect(err.code).toBe(ErrorCode.NOT_FOUND);
        expect(err.getStatus()).toBe(404);
      }
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('looks the plan up by its lowercase id among live plans', async () => {
    const { service, tx } = setup();
    await service.update(G1.toUpperCase(), { name: 'Gói mới' });
    expect(tx.plan.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, id: G1 } }),
    );
  });
});

describe('PlansService.create', () => {
  it('appends the plan after the last live plan and audits it', async () => {
    const { service, tx, audit, steps } = setup({ maxSortOrder: 4 });
    const item = await service.create(CREATE);

    expect(tx.plan.aggregate).toHaveBeenCalledWith({
      where: { deletedAt: null },
      _max: { sortOrder: true },
    });
    expect(tx.plan.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { ...CREATE, sortOrder: 5 } }),
    );
    expect(item).toMatchObject({ id: NEW_ID, sortOrder: 5, name: 'Gói năm' });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_CREATE,
      entityType: AuditEntityType.PLAN,
      entityId: NEW_ID,
      after: item,
    });
    expect(steps).toEqual(['begin', 'lock', 'create', 'audit', 'commit']);
  });

  it('starts at sortOrder 0 when there is no live plan', async () => {
    const { service, tx } = setup({ maxSortOrder: null });
    await service.create(CREATE);
    expect(tx.plan.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sortOrder: 0 }) as unknown }),
    );
  });

  it('clears the old default inside the lock when the new plan is the default', async () => {
    const { service, tx, audit, steps } = setup({ defaultPlanId: G2 });
    const item = await service.create({ ...CREATE, isDefaultRenewal: true });

    expect(tx.plan.updateMany).toHaveBeenCalledWith({
      where: { isDefaultRenewal: true },
      data: { isDefaultRenewal: false },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_CREATE,
      entityType: AuditEntityType.PLAN,
      entityId: NEW_ID,
      before: { defaultRenewalPlanId: G2 },
      after: { ...item, defaultRenewalPlanId: NEW_ID },
    });
    expect(steps).toEqual(['begin', 'lock', 'clear-default', 'create', 'audit', 'commit']);
  });
});

describe('PlansService.update', () => {
  it('does not write or audit when nothing changes', async () => {
    const { service, tx, audit } = setup();
    for (const input of [
      {},
      { name: 'Gói 3 tháng', price: 1_250_000, isActive: true, description: null },
      { isDefaultRenewal: false },
    ]) {
      const item = await service.update(G1, input);
      expect(item).toMatchObject({ id: G1, name: 'Gói 3 tháng' });
    }
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('answers 404 for a deleted or unknown plan without writing', async () => {
    const { service, tx, audit } = setup({ existing: null });
    const err = await errorOf(service.update(G1, { name: 'X' }));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('records PLAN_DEACTIVATE when only isActive turns off', async () => {
    const { service, tx, audit, steps } = setup();
    const item = await service.update(G1, { isActive: false, name: 'Gói 3 tháng' });

    expect(tx.plan.updateMany).toHaveBeenCalledWith({
      where: { deletedAt: null, id: G1 },
      data: { isActive: false },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_DEACTIVATE,
      entityType: AuditEntityType.PLAN,
      entityId: G1,
      before: { isActive: true },
      after: { isActive: false },
    });
    expect(item.isActive).toBe(false);
    expect(steps).toEqual(['begin', 'lock', 'update', 'audit', 'commit']);
  });

  it('records PLAN_ACTIVATE when only isActive turns on', async () => {
    const { service, audit } = setup({ existing: planRow({ isActive: false }) });
    await service.update(G1, { isActive: true });
    expect(auditEntry(audit)).toMatchObject({
      action: AuditAction.PLAN_ACTIVATE,
      before: { isActive: false },
      after: { isActive: true },
    });
  });

  it('sets the default after clearing the other default plans, under the lock', async () => {
    const { service, tx, audit, steps } = setup({ defaultPlanId: G2 });
    const item = await service.update(G1, { isDefaultRenewal: true });

    expect(tx.plan.updateMany).toHaveBeenNthCalledWith(1, {
      where: { isDefaultRenewal: true, id: { not: G1 } },
      data: { isDefaultRenewal: false },
    });
    expect(tx.plan.updateMany).toHaveBeenNthCalledWith(2, {
      where: { deletedAt: null, id: G1 },
      data: { isDefaultRenewal: true },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_SET_DEFAULT_RENEWAL,
      entityType: AuditEntityType.PLAN,
      entityId: G1,
      before: { isDefaultRenewal: false, defaultRenewalPlanId: G2 },
      after: { isDefaultRenewal: true, defaultRenewalPlanId: G1 },
    });
    expect(item.isDefaultRenewal).toBe(true);
    expect(steps).toEqual(['begin', 'lock', 'clear-default', 'update', 'audit', 'commit']);
  });

  it('records a null previous default when no plan was the default', async () => {
    const { service, audit, steps } = setup({ defaultPlanId: null });
    await service.update(G1, { isDefaultRenewal: true });
    expect(auditEntry(audit)).toMatchObject({
      before: { isDefaultRenewal: false, defaultRenewalPlanId: null },
      after: { isDefaultRenewal: true, defaultRenewalPlanId: G1 },
    });
    expect(steps).toEqual(['begin', 'lock', 'update', 'audit', 'commit']);
  });

  it('records PLAN_UPDATE with only the changed fields when several fields change', async () => {
    const { service, audit } = setup({ defaultPlanId: G2 });
    await service.update(G1, {
      name: 'Gói quý',
      price: 1_250_000,
      maxDevices: 2,
      isActive: false,
      isDefaultRenewal: true,
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_UPDATE,
      entityType: AuditEntityType.PLAN,
      entityId: G1,
      before: {
        name: 'Gói 3 tháng',
        maxDevices: 1,
        isActive: true,
        isDefaultRenewal: false,
        defaultRenewalPlanId: G2,
      },
      after: {
        name: 'Gói quý',
        maxDevices: 2,
        isActive: false,
        isDefaultRenewal: true,
        defaultRenewalPlanId: G1,
      },
    });
  });

  it('records PLAN_UPDATE without touching other plans when the default flag is removed', async () => {
    const { service, tx, audit } = setup({ existing: planRow({ isDefaultRenewal: true }) });
    await service.update(G1, { isDefaultRenewal: false });
    expect(tx.plan.updateMany).toHaveBeenCalledTimes(1);
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_UPDATE,
      entityType: AuditEntityType.PLAN,
      entityId: G1,
      before: { isDefaultRenewal: true },
      after: { isDefaultRenewal: false },
    });
  });
});

describe('PlansService.remove', () => {
  it('soft-deletes with the clock time and audits it, touching nothing else', async () => {
    const { service, tx, audit, steps } = setup();
    await service.remove(G1);
    expect(tx.plan.updateMany).toHaveBeenCalledWith({
      where: { deletedAt: null, id: G1 },
      data: { deletedAt: NOW },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_DELETE,
      entityType: AuditEntityType.PLAN,
      entityId: G1,
      before: { deletedAt: null },
      after: { deletedAt: NOW },
    });
    expect(steps).toEqual(['begin', 'lock', 'update', 'audit', 'commit']);
  });

  it('answers 404 for a deleted or unknown plan without auditing', async () => {
    const { service, audit } = setup({ existing: null });
    const err = await errorOf(service.remove(G1));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('PlansService.reorder', () => {
  const LIVE = [
    { id: G1, sortOrder: 0 },
    { id: G2, sortOrder: 1 },
    { id: G3, sortOrder: 2 },
  ];

  it.each([
    ['a missing plan', [G3, G1]],
    ['an extra plan', [G3, G1, G2, NEW_ID]],
    ['an unknown plan', [G3, G1, NEW_ID]],
  ])('answers 409 CONFLICT for %s without writing', async (_label, ids) => {
    const { service, tx, audit } = setup({ live: LIVE });
    const err = await errorOf(service.reorder({ ids }));
    expect(err.code).toBe(ErrorCode.CONFLICT);
    expect(err.getStatus()).toBe(409);
    expect(tx.plan.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('writes each new position under the lock and audits the old and new order', async () => {
    const { service, tx, audit, steps } = setup({ live: LIVE });
    await service.reorder({ ids: [G3, G1, G2] });

    expect(tx.plan.findMany).toHaveBeenNthCalledWith(1, {
      where: { deletedAt: null },
      orderBy: PLAN_ORDER,
      select: { id: true, sortOrder: true },
    });
    expect(tx.plan.update).toHaveBeenCalledWith({ where: { id: G3 }, data: { sortOrder: 0 } });
    expect(tx.plan.update).toHaveBeenCalledWith({ where: { id: G1 }, data: { sortOrder: 1 } });
    expect(tx.plan.update).toHaveBeenCalledWith({ where: { id: G2 }, data: { sortOrder: 2 } });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.PLAN_REORDER,
      entityType: AuditEntityType.PLAN,
      entityId: '*',
      before: { planIds: [G1, G2, G3] },
      after: { planIds: [G3, G1, G2] },
    });
    expect(steps).toEqual([
      'begin',
      'lock',
      `sort ${G3}`,
      `sort ${G1}`,
      `sort ${G2}`,
      'audit',
      'commit',
    ]);
    expect(tx.plan.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { deletedAt: null }, orderBy: PLAN_ORDER }),
    );
  });

  it('only rewrites plans whose position changed', async () => {
    const { service, tx } = setup({
      live: [
        { id: G1, sortOrder: 0 },
        { id: G2, sortOrder: 5 },
        { id: G3, sortOrder: 9 },
      ],
    });
    await service.reorder({ ids: [G1, G3, G2] });
    expect(tx.plan.update).toHaveBeenCalledTimes(2);
    expect(tx.plan.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: G1 } }));
  });

  it('does not write or audit when the order is unchanged', async () => {
    const { service, tx, audit } = setup({ live: LIVE });
    await service.reorder({ ids: [G1, G2, G3] });
    expect(tx.plan.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});
