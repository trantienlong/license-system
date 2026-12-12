---
title: 'Story 3.2: Đăng nhập phần mềm, thiết bị, phiên, dùng thử theo máy'
type: feature
ticket: '2'
created: '2026-12-12'
status: built
baseline_revision: 'f68f4c3afda5c579956be84605cabfd5bc641bea'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-ang-nhap-phan-mem-thiet-bi-phien-dung-thu-theo-may.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Phần mềm của khách chưa đăng nhập được: chưa có `POST /api/client/auth/login`, nên không có phiên, thiết bị, giới hạn máy, một phiên cùng lúc, dùng thử theo máy, khóa tạm khi sai nhiều, `LoginEvent`; guard của check / heartbeat chưa chặn khách bị buộc đổi mật khẩu (FR-56, 60, 63, 64, 73, 75, 76; architecture 7.3).

**Approach:** Module mới `client-auth` với `POST /api/client/auth/login`: tìm khách và kiểm mật khẩu ngoài transaction (Argon2 chậm), rồi một transaction khóa dòng khách (`SELECT … FOR UPDATE`) kiểm bước 2–5 của architecture 7.3 rồi mới ghi (bước 6); từ chối thì rollback và ghi một `LoginEvent` FAILED ngoài transaction. Envelope (thành công và kèm lỗi 8.5) xây bằng `buildLicensePayload` của Story 3.3 và ký bằng `LicenseSigner`. `ClientSessionGuard` thêm 403 `MUST_CHANGE_PASSWORD`.

## Boundaries & Constraints

**Always:**
- Thứ tự (7.3): khách theo username (đã trim + chữ thường; ưu tiên khách chưa xóa, không có thì khách đã xóa có `deletedAt` mới nhất) → khóa tạm (username + `clientIp(req)`) → mật khẩu (username lạ vẫn `verifyPassword` với hash giả) → [transaction] khóa khách → `passwordHash` đã đổi so với lúc kiểm thì `INVALID_CREDENTIALS` → `DELETED` > `LOCKED` → thiết bị → dùng thử → chính sách phiên → ghi.
- Bộ đếm sai mật khẩu là instance riêng của client (5 lần / 15 phút / username + IP, như `LoginAttemptsService`), chỉ đếm `INVALID_CREDENTIALS`; mật khẩu đúng thì `clear` (kể cả khi sau đó bị từ chối vì lý do khác). Bộ đếm web admin không đổi.
- Thiết bị theo `(customerId, fingerprint)`: có và chưa thu hồi → dùng lại, không tốn suất; có nhưng đã thu hồi hoặc chưa có → chỉ được khi số thiết bị chưa thu hồi < `maxDevices`, không thì 403 `DEVICE_LIMIT` với `details.devices` = thiết bị chưa thu hồi `[{name, lastSeenAt}]` (`lastSeenAt` giảm dần).
- Dùng thử: khách `isTrial` (kể cả hết hạn) mà `TrialDeviceUsage[fingerprint]` thuộc khách khác → 403 `TRIAL_USED_ON_DEVICE`; chỉ khách `isTrial` mới ghi `TrialDeviceUsage`.
- `KICK_OLD`: ghi xong thì mọi phiên mở của khách kết thúc `KICKED_BY_NEW_LOGIN`. `REJECT_NEW`: có phiên mở trên thiết bị **khác** thiết bị đang đăng nhập với `lastHeartbeatAt >= now − 2 × heartbeatIntervalMinutes` → 409 `SESSION_ACTIVE_ELSEWHERE`; không có thì mọi phiên mở (kể cả trên chính máy này) kết thúc `KICKED_BY_NEW_LOGIN` (phương án (a) và Assumption của story).
- Ghi (bước 6, một transaction): thiết bị (tạo, hoặc cập nhật `name`, `os`, `appVersion`, `lastSeenAt`, bỏ `revokedAt` / `revokedById`), `TrialDeviceUsage`, kết thúc phiên cũ, `ClientSession` (`startedAt` = `lastHeartbeatAt` = now, `ip`, `appVersion`, `tokenHash`), `Customer.lastLoginAt = now`, `UsageDaily(customerId, vnDate(now)).sessions += 1`, `LoginEvent` SUCCESS. `now` từ `CLOCK`.
- Envelope thành công: `buildLicensePayload` (status `EXPIRED` / `PENDING_PAYMENT` vẫn 200 kèm token). Envelope kèm lỗi (`LOCKED`, `DELETED`, `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`): như 8.1 với `status` = mã lỗi, `sessionId`, `deviceId`, `offlineValidUntil` null, `fingerprint`, `nonce` từ request, `reason` = `lockedReason` chỉ khi `LOCKED`; đúng thứ tự `LICENSE_PAYLOAD_KEYS`.
- `LoginEvent` mọi lần (trừ 400 validation): `usernameAttempted` (đã chuẩn hóa), `customerId` (null khi không tìm thấy username), `result`, `reason` = mã lỗi khi FAILED, `ip`, `deviceName`, `fingerprintHash`, `os`, `appVersion`. FAILED ghi ngoài transaction, sau rollback.
- Token phiên 32 byte ngẫu nhiên base64url, DB chỉ lưu `hashSessionToken(token)`; token không vào log, audit, `LoginEvent`.

**Never:**
- Không đổi `schema.prisma`, không migration, không `AuditLog`, không audit action, không lưu trạng thái khách, không thêm thư viện.
- Không làm: change-password, logout, ngoại lệ `MUST_CHANGE_PASSWORD` cho hai route đó (Story 3.6); gỡ thiết bị / đá phiên từ web admin (Story 3.7); khối `update`, `UPDATE_REQUIRED` (Story 3.4); `announcements` (Story 3.5); `client-sdk/PROTOCOL.md` (Story 4.1); đọc `LoginEvent` / thống kê (Story 6.6); màn hình phần mềm (Epic 4).
- Không đổi hành vi `LoginAttemptsService` / `ACCOUNT_TEMP_LOCKED` của web admin (Story 1.4); không thêm dòng ma trận phạm vi cho `/api/client/*` (Decision (a) của epic); không chạm admin UI, `.env`, checkout chính.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Đăng nhập (TCCN 1) | K còn hạn, `maxDevices` 1, username viết hoa, máy mới | 200 `{sessionToken, mustChangePassword:false, envelope}`; envelope xác minh được, `ACTIVE`, đúng `nonce`, `fingerprint`, `sessionId`, `deviceId` mới; check 200; tua 5 phút heartbeat +5 phút; `lastLoginAt` = now; `UsageDaily.sessions` +1; `LoginEvent` SUCCESS đủ trường | — |
| Hết hạn / chưa kích hoạt (TCCN 2) | đúng mật khẩu | 200 + token, envelope `EXPIRED` / `PENDING_PAYMENT`, `offlineValidUntil` null | — |
| Sai thông tin (TCCN 3) | sai mật khẩu K; username lạ | 401 `INVALID_CREDENTIALS`, không envelope, không phiên / thiết bị | `LoginEvent` FAILED, `customerId` K / null |
| Giới hạn máy (TCCN 4) | `maxDevices` 2, M1, M2 đã đăng nhập; M3; rồi M1 | M3: 403 `DEVICE_LIMIT`, `details.devices` M1, M2, `details.envelope` status `DEVICE_LIMIT`; M1 200; vẫn 2 thiết bị | FAILED `DEVICE_LIMIT` |
| Máy đã gỡ (TCCN 5) | `maxDevices` 1, M1 thu hồi, M2 dùng; M1; thu hồi M2; M1 | lần 1 403 `DEVICE_LIMIT`, M1 vẫn thu hồi; lần 2 200, M1 bỏ thu hồi, không thiết bị mới | FAILED lần 1 |
| KICK_OLD (TCCN 6) | P1 mở trên M1, `maxDevices` 2; M2 đăng nhập; P1 check | M2 200; P1 401 `SESSION_REVOKED`, `endReason` `KICKED_BY_NEW_LOGIN`; phiên của khách khác vẫn mở | — |
| REJECT_NEW (TCCN 7) | interval 5; P1 heartbeat cách 3 phút; M2; tua tới 11 phút; M2 | 409 `SESSION_ACTIVE_ELSEWHERE` không envelope, P1 mở; rồi 200, P1 `KICKED_BY_NEW_LOGIN`, 1 phiên mở | FAILED lần 1 |
| REJECT_NEW cùng máy (Open question (a)) | P1 trên M1 heartbeat cách 1 phút; M1 đăng nhập lại | 200; P1 `KICKED_BY_NEW_LOGIN`; 1 phiên mở | — |
| Dùng thử (TCCN 8) | T1 đã đăng nhập trên F; T2 trên F; T1 trên F; K trả phí trên F | T2 403 `TRIAL_USED_ON_DEVICE` + `details.envelope`; T1, K 200 | FAILED T2 |
| Khóa / xóa (TCCN 9) | L khóa "Nợ tiền"; D xóa mềm | L 403 `LOCKED` message "Tài khoản đã bị khóa: Nợ tiền. Liên hệ người bán."; D 403 `DELETED`; `details.envelope` status = mã, `reason` "Nợ tiền" (L), `sessionId`/`deviceId`/`offlineValidUntil` null, `fingerprint`/`nonce` từ request | FAILED |
| Từ chối không ghi (TCCN 10) | mọi lần từ chối ở TCCN 4, 5, 7, 8, 9 | thiết bị, `revokedAt`, `TrialDeviceUsage`, phiên mở, `lastLoginAt` không đổi; đúng một `LoginEvent` FAILED mới, `reason` = mã | — |
| Song song (TCCN 11) | `maxDevices` 1, hai máy mới cùng lúc (20 vòng) | mỗi vòng đúng một 200, một 403 `DEVICE_LIMIT`; 1 thiết bị chưa thu hồi, 1 phiên mở | — |
| Khóa tạm (TCCN 12) | U sai 5 lần từ IP A; đúng từ A; đúng từ B; tua 15 phút, đúng từ A | 429 `RATE_LIMITED` message "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút."; B 200; sau tua 200; bộ đếm web admin của (U, A) không khóa | FAILED `RATE_LIMITED` |
| Buộc đổi mật khẩu (TCCN 13) | `mustChangePassword` true | login 200 `mustChangePassword: true` + envelope; check, heartbeat 403 `MUST_CHANGE_PASSWORD` | log warn như guard |
| Fingerprint (TCCN 14) | chữ hoa / 63 ký tự / ký tự ngoài hex; rồi 64 hex thường | 400 `VALIDATION_ERROR` field `fingerprint`, không `LoginEvent`; rồi 200, `Device.fingerprintHash` và envelope `fingerprint` đúng chuỗi | — |
| Body sai | thiếu `nonce`, `appVersion` không semver, `deviceName` rỗng | 400 `VALIDATION_ERROR` nêu trường | không `LoginEvent` |

</intent-contract>

## Code Map

- `apps/api/src/modules/admin-auth/admin-auth.service.ts:30-75` -- mẫu login: `dummyHash` sinh ở `onModuleInit`, `findFirst` username `orderBy: { deletedAt: { sort: 'desc', nulls: 'first' } }`, `verifyPassword(user?.passwordHash ?? dummyHash)`. `login-attempts.service.ts` -- `LoginAttemptsService` (`isLocked`, `registerFailure`, `clear`, `CLOCK`); không sửa file này.
- `apps/api/src/common/auth/password.ts` -- `hashPassword`, `verifyPassword`. `common/http/client-ip.ts` -- `clientIp(req)`. `common/errors/app.exception.ts` -- `AppException(status, code, details, message?)`; `AllExceptionsFilter` trả nguyên `details`, `message`.
- `apps/api/src/common/auth/client-request.ts` -- `hashSessionToken`, `logClientRejection`. `client-session.guard.ts` -- thêm kiểm `mustChangePassword` sau bước so fingerprint (select thêm `customer: { select: { mustChangePassword: true } }`). `client-session.guard.spec.ts` -- Prisma giả chặt (chỉ `clientSession.findUnique`), `sessionRow()`.
- `apps/api/src/modules/license/license-payload.ts` -- `LicenseCustomer`, `licenseStatus`, `buildLicensePayload` (input `session` đang là string, nới thành `string | null` cho `sessionId`, `deviceId`). `license.service.ts:85-90` -- mẫu `$queryRaw` khóa khách; `:100-106` mẫu upsert `UsageDaily` bằng `$executeRaw`. `license-signer.module.ts` (import), `license.module.ts` (mẫu module).
- `apps/api/src/modules/settings/settings.service.ts` -- `get('license')` → `sessionPolicy`, `heartbeatIntervalMinutes`, `warnDays`, `offlineGraceHours`. `SettingsModule` export `SettingsService`.
- `apps/api/src/common/time/vnTime.ts` -- `vnDate(now)` (`YYYY-MM-DD`). `common/time/clock.ts` -- `CLOCK`.
- `apps/api/prisma/schema.prisma` -- `Customer` (`username` chữ thường, `passwordHash`, `maxDevices`, `isTrial`, `mustChangePassword`, `lastLoginAt`), `Device` (`@@unique([customerId, fingerprintHash])`, `revokedAt`, `revokedById`), `TrialDeviceUsage` (khóa `fingerprintHash`), `ClientSession`, `LoginEvent`, `UsageDaily`; enum `SessionEndReason`, `LoginResult`. Không đổi.
- `apps/api/src/app.module.ts` -- thêm `ClientAuthModule` sau `LicenseModule`.
- `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`, `index.ts`; `license-status.ts` (+ spec khẳng định đúng danh sách khóa `LicenseStatus`); `schemas/client-license.ts` (`fingerprintSchema`, `appVersionSchema`, `clientNonceSchema`); `schemas/admin-auth.ts` (`ADMIN_USERNAME_MAX_LENGTH`, `ADMIN_PASSWORD_MAX_LENGTH`); `enums.ts` (`SessionPolicy`).
- `apps/api/test/support/client-sessions.ts` (`clientLicenseCall`, `nextClientIp`, `randomNonce`, `setLicenseSettings`), `sales-data.ts` (`createCustomer` — không sửa, file chung với Epic 2), `license-envelope.ts` (`verifyEnvelope`, `decodeLicense`), `fake-clock.ts`, `create-test-app.ts`, `scope-actors.ts` (`createScopeActors` cho `ownerId`); mẫu e2e `test/license-check.e2e-spec.ts` (`payloadOf`, `expectError`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, `SESSION_ACTIVE_ELSEWHERE`, `LOCKED`, `DELETED` (chú thích Story 3.2) với thông điệp bảng 8.5 / UX 4.2 (`LOCKED` chung: "Tài khoản đã bị khóa. Liên hệ người bán."; `DEVICE_LIMIT` chung: "Tài khoản đã dùng hết số máy cho phép. Liên hệ người bán để gỡ bớt máy."); thêm `CLIENT_LOGIN_RATE_LIMITED_MESSAGE`, `lockedMessage(reason)`, `deviceLimitMessage(maxDevices, names)` (Design Notes). Spec khẳng định từng chuỗi và hai hàm -- TCCN 4, 7, 8, 9, 12.
- [x] `packages/shared/src/license-status.ts`, `license-status.spec.ts` -- thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE` vào `LicenseStatus` (chỉ trong envelope kèm lỗi đăng nhập, 8.1); export `LicenseLoginRejectionStatus` (`LOCKED | DELETED | DEVICE_LIMIT | TRIAL_USED_ON_DEVICE`); cập nhật spec danh sách khóa.
- [x] `packages/shared/src/schemas/client-auth.ts`, `client-auth.spec.ts`, `index.ts` -- `clientLoginSchema` (Design Notes), `ClientLoginInput`, `ClientLoginResponse { sessionToken, mustChangePassword, envelope }`, `ClientDeviceSummary { name, lastSeenAt }`. Spec: username viết hoa / có khoảng trắng → chữ thường đã trim; thiếu từng trường; fingerprint chữ hoa / 63 / ngoài hex sai; `deviceName` rỗng / 101 ký tự sai; `os` 101 sai, `''` hợp lệ; `appVersion`, `nonce` sai.
- [x] `apps/api/src/modules/license/license-payload.ts`, `license-payload.spec.ts` -- nới `session` thành `{ sessionId: string | null; deviceId: string | null; fingerprint: string }`; thêm `buildLoginRejectionPayload(input, status)` (Design Notes). Spec: 4 trạng thái, khóa đúng `LICENSE_PAYLOAD_KEYS` theo thứ tự, `sessionId`/`deviceId`/`offlineValidUntil` null, `reason` chỉ với `LOCKED`, `DEVICE_LIMIT` của khách còn hạn vẫn có `daysLeft`/`expiresAt`.
- [x] `apps/api/src/common/auth/client-session.guard.ts`, `client-session.guard.spec.ts` -- sau bước so fingerprint: `session.customer.mustChangePassword` → log + 403 `MUST_CHANGE_PASSWORD`; cập nhật docstring thứ tự kiểm (bước 5, Story 3.6 thêm ngoại lệ). Spec: 403 + log warn có `code`; phiên đã kết thúc / sai fingerprint vẫn 401 trước 403; cờ false thì qua -- TCCN 13.
- [x] `apps/api/src/modules/client-auth/client-login-attempts.ts` -- `@Injectable() export class ClientLoginAttempts extends LoginAttemptsService {}` (instance riêng, chú thích lý do).
- [x] `apps/api/src/modules/client-auth/client-auth.service.ts`, `client-auth.service.spec.ts` -- `login(input, ip): Promise<ClientLoginResponse>` theo Design Notes. Spec (Prisma, signer, settings giả): đang khóa tạm → không `verifyPassword`, `registerFailure` không gọi, `LoginEvent` FAILED `RATE_LIMITED` ghi qua `prisma` (không qua `tx`), 429 đúng thông điệp; username lạ → `verifyPassword` với hash giả, `registerFailure`, FAILED `customerId` null; lỗi trong transaction → FAILED ghi sau khi transaction ném; mật khẩu đúng → `clear`; lỗi không phải `AppException` thì không ghi `LoginEvent`.
- [x] `apps/api/src/modules/client-auth/dto/client-login.dto.ts`, `client-auth.controller.ts`, `client-auth.module.ts`, `apps/api/src/app.module.ts` -- `@Controller('client/auth')`, `@Post('login') @HttpCode(200)`, `@Body() ClientLoginDto`, `@Req()` → `clientIp(req)`; module import `LicenseSignerModule`, `SettingsModule`, provide `ClientAuthService`, `ClientLoginAttempts`; `AppModule` import `ClientAuthModule`.
- [x] `apps/api/test/support/client-sessions.ts` -- `randomFingerprint()` (32 byte hex); `createLoginCustomer(prisma, input & { password? })` (gọi `createCustomer` rồi đặt `passwordHash` bằng `hashPassword`, cache hash theo mật khẩu; mặc định `'matkhau123'`); `clientLogin(app, { username, password, fingerprint?, deviceName?, os?, appVersion?, nonce?, ip? })` (`null` bỏ trường, `X-Forwarded-For` mặc định `nextClientIp()`).
- [x] `apps/api/test/client-login.e2e-spec.ts` -- app `createTestApp({ clock: FakeClock })`; các dòng I/O Matrix TCCN 1, 2, 3, 9, 12, 13, 14, Body sai; envelope xác minh bằng `app.get(LicenseSigner).publicKey()` và khóa theo `LICENSE_PAYLOAD_KEYS`; lỗi đúng `{ error: { code, message, details } }`; TCCN 1 kiểm `LoginEvent` SUCCESS đủ trường, `ClientSession.tokenHash = hashSessionToken(sessionToken)`, `UsageDaily` (`sessions` 1, `minutes` 5 sau heartbeat); TCCN 12 thêm `app.get(LoginAttemptsService).isLocked(U, A) === false`; 400 không thêm `LoginEvent` -- TCCN 1, 2, 3, 9, 12, 13, 14.
- [x] `apps/api/test/client-login-devices.e2e-spec.ts` -- app với `FakeClock`; dòng I/O Matrix TCCN 4, 5, 6, 7, REJECT_NEW cùng máy, 8, 11 (20 vòng, mỗi vòng khách mới, `Promise.all` hai login); TCCN 10: helper `snapshot(customerIds)` (thiết bị + `revokedAt`, số `TrialDeviceUsage`, phiên đang mở, `lastLoginAt`, số `LoginEvent`) trước / sau mỗi lần từ chối của TCCN 4, 5, 7, 8, 9 (TCCN 9 có thể dựng lại trong file này) → chỉ khác đúng một `LoginEvent` FAILED `reason` = mã; TCCN 6 kiểm phiên đang mở của một khách khác không bị kết thúc -- TCCN 4–8, 10, 11.
- [x] `apps/api/src/modules/client-auth/client-auth.service.ts` (sửa tạm, hoàn lại sau, `diff` với bản sao lưu) -- kiểm tra đột biến (risk high): (1) bỏ `FOR UPDATE` dòng khách: chạy e2e TCCN 11 20 lần liên tiếp, phải đỏ (không đỏ thì chèn tạm `SELECT pg_sleep(0.05)` sau bước đếm thiết bị để xác nhận test bắt được tranh chấp; ghi kết quả thực tế); (2) đếm cả thiết bị đã thu hồi khi kiểm suất → TCCN 5 đỏ; (3) ghi `TrialDeviceUsage` cho cả khách trả phí → TCCN 8 đỏ; (4) bỏ điều kiện `deviceId` khác máy ở `REJECT_NEW` → ca cùng máy đỏ. Ghi vào Implementation Notes.
- [x] `_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/` (qua `tickets.py note`, không sửa tay) -- sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root <worktree> note epic-license-api 6 "…"` (guard trả 403 `MUST_CHANGE_PASSWORD` ở bước 5 của `ClientSessionGuard`, change-password / logout cần ngoại lệ; login ở `modules/client-auth`; khóa tạm `ClientLoginAttempts`) và `… 7 "…"` (login bỏ thu hồi thiết bị khi còn suất; test helper `clientLogin`, `createLoginCustomer`, `randomFingerprint` trong `test/support/client-sessions.ts`); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, then mọi file xanh, gồm `client-login.e2e-spec.ts`, `client-login-devices.e2e-spec.ts` và `license-check` / `license-heartbeat` của Story 3.3 không đổi kết quả.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh.
- Given đột biến "bỏ `FOR UPDATE` dòng khách", when chạy e2e TCCN 11, then đỏ (hoặc Implementation Notes ghi kết quả thực tế kèm cách đã xác nhận test bắt được tranh chấp).
- Given cây git sau khi build, when `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`, then rỗng; `git diff --stat <baseline> -- apps/api/prisma` rỗng.

## Implementation Notes

**Đã làm (theo Tasks):**
- `packages/shared`: 5 mã lỗi mới (`DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, `SESSION_ACTIVE_ELSEWHERE`, `LOCKED`, `DELETED`) kèm thông điệp bảng 8.5 / UX 4.2; `CLIENT_LOGIN_RATE_LIMITED_MESSAGE`, `lockedMessage()`, `deviceLimitMessage()` trong `messages.vi.ts`; `LicenseStatus` thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, type `LicenseLoginRejectionStatus`; `schemas/client-auth.ts` (`clientLoginSchema`, `ClientLoginInput`, `ClientLoginResponse`, `ClientDeviceSummary`, `CLIENT_DEVICE_NAME_MAX_LENGTH`, `CLIENT_OS_MAX_LENGTH`).
- `apps/api`: `license-payload.ts` (`LicensePayloadSession` cho phép `sessionId` / `deviceId` null, `buildLoginRejectionPayload`); `ClientSessionGuard` bước 5 trả 403 `MUST_CHANGE_PASSWORD` (đọc `customer.mustChangePassword` trong cùng truy vấn phiên, vẫn một truy vấn); module mới `modules/client-auth` (`ClientLoginAttempts`, `ClientAuthService`, `ClientAuthController`, `ClientLoginDto`, `ClientAuthModule`), `AppModule` import `ClientAuthModule` sau `LicenseModule`.
- Test: `client-auth.service.spec.ts` (9 ca), spec guard (+7 ca), spec payload (+8 ca), spec shared (`error-codes`, `license-status`, `schemas/client-auth`); e2e `client-login.e2e-spec.ts` (21 ca: TCCN 1, 2, 3, 9, 12, 13, 14, body sai) và `client-login-devices.e2e-spec.ts` (9 ca: TCCN 4–8, 10, 11, REJECT_NEW cùng máy); helper `randomFingerprint`, `createLoginCustomer`, `clientLogin`, `DEFAULT_CLIENT_PASSWORD` trong `test/support/client-sessions.ts`.

**Quyết định nhỏ (lệch hoặc bổ sung so với Design Notes):**
- `now` của bước 2–6 đọc **sau** khi có khóa dòng khách (như `LicenseService`), không đọc ở đầu `login`: các lần đăng nhập xếp hàng ở dòng khách không ghi thời điểm lùi (`startedAt`, `endedAt` của phiên bị đá). `LoginEvent` FAILED lấy `clock.now()` lúc ghi. `LoginEvent.createdAt`, `Device.firstSeenAt`, `TrialDeviceUsage.firstUsedAt` đều đặt từ `CLOCK` (không dùng `now()` của DB) để e2e có `FakeClock` và thống kê Story 6.6 khớp giờ của app.
- `buildLoginRejectionPayload` gán `reason` tường minh (`LOCKED` thì `lockedReason`, còn lại `null`) thay vì dựa vào bản gốc của `buildLicensePayload`; kết quả như nhau với thứ tự kiểm hiện tại nhưng không phụ thuộc vào nó. Gán lại khóa đã có nên thứ tự `LICENSE_PAYLOAD_KEYS` giữ nguyên (có test).
- `passwordHash` đổi giữa lúc kiểm và lúc khóa: `INVALID_CREDENTIALS` nhưng không `registerFailure` (mật khẩu đã đúng lúc kiểm).
- `TrialDeviceUsage.createMany(skipDuplicates)` ra `count` 0 mà đọc lại không còn dòng (chỉ xảy ra nếu dòng bị xóa xen giữa) cũng từ chối `TRIAL_USED_ON_DEVICE`, giữ bất biến "mỗi máy một khách dùng thử". Thêm một e2e: hai khách dùng thử đăng nhập song song trên cùng máy mới (5 vòng) → đúng một 200, một 403.
- `os` bắt buộc có trong body (chuỗi, được rỗng; spec "thiếu từng trường"), dùng `trimmedText` của `schemas/fields.ts`: thiếu thì "Hệ điều hành phải là chuỗi ký tự.", quá dài "Hệ điều hành tối đa 100 ký tự.".
- `LicenseLoginRejectionStatus` là type (`Extract<LicenseStatus, …>`), spec khẳng định mỗi trạng thái cũng là một `ErrorCode`.
- Không thêm thư viện, không đổi `schema.prisma` / migration, không `AuditLog`, không dòng ma trận phạm vi cho `/api/client/*` (Decision (a) của epic); TCCN 6 kiểm phiên của khách khác không bị đá và vẫn check được.

**Kiểm thử (2026-12-12, worktree, DB `license_test_w2`):**
- `pnpm --filter @license-system/shared exec vitest run src/error-codes.spec.ts src/license-status.spec.ts src/schemas/client-auth.spec.ts`: 3 file, 57 test xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/license src/modules/client-auth`: 12 suite, 170 test xanh.
- `pnpm lint`: xanh (đã `prettier --write` 6 file mới / sửa). `pnpm typecheck`: xanh. `pnpm test`: shared 492, api 944 (48 suite), admin 394 (33 file), `test:vn-tz` 107, đều xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`: 36 suite, 709 test xanh (94,6 s), gồm hai file mới và `license-check` / `license-heartbeat` của Story 3.3. Cảnh báo `pg` "Calling client.query() when the client is already executing a query" có trong lần chạy toàn bộ nhưng không xuất hiện khi chạy riêng hai file mới (có từ trước, không thuộc story này).
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`: rỗng. `git diff --stat f68f4c3 -- apps/api/prisma`: rỗng. `apps/api/src/modules/admin-auth` không đổi.

**Kiểm thử đột biến (risk high):** sửa tạm `client-auth.service.ts`, chép lại bản sao lưu sau mỗi lần, `diff` với bản sao lưu rỗng.
1. Bỏ `FOR UPDATE` dòng khách: e2e TCCN 11 (20 vòng) **đỏ ngay vòng 0** (`statuses` `[200, 200]`), chạy 4 lần đều đỏ ở vòng 0; không cần chèn `pg_sleep`.
2. Đếm cả thiết bị đã thu hồi khi kiểm suất: TCCN 5 đỏ (M2 nhận 403 sau khi M1 bị thu hồi).
3. Ghi `TrialDeviceUsage` cho cả khách trả phí: TCCN 8 đỏ (K trả phí trên F nhận 403 `TRIAL_USED_ON_DEVICE`).
4. Bỏ điều kiện "thiết bị khác" ở `REJECT_NEW`: ca cùng máy (Open question (a)) đỏ (409).

**Ghi chú cho story sau (qua `tickets.py note`):** Story 3.6 (id 6): guard trả 403 `MUST_CHANGE_PASSWORD` ở bước 5, change-password / logout cần ngoại lệ; login ở `modules/client-auth`; khóa tạm là `ClientLoginAttempts`. Story 3.7 (id 7): login bỏ thu hồi thiết bị khi còn suất; helper `clientLogin`, `createLoginCustomer`, `randomFingerprint` trong `test/support/client-sessions.ts`. Sau review thêm một dòng cho Story 3.6: guard trả `MUST_CHANGE_PASSWORD` trước envelope `LOCKED` / `DELETED`, change-password cần quyết định cho khách bị khóa / đã xóa.

**Sau review (patch):** `ClientAuthService.login(input, req)` nhận request thay cho `ip` (task ghi `login(input, ip)`): khóa bộ đếm sai mật khẩu là `clientIp(req)` (IPv6 gộp /64), `LoginEvent.ip` / `ClientSession.ip` lưu địa chỉ trần (`clientAddress`, như `auditIp`); `registerFailure` chạy ngay sau `isLocked`, trước Argon2, mật khẩu đúng thì `clear`. Spec `client-auth.service.spec.ts` 11 ca.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 4 findings — high 0, medium 1, low 2, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` Khóa tạm 5 lần / 15 phút bị vượt khi gửi song song: `login()` kiểm `isLocked` rồi mới `await verifyPassword` (Argon2) và chỉ `registerFailure` sau đó, nên N request sai cùng lúc từ một IP đều lọt qua `isLocked` và đều được kiểm mật khẩu (tới giới hạn throttler 300 / phút / IP) — đã xác minh: không có gì giữa `isLocked` và Argon2 ghi lần thử. Đã sửa: `registerFailure` chạy đồng bộ ngay sau `isLocked` (không `await` ở giữa), trước Argon2; mật khẩu đúng vẫn `clear`, sai không đếm lần hai. Spec mới: với `verifyPassword` còn treo, lần sai thứ 6 song song nhận 429 `RATE_LIMITED` (bộ đếm `ClientLoginAttempts` thật), đỏ với thứ tự cũ.
  - `[low]` `[patch]` IPv6 bị lưu thành subnet `/64` (ví dụ `2001:db8:1:2::/64`) trong `LoginEvent.ip` và `ClientSession.ip`, vì cùng giá trị `clientIp(req)` vừa làm khóa bộ đếm vừa được ghi DB — đã xác minh: `normalizeIp` gộp IPv6 theo /64, còn `common/audit/audit-record.ts` (`auditIp`) cố ý lưu địa chỉ trần; khách IPv6 gặp hằng ngày. Đã sửa: service nhận request, khóa bộ đếm vẫn `clientIp(req)` (/64), lưu `clientAddress(req)` (`clientIp(req, 128)` bỏ `/128`, như `auditIp`); spec mới cho request IPv6.
  - `[low]` `[reject]` Guard trả 403 `MUST_CHANGE_PASSWORD` trước khi service trả envelope `LOCKED` / `DELETED`, nên khách vừa bị buộc đổi mật khẩu vừa bị khóa / xóa mềm trong lúc có phiên mở chỉ thấy màn hình đổi mật khẩu — có thật, nhưng hiếm (phải có cờ buộc đổi mật khẩu chưa xử lý và bị khóa / xóa giữa phiên), phần mềm vẫn tới màn hình khóa sau khi đổi mật khẩu (Story 3.6), plan đặt bước này đúng chỗ story chỉ ("sau bước kiểm fingerprint"), và sửa cần thêm cột và nhánh vào guard. Đã ghi chú cho Story 3.6 qua `tickets.py note` (change-password với khách bị khóa / đã xóa).
  - `[false]` `[reject]` `REJECT_NEW` tính cả phiên mở trên máy đã bị thu hồi là "đang dùng ở máy khác" — không xảy ra: không đường production nào để phiên mở trên máy đã thu hồi; Story 3.7 (ticket, TCCN gỡ máy và Notes) thu hồi máy và kết thúc phiên trên máy đó (`DEVICE_REVOKED`) trong một transaction, còn login bỏ thu hồi thiết bị kèm kết thúc mọi phiên mở. Trạng thái đó chỉ có trong helper e2e `revoke()`.
- Kiểm lại sau patch: `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (shared 492, api 946, admin 394, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (36 suite / 709 test); `git ls-files` không có `.pem` / `keys/` / `.env`; `apps/api/prisma` không đổi.

## Design Notes

**Service** (`ClientAuthService.login(input, ip)`); `fail(code, status, details?, message?)` tạo `AppException`:

```ts
const now = clock.now(); const license = await settings.get('license');
const found = await prisma.customer.findFirst({ where: { username }, orderBy: { deletedAt: { sort: 'desc', nulls: 'first' } }, select: { id, passwordHash } });
const event = { usernameAttempted: username, customerId: found?.id ?? null, ip, deviceName, fingerprintHash: fingerprint, os: os || null, appVersion };
try {
  if (attempts.isLocked(username, ip)) throw fail(RATE_LIMITED, 429, {}, CLIENT_LOGIN_RATE_LIMITED_MESSAGE);
  if (!(await verifyPassword(found?.passwordHash ?? await dummyHash, password)) || !found) { attempts.registerFailure(username, ip); throw fail(INVALID_CREDENTIALS, 401); }
  attempts.clear(username, ip);
  return await prisma.$transaction(tx => loginLocked(tx, found, input, ip, now, license));
} catch (e) {
  if (e instanceof AppException) await prisma.loginEvent.create({ data: { ...event, result: FAILED, reason: e.code } });
  throw e;
}
```

`loginLocked`: `SELECT "id","code","passwordHash","deletedAt","locked","lockedReason","expiresAt","isTrial","maxDevices","mustChangePassword" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE` → khác `passwordHash` đã kiểm: `INVALID_CREDENTIALS` → `deletedAt`: 403 `DELETED` + envelope → `locked`: 403 `LOCKED` + envelope, message `lockedMessage(lockedReason)` → `device = findUnique(customerId_fingerprintHash)`; `needsSlot = !device || device.revokedAt`; `needsSlot && count(revokedAt null) >= maxDevices` → 403 `DEVICE_LIMIT` `{ devices, envelope }`, message `deviceLimitMessage(maxDevices, devices.map(d => d.name))` → `isTrial && trialUsage?.customerId !== id` (có dòng) → 403 `TRIAL_USED_ON_DEVICE` + envelope → `REJECT_NEW` && có phiên `{ customerId, endedAt: null, lastHeartbeatAt: { gte: now − 2×interval }, ...(device ? { deviceId: { not: device.id } } : {}) }` → 409 `SESSION_ACTIVE_ELSEWHERE` → ghi bước 6 → `{ sessionToken, mustChangePassword, envelope }`.

Ghi `TrialDeviceUsage` bằng `tx.trialDeviceUsage.createMany({ data: [{ fingerprintHash, customerId, firstUsedAt: now }], skipDuplicates: true })`: `count` 0 thì đọc lại dòng, thuộc khách khác (hai khách dùng thử khác nhau đăng nhập cùng máy song song, khóa dòng khách không chặn được) → ném `TRIAL_USED_ON_DEVICE` (rollback toàn bộ). `UsageDaily.sessions` bằng `$executeRaw` `INSERT … ("customerId","date","sessions") VALUES (…, ${vnDate(now)}::date, 1) ON CONFLICT ("customerId","date") DO UPDATE SET "sessions" = "UsageDaily"."sessions" + 1`, như mẫu `minutes` của Story 3.3. Tìm khách và kiểm mật khẩu ngoài transaction để Argon2 không giữ khóa dòng; đổi mật khẩu xen giữa bị chặn bởi so `passwordHash` dưới khóa. Khách được tìm trước khi kiểm khóa tạm, chỉ để `LoginEvent` `RATE_LIMITED` mang `customerId` (Story 6.6 cho nhân viên thấy lần bị chặn của khách mình); thứ tự phản hồi giữ đúng 7.3.

**Envelope kèm lỗi:** `buildLoginRejectionPayload(input, status) = { ...buildLicensePayload({ ...input, session: { sessionId: null, deviceId: null, fingerprint } }), status, offlineValidUntil: null }` (gán khóa đã có giữ nguyên thứ tự; `reason` của bản gốc đã đúng với `LOCKED`, null với trạng thái khác vì khách bị khóa đã dừng ở bước 2).

**Thông điệp:** `lockedMessage(reason)` = reason (trim) có nội dung ? `Tài khoản đã bị khóa: ${reason}. Liên hệ người bán.` : `ERROR_MESSAGES.LOCKED`; `deviceLimitMessage(n, names)` = `Tài khoản đang dùng trên tối đa ${n} máy: ${names.join(', ')}. Liên hệ người bán để gỡ bớt máy.`; `CLIENT_LOGIN_RATE_LIMITED_MESSAGE` = "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút." (`ERROR_MESSAGES.RATE_LIMITED` chung giữ nguyên cho throttler).

**Schema login:** `username: z.string().trim().toLowerCase().min(1).max(ADMIN_USERNAME_MAX_LENGTH)` (không kiểm `USERNAME_PATTERN`: username lạ là `INVALID_CREDENTIALS` có `LoginEvent`), `password: z.string().min(1).max(ADMIN_PASSWORD_MAX_LENGTH)` (không trim), `fingerprint: fingerprintSchema`, `deviceName: trim 1–100`, `os: trim 0–100` (`''` lưu null), `appVersion: appVersionSchema`, `nonce: clientNonceSchema`; thông điệp tiếng Việt ("Nhập tên đăng nhập.", "Nhập mật khẩu.", "Nhập tên máy.", "Tên máy tối đa 100 ký tự.", "Hệ điều hành tối đa 100 ký tự.").

**Bộ đếm:** lớp con rỗng `ClientLoginAttempts` thay vì cung cấp lại `LoginAttemptsService` trong module mới: token DI riêng nên không bao giờ dùng chung instance với web admin, và không phải sửa file của Story 1.4.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/error-codes.spec.ts src/license-status.spec.ts src/schemas/client-auth.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/license src/modules/client-auth` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (admin chỉ `Test timed out in 5000ms` thì chạy `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh. Không dùng `license_test`.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` -- expected: rỗng.

## Auto Run Result

Status: built

- **Tóm tắt:** Phần mềm đăng nhập được bằng `POST /api/client/auth/login` (Story 3.2, architecture 7.3): tìm khách theo username (chữ thường, ưu tiên khách chưa xóa) và kiểm mật khẩu ngoài transaction; khóa tạm 5 lần sai / 15 phút theo username + IP (bộ đếm riêng `ClientLoginAttempts`, 429 "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút."); một transaction khóa dòng khách kiểm `DELETED` / `LOCKED` (403 kèm envelope), giới hạn máy (403 `DEVICE_LIMIT` kèm danh sách máy và envelope, máy cũ không tốn suất, máy đã gỡ được bỏ thu hồi khi còn suất), dùng thử một lần mỗi máy (403 `TRIAL_USED_ON_DEVICE` kèm envelope), `REJECT_NEW` (409 `SESSION_ACTIVE_ELSEWHERE`, phiên trên chính máy này không chặn) rồi mới ghi thiết bị, `TrialDeviceUsage`, kết thúc phiên cũ `KICKED_BY_NEW_LOGIN`, phiên mới (token 32 byte, lưu sha256), `lastLoginAt`, `UsageDaily.sessions`, `LoginEvent` SUCCESS; bị từ chối thì rollback và chỉ ghi `LoginEvent` FAILED. Trả `{ sessionToken, mustChangePassword, envelope }` (envelope v1 ký Ed25519, `EXPIRED` / `PENDING_PAYMENT` vẫn 200). `ClientSessionGuard` thêm 403 `MUST_CHANGE_PASSWORD` cho check / heartbeat.
- **File:**
  - `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`, `index.ts` — 5 mã lỗi mới, thông điệp 8.5 / UX 4.2, `CLIENT_LOGIN_RATE_LIMITED_MESSAGE`, `lockedMessage`, `deviceLimitMessage`.
  - `packages/shared/src/license-status.ts` (+ spec) — `LicenseStatus` thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`; `LicenseLoginRejectionStatus`.
  - `packages/shared/src/schemas/client-auth.ts` (+ spec) — `clientLoginSchema`, `ClientLoginResponse`, `ClientDeviceSummary`.
  - `apps/api/src/modules/license/license-payload.ts` (+ spec) — `sessionId` / `deviceId` có thể null, `buildLoginRejectionPayload`.
  - `apps/api/src/common/auth/client-session.guard.ts` (+ spec) — bước 5: 403 `MUST_CHANGE_PASSWORD`.
  - `apps/api/src/modules/client-auth/` (`client-auth.service.ts` + spec, `client-auth.controller.ts`, `client-auth.module.ts`, `client-login-attempts.ts`, `dto/client-login.dto.ts`) — login.
  - `apps/api/src/app.module.ts` — import `ClientAuthModule`.
  - `apps/api/test/support/client-sessions.ts`, `test/client-login.e2e-spec.ts` (21 ca), `test/client-login-devices.e2e-spec.ts` (9 ca) — helper và e2e.
  - Ticket 3.6, 3.7 (`## Notes`, qua `tickets.py note`) — điểm nối cho story sau.
- **Review (quick):** 4 phát hiện. 2 patch: khóa tạm bị vượt khi gửi song song (medium, đếm lần thử trước Argon2); IPv6 lưu thành subnet /64 trong `LoginEvent.ip` / `ClientSession.ip` (low, lưu địa chỉ trần như `auditIp`). 2 reject: guard trả `MUST_CHANGE_PASSWORD` trước envelope `LOCKED` / `DELETED` (low, hiếm, phần mềm vẫn tới màn hình khóa sau khi đổi mật khẩu, sửa cần thêm nhánh; đã ghi chú cho Story 3.6); `REJECT_NEW` tính phiên trên máy đã thu hồi (false: Story 3.7 kết thúc phiên khi gỡ máy, không đường production nào tạo trạng thái đó). Không defer.
- **Follow-up review:** `false` — vòng đầu, patch 0 high, 1 medium, 1 low.
- **Kiểm chứng (sau patch):** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 492, api 946, admin 394, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (36 suite / 709 test, gồm `client-login` 21, `client-login-devices` 9, `license-check` / `license-heartbeat` của Story 3.3); `git ls-files` không có `.pem` / `keys/` / `.env`; `apps/api/prisma` không đổi. Kiểm thử đột biến (bỏ `FOR UPDATE` → TCCN 11 đỏ ngay vòng 0; đếm cả máy đã thu hồi → TCCN 5 đỏ; ghi `TrialDeviceUsage` cho khách trả phí → TCCN 8 đỏ; bỏ điều kiện "máy khác" ở `REJECT_NEW` → ca cùng máy đỏ): xem Implementation Notes.
- **Rủi ro còn lại:** bộ đếm khóa tạm trong bộ nhớ, theo username + IP (một instance api; kẻ tấn công nhiều IP không bị chặn, như web admin); khách vừa bị buộc đổi mật khẩu vừa bị khóa / xóa nhận `MUST_CHANGE_PASSWORD` trước envelope khóa (Story 3.6 quyết định change-password); cảnh báo `pg` "client.query() when the client is already executing a query" khi chạy toàn bộ e2e có từ trước.
