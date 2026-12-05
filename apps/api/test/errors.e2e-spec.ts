import { ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './support/create-test-app';

/** Kiểm tra thân phản hồi đúng `{ error: { code, message, details } }` và không có khóa thừa. */
function expectErrorShape(body: unknown, code: string): void {
  expect(body).toEqual({
    error: { code, message: expect.any(String), details: expect.any(Object) },
  });
  const { error } = body as { error: { message: string; details: unknown } };
  expect(error.message.trim()).not.toBe('');
  expect(Array.isArray(error.details)).toBe(false);
}

describe('Error format (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 400 VALIDATION_ERROR listing both invalid fields in Vietnamese', async () => {
    const res = await http
      .post('/api/test-probe/validate')
      .send({ name: '', age: -1 })
      .expect(400)
      .expect('Content-Type', /application\/json/);

    expectErrorShape(res.body, 'VALIDATION_ERROR');
    expect(res.body.error.message).toBe('Dữ liệu không hợp lệ.');
    const fields = res.body.error.details.fields as { field: string; message: string }[];
    expect(fields.map((f) => f.field)).toEqual(['name', 'age']);
    for (const { message } of fields) {
      expect(message).toMatch(/^Quá nhỏ/);
      expect(message).not.toMatch(/too small|expected/i);
    }
  });

  it('passes a valid body through the Zod pipe', async () => {
    await http
      .post('/api/test-probe/validate')
      .send({ name: 'An', age: 3, extra: true })
      .expect(200)
      .expect({ name: 'An', age: 3 });
  });

  it('returns 400 BAD_REQUEST for broken JSON', async () => {
    const res = await http
      .post('/api/test-probe/echo')
      .set('Content-Type', 'application/json')
      .send('{"a":')
      .expect(400);

    expectErrorShape(res.body, 'BAD_REQUEST');
    expect(res.body.error).toEqual({
      code: 'BAD_REQUEST',
      message: ERROR_MESSAGES.BAD_REQUEST,
      details: {},
    });
  });

  it('returns 413 PAYLOAD_TOO_LARGE for a body over the parser limit', async () => {
    const res = await http
      .post('/api/test-probe/echo')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'x'.repeat(200 * 1024) }))
      .expect(413);

    expect(res.body).toEqual({
      error: { code: 'PAYLOAD_TOO_LARGE', message: ERROR_MESSAGES.PAYLOAD_TOO_LARGE, details: {} },
    });
  });

  it('returns 404 NOT_FOUND for an unknown route', async () => {
    const res = await http.get('/api/khong-co').expect(404);

    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} },
    });
    expect(res.text).not.toContain('Cannot GET');
  });

  it('returns a generic 500 INTERNAL_ERROR for an unexpected error, hiding its message', async () => {
    const res = await http.get('/api/test-probe/boom').expect(500);

    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR, details: {} },
    });
    expect(res.text).not.toContain('chi tiết nội bộ');
    expect(res.text).not.toContain('Error');
  });

  it('returns 403 FORBIDDEN in Vietnamese for a Nest HttpException, hiding its English text', async () => {
    const res = await http.get('/api/test-probe/forbidden').expect(403);

    expect(res.body).toEqual({
      error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
    });
    expect(res.text).not.toContain('English text');
  });

  it('returns AppException status, code, message and details', async () => {
    const res = await http.get('/api/test-probe/conflict').expect(409);

    expect(res.body).toEqual({
      error: { code: 'CONFLICT', message: ERROR_MESSAGES.CONFLICT, details: { id: 'x' } },
    });
  });
});
