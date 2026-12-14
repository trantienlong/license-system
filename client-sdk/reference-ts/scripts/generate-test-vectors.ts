/**
 * Sinh `client-sdk/test-vectors/gate-vectors.json`: kịch bản TCCN 5–10 của Story 4.1 dưới dạng dữ
 * liệu (store ban đầu, đồng hồ, phản hồi server, trạng thái và store mong đợi), để Story 4.3 chạy lại
 * cùng bộ vector bằng ngôn ngữ của app.
 *
 * Chạy: `pnpm --filter @license-system/client-reference vectors` (Node 24, tự bỏ kiểu TS).
 *
 * Mỗi lần chạy sinh cặp khóa Ed25519 mới trong bộ nhớ (`node:crypto`, giống api) và chỉ ghi khóa
 * công khai cùng envelope đã ký: không ghi khóa bí mật nào ra file. Giá trị mong đợi viết tay theo
 * architecture 8.3, không tính bằng `LicenseClient`.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LicenseEnvelope } from '../src/types.ts';
import {
  DAY_MS,
  HOUR_MS,
  type PayloadFields,
  type SigningKey,
  buildPayload,
  createSigningKey,
  fingerprintFor,
  iso,
  signPayload,
  tamperLicense,
  wrongSignature,
} from '../test/support/envelope-factory.ts';

const OUTPUT = new URL('../../test-vectors/gate-vectors.json', import.meta.url);

const MINUTE_MS = 60_000;
const T = Date.parse('2026-12-13T03:00:00.000Z');
const MONO = 10_000_000;
const APP_SALT = 'avf-vector-salt:';
const RAW_ID = 'VECTOR-IOPLATFORMUUID-0001';
const FINGERPRINT = fingerprintFor(APP_SALT, RAW_ID);
const OTHER_FINGERPRINT = fingerprintFor(APP_SALT, 'ANOTHER-MACHINE-0002');
const SESSION_TOKEN = 'vector-session-token';
/** Nonce của lần check trước, nằm trong envelope đã lưu. */
const STORED_NONCE = 'c3RvcmVkLW5vbmNlLTAwMQ';

const k1 = createSigningKey('k1');
const k2 = createSigningKey('k2');
/** Khóa không nhúng trong app (TCCN 5: `kid` không có trong `PUBLIC_KEYS`). */
const k3 = createSigningKey('k3');

type HttpResponse = { kind: 'http'; status: number; body: unknown };
type VectorResponse =
  { kind: 'networkError' } | { kind: 'timeout' } | { kind: 'none' } | HttpResponse;

interface VectorStore {
  sessionToken: string | null;
  envelope: LicenseEnvelope | null;
  lastServerTime: string | null;
}

interface VectorStep {
  action: 'gate' | 'retry';
  now: string;
  monotonicMs: number;
  nonce: string | null;
  response: VectorResponse;
  expect: Record<string, unknown>;
  expectStore: VectorStore;
}

interface VectorCase {
  name: string;
  criterion: string;
  store: VectorStore;
  steps: VectorStep[];
}

/** Nonce xác định của một bước: base64url 16 byte đầu của sha256(tên ca, số bước). */
function nonceFor(caseName: string, index: number): string {
  return createHash('sha256')
    .update(`${caseName}#${index}`)
    .digest()
    .subarray(0, 16)
    .toString('base64url');
}

function envelope(key: SigningKey, fields: PayloadFields, kid?: string): LicenseEnvelope {
  return signPayload(key, buildPayload(fields), kid);
}

/** Envelope `status` đã lưu từ lần check lúc T (nonce cũ). */
function storedEnvelope(fields: Partial<PayloadFields> = {}): LicenseEnvelope {
  return envelope(k1, {
    status: 'ACTIVE',
    nonce: STORED_NONCE,
    fingerprint: FINGERPRINT,
    serverTime: iso(T),
    ...fields,
  });
}

function store(env: LicenseEnvelope | null): VectorStore {
  return {
    sessionToken: SESSION_TOKEN,
    envelope: env,
    lastServerTime: env === null ? null : iso(T),
  };
}

function ok(env: LicenseEnvelope): HttpResponse {
  return { kind: 'http', status: 200, body: { envelope: env } };
}

function apiError(
  status: number,
  code: string,
  message: string,
  details: object = {},
): HttpResponse {
  return { kind: 'http', status, body: { error: { code, message, details } } };
}

const NETWORK_ERROR: VectorResponse = { kind: 'networkError' };

function open(remainingMs: number | null, status: 'ACTIVE' | 'TRIAL' = 'ACTIVE') {
  return { type: 'open', status, offline: remainingMs !== null, remainingMs };
}

function noConnection(reason: string) {
  return { type: 'noConnection', reason };
}

/** Dựng một ca: mỗi bước có nonce riêng, `response` có thể dùng nonce và giờ của bước. */
class CaseBuilder {
  readonly #case: VectorCase;
  #store: VectorStore;

  constructor(name: string, criterion: string, initial: VectorStore) {
    this.#case = { name, criterion, store: initial, steps: [] };
    this.#store = initial;
  }

  step(
    action: 'gate' | 'retry',
    nowMs: number,
    monotonicMs: number,
    response: VectorResponse | ((nonce: string, now: string) => VectorResponse),
    expect: Record<string, unknown>,
    storeAfter?: (nonce: string, now: string, response: VectorResponse) => VectorStore,
  ): this {
    const nonce = nonceFor(this.#case.name, this.#case.steps.length);
    const now = iso(nowMs);
    const resolved = typeof response === 'function' ? response(nonce, now) : response;
    if (storeAfter) {
      this.#store = storeAfter(nonce, now, resolved);
    }
    this.#case.steps.push({
      action,
      now,
      monotonicMs,
      nonce: resolved.kind === 'none' ? null : nonce,
      response: resolved,
      expect,
      expectStore: this.#store,
    });
    return this;
  }

  build(): VectorCase {
    return this.#case;
  }
}

/** Store sau một lần check 200 thành công: envelope mới, `lastServerTime = max`. */
function acceptedStore(previous: VectorStore) {
  return (_nonce: string, now: string, response: VectorResponse): VectorStore => {
    const env = ((response as HttpResponse).body as { envelope: LicenseEnvelope }).envelope;
    const last =
      previous.lastServerTime !== null && Date.parse(previous.lastServerTime) > Date.parse(now)
        ? previous.lastServerTime
        : now;
    return { sessionToken: previous.sessionToken, envelope: env, lastServerTime: last };
  };
}

const activeStore = store(storedEnvelope());
const cases: VectorCase[] = [];

// ---------------------------------------------------------------------------------------------
// TCCN 5: phản hồi không xác minh được. Gate lúc T + 1 giờ, store có envelope ACTIVE hợp lệ.
// ---------------------------------------------------------------------------------------------
const T5 = T + HOUR_MS;
const fresh = (
  key: SigningKey,
  nonce: string,
  now: string,
  fields: Partial<PayloadFields> = {},
  kid?: string,
) =>
  envelope(
    key,
    { status: 'ACTIVE', nonce, fingerprint: FINGERPRINT, serverTime: now, ...fields },
    kid,
  );

cases.push(
  new CaseBuilder('TCCN 5: envelope ký bằng k2 được nhận', 'TCCN 5', activeStore)
    .step(
      'gate',
      T5,
      MONO,
      (nonce, now) => ok(fresh(k2, nonce, now)),
      open(null),
      acceptedStore(activeStore),
    )
    .build(),
);
const invalidCases: [string, (nonce: string, now: string) => LicenseEnvelope | unknown][] = [
  ['sửa 1 byte của license', (nonce, now) => tamperLicense(fresh(k1, nonce, now))],
  ['sig sai', (nonce, now) => wrongSignature(k1, fresh(k1, nonce, now))],
  ['kid không có trong PUBLIC_KEYS', (nonce, now) => fresh(k3, nonce, now)],
  ['nonce khác nonce vừa gửi', (_nonce, now) => fresh(k1, nonceFor('other', 0), now)],
  [
    'fingerprint của máy khác',
    (nonce, now) => fresh(k1, nonce, now, { fingerprint: OTHER_FINGERPRINT }),
  ],
  [
    'payload có v khác 1',
    (nonce, now) =>
      signPayload(k1, {
        ...buildPayload({ status: 'ACTIVE', nonce, fingerprint: FINGERPRINT, serverTime: now }),
        v: 2,
      }),
  ],
];
for (const [label, make] of invalidCases) {
  cases.push(
    new CaseBuilder(
      `TCCN 5: ${label} → INVALID_RESPONSE, không offline, không ghi store`,
      'TCCN 5',
      activeStore,
    )
      .step(
        'gate',
        T5,
        MONO,
        (nonce, now) => ({ kind: 'http', status: 200, body: { envelope: make(nonce, now) } }),
        noConnection('INVALID_RESPONSE'),
      )
      .build(),
  );
}

// ---------------------------------------------------------------------------------------------
// TCCN 6: offline trong hạn, thử lại mỗi 60 giây, có mạng lại thì online.
// ---------------------------------------------------------------------------------------------
{
  const t1 = T + 2 * HOUR_MS;
  const validUntil = T + DAY_MS;
  const builder = new CaseBuilder(
    'TCCN 6: offline lúc T + 2 giờ còn 22 giờ, thử lại 60 giây rồi online',
    'TCCN 6',
    activeStore,
  );
  builder
    .step('gate', t1, MONO, NETWORK_ERROR, open(validUntil - t1))
    .step(
      'retry',
      t1 + MINUTE_MS,
      MONO + MINUTE_MS,
      NETWORK_ERROR,
      open(validUntil - t1 - MINUTE_MS),
    )
    .step(
      'retry',
      t1 + 2 * MINUTE_MS,
      MONO + 2 * MINUTE_MS,
      (nonce, now) => ok(fresh(k1, nonce, now)),
      open(null),
      acceptedStore(activeStore),
    );
  cases.push(builder.build());
}

// ---------------------------------------------------------------------------------------------
// TCCN 7: hết hạn offline (bằng offlineValidUntil thì còn mở), không có envelope.
// ---------------------------------------------------------------------------------------------
cases.push(
  new CaseBuilder(
    'TCCN 7: đúng offlineValidUntil (T + 24 giờ) vẫn mở, còn 0',
    'TCCN 7',
    activeStore,
  )
    .step('gate', T + DAY_MS, MONO, NETWORK_ERROR, open(0))
    .build(),
  new CaseBuilder('TCCN 7: T + 24 giờ + 1 giây → OFFLINE_EXPIRED', 'TCCN 7', activeStore)
    .step('gate', T + DAY_MS + 1000, MONO, NETWORK_ERROR, noConnection('OFFLINE_EXPIRED'))
    .build(),
  new CaseBuilder('TCCN 7: có token, không có envelope → NETWORK', 'TCCN 7', store(null))
    .step('gate', T + HOUR_MS, MONO, NETWORK_ERROR, noConnection('NETWORK'))
    .build(),
);

// ---------------------------------------------------------------------------------------------
// TCCN 8: chỉnh giờ. Dung sai 5 phút.
// ---------------------------------------------------------------------------------------------
cases.push(
  new CaseBuilder(
    'TCCN 8: giờ hệ thống T − 6 phút → CLOCK_TAMPERED; T − 5 phút và T − 4 phút mở offline',
    'TCCN 8',
    activeStore,
  )
    .step('gate', T - 6 * MINUTE_MS, MONO, NETWORK_ERROR, noConnection('CLOCK_TAMPERED'))
    .step('gate', T - 5 * MINUTE_MS, MONO + MINUTE_MS, NETWORK_ERROR, open(DAY_MS + 5 * MINUTE_MS))
    .step(
      'gate',
      T - 4 * MINUTE_MS,
      MONO + 2 * MINUTE_MS,
      NETWORK_ERROR,
      open(DAY_MS + 4 * MINUTE_MS),
    )
    .build(),
);
for (const [label, wallAfterMs, expected] of [
  [
    'giờ hệ thống tiến nhanh hơn đồng hồ đơn điệu 10 phút → CLOCK_TAMPERED',
    40 * MINUTE_MS,
    noConnection('CLOCK_TAMPERED'),
  ],
  [
    'giờ hệ thống chậm hơn đồng hồ đơn điệu 10 phút → CLOCK_TAMPERED',
    20 * MINUTE_MS,
    noConnection('CLOCK_TAMPERED'),
  ],
  ['lệch 4 phút (trong dung sai) → mở offline', 34 * MINUTE_MS, open(DAY_MS - 34 * MINUTE_MS)],
] as const) {
  const t1 = T + HOUR_MS;
  cases.push(
    new CaseBuilder(`TCCN 8: cùng lần chạy, ${label}`, 'TCCN 8', activeStore)
      .step(
        'gate',
        t1,
        MONO,
        (nonce, now) => ok(fresh(k1, nonce, now)),
        open(null),
        acceptedStore(activeStore),
      )
      .step('gate', t1 + wallAfterMs, MONO + 30 * MINUTE_MS, NETWORK_ERROR, expected)
      .build(),
  );
}

// ---------------------------------------------------------------------------------------------
// TCCN 9: envelope từ chối đã xác minh không bị vượt khi offline, kể cả giờ lùi và sửa 1 byte.
// ---------------------------------------------------------------------------------------------
{
  const expiredStore = store(
    storedEnvelope({ status: 'EXPIRED', expiresAt: iso(T - DAY_MS), daysLeft: -1 }),
  );
  const lockedStore = store(storedEnvelope({ status: 'LOCKED', reason: 'Chưa thanh toán' }));
  const expired = { type: 'expired', status: 'EXPIRED' };
  const locked = { type: 'locked', status: 'LOCKED', reason: 'Chưa thanh toán' };
  const tampered = (s: VectorStore): VectorStore => ({
    ...s,
    envelope: s.envelope && tamperLicense(s.envelope),
  });
  cases.push(
    new CaseBuilder('TCCN 9: envelope EXPIRED đã lưu, mất mạng → expired', 'TCCN 9', expiredStore)
      .step('gate', T + HOUR_MS, MONO, NETWORK_ERROR, expired)
      .build(),
    new CaseBuilder(
      'TCCN 9: envelope EXPIRED, giờ hệ thống lùi về trước expiresAt → vẫn expired',
      'TCCN 9',
      expiredStore,
    )
      .step('gate', T - 3 * DAY_MS, MONO, NETWORK_ERROR, expired)
      .build(),
    new CaseBuilder(
      'TCCN 9: envelope LOCKED đã lưu, mất mạng → locked kèm lý do',
      'TCCN 9',
      lockedStore,
    )
      .step('gate', T + HOUR_MS, MONO, NETWORK_ERROR, locked)
      .build(),
    new CaseBuilder('TCCN 9: envelope LOCKED, giờ hệ thống lùi → vẫn locked', 'TCCN 9', lockedStore)
      .step('gate', T - 2 * DAY_MS, MONO, NETWORK_ERROR, locked)
      .build(),
    new CaseBuilder(
      'TCCN 9: envelope EXPIRED đã lưu bị sửa 1 byte → không mở app (NETWORK)',
      'TCCN 9',
      tampered(expiredStore),
    )
      .step('gate', T + HOUR_MS, MONO, NETWORK_ERROR, noConnection('NETWORK'))
      .build(),
    new CaseBuilder(
      'TCCN 9: envelope LOCKED đã lưu bị sửa 1 byte → không mở app (NETWORK)',
      'TCCN 9',
      tampered(lockedStore),
    )
      .step('gate', T + HOUR_MS, MONO, NETWORK_ERROR, noConnection('NETWORK'))
      .build(),
  );
}

// ---------------------------------------------------------------------------------------------
// TCCN 10: lỗi nào là mất kết nối (phương án (a)).
// ---------------------------------------------------------------------------------------------
{
  const t1 = T + HOUR_MS;
  const offline = open(T + DAY_MS - t1);
  const groups: [string, VectorResponse, Record<string, unknown>][] = [
    ['lỗi mạng', NETWORK_ERROR, offline],
    ['hết thời gian chờ', { kind: 'timeout' }, offline],
    ['500', apiError(500, 'INTERNAL_ERROR', 'Lỗi hệ thống. Vui lòng thử lại sau.'), offline],
    ['502 (body rỗng)', { kind: 'http', status: 502, body: null }, offline],
    ['503 (body rỗng)', { kind: 'http', status: 503, body: null }, offline],
    ['504 (body rỗng)', { kind: 'http', status: 504, body: null }, offline],
    ['429', apiError(429, 'RATE_LIMITED', 'Bạn thao tác quá nhanh. Thử lại sau.'), offline],
    [
      '400',
      apiError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.', {
        fields: [{ field: 'nonce', message: 'Nonce phải là base64url của 16 byte (22 ký tự).' }],
      }),
      noConnection('INVALID_RESPONSE'),
    ],
    ['404', apiError(404, 'NOT_FOUND', 'Không tìm thấy.'), noConnection('INVALID_RESPONSE')],
  ];
  for (const [label, response, expected] of groups) {
    const kind = expected.type === 'open' ? 'offline grace' : 'INVALID_RESPONSE, không offline';
    cases.push(
      new CaseBuilder(`TCCN 10: ${label} → ${kind}`, 'TCCN 10', activeStore)
        .step('gate', t1, MONO, response, expected)
        .build(),
    );
  }
}

const vectors = {
  version: 1,
  note: [
    'Vector license gate của Story 4.1 (architecture 8.3), sinh bằng scripts/generate-test-vectors.ts; không sửa tay.',
    'Mỗi ca chạy trên một instance client mới (một lần chạy của app, mốc đồng hồ đơn điệu chỉ trong bộ nhớ) với store ban đầu `store`',
    '(`envelope` lưu dạng JSON {kid, license, sig}), heartbeat tắt, publicKeys/appSalt/rawId/appVersion ở gốc file.',
    'Đồng hồ ban đầu: giờ hệ thống = `now` của bước đầu, đồng hồ đơn điệu = `monotonicMs` của bước đầu.',
    'Bước `gate`: đặt giờ hệ thống = `now`, đồng hồ đơn điệu = `monotonicMs` (ms), rồi gọi gate() (POST /license/check).',
    'Bước `retry`: phải có đúng một hẹn giờ đang chờ 60000 ms; tua cả hai đồng hồ 60000 ms (khớp `now`, `monotonicMs`) cho nó chạy (POST /license/check).',
    '`nonce`: base64url của 16 byte mà nguồn ngẫu nhiên giả trả cho request của bước (null: không có request).',
    '`response`: networkError = fetch ném lỗi mạng; timeout = fetch ném DOMException TimeoutError; none = không có request;',
    'http = mã `status` và body JSON `body` (null = body rỗng).',
    '`expect`: các trường phải khớp của trạng thái phát ra (đúng một lần mỗi bước); remainingMs tính bằng ms.',
    '`expectStore`: ba khóa của store sau bước. Sau bước `open` offline phải có đúng một hẹn giờ 60000 ms, sau các trạng thái khác không có hẹn giờ.',
    'File chỉ chứa khóa công khai và envelope đã ký; khóa bí mật sinh trong bộ nhớ mỗi lần chạy script rồi bỏ.',
  ].join(' '),
  publicKeys: { k1: k1.publicKey, k2: k2.publicKey },
  appSalt: APP_SALT,
  rawId: RAW_ID,
  fingerprint: FINGERPRINT,
  appVersion: '1.0.0',
  cases,
};

writeFileSync(OUTPUT, `${JSON.stringify(vectors, null, 2)}\n`);
console.log(`Đã ghi ${cases.length} ca vào ${fileURLToPath(OUTPUT)}`);
