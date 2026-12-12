---
title: 'Story 3.6: Tài khoản, gia hạn, meta, đổi mật khẩu, đăng xuất (client)'
type: feature
ticket: '6'
created: '2026-12-12'
status: built
baseline_revision: '5f9856e96222bc992f8055d31a867f00dae0bb84'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-tai-khoan-gia-han-meta-oi-mat-khau-ang-xuat-client.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred:
  - summary: >-
      Trang Nhật ký và tab Nhật ký của khách trên web admin hiện người thực hiện "Hệ thống" cho dòng CUSTOMER_PASSWORD_CHANGE (khách tự đổi mật khẩu trong phần mềm, actorId null).
    evidence: |-
      apps/admin/src/utils/audit-actor.ts actorText() trả 'Hệ thống' khi actorId === null; quy ước có từ trước (PASSWORD_RESET của Story 1.7 cũng actor null). Notes của Story 3.6 chốt actorId null; nhãn hành động "Khách tự đổi mật khẩu" đã nói rõ ai làm. Muốn hiện "Khách" thì cần nhánh theo action ở web admin, ngoài phạm vi story: ghi cho PO.
    location: >-
      apps/admin/src/utils/audit-actor.ts:15-20
    severity: low
---

<intent-contract>

## Intent

**Problem:** Phần mềm (Epic 4) chưa có API cho màn hình Thông tin tài khoản (UX 4.4), Đã hết hạn kèm QR gia hạn (UX 4.5), logo / liên hệ ở màn hình đăng nhập (UX 4.2), Đổi mật khẩu kể cả khi bị buộc (UX 4.8) và Đăng xuất; khách bị buộc đổi mật khẩu hiện bị `ClientSessionGuard` chặn ở mọi endpoint nên không có lối đổi.

**Approach:** Module mới `client-account` (`GET /api/client/account`, `/renewal-info` qua `ClientSessionGuard`; `GET /meta`, `/logo` công khai) và hai route mới trong `client-auth` (`POST /auth/change-password`, `/auth/logout`) được miễn bước `MUST_CHANGE_PASSWORD` của guard bằng decorator riêng `@AllowClientMustChangePassword()`. Kiểu phản hồi và schema body đặt ở `packages/shared`.

## Boundaries & Constraints

**Always:**
- Mọi dữ liệu đọc / ghi theo `ctx.customerId`, `ctx.sessionId`, `ctx.deviceId` của `@CurrentClientSession()`; không nhận id khách từ request; không gắn khách vào `req.user` (Decision (a) của epic: không dòng ma trận phạm vi cho `/api/client/*`).
- Trạng thái ở `/account` = `licenseStatus(customer, now, false)` (Assumption của story: không xét phiên bản app, không bao giờ `UPDATE_REQUIRED`); `daysLeft` bằng `daysLeft()` của `vnTime`, `now` từ `CLOCK`.
- QR gia hạn chỉ qua `VietQrService.buildPayload` / `renderPng` (không đổi file VietQR); nội dung `"GH " + customer.code`, số tiền là `price` của gói mặc định.
- Đổi mật khẩu: băm bằng `hashPassword`, ghi trong transaction khóa dòng khách (`SELECT … FOR UPDATE`) cùng `AuditService.log` (`CUSTOMER_PASSWORD_CHANGE`, `entityType` `Customer`, `customerId`, `before`/`after` chỉ `{ mustChangePassword }`, actor null). Không mật khẩu / hash nào trong audit, log, phản hồi.
- Đăng xuất không ghi audit (Assumption của epic); chỉ kết thúc phiên đang mở của request.

**Never:**
- Không đổi `schema.prisma`, migration, định dạng envelope, `VietQrService`, `GET /api/admin/settings/company/logo` (giữ quyền ADMIN), `plans.service.ts`.
- Không đổi thứ tự hay hành vi khác của `ClientSessionGuard` (ngoài ngoại lệ bước 5); không bỏ `MUST_CHANGE_PASSWORD` cho khách bị khóa / xóa (xem Design Notes).
- Không làm màn hình phần mềm (Story 4.2, 4.4, 4.5), quản lý thiết bị / phiên trên web admin (Story 3.7), reset mật khẩu khách (Story 2.5), QR đơn (Story 2.8), `client-sdk/PROTOCOL.md` (Story 4.1). Không thêm thư viện.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Account (TCCN 1) | K: gói G, `maxDevices` 2, M1 đang dùng + 1 máy đã gỡ; 6 đơn COMPLETED, 1 PENDING, 1 VOIDED; người phụ trách A có tên, SĐT, Zalo; phiên của K trên M1 | 200 đúng khóa `ClientAccount`: họ tên, mã, username, `planName` G, `firstActivatedAt`, `expiresAt`, `daysLeft`, `status`, `devices {used:1,max:2,currentName:'M1'}`, `renewals` = 5 đơn COMPLETED mới nhất theo `paidAt` giảm dần, `support` của A | Không có khóa mật khẩu / hash / dữ liệu khách khác |
| Renewal (TCCN 2) | Ngân hàng đã lưu; P1 mặc định 200.000 ₫, P2 đang bán, P3 ngừng bán; K mã `KH000123` | `plans` [P1, P2] theo `sortOrder`; `bank {bankName, accountNo, accountName}`; `transferContent` "GH KH000123"; `defaultPlanId` P1; `qrPayload` = `buildPayload({bin, accountNo, amount: 200000, content: 'GH KH000123'})`; `qrPngBase64` giải mã ra `qrPayload`; `support` của A | — |
| Renewal thiếu (TCCN 3) | (1) chưa lưu ngân hàng (`bin` hoặc `accountNo` rỗng); (2) ngân hàng có, P1 ngừng bán; (3) ngân hàng có, P1 xóa mềm | 200, `plans`/`transferContent`/`support` như trên; `defaultPlanId`, `qrPngBase64`, `qrPayload` null; `bank` null ở (1), có ở (2), (3) | Không 409 |
| Meta / logo (TCCN 4) | Công ty có tên, SĐT, Zalo, chưa logo; không token | `meta` = `{supportPhone, supportZalo, companyName, logoUrl: null}`; `logo` 404 `NOT_FOUND`; sau khi Admin tải PNG: `logoUrl` `/api/client/logo`, `logo` 200 `image/png` đúng byte | — |
| Đổi mật khẩu thường (TCCN 5) | Cờ false; lần lượt: thiếu `currentPassword`; sai; `newPassword` 7 ký tự; đúng + mới hợp lệ | 400 `VALIDATION_ERROR` field `currentPassword`; 400 `INVALID_CURRENT_PASSWORD`; 400 `VALIDATION_ERROR` field `newPassword`; 204 | Ba lần lỗi: hash không đổi, không audit |
| Đổi bắt buộc (TCCN 6) | Cờ true, vừa đăng nhập | `/account`, `/renewal-info` 403 `MUST_CHANGE_PASSWORD`; change-password `{newPassword}` 204; cờ false; check 200 kèm envelope | — |
| Bắt buộc + khóa / xóa | Cờ true, phiên mở, rồi khách bị khóa (lý do) hoặc xóa mềm | check 403 `MUST_CHANGE_PASSWORD`; change-password 204; check 200 envelope `LOCKED` (kèm `reason`) / `DELETED` | — |
| Đăng xuất (TCCN 7) | Phiên P mở; khách khác đang bị buộc đổi | logout 204, P `endReason` `LOGOUT`, `endedAt` = now; check bằng token P 401 `SESSION_REVOKED`; khách bị buộc đổi logout 204 | Phiên đã kết thúc giữa guard và lệnh ghi: vẫn 204, không đè `endReason` |
| Phạm vi (TCCN 8) | Phiên K, phiên L, access token web admin hợp lệ | Mỗi phiên chỉ đọc / đổi dữ liệu của khách mình (L đổi mật khẩu thì hash K không đổi; L logout thì phiên K vẫn mở); token admin 401 `SESSION_REVOKED` ở cả 4 route | Không mật khẩu nào trong log (`LOG_LEVEL` info) hay dòng audit |
| Tranh chấp (unit) | Dưới khóa: `passwordHash` đã khác lần đọc / phiên đã kết thúc | 409 `CONFLICT` / 401 theo `sessionEndedCode(endReason)`; không ghi, không audit | Rollback |

</intent-contract>

## Code Map

- `apps/api/src/common/auth/client-session.guard.ts` -- bước 5 (`session.customer.mustChangePassword` → 403); thêm `Reflector`, chỉ tra metadata khi cờ true. `client-session.guard.spec.ts` -- `setup()` dựng `new ClientSessionGuard(prisma, logger)`, `contextOf()` chưa có `getHandler`/`getClass`. `allow-must-change-password.decorator.ts` + `jwt-admin.guard.ts:50-57` -- mẫu decorator / `reflector.getAllAndOverride` của web admin (không dùng lại decorator này).
- `apps/api/src/common/auth/client-request.ts` -- `ClientSessionContext`, `sessionEndedCode`; `current-client-session.decorator.ts` -- `@CurrentClientSession()`.
- `apps/api/src/modules/client-auth/` -- `client-auth.controller.ts` (`@Controller('client/auth')`, chỉ có login công khai), `client-auth.service.ts` (constructor `prisma, settings, appVersions, announcements, signer, attempts, @Inject(CLOCK) clock`), `client-auth.service.spec.ts:~160` (helper dựng service), `client-auth.module.ts`, `dto/client-login.dto.ts` (mẫu DTO).
- `apps/api/src/modules/admin-auth/admin-auth.service.ts:101-165` -- mẫu `changePassword` (`INVALID_CURRENT_PASSWORD` 400, băm ngoài transaction, so hash dưới khóa → 409 `CONFLICT`, audit trong `tx`).
- `apps/api/src/modules/license/license.service.ts` -- mẫu `$queryRaw … FOR UPDATE` dòng khách; `license-payload.ts` -- `licenseStatus(customer, now, updateRequired)`, `LicenseCustomer`. `common/time/vnTime.ts` -- `daysLeft`. `common/time/clock.ts` -- `CLOCK`.
- `apps/api/src/modules/orders/order-payment.service.ts:60-66` -- định nghĩa "chưa cấu hình ngân hàng" (`bin === '' || accountNo === ''`). `modules/vietqr/vietqr.service.ts` -- `buildPayload`, `renderPng`; `VietqrModule` export `VietQrService`.
- `apps/api/src/modules/settings/settings.service.ts` -- `get('bank' | 'company')`, `readCompanyLogo()` (404 khi chưa có); `settings.controller.ts:99-105` mẫu trả logo (`StreamableFile`, `Cache-Control: no-store`). `SettingsModule` export `SettingsService`.
- `apps/api/src/modules/plans/plans.service.ts:55-59` -- `PLAN_ORDER` (không export; chép lại, xem Design Notes). Gói đang bán = `isActive && deletedAt null`.
- `apps/api/prisma/schema.prisma` -- `Customer` (`owner`, `plan`, `firstActivatedAt`, `maxDevices`), `AdminUser` (`fullName`, `phone?`, `zalo?`), `Order` (`status`, `paidAt?`, `amountReceived?`, `newExpiresAt?`, `plan?`), `Device`, `ClientSession`, `SessionEndReason.LOGOUT`. Không đổi.
- `apps/api/src/common/audit/audit.service.ts`, `audit-record.ts` -- `AuditService.log(entry, tx)`, actor lấy từ `req.user` (Client API không có → null). `AuditModule` là `@Global`.
- `apps/api/src/app.module.ts` -- thêm `ClientAccountModule` sau `ClientAuthModule`.
- `packages/shared/src/schemas/client-auth.ts`, `client-auth.spec.ts` -- thêm schema đổi mật khẩu; `schemas/customers.ts:71` `customerPasswordSchema`; `schemas/admin-auth.ts` `ADMIN_PASSWORD_MAX_LENGTH`; `license-status.ts` `LicenseStatus`; `enums.ts` `DurationUnit`; `index.ts`; `audit-actions.ts`, `audit-actions.spec.ts`; `error-codes.ts` (`ValidationFieldError`; mã cần dùng đã có: `VALIDATION_ERROR`, `INVALID_CURRENT_PASSWORD`, `CONFLICT`, `MUST_CHANGE_PASSWORD`, `SESSION_REVOKED`, `NOT_FOUND`).
- `apps/api/test/support/client-sessions.ts` (`clientLogin`, `createLoginCustomer`, `clientLicenseCall`, `nextClientIp`, `randomFingerprint`, `setLicenseSettings`), `sales-data.ts` (`createCustomer` có `code`, `createPlan`, `createOrder`, `createDevice`; không sửa), `admin-users.ts`, `scope-actors.ts` (`asAdmin()`), `qr-image.ts` (`decodeQrPng`), `capture-stream.ts`, `fake-clock.ts`, `license-envelope.ts`; mẫu e2e: `client-login.e2e-spec.ts` (`expectError`, `verified`), `orders-qr.e2e-spec.ts` (lưu `bank`, `jest.setTimeout(30_000)`), `settings-api.e2e-spec.ts:66-75,98-103,137-141` (PNG giả, `UPLOAD_DIR` tạm trước `createTestApp`, upload logo), `license-check.e2e-spec.ts:55-65` (đặt `LOG_LEVEL` tạm + `CaptureStream`).
- `docs/planning/architecture.md` mục 7.2 -- bảng Client API.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/client-auth.ts`, `client-auth.spec.ts` -- thêm `CURRENT_PASSWORD_REQUIRED_MESSAGE` ("Nhập mật khẩu hiện tại."), `clientChangePasswordSchema` (Design Notes), `ClientChangePasswordInput`. Spec: chỉ `newPassword` hợp lệ; `currentPassword` `null` / 257 ký tự sai ở `currentPassword`; `newPassword` thiếu / 7 / 257 ký tự sai ở `newPassword`; không trim.
- [x] `packages/shared/src/schemas/client-account.ts`, `index.ts` -- kiểu phản hồi `ClientSupportContact`, `ClientAccountStatus`, `ClientRenewalItem`, `ClientAccount`, `ClientRenewalPlan`, `ClientBankInfo`, `ClientRenewalInfo`, `ClientMeta` (Design Notes; chỉ kiểu, không runtime).
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `CUSTOMER_PASSWORD_CHANGE` (chú thích Story 3.6: khách tự đổi trong phần mềm, actor null, `before`/`after` chỉ `mustChangePassword`), nhãn "Khách tự đổi mật khẩu"; spec khẳng định nhãn.
- [x] `apps/api/src/common/auth/allow-client-must-change-password.decorator.ts`, `client-session.guard.ts`, `client-session.guard.spec.ts` -- decorator + ngoại lệ bước 5 (Design Notes), sửa docstring. Spec: `setup` truyền `new Reflector()`, `contextOf` có `getHandler`/`getClass`; cờ true + handler có decorator → qua, gắn context, không log; decorator ở class → qua; không decorator → 403 như cũ; cờ false không cần metadata.
- [x] `apps/api/src/modules/client-auth/client-auth.service.ts`, `client-auth.service.spec.ts` -- constructor thêm `AuditService` (tham số cuối); `changePassword(ctx, input)`, `logout(ctx)` theo Design Notes. Spec: thường thiếu / `''` → 400 field `currentPassword`, không `verifyPassword`, không transaction; sai → 400 `INVALID_CURRENT_PASSWORD`, không băm; bắt buộc → không `verifyPassword`; thành công → khóa khách trước, đọc phiên, `customer.update {passwordHash, mustChangePassword:false}`, audit qua `tx` đúng entry; hash đổi dưới khóa → 409, không update / audit; phiên kết thúc dưới khóa → 401 theo `endReason`; logout gọi `updateMany` đúng `where` / `data` với `clock.now()`. Test login cũ vẫn xanh.
- [x] `apps/api/src/modules/client-auth/dto/client-change-password.dto.ts`, `client-auth.controller.ts`, `client-auth.module.ts` -- `POST change-password` và `POST logout`: `@HttpCode(204)`, `@UseGuards(ClientSessionGuard)`, `@AllowClientMustChangePassword()`, `@CurrentClientSession()`; module thêm `ClientSessionGuard` vào providers; sửa docstring.
- [x] `apps/api/src/modules/client-account/client-account.service.ts`, `client-account.service.spec.ts`, `client-account.controller.ts`, `client-account.module.ts`, `apps/api/src/app.module.ts` -- `@Controller('client')`: `GET account`, `GET renewal-info` (`@UseGuards(ClientSessionGuard)`), `GET meta`, `GET logo` (công khai, `StreamableFile`, `Cache-Control: no-store`); service theo Design Notes; module import `SettingsModule`, `VietqrModule`, provide service + `ClientSessionGuard`. Spec (Prisma, settings, VietQR giả): map account (`TRIAL` khi `isTrial`, null khi chưa kích hoạt, `daysLeft`), truy vấn đơn đúng `where`/`orderBy`/`take: 5`; renewal-info đủ 4 nhánh (ok, thiếu `bin`, thiếu `accountNo`, không gói mặc định trong danh sách) và `buildPayload` nhận đúng tham số; meta `logoUrl` null / `/api/client/logo`.
- [x] `apps/api/test/support/client-sessions.ts` -- `clientApiCall(app, 'get' | 'post', path, { token?, fingerprint?, appVersion?, body?, ip? })` gửi `Authorization`, `X-Device-Fingerprint`, `X-App-Version` (mặc định `DEFAULT_APP_VERSION`), `X-Forwarded-For` `nextClientIp()` (`null` bỏ header).
- [x] `apps/api/test/client-account.e2e-spec.ts` -- app `FakeClock`, `UPLOAD_DIR` tạm (như `settings-api`), `jest.setTimeout(30_000)`; phiên tạo bằng `clientLogin` (`deviceName` `M1`); dòng Account, Renewal, Renewal thiếu, Meta / logo của I/O Matrix; TCCN 8 phần đọc (phiên L chỉ thấy L, token admin ký bằng `AccessTokenService` → 401 `SESSION_REVOKED` ở `/account`, `/renewal-info`); `meta`/`logo` không gửi `Authorization`. Lỗi kiểm đúng `{ error: { code, message, details } }` -- TCCN 1–4, 8.
- [x] `apps/api/test/client-password.e2e-spec.ts` -- một app `FakeClock` + `CaptureStream`, `LOG_LEVEL=info` đặt tạm; dòng Đổi mật khẩu thường, Đổi bắt buộc, Bắt buộc + khóa / xóa, Đăng xuất, Phạm vi (phần ghi) của I/O Matrix; TCCN 5 kiểm hash không đổi sau ba lần lỗi, login mật khẩu mới 200, cũ 401 `INVALID_CREDENTIALS`, phiên cũ check 200 trước khi login lại; TCCN 6 kiểm envelope bằng `LicenseSigner.publicKey()`; TCCN 8: đúng một dòng `AuditLog` `CUSTOMER_PASSWORD_CHANGE` mỗi lần đổi thành công (`customerId`, `entityId` = khách, `actorId` null), JSON dòng audit và mọi dòng log thô không chứa mật khẩu nào đã gửi -- TCCN 5–8.
- [x] `docs/planning/architecture.md` mục 7.2 -- dòng `GET /account` liệt kê khóa `ClientAccount`; `GET /renewal-info` ghi `bank` null khi chưa cấu hình ngân hàng, `defaultPlanId`/`qrPngBase64`/`qrPayload` null khi thiếu ngân hàng hoặc gói mặc định đang bán (Open question (a)); `GET /meta` `logoUrl` = `/api/client/logo`; `POST /auth/change-password` lỗi `400 VALIDATION_ERROR` / `INVALID_CURRENT_PASSWORD`, `currentPassword` bỏ qua khi bị buộc đổi.
- [x] `apps/api/src/common/auth/client-session.guard.ts`, `apps/api/src/modules/client-auth/client-auth.service.ts` (sửa tạm, hoàn lại, `diff` với bản sao lưu ở scratchpad rỗng) -- đột biến: (1) bỏ ngoại lệ bước 5 → e2e TCCN 6 / 7 đỏ; (2) luôn bỏ qua mật khẩu hiện tại → spec + e2e TCCN 5 đỏ. Ghi kết quả vào Implementation Notes.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, then mọi file xanh, gồm hai file e2e mới và e2e của Story 3.2–3.5 không đổi kết quả.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh.
- Given cây git sau khi build, when `git diff --stat 5f9856e96222bc992f8055d31a867f00dae0bb84 -- apps/api/prisma apps/api/src/modules/vietqr apps/api/src/modules/plans` và `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`, then cả hai rỗng.

## Implementation Notes

**Quyết định nhỏ (trong phạm vi Design Notes):**
- `ClientSessionGuard` nhận `Reflector` ở tham số cuối (`prisma, logger, reflector`); metadata tra bằng `getAllAndOverride(ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY, [handler, class]) === true`, chỉ khi cờ bật. Khóa `'allowClientMustChangePassword'` riêng, spec khẳng định khóa `allowMustChangePassword` của web admin không mở Client API.
- `changePassword`: dòng khách không còn dưới khóa (`!locked`, ví dụ xóa vĩnh viễn xen giữa) gộp vào nhánh 401 theo `sessionEndedCode` thay vì để `TypeError` thành 500. Thứ tự giữ như Design Notes: phiên kết thúc (401) trước hash đổi (409).
- `client-account.ts` của shared chỉ có kiểu; thêm kiểu có tên `ClientAccountDevices` cho `devices`. Hằng số `CLIENT_LOGO_URL`, `RENEWAL_TRANSFER_PREFIX` (`'GH '`), `ACCOUNT_RENEWALS_LIMIT` (5), hàm `accountStatus` và `PLAN_ORDER` (chép từ `plans.service.ts`, có chú thích trỏ nguồn) đặt trong `client-account.service.ts`.
- Schema: `currentPassword` không phải chuỗi (`null`, số) báo `CURRENT_PASSWORD_REQUIRED_MESSAGE`; quá 256 ký tự báo "Mật khẩu tối đa 256 ký tự." (như login).
- `clientApiCall(app, method, path, …)`: `path` tính từ `/api/client` (ví dụ `/account`, `/auth/logout`); `body` chỉ gửi khi có.
- E2E: khóa / xóa mềm ở dòng "Bắt buộc + khóa / xóa" qua API web admin (`asAdmin()`), TCCN 6 dùng luồng thật reset mật khẩu (Story 2.5) rồi đăng nhập bằng mật khẩu tạm. TCCN 1 thêm `app.minSupportedVersion = 9.0.0` để khẳng định `/account` không bao giờ `UPDATE_REQUIRED`.
- Không thêm thư viện. Không đổi `schema.prisma`, migration, `VietQrService`, `plans.service.ts`, `GET /api/admin/settings/company/logo`.

**Kết quả kiểm thử (2026-12-13):**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/client-auth.spec.ts src/audit-actions.spec.ts`: 60 xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/client-auth src/modules/client-account`: 123 xanh.
- `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 595, api 1104 + `test:vn-tz` 107, admin 434).
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e`: 42 file, 853 test xanh (gồm `client-account.e2e-spec.ts` 15, `client-password.e2e-spec.ts` 12; e2e Story 3.2–3.5 không đổi kết quả).
- `git diff --stat 5f9856e… -- apps/api/prisma apps/api/src/modules/vietqr apps/api/src/modules/plans` và `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`: rỗng.
- `client-password.e2e-spec.ts` in một `DeprecationWarning` của `pg` ("client.query() when the client is already executing a query"): đến từ route web admin reset / khóa / xóa khách mà test gọi, `customer-detail.e2e-spec.ts` có sẵn cùng cảnh báo; không phải mã của story này.

**Đột biến (sao lưu ở scratchpad, hoàn lại, `diff` rỗng):**
1. `client-session.guard.ts` bỏ ngoại lệ bước 5 (`mustChangePassword && !allowsMustChangePassword(…)` → `mustChangePassword`): e2e `client-password` đỏ 5 test (TCCN 6 ×2, bắt buộc + khóa / xóa ×2, TCCN 7 khách bị buộc đổi đăng xuất).
2. `client-auth.service.ts` luôn bỏ qua mật khẩu hiện tại (`if (!current.mustChangePassword && (false as boolean))`): spec `client-auth` đỏ 4 test, e2e TCCN 5 đỏ.

**Thủ công (chưa làm, không chặn build):** quét QR của `GET /renewal-info` bằng app ngân hàng thật.

**Sau review (patch, 2026-12-13):**
- Mật khẩu mới trùng mật khẩu đang dùng: 400 `VALIDATION_ERROR` ở `newPassword` (`NEW_PASSWORD_SAME_MESSAGE` "Mật khẩu mới phải khác mật khẩu hiện tại.", cùng câu với web admin). Khách thường: so chuỗi với `currentPassword` vừa kiểm đúng; khách bị buộc đổi: `verifyPassword(hash hiện tại, newPassword)` nên gửi lại mật khẩu tạm bị từ chối, cờ vẫn bật, không nhật ký. Spec `client-auth` +2 ca (sửa ca bắt buộc: chỉ `verifyPassword(hash, newPassword)`), e2e TCCN 5 / 6 thêm bước trùng mật khẩu.
- `architecture.md`: bảng 8.5 thêm `INVALID_CURRENT_PASSWORD`, `VALIDATION_ERROR`, `CONFLICT`, `NOT_FOUND` (logo) của Client API; 7.2 ghi đúng `firstActivatedAt` null cả với khách dùng thử, change-password thêm lỗi trùng mật khẩu. Chú thích `ClientAccount.firstActivatedAt` / `expiresAt` sửa theo; e2e "TRIAL, EXPIRED and LOCKED" dùng khách dùng thử không có `firstActivatedAt` (như Story 2.10) và khẳng định `firstActivatedAt: null`.
- Tiêu đề `it.each` của spec guard bỏ `(%i %s)` (printf lấy sai cột).
- Kiểm lại: shared 60, api (auth, client-auth, client-account) 125 xanh; `pnpm lint`, `pnpm typecheck`, `pnpm test` xanh (shared 595, api 1106, admin 434, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` 42 file / 853 test xanh; `prisma`, `vietqr`, `plans` không đổi; không `.pem` / `keys/` / `.env`.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 5 findings — high 0, medium 1, low 4, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Mật khẩu mới trùng mật khẩu hiện tại / mật khẩu tạm vẫn được nhận (khách bị buộc đổi gửi lại mật khẩu tạm là tắt được cờ, FR-73 bị vượt) — đã xác minh: `changePassword` không so `newPassword` với hash, schema không `refine`; web admin chặn bằng `adminChangePasswordSchema`. Đã sửa: 400 `VALIDATION_ERROR` ở `newPassword` (`NEW_PASSWORD_SAME_MESSAGE`), so chuỗi ở nhánh thường, `verifyPassword(hash, newPassword)` ở nhánh bị buộc; spec +2 ca, e2e TCCN 5 / 6 thêm bước.
  - `[low]` `[patch]` Bảng mã 8.5 ("bảng duy nhất … chép sang PROTOCOL.md") thiếu mã Client API của story (`INVALID_CURRENT_PASSWORD`, `VALIDATION_ERROR` của change-password, `CONFLICT`, `NOT_FOUND` của logo) — đã xác minh ở `architecture.md:855-875`; Story 4.1 sẽ chép thiếu. Đã sửa: thêm 4 dòng vào bảng 8.5.
  - `[low]` `[patch]` Tài liệu 7.2 / chú thích kiểu ghi `firstActivatedAt` null "khi chưa kích hoạt" cùng `expiresAt`, nhưng khách dùng thử có `expiresAt` mà không bao giờ có `firstActivatedAt` (`customers.service.ts:406-411`); fixture e2e dùng thử có sẵn `firstActivatedAt` — đã xác minh; mã trả đúng giá trị lưu. Đã sửa: câu chữ 7.2 và chú thích `ClientAccount`, fixture dùng thử `firstActivatedAt: null` kèm khẳng định.
  - `[low]` `[defer]` Web admin hiện người thực hiện "Hệ thống" cho `CUSTOMER_PASSWORD_CHANGE` (actor null) — có thật (`apps/admin/src/utils/audit-actor.ts:15-20`), nhưng quy ước "actor null → Hệ thống" có từ trước (Story 1.7 `PASSWORD_RESET`), Notes của story chốt actor null và nhãn hành động đã nói "Khách tự đổi"; sửa cần nhánh theo action ở web admin, ngoài phạm vi: đưa vào `deferred` cho PO.
  - `[low]` `[patch]` Tiêu đề `it.each` của spec guard in "(NaN {})" vì printf lấy theo vị trí cột — đã xác minh (`client-session.guard.spec.ts:572`). Đã sửa: bỏ `(%i %s)` khỏi tiêu đề.

## Design Notes

**Bắt buộc đổi mật khẩu + bị khóa / xóa (Notes của Story 3.2 review):** chọn cho phép đổi. Guard giữ nguyên thứ tự (403 `MUST_CHANGE_PASSWORD` trước envelope `LOCKED` / `DELETED`, đúng bảng 8.5 "mọi endpoint cần phiên, trừ change-password và logout"); change-password không xét `locked` / `deletedAt`, nên phần mềm đi Đổi mật khẩu → check → màn hình khóa (như review 3.2 dự kiến). Phương án trả `LOCKED` / `DELETED` ở change-password buộc guard phải bỏ chặn cho khách bị khóa (nếu không khách kẹt ở màn hình đổi mật khẩu) và lệch bảng 8.5; trường hợp chỉ xảy ra khi khóa / xóa trong lúc phiên mang mật khẩu tạm còn mở.

**Trạng thái `/account`:** note của Story 3.4 gợi ý tính `updateRequired`; Assumption của chính story này quyết định không xét phiên bản → truyền `false`. `accountStatus(c, now) = licenseStatus(c, now, false) as ClientAccountStatus`.

**Guard:** `if (session.customer.mustChangePassword && !reflector.getAllAndOverride<boolean | undefined>(ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY, [ctx.getHandler(), ctx.getClass()])) → 403`. Decorator riêng (`'allowClientMustChangePassword'`) để route web admin và Client API không mở lẫn nhau.

**Schema:** `clientChangePasswordSchema = z.object({ currentPassword: z.string({ error: CURRENT_PASSWORD_REQUIRED_MESSAGE }).max(ADMIN_PASSWORD_MAX_LENGTH, …).optional(), newPassword: customerPasswordSchema })`. Thiếu hay `''` đều xử lý ở service (phụ thuộc cờ của khách), lỗi `{ fields: [{ field: 'currentPassword', message: CURRENT_PASSWORD_REQUIRED_MESSAGE }] }`.

**`changePassword(ctx, input)`:**
```ts
const c = await prisma.customer.findUniqueOrThrow({ where: { id: ctx.customerId }, select: { passwordHash, mustChangePassword } });
if (!c.mustChangePassword) { if (!input.currentPassword) throw 400 currentPassword; if (!(await verifyPassword(c.passwordHash, input.currentPassword))) throw 400 INVALID_CURRENT_PASSWORD; }
const passwordHash = await hashPassword(input.newPassword);
await prisma.$transaction(async (tx) => {
  const [locked] = await tx.$queryRaw`SELECT "passwordHash","mustChangePassword" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const s = await tx.clientSession.findUnique({ where: { id: ctx.sessionId }, select: { endedAt, endReason } });
  if (!s || s.endedAt) throw 401 sessionEndedCode(s?.endReason ?? null);   // reset mật khẩu khóa khách trước
  if (locked.passwordHash !== c.passwordHash) throw 409 CONFLICT;
  await tx.customer.update({ data: { passwordHash, mustChangePassword: false } }); await audit.log({...}, tx);
});
```
Phiên hiện tại và phiên khác giữ nguyên (TCCN 5 "phiên hiện tại vẫn check được"; KICK_OLD đã giữ tối đa một phiên).

**`logout(ctx)`:** `clientSession.updateMany({ where: { id: ctx.sessionId, endedAt: null }, data: { endedAt: clock.now(), endReason: LOGOUT } })`, bỏ qua `count`. Một dòng, không khóa khách (không giữ khóa phiên trong lúc chờ khóa khác → không vòng chờ).

**`account(ctx)`:** `customer.findUniqueOrThrow` chọn `fullName, code, username, firstActivatedAt, expiresAt, deletedAt, locked, isTrial, maxDevices, plan {name}, owner {fullName, phone, zalo}`; song song `device.count({ customerId, revokedAt: null })`, `device.findUniqueOrThrow(ctx.deviceId).name`, `order.findMany({ where: { customerId, status: COMPLETED, paidAt: { not: null } }, orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 5 })`.

**Kiểu phản hồi (thứ tự khóa = thứ tự trả về):**
```ts
ClientSupportContact { name; phone: string | null; zalo: string | null }   // AdminUser.fullName, phone, zalo
ClientRenewalItem { paidAt: string; planName: string | null; durationValue; durationUnit: DurationUnit; amount /* amountReceived ?? amountDue */; newExpiresAt: string | null }
ClientAccount { fullName; code; username; planName: string | null; firstActivatedAt: string | null; expiresAt: string | null; daysLeft: number | null; status: ClientAccountStatus; devices: { used; max; currentName }; renewals: ClientRenewalItem[]; support }
ClientRenewalPlan { id; name; description: string | null; durationValue; durationUnit; price; maxDevices }
ClientRenewalInfo { plans; bank: ClientBankInfo | null; transferContent; defaultPlanId: string | null; qrPngBase64: string | null; qrPayload: string | null; support }   // 7.2
ClientMeta { supportPhone; supportZalo; companyName; logoUrl: string | null }   // company.phone, zalo, name như đã lưu
```
`ClientAccountStatus = Exclude<LicenseStatus, 'UPDATE_REQUIRED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE'>`. Thời gian `toISOString()`. `qrPngBase64` là base64 thuần (không tiền tố `data:`).

**`renewalInfo(ctx)`:** `bankReady = bank.bin !== '' && bank.accountNo !== ''`; `plans` = `isActive: true, deletedAt: null` theo `[sortOrder asc, createdAt asc, id asc]`; `defaultPlan = bankReady ? plans.find(p => p.isDefaultRenewal) ?? null : null` (gói mặc định ngừng bán / xóa mềm không có trong `plans` nên coi như không có). Thứ tự sắp xếp chép từ `PLAN_ORDER` (không export) thay vì sửa `plans.service.ts` của Epic 2 đang làm ở nhánh khác; ba khóa, chú thích trỏ về nguồn.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/client-auth.spec.ts src/audit-actions.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/common/auth src/modules/client-auth src/modules/client-account` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (admin chỉ `Test timed out in 5000ms` thì chạy `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh. Không dùng `license_test` / `license_test_w3`.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` và `git diff --stat 5f9856e96222bc992f8055d31a867f00dae0bb84 -- apps/api/prisma apps/api/src/modules/vietqr apps/api/src/modules/plans` -- expected: rỗng.

**Manual checks (if no CLI):**
- Quét QR của `GET /renewal-info` bằng app ngân hàng thật (người dùng làm sau, không chặn build): đúng người nhận, số tiền, nội dung "GH KH…"; ghi kết quả vào Implementation Notes khi có.

## Auto Run Result

Status: built

- **Tóm tắt:** Client API cho các màn hình phần mềm (Story 3.6): `GET /api/client/account` (FR-69: thông tin khách, gói, ngày kích hoạt, hạn, số ngày còn lại, trạng thái như envelope nhưng không xét phiên bản, máy đang dùng / tối đa, tên máy của phiên, 5 đơn hoàn tất mới nhất theo `paidAt`, người phụ trách), `GET /api/client/renewal-info` (FR-70: gói đang bán, ngân hàng, `"GH " + mã khách`, VietQR + PNG base64 của gói mặc định qua `VietQrService`; luôn 200, `bank` / QR null khi thiếu ngân hàng hoặc gói mặc định đang bán), `GET /api/client/meta` và `/logo` công khai; `POST /api/client/auth/change-password` (cần mật khẩu hiện tại trừ khi bị buộc đổi, mật khẩu mới phải khác mật khẩu đang dùng, khóa dòng khách, audit `CUSTOMER_PASSWORD_CHANGE` actor null) và `POST /api/client/auth/logout` (`LOGOUT`, không audit), cả hai được miễn 403 `MUST_CHANGE_PASSWORD` bằng `@AllowClientMustChangePassword()`. Khách bị buộc đổi mà bị khóa / xóa vẫn đổi được rồi mới thấy `LOCKED` / `DELETED` (Design Notes).
- **File:**
  - `packages/shared/src/schemas/client-auth.ts` (+ spec) — `clientChangePasswordSchema`, `CURRENT_PASSWORD_REQUIRED_MESSAGE`, `NEW_PASSWORD_SAME_MESSAGE`.
  - `packages/shared/src/schemas/client-account.ts`, `index.ts` — kiểu phản hồi `ClientAccount`, `ClientRenewalInfo`, `ClientMeta`, …
  - `packages/shared/src/audit-actions.ts` (+ spec) — `CUSTOMER_PASSWORD_CHANGE`, nhãn "Khách tự đổi mật khẩu".
  - `apps/api/src/common/auth/allow-client-must-change-password.decorator.ts`, `client-session.guard.ts` (+ spec) — decorator riêng, guard dùng `Reflector` ở bước 5.
  - `apps/api/src/modules/client-auth/` (service + spec, controller, module, `dto/client-change-password.dto.ts`) — change-password, logout.
  - `apps/api/src/modules/client-account/` (service + spec, controller, module), `apps/api/src/app.module.ts` — account, renewal-info, meta, logo.
  - `apps/api/test/support/client-sessions.ts` — `clientApiCall`; e2e mới `client-account.e2e-spec.ts`, `client-password.e2e-spec.ts`.
  - `docs/planning/architecture.md` — mục 7.2 (các route của story) và bảng mã 8.5.
- **Review (quick, 1 vòng):** 5 phát hiện — 4 patch (1 medium: mật khẩu mới trùng mật khẩu đang dùng / mật khẩu tạm; 3 low: bảng 8.5 thiếu mã, câu chữ `firstActivatedAt` với khách dùng thử, tiêu đề test), 1 defer (low: web admin hiện "Hệ thống" cho dòng nhật ký khách tự đổi mật khẩu), 0 reject.
- **Follow-up review:** `false` — patch 1 medium, 0 high (dưới ngưỡng); bản sửa medium có spec và e2e riêng.
- **Kiểm thử:** `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (shared 595, api 1106, admin 434, `test:vn-tz` 107); `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` xanh (42 file / 853 test, gồm 2 file mới và e2e Story 3.2–3.5); đột biến bỏ ngoại lệ guard / bỏ qua mật khẩu hiện tại đều đỏ; `apps/api/prisma`, `modules/vietqr`, `modules/plans` không đổi; không `.pem` / `keys/` / `.env`.
- **Rủi ro còn lại:** chưa quét QR gia hạn bằng app ngân hàng thật (người dùng làm sau); đổi mật khẩu không kết thúc phiên khác của khách (KICK_OLD giữ tối đa một phiên); `deferred` một mục cho PO (nhãn người thực hiện ở web admin).
