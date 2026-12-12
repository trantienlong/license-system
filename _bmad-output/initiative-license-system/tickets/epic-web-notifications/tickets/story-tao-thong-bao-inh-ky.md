---
id: 1
type: story
title: "Tạo thông báo định kỳ"
parent: epic-web-notifications
covers: [R1]
after: [2, '1.9', '2.1', '2.4', '2.9', '2.11']
refined: true
hitl: false
risk: high
---

# Tạo thông báo định kỳ

## Description

Mỗi giờ và khi server khởi động, hệ thống tạo thông báo sắp hết hạn (kể cả khách dùng thử), hết hạn và đơn chờ thanh toán quá 3 ngày cho người phụ trách hiện tại và mọi Admin đang hoạt động, không trùng, không chạy chồng (FR-90, 91, 94, A8). Thông báo vừa tạo, kể cả `ORDER_COMPLETED_BY_STAFF` do Story 2.9 ghi khi nhân viên xác nhận đơn, được đẩy realtime qua gateway của Story 5.2. Story nhận thêm cron dọn token hết hạn hằng ngày (deferred-work mục 3, Decision 2026-12-10 ở Notes của epic). Story 5.3 dùng lại điều kiện `EXPIRED` cho hộp thoại tóm tắt.

## Requirements

1. **Lịch chạy và khóa chống chạy chồng** (R1; TCCN 1; architecture 9)
   **Given** DB có một khách sắp hết hạn chưa có thông báo
   **When** api khởi động xong; và (lượt khác) một lượt cron chạy trong lúc test đang giữ khóa advisory của cron ở một kết nối khác
   **Then** lượt chạy khi khởi động tạo thông báo cho khách đó, không chờ tới đầu giờ kế tiếp; cron được lên lịch `0 * * * *`
   **And** lượt chạy gặp khóa đang bị giữ trả về ngay, không tạo bản ghi nào; test nhả khóa rồi chạy lại thì lượt đó làm việc bình thường

2. **Sắp hết hạn, không trùng** (R1; TCCN 2; FR-90, FR-91)
   **Given** `warnDays` = 2; nhân viên A phụ trách khách k1 còn 2 ngày, k2 còn 3 ngày, k3 bị khóa còn 1 ngày, k4 đã xóa mềm còn 1 ngày; hai Admin đang hoạt động, một Admin đã bị tắt
   **When** cron chạy hai lần
   **Then** k1 có đúng một `EXPIRING_SOON` cho A và cho mỗi Admin đang hoạt động, `dedupeKey` `EXPIRING_SOON:{customerId}:{expiresAt ISO}`; k2, k3, k4 không có; Admin đã tắt không nhận
   **And** lần chạy thứ hai không tạo thêm bản ghi nào và không phát sự kiện nào

3. **Gia hạn rồi lại sắp hết hạn** (R1; TCCN 2)
   **Given** k1 đã có `EXPIRING_SOON`
   **When** k1 được gia hạn (`expiresAt` đổi), thời gian trôi tới lúc k1 lại còn ≤ 2 ngày, rồi cron chạy
   **Then** mỗi người nhận có thêm đúng một `EXPIRING_SOON` cho `expiresAt` mới
   **And** thông báo cũ giữ nguyên

4. **Đã hết hạn** (R1; TCCN 3; FR-90; architecture 9)
   **Given** khách hết hạn 1 giờ trước, khách hết hạn 8 ngày trước, khách bị khóa hết hạn 1 ngày trước
   **When** cron chạy hai lần
   **Then** chỉ khách hết hạn 1 giờ trước có `EXPIRED` cho người phụ trách và mọi Admin đang hoạt động, mỗi người đúng một bản ghi (`EXPIRED:{customerId}:{expiresAt ISO}`)
   **And** khách hết hạn 8 ngày trước và khách bị khóa không có (khách bị khóa: Open question ở Notes, phương án a)

5. **Đơn chờ quá 3 ngày theo người phụ trách hiện tại** (R1; TCCN 3, 5; FR-94)
   **Given** nhân viên A tạo đơn chờ Đ1 cho khách k của A 4 ngày trước, rồi Admin chuyển k sang nhân viên B; k còn đơn chờ Đ2 tạo 2 ngày trước và đơn Đ3 tạo 5 ngày trước đã hủy
   **When** cron chạy hai lần
   **Then** B và mỗi Admin đang hoạt động có đúng một `ORDER_PENDING_LONG` cho Đ1 (`ORDER_PENDING_LONG:{orderId}`); A không có
   **And** Đ2 và Đ3 không có thông báo

6. **Nhân viên không nhận thông báo về khách của người khác** (R1; TCCN 4; FR-91; C1)
   **Given** nhân viên A có khách sắp hết hạn, khách vừa hết hạn và đơn chờ quá 3 ngày; nhân viên B có khách sắp hết hạn của mình; cả hai đang mở socket
   **When** cron chạy
   **Then** không có bản ghi nào của B gắn khách hay đơn của A, và ngược lại
   **And** socket của B không nhận sự kiện nào về khách của A

7. **Khách dùng thử sắp hết hạn** (R1; TCCN 6; FR-90; Decision 2026-12-05 ở Notes của initiative)
   **Given** `warnDays` = 2; nhân viên A có khách thử k5 còn 1 ngày, khách thử k6 còn 3 ngày, khách trả phí k7 còn 2 ngày
   **When** cron chạy
   **Then** k5 và k7 có `EXPIRING_SOON` cho A và cho Admin; k6 không có
   **And** tập khách có `EXPIRING_SOON` của A trùng tập khách của `GET /customers?status=EXPIRING_SOON` khi A gọi (cùng điều kiện, Story 2.4)

8. **Đẩy realtime sau khi ghi** (R1; TCCN 3; architecture 6.4 bước 9, 9)
   **Given** Admin có socket đang mở (Story 5.2)
   **When** cron tạo thông báo mới cho Admin; nhân viên xác nhận một đơn (`POST /orders/:id/confirm`, Story 2.9); Admin xác nhận một đơn khác
   **Then** socket của Admin nhận `notification:new` cho từng bản ghi thật sự vừa tạo và `notification:count` mới, chỉ sau khi transaction commit
   **And** cron chạy lại không tạo bản ghi mới thì không phát gì; xác nhận lỗi (rollback) không phát gì; Admin xác nhận thì không có thông báo nào

9. **Ranh giới ngày giờ VN** (R1; TCCN 2; C3)
   **Given** `warnDays` = 2, test chạy với `TZ=UTC`; khách k8 hết hạn 10/01 23:59:59 giờ VN, khách k9 hết hạn 11/01 23:59:59 giờ VN; đồng hồ ở 08/01 23:30 giờ VN
   **When** cron chạy; đồng hồ tiến tới 09/01 00:30 giờ VN (vẫn là ngày 08/01 theo UTC); cron chạy lại
   **Then** lượt đầu chỉ k8 có `EXPIRING_SOON`
   **And** lượt sau k9 có `EXPIRING_SOON`, k8 không có bản ghi thứ hai

10. **Dọn token hết hạn hằng ngày** (R1; deferred-work mục 3; architecture 9)
   **Given** `RefreshToken` đã hết hạn, `RefreshToken` còn hạn đã bị thu hồi, `RefreshToken` còn hạn; `PasswordResetToken` đã hết hạn (đã dùng và chưa dùng), `PasswordResetToken` còn hạn
   **When** cron dọn dẹp hằng ngày chạy
   **Then** chỉ các token đã hết hạn bị xóa
   **And** token còn hạn giữ nguyên, kể cả refresh token đã bị thu hồi (để phát hiện dùng lại vẫn đúng); `ClientSession` không bị đụng tới

## Boundaries

- Gateway `/ws`, API đọc và đánh dấu đã đọc, chuông, toast: Story 5.2. Hộp thoại tóm tắt, `GET /notifications/login-summary`, trang `/notifications`: Story 5.3.
- Bản ghi `ORDER_COMPLETED_BY_STAFF` và người nhận do Story 2.9 ghi trong transaction xác nhận; story này chỉ thêm bước đẩy realtime sau commit.
- Không gửi email, Telegram, Zalo (PRD mục 7 "Đã loại").
- Must not change: kết quả, mã lỗi và transaction của `OrdersService.confirm` (Story 2.9); điều kiện `customerStatusWhere` của danh sách khách (Story 2.4); không kết thúc `ClientSession` vì lâu không heartbeat (architecture 9).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-web-notifications/epic-web-notifications.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 5, Story 5.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 3, 5 (`Notification`, `RefreshToken`, `PasswordResetToken`), 6.2, 6.3, 6.4 bước 9, 9, 13
- prd — docs/planning/PRD.md mục 4 (H2), 5.9 (FR-90, FR-91, FR-94)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10)
- deferred — _bmad-output/initiative-license-system/deferred-work.md (mục 3, nguồn: plan Story 1.7)
- rules — AGENTS.md quy tắc 1, 2, 5

## Notes

- Open question: `EXPIRED` (cron, và hộp thoại của Story 5.3 vì dùng cùng điều kiện) có loại khách bị khóa không. architecture 9 ghi "chưa khóa" cho `EXPIRING_SOON` nhưng không ghi cho `EXPIRED`; bộ lọc "Hết hạn" của danh sách khách (Story 2.4) loại khách bị khóa. Phương án: (a) loại khách bị khóa và đã xóa, để số trong hộp thoại nằm trong bộ lọc "Hết hạn"; (b) gồm cả khách bị khóa, đúng chữ architecture 9. Build không người giám sát làm theo (a) (TCCN 4).
- Assumption: người phụ trách nhận thông báo kể cả khi đang bị tắt (tài liệu chỉ ràng buộc Admin "đang hoạt động"); người phụ trách là Admin thì gộp, không tạo hai bản ghi. Admin đang hoạt động: `role` ADMIN, `isActive` true, `deletedAt` null (giống Notes Story 2.9).
- Assumption: `ORDER_PENDING_LONG` bỏ qua đơn của khách đã xóa mềm; "tạo hơn 3 ngày" là `createdAt < now − 72 giờ` (theo thời điểm, không theo ngày VN).
- Assumption: `title` và `body` tiếng Việt, ghi một lần lúc tạo, giờ hiển thị theo giờ VN (`dd/MM/yyyy HH:mm`). Ví dụ: `EXPIRING_SOON` "Khách sắp hết hạn" / "{Họ tên} ({mã}) hết hạn lúc {giờ}"; `EXPIRED` "Khách đã hết hạn" / "{Họ tên} ({mã}) hết hạn lúc {giờ}, chưa gia hạn"; `ORDER_PENDING_LONG` "Đơn chờ thanh toán quá 3 ngày" / "Đơn {mã chuyển khoản} của {Họ tên} ({mã}) chờ từ {ngày}".
- Assumption: không ghi audit cho thông báo do cron tạo và cho lượt dọn token (không có người thao tác, không đổi dữ liệu nghiệp vụ; Story 2.9 cũng không ghi audit riêng cho bản ghi thông báo).
- Assumption: cron dọn token chạy 03:00 giờ VN hằng ngày (`timeZone: 'Asia/Ho_Chi_Minh'`), dùng cùng kiểu khóa advisory.
- Khóa advisory: dự án khóa bằng `pg_advisory_xact_lock(<không gian>::int4, <khóa>)` trong transaction tương tác, mỗi tính năng một không gian riêng (`REFRESH_TOKEN_LOCK_NS` "RFTK", `PLAN_LOCK_NS` "PLAN"). `pg_try_advisory_lock` (architecture 9, TCCN 1) là khóa theo phiên: với pool của Prisma, lệnh khóa và lệnh nhả gọi rời có thể chạy trên hai kết nối khác nhau, khóa bị kẹt. Giữ khóa trong một transaction tương tác (mọi lệnh chạy trên cùng một kết nối): gọi `pg_try_advisory_lock` và `pg_advisory_unlock` trong transaction đó, hoặc dùng biến thể `pg_try_advisory_xact_lock` (tự nhả khi transaction kết thúc) và ghi lý do vào Dev Notes. Không gian khóa mới, riêng cho cron. Đặt `timeout` của transaction đủ cho một lượt chạy (mặc định của Prisma là 5 giây). Đẩy realtime sau commit. SQL thô có tham số (AGENTS.md › Quy ước code).
- Điều kiện: `EXPIRING_SOON` dùng `customerStatusWhere(EXPIRING_SOON, now, warnDays)` (`apps/api/src/modules/customers/customer-status.ts`, Story 2.4) để khớp thẻ và bộ lọc (TCCN 7). Hàm này không có điều kiện khách đã xóa (nó dựa vào `CustomerScopeService`), nên cron tự thêm `deletedAt: null` (k4 ở TCCN 2 bắt lỗi này). `EXPIRED` là chưa xóa, chưa khóa, `now − 7 ngày < expiresAt ≤ now`; đặt điều kiện này cạnh `customerStatusWhere` để Story 5.3 dùng lại cho `login-summary`. `warnDays` đọc từ `SettingsService.get('license')` mỗi lượt chạy. `now` lấy từ `CLOCK` (`apps/api/src/common/time/clock.ts`) để e2e tua giờ bằng `FakeClock` (`apps/api/test/support/fake-clock.ts`). `dedupeKey` dùng `expiresAt.toISOString()`.
- Ghi và đẩy: dùng đường ghi dùng chung của Story 5.2 trong `NotificationsService`. `createMany({ skipDuplicates: true })` của architecture 9 chỉ trả số bản ghi, nên lấy bản ghi vừa tạo bằng `createManyAndReturn({ skipDuplicates: true })` hoặc `INSERT … ON CONFLICT DO NOTHING RETURNING` có tham số.
- Xác nhận đơn (Story 2.9, chưa build lúc chia ticket): bản ghi `ORDER_COMPLETED_BY_STAFF` được ghi trong transaction của `OrdersService.confirm`, `dedupeKey` `ORDER_COMPLETED_BY_STAFF:{orderId}` (Notes Story 2.9). Story này cho transaction trả về các bản ghi đó và đẩy sau commit; đọc code thật của Story 2.9 trước khi sửa.
- Chạy khi khởi động: không chặn api khởi động (chạy nền, lỗi chỉ ghi log). `createTestApp` (`apps/api/test/support/create-test-app.ts`) cũng kích hoạt lượt này: test phải chờ lượt khởi động xong trước khi tạo dữ liệu, hoặc tắt lượt này bằng biến môi trường (thêm vào `.env.example`), để kết quả xác định.
- `@nestjs/schedule` chưa có trong `apps/api` (có ở architecture mục 3): ghim chính xác, thêm dòng bảng phiên bản.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): chạy `pnpm dev`, Admin mở web ở một trình duyệt, nhân viên xác nhận một đơn ở trình duyệt khác; Admin thấy toast và badge tăng. Ghi kết quả vào Dev Notes.
- Kiểm tra thêm (risk high): chạy hai lượt cron song song nhiều vòng trên DB test, số thông báo luôn bằng một lượt; kiểm thử đột biến: bỏ điều kiện người phụ trách (gửi cho mọi nhân viên), bỏ `skipDuplicates`, hoặc lấy người nhận `ORDER_PENDING_LONG` theo người tạo đơn thì test TCCN 6, 2, 5 phải đỏ. Ghi kết quả vào Dev Notes.
- Story 5.2: ghi thông báo bằng NotificationsService.create(tx, data) trong transaction (createManyAndReturn + skipDuplicates, trả đúng dòng vừa chèn), sau commit gọi NotificationsService.publish(rows) để đẩy notification:new rồi notification:count; NotificationsModule export service và gateway.
