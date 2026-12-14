---
id: 6
type: story
title: "Bắt buộc cập nhật và hộp thông báo"
parent: epic-client-integration
covers: [R6]
after: [3, 4, '3.4', '3.5']
refined: true
hitl: false
risk: medium
---

# Bắt buộc cập nhật và hộp thông báo

## Description

App cũ hơn bản tối thiểu bị chặn ở màn hình Bắt buộc cập nhật (UX 4.6) thay cho màn hình chặn tạm của Story 4.3, còn khi chỉ có bản mới thì khách thấy gợi ý nhẹ không chặn app. Thông báo Admin và nhân viên gửi xuống phần mềm (Story 3.5) hiện lần lượt khi khách vào app và không lặp lại sau khi đã xem.

## Requirements

1. **Bắt buộc cập nhật** (R6; TCCN 1; FR-85; UX 4.6; Story 3.4; Open question ở Notes)
   **Given** app phiên bản 1.1.9; server có bản tối thiểu 1.2.0, bản mới nhất 1.4.0 kèm ghi chú phát hành nhiều dòng và link tải `https://…`
   **When** mở app và gate trả `UPDATE_REQUIRED` kèm khối `update`
   **Then** màn hình toàn cửa sổ có câu "Đã có phiên bản mới 1.4.0. Phiên bản 1.1.9 không còn được hỗ trợ.", dòng "Phiên bản tối thiểu: 1.2.0", ghi chú phát hành giữ xuống dòng, nút [Tải bản mới]
   **And** không có nút bỏ qua hay lối vào app chính; [Tải bản mới] mở link tải trong trình duyệt mặc định của máy

2. **Gợi ý cập nhật** (R6; TCCN 1; FR-71; UX 4.6)
   **Given** app 1.3.0; bản tối thiểu 1.2.0, mới nhất 1.4.0 (envelope `ACTIVE`, `update.available` true, `update.required` false)
   **When** app chính mở
   **Then** dưới thanh trên cùng có dòng nhỏ "Đã có phiên bản 1.4.0. [Tải về] [×]" và app dùng bình thường
   **And** [×] ẩn dòng này trong lần chạy đó, lần mở sau hiện lại; `update.available` false thì không có dòng này

3. **Thông báo chưa xem** (R6; TCCN 2; FR-86; UX 4.7; Story 3.5)
   **Given** envelope `ACTIVE` có ba thông báo A (Thông tin), B (Cảnh báo), C (Thông tin) theo thứ tự đó, trong đó A đã xem ở lần trước
   **When** vào app chính
   **Then** hiện modal B rồi C, lần lượt từng cái: tiêu đề, nội dung giữ xuống dòng, màu cam cho Cảnh báo, xanh cho Thông tin, nút [Đã hiểu]
   **And** bấm [Đã hiểu] lưu id vào máy rồi hiện cái kế tiếp; mở lại app thì không hiện lại A, B, C

4. **Chỉ hiện khi vào app chính** (R6; TCCN 2; FR-86; architecture 8.3)
   **Given** envelope có thông báo chưa xem và trạng thái `EXPIRED`, `LOCKED` hoặc `UPDATE_REQUIRED`
   **When** gate chạy
   **Then** không hiện modal thông báo nào
   **And** các thông báo đó hiện ở lần vào app chính kế tiếp (sau khi gia hạn, mở khóa hay cập nhật)

5. **Lưu theo khách, nội dung an toàn** (R6; TCCN 2; FR-86; lưu theo khách dựa trên Assumption ở Notes)
   **Given** hai khách dùng chung một máy, khách 1 đã xem thông báo X; nội dung của thông báo Y có thẻ HTML và `<script>`
   **When** khách 2 đăng nhập và nhận X, Y
   **Then** khách 2 vẫn thấy X
   **And** nội dung Y hiện nguyên văn bản, không có thẻ nào được dựng hay chạy

## Boundaries

- Soạn thông báo, quản lý phiên bản app trên web admin: Story 3.4, 3.5. Phát hành bản cài, ký và notarize app macOS, tự cập nhật trong app: ngoài phạm vi (link tải do Admin nhập).
- Banner sắp hết hạn: Story 4.4; dòng gợi ý cập nhật nằm dưới thanh trên cùng, không che banner.
- Must not change: thứ tự trạng thái do server quyết (`EXPIRED` trước `UPDATE_REQUIRED`, architecture 8.1); app không tự so phiên bản để chặn.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 4, Story 4.6 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 4.1, 4.6, 4.7
- architecture — docs/planning/architecture.md mục 8.1, 8.3
- prd — docs/planning/PRD.md mục 5.7 (FR-71, 72), 5.8 (FR-85, 86), 5.11 (FR-110, 111), 5.12 (FR-115)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-thong-bao-tu-admin-xuong-phan-mem.md, section Notes (thứ tự thông báo), Requirements 1, 5 (nội dung giữ xuống dòng)

## Notes

- Nơi làm: repo src_code, nhánh riêng của Epic 4. Webview: màn hình cập nhật thay màn hình chặn tạm `UPDATE_REQUIRED` của Story 4.3, dòng gợi ý trong khung app chính (`apps/desktop/src/App.tsx`, cùng vùng với banner của Story 4.4), modal thông báo. Mở link tải: src_code chưa có lệnh mở URL ngoài; thêm lệnh Rust chỉ nhận `https://` (giống cách `reveal_path` kiểm đầu vào) hoặc plugin opener của Tauri, ghi lý do vào Dev Notes.
- Open question: FR-85 nêu "phiên bản hiện tại / tối thiểu", UX 4.6 chỉ có câu nêu bản mới nhất và bản hiện tại. Phương án: (a) câu UX 4.6 cộng dòng "Phiên bản tối thiểu: {min}"; (b) chỉ câu UX 4.6. Build không người giám sát làm theo (a), đủ cả hai tài liệu.
- Assumption: id đã xem lưu cục bộ theo `customerId` (localStorage của webview hoặc file dữ liệu của app; không phải bí mật), chỉ giữ những id còn trong envelope mới nhất để không phình.
- Assumption: thông báo mới tới qua heartbeat trong lúc dùng không bật modal giữa chừng; hiện ở lần vào app chính kế tiếp (FR-86 "khi vào app").
- Assumption: banner hết hạn và dòng gợi ý cập nhật cùng hiện được: banner ở trên, dòng gợi ý ngay dưới; thứ tự khi vào app theo UX 4.1: thông báo chưa xem rồi app chính kèm banner.
- Phiên bản gửi lên (`X-App-Version`, `appVersion`) là `version` trong `tauri.conf.json` (hiện 0.1.0); Admin phải tạo phiên bản đó ở trang Phiên bản app (Story 3.4) trước khi đặt bản tối thiểu. Test dùng phiên bản giả qua cấu hình của mô-đun license.
- Cổng hoàn thành: trong src_code `scripts/test_all.sh` (ruff, pytest, tsc, vitest) và `cargo test` (với phương án (b) của Story 4.2); phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng `pnpm --filter desktop typecheck`, `pnpm --filter desktop test` và `cargo test` phải xanh; license-system chạy `pnpm lint && pnpm typecheck && pnpm test`.
- Kiểm thử thủ công cho người dùng (không chặn build): so modal thông báo với khung xem trước ở trang Thông báo app (Story 3.5 Notes, Story 7.5); đặt bản tối thiểu cao hơn bản app trên web admin, xem màn hình cập nhật và bấm [Tải bản mới]; ghi kết quả.
- Từ Story 4.3 (review lượt 2): lõi phát sự kiện license-state trước khi lệnh license_gate trả appVersion, nên màn hình UPDATE_REQUIRED lúc mở app có thể hiện một khung hình với phiên bản hiện tại rỗng; màn hình cập nhật thật cần có phiên bản app trước khi hiện (ví dụ chờ kết quả lệnh đầu tiên hoặc lấy phiên bản riêng).
- Từ Story 4.4 (src_code): trạng thái open mới nhất (kể cả update, announcements) có trong app chính qua useLicense() của apps/desktop/src/license-gate/license-store.ts (LicenseGate ghi bằng publishLicense; session +1 mỗi lần mở lại; cờ đóng banner chỉ trong bộ nhớ: dismissExpiryBanner); ExpiryBanner là phần tử đầu cột nội dung trong App.tsx, dòng gợi ý cập nhật đặt ngay sau nó; RenewalDialog có sẵn mẫu khung modal (focus, Esc, Tab vòng trong khung).
- Thay đổi sau khi build (2026-12-14, theo yêu cầu người dùng, phiên src_code gộp `phase3/tts-quality-core` vào `license/epic-4-client-integration`, commit src_code `13e9481`): [Tải bản mới] trên màn hình bắt buộc cập nhật và [Tải về] của gợi ý cập nhật giờ thử bộ cập nhật trong app trước (`update_check` rồi `update_install`, gói ký từ kho releases; ở màn bắt buộc chỉ khi gói ≥ `update.min ?? update.latest`), không có gói hoặc lỗi thì mới mở link tải trong trình duyệt mặc định như tiêu chí 1. Câu "app không tự tải hay cài gì" của Story 4.6 không còn đúng khi có gói ký trên GitHub. `update_check` / `update_install` không nằm sau `require_open` để màn bắt buộc cập nhật gọi được. App chỉ hiện một dòng cập nhật: UpdateBar (cập nhật trong app) khi có gói, không thì UpdateHint. PO cần xác nhận hành vi này thay cho tiêu chí "mở link tải trong trình duyệt".
