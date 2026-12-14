import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuditAction,
  AuditEntityType,
  ERROR_MESSAGES,
  LOGO_MAX_BYTES,
  SMTP_PASSWORD_MASK,
  SMTP_PASSWORD_REENTER_MESSAGE,
  type CompanySettings,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../src/modules/settings/defaults';
import { decryptSecret } from '../src/modules/settings/secret-box';
import banksJson from '../src/modules/vietqr/banks.json';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';

const BASE = '/api/admin/settings';
const PUBLIC_URL = `${BASE}/public`;
const LOGO_URL = `${BASE}/company/logo`;
const BANKS_URL = '/api/admin/banks';
const GROUPS = ['company', 'bank', 'license', 'smtp'] as const;

const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const FORBIDDEN = {
  error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
};
const NOT_FOUND = {
  error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
};

const COMPANY = {
  name: 'Công ty ABC',
  address: '1 Lê Lợi, Q.1',
  phone: '028 1234 5678',
  zalo: '0901',
};
const BANK = { bin: '970436', accountNo: '0123456789', accountName: 'CONG TY ABC' };
const LICENSE = {
  warnDays: 5,
  trialDays: 7,
  offlineGraceHours: 48,
  heartbeatIntervalMinutes: 3,
  sessionPolicy: 'REJECT_NEW',
  defaultMaxDevices: 2,
  requireReceiptImage: true,
  transferCodePrefix: 'GH',
};
const SMTP = {
  host: 'smtp.example.com',
  port: 465,
  user: 'mailer',
  pass: 'Smtp-Secret-1',
  from: 'noreply@example.com',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Ảnh PNG giả (đúng magic bytes) dài `size` byte, nội dung khác nhau theo `seed`. */
function png(size: number, seed = 1): Buffer {
  const data = Buffer.alloc(size, seed);
  PNG_SIGNATURE.copy(data);
  return data;
}

function jpeg(size: number): Buffer {
  const data = Buffer.alloc(size, 7);
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]).copy(data);
  return data;
}

/** Mọi file dưới `dir`, đường dẫn tương đối, đã sắp xếp. */
async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
}

describe('Settings API (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let encKey: Buffer;
  let uploadDir: string;
  let admin: AdminUser;
  let adminToken: string;
  let staffToken: string;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-settings-e2e-'));
    // ENV đọc process.env khi app được dựng, nên phải đặt trước createTestApp.
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    encKey = Buffer.from(app.get<symbol, Env>(ENV).SETTINGS_ENC_KEY, 'base64');
    expect(app.get<symbol, Env>(ENV).UPLOAD_DIR).toBe(uploadDir);

    const tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, { username: 'admin', role: AdminRole.ADMIN });
    const staff = await createAdminUser(prisma, { username: 'an' });
    adminToken = tokens.sign(admin.id);
    staffToken = tokens.sign(staff.id);
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
  });

  beforeEach(async () => {
    await prisma.setting.deleteMany();
    await prisma.auditLog.deleteMany();
    await rm(join(uploadDir, 'logos'), { recursive: true, force: true });
  });

  const server = () => app.getHttpServer();
  const auth = (token: string) => `Bearer ${token}`;
  const get = (url: string, token = adminToken) =>
    request(server()).get(url).set('Authorization', auth(token));
  const put = (url: string, body: object, token = adminToken) =>
    request(server()).put(url).set('Authorization', auth(token)).send(body);
  const uploadLogo = (data: Buffer, filename: string, contentType: string) =>
    request(server())
      .post(LOGO_URL)
      .set('Authorization', auth(adminToken))
      .attach('file', data, { filename, contentType });

  async function storedValue(group: string): Promise<Record<string, unknown> | undefined> {
    const row = await prisma.setting.findUnique({ where: { key: group } });
    return row?.value as Record<string, unknown> | undefined;
  }

  function settingsAudits() {
    return prisma.auditLog.findMany({
      where: { action: AuditAction.SETTINGS_UPDATE },
      orderBy: { id: 'asc' },
    });
  }

  describe('reading', () => {
    it.each(GROUPS)('returns the defaults of %s when nothing is stored', async (group) => {
      const res = await get(`${BASE}/${group}`).expect(200);
      expect(res.body).toEqual(SETTING_DEFAULTS[group]);
    });

    it('returns an empty SMTP password when none is stored', async () => {
      const res = await get(`${BASE}/smtp`).expect(200);
      expect(res.body.pass).toBe('');
    });

    it('does not write anything when reading', async () => {
      for (const group of GROUPS) {
        await get(`${BASE}/${group}`).expect(200);
      }
      await get(PUBLIC_URL).expect(200);
      expect(await prisma.setting.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);
    });
  });

  describe('writing', () => {
    it('saves license settings, returns them, and records the admin as the editor', async () => {
      const res = await put(`${BASE}/license`, LICENSE).expect(200);
      expect(res.body).toEqual(LICENSE);

      await get(`${BASE}/license`)
        .expect(200)
        .expect((r) => expect(r.body).toEqual(LICENSE));
      const row = await prisma.setting.findUnique({ where: { key: 'license' } });
      expect(row?.updatedById).toBe(admin.id);
      expect(row?.value).toEqual(LICENSE);
    });

    it('trims and uppercases on save', async () => {
      const res = await put(`${BASE}/license`, {
        ...LICENSE,
        transferCodePrefix: ' gh ',
      }).expect(200);
      expect(res.body.transferCodePrefix).toBe('GH');

      const company = await put(`${BASE}/company`, { ...COMPANY, name: '  Công ty ABC  ' }).expect(
        200,
      );
      expect(company.body.name).toBe('Công ty ABC');
    });

    it('saves company, bank and SMTP settings', async () => {
      await put(`${BASE}/company`, COMPANY)
        .expect(200)
        .expect((r) => expect(r.body).toEqual({ ...COMPANY, logoKey: null }));
      await put(`${BASE}/bank`, BANK)
        .expect(200)
        .expect((r) => expect(r.body).toEqual({ ...BANK, bankName: 'Vietcombank' }));
      await put(`${BASE}/smtp`, { ...SMTP, pass: '' })
        .expect(200)
        .expect((r) => expect(r.body).toEqual({ ...SMTP, pass: '' }));
    });

    it('updates the editor on every save', async () => {
      const other = await createAdminUser(prisma, { username: 'admin2', role: AdminRole.ADMIN });
      await put(`${BASE}/license`, LICENSE).expect(200);
      await put(`${BASE}/license`, LICENSE, app.get(AccessTokenService).sign(other.id)).expect(200);

      const row = await prisma.setting.findUnique({ where: { key: 'license' } });
      expect(row?.updatedById).toBe(other.id);
    });

    it.each([
      ['license', 'a negative warnDays', { ...LICENSE, warnDays: -1 }, ['warnDays']],
      ['license', 'warnDays 31', { ...LICENSE, warnDays: 31 }, ['warnDays']],
      ['license', 'a missing field', { ...LICENSE, trialDays: undefined }, ['trialDays']],
      [
        'license',
        'an unknown session policy',
        { ...LICENSE, sessionPolicy: 'X' },
        ['sessionPolicy'],
      ],
      ['company', 'an empty name', { ...COMPANY, name: '' }, ['name']],
      ['smtp', 'port 0', { ...SMTP, port: 0 }, ['port']],
      ['bank', 'a 5-digit BIN', { ...BANK, bin: '97043' }, ['bin']],
    ])('rejects %s with %s (400 on the field)', async (group, _name, body, fields) => {
      const res = await put(`${BASE}/${group}`, body).expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
      expect(res.body.error.details.fields.map((f: { field: string }) => f.field)).toEqual(fields);
      expect(await prisma.setting.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it('reports Vietnamese messages from the shared schema', async () => {
      const res = await put(`${BASE}/license`, { ...LICENSE, warnDays: 31 }).expect(400);
      expect(res.body.error.details.fields).toEqual([
        { field: 'warnDays', message: 'Số ngày cảnh báo trước hạn phải là số nguyên từ 0 đến 30.' },
      ]);
    });

    it('rejects an unknown BIN on the bin field', async () => {
      const res = await put(`${BASE}/bank`, { ...BANK, bin: '999999' }).expect(400);

      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: ERROR_MESSAGES.VALIDATION_ERROR,
          details: { fields: [{ field: 'bin', message: 'Ngân hàng không có trong danh sách.' }] },
        },
      });
      expect(await storedValue('bank')).toBeUndefined();
    });

    it('takes the bank name from the list, not from the body', async () => {
      const res = await put(`${BASE}/bank`, { ...BANK, bankName: 'X' }).expect(200);

      expect(res.body.bankName).toBe('Vietcombank');
      expect((await storedValue('bank'))?.bankName).toBe('Vietcombank');
    });

    it('ignores logoKey in the company body', async () => {
      const uploaded = await uploadLogo(png(100), 'logo.png', 'image/png').expect(200);
      const logoKey = (uploaded.body as CompanySettings).logoKey;

      const res = await put(`${BASE}/company`, { ...COMPANY, logoKey: 'hack' }).expect(200);

      expect(res.body).toEqual({ ...COMPANY, logoKey });
      expect((await storedValue('company'))?.logoKey).toBe(logoKey);
    });

    // Nhóm `app` có route riêng từ Story 3.4 (app-versions.e2e-spec.ts).
    it.each(['foo'])('has no route for the group %s', async (group) => {
      await get(`${BASE}/${group}`).expect(404, NOT_FOUND);
      await put(`${BASE}/${group}`, { latestVersion: '1.0.0' }).expect(404, NOT_FOUND);
      expect(await prisma.setting.count()).toBe(0);
    });
  });

  describe('SMTP password', () => {
    it('encrypts a new password and only ever returns the mask', async () => {
      const res = await put(`${BASE}/smtp`, SMTP).expect(200);
      expect(res.body).toEqual({ ...SMTP, pass: SMTP_PASSWORD_MASK });
      await get(`${BASE}/smtp`)
        .expect(200)
        .expect((r) => expect(r.body.pass).toBe(SMTP_PASSWORD_MASK));

      const stored = (await storedValue('smtp'))?.pass as string;
      const [iv, tag, ciphertext] = stored.split(':');
      expect(stored.split(':')).toHaveLength(3);
      expect(Buffer.from(iv!, 'base64')).toHaveLength(12);
      expect(Buffer.from(tag!, 'base64')).toHaveLength(16);
      expect(ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/);
      expect(stored).not.toContain(SMTP.pass);
      expect(decryptSecret(stored, encKey)).toBe(SMTP.pass);
      expect(JSON.stringify(res.body)).not.toContain(stored);
    });

    it('produces a different ciphertext each time the same password is saved', async () => {
      await put(`${BASE}/smtp`, SMTP).expect(200);
      const first = (await storedValue('smtp'))?.pass;
      await put(`${BASE}/smtp`, SMTP).expect(200);
      const second = (await storedValue('smtp'))?.pass as string;

      expect(second).not.toBe(first);
      expect(decryptSecret(second, encKey)).toBe(SMTP.pass);
    });

    it('keeps the stored password for the mask and clears it for an empty string', async () => {
      await put(`${BASE}/smtp`, SMTP).expect(200);
      const stored = (await storedValue('smtp'))?.pass;

      await put(`${BASE}/smtp`, { ...SMTP, port: 587, pass: SMTP_PASSWORD_MASK })
        .expect(200)
        .expect((r) => expect(r.body.pass).toBe(SMTP_PASSWORD_MASK));
      expect(await storedValue('smtp')).toMatchObject({ port: 587, pass: stored });

      // Story 7.2 (TCCN 11): đổi máy chủ mà vẫn gửi mặt nạ thì phải nhập lại mật khẩu.
      await put(`${BASE}/smtp`, { ...SMTP, host: 'smtp2.example.com', pass: SMTP_PASSWORD_MASK })
        .expect(400)
        .expect((r) =>
          expect(r.body.error.details).toEqual({
            fields: [{ field: 'pass', message: SMTP_PASSWORD_REENTER_MESSAGE }],
          }),
        );
      expect(await storedValue('smtp')).toMatchObject({ host: SMTP.host, pass: stored });

      await put(`${BASE}/smtp`, { ...SMTP, pass: '' })
        .expect(200)
        .expect((r) => expect(r.body.pass).toBe(''));
      expect((await storedValue('smtp'))?.pass).toBe('');
      await get(`${BASE}/smtp`)
        .expect(200)
        .expect((r) => expect(r.body.pass).toBe(''));
    });
  });

  describe('public settings', () => {
    it.each([
      ['STAFF', () => staffToken],
      ['ADMIN', () => adminToken],
    ])('gives %s exactly the company and warnDays', async (_role, token) => {
      await put(`${BASE}/company`, COMPANY).expect(200);
      await put(`${BASE}/license`, LICENSE).expect(200);
      await put(`${BASE}/smtp`, SMTP).expect(200);

      const res = await get(PUBLIC_URL, token()).expect(200);

      expect(res.body).toStrictEqual({
        company: { ...COMPANY, logoKey: null },
        license: { warnDays: LICENSE.warnDays },
      });
    });

    it('returns the defaults when nothing is stored', async () => {
      const res = await get(PUBLIC_URL, staffToken).expect(200);
      expect(res.body).toStrictEqual({
        company: SETTING_DEFAULTS.company,
        license: { warnDays: 2 },
      });
    });
  });

  describe('banks', () => {
    it('lists the banks of banks.json', async () => {
      const res = await get(BANKS_URL).expect(200);
      expect(res.body).toEqual(banksJson);
      expect(res.body).toContainEqual({
        bin: '970436',
        shortName: 'Vietcombank',
        name: 'Ngân hàng TMCP Ngoại Thương Việt Nam',
      });
    });
  });

  describe('company logo', () => {
    it.each([
      ['a PNG', png(2048), 'logo.png', 'image/png', 'png'],
      ['a JPEG', jpeg(4096), 'logo.jpeg', 'image/jpeg', 'jpg'],
      ['a PNG of exactly 1 MB', png(LOGO_MAX_BYTES), 'big.png', 'image/png', 'png'],
    ])('stores %s and serves the same bytes', async (_name, data, filename, type, ext) => {
      const res = await uploadLogo(data, filename, type).expect(200);

      const body = res.body as CompanySettings;
      expect(body).toEqual({ ...SETTING_DEFAULTS.company, logoKey: expect.any(String) });
      expect(body.logoKey).toMatch(
        new RegExp(
          `^logos/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.${ext}$`,
        ),
      );
      expect(await readFile(join(uploadDir, body.logoKey!))).toEqual(data);
      expect(await listFiles(uploadDir)).toEqual([body.logoKey]);

      const logo = await get(LOGO_URL).buffer(true).expect(200);
      expect(logo.headers['content-type']).toBe(type);
      expect(logo.headers['cache-control']).toBe('no-store');
      expect(Buffer.compare(logo.body as Buffer, data)).toBe(0);
    });

    it('detects the type from the bytes, not from the name or Content-Type', async () => {
      const res = await uploadLogo(jpeg(100), 'logo.png', 'image/png').expect(200);
      expect(res.body.logoKey).toMatch(/\.jpg$/);
      await get(LOGO_URL).expect(200).expect('Content-Type', 'image/jpeg');
    });

    it('deletes the previous logo from disk', async () => {
      const first = (await uploadLogo(png(100, 1), 'a.png', 'image/png').expect(200))
        .body as CompanySettings;
      const second = (await uploadLogo(png(200, 2), 'b.png', 'image/png').expect(200))
        .body as CompanySettings;

      expect(second.logoKey).not.toBe(first.logoKey);
      expect(await listFiles(uploadDir)).toEqual([second.logoKey]);
      const logo = await get(LOGO_URL).buffer(true).expect(200);
      expect(Buffer.compare(logo.body as Buffer, png(200, 2))).toBe(0);
    });

    it('keeps the other company fields', async () => {
      await put(`${BASE}/company`, COMPANY).expect(200);
      const res = await uploadLogo(png(100), 'logo.png', 'image/png').expect(200);
      expect(res.body).toEqual({ ...COMPANY, logoKey: expect.stringMatching(/^logos\//) });
    });

    describe('rejected uploads', () => {
      let logoKey: string;

      beforeEach(async () => {
        logoKey = (
          (await uploadLogo(png(100), 'logo.png', 'image/png').expect(200)).body as CompanySettings
        ).logoKey!;
        await prisma.auditLog.deleteMany();
      });

      afterEach(async () => {
        // logoKey không đổi, không có file mới, không có nhật ký.
        expect((await storedValue('company'))?.logoKey).toBe(logoKey);
        expect(await listFiles(uploadDir)).toEqual([logoKey]);
        expect(await prisma.auditLog.count()).toBe(0);
      });

      it('rejects a file over 1 MB with 413', async () => {
        const res = await uploadLogo(png(LOGO_MAX_BYTES + 1), 'big.png', 'image/png').expect(413);
        expect(res.body).toEqual({
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: ERROR_MESSAGES.PAYLOAD_TOO_LARGE,
            details: {},
          },
        });
      });

      it.each([
        ['text', Buffer.from('hello, not an image')],
        ['a GIF', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00', 'latin1')],
        ['a WebP image', Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x00\x00\x00\x00', 'latin1')],
      ])('rejects %s named logo.png with type image/png on the file field', async (_name, data) => {
        const res = await uploadLogo(data, 'logo.png', 'image/png').expect(400);
        expect(res.body.error).toEqual({
          code: 'VALIDATION_ERROR',
          message: ERROR_MESSAGES.VALIDATION_ERROR,
          details: { fields: [{ field: 'file', message: 'Logo phải là ảnh PNG hoặc JPEG.' }] },
        });
      });

      it.each([
        [
          'a multipart body without a file',
          () =>
            request(server()).post(LOGO_URL).set('Authorization', auth(adminToken)).field('x', '1'),
        ],
        [
          'a JSON body',
          () => request(server()).post(LOGO_URL).set('Authorization', auth(adminToken)).send({}),
        ],
      ])('rejects %s on the file field', async (_name, send) => {
        const res = await send().expect(400);
        expect(res.body.error).toEqual({
          code: 'VALIDATION_ERROR',
          message: ERROR_MESSAGES.VALIDATION_ERROR,
          details: { fields: [{ field: 'file', message: 'Chọn file ảnh logo.' }] },
        });
      });
    });

    it('is 404 when there is no logo', async () => {
      await get(LOGO_URL).expect(404, NOT_FOUND);
      await put(`${BASE}/company`, COMPANY).expect(200);
      await get(LOGO_URL).expect(404, NOT_FOUND);
    });

    it('is 404 when the logo file is gone', async () => {
      const res = await uploadLogo(png(100), 'logo.png', 'image/png').expect(200);
      await rm(join(uploadDir, (res.body as CompanySettings).logoKey!));

      await get(LOGO_URL).expect(404, NOT_FOUND);
    });
  });

  describe('audit', () => {
    it.each([
      ['company', COMPANY, { ...COMPANY, logoKey: null }],
      ['bank', { ...BANK, bankName: 'X' }, { ...BANK, bankName: 'Vietcombank' }],
      ['license', LICENSE, LICENSE],
    ] as const)(
      'writes one SETTINGS_UPDATE row with the whole %s group',
      async (group, body, after) => {
        await put(`${BASE}/${group}`, body).expect(200);
        await put(`${BASE}/${group}`, body).expect(200);

        const rows = await settingsAudits();
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
          action: AuditAction.SETTINGS_UPDATE,
          entityType: AuditEntityType.SETTING,
          entityId: group,
          actorId: admin.id,
          actorRole: AdminRole.ADMIN,
          before: SETTING_DEFAULTS[group],
          after,
        });
        expect(rows[1]).toMatchObject({ before: after, after });
      },
    );

    it('redacts the SMTP password and never stores the secret or the ciphertext', async () => {
      await put(`${BASE}/smtp`, SMTP).expect(200);
      const ciphertext = (await storedValue('smtp'))?.pass as string;
      await put(`${BASE}/smtp`, { ...SMTP, pass: SMTP_PASSWORD_MASK }).expect(200);

      const rows = await settingsAudits();
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        entityType: AuditEntityType.SETTING,
        entityId: 'smtp',
        before: { ...SETTING_DEFAULTS.smtp, pass: '[REDACTED]' },
        after: { ...SMTP, pass: '[REDACTED]' },
      });
      expect(rows[1]).toMatchObject({
        before: { ...SMTP, pass: '[REDACTED]' },
        after: { ...SMTP, pass: '[REDACTED]' },
      });
      for (const row of rows) {
        const json = JSON.stringify(row, (_key, value: unknown) =>
          typeof value === 'bigint' ? value.toString() : value,
        );
        expect(json).not.toContain(SMTP.pass);
        expect(json).not.toContain(ciphertext);
        expect(json).not.toContain(ciphertext.split(':')[2]);
      }
    });

    it('writes one row per logo upload with the whole company group', async () => {
      await put(`${BASE}/company`, COMPANY).expect(200);
      await prisma.auditLog.deleteMany();

      const first = (await uploadLogo(png(100), 'a.png', 'image/png').expect(200))
        .body as CompanySettings;
      const second = (await uploadLogo(jpeg(100), 'b.jpg', 'image/jpeg').expect(200))
        .body as CompanySettings;

      const rows = await settingsAudits();
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        entityId: 'company',
        actorId: admin.id,
        before: { ...COMPANY, logoKey: null },
        after: { ...COMPANY, logoKey: first.logoKey },
      });
      expect(rows[1]).toMatchObject({
        before: { ...COMPANY, logoKey: first.logoKey },
        after: { ...COMPANY, logoKey: second.logoKey },
      });
    });

    it('writes nothing for a rejected request', async () => {
      await put(`${BASE}/license`, { ...LICENSE, warnDays: 99 }).expect(400);
      await put(`${BASE}/bank`, { ...BANK, bin: '999999' }).expect(400);
      await uploadLogo(Buffer.from('text'), 'logo.png', 'image/png').expect(400);
      await put(`${BASE}/license`, LICENSE, staffToken).expect(403);

      expect(await prisma.auditLog.count()).toBe(0);
    });
  });

  describe('access', () => {
    const ADMIN_ROUTES: [string, string][] = [
      ...GROUPS.flatMap((group): [string, string][] => [
        ['get', `${BASE}/${group}`],
        ['put', `${BASE}/${group}`],
      ]),
      ['post', LOGO_URL],
      ['get', LOGO_URL],
      ['get', BANKS_URL],
    ];

    function send(method: string, url: string, token?: string) {
      const req =
        method === 'put'
          ? request(server()).put(url).send({})
          : method === 'post'
            ? request(server()).post(url).attach('file', png(100), 'logo.png')
            : request(server()).get(url);
      return token ? req.set('Authorization', auth(token)) : req;
    }

    it.each(ADMIN_ROUTES)('forbids STAFF to %s %s', async (method, url) => {
      await send(method, url, staffToken).expect(403, FORBIDDEN);
    });

    it.each([...ADMIN_ROUTES, ['get', PUBLIC_URL]])(
      'requires a token to %s %s',
      async (method, url) => {
        await send(method, url).expect(401, UNAUTHORIZED);
      },
    );

    it('leaves no file and no change behind for a forbidden upload', async () => {
      await send('post', LOGO_URL, staffToken).expect(403);
      expect(await listFiles(uploadDir)).toEqual([]);
      expect(await prisma.setting.count()).toBe(0);
    });
  });
});
