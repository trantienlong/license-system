import { randomUUID } from 'node:crypto';
import {
  APP_VERSION_LATEST_REQUIRED_MESSAGE,
  APP_VERSION_MESSAGE,
  APP_VERSION_NOT_LISTED_MESSAGE,
  APP_VERSION_ORDER_MESSAGE,
  type AppSettings,
  type AppVersionItem,
  AuditAction,
  AuditEntityType,
  DOWNLOAD_URL_MESSAGE,
  ERROR_MESSAGES,
  ErrorCode,
  RELEASED_DATE_MESSAGE,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { AdminRole } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAppVersion, setAppSettings } from './support/app-versions';
import { createTestApp } from './support/create-test-app';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const URL = '/api/admin/app-versions';
const APP_URL = '/api/admin/settings/app';
/** 01/12/2026 và 05/12/2026 00:00:00 giờ VN. */
const DEC_1_VN = '2026-11-30T17:00:00.000Z';
const DEC_5_VN = '2026-12-04T17:00:00.000Z';
const NO_CONFIG: AppSettings = { latestVersion: null, minSupportedVersion: null };

function apiError(code: ErrorCode, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

function validationError(fields: { field: string; message: string }[]) {
  return apiError(ErrorCode.VALIDATION_ERROR, { fields });
}

function body12(overrides: object = {}) {
  return {
    version: '1.2.0',
    releasedDate: '2026-12-01',
    downloadUrl: 'https://example.com/app-1.2.0.dmg',
    releaseNotes: 'Bản ổn định.',
    ...overrides,
  };
}

function body14(overrides: object = {}) {
  return {
    version: '1.4.0',
    releasedDate: '2026-12-05',
    downloadUrl: 'https://example.com/app-1.4.0.dmg',
    releaseNotes: 'Sửa lỗi xuất video.',
    ...overrides,
  };
}

describe('/api/admin/app-versions and /api/admin/settings/app (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let admin: ScopeClient;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    admin = actors.asAdmin();
  });

  // Mỗi test bắt đầu với danh sách phiên bản, cấu hình `app` và nhật ký trống (DB chỉ reset theo
  // file).
  beforeEach(async () => {
    await prisma.appVersion.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.auditLog.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  const list = async (): Promise<AppVersionItem[]> =>
    (await admin.get(URL).expect(200)).body as AppVersionItem[];
  const config = async (): Promise<AppSettings> =>
    (await admin.get(APP_URL).expect(200)).body as AppSettings;
  const putConfig = (value: object): request.Test => admin.put(APP_URL).send(value);
  const versionAudits = () =>
    prisma.auditLog.findMany({
      where: { entityType: AuditEntityType.APP_VERSION },
      orderBy: { id: 'asc' },
    });
  const settingsAudits = () =>
    prisma.auditLog.findMany({
      where: { action: AuditAction.SETTINGS_UPDATE },
      orderBy: { id: 'asc' },
    });

  describe('CRUD (TCCN 1)', () => {
    it('creates, lists newest first, edits the download link, deletes a version not chosen, and audits each write once', async () => {
      const created12 = (await admin.post(URL).send(body12()).expect(201)).body as AppVersionItem;
      const created14 = (await admin.post(URL).send(body14()).expect(201)).body as AppVersionItem;
      const created13 = (
        await admin
          .post(URL)
          .send({ ...body12(), version: '1.3.0', releaseNotes: '' })
          .expect(201)
      ).body as AppVersionItem;

      expect(created12).toStrictEqual({
        id: expect.any(String) as string,
        version: '1.2.0',
        releasedAt: DEC_1_VN,
        downloadUrl: 'https://example.com/app-1.2.0.dmg',
        releaseNotes: 'Bản ổn định.',
        createdAt: expect.any(String) as string,
      });
      expect(created14).toMatchObject({ version: '1.4.0', releasedAt: DEC_5_VN });
      expect(created13.releaseNotes).toBeNull();
      expect(await list()).toEqual([created14, created13, created12]);

      const patched = (
        await admin
          .patch(`${URL}/${created14.id}`)
          .send({ downloadUrl: ' https://cdn.example.com/1.4.0.dmg ', version: '9.9.9' })
          .expect(200)
      ).body as AppVersionItem;
      expect(patched).toEqual({ ...created14, downloadUrl: 'https://cdn.example.com/1.4.0.dmg' });

      await admin.delete(`${URL}/${created13.id}`).expect(204);
      expect(await list()).toEqual([patched, created12]);
      expect(await prisma.appVersion.count({ where: { id: created13.id } })).toBe(0);

      const audits = await versionAudits();
      expect(audits.map((row) => [row.action, row.entityId])).toEqual([
        [AuditAction.APP_VERSION_CREATE, created12.id],
        [AuditAction.APP_VERSION_CREATE, created14.id],
        [AuditAction.APP_VERSION_CREATE, created13.id],
        [AuditAction.APP_VERSION_UPDATE, created14.id],
        [AuditAction.APP_VERSION_DELETE, created13.id],
      ]);
      for (const row of audits) {
        expect(row).toMatchObject({
          entityType: AuditEntityType.APP_VERSION,
          actorId: actors.admin.id,
          actorRole: AdminRole.ADMIN,
          customerId: null,
        });
      }
      expect(audits[0]).toMatchObject({ before: null, after: created12 });
      expect(audits[3]).toMatchObject({
        before: { downloadUrl: 'https://example.com/app-1.4.0.dmg' },
        after: { downloadUrl: 'https://cdn.example.com/1.4.0.dmg' },
      });
      expect(audits[4]).toMatchObject({ before: created13, after: null });
    });

    it('sorts by semver, not as strings', async () => {
      for (const version of ['1.9.0', '1.10.0', '1.2.0-beta.1', '1.2.0']) {
        await createAppVersion(prisma, { version });
      }
      expect((await list()).map((item) => item.version)).toEqual([
        '1.10.0',
        '1.9.0',
        '1.2.0',
        '1.2.0-beta.1',
      ]);
    });

    it('edits the release date and notes, and writes nothing when nothing changes', async () => {
      const created = (await admin.post(URL).send(body14()).expect(201)).body as AppVersionItem;

      const same = await admin
        .patch(`${URL}/${created.id}`)
        .send({ releasedDate: '2026-12-05', downloadUrl: created.downloadUrl })
        .expect(200);
      expect(same.body).toEqual(created);

      const edited = await admin
        .patch(`${URL}/${created.id.toUpperCase()}`)
        .send({ releasedDate: '2026-12-01', releaseNotes: '' })
        .expect(200);
      expect(edited.body).toEqual({ ...created, releasedAt: DEC_1_VN, releaseNotes: null });

      const audits = await versionAudits();
      expect(audits.map((row) => row.action)).toEqual([
        AuditAction.APP_VERSION_CREATE,
        AuditAction.APP_VERSION_UPDATE,
      ]);
      expect(audits[1]).toMatchObject({
        before: { releasedAt: DEC_5_VN, releaseNotes: 'Sửa lỗi xuất video.' },
        after: { releasedAt: DEC_1_VN, releaseNotes: null },
      });
    });
  });

  describe('invalid data (TCCN 1)', () => {
    it.each<[string, object, string, string]>([
      ['1.4', { version: '1.4' }, 'version', APP_VERSION_MESSAGE],
      ['v1.2.0', { version: 'v1.2.0' }, 'version', APP_VERSION_MESSAGE],
      [
        'an ftp link',
        { downloadUrl: 'ftp://example.com/a.dmg' },
        'downloadUrl',
        DOWNLOAD_URL_MESSAGE,
      ],
      ['30/02', { releasedDate: '2026-02-30' }, 'releasedDate', RELEASED_DATE_MESSAGE],
    ])(
      'rejects %s with 400 on its field, writing nothing',
      async (_label, override, field, message) => {
        const res = await admin.post(URL).send(body12(override)).expect(400);

        expect(res.body).toEqual(validationError([{ field, message }]));
        expect(await prisma.appVersion.count()).toBe(0);
        expect(await versionAudits()).toEqual([]);
      },
    );

    it('rejects a bad PATCH field with 400, keeping the row', async () => {
      const created = (await admin.post(URL).send(body12()).expect(201)).body as AppVersionItem;

      const res = await admin
        .patch(`${URL}/${created.id}`)
        .send({ downloadUrl: 'ftp://example.com/a.dmg' })
        .expect(400);

      expect(res.body).toEqual(
        validationError([{ field: 'downloadUrl', message: DOWNLOAD_URL_MESSAGE }]),
      );
      expect(await list()).toEqual([created]);
      expect(await versionAudits()).toHaveLength(1);
    });

    it('answers 409 APP_VERSION_TAKEN for a version created again, even with spaces', async () => {
      await admin.post(URL).send(body12()).expect(201);

      for (const version of ['1.2.0', ' 1.2.0 ']) {
        const res = await admin.post(URL).send(body12({ version })).expect(409);
        expect(res.body).toEqual(apiError(ErrorCode.APP_VERSION_TAKEN));
      }
      expect(await prisma.appVersion.count()).toBe(1);
      expect(await versionAudits()).toHaveLength(1);
    });

    it.each([randomUUID(), 'not-a-uuid', '123'])(
      'answers 404 to PATCH and DELETE of the id %s',
      async (id) => {
        await createAppVersion(prisma, { version: '1.2.0' });

        await admin
          .patch(`${URL}/${id}`)
          .send({ downloadUrl: 'https://example.com/x.dmg' })
          .expect(404, apiError(ErrorCode.NOT_FOUND));
        await admin.delete(`${URL}/${id}`).expect(404, apiError(ErrorCode.NOT_FOUND));

        expect(await prisma.appVersion.count()).toBe(1);
        expect(await versionAudits()).toEqual([]);
      },
    );
  });

  describe('deleting a chosen version (Notes (a))', () => {
    it.each<[string, AppSettings, string]>([
      ['the latest', { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' }, '1.4.0'],
      ['the minimum', { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' }, '1.2.0'],
    ])('answers 409 APP_VERSION_IN_USE for %s and keeps it', async (_label, value, version) => {
      const v12 = await createAppVersion(prisma, { version: '1.2.0' });
      const v14 = await createAppVersion(prisma, { version: '1.4.0' });
      await setAppSettings(prisma, value);
      const target = version === '1.2.0' ? v12 : v14;

      const res = await admin.delete(`${URL}/${target.id}`).expect(409);

      expect(res.body).toEqual(apiError(ErrorCode.APP_VERSION_IN_USE));
      expect(await prisma.appVersion.count({ where: { id: target.id } })).toBe(1);
      expect(await versionAudits()).toEqual([]);
    });

    it('deletes the version once it is no longer chosen', async () => {
      const v14 = await createAppVersion(prisma, { version: '1.4.0' });
      await putConfig({ latestVersion: '1.4.0', minSupportedVersion: null }).expect(200);
      await admin.delete(`${URL}/${v14.id}`).expect(409);

      await putConfig(NO_CONFIG).expect(200);
      await admin.delete(`${URL}/${v14.id}`).expect(204);

      expect(await prisma.appVersion.count()).toBe(0);
    });
  });

  describe('choosing the latest and minimum versions (TCCN 2)', () => {
    beforeEach(async () => {
      await createAppVersion(prisma, { version: '1.2.0' });
      await createAppVersion(prisma, { version: '1.4.0' });
    });

    it('returns null / null before anything is chosen', async () => {
      expect(await config()).toEqual(NO_CONFIG);
    });

    it('saves the pair, then rejects an unlisted latest and a non-semver minimum without changing it', async () => {
      const saved = await putConfig({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      expect(saved.status).toBe(200);
      expect(saved.body).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      expect(await config()).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });

      const unlisted = await putConfig({ latestVersion: '1.5.0', minSupportedVersion: '1.2.0' });
      expect(unlisted.status).toBe(400);
      expect(unlisted.body).toEqual(
        validationError([{ field: 'latestVersion', message: APP_VERSION_NOT_LISTED_MESSAGE }]),
      );
      expect(await config()).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });

      const notSemver = await putConfig({ latestVersion: '1.4.0', minSupportedVersion: 'abc' });
      expect(notSemver.status).toBe(400);
      expect(notSemver.body).toEqual(
        validationError([{ field: 'minSupportedVersion', message: APP_VERSION_MESSAGE }]),
      );
      expect(await config()).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });

      const audits = await settingsAudits();
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        entityType: AuditEntityType.SETTING,
        entityId: 'app',
        actorId: actors.admin.id,
        before: NO_CONFIG,
        after: { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' },
      });
      expect(await prisma.setting.findUnique({ where: { key: 'app' } })).toMatchObject({
        value: { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' },
        updatedById: actors.admin.id,
      });
    });

    it('names both fields when neither version is listed', async () => {
      const res = await putConfig({ latestVersion: '2.0.0', minSupportedVersion: '1.1.0' });

      expect(res.status).toBe(400);
      expect(res.body).toEqual(
        validationError([
          { field: 'latestVersion', message: APP_VERSION_NOT_LISTED_MESSAGE },
          { field: 'minSupportedVersion', message: APP_VERSION_NOT_LISTED_MESSAGE },
        ]),
      );
      expect(await config()).toEqual(NO_CONFIG);
      expect(await settingsAudits()).toEqual([]);
    });

    it('needs both keys', async () => {
      const res = await putConfig({ latestVersion: '1.4.0' });

      expect(res.status).toBe(400);
      expect(res.body).toEqual(
        validationError([{ field: 'minSupportedVersion', message: APP_VERSION_MESSAGE }]),
      );
      expect(await config()).toEqual(NO_CONFIG);
    });
  });

  describe('cross-field config (Notes (b))', () => {
    beforeEach(async () => {
      await createAppVersion(prisma, { version: '1.2.0' });
      await createAppVersion(prisma, { version: '1.4.0' });
      await putConfig({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' }).expect(200);
      await prisma.auditLog.deleteMany();
    });

    it.each<[string, AppSettings, string, string]>([
      [
        'a minimum newer than the latest',
        { latestVersion: '1.2.0', minSupportedVersion: '1.4.0' },
        'minSupportedVersion',
        APP_VERSION_ORDER_MESSAGE,
      ],
      [
        'a minimum without a latest',
        { latestVersion: null, minSupportedVersion: '1.2.0' },
        'latestVersion',
        APP_VERSION_LATEST_REQUIRED_MESSAGE,
      ],
    ])('rejects %s with 400 and keeps the config', async (_label, value, field, message) => {
      const res = await putConfig(value);

      expect(res.status).toBe(400);
      expect(res.body).toEqual(validationError([{ field, message }]));
      expect(await config()).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      expect(await settingsAudits()).toEqual([]);
    });

    it('clears both with null / null', async () => {
      await putConfig(NO_CONFIG).expect(200, NO_CONFIG);

      expect(await config()).toEqual(NO_CONFIG);
      const audits = await settingsAudits();
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        before: { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' },
        after: NO_CONFIG,
      });
    });

    it('accepts a latest without a minimum, and the same version for both', async () => {
      await putConfig({ latestVersion: '1.2.0', minSupportedVersion: null }).expect(200);
      await putConfig({ latestVersion: '1.4.0', minSupportedVersion: '1.4.0' }).expect(200);
      expect(await config()).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.4.0' });
    });
  });

  describe('roles (TCCN 7)', () => {
    it('answers 403 FORBIDDEN to STAFF on every route, writing nothing', async () => {
      const version = await createAppVersion(prisma, { version: '1.2.0' });
      const staff = actors.asStaff(actors.staffA);
      const forbidden = apiError(ErrorCode.FORBIDDEN);

      await staff.get(URL).expect(403, forbidden);
      await staff.post(URL).send(body14()).expect(403, forbidden);
      await staff
        .patch(`${URL}/${version.id}`)
        .send({ downloadUrl: 'https://example.com/x.dmg' })
        .expect(403, forbidden);
      await staff.delete(`${URL}/${version.id}`).expect(403, forbidden);
      await staff.get(APP_URL).expect(403, forbidden);
      await staff
        .put(APP_URL)
        .send({ latestVersion: '1.2.0', minSupportedVersion: null })
        .expect(403, forbidden);

      expect(await list()).toHaveLength(1);
      expect(await prisma.appVersion.findUniqueOrThrow({ where: { id: version.id } })).toEqual(
        version,
      );
      expect(await config()).toEqual(NO_CONFIG);
      expect(await prisma.auditLog.count()).toBe(0);
    });
  });

  describe('concurrent PUT latest and DELETE of the same version', () => {
    it('never leaves the latest version pointing to a deleted row (20 rounds)', async () => {
      for (let round = 0; round < 20; round++) {
        const version = `2.0.${round}`;
        const row = await createAppVersion(prisma, { version });
        await setAppSettings(prisma, NO_CONFIG);

        // DELETE gửi trễ 0–9 ms theo vòng để thử nhiều cách xen kẽ của hai transaction.
        const [put, del] = await Promise.all([
          putConfig({ latestVersion: version, minSupportedVersion: null }),
          new Promise((resolve) => setTimeout(resolve, round % 10)).then(() =>
            admin.delete(`${URL}/${row.id}`),
          ),
        ]);

        const stored = await config();
        const exists = (await prisma.appVersion.count({ where: { id: row.id } })) === 1;
        // Đúng một bên thắng: PUT trước thì DELETE 409; DELETE trước thì PUT 400 ở latestVersion.
        const outcome = { round, put: put.status, del: del.status, stored, exists };
        if (put.status === 200) {
          expect(outcome).toEqual({
            round,
            put: 200,
            del: 409,
            stored: { latestVersion: version, minSupportedVersion: null },
            exists: true,
          });
        } else {
          expect(outcome).toEqual({ round, put: 400, del: 204, stored: NO_CONFIG, exists: false });
          expect(put.body).toEqual(
            validationError([{ field: 'latestVersion', message: APP_VERSION_NOT_LISTED_MESSAGE }]),
          );
        }
      }
    });
  });
});
