import {
  AuditAction,
  AuditEntityType,
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_PERCENT_MESSAGE,
  DISCOUNT_PLAN_UNKNOWN_MESSAGE,
  type DiscountCodeCreate,
  type DiscountCodeUpdate,
  ErrorCode,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import { DiscountCodesService } from './discount-codes.service';

const ID = '7d1c0000-0000-4000-8000-000000000001';
const NEW_ID = '7d1c0000-0000-4000-8000-0000000000aa';
const G1 = '6f1c0000-0000-4000-8000-000000000001';
const G2 = '6f1c0000-0000-4000-8000-000000000002';
const G3 = '6f1c0000-0000-4000-8000-000000000003';
const NOW = new Date('2026-12-15T05:00:00Z');
const CREATED_AT = new Date('2026-12-01T00:00:00Z');
// 01/12/2026 00:00 giờ VN và 31/12/2026 23:59:59 giờ VN.
const DEC_1_START = new Date('2026-11-30T17:00:00.000Z');
const DEC_31_END = new Date('2026-12-31T16:59:59.000Z');
const LOCK_SQL =
  'SELECT id FROM "DiscountCode" WHERE id = ?::uuid AND "deletedAt" IS NULL FOR UPDATE';

function codeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    code: 'GIAM50',
    type: 'PERCENT' as const,
    value: 50,
    startsAt: DEC_1_START as Date | null,
    endsAt: DEC_31_END as Date | null,
    maxUses: 10 as number | null,
    usedCount: 3,
    planIds: [G1],
    isActive: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

type CodeRow = ReturnType<typeof codeRow>;
type Where = Record<string, unknown>;

interface SetupOptions {
  /** Mã chưa xóa mà dòng khóa / `findUniqueOrThrow` thấy (null: không có hoặc đã xóa). */
  existing?: CodeRow | null;
  /** Mã chưa xóa khác đang giữ mã cần dùng (kiểm trùng), hoặc null. */
  taken?: { id: string } | null;
  /** Số gói chưa xóa trong danh sách hỏi; mặc định đủ cả danh sách. */
  livePlans?: (ids: string[]) => number;
  /** Mã `validate` tìm thấy. */
  found?: CodeRow | null;
  /** Lỗi mà `create` / `update` ném (ví dụ P2002). */
  writeError?: Error;
}

function uniqueViolation(): Error {
  return Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
}

/** Service với Prisma và nhật ký giả. `steps` ghi thứ tự các bước. */
function setup({
  existing = codeRow(),
  taken = null,
  livePlans = (ids) => ids.length,
  found = codeRow(),
  writeError,
}: SetupOptions = {}) {
  const steps: string[] = [];
  const tx = {
    $queryRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      steps.push('lock');
      expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(LOCK_SQL);
      expect(values).toHaveLength(1);
      return Promise.resolve(existing ? [{ id: existing.id }] : []);
    }),
    discountCode: {
      findFirst: jest.fn(() => {
        steps.push('check-code');
        return Promise.resolve(taken);
      }),
      findUniqueOrThrow: jest.fn(() => Promise.resolve(existing)),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('create');
        if (writeError) {
          return Promise.reject(writeError);
        }
        return Promise.resolve(codeRow({ ...data, id: NEW_ID, usedCount: 0 }));
      }),
      update: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('update');
        if (writeError) {
          return Promise.reject(writeError);
        }
        return Promise.resolve({ ...existing, ...data, updatedAt: NOW });
      }),
      updateMany: jest.fn(() => {
        steps.push('soft-delete');
        return Promise.resolve({ count: existing ? 1 : 0 });
      }),
    },
    plan: {
      count: jest.fn(({ where }: { where: { id: { in: string[] } } }) => {
        steps.push('check-plans');
        return Promise.resolve(livePlans(where.id.in));
      }),
    },
  };
  const prisma = {
    discountCode: {
      findMany: jest.fn(() => Promise.resolve([codeRow()])),
      findFirst: jest.fn(() => Promise.resolve(found)),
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
  const service = new DiscountCodesService(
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

function expectValidationError(err: AppException, field: string, message: string) {
  expect(err.getStatus()).toBe(400);
  expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
  expect(err.details).toEqual({ fields: [{ field, message }] });
}

function auditEntry(audit: { log: jest.Mock }): Record<string, unknown> {
  expect(audit.log).toHaveBeenCalledTimes(1);
  const [entry] = audit.log.mock.calls[0] as [Record<string, unknown>];
  return entry;
}

function expectNoWrite(tx: ReturnType<typeof setup>['tx'], audit: { log: jest.Mock }) {
  expect(tx.discountCode.create).not.toHaveBeenCalled();
  expect(tx.discountCode.update).not.toHaveBeenCalled();
  expect(tx.discountCode.updateMany).not.toHaveBeenCalled();
  expect(audit.log).not.toHaveBeenCalled();
}

const CREATE: DiscountCodeCreate = {
  code: 'GIAM50',
  type: 'PERCENT',
  value: 50,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  maxUses: 10,
  planIds: [G1],
  isActive: true,
};

describe('DiscountCodesService.list', () => {
  it('returns live codes, newest first, with ISO times', async () => {
    const { service, prisma } = setup();
    const items = await service.list();
    expect(prisma.discountCode.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(items).toEqual([
      {
        ...codeRow(),
        startsAt: '2026-11-30T17:00:00.000Z',
        endsAt: '2026-12-31T16:59:59.000Z',
        createdAt: CREATED_AT.toISOString(),
        updatedAt: CREATED_AT.toISOString(),
      },
    ]);
  });
});

describe('DiscountCodesService ids', () => {
  it.each(['abc', `${ID}x`, ''])(
    'answers 404 for the malformed id "%s" without touching Prisma',
    async (rawId) => {
      const { service, prisma } = setup();
      for (const call of [service.update(rawId, { value: 20 }), service.remove(rawId)]) {
        const err = await errorOf(call);
        expect(err.code).toBe(ErrorCode.NOT_FOUND);
        expect(err.getStatus()).toBe(404);
      }
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('locks the code by its lowercase id', async () => {
    const { service, tx } = setup();
    await service.update(ID.toUpperCase(), { value: 20 });
    expect(tx.$queryRaw).toHaveBeenCalledWith(expect.anything(), ID);
    expect(tx.discountCode.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID } }),
    );
  });
});

describe('DiscountCodesService.create', () => {
  it('stores the VN day bounds and audits the new code', async () => {
    const { service, tx, audit, steps } = setup();
    const item = await service.create(CREATE);

    expect(tx.discountCode.findFirst).toHaveBeenCalledWith({
      where: { deletedAt: null, code: 'GIAM50' },
      select: { id: true },
    });
    expect(tx.plan.count).toHaveBeenCalledWith({ where: { id: { in: [G1] }, deletedAt: null } });
    expect(tx.discountCode.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          code: 'GIAM50',
          type: 'PERCENT',
          value: 50,
          startsAt: DEC_1_START,
          endsAt: DEC_31_END,
          maxUses: 10,
          planIds: [G1],
          isActive: true,
        },
      }),
    );
    expect(item).toMatchObject({
      id: NEW_ID,
      code: 'GIAM50',
      usedCount: 0,
      startsAt: '2026-11-30T17:00:00.000Z',
      endsAt: '2026-12-31T16:59:59.000Z',
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.DISCOUNT_CODE_CREATE,
      entityType: AuditEntityType.DISCOUNT_CODE,
      entityId: NEW_ID,
      after: item,
    });
    expect(steps).toEqual(['begin', 'check-code', 'check-plans', 'create', 'audit', 'commit']);
  });

  it('stores open ends as null and skips the plan check for every plan', async () => {
    const { service, tx } = setup();
    await service.create({ ...CREATE, startDate: null, endDate: null, maxUses: null, planIds: [] });
    expect(tx.plan.count).not.toHaveBeenCalled();
    expect(tx.discountCode.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ startsAt: null, endsAt: null, maxUses: null }) as unknown,
      }),
    );
  });

  it('answers 409 DISCOUNT_CODE_TAKEN when a live code already uses it', async () => {
    const { service, tx, audit } = setup({ taken: { id: G2 } });
    const err = await errorOf(service.create(CREATE));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.DISCOUNT_CODE_TAKEN);
    expectNoWrite(tx, audit);
  });

  it('answers 409 DISCOUNT_CODE_TAKEN when the partial unique index rejects a racing insert', async () => {
    const { service, audit } = setup({ writeError: uniqueViolation() });
    const err = await errorOf(service.create(CREATE));
    expect(err.code).toBe(ErrorCode.DISCOUNT_CODE_TAKEN);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('answers 400 on planIds when a plan is unknown or deleted', async () => {
    const { service, tx, audit } = setup({ livePlans: (ids) => ids.length - 1 });
    const err = await errorOf(service.create({ ...CREATE, planIds: [G1, G2] }));
    expectValidationError(err, 'planIds', DISCOUNT_PLAN_UNKNOWN_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it('passes other database errors through', async () => {
    const boom = new Error('connection lost');
    const { service } = setup({ writeError: boom });
    await expect(service.create(CREATE)).rejects.toBe(boom);
  });
});

describe('DiscountCodesService.update', () => {
  it('does not write or audit when nothing changes', async () => {
    const { service, tx, audit } = setup();
    for (const input of [
      {},
      { value: 50, code: 'GIAM50', isActive: true },
      // Cùng ngày (cùng mốc giờ VN), cùng lượt tối đa, cùng gói.
      { startDate: '2026-12-01', endDate: '2026-12-31', maxUses: 10, planIds: [G1] },
    ] satisfies DiscountCodeUpdate[]) {
      const item = await service.update(ID, input);
      expect(item).toMatchObject({ id: ID, code: 'GIAM50', value: 50 });
    }
    expectNoWrite(tx, audit);
    expect(tx.discountCode.findFirst).not.toHaveBeenCalled();
    expect(tx.plan.count).not.toHaveBeenCalled();
  });

  it('compares plan ids as a set', async () => {
    const { service, tx, audit } = setup({ existing: codeRow({ planIds: [G1, G2] }) });
    await service.update(ID, { planIds: [G2, G1] });
    expectNoWrite(tx, audit);
  });

  it('answers 404 for a deleted or unknown code without writing', async () => {
    const { service, tx, audit } = setup({ existing: null });
    const err = await errorOf(service.update(ID, { value: 20 }));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(tx.discountCode.findUniqueOrThrow).not.toHaveBeenCalled();
    expectNoWrite(tx, audit);
  });

  it('records DISCOUNT_CODE_UPDATE with only the changed columns', async () => {
    const { service, tx, audit, steps } = setup();
    const item = await service.update(ID, { value: 20, code: 'GIAM50', isActive: true });

    expect(tx.discountCode.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID }, data: { value: 20 } }),
    );
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.DISCOUNT_CODE_UPDATE,
      entityType: AuditEntityType.DISCOUNT_CODE,
      entityId: ID,
      before: { value: 50 },
      after: { value: 20 },
    });
    expect(item).toMatchObject({ value: 20, usedCount: 3 });
    expect(steps).toEqual(['begin', 'lock', 'update', 'audit', 'commit']);
  });

  it('records dates as ISO column values', async () => {
    const { service, tx, audit } = setup();
    await service.update(ID, { startDate: null, endDate: '2027-01-31' });
    const endsAt = new Date('2027-01-31T16:59:59.000Z');
    expect(tx.discountCode.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { startsAt: null, endsAt } }),
    );
    expect(auditEntry(audit)).toMatchObject({
      action: AuditAction.DISCOUNT_CODE_UPDATE,
      before: { startsAt: DEC_1_START.toISOString(), endsAt: DEC_31_END.toISOString() },
      after: { startsAt: null, endsAt: endsAt.toISOString() },
    });
  });

  it('records DISCOUNT_CODE_DEACTIVATE and DISCOUNT_CODE_ACTIVATE when only isActive changes', async () => {
    const off = setup();
    await off.service.update(ID, { isActive: false, value: 50 });
    expect(auditEntry(off.audit)).toEqual({
      action: AuditAction.DISCOUNT_CODE_DEACTIVATE,
      entityType: AuditEntityType.DISCOUNT_CODE,
      entityId: ID,
      before: { isActive: true },
      after: { isActive: false },
    });

    const on = setup({ existing: codeRow({ isActive: false }) });
    await on.service.update(ID, { isActive: true });
    expect(auditEntry(on.audit)).toMatchObject({
      action: AuditAction.DISCOUNT_CODE_ACTIVATE,
      before: { isActive: false },
      after: { isActive: true },
    });
  });

  it('records DISCOUNT_CODE_UPDATE when isActive changes with another field', async () => {
    const { service, audit } = setup();
    await service.update(ID, { isActive: false, maxUses: null });
    expect(auditEntry(audit)).toMatchObject({
      action: AuditAction.DISCOUNT_CODE_UPDATE,
      before: { isActive: true, maxUses: 10 },
      after: { isActive: false, maxUses: null },
    });
  });

  it.each([
    ['a PERCENT value above 100', codeRow(), { value: 101 }],
    [
      'a switch to PERCENT keeping a large FIXED value',
      codeRow({ type: 'FIXED', value: 30_000 }),
      { type: 'PERCENT' },
    ],
  ] as const)(
    'answers 400 on value for %s, checked on the merged code',
    async (_label, existing, input) => {
      const { service, tx, audit } = setup({ existing });
      const err = await errorOf(service.update(ID, input as DiscountCodeUpdate));
      expectValidationError(err, 'value', DISCOUNT_PERCENT_MESSAGE);
      expectNoWrite(tx, audit);
    },
  );

  it('accepts a switch to FIXED keeping the value', async () => {
    const { service, tx } = setup();
    await service.update(ID, { type: 'FIXED' });
    expect(tx.discountCode.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { type: 'FIXED' } }),
    );
  });

  it.each([
    ['a start after the stored end', { startDate: '2027-01-01' }],
    ['an end before the stored start', { endDate: '2026-11-30' }],
  ])('answers 400 on endDate for %s', async (_label, input) => {
    const { service, tx, audit } = setup();
    const err = await errorOf(service.update(ID, input));
    expectValidationError(err, 'endDate', DISCOUNT_DATE_ORDER_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it('accepts a one-day range and an open end against the stored date', async () => {
    const { service, tx } = setup();
    await service.update(ID, { endDate: '2026-12-01' });
    await service.update(ID, { startDate: '2027-02-01', endDate: null });
    expect(tx.discountCode.update).toHaveBeenCalledTimes(2);
  });

  it('checks only the newly added plans', async () => {
    const { service, tx } = setup({ existing: codeRow({ planIds: [G1, G2] }) });
    await service.update(ID, { planIds: [G2, G3] });
    expect(tx.plan.count).toHaveBeenCalledWith({ where: { id: { in: [G3] }, deletedAt: null } });
    expect(tx.discountCode.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { planIds: [G2, G3] } }),
    );
  });

  it('does not check plans when plans are only removed', async () => {
    const { service, tx } = setup({ existing: codeRow({ planIds: [G1, G2] }) });
    await service.update(ID, { planIds: [] });
    expect(tx.plan.count).not.toHaveBeenCalled();
    expect(tx.discountCode.update).toHaveBeenCalledTimes(1);
  });

  it('answers 400 on planIds when an added plan is unknown or deleted', async () => {
    const { service, tx, audit } = setup({ livePlans: () => 0 });
    const err = await errorOf(service.update(ID, { planIds: [G1, G2] }));
    expectValidationError(err, 'planIds', DISCOUNT_PLAN_UNKNOWN_MESSAGE);
    expectNoWrite(tx, audit);
  });

  it('answers 409 when the new code belongs to another live code', async () => {
    const { service, tx, audit } = setup({ taken: { id: G2 } });
    const err = await errorOf(service.update(ID, { code: 'TET' }));
    expect(err.code).toBe(ErrorCode.DISCOUNT_CODE_TAKEN);
    expect(tx.discountCode.findFirst).toHaveBeenCalledWith({
      where: { deletedAt: null, code: 'TET', id: { not: ID } },
      select: { id: true },
    });
    expectNoWrite(tx, audit);
  });

  it('answers 409 when the partial unique index rejects a racing rename', async () => {
    const { service, audit } = setup({ writeError: uniqueViolation() });
    const err = await errorOf(service.update(ID, { code: 'TET' }));
    expect(err.code).toBe(ErrorCode.DISCOUNT_CODE_TAKEN);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('never writes usedCount', async () => {
    const { service, tx } = setup();
    await service.update(ID, {
      code: 'TET',
      type: 'FIXED',
      value: 30_000,
      startDate: null,
      endDate: null,
      maxUses: 1,
      planIds: [],
      isActive: false,
      usedCount: 0,
    } as DiscountCodeUpdate);
    const [{ data }] = tx.discountCode.update.mock.calls[0] as [{ data: Where }];
    expect(Object.keys(data).sort()).toEqual(
      ['code', 'endsAt', 'isActive', 'maxUses', 'planIds', 'startsAt', 'type', 'value'].sort(),
    );
  });
});

describe('DiscountCodesService.remove', () => {
  it('soft-deletes with the clock time and audits it', async () => {
    const { service, tx, audit, steps } = setup();
    await service.remove(ID);
    expect(tx.discountCode.updateMany).toHaveBeenCalledWith({
      where: { deletedAt: null, id: ID },
      data: { deletedAt: NOW },
    });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.DISCOUNT_CODE_DELETE,
      entityType: AuditEntityType.DISCOUNT_CODE,
      entityId: ID,
      before: { deletedAt: null },
      after: { deletedAt: NOW },
    });
    expect(steps).toEqual(['begin', 'soft-delete', 'audit', 'commit']);
  });

  it('answers 404 for a deleted or unknown code without auditing', async () => {
    const { service, audit } = setup({ existing: null });
    const err = await errorOf(service.remove(ID));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('DiscountCodesService.validate', () => {
  it('looks the code up among live codes and computes the discount', async () => {
    const { service, prisma } = setup({ found: codeRow({ value: 15, planIds: [] }) });
    const result = await service.validate({ code: 'GIAM50', planId: G1, listPrice: 99_999 });
    expect(prisma.discountCode.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, code: 'GIAM50' } }),
    );
    expect(result).toEqual({ valid: true, discountAmount: 14_999 });
  });

  it('answers NOT_FOUND for an unknown or deleted code', async () => {
    const { service } = setup({ found: null });
    expect(await service.validate({ code: 'KHONGCO', listPrice: 100_000 })).toEqual({
      valid: false,
      discountAmount: 0,
      reason: 'NOT_FOUND',
    });
  });

  it('applies the rules at the clock time, without a plan for typed-in durations', async () => {
    const { service } = setup({ found: codeRow({ planIds: [G1] }) });
    expect(await service.validate({ code: 'GIAM50', listPrice: 100_000 })).toEqual({
      valid: false,
      discountAmount: 0,
      reason: 'PLAN_NOT_APPLICABLE',
    });
    expect(await service.validate({ code: 'GIAM50', planId: null, listPrice: 100_000 })).toEqual({
      valid: false,
      discountAmount: 0,
      reason: 'PLAN_NOT_APPLICABLE',
    });
    const late = setup({ found: codeRow({ endsAt: new Date(NOW.getTime() - 1) }) });
    expect(await late.service.validate({ code: 'GIAM50', planId: G1, listPrice: 1 })).toEqual({
      valid: false,
      discountAmount: 0,
      reason: 'EXPIRED',
    });
  });

  it('never writes or audits', async () => {
    const { service, prisma, audit } = setup();
    await service.validate({ code: 'GIAM50', planId: G1, listPrice: 100_000 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});
