---
id: 8
type: story
title: "Nhật ký thao tác"
parent: epic-platform-admin-users
covers: [R8]
after: [4, 5]
refined: true
hitl: false
risk: medium
---

# Nhật ký thao tác

## Description

`AuditService` mà mọi thao tác thay đổi dữ liệu từ đây về sau phải gọi, và trang Nhật ký để Admin tra cứu. Story 1.6, 1.7, 1.9, 1.10 và mọi epic sau dùng service này, nên story xếp trước các story đó.

## Requirements

1. **Ghi đủ ngữ cảnh** (R8; TCCN 1; FR-120)
   **Given** Admin đăng nhập từ IP X, user agent Y
   **When** một thao tác gọi `AuditService.log({action, entityType, entityId, before, after})`
   **Then** bản ghi có actor là Admin đó, IP X, user agent Y, đúng `before` / `after`

2. **Loại bỏ bí mật** (R8; TCCN 1; C1)
   **Given** `before` / `after` chứa `password`, `passwordHash`, `token`, `smtp.pass`
   **When** ghi nhật ký
   **Then** bản ghi không chứa giá trị của các trường đó

3. **Tên hành động là hằng số** (R8; TCCN 2)
   **Given** một lần gọi `AuditService.log` với action không có trong `packages/shared/audit-actions.ts`
   **When** chạy `pnpm typecheck`
   **Then** typecheck báo lỗi

4. **Lọc và phân trang** (R8; TCCN 3; FR-121)
   **Given** nhật ký của hai actor, ba action, nhiều ngày
   **When** ADMIN gọi `GET /api/admin/audit-logs` lọc theo actor, action, entityType và khoảng ngày (ngày theo giờ VN)
   **Then** chỉ nhận bản ghi khớp, dạng `{ items, total, page, pageSize }`
   **And** STAFF gọi thì nhận 403

5. **Trang Nhật ký chỉ đọc** (R8; TCCN 4; UX 3.12)
   **Given** ADMIN mở trang Nhật ký
   **When** lọc rồi mở rộng một dòng
   **Then** bảng không có nút sửa hay xóa
   **And** dòng mở rộng hiện diff JSON trước / sau

6. **Không sửa, không xóa** (R8; TCCN 5; FR-122)
   **Given** có bản ghi nhật ký
   **When** gửi PUT, PATCH, DELETE tới `/api/admin/audit-logs` hoặc `/api/admin/audit-logs/:id`
   **Then** không có route nào nhận, bản ghi không đổi

## Boundaries

- Xuất Excel nhật ký (`format=xlsx`) thuộc Story 6.1 (TCCN 3).
- Tab Nhật ký trong chi tiết khách (`GET /customers/:id/audit`) thuộc Story 2.5 (TCCN 7).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R8)
- epics — docs/planning/epics.md › Epic 1, Story 1.8 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Nhật ký)
- architecture — docs/planning/architecture.md mục 4 (`common/audit`, `audit-logs`), 5, 7.1, 11
- prd — docs/planning/PRD.md mục 5.13

## Notes

- CLI seed-admin và reset-admin-password (Story 1.2) chưa ghi audit vì chưa có AuditService; Story 1.8 bổ sung (actor null, không có request)
