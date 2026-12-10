---
id: 2
type: story
title: "Chuông thông báo realtime và toast"
parent: epic-web-notifications
covers: [R2]
after: ['1.4', '1.5', '1.10', '2.2', '2.5', '2.11']
refined: true
hitl: false
risk: high
---

# Chuông thông báo realtime và toast

## Description

Là người dùng web admin, tôi thấy số thông báo chưa đọc trên chuông và nhận toast ngay khi có thông báo mới, không cần tải lại trang (FR-92, D1). Story dựng gateway Socket.IO `/ws` đã xác thực, API đọc và đánh dấu đã đọc, chuông, toast, tự kết nối lại; Admin tắt hoặc xóa nhân viên thì socket của họ bị ngắt ngay (FR-06). Story 5.1 dùng gateway này để đẩy thông báo của cron và của xác nhận đơn; Story 5.3 dùng API danh sách cho trang Tất cả thông báo.

## Requirements

1. **Xác thực khi kết nối** (R2; TCCN 1; FR-06; architecture 7.1, 11)
   **Given** STAFF A đang hoạt động, STAFF C đã bị tắt, STAFF E đã bị xóa mềm
   **When** client Socket.IO kết nối tới `path: '/ws'` (namespace mặc định) với: không có `auth.token`; token ký sai khóa; token đã hết hạn; access token còn hạn của C; của E; của A
   **Then** năm trường hợp đầu bị từ chối (`connect_error`), không vào phòng nào và không nhận sự kiện nào
   **And** A kết nối được và nằm trong đúng phòng `user:{A.id}`

2. **Mỗi người chỉ nhận sự kiện của mình** (R2; TCCN 1; FR-91; C1)
   **Given** A mở hai socket (hai tab), B mở một socket
   **When** server ghi một thông báo mới cho A
   **Then** cả hai socket của A nhận `notification:new` {notification} và `notification:count` {unread} với số chưa đọc mới của A
   **And** socket của B không nhận sự kiện nào

3. **API thông báo của chính mình** (R2; TCCN 2; architecture 7.1)
   **Given** A có 12 thông báo (3 đã đọc), B có 2 thông báo
   **When** A gọi `GET /notifications?page=1&pageSize=10`, `GET /notifications/unread-count`, `POST /notifications/:id/read` với một thông báo chưa đọc, rồi `POST /notifications/read-all`
   **Then** danh sách trả `{ items, total: 12, page: 1, pageSize: 10 }`, mới nhất trước, chỉ thông báo của A; số chưa đọc lần lượt là 9, 8 sau khi đọc một, 0 sau khi đọc tất cả
   **And** mỗi lần số chưa đọc đổi thì mọi socket của A nhận `notification:count`; đọc lại một thông báo đã đọc không đổi `readAt`; thông báo của B không đổi

4. **Thông báo của người khác trả 404** (R2; TCCN 2; C1)
   **Given** thông báo n của A
   **When** B gọi `POST /notifications/:id/read` với n, với một id không tồn tại, với một id không phải UUID; và ADMIN gọi với n
   **Then** cả bốn lượt nhận `404 NOT_FOUND` giống hệt nhau (Admin cũng chỉ đọc được thông báo của chính mình), n vẫn chưa đọc
   **And** ma trận phạm vi có dòng cho bốn route `/notifications*` của story với `asStaff(a)`, `asStaff(b)`, `asAdmin()`: mỗi vai trò nhận mã thành công với thông báo của mình và 404 với thông báo của người khác

5. **Thông báo về khách đã ra khỏi phạm vi** (R2; C1; Open question ở Notes, phương án b)
   **Given** A có thông báo t1 về khách k của A và thông báo t2 không gắn khách
   **When** Admin chuyển k sang nhân viên B (hoặc xóa mềm k), rồi A mở danh sách và số chưa đọc
   **Then** t1 không còn trong danh sách và không được đếm; t2 vẫn hiện
   **And** B không thấy t1 (thông báo luôn thuộc người nhận)

6. **Chuông thông báo** (R2; TCCN 3; UX 3.11)
   **Given** người dùng đã đăng nhập và có 3 thông báo chưa đọc
   **When** mở web admin rồi bấm chuông trên header
   **Then** chuông có badge 3; dropdown rộng 360px hiện 10 thông báo mới nhất (icon theo loại, nội dung, thời gian tương đối như "5 phút trước"), mục chưa đọc có nền nhạt; chân dropdown có [Đọc tất cả] [Xem tất cả]
   **And** bấm một mục mở `/customers/:id` của khách và đánh dấu đã đọc (badge giảm 1); [Đọc tất cả] đưa badge về 0; [Xem tất cả] mở `/notifications`

7. **Toast khi có thông báo mới** (R2; TCCN 3; UX 3.11)
   **Given** web admin đang mở ở một trang bất kỳ
   **When** socket nhận `notification:new`
   **Then** `notification` của Ant hiện ở góc phải trên với nội dung thông báo, tự đóng sau 8 giây, badge tăng 1
   **And** bấm toast mở chi tiết khách và đánh dấu thông báo đó đã đọc

8. **Tự kết nối lại** (R2; TCCN 4; architecture 7.1)
   **Given** socket đang kết nối và access token trong bộ nhớ đã hết hạn
   **When** mất kết nối (api khởi động lại hoặc mạng rớt) rồi api sống lại
   **Then** client tự kết nối lại; lần bắt tay bị từ chối vì token hết hạn thì client làm mới token (`POST /auth/refresh`) một lần rồi kết nối lại bằng token mới
   **And** kết nối lại xong thì số chưa đọc được tải lại từ `GET /notifications/unread-count`; làm mới token bị từ chối thì phiên kết thúc như Story 1.5 (về `/login`)

9. **Ngắt socket khi tắt hoặc xóa nhân viên** (R2; TCCN 5; FR-06; Story 1.10)
   **Given** nhân viên A và nhân viên E (không còn khách) mỗi người có hai socket đang mở
   **When** Admin tắt A (`PATCH /staff/:id` với `isActive: false`); Admin xóa E (`DELETE /staff/:id`)
   **Then** mọi socket của A, của E bị server ngắt ngay khi request trả về, không chờ hết 30 giây cache của guard; web admin đang mở của A thử kết nối lại kèm làm mới token (như TCCN 4), làm mới bị từ chối nên phiên kết thúc và web về `/login`
   **And** kết nối lại bằng access token còn hạn của A hoặc E bị từ chối; socket của người khác vẫn mở; `PATCH /staff/:id` không đổi `isActive` (ví dụ chỉ sửa họ tên) không ngắt socket nào

## Boundaries

- Tạo thông báo định kỳ, đẩy realtime thông báo của cron và của xác nhận đơn (Story 2.9): Story 5.1.
- Hộp thoại tóm tắt khi đăng nhập, trang `/notifications` có lọc loại, đã đọc / chưa đọc: Story 5.3. Story này chỉ đặt route giữ chỗ cho [Xem tất cả] (Notes).
- Proxy `/ws` qua Caddy ở production: Story 7.3. Nhiều instance (Redis adapter): ngoài phạm vi (ADR-10).
- Đổi mật khẩu (Story 1.6) và Admin reset mật khẩu nhân viên (Story 1.10) không ngắt socket; chỉ tắt và xóa nhân viên ngắt (TCCN 5).
- Must not change: kết quả, mã lỗi và audit của `PATCH /staff/:id`, `DELETE /staff/:id` (Story 1.10); cách `JwtAdminGuard` chặn tài khoản bị tắt (Story 1.4); cách web làm mới token và kết thúc phiên (Story 1.5).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-web-notifications/epic-web-notifications.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 5, Story 5.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 2 (header có chuông), 3.11, 5
- architecture — docs/planning/architecture.md mục 2 (ADR-10), 3, 4 (`notifications/`, `hooks/useSocket`), 5 (`Notification`), 6.3, 7 (phân trang), 7.1 (Thông báo web, WebSocket), 11 (nhân viên bị khóa), 13
- prd — docs/planning/PRD.md mục 5.1 (FR-06), 5.9 (FR-91, FR-92)
- rules — AGENTS.md quy tắc 1, 7, 10

## Notes

- Open question: danh sách và số chưa đọc có ẩn thông báo về khách đã chuyển sang người khác hay đã xóa mềm không. architecture 7.1 chỉ ghi "của chính mình"; AGENTS.md quy tắc 1 và FR-91 không cho nhân viên thấy khách của người khác. Phương án: (a) chỉ lọc theo `recipientId`, thông báo cũ vẫn hiện tên khách; (b) thông báo có `customerId` chỉ hiện và chỉ được đếm khi khách còn trong phạm vi của người nhận (`CustomerScopeService.customerWhere`), thông báo không gắn khách luôn hiện; `notification:count` dùng cùng điều kiện. Build không người giám sát làm theo (b) (TCCN 5).
- Open question: có ghi audit khi đánh dấu đã đọc, đọc tất cả không. AGENTS.md quy tắc 7 nói "mọi thao tác thay đổi dữ liệu"; dự án chưa ghi audit cho đăng nhập, làm mới token. Phương án: (a) không ghi, vì chỉ đổi trạng thái riêng của người nhận, không phải dữ liệu nghiệp vụ; (b) ghi, thêm `NOTIFICATION_READ`, `NOTIFICATION_READ_ALL` vào `packages/shared/src/audit-actions.ts`. Build không người giám sát làm theo (a) và ghi lý do vào Dev Notes.
- Open question: socket còn mở khi access token hết hạn. architecture 7.1 chỉ nói client làm mới token rồi kết nối lại. Phương án: (a) server chỉ kiểm tra token lúc bắt tay, ngắt khi tắt / xóa nhân viên (TCCN 9), web tự ngắt khi phiên kết thúc; (b) server ngắt socket đúng lúc `exp` của token, client làm mới rồi kết nối lại mỗi 15 phút. Build không người giám sát làm theo (a).
- Open question: icon chuông và icon theo loại (UX 3.11) cần bộ icon; `@ant-design/icons` không có ở architecture mục 3 và Story 1.5 đã tránh thêm nó. Phương án: (a) thêm `@ant-design/icons` (bộ icon chính thức của antd, cùng major với antd 6), ghim chính xác, ghi lý do vào Dev Notes và dòng bảng phiên bản; (b) không thêm thư viện, dùng ký tự hoặc SVG viết tay. Build không người giám sát làm theo (a).
- Assumption: người dùng đang bị buộc đổi mật khẩu bị từ chối khi bắt tay (giống `JwtAdminGuard`, `403 MUST_CHANGE_PASSWORD`); web chỉ kết nối khi phiên `authenticated` và `mustChangePassword` là false, ngắt khi đăng xuất hoặc `endSession`.
- Assumption: `Notification` chưa có quan hệ Prisma tới `Customer` (`customerId` là cột thường, architecture mục 5, `apps/api/prisma/schema.prisma`), nên chưa lọc được theo phạm vi hay trả `customer` bằng quan hệ. Story thêm quan hệ tùy chọn `customer Customer?` bằng migration, khóa ngoại `onDelete: Cascade` (Story 7.1 xóa vĩnh viễn khách thì thông báo của khách đi theo), rồi lọc `OR: [{ customerId: null }, { customer: <điều kiện phạm vi> }]`; ghi vào Dev Notes và mô hình ở architecture mục 5. Không thêm được thì dùng truy vấn con có tham số trên `Customer` với cùng điều kiện của `CustomerScopeService`.
- Assumption: một thông báo trả về (API và `notification:new`) có `id`, `type`, `title`, `body`, `customerId`, `orderId`, `customer` (`{ id, code, fullName }` hoặc null), `readAt`, `createdAt`; kiểu đặt ở `packages/shared`. Thông báo không gắn khách: bấm chỉ đánh dấu đã đọc, không chuyển trang.
- Bắt tay dùng lại `AccessTokenService.verify` và `AdminUserCache.get` (`apps/api/src/common/auth/`, `AuthModule` là global), cùng quy tắc với `JwtAdminGuard`. Từ chối bằng middleware của server Socket.IO để client nhận `connect_error` có mã (`UNAUTHORIZED`, `ACCOUNT_DISABLED`, `MUST_CHANGE_PASSWORD`) và chỉ làm mới token khi mã là `UNAUTHORIZED`. Không ghi token vào log (C4). CORS của Socket.IO chỉ cho `ADMIN_ORIGIN`, như HTTP ở `apps/api/src/app.setup.ts`.
- Ngắt socket: `StaffService.update` và `StaffService.remove` (`apps/api/src/modules/staff/staff.service.ts`) đã gọi `this.users.invalidate(id)` sau commit; ngắt mọi socket của phòng `user:{id}` (`disconnectSockets(true)`) ngay sau dòng đó, nhưng ở `update` chỉ khi `isActive` vừa thành false (`invalidate` chạy cho mọi lần sửa). Module nhân viên import module thông báo, không import ngược. Server chủ động ngắt thì `socket.io-client` không tự kết nối lại: web phải tự làm mới token rồi gọi `connect()` (TCCN 8, 9).
- `IpThrottlerGuard` là `APP_GUARD` và đọc context HTTP. Gateway chỉ phát sự kiện, không cần handler `@SubscribeMessage`; nếu thêm handler thì phải kiểm tra guard với context WebSocket.
- Ghi thông báo: tạo trong `NotificationsService` một đường ghi dùng chung trả về đúng các bản ghi vừa tạo (`createManyAndReturn` với `skipDuplicates: true`, hoặc `INSERT … ON CONFLICT DO NOTHING RETURNING` có tham số) và một hàm đẩy `notification:new`, `notification:count` sau commit. Story 5.1 dùng lại cho cron và cho xác nhận đơn.
- `NotificationType` chưa có trong `packages/shared/src/enums.ts`: thêm enum (đúng năm giá trị của schema Prisma) cùng nhãn tiếng Việt; Story 5.3 dùng cho bộ lọc Loại.
- E2E socket: test cần `app.listen(0)` (supertest không mở cổng) và `socket.io-client` trong devDependencies của api (cùng thư viện admin dùng, ghi lý do). Ma trận phạm vi ở `apps/api/test/scope-matrix.e2e-spec.ts`, tiện ích `test/support/scope-actors.ts`.
- Thư viện: `@nestjs/websockets`, `@nestjs/platform-socket.io` (cùng major 11 với NestJS đang dùng), `socket.io-client` cho admin; ghim chính xác và thêm dòng vào bảng phiên bản ở architecture mục 3. Proxy `/ws` của Vite đã có (`apps/admin/vite.config.ts`, Story 1.1).
- Web admin: hook `useSocket` ở `apps/admin/src/hooks/` (architecture mục 4); `auth` dạng hàm đọc `useAuthStore.getState().accessToken` để mỗi lần kết nối lại dùng token mới; làm mới token bằng `refreshAccessToken()` và kết thúc phiên bằng `endSession()` của `apps/admin/src/api/http.ts`. Gọi API qua hook TanStack Query trong `apps/admin/src/api/` (ví dụ `notifications.ts`), không gọi axios trong component. Chuông đặt trên header của `apps/admin/src/layouts/admin-layout.tsx`, trước menu người dùng. Toast dùng `App.useApp().notification` (antd `App` đã bọc ở `apps/admin/src/app-providers.tsx`). Thời gian tương đối dùng plugin `relativeTime` của dayjs (locale `vi` đặt ở `apps/admin/src/utils/vn-time.ts`).
- `/notifications` không có trong `PAGES` (`apps/admin/src/navigation.ts`) vì không nằm trên menu (UX mục 2): thêm route riêng trong khung hiện trang giữ chỗ "Tất cả thông báo", để [Xem tất cả] không ra trang 404; Story 5.3 thay bằng trang thật. Trang chi tiết khách `/customers/:id` có từ Story 2.5.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): chạy `pnpm dev`, đăng nhập Admin và nhân viên ở hai trình duyệt; chèn một thông báo cho từng người thì đúng người thấy toast và badge; tắt api rồi bật lại thì chuông tự kết nối lại; Admin tắt nhân viên đang mở web thì web của nhân viên về trang đăng nhập. Ghi kết quả vào Dev Notes.
- Kiểm tra thêm (risk high): kiểm thử đột biến: phát sự kiện cho mọi socket thay vì phòng `user:{id}`, bỏ kiểm tra `isActive` / `deletedAt` lúc bắt tay, bỏ bước ngắt socket trong `StaffService` thì e2e TCCN 2, 1, 9 phải đỏ. Ghi kết quả vào Dev Notes.
