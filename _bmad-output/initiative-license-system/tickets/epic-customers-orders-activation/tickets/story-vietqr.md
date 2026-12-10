---
id: 8
type: story
title: "VietQR"
parent: epic-customers-orders-activation
covers: [R8]
after: [7, '1.9']
refined: true
hitl: false
risk: high
---

# VietQR

## Description

Mỗi đơn chờ của Story 2.7 có ảnh VietQR đúng chuẩn NAPAS (người nhận, số tiền phải trả, nội dung là mã chuyển khoản) và Modal QR để sao chép, tải ảnh; trang Cấu hình bật khối xem trước QR mẫu (Story 1.9 TCCN 4). Dùng cấu hình ngân hàng và `vietqr/banks.json` của Story 1.9. Quét thử bằng app ngân hàng thật (TCCN 4) là việc người dùng làm sau, ghi ở Notes; build không chờ bước này.

## Requirements

1. **Chuỗi EMVCo** (R8; TCCN 1; architecture 6.5)
   **Given** BIN `970436`, một số tài khoản, số tiền 450000, nội dung `LIC7K2Q9M`
   **When** `VietQrService.buildPayload({bin, accountNo, amount, content})`
   **Then** chuỗi gồm các trường `00`=`01`, `01`=`12`, `38` (GUID `A000000727`, BIN, số tài khoản, `QRIBFTTA`), `53`=`704`, `54`=`450000`, `58`=`VN`, `62` (`08` = nội dung), `63` (CRC), đúng thứ tự, mỗi trường dạng ID(2) + LEN(2) + VALUE
   **And** chuỗi trùng khớp chuỗi mẫu đối chiếu đặt trong test (xem Notes)

2. **CRC-16/CCITT-FALSE** (R8; TCCN 1)
   **Given** vector đã biết `123456789`
   **When** tính CRC
   **Then** nhận `29B1` (4 ký tự hex HOA)
   **And** trường `63` của chuỗi ở TCCN 1 là CRC của toàn chuỗi kèm `6304`

3. **Ảnh QR của đơn** (R8; TCCN 2; FR-42)
   **Given** ngân hàng đã cấu hình, đơn `PENDING` trong phạm vi
   **When** `GET /orders/:id/qr.png`
   **Then** nhận `image/png`; giải mã ảnh ra đúng chuỗi `buildPayload` với `amountDue` và `transferCode` của đơn
   **And** chưa cấu hình ngân hàng thì nhận `409 BANK_NOT_CONFIGURED`

4. **Modal QR** (R8; TCCN 3; UX 3.7, 3.4)
   **Given** người dùng vừa tạo khách ở chế độ "Chờ thanh toán", hoặc mở QR của một đơn chờ
   **When** Modal QR mở
   **Then** có ảnh VietQR 280px, Ngân hàng, Số tài khoản [sao chép], Chủ tài khoản, Số tiền [sao chép], Nội dung (mã chuyển khoản) [sao chép], nút [Tải ảnh QR]
   **And** mỗi nút sao chép đưa đúng giá trị vào clipboard; [Tải ảnh QR] tải file PNG của đơn

5. **Xem trước QR mẫu ở trang Cấu hình** (R8; Story 1.9 TCCN 4; UX 3.12)
   **Given** ADMIN ở Card Ngân hàng của trang Cấu hình
   **When** chọn một ngân hàng và nhập số tài khoản
   **Then** khối xem trước hiện ảnh QR mẫu của ngân hàng, số tài khoản đó
   **And** khi chưa đủ ngân hàng và số tài khoản thì khối không hiện ảnh lỗi

6. **Phạm vi** (R8; C1)
   **Given** nhân viên B và đơn chờ của khách A
   **When** B gọi `GET /orders/:id/qr.png`
   **Then** nhận 404
   **And** ma trận phạm vi có dòng cho route này (và route xem trước QR mẫu nếu thêm, STAFF nhận 403)

## Boundaries

- Nút [Xác nhận đã thu] trong Modal QR: Story 2.9.
- QR gia hạn trong phần mềm (`GET /renewal-info`, nội dung `"GH " + code`): Story 3.6.
- Must not change: các trường và hành vi khác của trang Cấu hình (Story 1.9), danh sách `GET /banks`.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R8)
- epics — docs/planning/epics.md › Epic 2, Story 2.8; Epic 1, Story 1.9 TCCN 4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.4 (bước 3), 3.7, 3.12 (Cấu hình)
- architecture — docs/planning/architecture.md mục 2 (ADR-11), 3, 6.5, 7.1 (Đơn, Cấu hình), 13
- prd — docs/planning/PRD.md mục 5.5 (FR-42)

## Notes

- Kiểm tra thủ công cho người dùng làm sau (TCCN 4, "bắt buộc" theo epics.md; không chặn build): tạo một đơn thử với tài khoản ngân hàng thật, quét ảnh QR bằng ít nhất 2 app ngân hàng khác nhau, so người nhận, số tiền, nội dung; ghi tên app, ngày, kết quả vào Dev Notes của plan story này. Epic chỉ đóng khi đã có kết quả này (Done when của epic).
- Open question: trang Cấu hình xem trước QR mẫu bằng cách nào; architecture 7.1 chưa có endpoint. Phương án: (a) endpoint ADMIN mới trả PNG từ BIN và số tài khoản đang nhập (chưa lưu), số tiền và nội dung mẫu, thêm dòng vào architecture 7.1; (b) chỉ xem trước cấu hình ngân hàng đã lưu; (c) để khối ẩn và ghi lại cho PO. Build không người giám sát làm theo (a).
- Chuỗi mẫu đối chiếu (TCCN 1, architecture 6.5 "so sánh với một thư viện VietQR có sẵn"): lấy một chuỗi VietQR do công cụ hoặc thư viện có sẵn sinh cho cùng BIN, số tài khoản, số tiền, nội dung; ghi nguồn vào Dev Notes. Không gọi dịch vụ ngoài lúc chạy (ADR-11).
- Assumption: "chưa cấu hình ngân hàng" là `bank.bin` hoặc `bank.accountNo` rỗng (mặc định của Setting `bank`, `apps/api/src/modules/settings/defaults.ts`).
- Thư viện: `qrcode` có trong architecture mục 3 (`qrcode.toBuffer(payload, { width: 560, margin: 2 })`). Giải mã PNG trong test (ví dụ `jsqr` + `pngjs`, devDependency) nằm ngoài danh sách: ghi lý do vào Dev Notes và dòng bảng phiên bản.
- `VietQrService` đặt ở `apps/api/src/modules/vietqr/` cạnh `banks.json`, `banks.ts` (Story 1.9; tên ngân hàng đã chuẩn hóa NFC). Khối xem trước đang ẩn ở `apps/admin/src/pages/settings/bank-card.tsx`.
- Kiểm tra thêm (risk high): kiểm thử đột biến: đổi thứ tự trường, đổi init CRC hoặc bỏ `6304` khỏi phần tính CRC thì test TCCN 1, 2 đỏ.
- Từ Story 2.5: Drawer Tạo khách chuyển về trang chi tiết sau khi tạo (apps/admin/src/pages/customers/customer-create-drawer.tsx, onSuccess của create.mutate); khi có Modal QR, đổi riêng trường hợp "Chờ thanh toán" sang mở Modal QR của đơn (UX 3.4 bước 3).
- Từ Story 2.7: `POST /customers` với `activation: "PENDING"` trả đơn chờ vừa tạo trong `order` (`CustomerCreateResult`); đổi `navigate` trong `onSuccess` của `customer-create-drawer.tsx` sang mở Modal QR với `created.order`.
