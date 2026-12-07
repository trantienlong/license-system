---
id: 6
type: story
title: "Đổi mật khẩu và buộc đổi mật khẩu"
parent: epic-platform-admin-users
covers: [R6]
after: [5, 8]
refined: true
hitl: false
risk: medium
---

# Đổi mật khẩu và buộc đổi mật khẩu

## Description

Người dùng tự đổi mật khẩu khi đã đăng nhập, và hệ thống buộc đổi khi đang dùng mật khẩu tạm. Story 1.7 dùng lại quy tắc mật khẩu mới; Story 1.10 dựa vào cơ chế buộc đổi cho nhân viên mới hoặc vừa được reset.

## Requirements

1. **Đổi thành công** (R6; TCCN 1; FR-03)
   **Given** người dùng đang đăng nhập ở trình duyệt 1 và trình duyệt 2
   **When** ở trình duyệt 1 gọi `POST /api/admin/auth/change-password` với mật khẩu cũ đúng và mật khẩu mới ≥ 8 ký tự, khác mật khẩu cũ
   **Then** đăng nhập bằng mật khẩu mới được, mật khẩu cũ thì không
   **And** refresh token của trình duyệt 2 bị thu hồi, trình duyệt 1 dùng tiếp được, và có bản ghi audit không chứa mật khẩu

2. **Từ chối mật khẩu không hợp lệ** (R6; TCCN 1)
   **Given** người dùng đang đăng nhập
   **When** đổi với mật khẩu cũ sai, với mật khẩu mới dưới 8 ký tự, và với mật khẩu mới trùng mật khẩu cũ
   **Then** cả ba nhận lỗi theo định dạng chuẩn, thông điệp tiếng Việt
   **And** mật khẩu không đổi

3. **Buộc đổi ở backend** (R6; TCCN 2; FR-11)
   **Given** tài khoản có `mustChangePassword=true`
   **When** gọi một endpoint `/api/admin` khác ngoài nhóm cần cho việc đổi (xem Notes)
   **Then** nhận `403 MUST_CHANGE_PASSWORD`
   **And** sau khi đổi xong thì cờ tắt và endpoint đó trả bình thường

4. **Buộc đổi ở giao diện** (R6; TCCN 2; UX 3.1)
   **Given** đăng nhập bằng tài khoản có `mustChangePassword=true`
   **When** đăng nhập xong, rồi gõ URL một trang khác
   **Then** luôn ở trang `/change-password`
   **And** đổi xong thì vào được các trang khác

## Boundaries

- Admin reset mật khẩu nhân viên (bật cờ) thuộc Story 1.10; CLI reset Admin (bật cờ) thuộc Story 1.2.
- Đổi mật khẩu trên phần mềm của khách thuộc Story 3.6.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 1, Story 1.6 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.1 (buộc đổi mật khẩu)
- architecture — docs/planning/architecture.md mục 7.1 (Auth), 11

## Notes

- Decision (2026-12-03): khi `mustChangePassword=true` vẫn dùng được `/auth/change-password`, `/auth/me`, `/auth/refresh`, `/auth/logout`, vì giao diện cần các endpoint này để đổi mật khẩu.
- Story 1.4: JwtAdminGuard đọc user qua AdminUserCache (cache 30 giây, common/auth/admin-user.cache.ts): đổi mật khẩu phải gọi AdminUserCache.invalidate(userId); chặn 403 MUST_CHANGE_PASSWORD đặt trong JwtAdminGuard. Thu hồi refresh token của các phiên khác chạy trong một transaction gọi lockUserTokens(tx, adminUserId) trước (hàm export từ modules/admin-auth/refresh-tokens.service.ts), rồi updateMany theo adminUserId trừ familyId hiện tại. Login không lấy khóa này: một lần login bằng mật khẩu cũ đang chạy song song vẫn có thể tạo họ mới; muốn chặn thì cho login lấy khóa và kiểm tra lại passwordHash trong khóa.
- Story 1.5: chuyển hướng mustChangePassword gắn ở apps/admin/src/auth/require-auth.tsx (useMe() có mustChangePassword); interceptor http.ts đã tự làm mới token cho POST /auth/change-password (chỉ /auth/login|refresh|logout trả 401 nguyên trạng).
- Đổi mật khẩu ghi audit bằng AuditService.log(entry, tx) trong cùng transaction, thêm hằng số và nhãn vào packages/shared/src/audit-actions.ts (Story 1.8). Khóa password, newPassword, currentPassword tự bị che.
