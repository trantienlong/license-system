---
id: 5
type: story
title: "Chi tiết khách, sửa, khóa, reset mật khẩu, xóa"
parent: epic-customers-orders-activation
covers: [R5]
after: [4]
refined: true
hitl: false
risk: medium
---

# Chi tiết khách, sửa, khóa, reset mật khẩu, xóa

## Description

Người dùng mở trang chi tiết khách từ danh sách của Story 2.4, sửa thông tin, khóa / mở khóa có lý do, reset mật khẩu (kết thúc mọi phiên) và xóa mềm; mỗi thao tác có nhật ký xem được ở tab Nhật ký. Các tab Giao dịch (Story 2.12), Thiết bị, Phiên đăng nhập (Story 3.7), Lịch sử đăng nhập (Story 6.6), Sử dụng (Story 6.5) chỉ có khung ở story này.

## Requirements

1. **Trang chi tiết** (R5; TCCN 1; FR-24; UX 3.5)
   **Given** khách K trong phạm vi
   **When** người dùng bấm [Xem] ở danh sách
   **Then** trang `/customers/:id` có đầu trang: tên, mã, Tag trạng thái, "Hết hạn dd/mm/yyyy · còn N ngày"; tab Thông tin có các trường, người tạo, người phụ trách, ngày tạo, ngày kích hoạt đầu tiên
   **And** có khung các tab Giao dịch, Thiết bị, Phiên đăng nhập, Lịch sử đăng nhập, Sử dụng, Nhật ký; menu "Khách hàng" vẫn được chọn

2. **Sửa thông tin** (R5; TCCN 2; FR-24)
   **Given** khách K
   **When** `PATCH /customers/:id` đổi họ tên, SĐT, email, ghi chú, số máy tối đa; và một request khác gửi `code`, `createdById`, `ownerId` hoặc `expiresAt`
   **Then** các trường được phép đổi được lưu và hiện ở tab Thông tin
   **And** `code`, `createdById`, `ownerId`, `expiresAt` giữ nguyên giá trị cũ

3. **Khóa và mở khóa** (R5; TCCN 3; FR-25)
   **Given** khách K có một phiên phần mềm đang mở (`ClientSession` chưa kết thúc)
   **When** `POST /customers/:id/lock {reason}`, rồi `POST /customers/:id/unlock`
   **Then** sau khi khóa, K có trạng thái `LOCKED` kèm lý do, phiên vẫn chưa kết thúc
   **And** sau khi mở khóa, K về trạng thái theo hạn; khóa không có lý do nhận `400 VALIDATION_ERROR`

4. **Reset mật khẩu** (R5; TCCN 4; FR-26)
   **Given** khách K có hai phiên đang mở
   **When** người dùng chọn Reset mật khẩu (`POST /customers/:id/reset-password`)
   **Then** modal hiện mật khẩu tạm một lần, có nút sao chép; đóng modal thì không xem lại được
   **And** K có `mustChangePassword` = true, hai phiên kết thúc với lý do `PASSWORD_RESET`; mật khẩu tạm không có trong nhật ký hay log

5. **Xóa mềm** (R5; TCCN 5; FR-27)
   **Given** khách K có một phiên đang mở
   **When** người dùng xóa K (`DELETE /customers/:id`) và xác nhận
   **Then** K có `deletedAt`, không còn trong danh sách, mở chi tiết nhận 404
   **And** phiên của K chưa bị kết thúc

6. **Nhật ký của khách** (R5; TCCN 7; FR-24)
   **Given** K có các thao tác tạo, sửa, khóa, reset ở trên; khách khác cũng có thao tác
   **When** gọi `GET /customers/:id/audit?page=1`, và mở tab Nhật ký
   **Then** chỉ nhận dòng có `customerId` của K, mới nhất trước, dạng `{ items, total, page, pageSize }`; tab hiện bảng chỉ đọc
   **And** STAFF phụ trách K đọc được; STAFF vẫn nhận 403 ở `GET /audit-logs` (Story 1.8)

7. **Nhật ký và ma trận** (R5; TCCN 6, 7; C1, C6)
   **Given** nhân viên B và khách K của A
   **When** B gọi `GET`, `PATCH`, `DELETE /customers/:id`, `lock`, `unlock`, `reset-password`, `audit` với K
   **Then** mọi request nhận 404, K không đổi
   **And** mỗi thao tác hợp lệ ở TCCN 2–5 có đúng một bản ghi audit gắn `customerId` của K

## Boundaries

- Phần mềm nhận envelope `LOCKED` / `DELETED` ở lần check / heartbeat kế tiếp: Story 3.3.
- Khôi phục khách từ thùng rác: Story 7.1.
- Nút [Gia hạn] ở đầu trang: Story 2.9. Menu ⋯ "Đặt hạn tùy chỉnh", "Chuyển người phụ trách": Story 2.11.
- Nội dung các tab Giao dịch (2.12), Thiết bị và Phiên đăng nhập (3.7), Lịch sử đăng nhập (6.6), Sử dụng (6.5).
- Must not change: `GET /audit-logs` chỉ cho ADMIN (Story 1.8).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 2, Story 2.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.3 (menu ⋯), 3.5, 5
- architecture — docs/planning/architecture.md mục 5 (`Customer`, `ClientSession`, `SessionEndReason`, `AuditLog`), 6.3, 7.1 (Khách)
- prd — docs/planning/PRD.md mục 3, 5.3 (FR-24 đến FR-27)

## Notes

- Open question: `PATCH /customers/:id` có sửa được username không. TCCN 2 chỉ liệt kê bốn trường không sửa được. Phương án: (a) sửa được, kiểm tra trùng như khi tạo (`409 USERNAME_TAKEN`); (b) không sửa được. Build không người giám sát làm theo (a), đúng chữ TCCN 2.
- Assumption: trường sửa được là các trường của PRD FR-20 trừ mật khẩu (họ tên, username, SĐT, email, ghi chú, số máy tối đa); body gửi trường khác (kể cả `code`, `createdById`, `ownerId`, `expiresAt`) nhận `400 VALIDATION_ERROR`.
- Mật khẩu tạm: dùng `generateTempPassword` (`apps/api/src/common/auth/password.ts`) và `pages/staff/temp-password-modal.tsx`. Hook reset đặt `gcTime: 0` để mật khẩu tạm không nằm lại trong `MutationCache` (Story 1.10 Review Triage Log #7, `useResetStaffPassword` ở `apps/admin/src/api/staff.ts`).
- `/customers/:id` chưa có trong `apps/admin/src/router.tsx`; `pageForPath` (`apps/admin/src/navigation.ts`) đã chọn menu "Khách hàng" cho `/customers/123` (Story 1.5).
- Tab Nhật ký: dùng lại dạng phần tử của `GET /audit-logs` và `apps/admin/src/pages/audit/audit-diff.tsx` (Story 1.8).
- `ClientSession` chỉ được tạo từ Story 3.2; test tạo phiên và thiết bị thẳng qua Prisma (bảng có từ Story 1.2).
- Audit: thêm `CUSTOMER_UPDATE`, `CUSTOMER_LOCK`, `CUSTOMER_UNLOCK`, `CUSTOMER_PASSWORD_RESET`, `CUSTOMER_DELETE` cùng nhãn vào `packages/shared/src/audit-actions.ts`, mỗi dòng có `customerId`.
- Từ Story 2.4: nút [Xem] trên danh sách khách đã trỏ /customers/:id nhưng route admin chưa có (hiện trang 404); Drawer Tạo khách đang đóng tại chỗ sau khi tạo, Story 2.5 đổi sang chuyển về trang chi tiết (UX 3.4 bước 3) và thêm route /customers/:id.
