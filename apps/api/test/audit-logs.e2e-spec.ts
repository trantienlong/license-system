import { randomUUID } from 'node:crypto';
import { ERROR_MESSAGES, type AuditLogItem } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { type AdminUser, AdminRole, type Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';

const LIST_URL = '/api/admin/audit-logs';
const ACTORS_URL = '/api/admin/audit-logs/actors';

const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const FORBIDDEN = {
  error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
};
const NOT_FOUND = {
  error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
};

/** Tên dòng thử (lưu ở `entityId`) theo thứ tự chèn, nên id tăng dần theo thứ tự này. */
type RowName = 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r6' | 'r7' | 'r8';

describe('GET /api/admin/audit-logs (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: AdminUser;
  let staff: AdminUser;
  let deletedStaff: AdminUser;
  let silentStaff: AdminUser;
  const goneActorId = randomUUID();
  let adminToken: string;
  let staffToken: string;
  const ids = new Map<RowName, string>();

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const tokens = app.get(AccessTokenService);

    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Nguyễn Quản Trị',
    });
    staff = await createAdminUser(prisma, { username: 'an', fullName: 'Trần Văn An' });
    deletedStaff = await createAdminUser(prisma, {
      username: 'cu',
      fullName: 'Lê Thị Cũ',
      deletedAt: new Date('2026-12-03T00:00:00Z'),
    });
    silentStaff = await createAdminUser(prisma, { username: 'im', fullName: 'Bùi Không Ghi' });
    adminToken = tokens.sign(admin.id);
    staffToken = tokens.sign(staff.id);

    // Giờ VN = UTC + 7. r2 / r3 và r4 / r5 nằm hai bên ranh giới ngày VN; r6 / r7 cùng thời điểm.
    const rows: (Prisma.AuditLogCreateManyInput & { entityId: RowName })[] = [
      {
        entityId: 'r1',
        createdAt: new Date('2026-11-30T10:00:00.000Z'),
        actorId: admin.id,
        actorRole: AdminRole.ADMIN,
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
      },
      {
        entityId: 'r2',
        createdAt: new Date('2026-12-01T16:59:59.999Z'),
        actorId: staff.id,
        actorRole: AdminRole.STAFF,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'AdminUser',
      },
      {
        entityId: 'r3',
        createdAt: new Date('2026-12-01T17:00:00.000Z'),
        actorId: admin.id,
        actorRole: AdminRole.ADMIN,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'AdminUser',
        customerId: '7d0f3c1a-2b4c-4d5e-8f6a-7b8c9d0e1f2a',
        before: { mustChangePassword: false, nested: { a: 1 } },
        after: { mustChangePassword: true, nested: { a: 2 } },
        ip: '203.0.113.5',
        userAgent: 'UA r3',
      },
      {
        entityId: 'r4',
        createdAt: new Date('2026-12-02T16:59:59.999Z'),
        actorId: staff.id,
        actorRole: AdminRole.STAFF,
        action: 'LEGACY_ACTION',
        entityType: 'LegacyEntity',
      },
      {
        entityId: 'r5',
        createdAt: new Date('2026-12-02T17:00:00.000Z'),
        actorId: admin.id,
        actorRole: AdminRole.ADMIN,
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
      },
      {
        entityId: 'r6',
        createdAt: new Date('2026-12-03T05:00:00.000Z'),
        actorId: deletedStaff.id,
        actorRole: AdminRole.STAFF,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'AdminUser',
      },
      {
        entityId: 'r7',
        createdAt: new Date('2026-12-03T05:00:00.000Z'),
        actorId: goneActorId,
        actorRole: AdminRole.STAFF,
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
      },
      {
        entityId: 'r8',
        createdAt: new Date('2026-12-04T00:00:00.000Z'),
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
        after: { username: 'admin' },
      },
    ];
    for (const data of rows) {
      const created = await prisma.auditLog.create({ data });
      ids.set(data.entityId, created.id.toString());
    }
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (url: string, token?: string) => {
    const req = request(app.getHttpServer()).get(url);
    return token === undefined ? req : req.set('Authorization', `Bearer ${token}`);
  };

  /** Tên các dòng trả về (theo `entityId`), giữ thứ tự của API. */
  async function listNames(query: Record<string, string | number> = {}) {
    const res = await get(LIST_URL, adminToken).query(query).expect(200);
    const body = res.body as { items: AuditLogItem[]; total: number };
    return { names: body.items.map((item) => item.entityId), total: body.total, body };
  }

  describe('listing', () => {
    it('returns every row newest first (createdAt desc, then id desc) with the default page', async () => {
      const { names, body } = await listNames();

      expect(names).toEqual(['r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1']);
      expect(body).toMatchObject({ total: 8, page: 1, pageSize: 20 });
      expect(Object.keys(body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    });

    it('returns each item with a string id, an ISO date, the actor name and the stored JSON', async () => {
      const { body } = await listNames({ action: 'ADMIN_PASSWORD_RESET', actorId: admin.id });

      expect(body.items).toStrictEqual([
        {
          id: ids.get('r3'),
          createdAt: '2026-12-01T17:00:00.000Z',
          actorId: admin.id,
          actorRole: 'ADMIN',
          actor: { id: admin.id, username: 'admin', fullName: 'Nguyễn Quản Trị' },
          action: 'ADMIN_PASSWORD_RESET',
          entityType: 'AdminUser',
          entityId: 'r3',
          customerId: '7d0f3c1a-2b4c-4d5e-8f6a-7b8c9d0e1f2a',
          before: { mustChangePassword: false, nested: { a: 1 } },
          after: { mustChangePassword: true, nested: { a: 2 } },
          ip: '203.0.113.5',
          userAgent: 'UA r3',
        },
      ]);
    });

    it('names a soft-deleted actor, and has actor null for no actor or a user deleted for good', async () => {
      const { body } = await listNames({ from: '2026-12-03' });
      const byName = new Map(body.items.map((item) => [item.entityId, item]));

      expect(byName.get('r6')?.actor).toEqual({
        id: deletedStaff.id,
        username: 'cu',
        fullName: 'Lê Thị Cũ',
      });
      expect(byName.get('r7')).toMatchObject({ actorId: goneActorId, actor: null });
      expect(byName.get('r8')).toMatchObject({
        actorId: null,
        actorRole: null,
        actor: null,
        before: null,
        after: { username: 'admin' },
      });
    });

    it('reads rows whose action or entity type is no longer a constant', async () => {
      const { body } = await listNames({ actorId: staff.id });

      expect(body.items.map((item) => [item.entityId, item.action, item.entityType])).toEqual([
        ['r4', 'LEGACY_ACTION', 'LegacyEntity'],
        ['r2', 'ADMIN_PASSWORD_RESET', 'AdminUser'],
      ]);
    });
  });

  describe('filters', () => {
    it.each<[string, Record<string, string>, RowName[]]>([
      ['action', { action: 'ADMIN_PASSWORD_RESET' }, ['r6', 'r3', 'r2']],
      ['action ADMIN_SEED', { action: 'ADMIN_SEED' }, ['r8', 'r7', 'r5', 'r1']],
      ['entityType', { entityType: 'AdminUser' }, ['r8', 'r7', 'r6', 'r5', 'r3', 'r2', 'r1']],
      ['a single VN day (both boundaries)', { from: '2026-12-02', to: '2026-12-02' }, ['r4', 'r3']],
      ['from only', { from: '2026-12-03' }, ['r8', 'r7', 'r6', 'r5']],
      ['to only', { to: '2026-12-01' }, ['r2', 'r1']],
      [
        'a range of several days',
        { from: '2026-12-01', to: '2026-12-03' },
        ['r7', 'r6', 'r5', 'r4', 'r3', 'r2'],
      ],
      ['a day without rows', { from: '2026-12-10', to: '2026-12-10' }, []],
    ])('filters by %s', async (_name, query, expected) => {
      const { names, total } = await listNames(query);

      expect(names).toEqual(expected);
      expect(total).toBe(expected.length);
    });

    it('filters by actor', async () => {
      await expect(listNames({ actorId: staff.id })).resolves.toMatchObject({
        names: ['r4', 'r2'],
        total: 2,
      });
      await expect(listNames({ actorId: silentStaff.id })).resolves.toMatchObject({
        names: [],
        total: 0,
      });
    });

    it('combines every filter', async () => {
      const { names, total } = await listNames({
        actorId: admin.id,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'AdminUser',
        from: '2026-12-01',
        to: '2026-12-02',
      });

      expect(names).toEqual(['r3']);
      expect(total).toBe(1);
    });
  });

  describe('pagination', () => {
    it.each<[number, number, RowName[]]>([
      [1, 3, ['r8', 'r7', 'r6']],
      [2, 3, ['r5', 'r4', 'r3']],
      [3, 3, ['r2', 'r1']],
      [4, 3, []],
    ])('returns page %i of size %i', async (page, pageSize, expected) => {
      const { names, body } = await listNames({ page, pageSize });

      expect(names).toEqual(expected);
      expect(body).toMatchObject({ total: 8, page, pageSize });
    });

    it('counts the filtered rows, not the page', async () => {
      const { names, body } = await listNames({ action: 'ADMIN_SEED', page: 2, pageSize: 3 });

      expect(names).toEqual(['r1']);
      expect(body).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    });

    it('accepts the largest page size', async () => {
      const { body } = await listNames({ pageSize: 100 });

      expect(body).toMatchObject({ total: 8, pageSize: 100 });
    });
  });

  describe('validation', () => {
    it.each<[string, Record<string, string>, string]>([
      ['from after to', { from: '2026-12-03', to: '2026-12-02' }, 'to'],
      ['a date that does not exist', { from: '2026-02-30' }, 'from'],
      ['a date in another format', { to: '02/12/2026' }, 'to'],
      ['pageSize over 100', { pageSize: '101' }, 'pageSize'],
      ['page 0', { page: '0' }, 'page'],
      ['an actorId that is not a uuid', { actorId: 'abc' }, 'actorId'],
      ['an unknown action', { action: 'NOPE' }, 'action'],
      ['an unknown entityType', { entityType: 'UnknownEntity' }, 'entityType'],
    ])('returns 400 VALIDATION_ERROR for %s', async (_name, query, field) => {
      const res = await get(LIST_URL, adminToken).query(query).expect(400);

      expect(res.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: ERROR_MESSAGES.VALIDATION_ERROR,
      });
      expect(res.body.error.details.fields.map((f: { field: string }) => f.field)).toEqual([field]);
    });
  });

  describe('actors', () => {
    it('lists the actors found in the log, soft-deleted included, sorted by full name', async () => {
      const res = await get(ACTORS_URL, adminToken).expect(200);

      expect(res.body).toStrictEqual([
        { id: deletedStaff.id, username: 'cu', fullName: 'Lê Thị Cũ' },
        { id: admin.id, username: 'admin', fullName: 'Nguyễn Quản Trị' },
        { id: staff.id, username: 'an', fullName: 'Trần Văn An' },
      ]);
    });
  });

  describe('access', () => {
    it.each([LIST_URL, ACTORS_URL])(
      'returns 401 UNAUTHORIZED without a token (%s)',
      async (url) => {
        await get(url).expect(401, UNAUTHORIZED);
      },
    );

    it.each([LIST_URL, ACTORS_URL])('returns 403 FORBIDDEN to STAFF (%s)', async (url) => {
      await get(url, staffToken).expect(403, FORBIDDEN);
    });
  });

  describe('no route changes the log', () => {
    const METHODS = ['put', 'patch', 'delete', 'post'] as const;

    it.each(METHODS)(
      'returns 404 NOT_FOUND for %s on the list, an item and actors',
      async (method) => {
        const before = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
        const urls = [LIST_URL, `${LIST_URL}/${ids.get('r3')}`, ACTORS_URL];

        for (const url of urls) {
          for (const token of [adminToken, undefined]) {
            let req = request(app.getHttpServer())[method](url);
            if (token) {
              req = req.set('Authorization', `Bearer ${token}`);
            }
            await req.send({ action: 'HACKED', entityId: 'x' }).expect(404, NOT_FOUND);
          }
        }

        await expect(prisma.auditLog.findMany({ orderBy: { id: 'asc' } })).resolves.toEqual(before);
      },
    );

    it('has no GET route for a single row either', async () => {
      await get(`${LIST_URL}/${ids.get('r3')}`, adminToken).expect(404, NOT_FOUND);
    });
  });
});
