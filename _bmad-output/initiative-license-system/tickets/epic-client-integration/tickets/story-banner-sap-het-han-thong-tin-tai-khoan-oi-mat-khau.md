---
id: 4
type: story
title: "Banner sắp hết hạn, Thông tin tài khoản, Đổi mật khẩu"
parent: epic-client-integration
covers: [R4]
after: [2, 3, 5, '3.6']
refined: true
hitl: false
risk: low
---

# Banner sắp hết hạn, Thông tin tài khoản, Đổi mật khẩu

## Description

Khách còn ≤ `warn_days` ngày thấy banner cam nhắc gia hạn trên app chính, xem được thông tin tài khoản của mình (gói, hạn dùng, thiết bị, người hỗ trợ, 5 lần gia hạn gần nhất) và tự đổi mật khẩu. Nút Gia hạn mở khối thanh toán và nút Đăng xuất dùng lại phần của Story 4.5; màn hình đổi mật khẩu thêm chế độ thường vào màn hình của Story 4.2.

## Requirements

1. **Banner sắp hết hạn** (R4; TCCN 1; FR-82; UX 4.3; C5)
   **Given** gate trả `ACTIVE` với `warn` true, `daysLeft` 2, `expiresAt` 2026-12-05T16:59:59Z
   **When** app chính mở
   **Then** trên cùng có thanh màu cam "⚠ Tài khoản còn 2 ngày (hết hạn 05/12/2026). [Gia hạn ngay] [×]"
   **And** `warn` false thì không có banner; `TRIAL` với `warn` true cũng có banner

2. **Đóng và hiện lại** (R4; TCCN 1; FR-82)
   **Given** banner đang hiện
   **When** bấm [×] rồi dùng tiếp qua vài heartbeat; sau đó thoát và mở lại app
   **Then** banner ẩn suốt lần chạy đó
   **And** lần mở sau banner hiện lại nếu `warn` vẫn true

3. **Gia hạn khi còn hạn** (R4; FR-82, FR-83; Open question ở Notes)
   **Given** app chính đang mở với tài khoản còn hạn
   **When** bấm [Gia hạn ngay] trên banner; lần khác bấm [Gia hạn] trên màn hình Thông tin tài khoản
   **Then** mở khung gia hạn có bảng giá, khối thanh toán (QR, ngân hàng, nội dung "GH " + mã khách) và người hỗ trợ như Story 4.5
   **And** đóng khung thì quay lại đúng chỗ cũ trong app chính

4. **Thông tin tài khoản** (R4; TCCN 2; FR-69, FR-83; UX 4.4)
   **Given** `GET /account` của khách `KH000123`: gói "1 tháng", kích hoạt 01/11/2026, hết hạn 05/12/2026 23:59:59 giờ VN, còn 2 ngày, `ACTIVE`, thiết bị 1 / 2 tên "MacBook của Lan", người hỗ trợ có tên, SĐT, Zalo, 5 đơn gia hạn gần nhất
   **When** mở màn hình Thông tin tài khoản
   **Then** thẻ hiện Họ tên, Mã khách, Tên đăng nhập, Gói, Kích hoạt từ 01/11/2026, Hết hạn 05/12/2026 (màu cam), Còn lại 2 ngày, Thiết bị 1/2 (MacBook của Lan), Người hỗ trợ (tên, SĐT, Zalo)
   **And** bảng "Gia hạn gần đây" có 5 dòng; có nút [Gia hạn], [Đổi mật khẩu], [Đăng xuất]

5. **Màu hạn dùng** (R4; TCCN 2; UX mục 1)
   **Given** tài khoản còn 30 ngày; còn 5 ngày; còn 2 ngày với `warn` true; dùng thử còn 10 ngày; dùng thử còn 1 ngày với `warn` true
   **When** mở màn hình Thông tin tài khoản
   **Then** ô Hết hạn lần lượt màu xanh lá, vàng, cam, xanh dương, cam

6. **Đổi mật khẩu thường** (R4; TCCN 3; FR-73; UX 4.8; Story 3.6 TCCN 4)
   **Given** màn hình Thông tin tài khoản, tài khoản không bị buộc đổi mật khẩu
   **When** bấm [Đổi mật khẩu]; gửi với mật khẩu hiện tại sai; rồi mật khẩu mới 7 ký tự; rồi hai ô mật khẩu mới không khớp; rồi đúng hết
   **Then** màn hình có ô "Mật khẩu hiện tại", "Mật khẩu mới" (≥ 8 ký tự), "Nhập lại mật khẩu mới" và quay lại được Thông tin tài khoản
   **And** sai mật khẩu hiện tại hiện "Mật khẩu hiện tại không đúng."; hai lỗi kiểm ở app báo tại ô, không gọi server; đúng hết thì server trả 204, app về Thông tin tài khoản và phiên hiện tại vẫn dùng được

7. **Đăng xuất** (R4; FR-74, FR-83)
   **Given** màn hình Thông tin tài khoản
   **When** bấm [Đăng xuất]
   **Then** phiên kết thúc ở server, token, envelope, `lastServerTime` bị xóa khỏi Keychain, app về màn hình Đăng nhập (cùng hành vi Story 4.5 tiêu chí 8)

8. **Tải thông tin lỗi** (R4; UX 4.2, 5)
   **Given** app chính đang chạy offline (nhãn "Đang offline")
   **When** mở Thông tin tài khoản
   **Then** hiện câu "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." thay cho dữ liệu
   **And** app chính vẫn dùng được

## Boundaries

- Khối thanh toán và đăng xuất: Story 4.5 (dùng lại, không viết lại). Đổi mật khẩu bắt buộc: Story 4.2. Gợi ý cập nhật, hộp thông báo: Story 4.6.
- `GET /account`, `POST /auth/change-password` ở server: Story 3.6.
- Must not change: banner không che hay chặn chức năng chính; màn hình đổi mật khẩu bắt buộc của Story 4.2 giữ nguyên hành vi (không ô mật khẩu hiện tại, không thoát được).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 4, Story 4.4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 4.3, 4.4, 4.8, 5
- architecture — docs/planning/architecture.md mục 7.2, 8.1, 8.5
- prd — docs/planning/PRD.md mục 5.7 (FR-69, 73, 74), 5.8 (FR-82, 83), 6 (NFR-04, NFR-05)

## Notes

- Nơi làm: repo src_code, nhánh riêng của Epic 4. Webview: khung app chính `apps/desktop/src/App.tsx` (banner ở đầu vùng nội dung, lối vào Thông tin tài khoản), màn hình Thông tin tài khoản, chế độ thường của màn hình Đổi mật khẩu; lõi Rust với phương án (b) của Story 4.2: lệnh `account`, `change_password`.
- Open question: lối vào màn hình Thông tin tài khoản (UX 4.4 không ghi). Phương án: (a) mục "Tài khoản" ở chân thanh điều hướng trái, cạnh nút chọn ngôn ngữ; (b) mục mới trong danh sách điều hướng chính. Build không người giám sát làm theo (a).
- Open question: "Gia hạn ngay" (FR-82: "mở màn hình gia hạn") và nút [Gia hạn] (UX 4.4) mở gì khi tài khoản còn hạn; UX chỉ vẽ màn hình gia hạn cho khách đã hết hạn (4.5). Phương án: (a) khung đóng được có bảng giá, khối thanh toán, người hỗ trợ của Story 4.5; (b) mở màn hình Thông tin tài khoản. Build không người giám sát làm theo (a).
- Assumption: bảng "Gia hạn gần đây" có cột ngày thu tiền, gói, số tiền theo dữ liệu `GET /account` (Story 3.6).
- Assumption: banner theo envelope mới nhất: heartbeat làm `warn` thành true thì banner hiện, trừ khi đã bị đóng trong lần chạy đó; trạng thái "đã đóng" chỉ giữ trong bộ nhớ.
- Assumption: màu ô Hết hạn theo UX mục 1, dùng `warn` của envelope cho mức cam (app không biết `warnDays`): đỏ khi hết hạn hoặc bị khóa, cam khi `warn`, vàng khi còn ≤ 7 ngày, xanh lá khi còn > 7 ngày, xanh dương khi dùng thử chưa tới mức cam.
- Assumption: thông điệp `INVALID_CURRENT_PASSWORD` lấy theo mã như các lỗi khác (Assumption ở Story 4.2), câu "Mật khẩu hiện tại không đúng." khớp `packages/shared/src/messages.vi.ts`.
- Cổng hoàn thành: trong src_code `scripts/test_all.sh` (ruff, pytest, tsc, vitest) và `cargo test` (với (b)); phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng `pnpm --filter desktop typecheck`, `pnpm --filter desktop test` và `cargo test` phải xanh; license-system chạy `pnpm lint && pnpm typecheck && pnpm test`.
- Kiểm thử thủ công cho người dùng (không chặn build): với app thật và API dev, đặt hạn còn 2 ngày trên web admin (Story 2.11) và xem banner, đóng rồi mở lại app; đổi mật khẩu rồi đăng nhập lại bằng mật khẩu mới; ghi kết quả.
- Từ Story 4.5 (src_code): khối thanh toán dùng lại được ở apps/desktop/src/license-gate/RenewalBlocks.tsx (PriceTable, PaymentBlock, SupportContact, CopyButton), dữ liệu qua licenseRenewalInfo() (lệnh license_renewal_info, 401 lõi tự xóa phiên và phát loginRequired); đăng xuất qua licenseLogout() (lệnh license_logout: lõi xóa phiên, phát loginRequired rồi mới gọi POST /auth/logout) — khi gọi từ app chính đang mở, LicenseGate tự về Đăng nhập nhờ sự kiện; format.ts có formatVnd, vnDateTime (giờ VN).
