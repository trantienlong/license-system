import type { LicenseEnvelope } from '../../src/types.ts';
import {
  type PayloadFields,
  type SigningKey,
  buildPayload,
  iso,
  signPayload,
} from './envelope-factory.ts';

/** Gốc Client API giả (đúng tiền tố `/api/client` của api thật). */
export const API_URL = 'https://license.test/api/client';

/** Một request server giả đã nhận. `headers` có tên chữ thường (như `Headers`). */
export interface RecordedRequest {
  method: string;
  /** Đường dẫn sau `/api/client`, ví dụ `/license/check`. */
  path: string;
  headers: Record<string, string>;
  /** Body JSON đã parse, `undefined` khi không có body. */
  body: unknown;
}

/**
 * Phản hồi lập trình được:
 * - `http`: mã và body JSON (`body` undefined hoặc null = body rỗng) hoặc chuỗi thô `text`;
 * - `networkError`: fetch ném `TypeError` (mất mạng);
 * - `timeout`: fetch ném `DOMException` `TimeoutError`;
 * - `hang`: không trả lời cho tới khi request bị hủy qua `AbortSignal` (hết thời gian chờ thật).
 */
export type Reply =
  | { kind: 'http'; status: number; body?: unknown; text?: string }
  | { kind: 'networkError' }
  | { kind: 'timeout' }
  | { kind: 'hang' };

export type Handler = (request: RecordedRequest) => Reply | Promise<Reply>;

/** Trường payload, hoặc hàm tính trường từ request. */
export type FieldsInput =
  Partial<PayloadFields> | ((request: RecordedRequest) => Partial<PayloadFields>);

function resolveFields(input: FieldsInput | undefined, request: RecordedRequest) {
  return typeof input === 'function' ? input(request) : (input ?? {});
}

function bodyField(request: RecordedRequest, name: string): unknown {
  const { body } = request;
  return typeof body === 'object' && body !== null
    ? (body as Record<string, unknown>)[name]
    : undefined;
}

/** Phản hồi lỗi đúng định dạng api: `{ error: { code, message, details } }`. */
export function errorReply(
  status: number,
  code: string,
  details: Record<string, unknown> = {},
  message = `Lỗi ${code}`,
): Reply {
  return { kind: 'http', status, body: { error: { code, message, details } } };
}

/**
 * `fetch` giả ghi lại mọi request và trả phản hồi theo hàng đợi. Hàng đợi rỗng thì trả `418`
 * (`UNEXPECTED_REQUEST`) và tăng `unexpected`, để test thấy ngay request thừa.
 */
export class FakeServer {
  readonly requests: RecordedRequest[] = [];
  /** Phản hồi đã trả, cùng chỉ số với `requests` (trừ request thừa). */
  readonly replies: Reply[] = [];
  unexpected = 0;
  readonly #queue: (Reply | Handler)[] = [];
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? (() => Date.parse('2026-12-13T03:00:00.000Z'));
  }

  /** Xếp hàng phản hồi cho các request kế tiếp, theo thứ tự. */
  reply(...replies: (Reply | Handler)[]): this {
    this.#queue.push(...replies);
    return this;
  }

  /** Envelope trong phản hồi thứ `index` (mặc định phản hồi cuối): `envelope` hoặc `details.envelope`. */
  sentEnvelope(index = this.replies.length - 1): LicenseEnvelope {
    const reply = this.replies[index];
    if (reply?.kind !== 'http' || typeof reply.body !== 'object' || reply.body === null) {
      throw new Error(`Phản hồi ${index} không có envelope`);
    }
    const body = reply.body as {
      envelope?: LicenseEnvelope;
      error?: { details?: { envelope?: LicenseEnvelope } };
    };
    const envelope = body.envelope ?? body.error?.details?.envelope;
    if (envelope === undefined) {
      throw new Error(`Phản hồi ${index} không có envelope`);
    }
    return envelope;
  }

  /** Số phản hồi chưa dùng. */
  get queued(): number {
    return this.#queue.length;
  }

  /**
   * Payload như api dựng cho request: `nonce` lấy từ body, `fingerprint` từ header
   * `X-Device-Fingerprint` (login: từ body), `serverTime` là giờ của server giả.
   */
  payloadFor(request: RecordedRequest, fields?: FieldsInput) {
    const fingerprint =
      request.path === '/auth/login'
        ? String(bodyField(request, 'fingerprint'))
        : (request.headers['x-device-fingerprint'] ?? '');
    return buildPayload({
      status: 'ACTIVE',
      nonce: String(bodyField(request, 'nonce')),
      fingerprint,
      serverTime: iso(this.#now()),
      ...resolveFields(fields, request),
    });
  }

  /** Handler `200 { envelope }` của check / heartbeat, envelope ký bằng `key`. */
  license(
    key: SigningKey,
    fields?: FieldsInput,
    transform?: (e: LicenseEnvelope) => LicenseEnvelope,
  ): Handler {
    return (request) => {
      const envelope = signPayload(key, this.payloadFor(request, fields));
      return {
        kind: 'http',
        status: 200,
        body: { envelope: transform ? transform(envelope) : envelope },
      };
    };
  }

  /** Handler `200 { sessionToken, mustChangePassword, envelope }` của login. */
  login(
    key: SigningKey,
    options: { sessionToken?: string; mustChangePassword?: boolean; fields?: FieldsInput } = {},
  ): Handler {
    return (request) => ({
      kind: 'http',
      status: 200,
      body: {
        sessionToken: options.sessionToken ?? 'session-token-1',
        mustChangePassword: options.mustChangePassword ?? false,
        envelope: signPayload(key, this.payloadFor(request, options.fields)),
      },
    });
  }

  /**
   * Handler lỗi 403 của login kèm `details.envelope` (`status` bằng mã lỗi, `sessionId`,
   * `deviceId`, `offlineValidUntil` null, như `buildLoginRejectionPayload` của api).
   */
  loginRejection(
    key: SigningKey,
    code: 'LOCKED' | 'DELETED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE',
    options: {
      reason?: string | null;
      details?: Record<string, unknown>;
      fields?: Partial<PayloadFields>;
      transform?: (e: LicenseEnvelope) => LicenseEnvelope;
    } = {},
  ): Handler {
    return (request) => {
      const envelope = signPayload(
        key,
        this.payloadFor(request, {
          status: code,
          reason: code === 'LOCKED' ? (options.reason ?? null) : null,
          sessionId: null,
          deviceId: null,
          offlineValidUntil: null,
          ...options.fields,
        }),
      );
      return errorReply(403, code, {
        ...options.details,
        envelope: options.transform ? options.transform(envelope) : envelope,
      });
    };
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value;
    });
    const rawBody = init?.body;
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/api\/client/, ''),
      headers,
      body: typeof rawBody === 'string' ? (JSON.parse(rawBody) as unknown) : undefined,
    };
    this.requests.push(request);
    const signal = init?.signal ?? undefined;
    if (signal?.aborted) {
      throw signal.reason;
    }

    const next = this.#queue.shift();
    if (next === undefined) {
      this.unexpected += 1;
      return new Response(
        JSON.stringify({ error: { code: 'UNEXPECTED_REQUEST', message: '', details: {} } }),
        {
          status: 418,
        },
      );
    }
    const reply = typeof next === 'function' ? await next(request) : next;
    this.replies.push(reply);
    if (signal?.aborted) {
      throw signal.reason;
    }
    switch (reply.kind) {
      case 'networkError':
        throw new TypeError('fetch failed');
      case 'timeout':
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      case 'hang':
        return new Promise<Response>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      case 'http': {
        const text =
          reply.text ??
          (reply.body === undefined || reply.body === null ? null : JSON.stringify(reply.body));
        return new Response(text, {
          status: reply.status,
          headers: text === null ? {} : { 'Content-Type': 'application/json' },
        });
      }
    }
  };
}
