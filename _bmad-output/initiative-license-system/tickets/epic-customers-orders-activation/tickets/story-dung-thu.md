---
id: 10
type: story
title: "Dùng thử"
parent: epic-customers-orders-activation
covers: [R10]
after: [4, 9]
refined: true
hitl: false
risk: medium
---

# Dùng thử

## Description

Người dùng tạo khách dùng thử N ngày (không tạo đơn); khách thử có Tag riêng ở danh sách và chi tiết, và đơn đầu tiên chuyển khách sang trả phí, cộng nối tiếp phần hạn thử còn lại. Story nối lựa chọn "Dùng thử" vào Drawer của Story 2.4 và dùng luồng xác nhận của Story 2.9.

## Requirements

1. **Tạo khách dùng thử** (R10; TCCN 1; FR-21, FR-55; UX 3.4)
   **Given** `trialDays` = 3, hôm nay 08/01 giờ VN
   **When** người dùng chọn "Dùng thử 3 ngày" ở Drawer Tạo khách (`POST /customers` với `activation: "TRIAL"`)
   **Then** khách có `isTrial` true, `expiresAt` 11/01 23:59:59 giờ VN
   **And** không có đơn nào được tạo; nhãn lựa chọn đổi theo `trialDays` đang cấu hình

2. **Đơn đầu tiên chuyển sang trả phí** (R10; TCCN 2; FR-57, FR-46)
   **Given** khách thử còn hạn tới 11/01 23:59:59, và một khách thử khác đã hết hạn thử từ 05/01
   **When** xác nhận đơn đầu tiên 1 tháng cho mỗi khách vào 09/01
   **Then** khách đầu có hạn 11/02 23:59:59 (cộng nối tiếp), khách sau có hạn 09/02 23:59:59
   **And** cả hai có `isTrial` false; đơn đầu tiên của cả hai có loại `NEW`

3. **Tag Dùng thử** (R10; TCCN 3; UX mục 1)
   **Given** khách thử còn 3 ngày với `warnDays` = 2
   **When** xem danh sách khách và trang chi tiết khách đó
   **Then** cả hai nơi hiện Tag "Dùng thử" màu xanh dương

4. **Khách thử sắp hết hạn** (R10; TCCN 5; FR-23; architecture 6.2)
   **Given** khách thử còn 1 ngày với `warnDays` = 2
   **When** xem danh sách, chi tiết, thẻ và bộ lọc "Sắp hết hạn", "Dùng thử"
   **Then** khách hiện Tag "Sắp hết hạn" màu cam kèm Tag "Dùng thử"
   **And** khách được đếm và lọc ra ở cả "Sắp hết hạn" lẫn "Dùng thử"

5. **Nhật ký và ma trận** (R10; C1, C6)
   **Given** khách thử vừa tạo
   **When** ADMIN xem trang Nhật ký, và chạy ma trận phạm vi
   **Then** có một bản ghi tạo khách gắn khách đó, ghi rõ chế độ dùng thử
   **And** ma trận có dòng `POST /customers` với `activation: "TRIAL"`

## Boundaries

- Chặn dùng thử lặp trên cùng một máy (FR-56, `TRIAL_USED_ON_DEVICE`): Story 3.2.
- Thẻ "Sắp hết hạn", "Dùng thử" ở Dashboard (phần dashboard của TCCN 5): Story 6.2, dùng cùng điều kiện.
- Must not change: khách thử không có đơn tiền nào cho tới khi có đơn được xác nhận (PRD FR-21).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R10)
- epics — docs/planning/epics.md › Epic 2, Story 2.10 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 3.3, 3.4, 3.5
- architecture — docs/planning/architecture.md mục 6.1, 6.2, 6.4
- prd — docs/planning/PRD.md mục 5.3 (FR-21, FR-23), 5.6 (FR-55, FR-57)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10)

## Notes

- Hạn thử = `computeNewExpiry(null, now, trialDays, 'DAY')` (Story 2.1); tạo khách dùng thử là một trong bốn đường được đổi hạn (AGENTS.md quy tắc 3). `trialDays` đọc từ `license.trialDays` (Setting, mặc định 3, Story 1.9).
- Tạo khách dùng thử không đặt `firstActivatedAt`, để đơn trả phí đầu tiên có loại `NEW` (PRD FR-57 "đơn kích hoạt"; Story 2.7 TCCN 3) và xác nhận đặt `firstActivatedAt` (architecture 6.4 bước 6).
- Assumption: khách thử không có gói (`currentPlanId` null); số máy tối đa lấy theo ô Số máy của Drawer (mặc định `license.defaultMaxDevices`).
- Dòng danh sách và chi tiết cần `isTrial` (Story 2.4 TCCN 3 không liệt kê) để `StatusTag` (prop `isTrial`, `apps/admin/src/components/status-tag.tsx`) hiện hai Tag.
- Thẻ và bộ lọc "Dùng thử" là `isTrial AND expiresAt > now`, chưa khóa, chưa xóa; gồm cả khách thử sắp hết hạn, nên các thẻ không loại trừ nhau (architecture 6.2).
- Từ Story 2.7: thêm `TRIAL` vào `CustomerActivation` (`packages/shared/src/schemas/customers.ts`); `TRIAL` không gửi `order` (refine của `customerCreateSchema` báo lỗi ở trường `order` khi có `order` mà `activation` không phải `PENDING`).
- Từ Story 2.9: `CustomerActivation` đã có `ACTIVATE_NOW`; thêm `TRIAL` vào refine `order` / `payment` của `customerCreateSchema`; `OrdersService.confirmInTx` đặt `isTrial` false và cộng nối tiếp từ hạn thử còn lại (`computeNewExpiry`).
