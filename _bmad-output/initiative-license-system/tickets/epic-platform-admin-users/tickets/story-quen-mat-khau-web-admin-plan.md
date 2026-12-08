---
title: "Quên mật khẩu web admin"
ticket: 7
status: blocked
blocked_at: "2026-12-08"
blocked_reason: "Prerequisite chưa xong: Story 1.9 (Cấu hình hệ thống) chưa làm, nên chưa có lưu và giải mã cấu hình SMTP (SETTINGS_ENC_KEY, PUT /settings/smtp) mà TCCN 1, 5, 6 cần. Câu hỏi mở trong Notes của ticket chưa chốt: trang /login (chưa đăng nhập) đọc cờ đã cấu hình SMTP qua endpoint nào, vì architecture 7.1 chỉ có GET /settings/public cho người đã đăng nhập."
---

## Auto Run Result

Status: blocked
Blocking condition: Prerequisite chưa xong: Story 1.9 (Cấu hình hệ thống) chưa làm, nên chưa có lưu và giải mã cấu hình SMTP (SETTINGS_ENC_KEY, PUT /settings/smtp) mà TCCN 1, 5, 6 cần. Câu hỏi mở trong Notes của ticket chưa chốt: trang /login (chưa đăng nhập) đọc cờ đã cấu hình SMTP qua endpoint nào, vì architecture 7.1 chỉ có GET /settings/public cho người đã đăng nhập.

**Bằng chứng (2026-12-08, HEAD `1c16ed3`):**
- `tickets.py next` xếp 1.7 vào `blocked`, `waiting_on: [9]`. Story 1.9 chưa có plan, chưa có code.
- `apps/api/src/modules/settings/settings.service.ts` chỉ có `get(group)`. Chú thích ghi "giải mã thuộc Story 1.9". Trong `apps/api/src` không có `SETTINGS_ENC_KEY`, `PUT /settings/:group`, hay `POST /settings/smtp/test`.
- Notes của epic, Decision 2026-12-03: thứ tự build đặt 1.9 trước 1.7, vì 1.7 đọc cấu hình SMTP đã mã hóa.
- Notes của ticket ghi "Open question" về cờ SMTP cho trang `/login`, chưa có Decision. Architecture §7.1 chỉ có `GET /settings/public` (đã đăng nhập: company, warnDays).

**Không thay đổi code.** Chưa chạy lint, test vì không có thay đổi.

**Để chạy lại:**
1. Làm Story 1.9 trước.
2. Chốt câu hỏi mở về cờ SMTP cho trang đăng nhập. Ví dụ: thêm endpoint công khai chỉ trả `{ forgotPasswordEnabled }`, hoặc ghi vào architecture §7.1.
3. Đưa plan này về trạng thái khác `blocked`, hoặc xóa file plan, rồi gọi lại `/bmad-build-auto ticket 1.7`.
