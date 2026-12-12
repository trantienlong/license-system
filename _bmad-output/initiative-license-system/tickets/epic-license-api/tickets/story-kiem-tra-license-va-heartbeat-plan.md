---
title: 'Story 3.3: Kiểm tra license và heartbeat'
type: feature
ticket: '3'
created: '2026-12-12'
status: built
baseline_revision: '26e9b6a555cdce58b022f2736afad26380f1c747'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-kiem-tra-license-va-heartbeat.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Phần mềm của khách chưa có endpoint nào để biết license còn chạy được không: chưa có `ClientSessionGuard`, chưa có envelope payload v1 (architecture 8.1), chưa cộng phút sử dụng, chưa chặn phiên đã kết thúc, chưa giới hạn 30 lần / phút / phiên (FR-61, 62, 66, 67 phần server, FR-75, 76; NFR-02).

**Approach:** `ClientSessionGuard` (token phiên băm sha256 → phiên + thiết bị, kiểm header) gắn `req.clientSession`; guard giới hạn tần suất theo phiên; `POST /api/client/license/check` và `/heartbeat` chạy một transaction khóa dòng khách rồi dòng phiên, cập nhật `lastHeartbeatAt` / `lastSeenAt` / `appVersion` (heartbeat thêm upsert `UsageDaily`), xây payload v1 đủ khóa 8.1 rồi ký bằng `LicenseSigner`. Mọi lần bị từ chối ghi một dòng log JSON mức warn. Đo tải bằng autocannon (script riêng).

## Boundaries & Constraints

**Always:**
- `status` theo 8.1: `DELETED` > `LOCKED` > `PENDING_PAYMENT` (`expiresAt` null) / `EXPIRED` (`expiresAt <= now`) > `TRIAL` (`isTrial`) / `ACTIVE`. Không dùng `customerStatus()`, không bao giờ `EXPIRING_SOON`. `reason` = `lockedReason` chỉ khi `LOCKED`, còn lại `null`.
- `daysLeft` = `daysLeft(expiresAt, now)` (`vnTime`), `null` khi `expiresAt` null; `warn = daysLeft !== null && daysLeft <= warnDays`; `offlineValidUntil = min(now + offlineGraceHours, expiresAt)` chỉ với `ACTIVE`/`TRIAL`, còn lại `null`; `heartbeatSec = heartbeatIntervalMinutes × 60`. Thời gian từ `CLOCK`; ngày `UsageDaily` = `vnDate(now)`.
- Payload v1 đúng thứ tự khóa 8.1: `v, status, reason, customerId, customerCode, deviceId, fingerprint, sessionId, expiresAt, daysLeft, warn, serverTime, offlineValidUntil, heartbeatSec, nonce, update, announcements`; `update: null`, `announcements: []`; thời gian là `toISOString()`.
- Heartbeat: `delta = min(max(now − lastHeartbeatAt, 0), 2 × interval)`, cộng `round(delta / 60 s)` phút vào `UsageDaily(customerId, vnDate(now))` bằng `$executeRaw` có tham số (`INSERT … ON CONFLICT … DO UPDATE SET "minutes" = "UsageDaily"."minutes" + EXCLUDED."minutes"`; bỏ qua khi 0 phút). Check không cộng phút. Cả hai đặt `ClientSession.lastHeartbeatAt = now`, `ClientSession.appVersion`, `Device.lastSeenAt`/`appVersion`, `Customer.lastSeenAt = now`.
- Một transaction cho mỗi request, khóa `Customer` (FOR UPDATE) trước rồi `ClientSession` (FOR UPDATE) — cùng thứ tự với `CustomersService.lockInScope` (reset mật khẩu kết thúc phiên dưới khóa khách) để không deadlock. Dưới khóa, phiên đã kết thúc thì trả 401 như guard.
- Guard không kết thúc phiên, không ghi DB; khóa và xóa mềm khách không chặn ở guard. Phản hồi lỗi không có envelope.
- Log từ chối: một dòng mức warn có `code`, `sessionId`, `customerId` (khi tìm được phiên), `ip` (`clientIp`), `fingerprint`, `appVersion` (giá trị header, cắt 200 ký tự), không bao giờ có token phiên hay `tokenHash`.
- Bộ đếm tần suất trong bộ nhớ theo `sessionId`, cửa sổ trượt 60 s theo `CLOCK`, 30 lần gộp check + heartbeat; lần bị chặn không tính; `IpThrottlerGuard` (300 / phút / IP) giữ nguyên.

**Never:**
- Không làm login, tạo phiên / thiết bị, `403 MUST_CHANGE_PASSWORD` ở guard (Story 3.2); khối `update`, `UPDATE_REQUIRED`, so sánh semver (Story 3.4); `announcements` (Story 3.5); `/account`, `/renewal-info`, change-password, logout (Story 3.6); thu hồi thiết bị / đá phiên (Story 3.7); `client-sdk/PROTOCOL.md` (Story 4.1).
- Không thêm bảng, cột, migration, audit action, `AuditLog`, `LoginEvent`; không lưu trạng thái khách; không gắn khách vào `req.user`.
- Không thêm dòng ma trận phạm vi cho `/api/client/*` (Decision (a) của epic). Không chạm admin UI, `.env`, checkout chính.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Check thường (TCCN 1, 11) | còn hạn 10 ngày, phiên mở trên F, header đúng, `{nonce}` | 200 `{envelope}` xác minh được; payload đủ 17 khóa, `ACTIVE`, đúng `nonce`, `fingerprint` F, `sessionId`, `deviceId`, `customerId`/`customerCode` của K, `daysLeft` 10, `warn` false, `heartbeatSec` 300 (đổi setting thành 3 → 180) | — |
| Offline (TCCN 2) | còn 10 ngày / còn 3 giờ / hết hạn, `offlineGraceHours` 24 | `serverTime`+24h / `expiresAt` / `null` | — |
| Thứ tự trạng thái (TCCN 3) | xóa+khóa; khóa+hết hạn; hết hạn 1 s; `expiresAt` null; thử còn 1 ngày `warnDays` 2 | `DELETED`; `LOCKED`+`reason`; `EXPIRED`; `PENDING_PAYMENT` (`daysLeft` null); `TRIAL` `warn` true; mọi phiên vẫn mở | — |
| Phiên kết thúc (TCCN 5) | `endReason` DEVICE_REVOKED / PASSWORD_RESET / KICKED_BY_NEW_LOGIN / LOGOUT / REVOKED_BY_ADMIN; phiên mở trên máy `revokedAt` | check và heartbeat: 401 `DEVICE_REVOKED`/`PASSWORD_RESET`/`SESSION_REVOKED`×3/`DEVICE_REVOKED`, thân `{error:{code,message,details:{}}}` | không envelope, log warn |
| Sai thiết bị (TCCN 6) | header hex hợp lệ ≠ F; header thiếu / chữ hoa / 63 ký tự; `X-App-Version` thiếu / không semver | 401 `SESSION_REVOKED`; 400 `VALIDATION_ERROR` (`details.fields[].field` là tên header); phiên vẫn mở | log warn |
| Token (TCCN 11) | thiếu `Authorization`; token lạ; access token web admin hợp lệ | 401 `SESSION_REVOKED` | log warn không `sessionId` |
| Body | `nonce` thiếu / không phải base64url 16 byte (22 ký tự) | 400 `VALIDATION_ERROR` field `nonce` | — |
| Tần suất (TCCN 9) | P gọi 31 lần trong một phút; Q gọi cùng lúc; tua 61 s | lần 31 của P 429 `RATE_LIMITED` + `Retry-After`; Q 200; sau tua P 200 | log warn |

</intent-contract>

## Code Map

- `apps/api/src/modules/license/license-signer.ts` -- `LicenseSigner.sign(payload)` → `{kid, license, sig}`; `license-signer.module.ts` (import, không @Global). Không đổi hành vi.
- `apps/api/src/common/auth/jwt-admin.guard.ts` -- `bearerToken(header)` dùng lại. `admin-request.ts`, `current-user.decorator.ts` -- mẫu kiểu request và param decorator. `common/audit/audit-record.ts` lấy actor từ `req.user`: không đụng.
- `apps/api/src/modules/admin-auth/refresh-tokens.service.ts:38` -- mẫu băm sha256 hex. `login-attempts.service.ts` -- mẫu bộ đếm trong bộ nhớ theo `CLOCK`, dọn khi vượt ngưỡng.
- `apps/api/src/common/http/client-ip.ts` -- `clientIp(req)`; `common/throttle/ip-throttler.guard.ts` (APP_GUARD, giữ nguyên). `common/time/clock.ts` (`CLOCK`), `common/time/vnTime.ts` (`daysLeft`, `vnDate`).
- `apps/api/src/common/errors/app.exception.ts` -- `AppException(status, code, details)`; `common/filters/all-exceptions.filter.ts` trả thân lỗi chung và là mẫu `PinoLogger` + `setContext`; `common/logging/logging.module.ts` che `req.headers.authorization`.
- `apps/api/src/modules/settings/settings.service.ts:127` -- `get('license')` → `warnDays`, `offlineGraceHours`, `heartbeatIntervalMinutes` (mặc định 2, 24, 5; `defaults.ts`). `SettingsModule` export `SettingsService`.
- `apps/api/src/modules/customers/customers.service.ts:554,634` -- reset mật khẩu kết thúc phiên `PASSWORD_RESET` dưới khóa khách (`lockInScope` → `SELECT … FOR UPDATE`); mẫu `$queryRaw` khóa dòng ở dòng 639.
- `apps/api/prisma/schema.prisma` -- `Customer` (`lockedReason`, `lastSeenAt`), `Device` (`fingerprintHash`, `revokedAt`, `appVersion`, `lastSeenAt`), `ClientSession` (`tokenHash` unique, `lastHeartbeatAt`, `endedAt`, `endReason`, `appVersion`), `UsageDaily` (khóa `customerId, date`). Bảng/cột SQL viết như tên Prisma, có ngoặc kép. Không đổi schema.
- `apps/api/src/app.module.ts` -- thêm `LicenseModule`.
- `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`, `index.ts`; `schemas/fields.ts` (mẫu thông điệp Zod tiếng Việt).
- `apps/api/test/support/create-test-app.ts` (`{clock, logDestination}`), `fake-clock.ts`, `capture-stream.ts` (`waitForLine`), `license-envelope.ts` (`verifyEnvelope`, `decodeLicense`), `sales-data.ts` (`createCustomer`, `createDevice`; `createClientSession` có `tokenHash` giả), `scope-actors.ts` (`createScopeActors`, `asStaff`), `logging.e2e-spec.ts` (đặt `LOG_LEVEL` trước khi tạo app; mỗi file đọc log một app), `test/jest-e2e.json` (mẫu config), `setup/global-setup.ts` (khóa `k1` tạm, DB test).
- `apps/api/package.json` -- scripts `test:e2e`; thêm `test:load`. `docs/planning/architecture.md` mục 3 bảng phiên bản.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- thêm `SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET` (chú thích Story 3.3) với thông điệp đúng bảng 8.5; spec khẳng định từng chuỗi -- TCCN 5.
- [x] `packages/shared/src/license-status.ts`, `license-status.spec.ts`, `index.ts` -- `LicenseStatus` (7 giá trị 8.1), `LICENSE_PAYLOAD_VERSION = 1`, `LicenseEnvelope {kid, license, sig}`, `LicenseUpdateInfo`, `LicenseAnnouncement`, `LicensePayloadV1` (khóa theo 8.1, `update: LicenseUpdateInfo | null`), `LicenseCheckResponse { envelope }`; export `LICENSE_PAYLOAD_KEYS` (mảng 17 khóa đúng thứ tự) để test so khóa.
- [x] `packages/shared/src/schemas/client-license.ts`, `client-license.spec.ts`, `index.ts` -- `FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/` + `fingerprintSchema`; `SEMVER_PATTERN` (regex semver.org) + `appVersionSchema` (tối đa 64 ký tự); `CLIENT_NONCE_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/` + `licenseCheckSchema = z.object({ nonce })`; `CLIENT_HEADER = { FINGERPRINT: 'X-Device-Fingerprint', APP_VERSION: 'X-App-Version' }`. Thông điệp tiếng Việt. Spec: hợp lệ / chữ hoa / 63 ký tự / ký tự lạ; semver `1.2.0`, `1.2.0-beta.1` hợp lệ, `1.2`, `v1.2.0`, `01.2.0` sai; nonce 22 ký tự hợp lệ, 21/23/có `=`/ký tự cuối không thuộc `[AQgw]` sai.
- [x] `apps/api/src/modules/license/license-signer.ts` -- `SignedEnvelope` thành alias của `LicenseEnvelope` (không đổi hành vi).
- [x] `apps/api/src/common/auth/client-request.ts` -- `ClientSessionContext {sessionId, customerId, deviceId, fingerprint, appVersion, ip}`, `ClientRequest extends Request { clientSession?: … }`, `hashSessionToken(token)` (sha256 hex; Story 3.2 dùng khi tạo phiên), `sessionEndedCode(endReason)`, `logClientRejection(logger, req, code, session?)` (Design Notes). `current-client-session.decorator.ts` -- `@CurrentClientSession()` (thiếu thì 401 `SESSION_REVOKED`).
- [x] `apps/api/src/common/auth/client-session.guard.ts`, `client-session.guard.spec.ts` -- thứ tự kiểm ở Design Notes; spec với Prisma giả: mọi dòng lỗi của I/O Matrix (cả hai header sai thì `fields` có cả hai), map `endReason` (gồm `ACCOUNT_DELETED` → `SESSION_REVOKED`), không có lệnh ghi DB, context gắn đúng, log gọi đúng trường và không chứa token / `tokenHash` -- TCCN 5, 6, 11, 12.
- [x] `apps/api/src/modules/license/client-rate-limiter.ts`, `client-rate-limit.guard.ts`, `client-rate-limiter.spec.ts` -- `ClientRateLimiter.hit(sessionId) → { allowed, retryAfterSec }` (30 / 60 s trượt theo `CLOCK`, lần bị chặn không tính, dọn khóa hết hạn khi vượt 10 000 khóa); guard đọc `req.clientSession`, chặn thì đặt `Retry-After`, log, ném 429 `RATE_LIMITED`. Spec: 30 qua, 31 chặn, phiên khác không ảnh hưởng, sau 60 s qua lại, `retryAfterSec`, dọn dẹp -- TCCN 9.
- [x] `apps/api/src/modules/license/license-payload.ts`, `license-payload.spec.ts` -- `licenseStatus(customer, now)`, `buildLicensePayload(input)`, `heartbeatMinutes(lastHeartbeatAt, now, intervalMinutes)` (Design Notes). Spec: mọi dòng trạng thái / offline / warn của I/O Matrix (khóa+xóa, khóa+hết hạn, hết hạn đúng `now` và 1 s trước, thử còn 1 ngày, còn hạn đúng `warnDays`), khóa payload bằng `LICENSE_PAYLOAD_KEYS` theo thứ tự, `offlineGraceHours` 0, chặn `2 × interval`, delta âm → 0, 2 phút 29 s → 2, 2 phút 30 s → 3 -- TCCN 1, 2, 3, 7.
- [x] `apps/api/src/modules/license/license.service.ts`, `license.service.spec.ts` -- `check(ctx, nonce)` / `heartbeat(ctx, nonce)` theo Design Notes. Spec (tx giả ghi lại lệnh): khóa khách trước khóa phiên; check không gọi upsert; heartbeat 0 phút không upsert; phiên đã kết thúc dưới khóa → 401 theo lý do và log -- TCCN 7, 8.
- [x] `apps/api/src/modules/license/dto/license-check.dto.ts`, `license.controller.ts`, `license.module.ts`, `apps/api/src/app.module.ts` -- `@Controller('client/license')`, `@UseGuards(ClientSessionGuard, ClientRateLimitGuard)`, `POST check` / `POST heartbeat` `@HttpCode(200)` trả `LicenseCheckResponse`; module import `LicenseSignerModule`, `SettingsModule`, provide `LicenseService`, `ClientRateLimiter`, hai guard; `AppModule` import `LicenseModule`.
- [x] `apps/api/test/support/client-sessions.ts` -- `openClientSession(prisma, { customerId, lastHeartbeatAt?, endedAt?, endReason?, deviceRevokedAt? })` → `{ token, session, device, fingerprint }` (token 32 byte base64url, `tokenHash = hashSessionToken(token)`, dùng `createDevice`); `clientLicenseCall(app, 'check'|'heartbeat', { token?, fingerprint?, appVersion?, nonce?, ip? })` (header mặc định hợp lệ, `X-Forwarded-For` riêng mỗi lần như `scope-actors.nextIp`); `randomNonce()`; `setLicenseSettings(prisma, partial)` (upsert dòng `Setting` `license` gộp lên mặc định).
- [x] `apps/api/test/license-check.e2e-spec.ts` -- một app `createTestApp({ clock: FakeClock, logDestination: CaptureStream })` với `LOG_LEVEL=warn` đặt tạm như `logging.e2e-spec.ts`; dòng I/O Matrix Check thường, Offline, Thứ tự trạng thái, Phiên kết thúc, Sai thiết bị, Token, Body; envelope xác minh bằng `app.get(LicenseSigner).publicKey()`; TCCN 4 qua API Story 2.5 bằng `createScopeActors` (nhân viên phụ trách: lock → `LOCKED`+lý do, unlock → `ACTIVE`, `DELETE` khách khác → `DELETED`, reset mật khẩu khách thứ ba → 401 `PASSWORD_RESET`; phiên K và phiên khách bị xóa `endedAt` null); TCCN 12: với mỗi request bị từ chối của TCCN 5, 6 có dòng `level` 40 cùng `requestId` mang `code`, `sessionId`, `customerId`, `ip` (= `X-Forwarded-For`), `fingerprint`, `appVersion`; mọi dòng thô không chứa token nào đã dùng và không chứa `tokenHash` của chúng -- TCCN 1–6, 11, 12.
- [x] `apps/api/test/license-heartbeat.e2e-spec.ts` -- app với `FakeClock`; TCCN 7 (interval 5: phiên cách 5 phút +5, phiên cách 3 giờ +10; `lastHeartbeatAt` phiên và `lastSeenAt` khách = `now`, `Device.lastSeenAt` = `now`, `appVersion` phiên và thiết bị = header; đặt đồng hồ 00:03 giờ VN với `lastHeartbeatAt` 23:58 hôm trước → +5 vào ngày mới, không có dòng ngày cũ); TCCN 8 (cách 2 ngày: check không đổi `UsageDaily`, đặt `lastHeartbeatAt` = `now`; tua 5 phút, heartbeat +5); 20 heartbeat song song một phiên cách 3 giờ → tổng phút đúng 10; TCCN 9 (dòng Tần suất của I/O Matrix) -- TCCN 7, 8, 9.
- [x] `apps/api/package.json`, `pnpm-lock.yaml`, `apps/api/test/jest-load.json`, `apps/api/test/load/license.load-spec.ts` -- devDependency ghim `autocannon` 9.0.0 và `@types/autocannon` 7.12.7; script `"test:load": "TZ=UTC jest --config ./test/jest-load.json --runInBand"` (config như `jest-e2e.json`, `testRegex` `\.load-spec\.ts$`, `testTimeout` 180000). Test: 200 khách, mỗi khách một máy + một phiên mở (`createMany`), `createTestApp()` nghe `127.0.0.1:0`; autocannon `overallRate: 50`, `duration: 60`, `connections: 10`, `setupRequest` xoay vòng phiên, xen kẽ check / heartbeat, nonce ngẫu nhiên, 20 giá trị `X-Forwarded-For` (10 phiên mỗi IP); latency lấy từ sự kiện `response`; in p50, p95, p99, tổng request, CPU / RAM / Node / OS; khẳng định ≥ 2 900 request, mọi phản hồi 200 (không 5xx, không non-2xx, `errors` và `timeouts` 0), p95 < 300 ms -- TCCN 10.
- [x] `docs/planning/architecture.md` mục 3 -- thêm dòng bảng phiên bản `autocannon · @types/autocannon (Story 3.3, devDependency của api; ngoài danh sách: đo tải check / heartbeat NFR-02, chạy bằng pnpm --filter api test:load, không nằm trong pnpm test)` `9.0.0 · 7.12.7`.
- [x] Kiểm tra đột biến (risk high, tạm, hoàn lại sau) -- lần lượt: đổi thứ tự `LOCKED` trước `DELETED`; đặt `EXPIRED` sau `TRIAL`/`ACTIVE`; bỏ chặn `2 × interval`; bỏ `FOR UPDATE` phiên (chạy lại 20 heartbeat song song). Mỗi lần spec hoặc e2e TCCN 3 / 7 phải đỏ (bỏ khóa: ghi kết quả thực tế); ghi vào Implementation Notes.
- [x] Sau khi xong -- `uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api 2 "…"` (dùng `ClientSessionGuard`, `hashSessionToken`, `buildLicensePayload`, `fingerprintSchema`/`appVersionSchema`/`licenseCheckSchema` nonce, thêm `MUST_CHANGE_PASSWORD` vào guard), `… 4 "…"` (`update` đang `null`, thêm `UPDATE_REQUIRED` vào `licenseStatus`), `… 5 "…"` (`announcements` đang `[]` trong `buildLicensePayload`); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, then mọi file xanh, gồm `license-check.e2e-spec.ts` và `license-heartbeat.e2e-spec.ts`.
- Given cùng DB, when `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load`, then test xanh (p95 < 300 ms, 0 phản hồi không phải 200, ≥ 2 900 request trong ≥ 60 s với ≥ 100 phiên) và Implementation Notes ghi p50, p95, p99, số request, máy chạy.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh; `pnpm test` và `test:e2e` không chạy test tải.
- Given cây git sau khi build, when `git status --porcelain`, then không có `.env`, `.pem` hay file khóa nào được theo dõi.

## Implementation Notes

**Kết quả kiểm thử (2026-12-12, worktree, DB `license_test_w2`):**
- `pnpm --filter @license-system/shared exec vitest run src/error-codes.spec.ts src/license-status.spec.ts src/schemas/client-license.spec.ts`: 3 file, 55 test xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/license`: 11 suite, 146 test xanh.
- `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 17 file; api 45 suite / 854 test; admin 29 file; `test:vn-tz` 2 suite / 107 test). Không gặp `Test timed out in 5000ms`.
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e`: 32 suite / 611 test xanh (32 file `*.e2e-spec.ts`, gồm `license-check.e2e-spec.ts` 27 test và `license-heartbeat.e2e-spec.ts` 5 test; test tải không chạy ở đây).
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` và `git status --porcelain --untracked-files=all` lọc cùng mẫu: rỗng.

**Đo tải (`TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load`, TCCN 10):** xanh, 62 s.
- 200 khách, mỗi khách một máy + một phiên mở; autocannon `overallRate` 50, `connections` 10, `duration` 60 (thực đo 60,09 s); xen kẽ check / heartbeat theo vòng 200 phiên; 20 giá trị `X-Forwarded-For` (198.18.0.1–20).
- 3 000 request, 3 000 phản hồi 200 (errors 0, timeouts 0, non2xx 0, 5xx 0).
- Latency (sự kiện `response`): p50 25,34 ms · p95 49,88 ms · p99 92,73 ms · max 331,49 ms.
- Máy: Apple M1 × 8 nhân, RAM 16 GB, Node v24.9.0, Darwin 25.6.0 arm64 (macOS 26.6.2); PostgreSQL 18 trong Docker `postgres-test` cùng máy; load average 6–8 lúc đo (máy đang chạy việc khác). Cần đo lại trên VPS 2 vCPU / 4 GB khi triển khai (Story 7.3, 7.4).

**Kiểm tra đột biến (tạm sửa rồi hoàn lại, `diff` với bản sao lưu xác nhận đã hoàn lại):**
1. Đổi `LOCKED` lên trước `DELETED` trong `licenseStatus`: spec đỏ 3 test (`deleted and locked → DELETED`, `deleted, locked and expired → DELETED`, `DELETED wins over LOCKED, without a reason`); e2e `license-check` đỏ 1 test (TCCN 3 status order).
2. Đặt `TRIAL` / `ACTIVE` trước `EXPIRED` (EXPIRED không còn tới được): spec đỏ 5 test (hết hạn 1 s, hết hạn đúng `now`, thử đã hết hạn, `offlineValidUntil` null khi hết hạn, EXPIRED 1 s); e2e đỏ 2 test (TCCN 2 offline, TCCN 3).
3. Bỏ chặn `2 × interval` trong `heartbeatMinutes`: unit đỏ 4 test (3 giờ, 2 ngày, chặn theo interval cấu hình, `LicenseService` chặn phút); e2e `license-heartbeat` đỏ 2 test (TCCN 7: 3 giờ cộng 180 thay vì 10; 20 heartbeat song song: 180 thay vì 10).
4. Bỏ `FOR UPDATE` của dòng phiên: e2e 20 heartbeat song song **vẫn xanh** (3 lần chạy), vì dòng khách vẫn bị khóa `FOR UPDATE` trước nên mọi request của cùng khách đã xếp hàng; lần đọc phiên sau đó (READ COMMITTED) thấy `lastHeartbeatAt` đã cập nhật. Bỏ cả hai khóa cũng vẫn xanh khi không thêm trễ (cửa sổ tranh chấp quá hẹp). Để xác nhận test bắt được tranh chấp, chèn tạm `SELECT pg_sleep(0.05)` giữa lúc đọc và lúc ghi: không khóa nào → đỏ (cộng 100 phút thay vì 10); chỉ khóa khách → xanh; chỉ khóa phiên → xanh; cả hai khóa (mã thật) → xanh. Kết luận: khóa phiên là lớp bảo vệ thứ hai, test song song chỉ đỏ khi mất cả hai khóa.

**Quyết định nhỏ (lệch nhẹ so với Design Notes, cùng ý định):**
- `logClientRejection(logger, req, rejection, session?)`: tham số thứ ba là lỗi (`{ code, getStatus() }`, chính `AppException` sẽ ném) thay cho `code`, để dòng log có cả `status`; `session` là `{ sessionId, customerId }` (`ClientSessionContext` khớp kiểu). `path` lấy `req.path`.
- `LicenseService.check / heartbeat(ctx, nonce, req)`: thêm `req` (kiểu `Pick<Request, 'method' | 'path' | 'headers' | 'ips' | 'ip'>`) để log được lần từ chối dưới khóa với cùng trường như guard; controller truyền `@Req()`.
- `now` đọc từ `CLOCK` **sau** khi đã có hai khóa dòng (Design Notes đọc trước transaction): với giờ thật, request xếp hàng sau không đặt `lastHeartbeatAt` lùi về mốc cũ hơn (tránh cộng trùng vài mili giây); với `FakeClock` không khác. `serverTime` của payload dùng cùng mốc này.
- `LicensePayloadV1.deviceId`, `sessionId` có kiểu `string | null` (envelope kèm lỗi đăng nhập của 8.5 đặt `null`, Story 3.2); check / heartbeat luôn điền giá trị. `LicenseUpdateInfo` để `latest`, `min`, `url`, `notes` là `string | null` (Story 3.4 có thể chỉnh).
- `appVersionSchema`: kiểm `max(64)` với `abort: true` trước regex, nên chuỗi quá dài chỉ có một thông điệp. Guard lấy thông điệp đầu tiên của mỗi header; header dạng mảng (lặp header) coi như thiếu.
- Thông điệp Zod: fingerprint "Mã thiết bị phải là chuỗi hex chữ thường 64 ký tự.", semver "Phiên bản phần mềm phải theo dạng semver, ví dụ 1.2.0.", nonce "Nonce phải là base64url của 16 byte (22 ký tự)." Thêm `clientNonceSchema` (export) để Story 3.2 dùng cho body login.
- `UsageDaily` upsert truyền `${minutes}::int`, `${vnDate(now)}::date`. Khách cập nhật bằng `tx.customer.update` nên `Customer.updatedAt` (@updatedAt) cũng đổi mỗi lần check / heartbeat; hiện không màn hình hay API nào dùng `Customer.updatedAt`.
- Test: `test/support/client-sessions.ts` có thêm `DEFAULT_APP_VERSION` ('1.2.0') và `nextClientIp()` (dải 198.51.100.0/24, riêng với 203.0.113.0/24 của `scope-actors`); `clientLicenseCall` nhận `null` để bỏ header / trường. `license-heartbeat.e2e-spec.ts` cũng đọc log (`LOG_LEVEL=warn`, `CaptureStream`) để kiểm dòng warn của lần 429. Tiêu đề `it.each` để mã mong đợi ở cột thứ hai.
- Thư viện thêm: `autocannon` 9.0.0, `@types/autocannon` 7.12.7 (devDependency của api, ghi vào bảng phiên bản architecture mục 3). Type 7.12.7 khai báo sự kiện `response` là `(statusCode, resBytes, responseTime)` nhưng autocannon 9 phát `(client, statusCode, resBytes, responseTime)`: file test tải khai báo cục bộ kiểu listener `ResponseListener` (không sửa `@types`).

**tickets.py (`uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api …`):** đã thêm một dòng vào `## Notes` của story 2 (dùng `ClientSessionGuard`, `hashSessionToken`, `buildLicensePayload`, `fingerprintSchema` / `appVersionSchema` / `clientNonceSchema`; thêm `MUST_CHANGE_PASSWORD` vào guard, mở rộng `LicenseStatus` cho `DEVICE_LIMIT` / `TRIAL_USED_ON_DEVICE`), story 4 (`update` đang `null`, thêm `UPDATE_REQUIRED` vào `licenseStatus`), story 5 (`announcements` đang `[]` trong `buildLicensePayload`, cần thêm `currentPlanId`, `ownerId` vào SELECT khóa khách).

**Còn lại / rủi ro:** test tải chỉ đo trên máy dev (không phải VPS mục tiêu); bộ đếm tần suất trong bộ nhớ, đúng với giả định một instance api (architecture mục 1).

**Vòng review (quick) — sửa và kiểm lại:**
- Sửa theo review: `license-heartbeat.e2e-spec.ts` (TCCN 8 không còn phụ thuộc đồng hồ do test trước để lại) và `license-check.e2e-spec.ts` (test log hygiene tự tạo lần bị từ chối). Không đổi `src/`.
- Kiểm lại sau sửa: `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm -r --workspace-concurrency=1 test` xanh (shared 441, admin 354, api 854) và `test:vn-tz` 107 xanh; `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (32 suite / 611 test); `git ls-files` không có `.pem` / `keys/` / `.env`.
- Đo tải lần hai (sau sửa, cùng máy, máy đang bận): 3 000 request / 60,12 s, 200 phiên, 3 000 phản hồi 200; p50 23,16 ms · p95 46,59 ms · p99 53,15 ms · max 75,94 ms. Một lần đo trong bước Verify (trước sửa) lúc máy bận hơn: 3 034 request / 60,3 s, p50 39,77 ms · p95 123,02 ms · p99 214,25 ms · max 328,12 ms, toàn 200. Jest in "did not exit one second after the test run" sau test tải (socket keep-alive của autocannon) nhưng tiến trình vẫn thoát, lệnh trả mã 0.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 4 findings — high 0, medium 0, low 4, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` Request bị từ chối vì body (`nonce` sai, 400 từ `ZodValidationPipe`) và vì giới hạn 300 / phút / IP (429 từ `IpThrottlerGuard`) không có dòng log warn `client_request_rejected` — có thật (`AllExceptionsFilter` chỉ log ≥ 500), nhưng TCCN 12 chỉ đòi các lần từ chối ở TCCN 5, 6 (đã có), dòng Body của I/O Matrix không đòi log, phần mềm đúng giao thức không gửi nonce sai và 300 request / phút / IP gần như không xảy ra khi dùng hằng ngày; sửa cần thêm filter / pipe riêng cho Client API (thêm nhánh và cấu trúc).
  - `[low]` `[reject]` Kiểm lại dưới khóa trong `LicenseService.touch` chỉ xem `endedAt`, không xem `Device.revokedAt`: thiết bị bị thu hồi giữa guard và lúc khóa mà phiên chưa kết thúc thì request đó vẫn nhận envelope `ACTIVE` — có thật nhưng cửa sổ chỉ vài mili giây và Story 3.7 TCCN 1 thu hồi thiết bị đồng thời kết thúc phiên trên máy đó (`DEVICE_REVOKED`), nên lần khóa phiên đã bắt được; lần check kế tiếp nhận 401 ở guard. Sửa cần thêm join / nhánh mới cho một trạng thái hầu như không gặp.
  - `[low]` `[patch]` Hai test e2e phụ thuộc thứ tự: TCCN 8 (`license-heartbeat.e2e-spec.ts`) khẳng định ngày `2026-12-11` chỉ đúng vì test trước tua `FakeClock`; test log hygiene (`license-check.e2e-spec.ts`) cần token và dòng từ chối của các test trước — chạy riêng bằng `-t` thì đỏ. Đã sửa (chỉ hai file test): TCCN 8 chờ `[[vnDate(heartbeatAt), 5]]` với `heartbeatAt = clock.now()` sau khi tua; test log hygiene tự mở phiên và tự gửi 4 request bị từ chối (phiên `LOGOUT`, sai fingerprint, `X-App-Version` `v1`, token lạ), chờ đủ 4 dòng warn rồi kiểm token / `tokenHash` trên mọi dòng, điều kiện số token thành `>= 3`; chạy riêng bằng `-t` và cả file đều xanh.
  - `[low]` `[reject]` `ClientRateLimiter.prune` quét cả Map ở mỗi lần được phép khi đang theo dõi > 10 000 phiên — có thật nhưng chỉ xảy ra khi > 10 000 phiên khác nhau gọi trong cùng 60 s (> 166 request / giây liên tục, gấp 3 lần mục tiêu NFR-02 50 rps trên VPS 2 vCPU), cùng mẫu với `LoginAttemptsService` đang có; mỗi lần quét 10 000 phần tử dưới 1 ms. Sửa cần thêm trường và nhánh "lần dọn cuối".

## Design Notes

**Guard** (`ClientSessionGuard`), thứ tự kiểm (mỗi nhánh lỗi: `logClientRejection` rồi ném `AppException`):

```ts
const token = bearerToken(req.headers.authorization);           // thiếu → 401 SESSION_REVOKED
const s = token && await prisma.clientSession.findUnique({ where: { tokenHash: hashSessionToken(token) },
  select: { id, customerId, deviceId, endedAt, endReason, device: { select: { fingerprintHash, revokedAt } } } });
// không thấy → SESSION_REVOKED; s.endedAt → sessionEndedCode(s.endReason); s.device.revokedAt → DEVICE_REVOKED
// header (chỉ nhận string): fingerprint sai dạng / appVersion không semver → 400 VALIDATION_ERROR { fields: [{ field: 'X-Device-Fingerprint' | 'X-App-Version', message }] }
// fingerprint !== s.device.fingerprintHash → 401 SESSION_REVOKED
req.clientSession = { sessionId: s.id, customerId: s.customerId, deviceId: s.deviceId, fingerprint, appVersion, ip: clientIp(req) };
```

Phiên được tìm trước khi kiểm header để log của lỗi 400 có `sessionId`; phiên đã kết thúc luôn nhận 401 (phần mềm về màn hình đăng nhập) dù header sai.

**Log từ chối:** `logger.warn({ event: 'client_request_rejected', code, status, method, path, sessionId: s?.id ?? null, customerId: s?.customerId ?? null, ip, fingerprint, appVersion }, 'Client request rejected')` với `PinoLogger` (mẫu `AllExceptionsFilter`). Header được đọc thô, cắt 200 ký tự, `null` khi thiếu. Không ghi DB (Open question phương án (a)).

**Service** (một hàm `touch(ctx, nonce, mode)` cho cả hai route):

```ts
const now = clock.now(); const license = await settings.get('license');
const customer = await prisma.$transaction(async (tx) => {
  const [c] = await tx.$queryRaw<…>`SELECT "id","code","deletedAt","locked","lockedReason","expiresAt","isTrial" FROM "Customer" WHERE "id" = ${ctx.customerId}::uuid FOR UPDATE`;
  const [s] = await tx.$queryRaw<…>`SELECT "lastHeartbeatAt","endedAt","endReason" FROM "ClientSession" WHERE "id" = ${ctx.sessionId}::uuid FOR UPDATE`;
  if (s.endedAt) → log + throw 401 sessionEndedCode(s.endReason)
  if (mode === 'heartbeat') { const m = heartbeatMinutes(s.lastHeartbeatAt, now, license.heartbeatIntervalMinutes); if (m > 0) upsert UsageDaily(${ctx.customerId}::uuid, ${vnDate(now)}::date, m) }
  update ClientSession { lastHeartbeatAt: now, appVersion } · Device { lastSeenAt: now, appVersion } · Customer { lastSeenAt: now }
  return c;
});
return { envelope: signer.sign(buildLicensePayload({ customer, session: ctx, license, now, nonce })) };
```

Khóa khách trước: reset mật khẩu (Story 2.5), login (Story 3.2, architecture 7.3) và thu hồi thiết bị (Story 3.7) đều khóa khách trước khi ghi phiên / thiết bị, nên mọi giao dịch nhiều dòng xếp hàng ở dòng khách, không vòng chờ. Khóa phiên giữ cho 20 heartbeat song song chỉ cộng một lần delta.

**Payload:** `buildLicensePayload` trả object literal đúng thứ tự khóa 8.1 (thứ tự khóa của JSON ký). `update: null` nghĩa là "chưa có thông tin cập nhật" (khóa có mặt, giá trị không bắt buộc — Story 3.4 điền); `announcements: []` (Story 3.5 điền). `expiresAt`, `serverTime`, `offlineValidUntil` dùng `toISOString()` (có mili giây, vẫn là ISO-8601 UTC như ví dụ 8.1).

**Nonce:** base64url không padding của đúng 16 byte (22 ký tự, ký tự cuối chỉ mang 2 bit nên thuộc `[AQgw]`), cùng định nghĩa Story 3.2 ghi ở Notes; server chỉ lặp lại, không lưu.

**Tần suất:** không dùng storage của `@nestjs/throttler` (không `@Global`, phải `forRoot` lần hai; lại tính theo giờ thật nên e2e với `FakeClock` khó tua) — viết bộ đếm nhỏ như `LoginAttemptsService` (một instance api, architecture 1, 11). Test tải: 200 phiên × 15 request / phút < 30, 20 IP × 150 request / phút < 300.

**Thư viện:** `autocannon` (+ `@types/autocannon`) là devDependency ngoài danh sách mục 3: epics.md Story 3.3 TCCN 6 nêu "k6 hoặc autocannon", k6 cần cài ngoài Node. `@types/autocannon` 7.12.7 là bản mới nhất (autocannon 9 không kèm type); nếu type lệch API 9 thì chỉ bổ sung khai báo cục bộ tối thiểu trong file test tải.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/error-codes.spec.ts src/license-status.spec.ts src/schemas/client-license.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/license` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (admin chỉ `Test timed out in 5000ms` thì chạy `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh, gồm hai file e2e mới. Không dùng `license_test`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:load` -- expected: xanh; số đo in ra được chép vào Implementation Notes.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` -- expected: rỗng.

## Auto Run Result

Status: built

- **Tóm tắt:** Phần mềm có `POST /api/client/license/check` và `/heartbeat` (Story 3.3): `ClientSessionGuard` (token phiên sha256 → phiên + thiết bị; 401 `SESSION_REVOKED` / `DEVICE_REVOKED` / `PASSWORD_RESET` theo `endReason`, thiết bị bị thu hồi, sai fingerprint, token admin; 400 `VALIDATION_ERROR` cho header `X-Device-Fingerprint` / `X-App-Version` sai); giới hạn 30 lần / phút / phiên (429 + `Retry-After`); một transaction khóa khách rồi khóa phiên, cập nhật `lastHeartbeatAt`, `lastSeenAt`, `appVersion`, heartbeat cộng phút vào `UsageDaily` theo ngày giờ VN (chặn `2 × interval`, upsert SQL có tham số); payload v1 đủ 17 khóa 8.1 (`update: null`, `announcements: []`) ký bằng `LicenseSigner`; mỗi lần bị từ chối ghi một dòng log warn không có token; test tải autocannon riêng (`pnpm --filter api test:load`).
- **File:**
  - `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`, `index.ts` — 3 mã lỗi 401 mới, thông điệp bảng 8.5.
  - `packages/shared/src/license-status.ts` (+ spec) — `LicenseStatus`, `LicensePayloadV1`, `LICENSE_PAYLOAD_KEYS`, `LicenseEnvelope`, `LicenseCheckResponse`.
  - `packages/shared/src/schemas/client-license.ts` (+ spec) — schema fingerprint, semver, nonce, tên header.
  - `apps/api/src/common/auth/client-request.ts`, `client-session.guard.ts` (+ spec), `current-client-session.decorator.ts` — phiên phần mềm, băm token, log từ chối.
  - `apps/api/src/modules/license/client-rate-limiter.ts`, `client-rate-limit.guard.ts` (+ spec) — 30 / phút / phiên.
  - `apps/api/src/modules/license/license-payload.ts` (+ spec), `license.service.ts` (+ spec), `license.controller.ts`, `license.module.ts`, `dto/license-check.dto.ts`, `license-signer.ts` (alias kiểu) — check / heartbeat.
  - `apps/api/src/app.module.ts` — import `LicenseModule`.
  - `apps/api/test/support/client-sessions.ts`, `test/license-check.e2e-spec.ts`, `test/license-heartbeat.e2e-spec.ts` — helper và e2e.
  - `apps/api/test/jest-load.json`, `test/load/license.load-spec.ts`, `apps/api/package.json`, `pnpm-lock.yaml` — test tải, `autocannon` 9.0.0 + `@types/autocannon` 7.12.7 (devDependency).
  - `docs/planning/architecture.md` mục 3 — dòng bảng phiên bản autocannon.
  - Ticket 3.2, 3.4, 3.5 (`## Notes`, qua `tickets.py note`) — điểm nối cho story sau.
- **Review (quick):** 4 phát hiện, đều `low`. 1 patch (hai e2e phụ thuộc thứ tự test: đã sửa chỉ trong file test). 3 reject: thiếu log warn cho 400 nonce / 429 theo IP (ngoài TCCN 12, hiếm gặp, sửa cần filter riêng); kiểm lại dưới khóa không xem `Device.revokedAt` (cửa sổ vài ms, Story 3.7 thu hồi thiết bị kèm kết thúc phiên); `prune` của bộ đếm quét cả Map khi > 10 000 phiên trong 60 s (> 3 lần mục tiêu NFR-02). Không defer.
- **Follow-up review:** `false` — vòng đầu, patch 0 high, 0 medium, 1 low.
- **Kiểm chứng (sau patch):** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm -r --workspace-concurrency=1 test` xanh (shared 441, admin 354, api 854) và `test:vn-tz` 107 xanh; `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (32 suite / 611 test, gồm `license-check` 27 và `license-heartbeat` 5); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load` xanh (3 000 request / 60,12 s, 200 phiên, toàn 200, p50 23,16 ms, p95 46,59 ms, p99 53,15 ms; máy Apple M1 × 8, 16 GB, Node 24.9.0, macOS, máy đang bận); `git ls-files` không có `.pem` / `keys/` / `.env`. Kiểm tra đột biến: xem Implementation Notes.
- **Rủi ro còn lại:** số đo tải chỉ trên máy dev (cần đo lại trên VPS 2 vCPU / 4 GB, Story 7.3, 7.4); bộ đếm tần suất trong bộ nhớ, đúng với một instance api; `Customer.updatedAt` đổi mỗi lần check / heartbeat (chưa nơi nào dùng); 400 nonce và 429 theo IP không có dòng log warn (finding low bị reject); Jest in cảnh báo "did not exit one second" sau test tải nhưng vẫn thoát mã 0.
