---
id: 7
type: story
title: "Tạo đơn, báo giá, mã chuyển khoản, hủy đơn"
parent: epic-customers-orders-activation
covers: [R7]
after: [1, 3, 4, 5, 6]
refined: true
hitl: false
risk: high
---

# Tạo đơn, báo giá, mã chuyển khoản, hủy đơn

## Description

Người dùng xem báo giá (giá gốc, giảm, phải trả, hạn trước → sau) rồi tạo đơn chờ thanh toán có mã chuyển khoản duy nhất, kể cả khi tạo khách ở chế độ "Chờ thanh toán", và hủy được đơn chờ. Báo giá dùng `computeNewExpiry` (Story 2.1) và mã giảm giá (Story 2.6); Story 2.8 vẽ QR cho đơn, Story 2.9 xác nhận đơn.

## Requirements

1. **Báo giá không ghi DB** (R7; TCCN 1; FR-46)
   **Given** khách còn hạn tới 10/01 23:59:59 giờ VN, gói 1 tháng giá 500.000 ₫, mã giảm 50.000 ₫, hôm nay 08/01
   **When** `POST /orders/quote`
   **Then** nhận `listPrice` 500000, `discountAmount` 50000, `amountDue` 450000, `prevExpiresAt` 10/01 23:59:59 và `newExpiresAt` 10/02 23:59:59 giờ VN
   **And** số dòng của mọi bảng không đổi

2. **Tạo đơn chờ và loại đơn** (R7; TCCN 2, 3; FR-40, FR-41)
   **Given** khách K1 chưa từng kích hoạt (`firstActivatedAt` null) và khách K2 đã từng kích hoạt
   **When** `POST /orders` cho mỗi khách với một gói
   **Then** hai đơn `PENDING`, loại lần lượt `NEW` và `RENEWAL`, có `listPrice`, `discountAmount`, `amountDue` như báo giá
   **And** mỗi đơn có `transferCode` gồm tiền tố cấu hình và 6 ký tự, không trùng đơn nào

3. **Mã chuyển khoản không có ký tự dễ nhầm** (R7; TCCN 2; FR-41)
   **Given** bộ sinh mã chuyển khoản
   **When** sinh 10.000 mã trong unit test, và trong e2e ép lần sinh đầu trùng một mã đã có
   **Then** không mã nào chứa `0`, `O`, `1`, `I`, `L`
   **And** đơn vẫn được tạo với mã khác, không lỗi

4. **Đơn tự nhập thời hạn** (R7; TCCN 2; FR-40)
   **Given** người dùng chọn "Tự nhập thời hạn"
   **When** `POST /orders` có số lượng + đơn vị mà không có giá; rồi có giá
   **Then** lần đầu nhận `400 VALIDATION_ERROR`
   **And** lần sau tạo được đơn không có gói, `listPrice` là giá đã nhập

5. **Hủy đơn chờ** (R7; TCCN 4; FR-43)
   **Given** một đơn `PENDING` và một đơn `COMPLETED` (tạo qua Prisma)
   **When** `POST /orders/:id/cancel` cho từng đơn
   **Then** đơn chờ thành `CANCELLED`, có người hủy và thời điểm hủy
   **And** đơn hoàn tất nhận `409 ORDER_NOT_PENDING` và không đổi

6. **Chốt mã giảm giá lúc tạo đơn** (R7; TCCN 6; FR-50)
   **Given** đơn tạo với một mã hợp lệ
   **When** Admin tắt mã đó, hoặc mã qua ngày kết thúc
   **Then** đơn vẫn giữ `discountCodeId`, `discountAmount`, `amountDue` như lúc tạo
   **And** `POST /orders` với mã không hợp lệ (đã tắt, hết hạn, hết lượt, sai gói) bị từ chối kèm lý do, không tạo đơn; `usedCount` của mã không đổi khi tạo đơn

7. **Tạo khách chế độ "Chờ thanh toán"** (R7; TCCN 5; FR-21; UX 3.4)
   **Given** Drawer Tạo khách, phần 2 chọn "Chờ thanh toán", chọn gói (hoặc tự nhập thời hạn và giá), nhập mã giảm giá
   **When** bấm [Tạo khách]
   **Then** `POST /customers` với `activation: "PENDING"` tạo khách và đơn trong một transaction và trả về đơn
   **And** Drawer hiện "Giảm …", "Phải trả: …", "Hết hạn dự kiến: …" theo `POST /orders/quote` (Story 2.1 TCCN 3); lỗi ở phần đơn (ví dụ mã không hợp lệ) thì không tạo khách

8. **Phạm vi và nhật ký** (R7; C1, C6)
   **Given** nhân viên B và khách K của A có một đơn chờ
   **When** B gọi `POST /orders/quote`, `POST /orders`, `POST /orders/:id/cancel` với K hoặc đơn của K
   **Then** mọi request nhận 404, không đơn nào được tạo hay đổi
   **And** tạo đơn và hủy đơn hợp lệ có bản ghi audit gắn `customerId`; ma trận có dòng cho ba route

## Boundaries

- Ảnh QR và Modal QR: Story 2.8. Xác nhận đơn, RenewModal (tạo đơn cho khách có sẵn), "Kích hoạt ngay": Story 2.9. Danh sách đơn và tab Giao dịch: Story 2.12.
- Thông báo đơn chờ quá 3 ngày (`ORDER_PENDING_LONG`): Story 5.1.
- Must not change: hạn dùng, `firstActivatedAt`, `isTrial` của khách khi tạo hay hủy đơn (AGENTS.md quy tắc 3).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 2, Story 2.7 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.4
- architecture — docs/planning/architecture.md mục 5 (`Order`), 6.1, 6.4 (báo giá, mã giảm giá lúc tạo đơn, mã chuyển khoản), 7.1 (Đơn)
- prd — docs/planning/PRD.md mục 5.3 (FR-21), 5.5 (FR-40, FR-41, FR-43, FR-46, FR-50)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 2.5)

## Notes

- Assumption: `POST /orders/quote` nhận `customerId` tùy chọn; không có (Drawer tạo khách mới) thì `prevExpiresAt` null và hạn tính từ hôm nay. Có `customerId` ngoài phạm vi thì 404.
- Assumption: mã giảm giá không hợp lệ ở `POST /orders/quote` và `POST /orders` trả `422` với mã lỗi mới `DISCOUNT_INVALID`, `details.reason` là một lý do của Story 2.6 TCCN 2.
- Tiền tố mã chuyển khoản lấy từ `license.transferCodePrefix` (Setting, mặc định `LIC`, Story 1.9). Bảng chữ `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, sinh bằng `crypto.randomInt`, thử lại khi trùng ràng buộc unique (architecture 6.4).
- Thêm mã `ORDER_NOT_PENDING` ở story này (Story 2.9 dùng lại cho xác nhận song song).
- Trước Story 2.8 chưa có Modal QR: tạo khách "Chờ thanh toán" xong thì chuyển tới trang chi tiết khách; Story 2.8 đổi sang mở Modal QR (UX 3.4 bước 3).
- Audit: thêm `AuditEntityType` `Order`, `ORDER_CREATE`, `ORDER_CANCEL` cùng nhãn vào `packages/shared/src/audit-actions.ts`.
- Kiểm tra thêm (risk high): tính tay ba báo giá ở ranh giới (khách còn hạn 1 giây, vừa hết hạn 1 giây, chưa kích hoạt) và so với `quote`; tạo 1.000 đơn liên tiếp trên DB test, mọi `transferCode` khác nhau và đúng bảng chữ. Ghi kết quả vào Dev Notes.
- Từ Story 2.5: Drawer Tạo khách đã chuyển về trang chi tiết /customers/<id mới> sau khi tạo (customer-create-drawer.tsx, onSuccess của create.mutate), đúng cách xử lý "Chờ thanh toán" trước Story 2.8 ở Notes trên; không mở Modal QR ở story này.
