import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  ERROR_MESSAGES,
  type StaffItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { verifyPassword } from '../src/common/auth/password';
import { type AdminUser, AdminRole, OrderStatus } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  ME_URL,
  REFRESH_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { type CreateAdminUserInput, TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createOrder } from './support/sales-data';

const STAFF_URL = '/api/admin/staff';
const ANY_URL = '/api/test-probe/auth/any';
/** Giữa tháng 12/2026 theo giờ VN. Đồng hồ đứng yên: cache 30 giây của guard không tự hết hạn. */
const NOW = new Date('2026-12-15T05:00:00Z');
const CREATE_PASSWORD = 'Mat-khau-tam-1';

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

describe('/api/admin/staff (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: AccessTokenService;
  let admin: AdminUser;
  let adminToken: string;
  let counter = 0;
  /** Mọi mật khẩu dạng rõ đã dùng trong file, để kiểm tra nhật ký không chứa chúng. */
  const plainPasswords = new Set<string>([CREATE_PASSWORD, TEST_PASSWORD]);

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên',
    });
    adminToken = tokens.sign(admin.id);
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();
  const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${adminToken}`);

  async function newStaff(input: Partial<CreateAdminUserInput> = {}): Promise<AdminUser> {
    counter += 1;
    return createAdminUser(prisma, {
      username: `nv${counter}`,
      fullName: `Nhân viên ${counter}`,
      ...input,
    });
  }

  /** Đăng nhập từ IP riêng của user, để lần sai không chạm khóa tạm của user khác. */
  const login = (username: string, password: string) =>
    request(server())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', `198.51.100.${(counter % 250) + 1}`)
      .send({ username, password });

  async function signIn(user: AdminUser, password = TEST_PASSWORD) {
    const res = await login(user.username, password).expect(200);
    return { accessToken: res.body.accessToken as string, refreshToken: refreshTokenFrom(res) };
  }

  const getWith = (url: string, token: string) =>
    request(server()).get(url).set('Authorization', `Bearer ${token}`);

  const auditRows = (entityId: string) =>
    prisma.auditLog.findMany({
      where: { entityType: AuditEntityType.ADMIN_USER, entityId },
      orderBy: { id: 'asc' },
    });

  const liveTokens = (adminUserId: string) =>
    prisma.refreshToken.count({ where: { adminUserId, revokedAt: null } });

  describe('POST /staff', () => {
    it('creates a STAFF with a lowercase username, null email and zero stats, and audits it', async () => {
      const res = await asAdmin(request(server()).post(STAFF_URL))
        .send({
          fullName: ' Nguyễn Văn An ',
          username: ' An.Nguyen ',
          password: CREATE_PASSWORD,
          phone: '0901 234 567',
          zalo: '0901234567',
          email: '',
          commissionRate: 10.5,
          role: 'ADMIN',
        })
        .expect(201);

      const item = res.body as StaffItem;
      expect(item).toStrictEqual({
        id: expect.any(String) as string,
        username: 'an.nguyen',
        fullName: 'Nguyễn Văn An',
        phone: '0901 234 567',
        zalo: '0901234567',
        email: null,
        commissionRate: 10.5,
        isActive: true,
        createdAt: expect.any(String) as string,
        customerCount: 0,
        monthOrderCount: 0,
        monthRevenue: 0,
      });

      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: item.id } });
      expect(row).toMatchObject({
        role: AdminRole.STAFF,
        mustChangePassword: true,
        createdById: admin.id,
        deletedAt: null,
      });
      await expect(verifyPassword(row.passwordHash, CREATE_PASSWORD)).resolves.toBe(true);

      const logs = await auditRows(item.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.STAFF_CREATE,
        actorId: admin.id,
        before: null,
      });
      expect(logs[0].after).toMatchObject({ username: 'an.nguyen', mustChangePassword: true });
      expect(JSON.stringify([logs[0].before, logs[0].after])).not.toContain(row.passwordHash);

      // Đăng nhập bằng mật khẩu tạm thì bị buộc đổi mật khẩu trước khi dùng route khác.
      const session = await signIn(row, CREATE_PASSWORD);
      await getWith(ANY_URL, session.accessToken)
        .expect(403)
        .expect(apiError('MUST_CHANGE_PASSWORD'));
    });

    it('rejects a malformed email with VALIDATION_ERROR on the email field', async () => {
      const res = await asAdmin(request(server()).post(STAFF_URL))
        .send({
          fullName: 'Lê Email',
          username: 'email.sai',
          password: CREATE_PASSWORD,
          email: 'abc',
        })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.fields[0].field).toBe('email');
      await expect(prisma.adminUser.count({ where: { username: 'email.sai' } })).resolves.toBe(0);
    });

    it('answers 409 USERNAME_TAKEN for a live account of any role, and reuses a soft-deleted username', async () => {
      await newStaff({ username: 'trung.ten' });
      await newStaff({ username: 'binh', deletedAt: new Date('2026-12-01T00:00:00Z') });
      const create = (username: string) =>
        asAdmin(request(server()).post(STAFF_URL)).send({
          fullName: 'Trùng Tên',
          username,
          password: CREATE_PASSWORD,
        });

      await create('TRUNG.TEN').expect(409).expect(apiError('USERNAME_TAKEN'));
      await create('Admin').expect(409).expect(apiError('USERNAME_TAKEN'));
      const res = await create('binh').expect(201);
      expect(res.body.username).toBe('binh');
      await expect(prisma.adminUser.count({ where: { username: 'binh' } })).resolves.toBe(2);
    });
  });

  describe('PATCH /staff/:id', () => {
    it('updates the sent fields and audits only what changed', async () => {
      const staff = await newStaff();
      const res = await asAdmin(request(server()).patch(`${STAFF_URL}/${staff.id}`))
        .send({
          fullName: 'Tên Mới',
          phone: '0909',
          zalo: 'zalo-moi',
          email: 'moi@example.com',
          commissionRate: 7.25,
          username: 'doi-ten',
          role: 'ADMIN',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        id: staff.id,
        username: staff.username,
        fullName: 'Tên Mới',
        phone: '0909',
        zalo: 'zalo-moi',
        email: 'moi@example.com',
        commissionRate: 7.25,
      });
      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } });
      expect(row.role).toBe(AdminRole.STAFF);
      expect(row.username).toBe(staff.username);

      const logs = await auditRows(staff.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.STAFF_UPDATE,
        before: {
          fullName: staff.fullName,
          phone: null,
          zalo: null,
          email: null,
          commissionRate: 0,
        },
        after: {
          fullName: 'Tên Mới',
          phone: '0909',
          zalo: 'zalo-moi',
          email: 'moi@example.com',
          commissionRate: 7.25,
        },
      });

      const list = await asAdmin(request(server()).get(STAFF_URL)).expect(200);
      const listed = (list.body.items as StaffItem[]).find((i) => i.id === staff.id);
      expect(listed?.fullName).toBe('Tên Mới');
    });

    it('writes nothing when no field changes', async () => {
      const staff = await newStaff();
      await asAdmin(request(server()).patch(`${STAFF_URL}/${staff.id}`))
        .send({ fullName: staff.fullName, commissionRate: 0, isActive: true, email: '' })
        .expect(200);
      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } });
      expect(row.updatedAt).toEqual(staff.updatedAt);
      await expect(auditRows(staff.id)).resolves.toHaveLength(0);
    });

    it('deactivating blocks the old access token at once, revokes refresh tokens, then reactivating allows login', async () => {
      const staff = await newStaff();
      const session = await signIn(staff);
      await getWith(ANY_URL, session.accessToken).expect(200);
      expect(await liveTokens(staff.id)).toBe(1);

      await asAdmin(request(server()).patch(`${STAFF_URL}/${staff.id}`))
        .send({ isActive: false })
        .expect(200);

      await getWith(ANY_URL, session.accessToken).expect(403).expect(apiError('ACCOUNT_DISABLED'));
      expect(await liveTokens(staff.id)).toBe(0);
      await request(server())
        .post(REFRESH_URL)
        .set('Cookie', refreshCookieHeader(session.refreshToken))
        .expect(401);
      await login(staff.username, TEST_PASSWORD).expect(403).expect(apiError('ACCOUNT_DISABLED'));

      await asAdmin(request(server()).patch(`${STAFF_URL}/${staff.id}`))
        .send({ isActive: true })
        .expect(200);
      await signIn(staff);

      const logs = await auditRows(staff.id);
      expect(logs.map((l) => [l.action, l.before, l.after])).toEqual([
        [AuditAction.STAFF_DEACTIVATE, { isActive: true }, { isActive: false }],
        [AuditAction.STAFF_ACTIVATE, { isActive: false }, { isActive: true }],
      ]);
    });
  });

  describe('POST /staff/:id/reset-password', () => {
    it('returns a one-time temporary password, forces a change, revokes old sessions and audits', async () => {
      const staff = await newStaff();
      const old = await signIn(staff);

      const res = await asAdmin(
        request(server()).post(`${STAFF_URL}/${staff.id}/reset-password`),
      ).expect(200);
      const { tempPassword } = res.body as { tempPassword: string };
      plainPasswords.add(tempPassword);
      expect(Object.keys(res.body as object)).toEqual(['tempPassword']);
      expect(tempPassword).toMatch(/^[A-Za-z0-9]{12}$/);

      expect(await liveTokens(staff.id)).toBe(0);
      await request(server())
        .post(REFRESH_URL)
        .set('Cookie', refreshCookieHeader(old.refreshToken))
        .expect(401);
      await login(staff.username, TEST_PASSWORD)
        .expect(401)
        .expect(apiError('INVALID_CREDENTIALS'));

      const session = await signIn(staff, tempPassword);
      await getWith(ME_URL, session.accessToken).expect(200);
      await getWith(ANY_URL, session.accessToken)
        .expect(403)
        .expect(apiError('MUST_CHANGE_PASSWORD'));

      const logs = await auditRows(staff.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.STAFF_PASSWORD_RESET,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true },
      });

      // Mật khẩu tạm không xem lại được ở endpoint nào khác.
      const item = await asAdmin(request(server()).get(`${STAFF_URL}/${staff.id}`)).expect(200);
      expect(JSON.stringify(item.body)).not.toContain(tempPassword);
    });
  });

  describe('DELETE /staff/:id', () => {
    it('answers 409 STAFF_HAS_CUSTOMERS with the count of live customers and changes nothing', async () => {
      const staff = await newStaff();
      await createCustomer(prisma, { ownerId: staff.id });
      await createCustomer(prisma, { ownerId: staff.id });
      await createCustomer(prisma, {
        ownerId: staff.id,
        deletedAt: new Date('2026-12-02T00:00:00Z'),
      });
      const session = await signIn(staff);

      await asAdmin(request(server()).delete(`${STAFF_URL}/${staff.id}`))
        .expect(409)
        .expect(apiError('STAFF_HAS_CUSTOMERS', { customerCount: 2 }));

      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } });
      expect(row.deletedAt).toBeNull();
      expect(await liveTokens(staff.id)).toBe(1);
      await getWith(ANY_URL, session.accessToken).expect(200);
      await expect(auditRows(staff.id)).resolves.toHaveLength(0);
    });

    it('soft-deletes a staff without live customers: gone from the list, login refused, sessions revoked', async () => {
      const staff = await newStaff();
      await createCustomer(prisma, {
        ownerId: staff.id,
        deletedAt: new Date('2026-12-02T00:00:00Z'),
      });
      const session = await signIn(staff);

      await asAdmin(request(server()).delete(`${STAFF_URL}/${staff.id}`)).expect(204);

      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } });
      expect(row.deletedAt).toEqual(NOW);
      expect(await liveTokens(staff.id)).toBe(0);
      await getWith(ANY_URL, session.accessToken).expect(403).expect(apiError('ACCOUNT_DISABLED'));
      await login(staff.username, TEST_PASSWORD).expect(403).expect(apiError('ACCOUNT_DISABLED'));

      const list = await asAdmin(request(server()).get(`${STAFF_URL}?pageSize=100`)).expect(200);
      expect((list.body.items as StaffItem[]).map((i) => i.id)).not.toContain(staff.id);

      const logs = await auditRows(staff.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.STAFF_DELETE,
        before: { deletedAt: null },
        after: { deletedAt: NOW.toISOString() },
      });
    });
  });

  describe('invalid targets and access', () => {
    it('answers 404 for an ADMIN, a deleted staff, an unknown id and a non-UUID id on every :id route', async () => {
      const deleted = await newStaff({ deletedAt: new Date('2026-12-01T00:00:00Z') });
      for (const id of [admin.id, deleted.id, randomUUID(), 'abc']) {
        const url = `${STAFF_URL}/${id}`;
        await asAdmin(request(server()).get(url)).expect(404).expect(apiError('NOT_FOUND'));
        await asAdmin(request(server()).patch(url))
          .send({ fullName: 'Hack' })
          .expect(404)
          .expect(apiError('NOT_FOUND'));
        await asAdmin(request(server()).delete(url)).expect(404).expect(apiError('NOT_FOUND'));
        await asAdmin(request(server()).post(`${url}/reset-password`))
          .expect(404)
          .expect(apiError('NOT_FOUND'));
      }
      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: admin.id } });
      expect(row.fullName).toBe('Quản trị viên');
      expect(row.deletedAt).toBeNull();
    });

    it('answers 403 FORBIDDEN to STAFF and 401 without a token on every route', async () => {
      const staff = await newStaff();
      const staffToken = tokens.sign(staff.id);
      const target = `${STAFF_URL}/${staff.id}`;
      const routes = [
        () => request(server()).get(STAFF_URL),
        () => request(server()).post(STAFF_URL).send({}),
        () => request(server()).get(target),
        () => request(server()).patch(target).send({ isActive: false }),
        () => request(server()).delete(target),
        () => request(server()).post(`${target}/reset-password`),
      ];
      for (const route of routes) {
        await route()
          .set('Authorization', `Bearer ${staffToken}`)
          .expect(403)
          .expect(apiError('FORBIDDEN'));
        await route().expect(401).expect(apiError('UNAUTHORIZED'));
      }
      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } });
      expect(row.isActive).toBe(true);
      expect(row.deletedAt).toBeNull();
    });
  });

  describe('GET /staff stats', () => {
    it('counts live customers by owner and this VN month COMPLETED orders by creditedToId', async () => {
      const a = await newStaff({ fullName: 'Nhân viên A' });
      const b = await newStaff({ fullName: 'Nhân viên B' });
      const c = await newStaff({ fullName: 'Nhân viên C' });
      const a1 = await createCustomer(prisma, { ownerId: a.id });
      const a2 = await createCustomer(prisma, { ownerId: a.id });
      await createCustomer(prisma, { ownerId: a.id, deletedAt: new Date('2026-12-03T00:00:00Z') });
      const b1 = await createCustomer(prisma, { ownerId: b.id });
      const c1 = await createCustomer(prisma, { ownerId: c.id });

      const order = (
        customerId: string,
        creditedToId: string,
        paidAt: string,
        amountDue: number,
        status: OrderStatus = OrderStatus.COMPLETED,
      ) =>
        createOrder(prisma, {
          customerId,
          createdById: creditedToId,
          creditedToId,
          paidAt: new Date(paidAt),
          amountDue,
          status,
        });
      // 00:00 VN ngày 1/12 thuộc tháng này; 1 ms trước đó thuộc tháng trước.
      await order(a1.id, a.id, '2026-11-30T17:00:00.000Z', 1_000_000);
      await order(a1.id, a.id, '2026-11-30T16:59:59.999Z', 500_000);
      // 00:00 VN ngày 1/1/2027 thuộc tháng sau.
      await order(a2.id, a.id, '2026-12-31T17:00:00.000Z', 700_000);
      await order(a2.id, a.id, '2026-12-10T03:00:00Z', 300_000, OrderStatus.PENDING);
      await order(a2.id, a.id, '2026-12-10T03:00:00Z', 400_000, OrderStatus.VOIDED);
      // Đơn của A trên khách của B: tính cho A, không cho B.
      await order(b1.id, a.id, '2026-12-10T03:00:00Z', 250_000);
      await order(b1.id, b.id, '2026-12-14T03:00:00Z', 2_000_000);
      // Tổng vượt giới hạn int32 (2.147.483.647).
      await order(c1.id, c.id, '2026-12-05T03:00:00Z', 2_000_000_000);
      await order(c1.id, c.id, '2026-12-06T03:00:00Z', 1_500_000_000);

      const statsOf = async () => {
        const res = await asAdmin(request(server()).get(`${STAFF_URL}?pageSize=100`)).expect(200);
        const items = res.body.items as StaffItem[];
        const pick = (id: string) => {
          const item = items.find((i) => i.id === id);
          return item && [item.customerCount, item.monthOrderCount, item.monthRevenue];
        };
        return { a: pick(a.id), b: pick(b.id), c: pick(c.id) };
      };

      expect(await statsOf()).toEqual({
        a: [2, 2, 1_250_000],
        b: [1, 1, 2_000_000],
        c: [1, 2, 3_500_000_000],
      });
      const single = await asAdmin(request(server()).get(`${STAFF_URL}/${a.id}`)).expect(200);
      expect(single.body).toMatchObject({
        customerCount: 2,
        monthOrderCount: 2,
        monthRevenue: 1_250_000,
      });

      // Chuyển khách A → B (a1 có đơn 1.000.000 đã tính cho A): số khách đổi, số đơn và doanh
      // thu vẫn tính cho người được tính doanh số.
      await prisma.customer.update({ where: { id: a1.id }, data: { ownerId: b.id } });
      expect(await statsOf()).toEqual({
        a: [1, 2, 1_250_000],
        b: [2, 1, 2_000_000],
        c: [1, 2, 3_500_000_000],
      });
    });

    it('pages newest first with total, page and pageSize', async () => {
      await prisma.adminUser.updateMany({
        where: { role: AdminRole.STAFF },
        data: { deletedAt: new Date('2026-12-01T00:00:00Z') },
      });
      const older = await newStaff();
      await prisma.adminUser.update({
        where: { id: older.id },
        data: { createdAt: new Date('2026-12-01T00:00:00Z') },
      });
      const newer = await newStaff();

      const first = await asAdmin(request(server()).get(`${STAFF_URL}?page=1&pageSize=1`)).expect(
        200,
      );
      expect(first.body).toMatchObject({ total: 2, page: 1, pageSize: 1 });
      expect((first.body.items as StaffItem[]).map((i) => i.id)).toEqual([newer.id]);
      const second = await asAdmin(request(server()).get(`${STAFF_URL}?page=2&pageSize=1`)).expect(
        200,
      );
      expect((second.body.items as StaffItem[]).map((i) => i.id)).toEqual([older.id]);
    });
  });

  it('never stores a plaintext password or hash in the audit log', async () => {
    const rows = await prisma.auditLog.findMany();
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    for (const password of plainPasswords) {
      expect(text).not.toContain(password);
    }
    expect(text).not.toContain('$argon2');
    expect(text).not.toContain('passwordHash');
  });
});
