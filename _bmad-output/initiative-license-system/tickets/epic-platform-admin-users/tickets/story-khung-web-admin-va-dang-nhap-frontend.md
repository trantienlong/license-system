---
id: 5
type: story
title: "Khung web admin và đăng nhập (frontend)"
parent: epic-platform-admin-users
covers: [R5]
after: [4]
refined: true
hitl: false
risk: medium
---

# Khung web admin và đăng nhập (frontend)

## Description

Giao diện đầu tiên của web admin: trang đăng nhập, khung layout, menu theo vai trò và các component hiển thị dùng chung. Trang của các story sau (1.6–1.10 và các epic sau) gắn vào khung này.

## Requirements

1. **Trang đăng nhập và thông điệp lỗi** (R5; TCCN 1; UX 3.1)
   **Given** trang `/login`
   **When** đăng nhập sai mật khẩu, khi bị khóa tạm, và khi tài khoản bị khóa
   **Then** hiện lần lượt "Sai tên đăng nhập hoặc mật khẩu", "Tài khoản tạm khóa 15 phút do nhập sai nhiều lần", "Tài khoản đã bị khóa. Liên hệ Admin"
   **And** đăng nhập đúng thì vào khung web admin

2. **Tự làm mới phiên một lần** (R5; TCCN 2)
   **Given** access token đã hết hạn và ba request gửi cùng lúc
   **When** cả ba nhận 401
   **Then** chỉ có một lần gọi `/auth/refresh` và cả ba được gửi lại thành công
   **And** khi refresh thất bại thì về `/login`

3. **Menu và quyền theo vai trò** (R5; TCCN 3; UX 2)
   **Given** STAFF đã đăng nhập
   **When** xem sidebar, rồi mở thẳng URL một trang thuộc nhóm "Admin"
   **Then** sidebar không có nhóm "Admin" và nội dung trang Admin không hiện
   **And** ADMIN thấy nhóm "Admin" và mở được trang đó

4. **Tiếng Việt và giờ VN** (R5; TCCN 4)
   **Given** trình duyệt đặt múi giờ UTC
   **When** `DateTimeText` hiện mốc `2026-12-03T17:00:00Z`
   **Then** hiện `04/12/2026 00:00`
   **And** component Ant Design (ví dụ DatePicker) hiện tiếng Việt

5. **Component dùng chung** (R5; TCCN 4; UX mục 1, nguyên tắc 2)
   **Given** `warnDays = 2`
   **When** render `Money` với 1250000, và `StatusTag` / `DaysLeftTag` với từng trạng thái
   **Then** `Money` hiện `1.250.000 ₫`
   **And** màu đúng: đỏ hết hạn hoặc bị khóa, cam còn ≤ `warnDays` ngày, vàng ≤ 7 ngày, xanh lá > 7 ngày, xanh dương dùng thử, xám chờ thanh toán hoặc đã xóa (có test Vitest)

## Boundaries

- Trang Đổi mật khẩu và chuyển hướng khi bị buộc đổi thuộc Story 1.6; link "Quên mật khẩu?" và trang đặt lại thuộc Story 1.7.
- Modal tóm tắt sau đăng nhập thuộc Story 5.3; chuông thông báo thuộc Story 5.2; ô Tìm khách trên header thuộc Epic 2.
- `warnDays` thật đọc từ `GET /settings/public` (Story 1.9).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 1, Story 1.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 2, 3.1, 5
- architecture — docs/planning/architecture.md mục 3 (Admin), 4 (`apps/admin`), 13 (Admin UI)
- prd — docs/planning/PRD.md mục 6 (NFR-04, NFR-05)
