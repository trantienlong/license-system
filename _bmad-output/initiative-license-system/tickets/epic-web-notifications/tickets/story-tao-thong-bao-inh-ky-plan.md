---
title: 'Story 5.1: Tạo thông báo định kỳ'
type: feature
ticket: '1'
created: '2026-12-12'
status: built
baseline_revision: '5d829c7aa0ef78133304dbdf49f6860974199fd4'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-web-notifications/tickets/story-tao-thong-bao-inh-ky.md'
warnings: [oversized]
deferred:
  - summary: >-
      AGENTS.md quy tắc 1 (và architecture 6.3) chưa ghi ngoại lệ cho tác vụ hệ thống: NotificationsCron đọc khách và đơn trực tiếp (không qua CustomerScopeService) vì không có người gọi; PO / PM cần quyết định có ghi ngoại lệ này vào quy tắc hay không.
    evidence: |-
      notifications.cron.ts (expiringSoon, expired, pendingLong) gọi thẳng tx.customer.findMany / tx.order.findMany. AGENTS.md dòng 19 nói "Ngoại lệ duy nhất" là doanh thu, số đơn, hoa hồng theo creditedToId. Ticket 5.1 (Notes) và architecture 9 chỉ định cron quét toàn bộ khách, cron tự thêm deletedAt: null; phạm vi được bảo đảm bằng chọn người nhận (người phụ trách + Admin) và visibleWhere khi đọc / đẩy (e2e TCCN 6 xanh). Không lộ dữ liệu; rủi ro là story hoặc reviewer sau chỉ đọc AGENTS.md coi đoạn code này là vi phạm. Sửa cần chạm AGENTS.md (file ngữ cảnh agent) nên không tự sửa trong build.
    location: >-
      apps/api/src/modules/notifications/notifications.cron.ts; AGENTS.md quy tắc 1
    severity: low
---

<intent-contract>

## Intent

**Problem:** Chưa có tác vụ định kỳ: không ai tạo `EXPIRING_SOON`, `EXPIRED`, `ORDER_PENDING_LONG`; bản ghi `ORDER_COMPLETED_BY_STAFF` của Story 2.9 được ghi nhưng không đẩy realtime; `RefreshToken`, `PasswordResetToken` hết hạn không bao giờ bị xóa (FR-90, 91, 94, A8; architecture 9; deferred-work mục 3; ticket 5.1 TCCN 1–10).

**Approach:** Cài `@nestjs/schedule`; `NotificationsCron` (mỗi giờ + một lượt nền khi khởi động) và `TokenCleanupCron` (03:00 giờ VN) chạy trong một transaction tương tác giữ `pg_try_advisory_xact_lock` riêng cho cron, ghi qua `NotificationsService.create(tx, …)` rồi `publish` sau commit; `OrdersService.confirmInTx` chuyển sang cùng đường ghi và trả các dòng vừa chèn để ba nơi gọi đẩy sau commit. Biến `CRON_ENABLED` (mặc định true) để e2e tắt cron cho kết quả xác định.

## Boundaries & Constraints

**Always:**
- Người nhận `EXPIRING_SOON`, `EXPIRED`, `ORDER_PENDING_LONG`: `customer.ownerId` (kể cả khi người đó đang bị tắt) ∪ mọi Admin `role ADMIN, isActive true, deletedAt null`, gộp trùng. `ORDER_PENDING_LONG` theo người phụ trách hiện tại của khách, không theo `createdById` của đơn.
- `EXPIRING_SOON`: `deletedAt: null` AND `customerStatusWhere(EXPIRING_SOON, now, warnDays)`. `EXPIRED`: `deletedAt: null` AND `recentlyExpiredWhere(now)` (chưa khóa, `now − 7 ngày < expiresAt ≤ now`; Open question phương án a). `ORDER_PENDING_LONG`: `status PENDING`, `createdAt < now − 72 giờ`, khách chưa xóa mềm. `warnDays` đọc `SettingsService.get('license')` mỗi lượt; `now` từ `CLOCK`.
- `dedupeKey`: `EXPIRING_SOON:{customerId}:{expiresAt.toISOString()}`, `EXPIRED:{customerId}:{expiresAt.toISOString()}`, `ORDER_PENDING_LONG:{orderId}`. Ghi chỉ qua `NotificationsService.create(tx, data)` (createManyAndReturn + skipDuplicates); đẩy chỉ qua `NotificationsService.publish(rows)` sau khi transaction commit, chỉ với dòng thật sự vừa chèn.
- Khóa: `SELECT pg_try_advisory_xact_lock(${CRON_LOCK_NS}::int4, ${key}::int4)` trong `prisma.$transaction(async (tx) => …, { timeout: CRON_TX_TIMEOUT_MS })`; không lấy được thì trả `null` ngay, không ghi gì. Không gian khóa mới `CRON_LOCK_NS` ("CRON"), khóa thứ hai 1 = thông báo, 2 = dọn token. SQL thô có tham số.
- Lượt khởi động: `onApplicationBootstrap` gán `bootRun` (Promise, không await), lỗi chỉ ghi log. Handler `@Cron` và lượt khởi động không làm gì khi `env.CRON_ENABLED` false. Mọi lỗi của lượt cron chỉ ghi log, không ném ra ngoài.
- Tiêu đề / nội dung tiếng Việt, giờ VN qua `formatVnDateTime` (`dd/MM/yyyy HH:mm`): `EXPIRING_SOON` "Khách sắp hết hạn" / "{fullName} ({code}) hết hạn lúc {giờ}"; `EXPIRED` "Khách đã hết hạn" / "{fullName} ({code}) hết hạn lúc {giờ}, chưa gia hạn"; `ORDER_PENDING_LONG` "Đơn chờ thanh toán quá 3 ngày" / "Đơn {transferCode} của {fullName} ({code}) chờ từ {giờ tạo đơn}".
- Ghim chính xác `@nestjs/schedule` 6.1.3 (12.x chỉ chạy ESM, api là CommonJS); lockfile chỉ một bản `cron`. Thêm dòng bảng phiên bản architecture mục 3.

**Never:**
- Không đổi kết quả, mã lỗi, thứ tự khóa, audit hay transaction của `OrdersService.confirm` / `confirmInTx` / Gia hạn nhanh / tạo khách "Kích hoạt ngay"; Admin xác nhận vẫn không tạo thông báo. Không sửa `customerStatusWhere`.
- Không ghi audit cho thông báo do cron tạo hay lượt dọn token. Không đụng `ClientSession`. Không xóa refresh token còn hạn dù đã bị thu hồi.
- Không gửi email / Telegram / Zalo. Không sửa web admin, gateway, API `/notifications*` (Story 5.2). Không làm `login-summary`, hộp thoại tóm tắt, trang `/notifications` (ref 5.3).
- Không dùng `pg_try_advisory_lock` theo phiên gọi rời trên pool. Không cộng ngày tay vào hạn dùng.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Khóa đang bị giữ | Test giữ `pg_advisory_xact_lock(CRON_LOCK_NS, 1)` ở transaction khác, gọi `cron.run()` | Trả `null` ngay, 0 bản ghi, không phát; nhả khóa rồi `run()` tạo bình thường | No error expected |
| Chạy song song | `Promise.all([run(), run()])` nhiều vòng, mỗi vòng thêm dữ liệu mới | Tổng bản ghi luôn bằng một lượt | No error expected |
| `CRON_ENABLED=false` | App e2e mặc định | Không có lượt khởi động; gọi handler `@Cron` không truy vấn gì | No error expected |
| Lượt khởi động | DB có khách sắp hết hạn, app tạo với `cronEnabled: true` | `await cron.bootRun` xong thì có thông báo; job `notifications` có `cronTime.source` `0 * * * *`, job `token-cleanup` `0 3 * * *` zone `Asia/Ho_Chi_Minh` | Lỗi lượt khởi động: log, app vẫn chạy |
| Người phụ trách là Admin | k của Admin X | X nhận đúng một bản ghi | No error expected |
| Không có gì mới | Chạy lại cùng `now` | `{ created: 0 }`, không gọi `gateway.emitToUser` | No error expected |
| Xác nhận đơn | STAFF confirm qua `POST /orders/:id/confirm`, `POST /orders?confirm=true`, `POST /customers` `ACTIVATE_NOW` | Sau commit, socket Admin nhận `notification:new` rồi `notification:count` | Transaction lỗi (409, 422, rollback): không phát; ADMIN confirm: không tạo, không phát |
| Dọn token | RT hết hạn, RT còn hạn đã thu hồi, RT còn hạn; PRT hết hạn (đã / chưa dùng), PRT còn hạn | Chỉ token `expiresAt <= now` bị xóa; `ClientSession` nguyên | Khóa bị giữ: `null` |

</intent-contract>

## Code Map

- `apps/api/src/modules/notifications/notifications.service.ts` -- `create(client, data)` (createManyAndReturn + skipDuplicates, trả `{id, recipientId}`), `publish(rows)` (lọc người nhận hoạt động + `visibleWhere`, lỗi chỉ log, không ném). Dùng lại, không sửa.
- `apps/api/src/modules/notifications/notifications.module.ts` -- thêm provider `NotificationsCron`, import `SettingsModule` (chỉ kéo `FilesModule`, `LicenseSignerModule`: không vòng). Cập nhật JSDoc.
- `apps/api/src/modules/customers/customer-status.ts` -- `customerStatusWhere(EXPIRING_SOON)` = `{ locked:false, expiresAt:{ gt: now, lt: vnStartOfDayAfter(now, warnDays+1) } }`, không có `deletedAt`. Thêm `recentlyExpiredWhere` cạnh đó.
- `apps/api/src/common/time/vnTime.ts` -- `VN_ZONE`, `vnStartOfDayAfter`; Luxon. Thêm `formatVnDateTime`.
- `apps/api/src/common/time/clock.ts` -- `CLOCK`; `apps/api/src/config/config.module.ts` -- `ENV`; `apps/api/src/config/env.ts` -- `envSchema` (thêm `CRON_ENABLED`); `env.spec.ts` có `toEqual` mặc định và kiểm `.env.example`.
- `apps/api/src/modules/plans/plans.service.ts:24-34`, `apps/api/src/modules/admin-auth/refresh-tokens.service.ts:18,53` -- mẫu không gian khóa advisory (`0x50_4c_41_4e`) và spec kiểm chuỗi SQL (`plans.service.spec.ts:64`).
- `apps/api/src/modules/orders/orders.service.ts` -- `confirm` (dòng 378, `receipts.run` bọc `$transaction`), `create` nhánh confirm (dòng 358), `confirmInTx` (dòng 500; ghi `tx.notification.createMany` ở dòng 636–660). Constructor dòng 282.
- `apps/api/src/modules/customers/customers.service.ts:395-485` -- `create` `ACTIVATE_NOW` gọi `orders.confirmInTx` trong transaction trả `{ row, order }`.
- `apps/api/src/modules/orders/orders.module.ts`, `apps/api/src/modules/customers/customers.module.ts` -- thêm import `NotificationsModule`.
- `apps/api/src/modules/orders/orders.service.spec.ts` (mock `tx.notification.createMany` dòng 164, assert dòng 836, 858; `new OrdersService(` dòng 232; spy `confirmInTx` dòng 1404), `apps/api/src/modules/customers/customers.service.spec.ts` (mock `confirmInTx` dòng 282; `new CustomersService(` dòng 293).
- `apps/api/src/modules/admin-auth/admin-auth.module.ts` -- thêm provider `TokenCleanupCron`. Refresh token còn hạn ⇔ `expiresAt > now` (`refresh-tokens.service.ts:118`).
- `apps/api/src/app.module.ts` -- thêm `ScheduleModule.forRoot()`.
- `apps/api/test/setup/global-setup.ts` -- đặt `process.env.CRON_ENABLED ??= 'false'` trước `loadRepoEnv()` (như `LOG_LEVEL`).
- `apps/api/test/support/create-test-app.ts` -- thêm tùy chọn `cronEnabled` (override `ENV` bằng `{ ...loadEnv(process.env), CRON_ENABLED: true }`).
- `apps/api/test/support/sales-data.ts` -- `createCustomer` (có `expiresAt`, `locked`, `isTrial`, `deletedAt`), `createOrder` (thêm `createdAt?`). `test/support/client-sessions.ts` `setLicenseSettings`; `test/support/scope-actors.ts`; `test/support/admin-users.ts` `createAdminUser`; `test/support/socket-client.ts` (`connectSocket`, `waitForEvents`, `settle`, `closeAll`, `baseUrlOf`); `test/support/fake-clock.ts`.
- `apps/api/test/notifications-socket.e2e-spec.ts` -- mẫu e2e socket (`app.listen(0)`, FakeClock đứng yên).
- Route dùng trong e2e: `POST /api/admin/customers/transfer-owner`, `POST /api/admin/customers/:id/set-expiry`, `GET /api/admin/customers?status=EXPIRING_SOON`, `POST /api/admin/orders/:id/confirm`, `POST /api/admin/orders?confirm=true`.
- `docs/planning/architecture.md` -- mục 3 (bảng phiên bản), 9, 12 (biến môi trường); `.env.example`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- `pnpm --filter api add -E @nestjs/schedule@6.1.3`; kiểm lockfile một bản `cron` -- thư viện của story.
- [x] `apps/api/src/config/env.ts`, `env.spec.ts`, `.env.example`, `apps/api/test/setup/global-setup.ts` -- `CRON_ENABLED`: `true` | `false`, rỗng = không đặt, mặc định true, sai thì "phải là true hoặc false"; `.env.example` dòng chú thích `# CRON_ENABLED=true` kèm giải thích; e2e mặc định false -- e2e xác định.
- [x] `apps/api/src/common/time/vnTime.ts`, `vnTime.spec.ts` -- `formatVnDateTime(d)` → `dd/MM/yyyy HH:mm` giờ VN; test đúng khi `TZ=UTC` và ranh giới nửa đêm VN -- nội dung thông báo.
- [x] `apps/api/src/modules/customers/customer-status.ts`, `customer-status.spec.ts` -- `RECENTLY_EXPIRED_DAYS = 7`, `recentlyExpiredWhere(now)`; JSDoc: Story 5.3 `login-summary` dùng chung, ghép vào `customerWhere`; test ranh giới `now`, `now − 7 ngày` -- TCCN 4, Story 5.3.
- [x] `apps/api/src/common/cron/cron-lock.ts`, `cron-lock.spec.ts` -- `CRON_LOCK_NS = 0x43_52_4f_4e`, `CronLockKey { NOTIFICATIONS: 1, TOKEN_CLEANUP: 2 }`, `CRON_TX_TIMEOUT_MS = 120_000`, `tryCronLock(tx, key): Promise<boolean>`; spec kiểm chuỗi SQL và tham số -- TCCN 1.
- [x] `apps/api/src/modules/notifications/notifications.cron.ts`, `notifications.cron.spec.ts`, `notifications.module.ts` -- theo Design Notes; spec: dữ liệu ghi (người nhận gộp, owner là Admin, owner bị tắt vẫn nhận, `dedupeKey`, tiêu đề, nội dung), khóa bị giữ thì không ghi không phát, không có dòng mới thì không `publish` hoặc `publish([])` không phát, `CRON_ENABLED` false thì không chạy, lỗi chỉ log -- TCCN 1–7, 9.
- [x] `apps/api/src/modules/admin-auth/token-cleanup.cron.ts`, `token-cleanup.cron.spec.ts`, `admin-auth.module.ts` -- `@Cron('0 3 * * *', { name: 'token-cleanup', timeZone: VN_ZONE })`; `run()` xóa `expiresAt <= now` của hai bảng trong transaction có khóa key 2; log số dòng -- TCCN 10.
- [x] `apps/api/src/app.module.ts` -- `ScheduleModule.forRoot()` -- lịch chạy.
- [x] `apps/api/src/modules/orders/orders.service.ts`, `orders.module.ts`, `orders.service.spec.ts` -- inject `NotificationsService`; `confirmInTx` ghi bằng `notifications.create(tx, data)` (cùng `data` như cũ) và trả `ConfirmedOrder { order, notifications }`; `confirm` và `create` (confirm) gọi `publish` sau `receipts.run` (ngoài callback, để lỗi không xóa ảnh của đơn đã commit) rồi trả `order`; spec: publish sau commit với đúng dòng, transaction lỗi không publish, ADMIN không create -- TCCN 8.
- [x] `apps/api/src/modules/customers/customers.service.ts`, `customers.module.ts`, `customers.service.spec.ts` -- transaction trả thêm `notifications` (rỗng khi không xác nhận), `publish` sau `receipts.run`; spec cập nhật mock `confirmInTx` -- TCCN 8.
- [x] `apps/api/test/support/create-test-app.ts`, `apps/api/test/support/sales-data.ts` -- `cronEnabled`, `createOrder({ createdAt })` -- e2e.
- [x] `apps/api/test/notifications-cron.e2e-spec.ts` -- FakeClock, `cron.run()` gọi trực tiếp, `beforeEach` xóa `Notification`, `Order`, `Customer` của test trước (hoặc so theo id của test); TCCN 1 (khóa), 2, 3 (gia hạn bằng `set-expiry`), 4, 5 (chuyển bằng `transfer-owner`), 6 (phần bản ghi), 7 (so với `GET /customers?status=EXPIRING_SOON` của A), 9 (`TZ=UTC`, 2027-01-08 23:30 VN → 09/01 00:30 VN), chạy song song 5 vòng -- e2e cron.
- [x] `apps/api/test/notifications-cron-boot.e2e-spec.ts` -- tạo dữ liệu bằng `new PrismaService()` trước app, `createTestApp({ clock, cronEnabled: true })`, `await cron.bootRun`, kiểm bản ghi và lịch của hai job qua `SchedulerRegistry`, rồi `stop()` mọi job -- TCCN 1.
- [x] `apps/api/test/notifications-realtime.e2e-spec.ts` -- `app.listen(0)`; socket Admin, A, B: cron tạo cho Admin → `notification:new` từng dòng + `notification:count`; chạy lại → không sự kiện (`settle`); B không nhận sự kiện về khách của A; STAFF confirm (cả `?confirm=true`) → Admin nhận; confirm lỗi 409 → không; Admin confirm → không bản ghi, không sự kiện -- TCCN 6, 8.
- [x] `apps/api/test/token-cleanup.e2e-spec.ts` -- dữ liệu như I/O Matrix + một `ClientSession` cũ; `run()`; kiểm đúng các dòng còn lại -- TCCN 10.
- [x] `docs/planning/architecture.md` -- mục 3 dòng `@nestjs/schedule (Story 5.1) | 6.1.3 | 12.x chỉ chạy ESM, api là CommonJS`; mục 9 thêm một câu: khóa là `pg_try_advisory_xact_lock` trong transaction tương tác (lý do ở Design Notes), điều kiện `EXPIRED` loại khách bị khóa và đã xóa (`recentlyExpiredWhere`); mục 12 thêm `CRON_ENABLED` -- tài liệu khớp code.
- [x] `_bmad/method/scripts/tickets.py` -- từ gốc worktree: `uv run _bmad/method/scripts/tickets.py --project-root "$(pwd)" note epic-web-notifications 3 "Story 5.1: điều kiện EXPIRED cho login-summary là recentlyExpiredWhere(now) ở apps/api/src/modules/customers/customer-status.ts (chưa khóa, now − 7 ngày < expiresAt ≤ now, không có deletedAt), ghép làm extra của CustomerScopeService.customerWhere như customerStatusWhere."`; chép vào Implementation Notes -- bàn giao trong epic.

**Acceptance Criteria:**
- Given DB có khách sắp hết hạn chưa có thông báo, when api khởi động với cron bật, then lượt khởi động tạo thông báo cho khách đó mà không chờ đầu giờ, và job thông báo được lên lịch `0 * * * *`; given test đang giữ khóa advisory của cron ở kết nối khác, when cron chạy, then trả về ngay không tạo bản ghi, nhả khóa rồi chạy lại thì tạo bình thường (TCCN 1).
- Given `warnDays` 2, A phụ trách k1 (còn 2 ngày), k2 (3 ngày), k3 (khóa, 1 ngày), k4 (xóa mềm, 1 ngày), hai Admin hoạt động và một Admin bị tắt, when cron chạy hai lần, then chỉ k1 có đúng một `EXPIRING_SOON` cho A và mỗi Admin hoạt động với `dedupeKey` đúng dạng, Admin bị tắt không có, lần hai không thêm bản ghi và không phát sự kiện (TCCN 2).
- Given k1 đã có `EXPIRING_SOON`, when k1 được gia hạn rồi đồng hồ tới lúc lại còn ≤ 2 ngày và cron chạy, then mỗi người nhận có thêm đúng một bản ghi cho `expiresAt` mới, bản cũ giữ nguyên (TCCN 3).
- Given khách hết hạn 1 giờ trước, 8 ngày trước, và khách bị khóa hết hạn 1 ngày trước, when cron chạy hai lần, then chỉ khách đầu có đúng một `EXPIRED` cho người phụ trách và mỗi Admin hoạt động (TCCN 4).
- Given A tạo đơn chờ Đ1 (4 ngày trước) cho k rồi Admin chuyển k sang B, k còn Đ2 chờ (2 ngày) và Đ3 đã hủy (5 ngày), when cron chạy hai lần, then B và mỗi Admin hoạt động có đúng một `ORDER_PENDING_LONG` cho Đ1, A không có, Đ2 và Đ3 không có (TCCN 5).
- Given A có khách sắp hết hạn, vừa hết hạn, đơn chờ quá 3 ngày và B có khách sắp hết hạn, cả hai mở socket, when cron chạy, then không bản ghi nào của B gắn khách / đơn của A và ngược lại, socket của B không nhận sự kiện về khách của A (TCCN 6).
- Given `warnDays` 2, A có khách thử k5 (1 ngày), k6 (3 ngày), khách trả phí k7 (2 ngày), when cron chạy, then k5, k7 có `EXPIRING_SOON` cho A và Admin, k6 không, và tập khách có `EXPIRING_SOON` của A bằng tập của `GET /customers?status=EXPIRING_SOON` khi A gọi (TCCN 7).
- Given Admin mở socket, when cron tạo thông báo mới cho Admin, nhân viên xác nhận một đơn, Admin xác nhận đơn khác, then socket Admin nhận `notification:new` cho từng bản ghi vừa tạo và `notification:count` mới chỉ sau commit; cron chạy lại không tạo gì thì không phát; xác nhận lỗi không phát; Admin xác nhận không có thông báo (TCCN 8).
- Given `TZ=UTC`, `warnDays` 2, k8 hết hạn 10/01 23:59:59 VN, k9 11/01 23:59:59 VN, đồng hồ 08/01 23:30 VN, when cron chạy, tiến tới 09/01 00:30 VN, chạy lại, then lượt đầu chỉ k8, lượt sau thêm k9 và k8 không có bản ghi thứ hai (TCCN 9).
- Given các `RefreshToken` / `PasswordResetToken` như I/O Matrix, when cron dọn dẹp chạy, then chỉ token hết hạn bị xóa, refresh token còn hạn đã thu hồi giữ nguyên, `ClientSession` không đổi (TCCN 10).
- Given bản cài đặt đã xanh, when tạm (1) gửi cho mọi nhân viên thay vì người phụ trách, (2) bỏ `skipDuplicates`, (3) lấy người nhận `ORDER_PENDING_LONG` theo người tạo đơn, then e2e TCCN 6, 2, 5 lần lượt đỏ; kết quả ghi vào Implementation Notes và file được trả lại nguyên (checksum trùng).

## Implementation Notes

**Thư viện:** `@nestjs/schedule` 6.1.3 (ghim chính xác; 12.x có `"type": "module"`, chỉ chạy ESM, api là CommonJS). Lockfile chỉ một bản `cron` (4.4.0), dùng chung `luxon` 3.7.2 với api. Đã thêm dòng vào bảng phiên bản architecture mục 3.

**Quyết định nhỏ:**
- Khóa chống chạy chồng: `pg_try_advisory_xact_lock(CRON_LOCK_NS "CRON", khóa)` trong `prisma.$transaction(async (tx) => …, { timeout: 120_000 })` (`apps/api/src/common/cron/cron-lock.ts`), khóa 1 = thông báo, 2 = dọn token. Lý do không dùng `pg_try_advisory_lock` theo phiên (architecture 9): với pool của Prisma, lệnh khóa và lệnh nhả gọi rời có thể chạy trên hai kết nối khác nhau và khóa bị kẹt; khóa giao dịch giữ trên kết nối của transaction (mọi lệnh của lượt chạy cùng một kết nối) và tự nhả khi commit / rollback. Đã ghi vào architecture mục 9.
- `EXPIRED` theo phương án a: `recentlyExpiredWhere(now)` (chưa khóa, `now − 7 × 24 giờ < expiresAt ≤ now`, không có `deletedAt`), đặt cạnh `customerStatusWhere` trong `customer-status.ts`; cron tự thêm `deletedAt: null`. Không sửa `customerStatusWhere`.
- `NotificationsCron.run()` public, trả `{ created }` hoặc `null` (khóa bị giữ). Handler `@Cron('0 * * * *', { name: 'notifications' })` và lượt khởi động (`onApplicationBootstrap` gán `bootRun`, không await) bọc `tick()` bắt mọi lỗi và chỉ ghi log. `publish(created)` gọi sau commit kể cả khi rỗng (`publish([])` không đọc, không phát: có test ở `notifications.service.spec.ts`).
- `TokenCleanupCron` ở `AdminAuthModule`: `@Cron('0 3 * * *', { name: 'token-cleanup', timeZone: 'Asia/Ho_Chi_Minh' })`, xóa `expiresAt <= now` của `RefreshToken` và `PasswordResetToken` trong transaction có khóa 2, log số dòng; không lọc `revokedAt` / `usedAt` (token còn hạn đã thu hồi được giữ), không đụng `ClientSession`. Không ghi audit cho cron.
- `OrdersService.confirmInTx` trả `ConfirmedOrder { order, notifications }`: STAFF ghi `ORDER_COMPLETED_BY_STAFF` qua `NotificationsService.create(tx, data)` (cùng `data` như Story 2.9), ADMIN trả `[]` và không gọi `create`. `confirm`, `create` (`confirm=true`) và `CustomersService.create` (`ACTIVATE_NOW`) gọi `publish` sau `receipts.run` (ngoài callback, để lỗi không xóa ảnh của đơn đã commit), trước khi trả response. Kết quả, mã lỗi, thứ tự khóa, audit, transaction không đổi (unit và e2e cũ của Story 2.9 / 2.11 vẫn xanh).
- `NotificationsModule` import `SettingsModule` (chỉ kéo `FilesModule`, `LicenseSignerModule`: không vòng); `OrdersModule`, `CustomersModule` import `NotificationsModule`.
- `CRON_ENABLED`: `true` / `false`, rỗng = không đặt, mặc định true, sai thì "phải là true hoặc false". E2E đặt `false` trong `global-setup.ts` (trước `loadRepoEnv()`); `createTestApp({ cronEnabled })` override `ENV`. Job vẫn có trong `SchedulerRegistry` khi tắt (handler kiểm cờ), `ScheduleModule` dừng job khi `app.close()`.
- `formatVnDateTime(d)` (`dd/MM/yyyy HH:mm` giờ VN) trong `vnTime.ts`. Nội dung: "Khách sắp hết hạn" / "{fullName} ({code}) hết hạn lúc {giờ}"; "Khách đã hết hạn" / "… hết hạn lúc {giờ}, chưa gia hạn"; "Đơn chờ thanh toán quá 3 ngày" / "Đơn {transferCode} của {fullName} ({code}) chờ từ {giờ tạo đơn}".
- Phạm vi (AGENTS.md quy tắc 1): cron là tác vụ hệ thống, phạm vi bảo đảm bằng chọn người nhận (người phụ trách = phạm vi STAFF của `customerWhere`, cộng Admin); khi đọc và khi đẩy, `NotificationsService` lọc lại qua `visibleWhere`. Lập luận ghi trong JSDoc của `NotificationsCron`.
- E2E: đơn tạo qua API có `createdAt` là giờ thật của DB, còn cron dùng `FakeClock` (2027): test cron tạo đơn chờ bằng `createOrder({ createdAt })` tương đối với đồng hồ giả.

**Bàn giao trong epic:** đã chạy `tickets.py note epic-web-notifications 3 "Story 5.1: điều kiện EXPIRED cho login-summary là recentlyExpiredWhere(now) ở apps/api/src/modules/customers/customer-status.ts (chưa khóa, now − 7 ngày < expiresAt ≤ now, không có deletedAt), ghép làm extra của CustomerScopeService.customerWhere như customerStatusWhere."`; ghi chú nằm ở `## Notes` của `story-hop-thoai-tom-tat-khi-ang-nhap-va-trang-tat-ca-thong-bao.md`.

**Kiểm thử (2026-12-12, worktree, DB `license_test_w3`):**
- `pnpm lint`, `pnpm typecheck`: xanh. `pnpm test`: xanh (shared 19 file, api 56 suite / 1119 test, admin 35 file, `test:vn-tz` 2 suite / 126 test).
- `pnpm --filter api test -- notifications cron-lock token-cleanup customer-status vnTime orders.service customers.service env`: 11 suite / 449 test xanh.
- `TEST_DATABASE_URL=…/license_test_w3 pnpm --filter api test:e2e`: 44 suite / 793 test xanh (gồm 4 file mới: `notifications-cron` 11 test, `notifications-cron-boot` 1, `notifications-realtime` 2, `token-cleanup` 3). Cảnh báo `DeprecationWarning: Calling client.query() when the client is already executing a query` do Prisma 7 adapter-pg chạy truy vấn con song song trong transaction; đã có sẵn ở e2e cũ (`customers`, `admin-tools`), không do story này.
- `pnpm --filter @license-system/shared build && pnpm --filter api build`: build được.
- Chạy song song: `Promise.all([run(), run()])` 5 vòng, mỗi vòng thêm 1 khách sắp hết hạn và 1 đơn chờ quá 3 ngày: tổng bản ghi luôn bằng một lượt (6 mỗi vòng), luôn có một lượt tạo đủ 6.
- Kiểm thử đột biến (sửa tạm rồi chép lại bản sao lưu; sha256 của `notifications.cron.ts` và `notifications.service.ts` trùng trước / sau):
  1. Gửi cho mọi nhân viên đang hoạt động thay vì người phụ trách (bỏ `role: ADMIN` ở `activeAdminIds`, bỏ `ownerId` khỏi người nhận): e2e TCCN 6 đỏ (`created` 16 thay vì 12).
  2. Bỏ `skipDuplicates` ở `NotificationsService.create`: e2e TCCN 2 đỏ (lần chạy thứ hai lỗi `Unique constraint failed … Notification_recipientId_dedupeKey_key`; TCCN 3, 9 cũng đỏ).
  3. Lấy người nhận `ORDER_PENDING_LONG` theo `order.createdById`: e2e TCCN 5 đỏ (A nhận, B không).
- Kiểm thử thủ công (`pnpm dev`, Admin mở web ở một trình duyệt, nhân viên xác nhận đơn ở trình duyệt khác, Admin thấy toast và badge tăng): **chưa làm**, người dùng làm sau.

**Rủi ro / để ý:** lượt khởi động chạy nền ngay sau `app.init()`; nếu DB chưa sẵn sàng lượt đó chỉ ghi log lỗi, lượt đầu giờ kế tiếp chạy lại. Notification `createdAt` dùng `now()` của DB (giờ thật), không theo `CLOCK`.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 2, false 1, maybe-false 0
- findings:
  - `[low]` `[defer]` `notifications.cron.ts` (`expiringSoon`, `expired`, `pendingLong`) đọc khách và đơn bằng `tx.customer.findMany` / `tx.order.findMany`, không qua `CustomerScopeService`, trong khi AGENTS.md quy tắc 1 ghi "Ngoại lệ duy nhất" là doanh thu / số đơn / hoa hồng — đã kiểm: đúng là truy vấn trực tiếp, nhưng ticket 5.1 (Notes) và architecture 9 chỉ định cron quét toàn bộ khách và tự thêm `deletedAt: null`; nhân viên chỉ nhận thông báo về khách mình phụ trách (e2e TCCN 6 xanh, đột biến 1 đỏ) và `visibleWhere` lọc lại khi đọc / đẩy, nên không lộ dữ liệu. Hại thật nhưng nhỏ: story hoặc reviewer sau chỉ đọc AGENTS.md có thể coi là vi phạm. Sửa cần chạm AGENTS.md (file ngữ cảnh agent) nên hoãn, ghi vào `deferred` để PO / PM quyết định có ghi ngoại lệ "tác vụ hệ thống" vào quy tắc 1 / architecture 6.3.
  - `[false]` `[reject]` `orders.service.ts` `confirm` / `create` và `customers.service.ts` `create` gọi `await this.notifications.publish(...)` không try/catch, nên lỗi đẩy sau commit sẽ thành 500 (retry nhận 409 / `USERNAME_TAKEN`), trái JSDoc "lỗi đẩy chỉ ghi log"; test "keeps the receipt image…" khóa hành vi reject — bác: `NotificationsService.publish` (Story 5.2) bọc `publishTo` của từng người nhận trong try/catch chỉ ghi log, phần nhóm theo người nhận là thuần, nên `publish` không bao giờ reject; kết cục 500 không xảy ra. JSDoc đúng với hợp đồng của `publish`; test ghi rõ là giả định (mock reject) và chỉ kiểm ảnh của đơn đã commit không bị xóa.
  - `[low]` `[patch]` `docs/planning/architecture.md` mục 9: gạch đầu dòng `EXPIRED` (dòng 897) thiếu "chưa khóa, chưa xóa", dòng 900 còn "Ghi bằng `createMany({ skipDuplicates: true })`", mâu thuẫn với câu bổ sung và code; Story 5.3 đọc mục này để dựng `login-summary` — đã sửa (subagent implement): `EXPIRED` ghi "khách chưa xóa, chưa khóa, `now - 7 ngày < expiresAt ≤ now` (`recentlyExpiredWhere(now)`, cron thêm `deletedAt: null`)"; dòng ghi đổi sang `NotificationsService.create` (`createManyAndReturn({ skipDuplicates: true })`) rồi `publish` sau commit; bỏ phần trùng ở câu về khóa; ngoặc của `login-summary` dẫn `recentlyExpiredWhere(now)`. Sau sửa: lint, typecheck, `pnpm test`, toàn bộ e2e (`license_test_w3`, 44 suite / 793 test), build shared và api đều xanh.

## Design Notes

**`NotificationsCron.run()`** (public để e2e gọi trực tiếp; handler `@Cron` và lượt khởi động bọc `tick()` bắt lỗi):

```ts
async run(): Promise<{ created: number } | null> {
  const now = this.clock.now();
  const { warnDays } = await this.settings.get('license');
  const created = await this.prisma.$transaction(async (tx) => {
    if (!(await tryCronLock(tx, CronLockKey.NOTIFICATIONS))) return null;
    const admins = await activeAdminIds(tx);
    const data = [...await this.expiringSoon(tx, now, warnDays, admins), ...await this.expired(tx, now, admins), ...await this.pendingLong(tx, now, admins)];
    return this.notifications.create(tx, data);
  }, { timeout: CRON_TX_TIMEOUT_MS });
  if (created === null) return null;
  await this.notifications.publish(created);
  return { created: created.length };
}
```

Người nhận của một khách: `new Set([ownerId, ...admins])`. Khóa `xact` thay cho `pg_try_advisory_lock` (architecture 9): khóa theo phiên trên pool của Prisma có thể bị khóa và nhả ở hai kết nối khác nhau; khóa giao dịch tự nhả khi commit / rollback và mọi lệnh của lượt chạy cùng một kết nối. Ghi lý do vào Implementation Notes.

**Phạm vi (AGENTS.md quy tắc 1):** cron là tác vụ hệ thống, không có người gọi để dựng `customerWhere`. Phạm vi được bảo đảm bằng cách chọn người nhận (người phụ trách = đúng phạm vi STAFF của `customerWhere`, cộng Admin); khi đọc và khi đẩy, 5.2 lọc lại qua `visibleWhere` (`CustomerScopeService`). Ghi lập luận này vào JSDoc của cron.

**Xác nhận đơn:** `confirmInTx` trả `{ order, notifications }` (STAFF: kết quả của `notifications.create(tx, data)`; ADMIN: `[]`). Mẫu ở `confirm`:

```ts
const { order, notifications } = await this.receipts.run(file, (key) =>
  this.prisma.$transaction((tx) => this.confirmInTx(tx, id, { … })));
await this.notifications.publish(notifications);
return order;
```

`publish` không ném (lỗi từng người nhận chỉ log) nên không đổi kết quả hay mã lỗi; await để sự kiện tới trước response (e2e xác định).

**Bật / tắt cron:** dùng handler kiểm `env.CRON_ENABLED` thay vì đăng ký job động: không cần import `cron` trực tiếp, job vẫn có trong `SchedulerRegistry` để kiểm lịch. `ScheduleModule` tự dừng job khi `app.close()`.

## Verification

**Commands:**
- `pnpm --filter api test -- notifications cron-lock token-cleanup customer-status vnTime orders.service customers.service env` -- expected: xanh.
- `pnpm --filter api test:vn-tz` -- expected: xanh (customer-status, vnTime dưới giờ VN).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e -- notifications token-cleanup orders customers scope-matrix` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e` -- expected: toàn bộ e2e xanh. Không dùng `license_test` hay `license_test_w2`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh; admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test`.
- `pnpm --filter @license-system/shared build && pnpm --filter api build` -- expected: build được.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: `pnpm dev`, Admin mở web ở một trình duyệt, nhân viên xác nhận một đơn ở trình duyệt khác; Admin thấy toast và badge tăng. Ghi "chưa làm" vào Implementation Notes.

## Auto Run Result

Status: built

**Tóm tắt:** Thêm tác vụ định kỳ cho api (Story 5.1).
- `NotificationsCron` chạy mỗi giờ (`0 * * * *`) và một lượt nền khi khởi động. Nó tạo `EXPIRING_SOON` (kể cả khách dùng thử), `EXPIRED` (chưa khóa, chưa xóa, hết hạn trong 7 ngày) và `ORDER_PENDING_LONG` (đơn chờ quá 72 giờ). Người nhận là người phụ trách hiện tại cộng mọi Admin đang hoạt động, gộp trùng, không tạo trùng.
- Mỗi lượt chạy trong một transaction giữ `pg_try_advisory_xact_lock` (không gian "CRON"), đẩy realtime sau commit.
- `TokenCleanupCron` chạy 03:00 giờ VN, xóa `RefreshToken` và `PasswordResetToken` hết hạn, không đụng `ClientSession`.
- Thông báo `ORDER_COMPLETED_BY_STAFF` (Story 2.9) ghi qua `NotificationsService.create` và được đẩy sau commit ở cả ba đường xác nhận: `POST /orders/:id/confirm`, `POST /orders?confirm=true`, tạo khách "Kích hoạt ngay".
- Biến `CRON_ENABLED` (mặc định true; e2e tắt).

**File thay đổi:**
- `apps/api/package.json`, `pnpm-lock.yaml`: `@nestjs/schedule` 6.1.3 (kéo `cron` 4.4.0).
- `apps/api/src/config/env.ts`, `env.spec.ts`, `.env.example`, `apps/api/test/setup/global-setup.ts`: `CRON_ENABLED`.
- `apps/api/src/common/cron/cron-lock.ts` (+ spec): không gian khóa, `tryCronLock`, timeout transaction.
- `apps/api/src/common/time/vnTime.ts` (+ spec): `formatVnDateTime`.
- `apps/api/src/modules/customers/customer-status.ts` (+ spec): `RECENTLY_EXPIRED_DAYS`, `recentlyExpiredWhere` (Story 5.3 dùng lại).
- `apps/api/src/modules/notifications/notifications.cron.ts` (+ spec), `notifications.module.ts`, `notifications.service.spec.ts`: cron thông báo.
- `apps/api/src/modules/admin-auth/token-cleanup.cron.ts` (+ spec), `admin-auth.module.ts`: cron dọn token.
- `apps/api/src/app.module.ts`: `ScheduleModule.forRoot()`.
- `apps/api/src/modules/orders/orders.service.ts`, `orders.module.ts`, `orders.service.spec.ts`: `confirmInTx` trả `{ order, notifications }`, đẩy sau commit.
- `apps/api/src/modules/customers/customers.service.ts`, `customers.module.ts`, `customers.service.spec.ts`: đẩy thông báo của "Kích hoạt ngay".
- `apps/api/test/support/create-test-app.ts`, `sales-data.ts`: `cronEnabled`, `createOrder({ createdAt })`.
- `apps/api/test/notifications-cron.e2e-spec.ts`, `notifications-cron-boot.e2e-spec.ts`, `notifications-realtime.e2e-spec.ts`, `token-cleanup.e2e-spec.ts`: e2e TCCN 1–10.
- `docs/planning/architecture.md`: mục 3 (dòng phiên bản), mục 9 (điều kiện `EXPIRED`, đường ghi, khóa giao dịch), mục 12 (`CRON_ENABLED`).
- Ticket 5.3: một dòng bàn giao (`tickets.py note`).

**Review (quick):** 3 phát hiện.
- Sửa 1 (low): architecture mục 9 còn định nghĩa `EXPIRED` và đường ghi cũ.
- Hoãn 1 (low): AGENTS.md quy tắc 1 chưa ghi ngoại lệ cho tác vụ hệ thống, cron đọc khách / đơn không qua `CustomerScopeService` (ở `deferred`, chờ PO / PM).
- Bác 1 (false): "lỗi `publish` sau commit thành 500". Lý do bác: `NotificationsService.publish` tự bắt lỗi từng người nhận nên không bao giờ reject.

**Đề xuất review tiếp:** false. Lượt này sửa 0 high, 0 medium, 1 low.

**Kiểm tra đã chạy (sau sửa):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 549, api 56 suite / 1119, admin 439, `test:vn-tz` 126).
- `TEST_DATABASE_URL=…/license_test_w3 pnpm --filter api test:e2e`: 44 suite / 793 test xanh. 4 file mới có 17 test, đã chạy và xanh từng test.
- Build shared và api: được.
- Chạy song song 5 vòng: số bản ghi bằng một lượt.
- Kiểm thử đột biến 3 trường hợp: e2e TCCN 6, 2, 5 đỏ đúng chỗ, file trả lại nguyên.
- Mọi dòng I/O Matrix có test đã chạy và xanh.

**Rủi ro còn lại:**
- Chưa kiểm thử thủ công trong trình duyệt (toast, badge khi nhân viên xác nhận đơn; người dùng làm sau).
- Lượt khởi động gặp DB chưa sẵn sàng thì chỉ ghi log, lượt đầu giờ kế tiếp chạy lại.
- `Notification.createdAt` theo giờ DB, không theo `CLOCK`.
- Ngoại lệ phạm vi của cron chưa được ghi vào AGENTS.md (đã hoãn).
