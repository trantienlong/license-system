import '../validation/zod-locale';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { AppException } from '../errors/app.exception';
import { AllExceptionsFilter, errorCodeForStatus } from './all-exceptions.filter';

interface FakeResponse {
  headersSent: boolean;
  status: jest.Mock;
  json: jest.Mock;
  end: jest.Mock;
}

function setup(headersSent = false) {
  const res: FakeResponse = {
    headersSent,
    status: jest.fn(),
    json: jest.fn(),
    end: jest.fn(),
  };
  res.status.mockReturnValue(res);
  const host = {
    switchToHttp: () => ({ getResponse: () => res }),
  } as unknown as ArgumentsHost;
  const logger = { setContext: jest.fn(), error: jest.fn() };
  const filter = new AllExceptionsFilter(logger as unknown as PinoLogger);

  const send = (exception: unknown) => {
    filter.catch(exception, host);
    expect(res.status).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledTimes(1);
    return { status: res.status.mock.calls[0][0] as number, body: res.json.mock.calls[0][0] };
  };
  return { res, logger, filter, host, send };
}

function zodValidationException(): ZodValidationException {
  const schema = z.object({ name: z.string().min(1), age: z.number().int().min(0) });
  const parsed = schema.safeParse({ name: '', age: -1 });
  if (parsed.success) {
    throw new Error('expected the probe body to be invalid');
  }
  return new ZodValidationException(parsed.error);
}

describe('AllExceptionsFilter', () => {
  it('sets its logger context', () => {
    const { logger } = setup();
    expect(logger.setContext).toHaveBeenCalledWith('AllExceptionsFilter');
  });

  it('maps a Zod validation error to 400 VALIDATION_ERROR with one entry per field', () => {
    const { send, logger } = setup();
    const { status, body } = send(zodValidationException());

    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toBe('Dữ liệu không hợp lệ.');
    expect(body.error.details.fields.map((f: { field: string }) => f.field)).toEqual([
      'name',
      'age',
    ]);
    for (const field of body.error.details.fields) {
      expect(field.message).toMatch(/^Quá nhỏ/);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('joins nested paths with dots', () => {
    const { send } = setup();
    const parsed = z.object({ items: z.array(z.object({ qty: z.number() })) }).safeParse({
      items: [{ qty: 1 }, { qty: 'x' }],
    });
    if (parsed.success) throw new Error('expected invalid');

    const { body } = send(new ZodValidationException(parsed.error));
    expect(body.error.details.fields).toEqual([
      { field: 'items.1.qty', message: expect.any(String) },
    ]);
  });

  it('maps broken JSON (BadRequestException from Nest) to BAD_REQUEST without the parser text', () => {
    const { send } = setup();
    const { status, body } = send(
      new BadRequestException("Expected property name or '}' in JSON at position 1"),
    );

    expect(status).toBe(400);
    expect(body).toEqual({
      error: { code: 'BAD_REQUEST', message: ERROR_MESSAGES.BAD_REQUEST, details: {} },
    });
  });

  it('maps a Nest HttpException to its code with a Vietnamese message, never the original text', () => {
    const { send } = setup();
    const { status, body } = send(new ForbiddenException('English text'));

    expect(status).toBe(403);
    expect(body).toEqual({
      error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
    });
    expect(JSON.stringify(body)).not.toContain('English text');
  });

  it('maps NotFoundException to NOT_FOUND', () => {
    const { send } = setup();
    expect(send(new NotFoundException('Cannot GET /api/khong-co'))).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND, details: {} } },
    });
  });

  it('maps the throttler 429 to RATE_LIMITED', () => {
    const { send } = setup();
    expect(send(new ThrottlerException())).toEqual({
      status: 429,
      body: { error: { code: 'RATE_LIMITED', message: ERROR_MESSAGES.RATE_LIMITED, details: {} } },
    });
  });

  it('returns AppException status, code, details and default message', () => {
    const { send } = setup();
    expect(send(new AppException(409, ErrorCode.CONFLICT, { id: 'x' }))).toEqual({
      status: 409,
      body: { error: { code: 'CONFLICT', message: ERROR_MESSAGES.CONFLICT, details: { id: 'x' } } },
    });
  });

  it('returns an AppException custom message and defaults details to {}', () => {
    const { send } = setup();
    expect(
      send(new AppException(429, ErrorCode.RATE_LIMITED, undefined, 'Thử lại sau 15 phút.')),
    ).toEqual({
      status: 429,
      body: { error: { code: 'RATE_LIMITED', message: 'Thử lại sau 15 phút.', details: {} } },
    });
  });

  it.each([200, 0, 1000])(
    'turns an AppException with non-error status %p into a generic 500',
    (status) => {
      const { send, logger } = setup();
      expect(send(new AppException(status, ErrorCode.CONFLICT, { id: 'x' }, 'Riêng'))).toEqual({
        status: 500,
        body: {
          error: { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR, details: {} },
        },
      });
      expect(logger.error).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [{ status: 413, statusCode: 413, type: 'entity.too.large' }, 413, 'PAYLOAD_TOO_LARGE'],
    [{ status: 415, statusCode: 415, type: 'charset.unsupported' }, 415, 'BAD_REQUEST'],
    [{ statusCode: 400, type: 'request.aborted' }, 400, 'BAD_REQUEST'],
  ])('maps body-parser error %p to %p %p', (props, expectedStatus, code) => {
    const { send, logger } = setup();
    const err = Object.assign(new Error('request entity too large'), { expose: true }, props);
    const { status, body } = send(err);

    expect(status).toBe(expectedStatus);
    expect(body.error.code).toBe(code);
    expect(body.error.details).toEqual({});
    expect(JSON.stringify(body)).not.toContain('entity too large');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('does not trust a 4xx status on an arbitrary error object', () => {
    const { send } = setup();
    const outbound = Object.assign(new Error('upstream said 404'), { status: 404 });
    expect(send(outbound).status).toBe(500);
  });

  it('maps an unexpected error to a generic 500 and logs it with the stack', () => {
    const { send, logger } = setup();
    const err = new Error('chi tiết nội bộ');
    const { status, body } = send(err);

    expect(status).toBe(500);
    expect(body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR, details: {} },
    });
    expect(JSON.stringify(body)).not.toContain('chi tiết nội bộ');
    expect(logger.error).toHaveBeenCalledWith({ err }, expect.any(String));
  });

  it.each([['a string'], [null], [undefined], [{ message: 'plain object' }]])(
    'maps a non-Error throw %p to 500',
    (thrown) => {
      const { send, logger } = setup();
      expect(send(thrown).status).toBe(500);
      expect(logger.error).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps a 5xx HttpException status with INTERNAL_ERROR and logs it', () => {
    const { send, logger } = setup();
    const { status, body } = send(new ServiceUnavailableException('db down'));

    expect(status).toBe(503);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('db down');
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('treats a non-error HttpException status as 500', () => {
    const { send } = setup();
    expect(send(new HttpException('weird', 200)).status).toBe(500);
  });

  it('ends the response without a body when headers were already sent', () => {
    const { res, filter, host, logger } = setup(true);
    filter.catch(new Error('mid-stream'), host);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('errorCodeForStatus', () => {
  it.each([
    [400, 'BAD_REQUEST'],
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [405, 'BAD_REQUEST'],
    [409, 'CONFLICT'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [429, 'RATE_LIMITED'],
    [500, 'INTERNAL_ERROR'],
    [502, 'INTERNAL_ERROR'],
  ])('%p → %p', (status, code) => {
    expect(errorCodeForStatus(status)).toBe(code);
  });
});
