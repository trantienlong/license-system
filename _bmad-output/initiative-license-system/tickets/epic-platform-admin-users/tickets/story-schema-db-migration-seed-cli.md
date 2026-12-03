---
id: 2
type: story
title: "Schema DB, migration, seed, CLI"
parent: epic-platform-admin-users
covers: [R2]
after: [1]
refined: true
hitl: false
risk: high
---

# Schema DB, migration, seed, CLI

## Description

Đưa toàn bộ mô hình dữ liệu của architecture mục 5 vào một migration để mọi module dùng chung, kèm các lệnh CLI vận hành tài khoản Admin. Story 1.4 cần Admin seed để đăng nhập; Story 1.10 test bằng `Customer`, `Order` tạo thẳng qua Prisma.

## Requirements

1. **Migration đầu tiên đủ schema** (R2; TCCN 1)
   **Given** DB `postgres-test` rỗng
   **When** chạy migration
   **Then** mọi bảng, enum, index của architecture mục 5 và sequence `customer_code_seq` tồn tại
   **And** mọi cột thời gian là `timestamptz(3)`, riêng `UsageDaily.date` là `date`

2. **Duy nhất trong bản ghi chưa xóa** (R2; TCCN 1)
   **Given** một `AdminUser` đã xóa mềm có username `an` (tương tự `Customer.username`, `DiscountCode.code`)
   **When** tạo bản ghi chưa xóa cùng giá trị `an`, rồi tạo thêm một bản ghi chưa xóa thứ hai cùng `an`
   **Then** bản ghi thứ nhất được tạo
   **And** bản ghi thứ hai bị DB từ chối

3. **Seed Admin chạy lại an toàn** (R2; TCCN 2)
   **Given** DB chưa có Admin, đã đặt `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_EMAIL`
   **When** chạy `pnpm --filter api cli seed-admin` hai lần
   **Then** chỉ có một tài khoản role ADMIN, mật khẩu băm Argon2id, email đúng biến
   **And** lần chạy thứ hai kết thúc không lỗi; thiếu `SEED_ADMIN_EMAIL` thì email để trống

4. **Reset mật khẩu Admin bằng CLI** (R2; TCCN 3; FR-04)
   **Given** Admin `admin` đang có mật khẩu P
   **When** chạy `pnpm --filter api cli reset-admin-password admin`
   **Then** lệnh in mật khẩu tạm, P không còn khớp hash, `mustChangePassword = true`
   **And** username không tồn tại thì lệnh báo lỗi và thoát với mã khác 0

5. **Giá trị mặc định của Setting** (R2; TCCN 4)
   **Given** bảng Setting rỗng
   **When** gọi `SettingsService.get(group)` cho từng nhóm `company`, `bank`, `license`, `smtp`, `app`
   **Then** nhận đúng giá trị trong `settings/defaults.ts` (ví dụ `license.warnDays = 2`, `license.sessionPolicy = "KICK_OLD"`)

## Boundaries

- API đọc / ghi cấu hình (`/settings/:group`) thuộc Story 1.9.
- Dữ liệu mẫu khách và đơn không thuộc story này; Story 1.10 tự tạo trong test.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 1, Story 1.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 5, 12
- prd — docs/planning/PRD.md mục 5.1 (FR-04), 6 (NFR-04, NFR-10)

## Notes

- Kiểm tra thêm (risk high): sau migration, `prisma migrate diff` giữa migration và `schema.prisma` không còn chênh lệch, và `information_schema.columns` không còn cột `timestamp without time zone`.
