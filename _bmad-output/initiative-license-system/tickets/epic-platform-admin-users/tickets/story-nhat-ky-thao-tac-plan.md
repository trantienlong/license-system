---
title: 'Nhật ký thao tác'
type: feature
ticket: '8'
created: '2026-12-07'
status: built
baseline_revision: '360e064eebc38f167748c1de53eae51d9673ef78'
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
deferred:
  - summary: >-
      AGENTS.md quy tắc 7 chưa khớp mã: CLI ghi nhật ký bằng buildAuditLogData + prisma.auditLog.create (không qua AuditService.log), và hằng số nằm ở packages/shared/src/audit-actions.ts chứ không phải packages/shared/audit-actions.ts.
    evidence: |-
      CLI chạy ngoài Nest nên không inject được AuditService; plan chọn dùng chung hàm thuần buildAuditLogData và architecture.md §11 đã ghi điều này. Đọc đúng chữ, quy tắc 7 (lỗi chặn review) lại đòi gọi AuditService.log. Muốn sửa thì phải sửa file ngữ cảnh agent (AGENTS.md), việc này dành cho PO hoặc người giữ AGENTS.md.
    location: >-
      AGENTS.md (quy tắc 7); apps/api/src/cli/seed-admin.ts; apps/api/src/cli/reset-admin-password.ts
    severity: low
---

<intent-contract>

## Intent

**Problem:** Chưa có `AuditService`. Mọi thao tác thay đổi dữ liệu từ Story 1.6 trở đi phải ghi nhật ký (FR-120), nhưng hiện chưa có chỗ ghi, chưa có API đọc (FR-121) và trang `/audit` vẫn là trang giữ chỗ. CLI seed-admin và reset-admin-password (Story 1.2) cũng chưa ghi nhật ký.

**Approach:** Thêm `AuditService.log` (global). Service tự lấy actor, IP, user agent từ request đang chạy qua `AsyncLocalStorage` và che giá trị nhạy cảm trước khi ghi. Hằng số action và entityType đặt trong shared. Thêm API chỉ đọc `GET /api/admin/audit-logs` (lọc, phân trang) và `GET /api/admin/audit-logs/actors` (nguồn cho ô lọc người thực hiện). Trang Nhật ký là bảng chỉ đọc, mở rộng dòng để xem diff trước / sau. CLI ghi nhật ký với actor null.

## Boundaries & Constraints

**Always:**
- `log({action, entityType, entityId, customerId?, before?, after?}, db?)`. `action: AuditAction`, `entityType: AuditEntityType`: chuỗi lạ thì typecheck lỗi. `db` (tùy chọn) là transaction client để ghi chung transaction với thao tác.
- Khi có request: actor là `req.user` (`actorId`, `actorRole`), IP là `clientIp(req, 128)` (địa chỉ đầy đủ, không gộp subnet IPv6), user agent cắt còn 512 ký tự. Không có request (CLI, tác vụ nền) thì actor, ip, userAgent đều null.
- Che giá trị ở mọi độ sâu (object lồng nhau, phần tử mảng) với các khóa `password`, `passwordHash`, `newPassword`, `currentPassword`, `tempPassword`, `token`, `tokenHash`, `accessToken`, `refreshToken`, `sessionToken`, `pass` (gồm `smtp.pass` và nhóm `smtp` lưu phẳng), `privateKey`. Giá trị bị thay bằng `'[REDACTED]'`, khóa giữ nguyên. Không che khóa khác như `mustChangePassword`.
- `before` / `after` được chuẩn hóa về JSON: Date thành ISO, BigInt và Decimal thành chuỗi, bỏ `undefined`, không sửa object đầu vào. Bỏ qua thì cột là NULL.
- API đọc: `@UseGuards(JwtAdminGuard, RolesGuard)` + `@Roles(ADMIN)`. Lỗi theo `{ error: { code, message, details } }`. Schema query là Zod trong shared, frontend dùng lại.
- UI tiếng Việt. Bảng không có cột thao tác, không có nút sửa hay xóa.

**Never:**
- Không có route POST, PUT, PATCH, DELETE nào dưới `/api/admin/audit-logs`.
- Không thêm thư viện (không dùng `nestjs-cls`, không thư viện diff).
- Không tạo `common/time/vnTime.ts` (Story 2.1). Không làm xuất Excel `format=xlsx` (Story 6.1), không làm `GET /customers/:id/audit` (Story 2.5), không làm `StaffSelect` hay API `/staff` (Story 1.10).
- Không ghi audit cho login, refresh, logout (FR-120 không liệt kê).
- Không làm decorator hay interceptor `@Audit`: chưa nơi nào cần.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Ghi trong request | ADMIN (Bearer) gửi POST có body JSON, `X-Forwarded-For: X`, `User-Agent: Y` | Dòng audit có actorId, actorRole ADMIN, ip X, userAgent Y, before / after đúng | — |
| Hai request song song | Hai user khác nhau, khác IP | Mỗi dòng mang đúng actor và IP của request mình | — |
| Ngoài request | CLI seed-admin, reset-admin-password | Mỗi lệnh ghi một dòng, actor / ip / userAgent null, không chứa mật khẩu | Lệnh lỗi thì không ghi |
| Dữ liệu nhạy cảm | `{password, nested:{token}, smtp:{pass}, items:[{passwordHash}], pass, mustChangePassword}` | Các giá trị nhạy cảm thành `'[REDACTED]'`, `mustChangePassword` giữ nguyên | — |
| Lọc | `actorId`, `action`, `entityType`, `from`, `to` (`YYYY-MM-DD`, ngày VN, tính cả hai đầu) | Chỉ dòng khớp mọi điều kiện, mới nhất trước (createdAt desc, id desc), `{items,total,page,pageSize}` | — |
| Ranh giới ngày | Dòng lúc 16:59:59.999Z và 17:00:00.000Z ngày 01/12 | `from=to=2026-12-02` chỉ lấy dòng thứ hai | — |
| Query sai | `from > to`, ngày không tồn tại, `pageSize > 100`, `actorId` không phải uuid, action lạ | 400 | `VALIDATION_ERROR` |
| Quyền | STAFF / không có token | 403 / 401 | `FORBIDDEN` / `UNAUTHORIZED` |
| Sửa / xóa | PUT, PATCH, DELETE, POST tới `/audit-logs`, `/audit-logs/:id` | 404, dữ liệu không đổi | `NOT_FOUND` |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:342` -- `AuditLog` đã có migration (`id BigInt`, `actorId`, `actorRole`, `before/after Json?`). Không có relation tới `AdminUser`. Không sửa schema.
- `apps/api/src/common/http/client-ip.ts` -- `clientIp(req, prefix)`. Dùng `128` cho audit.
- `apps/api/src/modules/admin-auth/admin-auth.controller.ts:28-35` -- `USER_AGENT_MAX_LENGTH = 512` và `requestMeta`. Giữ nguyên, audit dùng cùng giới hạn.
- `apps/api/src/common/auth/{admin-request.ts,jwt-admin.guard.ts,roles.guard.ts,roles.decorator.ts}` -- `req.user: AdminMe` được guard gắn sau middleware.
- `apps/api/src/app.module.ts`, `apps/api/src/app.setup.ts` -- đăng ký module. Không thêm middleware vào `configureApp` (xem Design Notes).
- `apps/api/src/cli/{seed-admin.ts,reset-admin-password.ts}` -- có `TODO(Story 1.8)`. CLI chạy ngoài Nest, nhận `prisma` qua `CliDeps`.
- `apps/api/test/support/probe.module.ts` -- route chỉ dùng trong e2e. Thêm route ghi audit ở đây.
- `apps/api/test/cli.e2e-spec.ts` -- `beforeEach` xóa bảng; thêm xóa `auditLog`.
- `apps/api/test/support/{create-test-app.ts,admin-users.ts,admin-auth.ts}` -- tạo app, user, `LOGIN_URL`.
- `packages/shared/src/{index.ts,error-codes.ts,schemas/admin-auth.ts}` -- mẫu export, mẫu schema.
- `apps/admin/src/router.tsx` -- `pageRoute` luôn trả `PlaceholderPage`. Cần map path → trang thật.
- `apps/admin/src/navigation.ts` -- `/audit` adminOnly. Không đổi.
- `apps/admin/src/{test-utils.tsx,utils/api-error.ts,components/date-time-text.tsx,utils/vn-time.ts}` -- `renderApp`, `mockApi`, `apiErrorMessage`, `DateTimeText`, `VN_TZ`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/audit-actions.ts` -- `AuditAction` const (`ADMIN_SEED`, `ADMIN_PASSWORD_RESET`) + type; `AUDIT_ACTION_LABELS: Record<AuditAction,string>`; `AuditEntityType` (`ADMIN_USER: 'AdminUser'`) + `AUDIT_ENTITY_TYPE_LABELS`; export từ `index.ts` -- nguồn duy nhất cho action, entityType và nhãn.
- [x] `packages/shared/src/schemas/audit-logs.ts` -- `auditLogQuerySchema` (page mặc định 1, pageSize mặc định 20, tối đa 100, coerce từ chuỗi; ngày `YYYY-MM-DD` có thật; `from ≤ to`), type `AuditLogItem`, `AuditActor`, `Paginated<T>`; spec -- dùng chung backend và form.
- [x] `apps/api/src/common/audit/` -- `request-context.ts` (ALS + middleware), `audit-record.ts` (hàm thuần: chuẩn hóa JSON, che khóa, dựng data cho Prisma), `audit.service.ts`, `audit.module.ts` (Global, áp middleware cho mọi route); spec cho phần che khóa, chuẩn hóa, ngữ cảnh và một dòng `// @ts-expect-error` với action lạ -- TCCN 1-3.
- [x] `apps/api/src/cli/{seed-admin.ts,reset-admin-password.ts}` -- ghi audit trong cùng transaction: seed `ADMIN_SEED` (after: username, fullName, email, role, mustChangePassword); reset `ADMIN_PASSWORD_RESET` (before / after `mustChangePassword`); bỏ TODO -- ghi chú của ticket.
- [x] `apps/api/src/modules/audit-logs/` -- module, controller (`admin/audit-logs`: `GET /`, `GET /actors`), service (lọc, ranh giới ngày VN bằng Luxon, `count` + `findMany` trong một `$transaction`, nối tên actor bằng truy vấn thứ hai, cả user đã xóa mềm), `dto/` re-export schema; spec; đăng ký trong `app.module.ts`.
- [x] `apps/api/test/support/probe.module.ts` -- `POST /api/test-probe/audit` (JwtAdminGuard) gọi `audit.log(body)` -- để e2e kiểm tra ngữ cảnh request.
- [x] `apps/api/test/audit.e2e-spec.ts`, `apps/api/test/audit-logs.e2e-spec.ts`, `apps/api/test/cli.e2e-spec.ts` -- phủ toàn bộ I/O Matrix.
- [x] `apps/admin/src/api/audit-logs.ts` -- `useAuditLogs(query)` (giữ dữ liệu cũ khi đổi trang), `useAuditActors()`.
- [x] `apps/admin/src/utils/json-diff.ts` + test -- `diffJson(before, after)`: làm phẳng object thành đường dẫn chấm, mảng và giá trị đơn là lá; trả các trường thêm / bỏ / đổi.
- [x] `apps/admin/src/pages/audit/{audit-page.tsx,audit-diff.tsx,audit-page.test.tsx}` -- bộ lọc Người thực hiện, Hành động, Đối tượng, Khoảng ngày (`DD/MM/YYYY`). Đổi lọc thì về trang 1. Bảng gồm Thời gian, Người thực hiện ("Họ tên (username)", actor null thì "Hệ thống"), Hành động (nhãn, lạ thì hiện mã), Đối tượng (nhãn + entityId), IP; phân trang server. Dòng mở rộng là bảng Trường / Trước / Sau, không đổi gì thì "Không có thay đổi". Lỗi hiện `Alert` theo `apiErrorMessage`.
- [x] `apps/admin/src/router.tsx` -- `/audit` dùng `AuditPage`, các path khác vẫn giữ chỗ.
- [x] `docs/planning/architecture.md` -- §4: `audit/` thành "AuditService + request context (AsyncLocalStorage)"; §7.1 dòng Nhật ký thêm `GET /audit-logs/actors`; §11: AuditService là nơi che trường nhạy cảm -- giữ tài liệu khớp mã.

**Acceptance Criteria:**
- Given ADMIN mở `/audit`, when trang tải xong, then bảng hiện các dòng từ API và không có nút hay liên kết sửa, xóa.
- Given trang Nhật ký, when chọn một hành động rồi mở rộng một dòng, then request gửi `action` đó với `page=1`, và dòng mở rộng hiện từng trường thay đổi kèm giá trị trước và sau.
- Given STAFF mở `/audit`, when trang render, then thấy trang 403 và không có request nào tới `/audit-logs`.
- Given một lần gọi `log` với action ngoài `audit-actions.ts`, when chạy `pnpm typecheck`, then báo lỗi. Dòng `@ts-expect-error` trong spec giữ kiểm tra này; Implementation Notes ghi kết quả khi tạm bỏ dòng đó.

## Implementation Notes

- Thư viện: không thêm thư viện nào.
- `packages/shared`:
  - `audit-actions.ts`: nhãn `ADMIN_SEED` = "Tạo Admin đầu tiên", `ADMIN_PASSWORD_RESET` = "Đặt lại mật khẩu Admin", `AdminUser` = "Tài khoản admin". Hai bảng nhãn được `Object.freeze`.
  - `schemas/audit-logs.ts`: thêm `DEFAULT_PAGE_SIZE` (20), `MAX_PAGE_SIZE` (100) và `isCalendarDate` (kiểm tra bằng `setUTCFullYear`, không dùng thư viện ngày trong shared). Ô lọc `entityType` cũng là `z.enum(AuditEntityType)` như `action`, nên mã lạ trả 400. Lỗi `from > to` gắn vào trường `to`. `page` không có giới hạn trên: đã thử `page` = 2 147 483 648 và 9 007 199 254 740 991 thì nhận 200 với `items` rỗng, `1e300` thì 400. `before` / `after` của `AuditLogItem` có kiểu `unknown`.
- `apps/api/src/common/audit`:
  - `AuditModule` gắn middleware bằng `forRoutes('{*splat}')`. Cú pháp này khớp cả gốc và không làm Nest in cảnh báo path-to-regexp.
  - `audit-record.ts` export `toAuditJson`, `buildAuditLogData(entry, req | null)`, `SENSITIVE_KEYS`, `REDACTED`, `CIRCULAR`. So với plan, chuẩn hóa làm thêm mấy việc sau:
    - Object có `toJSON` (ví dụ Luxon `DateTime`) dùng kết quả của `toJSON`, và kết quả đó vẫn bị che khóa.
    - Tham chiếu vòng thành `'[Circular]'`. Một object được dùng hai lần (không vòng) thì vẫn ghi đủ cả hai chỗ.
    - Giống `JSON.stringify`: NaN và Infinity thành null; `undefined`, hàm trong mảng thành null. Date không hợp lệ thành null.
    - Khóa `__proto__` (body JSON có thể chứa) vẫn được ghi như dữ liệu thường, không đổi prototype.
  - `before: null` được xử lý như khi bỏ qua: cột là NULL. Khóa nhạy cảm có giá trị `undefined` bị bỏ, giống mọi giá trị `undefined` khác.
  - Request chưa đăng nhập (route công khai, ví dụ quên mật khẩu ở Story 1.7): actor là null, IP và user agent vẫn được ghi.
  - IPv6: `clientIp(req, 128)` (hàm `normalizeIp` của throttler) trả dạng `2001:db8:1:2::a/128`. Sau review, `auditIp` bỏ hậu tố `/128`, nên nhật ký lưu địa chỉ trần (`2001:db8:1:2::a`). IPv4 và IPv6 dạng IPv4-mapped vẫn lưu thành địa chỉ IPv4 thuần.
  - `createdAt` lấy `now()` của DB, không theo `CLOCK`.
  - `AuditDb = Pick<Prisma.TransactionClient, 'auditLog'>`, nên truyền được cả `PrismaService` lẫn `tx`.
- Tiền đề trong Design Notes không đúng với bộ thư viện hiện tại. Đã thử đột biến: bỏ `MiddlewareConsumer` và gắn middleware bằng `app.use` ở đầu `configureApp`. `audit.e2e-spec.ts` vẫn xanh 9/9, vì `raw-body` 3.0.2 (body-parser dùng) bind callback bằng `AsyncResource` nên ngữ cảnh ALS không mất. Vẫn giữ `MiddlewareConsumer` theo plan. Case e2e "POST có body JSON" vẫn chứng minh ngữ cảnh có mặt trong request có body, nhưng không còn phân biệt được hai cách đăng ký.
- CLI:
  - `seed-admin`: `create` và `auditLog.create` chạy trong một interactive transaction. Lỗi P2002 vẫn được bắt như cũ, và dòng nhật ký bị rollback (có e2e).
  - `reset-admin-password`: thêm `auditLog.create` vào batch transaction có sẵn. `before.mustChangePassword` lấy từ bản ghi đọc ở đầu lệnh.
  - Bỏ qua (đã có Admin) hoặc lệnh lỗi thì không ghi dòng nào (có e2e).
- `modules/audit-logs`:
  - `/actors` dùng `groupBy actorId` rồi đọc `AdminUser` (không lọc `deletedAt`). Sắp bằng `Intl.Collator('vi')` theo `fullName` rồi `username`, nên thứ tự không phụ thuộc collation của DB.
  - Không có route `GET /audit-logs/:id`, nên route này trả 404 (có e2e).
- Route thử: `POST /api/test-probe/audit` nhận thêm `?delayMs=`, để test hai request song song chồng lên nhau thật.
- Frontend:
  - `useAuditLogs` đưa query qua `auditLogQuerySchema.parse` trước khi gửi, và dùng `placeholderData: keepPreviousData`.
  - Bộ lọc là `Form layout="inline"`; `onValuesChange` đưa về trang 1. Đổi `pageSize` cũng về trang 1. Chân bảng hiện "N dòng".
  - Ô Khoảng ngày gửi `YYYY-MM-DD` của ngày đã chọn.
  - Ô Trước / Sau của bảng diff: chuỗi hiện nguyên văn, giá trị khác hiện dạng JSON; trường thêm hoặc bỏ thì ô còn lại là "—".
  - Thêm test ngoài plan: giữ dòng cũ trong lúc tải trang sau, lọc theo người thực hiện, đối tượng, khoảng ngày (gõ `DD/MM/YYYY`), dòng tạo mới (trước là "—").
- Kiểm tra thủ công `@ts-expect-error`: tạm xóa dòng `// @ts-expect-error: 'ORDER_HACK' …` trong `apps/api/src/common/audit/audit.service.spec.ts`, rồi chạy `pnpm --filter api typecheck`. Kết quả: `src/common/audit/audit.service.spec.ts(102,7): error TS2322: Type '"ORDER_HACK"' is not assignable to type 'AuditAction'.`, exit 2. Trả dòng đó lại thì typecheck xanh. Spec có thêm một dòng `@ts-expect-error` tương tự cho `entityType: 'Customer'`.
- Kiểm thử đột biến (sửa tạm rồi khôi phục):
  - Bỏ `placeholderData: keepPreviousData` thì test "keeps the current rows on screen while the next page loads" đỏ.
  - Chuyển middleware sang `app.use`: e2e vẫn xanh (xem ghi chú ở trên).
- Smoke test CLI bản build: chạy `pnpm build`, rồi chạy `node dist/cli/main.js seed-admin` và `reset-admin-password` trên DB test (`postgres-test`). Hai dòng `ADMIN_SEED` và `ADMIN_PASSWORD_RESET` có actor, IP, user agent đều NULL và không chứa mật khẩu. Đã dọn DB test sau khi thử.
- Kết quả kiểm thử:
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: xanh. shared 74 test / 6 file; api 191 test / 18 suite; admin 153 test / 14 file.
  - `pnpm --filter api test:e2e`: xanh, 163 test / 16 suite (gồm `audit`, `audit-logs`, `cli`).
  - `pnpm --filter admin build`: build được. Cảnh báo chunk > 500 kB đã có từ trước.
- Sửa sau review:
  - Cột Người thực hiện: `actorId` còn nhưng `actor` null (user đã bị xóa hẳn) thì hiện "Tài khoản đã xóa". Chỉ khi `actorId` null mới hiện "Hệ thống". Có test.
  - IPv6 lưu địa chỉ trần, không có `/128` (xem trên). Đã sửa spec và e2e.
  - Sửa chú thích của `request-context.ts`, bỏ câu về body-parser (xem đoạn về tiền đề Design Notes).
  - Trạng thái theo UX mục 5. Lần tải đầu (chưa có dữ liệu) hiện `Skeleton` thay cho bảng; các lần tải sau giữ bảng và chỉ hiện spinner của bảng. Bảng rỗng hiện `Empty.PRESENTED_IMAGE_SIMPLE` kèm câu "Không có nhật ký nào khớp bộ lọc.", không có nút. Alert lỗi giữ nguyên. Có test.
- Cần PO hoặc PM xem: AGENTS.md (quy tắc 7) và TCCN 2 ghi `packages/shared/audit-actions.ts`, còn file thật là `packages/shared/src/audit-actions.ts`.

## Plan Change Log

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 7 findings — high 0, medium 1, low 6, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Dòng có `actorId` nhưng user đã bị xóa hẳn (API trả `actor: null`) hiện "Hệ thống", tức thao tác của một người bị quy cho hệ thống — đã xác minh với `toItem` và cột Người thực hiện (e2e dòng r7). Story 7.x cho phép xóa vĩnh viễn nhân viên. Plan ghi "actor null thì Hệ thống" nhưng không nhắc trường hợp này. Đã sửa: `actorText` hiện "Tài khoản đã xóa" khi `actorId` khác null mà `actor` null, có test. Ô lọc vẫn không liệt kê người đã xóa hẳn (không còn tên), ghi ở rủi ro còn lại.
  - `[low]` `[patch]` IPv6 lưu kèm hậu tố `/128` (`normalizeIp` thêm prefix), trái với "địa chỉ đầy đủ" — đã xác minh, e2e khẳng định đúng chuỗi `2001:db8:1:2::a/128`. IPv6 phổ biến ở VN và đây là sửa trực tiếp. Đã sửa: `auditIp` bỏ hậu tố `/128`; spec và e2e chờ địa chỉ trần.
  - `[low]` `[reject]` Năm 0000 / 0001 qua `isCalendarDate` rồi làm truy vấn lỗi 500 thay vì 400 — đã xác minh: Luxon cho mốc ở năm 0 (giờ LMT), PostgreSQL báo `date/time field value out of range` với năm 0000. Không sửa: không ai lọc nhật ký theo năm 0001 trong lúc dùng bình thường, và sửa phải thêm ràng buộc khoảng năm vào schema dùng chung (thêm điều kiện, không phải sửa trực tiếp).
  - `[low]` `[patch]` Chú thích lớp trong `request-context.ts` nói `app.use` làm mất ngữ cảnh qua body-parser, điều phép thử đột biến của chính implementer đã bác bỏ — người đọc sau sẽ hiểu sai. Đã sửa: chú thích nêu lý do đúng (middleware của module chạy trước guard, store giữ `req`, request có body JSON có e2e).
  - `[low]` `[defer]` AGENTS.md quy tắc 7 chưa khớp mã: CLI không gọi `AuditService.log`, và đường dẫn hằng số khác — có thật nhưng không ảnh hưởng lúc chạy, CLI vẫn ghi nhật ký qua cùng hàm che khóa. Muốn sửa phải sửa file ngữ cảnh agent, nên ghi vào `deferred`.
  - `[low]` `[patch]` Trang Nhật ký chưa theo `ux-design.md` §5 — đã xác minh: §5 yêu cầu Skeleton cho bảng và bảng rỗng có "minh họa nhẹ + câu dẫn". Đã sửa: Skeleton thay bảng ở lần tải đầu (các lần sau giữ dòng cũ và spinner của bảng); bảng rỗng dùng `Empty.PRESENTED_IMAGE_SIMPLE` kèm câu "Không có nhật ký nào khớp bộ lọc." (không có nút vì trang chỉ đọc); có test. Phần "lỗi dùng `message.error`" không sửa: plan chủ động chọn `Alert` (trang đăng nhập cũng vậy); lỗi tải trang hiếm gặp; đổi sang toast phải thêm effect và làm bảng rỗng hiện như "không có dữ liệu".
  - `[low]` `[reject]` `flattenJson` trùng đường dẫn khi tên khóa chứa dấu chấm — đúng về lý thuyết, nhưng before / after của nhật ký là trường model Prisma và nhóm cấu hình có khóa camelCase, không có dấu chấm. Không sửa: sửa phải thêm cơ chế escape đường dẫn.

### 2026-12-08 — Review pass
- Lượt review tiếp theo (plan đã `built`). Diff được review là `360e064..4105d4b`, tức commit của story 1.8. Không lấy tới HEAD vì HEAD có thêm commit của story 1.6 (`1c16ed3`), story đó có plan riêng. Từ `4105d4b` tới HEAD, trong các file của story này chỉ `packages/shared/src/audit-actions.ts` đổi (story 1.6 thêm `PASSWORD_CHANGE`).
- verdicts: 4 findings — high 0, medium 0, low 3, false 1, maybe-false 0
- findings:
  - `[low]` `[reject]` Khi `GET /audit-logs` lỗi (lần tải đầu, hoặc khi đổi lọc / trang), bảng vẫn hiện "Không có nhật ký nào khớp bộ lọc." ngay dưới Alert lỗi — đã xác minh: TanStack Query v5 ở trạng thái `error` có `isPending` false và `data` undefined (`placeholderData` chỉ dùng khi còn `pending`), nên `audit-page.tsx:184-191` render `Table` rỗng kèm `emptyText`. Không sửa: lỗi tải hiếm gặp khi dùng bình thường, Alert ngay phía trên nêu đúng nguyên nhân, và muốn sửa phải thêm nhánh theo trạng thái lỗi. Lượt trước đã chấp nhận bảng rỗng khi lỗi (lúc bàn về `message.error`).
  - `[low]` `[reject]` Trường bị che mà đổi giá trị thì diff không hiện, dòng mở rộng báo "Không có thay đổi" — đã xác minh chuỗi `audit-record.ts:123` → `json-diff.ts:67` → `audit-diff.tsx:49`. Với mã hiện tại thì chưa xảy ra: ba lời gọi ghi nhật ký (`ADMIN_SEED`, `ADMIN_PASSWORD_RESET`, `PASSWORD_CHANGE`) không ghi khóa nhạy cảm nào. Sẽ xảy ra khi Story 1.9 (đang làm) ghi `SETTINGS_UPDATE` cả nhóm smtp (plan 1.9, dòng "Audit" của I/O Matrix) và một lần lưu chỉ đổi `pass`. Khi đó dòng nhật ký vẫn có hành động, người thực hiện, thời gian và nhóm; chỉ mất chi tiết "mật khẩu đã đổi". Không sửa: đổi riêng mật khẩu SMTP hiếm gặp, và muốn sửa phải thêm cơ chế đánh dấu mà plan chưa chốt (giá trị che khác nhau khi có đổi, hoặc nhánh riêng trong diff). Không ghi note cho ticket 1.9 được vì ticket đó đã có trạng thái (`in-progress`). Đã đưa vào rủi ro còn lại.
  - `[low]` `[defer]` AGENTS.md quy tắc 7 và TCCN 2 (epics.md) lệch với mã: CLI không gọi `AuditService.log`, đường dẫn file hằng số khác — carried: trùng dòng defer của lượt 2026-12-07. `seed-admin.ts` và `reset-admin-password.ts` vẫn dùng `buildAuditLogData` + `prisma.auditLog.create`. Không defer lại.
  - `[false]` `[reject]` Thiếu dòng ma trận phạm vi (AGENTS.md quy tắc 1) cho `GET /audit-logs` và `GET /audit-logs/actors` — bác bỏ: mẫu ma trận do Story 2.2 tạo (`epics.md:154`: các story sau đó thêm endpoint thì thêm dòng), lúc này chưa có ma trận để thêm. E2e đã phủ 401 và 403 cho STAFF ở cả hai endpoint (`audit-logs.e2e-spec.ts:321-328`). Story 7.2 TCCN 2 yêu cầu ma trận phạm vi hoàn chỉnh cho mọi endpoint, nên hai endpoint này không bị bỏ sót.

## Design Notes

**Vì sao middleware Nest, không dùng `app.use` hay interceptor.** `app.use` trong `configureApp` chạy trước body-parser. Callback `end` của body-parser chạy ngoài ngữ cảnh ALS, nên ngữ cảnh mất ở mọi request có body. Interceptor trả Observable, ALS khó đi theo. Middleware đăng ký qua `MiddlewareConsumer` chạy sau body-parser và trước guard. Store giữ tham chiếu `req`, nên lúc gọi `log` thì `req.user` (guard gắn sau) đã có. Route `forRoutes` viết theo cú pháp path-to-regexp v8 của Nest 11, không để lại cảnh báo deprecation. Case e2e "POST có body JSON" chính là phép thử cho chỗ này.

```ts
const storage = new AsyncLocalStorage<{ req: AdminRequest }>();
use(req, _res, next) { storage.run({ req }, next); }
export const currentRequest = () => storage.getStore()?.req;
```

**CLI dùng hàm thuần.** CLI không có DI, nên gọi `buildAuditLogData(entry, null)` (cùng hàm `AuditService` dùng) rồi `prisma.auditLog.create` trong transaction của lệnh. Phần che khóa chỉ nằm ở một chỗ.

**Nguồn cho ô lọc người thực hiện.** Chưa có `/staff` (Story 1.10). `GET /audit-logs/actors` trả `AuditActor[]` gồm `{id, username, fullName}` của các actorId khác null có trong nhật ký, kể cả user đã xóa mềm, sắp theo fullName. Hợp với nhật ký hơn danh sách nhân viên đang hoạt động.

**Item trả về.** Gồm `id` (chuỗi, vì BigInt), `createdAt` (ISO), `actorId`, `actorRole`, `actor: {id, username, fullName} | null` (null khi không có actor hoặc user đã bị xóa hẳn), `action`, `entityType` (kiểu `string`, để dòng cũ có mã đã bỏ vẫn đọc được), `entityId`, `customerId`, `before`, `after`, `ip`, `userAgent`.

**Ngày VN.** Dùng helper cục bộ trong `audit-logs.service.ts`: `from` thành `startOf('day')` VN, `to` thành đầu ngày VN kế tiếp (so sánh `<`). Story 2.1 sẽ gom vào `vnTime.ts`.

**Ma trận phạm vi.** Nhật ký chỉ cho ADMIN và không đi qua `CustomerScopeService`. Mẫu ma trận có từ Story 2.2. E2e của story này phủ 401, 403 và ADMIN.

## Verification

**Commands:**
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` (Docker đang chạy `postgres-test`) -- expected: xanh, kể cả ba file e2e mới hoặc đã sửa.
- `pnpm --filter admin build` -- expected: build được.

**Manual checks (if no CLI):**
- Tạm bỏ dòng `@ts-expect-error` rồi chạy `pnpm --filter api typecheck`: phải báo lỗi ở action lạ. Sau đó trả dòng đó lại.

## Auto Run Result

Status: built

**Tóm tắt:**
- `AuditService.log(entry, db?)` (global) tự lấy actor, IP (địa chỉ trần), user agent từ request qua `AsyncLocalStorage`. Middleware được đăng ký bằng `MiddlewareConsumer`.
- Service che 12 khóa nhạy cảm ở mọi độ sâu và chuẩn hóa JSON. Hằng số `AuditAction`, `AuditEntityType` cùng nhãn tiếng Việt nằm trong shared; action lạ thì typecheck lỗi.
- API chỉ đọc, chỉ ADMIN:
  - `GET /api/admin/audit-logs`: lọc theo actor, action, entityType, khoảng ngày VN; phân trang `{items,total,page,pageSize}`.
  - `GET /api/admin/audit-logs/actors`.
  - Không có route PUT/PATCH/DELETE/POST nào (404).
- CLI seed-admin và reset-admin-password ghi nhật ký (actor null) trong cùng transaction.
- Trang `/audit`:
  - Bảng chỉ đọc, lọc theo Người thực hiện, Hành động, Đối tượng, Khoảng ngày.
  - Mở rộng dòng để xem diff Trường / Trước / Sau.
  - Có Skeleton khi tải lần đầu và trạng thái rỗng theo UX §5.

**File thay đổi:**
- `packages/shared/src/audit-actions.ts` (+spec): action, entityType, nhãn.
- `packages/shared/src/schemas/audit-logs.ts` (+spec): `auditLogQuerySchema`, `isCalendarDate`, các type `AuditLogItem`, `AuditActor`, `Paginated`.
- `packages/shared/src/index.ts`: export.
- `apps/api/src/common/audit/{request-context,audit-record,audit.service,audit.module}.ts` (+spec): ngữ cảnh request, che khóa, ghi nhật ký.
- `apps/api/src/modules/audit-logs/*` (+spec): API đọc. `apps/api/src/app.module.ts`: đăng ký module.
- `apps/api/src/cli/{seed-admin,reset-admin-password}.ts`: ghi nhật ký, bỏ TODO.
- `apps/api/test/support/probe.module.ts`: route thử `POST /api/test-probe/audit`.
- `apps/api/test/{audit,audit-logs}.e2e-spec.ts` (mới), `apps/api/test/cli.e2e-spec.ts`: e2e.
- `apps/admin/src/api/audit-logs.ts`: hook `useAuditLogs`, `useAuditActors`.
- `apps/admin/src/utils/json-diff.ts` (+test): diff before / after.
- `apps/admin/src/pages/audit/{audit-page,audit-diff}.tsx` (+test): trang Nhật ký.
- `apps/admin/src/router.tsx`: `/audit` mở trang thật.
- `docs/planning/architecture.md`:
  - §4: `audit/` = AuditService + request context.
  - §7.1: thêm `GET /audit-logs/actors`.
  - §11: AuditService che trường nhạy cảm (danh sách 12 khóa).

**Review (quick, 1 lượt, 7 phát hiện):**
- Patch 4: 1 medium (người thực hiện đã xóa hẳn), 3 low (IPv6 `/128`, chú thích `request-context.ts`, trạng thái tải / rỗng theo UX §5).
- Deferred 1 (low): AGENTS.md quy tắc 7 lệch với mã.
- Rejected 2 (low):
  - Năm 0001 làm API lỗi 500: không gặp khi dùng bình thường, sửa phải thêm ràng buộc khoảng năm.
  - Khóa JSON có dấu chấm làm diff trùng đường dẫn: dữ liệu nhật ký không có khóa như vậy.
- Follow-up review recommended: `false`. Không có high; chỉ patch 1 medium (dưới ngưỡng 2).

**Kiểm thử (sau patch):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh. shared 74, api 191 (18 suite), admin 155 (14 file).
- `pnpm --filter api test:e2e`: xanh, 163 test / 16 suite (gồm `audit`, `audit-logs`, `cli`).
- `pnpm --filter admin build`: build được. Cảnh báo chunk > 500 kB đã có từ trước.
- Kiểm tra thủ công `@ts-expect-error`: bỏ dòng đó thì typecheck báo `TS2322 '"ORDER_HACK"' is not assignable to type 'AuditAction'`.
- Smoke test CLI bản build trên DB test: dòng nhật ký có actor / IP / UA null, không chứa mật khẩu.
- Ma trận I/O: cả 9 dòng có test đã chạy và xanh.

**Rủi ro còn lại:**
- Chưa thử trang Nhật ký bằng trình duyệt thật, chỉ có test Vitest và jsdom.
- Ô lọc Người thực hiện không liệt kê người đã bị xóa hẳn (không còn tên). Dòng của họ vẫn hiện "Tài khoản đã xóa".
- Design Notes của plan nêu tiền đề sai về body-parser (raw-body 3.0.2 vẫn giữ ngữ cảnh). Mã vẫn dùng `MiddlewareConsumer` và chạy đúng, nhưng không test nào bắt buộc cách đăng ký này.
- Lỗi tải trang hiện bằng `Alert` (theo plan), còn UX §5 ghi `message.error`. Cần quyết chung cho các trang danh sách sau.
- AGENTS.md quy tắc 7 chưa cập nhật (deferred).
- Ticket đã ghi note: 1.6, 1.9, 1.10 (cách ghi audit và thêm hằng số). Story 2.1 nên gom helper ngày VN trong `audit-logs.service.ts` vào `vnTime.ts`; ticket Epic 2 chưa có trong cây nên chưa ghi note được.

**Lượt review tiếp theo (2026-12-08, quick, 4 phát hiện):**
- Diff được review: `360e064..4105d4b` (commit của story 1.8).
- Patch 0. Không thêm mục deferred nào; 1 mục carried (AGENTS.md quy tắc 7, đã có trong `deferred`).
- Rejected 3:
  - Lỗi tải trang làm bảng hiện "Không có nhật ký nào khớp bộ lọc." dưới Alert (low): lỗi hiếm gặp, Alert đã nêu đúng lỗi, muốn sửa phải thêm nhánh.
  - Trường bị che đổi giá trị thì diff báo "Không có thay đổi" (low): chưa lời gọi nào ghi khóa nhạy cảm; trường hợp đổi riêng mật khẩu SMTP (Story 1.9) hiếm gặp, và muốn sửa phải thêm cơ chế đánh dấu.
  - Thiếu dòng ma trận phạm vi (false): ma trận có từ Story 2.2; 401 / 403 đã có e2e; Story 7.2 phủ mọi endpoint.
- Follow-up review recommended: `false`. Đây là lượt tiếp theo và không có patch nào mức high. Số patch theo mức: high 0, medium 0, low 0.
- Kiểm thử: lượt này không đổi mã nên không chạy lại các lệnh trong Verification. Kết quả ở trên vẫn là kết quả mới nhất cho mã của story 1.8. Lúc review, cây làm việc có plan chưa commit của story 1.9 và 1.7 do phiên khác đang làm, nên không chạy e2e để tránh dùng chung DB `postgres-test` cùng lúc.
- Rủi ro còn lại thêm:
  - Story 1.9 (đang làm) ghi `SETTINGS_UPDATE` cả nhóm smtp, `pass` bị che. Nếu một lần lưu chỉ đổi mật khẩu SMTP, dòng mở rộng báo "Không có thay đổi". Cần quyết một trong hai cách: ghi thêm cờ không nhạy cảm (ví dụ `passChanged`) ở 1.9, hoặc đổi cách che trong `audit-record.ts`. Không ghi note cho ticket 1.9 được vì ticket đó đã có trạng thái.
  - Lỗi cùng kiểu với mật khẩu tài khoản: before / after chỉ có `mustChangePassword`, nên dòng mở rộng cũng báo "Không có thay đổi" trong hai trường hợp: `PASSWORD_CHANGE` khi người dùng tự đổi mà không bị buộc (`false` → `false`), và `ADMIN_PASSWORD_RESET` khi Admin vốn đang bị buộc đổi (`true` → `true`). Tên hành động vẫn cho biết mật khẩu đã đổi.
  - Khi review, trên cây làm việc có file của phiên khác (plan story 1.9 và 1.7, chưa commit). Lượt này chỉ commit plan của story 1.8.
