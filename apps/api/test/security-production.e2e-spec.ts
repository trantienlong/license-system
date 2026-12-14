import { randomBytes } from 'node:crypto';
import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { AdminRole } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { clientLicenseCall, openClientSession } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { PROBE_MISSING_TABLE } from './support/probe.module';
import { createCustomer } from './support/sales-data';

/*
 * Story 7.2 (TCCN 3): api chạy với `NODE_ENV=production` (khóa JWT và khóa mã hóa cấu hình ngẫu
 * nhiên, khác giá trị mẫu của `.env.example`). Lỗi không lường trước và lỗi Prisma không lộ stack,
 * đường dẫn file, câu SQL hay tên bảng; JSON hỏng 400; body quá 100 kb 413; throttler mặc định 300
 * lượt / phút / IP và 30 lượt / phút / phiên của check, heartbeat.
 */

const ENV_KEYS = ['NODE_ENV', 'JWT_ACCESS_SECRET', 'SETTINGS_ENC_KEY'] as const;

/** Dấu hiệu chi tiết nội bộ không được có trong phản hồi lỗi. */
const LEAKS = [
  'stack',
  ' at ',
  '.ts',
  '.js',
  '/Users/',
  'node_modules',
  'SELECT',
  'relation',
  'Prisma',
  PROBE_MISSING_TABLE,
  'chi tiết nội bộ',
];

function expectNoLeak(text: string): void {
  for (const leak of LEAKS) {
    expect(text).not.toContain(leak);
  }
}

function internalError(): object {
  return {
    error: {
      code: ErrorCode.INTERNAL_ERROR,
      message: ERROR_MESSAGES[ErrorCode.INTERNAL_ERROR],
      details: {},
    },
  };
}

describe('Production error handling, body limit and throttling (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

  beforeAll(async () => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
    }
    // ENV đọc process.env khi app được dựng: đặt trước createTestApp.
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
    process.env.SETTINGS_ENC_KEY = randomBytes(32).toString('base64');
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  const http = () => request(app.getHttpServer());

  it('runs as production', () => {
    expect(process.env.NODE_ENV).toBe('production');
  });

  it('answers an unexpected error with 500 INTERNAL_ERROR without stack or file paths', async () => {
    const res = await http()
      .get('/api/test-probe/boom')
      .set('X-Forwarded-For', '192.0.2.10')
      .expect(500);

    expect(res.body).toEqual(internalError());
    expectNoLeak(res.text);
  });

  it('answers a Prisma error with 500 INTERNAL_ERROR without SQL or the table name', async () => {
    const res = await http()
      .get('/api/test-probe/db/missing-table')
      .set('X-Forwarded-For', '192.0.2.10')
      .expect(500);

    expect(res.body).toEqual(internalError());
    expectNoLeak(res.text);
  });

  it('answers malformed JSON with 400 without a stack', async () => {
    const res = await http()
      .post('/api/admin/auth/login')
      .set('X-Forwarded-For', '192.0.2.10')
      .set('Content-Type', 'application/json')
      .send('{"username": "an", "password":')
      .expect(400);

    expect(res.body).toEqual({
      error: {
        code: ErrorCode.BAD_REQUEST,
        message: ERROR_MESSAGES[ErrorCode.BAD_REQUEST],
        details: {},
      },
    });
    expectNoLeak(res.text);
  });

  it('answers a JSON body over 100 kb with 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await http()
      .post('/api/admin/auth/login')
      .set('X-Forwarded-For', '192.0.2.10')
      .send({ username: 'an', password: 'x'.repeat(101 * 1024) })
      .expect(413);

    expect(res.body).toEqual({
      error: {
        code: ErrorCode.PAYLOAD_TOO_LARGE,
        message: ERROR_MESSAGES[ErrorCode.PAYLOAD_TOO_LARGE],
        details: {},
      },
    });
  });

  it('answers the 301st admin request of an IP in a minute with 429 RATE_LIMITED', async () => {
    const admin = await createAdminUser(prisma, {
      username: 'prod.admin',
      role: AdminRole.ADMIN,
    });
    const token = app.get(AccessTokenService).sign(admin.id);
    const me = (ip: string) =>
      http()
        .get('/api/admin/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Forwarded-For', ip);

    for (let i = 0; i < 300; i++) {
      const res = await me('192.0.2.20');
      expect(res.status).toBe(200);
    }
    const limited = await me('192.0.2.20').expect(429);

    expect(limited.body).toEqual({
      error: {
        code: ErrorCode.RATE_LIMITED,
        message: ERROR_MESSAGES[ErrorCode.RATE_LIMITED],
        details: {},
      },
    });
    expect(limited.headers['retry-after']).toBeDefined();
    await me('192.0.2.21').expect(200);
  });

  it('answers the 31st check / heartbeat of a session in a minute with 429 RATE_LIMITED', async () => {
    const owner = await createAdminUser(prisma, { username: 'prod.staff' });
    const customer = await createCustomer(prisma, {
      ownerId: owner.id,
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
      firstActivatedAt: new Date(),
    });
    const opened = await openClientSession(prisma, { customerId: customer.id });

    for (let i = 0; i < 30; i++) {
      const res = await clientLicenseCall(app, i % 2 === 0 ? 'check' : 'heartbeat', opened);
      expect(res.status).toBe(200);
    }
    const limited = await clientLicenseCall(app, 'check', opened).expect(429);

    expect(limited.body).toEqual({
      error: {
        code: ErrorCode.RATE_LIMITED,
        message: ERROR_MESSAGES[ErrorCode.RATE_LIMITED],
        details: {},
      },
    });
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
