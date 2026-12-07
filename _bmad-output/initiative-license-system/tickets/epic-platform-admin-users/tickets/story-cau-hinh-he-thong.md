---
id: 9
type: story
title: "Cấu hình hệ thống"
parent: epic-platform-admin-users
covers: [R9]
after: [5, 8]
refined: true
hitl: false
risk: medium
---

# Cấu hình hệ thống

## Description

Admin chỉnh cấu hình dùng chung của hệ thống trên trang Cấu hình. Cấu hình SMTP dùng cho Story 1.7; `FileStorage` (bản local), `vietqr/banks.json` và logo được Story 2.8, 2.9, 3.6 dùng lại.

## Requirements

1. **Đọc và ghi theo nhóm** (R9; TCCN 1; FR-131, FR-132)
   **Given** ADMIN đăng nhập
   **When** `PUT /api/admin/settings/license` với dữ liệu hợp lệ rồi `GET` lại
   **Then** nhận giá trị mới
   **And** dữ liệu sai schema nhận 400 `VALIDATION_ERROR`; nhóm ngoài `company`, `bank`, `license`, `smtp` (kể cả `app`) bị từ chối; STAFF gọi thì nhận 403

2. **Mật khẩu SMTP không bao giờ trả về** (R9; TCCN 1; FR-133)
   **Given** ADMIN lưu nhóm `smtp` có `pass`
   **When** `GET /api/admin/settings/smtp`
   **Then** `pass` là `"••••"`
   **And** DB lưu `pass` dạng `iv:tag:ciphertext` (AES-256-GCM, khóa `SETTINGS_ENC_KEY`), giải mã ra đúng mật khẩu đã nhập

3. **Cấu hình công khai** (R9; TCCN 2)
   **Given** STAFF đăng nhập
   **When** `GET /api/admin/settings/public`
   **Then** chỉ nhận `company` và `license.warnDays`

4. **Danh sách ngân hàng** (R9; TCCN 3)
   **Given** ADMIN đăng nhập
   **When** `GET /api/admin/banks`
   **Then** nhận danh sách có BIN, tên viết tắt, tên đầy đủ, đọc từ `vietqr/banks.json`

5. **Trang Cấu hình** (R9; TCCN 4, 5; UX 3.12; FR-134)
   **Given** ADMIN mở trang Cấu hình
   **When** xem các Card
   **Then** có Card Công ty, Ngân hàng (Select theo danh sách BIN), License, SMTP, Khóa công khai
   **And** khối xem trước QR mẫu bị ẩn (bật ở Story 2.8); ô khóa công khai hiện nội dung từ `GET /settings/public-key` khi endpoint đã có (Story 3.1), trước đó để trống

6. **Ghi audit** (R9; TCCN 6; C1)
   **Given** ADMIN sửa một nhóm hoặc tải logo
   **When** lưu
   **Then** có bản ghi audit `SETTINGS_UPDATE` kèm trước / sau, không chứa `smtp.pass`

7. **Logo công ty** (R9; TCCN 7; FR-130)
   **Given** ADMIN ở Card Công ty
   **When** tải ảnh PNG hoặc JPEG ≤ 1 MB lên `POST /api/admin/settings/company/logo`
   **Then** ảnh lưu qua `FileStorage`, `company.logoKey` được ghi, Card hiện ảnh xem trước
   **And** file > 1 MB, hoặc file đổi đuôi mà magic bytes không phải PNG / JPEG, bị từ chối và `logoKey` không đổi

## Boundaries

- `POST /settings/smtp/test` thuộc Story 1.7 (TCCN 4); nhóm `app` thuộc Story 3.4.
- Xem trước QR thuộc Story 2.8; `GET /settings/public-key` thuộc Story 3.1; phục vụ logo cho phần mềm (`GET /logo`) thuộc Story 3.6.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R9)
- epics — docs/planning/epics.md › Epic 1, Story 1.9 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Cấu hình)
- architecture — docs/planning/architecture.md mục 4 (`settings`, `files`, `vietqr`), 5 (Khóa Setting), 7.1 (Cấu hình), 11, 12
- prd — docs/planning/PRD.md mục 5.15

## Notes

- Decision (2026-12-03): gửi lại nhóm `smtp` với `pass = "••••"` giữ nguyên mật khẩu đã lưu, để form Cấu hình không ghi đè mật khẩu bằng chuỗi che.
- Story 1.5: StatusTag / DaysLeftTag nhận warnDays qua prop (chưa có nguồn thật); story này cấp warnDays từ GET /settings/public cho web admin, và thay trang giữ chỗ /settings trong apps/admin/src/router.tsx (path lấy từ PAGES ở navigation.ts).
- SETTINGS_UPDATE: thêm AuditAction.SETTINGS_UPDATE, AuditEntityType Setting và nhãn vào packages/shared/src/audit-actions.ts, ghi before/after của nhóm bằng AuditService.log. Khóa pass (SMTP) tự bị che ở mọi độ sâu (Story 1.8).
