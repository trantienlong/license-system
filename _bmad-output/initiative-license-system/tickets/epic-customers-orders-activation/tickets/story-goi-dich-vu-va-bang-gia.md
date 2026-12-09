---
id: 3
type: story
title: "Gói dịch vụ và bảng giá"
parent: epic-customers-orders-activation
covers: [R3]
after: [2]
refined: true
hitl: false
risk: medium
---

# Gói dịch vụ và bảng giá

## Description

Admin quản lý gói (tên, mô tả, thời hạn, giá, số máy, thứ tự, đang bán, gói mặc định khi gia hạn) trên trang Gói & giá; nhân viên chỉ đọc gói đang bán. Story 2.4 (lọc theo gói), 2.6 (gói áp dụng mã) và 2.7 (chọn gói khi tạo đơn) dùng `GET /plans`.

## Requirements

1. **Đọc gói theo vai trò** (R3; TCCN 1; FR-30, FR-32)
   **Given** gói G1 đang bán, G2 ngừng bán, G3 đã xóa mềm
   **When** STAFF và ADMIN gọi `GET /api/admin/plans`
   **Then** STAFF nhận G1; ADMIN nhận G1 và G2; không ai nhận G3
   **And** danh sách theo thứ tự hiển thị

2. **Chỉ ADMIN được sửa** (R3; TCCN 1)
   **Given** STAFF đăng nhập
   **When** gọi `POST /plans`, `PATCH /plans/:id`, `DELETE /plans/:id`, `POST /plans/reorder`
   **Then** mọi request nhận 403, dữ liệu không đổi
   **And** ADMIN tạo được gói với tên, mô tả, số lượng + đơn vị (NGÀY / THÁNG / NĂM), giá VND nguyên, số máy; dữ liệu sai schema nhận `400 VALIDATION_ERROR`

3. **Một gói mặc định khi gia hạn** (R3; TCCN 2)
   **Given** G1 đang là gói mặc định khi gia hạn
   **When** ADMIN đặt G2 làm mặc định
   **Then** G2 là mặc định, G1 tự bỏ cờ
   **And** không lúc nào có hơn một gói mặc định, kể cả khi hai lần đặt gửi cùng lúc

4. **Ngừng bán và xóa mềm** (R3; TCCN 3; FR-31, FR-125)
   **Given** gói G1 đã có đơn
   **When** ADMIN tắt "Đang bán" của G1, rồi xóa G1
   **Then** đơn cũ vẫn giữ gói của nó và hiện đúng tên, thời hạn, giá như trước
   **And** G1 có `deletedAt`, không còn trong `GET /plans`

5. **Sắp xếp** (R3; TCCN 1, 4)
   **Given** ba gói theo thứ tự G1, G2, G3
   **When** ADMIN kéo G3 lên đầu bảng trên trang Gói & giá
   **Then** `POST /plans/reorder` lưu thứ tự mới
   **And** tải lại trang và `GET /plans` đều trả G3, G1, G2

6. **Trang Gói & giá** (R3; TCCN 4; UX 3.12)
   **Given** ADMIN mở `/plans`
   **When** tạo và sửa gói bằng form (tên, mô tả, số lượng + đơn vị, giá, số máy), bật / tắt Switch "Đang bán", đánh dấu "Mặc định khi gia hạn"
   **Then** bảng cập nhật ngay, giá hiện bằng `Money`
   **And** bảng rỗng, đang tải, lỗi theo UX mục 5

7. **Nhật ký và ma trận** (R3; C1, C6)
   **Given** các thao tác tạo, sửa, bật / tắt, đặt mặc định, sắp xếp, xóa ở trên
   **When** ADMIN xem trang Nhật ký, và chạy ma trận phạm vi
   **Then** mỗi thao tác có một bản ghi audit kèm trước / sau
   **And** ma trận có dòng cho mọi route `/plans` (STAFF đọc được `GET`, nhận 403 ở các route sửa)

## Boundaries

- Bảng giá trả cho phần mềm (`GET /renewal-info`, FR-32 phần client) thuộc Story 3.6.
- Khôi phục và xóa vĩnh viễn gói (chặn xóa vĩnh viễn gói đã có đơn) thuộc Story 7.1.
- `currentPlanId` của khách chỉ đổi khi xác nhận đơn (Story 2.9) hoặc void (Story 2.11).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 2, Story 2.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Gói & giá), 5
- architecture — docs/planning/architecture.md mục 5 (`Plan`), 7.1 (Gói)
- prd — docs/planning/PRD.md mục 5.4, 5.14 (FR-125)

## Notes

- PRD FR-125: gói bị xóa vào thùng rác, nên `DELETE /plans/:id` luôn là xóa mềm (TCCN 3 nêu riêng trường hợp gói đã có đơn); không có xóa vĩnh viễn ở story này.
- Open question: gói đang là mặc định khi gia hạn bị ngừng bán hoặc xóa mềm thì sao (Story 3.6 lấy QR theo gói mặc định). Phương án: (a) giữ nguyên cờ, không thêm quy tắc; (b) tự bỏ cờ; (c) chặn ngừng bán / xóa cho tới khi chọn gói mặc định khác. Build không người giám sát làm theo (a) cho tới khi PO / PM chốt khác.
- Kéo thả: antd 6 không có sẵn cho `Table`; thư viện kéo thả (ví dụ `@dnd-kit/core` + `@dnd-kit/sortable`, cách antd hướng dẫn) nằm ngoài architecture mục 3, nên ghi lý do vào Dev Notes và thêm dòng bảng phiên bản (AGENTS.md › Công nghệ).
- Audit: thêm `AuditAction` `PLAN_*` và `AuditEntityType` `Plan` cùng nhãn tiếng Việt vào `packages/shared/src/audit-actions.ts` (AGENTS.md quy tắc 7 ghi `packages/shared/audit-actions.ts`, file thật nằm trong `src/`).
- `/plans` đã có trong `PAGES` (`apps/admin/src/navigation.ts`, "Gói & giá", `adminOnly`) với trang giữ chỗ; thay bằng trang thật ở `PAGE_COMPONENTS` của `apps/admin/src/router.tsx`, không đổi `path`.
- Không có index một phần cho `isDefaultRenewal` trong schema (architecture mục 5); bỏ cờ cũ và đặt cờ mới trong một transaction.
