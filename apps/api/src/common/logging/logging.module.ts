import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import type expressModule from 'express';
import type { Request } from 'express';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { clientAddress } from '../http/client-ip';

/**
 * Nơi ghi log. `null` (mặc định) là stdout của pino. Test override bằng một stream thu log.
 */
export const LOG_DESTINATION = Symbol('LOG_DESTINATION');

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Giới hạn body JSON và urlencoded (Story 7.2, architecture 11): vượt thì 413 `PAYLOAD_TOO_LARGE`. */
export const BODY_LIMIT = '100kb';

/**
 * express của `@nestjs/platform-express` (đúng bản Nest dùng). api không khai báo `express` là phụ
 * thuộc trực tiếp (pnpm không cho import gói chỉ có ở cây phụ thuộc), và Story 7.2 không thêm thư
 * viện, nên nạp qua đường dẫn của `@nestjs/platform-express`.
 */
const express = createRequire(require.resolve('@nestjs/platform-express'))(
  'express',
) as typeof expressModule;

/** Request đã qua serializer mặc định của pino-http; `raw` (không ghi ra log) là request gốc. */
export interface SerializedRequest {
  raw: IncomingMessage;
  remoteAddress?: string;
  remotePort?: number;
  [key: string]: unknown;
}

/**
 * Dòng log của request ghi IP client (`clientAddress`: hop cuối của `X-Forwarded-For` do Caddy
 * thêm, cùng nguồn với throttler và khóa đăng nhập; IPv6 giữ đầy đủ, không gộp /64 như khóa đếm),
 * không ghi địa chỉ socket (là IP của proxy) và cổng.
 * Request không qua express (không có `ips`) giữ địa chỉ socket.
 */
export function serializeRequest(req: SerializedRequest): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...req };
  delete rest.remotePort;
  const raw = req.raw as IncomingMessage & Partial<Pick<Request, 'ips' | 'ip'>>;
  const remoteAddress = Array.isArray(raw.ips)
    ? clientAddress({ ips: raw.ips, ip: raw.ip })
    : req.remoteAddress;
  return { ...rest, remoteAddress };
}

/**
 * Tùy chọn pino-http: log JSON, mỗi request một `requestId`, che header nhạy cảm, không log body.
 * `referer` bị che vì có thể chứa token của trang web admin (`/reset-password?token=…`).
 */
export function pinoHttpOptions(env: Env): Options<IncomingMessage, ServerResponse> {
  return {
    level: env.LOG_LEVEL,
    // Luôn sinh ID mới, không nhận ID từ client (tránh chèn log).
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader(REQUEST_ID_HEADER, id);
      return id;
    },
    customProps: (req) => ({ requestId: req.id }),
    serializers: { req: serializeRequest },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers.referer',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  };
}

/**
 * Log của api. Body parser của Nest bị tắt khi tạo app (`bodyParser: false` ở `main.ts` và e2e) và
 * gắn lại ở đây bằng `MiddlewareConsumer`: module này không toàn cục nên middleware của nó chạy sau
 * pino-http (`LoggerModule` toàn cục), và request bị body parser từ chối (JSON hỏng, quá
 * `BODY_LIMIT`) vẫn có `X-Request-Id` và một dòng log. Cùng path với pino-http (`/api{/*splat}`).
 */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      providers: [{ provide: LOG_DESTINATION, useValue: null }],
      inject: [ENV, LOG_DESTINATION],
      useFactory: (env: Env, destination: DestinationStream | null): Params => {
        const options = pinoHttpOptions(env);
        return { pinoHttp: destination ? [options, destination] : options };
      },
    }),
  ],
})
export class LoggingModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        express.json({ limit: BODY_LIMIT }),
        express.urlencoded({ extended: true, limit: BODY_LIMIT }),
      )
      .forRoutes({ path: '{/*splat}', method: RequestMethod.ALL });
  }
}
