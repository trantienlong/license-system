import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Module } from '@nestjs/common';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';

/**
 * Nơi ghi log. `null` (mặc định) là stdout của pino. Test override bằng một stream thu log.
 */
export const LOG_DESTINATION = Symbol('LOG_DESTINATION');

export const REQUEST_ID_HEADER = 'X-Request-Id';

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
export class LoggingModule {}
