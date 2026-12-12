---
title: 'Story 5.2: Chuông thông báo realtime và toast'
type: feature
ticket: '2'
created: '2026-12-12'
status: built
baseline_revision: '1f2dddc540d33ffb59e927bc72cca13677c8e88f'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-web-notifications/tickets/story-chuong-thong-bao-realtime-va-toast.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Web admin chưa có thông báo realtime: chưa có gateway Socket.IO `/ws` đã xác thực, chưa có API `/notifications*`, chưa có chuông, toast; Admin tắt hoặc xóa nhân viên thì socket của họ không bị ngắt (FR-92, D1, FR-06; ticket 5.2 TCCN 1–9).

**Approach:** Thêm module api `notifications` (gateway xác thực bằng middleware Socket.IO, service đọc / đếm / đánh dấu đã đọc có lọc theo phạm vi khách, đường ghi + đẩy realtime dùng chung cho Story 5.1), migration quan hệ `Notification → Customer`; `StaffService` ngắt socket khi tắt / xóa nhân viên. Web: hook `useSocket` (tự kết nối lại, làm mới token), `NotificationBell` (badge, dropdown 360px, toast), route giữ chỗ `/notifications`.

## Boundaries & Constraints

**Always:**
- Route `/api/admin/notifications*`: `@UseGuards(JwtAdminGuard, RolesGuard)`, không `@Roles` (mọi người đã đăng nhập). Chỉ thông báo có `recipientId = me.id`, kể cả ADMIN.
- Lọc phạm vi (Open question 1, phương án b): thông báo có `customerId` chỉ hiện, được đếm, được đánh dấu khi khách thỏa `CustomerScopeService.customerWhere(người nhận)`; thông báo không gắn khách luôn hiện. Cùng một điều kiện cho list, unread-count, read, read-all, `notification:count`, `notification:new`.
- Của người khác, ngoài phạm vi, không tồn tại, id không phải UUID: cùng `404 NOT_FOUND` (`parseUuid` trước khi chạm DB).
- Bắt tay socket theo đúng thứ tự của `JwtAdminGuard`: `auth.token` → `AccessTokenService.verify` → `AdminUserCache.get` → `isActive && deletedAt === null` → `!mustChangePassword`. Từ chối trong middleware `server.use` bằng `next(err)`, `err.message = ERROR_MESSAGES[code]`, `err.data = { code }` với `UNAUTHORIZED` / `ACCOUNT_DISABLED` / `MUST_CHANGE_PASSWORD`. Qua thì `socket.data.userId = id`, `handleConnection` cho vào phòng `user:{id}`.
- Sự kiện chỉ phát vào phòng `user:{recipientId}` (`server.to(room).emit`), thứ tự `notification:new` rồi `notification:count`. Không broadcast.
- Không ghi token vào log; token chỉ nằm trong `auth` của socket, không ở query string.
- CORS của Socket.IO chỉ `[env.ADMIN_ORIGIN]`, `credentials: true`, qua IoAdapter riêng gắn trong `configureApp`. Gateway `path: '/ws'`, namespace mặc định, `serveClient: false`.
- Ngắt socket: trong `StaffService.update` (chỉ khi `changes.isActive === false`) và `StaffService.remove`, ngay sau `this.users.invalidate(id)` gọi `NotificationsGateway.disconnectUser(id)` (`server.in(room).disconnectSockets(true)`). `StaffModule` import `NotificationsModule`, không import ngược.
- Không ghi audit cho read / read-all (Open question 2, phương án a), ghi lý do vào Implementation Notes.
- Ghim chính xác. api: `@nestjs/websockets` 11.2.12, `@nestjs/platform-socket.io` 11.2.12, `socket.io` 4.8.3 (đúng bản mà platform-socket.io 11.2.12 kéo về, để import kiểu `Server` / `Socket`), devDependency `socket.io-client` 4.8.4 (e2e). admin: `socket.io-client` 4.8.4, `@ant-design/icons` 6.3.4 (đúng bản antd 6.7.2 đang kéo, Open question 4, phương án a). Thêm dòng vào bảng phiên bản ở architecture mục 3; ghi lý do cho `socket.io`, `socket.io-client` của api, `@ant-design/icons` vào Implementation Notes.
- Web: socket chỉ sống khi `AdminLayout` đang mount (phiên `authenticated`, không `mustChangePassword`); unmount (đăng xuất, `endSession`) thì disconnect. `auth` là hàm đọc `useAuthStore.getState().accessToken` mỗi lần kết nối. Gọi API qua hook trong `api/notifications.ts`. Chuỗi giao diện tiếng Việt, nút bắt đầu bằng động từ.

**Never:**
- Không cron, không tạo thông báo định kỳ, không đẩy realtime thông báo của xác nhận đơn, không sửa `orders.service.ts`: thuộc Story 5.1 (ref 5.1).
- Không làm trang `/notifications` thật, bộ lọc loại, đã đọc / chưa đọc, `login-summary`, hộp thoại tóm tắt: thuộc Story 5.3 (ref 5.3). Ở đây chỉ có route giữ chỗ.
- Không đổi kết quả, mã lỗi, audit của `PATCH` / `DELETE /api/admin/staff/:id`. Không sửa `JwtAdminGuard`. Không đổi luồng làm mới token / kết thúc phiên trong `http.ts` (chỉ được export thêm hàm đã có).
- Không ngắt socket khi đổi mật khẩu, reset mật khẩu nhân viên, bật lại nhân viên, hay `PATCH` không làm `isActive` thành false.
- Không ngắt socket lúc access token hết hạn (Open question 3, phương án a). Không thêm handler `@SubscribeMessage`. Không Redis adapter, không proxy Caddy (Story 7.3).
- Badge chỉ lấy số từ `notification:count` hoặc từ API. Không tự cộng khi nhận `notification:new` (tránh đếm hai lần).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Bắt tay bị từ chối | Không `auth.token`; token ký sai khóa; token hết hạn; token của C đã tắt; của E đã xóa mềm; của người đang `mustChangePassword` | `connect_error`, `err.data.code` lần lượt `UNAUTHORIZED` ×3, `ACCOUNT_DISABLED` ×2, `MUST_CHANGE_PASSWORD`; không vào phòng, không nhận sự kiện | Middleware trả `next(err)` |
| Bắt tay hợp lệ | Access token còn hạn của A | Kết nối, nằm trong phòng `user:{A.id}` | No error expected |
| Đẩy thông báo | A có 2 socket, B có 1; server ghi 1 thông báo cho A | Cả hai socket của A nhận `notification:new` {notification} rồi `notification:count` {unread}; B không nhận gì | No error expected |
| Danh sách | A có 12 (3 đã đọc), B có 2; `GET ?page=1&pageSize=10` | `{ items: 10, total: 12, page: 1, pageSize: 10 }`, mới nhất trước, chỉ của A | Query sai: 400 `VALIDATION_ERROR` |
| Đếm, đọc | `unread-count`; `:id/read` một thông báo chưa đọc; đọc lại chính nó; `read-all` | `{unread:9}`; 200 `{unread:8}` + `notification:count` 8; 200 `{unread:8}`, `readAt` giữ nguyên, không phát; 200 `{unread:0}` + `notification:count` 0 | No error expected |
| Không phải của mình | B, ADMIN đọc thông báo n của A; UUID không tồn tại; `abc` | 4 lượt `404 NOT_FOUND` giống hệt, n vẫn chưa đọc | 404 |
| Khách ra khỏi phạm vi | t1 về khách k của A, t2 không gắn khách; k chuyển sang B (cập nhật `ownerId`) hoặc bị xóa mềm | List, count của A không có t1, vẫn có t2; B không thấy t1; A đọc t1 nhận 404 | 404 |
| Tắt / xóa nhân viên | A, E mỗi người 2 socket; `PATCH {isActive:false}` A; `DELETE` E | Khi response trả về, phòng `user:{A}`, `user:{E}` đã rỗng, client nhận `disconnect` (`io server disconnect`); kết nối lại bằng token còn hạn: `ACCOUNT_DISABLED`; socket người khác vẫn mở | Kết quả, audit của staff không đổi |
| PATCH không tắt | `PATCH {fullName}` | Không ngắt socket nào | No error expected |
| Web kết nối lại | `connect_error` `UNAUTHORIZED` (`socket.active` false), hoặc `disconnect` lý do `io server disconnect` | Gọi `refreshAccessToken()` một lần rồi `socket.connect()` bằng token mới; `connect` lần sau lần đầu thì tải lại unread-count | Refresh 401 / 403: `endSession(sessionEndReason(err))`, về `/login`; lỗi tạm: thử lại sau vài giây; `ACCOUNT_DISABLED`: `endSession(ACCOUNT_DISABLED)`; `MUST_CHANGE_PASSWORD`: bật cờ đổi mật khẩu |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma` -- `Notification` (dòng 296) có `customerId` thường, chưa có quan hệ; `Customer` (dòng 116). Migration mới viết tay (xem Design Notes), không chạy `migrate dev` trên DB dev dùng chung.
- `apps/api/src/common/auth/access-token.service.ts` -- `verify(token)` trả payload hoặc null (đúng HS256, hết hạn theo `CLOCK`). Dùng lại khi bắt tay.
- `apps/api/src/common/auth/admin-user.cache.ts` -- `get(id)` (cache 30 s, có `role`, `isActive`, `deletedAt`, `mustChangePassword`), `invalidate(id)`. `AuthModule` là global.
- `apps/api/src/common/auth/jwt-admin.guard.ts` -- quy tắc tham chiếu cho bắt tay. Chỉ đọc, không sửa.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere(user, extra)` trả `{ AND: [scope, extra] }`, dùng trong lọc quan hệ như `orderWhere`. Module global.
- `apps/api/src/common/validation/uuid.ts` -- `parseUuid(raw)` (null nếu sai dạng).
- `apps/api/src/common/time/clock.ts` -- `CLOCK` (global) cho `readAt`.
- `apps/api/src/modules/staff/staff.service.ts` -- `update` (dòng 234; `deactivating` ở dòng 244; `invalidate` ở dòng 274), `remove` (dòng 318; `invalidate` ở dòng 354). `resetPassword` (dòng 310) không được ngắt socket.
- `apps/api/src/modules/staff/staff.module.ts` -- thêm import `NotificationsModule`.
- `apps/api/src/modules/staff/staff.service.spec.ts` -- `new StaffService(` ở dòng 86: thêm mock gateway.
- `apps/api/src/app.module.ts` -- thêm `NotificationsModule`. `IpThrottlerGuard` là `APP_GUARD` HTTP; gateway không có handler nên không chạm guard.
- `apps/api/src/app.setup.ts` -- `configureApp`: thêm `app.useWebSocketAdapter(new AdminIoAdapter(app, env.ADMIN_ORIGIN))`. Global prefix `api` không áp lên path `/ws`.
- `apps/api/src/main.spec.ts` -- `fakeApp()` (dòng 52) thiếu `useWebSocketAdapter`: thêm `jest.fn()` và kiểm tra được gọi.
- `apps/api/src/modules/orders/orders.service.ts` -- dòng 573–592 ghi `ORDER_COMPLETED_BY_STAFF` bằng `tx.notification.createMany`. Chỉ đọc (Story 5.1 chuyển sang đường ghi chung).
- `apps/api/test/support/create-test-app.ts` -- `createTestApp({ clock })` gọi `configureApp` + `app.init()`; e2e socket cần thêm `await app.listen(0)`.
- `apps/api/test/support/scope-actors.ts` -- `createScopeActors(app)`: `admin`, `staffA`, `staffB`, `asAdmin()`, `asStaff(user)`; ký token bằng `AccessTokenService`.
- `apps/api/test/support/admin-users.ts` -- `createAdminUser(prisma, { isActive, deletedAt, mustChangePassword, role })`.
- `apps/api/test/support/sales-data.ts` -- `createCustomer(prisma, { ownerId })`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `ROWS`, `Fixtures`, `rows()`; mỗi vai trò thành công một đích riêng thì khai báo `ScopeRow` riêng. 404 phải có body `{ error: { code: 'NOT_FOUND', message, details: {} } }`.
- `packages/shared/src/enums.ts`, `packages/shared/src/index.ts` -- thêm enum và export. `packages/shared/src/schemas/audit-logs.ts` có `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `Paginated<T>` để dùng lại.
- `apps/admin/src/api/http.ts` -- `refreshAccessToken()`, `endSession(reason)`, `sessionEndReason(err)` đã export; `rejectsSession`, `markMustChangePassword` đang private: export ra, không đổi hành vi.
- `apps/admin/src/auth/auth-store.ts` -- `useAuthStore.getState().accessToken`.
- `apps/admin/src/layouts/admin-layout.tsx` -- header: logo bên trái, `Dropdown` menu người dùng bên phải. Chuông đặt trước menu người dùng.
- `apps/admin/src/router.tsx` -- route con của `AdminLayout`; `/customers/:id` đã có; thêm `/notifications`.
- `apps/admin/src/pages/placeholder/placeholder-page.tsx` -- `PlaceholderPage({ title })`.
- `apps/admin/src/app-providers.tsx` -- đã bọc antd `App`, nên dùng được `App.useApp().notification`.
- `apps/admin/src/utils/vn-time.ts` -- dayjs locale `vi`, tz; thêm plugin `relativeTime`.
- `apps/admin/src/test-utils.tsx`, `apps/admin/src/setup-tests.ts` -- `renderApp`, `mockApi`, `resetAppState`; thêm mock toàn cục `socket.io-client`.
- `apps/admin/src/layouts/admin-layout.test.tsx` (dòng 181), `apps/admin/src/auth/require-auth.test.tsx` (dòng 176) -- đang kiểm tra tổng số request bằng `api.calls`; layout nay gọi `GET /notifications/unread-count` lúc mount.
- `apps/admin/vite.config.ts` -- proxy `/ws` (`ws: true`) đã có, không sửa.
- `docs/planning/architecture.md` -- mục 3 (bảng phiên bản), mục 5 (`Notification`, `Customer`).

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `apps/admin/package.json`, `pnpm-lock.yaml` -- thêm các gói ở Always bằng `pnpm --filter <app> add -E`; kiểm tra lockfile chỉ có một bản `socket.io`, một bản `@ant-design/icons` -- thư viện của story.
- [x] `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261212120000_notification_customer/migration.sql` -- `Notification.customer Customer? @relation(fields: [customerId], references: [id], onDelete: Cascade)`, `Customer.notifications Notification[]`; SQL thêm khóa ngoại; chạy `pnpm --filter api exec prisma generate` -- lọc phạm vi và trả `customer` qua quan hệ.
- [x] `packages/shared/src/enums.ts`, `packages/shared/src/schemas/notifications.ts`, `packages/shared/src/index.ts`, `packages/shared/src/enums.spec.ts`, `packages/shared/src/schemas/notifications.spec.ts` -- `NotificationType` (5 giá trị như Prisma) + `NOTIFICATION_TYPE_LABELS`; `notificationListQuerySchema` (page mặc định 1, pageSize mặc định `DEFAULT_PAGE_SIZE`, tối đa `MAX_PAGE_SIZE`, coerce); kiểu `NotificationItem` (`id`, `type`, `title`, `body`, `customerId`, `orderId`, `customer: NotificationCustomer | null` với `{ id, code, fullName }`, `readAt: string | null`, `createdAt: string`), `NotificationUnreadCount` (`{ unread: number }`, payload của `notification:count`), `NotificationNewPayload` (`{ notification: NotificationItem }`, payload của `notification:new`); hằng `WS_PATH = '/ws'`, `NotificationEvent = { NEW: 'notification:new', COUNT: 'notification:count' }`; test -- dùng chung api, admin, Story 5.3.
- [x] `apps/api/src/modules/notifications/admin-io.adapter.ts`, `apps/api/src/app.setup.ts`, `apps/api/src/main.spec.ts` -- `AdminIoAdapter extends IoAdapter`, `createIOServer` ghép `cors: { origin: [origin], credentials: true }`; gắn trong `configureApp` -- CORS chỉ `ADMIN_ORIGIN`.
- [x] `apps/api/src/modules/notifications/notifications.gateway.ts`, `notifications.gateway.spec.ts` -- `@WebSocketGateway({ path: WS_PATH, serveClient: false })`; `afterInit` đăng ký middleware bắt tay; `handleConnection` join `user:{id}`; `emitToUser(userId, event, payload)`; `disconnectUser(userId)`; spec phủ từng nhánh từ chối và thứ tự kiểm tra -- TCCN 1, 9.
- [x] `apps/api/src/modules/notifications/notifications.service.ts`, `notifications.service.spec.ts` -- `list`, `unreadCount`, `markRead`, `markAllRead`, `create(client, data)`, `publish(rows)` theo Design Notes; spec cho `visibleWhere`, đọc lại không đổi `readAt`, chỉ phát khi số đổi, `publish` bỏ người nhận không hoạt động -- TCCN 2, 3, 5.
- [x] `apps/api/src/modules/notifications/notifications.controller.ts`, `dto/notification.dto.ts`, `notifications.module.ts`, `apps/api/src/app.module.ts` -- `@Controller('admin/notifications')`: `GET ''`, `GET 'unread-count'`, `POST ':id/read'` (200), `POST 'read-all'` (200); module export `NotificationsService`, `NotificationsGateway` -- TCCN 3, 4.
- [x] `apps/api/src/modules/staff/staff.service.ts`, `staff.module.ts`, `staff.service.spec.ts` -- inject `NotificationsGateway`; `disconnectUser(id)` sau `invalidate` khi tắt và khi xóa; spec: tắt, xóa có gọi; sửa tên, bật lại, reset mật khẩu, không đổi gì thì không gọi -- TCCN 9.
- [x] `apps/api/test/support/socket-client.ts` -- `connectSocket(baseUrl, token?)` (`transports: ['websocket']`, `reconnection: false`, `forceNew: true`, `path: '/ws'`) resolve socket khi `connect`, reject kèm `err.data.code` khi `connect_error`; bộ ghi sự kiện nhận được -- dùng chung cho e2e socket.
- [x] `apps/api/test/notifications-socket.e2e-spec.ts` -- `app.listen(0)`; TCCN 1 (6 trường hợp, kiểm phòng bằng `gateway.server.in(room).fetchSockets()`), TCCN 2 (ghi qua `NotificationsService.create` + `publish`), sự kiện count của TCCN 3, TCCN 9 (tắt A, xóa E, sửa tên, kết nối lại, refresh bằng cookie của A bị từ chối) -- e2e socket.
- [x] `apps/api/test/notifications.e2e-spec.ts` -- TCCN 3, 4, 5 qua HTTP (chuyển người phụ trách bằng cập nhật `ownerId` qua Prisma vì Story 2.11 chưa có ở nhánh này; xóa mềm qua `DELETE /api/admin/customers/:id`) -- API.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture thông báo của staffA, staffB, admin; dòng cho `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read-all` (200 cả ba vai trò); `POST /notifications/:id/read` mỗi vai trò 200 với thông báo của mình, 404 với thông báo của người khác -- AGENTS.md quy tắc 1, TCCN 4.
- [x] `apps/admin/src/utils/vn-time.ts`, `vn-time.test.ts` -- `dayjs.extend(relativeTime)`, `formatRelativeTime(value)` ("5 phút trước") -- thời gian tương đối.
- [x] `apps/admin/src/api/http.ts` -- export `rejectsSession`, `markMustChangePassword` (không đổi thân hàm) -- `useSocket` dùng lại.
- [x] `apps/admin/src/api/notifications.ts` -- `NOTIFICATIONS_KEY`, `UNREAD_COUNT_KEY`; `useUnreadCount()`, `useLatestNotifications(enabled)` (page 1, pageSize 10), `useMarkNotificationRead()`, `useMarkAllNotificationsRead()` (thành công thì `setQueryData(UNREAD_COUNT_KEY, data)` và invalidate list) -- không gọi axios trong component.
- [x] `apps/admin/src/hooks/use-socket.ts`, `use-socket.test.tsx` -- vòng đời socket và logic kết nối lại ở Design Notes; `notification:count` thì `setQueryData(UNREAD_COUNT_KEY)`; `notification:new` thì invalidate list rồi gọi `onNew`; test: cấu hình `io`, refresh một lần rồi `connect`, refresh 401 về `/login`, `io server disconnect`, `ACCOUNT_DISABLED`, tải lại count khi kết nối lại, unmount thì disconnect -- TCCN 8, 9.
- [x] `apps/admin/src/components/notification-bell.tsx`, `notification-bell.test.tsx` -- nút chuông `aria-label="Thông báo"` + `Badge`; `Dropdown` (`popupRender`) rộng 360px: 10 mục (icon theo loại, tiêu đề, nội dung, thời gian tương đối), mục chưa đọc nền nhạt, chân có [Đọc tất cả] [Xem tất cả]; toast `notification.open` `placement: 'topRight'`, `duration: 8`; bấm mục hoặc toast: đánh dấu đã đọc, có `customerId` thì mở `/customers/:id` (không có thì chỉ đánh dấu) -- TCCN 6, 7.
- [x] `apps/admin/src/layouts/admin-layout.tsx`, `apps/admin/src/router.tsx` -- chuông trước menu người dùng; route `/notifications` trong `AdminLayout` hiện `PlaceholderPage title="Tất cả thông báo"` (không thêm vào `PAGES`) -- TCCN 6.
- [x] `apps/admin/src/setup-tests.ts`, `apps/admin/src/test-utils.tsx`, test cũ bị ảnh hưởng -- `vi.mock('socket.io-client')` toàn cục trả `FakeSocket` (`on`, `off`, `connect`, `disconnect`, `active`, `connected`, `auth`, hàm phát sự kiện từ server) và hàm lấy socket mới nhất; test cũ đếm mọi request khi layout đang mount thì bỏ qua request `/notifications*`, không nới các kiểm tra khác -- test admin xanh.
- [x] `docs/planning/architecture.md` -- mục 3 thêm dòng phiên bản (Story 5.2) kèm lý do cho gói ngoài danh sách; mục 5 thêm quan hệ `customer` của `Notification`, `notifications` của `Customer` -- giữ tài liệu khớp code.
- [x] `_bmad/method/scripts/tickets.py` -- từ gốc worktree chạy `uv run _bmad/method/scripts/tickets.py --project-root "$(pwd)" note epic-web-notifications 1 "Story 5.2: ghi thông báo bằng NotificationsService.create(tx, data) trong transaction (createManyAndReturn + skipDuplicates, trả đúng dòng vừa chèn), sau commit gọi NotificationsService.publish(rows) để đẩy notification:new rồi notification:count; NotificationsModule export service và gateway."` và `uv run _bmad/method/scripts/tickets.py --project-root "$(pwd)" note epic-web-notifications 3 "Story 5.2: route giữ chỗ /notifications ở apps/admin/src/router.tsx (thay bằng trang thật); GET /api/admin/notifications nhận notificationListQuerySchema (page, pageSize) ở packages/shared/src/schemas/notifications.ts, mở rộng thêm lọc loại, đã đọc; hook ở apps/admin/src/api/notifications.ts."`; chép hai dòng vào Implementation Notes -- bàn giao trong epic.

**Acceptance Criteria:**
- Given A đang hoạt động, C đã tắt, E đã xóa mềm, F đang bị buộc đổi mật khẩu, when client Socket.IO kết nối `path: '/ws'` không token, với token ký sai khóa, token hết hạn, token của C, E, F, A, then sáu trường hợp đầu nhận `connect_error` với `data.code` đúng như I/O Matrix và không ở phòng nào, còn A kết nối được và nằm trong phòng `user:{A.id}`.
- Given A có hai socket, B có một, when server ghi một thông báo cho A qua `NotificationsService`, then cả hai socket của A nhận `notification:new` với đủ trường `NotificationItem` và `notification:count` với số chưa đọc mới, còn socket của B không nhận sự kiện nào.
- Given A có 12 thông báo (3 đã đọc), B có 2, when A gọi list trang 1 cỡ 10, unread-count, đọc một thông báo chưa đọc, đọc lại nó, rồi read-all, then nhận đúng như I/O Matrix (10 mục mới nhất của A, total 12; 9; 8; 8 với `readAt` không đổi; 0), mỗi lần số đổi thì mọi socket của A nhận `notification:count`, thông báo của B không đổi.
- Given thông báo n của A, when B và ADMIN đọc n, và B đọc một UUID không tồn tại và `abc`, then bốn lượt nhận cùng `404 NOT_FOUND` và n vẫn chưa đọc; ma trận phạm vi có dòng cho bốn route `/notifications*` với ba vai trò và xanh.
- Given t1 về khách k của A và t2 không gắn khách, when k chuyển sang B hoặc bị xóa mềm, then list và count của A bỏ t1, vẫn có t2, B không thấy t1.
- Given người dùng có 3 thông báo chưa đọc, when mở web admin rồi bấm chuông, then badge là 3, dropdown 360px hiện tối đa 10 mục với icon, nội dung, "5 phút trước", mục chưa đọc nền nhạt; bấm một mục mở `/customers/:id` và badge còn 2; [Đọc tất cả] đưa badge về 0; [Xem tất cả] mở trang "Tất cả thông báo".
- Given web admin đang mở, when socket nhận `notification:new`, then toast của antd hiện góc phải trên với nội dung thông báo, tự đóng sau 8 giây, badge theo `notification:count`; bấm toast mở chi tiết khách và gửi đánh dấu đã đọc.
- Given socket đang kết nối và access token trong bộ nhớ đã hết hạn, when mất kết nối rồi bắt tay bị từ chối `UNAUTHORIZED`, then web gọi `POST /auth/refresh` đúng một lần rồi kết nối lại bằng token mới và tải lại unread-count; refresh bị từ chối thì phiên kết thúc và web về `/login`.
- Given A, E mỗi người hai socket, when Admin tắt A và xóa E, then khi response trả về mọi socket của A, E đã bị ngắt, kết nối lại bằng token còn hạn nhận `ACCOUNT_DISABLED`, socket người khác vẫn mở; `PATCH` chỉ sửa họ tên không ngắt socket nào; web của A nhận `io server disconnect`, refresh bị từ chối và về `/login`.
- Given bản cài đặt đã xanh, when tạm thay (1) phát vào phòng bằng phát cho mọi socket, (2) bỏ kiểm tra `isActive` / `deletedAt` lúc bắt tay, (3) bỏ `disconnectUser` trong `StaffService`, then e2e TCCN 2, 1, 9 lần lượt đỏ; kết quả ghi vào Implementation Notes và code được trả lại nguyên (`git diff` rỗng ở các file đó).

## Implementation Notes

**Thư viện thêm (ghim chính xác, đã ghi vào architecture mục 3):**
- api: `@nestjs/websockets` 11.2.12, `@nestjs/platform-socket.io` 11.2.12 (có trong danh sách). `socket.io` 4.8.3 (ngoài danh sách): import kiểu `Server` / `Socket` / `ExtendedError` cho gateway và `AdminIoAdapter`; đúng bản `@nestjs/platform-socket.io` kéo về nên lockfile chỉ có một bản. `socket.io-client` 4.8.4 (devDependency của api, ngoài danh sách của api): e2e kết nối gateway bằng đúng thư viện web admin dùng.
- admin: `socket.io-client` 4.8.4 (có trong danh sách). `@ant-design/icons` 6.3.4 (ngoài danh sách, Open question 4 phương án a): bộ icon chính thức của antd cho chuông và icon theo loại (UX 3.11); đúng bản antd 6.7.2 đang kéo nên lockfile chỉ có một bản.

**Quyết định nhỏ:**
- Open question 1 (phương án b): `NotificationsService.visibleWhere` lọc `recipientId = me` và `customerId IS NULL OR customer` thỏa `CustomerScopeService.customerWhere(người nhận)`; dùng cho list, unread-count, read, read-all, `publish`. ADMIN cũng chỉ thấy thông báo của mình; thông báo về khách đã xóa mềm bị ẩn với mọi vai trò.
- Open question 2 (phương án a): không ghi audit cho `:id/read`, `read-all`. Lý do: chỉ đổi trạng thái riêng tư của người nhận (`readAt`), không phải dữ liệu nghiệp vụ; dự án cũng không ghi audit cho đăng nhập, làm mới token.
- Open question 3 (phương án a): token chỉ kiểm lúc bắt tay; server chỉ ngắt khi tắt / xóa nhân viên.
- Migration viết tay `20261212120000_notification_customer` (khóa ngoại `Notification.customerId → Customer.id`, `ON DELETE CASCADE`). Đã kiểm bằng `prisma migrate diff --from-migrations … --to-schema … --script` với shadow DB `license_test_w3`: "This is an empty migration" (migrations khớp schema). Không chạy gì trên DB dev.
- `markRead`: đã đọc rồi thì không ghi, giữ `readAt`, không phát; chỉ phát `notification:count` khi có dòng đổi. `POST :id/read` và `read-all` trả 200 `{ unread }`.
- `publish(rows)` bắt lỗi theo từng người nhận và chỉ ghi log (dữ liệu đã commit; chuông tải lại khi kết nối lại), bỏ người nhận không tồn tại / đã tắt / đã xóa, bỏ thông báo ngoài phạm vi; không phát gì nếu người nhận không còn thông báo nào thấy được.
- Bắt tay: lỗi bất ngờ khi đọc user (DB) thì từ chối `UNAUTHORIZED` và ghi log lỗi (không có token). Token chỉ đọc từ `handshake.auth.token`.
- `AdminIoAdapter` ghép `cors: { origin: [ADMIN_ORIGIN], credentials: true }` đè lên mọi tùy chọn cors của gateway; e2e kiểm handshake polling: có `Access-Control-Allow-Origin` cho `ADMIN_ORIGIN`, không có cho origin lạ.
- Web: `UNREAD_COUNT_KEY` (`['notifications-unread-count']`) tách khỏi `NOTIFICATIONS_KEY` (`['notifications']`) để `notification:new` chỉ làm mới danh sách, badge chỉ theo `notification:count` / API. Bấm mục đã đọc trong dropdown thì chỉ mở khách, không gửi lại `:id/read`. `useSocket` gọi trong `NotificationBell` (nằm trên header của `AdminLayout`), nên socket sống đúng bằng khung.
- `NotificationType` + `NOTIFICATION_TYPE_LABELS` đặt ở `packages/shared/src/enums.ts`; `WS_PATH`, `NotificationEvent`, schema và kiểu ở `packages/shared/src/schemas/notifications.ts`.

**Bàn giao trong epic (đã chạy `tickets.py note`):**
- Story 5.1: "Story 5.2: ghi thông báo bằng NotificationsService.create(tx, data) trong transaction (createManyAndReturn + skipDuplicates, trả đúng dòng vừa chèn), sau commit gọi NotificationsService.publish(rows) để đẩy notification:new rồi notification:count; NotificationsModule export service và gateway."
- Story 5.3: "Story 5.2: route giữ chỗ /notifications ở apps/admin/src/router.tsx (thay bằng trang thật); GET /api/admin/notifications nhận notificationListQuerySchema (page, pageSize) ở packages/shared/src/schemas/notifications.ts, mở rộng thêm lọc loại, đã đọc; hook ở apps/admin/src/api/notifications.ts."

**Kiểm thử đột biến (TCCN 10)** — chạy `test:e2e -- notifications-socket` với `TEST_DATABASE_URL=…/license_test_w3`:
1. `emitToUser` phát `this.server.emit(...)` thay vì vào phòng: đỏ "push (TCCN 2) › sends notification:new then notification:count to every socket of the recipient only" (và "count events (TCCN 3)"), 2 failed / 7.
2. Bỏ kiểm tra `isActive` / `deletedAt` trong `authenticate`: đỏ "handshake (TCCN 1) › rejects six handshakes…" và "staff disabled or deleted (TCCN 9) › …", 2 failed / 7.
3. Bỏ hai lời gọi `disconnectUser` trong `StaffService`: đỏ "staff disabled or deleted (TCCN 9) › disconnects every socket…" (`roomSize` Expected 0, Received 2), 1 failed / 7.
Sau mỗi đột biến, file được chép lại từ bản sao lưu; `shasum` của `notifications.gateway.ts` và `staff.service.ts` trùng với trước khi đột biến (file chưa commit nên so bằng checksum thay cho `git diff`).

**Kết quả kiểm thử (2026-12-12):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 505, api 982, admin 426, api `test:vn-tz` 107).
- `TEST_DATABASE_URL=…/license_test_w3 pnpm --filter api test:e2e -- notifications scope-matrix staff`: 4 suite, 153 test xanh.
- `TEST_DATABASE_URL=…/license_test_w3 pnpm --filter api test:e2e`: 38 suite, 737 test xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build`, `pnpm --filter admin build`: build được.

**Kiểm thử thủ công trong trình duyệt:** chưa làm (người dùng làm sau: `pnpm dev`, hai trình duyệt Admin / nhân viên, chèn thông báo, tắt rồi bật api, Admin tắt nhân viên đang mở web).

**Rủi ro còn lại (ghi để PO / PM xử lý):**
- Cửa sổ race có sẵn ở `AdminUserCache`: nếu một lần bắt tay đọc DB (cache trượt) ngay trước khi Admin tắt nhân viên commit, kết quả cũ "đang hoạt động" có thể được ghi vào cache sau `invalidate` và socket vừa bắt tay vào phòng sau `disconnectUser`, nên còn mở. HTTP có cùng race (tối đa 30 giây); socket thì mở tới khi bị ngắt. Sửa đúng chỗ là `AdminUserCache` (bỏ ghi cache khi đã bị `invalidate` trong lúc đọc), ngoài phạm vi story này.
- `pnpm --filter admin test` trên máy đang tải cao (load ~23) có lần đỏ do `Test timed out in 5000ms` ở các file trang (staff, settings, plans, customers); chạy riêng các file đó thì xanh.

**Sửa sau review (2026-12-12, lượt review quick):**
- `apps/admin/src/hooks/use-socket.ts`: đặt lại `refreshTried = false` khi làm mới token lỗi tạm (trước `retryLater()`) và khi `connect_error` đến lúc `socket.active` còn true (lỗi truyền tải). Trước đó, làm mới lỗi tạm rồi bắt tay lại bằng token cũ, hoặc mất mạng lâu hơn hạn token sau một lần làm mới thành công, sẽ kết thúc phiên oan.
- Cùng file: bỏ cờ `firstConnect`; mọi lần `connect`, kể cả lần đầu, đều tải lại số chưa đọc và danh sách (khác Design Notes, vốn chỉ tải lại từ lần thứ hai). Lý do: lần tải lúc mount có thể lỗi (`retry: false`), hoặc thông báo được đẩy trước khi socket vào phòng.
- `apps/admin/src/hooks/use-socket.test.tsx`: test "mọi lần kết nối, kể cả lần đầu" thay test cũ; thêm hai test (làm mới lỗi mạng rồi `UNAUTHORIZED` lại; làm mới thành công, lỗi truyền tải, rồi `UNAUTHORIZED`). Bỏ hai dòng đặt lại thì đúng hai test mới đỏ.
- Sau sửa: `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (shared 505, api 982, admin 428, `test:vn-tz` 107); e2e toàn bộ trên `license_test_w3` xanh (38 suite, 737 test); build shared, api được.

## Plan Change Log

- Thêm `apps/admin/src/fake-socket.ts` (ngoài Code Map): `vi.mock('socket.io-client')` trong `setup-tests.ts` nạp `FakeSocket` từ file không import gì của app; đặt trong `test-utils.tsx` thì factory của mock phải import router → `use-socket` → `socket.io-client` (vòng). `test-utils.tsx` re-export `fakeSockets`, `latestSocket` và thêm `isNotificationRequest`.
- Thêm `apps/api/src/modules/notifications/admin-io.adapter.spec.ts` (CORS chỉ `ADMIN_ORIGIN`, giữ `path`, `serveClient`).
- `apps/admin/src/pages/customers/customer-detail-page.test.tsx`: phép đếm `api.calls` khi layout đang mount (tab khung không gọi API) bỏ qua request `/notifications*`, như `admin-layout.test.tsx`, `require-auth.test.tsx`; không nới kiểm tra nào khác.

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `use-socket.ts`: `refreshTried` chỉ được đặt lại khi `connect`, nên làm mới token lỗi tạm (mạng / 5xx) rồi lần thử lại bắt tay bằng token cũ bị `UNAUTHORIZED` gọi `endSession()`; tương tự khi mất mạng lâu hơn hạn token sau một lần làm mới thành công — đã kiểm: nhánh lỗi tạm gọi `retryLater()` mà không đặt lại cờ, `socket.connect()` dùng lại token cũ, nhánh `UNAUTHORIZED` có `refreshTried` thì `endSession()`; trái I/O Matrix ("lỗi tạm: thử lại") và `http.ts` (lỗi tạm giữ phiên). Đã sửa: đặt lại `refreshTried = false` ở nhánh lỗi tạm và khi `connect_error` có `socket.active`; thêm hai test.
  - `[low]` `[reject]` `notification-bell.tsx`: toast không bị đóng khi phiên kết thúc (holder của antd `App` nằm ngoài `AdminLayout`), nên còn hiện tối đa 8 giây trên `/login`, bấm vào thì gửi đọc không token và để `state.from` là trang khách — có thật nhưng chỉ khi đăng xuất / bị kết thúc phiên trong vòng 8 giây sau một toast rồi bấm vào toast cũ; hiếm gặp, và cách sửa thêm một effect dọn dẹp mới chứ không phải sửa thẳng một dòng.
  - `[low]` `[patch]` `use-socket.ts`: lần `connect` đầu không tải lại số chưa đọc, nên nếu request đếm lúc mount lỗi tạm (`retry: false`) hoặc có thông báo được đẩy trước khi socket vào phòng thì badge sai tới sự kiện `notification:count` kế tiếp — đã kiểm cờ `firstConnect` và cấu hình `query-client.ts`. Cách sửa là xóa nhánh bỏ qua. Đã sửa: bỏ `firstConnect`, mọi lần `connect` đều invalidate `UNREAD_COUNT_KEY` và danh sách; cập nhật test.

## Design Notes

**Lọc theo phạm vi** (một hàm private, dùng ở mọi truy vấn):

```ts
private visibleWhere(user: ScopeUser, extra: Prisma.NotificationWhereInput = {}): Prisma.NotificationWhereInput {
  return { AND: [
    { recipientId: user.id },
    { OR: [{ customerId: null }, { customer: this.scope.customerWhere(user) }] },
    extra,
  ] };
}
```

**Đọc:** `markRead(user, rawId)`: `parseUuid` (null thì 404) → `updateMany({ where: visibleWhere(user, { id, readAt: null }), data: { readAt: clock.now() } })`. `count === 0` thì `findFirst(visibleWhere(user, { id }))`: null thì 404, có thì đã đọc rồi (không đổi). Trả `{ unread }`; chỉ khi `count > 0` mới `emitToUser(user.id, COUNT, { unread })`. `markAllRead` tương tự với `{ readAt: null }`. `POST :id/read` và `read-all` đều trả 200 `NotificationUnreadCount`, cùng dạng với `GET unread-count` và payload `notification:count`, để web đặt badge ngay.

**Danh sách:** `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`, `include customer: { select: { id, code, fullName } }`, map sang `NotificationItem` (ISO string cho `readAt`, `createdAt`). `count` và `findMany` trong `$transaction([...])` như `StaffService.list`.

**Đường ghi chung cho Story 5.1:** `create(client: Prisma.TransactionClient | PrismaService, data: Prisma.NotificationCreateManyInput[])` dùng `client.notification.createManyAndReturn({ data, skipDuplicates: true, select: { id: true, recipientId: true } })`, chỉ trả các dòng vừa chèn. `publish(rows)` chạy sau commit: nhóm theo `recipientId`; `users.get(recipientId)` null, đã tắt hoặc đã xóa thì bỏ qua; đọc lại `visibleWhere(recipient, { id: { in: ids } })` theo `createdAt` tăng dần, phát `notification:new` từng mục rồi một `notification:count`. Story 5.2 chưa có nơi gọi ngoài test.

**Bắt tay:**

```ts
afterInit(server: Server): void {
  server.use((socket, next) => {
    this.authenticate(socket.handshake.auth?.token).then(
      (userId) => { socket.data.userId = userId; next(); },
      (code: ErrorCode) => next(Object.assign(new Error(ERROR_MESSAGES[code]), { data: { code } })),
    );
  });
}
```

`authenticate` ném đúng mã như `JwtAdminGuard`; lỗi bất ngờ (DB) thì từ chối `UNAUTHORIZED`, không ném ra ngoài. Lặp lại khoảng 10 dòng quy tắc của guard thay vì tách hàm dùng chung: guard gắn với context HTTP và thuộc Must not change; spec gateway khóa thứ tự kiểm tra. Kiểu `socket.data` khai báo qua tham số generic thứ tư (`SocketData`) của `Server`, ví dụ `{ userId: string }`.

**Migration viết tay** (cùng kiểu Prisma sinh ra; `migration_lock.toml` giữ nguyên):

```sql
-- Story 5.2: lọc thông báo theo phạm vi khách (architecture mục 5).
-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

Có thể kiểm bằng `prisma migrate diff` với shadow DB là `license_test_w3` (e2e cũng dựng lại schema từ migrations); không đụng DB dev dùng chung.

**Web, `useSocket({ onNew })`:** tạo socket trong `useEffect` khi mount (`io({ path: WS_PATH, auth: (cb) => cb({ token: useAuthStore.getState().accessToken ?? '' }) })`), handler qua ref để không tạo lại socket. Biến cục bộ: `firstConnect`, `refreshTried`, `disposed`, timer thử lại.
- `connect`: `refreshTried = false`; không phải lần đầu thì invalidate `UNREAD_COUNT_KEY` và list.
- `connect_error(err)`: `socket.active` thì để Socket.IO tự thử lại. Ngược lại theo `err.data?.code`: `UNAUTHORIZED` và chưa `refreshTried` thì `refreshAndReconnect()`; `UNAUTHORIZED` ngay sau khi vừa refresh thì `endSession()`; `ACCOUNT_DISABLED` thì `endSession(ACCOUNT_DISABLED)`; `MUST_CHANGE_PASSWORD` thì `markMustChangePassword()`; mã khác thì thử lại sau 5 giây.
- `disconnect(reason)`: `'io server disconnect'` thì `refreshAndReconnect()`; lý do khác thì Socket.IO tự kết nối lại.
- `refreshAndReconnect()`: `refreshTried = true`; `refreshAccessToken()` xong thì `socket.connect()` (nếu chưa `disposed`); lỗi mà `rejectsSession(err)` thì `endSession(sessionEndReason(err))`, lỗi tạm thì thử lại sau 5 giây.
- Cleanup: `disposed = true`, xóa timer, `socket.off()`, `socket.disconnect()`.

**Test admin bị ảnh hưởng:** chuông gọi `GET /notifications/unread-count` khi layout mount. Test chỉ đếm `api.calls` thì lọc bỏ URL bắt đầu bằng `/notifications`; handler mặc định 404 / lỗi khác chỉ làm query của chuông lỗi, không sao. Chạy cả bộ admin để tìm test nào handler mặc định trả 401 khi layout đang mount (chuông sẽ kích hoạt refresh); sửa bằng cách trả lời riêng cho `/notifications/unread-count`, không nới kiểm tra.

**Icon theo loại** (`@ant-design/icons`): `EXPIRING_SOON` `ClockCircleOutlined`, `EXPIRED` `ExclamationCircleOutlined`, `ORDER_COMPLETED_BY_STAFF` `CheckCircleOutlined`, `ORDER_PENDING_LONG` `HourglassOutlined`, `SYSTEM` `InfoCircleOutlined`; chuông `BellOutlined`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh, có test mới của enum và schema thông báo.
- `pnpm --filter api test` -- expected: xanh (gateway, service, staff, main spec).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e -- notifications scope-matrix staff` -- expected: xanh, có đủ dòng ma trận `/notifications*`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w3 pnpm --filter api test:e2e` -- expected: toàn bộ e2e xanh. Không bao giờ dùng `license_test`.
- `pnpm --filter admin test` -- expected: xanh; chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build` -- expected: build được.

**Manual checks (if no CLI):**
- Kiểm tra thủ công trong trình duyệt (người dùng làm sau, build không chờ): `pnpm dev`, đăng nhập Admin và nhân viên ở hai trình duyệt; chèn thông báo cho từng người thì đúng người thấy toast và badge; tắt api rồi bật lại thì chuông tự kết nối lại; Admin tắt nhân viên đang mở web thì web của nhân viên về `/login`. Ghi vào Implementation Notes là "chưa làm".

## Auto Run Result

Status: built

**Tóm tắt:** Thêm thông báo realtime cho web admin (Story 5.2). Api có module `notifications`:
- gateway Socket.IO `/ws` xác thực bằng access token theo thứ tự của `JwtAdminGuard`, phòng `user:{id}`, CORS chỉ `ADMIN_ORIGIN`;
- 4 route `/api/admin/notifications*` lọc theo người nhận và phạm vi khách;
- đường ghi `create` + `publish` dùng chung cho Story 5.1;
- migration quan hệ `Notification → Customer` (`ON DELETE CASCADE`).

`StaffService` ngắt mọi socket khi tắt hoặc xóa nhân viên. Web admin có hook `useSocket` (tự kết nối lại, làm mới token), `NotificationBell` (badge, dropdown 360px, toast 8 giây) và route giữ chỗ `/notifications`.

**File thay đổi:**
- `packages/shared/src/enums.ts`, `schemas/notifications.ts`, `index.ts` (+ spec): `NotificationType`, nhãn, `WS_PATH`, `NotificationEvent`, schema query, kiểu item và payload.
- `apps/api/prisma/schema.prisma`, `migrations/20261212120000_notification_customer/`: quan hệ `customer`.
- `apps/api/src/modules/notifications/*` (+ spec): gateway, service, controller, DTO, module, `AdminIoAdapter`.
- `apps/api/src/app.module.ts`, `app.setup.ts`, `main.spec.ts`: đăng ký module và adapter.
- `apps/api/src/modules/staff/staff.service.ts`, `staff.module.ts`, `staff.service.spec.ts`: ngắt socket khi tắt / xóa.
- `apps/api/test/notifications-socket.e2e-spec.ts`, `notifications.e2e-spec.ts`, `support/socket-client.ts`, `scope-matrix.e2e-spec.ts`: e2e và 12 dòng ma trận phạm vi.
- `apps/admin/src/api/notifications.ts`, `hooks/use-socket.ts`, `components/notification-bell.tsx` (+ test): API hook, socket, chuông.
- `apps/admin/src/layouts/admin-layout.tsx`, `router.tsx`, `utils/vn-time.ts`, `api/http.ts`: chuông trên header, route giữ chỗ, `formatRelativeTime`, export hai hàm phiên.
- `apps/admin/src/fake-socket.ts`, `setup-tests.ts`, `test-utils.tsx` và 3 test cũ: socket giả toàn cục; phép đếm request bỏ qua `/notifications*`.
- `apps/api/package.json`, `apps/admin/package.json`, `pnpm-lock.yaml`: thư viện mới.
- `docs/planning/architecture.md`: bảng phiên bản (mục 3), quan hệ mới (mục 5).
- Ticket 5.1 và 5.3: mỗi ticket một dòng bàn giao (`tickets.py note`).

**Review (quick):** 3 phát hiện.
- Sửa 2: 1 medium (phiên bị kết thúc oan khi làm mới token lỗi tạm), 1 low (lần kết nối đầu không tải lại số chưa đọc).
- Hoãn: 0.
- Bác 1 (low): toast còn hiện tối đa 8 giây sau khi phiên kết thúc. Lý do bác: hiếm gặp, và cách sửa cần thêm effect dọn dẹp mới.

**Đề xuất review tiếp:** false. Lượt này sửa 1 medium, 1 low, 0 high. Cần từ 1 high hoặc 2 medium trở lên mới đề xuất.

**Kiểm tra đã chạy (sau khi sửa):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 505, api 982, admin 428, `test:vn-tz` 107).
- `TEST_DATABASE_URL=…/license_test_w3 pnpm --filter api test:e2e`: xanh (38 suite, 737 test; riêng nhóm thông báo 13 test).
- Build shared và api: được.
- Kiểm thử đột biến (3 trường hợp): e2e đỏ đúng chỗ.
- Mọi dòng I/O Matrix đều có test đã chạy và xanh.

**Rủi ro còn lại:**
- Chưa kiểm thử thủ công trong trình duyệt (người dùng làm sau).
- Race có sẵn ở `AdminUserCache`: socket bắt tay đúng lúc Admin tắt nhân viên có thể còn mở. Đã ghi để PO / PM xử lý.
- Test admin có thể chập chờn (`Test timed out in 5000ms`) khi máy tải cao.
- Toast của phiên vừa kết thúc còn hiện tối đa 8 giây (đã bác ở review).
