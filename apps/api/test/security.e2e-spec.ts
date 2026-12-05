import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { createTestApp } from './support/create-test-app';

describe('CORS, helmet, cookies (e2e)', () => {
  let app: NestExpressApplication;
  let adminOrigin: string;

  beforeAll(async () => {
    app = await createTestApp();
    adminOrigin = app.get<symbol, Env>(ENV).ADMIN_ORIGIN;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('CORS', () => {
    it('allows ADMIN_ORIGIN with credentials', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', adminOrigin)
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBe(adminOrigin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not allow another origin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', 'https://evil.example')
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('answers a preflight only for ADMIN_ORIGIN', async () => {
      const allowed = await request(app.getHttpServer())
        .options('/api/test-probe/echo')
        .set('Origin', adminOrigin)
        .set('Access-Control-Request-Method', 'POST')
        .expect(204);
      expect(allowed.headers['access-control-allow-origin']).toBe(adminOrigin);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const denied = await request(app.getHttpServer())
        .options('/api/test-probe/echo')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  it('sends helmet headers and hides x-powered-by', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('sends helmet headers on error responses too', async () => {
    const res = await request(app.getHttpServer()).get('/api/khong-co').expect(404);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('parses request cookies', async () => {
    await request(app.getHttpServer())
      .get('/api/test-probe/cookies')
      .set('Cookie', 'a=1')
      .expect(200)
      .expect({ a: '1' });
  });
});
