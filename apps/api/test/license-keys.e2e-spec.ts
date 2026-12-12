import { createPrivateKey } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_MESSAGES, type LicensePublicKey } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { generateKeys } from '../src/cli/generate-keys';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { rawPublicKeyBase64 } from '../src/modules/license/license-key';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';

const PUBLIC_KEY_URL = '/api/admin/settings/public-key';
const PAYLOAD = { v: 1, status: 'ACTIVE', customerCode: 'KH000001', note: 'Gia hạn tháng 12' };

/** Đặt lại biến môi trường về giá trị cũ (`undefined` thì xóa). */
function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

/** Khóa công khai (base64 32 byte thô) của file khóa bí mật `path`, tính độc lập với api. */
function publicKeyOfFile(path: string): string {
  return rawPublicKeyBase64(createPrivateKey(readFileSync(path)));
}

describe('License signing keys (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: AdminUser;
  let staff: AdminUser;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    [admin, staff] = await Promise.all([
      createAdminUser(prisma, { username: 'admin', role: AdminRole.ADMIN }),
      createAdminUser(prisma, { username: 'an' }),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  const bearer = (target: NestExpressApplication, user: AdminUser) =>
    `Bearer ${target.get(AccessTokenService).sign(user.id)}`;

  it('uses the temporary k1 key from the global setup, outside the repo', () => {
    const env = app.get<symbol, Env>(ENV);
    expect(env.LICENSE_ACTIVE_KID).toBe('k1');
    expect(env.LICENSE_PRIVATE_KEY_PATH).toBe(process.env.LICENSE_PRIVATE_KEY_PATH);
    expect(env.LICENSE_PRIVATE_KEY_PATH.startsWith(join(tmpdir(), 'license-e2e-keys-'))).toBe(true);
  });

  it('returns {kid, publicKey} of the key in use to ADMIN, without any private material (TCCN 3)', async () => {
    const auditBefore = await prisma.auditLog.count();

    const res = await request(app.getHttpServer())
      .get(PUBLIC_KEY_URL)
      .set('Authorization', bearer(app, admin));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      kid: 'k1',
      publicKey: publicKeyOfFile(process.env.LICENSE_PRIVATE_KEY_PATH!),
    });
    expect(Object.keys(res.body as object)).toEqual(['kid', 'publicKey']);
    const body = res.body as LicensePublicKey;
    expect(body.publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(body.publicKey, 'base64')).toHaveLength(32);
    expect(res.text).not.toContain('PRIVATE');
    expect(res.text).not.toContain('"d"');
    // Chỉ đọc: không ghi nhật ký.
    expect(await prisma.auditLog.count()).toBe(auditBefore);
  });

  it('answers STAFF with 403 FORBIDDEN and no token with 401 UNAUTHORIZED (TCCN 6)', async () => {
    const auditBefore = await prisma.auditLog.count();

    const asStaff = await request(app.getHttpServer())
      .get(PUBLIC_KEY_URL)
      .set('Authorization', bearer(app, staff));
    const anonymous = await request(app.getHttpServer()).get(PUBLIC_KEY_URL);

    expect({ status: asStaff.status, body: asStaff.body as unknown }).toEqual({
      status: 403,
      body: { error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} } },
    });
    expect({ status: anonymous.status, body: anonymous.body as unknown }).toEqual({
      status: 401,
      body: { error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} } },
    });
    expect(await prisma.auditLog.count()).toBe(auditBefore);
  });

  it('signs envelopes that verify with the public key served to the admin (TCCN 2)', async () => {
    const res = await request(app.getHttpServer())
      .get(PUBLIC_KEY_URL)
      .set('Authorization', bearer(app, admin));
    const { kid, publicKey } = res.body as LicensePublicKey;

    const envelope = app.get(LicenseSigner).sign(PAYLOAD);

    expect(envelope.kid).toBe(kid);
    expect(decodeLicense(envelope)).toEqual(PAYLOAD);
    expect(verifyEnvelope(envelope, { [kid]: publicKey })).toBe(true);
    expect(verifyEnvelope({ ...envelope, kid: 'k2' }, { [kid]: publicKey })).toBe(false);
  });

  it('rotates to the backup key k2 while envelopes signed with k1 still verify (TCCN 5)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'license-e2e-k2-'));
    const original = {
      path: process.env.LICENSE_PRIVATE_KEY_PATH,
      kid: process.env.LICENSE_ACTIVE_KID,
    };
    let app2: NestExpressApplication | undefined;
    try {
      const k2Path = join(dir, 'license_ed25519_k2.pem');
      const log = jest.fn();
      const error = jest.fn();
      expect(generateKeys(['--kid', 'k2', '--out', k2Path], { env: {}, out: { log, error } })).toBe(
        0,
      );
      expect(error).not.toHaveBeenCalled();
      const stdout = log.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');
      expect(stdout).toMatch(/^kid: k2$/m);
      const printedK2 = /^publicKey: (\S+)$/m.exec(stdout)?.[1];
      expect(printedK2).toMatch(/^[A-Za-z0-9+/]{43}=$/);

      // ENV đọc process.env khi app được dựng.
      process.env.LICENSE_PRIVATE_KEY_PATH = k2Path;
      process.env.LICENSE_ACTIVE_KID = 'k2';
      try {
        app2 = await createTestApp();
      } finally {
        restoreEnv('LICENSE_PRIVATE_KEY_PATH', original.path);
        restoreEnv('LICENSE_ACTIVE_KID', original.kid);
      }

      const k1 = (
        await request(app.getHttpServer())
          .get(PUBLIC_KEY_URL)
          .set('Authorization', bearer(app, admin))
      ).body as LicensePublicKey;
      const res = await request(app2.getHttpServer())
        .get(PUBLIC_KEY_URL)
        .set('Authorization', bearer(app2, admin));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ kid: 'k2', publicKey: printedK2 });
      expect(printedK2).not.toBe(k1.publicKey);

      const embedded = { k1: k1.publicKey, k2: printedK2! };
      const signedWithK1 = app.get(LicenseSigner).sign(PAYLOAD);
      const signedWithK2 = app2.get(LicenseSigner).sign({ ...PAYLOAD, status: 'TRIAL' });

      expect(signedWithK1.kid).toBe('k1');
      expect(signedWithK2.kid).toBe('k2');
      expect(decodeLicense(signedWithK2)).toEqual({ ...PAYLOAD, status: 'TRIAL' });
      expect(verifyEnvelope(signedWithK2, embedded)).toBe(true);
      expect(verifyEnvelope(signedWithK1, embedded)).toBe(true);
      expect(verifyEnvelope({ ...signedWithK2, kid: 'k1' }, embedded)).toBe(false);
      expect(verifyEnvelope(signedWithK2, { k1: k1.publicKey })).toBe(false);
    } finally {
      await app2?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
