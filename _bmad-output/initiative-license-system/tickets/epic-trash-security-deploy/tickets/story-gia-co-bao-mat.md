---
id: 2
type: story
title: "Gia cố bảo mật"
parent: epic-trash-security-deploy
covers: [R2]
after: [1, 'epic-platform-admin-users', 'epic-customers-orders-activation', 'epic-license-api', 'epic-web-notifications', 'epic-stats-reports']
refined: true
hitl: false
risk: high
---

# Gia cố bảo mật

## Description

Mọi endpoint của API do Epic 1–6 tạo ra và các route thùng rác của Story 7.1 được rà soát theo NFR-01 và architecture mục 11, và được canh giữ bằng test bảo mật tự động: ma trận phạm vi phủ mọi route, đầu vào sai không gây lỗi 500, SQL injection, upload sai loại, refresh token tái sử dụng, log không chứa bí mật, toàn vẹn dữ liệu khi xác nhận đơn đồng thời (NFR-11), và rate limit cùng khóa đăng nhập tính theo IP client khi chạy sau Caddy thật. Story xử lý ba việc bảo mật còn treo của Epic 1 (deferred-work mục 2, 4 và mục hoãn của plan Story 1.7) theo lựa chọn ở Notes. Story tạo `docker/Caddyfile` (proxy `/api`, `/ws`, phục vụ bản build admin, CSP và header bảo mật) và cách chạy Caddy thật ở máy dev; Story 7.3 dùng lại file đó cho production.

## Requirements

1. **Ma trận phạm vi phủ mọi route** (R2; TCCN 2; C1)
   **Given** app api dựng đủ mọi module (Epic 1–7) như khi chạy thật
   **When** một test liệt kê mọi route HTTP đã đăng ký (method và path) dưới `/api/admin`, `/api/client` và `/api/health`, rồi so với dòng của ma trận phạm vi
   **Then** mỗi route có ít nhất một dòng ma trận (ADMIN, STAFF A, STAFF B với dữ liệu của A, chưa đăng nhập; mã mong đợi) hoặc nằm trong danh sách route ngoài phạm vi nhân viên (công khai, Client API) kèm mã mong đợi khi thiếu hoặc sai token; test báo tên từng route còn thiếu và trượt khi có
   **And** ma trận có dòng cho các route còn thiếu lúc viết ticket (`/auth*`, `/settings*`, `GET /banks`, `/audit-logs*`, `/api/health`) và cho mọi route của Story 7.1; STAFF B nhận `404` với mọi route có `:id` của khách, đơn, thiết bị, phiên của A, `403` với mọi route chỉ ADMIN; chạy xanh trong `pnpm --filter api test:e2e`

2. **Đầu vào sai không gây 500, mọi endpoint có Zod** (R2; TCCN 1; architecture 7; C5)
   **Given** danh sách route của TCCN 1
   **When** gọi mỗi route (với quyền phù hợp) bằng đầu vào sai: id không phải UUID, số âm hoặc quá lớn, chuỗi rất dài, sai kiểu, thiếu trường bắt buộc, JSON hỏng, ngày không hợp lệ (ví dụ năm 0000 ở bộ lọc nhật ký), upload sai tên trường hoặc nhiều file
   **Then** phản hồi là `400` (hoặc `401`, `403`, `404`, `413` theo quyền và kích thước) theo định dạng `{ error: { code, message, details } }`, không bao giờ `500`
   **And** mọi route nhận body, query hoặc params kiểm tra bằng schema Zod từ `packages/shared`; danh sách route và schema của nó ghi vào Dev Notes

3. **Không lộ stack trace, giới hạn body, throttler mặc định** (R2; TCCN 1; architecture 11)
   **Given** api chạy với `NODE_ENV=production`
   **When** một route ném lỗi không lường trước (route thử trong test); gửi JSON hỏng; gửi body JSON vượt giới hạn; gọi một route admin 301 lần trong một phút từ cùng IP; gọi check hoặc heartbeat 31 lần trong một phút bằng cùng phiên
   **Then** lỗi bất ngờ trả `500 { error: { code: "INTERNAL_ERROR", message, details } }` không có stack, đường dẫn file, câu SQL hay tên bảng; JSON hỏng trả `400` không có stack; body vượt giới hạn trả `413 PAYLOAD_TOO_LARGE`; lượt 301 và lượt 31 nhận `429 RATE_LIMITED`
   **And** giới hạn body của JSON và của upload (logo 1 MB, ảnh biên lai 5 MB) ghi vào Dev Notes; mọi route không có ngoại lệ throttle riêng đều chịu giới hạn mặc định 300 lượt / phút / IP

4. **SQL injection ở ô tìm kiếm** (R2; TCCN 2; C1)
   **Given** dữ liệu mẫu của A và B; mọi endpoint nhận chuỗi tìm kiếm tự do (`q` hoặc tương đương) lúc build (lúc viết ticket chỉ có `GET /customers?q`; các story Epic 2–7 có thể thêm), danh sách ghi vào Dev Notes
   **When** A và ADMIN gọi từng endpoint với `q` là `' OR '1'='1`, `%`, `_`, `\`, `'; DROP TABLE "Customer"; --`, `$1`
   **Then** mọi phản hồi là `200` (hoặc `400` nếu schema từ chối) chỉ chứa dòng có chứa đúng chuỗi đó (không có dòng nào với dữ liệu mẫu), không `500`
   **And** A không bao giờ thấy dòng của B; sau test mọi bảng còn nguyên số dòng

5. **Upload sai loại** (R2; TCCN 2; architecture 11)
   **Given** endpoint upload logo (`POST /settings/company/logo`) và ảnh biên lai (`POST /orders/:id/confirm`)
   **When** gửi file văn bản đổi tên `.png`, GIF, SVG có script, PDF, file vượt giới hạn; và (lượt khác) một ảnh JPEG thật gửi kèm `Content-Type` sai
   **Then** mỗi lượt sai loại nhận `400` (vượt giới hạn: `413`) với mã lỗi chuẩn, đơn không được xác nhận và không file nào được ghi vào `UPLOAD_DIR`
   **And** JPEG thật với `Content-Type` sai vẫn được nhận vì loại file xét theo magic bytes (`detectImageType`, Story 1.9), không theo header

6. **Refresh token tái sử dụng** (R2; TCCN 2; architecture 11)
   **Given** người dùng web admin đăng nhập và làm mới token hai lần
   **When** gửi lại refresh token đầu tiên sau hơn 10 giây; và (lượt khác) gửi lại token vừa bị xoay trong vòng 10 giây
   **Then** lượt đầu nhận `401`, cả họ token bị thu hồi và token mới nhất cũng không dùng được nữa
   **And** lượt sau được cấp token mới cùng họ (ngoại lệ 10 giây); hai ca nằm trong bộ test bảo mật

7. **Log không chứa bí mật** (R2; TCCN 3; NFR-01, NFR-09; C3)
   **Given** log của api được chụp trong test và các giá trị bí mật biết trước
   **When** chạy: đăng nhập admin đúng và sai, làm mới token, đổi mật khẩu, quên và đặt lại mật khẩu (link có token), tạo nhân viên và reset mật khẩu nhân viên, tạo khách và reset mật khẩu khách, đăng nhập phần mềm, check, heartbeat, đổi mật khẩu phần mềm, lưu SMTP và gửi email thử, một lỗi 500
   **Then** không dòng log nào chứa mật khẩu, mật khẩu tạm, access token, refresh token, token đặt lại, token phiên phần mềm, mật khẩu SMTP hay khóa bí mật ở dạng gốc; header `Authorization`, `Cookie`, `Set-Cookie`, `Referer` bị che
   **And** không dòng `AuditLog` nào tạo ra trong các bước đó chứa các giá trị trên

8. **`pnpm audit`** (R2; TCCN 4)
   **Given** `pnpm-lock.yaml` lúc build
   **When** chạy `pnpm audit --audit-level high`
   **Then** lệnh trả mã 0, hoặc mỗi lỗ hổng high / critical còn lại có lý do ghi trong Dev Notes (chưa có bản sửa, không chạm tới đường chạy thật) kèm gói và advisory
   **And** gói được nâng vẫn đúng bảng phiên bản architecture mục 3 (nâng major thì ghi lý do), `pnpm lint && pnpm typecheck && pnpm test` và e2e vẫn xanh

9. **Rate limit và khóa đăng nhập theo IP client sau Caddy thật** (R2; TCCN 5; architecture 11, 12)
   **Given** Caddy thật (image Docker, `docker/Caddyfile`) đứng trước api; hai client ở hai IP khác nhau (ví dụ hai container trong cùng mạng Docker)
   **When** client 1 đăng nhập sai 5 lần cùng một username, ở web admin (`POST /api/admin/auth/login`) và ở phần mềm (`POST /api/client/auth/login`); client 1 gửi tiếp với header `X-Forwarded-For` giả; client 2 đăng nhập đúng cùng username; client 1 gọi 301 lượt trong cùng một phút tới một route admin
   **Then** ở cả hai cổng đăng nhập, client 1 bị khóa đăng nhập 15 phút, kể cả khi gửi `X-Forwarded-For` giả, còn client 2 đăng nhập được; lượt thứ 301 trong cùng phút của client 1 nhận `429`, client 2 vẫn gọi được
   **And** log của api ghi IP của client, không ghi IP của Caddy; lệnh chạy kiểm tra này ghi vào Dev Notes kèm kết quả

10. **CSP và header của Caddy cho trang admin** (R2; TCCN 1; NFR-01)
    **Given** Caddy với `docker/Caddyfile` phục vụ bản build `apps/admin` và proxy `/api`, `/ws` tới api
    **When** gọi trang admin (`/`, một route sâu như `/customers`, một file tĩnh) qua Caddy
    **Then** phản hồi có `Content-Security-Policy` cho trang admin (ít nhất `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; route sâu trả `index.html`; `/api/health` và `/ws` đi tới api
    **And** `index.html` của bản build không có script nội tuyến bị CSP chặn (kiểm bằng test đọc file build)

11. **Mật khẩu SMTP khi đổi máy chủ hoặc tài khoản** (R2; deferred-work mục 2; Open question ở Notes, phương án a)
    **Given** SMTP đã lưu với mật khẩu; ADMIN mở trang Cấu hình (`pass` hiện `"••••"`)
    **When** ADMIN gửi `PUT /settings/smtp` đổi `host` hoặc `user` mà vẫn để `pass` là `"••••"`; và (lượt khác) chỉ đổi cổng hoặc email người gửi với `"••••"`
    **Then** lượt đầu nhận `400 VALIDATION_ERROR` với thông điệp tiếng Việt yêu cầu nhập lại mật khẩu, cấu hình đã lưu không đổi và không có email thử nào gửi tới máy chủ mới; lượt sau lưu được và giữ mật khẩu cũ
    **And** trên form SMTP, đổi máy chủ hoặc tài khoản thì ô mật khẩu thành bắt buộc

12. **Link đặt lại mật khẩu cũ bị vô hiệu** (R2; deferred-work mục 4; Open question ở Notes, phương án a)
    **Given** nhân viên S có một link đặt lại mật khẩu chưa dùng, còn hạn
    **When** lần lượt (mỗi ca một link mới): S tự đổi mật khẩu; ADMIN reset mật khẩu S; ADMIN đổi email của S; ADMIN tắt S; ADMIN xóa mềm S; CLI `reset-admin-password` cho một Admin có link chưa dùng
    **Then** sau mỗi thao tác, `POST /auth/reset-password` với link cũ nhận `400 RESET_TOKEN_INVALID` và mật khẩu không đổi
    **And** link tạo sau thao tác vẫn dùng được như Story 1.7

13. **Quên mật khẩu chỉ cho nhân viên** (R2; PRD FR-04; mục hoãn của plan Story 1.7; Open question ở Notes, phương án b)
    **Given** SMTP đã cấu hình; một ADMIN và một STAFF đều có email
    **When** gửi `POST /auth/forgot-password` với username của ADMIN, rồi username của STAFF (schema `adminForgotPasswordSchema` chỉ có `username`)
    **Then** cả hai nhận đúng một phản hồi chung như nhau (không lộ tài khoản có tồn tại hay không); ADMIN không nhận email và không có `PasswordResetToken` mới; STAFF nhận link như Story 1.7
    **And** Admin quên mật khẩu dùng CLI `reset-admin-password` (FR-04); trang đăng nhập không đổi

14. **Toàn vẹn khi thao tác đồng thời trên một khách** (R2; NFR-11; architecture 6.4; C2)
    **Given** khách K có hạn còn 10 ngày và hai đơn chờ thanh toán O1 (30 ngày), O2 (1 tháng)
    **When** gửi song song: xác nhận O1 và O2; (lượt khác) hai lần xác nhận cùng O1; (lượt khác) xác nhận một đơn cùng lúc ADMIN đặt hạn tùy chỉnh cho K; (lượt khác) xác nhận một đơn cùng lúc ADMIN void một đơn hoàn tất khác của K
    **Then** hai đơn khác nhau đều hoàn tất và hạn cuối bằng kết quả chạy lần lượt theo `computeNewExpiry`; cùng một đơn chỉ một lượt thành công, lượt kia nhận `409`; các ca còn lại không có `500` hay deadlock và hạn cuối khớp với một thứ tự chạy lần lượt
    **And** mỗi thao tác thành công có đúng một dòng nhật ký; chạy lặp ít nhất 20 lần trong test không ca nào trượt

## Boundaries

- Story này không đổi quyền, phạm vi hay mã lỗi của endpoint nào ngoài ba việc ở TCCN 11–13; chỗ lệch tìm thấy khi rà soát mà không phải lỗi bảo mật thì ghi vào Dev Notes cho PO, không tự sửa.
- `docker/Caddyfile` ở story này phục vụ được ở máy dev (địa chỉ cục bộ); Dockerfile, `docker-compose.yml` production, TLS theo domain thật, HSTS, sao lưu: Story 7.3.
- Chạy nhiều instance api (bộ đếm, cache trong bộ nhớ): ngoài phạm vi (architecture mục 1, ADR-10).
- Must not change: ngoại lệ 10 giây của refresh token (architecture 11); khóa đăng nhập theo username + IP, không theo user (FR-05); cookie refresh `Secure; HttpOnly; SameSite=Strict; Path=/api/admin/auth`; CORS chỉ `ADMIN_ORIGIN`; định dạng envelope (AGENTS.md quy tắc 8).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/epic-trash-security-deploy.md, section Requirements (R2)
- design — docs/planning/ux-design.md mục 3.12 (Cấu hình › SMTP: ô mật khẩu bắt buộc khi đổi máy chủ hoặc tài khoản, TCCN 11)
- epics — docs/planning/epics.md › Epic 7, Story 7.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 1 (một instance), 6.4, 7, 7.1, 7.2, 8.5, 11, 12, 13 (ma trận phạm vi)
- prd — docs/planning/PRD.md mục 3, 5.1 (FR-04, FR-05), 5.7 (FR-76), 5.15 (FR-133), 6 (NFR-01, NFR-09, NFR-11)
- deferred — _bmad-output/initiative-license-system/deferred-work.md (mục 2, 4)
- plan — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quen-mat-khau-web-admin-plan.md (mục `deferred`: link đặt lại cho ADMIN, link cũ)
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 3.1 (rate limit sau proxy), 3.5 (refresh nhiều tab)
- rules — AGENTS.md quy tắc 1, 4, 7, 9, 10

## Notes

- Open question: deferred-work mục 2. Gửi `"••••"` giữ mật khẩu SMTP đã lưu kể cả khi đổi `host` hoặc `user` (Decision 2026-12-03 của Story 1.9), nên phiên ADMIN bị chiếm có thể trỏ SMTP về máy chủ của kẻ tấn công và bấm gửi email thử để nhận mật khẩu đã giải mã. Phương án: (a) đổi `host` hoặc `user` thì phải nhập lại mật khẩu; (b) giữ như cũ, chấp nhận rủi ro. Build không người giám sát làm theo (a) (TCCN 11).
- Open question: deferred-work mục 4. Link đặt lại còn hạn (tối đa 30 phút) vẫn dùng được sau khi mật khẩu hoặc email bị đổi bằng đường khác. Phương án: (a) vô hiệu mọi `PasswordResetToken` chưa dùng của user khi tự đổi mật khẩu (Story 1.6), Admin reset mật khẩu, đổi email, tắt, xóa mềm (Story 1.10) và CLI `reset-admin-password` (Story 1.2); (b) giữ như cũ. Build không người giám sát làm theo (a) (TCCN 12).
- Open question: plan Story 1.7 (mục `deferred`). `PasswordResetService.request` gửi link cho cả ADMIN có email, trong khi PRD FR-04 viết "Admin quên mật khẩu thì dùng lệnh CLI trên server"; architect-review mục 1.9 thêm `SEED_ADMIN_EMAIL` lại gợi ý Admin cũng nhận link. Phương án: (a) giữ, Admin có email cũng nhận link; (b) chỉ STAFF nhận link, Admin dùng CLI. Build không người giám sát làm theo (b) (TCCN 13): đúng chữ FR-04, an toàn hơn (chiếm hộp thư Admin không chiếm được tài khoản quyền cao nhất) và đổi lại được. Cách sửa theo plan: thêm `role: STAFF` vào điều kiện `findFirst` của `request()` (`apps/api/src/modules/admin-auth/password-reset.service.ts`).
- Assumption: test liệt kê route lấy danh sách từ app Nest đã dựng (router của Express hoặc metadata controller qua `DiscoveryService`), không gõ tay; route công khai và Client API nằm trong một danh sách riêng có mã mong đợi. Ma trận hiện ở `apps/api/test/scope-matrix.e2e-spec.ts` (`rows()`, `createScopeActors`, mỗi request một `X-Forwarded-For` 203.0.113.x để không chạm giới hạn 300 lượt / phút); hai actor STAFF không bao giờ là đích của route ghi (reset mật khẩu, sửa, xóa làm request sau của actor hỏng). Mỗi story Epic 3–6 tự thêm dòng của mình; story này kiểm đủ và bù chỗ thiếu.
- Assumption: CSP cho trang admin: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. `style-src 'unsafe-inline'` vì Ant Design chèn thẻ `<style>` (CSS-in-JS); ảnh QR và logo xem trước dùng `blob:` / `data:`; WebSocket `/ws` cùng origin. Trình duyệt nào chặn `wss` cùng origin với `'self'` thì thêm `wss://<domain>` ở Story 7.3. API giữ CSP mặc định của `helmet()`.
- Assumption: Caddy chạy ở máy dev bằng image `caddy` ghim tag (ghi lý do và tag vào Dev Notes, C5), cấu hình ở `docker/Caddyfile` (thư mục `docker/` đã giữ chỗ cho file này, `docker/README.md`); kiểm tra TCCN 9, 10 là một lệnh riêng (ví dụ script trong `scripts/`) cần Docker, không nằm trong `pnpm test`; build chạy lệnh đó và ghi kết quả. Địa chỉ site đọc từ biến môi trường `DOMAIN` (`{$DOMAIN}` trong Caddyfile, mặc định `localhost`), cùng tên với Story 7.3, để Story 7.3 đặt domain thật. Cập nhật `docker/README.md` (cách chạy Caddy ở máy dev, biến `DOMAIN`).
- Throttler hiện có: `IpThrottlerGuard` (`apps/api/src/common/throttle/ip-throttler.guard.ts`) đếm theo khóa `${name}:${tracker}`, tracker là `clientIp()` (`apps/api/src/common/http/client-ip.ts`: `req.ips[0] ?? req.ip`, chuẩn hóa IPv6); `app.set('trust proxy', 1)` ở `apps/api/src/app.setup.ts`. `trust proxy` = 1 nghĩa là Caddy phải là proxy duy nhất trước api; thêm CDN hay proxy khác thì phải đổi (ghi vào `docs/VAN-HANH.md` ở Story 7.3). Proxy của Vite khi dev không gửi `X-Forwarded-For`.
- Endpoint tìm kiếm của TCCN 4: chỉ endpoint nhận chuỗi tìm kiếm tự do (lúc viết ticket là `GET /customers?q`; bộ lọc theo id, enum, ngày không tính). Build liệt kê lại từ mã lúc làm (ví dụ tìm schema có trường `q`) và ghi vào Dev Notes.
- Lỗ hổng nhỏ đã biết từ plan, xử lý trong TCCN 2, 3: bộ lọc ngày của nhật ký với năm 0000 / 0001 trả 500 (plan Story 1.8); upload sai tên trường hoặc nhiều file trả `400 BAD_REQUEST` thay vì `VALIDATION_ERROR` (plan Story 1.9, chấp nhận nếu vẫn là 400); request bị body-parser từ chối (JSON hỏng, quá lớn) không có dòng log và `X-Request-Id` vì body-parser chạy trước pino-http (plan Story 1.3; sửa nếu rẻ, không thì ghi Dev Notes).
- Rủi ro đã chấp nhận trong các plan, rà lại và ghi kết luận vào Dev Notes (sửa nếu là lỗi bảo mật thật, không thì để nguyên): CLI `reset-admin-password` và đăng nhập không giữ `lockUserTokens` (plan Story 1.4); cache guard 30 giây có thể lưu lại user cũ ngay sau `invalidate`; đăng nhập sai song song có thể vượt mốc 5 lần; quên mật khẩu chỉ chịu giới hạn chung 300 lượt / phút; access token còn hiệu lực tới 15 phút sau đổi hoặc reset mật khẩu; reset mật khẩu khách ngoài phạm vi vẫn tốn một lần băm Argon2 trước khi trả 404 (plan Story 2.5); STAFF thấy `ip`, `userAgent` trong `GET /customers/:id/audit` (rủi ro còn lại chờ PO ghi trong plan Story 2.5, chưa phải Decision; story này chỉ ghi kết luận, không tự ẩn hai trường).
- Đã có sẵn để mở rộng: `apps/api/test/security.e2e-spec.ts` (CORS, helmet, cookie), `logging.e2e-spec.ts` và `apps/api/test/support/capture-stream.ts` (chụp log), `customer-detail.e2e-spec.ts` (mật khẩu tạm không vào log), `admin-auth-refresh.e2e-spec.ts` (tái sử dụng refresh token), `errors.e2e-spec.ts` (`PAYLOAD_TOO_LARGE`). Jest ẩn tên test khi biến `AI_AGENT` hoặc `CLAUDECODE` được đặt: bỏ hai biến và dùng `--verbose` để xem (plan Story 2.2).
- `pnpm audit` cần mạng tới registry npm; không có mạng thì build dừng `blocked` với lý do đó, không đánh dấu đạt.
- Không commit `.env`, khóa Ed25519 hay file chụp log có bí mật (AGENTS.md quy tắc 9); giá trị bí mật trong test là chuỗi giả sinh trong test.
- Kiểm tra thêm (risk high): đối chiếu danh sách route của TCCN 1 với bảng architecture mục 7.1, 7.2; route có trong mã mà không có trong tài liệu (hoặc ngược lại) ghi vào Dev Notes cho PO / architect.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): mở web admin qua Caddy bằng Chrome, Firefox, Safari; xem console không có lỗi CSP, chuông thông báo (WebSocket) vẫn chạy, xem trước logo và QR hiện được. Ghi kết quả vào Dev Notes.
