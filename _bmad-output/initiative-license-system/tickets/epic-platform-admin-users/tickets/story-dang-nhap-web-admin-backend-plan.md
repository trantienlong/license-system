---
title: 'Story 1.4: Đăng nhập web admin (backend)'
type: feature
ticket: '4'
created: '2026-12-05'
status: built
baseline_revision: 'b363a926b3ba2a53073a196013b9a0f1bf2a82dd'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 1
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có cách nào đăng nhập web admin. Chưa có JWT, refresh token, khóa tạm khi nhập sai, cũng chưa có guard hay decorator vai trò. Mọi endpoint `/api/admin` về sau (Story 1.5 trở đi) đều cần các thứ này.

**Approach:**
- Module `admin-auth` có bốn endpoint: `login`, `refresh`, `logout`, `me`.
- Access token là JWT HS256, sống 15 phút, trả trong body.
- Refresh token là chuỗi ngẫu nhiên, sống 7 ngày, nằm trong cookie. DB chỉ lưu hash. Token xoay vòng theo `familyId` và có cửa sổ ân hạn 10 giây.
- Bộ đếm sai theo username + IP nằm trong bộ nhớ của api.
- `JwtAdminGuard` kiểm tra `isActive` / `deletedAt` qua cache 30 giây. `RolesGuard` đi cùng `@Roles()` và `@CurrentUser()`.
- Mọi phép so thời gian đọc từ một `Clock` inject được, để e2e tua giờ.

## Boundaries & Constraints

**Always:**
- Mọi mốc thời gian trong logic auth lấy từ `CLOCK`, không dùng `Date.now()` hay `now()` của DB. Áp dụng cho: `iat` / `exp` của JWT (ký với `iat` từ clock, verify với `clockTimestamp`), `expiresAt` / `revokedAt` của refresh token, khóa tạm, cache 30 giây.
- Refresh token gồm 32 byte ngẫu nhiên (`crypto.randomBytes`, base64url) và chỉ nằm trong cookie. DB lưu `sha256` hex vào `tokenHash`. Không trả token trong body, không ghi token hay hash ra log.
- Cookie `refresh_token`: `HttpOnly; Secure; SameSite=Strict; Path=/api/admin/auth; Max-Age=REFRESH_TTL_DAYS ngày`. Mọi phản hồi refresh 401 / 403 và logout đều xóa cookie (cùng `Path`).
- Username sai và username không tồn tại cho cùng `401 INVALID_CREDENTIALS`, cùng thông điệp, cùng cách đếm sai và khóa tạm. Username không tồn tại vẫn chạy `verifyPassword` với một hash giả để thời gian phản hồi tương đương.
- Khóa tạm theo khóa `username (trim, chữ thường) + IP client`. IP lấy giống `IpThrottlerGuard` (`req.ips[0] ?? req.ip`, `normalizeIp`). Không ghi gì lên `AdminUser`.
- Mã lỗi mới nằm trong `packages/shared` kèm thông điệp tiếng Việt: `INVALID_CREDENTIALS` "Sai tên đăng nhập hoặc mật khẩu.", `ACCOUNT_TEMP_LOCKED` "Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.", `ACCOUNT_DISABLED` "Tài khoản đã bị khóa. Liên hệ Admin." Lỗi do guard trả dùng `UNAUTHORIZED` (401) và `FORBIDDEN` (403) đã có.
- Thêm biến môi trường vào `src/config/env.ts`, `.env.example`, architecture mục 12. Phiên bản thư viện ghim chính xác và ghi vào bảng ở architecture mục 3.

**Never:**
- Không làm giao diện hay axios interceptor (Story 1.5). Không làm `change-password`, không chặn `MUST_CHANGE_PASSWORD` (Story 1.6). Không làm `forgot` / `reset-password` (Story 1.7). Không làm `AuditService` hay audit cho đăng nhập (Story 1.8). Không làm endpoint `/staff` (Story 1.10). Không ngắt socket (Story 5.2). Không làm cron dọn token hết hạn (architecture mục 9).
- Không thêm cột, bảng hay migration. Dùng đúng `AdminUser`, `RefreshToken` hiện có.
- Không dùng `passport`, `@nestjs/passport`, Redis, hay thư viện nào ngoài `@nestjs/jwt` 11.0.2.
- Không đăng ký `JwtAdminGuard` làm `APP_GUARD`. Controller tự gắn `@UseGuards(JwtAdminGuard, RolesGuard)`, vì `/api/health`, `/api/client` (Epic 3) và route thử không dùng JWT admin.
- Không dùng storage của `@nestjs/throttler` cho bộ đếm sai: storage đó chỉ có `increment`, không đọc hay xóa được.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| login đúng | Admin seed, `{username:' Admin ', password}` | 200 `{accessToken, expiresIn:900}`; JWT `exp - iat = 900`, `sub = id`; `Set-Cookie` đủ thuộc tính; một dòng `RefreshToken` mới với `familyId` mới | – |
| sai mật khẩu / user lạ | user có thật + mật khẩu sai; user không tồn tại | Hai phản hồi giống hệt nhau | 401 `INVALID_CREDENTIALS` |
| body sai | thiếu `password` | Không đếm là lần sai | 400 `VALIDATION_ERROR` |
| khóa tạm | 5 lần sai `an` từ IP A trong 15 phút (lần 1–5 đều 401) | Lần 6 từ A, kể cả đúng mật khẩu: 423. Cùng lúc IP B đúng mật khẩu: 200, và A vẫn 423. `AdminUser.updatedAt` không đổi | 423 `ACCOUNT_TEMP_LOCKED` |
| hết khóa | clock +15 phút tính từ lần sai thứ 5 | Đăng nhập đúng từ A: 200 | – |
| đúng mật khẩu xóa bộ đếm | 4 lần sai, 1 lần đúng, rồi 4 lần sai | Chưa khóa | – |
| sai rải rác | 4 lần sai, clock +15 phút, 1 lần sai | Chưa khóa (cửa sổ 15 phút tính lại) | – |
| tài khoản tắt / đã xóa | `isActive=false` hoặc `deletedAt` có giá trị, mật khẩu đúng | Không cấp token | 403 `ACCOUNT_DISABLED`; mật khẩu sai thì vẫn 401 |
| trùng username đã xóa | user cũ đã xóa và user mới đang hoạt động cùng username | Đăng nhập bằng user đang hoạt động | – |
| refresh xoay vòng | cookie R1 còn hiệu lực | 200 token mới; cookie R2 cùng `familyId`; R1 có `revokedAt` | – |
| dùng lại > 10 giây | R1 bị xoay, clock +10 001 ms | Thu hồi mọi token chưa thu hồi của họ (cả R2); log `warn` có `adminUserId`, `familyId` | 401 `UNAUTHORIZED`, xóa cookie |
| dùng lại ≤ 10 giây | R1 bị xoay, clock +9 s | 200, cấp token mới cùng họ; R2 vẫn dùng được | – |
| refresh đồng thời | hai request R1 gửi cùng lúc (`Promise.all`) | Cả hai 200, cùng họ, họ không bị thu hồi | – |
| refresh không hợp lệ | thiếu cookie, token lạ, hoặc token hết hạn (clock +7 ngày) | Không thu hồi họ | 401 `UNAUTHORIZED`, xóa cookie |
| refresh khi tài khoản tắt | R1 hợp lệ, user `isActive=false` | Thu hồi họ | 403 `ACCOUNT_DISABLED`, xóa cookie |
| logout | có hoặc không có cookie | 204; mọi token của họ bị thu hồi; refresh lại bằng token đó: 401 (kể cả trong 10 giây) | – |
| guard | thiếu header; `Bearer` sai định dạng; chữ ký sai; `alg:none`; hết hạn (clock +15 phút) | – | 401 `UNAUTHORIZED` |
| guard, user bị tắt | token hợp lệ, DB đổi `isActive=false` | Trước khi cache hết hạn vẫn 200; clock +30 s thì bị chặn | 403 `ACCOUNT_DISABLED` |
| guard, sai vai trò | STAFF gọi route `@Roles('ADMIN')` | – | 403 `FORBIDDEN` |

</intent-contract>

## Code Map

- `apps/api/src/app.module.ts` -- import `ClockModule`, `AuthModule`, `AdminAuthModule`. Sửa chú thích "Story 1.4 thêm throttler cho đăng nhập": khóa tạm nằm ở `LoginAttemptsService`. Giữ nguyên `APP_GUARD` `IpThrottlerGuard`.
- `apps/api/src/common/throttle/ip-throttler.guard.ts` -- tách việc lấy IP thành `clientIp(req)` (đặt trong `common/http/client-ip.ts`, gồm cả bước `normalizeIp`). Guard và khóa tạm dùng chung hàm này. Hành vi của guard giữ nguyên.
- `apps/api/src/config/env.ts`, `config.module.ts` -- thêm biến theo mẫu `invalid()` / `MISSING` đã có. Token `ENV` cung cấp `Env`.
- `apps/api/src/common/errors/app.exception.ts` -- `new AppException(status, ErrorCode.X)` cho mọi lỗi nghiệp vụ. Filter đã trả đúng định dạng, không sửa filter.
- `apps/api/src/common/auth/password.ts` -- dùng lại `verifyPassword` (trả false khi hash hỏng) và `hashPassword` để tạo hash giả.
- `apps/api/src/prisma/prisma.service.ts` -- `PrismaService` toàn cục. Dùng `$transaction(async (tx) => …)` cho bước xoay token.
- `apps/api/src/cli/reset-admin-password.ts` -- đã thu hồi mọi refresh token của user. Không sửa. Logic refresh phải trả 401 cho các token này.
- `apps/api/test/support/create-test-app.ts`, `probe.module.ts` -- dựng app e2e giống production. Thêm tùy chọn `clock` (override `CLOCK`) và route thử có guard.
- `apps/api/test/setup/global-setup.ts` -- e2e nạp `.env` rồi `.env.example`, nên `JWT_ACCESS_SECRET` trong `.env.example` đủ cho e2e.
- `packages/shared/src/{error-codes,messages.vi,enums,index}.ts` -- thêm mã lỗi và thông điệp. `error-codes.spec.ts` đã kiểm tra mỗi mã có thông điệp. Dùng `AdminRole` có sẵn.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts` -- thêm `INVALID_CREDENTIALS`, `ACCOUNT_TEMP_LOCKED`, `ACCOUNT_DISABLED` cùng thông điệp ở mục Always -- Story 1.5 hiện các thông điệp này.
- [x] `packages/shared/src/schemas/admin-auth.ts` (+ spec), `index.ts` -- thêm:
  - `adminLoginSchema`: `username` trim, chữ thường, độ dài 1–100; `password` độ dài 1–256.
  - type `AdminLoginInput`, `AdminTokenResponse { accessToken; expiresIn }`, `AdminMe { id; username; fullName; role: AdminRole; mustChangePassword }`.
  -- Story 1.5 dùng chung schema cho form.
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- thêm `@nestjs/jwt` 11.0.2, ghim chính xác. Bản 12 chỉ chạy ESM, api là CommonJS.
- [x] `apps/api/src/config/env.ts` (+ `env.spec.ts`), `main.spec.ts` (fixture) -- thêm ba biến:
  - `JWT_ACCESS_SECRET`: bắt buộc, ≥ 32 ký tự. Khi `NODE_ENV=production` thì từ chối đúng giá trị mẫu trong `.env.example`.
  - `JWT_ACCESS_TTL`: dạng `^\d+[smhd]$`, giá trị > 0, mặc định `15m`. Schema đổi ra số giây.
  - `REFRESH_TTL_DAYS`: số nguyên 1–365, mặc định 7.
  -- Mỗi biến có test cho trường hợp thiếu và sai.
- [x] `.env.example` -- thêm `JWT_ACCESS_SECRET=` với một giá trị chỉ dùng khi dev (≥ 32 ký tự), chú thích "đổi khi triển khai; production từ chối giá trị này". Thêm `# JWT_ACCESS_TTL=15m`, `# REFRESH_TTL_DAYS=7` -- giữ `pnpm dev` chạy được trên repo mới.
- [x] `apps/api/src/common/time/clock.ts` -- token `CLOCK`, interface `Clock { now(): Date }`, `systemClock`, và `ClockModule` (`@Global`) -- để e2e tua giờ.
- [x] `apps/api/src/common/http/client-ip.ts`, `common/throttle/ip-throttler.guard.ts` -- tách `clientIp(req)` -- một cách lấy IP cho throttler và khóa tạm.
- [x] `apps/api/src/common/auth/` -- thêm các phần sau:
  - `access-token.service.ts`: `sign(userId)` dùng `iat` từ clock; `verify(token)` với `algorithms:['HS256']` và `clockTimestamp`.
  - `admin-user.cache.ts` (+ spec): `get(id)` trả user, tải lại khi đã quá 30 000 ms theo clock; `invalidate(id)`.
  - `jwt-admin.guard.ts`: đọc `Bearer`, verify, lấy user qua cache. User không tồn tại thì 401; tắt hoặc đã xóa thì 403 `ACCOUNT_DISABLED`. Gắn `AdminMe` vào request.
  - `roles.guard.ts` (+ spec) và `roles.decorator.ts`: `@Roles(role: AdminRole, ...more: AdminRole[])`, bắt buộc ít nhất một vai trò ở mức type. Route không có `@Roles` thì mọi user đã đăng nhập đều qua. Danh sách vai trò rỗng (metadata `[]`) thì từ chối: 403 `FORBIDDEN`. Sai vai trò thì 403 `FORBIDDEN`; thiếu user thì 401.
  - `current-user.decorator.ts`.
  - `auth.module.ts` (`@Global`): `JwtModule.registerAsync` lấy secret từ `ENV`; export guard, cache, `AccessTokenService`.
  -- Kiến trúc mục 4 đặt các thành phần này ở `common/auth`.
- [x] `apps/api/src/modules/admin-auth/` -- thêm các phần sau:
  - `login-attempts.service.ts` (+ spec cho các dòng khóa tạm trong Matrix). Hằng số: 5 lần sai, cửa sổ 15 phút, khóa 15 phút. Có `isLocked`, `registerFailure`, `clear`. Khi Map vượt 10 000 khóa thì dọn các khóa đã hết hạn.
  - `refresh-tokens.service.ts`: `issue`, `rotate`, `revokeFamily` và `lockUserTokens(tx, adminUserId)` theo Design Notes. `lockUserTokens` là helper khóa advisory export ra, để Story 1.6 và 1.10 dùng lại khi thu hồi token của user.
  - `admin-auth.service.ts`: `login`.
  - `admin-auth.controller.ts`: `@Controller('admin/auth')`. `POST login` (200), `POST refresh` (200), `POST logout` (204, công khai). Logout xóa cookie trong `finally`, nên thu hồi lỗi (5xx) vẫn xóa cookie. `GET me` gắn `@UseGuards(JwtAdminGuard, RolesGuard)` và trả đúng năm trường của `AdminMe`.
  - `refresh-cookie.ts`, `dto/` (re-export từ shared), `admin-auth.module.ts`.
- [x] `apps/api/src/app.module.ts` -- đăng ký các module mới.
- [x] `apps/api/test/support/fake-clock.ts`, `create-test-app.ts`, `probe.module.ts`, `admin-users.ts` --
  - `FakeClock` có `advance(ms)`. `createTestApp({ clock })` override `CLOCK`.
  - Route thử `GET /api/test-probe/auth/admin-only` (`@Roles('ADMIN')`) và `/auth/any` (không có `@Roles`), cả hai trả `@CurrentUser()`.
  - Helper tạo `AdminUser` có mật khẩu đã băm.
- [x] `apps/api/test/admin-auth-login.e2e-spec.ts`, `admin-auth-refresh.e2e-spec.ts`, `admin-auth-session.e2e-spec.ts` -- phủ mọi dòng của Matrix và mọi Acceptance Criteria. IP A / B giả bằng `X-Forwarded-For`. Thêm test chạy song song, lặp vài vòng, mỗi vòng `Promise.all` một cặp:
  - logout và refresh bằng token còn hiệu lực;
  - logout và refresh bằng token vừa xoay (≤ 10 giây);
  - refresh dùng lại token đã xoay hơn 10 giây và refresh bằng token mới nhất của họ.

  Khi cả hai request xong, họ không còn token nào chưa thu hồi.
- [x] `docs/planning/architecture.md` -- sửa ba chỗ:
  - Mục 3: thêm dòng `@nestjs/jwt` 11.0.2 (Story 1.4) với lý do "12.x chỉ ESM".
  - Mục 11: thay "bằng bộ đếm trong bộ nhớ của throttler" bằng "bằng bộ đếm trong bộ nhớ của api (`LoginAttemptsService`)", nêu lý do: throttler không đọc hay xóa được bộ đếm.
  - Mục 12: ghi rằng production từ chối `JWT_ACCESS_SECRET` mẫu.

**Acceptance Criteria:**
- Given Admin seed, when gọi `POST /api/admin/auth/login` với username và mật khẩu đúng, then body có access token sống 15 phút (JWT `exp - iat = 900`), và cookie refresh có `Max-Age=604800; Path=/api/admin/auth; HttpOnly; Secure; SameSite=Strict`.
- Given một username tồn tại và một username không tồn tại, when đăng nhập với mật khẩu sai cho cả hai, then hai phản hồi cùng status, cùng `code` và cùng `message`.
- Given R1 vừa được xoay sang R2, when gọi refresh bằng R1 lúc clock +10 001 ms, then nhận 401 và refresh bằng R2 cũng nhận 401. Khi gọi bằng R1 lúc clock +9 s (trên một họ khác), then nhận 200 và R2 vẫn dùng được.
- Given `an` sai 5 lần từ IP A, when đăng nhập đúng từ A rồi từ B, then A nhận 423 `ACCOUNT_TEMP_LOCKED`, B nhận 200, `AdminUser.updatedAt` của `an` không đổi. Sau clock +15 phút thì A nhận 200.
- Given nhân viên đang giữ access token hợp lệ, when DB đổi `isActive=false` rồi clock +30 s, then request bằng token đó nhận 403 `ACCOUNT_DISABLED`. Đăng nhập của nhân viên tắt hoặc đã xóa, với mật khẩu đúng, nhận 403 `ACCOUNT_DISABLED`.
- Given người dùng đang đăng nhập, when gọi `GET /auth/me`, rồi `POST /auth/logout`, rồi refresh bằng token vừa đăng xuất, then `me` trả đúng và chỉ `{id, username, fullName, role, mustChangePassword}`, và refresh sau logout nhận 401.
- Given route thử `@Roles('ADMIN')` dùng `@CurrentUser()`, when gọi không token, bằng STAFF, bằng ADMIN, then lần lượt nhận 401, 403, 200, và body là `AdminMe` của người gọi.

## Implementation Notes

- Thư viện: chỉ thêm `@nestjs/jwt` 11.0.2 (ghim chính xác; kéo theo `jsonwebtoken` 9.0.3). Không thêm gì khác.
- `env.ts`:
  - Kiểm tra "production từ chối secret mẫu" là `refine` cấp object, gắn `path: ['JWT_ACCESS_SECRET']`. Có `when` để nó vẫn chạy khi biến khác sai, nên mọi lỗi được báo trong một lần (có test).
  - Giá trị mẫu là hằng `SAMPLE_JWT_ACCESS_SECRET`. `env.spec.ts` đọc `.env.example` bằng `util.parseEnv` để bảo đảm hai nơi khớp nhau.
  - `JWT_ACCESS_TTL` dùng `.prefault('15m')` để giá trị mặc định cũng đi qua bước đổi ra giây. Giá trị vượt số nguyên an toàn bị từ chối.
- JWT: payload `{ sub, iat, exp }`, đặt `exp = iat + TTL` trực tiếp (không dùng `expiresIn`), cả hai theo `CLOCK`. `verify` từ chối `sub` không phải UUID, để token lạ không làm Prisma lỗi 500 trên cột `@db.Uuid`. Scheme `Bearer` không phân biệt hoa thường (RFC 6750).
- `AdminUserCache`: dùng lại khi `now - loadedAt < 30 000 ms`, nên đúng mốc +30 s là đọc lại DB (khớp Matrix "clock +30 s thì bị chặn"). Không cache kết quả "không tìm thấy".
- `LoginAttemptsService`: cửa sổ trượt (lưu tối đa 5 mốc sai), không phải cửa sổ cố định tính từ lần sai đầu. Lần sai chỉ còn tính khi `now - t < 15 phút`. Đang khóa thì `registerFailure` không làm gì (không kéo dài khóa). Hết khóa thì đếm lại từ đầu. Khóa Map là `JSON.stringify([username, ip])` để username chứa ký tự phân cách không gây nhập nhằng. Có getter `size` để test việc dọn dẹp.
- `RefreshTokensService`:
  - Bản ghi mới đặt `createdAt` theo `CLOCK` (không dùng `now()` của DB).
  - Kiểm tra user khi refresh đọc thẳng DB (không qua cache 30 giây), vì refresh đã phải đọc DB.
  - Đã xác nhận Prisma 7 sinh một câu `UPDATE … WHERE id = $1 AND "revokedAt" IS NULL` cho `updateMany`, nên điều kiện được Postgres kiểm tra lại sau khi chờ khóa dòng.
  - Đã đo tạm (thêm log rồi gỡ) trên test đồng thời: 4/5 vòng đi nhánh `count = 0` (chờ khóa dòng rồi đọc lại), 1/5 vòng thấy token đã thu hồi ngay. Cả hai nhánh đều được phủ.
  - Log warn khi dùng lại: `{ adminUserId, familyId }`, context `RefreshTokensService`, có `requestId`. Không có token hay hash (e2e kiểm tra toàn bộ log).
- Controller: refresh chỉ xóa cookie khi lỗi là `AppException` 401 / 403. Lỗi 5xx (ví dụ DB tạm lỗi) giữ cookie, để người dùng không bị đăng xuất oan. Logout luôn xóa cookie. `userAgent` lưu tối đa 512 ký tự. `ip` lưu bằng `clientIp(req)` (đã chuẩn hóa, IPv6 theo subnet /64).
- Tìm user khi đăng nhập dùng một truy vấn `orderBy: { deletedAt: { sort: 'desc', nulls: 'first' } }`: bản ghi chưa xóa trước, rồi bản ghi xóa gần nhất.
- Hash giả cho username không tồn tại được tạo một lần trong `onModuleInit` (không chặn khởi động).
- Test support:
  - Tách `CaptureStream` / `waitForLine` từ `logging.e2e-spec.ts` sang `test/support/capture-stream.ts` để e2e refresh dùng lại (hành vi không đổi).
  - Thêm `test/support/admin-auth.ts` (đọc `Set-Cookie`, giải mã JWT).
  - Mỗi file e2e gọi `app.listen(0)` trước, để `Promise.all` của supertest không mở cổng hai lần.
- Ngoài danh sách test của plan: unit test `access-token.service.spec.ts`, `client-ip.spec.ts`; e2e thêm mốc đúng 10 000 ms vẫn ân hạn, 403 trong cửa sổ ân hạn, logout thu hồi cả token vừa xoay, chọn bản ghi đã xóa gần nhất, token hợp lệ của user không tồn tại.
- `docs/planning/architecture.md`:
  - Mục 3: thêm dòng `@nestjs/jwt`.
  - Mục 11: thay đoạn bộ đếm theo plan. Đổi luôn đầu dòng "`@nestjs/throttler`: admin login 5 lần…" thành "Admin login: sai 5 lần / 15 phút…", vì khóa tạm không còn nằm ở throttler.
  - Mục 12: thêm đoạn về `JWT_ACCESS_SECRET` mẫu, dạng `JWT_ACCESS_TTL` và khoảng của `REFRESH_TTL_DAYS`.
- Hạn chế đã biết (chưa sửa, ghi lại để PO cân nhắc):
  - Phát hiện dùng lại (thu hồi cả họ) chạy đồng thời với một lần xoay hợp lệ trong cùng họ có thể để sót token vừa tạo. `UPDATE` của `revokeFamily` không thấy dòng do transaction kia chèn sau thời điểm chụp dữ liệu. Cửa sổ rất hẹp (hai request cùng họ trong cùng vài ms). Muốn đóng hẳn thì dùng advisory lock theo `familyId`.
  - Khóa tạm kiểm tra trước khi verify mật khẩu (Argon2 bất đồng bộ). Nhiều request sai gửi song song có thể cùng lọt qua trước khi bộ đếm chạm 5. Throttler 300 request / phút / IP vẫn giới hạn tổng số.
- Việc cho phiên chính: ghi chú vào ticket 1.6 và 1.10 (`tickets.py note`) rằng đổi mật khẩu, tắt / xóa / reset nhân viên phải gọi `AdminUserCache.invalidate(id)` (Design Notes, mục "Cache 30 giây").
- Kết quả kiểm thử:
  - `pnpm install --frozen-lockfile`: khớp lockfile. `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: xanh (shared 18 test / 3 file; api 143 test / 14 suite; admin 2 / 2).
  - `pnpm --filter api test:e2e`: xanh hai lần liên tiếp (111 test / 14 suite). `pnpm --filter api test:e2e -- admin-auth`: xanh (43 test / 3 suite).
  - Kiểm thử đột biến (sửa tạm rồi khôi phục), mỗi trường hợp đều làm e2e đỏ:
    - đổi `<=` thành `<` ở mốc ân hạn;
    - bỏ điều kiện "họ còn token sống";
    - bỏ kiểm tra user ở nhánh xoay;
    - đổi `<` thành `<=` ở TTL cache;
    - bỏ `clockTimestamp`;
    - bỏ kiểm tra `deletedAt` khi đăng nhập;
    - bỏ xóa cookie khi refresh lỗi;
    - bỏ kiểm tra hết hạn.
  - Kiểm tra thủ công với giờ thật:
    - Chạy `pnpm build`, rồi chạy `pnpm --filter api start` (cổng 3999, DB `postgres-test`, biến môi trường truyền qua shell, không tạo `.env`).
    - Login trả 200 với `{accessToken, expiresIn: 900}` và cookie `Max-Age=604800; Path=/api/admin/auth; HttpOnly; Secure; SameSite=Strict`. `me` trả 200, đúng năm trường.
    - Refresh R1 trả 200, nhận R2. Chờ 11 giây: refresh R1 trả 401 và xóa cookie, refresh R2 cũng trả 401. Log có hai dòng warn chứa `adminUserId` và `familyId`.
    - `prisma migrate reset` bị Prisma chặn khi AI chạy, nên Admin thử được thêm trực tiếp vào DB e2e (DB này bị xóa ở mỗi lần chạy e2e).
    - Đã dừng tiến trình api.
  - `NODE_ENV=production` với `JWT_ACCESS_SECRET` mẫu: `node dist/main.js` trả exit 1 và nêu đúng biến, không in giá trị.
  - `git status`: không có `.env`, `dist/`, `apps/api/src/generated/`.
- (Phiên chính) Đã ghi chú vào ticket 1.6 và 1.10 bằng `tickets.py note`: đổi mật khẩu, tắt / xóa / đổi vai trò / reset nhân viên phải gọi `AdminUserCache.invalidate(id)`; ticket 1.10 thêm việc thu hồi refresh token của nhân viên.
- (Phiên chính) **Các ghi chú ở trên thuộc lượt 1, code của lượt này đã bị hoàn tác** sau review (bad_plan, xem Plan Change Log). Lượt 2 ghi tiếp bên dưới.
- **Lượt 2:**
  - Áp lại `story-1-4-attempt-1.patch` lên `baseline_revision` (áp sạch), rồi chỉ sửa ba điểm của Plan Change Log. Các phần KEEP giữ nguyên.
  - `refresh-tokens.service.ts`:
    - Export hàm `lockUserTokens(tx, adminUserId)` (`$executeRaw` `pg_advisory_xact_lock(REFRESH_TOKEN_LOCK_NS::int4, hashtext(adminUserId))`, `REFRESH_TOKEN_LOCK_NS = 0x5246544B`). Hàm độc lập, không cần DI, để Story 1.6 và 1.10 import thẳng.
    - `rotate`: đọc dòng ngoài khóa (401 nếu không thấy / hết hạn), rồi một transaction: khóa, đọc lại `revokedAt`, quyết định theo Design Notes, trả `issued` / `reused` / `disabled`. Log warn và ném 401 / 403 sau khi commit.
    - Nhánh chưa thu hồi vẫn dùng `updateMany … revokedAt: null`. Nếu ra 0 dòng (chỉ xảy ra khi CLI `reset-admin-password` thu hồi mà không lấy khóa) thì xử lý như dùng lại: thu hồi họ, 401.
    - `revokeFamily(adminUserId, familyId)` (logout) mở transaction, khóa rồi thu hồi. Thu hồi khi dùng lại hoặc user bị tắt chạy trong transaction của `rotate`.
    - Hạn chế đã biết thứ nhất của lượt 1 (thu hồi họ chạy cùng lúc với một lần xoay để sót token) đã được đóng bằng khóa này.
  - Controller: logout xóa cookie trong `finally`.
  - `@Roles(role, ...more)` bắt buộc ít nhất một vai trò. `RolesGuard` chỉ cho qua khi không có metadata; `[]` thì 403 `FORBIDDEN`, kể cả khi class có `@Roles`.
  - Test thêm:
    - `roles.guard.spec.ts`: `emptyList` đổi sang 403; thêm case `[]` ở method dưới `@Roles(STAFF)` ở class; thêm `@ts-expect-error` cho `Roles()` (typecheck bắt).
    - e2e refresh: ba test đua, mỗi test 5 vòng `Promise.all`. Request xoay chạy trước, bước `issue` của nó bị làm chậm 100 ms (spy), request còn lại bắt đầu sau 30 ms để rơi vào khe giữa thu hồi và commit. Sau mỗi vòng, họ không còn token chưa thu hồi.
    - e2e session: logout lỗi 5xx (spy `revokeFamily` ném lỗi) vẫn xóa cookie.
    - Không thêm thư viện.
  - Kết quả kiểm thử:
    - `pnpm install --frozen-lockfile`: khớp lockfile. `pnpm lint`, `pnpm typecheck`: xanh.
    - `pnpm test`: xanh (shared 18 / 3 file; api 145 / 14 suite; admin 2 / 2).
    - `pnpm --filter api test:e2e`: xanh hai lần liên tiếp trên code cuối (115 test / 14 suite). `pnpm --filter api test:e2e -- admin-auth`: xanh (47 test / 3 suite).
    - Kiểm thử đột biến (sửa tạm rồi khôi phục):
      - `lockUserTokens` thành no-op: ba test đua và test refresh đồng thời cũ đều đỏ (hai lần chạy).
      - Bỏ khóa riêng ở logout: hai test đua có logout đỏ.
      - Bỏ `finally` ở logout: test logout 5xx đỏ.
      - Khôi phục `roles.length === 0` cho qua: unit test fail-closed đỏ.
      - Không có khe trễ (lần thử đầu, `Promise.all` cùng lúc): ba test đua vẫn xanh khi thiếu khóa, vì request còn lại luôn thắng. Vì vậy test dùng khe trễ như trên.
    - Kiểm tra thủ công với giờ thật:
      - `pnpm build`, `node dist/main.js` cổng 3999, DB `postgres-test`, biến môi trường qua shell, không tạo `.env`. Admin thử thêm thẳng vào DB e2e.
      - Login 200 `{accessToken, expiresIn: 900}`, cookie `Max-Age=604800; Path=/api/admin/auth; HttpOnly; Secure; SameSite=Strict`. `me` đúng năm trường.
      - Refresh R1 → R2. Chờ 11 giây: R1 401 và xóa cookie, R2 401. Logout 204 và xóa cookie, refresh sau đó 401.
      - 10 vòng logout song song refresh bằng giờ thật: 0 phiên sống sót.
      - Log warn có `adminUserId`, `familyId`, `requestId`, context `RefreshTokensService`. Log không chứa token hay hash.
      - Đã dừng tiến trình api.
    - `NODE_ENV=production` với `JWT_ACCESS_SECRET` mẫu: `node dist/main.js` exit 1, nêu đúng biến, không in giá trị.
    - `git status`: không có `.env`. `dist/` và `apps/api/src/generated/` bị ignore.
  - Giới hạn còn lại (Design Notes): CLI `reset-admin-password` thu hồi token bằng `updateMany` mà không lấy `lockUserTokens`. Một lần xoay chạy đúng lúc đó vẫn có thể để lại một token mới. Không sửa ở story này vì Code Map ghi CLI là "Không sửa".
  - Hạn chế đã biết thứ hai của lượt 1 vẫn còn: các request sai mật khẩu gửi song song có thể cùng lọt qua bước kiểm tra khóa tạm.
- (Phiên chính, sau review vòng 2) Ghi chú cho ticket 1.6 và 1.10 đã được viết lại, thay các ghi chú lượt 1 (xem Review Triage Log 2026-12-07). Nội dung: `AdminUserCache.invalidate`; thu hồi token theo user trong transaction có `lockUserTokens`; login không lấy khóa này.

## Plan Change Log

### 2026-12-05 — Lượt review 1 → làm lại (bad_plan)

**Phát hiện gây ra việc sửa:** `rotate()` (nhánh ân hạn) và logout không được xếp hàng với nhau.
- Nhánh ân hạn chạy `familyHasLiveToken` → `assertUserActive` → `issue` ngoài transaction. Một `revokeFamily` (do logout, do phát hiện dùng lại, hoặc do user bị tắt) commit chen vào giữa thì token mới vẫn được chèn với `revokedAt = null` vào một họ vừa bị thu hồi hết.
- `UPDATE … WHERE familyId` của logout cũng không thấy token do transaction xoay song song chèn sau thời điểm chụp dữ liệu.
- Hậu quả: phiên sống sót sau logout, trái dòng Matrix "logout: mọi token của họ bị thu hồi".

**Đã sửa trong plan (ngoài `<intent-contract>`):**
- Design Notes: thêm mục "Xếp hàng theo user (khóa advisory)" và viết lại "Xoay refresh token": khóa theo user, đọc lại trong khóa, transaction trả kết quả rồi mới ném lỗi. Thêm mục "Logout", "`@Roles`" và "Giới hạn còn lại".
- Tasks:
  - `refresh-tokens.service.ts` có thêm `lockUserTokens`.
  - Controller xóa cookie logout trong `finally`.
  - `@Roles` bắt buộc ít nhất một vai trò; danh sách rỗng thì 403.
  - Thêm e2e chạy song song: logout với refresh, dùng lại với xoay.
- Hai phát hiện `low` của lượt review (logout không xóa cookie khi lỗi, `@Roles()` rỗng cho qua) được đưa luôn vào plan, vì code được làm lại.

**Trạng thái lỗi đã tránh:** token còn sống trong một họ đã bị thu hồi hết. Cookie logout còn sống khi DB lỗi. `@Roles()` rỗng mở route ADMIN cho STAFF.

**KEEP (lượt 1 làm tốt, phải giữ khi làm lại):**
- Diff của lượt 1 lưu ở `/private/tmp/claude-501/s/106508995335/scratchpad/story-1-4-attempt-1.patch` (ngoài repo, áp được bằng `git apply` lên `baseline_revision`). Nên áp lại diff đó rồi chỉ sửa ba điểm trên, thay vì viết lại từ đầu.
- Các phần giữ nguyên:
  - Env, `.env.example` (`SAMPLE_JWT_ACCESS_SECRET`, test đối chiếu với `.env.example`, `.prefault('15m')`).
  - Mã lỗi, schema shared.
  - `CLOCK`, `clientIp`.
  - `AccessTokenService` (`exp = iat + TTL`, kiểm `sub` là UUID, `Bearer` không phân biệt hoa thường).
  - `AdminUserCache` (`< 30 000 ms`, không cache kết quả không tìm thấy).
  - `JwtAdminGuard`.
  - `LoginAttemptsService` (cửa sổ trượt, khóa Map bằng JSON, dọn khi vượt 10 000).
  - Hash giả tạo trong `onModuleInit`.
  - Tìm user bằng `orderBy deletedAt nulls first`.
  - `refresh-cookie.ts`.
  - Refresh chỉ xóa cookie khi lỗi `AppException` 401 / 403.
  - Toàn bộ test support (`FakeClock`, `admin-users`, `admin-auth`, `capture-stream`, `app.listen(0)`).
  - 43 test e2e và mọi unit spec. Riêng case `emptyList` của `roles.guard.spec.ts` đổi kỳ vọng sang 403.
  - Ba chỗ sửa `architecture.md`.

## Review Triage Log

### 2026-12-05 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[bad_plan]` Nhánh ân hạn của `rotate()` kiểm tra rồi ghi ngoài transaction. Logout, phát hiện dùng lại hay tắt user chạy song song có thể để lại token còn sống trong họ đã bị thu hồi. Logout chạy song song với một lần xoay cũng bỏ sót token mới vì `UPDATE` chụp dữ liệu từ đầu câu lệnh.
    - Đã xác minh ở `refresh-tokens.service.ts:120-123`: SELECT, SELECT rồi INSERT, không có khóa. Ở `admin-auth.service.ts:81` logout gọi `revokeFamily` mà không xếp hàng.
    - Đã sửa plan: khóa advisory theo user (`lockUserTokens`), đọc lại trong khóa, transaction trả kết quả rồi mới ném lỗi, thêm e2e chạy song song (Plan Change Log 2026-12-05). Code đã hoàn tác để làm lại.
  - `[low]` `[patch]` Logout không xóa cookie khi bước thu hồi ném lỗi, vì `clearRefreshCookie` nằm sau `await` (`admin-auth.controller.ts:91-92`).
    - Việc vá bị gác lại vì code làm lại theo bad_plan. Đã ghi vào Tasks: xóa cookie trong `finally`.
  - `[low]` `[patch]` `@Roles()` rỗng cho mọi vai trò qua và ghi đè `@Roles` cấp class, vì `roles.guard.ts:26` có `roles.length === 0` và `getAllAndOverride` trả `[]`.
    - Lỗi chỉ xảy ra khi dev viết `@Roles()` rỗng. Sửa chỉ cần xóa điều kiện đó.
    - Việc vá bị gác lại vì code làm lại theo bad_plan. Đã ghi vào Tasks: `@Roles` bắt buộc ít nhất một vai trò, danh sách rỗng thì 403.

### 2026-12-07 — Review pass (vòng 2, sau khi làm lại)
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` `AdminUserCache.get()` đọc DB rồi mới `set`. Một `invalidate(id)` chạy trong lúc chờ đọc thì bản cũ vẫn bị ghi lại vào cache (`admin-user.cache.ts`).
    - Đã xác minh: không có số thế hệ.
    - Lý do bỏ qua: TCCN "≤ 30 giây" vẫn đạt. Muốn hỏng phải có một request đang đọc DB đúng lúc Admin tắt nhân viên, rất hiếm. Sửa cần thêm cơ chế đếm phiên bản, không phải sửa trực tiếp.
    - Ghi vào rủi ro còn lại.
  - `[low]` `[reject]` Login cấp token ngoài `lockUserTokens`. Khi Story 1.6 hay 1.10 thu hồi token theo user, một lần login đang chạy song song (đã qua `verifyPassword` bằng mật khẩu cũ) vẫn có thể tạo họ mới (`admin-auth.service.ts:65`).
    - Đã xác minh.
    - Lý do bỏ qua: story này không thu hồi theo user, ngoài CLI vốn không thuộc phạm vi sửa. Tình huống cần login và đổi mật khẩu cùng lúc trong vài chục ms. Sửa cần thêm khóa và kiểm tra lại mật khẩu trong login.
    - Đã chuyển thành ghi chú cho ticket 1.6 và 1.10 (dòng dưới).
  - `[low]` `[patch]` Ghi chú phiên chính thêm vào ticket 1.10 hướng dẫn sai: `RefreshTokensService.revokeFamily` chỉ thu hồi một họ và service không được export; `updateMany` không lấy khóa thì mở lại lỗi chạy song song. Ghi chú ticket 1.6 thiếu `lockUserTokens`, dù Story 1.6 TCCN 1 có thu hồi refresh token.
    - Đã sửa: hoàn tác hai file ticket về HEAD (bỏ các ghi chú chưa commit của phiên chính), rồi ghi lại mỗi ticket một ghi chú đúng bằng `tickets.py note`. Ghi chú mới nêu `AdminUserCache.invalidate`, giao dịch `lockUserTokens` + `updateMany` theo `adminUserId`, và việc login không lấy khóa.
    - Phiên chính tự vá vì subagent triển khai không được ghi vào file ticket. Không đổi code.
    - Sau khi vá đã chạy lại lint, typecheck, test, e2e hai lần và nhóm admin-auth: tất cả xanh.

## Design Notes

**Xếp hàng theo user (khóa advisory):** mọi thao tác ghi lên refresh token của một user chạy trong một transaction tương tác. Việc đầu tiên của transaction là gọi `lockUserTokens(tx, adminUserId)`. Các thao tác đó là:
- `rotate`, mọi nhánh;
- logout;
- thu hồi khi phát hiện dùng lại;
- thu hồi khi user bị tắt.

Login tạo họ mới nên không cần khóa.

Chi tiết `lockUserTokens`:
- Chạy `tx.$executeRaw\`SELECT pg_advisory_xact_lock(${REFRESH_TOKEN_LOCK_NS}::int4, hashtext(${adminUserId}))\``, trong đó `REFRESH_TOKEN_LOCK_NS` là hằng số int4 riêng của refresh token, để không đụng khóa advisory của tính năng khác.
- Dùng `$executeRaw`, không dùng `$queryRaw`: hàm trả kiểu `void`.
- Khóa tự nhả khi transaction kết thúc.

Lý do cần khóa: `UPDATE … WHERE familyId` chụp dữ liệu từ đầu câu lệnh, nên không thấy dòng do một transaction song song chèn sau đó. Các bước kiểm tra rồi ghi nằm ngoài transaction cũng có thể bị chen giữa. Ví dụ: logout ở tab A, đúng lúc tab B refresh. Khi xếp hàng theo user, không token nào sống sót sau khi cả họ bị thu hồi.

**Xoay refresh token (`refresh-tokens.service.ts`):**
1. Đọc dòng theo `sha256(cookie)` (ngoài khóa) để biết `adminUserId`. Không thấy, hoặc `expiresAt <= now`: trả 401.
2. Mở transaction, `lockUserTokens`, rồi **đọc lại** dòng đó trong khóa và quyết định:
   - `revokedAt` null: kiểm tra user, thu hồi dòng, tạo token mới cùng `familyId`.
   - Đã thu hồi, `now - revokedAt <= 10 000 ms`, **và** họ còn ít nhất một token chưa thu hồi, chưa hết hạn: ân hạn. Kiểm tra user rồi cấp token mới cùng họ, không thu hồi gì.
   - Còn lại: thu hồi cả họ.
   - Cách này phân biệt được ba trường hợp mà không cần thêm cột:
     - token bị xoay: họ còn token sống;
     - logout hay phát hiện dùng lại: cả họ đã bị thu hồi;
     - CLI reset mật khẩu: mọi token của user đã bị thu hồi.
3. Mọi nhánh cấp token đều kiểm tra user trước. User tắt hoặc đã xóa thì thu hồi họ.
4. **Không ném `AppException` trong transaction**, vì ném thì rollback, mất luôn bước thu hồi. Transaction trả về kết quả (`issued` kèm token, `reused`, `disabled`). Sau khi commit mới log `warn` (với `reused`) và ném 401 / 403.

**Logout:**
- Đọc dòng theo hash để biết `adminUserId`, `familyId`.
- Mở transaction, `lockUserTokens`, rồi thu hồi cả họ.
- Controller xóa cookie trong `finally`.

**`@Roles`:** danh sách rỗng là cấu hình sai, nên từ chối (fail closed) thay vì cho qua. `@Roles()` ở method không được mở rộng quyền mà `@Roles(...)` ở class đã giới hạn.

**Giới hạn còn lại:** CLI `reset-admin-password` (Story 1.2, không sửa ở đây) thu hồi token bằng `updateMany` mà không lấy khóa. Ghi vào Auto Run Result. Story 1.10 dùng `lockUserTokens` khi thu hồi token của nhân viên.

**Đăng nhập:** thứ tự kiểm tra là:
1. Khóa tạm. Đang khóa thì trả 423, không kiểm tra mật khẩu, không đếm thêm.
2. Tìm user: ưu tiên user chưa xóa, không có thì lấy user đã xóa có `deletedAt` mới nhất.
3. Kiểm tra mật khẩu. Sai thì `registerFailure` và trả 401.
4. Kiểm tra `isActive` / `deletedAt`. Bị tắt thì trả 403, không đếm sai và không xóa bộ đếm.
5. `clear`, rồi cấp token với `familyId = randomUUID()`.

Lần sai thứ 1–5 trả 401; từ lần thứ 6 mới trả 423.

**Cache 30 giây:** để Story 1.6 (đổi mật khẩu) và Story 1.10 (tắt, xóa, reset nhân viên) có hiệu lực ngay, hai story đó gọi `AdminUserCache.invalidate(id)`. Phiên chính ghi chú việc này vào ticket 1.6 và 1.10 bằng `tickets.py note`.

**Không audit đăng nhập:** login, refresh và logout chỉ tạo hoặc thu hồi phiên, không đổi dữ liệu nghiệp vụ. C1 của epic cũng không liệt kê. Story 1.8 không cần làm gì thêm cho story này.

**JWT:** payload chỉ có `sub` (cùng `iat`, `exp`). Vai trò và trạng thái luôn đọc từ cache DB, nên đổi vai trò hay tắt tài khoản có hiệu lực trong tối đa 30 giây.

## Verification

**Commands:**
- `pnpm install && pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh cả ba package, gồm các spec mới (`login-attempts`, `admin-user.cache`, `roles.guard`, `env`, `admin-auth` của shared).
- `pnpm db:up && pnpm --filter api test:e2e` -- expected: xanh, gồm ba file `admin-auth-*` và mọi suite cũ. Chạy hai lần liên tiếp vẫn xanh.
- `pnpm --filter api test:e2e -- admin-auth` -- expected: ba file chạy riêng vẫn xanh.

**Manual checks (if no CLI):**
- Kiểm tra bằng curl với giờ thật (Notes của ticket, risk high):
  - `pnpm build`, seed Admin, chạy `pnpm --filter api start` trong process group riêng.
  - Login, rồi refresh bằng R1 để lấy R2.
  - Chờ 11 giây, refresh bằng R1: nhận 401. Refresh bằng R2: cũng nhận 401.
  - Xong thì kill process group, xóa `.env` nếu do bước này tạo ra, chạy `pnpm db:down`.
- `git status`: không có `.env`, `dist/`, `apps/api/src/generated/`.

## Auto Run Result

Status: built

**Tóm tắt:**
- API đăng nhập web admin (`/api/admin/auth`):
  - `login` trả access token JWT HS256 sống 15 phút trong body, và đặt refresh token 7 ngày vào cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/admin/auth`.
  - `refresh` xoay vòng token theo `familyId`, có cửa sổ ân hạn 10 giây. Dùng lại token quá 10 giây thì thu hồi cả họ và trả 401.
  - `logout` thu hồi cả họ và luôn xóa cookie.
  - `me` trả đúng năm trường.
- Khóa tạm 15 phút sau 5 lần sai, đếm theo username + IP trong bộ nhớ, không ghi lên `AdminUser`. Username không tồn tại cũng cho cùng phản hồi.
- Tài khoản bị tắt hoặc đã xóa nhận 403 `ACCOUNT_DISABLED`, cả khi đăng nhập lẫn khi đang giữ access token. Với token còn hạn, `JwtAdminGuard` đọc trạng thái qua cache 30 giây.
- Có `RolesGuard`, `@Roles(...)` (bắt buộc ít nhất một vai trò; danh sách rỗng thì 403) và `@CurrentUser()`.
- Mọi thao tác ghi lên refresh token của một user được xếp hàng bằng khóa advisory (`lockUserTokens`), nên logout hay phát hiện dùng lại chạy song song với refresh không để sót token còn sống.
- Mọi mốc thời gian lấy từ `CLOCK` inject được, nên e2e tua giờ được.

**File thay đổi:**
- `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+ spec): 3 mã lỗi mới kèm thông điệp UX 3.1.
- `packages/shared/src/schemas/admin-auth.ts` (+ spec), `index.ts`: `adminLoginSchema`, `AdminLoginInput`, `AdminTokenResponse`, `AdminMe`.
- `apps/api/package.json`, `pnpm-lock.yaml`: `@nestjs/jwt` 11.0.2.
- `apps/api/src/config/env.ts` (+ spec), `main.spec.ts`: `JWT_ACCESS_SECRET` (production từ chối giá trị mẫu), `JWT_ACCESS_TTL` (đổi ra giây), `REFRESH_TTL_DAYS`.
- `.env.example`: secret dùng khi dev và hai biến TTL.
- `apps/api/src/common/time/clock.ts`: `CLOCK`, `ClockModule`.
- `apps/api/src/common/http/client-ip.ts` (+ spec), `common/throttle/ip-throttler.guard.ts`: cách lấy IP dùng chung cho throttler và khóa tạm.
- `apps/api/src/common/auth/*`: `AccessTokenService`, `AdminUserCache`, `JwtAdminGuard`, `RolesGuard`, `@Roles`, `@CurrentUser`, `AuthModule` (toàn cục), kèm spec.
- `apps/api/src/modules/admin-auth/*`: controller, `AdminAuthService`, `RefreshTokensService` (cùng `lockUserTokens`), `LoginAttemptsService` (+ spec), cookie, DTO, module.
- `apps/api/src/app.module.ts`: đăng ký `ClockModule`, `AuthModule`, `AdminAuthModule`.
- `apps/api/test/admin-auth-{login,refresh,session}.e2e-spec.ts`: 47 test e2e.
- `apps/api/test/support/*`:
  - mới: `fake-clock`, `admin-users`, `admin-auth`, `capture-stream` (tách từ `logging.e2e-spec.ts`);
  - sửa: `create-test-app` thêm tùy chọn `clock`, `probe.module` thêm route thử có guard.
- `docs/planning/architecture.md`:
  - mục 3: thêm dòng `@nestjs/jwt`;
  - mục 11: khóa tạm dùng `LoginAttemptsService`, không dùng storage của throttler;
  - mục 12: ghi chú về các biến JWT.
- Ticket 1.6 và 1.10: mỗi ticket một ghi chú (`tickets.py note`) về `AdminUserCache.invalidate` và `lockUserTokens`.

**Review (quick, 2 vòng; `review_loop_iteration` = 1):**
- **Vòng 1:** 3 phát hiện.
  - `medium` `bad_plan`: refresh và logout không được xếp hàng, nên có thể để sót token còn sống sau logout. Đã sửa plan (khóa advisory theo user), hoàn tác code và làm lại.
  - Hai phát hiện `low` được đưa vào plan và đã sửa ở lần làm lại:
    - logout không xóa cookie khi bước thu hồi lỗi;
    - `@Roles()` với danh sách rỗng cho mọi vai trò qua.
- **Vòng 2:** 3 phát hiện `low`. Vá 1, hoãn 0, bỏ qua 2.
  - Đã vá: ghi chú cho ticket 1.6 và 1.10 hướng dẫn sai cách thu hồi token. Đã viết lại.
  - Bỏ qua:
    - Cache có thể ghi lại bản cũ ngay sau `invalidate`. Hiếm gặp, TCCN ≤ 30 giây vẫn đạt, sửa phải thêm cơ chế đếm phiên bản.
    - Login không lấy `lockUserTokens`. Story này không thu hồi token theo user; đã chuyển thành ghi chú cho Story 1.6 và 1.10.

**Follow-up review:** `false`. Số mục đã vá ở vòng 2: high 0, medium 0, low 1.

**Kiểm chứng** (phiên chính, trên code cuối; Node 24.9.0, Postgres 18):
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 18, api 145 trong 14 suite, admin 2).
- `pnpm --filter api test:e2e`: xanh hai lần liên tiếp (14 suite, 115 test). Chạy riêng nhóm `admin-auth`: 47 test xanh.
- Mỗi dòng của Matrix có test đã chạy và đạt (`--json`: 115 passed, 0 failed, 0 pending).
- Kiểm tra bằng curl với giờ thật (bản build, cổng 3998, DB `postgres-test`, không tạo `.env`):
  - Login trả 200, `expiresIn` 900, cookie đủ thuộc tính.
  - Refresh R1 trả 200 và cấp R2.
  - Chờ 11 giây, refresh bằng R1: 401. Refresh bằng R2: cũng 401.
  - Log có 2 dòng warn. Đã dừng api.
- Subagent đã kiểm thử đột biến: bỏ khóa, bỏ `finally`, hay cho danh sách vai trò rỗng đi qua đều làm test đỏ.

**Rủi ro còn lại:**
- CLI `reset-admin-password` (Story 1.2) thu hồi token mà không lấy `lockUserTokens`. Nếu một lần xoay token chạy đúng lúc đó, có thể còn sót một token mới.
- Login không lấy `lockUserTokens`. Khi Story 1.6 đổi mật khẩu, một lần login bằng mật khẩu cũ chạy song song vẫn có thể tạo phiên mới. Đã ghi chú vào ticket 1.6 và 1.10.
- Nếu `AdminUserCache.invalidate` chạy đúng lúc một lần đọc DB chưa xong, bản cũ vẫn bị ghi lại vào cache, tối đa 30 giây.
- Nhiều request sai mật khẩu gửi song song có thể cùng lọt qua bước kiểm tra khóa tạm (Argon2 chạy bất đồng bộ). Throttler 300 request / phút / IP vẫn giới hạn tổng số.
- Ba test chạy song song dựa vào độ trễ giả (100 ms và 30 ms). Trên CI rất chậm, chúng vẫn xanh nhưng có thể không còn bắt được lỗi thiếu khóa.
- Khóa tạm và cache nằm trong bộ nhớ của api: giả định chạy một instance (architecture mục 1).
- Cookie `Secure` trên `http://localhost`: Chrome và Firefox chấp nhận. Story 1.5 cần thử lại với trình duyệt thật.
