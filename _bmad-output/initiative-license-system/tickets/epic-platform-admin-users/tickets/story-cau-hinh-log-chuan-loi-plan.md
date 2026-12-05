---
title: 'Story 1.3: Cấu hình, log, chuẩn lỗi'
type: feature
ticket: '3'
created: '2026-12-04'
status: built
baseline_revision: '5bfac88b6cfef280104b244fe26fa560383efe65'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** API hiện khởi động không kiểm tra biến môi trường. Log là text mặc định của Nest, chưa có `requestId`. Lỗi trả về định dạng mặc định của Nest. Chưa có helmet, cookie hay CORS. Chưa có throttler, và IP thật sau proxy chưa được dùng. Story 1.4 cần tracker IP để khóa đăng nhập theo username + IP; Story 1.8 cần ngữ cảnh request.

**Approach:**
- Validate env bằng Zod ngay khi khởi động.
- Log JSON bằng `nestjs-pino`, mỗi request có `requestId`.
- Một filter toàn cục đưa mọi lỗi về `{ error: { code, message, details } }`; mã lỗi và thông điệp tiếng Việt đặt trong `packages/shared`.
- Bật helmet, cookie-parser và CORS theo `ADMIN_ORIGIN`.
- Đặt `trust proxy` = 1 và dùng throttler mặc định 300 request / phút / IP, đếm theo `req.ips[0]`.

## Boundaries & Constraints

**Always:**
- Định dạng lỗi đúng `{ error: { code, message, details } }`: `code` là hằng UPPER_SNAKE xuất từ `packages/shared`, `message` tiếng Việt, `details` luôn là object (rỗng thì `{}`).
- Không bao giờ để lộ ra ngoài thông điệp nội bộ (stack, thông điệp tiếng Anh của Nest hoặc Express). Lỗi 500 chỉ trả thông điệp chung.
- Log không chứa body request. Phải che (redact) `authorization`, `cookie` của request và `set-cookie` của response.
- `trust proxy` đúng bằng `1` (một hop: Caddy). Tracker là `req.ips[0]`, khi rỗng thì dùng `req.ip`.
- Test chạy với `TZ=UTC`. Thêm biến môi trường thì cập nhật `.env.example` và architecture mục 12.
- Phiên bản thư viện ghim chính xác và ghi vào bảng ở architecture mục 3.

**Never:**
- Không làm giới hạn riêng cho đăng nhập (5 lần / 15 phút), JWT hay guard xác thực (Story 1.4). Không làm `AuditService` hay ngữ cảnh request cho audit (Story 1.8). Không kiểm tra sau Caddy thật (Story 7.2).
- Không thêm vào schema env các biến mà api chưa dùng (`JWT_*`, `SETTINGS_ENC_KEY`, `UPLOAD_DIR`, `LICENSE_*`). Story dùng biến nào thì thêm biến đó.
- Không thêm endpoint thật nào. Endpoint dùng để thử chỉ nằm trong `apps/api/test/`.
- Không dùng `@nestjs/config`, `pino-pretty`, hay thư viện nào ngoài danh sách ở Tasks.
- Không đổi `PrismaService`, CLI hay định dạng `/api/health`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| env đủ | Có `DATABASE_URL` (postgres), `ADMIN_ORIGIN=http://localhost:5173` | `loadEnv` trả `NODE_ENV='development'`, `PORT=3000`, `LOG_LEVEL='info'` (mặc định) | – |
| thiếu biến | `DATABASE_URL` không đặt hoặc là `''` | API không khởi tạo Nest; `main` trả mã 1 | stderr: dòng tiêu đề tiếng Việt + một dòng nêu `DATABASE_URL` thiếu |
| nhiều biến sai | Thiếu `DATABASE_URL`; `ADMIN_ORIGIN=https://admin.example.com/` | Như trên | stderr nêu cả hai biến; `ADMIN_ORIGIN` phải là origin (http/https, không có path hay `/` cuối) |
| PORT sai | `PORT=abc` hoặc `0` | Như trên | stderr nêu `PORT` |
| Zod sai 2 trường | Probe nhận DTO `{ name: string min 1, age: int ≥ 0 }`; gửi `{ name: '', age: -1 }` | 400 `{ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.', details: { fields: [{ field: 'name', message }, { field: 'age', message }] } } }`, mỗi `message` tiếng Việt | – |
| JSON hỏng | `POST` với `Content-Type: application/json`, body `{"a":` | 400, `code: 'BAD_REQUEST'`, đúng định dạng | – |
| route không có | `GET /api/khong-co` | 404, `code: 'NOT_FOUND'`, đúng định dạng | – |
| lỗi không lường trước | Probe ném `new Error('chi tiết nội bộ')` | 500, `code: 'INTERNAL_ERROR'`, thông điệp chung, `details: {}`; body không chứa "chi tiết nội bộ" | Log mức error, có `requestId` và stack |
| HttpException của Nest | Probe ném `new ForbiddenException('English text')` | 403, `code: 'FORBIDDEN'`, thông điệp tiếng Việt; body không chứa "English text" | – |
| AppException | Probe ném `new AppException(409, ErrorCode.CONFLICT, { id: 'x' })` | 409, `code: 'CONFLICT'`, `message` = `ERROR_MESSAGES.CONFLICT`, `details: { id: 'x' }` | – |
| log không lộ bí mật | `POST` probe với body `{ password: 'pw-SECRET-1', token: 'tok-SECRET-2' }`, header `Authorization: Bearer auth-SECRET-3`, `Cookie: r=cookie-SECRET-4` | Mỗi dòng log là JSON hợp lệ. Dòng log request có `requestId` trùng header phản hồi `X-Request-Id`. Không dòng nào chứa `SECRET` | – |
| CORS | Request có `Origin` = `ADMIN_ORIGIN`, và request có `Origin: https://evil.example` | Trường hợp đầu: `Access-Control-Allow-Origin` = `ADMIN_ORIGIN`, `Access-Control-Allow-Credentials: true`. Trường hợp sau: không có `Access-Control-Allow-Origin` | – |
| helmet, cookie | `GET /api/health`; probe đọc cookie | Có `x-content-type-options: nosniff`, `x-frame-options`, `strict-transport-security`; không có `x-powered-by`. Probe trả `{ a: '1' }` cho `Cookie: a=1` | – |
| giới hạn theo IP | 300 request với `X-Forwarded-For: 203.0.113.1`, chia giữa `/api/health` và một route probe; rồi thêm 1 request bất kỳ cùng IP; rồi 1 request với `X-Forwarded-For: 203.0.113.2` | 300 request đầu được phục vụ; request thứ 301 nhận 429 `code: 'RATE_LIMITED'` đúng định dạng; IP thứ hai nhận 200 | – |
| XFF giả mạo | `X-Forwarded-For: 203.0.113.9, 203.0.113.1` sau khi IP `.1` đã hết lượt | 429: chỉ hop cuối (do proxy thêm) được tin | – |

</intent-contract>

## Code Map

- `apps/api/src/main.ts` -- hiện: `NestFactory.create(AppModule)` → `configureApp` → `listen(Number(process.env.PORT ?? 3000))`; không validate env.
- `apps/api/src/app.setup.ts` -- `configureApp(app: INestApplication)` chỉ gọi `setGlobalPrefix('api')`. Được dùng ở `main.ts` và `test/health.e2e-spec.ts`.
- `apps/api/src/app.module.ts` -- imports `PrismaModule`, `HealthModule`, `SettingsModule`.
- `apps/api/src/cli/main.ts` -- mẫu đã có cho việc tách `main(rawEnv, out, factory)` trả về mã thoát, cùng khối `if (require.main === module)`. Dùng lại mẫu này cho `src/main.ts`.
- `apps/api/package.json` -- scripts: `dev` (`nest start --watch --preserveWatchOutput`), `start` (`node dist/main.js`), `cli` (`node --env-file-if-exists=../../.env dist/cli/main.js`). Đã cài `zod` 4.6.7, `nestjs-zod` 5.6.0. `nestjs-zod` xuất `ZodValidationPipe`, `createZodDto`, `ZodValidationException`; class này kế thừa `BadRequestException` và có `getZodError()`. Zod 4.6.7 có `z.config()` và `z.locales.vi`.
- `nest start` có `-e, --exec [binary]`. Mặc định Nest chạy qua shell và nối `[binary, ...args]` bằng dấu cách, nên `--exec "node --env-file-if-exists=../../.env"` dùng được.
- `apps/api/test/setup/global-setup.ts` -- nạp `.env` rồi `.env.example` ở gốc repo (không ghi đè biến đã có), đặt `DATABASE_URL` = DB test, chạy migrate. E2E tạo `AppModule`, nên `ADMIN_ORIGIN` phải có trong `.env.example`.
- `apps/api/test/health.e2e-spec.ts` -- `configureApp(moduleRef.createNestApplication())`; `db-reset-*.e2e-spec.ts` và `settings.e2e-spec.ts` compile `AppModule` hoặc module con.
- `packages/shared/src/index.ts` -- chỉ `export * from './enums'`. Theo architecture mục 4 và 8.5, thông điệp lỗi đặt ở `messages.vi.ts`. Shared test bằng Vitest.
- `package.json` (gốc) -- `dev`: `pnpm db:up && pnpm --filter @license-system/shared build && pnpm -r --parallel dev`. `eslint.config.mjs` áp `globals.node` cho mọi file `.mjs`.
- `.env.example` -- có `DATABASE_URL`, `TEST_DATABASE_URL`, `SEED_ADMIN_*`. Chú thích đầu file nói "api chưa nạp .env; validate env bằng Zod làm ở Story 1.3". Hiện chưa có file `.env` ở gốc repo.
- Phiên bản đã kiểm tra trên npm (2026-12-04): `@nestjs/throttler` 6.8.0 (peer Nest ^11), `nestjs-pino` 5.3.2 (peer `pino` ^10, `pino-http` ^11, Nest ^11.0.8), `pino` 10.4.0, `pino-http` 11.0.0, `helmet` 8.3.0, `cookie-parser` 1.4.7, `@types/cookie-parser` 1.4.10.
- Bẫy đã xác định:
  - `ThrottlerGuard` v6 mặc định ghép tên class, handler và throttler vào khóa đếm, tức là đếm theo từng route. Muốn đếm theo IP phải override `generateKey`.
  - `cors` với `origin` là chuỗi luôn trả đúng chuỗi đó, bất kể request từ origin nào. Phải truyền mảng `[ADMIN_ORIGIN]`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- thêm (ghim chính xác) `@nestjs/throttler` 6.8.0, `nestjs-pino` 5.3.2, `pino` 10.4.0, `pino-http` 11.0.0, `helmet` 8.3.0, `cookie-parser` 1.4.7; devDependency `@types/cookie-parser` 1.4.10. Scripts:
  - `"dev": "nest start --watch --preserveWatchOutput --exec \"node --env-file-if-exists=../../.env\""`;
  - `"start": "node --env-file-if-exists=../../.env dist/main.js"`.
  -- Nạp `.env` giống CLI.
- [x] `packages/shared/src/error-codes.ts`, `packages/shared/src/messages.vi.ts`, `packages/shared/src/index.ts` (+ `error-codes.spec.ts`) -- `ErrorCode` (const object + type): `VALIDATION_ERROR`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `RATE_LIMITED`, `INTERNAL_ERROR`. Type `ApiErrorBody`, `ValidationErrorDetails` (`{ fields: { field: string; message: string }[] }`). `ERROR_MESSAGES: Record<ErrorCode, string>` tiếng Việt, câu ngắn. Test: mọi key bằng value, đều UPPER_SNAKE, mọi mã có thông điệp khác rỗng. -- AGENTS quy tắc 10; frontend (Story 1.5) dùng lại.
- [x] `apps/api/src/config/env.ts` (+ `env.spec.ts`) -- `envSchema` (Zod), `type Env`, `loadEnv(raw)`, `class EnvValidationError`. `loadEnv` coi chuỗi rỗng là thiếu; message có một dòng cho mỗi biến sai, nêu tên biến. Unit test phủ 4 dòng env của Matrix. -- TCCN 1.
- [x] `apps/api/src/config/config.module.ts` -- module `@Global`, provider token `ENV` (`useFactory: () => loadEnv(process.env)`), export `ENV`. -- Một nguồn cấu hình cho cả app.
- [x] `apps/api/src/common/errors/app.exception.ts`, `apps/api/src/common/filters/all-exceptions.filter.ts` (+ `all-exceptions.filter.spec.ts`) -- `AppException(status, code, details?, message?)`. Filter `@Catch()` ánh xạ theo Design Notes và log lỗi 500 bằng `PinoLogger`. Unit test phủ các dòng lỗi của Matrix (Zod, JSON hỏng, HttpException, AppException, lỗi lạ, 429). -- TCCN 3.
- [x] `apps/api/src/common/validation/zod-locale.ts` -- `z.config(z.locales.vi())`, import để lấy side effect ở đầu `app.module.ts`. -- Thông điệp trường bằng tiếng Việt.
- [x] `apps/api/src/common/logging/logging.module.ts` -- `LoggerModule.forRootAsync` inject `ENV` và token `LOG_DESTINATION` (mặc định là stdout của pino; test override bằng stream thu log). Tùy chọn `pinoHttp` theo Design Notes. -- TCCN 2.
- [x] `apps/api/src/common/throttle/ip-throttler.guard.ts` -- `IpThrottlerGuard extends ThrottlerGuard`, override `getTracker` (`req.ips[0] ?? req.ip`) và `generateKey` (`${name}:${tracker}`). -- TCCN 5.
- [x] `apps/api/src/app.module.ts` -- imports `ConfigModule`, `LoggingModule`, `ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] })`. Providers `APP_PIPE` (`ZodValidationPipe`), `APP_FILTER` (`AllExceptionsFilter`), `APP_GUARD` (`IpThrottlerGuard`). -- Gắn các phần trên vào app.
- [x] `apps/api/src/app.setup.ts` -- `configureApp(app: NestExpressApplication)` lấy `Env` qua `app.get(ENV)`, rồi gọi theo thứ tự:
  - `setGlobalPrefix('api')`;
  - `set('trust proxy', 1)`;
  - `useLogger(app.get(Logger))`;
  - `use(helmet())`;
  - `use(cookieParser())`;
  - `enableCors({ origin: [env.ADMIN_ORIGIN], credentials: true })`.
  -- TCCN 4, 5.
- [x] `apps/api/src/main.ts` (+ `main.spec.ts`) -- `export async function main(rawEnv, out, createApp)`:
  - gọi `loadEnv`; gặp `EnvValidationError` thì in `out.error(message)` và trả 1, không gọi `createApp`;
  - nếu không thì tạo app (`bufferLogs: true`), `configureApp`, `enableShutdownHooks`, `listen(env.PORT)`, trả 0;
  - khối `if (require.main === module)` đặt `process.exitCode`.
  Unit test: env thiếu → 1, stderr nêu tên biến, `createApp` không được gọi. -- TCCN 1.
- [x] `apps/api/test/support/probe.module.ts`, `apps/api/test/support/create-test-app.ts` -- `ProbeController` dưới `@Controller('test-probe')`:
  - `POST validate` (DTO Zod `{ name, age }`);
  - `POST echo` (trả `{ ok: true }`);
  - `GET cookies`;
  - `GET boom`, `GET forbidden`, `GET conflict` (ném lỗi tương ứng).
  `createTestApp({ logDestination? })` compile `AppModule` + `ProbeModule`, override `LOG_DESTINATION` khi có, `createNestApplication<NestExpressApplication>({ bufferLogs: true })`, `configureApp`, `init`. -- Endpoint chỉ cho test.
- [x] `apps/api/test/errors.e2e-spec.ts`, `logging.e2e-spec.ts`, `security.e2e-spec.ts` (CORS, helmet, cookie), `throttle.e2e-spec.ts` -- mỗi file phủ các dòng tương ứng của Matrix qua HTTP thật (supertest).
  - `logging`: đặt `process.env.LOG_LEVEL = 'info'` trước khi compile và khôi phục sau đó; parse từng dòng log bằng `JSON.parse`.
  - `throttle`: đặt header `X-Forwarded-For` cho từng request.
  -- TCCN 2–5.
- [x] `apps/api/test/health.e2e-spec.ts` -- đổi sang `createTestApp()`; giữ nguyên hai test hiện có. `apps/api/test/setup/global-setup.ts`: đặt `process.env.LOG_LEVEL ??= 'silent'` trước khi nạp file env, để e2e không in log. -- Tương thích với `configureApp` mới.
- [x] `scripts/ensure-env.mjs`, `package.json` (gốc) -- script chép `.env.example` thành `.env` khi chưa có và in "Đã tạo .env từ .env.example". `dev` gốc chạy script này sau `db:up`. -- Giữ TCCN 1 của Story 1.1 (repo vừa clone chạy được `pnpm dev`).
- [x] `.env.example` -- thêm:
  - `ADMIN_ORIGIN=http://localhost:5173`;
  - `PORT=3000`;
  - dòng chú thích `# LOG_LEVEL=info` (các mức của pino, kể cả `silent`).
  Sửa chú thích đầu file: api và CLI nạp `.env` ở gốc repo; `pnpm dev` tự tạo `.env` từ file này nếu chưa có. -- DoD.
- [x] `docs/planning/architecture.md` -- mục 3: thêm các dòng thư viện mới vào bảng phiên bản. Mục 12: thêm `PORT=3000`, `LOG_LEVEL=info` vào khối biến, và một câu: "api validate env bằng schema Zod trong `src/config/env.ts`; story dùng biến mới thì thêm vào schema đó". -- Tài liệu khớp code.

**Acceptance Criteria:**
- Given `.env` (hoặc môi trường) thiếu `DATABASE_URL`, when chạy `node dist/main.js` sau `pnpm build`, then tiến trình thoát mã khác 0 và stderr nêu `DATABASE_URL`, không có stack trace của Nest.
- Given API đang chạy, when gửi request có body chứa `password` và `token`, then mỗi dòng log là JSON, dòng log request có `requestId`, và không dòng nào chứa giá trị của `password`, `token`, header `Authorization` hay `Cookie`.
- Given endpoint nhận body theo schema Zod, when gửi body sai ở hai trường, then nhận 400 `{ error: { code: "VALIDATION_ERROR", message, details } }`, `details.fields` liệt kê đúng hai trường, `message` tiếng Việt. Route không tồn tại và lỗi không lường trước cũng trả dạng `{ error: { code, message, details } }`.
- Given API chạy với `ADMIN_ORIGIN` đã đặt, when gọi từ origin `ADMIN_ORIGIN` và từ origin khác, then chỉ `ADMIN_ORIGIN` được CORS cho phép; phản hồi có header của helmet; cookie trong request được đọc ra.
- Given throttler bật và `trust proxy` = 1, when IP A (qua `X-Forwarded-For`) gửi vượt 300 request / phút rồi IP B gửi request, then IP A nhận 429 `RATE_LIMITED` còn IP B được phục vụ.
- Given repo không có `.env`, when chạy `pnpm dev`, then `.env` được tạo từ `.env.example`, `GET localhost:3000/api/health` và `GET localhost:5173/api/health` đều trả `{"status":"ok"}`.

## Implementation Notes

- Thư viện: đúng danh sách ở Tasks, ghim chính xác. Không thêm thư viện nào khác.
- `IpThrottlerGuard.getTracker` chuẩn hóa IP bằng `normalizeIp` của `@nestjs/throttler`, giống guard mặc định: IPv4-mapped IPv6 thành IPv4, IPv6 gộp theo subnet /64. IPv4 giữ nguyên. Lý do: giữ cơ chế chống xoay địa chỉ IPv6 của thư viện, quan trọng cho khóa đăng nhập theo IP ở Story 1.4. Khi `req.ip` là `undefined` (socket đã đóng) thì tracker là `unknown`.
- Lỗi body-parser: filter nhận mọi `type` của body-parser / raw-body (`entity.`, `request.`, `charset.`, `encoding.`, `parameters.`, `querystring.`), không chỉ `entity.*`. Nhờ vậy 415 (charset lạ) thành `BAD_REQUEST`, không thành 500. Object lỗi có status 4xx nhưng không mang `type` như vậy (ví dụ lỗi của HTTP client gọi ra ngoài) vẫn là 500.
- JSON hỏng: Nest tự đổi `SyntaxError` của body-parser thành `BadRequestException` (`RoutesResolver.mapExternalException`) rồi chuyển tới filter toàn cục, nên không cần error middleware Express.
- Hạn chế đã biết: body-parser chạy trước middleware của Nest (pino-http). Request có JSON hỏng hoặc quá lớn vẫn trả đúng định dạng lỗi, nhưng không có dòng log request và không có header `X-Request-Id`. Chưa sửa vì cần đổi cách gắn logger; ghi lại để PO cân nhắc.
- Filter:
  - HttpException có status ngoài 400–599 thì trả 500 `INTERNAL_ERROR`.
  - Mọi status ≥ 500, kể cả HttpException 5xx, đều log `{ err }` mức error.
  - Header đã gửi (ví dụ đang stream) thì chỉ `res.end()`.
- `AllExceptionsFilter` inject thẳng `PinoLogger` (TRANSIENT) rồi `setContext`, không dùng `@InjectPinoLogger`. Lý do: decorator này chỉ hoạt động nếu file filter được nạp trước `LoggerModule.forRootAsync`, tức phụ thuộc thứ tự import.
- `loadEnv` coi chuỗi chỉ có khoảng trắng như chuỗi rỗng (giống CLI). Thông điệp lỗi không bao giờ in giá trị của biến.
- `LOG_DESTINATION` mặc định là `null`, nghĩa là pino tự ghi ra stdout. Nest không nhận provider `useValue: undefined`.
- nestjs-pino giữ một instance pino-http gốc cho cả tiến trình, tạo ở app đầu tiên. Mỗi file e2e có registry module riêng của Jest nên không ảnh hưởng nhau; trong một file, nếu cần đọc log thì chỉ tạo một app (đã ghi chú trong `create-test-app.ts`).
- Ngoài danh sách test của plan:
  - probe thêm `GET set-cookie` (chỉ trong `test/`) để kiểm tra log che `set-cookie`;
  - e2e thêm 413 `PAYLOAD_TOO_LARGE`, preflight CORS, header helmet trên phản hồi lỗi, và trường hợp client tự gửi `X-Request-Id` (bị bỏ qua).
- Kiểm thử đột biến (sửa tạm rồi khôi phục): bỏ override `generateKey`, bỏ `trust proxy`, đặt `trust proxy = true`, truyền `origin` dạng chuỗi. Cả bốn trường hợp đều làm e2e `throttle` hoặc `security` đỏ.
- Proxy của Vite khi dev không thêm `X-Forwarded-For`, nên request qua cổng 5173 đều mang IP `::1`. Chỉ ảnh hưởng môi trường dev.
- Kết quả kiểm thử:
  - `pnpm lint`, `pnpm typecheck`: xanh. `pnpm install --frozen-lockfile`: khớp lockfile.
  - `pnpm test`: xanh (api 90 test / 9 suite, gồm `env.spec.ts`, `all-exceptions.filter.spec.ts`, `main.spec.ts`; shared 7 / 2, gồm `error-codes.spec.ts`; admin 2 / 2).
  - `pnpm --filter api test:e2e`: xanh hai lần liên tiếp (69 test / 11 suite, gồm `errors`, `logging`, `security`, `throttle`).
  - `pnpm build`, rồi `env -i PATH="$PATH" node dist/main.js`: `exit=1`, stderr gồm dòng tiêu đề và hai dòng `DATABASE_URL: thiếu`, `ADMIN_ORIGIN: thiếu`, không có stack. Với file env chỉ thiếu `DATABASE_URL` (nạp bằng `--env-file-if-exists`): `exit=1`, chỉ nêu `DATABASE_URL`.
  - `pnpm dev` khi chưa có `.env` (chạy trong process group riêng, kill cả group): in "Đã tạo .env từ .env.example". `curl -i localhost:3000/api/health` trả 200 `{"status":"ok"}`, có `X-Request-Id` và header helmet. `curl localhost:5173/api/health` trả `{"status":"ok"}`. Log stdout là JSON có `requestId`. Sau đó đã xóa `.env` vừa tạo và chạy `pnpm db:down`.
- Sửa sau review (6 mục): filter đưa `AppException` có status ngoài 400–599 về 500 `INTERNAL_ERROR` (thêm unit test); `ERROR_MESSAGES.FORBIDDEN` đổi thành "Bạn không có quyền với dữ liệu này." theo ux-design mục 5; e2e throttle gộp phần kiểm tra XFF giả mạo vào test đầu để chạy độc lập; `.env.example` thêm dòng chú thích `NODE_ENV` và ghi rõ đổi `PORT` thì phải đổi `API_TARGET` trong `apps/admin/vite.config.ts`; doc comment `ValidationFieldError.field` ghi rõ `field` rỗng là lỗi của cả body.

## Plan Change Log

## Review Triage Log

### 2026-12-05 — Review pass
- verdicts: 8 findings — high 0, medium 0, low 8, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Nhánh `AppException` của filter không kiểm tra status 400–599: `AppException(200, …)` trả 200 kèm thân lỗi, status sai (0, 1000) làm `res.status()` ném lỗi trong filter.
    - Đã sửa: áp cùng điều kiện `isErrorStatus`; ngoài khoảng đó thì trả 500 `INTERNAL_ERROR`. Có thêm unit test.
    - Riêng ý "AppException 5xx trả message tùy ý" không phải lỗi: message của `AppException` là thông điệp tiếng Việt do code chủ động đặt cho người dùng.
  - `[low]` `[patch]` `ERROR_MESSAGES.FORBIDDEN` lệch với ux-design mục 5 ("Bạn không có quyền với dữ liệu này"). Đã đổi thành "Bạn không có quyền với dữ liệu này."
  - `[low]` `[patch]` Test XFF giả mạo trong `throttle.e2e-spec.ts` chỉ đạt khi test trước đã dùng hết lượt của IP A. Đã gộp vào cuối test đầu; chạy riêng (`test/throttle`) xanh.
  - `[low]` `[patch]` `NODE_ENV` có trong schema env nhưng thiếu ở `.env.example`. Đã thêm dòng chú thích `# NODE_ENV=development`.
    - Ý "api không dùng NODE_ENV, trái mục Never" không đúng: Express đọc `NODE_ENV` (finalhandler chỉ ẩn stack khi `production`), và architecture mục 12 có biến này.
    - Ý "chặn giá trị lạ như `staging`" là chủ ý của Design Notes.
  - `[low]` `[patch]` Chú thích `PORT` trong `.env.example` ngầm nói proxy Vite đi theo `PORT`, trong khi `vite.config.ts` ghi cứng `http://localhost:3000`. Đã sửa chú thích: đổi `PORT` thì đổi cả `API_TARGET`.
  - `[low]` `[reject]` `main(rawEnv, …)` lấy `PORT` từ `rawEnv`, nhưng provider `ENV` đọc lại `process.env`. Lý do bỏ qua:
    - Lời gọi duy nhất (`require.main`) truyền chính `process.env`, nên khi chạy thật không gặp.
    - Sửa phải đổi `ConfigModule` thành dynamic module nhận env, vượt quá một sửa trực tiếp.
  - `[low]` `[patch]` Issue Zod có `path` rỗng cho ra `field: ''`, mà hợp đồng chưa nói nghĩa của nó. Đã ghi vào doc comment của `ValidationFieldError`: `field` rỗng là lỗi của cả body.
  - `[low]` `[reject]` `scripts/ensure-env.mjs` (TCCN 6) không có test tự động. Lý do bỏ qua:
    - TCCN 6 là tiêu chí chống hồi quy của Story 1.1 TCCN 1. Nó đã được chạy thật hai lần (subagent, và phiên chính sau khi vá): `.env` được tạo, hai cổng trả ok, sau đó xóa.
    - Gốc repo chưa có test runner; thêm một bộ test cho script 20 dòng vượt quá một sửa trực tiếp.
    - Năm TCCN của ticket đều có test tự động.

## Design Notes

**Schema env:**
- `NODE_ENV`: enum `development | test | production`, mặc định `development`.
- `PORT`: `z.coerce.number().int().min(1).max(65535)`, mặc định 3000.
- `DATABASE_URL`: URL giao thức `postgres` hoặc `postgresql`.
- `ADMIN_ORIGIN`: URL http/https, và `new URL(v).origin === v`.
- `LOG_LEVEL`: enum mức của pino, kể cả `silent`; mặc định `info`.
- Trước khi parse, đổi `''` thành `undefined`, để biến rỗng được báo là thiếu.

Thông điệp lỗi:
```
Cấu hình môi trường không hợp lệ:
- DATABASE_URL: thiếu
- ADMIN_ORIGIN: phải là origin http(s), ví dụ https://admin.example.com (không có / cuối)
```

**Ánh xạ lỗi (`AllExceptionsFilter`):**
- `ZodValidationException` → 400 `VALIDATION_ERROR`. `details.fields` lấy từ `getZodError().issues`: `field` là `path.join('.')`, `message` là `issue.message` (tiếng Việt nhờ `z.locales.vi`).
- `AppException` → status, code, details và message của nó. Message mặc định là `ERROR_MESSAGES[code]`.
- `HttpException` khác → giữ status, code theo bảng: 400 `BAD_REQUEST`, 401 `UNAUTHORIZED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 413 `PAYLOAD_TOO_LARGE`, 429 `RATE_LIMITED`. Status 4xx khác dùng `BAD_REQUEST`, 5xx dùng `INTERNAL_ERROR`. Message lấy từ `ERROR_MESSAGES`, không dùng message gốc.
- Lỗi của body-parser (object có `status` hoặc `statusCode` 4xx số và `type` dạng `entity.*`) → giữ status, ánh xạ như trên. Nếu Nest không chuyển lỗi JSON hỏng tới filter, thì thêm một error middleware Express trả cùng định dạng, và ghi lý do vào Implementation Notes.
- Còn lại → 500 `INTERNAL_ERROR`, `details: {}`. Log `{ err }` ở mức error.

**pinoHttp:**
- `level: env.LOG_LEVEL`.
- `genReqId`: luôn sinh `randomUUID()` và đặt header phản hồi `X-Request-Id`. Không nhận ID từ client, để tránh chèn log.
- `customProps: (req) => ({ requestId: req.id })`.
- `redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'], censor: '[REDACTED]' }`.
- Không thêm serializer body: pino-http mặc định không log body.

**Throttler:** `ttl` 60 000 ms, `limit` 300. Khóa đếm `${name}:${tracker}` cho tổng ngân sách mỗi IP trên mọi route, đúng "300 request / phút / IP" ở architecture mục 11. Story 1.4 thêm throttler riêng cho đăng nhập.

**`.env`:** api (`dev`, `start`) và CLI cùng nạp `../../.env` bằng `--env-file-if-exists`; biến có sẵn trong môi trường được ưu tiên. Không lấy giá trị dự phòng từ `.env.example` lúc chạy, vì TCCN 1 đòi `.env` thiếu biến thì phải dừng. Thay vào đó, `pnpm dev` tự tạo `.env` khi chưa có.

## Verification

**Commands:**
- `pnpm install && pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh cả ba package, gồm `env.spec.ts`, `all-exceptions.filter.spec.ts`, `main.spec.ts`, `error-codes.spec.ts`.
- `pnpm db:up && pnpm --filter api test:e2e` -- expected: xanh, gồm `errors`, `logging`, `security`, `throttle` và mọi suite cũ; chạy hai lần liên tiếp vẫn xanh.
- `pnpm build && (cd apps/api && env -i PATH="$PATH" node dist/main.js; echo "exit=$?")` -- expected: `exit=1`, stderr nêu `DATABASE_URL` và `ADMIN_ORIGIN`, không có stack trace.
- Chạy `pnpm dev` khi chưa có `.env` (bọc trong script riêng, chạy trong process group riêng rồi kill cả group; không dùng `pkill -f`), rồi `curl -i localhost:3000/api/health` và `curl localhost:5173/api/health`. Expected:
  - `.env` được tạo;
  - phản hồi 200 `{"status":"ok"}`, có header `X-Request-Id` và header helmet;
  - log trên stdout là JSON có `requestId`.
  Xong thì xóa `.env` vừa tạo (trước đó repo chưa có) và chạy `pnpm db:down`.

**Manual checks (if no CLI):**
- `git status`: không có `.env`, `dist/`, `apps/api/src/generated/`.

## Auto Run Result

Status: built

**Tóm tắt:**
- Env được validate bằng schema Zod (`src/config/env.ts`).
  - Thiếu hoặc sai biến thì API in danh sách biến lỗi rồi thoát mã 1, không in stack trace.
  - `ConfigModule` toàn cục cung cấp token `ENV`.
- Log JSON bằng nestjs-pino:
  - mỗi request có `requestId`, trả về trong header `X-Request-Id`;
  - log không ghi body;
  - che các header `Authorization`, `Cookie`, `Set-Cookie`.
- Lỗi API thống nhất dạng `{ error: { code, message, details } }`:
  - `AllExceptionsFilter`, `AppException`, `ZodValidationPipe` toàn cục;
  - mã lỗi và thông điệp tiếng Việt nằm trong `packages/shared`;
  - thông báo Zod theo locale `vi`.
- Bảo mật:
  - helmet, cookie-parser;
  - CORS chỉ cho `ADMIN_ORIGIN`, có `credentials`;
  - `trust proxy` = 1.
- Throttler 300 request / 60 giây cho mỗi IP, tính chung mọi route. IP lấy từ `X-Forwarded-For`, đi qua `normalizeIp`.
- `pnpm dev` ở gốc tự tạo `.env` từ `.env.example` khi chưa có `.env`, nên repo mới vẫn chạy được (chống hồi quy Story 1.1 TCCN 1).

**File thay đổi:**
- `packages/shared/src/error-codes.ts` (+ spec), `messages.vi.ts`, `index.ts`: enum `ErrorCode`, type `ApiErrorBody`, `ValidationFieldError`, và `ERROR_MESSAGES`.
- `apps/api/src/config/{env,config.module}.ts` (+ `env.spec.ts`): schema env, `loadEnv`, `EnvValidationError`, token `ENV`.
- `apps/api/src/common/errors/app.exception.ts`: lỗi nghiệp vụ có `code`, `details`.
- `apps/api/src/common/filters/all-exceptions.filter.ts` (+ spec): đổi mọi lỗi sang định dạng chuẩn; lỗi không lường trước trả 500 và ghi log.
- `apps/api/src/common/logging/logging.module.ts`: cấu hình pino-http, `requestId`, redact, `LOG_DESTINATION` cho test.
- `apps/api/src/common/throttle/ip-throttler.guard.ts`: chọn IP thật và đặt key theo IP.
- `apps/api/src/common/validation/zod-locale.ts`: bật locale `vi` cho Zod.
- `apps/api/src/app.module.ts`, `app.setup.ts`: đăng ký pipe, filter và guard toàn cục; middleware helmet, cookie, CORS, `trust proxy`.
- `apps/api/src/main.ts` (+ `main.spec.ts`): `main()` có thể test, thoát mã 1 khi env sai.
- `apps/api/test/{errors,logging,security,throttle}.e2e-spec.ts`: e2e cho TCCN 2–5.
- `apps/api/test/support/{probe.module,create-test-app}.ts`: route thử chỉ dùng trong test, cùng hàm dựng app giống production.
- `apps/api/test/health.e2e-spec.ts`, `test/setup/global-setup.ts`: dùng `createTestApp()`; e2e mặc định `LOG_LEVEL=silent`.
- `apps/api/package.json`, `pnpm-lock.yaml`:
  - thêm `@nestjs/throttler`, `nestjs-pino`, `pino`, `pino-http`, `helmet`, `cookie-parser`, `@types/cookie-parser`;
  - script `dev` và `start` nạp `../../.env`.
- `scripts/ensure-env.mjs`, `package.json`: `pnpm dev` tạo `.env` khi thiếu.
- `.env.example`: `ADMIN_ORIGIN`, `PORT` (ghi chú phải đổi theo `API_TARGET`), `# NODE_ENV`, `# LOG_LEVEL`.
- `docs/planning/architecture.md`:
  - mục 3 thêm phiên bản các thư viện mới;
  - mục 12 thêm `PORT`, `LOG_LEVEL` và câu về schema env.

**Review (quick, 1 lượt):** 8 phát hiện, đều `low`.
- Đã vá 6:
  - status của `AppException` nằm ngoài khoảng 400–599 thì trả 500 (có unit test);
  - câu thông báo `FORBIDDEN` theo ux-design mục 5;
  - test XFF giả mạo không còn phụ thuộc test trước;
  - `.env.example` thêm `NODE_ENV`;
  - chú thích `PORT` nhắc đổi cả `API_TARGET`;
  - ghi nghĩa của `field` rỗng.
- Hoãn 0.
- Bỏ qua 2 (lý do chi tiết ở Review Triage Log):
  - `main(rawEnv)` khác nguồn với provider `ENV`. Lời gọi thật truyền chính `process.env`; sửa phải đổi `ConfigModule` thành dynamic module.
  - `ensure-env.mjs` không có test tự động. Đã chạy thật hai lần; gốc repo chưa có test runner; năm TCCN của ticket đều có test.

**Follow-up review:** `false`. Đã vá 6 mục `low`; không có `high` hay `medium` nào được vá.

**Kiểm chứng** (phiên chính, sau khi vá; Node 24.9.0, Postgres 18):
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 7, api 93 trong 9 suite, admin 2).
- `pnpm --filter api test:e2e`: xanh hai lần liên tiếp (11 suite, 68 test, khoảng 5 giây). Chạy riêng `test/throttle` cũng xanh.
- `pnpm build`, rồi `env -i PATH=… node dist/main.js`: mã thoát 1; stderr nêu `DATABASE_URL: thiếu` và `ADMIN_ORIGIN: thiếu`; không có stack trace.
- `pnpm dev` khi repo chưa có `.env` (chạy trong process group riêng):
  - `.env` được tạo;
  - `localhost:3000/api/health` và `localhost:5173/api/health` đều trả `{"status":"ok"}`, có HSTS, `nosniff` và `X-Request-Id`;
  - route lạ trả `NOT_FOUND` đúng định dạng chuẩn;
  - log stdout là JSON có `requestId`.
  - Sau đó đã xóa `.env` và chạy `pnpm db:down`.
- Mỗi dòng của Matrix có test đã chạy và đạt; không test nào bị bỏ qua.

**Rủi ro còn lại:**
- Lỗi JSON hỏng và lỗi 413 không có dòng log request và không có `X-Request-Id`, vì body-parser chạy trước pino-http. Phản hồi vẫn đúng định dạng chuẩn.
- Mỗi process chỉ có một logger pino gốc. File e2e nào đọc log thì phải tự tạo app riêng.
- Khi chạy dev, request qua proxy Vite đều mang IP `::1`, nên dùng chung một hạn mức throttle. Production đi qua Caddy thì không gặp.
- `main(rawEnv)` chưa thống nhất với provider `ENV` (xem mục Bỏ qua).
- TCCN 6 (`pnpm dev` tự tạo `.env`) chỉ được kiểm tra bằng tay.
