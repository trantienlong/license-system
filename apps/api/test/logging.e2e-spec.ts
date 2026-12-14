import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { CaptureStream, waitForLine } from './support/capture-stream';
import { createTestApp } from './support/create-test-app';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('JSON request logging (e2e)', () => {
  const stream = new CaptureStream();
  let app: NestExpressApplication;
  let previousLogLevel: string | undefined;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này cần log ở mức info.
    previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'info';
    try {
      app = await createTestApp({ logDestination: stream });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('writes JSON lines with a requestId and never logs body or secret headers', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/test-probe/echo')
      .set('Authorization', 'Bearer auth-SECRET-3')
      .set('Cookie', 'r=cookie-SECRET-4')
      .set('Referer', 'http://localhost:5173/reset-password?token=referer-SECRET-6')
      .send({ password: 'pw-SECRET-1', token: 'tok-SECRET-2' })
      .expect(200)
      .expect({ ok: true });

    const requestId = res.headers['x-request-id'];
    expect(requestId).toMatch(UUID);

    const line = await waitForLine(stream, (l) => l.requestId === requestId);
    expect(line).toMatchObject({
      level: 30,
      msg: 'request completed',
      req: { method: 'POST', url: '/api/test-probe/echo' },
      res: { statusCode: 200 },
    });
    const headers = (line.req as { headers: Record<string, string> }).headers;
    expect(headers.authorization).toBe('[REDACTED]');
    expect(headers.cookie).toBe('[REDACTED]');
    expect(headers.referer).toBe('[REDACTED]');

    // Mọi dòng là JSON hợp lệ (lines() dùng JSON.parse), kể cả log khởi động của Nest.
    const lines = stream.lines();
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.some((l) => l.context === 'NestApplication')).toBe(true);
    for (const raw of stream.rawLines()) {
      expect(raw).not.toContain('SECRET');
    }
  });

  it('generates its own request id and ignores the one sent by the client', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .set('X-Request-Id', 'client-chosen-id')
      .expect(200);

    const requestId = res.headers['x-request-id'];
    expect(requestId).toMatch(UUID);
    await waitForLine(stream, (l) => l.requestId === requestId);
    expect(stream.rawLines().some((raw) => raw.includes('"requestId":"client-chosen-id"'))).toBe(
      false,
    );
  });

  it('redacts set-cookie on the response log', async () => {
    const res = await request(app.getHttpServer()).get('/api/test-probe/set-cookie').expect(200);
    expect(res.headers['set-cookie']).toEqual([expect.stringContaining('setcookie-SECRET-5')]);

    const line = await waitForLine(stream, (l) => l.requestId === res.headers['x-request-id']);
    const headers = (line.res as { headers: Record<string, unknown> }).headers;
    expect(headers['set-cookie']).toBe('[REDACTED]');
    for (const raw of stream.rawLines()) {
      expect(raw).not.toContain('SECRET');
    }
  });

  // Story 7.2: body parser chạy sau pino-http (LoggingModule), nên request bị body parser từ chối
  // cũng có X-Request-Id và một dòng log.
  it.each([
    ['malformed JSON', '{"name":', 400, 'BAD_REQUEST'],
    [
      'a JSON body over 100 kb',
      JSON.stringify({ name: 'x'.repeat(110 * 1024) }),
      413,
      'PAYLOAD_TOO_LARGE',
    ],
  ])('logs %s rejected by the body parser with a request id', async (_name, body, status, code) => {
    const res = await request(app.getHttpServer())
      .post('/api/test-probe/validate')
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(status);

    expect((res.body as { error: { code: string } }).error.code).toBe(code);
    const requestId = res.headers['x-request-id'];
    expect(requestId).toMatch(UUID);
    const line = await waitForLine(stream, (l) => l.requestId === requestId && l.res !== undefined);
    expect(line).toMatchObject({
      msg: 'request completed',
      req: { method: 'POST', url: '/api/test-probe/validate' },
      res: { statusCode: status },
    });
  });

  // Story 7.2 (TCCN 9): log ghi IP client (hop cuối của X-Forwarded-For do proxy thêm, `trust
  // proxy` 1), không ghi địa chỉ socket của proxy và cổng.
  it('logs the client IP from X-Forwarded-For as remoteAddress, without remotePort', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .set('X-Forwarded-For', '198.51.100.7, 203.0.113.9')
      .expect(200);

    const line = await waitForLine(stream, (l) => l.requestId === res.headers['x-request-id']);
    const req = line.req as Record<string, unknown>;
    expect(req.remoteAddress).toBe('203.0.113.9');
    expect(req).not.toHaveProperty('remotePort');
  });

  it('logs the full IPv6 client address, not its /64 subnet', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .set('X-Forwarded-For', '2001:db8:1:2::a')
      .expect(200);

    const line = await waitForLine(stream, (l) => l.requestId === res.headers['x-request-id']);
    expect((line.req as Record<string, unknown>).remoteAddress).toBe('2001:db8:1:2::a');
  });

  it('logs an unexpected error at level error with requestId and stack', async () => {
    const res = await request(app.getHttpServer()).get('/api/test-probe/boom').expect(500);
    const requestId = res.headers['x-request-id'];
    expect(requestId).toMatch(UUID);

    const errorLine = await waitForLine(stream, (l) => l.requestId === requestId && l.level === 50);
    const err = errorLine.err as { message: string; stack: string };
    expect(err.message).toBe('chi tiết nội bộ');
    expect(err.stack).toContain('ProbeController.boom');
    expect(errorLine.context).toBe('AllExceptionsFilter');
  });
});
