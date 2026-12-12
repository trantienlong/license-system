import {
  type AppSettings,
  type AppVersionCreate,
  AuditAction,
  AuditEntityType,
  ErrorCode,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { AppVersionsService } from './app-versions.service';

const ID = 'a7000000-0000-4000-8000-000000000001';
const NEW_ID = 'a7000000-0000-4000-8000-0000000000aa';
const CREATED_AT = new Date('2026-12-01T03:00:00.000Z');
/** 01/12/2026 và 05/12/2026 00:00:00 giờ VN. */
const DEC_1_VN = new Date('2026-11-30T17:00:00.000Z');
const DEC_5_VN = new Date('2026-12-04T17:00:00.000Z');
const URL_140 = 'https://example.com/app-1.4.0.dmg';
const LOCK_SQL =
  'SELECT "id", "version", "releasedAt", "downloadUrl", "releaseNotes", "createdAt" FROM "AppVersion" WHERE "id" = ?::uuid FOR UPDATE';

function versionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    version: '1.4.0',
    releasedAt: DEC_1_VN,
    downloadUrl: URL_140,
    releaseNotes: 'Sửa lỗi xuất video.' as string | null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

type VersionRow = ReturnType<typeof versionRow>;

interface SetupOptions {
  /** Dòng mà lệnh khóa thấy (null: không có). */
  existing?: VersionRow | null;
  /** Dòng cùng số phiên bản mà `findUnique` của `create` thấy (kiểm trùng). */
  taken?: { id: string } | null;
  /** Lỗi mà `create` ném (ví dụ P2002). */
  writeError?: Error;
  /** Cấu hình `app` đang lưu. */
  app?: AppSettings;
  /** Mọi dòng của `findMany` (`list`). */
  all?: VersionRow[];
  /** Dòng của bản mới nhất mà `updateConfig` đọc (null: không còn). */
  latestRow?: { downloadUrl: string; releaseNotes: string | null } | null;
}

function uniqueViolation(): Error {
  return Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
}

/** Service với Prisma, nhật ký và SettingsService giả. `steps` ghi thứ tự các bước. */
function setup({
  existing = versionRow(),
  taken = null,
  writeError,
  app = { latestVersion: null, minSupportedVersion: null },
  all = [versionRow()],
  latestRow = { downloadUrl: URL_140, releaseNotes: 'Sửa lỗi xuất video.' },
}: SetupOptions = {}) {
  const steps: string[] = [];
  const tx = {
    $queryRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      steps.push('lock');
      expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(LOCK_SQL);
      expect(values).toHaveLength(1);
      return Promise.resolve(existing ? [existing] : []);
    }),
    appVersion: {
      findUnique: jest.fn(() => {
        steps.push('check-version');
        return Promise.resolve(taken);
      }),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('create');
        if (writeError) {
          return Promise.reject(writeError);
        }
        return Promise.resolve(versionRow({ ...data, id: NEW_ID }));
      }),
      update: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        steps.push('update');
        return Promise.resolve({ ...existing, ...data });
      }),
      delete: jest.fn(() => {
        steps.push('delete');
        return Promise.resolve({ id: ID });
      }),
    },
  };
  const prisma = {
    appVersion: {
      findMany: jest.fn(() => Promise.resolve(all)),
      findUnique: jest.fn(() => Promise.resolve(latestRow)),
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
  const settings = {
    get: jest.fn(() => {
      steps.push('read-config');
      return Promise.resolve({ ...app });
    }),
  };
  const service = new AppVersionsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    settings as unknown as SettingsService,
  );
  return { service, prisma, tx, audit, settings, steps };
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

const CREATE: AppVersionCreate = {
  version: '1.4.0',
  releasedDate: '2026-12-01',
  downloadUrl: URL_140,
  releaseNotes: 'Sửa lỗi xuất video.',
};

const ITEM = {
  id: ID,
  version: '1.4.0',
  releasedAt: DEC_1_VN.toISOString(),
  downloadUrl: URL_140,
  releaseNotes: 'Sửa lỗi xuất video.',
  createdAt: CREATED_AT.toISOString(),
};

describe('AppVersionsService.list', () => {
  it('sorts by semver, newest first (1.10.0 before 1.9.0), with ISO times', async () => {
    const versions = ['1.9.0', '1.10.0', '1.2.0-beta.1', '1.2.0', '0.9.12', '2.0.0'];
    const { service } = setup({
      all: versions.map((version, i) => versionRow({ id: `id-${i}`, version })),
    });

    const items = await service.list();

    expect(items.map((item) => item.version)).toEqual([
      '2.0.0',
      '1.10.0',
      '1.9.0',
      '1.2.0',
      '1.2.0-beta.1',
      '0.9.12',
    ]);
    expect(items[0]).toEqual({ ...ITEM, id: 'id-5', version: '2.0.0' });
  });
});

describe('AppVersionsService.create', () => {
  it('stores 00:00 VN of the release date and audits the item in the same transaction', async () => {
    const { service, tx, audit, steps } = setup();

    const item = await service.create(CREATE);

    expect(steps).toEqual(['begin', 'check-version', 'create', 'audit', 'commit']);
    expect(tx.appVersion.findUnique).toHaveBeenCalledWith({
      where: { version: '1.4.0' },
      select: { id: true },
    });
    expect(tx.appVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          version: '1.4.0',
          releasedAt: DEC_1_VN,
          downloadUrl: URL_140,
          releaseNotes: 'Sửa lỗi xuất video.',
        },
      }),
    );
    expect(item).toEqual({ ...ITEM, id: NEW_ID });
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.APP_VERSION_CREATE,
        entityType: AuditEntityType.APP_VERSION,
        entityId: NEW_ID,
        after: { ...ITEM, id: NEW_ID },
      },
      tx,
    );
  });

  it('answers 409 APP_VERSION_TAKEN for a version already listed, without creating', async () => {
    const { service, tx, audit } = setup({ taken: { id: ID } });

    const err = await errorOf(service.create(CREATE));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.APP_VERSION_TAKEN);
    expect(tx.appVersion.create).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('maps a unique violation of a concurrent create (P2002) to 409 APP_VERSION_TAKEN', async () => {
    const { service, audit } = setup({ writeError: uniqueViolation() });

    const err = await errorOf(service.create(CREATE));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.APP_VERSION_TAKEN);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('rethrows any other error', async () => {
    const failure = new Error('db down');
    const { service } = setup({ writeError: failure });
    await expect(service.create(CREATE)).rejects.toBe(failure);
  });
});

describe('AppVersionsService.update', () => {
  it('locks the row FOR UPDATE, writes and audits only the changed fields', async () => {
    const { service, tx, audit, steps } = setup();

    const item = await service.update(ID.toUpperCase(), {
      downloadUrl: 'https://example.com/new.dmg',
      releaseNotes: 'Sửa lỗi xuất video.',
    });

    expect(steps).toEqual(['begin', 'lock', 'update', 'audit', 'commit']);
    expect(tx.$queryRaw.mock.calls[0]?.[1]).toBe(ID);
    expect(tx.appVersion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ID },
        data: { downloadUrl: 'https://example.com/new.dmg' },
      }),
    );
    expect(item).toEqual({ ...ITEM, downloadUrl: 'https://example.com/new.dmg' });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.APP_VERSION_UPDATE,
      entityType: AuditEntityType.APP_VERSION,
      entityId: ID,
      before: { downloadUrl: URL_140 },
      after: { downloadUrl: 'https://example.com/new.dmg' },
    });
  });

  it('audits a new release date as ISO and cleared notes as null', async () => {
    const { service, tx, audit } = setup();

    await service.update(ID, { releasedDate: '2026-12-05', releaseNotes: null });

    expect(tx.appVersion.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { releasedAt: DEC_5_VN, releaseNotes: null } }),
    );
    expect(auditEntry(audit)).toMatchObject({
      before: { releasedAt: DEC_1_VN.toISOString(), releaseNotes: 'Sửa lỗi xuất video.' },
      after: { releasedAt: DEC_5_VN.toISOString(), releaseNotes: null },
    });
  });

  it('writes and audits nothing when nothing changes', async () => {
    const { service, tx, audit } = setup();

    const unchanged = await service.update(ID, {
      releasedDate: '2026-12-01',
      downloadUrl: URL_140,
      releaseNotes: 'Sửa lỗi xuất video.',
    });
    const empty = await service.update(ID, {});

    expect(unchanged).toEqual(ITEM);
    expect(empty).toEqual(ITEM);
    expect(tx.appVersion.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown id', async () => {
    const { service, tx, audit } = setup({ existing: null });

    const err = await errorOf(service.update(ID, { downloadUrl: URL_140 }));

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(tx.appVersion.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('AppVersionsService ids', () => {
  it.each(['abc', '123', `${ID}x`])(
    'answers 404 for the id %j before touching the DB',
    async (id) => {
      const { service, prisma } = setup();

      for (const call of [
        () => service.update(id, { downloadUrl: URL_140 }),
        () => service.remove(id),
      ]) {
        const err = await errorOf(call());
        expect(err.getStatus()).toBe(404);
        expect(err.code).toBe(ErrorCode.NOT_FOUND);
      }
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );
});

describe('AppVersionsService.remove', () => {
  it('locks the row FOR UPDATE before reading the config in the same transaction, then deletes and audits', async () => {
    const { service, tx, audit, settings, steps } = setup({
      app: { latestVersion: '1.5.0', minSupportedVersion: '1.2.0' },
    });

    await service.remove(ID);

    expect(steps).toEqual(['begin', 'lock', 'read-config', 'delete', 'audit', 'commit']);
    expect(settings.get).toHaveBeenCalledWith('app', tx);
    expect(tx.appVersion.delete).toHaveBeenCalledWith({ where: { id: ID }, select: { id: true } });
    expect(auditEntry(audit)).toEqual({
      action: AuditAction.APP_VERSION_DELETE,
      entityType: AuditEntityType.APP_VERSION,
      entityId: ID,
      before: ITEM,
    });
  });

  it.each<[string, AppSettings]>([
    ['the latest version', { latestVersion: '1.4.0', minSupportedVersion: null }],
    ['the minimum version', { latestVersion: '1.5.0', minSupportedVersion: '1.4.0' }],
  ])('answers 409 APP_VERSION_IN_USE for %s, without deleting', async (_label, app) => {
    const { service, tx, audit } = setup({ app });

    const err = await errorOf(service.remove(ID));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.APP_VERSION_IN_USE);
    expect(tx.appVersion.delete).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown id without reading the config', async () => {
    const { service, tx, settings } = setup({ existing: null });

    const err = await errorOf(service.remove(ID));

    expect(err.getStatus()).toBe(404);
    expect(settings.get).not.toHaveBeenCalled();
    expect(tx.appVersion.delete).not.toHaveBeenCalled();
  });
});

describe('AppVersionsService.updateConfig', () => {
  it('has no latest and does not look up a row when no latest version is chosen', async () => {
    const { service, prisma } = setup({
      app: { latestVersion: null, minSupportedVersion: '1.2.0' },
    });

    await expect(service.updateConfig()).resolves.toEqual({ latest: null, min: '1.2.0' });
    expect(prisma.appVersion.findUnique).not.toHaveBeenCalled();
  });

  it('carries the link and notes of the latest version row', async () => {
    const { service, prisma, settings } = setup({
      app: { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' },
    });

    await expect(service.updateConfig()).resolves.toEqual({
      latest: { version: '1.4.0', downloadUrl: URL_140, releaseNotes: 'Sửa lỗi xuất video.' },
      min: '1.2.0',
    });
    expect(settings.get).toHaveBeenCalledWith('app');
    expect(prisma.appVersion.findUnique).toHaveBeenCalledWith({
      where: { version: '1.4.0' },
      select: { downloadUrl: true, releaseNotes: true },
    });
  });

  it('keeps the latest number with a null link and notes when its row is gone', async () => {
    const { service } = setup({
      app: { latestVersion: '1.4.0', minSupportedVersion: null },
      latestRow: null,
    });

    await expect(service.updateConfig()).resolves.toEqual({
      latest: { version: '1.4.0', downloadUrl: null, releaseNotes: null },
      min: null,
    });
  });
});
