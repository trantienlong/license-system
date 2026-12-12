---
id: 13
type: story
title: "Phiếu thu PDF"
parent: epic-customers-orders-activation
covers: [R13]
after: [9, 11, '1.9']
refined: true
hitl: false
risk: medium
---

# Phiếu thu PDF

## Description

Đơn hoàn tất in được phiếu thu PDF A5 tiếng Việt có dấu, số tiền bằng chữ; đơn đã void vẫn in được kèm dấu "ĐÃ HỦY". Story 2.12 đặt nút Phiếu thu PDF vào tab Giao dịch.

## Requirements

1. **Phiếu thu đơn hoàn tất** (R13; TCCN 1; FR-52)
   **Given** cấu hình công ty đã có tên, địa chỉ, điện thoại; đơn `COMPLETED` số phiếu `PT-202701-0001` của khách "Nguyễn Văn B" (KH000123), gói "1 tháng" giá 500.000 ₫, giảm 50.000 ₫, thực thu 450.000 ₫, chuyển khoản
   **When** người dùng trong phạm vi gọi `GET /orders/:id/receipt.pdf`
   **Then** nhận `200` `application/pdf`, một trang khổ A5 (419,53 × 595,28 pt)
   **And** nội dung có: thông tin công ty, số phiếu, khách (tên, mã), gói hoặc thời hạn tự nhập, thời hạn áp dụng (từ → đến), giá, giảm giá, thực thu bằng số và "Bốn trăm năm mươi nghìn đồng", phương thức "Chuyển khoản", người thu, ngày

2. **Tiếng Việt có dấu hiển thị đúng** (R13; TCCN 1; FR-52; architecture 6.6)
   **Given** PDF ở TCCN 1
   **When** test trích chữ từ PDF
   **Then** chữ trích ra khớp nguyên văn tên khách, tên công ty, số tiền bằng chữ có dấu
   **And** PDF nhúng font tiếng Việt (có font được nhúng, không dùng font chuẩn của PDF)

3. **Số tiền bằng chữ** (R13; TCCN 2; architecture 6.6, 13)
   **Given** hàm `toVietnameseWords`
   **When** unit test chạy các giá trị 0; 15; 21; 105; 450.000; 1.000.005; 2.500.000; 1.000.000.000 và các trường hợp "lẻ", "mốt", "lăm", "tư"
   **Then** kết quả đúng, ví dụ 0 → "Không đồng", 15 → "Mười lăm đồng", 21 → "Hai mươi mốt đồng", 105 → "Một trăm lẻ năm đồng", 450.000 → "Bốn trăm năm mươi nghìn đồng", 2.500.000 → "Hai triệu năm trăm nghìn đồng", 1.000.000.000 → "Một tỷ đồng", 24 → "Hai mươi tư đồng", 14 → "Mười bốn đồng", 11 → "Mười một đồng"
   **And** số âm, số lẻ hoặc không phải số nguyên an toàn bị từ chối (`RangeError`, như `formatVnd`)

4. **Đơn đã void** (R13; TCCN 3; FR-48)
   **Given** đơn hoàn tất đã bị Admin void (Story 2.11)
   **When** `GET /orders/:id/receipt.pdf`
   **Then** vẫn nhận PDF, cùng số phiếu cũ
   **And** chữ trích ra có "ĐÃ HỦY"; PDF của đơn chưa void không có chữ đó

5. **Đơn chưa hoàn tất bị từ chối** (R13; FR-52)
   **Given** một đơn `PENDING` và một đơn `CANCELLED`
   **When** gọi `GET /orders/:id/receipt.pdf` cho từng đơn
   **Then** nhận `409 ORDER_NOT_COMPLETED`, thông điệp tiếng Việt

6. **Phạm vi** (R13; C1; architecture 7.1)
   **Given** nhân viên A có khách K với đơn hoàn tất; nhân viên B
   **When** B gọi `GET /orders/:id/receipt.pdf` cho đơn của K, và gọi với id không tồn tại
   **Then** cả hai nhận 404 giống hệt nhau; ADMIN và A tải được
   **And** ma trận phạm vi có dòng cho endpoint này

## Boundaries

- Nút "Phiếu thu PDF" trong tab Giao dịch: Story 2.12.
- Gửi phiếu thu qua email cho khách: không có trong PRD.
- Must not change: `receiptNo` do Story 2.9 cấp, void giữ nguyên số (architecture 6.4).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R13)
- epics — docs/planning/epics.md › Epic 2, Story 2.13 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 3 (`pdfmake`), 4 (cây thư mục `receipts/`, `money/`), 6.4, 6.6, 7.1 (Đơn), 13
- prd — docs/planning/PRD.md mục 5.5 (FR-46, FR-48, FR-52), 5.15 (thông tin công ty)

## Notes

- Kiểm tra tay cho người dùng làm sau: mở phiếu thu bằng ít nhất hai trình xem PDF (ví dụ Chrome, Preview) và in thử một tờ A5; chữ có dấu, dấu "ĐÃ HỦY" và bố cục phải đúng. Ghi kết quả vào Dev Notes khi có; build không chờ bước này.
- Open question: ngày "từ" của thời hạn áp dụng. Đơn không lưu thời điểm xác nhận (`paidAt` là ngày nhận tiền người dùng nhập, FR-44). Phương án: (a) "từ" = ngày VN của `prevExpiresAt` nếu nó sau `paidAt`, ngược lại ngày VN của `paidAt` (không thêm cột; có thể lệch một vài ngày khi khách đã hết hạn và ngày nhận khác ngày xác nhận); (b) thêm cột `confirmedAt` ghi lúc xác nhận (migration, sửa `OrdersService.confirm` và architecture mục 5, 6.4 bước 8), "từ" = `base_date` FR-46 tính đúng; (c) in "Hạn trước → Hạn sau" như cột FR-51. Build không người giám sát làm theo (a). "Đến" luôn là ngày VN của `newExpiresAt`.
- Open question: cách đọc nhóm số rỗng ở giữa (1.000.005). Phương án: (a) "Một triệu không trăm lẻ năm đồng" (kiểu phiếu kế toán, đọc đủ "không trăm" cho mọi nhóm sau nhóm đầu); (b) "Một triệu lẻ năm đồng". Build không người giám sát làm theo (a); dùng "lẻ" (không dùng "linh") và "nghìn" (không dùng "ngàn") như architecture 6.6.
- Assumption: "người thu" là người xác nhận đơn (`confirmedById`, họ tên); "ngày" là ngày VN của `paidAt`; phương thức in "Chuyển khoản" / "Tiền mặt"; gói tự nhập in dạng "3 tháng".
- Assumption: thông tin công ty đọc từ Setting `company` (`name`, `address`, `phone`, `zalo`) của Story 1.9; có `logoKey` thì đọc logo qua `FileStorage` và đặt ở đầu phiếu (logo chỉ là PNG hoặc JPEG, `apps/api/src/modules/files/image-type.ts`, pdfmake đọc được cả hai). Cấu hình công ty trống thì vẫn in, bỏ dòng trống.
- `toVietnameseWords` đặt cạnh `formatVnd` trong `packages/shared/src/money.ts`, test trong `money.spec.ts` (tiền lệ Epic 1 đặt `formatVnd` ở shared thay vì `apps/api/src/common/money/` của architecture mục 4). Viết hoa chữ cái đầu, kết thúc bằng "đồng".
- Font: nhúng Roboto hoặc Be Vietnam Pro vào `apps/api/assets/fonts` kèm file giấy phép (Apache 2.0 / OFL). Đường dẫn font phải chạy được cả khi test (`ts-jest`) lẫn bản build `dist` (khai báo assets trong `nest-cli.json` hoặc tính từ thư mục gốc của app).
- Test trích chữ từ PDF cần một thư viện đọc PDF làm devDependency (ví dụ `pdfjs-dist` hoặc `pdf-parse`): ngoài architecture mục 3, ghi lý do vào Dev Notes.
- Mã lỗi `ORDER_NOT_COMPLETED` thêm vào `packages/shared/src/error-codes.ts` và `messages.vi.ts`. Tải PDF không đổi dữ liệu nên không ghi audit.
- Từ Story 2.9: đơn hoàn tất có `receiptNo` `PT-YYYYMM-NNNN` (tháng giờ VN, `Counter` key `receipt:YYYYMM`), `paidAt`, `paymentMethod` (`BANK_TRANSFER` / `CASH`, nhãn `PAYMENT_METHOD_LABELS`), `amountReceived`.
- Từ Story 2.11: đơn VOIDED giữ nguyên receiptNo và các cột đã thu (amountReceived, paidAt, paymentMethod); OrderItem có voidedAt, voidReason, voidedById để in dấu ĐÃ HỦY và lý do.
