---
id: 11
type: story
title: "Công cụ Admin: đặt hạn tùy chỉnh, hủy giao dịch, chuyển người phụ trách"
parent: epic-customers-orders-activation
covers: [R11]
after: [4, 5, 9, 10]
refined: true
hitl: false
risk: high
---

# Công cụ Admin: đặt hạn tùy chỉnh, hủy giao dịch, chuyển người phụ trách

## Description

Admin đặt hạn tùy chỉnh theo ngày kèm lý do, hủy (void) đơn hoàn tất mới nhất để khôi phục khách nguyên trạng, và chuyển một hay nhiều khách sang nhân viên khác; nhân viên không làm được ba việc này. Void dùng `prevState` do Story 2.9 chụp lúc xác nhận; nút [Void] trong tab Giao dịch thuộc Story 2.12.

## Requirements

1. **Đặt hạn tùy chỉnh** (R11; TCCN 1, 5; FR-47)
   **Given** ADMIN và một khách còn hạn
   **When** `POST /customers/:id/set-expiry {expiryDate: "2027-03-15", reason}`
   **Then** khách có `expiresAt` 15/03/2027 23:59:59 giờ VN
   **And** có bản ghi audit kèm trước / sau và lý do; thiếu lý do nhận `400 VALIDATION_ERROR`; STAFF gọi nhận 403

2. **Ngày quá khứ, khách chờ thanh toán, khách dùng thử** (R11; TCCN 5; FR-47)
   **Given** ba khách: còn hạn, chờ thanh toán (`firstActivatedAt` null), đang dùng thử
   **When** ADMIN đặt hạn ngày hôm qua cho khách đầu, và một ngày trong tương lai cho hai khách sau
   **Then** khách đầu thành `EXPIRED` ngay
   **And** khách chờ thanh toán có hạn mới nhưng `firstActivatedAt` vẫn null; khách dùng thử vẫn `isTrial` true

3. **Modal đặt hạn** (R11; TCCN 4, 5; UX 3.5)
   **Given** ADMIN ở chi tiết khách
   **When** chọn ⋯ → "Đặt hạn tùy chỉnh"
   **Then** modal cho chọn ngày (không chọn giờ, chọn được ngày đã qua), hiện dòng "Hết hạn lúc 23:59:59 ngày {ngày}", ô Lý do bắt buộc
   **And** lưu xong thì đầu trang hiện hạn mới

4. **Void đơn hoàn tất mới nhất** (R11; TCCN 2; FR-48)
   **Given** khách có hai đơn hoàn tất Đ1, Đ2; Đ2 mới nhất (`newExpiresAt` bằng `expiresAt` của khách) và dùng một mã giảm giá
   **When** ADMIN `POST /orders/:id/void {reason}` cho Đ2
   **Then** Đ2 thành `VOIDED`, có người void, thời điểm, lý do, vẫn giữ `receiptNo`
   **And** khách trở lại đúng `prevState` của Đ2 (`expiresAt`, `isTrial`, `currentPlanId`, `maxDevices`, `firstActivatedAt`); `usedCount` của mã giảm 1; có bản ghi audit gắn `customerId`

5. **Void bị từ chối** (R11; TCCN 2)
   **Given** khách ở TCCN 4 trước khi void; một đơn `PENDING`; một đơn hoàn tất mà sau đó Admin đã đặt hạn tùy chỉnh
   **When** ADMIN void Đ1, void đơn `PENDING`, void đơn hoàn tất kia; và STAFF void Đ2
   **Then** ba lần đầu nhận `409 VOID_NOT_LATEST`, không có gì đổi
   **And** STAFF nhận 403

6. **Void đơn kích hoạt của khách từng dùng thử** (R11; TCCN 2; Story 2.10)
   **Given** khách thử còn hạn tới 11/01 được kích hoạt bằng đơn 1 tháng (Story 2.10 TCCN 2)
   **When** ADMIN void đơn đó
   **Then** khách lại `isTrial` true, hạn 11/01 23:59:59, `firstActivatedAt` null, không có gói

7. **Chuyển người phụ trách** (R11; TCCN 3; FR-13)
   **Given** khách k1, k2 do nhân viên A tạo và phụ trách; nhân viên B đang hoạt động; nhân viên C đã bị tắt
   **When** ADMIN `POST /customers/transfer-owner {customerIds: [k1, k2], toStaffId: B}`, rồi chuyển k1 sang C
   **Then** k1, k2 có người phụ trách B, người tạo vẫn là A, mỗi khách một bản ghi audit; chuyển sang C bị từ chối, k1 không đổi
   **And** sau đó A mở k1 nhận 404, B mở được; Admin xóa A không còn bị `STAFF_HAS_CUSTOMERS` vì hai khách này; STAFF gọi route nhận 403

8. **Giao diện chỉ Admin** (R11; TCCN 4; UX 3.3, 3.5)
   **Given** ADMIN và STAFF lần lượt mở danh sách khách và chi tiết khách
   **When** ADMIN chọn nhiều dòng → "Chuyển người phụ trách", hoặc ⋯ → "Chuyển người phụ trách" ở chi tiết, chọn nhân viên đích
   **Then** khách được chuyển và bảng cập nhật
   **And** STAFF không thấy ô chọn nhiều dòng, "Đặt hạn tùy chỉnh", "Chuyển người phụ trách"

## Boundaries

- Nút [Void] trong tab Giao dịch: Story 2.12. Thống kê không tính đơn `VOIDED`: Story 6.3.
- Người nhận `ORDER_PENDING_LONG` sau khi chuyển người phụ trách: Story 5.1 (TCCN 5).
- Must not change: `createdById` của khách khi chuyển (PRD FR-13); hạn dùng chỉ đổi qua `setExpiry`, `void` ở story này (AGENTS.md quy tắc 3).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R11)
- epics — docs/planning/epics.md › Epic 2, Story 2.11 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.3 (chọn nhiều dòng), 3.5 (menu ⋯, modal Đặt hạn tùy chỉnh)
- architecture — docs/planning/architecture.md mục 6.1 (`endOfVnDay`), 6.4 (`void`, `setExpiry`, thứ tự khóa dòng), 7.1 (Khách, Đơn)
- prd — docs/planning/PRD.md mục 3, 5.2 (FR-13, FR-14), 5.5 (FR-47, FR-48)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 2.4)

## Notes

- Open question: nhân viên đích khi chuyển người phụ trách có được là tài khoản ADMIN không. Phương án: (a) chỉ tài khoản STAFF đang hoạt động, chưa xóa (đúng chữ FR-13 và tên `toStaffId`); (b) mọi tài khoản web admin đang hoạt động, kể cả ADMIN (để Admin nhận lại khách khi không còn nhân viên khác, gỡ chặn xóa nhân viên ở FR-14). Build không người giám sát làm theo (a).
- Assumption: `customerIds` có id không tồn tại hoặc khách đã xóa thì cả request bị từ chối (404), không khách nào đổi.
- `setExpiry` dùng `endOfVnDay` (Story 2.1), khóa dòng `Customer`; `void` khóa đơn rồi khách; `transfer-owner` chỉ khóa `Customer` (architecture 6.4). Giảm `usedCount` chỉ khi đơn có mã và `usedCount` > 0.
- Kiểm tra phạm vi của nhân viên đích và cả ba route chỉ ADMIN có dòng trong ma trận phạm vi (STAFF nhận 403).
- Audit: thêm `CUSTOMER_SET_EXPIRY`, `CUSTOMER_TRANSFER_OWNER`, `ORDER_VOID` cùng nhãn vào `packages/shared/src/audit-actions.ts`; mã lỗi `VOID_NOT_LATEST` vào `error-codes.ts`, `messages.vi.ts`.
- Kiểm tra thêm (risk high): chạy void song song với xác nhận một đơn khác của cùng khách nhiều vòng; kết quả cuối luôn khớp một thứ tự tuần tự (không mất lần gia hạn, không khôi phục sai). Ghi kết quả vào Dev Notes.
- Story 2.1: endOfVnDay (apps/api/src/common/time/vnTime.ts) chỉ nhận đúng YYYY-MM-DD và ném RangeError với chuỗi khác; validate expiryDate bằng Zod dạng ngày trước khi gọi. Hằng zone xuất tên VN_ZONE (architecture 6.1 còn ghi VN).
- Từ Story 2.5: `apps/admin/src/pages/customers/customer-actions.tsx` (`CustomerActions`, dùng chung cho đầu trang chi tiết và menu ⋯ của dòng danh sách) là chỗ thêm "Đặt hạn tùy chỉnh", "Chuyển người phụ trách" (chỉ ADMIN).
- Từ Story 2.9: `Order.prevState` = `{ expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt }` (ISO hoặc null) chụp lúc xác nhận; `DiscountCode.usedCount` đã +1 lúc xác nhận (void cần trả lại); `receiptNo` giữ nguyên khi void.
