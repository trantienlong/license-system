---
id: 7
type: story
title: "Quên mật khẩu web admin"
parent: epic-platform-admin-users
covers: [R7]
after: [6, 8, 9]
refined: true
hitl: false
risk: high
---

# Quên mật khẩu web admin

## Description

Người dùng web admin tự đặt lại mật khẩu qua link email khi Admin đã cấu hình SMTP; chưa cấu hình thì trang đăng nhập hướng dẫn liên hệ Admin. Dùng cấu hình SMTP của Story 1.9 và quy tắc mật khẩu mới của Story 1.6.

## Requirements

1. **Không lộ tài khoản** (R7; TCCN 1; FR-04)
   **Given** SMTP đã cấu hình (SMTP giả trong test)
   **When** `POST /api/admin/auth/forgot-password` với username có email, username không có email, username không tồn tại
   **Then** cả ba nhận 204 giống nhau
   **And** chỉ username có email nhận được email chứa link `/reset-password?token=…`

2. **Đặt lại mật khẩu** (R7; TCCN 2)
   **Given** token đặt lại còn hạn, người dùng đang có phiên ở trình duyệt khác
   **When** `POST /api/admin/auth/reset-password {token, newPassword}` với mật khẩu ≥ 8 ký tự
   **Then** đăng nhập bằng mật khẩu mới được
   **And** mọi refresh token cũ của người đó bị thu hồi, và có bản ghi audit không chứa mật khẩu hay token

3. **Token dùng một lần, hết hạn sau 30 phút** (R7; TCCN 1)
   **Given** một token đã dùng, và một token tạo quá 30 phút
   **When** đặt lại bằng từng token
   **Then** cả hai bị từ chối, mật khẩu không đổi
   **And** trang hiện "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng" kèm nút [Về trang đăng nhập] (UX 3.1)

4. **Giao diện quên và đặt lại** (R7; UX 3.1)
   **Given** SMTP đã cấu hình
   **When** bấm "Quên mật khẩu?", gửi username, rồi mở link và đặt lại thành công
   **Then** sau khi gửi luôn hiện "Nếu tài khoản có email, link đặt lại đã được gửi. Link hết hạn sau 30 phút."
   **And** sau khi đặt lại thì về `/login` với "Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới"

5. **Chưa cấu hình SMTP** (R7; TCCN 3)
   **Given** SMTP chưa cấu hình
   **When** mở `/login`, và gọi `POST /auth/forgot-password`
   **Then** trang không có link "Quên mật khẩu?" mà hiện "Liên hệ Admin để đặt lại mật khẩu"
   **And** không email nào được gửi

6. **Gửi email thử** (R7; TCCN 4; FR-133)
   **Given** ADMIN đã lưu SMTP
   **When** `POST /api/admin/settings/smtp/test` với một địa chỉ nhận
   **Then** email thử tới địa chỉ đó
   **And** SMTP sai thì nhận lỗi theo định dạng chuẩn, thông điệp tiếng Việt; STAFF gọi thì nhận 403

7. **Trang đăng nhập biết đã có SMTP chưa** (R7; TCCN 3; Decision 2026-12-09 ở Notes)
   **Given** chưa đăng nhập, lần lượt SMTP chưa cấu hình và đã cấu hình
   **When** `GET /api/admin/auth/forgot-password/status` không kèm token
   **Then** nhận 200 với đúng `{ enabled: false }` rồi `{ enabled: true }`, không có trường nào khác về SMTP
   **And** trang `/login` dùng cờ này để hiện link "Quên mật khẩu?" (TCCN 4) hoặc "Liên hệ Admin để đặt lại mật khẩu" (TCCN 5)

## Boundaries

- Admin quên mật khẩu dùng CLI (Story 1.2); Admin reset mật khẩu nhân viên (Story 1.10).
- Quên mật khẩu trên phần mềm của khách chỉ hiện liên hệ (Story 4.2).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 1, Story 1.7 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.1 (Quên mật khẩu, Đặt lại mật khẩu), 3.12 (SMTP)
- architecture — docs/planning/architecture.md mục 5 (`PasswordResetToken`), 7.1 (Auth, Cấu hình), 9 (dọn token hết hạn), 11
- prd — docs/planning/PRD.md mục 5.1 (FR-04), 5.15 (FR-133)

## Notes

- Open question (đã giải quyết bằng Decision ngay dưới): trang `/login` (chưa đăng nhập) cần biết SMTP đã cấu hình chưa, nhưng architecture mục 7.1 chỉ có `GET /settings/public` cho người đã đăng nhập. Cần chốt (architecture mục 7.1) cách trang đăng nhập đọc cờ này mà không lộ cấu hình SMTP, trước khi làm TCCN 5.
- Decision (2026-12-09): trang `/login` (chưa đăng nhập) đọc cờ SMTP qua endpoint công khai mới `GET /api/admin/auth/forgot-password/status`. Endpoint không cần đăng nhập, chỉ trả `{ enabled: boolean }` (`true` khi SMTP đã cấu hình) và không lộ dữ liệu SMTP nào khác. Story này thêm endpoint và thêm dòng của nó vào architecture mục 7.1 (hàng Auth). Prerequisite Story 1.9 (lưu và giải mã cấu hình SMTP) đã build (commit 443fe6e), nên hết block ngày 2026-12-08; plan đưa về `draft` để build lập kế hoạch lại. Requirements mục 7.
- Decision (2026-12-03): gửi email được thêm một thư viện ngoài architecture mục 3 (ví dụ `nodemailer`); ghi lý do vào Dev Notes theo AGENTS.md › Công nghệ.
- Kiểm tra thêm (risk high): thử tay forgot-password với username có và không tồn tại, mã, thân và thời gian phản hồi xấp xỉ nhau; DB chỉ lưu `tokenHash`, không lưu token rõ.
- Story 1.6: đặt lại mật khẩu dùng ADMIN_PASSWORD_MIN_LENGTH (shared, 8) cho mật khẩu mới; trong một transaction gọi lockUserTokens(tx, id) rồi RefreshTokensService.revokeUserTokensIn(tx, id) (keepFamilyId null = thu hồi hết), sau commit gọi AdminUserCache.invalidate(id). Route công khai /reset-password không qua JwtAdminGuard nên không bị chặn MUST_CHANGE_PASSWORD.
