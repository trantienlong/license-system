---
id: 4
type: story
title: "Đăng nhập web admin (backend)"
parent: epic-platform-admin-users
covers: [R4]
after: [2, 3]
refined: true
hitl: false
risk: high
---

# Đăng nhập web admin (backend)

## Description

API đăng nhập web admin cho Admin và nhân viên, nền cho mọi endpoint `/api/admin` về sau. Story 1.5 dựng giao diện trên API này; Story 1.10 dựa vào cơ chế chặn tài khoản bị tắt.

## Requirements

1. **Đăng nhập đúng** (R4; TCCN 1; FR-01, FR-02)
   **Given** Admin seed
   **When** gọi `POST /api/admin/auth/login` với username, mật khẩu đúng
   **Then** body có access token sống 15 phút
   **And** có cookie refresh sống 7 ngày, `HttpOnly; Secure; SameSite=Strict; Path=/api/admin/auth`

2. **Sai thông tin không lộ tài khoản** (R4; TCCN 1; UX 3.1)
   **Given** username tồn tại và username không tồn tại
   **When** đăng nhập với mật khẩu sai cho cả hai
   **Then** hai phản hồi cùng mã lỗi và cùng thông điệp

3. **Refresh xoay vòng** (R4; TCCN 2)
   **Given** người dùng đang giữ refresh token R1
   **When** gọi `POST /api/admin/auth/refresh` bằng R1
   **Then** nhận access token mới và cookie R2 cùng `familyId`
   **And** R1 bị thu hồi

4. **Dùng lại token đã xoay quá 10 giây** (R4; TCCN 2, 7)
   **Given** R1 đã bị xoay hơn 10 giây trước
   **When** gọi refresh bằng R1
   **Then** nhận 401
   **And** mọi token cùng họ, kể cả R2, bị thu hồi

5. **Refresh gần như cùng lúc** (R4; TCCN 7)
   **Given** R1 vừa bị xoay chưa tới 10 giây
   **When** một request khác gọi refresh bằng R1
   **Then** được cấp token mới cùng họ, không 401, không thu hồi họ

6. **Khóa tạm theo username + IP** (R4; TCCN 3; FR-05)
   **Given** username `an` đã sai 5 lần liên tiếp trong 15 phút từ IP A
   **When** đăng nhập `an` lần nữa từ IP A, kể cả đúng mật khẩu
   **Then** nhận `423 ACCOUNT_TEMP_LOCKED` cho tới hết 15 phút
   **And** cùng lúc đó `an` đăng nhập đúng từ IP B vẫn thành công, và `AdminUser` không lưu bộ đếm sai

7. **Tài khoản tắt hoặc đã xóa** (R4; TCCN 4; FR-06)
   **Given** nhân viên có `isActive=false` hoặc đã xóa mềm
   **When** đăng nhập
   **Then** nhận `403 ACCOUNT_DISABLED`
   **And** với nhân viên đang giữ access token hợp lệ, sau khi `isActive` chuyển `false` thì request bằng token đó bị từ chối trong ≤ 30 giây

8. **Me và logout** (R4; TCCN 5)
   **Given** người dùng đang đăng nhập
   **When** gọi `GET /auth/me`, rồi `POST /auth/logout`, rồi refresh bằng token vừa đăng xuất
   **Then** `me` trả đúng `{id, username, fullName, role, mustChangePassword}`
   **And** refresh sau logout nhận 401

9. **Guard và decorator vai trò** (R4; TCCN 6)
   **Given** một endpoint thử có `@Roles('ADMIN')` dùng `@CurrentUser()`
   **When** gọi không token, bằng STAFF, bằng ADMIN
   **Then** lần lượt nhận 401, 403, 200, và `@CurrentUser()` trả đúng người gọi

## Boundaries

- Giao diện và thông điệp lỗi thuộc Story 1.5; đổi và quên mật khẩu thuộc Story 1.6, 1.7.
- Bật / tắt nhân viên trên giao diện thuộc Story 1.10; ở đây test bằng cách sửa DB.
- Ngắt WebSocket khi tắt nhân viên thuộc Story 5.2.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 1, Story 1.4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 5 (`AdminUser`, `RefreshToken`), 7.1, 11
- design — docs/planning/ux-design.md mục 3.1 (thông điệp lỗi)

## Notes

- Kiểm tra thêm (risk high): người review thử bằng curl, dùng lại một refresh token sau 11 giây thì nhận 401 và refresh token mới nhất của họ đó cũng bị từ chối.
