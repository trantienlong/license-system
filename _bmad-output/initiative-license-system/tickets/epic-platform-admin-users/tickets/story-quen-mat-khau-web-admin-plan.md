---
title: "Quên mật khẩu web admin"
type: feature
ticket: 7
created: '2026-12-09'
status: built
baseline_revision: 'afac139f314d9f98fc579b0fa12c6c079135d095'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred:
  - summary: >-
      Tài khoản ADMIN có email cũng nhận link đặt lại mật khẩu; cần PO/PM xác nhận điều này không trái PRD FR-04 ("Admin quên mật khẩu thì dùng lệnh CLI trên server").
    evidence: |-
      `PasswordResetService.request` không lọc theo role (e2e "sends the link to an ADMIN with an email too").
      Đọc theo hướng cho phép: câu CLI của FR-04 là đường dự phòng khi chưa có SMTP; architect-review mục 1.9 thêm `SEED_ADMIN_EMAIL` vì quên mật khẩu cần email; mô tả ticket ("Người dùng web admin") và TCCN 1 không giới hạn vai trò.
      Đọc theo hướng cấm: Admin luôn dùng CLI, tức chiếm hộp thư Admin là chiếm tài khoản quyền cao nhất.
      Cần một Decision của PO/PM trong Notes của ticket 1.7 để chốt. Nếu cấm, chỉ cần thêm `role: STAFF` vào điều kiện `findFirst` của `request()`, kèm test.
    location: >-
      apps/api/src/modules/admin-auth/password-reset.service.ts (request)
    severity: medium (unverified)
  - summary: >-
      Link đặt lại còn hạn (tối đa 30 phút) vẫn dùng được sau khi mật khẩu hoặc email của user bị đổi bằng đường khác (tự đổi mật khẩu, Admin reset mật khẩu, đổi email, tắt rồi bật lại, CLI).
    evidence: |-
      Chỉ `PasswordResetService.reset` đánh dấu `usedAt` cho các token khác của user; `AdminAuthService.changePassword` (Story 1.6), `StaffService.resetPassword` và `StaffService.update` (Story 1.10), `cli/reset-admin-password.ts` (Story 1.2) không chạm `passwordResetToken` (grep ngoài `src/generated`).
      Kịch bản: kẻ tấn công tạm vào được hộp thư và yêu cầu link; Admin reset mật khẩu hoặc đổi email; trong 30 phút link cũ vẫn đặt được mật khẩu, thu hồi mọi phiên của chủ tài khoản và tắt `mustChangePassword`.
      Chỗ sửa nằm trong story khác, mà Boundaries của ticket, mục Never của plan và AGENTS.md ("Không sửa phạm vi của story khác") loại ra. Đã ghi vào `deferred-work.md` để PO/PM quyết định.
    location: >-
      apps/api/src/modules/admin-auth/admin-auth.service.ts (changePassword); apps/api/src/modules/staff/staff.service.ts (resetPassword, update); apps/api/src/cli/reset-admin-password.ts
    severity: medium
  - summary: >-
      Một lần đăng nhập bằng mật khẩu cũ đang chạy đúng lúc đặt lại mật khẩu commit vẫn nhận refresh token sống, nên "thu hồi mọi phiên" (TCCN 2) không chắc chắn khi có đăng nhập song song.
    evidence: |-
      `AdminAuthService.login` (Story 1.4) đọc `passwordHash` bằng `findFirst`, chạy Argon2 `verifyPassword`, rồi gọi `RefreshTokensService.issue`, không lấy `lockUserTokens` và không kiểm tra lại hash ("Login tạo họ mới nên không cần khóa", `refresh-tokens.service.ts`).
      `revokeUserTokensIn` trong transaction của `PasswordResetService.reset` chỉ thu hồi các dòng đã có lúc đó. Trình tự: login đọc hash cũ, reset commit, login xác minh đúng theo hash cũ, `issue` ghi token mới với `revokedAt = null`; `rotate` chỉ kiểm tra `revokedAt` và `userIsActive`, nên token xoay vòng được tới `REFRESH_TTL_DAYS`.
      Có từ trước Story 1.7: `changePassword` (Story 1.6) và `StaffService.resetPassword` (Story 1.10) cũng thu hồi phiên theo cùng cách. Chỗ sửa nằm ở `login` của Story 1.4, ngoài phạm vi story này (AGENTS.md "Không sửa phạm vi của story khác"). Đã ghi vào `deferred-work.md` để PO/PM quyết định.
    location: >-
      apps/api/src/modules/admin-auth/admin-auth.service.ts (login); apps/api/src/modules/admin-auth/refresh-tokens.service.ts (issue)
    severity: medium
---

<intent-contract>

## Intent

**Problem:** Người dùng web admin (ADMIN hoặc STAFF) quên mật khẩu chưa tự đặt lại được. Trang `/login` chưa biết SMTP đã cấu hình chưa, và Admin chưa gửi được email thử để kiểm tra cấu hình SMTP (FR-04, FR-133).

**Approach:** Thêm 3 endpoint auth công khai: `GET /api/admin/auth/forgot-password/status`, `POST .../forgot-password`, `POST .../reset-password`. Token đặt lại là 32 byte ngẫu nhiên, DB chỉ lưu sha256, sống 30 phút, dùng một lần. Thêm `POST /api/admin/settings/smtp/test` (ADMIN). Email gửi bằng `nodemailer` theo cấu hình SMTP đã lưu (Story 1.9). Web admin thêm trang `/forgot-password`, `/reset-password`, link hoặc chữ liên hệ ở `/login`, và ô gửi email thử ở Card SMTP.

## Boundaries & Constraints

**Always:**
- "SMTP đã cấu hình" nghĩa là `smtp.host !== ''` và `smtp.from !== ''` (giá trị đã lưu). `user` và `pass` được để trống (relay không cần đăng nhập).
- `forgot-password` trả 204, không body, cho mọi input hợp lệ: có email, không email, không tồn tại, đã xóa, bị tắt, SMTP chưa cấu hình. Không chờ SMTP: gửi email chạy nền sau khi đã ghi token. Lỗi gửi chỉ ghi log (adminUserId, mã lỗi nodemailer), không có token, link, mật khẩu.
- Chỉ user chưa xóa, `isActive`, có `email` mới nhận link: `${env.ADMIN_ORIGIN}/reset-password?token=<token>`. ADMIN cũng nhận (lý do của `SEED_ADMIN_EMAIL`).
- Token: `randomBytes(32).toString('base64url')`. DB lưu `tokenHash` (sha256 hex), `expiresAt` = `CLOCK.now()` + 30 phút. Còn hạn khi `now < expiresAt`. Mọi mốc thời gian lấy từ `CLOCK`.
- Đặt lại mật khẩu: băm Argon2 ngoài transaction. Trong một transaction:
  - giành token bằng `updateMany where { id, usedAt: null, expiresAt > now }` → `usedAt = now`; `count 0` thì `RESET_TOKEN_INVALID`;
  - đọc user, user đã xóa hoặc bị tắt thì `RESET_TOKEN_INVALID` (rollback);
  - `lockUserTokens(tx, id)`;
  - ghi `passwordHash` và `mustChangePassword: false`;
  - `RefreshTokensService.revokeUserTokensIn(tx, id)` thu hồi hết;
  - đặt `usedAt` cho mọi token đặt lại chưa dùng khác của user;
  - `AuditService.log` `PASSWORD_RESET`, entity `AdminUser`, before / after chỉ có `mustChangePassword`.
  - Sau commit gọi `AdminUserCache.invalidate(id)`.
- Lỗi theo `{ error: { code, message, details } }`. Mã mới và thông điệp tiếng Việt đặt trong `packages/shared`. Form và API dùng chung schema Zod của shared.
- `nodemailer` ghim chính xác `10.6.5` (gói tự có type, không cần `@types`). Ghi vào bảng phiên bản ở architecture §3, kèm lý do trong Implementation Notes. Transport có timeout (kết nối 10 giây, chào 10 giây, socket 20 giây), `secure: port === 465`, `auth` chỉ khi `user !== ''`. Đóng transport sau mỗi lần gửi.
- Test chạy với `TZ=UTC`. E2E dùng máy chủ SMTP giả tự viết trong `test/support`, không thêm thư viện test.

**Never:**
- Không lưu, log, trả về hay ghi audit token thô, `tokenHash`, mật khẩu, mật khẩu SMTP.
- Không thêm migration hay cột. Không đổi hành vi `PUT /settings/smtp`: `'••••'` vẫn giữ mật khẩu đã lưu, theo Decision 2026-12-03 của Story 1.9.
- Không làm cron dọn token hết hạn (architecture §9). Không thêm bộ đếm hay throttle riêng cho forgot-password (đã có throttler chung 300 request / phút / IP).
- Không đụng Admin reset mật khẩu nhân viên (Story 1.10, đã xong), CLI (Story 1.2), quên mật khẩu trong phần mềm của khách (Story 4.2), ma trận phạm vi (Story 2.2: các endpoint này không dính dữ liệu khách).
- Reset-password không trả 401 (interceptor của web admin sẽ thử refresh), không trả `ACCOUNT_DISABLED`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Gửi link | SMTP đã cấu hình; username của user hoạt động có email (nhập có khoảng trắng hoặc chữ hoa) | 204; một dòng `PasswordResetToken` (hash, hạn +30 phút); một email tới `email` của user, chứa link `${ADMIN_ORIGIN}/reset-password?token=…`, sha256 của token khớp `tokenHash` | Không có |
| Không lộ tài khoản | SMTP đã cấu hình; username không email / không tồn tại / đã xóa / bị tắt | 204 giống hệt ca trên; không tạo token, không email | Không có |
| SMTP chậm hoặc lỗi | Máy chủ SMTP giữ kết nối 2 giây, hoặc từ chối | Vẫn 204 trong < 1 giây | Log lỗi, không lộ bí mật |
| SMTP chưa cấu hình | `host` hoặc `from` rỗng | `forgot-password` 204, không token, không email; `status` → `{ enabled: false }` | Không có |
| Body forgot sai | `{ username: '' }` | 400 `VALIDATION_ERROR` | Không có |
| Đặt lại thành công | Token còn hạn, `newPassword` ≥ 8 ký tự, user có phiên khác | 204; đăng nhập bằng mật khẩu mới được, mật khẩu cũ 401; refresh token cũ 401; `mustChangePassword` false; một dòng audit `PASSWORD_RESET` không chứa token hay mật khẩu | Không có |
| Token không dùng được | Token đã dùng / hết hạn (đúng 30 phút) / không tồn tại / token cũ hơn của user sau khi một token khác đã đặt lại thành công / user đã xóa hoặc bị tắt | 400 `RESET_TOKEN_INVALID` "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng."; hash mật khẩu không đổi | Không có |
| Mật khẩu ngắn | `newPassword` 7 ký tự | 400 `VALIDATION_ERROR` ở `newPassword`; token vẫn dùng được | Không có |
| Hai lần đặt lại cùng lúc | Hai request cùng token | Một 204, một 400 `RESET_TOKEN_INVALID` | Không có |
| Email thử | ADMIN, SMTP đúng, `{ to }` hợp lệ | 204; máy chủ nhận email thử tới `to`, AUTH dùng đúng mật khẩu đã giải mã | Không có |
| Email thử lỗi | AUTH bị từ chối, cổng đóng, hoặc mật khẩu không giải mã được | 502 `SMTP_SEND_FAILED`, thông điệp tiếng Việt, `details: { reason }` (mã lỗi, không bí mật) | Log warn |
| Email thử khi chưa cấu hình / `to` sai | `host` rỗng; `to: 'abc'` | 400 `SMTP_NOT_CONFIGURED`; 400 `VALIDATION_ERROR` ở `to` | Không có |
| Quyền email thử | STAFF; không token | 403 `FORBIDDEN`; 401 | Không có |

</intent-contract>

## Code Map

**API, tái dùng (không đổi hành vi):**
- `apps/api/src/modules/admin-auth/refresh-tokens.service.ts` -- `lockUserTokens(tx, id)`, `revokeUserTokensIn(tx, id)` (keepFamilyId null = thu hồi hết), mẫu sha256 `hashRefreshToken`, mẫu `PinoLogger` và `CLOCK`.
- `apps/api/src/modules/admin-auth/admin-auth.service.ts` -- mẫu `changePassword` (Argon2 ngoài tx, audit trong tx, `users.invalidate` sau commit). Không sửa.
- `apps/api/src/modules/settings/settings.service.ts` -- `get('smtp')` (pass là bản mã hóa), `getSmtpWithPassword()` (giải mã; sai khóa thì ném lỗi). `SettingsModule` chỉ import `FilesModule`, không vòng phụ thuộc.
- `apps/api/src/common/audit/audit.service.ts` -- `log(entry, tx)`. Request chưa đăng nhập thì actor null. `audit-record.ts` đã che `token`, `tokenHash`, `newPassword`, `pass`.
- `apps/api/src/common/auth/{password.ts,admin-user.cache.ts}` -- `hashPassword`, `invalidate(id)`. `AuthModule`, `AuditModule`, `ClockModule`, `ConfigModule` (`ENV`) là global.
- `apps/api/prisma/schema.prisma` -- `PasswordResetToken` (id, adminUserId, tokenHash unique, expiresAt, usedAt, createdAt) có sẵn từ migration init, không có relation. `AdminUser.email` nullable.
- `apps/api/src/common/errors/app.exception.ts` -- `new AppException(status, code, details?)`.

**API, sửa:**
- `apps/api/src/modules/admin-auth/admin-auth.controller.ts` -- thêm 3 route công khai (không guard).
- `apps/api/src/modules/admin-auth/admin-auth.module.ts` -- import `SettingsModule`, thêm provider `PasswordResetService`.
- `apps/api/src/modules/settings/{settings.controller.ts,settings.module.ts,dto/settings.dto.ts}` -- route `POST smtp/test` (class đã `@Roles(ADMIN)`), provider và export `SmtpMailService`, `SmtpTestDto`.
- `apps/api/package.json` -- thêm `nodemailer: "10.6.5"`.

**Shared:**
- `packages/shared/src/schemas/admin-auth.ts` -- `ADMIN_PASSWORD_MIN_LENGTH`, `adminLoginSchema.shape.username`, `adminChangePasswordSchema`.
- `packages/shared/src/schemas/settings.ts` -- `smtpSettingsSchema`, `emailSchema` cục bộ.
- `packages/shared/src/{error-codes.ts,messages.vi.ts,audit-actions.ts}` -- `audit-actions.spec.ts` buộc mỗi action có nhãn. `error-codes.spec.ts` buộc mỗi mã có thông điệp.

**E2E:**
- `apps/api/test/support/create-test-app.ts` -- tùy chọn `clock` (`FakeClock.advance`).
- `apps/api/test/support/admin-users.ts` -- `createAdminUser` chưa có `email`.
- `apps/api/test/support/admin-auth.ts` -- hằng URL, `refreshTokenFrom`, `refreshCookieHeader`.
- `apps/api/test/admin-auth-change-password.e2e-spec.ts` -- mẫu kiểm tra phiên khác bị thu hồi, audit không chứa bí mật, IP riêng mỗi user (`X-Forwarded-For`).
- `apps/api/test/settings-api.e2e-spec.ts` -- mẫu login ADMIN / STAFF, lưu SMTP.
- `.env.example` -- `ADMIN_ORIGIN=http://localhost:5173`. Global setup của e2e tự nạp file này.

**Admin:**
- `apps/admin/src/api/http.ts` -- `PUBLIC_AUTH_PATHS`.
- `apps/admin/src/api/{admin-auth.ts,settings.ts}` -- mẫu hàm gọi API và hook.
- `apps/admin/src/router.tsx` -- `/login` nằm ngoài `RequireAuth`, route công khai mới đặt cạnh nó.
- `apps/admin/src/pages/login/login-page.tsx` (+`.test.tsx`) -- Card 400px, `Alert`. `LoginLocationState` ở `auth/require-auth.tsx`.
- `apps/admin/src/pages/change-password/change-password-page.tsx` -- mẫu rule mật khẩu mới theo schema shared và rule nhập lại ("Mật khẩu nhập lại không khớp.").
- `apps/admin/src/pages/settings/smtp-card.tsx`, `settings-page.test.tsx` -- Card SMTP, `zodRule`, `App.useApp().message`.
- `apps/admin/src/test-utils.tsx` -- `renderApp`, `mockApi`, `apiError`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/admin-auth.ts` (+spec) -- tách `newPassword` của change-password thành schema dùng chung. Thêm:
  - `PASSWORD_RESET_TTL_MINUTES = 30`;
  - `adminForgotPasswordSchema { username }` (cùng quy tắc username của login);
  - `adminResetPasswordSchema { token: 1–128 ký tự, newPassword }`;
  - type `ForgotPasswordStatus { enabled: boolean }`.
- [x] `packages/shared/src/schemas/settings.ts` (+spec) -- `smtpTestSchema { to }`: trim, email, lỗi "Email nhận không hợp lệ.".
- [x] `packages/shared/src/{error-codes.ts,messages.vi.ts}` -- thêm mã:
  - `RESET_TOKEN_INVALID`: "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng.";
  - `SMTP_NOT_CONFIGURED`: "Chưa cấu hình SMTP. Lưu máy chủ và email người gửi trước.";
  - `SMTP_SEND_FAILED`: "Không gửi được email. Kiểm tra lại cấu hình SMTP.".
- [x] `packages/shared/src/audit-actions.ts` -- `PASSWORD_RESET`, nhãn "Đặt lại mật khẩu qua email".
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- `pnpm --filter api add nodemailer@10.6.5 --save-exact`.
- [x] `apps/api/src/modules/settings/smtp-mail.service.ts` (+`.spec.ts`, mock `nodemailer`) -- `SmtpMailService`:
  - `isConfigured()`;
  - `send({ to, subject, text })`: đọc `getSmtpWithPassword`; chưa cấu hình thì ném 400 `SMTP_NOT_CONFIGURED`; lỗi nodemailer ném tiếp;
  - `sendTest(to)`: lỗi giải mã hoặc gửi đổi thành 502 `SMTP_SEND_FAILED`, `details.reason` = `err.code` nếu là chuỗi UPPER_SNAKE, không thì `'UNKNOWN'`.
  - Đăng ký và export trong `settings.module.ts`.
- [x] `apps/api/src/modules/settings/{settings.controller.ts,dto/settings.dto.ts}` -- `POST smtp/test`, `@HttpCode(204)`, body `SmtpTestDto`.
- [x] `apps/api/src/modules/admin-auth/password-reset.service.ts` (+`.spec.ts`) -- `status()`, `request(input)`, `reset(input)` theo Always và Design Notes.
- [x] `apps/api/src/modules/admin-auth/{admin-auth.controller.ts,admin-auth.module.ts,dto/*}` -- thêm route:
  - `GET forgot-password/status` → 200;
  - `POST forgot-password` → 204;
  - `POST reset-password` → 204;
  - DTO re-export schema shared.
- [x] `apps/api/test/support/fake-smtp.ts` -- máy chủ SMTP giả bằng `node:net`:
  - lệnh EHLO / HELO, `AUTH PLAIN`, MAIL, RCPT, DATA, RSET, NOOP, QUIT;
  - ghi lại from, to, AUTH, dữ liệu thô, kèm hàm giải mã thân (quoted-printable / base64);
  - tùy chọn từ chối AUTH (535) và trễ lời chào;
  - `waitForMessages(n)`, `close()`.
- [x] `apps/api/test/support/{admin-users.ts,admin-auth.ts}` -- `createAdminUser` thêm `email`, thêm hằng URL mới.
- [x] `apps/api/test/admin-auth-password-reset.e2e-spec.ts` -- phủ các dòng ma trận về status, forgot và reset. Hết hạn dùng `FakeClock`; SMTP lưu qua `SettingsService.updateSmtp` trỏ vào máy chủ giả.
- [x] `apps/api/test/settings-smtp-test.e2e-spec.ts` -- phủ các dòng ma trận về email thử. Ca mật khẩu không giải mã được: ghi thẳng `pass` sai định dạng vào bảng `Setting`.
- [x] `apps/admin/src/api/http.ts` -- thêm `/auth/forgot-password`, `/auth/forgot-password/status`, `/auth/reset-password` vào `PUBLIC_AUTH_PATHS`.
- [x] `apps/admin/src/api/admin-auth.ts` -- thêm hàm và hook `useForgotPasswordStatus`, `useRequestPasswordReset`, `useResetPassword`.
- [x] `apps/admin/src/api/settings.ts` -- `useSendSmtpTest`.
- [x] `apps/admin/src/router.tsx` -- route công khai `/forgot-password`, `/reset-password`.
- [x] `apps/admin/src/pages/login/login-page.tsx` (+test) -- trạng thái SMTP và thông báo sau đặt lại, theo Design Notes.
- [x] `apps/admin/src/pages/forgot-password/forgot-password-page.tsx` (+test) -- trang mới, theo Design Notes.
- [x] `apps/admin/src/pages/reset-password/reset-password-page.tsx` (+test) -- trang mới, theo Design Notes.
- [x] `apps/admin/src/pages/settings/smtp-card.tsx` (+`settings-page.test.tsx`) -- khối gửi email thử, theo Design Notes.
- [x] `docs/planning/architecture.md` -- §7.1 hàng Auth thêm `GET /auth/forgot-password/status` (công khai, trả đúng `{ enabled }`). §3 bảng phiên bản thêm dòng `nodemailer (Story 1.7) | 10.6.5 | –`.
- [x] `_bmad-output/initiative-license-system/deferred-work.md` -- thêm 2 mục:
  - (a) phiên ADMIN bị chiếm có thể đổi `host` SMTP rồi gửi email thử để lấy mật khẩu SMTP lúc AUTH, vì `'••••'` giữ mật khẩu cả khi đổi `host` / `user` (ghi chú của Story 1.9);
  - (b) cron dọn `RefreshToken` / `PasswordResetToken` hết hạn (architecture §9) chưa story nào nhận.

**Acceptance Criteria:**
- Given SMTP giả đã cấu hình, when gọi `POST /api/admin/auth/forgot-password` với username có email, không email, không tồn tại, then cả ba nhận 204 không body, và hộp thư giả chỉ có đúng một email (tới địa chỉ của user có email) chứa link `/reset-password?token=…`.
- Given một user đang đăng nhập ở phiên khác và đã nhận link, when gọi `POST /api/admin/auth/reset-password` với token và mật khẩu mới 8 ký tự, then đăng nhập bằng mật khẩu mới trả 200, refresh token của phiên cũ trả 401, và trang Nhật ký (`GET /audit-logs`) có dòng `PASSWORD_RESET` không chứa token hay mật khẩu.
- Given token đã dùng, và token tạo cách đây 30 phút, when đặt lại bằng từng token, then nhận 400 `RESET_TOKEN_INVALID`, và mật khẩu trước đó vẫn đăng nhập được.
- Given trang `/reset-password?token=…` và API trả `RESET_TOKEN_INVALID`, when bấm [Đặt lại mật khẩu], then trang hiện "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng" với nút [Về trang đăng nhập], bấm nút thì về `/login`.
- Given status `{ enabled: true }`, when mở `/login`, bấm "Quên mật khẩu?", nhập username, bấm [Gửi link đặt lại], then trang hiện "Nếu tài khoản có email, link đặt lại đã được gửi. Link hết hạn sau 30 phút.".
- Given trang `/reset-password?token=abc`, when nhập hai lần cùng mật khẩu ≥ 8 ký tự và API trả 204, then về `/login` và hiện "Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới".
- Given status `{ enabled: false }` (hoặc tải status lỗi), when mở `/login`, then không có link "Quên mật khẩu?" mà có chữ "Liên hệ Admin để đặt lại mật khẩu".
- Given chưa đăng nhập, when gọi `GET /api/admin/auth/forgot-password/status` trước và sau khi lưu SMTP, then nhận 200 với đúng `{ enabled: false }` rồi `{ enabled: true }`, không có khóa nào khác.
- Given ADMIN trên trang Cấu hình, when nhập email nhận vào Card SMTP và bấm [Gửi email thử], then `POST /settings/smtp/test` được gọi với `{ to }`, thành công hiện "Đã gửi email thử.", lỗi hiện thông điệp tiếng Việt của API.

## Implementation Notes

- Subagent cài đặt (step 3) tự làm toàn bộ plan, không giao tiếp cho subagent khác.
- `nodemailer` 10.6.5 (ghim chính xác, bản `latest` trên npm lúc cài): thư viện gửi SMTP phổ biến nhất của Node, tự có type (`dist/cjs/*.d.ts`), có bản CommonJS (`require` trong `exports`) nên chạy được với api CJS, không kéo thêm gói con. Lý do thêm thư viện ngoài architecture §3: Decision 2026-12-03 của ticket. Đã ghi dòng vào bảng phiên bản §3. Sau `pnpm build`, `require` bản build của `smtp-mail.service.js` chạy được.
- Shared: `adminNewPasswordSchema` là schema `newPassword` dùng chung cho đổi mật khẩu và đặt lại. Username của login và forgot dùng chung một schema cục bộ (`adminLoginSchema.shape.username` không đổi hành vi). Thêm `RESET_TOKEN_MAX_LENGTH = 128`, `SMTP_TEST_TO_MESSAGE`, các type `SmtpTestInput`, `AdminForgotPasswordInput`, `AdminResetPasswordInput`.
- API: `SmtpMailService` (settings) export thêm `isSmtpConfigured()` và `smtpErrorReason()`, để `PasswordResetService` log cùng một kiểu mã lỗi. `send()` đọc `getSmtpWithPassword()` trước rồi mới kiểm tra đã cấu hình, đúng plan. Hệ quả: nếu `host` rỗng mà `pass` đã lưu không giải mã được thì email thử trả 502 `UNKNOWN` thay vì 400 (chỉ xảy ra khi sửa DB tay). Lỗi 502 còn được `AllExceptionsFilter` log mức error, nhưng chỉ có `AppException` với `details.reason`, không có lỗi gốc của nodemailer.
- `PasswordResetService.reset`: `now` lấy từ `CLOCK` ngay trong transaction. Lần giành token dùng `expiresAt > now`, nên token đúng 30 phút là hết hạn (e2e kiểm tra cả mốc 30 phút trừ 1 ms vẫn dùng được). User bị tắt hoặc đã xóa: lỗi ném trong transaction nên lần giành token rollback, token vẫn `usedAt = null` (e2e kiểm tra).
- Máy chủ SMTP giả (`test/support/fake-smtp.ts`) không quảng cáo STARTTLS, nên nodemailer gửi trên kết nối thường và vẫn AUTH PLAIN. Có `messageText`, `messageSubject`, `messageHeader` (giải mã quoted-printable, base64, encoded-word). Cổng đóng cho ra `reason: 'ESOCKET'`.
- Admin: thêm `components/auth-card.tsx` (Card 400px giữa màn hình) cho `/login`, `/forgot-password`, `/reset-password`; trang đổi mật khẩu giữ nguyên. Link "Quên mật khẩu?" nằm trong component con của trang đăng nhập, nên người đã đăng nhập bị chuyển khỏi `/login` không gọi API cờ. Thông báo "Đã đặt lại mật khẩu…" ẩn sau lần bấm Đăng nhập đầu tiên. `/forgot-password` có thêm nút link "Về trang đăng nhập" dưới form. `/reset-password` coi token rỗng hoặc dài hơn 128 ký tự là link hỏng và không gọi API. `useResetPassword` gọi `signOutSession` ở `onSuccess`, như `useLogout`.
- Test cũ phải sửa: hai test của `login-page.test.tsx` đếm mọi request ("sends nothing"). Trang giờ gọi thêm `GET /auth/forgot-password/status`, nên hai test chỉ đếm request đăng nhập. `http.test.ts` thêm 3 đường dẫn công khai mới vào ca "401 trả nguyên trạng".
- Kiểm tra tay (risk high, bằng script e2e tạm, đã xóa): gọi `forgot-password` 45 lần cho mỗi loại username với SMTP giả. Cả ba loại đều 204 không body. Trung vị thời gian phản hồi: có email 3,16 ms, không email 1,82 ms, không tồn tại 1,89 ms. Lệch khoảng 1,3 ms do ghi token, đúng rủi ro đã chấp nhận; SMTP chạy nền nên không làm lệch thêm. DB chỉ có `tokenHash` (e2e so `JSON.stringify` các dòng với token thô).
- Review lần 2 (2026-12-09): `reset()` nhận thêm `ip` (controller truyền `clientIp(req)`), đọc `username` trong transaction, và sau commit gọi `LoginAttemptsService.clear(username, ip)`. Người vừa bị khóa tạm vì nhập sai 5 lần đặt lại xong thì đăng nhập ngay được bằng mật khẩu mới từ cùng máy. Khóa của IP khác giữ nguyên, đúng thiết kế khóa theo cặp username + IP.
- Review lần 4 (2026-12-12): `SmtpMailService.send()` nay kiểm tra `isConfigured()` (đọc `get('smtp')`, không giải mã) trước khi gọi `getSmtpWithPassword()`. Ghi chú ở trên về thứ tự "giải mã trước, kiểm tra sau" không còn đúng: `host` hoặc `from` rỗng luôn trả 400 `SMTP_NOT_CONFIGURED` như ma trận I/O, kể cả khi mật khẩu đã lưu không giải mã được (ví dụ sau khi đổi `SETTINGS_ENC_KEY`, Admin xóa `host` mà vẫn giữ `'••••'`). Đường quên mật khẩu không đổi hành vi vì `request()` đã kiểm tra `isConfigured()` trước khi gửi nền.
- Kết quả: `pnpm lint`, `pnpm typecheck`, `pnpm test` xanh (shared 183 test, api 29 suite, admin 258 test). `pnpm --filter api test:e2e` xanh (21 suite, 298 test, gồm `admin-auth-password-reset` 25 test và `settings-smtp-test` 11 test). `pnpm build` xanh (cảnh báo chunk > 500 kB của admin có từ trước).

## Plan Change Log

- 2026-12-09, theo review: trong transaction của `reset()`, `lockUserTokens(tx, id)` chạy đầu tiên (trước khi giành token và đọc user), khác thứ tự ở Always. Lý do: (a) hai link khác nhau của cùng user gửi đồng thời bị deadlock (mỗi tx giữ dòng token của mình, bước "đánh dấu đã dùng token khác" chờ dòng của tx kia) nên trả 500 thay vì 400; (b) đọc `isActive` / `deletedAt` sau khóa thì tắt / xóa user chạy song song (cũng lấy khóa này trước) đã commit, không còn đặt lại được mật khẩu cho tài khoản vừa bị tắt.
- 2026-12-09, theo review: pino-http che thêm header `referer`, vì trang `/reset-password?token=…` gửi `POST /auth/reset-password` cùng origin nên `Referer` chứa token thô (vi phạm mục Never). `test/logging.e2e-spec.ts` gửi `Referer` và kiểm tra bị che.

## Review Triage Log

### 2026-12-09 — Review pass
- verdicts: 4 findings — high 0, medium 2, low 1, false 0, maybe-false 1
- findings:
  - `[medium]` `[patch]` Token đặt lại thô lọt vào log API qua header `Referer`. Trang `/reset-password?token=…` gọi API cùng origin, nên trình duyệt gửi URL đầy đủ trong `Referer`, mà pino-http ghi `req.headers` ở mức info và chỉ che `authorization`, `cookie`, `set-cookie` (`logging.module.ts`). Token còn dùng được khi lần đặt lại rollback (user bị tắt, 5xx). — Sửa: thêm `req.headers.referer` vào `redact.paths`; `logging.e2e-spec.ts` gửi `Referer` và kiểm tra giá trị là `[REDACTED]`.
  - `[medium]` `[patch]` `reset()` gọi `lockUserTokens` sau bước giành token và bước đọc user. Hai link khác nhau của cùng user gửi đồng thời thì deadlock: tx A giữ dòng A và khóa advisory, `updateMany` "token khác" của A chờ dòng B, còn tx B chờ khóa advisory. Kết quả là 500. Ngoài ra, user bị tắt trong lúc chờ khóa vẫn nhận 204 (ma trận yêu cầu 400). Thứ tự này lấy từ danh sách Always trong intent-contract; sửa vì ma trận I/O (user bị tắt → 400, đồng thời → không 500) cũng nằm trong intent-contract. — Sửa: `lockUserTokens(tx, adminUserId)` thành câu lệnh đầu tiên của transaction, như `changePassword` và `StaffService`; cập nhật thứ tự bước trong `password-reset.service.spec.ts`.
  - `[maybe-false]` `[defer]` ADMIN có email cũng nhận link đặt lại, có thể trái câu "Admin quên mật khẩu thì dùng lệnh CLI trên server" của PRD FR-04. Có hai cách đọc FR-04. Cách đọc "câu CLI là đường dự phòng khi chưa có SMTP" được architect-review mục 1.9 ủng hộ: mục này thêm `SEED_ADMIN_EMAIL` vì quên mật khẩu cần email. Ticket cũng không giới hạn vai trò. Muốn chốt cần Decision của PO/PM. Nếu đúng là cấm thì mức medium (chưa xác minh). Đã ghi vào `deferred` ở frontmatter.
  - `[low]` `[reject]` Email thử lỗi còn sinh thêm một dòng log mức error "Unhandled exception": `AllExceptionsFilter` log mọi status ≥ 500, ngoài dòng warn của `sendTest`. Dòng này không chứa bí mật (chỉ có `AppException` với `reason`), chỉ là nhiễu log khi Admin thử một cấu hình sai. Muốn sửa phải đổi status code của API hoặc thêm nhánh vào filter dùng chung, không phải sửa trực tiếp, nên bỏ qua.

### 2026-12-09 — Review pass
- verdicts: 4 findings — high 0, medium 2, low 1, false 0, maybe-false 1
- findings:
  - `[maybe-false]` `[defer]` ADMIN có email cũng nhận link đặt lại (`password-reset.service.ts` `request`, `findFirst` không lọc `role`), có thể trái PRD FR-04 và dòng Boundaries của ticket "Admin quên mật khẩu dùng CLI (Story 1.2)". — carried: cùng vị trí, cùng nhận định với dòng `[maybe-false]` `[defer]` của lần review trước, code vẫn như dòng đó mô tả. Reviewer dẫn thêm dòng Boundaries của ticket. Dòng này vẫn đọc được theo hai cách: "đường CLI là phạm vi của Story 1.2" hoặc "Admin không dùng email". Mục `deferred` đã có, không ghi thêm. Vẫn cần Decision của PO/PM.
  - `[medium]` `[patch]` Đặt lại mật khẩu xong, khóa tạm đăng nhập (username + IP, 15 phút) vẫn còn. Người vừa nhập sai 5 lần rồi đặt lại thì đăng nhập bằng mật khẩu mới từ cùng máy vẫn nhận 423, dù `/login` báo "Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới". Trái TCCN 2 ("đăng nhập bằng mật khẩu mới được"). Đã xác minh: `AdminAuthService.login` kiểm tra `attempts.isLocked` trước mật khẩu, bộ đếm chỉ xóa khi đăng nhập đúng, còn `reset()` không chạm `LoginAttemptsService`. — Sửa: `reset(input, ip)`; controller truyền `clientIp(req)`; transaction trả `username`; sau commit gọi `attempts.clear(username, ip)`. Unit spec kiểm tra thứ tự `invalidate` rồi `clear-lock`, các ca lỗi không xóa khóa. E2e mới "lifts the temporary login lock…": 5 lần sai, 423, đặt lại từ cùng IP, đăng nhập mật khẩu mới 200.
  - `[medium]` `[defer]` Link đặt lại còn hạn vẫn dùng được sau khi mật khẩu hoặc email bị đổi bằng đường khác. Đã xác minh: ngoài `src/generated`, chỉ `password-reset.service.ts` (và spec) chạm `passwordResetToken`; `changePassword`, `StaffService.resetPassword` / `update`, CLI không vô hiệu token. Chỗ sửa nằm ở Story 1.6, 1.10 và 1.2, mà Boundaries của ticket, mục Never của plan và AGENTS.md ("Không sửa phạm vi của story khác. Phát hiện thiếu sót thì ghi lại để PO hoặc PM xử lý") loại ra. — Đã ghi vào `deferred` ở frontmatter và `deferred-work.md`.
  - `[low]` `[reject]` `useResetPassword` gọi `signOutSession` (chỉ xóa phía trình duyệt), nên nếu tab đang đăng nhập bằng tài khoản A mà mở link của tài khoản B thì phiên A bị ẩn đi nhưng refresh cookie của A vẫn sống. Có thật, nhưng hiếm (mở link của người khác trong tab đang đăng nhập) và không lộ gì thêm: cookie vẫn thuộc trình duyệt đó như trước. Với ca thường gặp (tab của chính B), server đã thu hồi mọi phiên nên `signOutSession` là đúng. Muốn sửa phải thêm nhánh so user hoặc gọi API đăng xuất, không phải sửa trực tiếp, nên bỏ qua.

### 2026-12-10 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 0, false 0, maybe-false 1
- findings:
  - `[maybe-false]` `[defer]` ADMIN có email cũng nhận link đặt lại (`password-reset.service.ts` `request`, `findFirst` không lọc `role`; e2e "sends the link to an ADMIN with an email too" khóa hành vi này). Reviewer cho rằng hành vi này trái PRD FR-04 và dòng Boundaries "Admin quên mật khẩu dùng CLI (Story 1.2)". Reviewer nêu thêm: `reset()` đặt `mustChangePassword: false`, nên đi đường email thì bỏ qua được yêu cầu đổi mật khẩu sau khi Admin reset bằng CLI. — carried: cùng vị trí, cùng nhận định với dòng `[maybe-false]` `[defer]` của hai lần review trước, code vẫn như dòng đó mô tả. Ticket chưa có Decision mới trong Notes. Việc đặt `mustChangePassword: false` nằm trong mục Always của intent-contract. Mục `deferred` đã có, không ghi thêm. Vẫn cần Decision của PO/PM.
  - `[medium]` `[defer]` Một lần đăng nhập bằng mật khẩu cũ đang chạy đúng lúc `reset()` commit vẫn nhận refresh token sống, nên "thu hồi mọi phiên" (TCCN 2) không chắc chắn khi có đăng nhập song song. Đã xác minh: `AdminAuthService.login` đọc `passwordHash`, chạy Argon2 rồi gọi `RefreshTokensService.issue` mà không lấy `lockUserTokens` và không kiểm tra lại hash. `revokeUserTokensIn` chỉ thu hồi dòng đã có lúc đó, và `rotate` chỉ kiểm tra `revokedAt` và `userIsActive`. Lỗi có từ trước, không do story này gây ra: gốc nằm ở `login` (Story 1.4), và `changePassword` (Story 1.6) cùng `StaffService.resetPassword` (Story 1.10) cũng thu hồi phiên theo cùng cách. Muốn sửa phải sửa story khác, mà AGENTS.md loại ra. — Đã ghi vào `deferred` ở frontmatter và `deferred-work.md`.

### 2026-12-12 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 2, false 0, maybe-false 1
- findings:
  - `[maybe-false]` `[defer]` ADMIN có email cũng nhận link đặt lại (`password-reset.service.ts` `request`, `findFirst` không lọc `role`; e2e "sends the link to an ADMIN with an email too"), có thể trái PRD FR-04 và dòng Boundaries "Admin quên mật khẩu dùng CLI (Story 1.2)". Đi đường email còn bỏ qua được `mustChangePassword` sau khi reset bằng CLI. — carried: cùng vị trí, cùng nhận định với dòng `[maybe-false]` `[defer]` của ba lần review trước, code vẫn như dòng đó mô tả. Ticket (cả trên nhánh epic 1 và epic 2) chưa có Decision mới trong Notes. Mục `deferred` đã có, không ghi thêm. Vẫn cần Decision của PO/PM.
  - `[low]` `[patch]` Email thử trả 502 `SMTP_SEND_FAILED` (`reason: 'UNKNOWN'`) thay vì 400 `SMTP_NOT_CONFIGURED` khi `host` hoặc `from` rỗng mà mật khẩu đã lưu không giải mã được, trái ma trận I/O ("`host` rỗng → 400"). Đã xác minh: `send()` gọi `getSmtpWithPassword()` (giải mã, ném lỗi khi sai khóa) trước `isSmtpConfigured`, rồi `sendTest()` đổi lỗi đó thành 502. Ca này gặp được mà không cần sửa DB tay: sau khi đổi `SETTINGS_ENC_KEY`, Admin xóa `host` và giữ `'••••'` thì `nextSmtpPass` giữ nguyên bản mã cũ. Hiếm, chỉ sai thông điệp, nhưng cách sửa chỉ là đưa bước kiểm tra có sẵn lên trước. — Sửa: `send()` gọi `isConfigured()` trước `getSmtpWithPassword()`. Unit spec thêm ca "400 trước khi giải mã" (không gọi `getSmtpWithPassword`) cho `send` và `sendTest`. E2e mới trong `settings-smtp-test`: `host` rỗng và `pass` sai định dạng → 400 `SMTP_NOT_CONFIGURED`.
  - `[low]` `[reject]` `sendTest()` đổi mọi lỗi không phải `AppException` thành 502 `SMTP_SEND_FAILED`, kể cả lỗi Prisma khi đọc bảng `Setting`. Mã Prisma (ví dụ `P2024`) khớp regex UPPER_SNAKE nên lọt vào `details.reason`, và lỗi gốc không được log. Có thật, nhưng chỉ xảy ra khi DB đang sự cố, lúc đó mọi trang khác cũng lỗi và log lỗi thật ở endpoint khác. `reason` không chứa bí mật. Việc không log lỗi gốc là chủ ý, vì lỗi nodemailer có thể chứa địa chỉ và tên đăng nhập. Muốn sửa phải tách bước đọc cấu hình ra khỏi khối `catch` hoặc thêm nhánh phân loại lỗi, không phải sửa trực tiếp, nên bỏ qua.

## Design Notes

**`PasswordResetService`** (`modules/admin-auth/password-reset.service.ts`; inject Prisma, `CLOCK`, `ENV`, `SmtpMailService`, `RefreshTokensService`, `AuditService`, `AdminUserCache`, `PinoLogger`):
```ts
async request({ username }: AdminForgotPasswordInput): Promise<void> {
  if (!(await this.mail.isConfigured())) return;
  const user = await this.prisma.adminUser.findFirst({
    where: { username, deletedAt: null, isActive: true },
    select: { id: true, username: true, fullName: true, email: true } });
  if (!user?.email) return;
  const token = randomBytes(32).toString('base64url'); const now = this.clock.now();
  await this.prisma.passwordResetToken.create({ data: { adminUserId: user.id,
    tokenHash: hashResetToken(token), expiresAt: new Date(now.getTime() + TTL_MS), createdAt: now } });
  void this.deliver(user, `${this.env.ADMIN_ORIGIN}/reset-password?token=${token}`); // deliver tự bắt lỗi và log
}
```
- `hashResetToken` (sha256 hex) viết cục bộ, 2 dòng: không gộp với `hashRefreshToken`, vì hai loại token khác vòng đời.
- `reset()`: tìm token theo hash ngoài tx chỉ để lấy `id` và `adminUserId`. Không thấy thì `RESET_TOKEN_INVALID` (400). Phần còn lại theo Always.

**Email** (text thuần, không HTML):
- Tiêu đề "Đặt lại mật khẩu License Admin".
- Thân: "Xin chào {fullName}," / "Có yêu cầu đặt lại mật khẩu cho tài khoản {username}. Mở link dưới đây để đặt mật khẩu mới. Link hết hạn sau 30 phút và chỉ dùng được một lần." / link / "Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên."
- Email thử: tiêu đề "Email thử từ License Admin", thân "Cấu hình SMTP của License Admin gửi được email.".

**Web admin:**
- `/login`:
  - dưới nút Đăng nhập: `enabled === true` thì link "Quên mật khẩu?" (react-router `Link` tới `/forgot-password`); `false` hoặc tải lỗi thì `Text type="secondary"` "Liên hệ Admin để đặt lại mật khẩu"; đang tải thì không hiện gì;
  - `location.state.passwordReset === true` thì `Alert type="success"` "Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới". Thêm `passwordReset?: boolean` vào `LoginLocationState`.
- `/forgot-password`:
  - bố cục như `/login`, tiêu đề "Quên mật khẩu";
  - status `false` thì chỉ hiện chữ liên hệ Admin và nút "Về trang đăng nhập";
  - còn lại: ô "Tên đăng nhập", nút [Gửi link đặt lại], body đi qua `adminForgotPasswordSchema.parse`;
  - 204 thì thay form bằng `Alert type="success"` với câu "Nếu tài khoản có email…" và nút "Về trang đăng nhập";
  - lỗi thì `Alert type="error"` theo `apiErrorMessage`.
- `/reset-password`:
  - tiêu đề "Đặt lại mật khẩu";
  - ô "Mật khẩu mới" (rule theo `adminResetPasswordSchema`), "Nhập lại mật khẩu mới" (phải khớp), nút [Đặt lại mật khẩu], `autoComplete="new-password"`;
  - thiếu `token` trong URL hoặc API trả `RESET_TOKEN_INVALID` thì thay form bằng `Alert type="error"` "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng" và nút [Về trang đăng nhập];
  - 204 thì `signOutSession()` (server đã thu hồi mọi phiên) rồi `navigate('/login', { replace: true, state: { passwordReset: true } })`.
- Card SMTP: dưới nút Lưu, một `Form` riêng có ô "Email nhận thử" (`zodRule(smtpTestSchema.shape.to)`, `extra` "Gửi bằng cấu hình đã lưu.") và nút [Gửi email thử] (`loading`). Thành công `message.success('Đã gửi email thử.')`, lỗi `message.error(apiErrorMessage(err))`.

**Rủi ro chấp nhận:**
- Bản ghi token chỉ được tạo cho user có email, nên thời gian phản hồi lệch vài ms. Gửi email chạy nền, nên độ trễ SMTP không làm lệch.
- Access token còn hạn (≤ 15 phút) của phiên cũ vẫn dùng được tới khi hết hạn, như Story 1.6.
- TLS là STARTTLS cơ hội, theo mặc định của nodemailer. Không bắt `requireTLS`, để relay nội bộ vẫn dùng được.
- Spam email bằng forgot-password chỉ bị giới hạn bởi throttler chung. Đổi `host` SMTP để lấy mật khẩu: ghi vào deferred-work.

## Verification

**Commands:**
- `pnpm install` -- expected: thành công, `pnpm-lock.yaml` có `nodemailer@10.6.5`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh, có spec mới của shared, `smtp-mail.service`, `password-reset.service` và test trang admin mới.
- `docker compose -f docker-compose.dev.yml up -d postgres-test && pnpm --filter api test:e2e` -- expected: xanh, có `admin-auth-password-reset` và `settings-smtp-test`.
- `pnpm build` -- expected: xanh (`nodemailer` biên dịch được với api CommonJS).

**Manual checks (if no CLI):**
- Đọc diff: không chỗ nào log, trả về hay ghi audit token, link, mật khẩu. DB chỉ có `tokenHash` (e2e kiểm tra không dòng nào chứa token thô).

## Auto Run Result

Status: built

**Tóm tắt:** Web admin có quên / đặt lại mật khẩu qua email và nút gửi email thử SMTP.
- API công khai:
  - `GET /auth/forgot-password/status` trả cờ SMTP đã cấu hình (`host` và `from` khác rỗng).
  - `POST /auth/forgot-password` luôn trả 204, email gửi chạy nền.
  - `POST /auth/reset-password` trả 204 hoặc 400 `RESET_TOKEN_INVALID`.
- Token: 32 byte ngẫu nhiên, chỉ lưu `tokenHash` sha256, sống 30 phút, dùng một lần.
- Khi đặt lại thành công: mọi phiên bị thu hồi, các link khác bị vô hiệu, ghi audit `PASSWORD_RESET`, khóa tạm đăng nhập của username từ IP vừa đặt lại được gỡ.
- `POST /settings/smtp/test` (ADMIN) trả 204, 400 `SMTP_NOT_CONFIGURED` hoặc 502 `SMTP_SEND_FAILED`, dùng `nodemailer` 10.6.5.
- Admin có trang `/forgot-password` và `/reset-password`. Trang đăng nhập hiện link hoặc dòng "Liên hệ Admin…" tùy cờ SMTP. Card SMTP có form gửi thử.

**File thay đổi:**
- `packages/shared`:
  - `schemas/admin-auth.ts`: schema quên / đặt lại mật khẩu, TTL, độ dài token tối đa.
  - `schemas/settings.ts`: `smtpTestSchema`.
  - `error-codes.ts`, `messages.vi.ts`: 3 mã lỗi mới kèm thông điệp.
  - `audit-actions.ts`: `PASSWORD_RESET`.
  - Spec tương ứng.
- `apps/api` (module):
  - `admin-auth/password-reset.service.ts` (+spec): `status`, `request`, `reset` (sau commit gỡ khóa tạm đăng nhập của username + IP).
  - `settings/smtp-mail.service.ts` (+spec): gửi mail và gửi thử qua nodemailer.
  - `admin-auth.controller.ts` và `admin-auth.module.ts`: 3 route công khai, import `SettingsModule`.
  - `settings.controller.ts`, `settings.module.ts`, `dto/settings.dto.ts`: route gửi thử, export `SmtpMailService`.
  - `dto/admin-forgot-password.dto.ts`, `dto/admin-reset-password.dto.ts`: DTO mới.
- `apps/api` (cấu hình):
  - `common/logging/logging.module.ts`: che thêm header `referer`.
  - `package.json`, `pnpm-lock.yaml`: `nodemailer` 10.6.5.
- `apps/api/test`:
  - `admin-auth-password-reset.e2e-spec.ts` (26 test), `settings-smtp-test.e2e-spec.ts` (12 test sau lần 4).
  - `support/fake-smtp.ts`: máy chủ SMTP giả.
  - `support/admin-users.ts`, `support/admin-auth.ts`: thêm tùy chọn email và URL.
  - `logging.e2e-spec.ts`: kiểm tra `Referer` bị che.
- `apps/admin`:
  - `api/admin-auth.ts`, `api/settings.ts`: 4 hook mới.
  - `api/http.ts` (+test): 3 đường dẫn công khai mới.
  - `auth/require-auth.tsx`: state `passwordReset`.
  - `components/auth-card.tsx`: khung dùng chung cho các trang xác thực.
  - `pages/forgot-password/`, `pages/reset-password/` (+test): 2 trang mới.
  - `pages/login/` (+test): link quên mật khẩu, thông báo đặt lại thành công.
  - `pages/settings/smtp-card.tsx` (+test): form gửi thử.
  - `router.tsx`: 2 route công khai.
- Tài liệu:
  - `docs/planning/architecture.md`: §3 thêm `nodemailer`, §7.1 thêm endpoint status.
  - `_bmad-output/initiative-license-system/deferred-work.md`: 3 mục hoãn (mục thứ 3 thêm ở review lần 2).

**Kết quả review (Quick, lần đầu):**
- 4 finding: 2 medium đã sửa, 1 maybe-false hoãn, 1 low bỏ qua. Không có high.
- Đã sửa (2 medium):
  - Header `Referer` làm lộ token. Đã che trong pino-http, có test e2e.
  - Thứ tự khóa trong `reset()`. `lockUserTokens` nay chạy đầu tiên trong transaction.
- Hoãn (1): ADMIN có email cũng nhận link đặt lại, có thể trái PRD FR-04. Cần PO/PM quyết định. Đã ghi vào `deferred` ở frontmatter.
- Bỏ qua (1 low): khi gửi thử lỗi 502, `AllExceptionsFilter` ghi thêm một dòng log error. Dòng này không chứa bí mật. Muốn bỏ phải đổi status code hoặc filter dùng chung, không phải sửa trực tiếp.

Lần đầu đề xuất review tiếp (true) vì đã sửa 2 finding medium.

**Kết quả review (Quick, lần 2, follow-up):**
- 4 finding: 1 medium đã sửa, 1 medium hoãn, 1 maybe-false giữ nguyên (carried), 1 low bỏ qua. Không có high.
- Đã sửa (1 medium): đặt lại mật khẩu không gỡ khóa tạm đăng nhập, nên người vừa nhập sai 5 lần vẫn nhận 423 với mật khẩu mới. `reset()` nay gọi `LoginAttemptsService.clear(username, ip)` sau commit, có unit spec và e2e.
- Hoãn (1 medium): link đặt lại còn hạn vẫn dùng được sau khi mật khẩu hoặc email bị đổi bằng đường khác (Story 1.6, 1.10, 1.2). Đã ghi vào `deferred` ở frontmatter và `deferred-work.md`.
- Giữ nguyên (carried, maybe-false, hoãn từ lần đầu): ADMIN có email cũng nhận link. Reviewer dẫn thêm dòng Boundaries "Admin quên mật khẩu dùng CLI (Story 1.2)". Vẫn cần Decision của PO/PM.
- Bỏ qua (1 low): `signOutSession` khi tab đang đăng nhập bằng tài khoản khác. Hiếm, không lộ gì thêm, muốn sửa phải thêm nhánh.

**Đề xuất review tiếp: false.** Đây là lần follow-up và chỉ sửa một finding medium (0 high, 1 medium, 0 low được sửa), nên coi như đã hội tụ.

**Kết quả review (Quick, lần 3, follow-up, 2026-12-10):**
- 2 finding: 1 maybe-false giữ nguyên (carried), 1 medium hoãn. Không có high, không có patch, code không đổi.
- Giữ nguyên (carried, maybe-false, hoãn từ lần đầu): ADMIN có email cũng nhận link đặt lại. Reviewer nêu thêm rằng đường email bỏ qua được `mustChangePassword` sau khi Admin reset bằng CLI. Hành vi đặt cờ này nằm trong intent-contract. Vẫn cần Decision của PO/PM.
- Hoãn (1 medium): một lần đăng nhập bằng mật khẩu cũ đang chạy đúng lúc đặt lại commit vẫn nhận refresh token sống. Gốc nằm ở `login` của Story 1.4, có từ trước story này, và cũng ảnh hưởng tới Story 1.6 và Story 1.10. Đã ghi vào `deferred` ở frontmatter và `deferred-work.md`.
- Bỏ qua: không có.
- Lượt này chạy trong worktree riêng trên nhánh `epic-1-platform-admin-users`. Thư mục làm việc chính (nhánh `epic-2-customers-orders-activation`) đang dở merge Story 2.6 nên không được đụng vào. Diff review là `afac139f314d9f98fc579b0fa12c6c079135d095..a6b0a43555db135b80ce8a8e7d656ae64fb975b7`, đúng hai commit của Story 1.7, không lẫn thay đổi của Epic 2.

**Đề xuất review tiếp: false.** Đây là lần follow-up và không sửa finding nào (0 high, 0 medium, 0 low được sửa), nên đã hội tụ.

**Kết quả review (Quick, lần 4, follow-up, 2026-12-12):**
- 3 finding: 1 low đã sửa, 1 low bỏ qua, 1 maybe-false giữ nguyên (carried). Không có high hay medium.
- Đã sửa (1 low): email thử trả 502 thay vì 400 `SMTP_NOT_CONFIGURED` khi `host` hoặc `from` rỗng mà mật khẩu đã lưu không giải mã được (gặp được sau khi đổi `SETTINGS_ENC_KEY`). `SmtpMailService.send()` nay kiểm tra đã cấu hình trước khi giải mã. Có thêm unit spec và một e2e.
  - File sửa: `apps/api/src/modules/settings/smtp-mail.service.ts`, `smtp-mail.service.spec.ts`, `apps/api/test/settings-smtp-test.e2e-spec.ts` (12 test).
- Giữ nguyên (carried, maybe-false, hoãn từ lần đầu): ADMIN có email cũng nhận link đặt lại. Vẫn cần Decision của PO/PM. Không ghi thêm vào `deferred`.
- Bỏ qua (1 low): `sendTest()` đổi cả lỗi DB thành 502 `SMTP_SEND_FAILED` và không log lỗi gốc. Chỉ gặp khi DB đang sự cố. Muốn sửa phải tách khối `catch` hoặc thêm nhánh phân loại lỗi.
- Lượt này chạy trong worktree riêng `.claude/worktrees/story-1-7-review` trên nhánh `epic-1-platform-admin-users` (tip `c7458aa`). Lý do: thư mục làm việc chính (nhánh `epic-2-customers-orders-activation`) đang có thay đổi chưa commit của Story 2.13 do một phiên khác sửa cùng lúc, nên không được đụng vào. Diff review là `afac139f314d9f98fc579b0fa12c6c079135d095..c7458aa` (hai commit code của Story 1.7 cùng tài liệu ticket), không lẫn thay đổi của Epic 2.
- E2e chạy trên DB riêng `license_test_story17` trong container `postgres-test` (`TEST_DATABASE_URL`). Global setup của e2e xóa schema `public`, mà lúc đó hai phiên khác đang chạy e2e trên `license_test`.
- Chưa merge vào nhánh `epic-2-customers-orders-activation`, vì phiên khác đang build trên nhánh đó. Cần merge sau, như lượt 3 đã làm.

**Đề xuất review tiếp: false.** Đây là lần follow-up và không sửa finding high nào (0 high, 0 medium, 1 low được sửa), nên đã hội tụ.

**Kiểm chứng (cây đã sửa theo review lần 4, 2026-12-12):**

| Lệnh | Kết quả |
| --- | --- |
| `pnpm install --frozen-lockfile` | xanh, lockfile không đổi |
| `pnpm lint` | xanh (eslint, prettier) |
| `pnpm typecheck` | xanh |
| `pnpm test` | xanh: shared 8 file / 183 test, api 29 suite / 365 test, admin 21 file / 258 test |
| `pnpm --filter api test:e2e` | xanh: 21 suite / 300 test, chạy trên `postgres-test`, DB `license_test_story17` |
| `pnpm build` | xanh (cảnh báo chunk > 500 kB của admin có từ trước) |

Kiểm tra tay (lần 2): cả 3 loại username đều nhận 204 không body. Thời gian phản hồi chênh khoảng 1,3 ms, đúng rủi ro plan đã chấp nhận. DB chỉ lưu `tokenHash`. Lần 4 chỉ đổi thứ tự kiểm tra trong `SmtpMailService.send()`, không chạm đường quên mật khẩu.

**Rủi ro còn lại:**
- Quyền đặt lại mật khẩu qua email của ADMIN chưa được PO/PM chốt.
- Đổi host SMTP có thể làm lộ mật khẩu SMTP đã lưu, đã ghi vào `deferred-work.md`.
- Job dọn token hết hạn chưa có người nhận, đã ghi vào `deferred-work.md`.
- Thời gian phản hồi `forgot-password` chênh khoảng 1 ms giữa các loại username.
- Gửi thử lỗi 502 sinh thêm một dòng log error.
- Link đặt lại còn hạn không bị vô hiệu khi mật khẩu hoặc email đổi bằng đường khác, đã ghi vào `deferred-work.md`.
- Đăng nhập bằng mật khẩu cũ chạy song song đúng lúc đặt lại commit vẫn giữ được một phiên. Gốc ở `login` của Story 1.4, đã ghi vào `deferred-work.md`.
- Khóa tạm đăng nhập chỉ được gỡ cho IP đã đặt lại. Đăng nhập từ máy khác đang bị khóa thì vẫn phải chờ hết 15 phút.
- Chưa có e2e gửi đồng thời hai link khác nhau của cùng một user, và chưa có test cho ca user bị tắt hoặc xóa đúng lúc đang đặt lại. Hai ca này chỉ được kiểm bằng thứ tự bước trong unit spec.
- Khi DB sự cố, email thử báo "Kiểm tra lại cấu hình SMTP" (502) thay vì lỗi hệ thống, và lỗi gốc không được log (finding bỏ qua ở lần 4).
- Commit của lượt 4 mới nằm trên nhánh `epic-1-platform-admin-users`, chưa merge vào `epic-2-customers-orders-activation`.
