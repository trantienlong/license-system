---
id: 2
type: story
title: "Phạm vi dữ liệu theo vai trò"
parent: epic-customers-orders-activation
covers: [R2]
after: [1, '1.10']
refined: true
hitl: false
risk: high
---

# Phạm vi dữ liệu theo vai trò

## Description

Mọi truy vấn và thao tác về khách và đơn đi qua `CustomerScopeService`: nhân viên chỉ thấy khách mình phụ trách, ngoài phạm vi nhận 404. E2E có tiện ích đăng nhập theo vai trò và mẫu ma trận phạm vi; mọi story sau thêm endpoint thì thêm dòng (AGENTS.md quy tắc 1). Story cũng nhận việc hoãn của Story 1.10: chuyển hai truy vấn khách của module nhân viên sang service này và đưa các route `/api/admin/staff*` vào ma trận.

## Requirements

1. **Điều kiện khách theo vai trò** (R2; TCCN 1; architecture 6.3)
   **Given** nhân viên A có khách a1 và khách a2 đã xóa mềm, nhân viên B có khách b1
   **When** đọc khách bằng điều kiện của A, của B, của ADMIN, và của A với `{ includeDeleted: true }`
   **Then** A thấy a1; B thấy b1; ADMIN thấy a1, b1
   **And** A với `includeDeleted` thấy a1, a2, không thấy b1

2. **Ngoài phạm vi trả 404 giống id không tồn tại** (R2; TCCN 1; C1)
   **Given** khách b1 của B và một đơn của b1
   **When** A tìm b1 (`findCustomerOrThrow`), tìm đơn đó (`findOrderOrThrow`), kiểm tra quyền với b1 (`assertCanManage`); và tìm một id không tồn tại, một id không phải UUID
   **Then** mọi trường hợp nhận lỗi `404 NOT_FOUND` giống hệt nhau, không lỗi 500
   **And** ADMIN tìm cùng khách, cùng đơn thì nhận được

3. **Điều kiện đơn theo vai trò** (R2; TCCN 1)
   **Given** một đơn của a1, một đơn của b1, một đơn của khách đã xóa mềm a2
   **When** liệt kê đơn bằng điều kiện đơn của A, rồi của ADMIN
   **Then** A chỉ thấy đơn của a1
   **And** ADMIN thấy đơn của a1 và b1, không thấy đơn của a2

4. **Tiện ích e2e và mẫu ma trận** (R2; TCCN 2; architecture 13)
   **Given** file e2e ma trận phạm vi dùng `asStaff(a)`, `asStaff(b)`, `asAdmin()`
   **When** khai báo một dòng (phương thức, đường dẫn, vai trò, mã mong đợi) rồi chạy `pnpm --filter api test:e2e`
   **Then** mỗi dòng chạy thành một test riêng, tên test nêu route và vai trò
   **And** thêm endpoint mới chỉ cần thêm dòng, không viết lại phần đăng nhập

5. **Route nhân viên trong ma trận** (R2; TCCN 2; deferred-work mục 1)
   **Given** ma trận phạm vi
   **When** chạy `GET /staff`, `POST /staff`, `GET /staff/:id`, `PATCH /staff/:id`, `DELETE /staff/:id`, `POST /staff/:id/reset-password` với `asStaff(a)`, `asStaff(b)`, `asAdmin()`
   **Then** hai nhân viên nhận `403 FORBIDDEN` như Story 1.10
   **And** ADMIN nhận mã thành công của từng route

6. **Số khách của nhân viên không đổi** (R2; deferred-work mục 1; Story 1.10 TCCN 4, 5)
   **Given** nhân viên A phụ trách 2 khách chưa xóa và 1 khách đã xóa mềm
   **When** ADMIN mở danh sách nhân viên, rồi xóa A
   **Then** cột số khách của A là 2
   **And** xóa A nhận `409 STAFF_HAS_CUSTOMERS` với `customerCount` 2; e2e `staff` hiện có vẫn xanh

## Boundaries

- Story chưa có endpoint về khách hay đơn; Story 2.3 trở đi dùng service và thêm dòng vào ma trận.
- Ngoại lệ của quy tắc 1: doanh thu, số đơn, hoa hồng theo nhân viên lọc theo `creditedToId` và chỉ trả số tổng hợp (đếm đơn trong `StaffService.stats`, Story 6.2, 6.3, 6.8); không chuyển sang điều kiện khách.
- `includeDeleted` chỉ dùng cho thùng rác (Story 7.1).
- Must not change: kết quả, mã lỗi và quyền của mọi route `/staff*` (Story 1.10).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 2, Story 2.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 6.3, 13
- prd — docs/planning/PRD.md mục 3
- deferred — _bmad-output/initiative-license-system/deferred-work.md (mục 1, nguồn: plan Story 1.10)
- rules — AGENTS.md quy tắc 1

## Notes

- Việc hoãn của Story 1.10 (deferred-work.md mục 1, Review Triage Log #3 của `story-quan-ly-nhan-vien-plan.md`): hai truy vấn khách viết thẳng bằng Prisma trong `apps/api/src/modules/staff/staff.service.ts` phải lấy điều kiện từ `CustomerScopeService`: `stats()` (`this.prisma.customer.groupBy` theo `ownerId`, đếm khách chưa xóa) và `remove()` (`tx.customer.count({ where: { ownerId: id, deletedAt: null } })` trong transaction đã giữ `lockUserTokens`). Hai hàm cần người gọi (ADMIN) để dựng điều kiện, nên controller truyền `@CurrentUser()` xuống; điều kiện phải dùng được với `tx`. Đếm đơn theo `creditedToId` giữ nguyên.
- Người dùng trong code là `AdminMe` (`@CurrentUser()`, `apps/api/src/common/auth/current-user.decorator.ts`); architecture 6.3 gọi là `AuthUser`. Đường file: `apps/api/src/common/scope/customer-scope.service.ts` (architecture mục 4, 6.3).
- Id không phải UUID làm Prisma lỗi 500 trên cột `@db.Uuid`. Story 1.10 xử lý bằng `parseStaffId` (`UUID_PATTERN`, đổi chữ thường) trong `staff.service.ts`; `findCustomerOrThrow`, `findOrderOrThrow` cần cách tương tự để trả 404 trước khi chạm DB.
- Assumption: `assertCanManage(user, customer)` ném 404 khi một khách đã tải bằng đường khác (ví dụ `SELECT … FOR UPDATE` ở Story 2.9, 2.11) nằm ngoài phạm vi hoặc đã xóa mềm; architecture 6.3 không có mã mẫu cho hàm này.
- Endpoint chỉ ADMIN vẫn có dòng trong ma trận, mong đợi STAFF nhận 403 (RolesGuard), không phải 404 (Decision 2026-12-09 ở Notes của epic).
- Tiện ích e2e có sẵn để dựng `asStaff` / `asAdmin`: `apps/api/test/support/admin-users.ts` (`createAdminUser`, `TEST_PASSWORD`), `admin-auth.ts` (`LOGIN_URL`), `sales-data.ts` (`createCustomer`, `createOrder` qua Prisma), `create-test-app.ts`.
- Kiểm tra thêm (risk high): kiểm thử đột biến: bỏ điều kiện `ownerId` của STAFF hoặc bỏ `deletedAt: null` thì unit test hoặc ma trận phải đỏ; ghi kết quả vào Dev Notes.
