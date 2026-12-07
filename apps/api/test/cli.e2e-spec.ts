import { TEMP_PASSWORD_ALPHABET, hashPassword, verifyPassword } from '../src/common/auth/password';
import { type CliDeps, runCli } from '../src/cli/run-cli';
import { AdminRole } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';

const ARGON2ID_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
const SEED_PASSWORD = 'mat-khau-seed-123';

interface FakeOut {
  log: jest.Mock;
  error: jest.Mock;
  stdout: () => string;
  stderr: () => string;
}

function fakeOut(): FakeOut {
  const log = jest.fn();
  const error = jest.fn();
  const join = (m: jest.Mock) => m.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
  return { log, error, stdout: () => join(log), stderr: () => join(error) };
}

describe('CLI seed-admin / reset-admin-password (e2e)', () => {
  let prisma: PrismaService;

  beforeAll(() => {
    prisma = new PrismaService();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.auditLog.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.adminUser.deleteMany();
  });

  async function cli(args: string[], env: NodeJS.ProcessEnv = {}) {
    const out = fakeOut();
    const deps: CliDeps = { prisma, env, out };
    const code = await runCli(args, deps);
    return { code, out };
  }

  const seedEnv = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    SEED_ADMIN_USERNAME: ' Admin ',
    SEED_ADMIN_PASSWORD: SEED_PASSWORD,
    SEED_ADMIN_EMAIL: 'a@x.vn',
    ...extra,
  });

  const createUser = (username: string, role: AdminRole, extra: { deletedAt?: Date } = {}) =>
    hashPassword(SEED_PASSWORD).then((passwordHash) =>
      prisma.adminUser.create({
        data: { username, passwordHash, fullName: 'Người dùng', role, ...extra },
      }),
    );

  describe('seed-admin', () => {
    it('creates the first Admin with an Argon2id hash, normalized username and email', async () => {
      const { code, out } = await cli(['seed-admin'], seedEnv());

      expect(code).toBe(0);
      expect(out.stdout()).toContain('Đã tạo Admin admin');
      const users = await prisma.adminUser.findMany();
      expect(users).toHaveLength(1);
      const [admin] = users;
      expect(admin).toMatchObject({
        username: 'admin',
        role: AdminRole.ADMIN,
        email: 'a@x.vn',
        fullName: 'Quản trị viên',
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      });
      expect(admin.passwordHash.startsWith(ARGON2ID_PREFIX)).toBe(true);
      await expect(verifyPassword(admin.passwordHash, SEED_PASSWORD)).resolves.toBe(true);
      expect(out.stdout() + out.stderr()).not.toContain(SEED_PASSWORD);
    });

    it('writes one ADMIN_SEED audit row without actor, IP, user agent or password', async () => {
      expect((await cli(['seed-admin'], seedEnv())).code).toBe(0);

      const admin = await prisma.adminUser.findFirstOrThrow();
      const rows = await prisma.auditLog.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'ADMIN_SEED',
        entityType: 'AdminUser',
        entityId: admin.id,
        customerId: null,
        actorId: null,
        actorRole: null,
        ip: null,
        userAgent: null,
        before: null,
      });
      expect(rows[0]?.after).toStrictEqual({
        username: 'admin',
        fullName: 'Quản trị viên',
        email: 'a@x.vn',
        role: 'ADMIN',
        mustChangePassword: false,
      });
      expect(JSON.stringify(rows[0]?.after)).not.toContain(SEED_PASSWORD);
      expect(JSON.stringify(rows[0]?.after)).not.toContain(admin.passwordHash);
    });

    it('skips without writing when an active Admin already exists, even with another username', async () => {
      expect((await cli(['seed-admin'], seedEnv())).code).toBe(0);
      const before = await prisma.adminUser.findFirstOrThrow();

      for (const env of [seedEnv(), seedEnv({ SEED_ADMIN_USERNAME: 'khac' })]) {
        const { code, out } = await cli(['seed-admin'], env);
        expect(code).toBe(0);
        expect(out.stdout()).toContain('Đã có tài khoản Admin, bỏ qua');
        expect(out.stderr()).toBe('');
      }

      const users = await prisma.adminUser.findMany();
      expect(users).toHaveLength(1);
      expect(users[0]).toEqual(before);
      // Bỏ qua thì không ghi nhật ký: chỉ còn dòng của lần tạo đầu tiên.
      await expect(prisma.auditLog.count()).resolves.toBe(1);
    });

    it('does not count a soft-deleted Admin', async () => {
      await createUser('admin', AdminRole.ADMIN, { deletedAt: new Date('2026-12-01T00:00:00Z') });

      const { code } = await cli(['seed-admin'], seedEnv());

      expect(code).toBe(0);
      const active = await prisma.adminUser.findMany({ where: { deletedAt: null } });
      expect(active).toHaveLength(1);
      expect(active[0]).toMatchObject({ username: 'admin', role: AdminRole.ADMIN });
    });

    it.each([[undefined], [''], ['   ']])(
      'stores email NULL when SEED_ADMIN_EMAIL is %p',
      async (email) => {
        const { code } = await cli(['seed-admin'], seedEnv({ SEED_ADMIN_EMAIL: email }));

        expect(code).toBe(0);
        const admin = await prisma.adminUser.findFirstOrThrow();
        expect(admin.email).toBeNull();
      },
    );

    it.each([
      ['SEED_ADMIN_USERNAME', undefined],
      ['SEED_ADMIN_USERNAME', ''],
      ['SEED_ADMIN_USERNAME', '   '],
      ['SEED_ADMIN_PASSWORD', undefined],
      ['SEED_ADMIN_PASSWORD', ''],
      ['SEED_ADMIN_PASSWORD', '          '],
    ])('exits 1 naming %s when it is %p, without writing', async (name, value) => {
      const { code, out } = await cli(['seed-admin'], seedEnv({ [name]: value }));

      expect(code).toBe(1);
      expect(out.stderr()).toContain(name);
      expect(out.stdout()).toBe('');
      await expect(prisma.adminUser.count()).resolves.toBe(0);
      await expect(prisma.auditLog.count()).resolves.toBe(0);
    });

    it('exits 1 when SEED_ADMIN_PASSWORD is shorter than 8 characters, without writing', async () => {
      const { code, out } = await cli(['seed-admin'], seedEnv({ SEED_ADMIN_PASSWORD: '1234567' }));

      expect(code).toBe(1);
      expect(out.stderr()).toMatch(/SEED_ADMIN_PASSWORD phải có ít nhất 8 ký tự/);
      expect(out.stderr()).not.toContain('1234567');
      await expect(prisma.adminUser.count()).resolves.toBe(0);
      await expect(prisma.auditLog.count()).resolves.toBe(0);
    });

    it('exits 1 when the username belongs to an active staff member', async () => {
      const staff = await createUser('admin', AdminRole.STAFF);

      const { code, out } = await cli(['seed-admin'], seedEnv());

      expect(code).toBe(1);
      expect(out.stderr()).toMatch(/Username admin đã được dùng/);
      const users = await prisma.adminUser.findMany();
      expect(users).toEqual([staff]);
      // Tạo Admin lỗi trong transaction: dòng nhật ký cũng bị rollback.
      await expect(prisma.auditLog.count()).resolves.toBe(0);
    });
  });

  describe('reset-admin-password', () => {
    async function seedAdminWithTokens() {
      expect((await cli(['seed-admin'], seedEnv())).code).toBe(0);
      const admin = await prisma.adminUser.findFirstOrThrow();
      const staff = await createUser('nhanvien', AdminRole.STAFF);
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const oldRevokedAt = new Date('2026-12-01T00:00:00Z');
      const token = (adminUserId: string, tokenHash: string, revokedAt: Date | null = null) => ({
        adminUserId,
        tokenHash,
        familyId: '00000000-0000-4000-8000-000000000001',
        expiresAt,
        revokedAt,
      });
      await prisma.refreshToken.createMany({
        data: [
          token(admin.id, 'admin-1'),
          token(admin.id, 'admin-2'),
          token(admin.id, 'admin-old', oldRevokedAt),
          token(staff.id, 'staff-1'),
        ],
      });
      return { admin, oldRevokedAt };
    }

    it('prints a temp password, replaces the hash, forces a change and revokes refresh tokens', async () => {
      const { admin, oldRevokedAt } = await seedAdminWithTokens();

      const { code, out } = await cli(['reset-admin-password', 'admin']);

      expect(code).toBe(0);
      const match = /Mật khẩu tạm của admin: (\S+)/.exec(out.stdout());
      expect(match).not.toBeNull();
      const tempPassword = match![1];
      expect(tempPassword).toHaveLength(12);
      for (const ch of tempPassword) {
        expect(TEMP_PASSWORD_ALPHABET).toContain(ch);
      }

      const after = await prisma.adminUser.findUniqueOrThrow({ where: { id: admin.id } });
      expect(after.passwordHash).not.toBe(admin.passwordHash);
      expect(after.passwordHash.startsWith(ARGON2ID_PREFIX)).toBe(true);
      await expect(verifyPassword(after.passwordHash, tempPassword)).resolves.toBe(true);
      await expect(verifyPassword(after.passwordHash, SEED_PASSWORD)).resolves.toBe(false);
      expect(after.mustChangePassword).toBe(true);
      expect(after.isActive).toBe(true);

      const tokens = await prisma.refreshToken.findMany();
      const byHash = Object.fromEntries(tokens.map((t) => [t.tokenHash, t.revokedAt]));
      expect(byHash['admin-1']).toBeInstanceOf(Date);
      expect(byHash['admin-2']).toBeInstanceOf(Date);
      expect(byHash['admin-old']).toEqual(oldRevokedAt);
      expect(byHash['staff-1']).toBeNull();

      const resets = await prisma.auditLog.findMany({ where: { action: 'ADMIN_PASSWORD_RESET' } });
      expect(resets).toHaveLength(1);
      expect(resets[0]).toMatchObject({
        entityType: 'AdminUser',
        entityId: admin.id,
        customerId: null,
        actorId: null,
        actorRole: null,
        ip: null,
        userAgent: null,
      });
      expect(resets[0]?.before).toStrictEqual({ mustChangePassword: false });
      expect(resets[0]?.after).toStrictEqual({ mustChangePassword: true });
      const text = JSON.stringify([resets[0]?.before, resets[0]?.after]);
      expect(text).not.toContain(tempPassword);
      expect(text).not.toContain(after.passwordHash);
    });

    it('trims and lowercases the username argument', async () => {
      await seedAdminWithTokens();

      const { code, out } = await cli(['reset-admin-password', ' ADMIN ']);

      expect(code).toBe(0);
      expect(out.stdout()).toMatch(/Mật khẩu tạm của admin: \S{12}/);
    });

    it.each([
      { name: 'an unknown username', username: 'khong-co' },
      { name: 'a staff member', username: 'nhanvien' },
      { name: 'a soft-deleted Admin', username: 'cu' },
    ])('exits 1 without changing the DB for $name', async ({ username }) => {
      await seedAdminWithTokens();
      await createUser('cu', AdminRole.ADMIN, { deletedAt: new Date('2026-12-01T00:00:00Z') });
      const usersBefore = await prisma.adminUser.findMany({ orderBy: { username: 'asc' } });
      const tokensBefore = await prisma.refreshToken.findMany({ orderBy: { tokenHash: 'asc' } });

      const { code, out } = await cli(['reset-admin-password', username]);

      expect(code).toBe(1);
      expect(out.stderr()).toContain(`Không tìm thấy Admin ${username}`);
      expect(out.stdout()).toBe('');
      await expect(prisma.adminUser.findMany({ orderBy: { username: 'asc' } })).resolves.toEqual(
        usersBefore,
      );
      await expect(
        prisma.refreshToken.findMany({ orderBy: { tokenHash: 'asc' } }),
      ).resolves.toEqual(tokensBefore);
      await expect(
        prisma.auditLog.count({ where: { action: 'ADMIN_PASSWORD_RESET' } }),
      ).resolves.toBe(0);
    });

    it('exits 1 with usage when the username argument is missing', async () => {
      await seedAdminWithTokens();

      const { code, out } = await cli(['reset-admin-password']);

      expect(code).toBe(1);
      expect(out.stderr()).toContain('Cách dùng');
      const admin = await prisma.adminUser.findFirstOrThrow({ where: { role: AdminRole.ADMIN } });
      expect(admin.mustChangePassword).toBe(false);
      await expect(
        prisma.auditLog.count({ where: { action: 'ADMIN_PASSWORD_RESET' } }),
      ).resolves.toBe(0);
    });
  });
});
