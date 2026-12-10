---
id: 5
type: story
title: "Nghiệm thu màn hình phần mềm"
parent: epic-trash-security-deploy
covers: [R5]
after: [4, '4.2', '4.3', '4.4', '4.5', '4.6']
refined: true
hitl: true
risk: medium
---

# Nghiệm thu màn hình phần mềm

## Description

**Một người** chạy lại kịch bản của Story 7.4 TCCN 1 trên app desktop "AI Video Factory" thật (`../src_code`, Tauri trên macOS Apple Silicon) thay cho client tham chiếu, đi qua đủ các màn hình UX mục 4 do Story 4.2–4.6 làm, nghiệm thu các mục A1, A2, A3, D4, D5, D6, D7 của PRD mục 7, thử offline và chỉnh giờ trên máy thật (architecture mục 13, hàng "Thủ công"), rồi ghi kết quả vào `docs/NGHIEM-THU.md` của Story 7.4. Cần người vì chạy và thao tác app desktop thật, tắt mạng và chỉnh giờ hệ thống macOS không tự động được (Tauri không có WebDriver trên macOS). Agent có thể chuẩn bị dữ liệu, cấu hình API dev và mẫu ghi kết quả, nhưng không tự đánh dấu đạt.

## Requirements

1. **Kịch bản Story 7.4 trên app thật** (R5; TCCN 1; UX 4.1–4.5)
   **Given** API của license-system đang chạy (dev cục bộ hoặc production của Story 7.3) với cấu hình heartbeat ngắn để thử (ví dụ 1 phút); app "AI Video Factory" build từ `../src_code` trỏ tới API đó; tài khoản Admin
   **When** người nghiệm thu làm lại từng bước của Story 7.4 TCCN 1, thay client tham chiếu bằng app: đăng nhập trong app, qua splash kiểm tra bản quyền, Admin khóa, chờ heartbeat, mở khóa, để hết hạn (đặt hạn tùy chỉnh về quá khứ trên web admin), gia hạn
   **Then** app hiện đúng màn hình ở từng bước: Đăng nhập (UX 4.2), "Đang kiểm tra bản quyền…" rồi app chính (4.1), "Tài khoản đang bị khóa" kèm lý do trong ≤ một chu kỳ heartbeat sau khi khóa (4.5), app chính sau mở khóa, "Tài khoản đã hết hạn" có QR, ngân hàng, nội dung `GH KH…` (4.5), vào app ngay sau khi bấm "Tôi đã chuyển khoản, kiểm tra lại" khi nhân viên đã xác nhận gia hạn
   **And** mỗi bước ghi kết quả (đạt / không đạt, ghi chú, ảnh chụp nếu có) vào `docs/NGHIEM-THU.md`

2. **A1, A2, A3, D4–D7 trên app thật** (R5; TCCN 2; PRD mục 7; UX 4.2–4.8)
   **Given** app và API như TCCN 1
   **When** người nghiệm thu thử: A1 đăng nhập đúng, sai mật khẩu, ghi nhớ đăng nhập rồi mở lại app, "Quên mật khẩu?"; A2 mở app nhiều lần và tìm đường vào chức năng chính không qua gate; A3 màn hình Thông tin tài khoản và đổi mật khẩu; D4 banner sắp hết hạn khi còn ≤ `warn_days` ngày, đóng rồi mở lại app; D5 màn hình hết hạn có QR (quét bằng app ngân hàng nếu được); D6 đặt phiên bản tối thiểu cao hơn bản app, rồi chỉ có bản mới hơn; D7 tạo hai thông báo app đang hiệu lực
   **Then** mỗi mục có kết quả ghi trong `docs/NGHIEM-THU.md`: thông điệp lỗi theo mã đúng UX 4.2, không có đường vào app chính khi chưa qua gate (A2), dữ liệu tài khoản khớp web admin (A3), banner hiện lại ở lần mở sau (D4), màn hình cập nhật bắt buộc không bỏ qua được và gợi ý nhẹ đóng được (D6), hai thông báo hiện lần lượt và không hiện lại sau [Đã hiểu] (D7)
   **And** mục nào không đạt có ticket bug kèm bước tái hiện; story chỉ xong khi mọi mục đạt hoặc người dùng chấp nhận mục không đạt bằng một dòng Decision có ngày

3. **Thử offline và chỉnh giờ** (R5; TCCN 3; architecture 13; FR-66, FR-67)
   **Given** app đã đăng nhập và qua gate khi có mạng; `offline_grace_hours` đặt nhỏ để thử
   **When** tắt mạng rồi mở lại app trong thời gian grace; tắt mạng, chỉnh giờ hệ thống lùi hơn 5 phút rồi mở lại app; để quá thời gian grace khi vẫn tắt mạng; bật mạng lại
   **Then** trong grace app mở được với nhãn "Đang offline (còn X giờ)"; chỉnh giờ lùi thì app từ chối chế độ offline và yêu cầu kết nối; quá grace thì app chặn và hiện "Không kết nối được" kèm [Thử lại]; có mạng lại thì app tự kiểm tra và vào lại được
   **And** kết quả ghi vào `docs/NGHIEM-THU.md` kèm ngày, phiên bản app, phiên bản macOS và người làm

## Boundaries

- Màn hình và logic trong app là của Story 4.2–4.6 (epic-client-integration); story này chỉ nghiệm thu và ghi kết quả. Lỗi tìm thấy thành ticket bug, sửa ở story sửa lỗi, không sửa trong story nghiệm thu.
- Kịch bản và file `docs/NGHIEM-THU.md` là của Story 7.4; story này ghi tiếp các mục của mình, không đổi kết quả đã ghi của Story 7.4.
- Must not change: envelope, bảng mã 8.5 và `client-sdk/PROTOCOL.md` (AGENTS.md quy tắc 8); mã nguồn `../src_code` (repo riêng) trong story này.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/epic-trash-security-deploy.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 7, Story 7.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 4 (4.1–4.8)
- architecture — docs/planning/architecture.md mục 8.3, 8.4, 8.5, 13 (hàng "Thủ công")
- prd — docs/planning/PRD.md mục 5.7 (FR-66, FR-67), 5.8 (FR-80–87), 7 (A1, A2, A3, D4–D7)
- epic — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md (Notes: kiểm tra của chủ sở hữu)
- rules — AGENTS.md quy tắc 8

## Notes

- Vì sao `hitl`: cả ba TCCN đòi thao tác trên app desktop thật (đăng nhập, bấm nút, xem màn hình), tắt mạng và chỉnh giờ hệ thống macOS; architecture mục 13 xếp offline và chỉnh giờ vào hàng "Thủ công"; Tauri không có WebDriver trên macOS nên không tự động hóa được trong dự án. Build không người giám sát bỏ qua ticket này.
- Assumption: kết quả ghi vào `docs/NGHIEM-THU.md` (Story 7.4), mỗi dòng có ngày, phiên bản app, phiên bản macOS, máy, người làm, đạt / không đạt. Bug phía app ghi thành ticket `bug` trong epic-client-integration, bug phía server ghi ở `backlog/`, kèm bước tái hiện và mức P0–P3.
- Chạy app (theo `../src_code/README.md`): chế độ dev bằng `scripts/dev_desktop.sh`, bản build bằng `scripts/build_macos.sh`; địa chỉ License API đặt lúc build (ví dụ `AVF_LICENSE_API_URL`, Story 4.2), dev mặc định `http://127.0.0.1:3000/api/client`; bản phát hành chỉ nhận HTTPS hoặc loopback (Story 4.2).
- Gợi ý dữ liệu thử: dùng web admin đặt `heartbeat_interval_minutes` = 1 và `offline_grace_hours` = 1 trong lúc thử rồi trả về mặc định (5 phút, 24 giờ); đặt hạn tùy chỉnh (Story 2.11) để tạo khách sắp hết hạn hoặc đã hết hạn; tạo phiên bản app ở trang Phiên bản app (Story 3.4) cho D6; tạo thông báo app (Story 3.5) và so với khung xem trước trên web (Notes của Story 3.5, 4.6).
- A5 (chưa bấm gia hạn thì không dùng được, FR-44, FR-49, FR-84): phía server và client tham chiếu đã kiểm ở Story 7.4; phía app thật kiểm qua D5 và bước "hết hạn → chặn → gia hạn → dùng lại" của TCCN 1, ghi kết quả vào dòng A5 của `docs/NGHIEM-THU.md` cùng lúc.
- Kiểm thử thủ công từ Epic 4 cần ghi ở đây (Notes của Story 4.1, 4.3, 4.6 và epic-client-integration): tắt Wi-Fi khi đang dùng rồi mở lại app khi vẫn mất mạng; chỉnh giờ lùi 1 giờ; khóa tài khoản và đợi tối đa một chu kỳ heartbeat; quyền Keychain của bản build không ký; so modal thông báo với khung xem trước; bấm [Tải bản mới] ở màn hình cập nhật.
