---
title: 'Story 5.3: Hộp thoại tóm tắt khi đăng nhập và trang Tất cả thông báo'
type: feature
ticket: '3'
created: '2026-12-12'
status: built
baseline_revision: 'd418880fbd83d8dfad2ba92ca7b5dc9d74c83914'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-web-notifications/tickets/story-hop-thoai-tom-tat-khi-ang-nhap-va-trang-tat-ca-thong-bao.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Sau khi đăng nhập, người dùng không được nhắc số khách sắp hết hạn / vừa hết hạn trong phạm vi của mình (FR-93), và `/notifications` mới là trang giữ chỗ, `GET /notifications` chưa lọc theo loại, đã đọc (FR-95; ticket 5.3 TCCN 1–7).

**Approach:** API: `GET /api/admin/notifications/login-summary` đếm qua `CustomerScopeService.customerWhere` với `customerStatusWhere(EXPIRING_SOON)` và `recentlyExpiredWhere(now)`; `notificationListQuerySchema` thêm `type`, `read`. Web: cờ "chờ hộp thoại" trong `auth-store` bật khi đăng nhập thành công ở `/login`, Modal tóm tắt trong `AdminLayout`; trang khách đọc `status` ban đầu từ URL; trang Tất cả thông báo thay route giữ chỗ.

## Boundaries & Constraints

**Always:**
- `login-summary`: `@Get('login-summary')` trong `NotificationsController` (guard như các route khác, không `@Roles`). `expiringSoon` = `customer.count` với `scope.customerWhere(user, customerStatusWhere(CustomerStatusFilter.EXPIRING_SOON, now, warnDays))`, `expired` = `customer.count` với `scope.customerWhere(user, recentlyExpiredWhere(now))`; `now` từ `CLOCK`, `warnDays` từ `SettingsService.get('license')`; hai count trong một `$transaction([...])`. Không tự viết lại điều kiện.
- Phương án (a) cho cả hai Open question của ticket: hộp thoại chỉ sau khi đăng nhập thành công ở `/login` (kể cả qua bước buộc đổi mật khẩu), tải lại trang / mở tab mới không hiện; một nút [Xem danh sách]: `expiringSoon > 0` thì `/customers?status=EXPIRING_SOON`, ngược lại `/customers?status=EXPIRED`.
- Modal chỉ ghi phần có số > 0, nối bằng " · ": "{n} tài khoản sắp hết hạn trong {warnDays} ngày", "{m} tài khoản đã hết hạn"; `warnDays` lấy từ `useWarnDays()`.
- `GET /notifications`: `type` thuộc `NotificationType`, `read` là `'true'` / `'false'`; lọc ghép vào `extra` của `visibleWhere` (điều kiện phạm vi Story 5.2 giữ nguyên); sai thì `400 VALIDATION_ERROR`.
- Gọi API qua hook trong `apps/admin/src/api/notifications.ts`. Chuỗi giao diện tiếng Việt, nút bắt đầu bằng động từ.
- Mỗi route mới có dòng trong `apps/api/test/scope-matrix.e2e-spec.ts`.

**Never:**
- Không đổi đích [Xem danh sách] sang Lịch hết hạn: Story 6.4 (ref 6.4).
- Không sửa `customerStatusWhere`, `recentlyExpiredWhere`, `NotificationsCron`, gateway, `publish`, `JwtAdminGuard`, luồng làm mới token / khôi phục phiên / buộc đổi mật khẩu (`http.ts`, `require-auth.tsx`, `change-password-page.tsx`, `useRestoreSession`).
- Không đổi điều kiện, số đếm thẻ, cách lọc của Danh sách khách; không ghi bộ lọc ngược lên URL. Chỉ thêm đọc `status` từ URL.
- Không gọi `login-summary` (hay bật cờ) khi khôi phục phiên, khi `renderApp` có sẵn session, hay khi đang ở `/change-password`.
- Không ghi audit cho `login-summary` (chỉ đọc).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Số tóm tắt | `warnDays` 2; A: trả phí còn 2 ngày, thử còn 1 ngày, hết hạn 3 ngày trước, 10 ngày trước, khóa hết hạn 1 ngày trước; B: một khách còn 1 ngày | A `{2,1}`, B `{1,0}`, ADMIN `{3,1}`; `expiringSoon` = `counts.EXPIRING_SOON` của `GET /customers` của chính người đó | Không token 401; đang bị buộc đổi mật khẩu 403 `MUST_CHANGE_PASSWORD` (guard có sẵn) |
| Lọc API | `?type=EXPIRED&read=false&page=1&pageSize=20` | `{ items, total, page, pageSize }` chỉ `EXPIRED` chưa đọc của người gọi | `type=ABC`, `read=maybe`: 400 `VALIDATION_ERROR` |
| Hộp thoại | Đăng nhập ở `/login`, summary `{3,1}` | Modal "3 tài khoản sắp hết hạn trong 2 ngày · 1 tài khoản đã hết hạn", [Xem danh sách] [Để sau] | Summary lỗi: bỏ qua im lặng, xóa cờ |
| Không có gì | `{0,0}` / `{0,2}` | Không Modal, xóa cờ / Modal chỉ "2 tài khoản đã hết hạn" | — |
| Một lần mỗi phiên | [Để sau], chuyển trang; tải lại (khôi phục phiên); đăng xuất rồi đăng nhập | Không hiện lại; không hiện, không gọi summary; hiện lại | — |
| URL lọc khách | `/customers?status=EXPIRING_SOON`; `?status=FOO` | Thẻ "Sắp hết hạn" chọn, request có `status`; bảng không lọc | Giá trị lạ bị bỏ qua |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/notifications.ts` -- `notificationListQuerySchema` (page, pageSize); `import type { NotificationType }` phải thành import giá trị. Thêm `NotificationLoginSummary`. Spec `notifications.spec.ts` có test "drops unknown keys" dùng `type: 'SYSTEM'`: sửa theo schema mới.
- `packages/shared/src/schemas/orders.ts:194` -- mẫu query boolean `z.enum(['true','false'], { error }).transform(...)`.
- `packages/shared/src/schemas/customers.ts:238` -- `CustomerStatusFilter` (giá trị hợp lệ của `?status=`).
- `apps/api/src/modules/notifications/notifications.service.ts` -- `list` (dòng ~85) dùng `visibleWhere(user)`; thêm lọc vào `extra` chỉ với khóa có giá trị. Constructor thêm `SettingsService` (module đã import `SettingsModule`).
- `apps/api/src/modules/notifications/notifications.service.spec.ts:83` -- `new NotificationsService(`: thêm mock settings; `prisma` mock thêm `customer.count`.
- `apps/api/src/modules/notifications/notifications.controller.ts` -- thêm `@Get('login-summary')`.
- `apps/api/src/modules/customers/customer-status.ts` -- `customerStatusWhere`, `recentlyExpiredWhere`. Chỉ đọc.
- `apps/api/src/modules/customers/customers.service.ts:314-345` -- cách tính `counts` (tham chiếu, không sửa).
- `apps/api/test/notifications.e2e-spec.ts` -- helper `as`, `newUser`, `notify(recipientId, minutesAgo, extra)`; `notify` tạo `SYSTEM`, cần thêm tùy chọn `type`.
- `apps/api/test/scope-matrix.e2e-spec.ts:379-419` -- các dòng `/notifications*`.
- `apps/api/test/support/client-sessions.ts` `setLicenseSettings`, `support/sales-data.ts` `createCustomer({ ownerId, expiresAt, isTrial, locked, deletedAt })`, `support/fake-clock.ts`, `support/admin-users.ts`. Mẫu ngày ở `notifications-cron.e2e-spec.ts` (đồng hồ 2027-01-08, hạn `2027-01-10T16:59:59Z` = còn 2 ngày).
- `apps/admin/src/auth/auth-store.ts` -- thêm cờ; `clear`, `signOut` đặt lại. `setSession` được cả login và `useRestoreSession` (`api/admin-auth.ts:59`) gọi: không bật cờ trong `setSession`.
- `apps/admin/src/pages/login/login-page.tsx:84-91` -- `onSuccess`: `setSession` rồi `navigate`.
- `apps/admin/src/layouts/admin-layout.tsx` -- đặt Modal trong khung (khung không render ở `/change-password`, `RequireAuth` chuyển hướng trước `Outlet`).
- `apps/admin/src/pages/customers/customers-page.tsx:158-182` -- `useState<Filters>({})`, `updateFilters`; Segmented `value={filters.status ?? ALL}`.
- `apps/admin/src/api/notifications.ts` -- `NOTIFICATIONS_KEY`, `fetchNotifications` (parse rồi gửi `params`), `useMarkNotificationRead`, `useMarkAllNotificationsRead`, `useUnreadCount`.
- `apps/admin/src/components/notification-bell.tsx` -- `typeIcon` (private), `openItem`, `ALL_NOTIFICATIONS_PATH`.
- `apps/admin/src/router.tsx:72-75` -- route giữ chỗ `/notifications`.
- `apps/admin/src/hooks/use-warn-days.ts`, `apps/admin/src/api/settings.ts:131` `usePublicSettings`.
- `apps/admin/src/pages/audit/audit-page.tsx` -- mẫu trang danh sách có bộ lọc, Skeleton, Alert lỗi, Table phân trang.
- `apps/admin/src/test-utils.tsx` -- `renderApp(path, session?)`, `mockApi`, `isNotificationRequest`, `resetAppState` (reset store bằng `getInitialState`). Test qua form đăng nhập: `pages/login/login-page.test.tsx`, `pages/change-password/change-password-page.test.tsx`, `layouts/admin-layout.test.tsx` (handler mặc định 404).
- `apps/admin/src/utils/vn-time.ts` -- `formatRelativeTime`.
- `docs/planning/architecture.md:706` -- dòng "Thông báo web" của bảng 7.1.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/notifications.ts`, `notifications.spec.ts` -- `type: z.enum(NotificationType).optional()`, `read: z.enum(['true','false'], { error: 'read chỉ nhận true hoặc false.' }).transform((v) => v === 'true').optional()`; `NotificationLoginSummary { expiringSoon: number; expired: number }`; test: lọc hợp lệ, `type=ABC`, `read=maybe` bị từ chối đúng path, vắng thì không có khóa -- TCCN 7.
- [x] `apps/api/src/modules/notifications/notifications.service.ts`, `notifications.service.spec.ts` -- `list` lọc `type`, `read` (`readAt: null` / `{ not: null }`); `loginSummary(user)` theo Always; spec: where của list có lọc, không lọc thì where như cũ; where của hai count (STAFF, ADMIN) đúng điều kiện và `warnDays` từ settings -- TCCN 1, 7.
- [x] `apps/api/src/modules/notifications/notifications.controller.ts` -- `@Get('login-summary')` trả `NotificationLoginSummary` -- TCCN 1.
- [x] `apps/api/test/notifications-login-summary.e2e-spec.ts` (file mới: DB sạch nên số của ADMIN xác định) -- dữ liệu I/O Matrix (thêm một khách của A đã xóa mềm còn 1 ngày, không tính), FakeClock, `setLicenseSettings({ warnDays: 2 })`; so A, B, ADMIN và so `expiringSoon` với `counts.EXPIRING_SOON` của `GET /api/admin/customers`; 401 không token; 403 `MUST_CHANGE_PASSWORD` -- TCCN 1.
- [x] `apps/api/test/notifications.e2e-spec.ts` -- describe "filters (Story 5.3 TCCN 7)": A có `EXPIRED`/`EXPIRING_SOON`/`SYSTEM`, đã đọc và chưa đọc, B có `EXPIRED` chưa đọc; `?type=EXPIRED&read=false&page=1&pageSize=20` chỉ đúng mục của A; `read=true`; `type=ABC`, `read=maybe` 400 `VALIDATION_ERROR` -- TCCN 7.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- `...rows('GET', '/api/admin/notifications/login-summary', { staffA: 200, staffB: 200, admin: 200 })` -- AGENTS.md quy tắc 1.
- [x] `apps/admin/src/api/notifications.ts` -- `LOGIN_SUMMARY_KEY = ['notifications-login-summary']` (ngoài `NOTIFICATIONS_KEY`), `fetchLoginSummary`, `useLoginSummary()`; `useNotifications(query)` key `[...NOTIFICATIONS_KEY, 'list', query]`, `placeholderData: keepPreviousData` -- hook cho Modal và trang.
- [x] `apps/admin/src/auth/auth-store.ts`, `apps/admin/src/pages/login/login-page.tsx` -- `loginSummaryPending: boolean` (mặc định false), `requestLoginSummary()`, `dismissLoginSummary()`; `clear`, `signOut` đặt false; login `onSuccess` gọi `requestLoginSummary()` sau `setSession` -- TCCN 2, 5.
- [x] `apps/admin/src/components/login-summary-modal.tsx`, `apps/admin/src/layouts/admin-layout.tsx` -- theo Design Notes; đặt `<LoginSummaryModal />` trong khung -- TCCN 2–5.
- [x] `apps/admin/src/pages/customers/customers-page.tsx` -- đọc `status` từ `useSearchParams` (chỉ giá trị của `CustomerStatusFilter`) làm bộ lọc ban đầu, và áp lại khi tham số đổi lúc trang đang mở (Design Notes) -- TCCN 4.
- [x] `apps/admin/src/components/notification-type-icon.tsx`, `apps/admin/src/hooks/use-open-notification.ts`, `apps/admin/src/components/notification-bell.tsx` -- chuyển `typeIcon` thành `notificationTypeIcon` export; `useOpenNotification()` trả `(item) => void` (chưa đọc thì `markRead.mutate`, có `customerId` thì mở `/customers/:id`); chuông dùng lại cả hai, hành vi không đổi (test chuông cũ xanh, không sửa) -- dùng chung với trang.
- [x] `apps/admin/src/pages/notifications/notifications-page.tsx`, `apps/admin/src/router.tsx` -- trang theo Design Notes; route `ALL_NOTIFICATIONS_PATH` hiện `NotificationsPage` thay `PlaceholderPage` -- TCCN 6.
- [x] `apps/admin/src/components/login-summary-modal.test.tsx` -- qua `renderApp('/login')` + form đăng nhập: TCCN 2 (chữ, [Để sau], chuyển trang không hiện lại, `login-summary` gọi 1 lần; đăng xuất qua menu rồi đăng nhập lại thì hiện lại, gọi 2 lần), tải lại (render ở `/` không session, refresh + me 200, summary `{3,1}`: không Modal, 0 request summary), TCCN 3 (`{0,0}`, `{0,2}`), TCCN 4 (hai nhánh [Xem danh sách], kể cả đăng nhập với `state.from = '/customers'`), TCCN 5 (me `mustChangePassword` → `/change-password` không Modal, 0 request summary; đổi mật khẩu xong thì Modal hiện một lần).
- [x] `apps/admin/src/pages/customers/customers-page.test.tsx` -- `/customers?status=EXPIRING_SOON` gửi `status: 'EXPIRING_SOON'` và thẻ được chọn; `?status=FOO` không gửi `status`, thẻ "Tất cả" -- TCCN 4.
- [x] `apps/admin/src/pages/notifications/notifications-page.test.tsx` -- TCCN 6: 25 thông báo, các bước và `params` của `GET /notifications` như ticket; bấm dòng gửi `POST /notifications/:id/read` và mở `/customers/:id`; [Đọc tất cả] → badge chuông 0; rỗng "Chưa có thông báo nào".
- [x] `docs/planning/architecture.md` -- dòng "Thông báo web" của 7.1: `GET /notifications` nhận `type`, `read`, `page`, `pageSize`; `login-summary` trả `{ expiringSoon, expired }` -- tài liệu khớp code.

**Acceptance Criteria:**
- Given dữ liệu hàng "Số tóm tắt", when A, B, ADMIN gọi `GET /api/admin/notifications/login-summary`, then nhận `{2,1}`, `{1,0}`, `{3,1}`, mỗi `expiringSoon` bằng `counts.EXPIRING_SOON` của `GET /customers` của chính người đó, và ma trận phạm vi có dòng `login-summary` xanh.
- Given summary `{3,1}`, `warnDays` 2, when đăng nhập ở `/login`, then Modal hiện đúng chữ với [Xem danh sách] [Để sau]; [Để sau] đóng, chuyển trang không hiện lại, tải lại trang không hiện và không gọi summary, đăng xuất rồi đăng nhập thì hiện lại.
- Given summary `{0,0}` / `{0,2}`, when đăng nhập, then không có Modal / Modal chỉ ghi "2 tài khoản đã hết hạn".
- Given Modal đang hiện, when bấm [Xem danh sách] với `expiringSoon` > 0 / = 0 (`expired` > 0), then Modal đóng, `/customers` mở với thẻ "Sắp hết hạn" / "Hết hạn" được chọn và request `GET /customers` có `status` tương ứng, kể cả khi trang khách đang mở sẵn; mở thẳng `/customers?status=EXPIRING_SOON` cũng lọc, `?status=FOO` không lọc.
- Given người dùng bị buộc đổi mật khẩu có khách sắp hết hạn, when đăng nhập rồi đổi mật khẩu xong, then ở `/change-password` không có Modal và không có request `login-summary`, vào khung thì Modal hiện một lần.
- Given 25 thông báo (10 `EXPIRING_SOON`, 3 chưa đọc; 15 loại khác, 2 chưa đọc), when mở `/notifications`, sang trang 2, chọn Loại "Sắp hết hạn", chọn "Chưa đọc", then bảng (icon loại, nội dung, khách, thời gian tương đối) hiện 20 / 5 / 10 / 3 dòng và mỗi bước gửi `{page:1,pageSize:20}`, `{page:2,…}`, `{page:1,…,type:'EXPIRING_SOON'}`, `{…,read:false}`; bấm dòng mở chi tiết khách và đánh dấu đã đọc; [Đọc tất cả] đưa badge về 0; không có thông báo thì "Chưa có thông báo nào".
- Given A và B có thông báo nhiều loại, when A gọi `?type=EXPIRED&read=false&page=1&pageSize=20` và `?type=ABC`, then lượt đầu chỉ thông báo `EXPIRED` chưa đọc của A, lượt sau `400 VALIDATION_ERROR`, không lượt nào trả thông báo của B.

## Implementation Notes

- API: `NotificationsService.loginSummary` đếm hai `customer.count` trong một `$transaction` với `scope.customerWhere(user, customerStatusWhere(EXPIRING_SOON, now, warnDays))` và `scope.customerWhere(user, recentlyExpiredWhere(now))`; `now` từ `CLOCK`, `warnDays` từ `SettingsService.get('license')` (thêm vào constructor, sau `gateway`). Không ghi audit (e2e kiểm số dòng `AuditLog` không đổi). `list` chỉ thêm khóa `type` / `readAt` vào `extra` khi có lọc, nên where không lọc giữ nguyên như Story 5.2 (spec kiểm).
- Shared: `notificationListQuerySchema` thêm `type` (`z.enum(NotificationType)`) và `read` (`'true'`/`'false'` → boolean, thông điệp "read chỉ nhận true hoặc false."); vắng thì không có khóa trong kết quả. Thêm `NotificationLoginSummary`. Test "drops unknown keys" đổi khóa lạ từ `type` sang `status`.
- E2E: file mới `notifications-login-summary.e2e-spec.ts` (đồng hồ 2027-01-08 12:00 VN, `warnDays` 2, dữ liệu đúng I/O Matrix + một khách của A đã xóa mềm còn 1 ngày): A `{2,1}`, B `{1,0}`, ADMIN `{3,1}`, mỗi `expiringSoon` bằng `counts.EXPIRING_SOON` của `GET /customers` của chính người đó, 401 không token, 403 `MUST_CHANGE_PASSWORD`. `notifications.e2e-spec.ts` thêm describe "filters (Story 5.3 TCCN 7)" (`notify` nhận thêm `type`), kiểm cả `details.fields` của 400. Ma trận phạm vi thêm dòng `login-summary` và một dòng `GET /notifications?type=EXPIRED&read=false`.
- Web: cờ `loginSummaryPending` trong `auth-store` (bật bằng `requestLoginSummary()` ở `onSuccess` của `/login` sau `setSession`; `clear`, `signOut` tắt; `setSession` không đụng). `LoginSummaryModal` hai tầng đặt cuối khung `AdminLayout`: chỉ khi cờ bật mới gọi `useLoginSummary()`; lỗi hoặc `{0,0}` thì tắt cờ im lặng; Modal "Nhắc gia hạn" mở khi `usePublicSettings` hết `isPending`. Chân Modal: [Xem danh sách] (primary) [Để sau]; X / Esc / [Để sau] tắt cờ.
- Trang khách đọc `?status=` bằng `useSearchParams` (chỉ giá trị của `CustomerStatusFilter`) làm bộ lọc ban đầu và áp lại khi tham số đổi lúc trang đang mở (mẫu "điều chỉnh state khi render" của Design Notes). Không ghi bộ lọc ngược lên URL. Đã thử bỏ khối áp lại: test "filters the customer list that is already open after logging in from it" đỏ, nên test bắt được trường hợp này.
- `typeIcon` / `openItem` của chuông chuyển thành `components/notification-type-icon.tsx` (`notificationTypeIcon`) và `hooks/use-open-notification.ts` (`useOpenNotification`), chuông và trang Tất cả thông báo dùng chung. Trang có icon loại bọc `span role="img"` với `aria-label` là nhãn loại tiếng Việt.
- Test Modal tìm hộp thoại theo tiêu đề (`.ant-modal` chứa "Nhắc gia hạn") thay vì `getByRole('dialog', { name })`: trong jsdom `aria-labelledby` của Modal là `test-id`, trùng id phần tử khác trên trang Khách hàng nên tên truy cập không đúng.
- Không thêm thư viện mới.
- Kết quả kiểm thử (2026-12-13): `pnpm --filter @license-system/shared test` 562/562 xanh; `pnpm --filter api test -- notifications` 54/54 xanh; e2e `notifications scope-matrix` (`license_test_w3`) 7 file, 180/180 xanh, có `notifications-login-summary` (5/5); toàn bộ e2e (`license_test_w3`) 45 file, 808/808 xanh; `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` lần chạy song song có 6 test admin chỉ lỗi `Test timed out in 5000ms` (máy bận, gồm cả test dài nhất của `login-summary-modal.test.tsx`), chạy lại `pnpm -r --workspace-concurrency=1 test` thì xanh hết (shared 562, admin 460, api 56 suite) và `pnpm --filter api test:vn-tz` 126/126 xanh; build shared, api, admin đều được.
- Kiểm thử thủ công (`pnpm dev`, đăng nhập thấy Modal một lần, tải lại không thấy, [Xem danh sách] ra danh sách đã lọc): **chưa làm**, để người dùng làm sau.
- Kiểm thử (2026-12-13, worktree, DB `license_test_w3`): `pnpm lint`, `pnpm typecheck` xanh. `pnpm --filter @license-system/shared test` 19 file / 562 test xanh; `pnpm --filter api test -- notifications` 4 suite / 54 test xanh. `pnpm -r --workspace-concurrency=1 test` xanh (shared 562, admin 37 file / 460 test, api 56 suite / 1125 test) và `pnpm --filter api test:vn-tz` 2 suite / 126 test xanh. Lần chạy `pnpm --filter admin test` song song với e2e có 11 test đỏ chỉ vì `Test timed out in 5000ms` (máy bận), chạy lại tuần tự thì xanh hết. E2E: `-- notifications scope-matrix` 7 suite / 180 test xanh; toàn bộ 45 suite / 808 test: 807 xanh, 1 đỏ do quá 30 s ở `orders-qr` (vẽ PNG VietQR, không liên quan story, máy đang chạy admin test song song), chạy lại riêng `orders-qr` thì 16 / 16 xanh. Build shared, api, admin được.

## Plan Change Log

- `apps/admin/src/components/notification-bell.test.tsx`: Code Map nói "test chuông cũ xanh, không sửa", nhưng test "opens the "Tất cả thông báo" page with [Xem tất cả]" khẳng định chữ "Trang đang được xây dựng." của trang giữ chỗ mà story này thay bằng trang thật (TCCN 6), nên không thể xanh nếu không sửa. Chỉ sửa đúng khẳng định đó: không còn chữ trang giữ chỗ và trang tải `GET /notifications` với `{ page: 1, pageSize: 20 }`. Các test hành vi chuông khác giữ nguyên và xanh.
- Ma trận phạm vi thêm một dòng ngoài kế hoạch cho `GET /notifications?type=EXPIRED&read=false` (mọi vai trò 200) để tham số lọc mới cũng có dòng trong ma trận.

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` `notifications-page.tsx`: `page` chỉ về 1 khi đổi bộ lọc, nên khi tổng số dòng giảm lúc đang ở trang cuối > 1 thì query vẫn gửi trang cũ, bảng rỗng ghi "Không có thông báo nào khớp bộ lọc." và không bấm được về trang 1 (`@rc-component/pagination` `isValid` đòi `page !== current`) — đã kiểm: có thật, nhưng ít gặp. Dòng có khách thì bấm là rời trang, và chỉ `SYSTEM` không gắn khách (không nguồn nào tạo trong epic này). Đường còn lại là [Đọc tất cả] khi đang ở trang ≥ 2 của "Chưa đọc", rồi có thông báo mới trong lúc vẫn ở trang đó; đổi bộ lọc hoặc mở lại trang là ra. Cách sửa cần thêm nhánh kẹp `page` theo `total`, không phải sửa thẳng một dòng, nên bỏ qua theo quy tắc triage.
  - `[low]` `[reject]` `notifications-page.tsx`: dòng bảng chỉ có `onClick` trên `<tr>` (không `tabIndex` / `onKeyDown`), người dùng chỉ dùng bàn phím không mở được chi tiết khách hay đánh dấu từng dòng (chuông dùng `<button>`) — đã kiểm: đúng. Nhưng web admin nội bộ thao tác bằng chuột, và dropdown chuông vẫn mở được bằng bàn phím. Cách sửa thêm handler bàn phím và `tabIndex` cho dòng, không phải sửa thẳng, nên bỏ qua theo quy tắc triage.

## Design Notes

**Modal** (`components/login-summary-modal.tsx`, hai tầng để không thêm request khi không cần; test đếm request của khung vẫn đúng):

```tsx
export function LoginSummaryModal() {           // trong AdminLayout
  const pending = useAuthStore((s) => s.loginSummaryPending);
  return pending ? <LoginSummaryLoader /> : null;
}
// LoginSummaryLoader: useLoginSummary(); lỗi, hoặc {0,0} → dismissLoginSummary() trong useEffect;
// có số > 0 → <LoginSummaryDialog summary={data} /> (gọi useWarnDays / usePublicSettings, mở khi
// settings hết isPending để số ngày không nháy từ mặc định).
```

[Để sau], nút X, Esc: `dismissLoginSummary()`. [Xem danh sách]: `dismissLoginSummary()` rồi `navigate('/customers?status=…')`. Footer theo thứ tự UX: [Xem danh sách] (primary) [Để sau]. Tiêu đề Modal: "Nhắc gia hạn". Cờ nằm trong bộ nhớ nên tải lại trang tự mất (phương án a); `queryClient.clear()` khi đăng xuất làm lần đăng nhập sau tải lại số.

**Trang khách đang mở sẵn:** đăng nhập với `from = '/customers'` thì [Xem danh sách] đổi URL mà không remount trang, nên `useState` ban đầu không đủ. Theo mẫu "điều chỉnh state khi render" đã dùng ở `AdminLayout`:

```ts
const statusParam = parseStatusParam(searchParams.get('status')); // undefined nếu lạ
const [filters, setFilters] = useState<Filters>(() => (statusParam ? { status: statusParam } : {}));
const [lastStatusParam, setLastStatusParam] = useState(statusParam);
if (statusParam !== lastStatusParam) {
  setLastStatusParam(statusParam);
  if (statusParam) { setFilters((f) => ({ ...f, status: statusParam })); setPage(1); setSelectedIds([]); }
}
```

**Trang Tất cả thông báo** (UX 3.11): tiêu đề "Tất cả thông báo", nút [Đọc tất cả] (tắt khi `useUnreadCount` = 0); bộ lọc `Select` aria-label "Loại" (allowClear, nhãn `NOTIFICATION_TYPE_LABELS`) và `Segmented` Tất cả · Chưa đọc · Đã đọc; đổi bộ lọc về trang 1. Cột: icon (`notificationTypeIcon`, `aria-label` = nhãn loại), nội dung (tiêu đề, đậm khi chưa đọc, + nội dung), khách (`{fullName} ({code})` hoặc "—"), thời gian (`formatRelativeTime`). Cỡ trang cố định `DEFAULT_PAGE_SIZE` (20). Rỗng không lọc: "Chưa có thông báo nào"; có lọc: "Không có thông báo nào khớp bộ lọc."; lỗi: `Alert` với `apiErrorMessage`. Query gửi `read` dạng `'true'`/`'false'` vào `fetchNotifications` (schema đổi sang boolean, axios gửi `read=false`).

**Gộp hay lặp:** `typeIcon` và `openItem` của chuông chuyển sang `notificationTypeIcon` + `useOpenNotification` dùng chung, để chuông và trang không lệch nhau (đánh dấu đã đọc + mở khách là một quy tắc).

**Service:** lọc của `list` chỉ thêm khóa có giá trị để where khi không lọc giữ nguyên như Story 5.2:

```ts
const extra: Prisma.NotificationWhereInput = {};
if (query.type) extra.type = query.type;
if (query.read !== undefined) extra.readAt = query.read ? { not: null } : null;
```

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- notifications` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e -- notifications scope-matrix` -- expected: xanh, có file `notifications-login-summary`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e` -- expected: toàn bộ e2e xanh. Không dùng `license_test`, `license_test_w2`.
- `pnpm --filter admin test` -- expected: xanh; chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build && pnpm --filter admin build` -- expected: build được.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: `pnpm dev`, có khách sắp hết hạn; đăng nhập thấy Modal một lần, tải lại không thấy lại; [Xem danh sách] ra danh sách đã lọc. Ghi "chưa làm" vào Implementation Notes.

## Auto Run Result

Status: built

**Tóm tắt:** Story 5.3 (FR-93, FR-95).
- API: `GET /api/admin/notifications/login-summary` trả `{ expiringSoon, expired }` trong phạm vi người gọi (`CustomerScopeService.customerWhere` với `customerStatusWhere(EXPIRING_SOON)` và `recentlyExpiredWhere`), không ghi audit. `GET /notifications` nhận thêm `type` (`NotificationType`) và `read` (`true` / `false`), sai thì 400 `VALIDATION_ERROR`.
- Web: hộp thoại "Nhắc gia hạn" hiện một lần sau khi đăng nhập ở `/login` (cờ `loginSummaryPending` trong `auth-store`), cả khi phải qua bước buộc đổi mật khẩu. Tải lại trang không hiện. [Xem danh sách] mở `/customers?status=EXPIRING_SOON` (hoặc `EXPIRED`). Trang khách đọc `?status=` từ URL. Trang Tất cả thông báo thay trang giữ chỗ: lọc Loại, Tất cả · Chưa đọc · Đã đọc, 20 dòng mỗi trang, [Đọc tất cả], bấm dòng để đánh dấu đã đọc và mở khách.

**File thay đổi:**
- `packages/shared/src/schemas/notifications.ts` (+ spec): lọc `type`, `read`; kiểu `NotificationLoginSummary`.
- `apps/api/src/modules/notifications/notifications.service.ts` (+ spec), `notifications.controller.ts`, `notifications.module.ts` (JSDoc): `loginSummary`, lọc của `list`.
- `apps/api/test/notifications-login-summary.e2e-spec.ts` (mới), `notifications.e2e-spec.ts`, `scope-matrix.e2e-spec.ts`: e2e TCCN 1, 7 và hai dòng ma trận.
- `apps/admin/src/auth/auth-store.ts`, `pages/login/login-page.tsx`: cờ chờ hộp thoại.
- `apps/admin/src/components/login-summary-modal.tsx` (+ test), `layouts/admin-layout.tsx`: Modal tóm tắt.
- `apps/admin/src/pages/customers/customers-page.tsx` (+ test): bộ lọc trạng thái ban đầu từ URL.
- `apps/admin/src/pages/notifications/notifications-page.tsx` (+ test), `router.tsx`, `api/notifications.ts`: trang Tất cả thông báo, hook `useNotifications`, `useLoginSummary`.
- `apps/admin/src/components/notification-type-icon.tsx`, `hooks/use-open-notification.ts`, `components/notification-bell.tsx` (+ test, chỉ sửa khẳng định trang giữ chỗ): icon và thao tác mở thông báo dùng chung.
- `docs/planning/architecture.md`: dòng "Thông báo web" của 7.1.

**Review (quick):** 2 phát hiện, đều `low`, đều bị bỏ qua (lý do ở Review Triage Log): kẹt ở trang rỗng khi tổng giảm, và dòng bảng không dùng được bằng bàn phím. Không có bản vá, không có mục hoãn.

**Đề xuất review thêm:** `false`. Lượt này vá 0 mục (0 high, 0 medium, 0 low).

**Kiểm thử:** lint, typecheck xanh. `pnpm -r --workspace-concurrency=1 test` xanh (shared 562, admin 460, api 1125); `test:vn-tz` 126 xanh. E2E trên `license_test_w3`: `notifications scope-matrix` 180/180 xanh. Toàn bộ 808 test: 807 xanh, 1 đỏ do quá thời gian ở `orders-qr` (không liên quan, máy bận); chạy lại riêng thì 16/16 xanh. Build shared, api, admin được.

**Rủi ro còn lại:** hai phát hiện `low` đã bỏ qua ở trên. Kiểm thử thủ công trong trình duyệt chưa làm (người dùng làm sau). Story 6.4 đổi đích [Xem danh sách] trong `apps/admin/src/components/login-summary-modal.tsx` (`listPath`).
