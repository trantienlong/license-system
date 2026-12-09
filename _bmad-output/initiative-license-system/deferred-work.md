# Deferred work

- source_plan: `_bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quan-ly-nhan-vien-plan.md`
  summary: Story 2.2 phải chuyển hai truy vấn khách của module nhân viên (`StaffService.stats` đếm khách theo `ownerId`, `StaffService.remove` đếm khách còn phụ trách) sang `CustomerScopeService`, và thêm các route `/api/admin/staff*` vào e2e ma trận phạm vi.
  evidence: AGENTS.md quy tắc 1 buộc mọi truy vấn dính tới khách đi qua `CustomerScopeService` và mọi endpoint mới có dòng trong ma trận phạm vi. Story 1.10 viết hai truy vấn này bằng Prisma trực tiếp vì service đó chưa có (intent của story loại nó ra, Story 2.2). Endpoint chỉ cho ADMIN và chỉ trả số tổng hợp, nên hiện không lộ dữ liệu ngoài phạm vi.

- source_plan: `_bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quen-mat-khau-web-admin-plan.md`
  summary: Phiên ADMIN bị chiếm có thể lấy được mật khẩu SMTP đã lưu: đổi `host` (hoặc `user`) SMTP sang máy chủ của kẻ tấn công nhưng giữ `pass` là `'••••'`, rồi bấm gửi email thử (`POST /settings/smtp/test`); máy chủ đó nhận mật khẩu đã giải mã lúc AUTH. Cần quyết định có buộc nhập lại mật khẩu khi đổi `host` / `user` hay không.
  evidence: Decision 2026-12-03 của Story 1.9 cho `'••••'` giữ mật khẩu đã lưu kể cả khi đổi `host` / `user` (`SettingsService.nextSmtpPass`). Story 1.7 thêm email thử dùng đúng cấu hình đã lưu và không được đổi hành vi `PUT /settings/smtp` (Boundaries của plan).

- source_plan: `_bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quen-mat-khau-web-admin-plan.md`
  summary: Cron dọn dẹp hằng ngày xóa `RefreshToken` và `PasswordResetToken` hết hạn (architecture mục 9) chưa story nào nhận. Hai bảng sẽ lớn dần theo số lần đăng nhập và số lần yêu cầu quên mật khẩu.
  evidence: Story 1.4 và Story 1.7 chỉ ghi và đọc token, không xóa. Plan Story 1.7 loại cron này khỏi phạm vi (Boundaries, mục Never). Chưa có `@nestjs/schedule` trong `apps/api`.

- source_plan: `_bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quen-mat-khau-web-admin-plan.md`
  summary: Link đặt lại mật khẩu còn hạn (tối đa 30 phút) vẫn dùng được sau khi mật khẩu hoặc email của user bị đổi bằng đường khác. Cần quyết định có vô hiệu mọi `PasswordResetToken` chưa dùng của user khi tự đổi mật khẩu (Story 1.6), Admin reset mật khẩu, đổi email, tắt rồi bật lại tài khoản (Story 1.10) và CLI đặt lại mật khẩu Admin (Story 1.2) hay không.
  evidence: Chỉ `PasswordResetService.reset` đánh dấu `usedAt` cho các token khác của user. `AdminAuthService.changePassword`, `StaffService.resetPassword`, `StaffService.update` và `cli/reset-admin-password.ts` không chạm `passwordResetToken`. Kịch bản: kẻ tấn công tạm vào được hộp thư và yêu cầu link; Admin reset mật khẩu hoặc đổi email; trong 30 phút link cũ vẫn đặt được mật khẩu và thu hồi mọi phiên của chủ tài khoản. Story 1.7 không được sửa các story này (Boundaries của ticket, mục Never của plan, AGENTS.md "Không sửa phạm vi của story khác").
