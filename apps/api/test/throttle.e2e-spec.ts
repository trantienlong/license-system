import { ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './support/create-test-app';

const LIMIT = 300;
const IP_A = '203.0.113.1';
const IP_B = '203.0.113.2';

describe('Default throttler by real client IP (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
    // Lắng nghe một lần, để supertest không mở / đóng cổng cho từng request.
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  const health = (xff: string) =>
    request(app.getHttpServer()).get('/api/health').set('X-Forwarded-For', xff);
  const echo = (xff: string) =>
    request(app.getHttpServer()).post('/api/test-probe/echo').set('X-Forwarded-For', xff);

  it('limits IP A after 300 requests across routes, while IP B is still served, trusting only the last X-Forwarded-For hop', async () => {
    // 300 request đầu của IP A, chia giữa hai route: đếm chung một ngân sách theo IP.
    for (let i = 0; i < LIMIT; i++) {
      const res = await (i % 2 === 0 ? health(IP_A) : echo(IP_A));
      expect(res.status).toBe(200);
    }

    const limited = await health(IP_A).expect(429);
    expect(limited.body).toEqual({
      error: { code: 'RATE_LIMITED', message: ERROR_MESSAGES.RATE_LIMITED, details: {} },
    });
    expect(limited.headers['retry-after']).toBeDefined();

    await echo(IP_A).expect(429);
    await health(IP_B).expect(200).expect({ status: 'ok' });

    // Chỉ tin hop cuối (do proxy thêm). Client tự thêm IP giả ở đầu chuỗi: tracker vẫn là IP A
    // (hop cuối) nên vẫn bị chặn.
    await health(`203.0.113.9, ${IP_A}`).expect(429);
    // Ngược lại, giả IP A ở đầu không làm IP B bị chặn.
    await health(`${IP_A}, ${IP_B}`).expect(200);
  });
});
