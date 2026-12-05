import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import {
  type ApiErrorBody,
  ERROR_MESSAGES,
  ErrorCode,
  type ValidationErrorDetails,
} from '@license-system/shared';
import type { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { ZodValidationException } from 'nestjs-zod';
import { AppException } from '../errors/app.exception';

export interface ErrorResponse {
  status: number;
  body: ApiErrorBody<object>;
}

const CODE_BY_STATUS: Readonly<Partial<Record<number, ErrorCode>>> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.PAYLOAD_TOO_LARGE,
  429: ErrorCode.RATE_LIMITED,
};

/** Mã lỗi theo HTTP status: bảng trên, 4xx khác là BAD_REQUEST, còn lại INTERNAL_ERROR. */
export function errorCodeForStatus(status: number): ErrorCode {
  return (
    CODE_BY_STATUS[status] ??
    (isClientError(status) ? ErrorCode.BAD_REQUEST : ErrorCode.INTERNAL_ERROR)
  );
}

function isClientError(status: number): boolean {
  return Number.isInteger(status) && status >= 400 && status <= 499;
}

function isErrorStatus(status: number): boolean {
  return Number.isInteger(status) && status >= 400 && status <= 599;
}

/** Loại lỗi (`type`) mà body-parser / raw-body gắn vào lỗi http-errors của chúng. */
const BODY_PARSER_ERROR_TYPE = /^(entity|request|charset|encoding|parameters|querystring)\./;

/**
 * Lỗi 4xx của body-parser đi thẳng tới filter (Nest chỉ tự đổi SyntaxError của JSON hỏng thành
 * BadRequestException). Ví dụ: body quá lớn (413, `entity.too.large`), charset lạ (415).
 */
function bodyParserStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) {
    return undefined;
  }
  const { status, statusCode, type } = exception as Record<string, unknown>;
  const value = typeof status === 'number' ? status : statusCode;
  if (typeof value !== 'number' || !isClientError(value)) {
    return undefined;
  }
  return typeof type === 'string' && BODY_PARSER_ERROR_TYPE.test(type) ? value : undefined;
}

interface IssueLike {
  path: readonly PropertyKey[];
  message: string;
}

function hasIssues(error: unknown): error is { issues: IssueLike[] } {
  return (
    typeof error === 'object' &&
    error !== null &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

function validationDetails(exception: ZodValidationException): ValidationErrorDetails {
  const zodError = exception.getZodError();
  const issues = hasIssues(zodError) ? zodError.issues : [];
  return {
    fields: issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  };
}

function errorResponse(status: number, code: ErrorCode, details: object = {}, message?: string) {
  return { status, body: { error: { code, message: message ?? ERROR_MESSAGES[code], details } } };
}

/**
 * Đưa mọi lỗi về `{ error: { code, message, details } }` (architecture mục 7). Không bao giờ trả
 * thông điệp gốc của lỗi (tiếng Anh của Nest / Express, chi tiết nội bộ, stack).
 */
export function toErrorResponse(exception: unknown): ErrorResponse {
  if (exception instanceof ZodValidationException) {
    return errorResponse(400, ErrorCode.VALIDATION_ERROR, validationDetails(exception));
  }
  if (exception instanceof AppException) {
    const status = exception.getStatus();
    return isErrorStatus(status)
      ? errorResponse(status, exception.code, exception.details, exception.message)
      : errorResponse(500, ErrorCode.INTERNAL_ERROR);
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return isErrorStatus(status)
      ? errorResponse(status, errorCodeForStatus(status))
      : errorResponse(500, ErrorCode.INTERNAL_ERROR);
  }
  const parserStatus = bodyParserStatus(exception);
  if (parserStatus !== undefined) {
    return errorResponse(parserStatus, errorCodeForStatus(parserStatus));
  }
  return errorResponse(500, ErrorCode.INTERNAL_ERROR);
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(AllExceptionsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = toErrorResponse(exception);

    // Lỗi 5xx là lỗi của hệ thống: ghi log kèm stack (trong request thì log có requestId).
    if (status >= 500) {
      this.logger.error({ err: exception }, 'Unhandled exception');
    }

    if (res.headersSent) {
      // Đã gửi một phần phản hồi (ví dụ stream), không còn gửi được JSON lỗi.
      res.end();
      return;
    }
    res.status(status).json(body);
  }
}
