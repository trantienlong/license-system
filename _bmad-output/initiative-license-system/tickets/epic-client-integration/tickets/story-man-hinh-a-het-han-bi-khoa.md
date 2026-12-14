---
id: 5
type: story
title: "Màn hình Đã hết hạn / Bị khóa"
parent: epic-client-integration
covers: [R5]
after: [3, '3.6']
refined: true
hitl: false
risk: medium
---

# Màn hình Đã hết hạn / Bị khóa

## Description

Khách hết hạn, chưa kích hoạt, bị khóa hoặc đã bị xóa thấy màn hình toàn cửa sổ đúng UX 4.5 thay cho màn hình chặn tạm của Story 4.3. Khách hết hạn hoặc chưa kích hoạt tự chuyển khoản bằng QR và nội dung "GH " + mã khách, rồi bấm "Tôi đã chuyển khoản, kiểm tra lại" để vào app ngay khi người bán đã xác nhận; khách bị khóa hoặc đã bị xóa chỉ thấy lý do và liên hệ. Story dựng khối thanh toán từ `GET /renewal-info` và đăng xuất mà Story 4.4 dùng lại.

## Requirements

1. **Đã hết hạn** (R5; TCCN 1; FR-84; UX 4.5; C5)
   **Given** khách `KH000123` hết hạn lúc 23:59:59 ngày 03/12/2026 giờ VN; `/renewal-info` có gói "1 tháng" 200.000 ₫ (mặc định khi gia hạn) và "3 tháng" 550.000 ₫, ngân hàng, người hỗ trợ "Lan" kèm SĐT, Zalo; máy đặt múi giờ UTC
   **When** gate trả `EXPIRED`
   **Then** màn hình toàn cửa sổ có tiêu đề "Tài khoản đã hết hạn", dòng "Hết hạn lúc 23:59 ngày 03/12/2026.", bảng giá hai gói (tên, giá dạng "200.000 ₫")
   **And** khối thanh toán có ảnh QR, Ngân hàng, STK [Sao chép], Chủ TK, Số tiền 200.000 ₫, Nội dung "GH KH000123" [Sao chép], câu "Sau khi chuyển khoản, người bán sẽ xác nhận và gia hạn cho bạn."; có người hỗ trợ (tên, SĐT, Zalo), nút [Tôi đã chuyển khoản, kiểm tra lại] và [Đăng xuất]

2. **Chưa kích hoạt** (R5; TCCN 1; UX 4.5)
   **Given** khách chưa từng kích hoạt
   **When** gate trả `PENDING_PAYMENT`
   **Then** tiêu đề "Tài khoản chưa được kích hoạt"; thay dòng "Hết hạn lúc…" bằng "Thanh toán theo thông tin dưới đây, người bán sẽ kích hoạt cho bạn."
   **And** vẫn có bảng giá, khối thanh toán, người hỗ trợ và hai nút như tiêu chí 1

3. **Bị khóa, đã xóa** (R5; TCCN 3; UX 4.5; architecture 8.5; Open question ở Notes)
   **Given** khách bị khóa với lý do "Chưa thanh toán"; khách khác đã bị xóa mềm
   **When** gate trả `LOCKED`; lần khác `DELETED`
   **Then** lần một tiêu đề "Tài khoản đang bị khóa" kèm lý do "Chưa thanh toán"; lần hai tiêu đề "Tài khoản không còn tồn tại"
   **And** cả hai không có bảng giá, khối thanh toán và nút "Tôi đã chuyển khoản, kiểm tra lại"; có liên hệ người hỗ trợ và nút [Đăng xuất]

4. **Kiểm tra lại sau khi chuyển khoản** (R5; TCCN 2; FR-84; Story 2.9)
   **Given** màn hình Đã hết hạn đang mở
   **When** bấm [Tôi đã chuyển khoản, kiểm tra lại] khi nhân viên chưa xác nhận; rồi nhân viên xác nhận đơn gia hạn trên web admin và khách bấm lại
   **Then** lần một nút ở trạng thái đang tải, gate chạy lại, màn hình giữ nguyên
   **And** lần hai app vào app chính ngay, không cần khởi động lại hay đăng nhập lại

5. **Sao chép** (R5; FR-84; UX 4.5)
   **Given** màn hình Đã hết hạn có khối thanh toán
   **When** bấm [Sao chép] cạnh STK, rồi cạnh Nội dung
   **Then** clipboard lần lượt chứa đúng số tài khoản và "GH KH000123", không thêm ký tự nào

6. **Thiếu cấu hình hoặc lỗi mạng** (R5; TCCN 1; Story 3.6 Open question, phương án (a))
   **Given** `/renewal-info` trả `bank` null; lần khác `bank` có nhưng `defaultPlanId`, `qrPngBase64`, `qrPayload` null; lần khác `/renewal-info` lỗi mạng
   **When** màn hình Đã hết hạn mở
   **Then** lần một không có khối thanh toán, vẫn có bảng giá và người hỗ trợ; lần hai có Ngân hàng, STK, Chủ TK, Nội dung nhưng không có ảnh QR và Số tiền
   **And** lần ba vẫn có tiêu đề, dòng hạn, nút [Tôi đã chuyển khoản, kiểm tra lại], [Đăng xuất] và câu "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." thay cho phần dữ liệu

7. **Không lối vào chức năng chính** (R5; TCCN 3; FR-84; A5)
   **Given** màn hình Đã hết hạn hoặc Bị khóa đang mở
   **When** thử mọi lối: điều hướng, phím tắt, tải lại cửa sổ, thoát rồi mở lại app
   **Then** không trang nào của app chính hiện ra
   **And** mở lại app vẫn qua gate và quay về màn hình này nếu trạng thái chưa đổi

8. **Đăng xuất** (R5; FR-74; architecture 7.2)
   **Given** màn hình Đã hết hạn (lần khác Bị khóa) đang mở
   **When** bấm [Đăng xuất]; lần khác bấm lúc mất mạng
   **Then** app gọi `POST /auth/logout`, xóa token, envelope, `lastServerTime` khỏi Keychain và về màn hình Đăng nhập
   **And** mở lại app thì vào thẳng Đăng nhập; mất mạng thì vẫn xóa dữ liệu cục bộ

## Boundaries

- Banner sắp hết hạn, Thông tin tài khoản, đổi mật khẩu thường: Story 4.4 (dùng lại khối thanh toán và đăng xuất của story này). Màn hình Bắt buộc cập nhật: Story 4.6.
- Gate, định tuyến, heartbeat, màn hình "Không kết nối được": Story 4.3. `/renewal-info`, logout ở server: Story 3.6. Xác nhận đơn: Story 2.9.
- Must not change: ảnh QR và chuỗi chuyển khoản do server sinh (Story 3.6, architecture 6.5); app hiện nguyên, không tự tạo QR hay nội dung.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 4, Story 4.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 4.1, 4.5
- architecture — docs/planning/architecture.md mục 6.5, 7.2, 8.1, 8.3, 8.5
- prd — docs/planning/PRD.md mục 5.7 (FR-70, 74), 5.8 (FR-84), 6 (NFR-04, NFR-05)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-tai-khoan-gia-han-meta-oi-mat-khau-ang-xuat-client.md, section Notes (Open question `/renewal-info` thiếu ngân hàng hoặc gói mặc định)

## Notes

- Nơi làm: repo src_code, nhánh riêng của Epic 4. Webview: màn hình và khối thanh toán dùng chung (ví dụ trong `apps/desktop/src/license/`), thay màn hình chặn tạm của Story 4.3; lõi Rust với phương án (b) của Story 4.2: lệnh `renewal_info`, `logout`.
- Open question: nút và nội dung trên màn hình `LOCKED` / `DELETED` (UX 4.5: "ẩn khối thanh toán, chỉ hiện lý do và liên hệ"; epics.md TCCN 3: "Bị khóa thì ẩn khối thanh toán"). Phương án: (a) ẩn bảng giá, khối thanh toán và nút "Tôi đã chuyển khoản, kiểm tra lại", giữ liên hệ và [Đăng xuất]; (b) chỉ ẩn khối thanh toán, giữ bảng giá và nút kiểm tra lại. Build không người giám sát làm theo (a); khách được mở khóa thì mở lại app để qua gate.
- Open question: bấm "kiểm tra lại" khi chưa được gia hạn (UX không có câu cho trường hợp này). Phương án: (a) giữ màn hình, tải lại dữ liệu, không thêm câu; (b) thêm một câu ngắn báo chưa thấy gia hạn. Build không người giám sát làm theo (a).
- Assumption: liên hệ lấy từ `support` của `/renewal-info`; gọi lỗi (ví dụ khách đã bị xóa) thì dùng `supportPhone`, `supportZalo` của `/meta`.
- Assumption: Số tiền là giá của gói `defaultPlanId` trong `plans`; ngày giờ hiện theo `Asia/Ho_Chi_Minh` bất kể múi giờ máy (C5); tiền dạng "200.000 ₫" (src_code chưa có hàm định dạng VND: thêm hàm nhỏ trong app, không kéo `packages/shared` sang).
- Assumption: ảnh QR hiện từ `qrPngBase64` dạng `data:` (CSP `img-src` của app đã cho phép `data:`).
- Assumption: màn hình không bắt đầu heartbeat (architecture 8.3: heartbeat chỉ chạy ở `ACTIVE` / `TRIAL`); gate chỉ chạy lại khi bấm nút hoặc mở lại app.
- Clipboard: Tauri 2 có thể cần plugin clipboard nếu `navigator.clipboard` không dùng được trong webview; thêm plugin thì ghi lý do vào Dev Notes.
- Cổng hoàn thành: trong src_code `scripts/test_all.sh` (ruff, pytest, tsc, vitest) và `cargo test` (với (b)); phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng `pnpm --filter desktop typecheck`, `pnpm --filter desktop test` và `cargo test` phải xanh; license-system chạy `pnpm lint && pnpm typecheck && pnpm test`.
- Kiểm thử thủ công cho người dùng (không chặn build): với app thật và API dev, quét QR trên màn hình bằng app ngân hàng thật (như Story 2.8 TCCN 4, Story 3.6), thấy đúng người nhận, số tiền, nội dung "GH KH…"; nhân viên xác nhận đơn rồi bấm "Tôi đã chuyển khoản, kiểm tra lại"; ghi kết quả.
- Từ Story 4.3: màn hình chặn là lớp phủ trong LicenseGate (app chính vẫn mount dưới, #root có inert); nút kiểm tra lại gọi lệnh license_gate (lõi bật heartbeat khi open); giữ #root inert khi phủ vì VideoTranslator bỏ qua kéo thả file theo #root[inert].
