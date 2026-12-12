---
id: 12
type: story
title: "Lịch sử giao dịch và danh sách đơn"
parent: epic-customers-orders-activation
covers: [R12]
after: [5, 7, 8, 9, 11, 13]
refined: true
hitl: false
risk: medium
---

# Lịch sử giao dịch và danh sách đơn

## Description

Người dùng xem lịch sử giao dịch của từng khách ở tab Giao dịch và mọi đơn trong phạm vi ở trang Đơn hàng, với bộ lọc và nút theo trạng thái. Nút gọi QR (2.8), xác nhận (2.9), void (2.11), phiếu thu (2.13).

## Requirements

1. **Tab Giao dịch đủ cột** (R12; TCCN 1; FR-51; UX 3.5)
   **Given** khách có bốn đơn: `PENDING`, `COMPLETED` (có mã giảm giá, có ảnh biên lai), `CANCELLED`, `VOIDED`
   **When** người dùng trong phạm vi mở tab Giao dịch (`GET /customers/:id/orders`)
   **Then** bảng hiện đủ bốn đơn, mới nhất trước, mỗi dòng có: ngày, loại, gói / thời hạn, giá gốc, giảm giá, thực thu, mã chuyển khoản, người tạo đơn, người xác nhận, hạn trước → hạn sau, ảnh biên lai, trạng thái
   **And** phản hồi có dạng `{ items, total, page, pageSize }`; tiền hiện bằng `formatVnd`, ngày giờ theo giờ VN

2. **Nút theo trạng thái** (R12; TCCN 1; UX 3.5)
   **Given** bảng ở TCCN 1, lần lượt với ADMIN và STAFF
   **When** xem cột thao tác
   **Then** đơn `PENDING` có [QR], [Xác nhận đã thu], [Hủy]; đơn `COMPLETED` có [Phiếu thu PDF], [Void] (chỉ ADMIN thấy); đơn `VOIDED` có [Phiếu thu PDF]; đơn có ảnh biên lai có [Xem ảnh biên lai]; đơn `CANCELLED` không có nút
   **And** mỗi nút mở đúng luồng: Modal QR (Story 2.8), xác nhận có khối tóm tắt (Story 2.9), hủy (Story 2.7), tải PDF (Story 2.13), void có ô Lý do bắt buộc (Story 2.11); làm xong thì bảng và đầu trang khách cập nhật

3. **Lọc danh sách đơn** (R12; TCCN 2; FR-53)
   **Given** các đơn khác trạng thái, gói, người tạo; một đơn tạo lúc 09/01 23:30 giờ VN và một đơn lúc 10/01 00:30 giờ VN
   **When** ADMIN gọi `GET /orders` với `status`, khoảng ngày `from`/`to` (`YYYY-MM-DD`) theo `createdAt` hoặc `paidAt`, `planId`, người tạo
   **Then** chỉ các đơn khớp mọi bộ lọc được trả về, có phân trang
   **And** lọc ngày 09/01 trả đơn 23:30 mà không trả đơn 00:30 hôm sau (test chạy với `TZ=UTC`)

4. **Phạm vi danh sách đơn** (R12; TCCN 2; FR-53; C1)
   **Given** nhân viên A có khách K1, nhân viên B có khách K2, mỗi khách có đơn
   **When** A gọi `GET /orders` (kể cả khi gửi bộ lọc người tạo là B), và B gọi `GET /customers/:id/orders` với K1
   **Then** A chỉ thấy đơn của khách mình phụ trách; ADMIN thấy mọi đơn
   **And** B nhận 404

5. **Trang Đơn hàng** (R12; TCCN 2; UX 3.8, 5)
   **Given** người dùng mở menu "Đơn hàng"
   **When** trang `/orders` tải xong
   **Then** bảng có cột Mã CK · Khách · Loại · Gói / thời hạn · Thực thu · Trạng thái · Người tạo · Người xác nhận · Ngày, với bộ lọc trạng thái, khoảng ngày (chọn theo ngày tạo hoặc ngày thu), gói; ADMIN có thêm lọc người tạo
   **And** bấm tên khách mở chi tiết khách; bảng rỗng có câu dẫn, đang tải có Skeleton (UX mục 5)

6. **Ảnh biên lai trong phạm vi** (R12; TCCN 3; FR-51)
   **Given** đơn hoàn tất có ảnh biên lai của khách do A phụ trách
   **When** ADMIN, A, rồi B gọi `GET /orders/:id/receipt-image`
   **Then** ADMIN và A nhận ảnh với đúng `Content-Type`
   **And** B nhận 404 giống hệt id không tồn tại; ma trận phạm vi có dòng cho `GET /customers/:id/orders`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/receipt-image`

## Boundaries

- Xuất Excel danh sách đơn (`?format=xlsx`): Story 6.1.
- Logic xác nhận, hủy, void, QR, phiếu thu: các Story 2.7, 2.8, 2.9, 2.11, 2.13; story này chỉ gọi lại.
- Doanh thu và hoa hồng theo nhân viên: Epic 6.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R12)
- epics — docs/planning/epics.md › Epic 2, Story 2.12 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.5, 3.7, 3.8, 5
- architecture — docs/planning/architecture.md mục 5 (`Order`), 6.1, 6.3, 7, 7.1 (Khách, Đơn)
- prd — docs/planning/PRD.md mục 5.5 (FR-51, FR-53)

## Notes

- Decision 2026-12-09: Story 2.13 làm trước Story 2.12 vì TCCN 1 cần nút Phiếu thu PDF (xem Notes của epic).
- Assumption: đơn `VOIDED` vẫn có nút [Phiếu thu PDF] (Story 2.13 TCCN 3 in dấu "ĐÃ HỦY"). Nút [Void] hiện với ADMIN trên mọi đơn `COMPLETED`; đơn không phải mới nhất thì server trả `409 VOID_NOT_LATEST` và giao diện hiện thông điệp đó.
- Assumption: bộ lọc người tạo (`createdById`) bị bỏ qua với STAFF, như `staffId` ở thống kê (architecture 7.1); khoảng ngày tính trọn ngày giờ VN (`from` 00:00:00 tới `to` 23:59:59, dùng hàm của Story 2.1), mặc định theo `createdAt`.
- `GET /orders/:id` có trong architecture 7.1 nhưng không có trong tiêu chí của story nào: thêm ở story này nếu chưa có (cùng dữ liệu một dòng, phạm vi như trên).
- Ảnh biên lai đọc qua `FileStorage` theo `receiptImageKey` (Story 2.9); đơn không có ảnh trả 404. Gửi kèm `Cache-Control: private, no-store` vì ảnh là dữ liệu khách.
- Route `/orders` đang là trang giữ chỗ (`apps/admin/src/navigation.ts`, `PlaceholderPage`): thay bằng trang thật trong `apps/admin/src/pages/orders/`. Hook TanStack Query trong `apps/admin/src/api/` (ví dụ `useOrders`, `useCustomerOrders`); nút gọi lại hook và component của các story trước, không viết lại.
- Từ Story 2.5: tab Giao dịch của trang chi tiết khách đang là khung (`Empty`, không gọi API) trong `PLACEHOLDER_TABS` của `apps/admin/src/pages/customers/customer-detail-page.tsx`; thay bằng bảng đơn.
- Từ Story 2.7: admin chưa có `cancelOrder` / `useCancelOrder`; API `POST /api/admin/orders/:id/cancel` trả `OrderItem` (200), đơn không còn chờ thì 409 `ORDER_NOT_PENDING`, đơn ngoài phạm vi hoặc id sai dạng thì 404.
- Từ Story 2.8: nút [QR] của đơn chờ (tab Giao dịch, trang Đơn hàng) mở QrModal (apps/admin/src/components/qr-modal.tsx) với orderId của dòng; QrModal tự tải payment-info và ảnh qr.png, đơn không còn chờ thì hiện lỗi 409 ORDER_NOT_PENDING.
- Từ Story 2.9: dùng `OrderConfirmModal` `{ orderId, onClose, onConfirmed? }` (`components/order-confirm-modal.tsx`) cho nút [Xác nhận đã thu]; `OrderItem` đã có trường xác nhận (`amountReceived`, `paymentMethod`, `paidAt`, `receiptNo`, `prevExpiresAt`, `newExpiresAt`, `confirmedById`, `creditedToId`, `commissionRate`); ảnh biên lai ở `Order.receiptImageKey` = `receipts/<uuid>.<png|jpg|webp>` trong `FileStorage`.
- Từ review Story 2.9: OrderItem (shared) có creditedToId và commissionRate của người được tính doanh số. Khi liệt kê đơn theo khách cho STAFF (khách đã chuyển người phụ trách), ẩn hai trường này nếu creditedToId khác người gọi (FR-106: nhân viên chỉ xem doanh số, hoa hồng của mình).
- Từ Story 2.11: route POST /orders/:id/void {reason} đã có (chỉ ADMIN, STAFF nhận 403; trả OrderItem VOIDED). OrderItem có thêm voidedById, voidedAt, voidReason (null khi chưa void). Đơn không hoàn tất hoặc không phải đơn hoàn tất mới nhất của khách (newExpiresAt khác hạn hiện tại) trả 409 VOID_NOT_LATEST. Nút [Void] chỉ hiện cho ADMIN; admin chưa có hook gọi void (thêm vào apps/admin/src/api/orders.ts, body qua orderVoidSchema của shared).
- Từ Story 2.13: route GET /orders/:id/receipt.pdf cần header Bearer nên nút Phiếu thu PDF tải bằng axios responseType 'blob' (hook trong api/) rồi mở / lưu file, không dùng <a href>; chỉ hiện nút cho đơn COMPLETED và VOIDED; đơn khác API trả 409 ORDER_NOT_COMPLETED; tên file là số phiếu thu PT-….pdf (Content-Disposition inline).
