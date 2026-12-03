---
id: 3
type: story
title: "Cấu hình, log, chuẩn lỗi"
parent: epic-platform-admin-users
covers: [R3]
after: [2]
refined: true
hitl: false
risk: medium
---

# Cấu hình, log, chuẩn lỗi

## Description

Đặt nền vận hành cho API: cấu hình được kiểm tra khi khởi động, log có `requestId`, lỗi theo một định dạng, IP thật của client sau proxy. Story 1.4 dựa vào tracker IP này để khóa đăng nhập theo username + IP; Story 1.8 lấy IP và user agent từ ngữ cảnh request.

## Requirements

1. **Thiếu biến môi trường thì dừng** (R3; TCCN 1)
   **Given** `.env` thiếu một biến bắt buộc (ví dụ `DATABASE_URL`)
   **When** khởi động API
   **Then** tiến trình dừng với mã khác 0 và thông báo nêu tên biến thiếu

2. **Log JSON không lộ bí mật** (R3; TCCN 2)
   **Given** API đang chạy
   **When** gửi request có body chứa `password` và `token`
   **Then** dòng log là JSON, có `requestId`
   **And** log không chứa giá trị của `password` hay `token`

3. **Định dạng lỗi chuẩn** (R3; TCCN 3)
   **Given** một endpoint nhận body theo schema Zod
   **When** gửi body sai ở hai trường
   **Then** nhận 400 `{ error: { code: "VALIDATION_ERROR", message, details } }`, `details` liệt kê hai trường, `message` tiếng Việt
   **And** route không tồn tại và lỗi không lường trước cũng trả dạng `{ error: { code, message, details } }`

4. **Helmet, cookie, CORS** (R3; TCCN 4)
   **Given** API đang chạy với `ADMIN_ORIGIN` đã đặt
   **When** gọi từ origin bằng `ADMIN_ORIGIN` và từ một origin khác
   **Then** chỉ origin `ADMIN_ORIGIN` được CORS cho phép
   **And** phản hồi có header của `helmet`, và cookie trong request được đọc ra

5. **IP thật sau proxy** (R3; TCCN 5)
   **Given** throttler bật, API đặt `trust proxy` = 1
   **When** gửi request vượt giới hạn với `X-Forwarded-For` = IP A, rồi request với `X-Forwarded-For` = IP B
   **Then** IP A bị giới hạn còn IP B vẫn được phục vụ

## Boundaries

- Giới hạn riêng cho đăng nhập (5 lần / 15 phút) thuộc Story 1.4.
- Kiểm tra sau Caddy thật thuộc Story 7.2 (TCCN 5).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 1, Story 1.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 7 (định dạng lỗi), 11, 12
