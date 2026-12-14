---
title: 'Story 7.2: Gia cố bảo mật'
type: feature
ticket: '2'
created: '2026-12-14'
status: built
baseline_revision: 'f45010c760063567ac9984751f95045a6e820070'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/tickets/story-gia-co-bao-mat.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có lớp kiểm thử bảo mật phủ mọi route (32 route chưa có dòng ma trận phạm vi, chưa có actor chưa đăng nhập), đầu vào sai vẫn gây 500 (năm 0000), chưa có Caddy/CSP, `pnpm audit` còn 2 lỗ hổng high, và ba việc bảo mật treo của Epic 1 (mật khẩu SMTP khi đổi máy chủ, link đặt lại cũ, ADMIN nhận link quên mật khẩu) chưa xử lý.

**Approach:** Thêm bộ test bảo mật e2e (liệt kê route từ router Express, quét đầu vào sai, production, SQL injection, upload, refresh, log, đồng thời), sửa chỗ test lộ ra, xử lý ba việc treo theo phương án ở Notes của story, tạo `docker/Caddyfile` và một lệnh kiểm tra Caddy thật trong Docker. TCCN 1–14 đầy đủ ở story file trong `context`.

## Boundaries & Constraints

**Always:**
- Mọi lỗi theo `{ error: { code, message, details } }`; mã mới (nếu có) ở `packages/shared` với `message` tiếng Việt; test chạy đúng `TZ=UTC`.
- id sai dạng ở path vẫn trả 404 như hiện nay (không đổi mã lỗi), nhưng kiểm bằng schema Zod của `packages/shared`.
- Ba thay đổi hành vi được phép: TCCN 11 (SMTP phương án a), TCCN 12 (vô hiệu link cũ, phương án a), TCCN 13 (chỉ STAFF nhận link, phương án b). Sửa lỗi 500 do đầu vào sai thành 400 là sửa lỗi, không phải đổi hành vi.
- Giá trị bí mật trong test là chuỗi giả sinh trong test; không commit `.env`, khóa, ảnh biên lai, file log.
- E2E chỉ dùng `license_test` trên `postgres-test` (5433), dữ liệu nhỏ (RAM disk 985 MB); không bao giờ dùng Postgres dev (5432).

**Never:**
- Không đổi: ngoại lệ 10 giây của refresh token; khóa đăng nhập theo username + IP; cookie refresh; CORS chỉ `ADMIN_ORIGIN`; envelope và bảng mã Client API; quyền, phạm vi, mã lỗi của endpoint ngoài TCCN 11–13 (chỗ lệch không phải lỗi bảo mật thì ghi Dev Notes cho PO).
- Không thêm migration; không thêm thư viện npm (chỉ `overrides` để vá lỗ hổng); image Docker chỉ `caddy` và `curlimages/curl` (ghim tag).
- Không làm Dockerfile, `docker-compose.yml` production, TLS domain thật, HSTS, sao lưu, `docs/VAN-HANH.md` (Story 7.3); không viết `docs/NGHIEM-THU.md` (Story 7.4); không đụng repo app desktop (`../src_code*`): việc của app (ví dụ token `backend-ready`) ghi Dev Notes.
- Không ẩn `ip`, `userAgent` khỏi `GET /customers/:id/audit` (chờ PO, chỉ ghi kết luận).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| SMTP đổi host/user giữ `••••` | đã lưu pass; PUT host hoặc user khác, `pass: "••••"` | 400 `VALIDATION_ERROR`, `details.fields` có `pass` với `SMTP_PASSWORD_REENTER_MESSAGE`; cấu hình, nhật ký không đổi | chưa lưu pass (`''`) thì không chặn |
| SMTP chỉ đổi port/from | `pass: "••••"` | 200, giữ mật khẩu cũ | — |
| Link đặt lại cũ | S có link chưa dùng; S tự đổi mật khẩu / ADMIN reset / đổi email / tắt / xóa mềm / CLI | `POST /auth/reset-password` link cũ: 400 `RESET_TOKEN_INVALID`, mật khẩu không đổi | link mới sau thao tác dùng được |
| Quên mật khẩu ADMIN | username ADMIN có email | 204 như STAFF; không email, không `PasswordResetToken` | — |
| Đăng nhập admin sai song song | 10 request sai cùng username + IP cùng lúc | tối đa 5 lượt 401, còn lại 423; sau đó cả mật khẩu đúng 423 | — |
| Đầu vào sai | id không UUID, số âm/quá lớn, chuỗi dài, sai kiểu, JSON hỏng, năm 0000, `page` cực lớn | 400/401/403/404/413, không bao giờ 500 | — |
| Upload sai loại | text đổi tên `.png`, GIF, SVG, PDF; >1 MB logo / >5 MB biên lai | 400 (`VALIDATION_ERROR` hoặc `BAD_REQUEST`) / 413; đơn vẫn PENDING; `UPLOAD_DIR` không thêm file | JPEG thật + `Content-Type` sai vẫn nhận |
| Sau Caddy | 5 lần sai từ client 1 (cả `X-Forwarded-For` giả) | client 1: admin 423, client API 429; client 2 đăng nhập được; lượt 301/phút của client 1: 429 | — |

</intent-contract>

## Code Map

- `apps/api/src/app.setup.ts`, `src/main.ts`, `test/support/create-test-app.ts`, `src/main.spec.ts` (:237 ghim `{ bufferLogs: true }`) -- `trust proxy` 1, helmet, cookie-parser, CORS; body-parser mặc định của Nest (100 kb) chạy trước pino-http nên request bị body-parser từ chối không có log, không `X-Request-Id`.
- `apps/api/src/common/logging/logging.module.ts` -- `pinoHttpOptions` (redact header, `customProps`); nestjs-pino `LoggerModule` toàn cục gắn pino-http qua `forRoutes`.
- `apps/api/src/common/filters/all-exceptions.filter.ts` -- không bao giờ trả stack; `bodyParserStatus` đổi lỗi body-parser thành 400/413; log 5xx kèm `err`.
- `apps/api/src/common/http/client-ip.ts`, `common/throttle/ip-throttler.guard.ts`, `app.module.ts` (300/phút/IP, không route nào `@SkipThrottle`), `modules/license/client-rate-limit.guard.ts` (30/phút/phiên).
- `apps/api/src/common/validation/uuid.ts` -- `parseUuid` (regex, 404) dùng ở mọi service có `:id`; `common/validation/multipart.ts`; ba `FileInterceptor`: `settings.controller.ts:86` (logo 1 MB, field `file`), `orders.controller.ts:51-53` (biên lai 5 MB, `receiptImage`, dùng ở `POST /orders` và `/:id/confirm`), `customers.controller.ts:88-90`; chưa có `fields`/`fieldSize`/`parts`. `modules/files/image-type.ts` `detectImageType` (magic bytes); `orders/receipt-image.service.ts` kiểm loại trước `storage.put`.
- `packages/shared/src/schemas/audit-logs.ts:9` `isCalendarDate` nhận năm 0000/0001 → adapter-pg sinh năm âm → 500; dùng ở audit-logs, orders, customers (lọc + `set-expiry`), discount-codes, app-versions, stats, login-stats. `z.iso.datetime` nhận năm 0000: `orders.ts:161` `paidAt`, `announcements.ts:74`. `paging.ts:34` `page` không có trần.
- `apps/api/src/modules/admin-auth/admin-auth.service.ts` -- `login` (:56, `registerFailure` sau Argon2: đua song song; `issue` ngoài khóa user), `changePassword` (:114). `login-attempts.service.ts` (dùng chung với `client-auth/client-login-attempts.ts`, client đếm trước Argon2). `refresh-tokens.service.ts` (`issue(…, db)`, `lockUserTokens`, `rotate` ân hạn 10 s, `revokeUserTokensIn`). `password-reset.service.ts` (`request` :98 `findFirst` chưa lọc vai trò; `reset` đánh dấu `usedAt` các token khác).
- `apps/api/src/modules/staff/staff.service.ts` -- `update` (:300, chỉ khóa `lockUserTokens` khi tắt; đổi email không chạm token đặt lại), `resetPassword` (:351), `remove` (:387); `staffWhere` chỉ STAFF. `apps/api/src/cli/reset-admin-password.ts` (transaction mảng, không `lockUserTokens`).
- `apps/api/src/modules/settings/settings.service.ts` -- `updateSmtp` (:225), `nextSmtpPass` (:325), `update` khóa dòng `Setting` FOR UPDATE. `packages/shared/src/schemas/settings.ts` (`SMTP_PASSWORD_MASK`, `smtpSettingsSchema`). Web: `apps/admin/src/pages/settings/smtp-card.tsx` (ô `pass` :50-58), test `settings-page.test.tsx` `describe('SMTP card')` :278.
- `apps/api/src/modules/orders/orders.service.ts` (`confirmInTx`: khóa Order rồi Customer; `void` cùng thứ tự), `customers.service.ts` `setExpiry` (khóa Customer) -- không có chu trình khóa; chưa có test confirm ‖ setExpiry.
- Test sẵn có: `test/scope-matrix.e2e-spec.ts` (`ScopeRow`, `rows()`, `ROWS` :195-828, `Fixtures`, `resolvePath` :831, placeholder `:fixtureName`, 3 actor, không có actor chưa đăng nhập, không có route công khai/Client API); `support/scope-actors.ts` (`createScopeActors`, `nextIp` 203.0.113.x); `errors.e2e-spec.ts`, `security.e2e-spec.ts`, `throttle.e2e-spec.ts`, `logging.e2e-spec.ts`; `support/capture-stream.ts` (`CaptureStream`, `waitForLine`; một app đọc log mỗi file); `support/fake-smtp.ts` (`FakeSmtpServer`), `admin-auth-password-reset.e2e-spec.ts` (`configureSmtp`, `requestLink`, `tokenFrom`); `support/fake-clock.ts`; `support/client-sessions.ts` (`clientLogin`, `createLoginCustomer`, `openClientSession`, `clientLicenseCall`); `support/sales-data.ts`, `admin-users.ts` (`createAdminUser`), `png-images.ts`, `probe.module.ts` (`/api/test-probe/boom`); `orders-confirm.e2e-spec.ts` (`pendingOrder`, `PAYMENT`), `admin-tools.e2e-spec.ts:791` (void ‖ confirm 5 vòng); `test/jest-load.json` (mẫu config Jest riêng).
- Router: Express 5.2.1 / router 2.3.0 -- `app.getHttpAdapter().getInstance().router.stack.filter(l => l.route)`, `l.route.path`, `l.route.methods` (khóa chữ thường, bỏ `_all`); bỏ `/api/test-probe/*`.
- `apps/admin/vite.config.ts` (outDir `dist`, proxy `/api`, `/ws`), `apps/admin/index.html` (không script nội tuyến), `src/hooks/use-socket.ts` (`io({ path: '/ws' })` cùng origin). `docker/README.md` (giữ chỗ), `docker-compose.dev.yml`. `pnpm-workspace.yaml` (chưa có `overrides`).
- `pnpm audit --audit-level high` lúc lập plan: 2 high -- `effect` 3.20.0 (`prisma` › `@prisma/config`, GHSA-7589-6fvf-x4pw, sửa ≥3.22.1), `unzipper` 0.10.14 (`exceljs` › `unzipper`, GHSA-2756-j7rr-9464, sửa ≥0.12.5); 13 moderate.

## Tasks & Acceptance

**Execution:**
- [x] `pnpm-workspace.yaml`, `pnpm-lock.yaml` -- thêm `overrides` `effect: ^3.22.1` (lúc lập plan bản 3.x mới nhất là 3.22.6) và `unzipper: ^0.12.5`, `pnpm install`; chạy `pnpm audit --audit-level high` tới mã 0; nếu `unzipper` 0.12 làm hỏng đọc xlsx trong test (`test/support/xlsx.ts`) mà không sửa được thì bỏ override đó và ghi lý do (chỉ đường đọc xlsx của test, api chỉ ghi) -- TCCN 8.
- [x] `packages/shared/src/schemas/audit-logs.ts` (+ spec), `orders.ts`, `announcements.ts`, `paging.ts` (+ spec), một schema id dùng chung mới (ví dụ `fields.ts` `entityIdSchema`, regex như `UUID_PATTERN`) -- `isCalendarDate` từ chối năm < 1000; datetime ISO (`paidAt`, `startsAt`, `endsAt`) từ chối năm < 1000; `page` có trần nếu quét đầu vào cho thấy 500; sửa spec đang ghim `'0001-01-01'` hợp lệ -- TCCN 2.
- [x] `apps/api/src/common/validation/uuid.ts` (+ spec) -- `parseUuid` kiểm bằng `entityIdSchema` của shared, giữ null → 404 -- TCCN 2 "mọi params qua Zod" mà không đổi mã lỗi.
- [x] `apps/api/src/common/validation/multipart.ts`, ba controller có `FileInterceptor` -- hằng giới hạn dùng chung (`fields` ≤ 30, `fieldSize` 100 KB, `parts` ≤ 32, `files: 1`) cộng `fileSize` riêng -- chặn multipart ngốn bộ nhớ.
- [x] `apps/api/src/main.ts`, `test/support/create-test-app.ts`, `src/main.spec.ts`, `src/app.module.ts` (hoặc `common/logging/logging.module.ts`) -- `bodyParser: false` khi tạo app, gắn `express.json({ limit: '100kb' })` và `express.urlencoded({ extended: true, limit: '100kb' })` bằng `MiddlewareConsumer` của module không toàn cục để pino-http chạy trước: JSON hỏng / quá lớn có `X-Request-Id` và một dòng log. Nếu cách này làm hỏng test sẵn có mà không sửa gọn được thì giữ nguyên, ghi Dev Notes -- TCCN 3, note Story 1.3.
- [x] `apps/api/src/common/logging/logging.module.ts` -- log request ghi IP client (`clientIp(req)`) ở `req.remoteAddress` (không ghi địa chỉ socket của proxy), bỏ `remotePort` -- TCCN 9.
- [x] `apps/api/src/modules/admin-auth/login-attempts.service.ts` (+ spec), `admin-auth.service.ts` (+ spec) -- giữ chỗ lượt đang chạy (Design Notes) để đăng nhập sai song song không vượt 5; `login` phát refresh token trong transaction có `lockUserTokens`, đọc lại `passwordHash`/`isActive`/`deletedAt`: hash khác hash đã xác minh thì 401 `INVALID_CREDENTIALS`, tắt/xóa thì 403 như cũ -- rủi ro đã chấp nhận của plan 1.4 và deferred-work mục 5, là lỗi bảo mật thật.
- [x] `apps/api/src/modules/admin-auth/password-reset.service.ts` (+ spec) -- `request()` thêm `role: AdminRole.STAFF`; export `invalidateResetTokensIn(tx, adminUserId, now)` (đặt `usedAt = now` mọi token chưa dùng) -- TCCN 12, 13.
- [x] `admin-auth.service.ts` `changePassword`, `staff.service.ts` `update` (đổi email hoặc tắt: `lockUserTokens` rồi vô hiệu), `resetPassword`, `remove`, `apps/api/src/cli/reset-admin-password.ts` (chuyển sang transaction tương tác: `lockUserTokens`, cập nhật, thu hồi refresh, vô hiệu token đặt lại, nhật ký) (+ spec liên quan) -- gọi `invalidateResetTokensIn` trong transaction sẵn có -- TCCN 12.
- [x] `packages/shared/src/schemas/settings.ts` (+ spec), `apps/api/src/modules/settings/settings.service.ts` (+ spec) -- `SMTP_PASSWORD_REENTER_MESSAGE` ("Nhập lại mật khẩu SMTP khi đổi máy chủ hoặc tài khoản."); trong `update('smtp')` (đã khóa dòng): `pass === MASK`, mật khẩu đã lưu khác `''` và `host` hoặc `user` khác bản đã lưu → `AppException(400, VALIDATION_ERROR, { fields: [{ field: 'pass', message }] })`, rollback -- TCCN 11.
- [x] `apps/admin/src/pages/settings/smtp-card.tsx`, `settings-page.test.tsx` -- `host` hoặc `user` khác giá trị đã tải thì ô mật khẩu bắt buộc (không rỗng, không `••••`), báo `SMTP_PASSWORD_REENTER_MESSAGE`; Vitest: đổi host giữ `••••` bị chặn không gọi PUT, nhập mật khẩu mới thì gửi; chỉ đổi cổng thì gửi `••••` -- TCCN 11.
- [x] `apps/api/test/support/routes.ts` -- `listRoutes(app)` từ router Express (bỏ `/api/test-probe`), `matchRoute(template, routes)` (khớp từng đoạn, `:x` khớp mọi đoạn, ưu tiên route nhiều đoạn tĩnh nhất) -- dùng chung TCCN 1, 2.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm dòng: `GET /auth/me`, `POST /auth/change-password` (body mật khẩu hiện tại sai → 400 cho cả ba vai trò), mọi route `/settings*` còn thiếu (STAFF 403 trừ `GET public`; ADMIN ghi bằng body giữ nguyên giá trị fixture; logo không file → 400; `smtp/test` chưa cấu hình → mã của code), `GET /audit-logs` JSON, `GET /audit-logs/actors`, `GET /banks`; actor `anon` tự sinh cho mọi cặp method + path của `ROWS` → 401 `UNAUTHORIZED`; danh sách `OUTSIDE_SCOPE` (route công khai, Client API, `/api/health`) mỗi dòng có request thiếu token và (route có guard) token sai với mã mong đợi theo architecture 7, 8.5; test cuối "every registered route has a matrix row" so `listRoutes` với `ROWS` ∪ `OUTSIDE_SCOPE`, trượt kèm tên từng route thiếu -- TCCN 1.
- [x] `apps/api/test/support/probe.module.ts` -- thêm route thử ném lỗi Prisma thật (truy vấn bảng không tồn tại) để kiểm phản hồi không lộ SQL/tên bảng -- TCCN 3.
- [x] `apps/api/test/security-input.e2e-spec.ts` -- (a) quét mọi route của `listRoutes` với quyền phù hợp (ADMIN cho admin, phiên client cho Client API) bằng các biến thể Design Notes, mỗi request một `X-Forwarded-For` riêng: không bao giờ ≥500, lỗi đúng định dạng; ca chỉ định: năm 0000 ở `GET /audit-logs?from=`, upload sai tên trường và hai file → 400; (b) SQL injection `GET /customers?q=` (cả `format=xlsx`) với sáu chuỗi của TCCN 4 bởi A và ADMIN: 200 không dòng nào, A không thấy B, số dòng mọi bảng không đổi; (c) upload logo và biên lai sai loại (TCCN 5): 400/413, đơn PENDING, không file mới trong `UPLOAD_DIR`; JPEG thật với `Content-Type` sai được nhận -- TCCN 2, 4, 5.
- [x] `apps/api/test/security-production.e2e-spec.ts` -- `NODE_ENV=production` cùng `JWT_ACCESS_SECRET`, `SETTINGS_ENC_KEY` ngẫu nhiên đặt trước khi tạo app, khôi phục `process.env` trong `afterAll`: lỗi bất ngờ và lỗi Prisma → 500 `INTERNAL_ERROR` không stack/đường dẫn/SQL/tên bảng; JSON hỏng 400 không stack; body > 100 kb 413; route admin lượt 301 trong phút → 429 `RATE_LIMITED`; check lượt 31 cùng phiên → 429 -- TCCN 3.
- [x] `apps/api/test/security-auth.e2e-spec.ts` -- FakeClock: TCCN 6 (R1→R2→R3, R1 sau 10 001 ms → 401, cả họ thu hồi, R3 401; ca 10 s cấp token cùng họ); TCCN 11 (hai `FakeSmtpServer`, máy chủ mới không nhận AUTH/email); TCCN 12 (sáu ca, mỗi ca link mới; link sau thao tác dùng được); TCCN 13; đăng nhập sai song song (bảng I/O) -- TCCN 6, 11, 12, 13.
- [x] `apps/api/test/security-logs.e2e-spec.ts` -- một app, `CaptureStream`, `LOG_LEVEL=trace` (khôi phục sau): chạy đủ chuỗi thao tác TCCN 7 với `Authorization`, `Cookie`, `Referer` thật; không dòng log nào chứa giá trị bí mật (mật khẩu, mật khẩu tạm, access/refresh token, token đặt lại, token phiên, mật khẩu SMTP, nội dung PEM khóa bí mật); bốn header là `[REDACTED]`; mọi `AuditLog` tạo trong test không chứa các giá trị đó -- TCCN 7.
- [x] `apps/api/test/security-concurrency.e2e-spec.ts` -- FakeClock cố định; bốn ca TCCN 14, mỗi ca 20 vòng với khách và đơn mới: kết quả khớp một thứ tự chạy lần lượt tính bằng `computeNewExpiry`/`endOfVnDay`, không 500, đúng một dòng nhật ký mỗi thao tác thành công -- TCCN 14.
- [x] `docker/Caddyfile`, `docker/README.md` -- site `{$DOMAIN:localhost}`; `handle /api/*` và `handle /ws*` → `reverse_proxy {$API_UPSTREAM:api:3000}`; còn lại `root * /srv/admin`, `try_files {path} /index.html`, `file_server`, header CSP đúng Assumption của story, `X-Content-Type-Options nosniff`, `Referrer-Policy no-referrer`; bỏ header `Server`. README: chạy Caddy ở máy dev (`docker run` image ghim tag, mount `apps/admin/dist`, `DOMAIN`, `API_UPSTREAM`), lệnh kiểm tra -- TCCN 9, 10.
- [x] `apps/api/test/jest-caddy.json`, `apps/api/test/caddy/caddy.caddy-spec.ts`, `apps/api/package.json` (`test:caddy`), root `package.json` (`check:caddy`: `pnpm --filter admin build && pnpm --filter api test:caddy`) -- theo Design Notes; không nằm trong `pnpm test` / `test:e2e` -- TCCN 9, 10.
- [x] `docs/planning/architecture.md` (mục 3 bảng phiên bản: image `caddy`, `curlimages/curl`, override; mục 11: giới hạn body/multipart, CSP ở Caddy, vô hiệu link đặt lại, chỉ STAFF nhận link, đăng nhập giữ chỗ lượt sai; mục 12: `docker/Caddyfile`, `DOMAIN`, `API_UPSTREAM`), `docs/planning/ux-design.md` mục 3.12 (ô mật khẩu SMTP bắt buộc khi đổi máy chủ hoặc tài khoản), `_bmad-output/initiative-license-system/deferred-work.md` (mục 2, 4, 5 ghi đã xử lý ở Story 7.2) -- tài liệu khớp code.
- [x] `## Implementation Notes` của plan này (là Dev Notes của story) -- ghi: giới hạn body JSON / urlencoded / multipart và upload (logo 1 MB, biên lai 5 MB); danh sách route → schema Zod (params qua `entityIdSchema`); endpoint tìm kiếm tự do (lúc lập plan chỉ `GET /customers?q`, `escapeLike`); kết quả `pnpm audit` (gói, advisory, bản vá); lệnh và kết quả `pnpm check:caddy`, tag image và lý do; mọi 500 tìm thấy và cách sửa; chỗ lệch code ↔ architecture 7.1/7.2 (`/api/health` không có trong tài liệu; câu "mọi danh sách hỗ trợ `format=xlsx`" không đúng với `expiry-calendar`, `customers/:id/usage`, `plans`, `discount-codes`, `app-versions`, `announcements`, `audit-logs/actors`; "CRUD" của `discount-codes`, `app-versions` không có `GET /:id`) cho PO / architect; kết luận từng rủi ro đã chấp nhận ở Notes của story (sửa hay giữ, lý do); việc thuộc repo app desktop chuyển PO: sự kiện `backend-ready` đưa cổng và token engine tới webview bất kể license gate (`src_code` `apps/desktop/src-tauri/src/backend.rs`, defer từ plan Story 4.3); kiểm thử thủ công chưa làm -- TCCN 2, 3, 4, 8, 9 và Notes của story.

**Acceptance Criteria:**
- Given app đầy đủ, when chạy `scope-matrix.e2e-spec.ts`, then test liệt kê route báo 0 route thiếu, mọi dòng (ADMIN, STAFF A, STAFF B, chưa đăng nhập, công khai/Client API) đúng mã mong đợi.
- Given bộ test bảo mật (`security-*.e2e-spec.ts`), when chạy trong `pnpm --filter api test:e2e`, then TCCN 2–7, 11–14 xanh; ca đồng thời lặp 20 vòng không trượt.
- Given `pnpm-lock.yaml` sau override, when chạy `pnpm audit --audit-level high`, then mã 0 (hoặc mỗi lỗ hổng còn lại có lý do trong Dev Notes).
- Given Docker và bản build admin, when chạy `pnpm check:caddy`, then qua Caddy thật client 1 bị khóa đăng nhập ở cả hai cổng kể cả với `X-Forwarded-For` giả, client 2 đăng nhập được, lượt 301 của client 1 nhận 429 còn client 2 gọi được, log api ghi IP client không ghi IP Caddy; trang `/`, `/customers`, file tĩnh có CSP và hai header, route sâu trả `index.html`, `/api/health` và `/ws` tới api, `index.html` build không có script nội tuyến.
- Given form SMTP đã lưu mật khẩu, when ADMIN đổi máy chủ hoặc tài khoản mà để `••••`, then form báo phải nhập lại mật khẩu và không gửi; API cũng trả 400 nếu nhận request đó.
- Given toàn bộ thay đổi, when chạy cổng hoàn thành, then lint, typecheck, `pnpm test` và e2e đầy đủ xanh.

## Implementation Notes

- Decision (2026-12-13, người dùng): build Story 7.2 ngay. `after` của ticket gồm trọn Epic 1, 2, 3, 5, 6; các epic này đã build xong nhưng người dùng chưa đánh dấu `done`, và người dùng xác nhận "đã build" là đủ. Vì vậy `tickets.py next` không liệt kê 7.2 là sẵn sàng (đúng như dự kiến); không đánh dấu epic nào `done`.

### Dev Notes (build 2026-12-14)

**Giới hạn body và upload (TCCN 3)**
- JSON và urlencoded: 100 KB (`BODY_LIMIT` ở `common/logging/logging.module.ts`); vượt thì 413 `PAYLOAD_TOO_LARGE`, JSON hỏng 400 `BAD_REQUEST`.
- Multipart, mọi upload (`MULTIPART_LIMITS` ở `common/validation/multipart.ts`): tối đa 30 trường chữ, 100 KB mỗi trường, 32 phần, đúng 1 file; vượt thì 400 `BAD_REQUEST` (lỗi multer, chấp nhận vì vẫn là 400, như plan Story 1.9). File: logo 1 MB (`LOGO_MAX_BYTES`), ảnh biên lai 5 MB (`RECEIPT_IMAGE_MAX_BYTES`); vượt thì 413.
- Body parser của Nest tắt (`APP_OPTIONS` ở `main.ts`, dùng chung cho e2e), gắn lại `express.json` / `express.urlencoded` bằng `MiddlewareConsumer` của `LoggingModule` (module không toàn cục, chạy sau pino-http của `LoggerModule` toàn cục), path `{/*splat}` như pino-http. Request bị body parser từ chối giờ có `X-Request-Id` và dòng log (note Story 1.3 đã xử lý; test ở `logging.e2e-spec.ts`). `express` không phải phụ thuộc trực tiếp của api (pnpm không cho import) và story không thêm thư viện, nên nạp bằng `createRequire(require.resolve('@nestjs/platform-express'))('express')`: đúng bản Nest dùng.
- Throttler mặc định 300 lượt / phút / IP áp cho mọi route: không route nào có `@SkipThrottle` (đã grep), `security-production.e2e-spec.ts` kiểm lượt 301 với `NODE_ENV=production`; check / heartbeat thêm 30 lượt / phút / phiên.

**Route → schema Zod (TCCN 2).** 109 route (`listRoutes`, khớp đúng 23 controller). Mọi `@Body()` / `@Query()` là DTO `createZodDto(<schema của packages/shared>)` qua `ZodValidationPipe` toàn cục; không route nào đọc `@Query('x')` / `@Body('x')` / `req.body` thô. Id ở path (`:id`, `:deviceId`, `:sessionId`) đi qua `parseUuid` → `entityIdSchema` (`packages/shared/src/schemas/ids.ts`), sai dạng 404 như trước; `:type` của thùng rác qua `trashParamsSchema` (sai 400).

| Nhóm | Route → schema |
|---|---|
| Auth | `POST login` `adminLoginSchema` · `POST change-password` `adminChangePasswordSchema` · `POST forgot-password` `adminForgotPasswordSchema` · `POST reset-password` `adminResetPasswordSchema` · `refresh`, `logout`, `me`, `forgot-password/status`: không có input (cookie refresh chỉ kiểm chuỗi rồi tra hash) |
| Nhân viên | `GET /staff` `staffListQuerySchema` · `POST` `staffCreateSchema` · `PATCH /:id` `staffUpdateSchema` · `GET`, `DELETE /:id`, `POST /:id/reset-password`: id |
| Khách | `GET /customers` `customerListQuerySchema` · `POST` `multipartBody(customerCreateSchema)` (+ `receiptImage`) · `POST transfer-owner` `customerTransferOwnerSchema` · `PATCH /:id` `customerUpdateSchema` · `POST /:id/lock` `customerLockSchema` · `/:id/set-expiry` `customerSetExpirySchema` · `GET /:id/audit` `customerAuditQuerySchema` · `/:id/orders` `customerOrdersQuerySchema` · `/:id/usage` `customerUsageQuerySchema` · `/:id/logins` `customerLoginsQuerySchema` · còn lại (`trial-days`, `GET/DELETE /:id`, `unlock`, `reset-password`, devices, sessions): id |
| Đơn | `GET /orders` `orderListQuerySchema` · `POST /orders` `orderCreateQuerySchema` + `multipartBody(orderCreateSchema)` · `POST quote` `orderQuoteSchema` · `POST /:id/confirm` `multipartBody(orderPaymentSchema)` (+ `receiptImage`) · `POST /:id/void` `orderVoidSchema` · `GET /:id`, `confirm-preview`, `payment-info`, `qr.png`, `receipt.pdf`, `receipt-image`, `POST /:id/cancel`: id |
| Gói, mã giảm giá | `POST /plans` `planCreateSchema` · `PATCH /plans/:id` `planUpdateSchema` · `POST /plans/reorder` `planReorderSchema` · `POST /discount-codes` `discountCodeCreateSchema` · `PATCH /:id` `discountCodeUpdateSchema` · `POST validate` `discountValidateSchema` |
| Thông báo, phiên bản | `POST /announcements` `announcementCreateSchema` · `PATCH /:id` `announcementUpdateSchema` · `GET /notifications` `notificationListQuerySchema` · `POST /app-versions` `appVersionCreateSchema` · `PATCH /:id` `appVersionUpdateSchema` · `PUT /settings/app` `appSettingsSchema` |
| Thống kê | `dashboardQuerySchema`, `revenueQuerySchema`, `commissionQuerySchema`, `usageQuerySchema`, `loginStatsQuerySchema`, `accountStatsQuerySchema`, `expiryCalendarQuerySchema`, `expiringQuerySchema` |
| Nhật ký, thùng rác | `GET /audit-logs` `auditLogQuerySchema` · `GET /trash` `trashListQuerySchema` · `restore`, `DELETE /trash/:type/:id` `trashParamsSchema` |
| Cấu hình | `PUT company/bank/license/smtp` `companySettingsSchema` / `bankSettingsSchema` / `licenseSettingsSchema` / `smtpSettingsSchema` · `POST smtp/test` `smtpTestSchema` · `POST company/logo`: file `file` (kiểm magic bytes) · `GET /vietqr/preview.png` `vietQrPreviewQuerySchema` |
| Client API | `POST /auth/login` `clientLoginSchema` · `POST /auth/change-password` `clientChangePasswordSchema` · `POST /license/check`, `heartbeat` `licenseCheckSchema` · header `X-Device-Fingerprint` `fingerprintSchema`, `X-App-Version` `appVersionSchema` (`ClientSessionGuard`) · `account`, `renewal-info`, `logout`, `meta`, `logo`, `/api/health`: không có input |

**Lỗi 500 tìm thấy và cách sửa (TCCN 2).** Quét `security-input.e2e-spec.ts` (976 request trên 109 route: id sai dạng, query sai, body sai) chỉ ra 500 ở `GET /audit-logs?from=0000-01-01` và `GET /orders?from=0000-01-01` (đã thử lại bằng cách tạm bỏ sửa); thêm ca chỉ định: `paidAt` năm 0000 khi xác nhận đơn trả 500. Nguyên nhân chung: năm 0000 / 0001 làm adapter-pg sinh năm âm. Sửa ở `packages/shared`: `isCalendarDate` từ chối năm < 1000 (`MIN_YEAR`), mốc ISO (`paidAt`, `startsAt`, `endsAt`) dùng `isoInstant` (năm ≥ 1000) → 400 `VALIDATION_ERROR`. Sửa spec đang ghim `0001-01-01` hợp lệ (`audit-logs.spec.ts`) và spec `statsPeriods` năm sớm (`stats.spec.ts`). `page=9007199254740991` không gây 500 nên không thêm trần cho `page`. Mọi biến thể khác < 500 và đúng định dạng lỗi.

**Endpoint tìm kiếm tự do (TCCN 4).** Chỉ `GET /customers?q` (`customerListQuerySchema.q`; tìm bằng Prisma `contains` `mode: 'insensitive'` sau `escapeLike`, không SQL thô); grep `q`, `search`, `keyword`, `contains`, `ILIKE` không thấy endpoint nào khác. Test với sáu chuỗi của TCCN 4 bởi A và ADMIN, JSON và `format=xlsx`: 200, 0 dòng; số dòng mọi bảng không đổi; A không thấy khách của B.

**`pnpm audit` (TCCN 8).** Trước: 2 high (`effect` 3.20.0 qua `prisma` › `@prisma/config`, GHSA-7589-6fvf-x4pw; `unzipper` 0.10.14 qua `exceljs` › `unzipper`, GHSA-2756-j7rr-9464) và 13 moderate. Thêm `overrides` ở `pnpm-workspace.yaml`: `effect: ^3.22.1` (khóa 3.22.6), `unzipper: ^0.12.5` (khóa 0.12.5). Sau: `pnpm audit --audit-level high` mã 0, còn 13 moderate (ngoài ngưỡng của TCCN 8). Đọc xlsx trong test (`exceljs` + `unzipper` 0.12.5) vẫn chạy (mọi e2e xuất file xanh), nên giữ cả hai override. `effect` cùng major; `unzipper` 0.10 → 0.12 là nâng major theo semver 0.x (sửa sau review): lý do là bản vá chỉ có ở 0.12.5, `exceljs` chỉ dùng `unzipper` khi đọc xlsx (api chỉ ghi file), test đọc file xuất xanh.

**Caddy (TCCN 9, 10).** `docker/Caddyfile` (site `{$DOMAIN:localhost}`, `/api/*`, `/ws*` → `{$API_UPSTREAM:api:3000}`, còn lại SPA với CSP của story, `nosniff`, `no-referrer`; bỏ `Server` và cả `Via` mà reverse_proxy thêm vào phản hồi). Image ghim `caddy:2.11.9-alpine` (digest `sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0`) và `curlimages/curl:8.24.0` (digest `sha256:7e4453d5b75226300a567e6b7b865d8c0da503d1550bbf5cd57849d69c8d9d4c`): bản ổn định mới nhất lúc làm, alpine cho nhẹ, ghim tag để kết quả lặp lại được (C5). Không khai báo `trusted_proxies`: Caddy bỏ `X-Forwarded-For` client gửi, đặt lại bằng IP client (đã kiểm: client gửi `X-Forwarded-For: 203.0.113.77` thì api nhận đúng một giá trị là IP container client). Lệnh: `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test pnpm check:caddy` (build admin rồi `pnpm --filter api test:caddy`, config `test/jest-caddy.json`, spec `test/caddy/caddy.caddy-spec.ts`, không nằm trong `pnpm test` / `test:e2e`). Kết quả 2026-12-14: 8/8 xanh, ~10 s (Docker Desktop, macOS arm64): client 1 bị khóa 423 ở web admin và 429 ở phần mềm kể cả với `X-Forwarded-For` giả, client 2 đăng nhập được; lượt 301 của client 1 nhận 429 kèm `Retry-After`, client 2 200; mọi dòng log request có `remoteAddress` là IP client, không dòng nào có IP Caddy; `/`, `/customers`, file tĩnh có CSP + hai header, không `Server`; route sâu trả `index.html`; `/api/health` và `/ws` (polling và WebSocket) tới api; `index.html` build không có script nội tuyến. Ghi chú: lệnh docker trong spec chạy bất đồng bộ (`execFile` promisify, không qua shell) vì api chạy trong cùng tiến trình Jest, `execFileSync` chặn event loop; api lắng nghe `127.0.0.1` (Docker Desktop chuyển `host.docker.internal` về loopback), riêng Linux nghe `0.0.0.0` (chưa thử). Caddy chưa nén (`encode`): bundle JS 2,26 MB gửi nguyên, để Story 7.3 cân nhắc.

**Ba việc treo của Epic 1 (TCCN 11–13).**
- SMTP (phương án a): `smtpPasswordReentryRequired` (shared) + `SMTP_PASSWORD_REENTER_MESSAGE`; `SettingsService.updateSmtp` kiểm trong transaction đã khóa dòng: 400 ở `pass`, rollback, không nhật ký. Form: đổi máy chủ / tên đăng nhập khi đã có mật khẩu lưu thì ô mật khẩu bắt buộc (không rỗng, không `••••`). Sửa `settings-api.e2e-spec.ts` đang ghim hành vi cũ (đổi host giữ `••••` → 200).
- Link cũ (phương án a): `invalidateResetTokensIn` gọi trong transaction có `lockUserTokens` ở `changePassword`, `StaffService.update` (đổi email hoặc tắt: giờ khóa theo user cả khi đổi email), `resetPassword`, `remove`, CLI `reset-admin-password` (chuyển sang transaction tương tác có `lockUserTokens`); `reset` dùng lại hàm này.
- Quên mật khẩu (phương án b): `request()` thêm `role: STAFF`. Sửa test `admin-auth-password-reset.e2e-spec.ts` đang ghim "ADMIN cũng nhận link" thành ADMIN nhận 204, không email, không token. `SEED_ADMIN_EMAIL` giờ chỉ để liên hệ (ghi ở architecture mục 12).

**Rủi ro đã chấp nhận ở Notes của story: kết luận.**
- CLI `reset-admin-password` và đăng nhập không giữ `lockUserTokens` (plan 1.4, deferred-work mục 5): **sửa** (lỗi bảo mật thật: token cấp từ mật khẩu cũ sống sót sau reset). Đăng nhập phát refresh token trong transaction có `lockUserTokens`, đọc lại hash / trạng thái: hash đổi 401 `INVALID_CREDENTIALS` (không đếm sai), tắt / xóa 403.
- Đăng nhập sai song song vượt mốc 5: **sửa** bằng giữ chỗ lượt (`begin` / `end` trong `LoginAttemptsService`); 10 lượt sai song song: đúng 5 × 401, 5 × 423 (unit + e2e). Phần mềm giữ cách đếm trước Argon2 (vốn không vượt), không đổi.
- Cache guard 30 giây có thể lưu lại user cũ ngay sau `invalidate`: **giữ**. Cửa sổ tối đa 30 giây (request đọc DB trước commit, ghi cache sau `invalidate`), refresh token đã bị thu hồi trong transaction nên không kéo dài được phiên; sửa triệt để cần đếm phiên bản cache, không đáng với rủi ro.
- Quên mật khẩu chỉ chịu giới hạn chung 300 lượt / phút / IP: **giữ** (không đổi mã lỗi / hành vi endpoint ngoài TCCN 11–13). Phản hồi luôn 204, giờ chỉ STAFF nhận email ở hộp thư của chính họ; rủi ro còn lại là spam hộp thư nhân viên. Đề xuất cho PO: giới hạn riêng theo username (ví dụ 3 email / 15 phút).
- Access token còn hiệu lực tới 15 phút sau đổi / reset mật khẩu: **giữ**. Refresh token bị thu hồi ngay; vô hiệu access token cần cột `passwordChangedAt` hoặc phiên bản token (migration, story này không được thêm). Đề xuất cho PO / architect nếu muốn rút cửa sổ 15 phút.
- Reset mật khẩu khách ngoài phạm vi tốn một lần Argon2 trước khi trả 404 (plan 2.5): **giữ**. Chỉ người đã đăng nhập gọi được, chịu throttler 300 / phút / IP, không lộ dữ liệu (vẫn 404).
- STAFF thấy `ip`, `userAgent` trong `GET /customers/:id/audit`: **không đổi** (chờ PO). Kết luận: chỉ là IP / trình duyệt của người thao tác trên khách nằm trong phạm vi của STAFF đó (gồm cả ADMIN thao tác trên khách đó); không lộ dữ liệu khách ngoài phạm vi. Nếu PO muốn ẩn thì ẩn ở `customer-detail`/audit view theo vai trò.

**Chỗ lệch code ↔ architecture 7.1 / 7.2 (cho PO / architect, không sửa).**
- `GET /api/health` có trong code (Story 1.3, Story 7.3 sẽ thêm kiểm DB) nhưng không có trong bảng 7.1 / 7.2.
- Mục 7: "Mọi endpoint danh sách hoặc thống kê hỗ trợ `?format=xlsx`" không đúng với `GET /plans`, `/discount-codes`, `/app-versions`, `/announcements`, `/audit-logs/actors`, `/stats/expiry-calendar`, `/customers/:id/usage`, `/customers/:id/devices`, `/customers/:id/sessions` (không nhận `format`). Mục 7 cũng nêu `sort=expiresAt:asc` chung cho phân trang; trong code chỉ `GET /customers` và `GET /stats/accounts` có `sort` (giá trị theo enum riêng), các danh sách khác sắp xếp cố định.
- "CRUD `/discount-codes`" và "CRUD `/app-versions`" không có `GET /:id` (chỉ `GET` danh sách, `POST`, `PATCH`, `DELETE`); "CRUD `/announcements`" có đủ.
- Mục 11 "Upload: chỉ chấp nhận `image/jpeg|png|webp`, tối đa 5 MB" là của ảnh biên lai; logo chỉ PNG / JPEG ≤ 1 MB (đã ghi bổ sung vào mục 11).

**Việc của repo app desktop (chuyển PO, không làm ở đây).** Sự kiện `backend-ready` đưa cổng và token engine tới webview bất kể license gate (`src_code` `apps/desktop/src-tauri/src/backend.rs`, defer từ plan Story 4.3).

**Quyết định nhỏ khác.**
- `uuid.ts` của api re-export `UUID_PATTERN` từ shared (một nguồn), `parseUuid(raw: unknown)` dùng `entityIdSchema`.
- `AdminAuthService` inject thêm `CLOCK` (mốc `usedAt` khi vô hiệu link trong `changePassword`).
- Ma trận phạm vi: thêm 17 cặp method + path (`GET /audit-logs` JSON, `/audit-logs/actors`, `/auth/me`, `/auth/change-password`, 12 route `/settings*`, `GET /banks`), dòng "chưa đăng nhập" tự sinh cho mọi cặp method + path của ROWS, `OUTSIDE_SCOPE` (16 route công khai / Client API / health; Client API thiếu token, token sai và access token web admin đều 401 `SESSION_REVOKED`), test cuối so `listRoutes` với ROWS ∪ OUTSIDE_SCOPE (0 route thiếu, 0 dòng trỏ route không có). Fixture thêm công ty có logo để route logo của admin và phần mềm trả 200.
- Probe `GET /api/test-probe/db/missing-table` (lỗi Prisma thật) cho `security-production.e2e-spec.ts`; ảnh JPEG thật 8 × 8 nhúng base64 ở `test/support/jpeg-images.ts` (sinh bằng `sips`).
- Đã thử "đột biến" để chắc test bắt được lỗi: bỏ vô hiệu link / bỏ lọc STAFF → 7 test của `security-auth` trượt; bỏ che `referer` → `security-logs` trượt; bỏ trần năm → quét đầu vào báo 500.

**Kết quả kiểm thử (2026-12-14).**
- `pnpm audit --audit-level high`: mã 0 (còn 13 moderate).
- `npx eslint . --ignore-pattern '.github/**' && npx prettier --check . '!.github/**'`: sạch. `pnpm typecheck`: sạch. `pnpm build`: xanh.
- `pnpm test`: shared 849, api 1607, admin 744, `test:vn-tz` 225 test, xanh.
- `TEST_DATABASE_URL=… pnpm --filter api test:e2e`: 72 file, 1719 test, xanh. Lần chạy đầu `audit.e2e-spec.ts` trượt ở `beforeAll` (Prisma lỗi không thông điệp khi tạo user đầu tiên, lúc máy đang chạy song song eslint / typecheck); chạy riêng file và chạy lại cả bộ đều xanh, không tái hiện được.
- Sáu file bảo mật (`scope-matrix`, `security-input`, `security-production`, `security-auth`, `security-logs`, `security-concurrency`) xanh, ca đồng thời 4 × 20 vòng không trượt.
- `TEST_DATABASE_URL=… pnpm check:caddy`: 8/8 xanh (chi tiết ở mục Caddy).

**Kiểm thử thủ công chưa làm (người dùng làm sau):** mở web admin qua Caddy bằng Chrome, Firefox, Safari; console không có lỗi CSP, chuông thông báo (WebSocket) chạy, logo và QR xem trước hiện được.

**Sau review (2026-12-14, áp ở phiên chính vì các bản sửa nhỏ; tiếp tục subagent cài đặt sẽ chạy tách nền, chế độ không người giám sát không chờ được):**
- `password-reset.service.ts` `request()`: ghi link trong transaction có `lockUserTokens`, đọc lại user dưới khóa, gửi tới email vừa đọc lại (link tạo song song với đổi email / tắt / xóa mềm không còn sống); spec thêm hai ca.
- `common/http/client-ip.ts` thêm `clientAddress` (IPv6 đầy đủ); log request dùng nó thay `clientIp` (/64); test unit và e2e IPv6.
- Ghi đúng `unzipper` 0.10 → 0.12 là nâng major (semver 0.x) kèm lý do ở `pnpm-workspace.yaml`, architecture mục 3, Dev Notes; sửa chú thích `smtpPasswordReentryRequired`.
- Kiểm lại sau patch: audit mã 0; eslint (bỏ `.github/**`), prettier, typecheck sạch; `pnpm test` xanh (shared 849, api 1610, admin 744, vn-tz 225); e2e đầy đủ 72 file / 1720 test xanh; `pnpm check:caddy` 8/8 xanh, không sót container / mạng.

## Plan Change Log

## Review Triage Log

### 2026-12-14 — Review pass
- verdicts: 7 findings — high 0, medium 1, low 4, false 2, maybe-false 0
- findings:
  - `[medium]` `[patch]` `PasswordResetService.request` tìm user, ghi token và gửi email ngoài `lockUserTokens`: forgot-password chạy đúng lúc ADMIN đổi email / tắt / xóa mềm nhân viên có thể ghi link mới sau khi `invalidateResetTokensIn` đã commit và gửi tới email cũ (TCCN 12 không kín khi chạy đồng thời) — đã xác minh (`findFirst` → `create` → `deliver(user.email)` không khóa, không đọc lại). Sửa: ghi token trong transaction có `lockUserTokens`, đọc lại user (STAFF, hoạt động, chưa xóa, có email) dưới khóa, gửi tới email vừa đọc lại; spec thêm hai ca (user mất dưới khóa: không link; email đổi: gửi email mới); chú thích `invalidateResetTokensIn` sửa theo.
  - `[low]` `[patch]` Log request ghi `remoteAddress` bằng `clientIp` (`normalizeIp(ip, 64)`), nên client IPv6 thành dạng `2001:db8:1:2::/64` — đã xác minh ở `@nestjs/throttler/dist/ip.js`. Sửa: thêm `clientAddress` (`common/http/client-ip.ts`, IPv6 đầy đủ, IPv4-mapped về IPv4) cho `serializeRequest`; test unit `client-ip.spec.ts` và e2e `logging.e2e-spec.ts` (IPv6 qua `X-Forwarded-For`).
  - `[low]` `[reject]` Bộ quét đầu vào sai (`security-input.e2e-spec.ts` `failed()`) cho qua 2xx với biến thể sai — đúng, nhưng nhiều 2xx là hợp lệ (route không có body như `read-all`, `cancel`; query lạ bị bỏ qua), nên đòi 4xx cần bảng kỳ vọng theo từng route (thêm độ phức tạp); điều TCCN 2 bắt buộc kiểm được (không 5xx, đúng định dạng lỗi) đã có, và mọi `@Body()` / `@Query()` là DTO Zod qua `ZodValidationPipe` toàn cục (bảng route → schema ở Dev Notes).
  - `[low]` `[reject]` Lượt đăng nhập song song khi `failures + pending >= 5` nhận 423 với thông điệp "tạm khóa 15 phút" dù chưa khóa — đúng theo thiết kế giữ chỗ của plan; chỉ gặp khi một username + IP gửi nhiều lượt cùng lúc (đã sai 4 lần rồi bấm đúp, hoặc ≥ 6 lượt song song), lượt sau tuần tự đăng nhập được ngay; sửa cần mã lỗi / thông điệp mới (thêm bề mặt API). Ghi ở rủi ro còn lại.
  - `[low]` `[patch]` Ghi sai "cùng major" cho override `unzipper` 0.10 → 0.12 (nâng major theo semver 0.x, TCCN 8 đòi ghi lý do) — đã xác minh ở `pnpm-workspace.yaml`, architecture mục 3 và Dev Notes. Sửa: ba chỗ ghi đúng là nâng major kèm lý do (bản vá chỉ có ở 0.12.5, `exceljs` chỉ dùng `unzipper` khi đọc xlsx, test đọc file xuất xanh).
  - `[low]` `[patch]` Chú thích `smtpPasswordReentryRequired` ghi "dùng chung cho API và form" nhưng form tự viết quy tắc (chặt hơn: chặn cả ô rỗng) — đã xác minh ở `smtp-card.tsx`. Sửa: chú thích ghi đúng (API dùng hàm, form chặt hơn).
  - `[false]` `[reject]` Cổng hoàn thành "chưa đạt đúng chữ" (`pnpm lint` thay bằng eslint bỏ `.github/**` + prettier; một lần e2e trượt không tái hiện) — thay lệnh lint là chỉ dẫn của người dùng cho lần chạy này (thư mục `.github/modernize/` chưa track của công cụ khác, không được xóa), eslint + prettier trên mọi file dự án xanh; e2e đầy đủ chạy lại hai lần ở phiên chính (trước và sau patch) đều xanh 72/72.

## Design Notes

- Giữ chỗ lượt đăng nhập (`LoginAttemptsService`): thêm `pending` cho mỗi khóa. `begin(username, ip): boolean` (đồng bộ) trả false khi đang khóa hoặc `failures + pending >= 5`, ngược lại `pending++`; `end(username, ip, outcome: 'failure' | 'success' | 'neutral')` luôn gọi trong `finally`: `pending--`, rồi `registerFailure` / `clear` / không làm gì. Chạy tuần tự (pending = 0) giữ đúng hành vi và các test hiện có (kể cả "tài khoản tắt không đếm, không xóa"); `prune`/`current` không xóa khóa còn `pending > 0`. Client giữ cách đếm trước Argon2 của nó, không đổi.
  ```ts
  if (!this.attempts.begin(username, meta.ip)) throw locked();
  let outcome: Outcome = 'failure';
  try { …verify…; if (disabled) { outcome = 'neutral'; throw disabled(); } …tx… outcome = 'success'; }
  finally { this.attempts.end(username, meta.ip, outcome); }
  ```
  Hash đổi giữa lúc xác minh và lúc phát token: 401 `INVALID_CREDENTIALS`, outcome `neutral`.
- Quét đầu vào (TCCN 2): biến thể mỗi route -- path param thay bằng `khong-phai-uuid`, `-1`, `9` × 40, `a` × 3000; GET thêm query `page=-1`, `page=9007199254740991`, `pageSize=99999999999`, `from=0000-01-01`, `to=2026-13-45`, `month=0000-00`, `q=` 10 000 ký tự, `format=pdf`, `type=x`, `limit=-5`; POST/PUT/PATCH gửi JSON hỏng, `[]`, `"x"`, `null`, `{}`, object mọi trường sai kiểu (`{ "id": {"$ne": null}, "amount": -1, "price": 1e309, "name": ["a"] }`). Kỳ vọng `status < 500` và lỗi đúng định dạng. Mỗi 500 tìm ra: sửa ở schema shared hoặc service, ghi Dev Notes. Danh sách route → schema ghi Dev Notes (lấy từ bảng inventory).
- Lệnh kiểm tra Caddy (`caddy.caddy-spec.ts`, config như `jest-load.json` với `testRegex` `\.caddy-spec\.ts$`, `testTimeout` 300 000, cùng `globalSetup`/`reset-db`, tức dùng `TEST_DATABASE_URL`): `createTestApp({ logDestination })` với `LOG_LEVEL=info`, `app.listen(0, '127.0.0.1')` (Docker Desktop chuyển `host.docker.internal` về loopback; nếu không tới được thì `0.0.0.0`, ghi lý do). `execFileSync('docker', [...])` (không shell): mạng riêng tên ngẫu nhiên, subnet cố định; container Caddy (IP cố định, `--add-host host.docker.internal:host-gateway`, mount `docker/Caddyfile` và `apps/admin/dist` chỉ đọc, `DOMAIN=:80`, `API_UPSTREAM=host.docker.internal:<port>`); hai container `curlimages/curl` (`sleep infinity`, hai IP cố định); gọi bằng `docker exec … curl -s -o … -w '%{http_code}'`; 290+ request dồn trong một lệnh curl (URL globbing hoặc vòng lặp `sh`). Thứ tự cho TCCN 9: pha khóa đăng nhập của client 1 trước (đếm số request đã gửi), rồi gửi tiếp tới đúng tổng 300 (đều không 429) và lượt 301 → 429 kèm `Retry-After`, client 2 vẫn 200. Log: mọi dòng request từ hai client có `req.remoteAddress` là IP client, không dòng nào chứa IP container Caddy. `afterAll` xóa container và mạng kể cả khi trượt. Ghim tag image `caddy:2.11.9-alpine` và `curlimages/curl:8.24.0` (bản ổn định mới nhất lúc lập plan), ghi lý do và tag vào Dev Notes, bảng phiên bản architecture mục 3.
- CSP chỉ gắn ở nhánh phục vụ file admin; API giữ helmet. Kiểm `index.html` build: mọi `<script>` có `src`, không có thuộc tính `on*`.
- Lặp (đồng thời): helper tạo khách K + hai đơn chờ dùng `createCustomer`/`createPlan` và `POST /api/admin/orders`; không gộp với `orders-confirm`/`admin-tools` (những test đó giữ nguyên, file mới chạy 20 vòng theo TCCN 14).
- Ca TCCN 12 CLI: tạo `PasswordResetToken` cho ADMIN trực tiếp bằng Prisma (`hashResetToken(token)`) vì ADMIN không còn nhận link; gọi `resetAdminPassword` như `cli.e2e-spec.ts`.

## Verification

Môi trường: e2e dùng `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test` (không bao giờ cổng 5432). `pnpm lint` hỏng vì thư mục chưa track `.github/modernize/` của công cụ khác (không xóa): thay bằng `npx eslint . --ignore-pattern '.github/**' && npx prettier --check . '!.github/**'`. Admin Vitest chỉ lỗi timeout thì chạy lại `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism`. Jest ẩn tên test khi có `AI_AGENT`/`CLAUDECODE`: bỏ hai biến và thêm `--verbose` khi cần xem.

**Commands:**
- `pnpm audit --audit-level high` -- expected: mã 0 (hoặc lý do trong Dev Notes).
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `cd apps/api && TZ=UTC npx jest src/modules/admin-auth src/modules/staff src/modules/settings src/common src/cli` -- expected: xanh.
- `cd apps/api && TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand test/scope-matrix.e2e-spec.ts test/security-input.e2e-spec.ts test/security-production.e2e-spec.ts test/security-auth.e2e-spec.ts test/security-logs.e2e-spec.ts test/security-concurrency.e2e-spec.ts test/admin-auth-password-reset.e2e-spec.ts test/admin-auth-login.e2e-spec.ts test/logging.e2e-spec.ts test/errors.e2e-spec.ts` -- expected: xanh.
- `cd apps/admin && TZ=UTC npx vitest run src/pages/settings` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test pnpm check:caddy` -- expected: xanh (cần Docker); ghi lệnh và kết quả vào Dev Notes.
- `npx eslint . --ignore-pattern '.github/**' && npx prettier --check . '!.github/**' && pnpm typecheck && pnpm test` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test pnpm --filter api test:e2e` -- expected: xanh toàn bộ.

**Manual checks (if no CLI):**
- Người dùng làm sau (build không chờ): mở web admin qua Caddy bằng Chrome, Firefox, Safari; console không có lỗi CSP, chuông thông báo (WebSocket) chạy, logo và QR xem trước hiện được.

## Auto Run Result

Status: built

**Tóm tắt:** Gia cố bảo mật toàn API: ma trận phạm vi phủ mọi route (liệt kê từ router Express, thêm actor chưa đăng nhập và route công khai / Client API, 0 route thiếu); quét đầu vào sai trên 109 route (sửa 500 do năm 0000 bằng `MIN_YEAR` ở shared, id path qua `entityIdSchema`); body parser sau pino-http (giới hạn 100 KB, JSON hỏng có `X-Request-Id`), giới hạn multipart; test production (không lộ stack / SQL, 413, 429), SQL injection, upload sai loại, refresh token tái sử dụng, log và nhật ký không chứa bí mật, đồng thời 4 ca × 20 vòng; đăng nhập web admin giữ chỗ lượt và cấp token dưới `lockUserTokens`; ba việc treo: SMTP phải nhập lại mật khẩu khi đổi máy chủ / tài khoản, vô hiệu link đặt lại cũ, chỉ STAFF nhận link quên mật khẩu; `docker/Caddyfile` (CSP, header) và `pnpm check:caddy` với Caddy thật; `pnpm audit --audit-level high` sạch nhờ `overrides`.

**File đổi:**
- `packages/shared/src/schemas/ids.ts` (+ spec), `audit-logs.ts`, `orders.ts`, `announcements.ts`, `settings.ts`, `index.ts` (+ spec) -- `entityIdSchema`, `MIN_YEAR`, `isoInstant`, `SMTP_PASSWORD_REENTER_MESSAGE`, `smtpPasswordReentryRequired`.
- `apps/api/src/main.ts`, `common/logging/logging.module.ts`, `common/http/client-ip.ts`, `common/validation/{uuid,multipart}.ts` (+ spec), ba controller upload -- body parser sau pino-http, IP client trong log, id qua Zod, giới hạn multipart.
- `apps/api/src/modules/admin-auth/{admin-auth,login-attempts,password-reset,refresh-tokens}.service.ts`, `staff/staff.service.ts`, `settings/settings.service.ts`, `cli/reset-admin-password.ts` (+ spec) -- giữ chỗ lượt đăng nhập, cấp token dưới khóa, vô hiệu link đặt lại, chỉ STAFF nhận link, SMTP nhập lại mật khẩu.
- `apps/admin/src/pages/settings/smtp-card.tsx` (+ test) -- ô mật khẩu bắt buộc khi đổi máy chủ / tài khoản.
- `apps/api/test/scope-matrix.e2e-spec.ts`, `security-{input,production,auth,logs,concurrency}.e2e-spec.ts`, `support/{routes,jpeg-images,probe.module,scope-actors,create-test-app}.ts`, sửa `logging`, `settings-api`, `admin-auth-password-reset` e2e -- bộ test bảo mật.
- `docker/Caddyfile`, `docker/README.md`, `apps/api/test/caddy/caddy.caddy-spec.ts`, `test/jest-caddy.json`, `apps/api/package.json`, `package.json` -- Caddy và lệnh `check:caddy`.
- `pnpm-workspace.yaml`, `pnpm-lock.yaml` -- `overrides` `effect ^3.22.1`, `unzipper ^0.12.5`.
- `docs/planning/architecture.md` (mục 3, 11, 12), `docs/planning/ux-design.md` (3.12), `deferred-work.md` (mục 2, 4, 5 đã xử lý).

**Review (quick, 7 phát hiện):** patch 4 -- medium 1 (link quên mật khẩu tạo song song với đổi email / tắt / xóa mềm vẫn sống: ghi dưới `lockUserTokens`, đọc lại user), low 3 (log IPv6 bị gộp /64; ghi sai "cùng major" cho `unzipper`; chú thích hàm SMTP). Reject 3 -- low: bộ quét cho qua 2xx (2xx nhiều chỗ hợp lệ, đòi 4xx cần bảng kỳ vọng từng route; điều bắt buộc "không 5xx, đúng định dạng" đã kiểm); low: lượt song song khi `failures + pending >= 5` nhận 423 "tạm khóa" dù chưa khóa (theo thiết kế giữ chỗ, hiếm, sửa cần mã lỗi mới); false: cổng hoàn thành (thay `pnpm lint` theo chỉ dẫn người dùng, e2e chạy lại xanh). Không defer.

**Đề xuất review tiếp:** `false` (patch: high 0, medium 1, low 3).

**Kiểm tra (sau patch):** `pnpm audit --audit-level high` mã 0 (13 moderate); `npx eslint . --ignore-pattern '.github/**'` và `npx prettier --check . '!.github/**'` sạch (`pnpm lint` không dùng vì `.github/modernize/` chưa track của công cụ khác); `pnpm typecheck` sạch; `pnpm test` xanh (shared 849, api 1610, admin 744, vn-tz 225); `TEST_DATABASE_URL=…/license_test pnpm --filter api test:e2e` 72 file / 1720 test xanh; `pnpm check:caddy` 8/8 xanh, Docker sạch sau chạy.

**Rủi ro còn lại:**
- Lượt đăng nhập web admin song song khi đã sai 4 lần (hoặc ≥ 6 lượt cùng lúc) nhận 423 "tạm khóa 15 phút" dù chưa khóa; lượt tuần tự sau đó bình thường.
- Giữ nguyên, chờ PO: quên mật khẩu chỉ chịu giới hạn chung 300 / phút / IP; access token còn dùng tới 15 phút sau đổi mật khẩu (sửa cần migration); cache guard 30 giây; STAFF thấy `ip` / `userAgent` trong nhật ký khách.
- Việc của repo app desktop (chuyển PO): sự kiện `backend-ready` đưa cổng và token engine tới webview bất kể license gate.
- Kiểm tra Caddy chưa chạy trên Linux (api nghe `0.0.0.0` ở Linux); trên Docker Desktop phép kiểm "log không có IP Caddy" yếu vì api thấy socket 127.0.0.1. Caddy chưa nén (Story 7.3).
- Kiểm thử thủ công trên trình duyệt qua Caddy (Chrome, Firefox, Safari: lỗi CSP, chuông WebSocket, xem trước logo / QR) chưa làm.
