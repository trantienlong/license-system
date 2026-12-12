---
id: 3
type: story
title: "Hộp thoại tóm tắt khi đăng nhập và trang Tất cả thông báo"
parent: epic-web-notifications
covers: [R3]
after: [1, 2, '1.9', '2.2', '2.4', '2.11']
refined: true
hitl: false
risk: medium
---

# Hộp thoại tóm tắt khi đăng nhập và trang Tất cả thông báo

## Description

Ngay sau khi đăng nhập, người dùng có khách sắp hết hạn hoặc vừa hết hạn trong phạm vi của mình thấy một hộp thoại tóm tắt, một lần mỗi phiên đăng nhập, và bấm [Xem danh sách] để mở Danh sách khách đã lọc (FR-93). Trang `/notifications` liệt kê mọi thông báo của người dùng, lọc theo loại và đã đọc / chưa đọc, có phân trang (FR-95). Số "vừa hết hạn" dùng đúng điều kiện cron `EXPIRED` của Story 5.1; danh sách dùng API của Story 5.2. Story 6.4 đổi đích [Xem danh sách] sang Lịch hết hạn.

## Requirements

1. **Số tóm tắt trong phạm vi** (R3; TCCN 1; FR-93; C1; architecture 9)
   **Given** `warnDays` = 2; nhân viên A có khách trả phí còn 2 ngày, khách thử còn 1 ngày, khách hết hạn 3 ngày trước, khách hết hạn 10 ngày trước, khách bị khóa hết hạn 1 ngày trước; nhân viên B có một khách còn 1 ngày
   **When** A, B, ADMIN lần lượt gọi `GET /notifications/login-summary`
   **Then** A nhận `{ expiringSoon: 2, expired: 1 }`; B nhận `{ expiringSoon: 1, expired: 0 }`; ADMIN nhận `{ expiringSoon: 3, expired: 1 }`
   **And** `expiringSoon` của mỗi người bằng `counts.EXPIRING_SOON` của `GET /customers` khi chính người đó gọi; `expired` dùng đúng điều kiện cron `EXPIRED` của Story 5.1 (khách bị khóa không tính: Open question ở Notes Story 5.1, phương án a; đổi phương án thì sửa số ở đây); ma trận phạm vi có dòng cho route này

2. **Hộp thoại sau khi đăng nhập** (R3; TCCN 2; UX 3.1)
   **Given** `login-summary` của người dùng trả `{ expiringSoon: 3, expired: 1 }`, `warnDays` = 2
   **When** người dùng đăng nhập thành công ở `/login`
   **Then** Modal hiện "3 tài khoản sắp hết hạn trong 2 ngày · 1 tài khoản đã hết hạn" với nút [Xem danh sách] [Để sau]
   **And** [Để sau] đóng Modal; chuyển trang hay tải lại trang trong cùng phiên không hiện lại; đăng xuất rồi đăng nhập lại thì hiện lại

3. **Không có gì thì không hiện** (R3; TCCN 2)
   **Given** `login-summary` trả `{ expiringSoon: 0, expired: 0 }`; và (lượt khác) `{ expiringSoon: 0, expired: 2 }`
   **When** người dùng đăng nhập
   **Then** lượt đầu không có Modal
   **And** lượt sau Modal chỉ ghi "2 tài khoản đã hết hạn" (Assumption ở Notes)

4. **Xem danh sách** (R3; TCCN 2; Decision 2026-12-03 ở Notes của epic)
   **Given** Modal đang hiện
   **When** bấm [Xem danh sách] khi `expiringSoon` > 0; và (lượt khác) khi `expiringSoon` = 0, `expired` > 0
   **Then** Modal đóng và `/customers` mở với bộ lọc trạng thái "Sắp hết hạn"; lượt sau với "Hết hạn"; thẻ lọc tương ứng được chọn và bảng đã lọc
   **And** mở thẳng `/customers?status=EXPIRING_SOON` cũng ra bảng đã lọc; giá trị `status` lạ bị bỏ qua (bảng không lọc)

5. **Sau bước buộc đổi mật khẩu** (R3; TCCN 2; Story 1.6)
   **Given** người dùng đang bị buộc đổi mật khẩu và có khách sắp hết hạn
   **When** đăng nhập (bị chuyển sang `/change-password`) rồi đổi mật khẩu xong
   **Then** Modal hiện một lần khi vào khung web admin
   **And** trong lúc ở `/change-password` không có Modal và không có request `login-summary` nào bị `403 MUST_CHANGE_PASSWORD`

6. **Trang Tất cả thông báo** (R3; TCCN 3; FR-95; UX 3.11)
   **Given** người dùng có 25 thông báo: 10 `EXPIRING_SOON` (3 chưa đọc), 15 loại khác (2 chưa đọc); trang 20 dòng
   **When** mở `/notifications`, sang trang 2, rồi chọn Loại "Sắp hết hạn", rồi chọn "Chưa đọc" ở Segmented (Tất cả · Chưa đọc · Đã đọc)
   **Then** bảng có cột icon loại, nội dung, khách, thời gian tương đối; lần lượt hiện 20 dòng (tổng 25), 5 dòng ở trang 2 (`page=2`), 10 dòng (`type=EXPIRING_SOON`, về trang 1), 3 dòng (`type=EXPIRING_SOON&read=false`), mỗi bước gửi đúng các tham số đó tới `GET /notifications`
   **And** bấm một dòng mở chi tiết khách và đánh dấu đã đọc; [Đọc tất cả] đánh dấu mọi thông báo và badge chuông về 0; không có thông báo nào thì hiện "Chưa có thông báo nào"

7. **Lọc ở API** (R3; TCCN 3; C1; architecture 7)
   **Given** A có thông báo nhiều loại, đã đọc và chưa đọc; B có thông báo của mình
   **When** A gọi `GET /notifications?type=EXPIRED&read=false&page=1&pageSize=20`; và gọi với `type=ABC`
   **Then** lượt đầu trả `{ items, total, page, pageSize }` chỉ gồm thông báo `EXPIRED` chưa đọc của A
   **And** `type=ABC` nhận `400 VALIDATION_ERROR`; không lượt nào trả thông báo của B

## Boundaries

- Đổi đích [Xem danh sách] sang Lịch hết hạn, tab tương ứng: Story 6.4 (TCCN 4).
- Gateway, chuông, toast, `GET /notifications` gốc, đánh dấu đã đọc: Story 5.2. Cron và điều kiện `EXPIRED`: Story 5.1.
- Must not change: điều kiện, số đếm thẻ và bộ lọc của danh sách khách (Story 2.4), story chỉ thêm đọc bộ lọc ban đầu từ URL; luồng đăng nhập, khôi phục phiên và buộc đổi mật khẩu (Story 1.5, 1.6).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-web-notifications/epic-web-notifications.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 5, Story 5.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1 (nguyên tắc 3), 3.1 (Modal tóm tắt), 3.3, 3.11 (Trang Tất cả thông báo), 5
- architecture — docs/planning/architecture.md mục 6.2, 6.3, 7 (phân trang), 7.1 (Thông báo web), 9
- prd — docs/planning/PRD.md mục 5.9 (FR-93, FR-95)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10)
- rules — AGENTS.md quy tắc 1

## Notes

- Open question: "một lần mỗi phiên đăng nhập" (TCCN 2) tính thế nào. Phương án: (a) chỉ sau khi đăng nhập thành công ở `/login` (kể cả khi phải qua bước buộc đổi mật khẩu); tải lại trang hay mở tab mới (phiên được khôi phục bằng refresh token) không hiện lại; (b) mỗi lần mở web admin, kể cả tải lại trang. Build không người giám sát làm theo (a) (TCCN 2, 5).
- Open question: UX 3.1 chỉ có một nút [Xem danh sách] cho hai con số. Phương án: (a) một nút: mở bộ lọc "Sắp hết hạn" khi số đó > 0, ngược lại "Hết hạn"; (b) mỗi con số có lối vào riêng. Build không người giám sát làm theo (a) (TCCN 4). Bộ lọc "Hết hạn" của danh sách gồm mọi khách đã hết hạn (Story 2.4), nên có thể nhiều hơn số "vừa hết hạn" (7 ngày qua) của hộp thoại; chấp nhận tới khi Story 6.4 đổi đích sang Lịch hết hạn.
- Assumption: hộp thoại chỉ ghi phần có số > 0 ("3 tài khoản sắp hết hạn trong 2 ngày", "1 tài khoản đã hết hạn", hoặc cả hai nối bằng " · "); số `warnDays` lấy từ `useWarnDays()` (`apps/admin/src/hooks/use-warn-days.ts`, Story 1.9).
- `login-summary`: đếm bằng `CustomerScopeService.customerWhere(user, điều kiện)` với `customerStatusWhere(EXPIRING_SOON, now, warnDays)` (`apps/api/src/modules/customers/customer-status.ts`) và điều kiện `EXPIRED` mà Story 5.1 đặt cạnh đó; không tự viết lại điều kiện. `now` lấy từ `CLOCK`.
- Trang khách giữ bộ lọc trong state của `apps/admin/src/pages/customers/customers-page.tsx` (kiểu `Filters`, chưa dùng `useSearchParams`): thêm đọc `status` ban đầu từ query của URL, giá trị thuộc `CustomerStatusFilter` của `packages/shared`.
- Đăng nhập: `apps/admin/src/pages/login/login-page.tsx` gọi `setSession` rồi `navigate` trong `onSuccess`; tải lại trang khôi phục phiên qua `RequireAuth`, không qua trang đăng nhập. Phương án (a) cần một cờ trong `apps/admin/src/auth/auth-store.ts` bật ở `onSuccess` của đăng nhập và tắt khi Modal đã xử lý (hoặc khi phiên kết thúc); Modal đặt trong khung (`apps/admin/src/layouts/admin-layout.tsx`), nên không chạy ở `/change-password`.
- `GET /notifications` của Story 5.2 thêm tham số `type` (giá trị `NotificationType`) và `read` (`true` / `false`), schema Zod ở `packages/shared`; điều kiện phạm vi của Story 5.2 vẫn áp dụng. Bộ lọc Loại dùng nhãn tiếng Việt của `NotificationType` (Story 5.2). Trang thay route giữ chỗ `/notifications` của Story 5.2; gọi API qua hook trong `apps/admin/src/api/`.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): chạy `pnpm dev`, có khách sắp hết hạn; đăng nhập thấy Modal một lần, tải lại trang không thấy lại; bấm [Xem danh sách] ra danh sách đã lọc. Ghi kết quả vào Dev Notes.
- Story 5.2: route giữ chỗ /notifications ở apps/admin/src/router.tsx (thay bằng trang thật); GET /api/admin/notifications nhận notificationListQuerySchema (page, pageSize) ở packages/shared/src/schemas/notifications.ts, mở rộng thêm lọc loại, đã đọc; hook ở apps/admin/src/api/notifications.ts.
- Story 5.1: điều kiện EXPIRED cho login-summary là recentlyExpiredWhere(now) ở apps/api/src/modules/customers/customer-status.ts (chưa khóa, now − 7 ngày < expiresAt ≤ now, không có deletedAt), ghép làm extra của CustomerScopeService.customerWhere như customerStatusWhere.
