---
id: 9
type: story
title: "Xác nhận đã thu & kích hoạt / gia hạn"
parent: epic-customers-orders-activation
covers: [R9]
after: [5, 7, 8, '1.9', '1.10']
refined: true
hitl: false
risk: high
---

# Xác nhận đã thu & kích hoạt / gia hạn

## Description

Là Nhân viên, tôi bấm một nút sau khi thấy tiền về để khách dùng được ngay: đơn hoàn tất, hạn mới theo FR-46, an toàn khi bấm song song, có ảnh biên lai khi cấu hình bắt buộc, chốt người được tính doanh số, và báo cho Admin khi nhân viên xác nhận. "Kích hoạt ngay" khi tạo khách và "Gia hạn nhanh" ở chi tiết khách dùng chung luồng tạo + xác nhận; Story 2.10 (dùng thử) và Story 2.11 (void dùng `prevState`) dựa vào luồng này.

## Requirements

1. **Xác nhận đơn gia hạn** (R9; TCCN 1, 9; FR-44, FR-46; architecture 6.4)
   **Given** khách còn hạn tới 10/01 23:59:59 giờ VN có đơn gia hạn `PENDING` 1 tháng, hôm nay 08/01
   **When** STAFF gửi `POST /orders/:id/confirm` (multipart: `amountReceived`, `paidAt`, `paymentMethod`)
   **Then** đơn `COMPLETED` có `prevExpiresAt` 10/01 23:59:59, `newExpiresAt` 10/02 23:59:59, `receiptNo` dạng `PT-YYYYMM-NNNN` (tháng giờ VN lúc xác nhận), `prevState` chụp khách trước khi đổi, `confirmedById`
   **And** khách có `expiresAt` 10/02 23:59:59, `isTrial` false, `currentPlanId` là gói của đơn; có bản ghi audit `ORDER_CONFIRM` gắn `customerId`

2. **Ảnh biên lai** (R9; TCCN 2; FR-44)
   **Given** `requireReceiptImage` đang bật
   **When** xác nhận không kèm ảnh; kèm ảnh WebP 1 MB; kèm ảnh lớn hơn 5 MB; kèm file văn bản đổi đuôi `.png`
   **Then** lần lượt nhận `422 RECEIPT_REQUIRED`; thành công; bị từ chối; bị từ chối
   **And** mỗi lần bị từ chối thì đơn vẫn `PENDING`, không còn file nào được lưu

3. **Hai lần xác nhận song song cùng đơn** (R9; TCCN 3; NFR-11)
   **Given** một đơn `PENDING`
   **When** hai request xác nhận đơn đó gửi cùng lúc (e2e)
   **Then** đúng một request thành công, request kia nhận `409 ORDER_NOT_PENDING`
   **And** hạn của khách chỉ cộng một lần, đơn có một `receiptNo`

4. **Hai đơn gia hạn song song của cùng khách** (R9; TCCN 4)
   **Given** khách có hai đơn gia hạn `PENDING`, mỗi đơn 1 tháng
   **When** xác nhận hai đơn cùng lúc
   **Then** cả hai thành công
   **And** hạn cuối của khách được cộng đủ 2 tháng, không mất lần nào

5. **Kích hoạt ngay và Gia hạn nhanh** (R9; TCCN 5; FR-21, FR-45; UX 3.4)
   **Given** Drawer Tạo khách chọn "Kích hoạt ngay" (thêm Số tiền thực nhận, Phương thức, ảnh biên lai), và nút "Gia hạn nhanh" ở chi tiết một khách
   **When** gửi mỗi form
   **Then** đơn được tạo và xác nhận trong một request (`POST /orders?confirm=true`); khách dùng được ngay và người dùng về trang chi tiết khách
   **And** nếu phần xác nhận lỗi (ví dụ thiếu ảnh khi bắt buộc) thì không còn đơn, khách mới hay file nào được tạo

6. **RenewModal** (R9; TCCN 6; UX 3.6, mục 1 nguyên tắc 1)
   **Given** khách còn hạn tới 10/01, người dùng bấm [Gia hạn]
   **When** chọn gói (hoặc tự nhập thời hạn), nhập mã giảm giá, chọn "Đã nhận tiền, gia hạn ngay"
   **Then** modal hiện khối tóm tắt Khách, Gói, Giảm, Thực thu, "Hạn hiện tại: 10/01/… → Hạn mới: 10/02/…" theo `POST /orders/quote`; nút chính ghi "Xác nhận đã thu 450.000 ₫ & gia hạn"
   **And** nút bị khóa khi đang gửi, bấm hai lần chỉ gửi một request; chọn "Tạo đơn chờ thanh toán" thì tạo đơn và mở Modal QR (Story 2.8)

7. **Không tự gia hạn** (R9; TCCN 7; FR-49)
   **Given** khách đã hết hạn và có một đơn `PENDING`
   **When** thời gian trôi qua mà không ai xác nhận
   **Then** không có job nào đổi `expiresAt` của khách hay trạng thái của đơn
   **And** khách vẫn `EXPIRED` (License API trả `EXPIRED`: kiểm tra ở Epic 3)

8. **Thông báo cho Admin** (R9; TCCN 8; FR-94)
   **Given** hai Admin đang hoạt động và một Admin đã bị tắt
   **When** STAFF xác nhận đơn Đ1, và ADMIN xác nhận đơn Đ2
   **Then** mỗi Admin đang hoạt động có đúng một bản ghi `Notification` loại `ORDER_COMPLETED_BY_STAFF` cho Đ1; Admin đã tắt không có
   **And** không có thông báo nào cho Đ2

9. **Người được tính doanh số và tỉ lệ hoa hồng** (R9; TCCN 9, 13; PRD mục 5.10)
   **Given** nhân viên A có tỉ lệ hoa hồng 10% tạo hai đơn Đ1, Đ2
   **When** A xác nhận Đ1; ADMIN xác nhận Đ2; sau đó Admin đổi tỉ lệ của A thành 15%
   **Then** Đ1 có `creditedToId` A, `commissionRate` 10; Đ2 có `creditedToId` A (người tạo đơn), `commissionRate` 10
   **And** đổi tỉ lệ sau đó không làm đổi hai đơn; trang Nhân viên tính Đ1, Đ2 vào doanh thu tháng của A

10. **Lỗi không để lại file** (R9; TCCN 10)
    **Given** đơn có mã giảm giá đã hết lượt
    **When** xác nhận kèm ảnh biên lai hợp lệ
    **Then** nhận lỗi, transaction rollback, đơn vẫn `PENDING`
    **And** thư mục lưu file không còn ảnh vừa gửi

11. **Số máy tối đa** (R9; TCCN 11; FR-44)
    **Given** khách đã được sửa tay lên 5 máy
    **When** xác nhận đơn gia hạn gói 2 máy, rồi đơn gia hạn gói 10 máy
    **Then** sau đơn đầu khách vẫn 5 máy
    **And** sau đơn sau khách có 10 máy

12. **Mã giảm giá lúc xác nhận** (R9; TCCN 12; FR-50)
    **Given** đơn Đ1 dùng mã đã bị tắt và đã qua ngày kết thúc sau khi tạo đơn; đơn Đ2 dùng mã đã hết lượt
    **When** xác nhận từng đơn
    **Then** Đ1 xác nhận được và `usedCount` của mã tăng 1
    **And** Đ2 nhận lỗi `DISCOUNT_EXHAUSTED`, vẫn `PENDING`

13. **Phạm vi** (R9; C1)
    **Given** nhân viên B và đơn chờ của khách A
    **When** B gọi `POST /orders/:id/confirm` và `POST /orders?confirm=true` cho khách A
    **Then** cả hai nhận 404, không có gì đổi
    **And** ma trận phạm vi có dòng cho hai route

## Boundaries

- Phát realtime thông báo (`notification:new`): Story 5.1, 5.2.
- License API trả `EXPIRED` khi hết hạn chưa xác nhận: Epic 3 (Story 3.3).
- Void đơn: Story 2.11. Phiếu thu PDF: Story 2.13. Nút xác nhận trong tab Giao dịch: Story 2.12. Chuyển khách thử sang trả phí: Story 2.10.
- Must not change: hạn dùng chỉ đổi qua `OrdersService.confirm` trong luồng này (AGENTS.md quy tắc 3); `creditedToId`, `commissionRate` không đổi sau khi xác nhận.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R9)
- epics — docs/planning/epics.md › Epic 2, Story 2.9 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 3.4, 3.5, 3.6, 3.7
- architecture — docs/planning/architecture.md mục 5 (`Order`, `Counter`, `Notification`), 6.1, 6.4 (`confirm`, thứ tự khóa dòng, ảnh biên lai), 7.1 (Đơn), 9, 10, 13
- prd — docs/planning/PRD.md mục 4 (H1, H2), 5.5 (FR-44, FR-45, FR-46, FR-49, FR-50), 5.9 (FR-94), 5.10, 6 (NFR-11)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.13, 2.5, 2.9)

## Notes

- Open question (PRD mục 8 câu 2, ghi ở Notes của initiative): ảnh biên lai có bắt buộc cho mọi đơn không. Phương án: (a) không bắt buộc, Admin bật bằng `license.requireReceiptImage` (đã có từ Story 1.9, mặc định false); (b) luôn bắt buộc. Build không người giám sát làm theo (a), mặc định của PRD.
- Open question: tạo khách chế độ "Kích hoạt ngay" gọi API thế nào. TCCN 5 nói "trong một request (`POST /orders?confirm=true`)", còn Story 2.7 đã đặt `POST /customers` với `activation`. Phương án: (a) `POST /customers` với `activation: "ACTIVATE_NOW"` (multipart khi có ảnh) tạo khách, đơn và xác nhận trong một transaction, dùng chung logic của `POST /orders?confirm=true`; (b) web admin gọi `POST /customers` rồi `POST /orders?confirm=true` (hai request, lỗi xác nhận để lại khách chưa kích hoạt). Build không người giám sát làm theo (a).
- Assumption: `dedupeKey` của thông báo là `ORDER_COMPLETED_BY_STAFF:{orderId}` (Notification có unique `(recipientId, dedupeKey)`; architecture mục 9 chưa định dạng cho loại này). Người nhận: `AdminUser` có `role` ADMIN, `isActive`, `deletedAt` null.
- `Counter` chưa có dòng của tháng mới: architecture 6.4 bước 7 ghi `UPDATE … RETURNING`, cần tạo dòng khi chưa có (ví dụ `INSERT … ON CONFLICT DO UPDATE … RETURNING`) trong cùng transaction.
- Khóa dòng theo thứ tự `Order` → `Customer` → `DiscountCode` → `Counter` bằng `$queryRaw` có tham số; sau khi khóa kiểm tra phạm vi bằng `CustomerScopeService.assertCanManage` (Story 2.2). `ORDER_NOT_PENDING` có từ Story 2.7.
- Ảnh biên lai: ghi qua `FileStorage` (`FILE_STORAGE`, `apps/api/src/modules/files/`) trước khi mở transaction, xóa khi transaction lỗi (architecture 6.4); khóa do server sinh, ví dụ `receipts/<uuid>.<ext>`. `detectImageType` (`modules/files/image-type.ts`) mới nhận PNG, JPEG: cần thêm WebP. Upload theo mẫu `FileInterceptor` bộ nhớ có `limits` của `POST /settings/company/logo` (`settings.controller.ts`, không cần `@types/multer`). Không commit ảnh (`UPLOAD_DIR`, AGENTS.md quy tắc 9).
- Cột `creditedToId` và index có từ Story 1.10 (migration `20261208120000_order_credited_to`); `StaffService.stats` tính đơn `COMPLETED` theo `creditedToId` và `paidAt` trong tháng giờ VN.
- Xác nhận một đơn chờ có sẵn (từ Modal QR, sau này từ tab Giao dịch) cũng phải hiện hạn trước → hạn sau và số tiền trước khi lưu (UX mục 1 nguyên tắc 1); hạn mới lấy từ server, không tự cộng ở web admin (Story 2.1 TCCN 3).
- Kiểm tra thêm (risk high): kiểm thử đột biến: bỏ `FOR UPDATE` trên `Order` thì test TCCN 3 đỏ, bỏ trên `Customer` thì test TCCN 4 đỏ; chạy hai test này nhiều vòng liên tiếp. Ghi kết quả vào Dev Notes.
- Từ Story 2.5: đầu trang chi tiết khách chưa có nút [Gia hạn]; đặt nút cạnh `<CustomerActions placement="header">` trong `apps/admin/src/pages/customers/customer-detail-page.tsx` (UX 3.5).
- Từ Story 2.7: dùng lại `OrdersService.createForCustomer(tx, customer, terms, user, fieldPrefix)` (tính tiền, mã chuyển khoản, audit `ORDER_CREATE`) và `pages/customers/order-terms-fields.tsx` (`OrderTermsFields`, prop `customerId` cho báo giá của khách có sẵn) cho RenewModal / Kích hoạt ngay; thêm `ACTIVATE_NOW` vào `CustomerActivation` (`packages/shared/src/schemas/customers.ts`) và nới refine `order` của `customerCreateSchema` (hiện chỉ nhận `order` khi `activation` là `PENDING`).
- Từ Story 2.8: QrModal ở apps/admin/src/components/qr-modal.tsx ({ orderId, onClose }; tự gọi GET /orders/:id/payment-info và GET /orders/:id/qr.png) chưa có nút [Xác nhận đã thu]: thêm nút đó vào footer của QrModal; RenewModal "Tạo đơn chờ thanh toán" mở QrModal với id đơn vừa tạo (mẫu: customer-create-drawer.tsx giữ state qrOrderId, render QrModal ngoài Drawer).
