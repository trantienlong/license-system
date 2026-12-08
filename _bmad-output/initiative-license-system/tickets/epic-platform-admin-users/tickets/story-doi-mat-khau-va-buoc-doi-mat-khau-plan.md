---
title: 'Đổi mật khẩu và buộc đổi mật khẩu'
type: feature
ticket: '6'
created: '2026-12-08'
status: built
baseline_revision: '4105d4bc2a335dd4a465d711cd18e6efcd5ca86b'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context: []
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Người dùng web admin chưa tự đổi được mật khẩu (FR-03). Tài khoản có `mustChangePassword=true` (Admin vừa seed hoặc reset bằng CLI, sau này nhân viên mới hoặc vừa được reset ở Story 1.10) vẫn dùng được mọi endpoint và mọi trang (FR-11).

**Approach:**
- Backend: thêm `POST /api/admin/auth/change-password`. Kiểm tra mật khẩu hiện tại, ghi hash mới, tắt cờ, thu hồi refresh token của các phiên khác và ghi nhật ký trong một transaction.
- `JwtAdminGuard` trả `403 MUST_CHANGE_PASSWORD` khi cờ bật. Chỉ route có decorator `@AllowMustChangePassword()` (`me`, `change-password`) được bỏ qua; `refresh`, `logout` vốn công khai.
- Frontend: thêm trang `/change-password`. `RequireAuth` đưa người bị buộc đổi về trang đó, menu người dùng có mục "Đổi mật khẩu".

## Boundaries & Constraints

**Always:**
- Body `{ currentPassword, newPassword }` kiểm tra bằng `adminChangePasswordSchema` trong shared. Backend và form dùng chung schema này.
  - `currentPassword`: 1–256 ký tự.
  - `newPassword`: 8–256 ký tự (`ADMIN_PASSWORD_MIN_LENGTH` = 8) và khác `currentPassword`. Lỗi gắn vào trường `newPassword`.
  - Không trim mật khẩu.
- Mật khẩu hiện tại so với hash đọc thẳng từ DB, không qua `AdminUserCache`. Sai thì trả `400 INVALID_CURRENT_PASSWORD`, không phải 401: 401 sẽ làm interceptor tự làm mới token và gửi lại request.
- Đổi thành công:
  - hash mới (Argon2id, `hashPassword`) và `mustChangePassword=false`;
  - thu hồi mọi refresh token chưa thu hồi của user, trừ họ (`familyId`) của cookie `refresh_token` trong request. Cookie thiếu, không tìm thấy hoặc thuộc user khác thì thu hồi hết;
  - ghi audit `PASSWORD_CHANGE` (entity `AdminUser`, `before` / `after` chỉ có `mustChangePassword`).
  - Ba việc trên chạy trong một transaction, gọi `lockUserTokens(tx, userId)` đầu tiên. Sau khi commit gọi `AdminUserCache.invalidate(userId)`.
  - Phản hồi 200 là `AdminMe` mới.
- Chuỗi giao diện tiếng Việt. Lỗi theo `{ error: { code, message, details } }`. Mã mới và thông điệp thêm vào `error-codes.ts` và `messages.vi.ts`.

**Never:**
- Không đổi luồng login, refresh, logout, CLI. Không làm quên mật khẩu hay `/reset-password` (Story 1.7), reset mật khẩu nhân viên (Story 1.10), đổi mật khẩu trên phần mềm khách (Story 3.6).
- Không thêm thư viện. Không thêm cột vào schema.
- Không ghi mật khẩu hay hash vào nhật ký, log hoặc phản hồi.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Đổi thành công | Trình duyệt 1 (Bearer A1 + cookie R1) và 2 (cookie R2) cùng user. Trình duyệt 1 gửi mật khẩu cũ đúng và mật khẩu mới hợp lệ | 200 `AdminMe` (`mustChangePassword:false`). Login mật khẩu mới 200, mật khẩu cũ 401. Refresh R2 401, refresh R1 200, `me` với A1 200. Có một dòng audit không chứa hai mật khẩu và không có `passwordHash` | — |
| Không có cookie | Chỉ Bearer | Như trên, nhưng mọi refresh token của user bị thu hồi | — |
| Mật khẩu cũ sai | `currentPassword` sai | 400. Hash, cờ và token giữ nguyên, không có dòng audit | `INVALID_CURRENT_PASSWORD` |
| Mật khẩu mới ngắn | `newPassword` 7 ký tự | 400, `details.fields` có `newPassword` kèm thông điệp tiếng Việt. Không đổi gì | `VALIDATION_ERROR` |
| Mật khẩu mới trùng | `newPassword === currentPassword` | 400, trường `newPassword`. Không đổi gì | `VALIDATION_ERROR` |
| Đổi đồng thời | Hai request gửi song song, cùng mật khẩu cũ đúng, khác mật khẩu mới | Đúng một request 200. Hash cuối cùng khớp mật khẩu mới của request đó | Request kia: 409 `CONFLICT` nếu nó đọc hash trước khi request thắng commit, ngược lại 400 `INVALID_CURRENT_PASSWORD`. Nhánh 409 có thêm unit test với `updateMany` trả `count: 0` |
| Bị buộc đổi | `mustChangePassword=true`, gọi `GET /api/admin/audit-logs` hoặc route test có guard | 403 | `MUST_CHANGE_PASSWORD` |
| Được phép khi bị buộc đổi | Cùng user: `GET /auth/me`, `POST /auth/change-password`, `/auth/refresh`, `/auth/logout` | Trả bình thường | — |
| Sau khi đổi | Cùng access token, ngay sau khi đổi (không chờ 30 giây cache) | Endpoint trước đó bị 403 giờ trả 200 | — |
| Không đăng nhập | Không có Bearer | 401 | `UNAUTHORIZED` |

</intent-contract>

## Code Map

**API, sửa:**
- `apps/api/src/modules/admin-auth/admin-auth.controller.ts` -- thêm route `change-password`, gắn `@AllowMustChangePassword()` cho `me`. Lấy cookie bằng `readRefreshCookie(req)`.
- `apps/api/src/modules/admin-auth/admin-auth.service.ts` -- thêm `changePassword`. Dùng `verifyPassword`, `hashPassword` của `common/auth/password.ts`.
- `apps/api/src/modules/admin-auth/refresh-tokens.service.ts` -- dùng `lockUserTokens`, `findByToken` và `CLOCK`. Thêm hàm thu hồi theo user, trừ một họ, chạy trong `tx` đã khóa. Giữ nguyên `rotate`, `revokeFamily`.
- `apps/api/src/common/auth/jwt-admin.guard.ts` -- thêm kiểm tra cờ sau kiểm tra `isActive` / `deletedAt`. Đọc metadata bằng `Reflector.getAllAndOverride` (handler, class), như `roles.guard.ts`. Cache đã có `mustChangePassword` (`admin-user.cache.ts:14`).

**API, tạo mới:**
- `apps/api/src/common/auth/allow-must-change-password.decorator.ts` -- `SetMetadata`, theo mẫu `roles.decorator.ts`.
- `apps/api/src/modules/admin-auth/dto/admin-change-password.dto.ts` -- theo mẫu `admin-login.dto.ts`.

**API, dùng lại:**
- `apps/api/src/common/audit/audit.service.ts` -- `log(entry, tx)`. `AuditModule`, `AuthModule` là global, `AdminUserCache` inject thẳng được.

**Shared:**
- `packages/shared/src/{error-codes.ts,messages.vi.ts,schemas/admin-auth.ts,audit-actions.ts}` -- `ADMIN_PASSWORD_MAX_LENGTH` có sẵn (256). Spec `audit-actions.spec.ts` buộc mỗi action có nhãn.

**E2E:**
- `apps/api/test/support/{admin-users.ts,admin-auth.ts,create-test-app.ts,probe.module.ts,fake-clock.ts}`:
  - `createAdminUser({ mustChangePassword })`, `TEST_PASSWORD`;
  - các URL auth và helper cookie;
  - route `GET /api/test-probe/auth/any`.
- `apps/api/test/admin-auth-session.e2e-spec.ts` -- mẫu đăng nhập nhiều user, thêm IP riêng cho mỗi user để không chạm khóa tạm.

**Admin:**
- `apps/admin/src/auth/auth-store.ts` -- thêm `setMe(me)`.
- `apps/admin/src/auth/require-auth.tsx` -- thêm bước chuyển hướng.
- `apps/admin/src/api/http.ts` -- `ACCOUNT_DISABLED` ở dòng 110 là mẫu cho nhánh 403. Interceptor đã làm mới token cho `/auth/change-password`.
- `apps/admin/src/api/admin-auth.ts` -- thêm hàm gọi API và hook.
- `apps/admin/src/router.tsx` -- thêm route.
- `apps/admin/src/layouts/admin-layout.tsx` -- `userMenuItems`, `onUserMenuClick`.
- Mẫu cho trang mới: `apps/admin/src/pages/login/login-page.tsx` (Card giữa màn hình, `Alert`, `apiErrorMessage`) và `apps/admin/src/pages/login/login-page.test.tsx`.
- `apps/admin/src/test-utils.tsx` -- `renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts` -- thêm hai mã: `MUST_CHANGE_PASSWORD` ("Bạn cần đổi mật khẩu trước khi tiếp tục.") và `INVALID_CURRENT_PASSWORD` ("Mật khẩu hiện tại không đúng.").
- [x] `packages/shared/src/schemas/admin-auth.ts` + spec -- thêm `ADMIN_PASSWORD_MIN_LENGTH`, `adminChangePasswordSchema` và type `AdminChangePasswordInput`. Thông điệp: "Mật khẩu mới phải có ít nhất 8 ký tự.", "Mật khẩu mới phải khác mật khẩu hiện tại.".
- [x] `packages/shared/src/audit-actions.ts` -- thêm `PASSWORD_CHANGE`, nhãn "Tự đổi mật khẩu".
- [x] `apps/api/src/common/auth/allow-must-change-password.decorator.ts`, `jwt-admin.guard.ts` -- tạo decorator và thêm kiểm tra cờ vào guard (Design Notes).
- [x] `apps/api/src/modules/admin-auth/{admin-auth.controller.ts,admin-auth.service.ts,refresh-tokens.service.ts,dto/admin-change-password.dto.ts}` -- route `POST change-password` (200) có `JwtAdminGuard, RolesGuard` và `@AllowMustChangePassword()`. Thêm `@AllowMustChangePassword()` cho `me`. Viết `changePassword` theo Design Notes.
- [x] `apps/api/test/admin-auth-change-password.e2e-spec.ts` -- phủ mọi dòng I/O Matrix. Kiểm tra cả DB: hash, cờ, `revokedAt`, dòng audit.
- [x] `apps/admin/src/auth/auth-store.ts`, `api/http.ts`, `api/admin-auth.ts`:
  - store thêm `setMe`;
  - interceptor: response 403 `MUST_CHANGE_PASSWORD` thì đặt `me.mustChangePassword = true` rồi reject;
  - thêm hàm `changePassword` và hook `useChangePassword`; thành công thì `setMe` với `AdminMe` server trả về.
- [x] `apps/admin/src/auth/require-auth.tsx`, `router.tsx` -- route `/change-password` nằm trong `RequireAuth`, ngoài `AdminLayout`. `RequireAuth` đưa người có `me.mustChangePassword` ở path khác về `/change-password` bằng `<Navigate replace>`.
- [x] `apps/admin/src/pages/change-password/change-password-page.tsx` + test -- trang theo Design Notes.
- [x] `apps/admin/src/layouts/admin-layout.tsx` + test -- menu người dùng thêm "Đổi mật khẩu" (trước "Đăng xuất"), bấm vào thì mở `/change-password`.
- [x] `apps/admin/src/api/http.test.ts`, `auth/require-auth.test.tsx` -- thêm test cho nhánh 403 `MUST_CHANGE_PASSWORD` và cho bước chuyển hướng.
- [x] `docs/planning/architecture.md` §11 -- thêm một gạch đầu dòng: cờ `mustChangePassword` chặn ở `JwtAdminGuard`, ngoại lệ `@AllowMustChangePassword`, đổi mật khẩu giữ họ token hiện tại và thu hồi các họ khác.

**Acceptance Criteria:**
- Given đăng nhập bằng tài khoản `mustChangePassword=true`, when đăng nhập xong, then trang hiện tiêu đề "Đổi mật khẩu". When render app ở `/customers`, `/audit` hoặc một path không tồn tại, then vẫn ở trang "Đổi mật khẩu", không có tiêu đề trang kia.
- Given trang bị buộc đổi, when đổi thành công (server trả `AdminMe` có cờ false), then về Dashboard (`/`), hiện "Đã đổi mật khẩu.", rồi mở `/customers` thấy tiêu đề "Khách hàng".
- Given người dùng không bị buộc đổi đang mở trang bất kỳ, when nhận một response 403 `MUST_CHANGE_PASSWORD`, then app chuyển sang trang "Đổi mật khẩu".
- Given form đổi mật khẩu, when nhập mật khẩu mới 7 ký tự, hoặc trùng mật khẩu hiện tại, hoặc nhập lại không khớp, then hiện lỗi dưới ô tương ứng và không gửi request. When server trả `INVALID_CURRENT_PASSWORD`, then hiện "Mật khẩu hiện tại không đúng.".

## Implementation Notes

- Hàm thu hồi mới: `RefreshTokensService.revokeUserTokensIn(tx, adminUserId, keepFamilyId = null)`, trả số token bị thu hồi. Gọi trong `tx` đã `lockUserTokens`. Story 1.7 và 1.10 gọi với `keepFamilyId = null` để thu hồi hết.
- `changePassword` trả 401 `UNAUTHORIZED` nếu bản ghi user không còn (guard đã kiểm tra, chỉ để phòng). 409 `CONFLICT` được ném trong transaction nên Prisma rollback; trước đó chưa ghi gì ngoài khóa advisory.
- Form: rule của ô "Mật khẩu mới" chạy `adminChangePasswordSchema.safeParse` và lấy lỗi đầu tiên ở `newPassword`, nên form và API dùng chung quy tắc lẫn thông điệp. Ô "Nhập lại" có rule riêng. `message.success` lấy từ `App.useApp()` (`AppProviders` đã bọc `<AntApp>`).
- `CHANGE_PASSWORD_PATH` export từ `auth/require-auth.tsx`, router và menu người dùng dùng chung.
- Test thêm ngoài danh sách: `common/auth/jwt-admin.guard.spec.ts` (cờ, decorator ở method / class, `ACCOUNT_DISABLED` trước `MUST_CHANGE_PASSWORD`) và `modules/admin-auth/admin-auth.service.spec.ts` (thứ tự khóa → update → thu hồi → audit → xóa cache, nhánh 409 với `count: 0`, họ cần giữ). E2E đổi đồng thời chấp nhận cả 409 và 400, nhánh 409 được unit test phủ.
- Không thêm thư viện, không thêm cột.
- Kết quả: `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 87, api 202, admin 173); `pnpm --filter api test:e2e` xanh (17 suite, 175 test); `pnpm --filter admin build` được (chỉ có cảnh báo bundle > 500 kB, không do story này).
- Sửa sau review: test e2e `revokes every refresh token of the user with %s` (không cookie, cookie lạ, cookie của user khác) giờ tạo user bị buộc đổi. Test kiểm tra thêm:
  - trong DB, hash khớp mật khẩu mới, không khớp mật khẩu cũ, và cờ đã tắt;
  - đăng nhập bằng mật khẩu cũ nhận 401, bằng mật khẩu mới nhận 200;
  - có đúng một dòng audit `PASSWORD_CHANGE`.
- Ghi chú cho ticket sau (`tickets.py note`):
  - 1.7: đặt lại mật khẩu dùng `ADMIN_PASSWORD_MIN_LENGTH`. Trong transaction gọi `lockUserTokens` rồi `revokeUserTokensIn(tx, id)`, sau commit gọi `AdminUserCache.invalidate`.
  - 1.10: reset mật khẩu nhân viên bật `mustChangePassword`, thu hồi token và xóa cache theo cùng cách. Guard và web admin đã xử lý `MUST_CHANGE_PASSWORD`.

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Test e2e cho dòng "Không có cookie" của I/O Matrix (cùng hai ca cookie lạ, cookie của user khác) chưa kiểm tra phần "Như trên": hash và cờ trong DB, đăng nhập bằng mật khẩu cũ / mới, dòng audit. Đã xác minh: test chỉ kiểm tra body, `revokedAt`, refresh 401 và `me` 200. Đã sửa (subagent cài đặt): test tạo user bị buộc đổi và kiểm tra thêm hash, cờ, đăng nhập 401 / 200, đúng một dòng `PASSWORD_CHANGE`. File e2e xanh 12/12, toàn bộ kiểm tra chạy lại xanh.
  - `[low]` `[reject]` Hai tab cùng bị buộc đổi: đổi ở tab A thì tab B vẫn giữ `me.mustChangePassword = true` trong store và bị đưa về `/change-password` tới khi tải lại trang. Đã xác minh: store chỉ tắt cờ khi chính tab đó đổi thành công, trang không gọi lại `/auth/me`. Không sửa:
    - người dùng hiếm gặp, vì mỗi tài khoản chỉ bị buộc đổi một lần và còn phải mở sẵn hai tab;
    - F5 là thoát được, vì khôi phục phiên đọc lại `me`;
    - muốn sửa phải thêm cơ chế đọc lại `/auth/me` (query mới, đồng bộ store), không phải sửa trực tiếp.

## Design Notes

**Guard:**
```ts
if (user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(
      ALLOW_MUST_CHANGE_PASSWORD_KEY, [context.getHandler(), context.getClass()])) {
  throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.MUST_CHANGE_PASSWORD);
}
```
Kiểm tra cờ đặt sau kiểm tra tài khoản tắt (tắt vẫn trả `ACCOUNT_DISABLED`) và trước `RolesGuard`. STAFF bị buộc đổi gọi route ADMIN thì nhận `MUST_CHANGE_PASSWORD`.

**`changePassword(userId, input, rawRefreshToken)`** trong `AdminAuthService`:
1. Đọc user từ DB, lấy `passwordHash` và các trường của `AdminMe`. `verifyPassword` sai thì `400 INVALID_CURRENT_PASSWORD`.
2. `hashPassword(newPassword)` chạy ngoài transaction (Argon2 chậm). Tìm họ cần giữ: `findByToken(raw)` có `adminUserId === userId` thì lấy `familyId`, còn lại là null.
3. Transaction:
   - `lockUserTokens`;
   - `updateMany({ where: { id, passwordHash: <hash đã đọc> }, data: { passwordHash, mustChangePassword: false } })`. `count === 0` nghĩa là mật khẩu vừa bị đổi bởi request khác, trả `409 CONFLICT`;
   - thu hồi token (`revokedAt` = `CLOCK.now()`), trừ họ cần giữ;
   - `audit.log(..., tx)`.
4. Sau commit: `invalidate` cache, trả `toAdminMe`.

Thu hồi theo user trừ một họ là thao tác mới. Story 1.10 (reset mật khẩu nhân viên) và 1.7 cũng cần thu hồi theo user, nên đặt hàm này trong `RefreshTokensService` (nhận `tx`) để dùng chung, không viết `updateMany` riêng ở từng service.

**Rủi ro chấp nhận:**
- Login không lấy `lockUserTokens` (Story 1.4). Một lần login bằng mật khẩu cũ đã qua bước kiểm tra trước lúc commit vẫn tạo được họ token mới. Cửa sổ này cỡ thời gian một lần Argon2 (vài chục ms). Không sửa login trong story này.
- Access token còn hạn (≤ 15 phút) của phiên khác vẫn dùng được tới khi hết hạn. TCCN chỉ yêu cầu thu hồi refresh token.
- Đoán mật khẩu hiện tại qua endpoint này cần access token hợp lệ và bị throttler chung giới hạn 300 request / phút / IP. Không thêm bộ đếm riêng.

**Trang `/change-password`** (`ChangePasswordPage`):
- Bố cục như trang đăng nhập: Card giữa màn hình, rộng tối đa 400px, không có sidebar.
- Tiêu đề "Đổi mật khẩu", phụ đề là `fullName`.
- Bị buộc đổi thì có thêm `Alert type="info"`: "Bạn đang dùng mật khẩu tạm. Đổi mật khẩu để tiếp tục.".
- Form dọc, các ô dùng `Input.Password`:
  - "Mật khẩu hiện tại": `autoComplete="current-password"`;
  - "Mật khẩu mới": `autoComplete="new-password"`, ít nhất 8 ký tự, khác mật khẩu hiện tại;
  - "Nhập lại mật khẩu mới": phải khớp, lỗi "Mật khẩu nhập lại không khớp.".
  - Rule trống: "Nhập mật khẩu hiện tại", "Nhập mật khẩu mới", "Nhập lại mật khẩu mới".
  - Nút chính "Đổi mật khẩu", full width, `loading` khi đang gửi.
- Khi gửi, đưa giá trị qua `adminChangePasswordSchema.parse`, bỏ ô nhập lại.
- Lỗi server hiện bằng `Alert type="error"` với `apiErrorMessage`.
- Thành công: `message.success('Đã đổi mật khẩu.')` rồi `navigate('/', { replace: true })`.
- Nút phụ (`type="link"`): bị buộc đổi thì "Đăng xuất" (`useLogout`); không bị buộc thì "Quay lại", về `/`.
- Bị buộc đổi vẫn phải nhập mật khẩu hiện tại (mật khẩu tạm), vì TCCN 1 của epics yêu cầu mật khẩu cũ đúng. Việc ẩn ô này ở UX 4.8 chỉ áp cho phần mềm của khách.

## Verification

**Commands:**
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` (Docker đang chạy `postgres-test`) -- expected: xanh, kể cả `admin-auth-change-password.e2e-spec.ts` và các e2e cũ (guard không chặn nhầm người không bị buộc đổi).
- `pnpm --filter admin build` -- expected: build được.

## Auto Run Result

Status: built

**Tóm tắt:**
- Thêm `POST /api/admin/auth/change-password`: kiểm tra mật khẩu hiện tại, ghi hash mới, tắt `mustChangePassword`, giữ họ token của phiên hiện tại, thu hồi các họ khác, ghi audit `PASSWORD_CHANGE` trong một transaction có `lockUserTokens`. Mật khẩu vừa bị request khác đổi thì trả 409. Sau commit xóa cache của guard.
- `JwtAdminGuard` trả `403 MUST_CHANGE_PASSWORD` khi cờ bật, trừ route có `@AllowMustChangePassword()` (`me`, `change-password`).
- Web admin:
  - trang `/change-password` (ngoài khung);
  - `RequireAuth` đưa người bị buộc đổi về trang này;
  - interceptor nhận 403 `MUST_CHANGE_PASSWORD` thì bật cờ;
  - menu người dùng có mục "Đổi mật khẩu".

**File thay đổi:**
- `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+ spec): mã `MUST_CHANGE_PASSWORD`, `INVALID_CURRENT_PASSWORD`.
- `packages/shared/src/schemas/admin-auth.ts` (+ spec): `ADMIN_PASSWORD_MIN_LENGTH`, `adminChangePasswordSchema`.
- `packages/shared/src/audit-actions.ts` (+ spec): `PASSWORD_CHANGE` "Tự đổi mật khẩu".
- `apps/api/src/common/auth/allow-must-change-password.decorator.ts` (mới), `jwt-admin.guard.ts` (+ spec mới): chặn theo cờ.
- `apps/api/src/modules/admin-auth/admin-auth.controller.ts`, `admin-auth.service.ts` (+ spec mới), `refresh-tokens.service.ts` (`revokeUserTokensIn`), `admin-auth.module.ts` (chú thích), `dto/admin-change-password.dto.ts` (mới).
- `apps/api/test/admin-auth-change-password.e2e-spec.ts` (mới), `test/support/admin-auth.ts` (`CHANGE_PASSWORD_URL`).
- `apps/admin/src/auth/auth-store.ts` (`setMe`), `auth/require-auth.tsx` (chuyển hướng, `CHANGE_PASSWORD_PATH`), `api/http.ts` (nhánh 403), `api/admin-auth.ts` (`useChangePassword`), `router.tsx`, `layouts/admin-layout.tsx`.
- `apps/admin/src/pages/change-password/change-password-page.tsx` (+ test, mới).
- Test: `http.test.ts`, `require-auth.test.tsx`, `admin-layout.test.tsx`.
- `docs/planning/architecture.md` §11: thêm quy tắc buộc đổi mật khẩu và cách đổi mật khẩu thu hồi token.
- Ticket 1.7, 1.10: thêm ghi chú (`tickets.py note`).

**Review (quick, 1 lượt, 2 phát hiện):**
- Đã sửa 1 (low): test e2e trường hợp không cookie kiểm tra thêm hash, cờ, đăng nhập, dòng audit.
- Đã bác 1 (low): tab thứ hai còn kẹt ở trang đổi mật khẩu sau khi tab kia đổi xong. Hiếm gặp, F5 là thoát, sửa phải thêm cơ chế đọc lại `/auth/me`.
- Không có mục hoãn.

**Đề xuất review thêm:** `false`. Chỉ vá 1 phát hiện low; 0 high, 0 medium.

**Kiểm tra** (chạy lại sau khi vá):
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 87, api 202 / 20 suite, admin 173 / 15 file).
- `pnpm --filter api test:e2e`: xanh (175 test / 17 suite, gồm file e2e mới).
- `pnpm --filter admin build`: được (cảnh báo chunk > 500 kB có từ trước).
- Mọi dòng I/O Matrix có test e2e đã chạy. Nhánh 409 có thêm unit test.

**Rủi ro còn lại:**
- Chưa thử luồng buộc đổi mật khẩu trong trình duyệt thật, chỉ có test jsdom.
- Rủi ro đã chấp nhận trong Design Notes:
  - login không lấy khóa nên còn cửa sổ race cỡ một lần Argon2;
  - access token của phiên khác còn dùng được tối đa 15 phút;
  - đoán mật khẩu hiện tại chỉ bị throttler chung giới hạn.
- Tab thứ hai còn kẹt ở trang đổi mật khẩu tới khi F5 (phát hiện đã bác).
- E2E đổi đồng thời chấp nhận 409 hoặc 400 tùy thời điểm, nên không chắc lần chạy nào đi qua nhánh 409.
