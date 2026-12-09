---
id: 6
type: story
title: "Mã giảm giá"
parent: epic-customers-orders-activation
covers: [R6]
after: [2, 3]
refined: true
hitl: false
risk: medium
---

# Mã giảm giá

## Description

Admin quản lý mã giảm giá trên trang Mã giảm giá; người tạo đơn kiểm tra mã ngay và thấy số tiền giảm hoặc lý do bị từ chối. Story 2.7 kiểm tra và chốt mã vào đơn lúc tạo, Story 2.9 trừ lượt lúc xác nhận, Story 2.11 hoàn lượt khi void.

## Requirements

1. **Tạo và sửa chỉ ADMIN** (R6; TCCN 1; FR-50)
   **Given** ADMIN đăng nhập
   **When** tạo mã `giam50`, loại PERCENT, giá trị 50, có ngày bắt đầu, ngày kết thúc, lượt tối đa, gói áp dụng
   **Then** mã lưu là `GIAM50` với đủ các trường đã nhập
   **And** STAFF gọi `GET`, `POST`, `PATCH`, `DELETE /discount-codes` nhận 403

2. **Mã trùng** (R6; TCCN 1)
   **Given** mã chưa xóa `GIAM50` và mã đã xóa mềm `CU`
   **When** tạo `giam50`, rồi tạo `cu`
   **Then** lần đầu nhận `409 DISCOUNT_CODE_TAKEN`
   **And** lần sau tạo được

3. **Giá trị hợp lệ** (R6; TCCN 1)
   **Given** form tạo mã
   **When** gửi PERCENT 0, PERCENT 101, FIXED 0
   **Then** cả ba nhận `400 VALIDATION_ERROR`
   **And** PERCENT 1, PERCENT 100, FIXED 1 tạo được

4. **Kiểm tra mã** (R6; TCCN 2)
   **Given** bảy mã: hợp lệ, không tồn tại, đã tắt, chưa tới ngày bắt đầu, đã qua ngày kết thúc, đã hết lượt, chỉ áp cho gói khác
   **When** STAFF gọi `POST /discount-codes/validate {code, planId, listPrice}` với từng mã
   **Then** mã hợp lệ nhận `{ valid: true, discountAmount }`
   **And** sáu mã còn lại nhận `{ valid: false, reason }` lần lượt `NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `EXHAUSTED`, `PLAN_NOT_APPLICABLE`

5. **Đơn tự nhập thời hạn** (R6; TCCN 5; FR-50)
   **Given** mã M1 có gói áp dụng, mã M2 áp cho mọi gói
   **When** validate cả hai không có `planId`
   **Then** M1 nhận `PLAN_NOT_APPLICABLE`
   **And** M2 hợp lệ

6. **Tính tiền giảm** (R6; TCCN 3; FR-50)
   **Given** giá 99.999 ₫
   **When** `calcDiscount` với PERCENT 15, FIXED 30.000, FIXED 150.000
   **Then** lần lượt giảm 14.999 ₫ (làm tròn xuống tới đồng), 30.000 ₫, 99.999 ₫
   **And** số phải trả không bao giờ âm

7. **Trang Mã giảm giá** (R6; TCCN 4; UX 3.12)
   **Given** ADMIN mở `/discounts`
   **When** tạo, sửa, bật / tắt, xóa mã
   **Then** bảng có cột Mã, Loại, Giá trị, Hiệu lực, Đã dùng / Tối đa, Gói áp dụng, Bật và cập nhật ngay
   **And** bảng rỗng, đang tải, lỗi theo UX mục 5

8. **Nhật ký và ma trận** (R6; C1, C6)
   **Given** các thao tác tạo, sửa, bật / tắt, xóa ở trên
   **When** ADMIN xem trang Nhật ký, và chạy ma trận phạm vi
   **Then** mỗi thao tác có một bản ghi audit kèm trước / sau
   **And** ma trận có dòng cho mọi route `/discount-codes` (STAFF dùng được `validate`, nhận 403 ở các route còn lại)

## Boundaries

- Chốt `discountCodeId`, `discountAmount` vào đơn: Story 2.7. Trừ lượt (`usedCount`) chỉ khi đơn hoàn tất: Story 2.9. Hoàn lượt khi void: Story 2.11.
- Khôi phục mã từ thùng rác (`409 DISCOUNT_CODE_TAKEN` khi trùng): Story 7.1.
- Must not change: `usedCount` không đổi khi tạo, sửa hay validate mã.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 2, Story 2.6 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.4 (ô mã giảm giá), 3.12 (Mã giảm giá), 5
- architecture — docs/planning/architecture.md mục 5 (`DiscountCode`, index một phần), 6.4, 7.1 (Giảm giá), 13
- prd — docs/planning/PRD.md mục 5.5 (FR-50), 5.14 (FR-125)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 2.5)

## Notes

- Open question: hiệu lực của mã chọn theo ngày hay ngày giờ. Phương án: (a) chọn ngày; `startsAt` là 00:00:00, `endsAt` là 23:59:59 giờ VN của ngày chọn (cùng cách tính ngày nghiệp vụ của hạn dùng, AGENTS.md quy tắc 5); (b) chọn ngày giờ chính xác. Build không người giám sát làm theo (a).
- Assumption: nhiều lý do cùng đúng thì trả lý do đứng trước theo thứ tự ở TCCN 2 (`NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `EXHAUSTED`, `PLAN_NOT_APPLICABLE`); `EXHAUSTED` khi `maxUses` khác null và `usedCount ≥ maxUses`.
- Assumption: `DELETE /discount-codes/:id` là xóa mềm (PRD FR-125).
- `calcDiscount` có unit test bắt buộc (architecture 13). Đặt trong `packages/shared` để API và Drawer / RenewModal dùng cùng một hàm.
- `DiscountCode.code` có unique index một phần từ Story 1.2 (test của Story 1.2 dùng mã chữ hoa `AN`); vi phạm (P2002) trả `409 DISCOUNT_CODE_TAKEN`. Thêm mã lỗi và thông điệp vào `packages/shared/src/error-codes.ts`, `messages.vi.ts`.
- Audit: thêm `AuditEntityType` `DiscountCode` và các `DISCOUNT_CODE_*` cùng nhãn vào `packages/shared/src/audit-actions.ts`. `/discounts` đã có trong `PAGES` (`navigation.ts`, "Mã giảm giá", `adminOnly`).
