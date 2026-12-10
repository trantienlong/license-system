---
type: initiative
title: "Hệ thống License & Web Admin"
parent: none
sources:
  - docs/planning/product-brief.md
  - docs/planning/PRD.md
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/ux-design.md
  - docs/planning/architecture.md
  - docs/planning/epics.md
  - AGENTS.md
after: []
risk: high
---

# Hệ thống License & Web Admin

## Description

Initiative này nạp nguyên bộ tài liệu kế hoạch đã hoàn chỉnh trong `docs/planning/`. Nội dung gốc **không** được viết lại ở đây: mỗi dòng chỉ trỏ về mục tương ứng. Khi có khác biệt thì tài liệu gốc thắng. Theo `AGENTS.md`, PRD quyết định "làm gì", architecture quyết định "làm thế nào". Tên, ranh giới và tiêu chí chấp nhận của từng story là bản trong `docs/planning/epics.md`.

## Outcome

Biến phần mềm hiện có thành sản phẩm **bán theo thời hạn**: phần mềm chỉ chạy khi tài khoản khách còn hạn (do server xác nhận), Admin và Nhân viên kích hoạt / gia hạn bằng tay trên web admin (PRD mục 1). Chỉ số thành công ở product-brief mục 6.

## Requirements

- R1 (epics.md › Epic 1; FR-01–06, FR-10–14, FR-120–122, FR-130–134; NFR-01 phần log, cấu hình (Story 1.3); NFR-09 phần log JSON, request id (Story 1.3); NFR-10 phần migration, seed (Story 1.2)): Nền tảng & quản trị người dùng admin. Xuất Excel nhật ký (FR-121) thuộc R6. Đạt khi Story 1.1–1.10 đạt tiêu chí chấp nhận.
- R2 (epics.md › Epic 2; PRD mục 3; FR-13, FR-20–27, FR-30–32, FR-40–53, FR-55, FR-57, FR-94 phần ghi bản ghi `ORDER_COMPLETED_BY_STAFF`; NFR-11 (Story 2.9, 2.11)): Khách hàng, gói, đơn hàng & kích hoạt. Đạt khi Story 2.1–2.13 đạt tiêu chí chấp nhận.
- R3 (epics.md › Epic 3; FR-24 tab Thiết bị / Phiên, FR-25–27 phần envelope `LOCKED` / `DELETED`, FR-56, FR-60–76 phần server, FR-110–111, FR-115, FR-130–132 phần đọc cho phần mềm, FR-134; NFR-02 phần p95 check / heartbeat đo ở máy dev (Story 3.3)): License API cho phần mềm. Đạt khi Story 3.1–3.7 đạt tiêu chí chấp nhận.
- R4 (epics.md › Epic 4; FR-60–62 phần client, FR-66–74 phần client, FR-80–87): Tích hợp vào phần mềm. Đạt khi Story 4.1–4.6 đạt tiêu chí chấp nhận.
- R5 (epics.md › Epic 5; FR-01, 02, 05, 06 phần WebSocket, FR-90–95): Thông báo trên web. Đạt khi Story 5.1–5.3 đạt tiêu chí chấp nhận.
- R6 (epics.md › Epic 6; FR-24 tab Sử dụng / Lịch sử đăng nhập, FR-28, FR-53, FR-93, 95 phần đích Lịch hết hạn, FR-100–107, FR-121 phần xuất Excel; NFR-02 phần danh sách dưới 1 giây với 50.000 khách (Story 6.7)): Thống kê & báo cáo. Đạt khi Story 6.1–6.8 đạt tiêu chí chấp nhận.
- R7 (epics.md › Epic 7; FR-125–126, D9, NFR-01 phần HTTPS và rà soát bảo mật, NFR-02 phần đo trên VPS, NFR-03, NFR-09 phần `/health` và log không lộ dữ liệu nhạy cảm, NFR-10 phần Docker Compose và migrate khi deploy, NFR-11 phần rà soát, PRD mục 7): Thùng rác, bảo mật & triển khai. Story 7.5 nghiệm thu màn hình phần mềm (A1, A2, A3, D4–D7), làm sau Epic 4. Đạt khi Story 7.1–7.5 đạt tiêu chí chấp nhận.

## Constraints

- C1 (AGENTS.md quy tắc 1; PRD mục 3; architecture 6.3): phạm vi dữ liệu qua `CustomerScopeService`, ngoài phạm vi trả 404, mỗi endpoint mới thêm dòng vào ma trận phạm vi.
- C2 (AGENTS.md quy tắc 2; architecture ADR-8, 6.2): trạng thái khách được tính, không lưu cột.
- C3 (AGENTS.md quy tắc 3; PRD FR-46; architecture 6.1): hạn dùng chỉ đổi qua bốn đường đã định, luôn dùng `computeNewExpiry()`.
- C4 (AGENTS.md quy tắc 4; PRD NFR-11; architecture 6.4): xác nhận đơn trong một transaction có `SELECT … FOR UPDATE`.
- C5 (AGENTS.md quy tắc 5; PRD NFR-04): lưu UTC, ngày nghiệp vụ theo giờ VN, test chạy đúng với `TZ=UTC`.
- C6 (AGENTS.md quy tắc 6; PRD NFR-05): tiền là số nguyên VND.
- C7 (AGENTS.md quy tắc 7; PRD FR-120): audit mọi thao tác thay đổi dữ liệu, không ghi bí mật.
- C8 (AGENTS.md quy tắc 8; architecture mục 8): envelope ký Ed25519, đổi payload phải tăng `v`.
- C9 (AGENTS.md quy tắc 9): không commit khóa bí mật, `.env`, ảnh biên lai.
- C10 (AGENTS.md quy tắc 10; architecture mục 7): định dạng lỗi `{ error: { code, message, details } }`.
- C11 (AGENTS.md mục Công nghệ; architecture mục 2–3): công nghệ đã chốt; thêm thư viện ngoài danh sách phải ghi lý do vào Dev Notes.

## Done when

- 100% lượt mở phần mềm đều đi qua cổng kiểm tra license (product-brief mục 6).
- Khách hết hạn bị chặn trong ≤ 5 phút khi đang dùng và ngay lập tức khi mở app (product-brief mục 6).
- Kích hoạt hoặc gia hạn một khách trên web admin mất ≤ 30 giây (product-brief mục 6).
- Admin xem được doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm từ dashboard (product-brief mục 6).
- Check / heartbeat p95 < 300 ms (PRD NFR-02).
- Bảng truy vết PRD mục 7: mỗi mục có ít nhất một test hoặc bước nghiệm thu thủ công đã ghi kết quả (epics.md › Story 7.4 TCCN 2; phần màn hình phần mềm ở Story 7.5 TCCN 2).

## Boundaries

- Ngoài phạm vi: kết nối ngân hàng / webhook nhận tiền, 2FA, email nhắc hạn cho khách, Telegram / Zalo (product-brief mục 5; PRD mục 7 "Đã loại").
- Touch point: phần mềm khách hàng (app desktop Tauri "AI Video Factory" trên macOS, `../src_code`; Decision 2026-12-09), chỉ tích hợp qua License API; owner: epic-client-integration.
- Tracer path: Admin tạo nhân viên (Epic 1) → nhân viên tạo khách, đơn, VietQR, xác nhận đã thu (Epic 2) → phần mềm đăng nhập, check, heartbeat (Epic 3, Epic 4) → cảnh báo trên web (Epic 5) → thống kê (Epic 6) → nghiệm thu toàn trình với client tham chiếu (Epic 7, Story 7.4) → nghiệm thu trên phần mềm thật (Story 7.5, sau Epic 4).

## References

- prd — docs/planning/PRD.md (mục 1–8; thuật ngữ ở mục 2)
- brief — docs/planning/product-brief.md
- design — docs/planning/ux-design.md
- architecture — docs/planning/architecture.md
- epics — docs/planning/epics.md (7 epic, story, tiêu chí chấp nhận, bảng phủ FR → Story)
- rules — AGENTS.md

## Notes

- Decision (2026-12-03): Nạp nguyên 7 epic và ranh giới story từ `docs/planning/epics.md`, không viết lại; tiêu chí chấp nhận gốc ở epics.md là chuẩn.
- Decision (2026-12-03): Thứ tự làm epic 1 → 2 → 3 → 5 → 6 → 7; Epic 4 làm khi đã chốt nền tảng phần mềm (Story 4.1 không bị chặn).
- Decision (2026-12-03): id trong `tickets.toml` trùng số trong epics.md (epic id = số epic, entry id = số story trong epic), nên ref `2.9` là Story 2.9.
- Open question (đã giải quyết bằng Decision ngay dưới): PRD mục 8 câu 1, nền tảng và ngôn ngữ của phần mềm khách hàng. Chặn Story 4.2–4.6 (epic-client-integration).
- Decision (2026-12-09): phần mềm khách hàng là app desktop "AI Video Factory" ở `../src_code` (repo git riêng, cạnh repo này). Ứng dụng Tauri 2: giao diện React 19 + TypeScript + Vite (`apps/desktop`), lõi Rust (`apps/desktop/src-tauri`), kèm `ai-engine` Python (FastAPI, `apps/ai-engine`); chỉ build cho macOS trên Apple Silicon (theo `README.md` và các `package.json` của repo đó). Hết chặn Story 4.2–4.6. Ngôn ngữ SDK (TypeScript trong webview hay Rust trong lõi Tauri) vẫn mở, chốt khi chia và làm kiến trúc Epic 4 (Notes của epic-client-integration). AGENTS.md đã bỏ câu hỏi mở này. PRD mục 8 câu 1, epics.md › Epic 4 (khối ⚠) và architecture 8.4, 14 chưa cập nhật.
- Open question: PRD mục 8 câu 2, ảnh biên lai có bắt buộc cho mọi đơn không (mặc định: không, cấu hình được). Liên quan Story 2.9.
- Open question: PRD mục 8 câu 3, hoa hồng tính cho người tạo đơn hay người xác nhận (mặc định: người tạo đơn; AGENTS.md: không tự quyết). Liên quan Story 6.8.
- Decision (2026-12-05): người xác nhận thu tiền; Admin xác nhận thay thì tính cho người tạo đơn. Người được tính chốt vào `Order.creditedToId` lúc xác nhận, áp dụng cho cả doanh thu theo nhân viên. PRD mục 8 câu 3, mục 5.10, FR-106; AGENTS.md đã bỏ câu hỏi mở này. (architect-review mục 2.9)
- Open question: PRD mục 8 câu 4, domain và nơi host (VPS). Cần cho Story 7.3.
- Open question: architect-review mục 1.10 (chờ PM), khách dùng thử có tính vào "sắp hết hạn" ở mọi nơi (thẻ lọc FR-22, hộp thoại FR-93, cron `EXPIRING_SOON`) hay không. Liên quan Story 2.4, 5.1, 5.3, 6.2, 6.4.
- Decision (2026-12-05): có tính ở mọi nơi. `customerStatus` trả `EXPIRING_SOON` trước `TRIAL` (architecture 6.2); cron, hộp thoại, thẻ và bộ lọc "Sắp hết hạn" dùng cùng điều kiện; thẻ và bộ lọc "Dùng thử" vẫn đếm mọi khách thử còn hạn (khách thử sắp hết hạn hiện hai Tag, các thẻ không loại trừ nhau); envelope vẫn trả `TRIAL` + `warn` (architecture 8.1). PRD FR-23, FR-90; UX mục 1, 3.3; Story 2.1 TCCN 4, 2.10 TCCN 5, 5.1 TCCN 6. (architect-review mục 1.10)
- Open question: architect-review mục 1.13 (chờ PM), gia hạn có ghi đè `maxDevices` đã chỉnh tay theo gói không. Liên quan Story 2.9.
- Decision (2026-12-05): đơn có gói đặt `maxDevices = max(hiện tại, plan.maxDevices)`, không tự giảm. PRD FR-44; architecture 6.4 bước 6; Story 2.9 TCCN 11. (architect-review mục 1.13)
- Open question: architect-review mục 2.4 (chờ PM), đặt hạn tùy chỉnh nhập ngày hay ngày giờ, chuẩn hóa 23:59:59 giờ VN, cho phép quá khứ, có đụng `firstActivatedAt` / `isTrial` không. Liên quan Story 2.11.
- Decision (2026-12-05): nhập ngày `YYYY-MM-DD`, hạn = 23:59:59 giờ VN (`endOfVnDay`), cho phép quá khứ, không đổi `firstActivatedAt` / `isTrial`; body đổi thành `{expiryDate, reason}`. PRD FR-47; architecture 6.1, 6.4, 7.1; AGENTS quy tắc 3; UX 3.5; Story 2.11 TCCN 1, 5. (architect-review mục 2.4)
- Open question: architect-review mục 2.5 (chờ PM), mã giảm giá hết hạn hoặc bị tắt giữa lúc tạo đơn và lúc xác nhận; mã giới hạn gói với đơn tự nhập thời hạn. Liên quan Story 2.6, 2.7, 2.9.
- Decision (2026-12-05): hiệu lực mã (thời gian, bật / tắt, gói) kiểm tra và chốt lúc tạo đơn; lúc xác nhận chỉ kiểm tra lượt; mã giới hạn gói không áp cho đơn tự nhập. PRD FR-50; architecture 6.4; Story 2.6 TCCN 5, 2.7 TCCN 6, 2.9 TCCN 12; bảng phủ FR-50 thêm 2.7, 2.9. (architect-review mục 2.5)
- Open question: architect-review mục 2.9 (chờ PM, gắn PRD mục 8 câu 3), doanh thu "theo nhân viên" (FR-12, FR-100, FR-104) tính theo người tạo đơn hay người phụ trách hiện tại. Chặn Story 1.10 TCCN 4; liên quan Story 6.2, 6.3.
- Decision (2026-12-05): doanh thu, số đơn, hoa hồng theo nhân viên tính cho người được tính doanh số `Order.creditedToId`: nhân viên xác nhận thu tiền, hoặc người tạo đơn khi Admin xác nhận thay; chốt lúc xác nhận. Số liệu về khách vẫn theo người phụ trách. Số đơn ở FR-12 là đơn hoàn tất trong tháng này. PRD mục 5.10, FR-12, FR-106; UX 3.12 (cột Số đơn tháng); architecture mục 5 (cột, index), 6.3, 6.4 bước 8, mục 10; AGENTS quy tắc 1; Story 1.10 TCCN 8 (thêm migration cột), 2.9 TCCN 9, 13, 6.2 TCCN 5, 6.3 TCCN 5, 6.8 TCCN 1–2. Hết chặn Story 1.10 TCCN 4. (architect-review mục 2.9)
- Open question: architect-review mục 3.13 (chờ PM), chấp nhận gia hạn theo tháng trôi ngày (31/01 + 1 tháng = 28/02, rồi 28/03). Liên quan Story 2.1, 2.9.
- Decision (2026-12-05): chấp nhận. Ghi chú ở PRD FR-46; test vector ở Story 2.1 TCCN 4. (architect-review mục 3.13)
- Source conflict (đã giải quyết bằng Decision ngay dưới): epics.md › Tổng quan ghi Epic 7 phụ thuộc Epic 1–6 (gồm cả Epic 4), nhưng thứ tự đã chốt làm Epic 7 trước Epic 4; Story 7.4 cần client tham chiếu của Story 4.1.
- Decision (2026-12-03): Story 7.4 chỉ nghiệm thu phần không gồm màn hình phần mềm (cần Story 4.1); phần màn hình phần mềm tách thành Story 7.5, làm sau Epic 4. epics.md › Tổng quan đã sửa cột Phụ thuộc của Epic 7. (architect-review mục 1.12)
- Decision (2026-12-03): epic 7 khai báo chờ epic 4 dù xếp trước epic 4 (theo hai Decision cùng ngày ở trên về thứ tự epic và tách Story 7.5). Chỉ Story 7.4 (cần Story 4.1, không bị chặn) và Story 7.5 (cần Story 4.2–4.6) phụ thuộc; ghim ở mức story khi chia Epic 7. `order_conflict` epic 7 → epic 4 là có chủ đích.
- Decision (2026-12-03): khai báo thêm phụ thuộc mức story giữa các epic do commit 7bc9366 thêm: epic 3 chờ epic 1 (logo và `FileStorage` của Story 1.9 cho Story 3.6), epic 5 chờ epic 1 (tắt / xóa nhân viên của Story 1.10 cho Story 5.2 TCCN 5), epic 6 chờ epic 5 (Story 5.3 cho Story 6.4 TCCN 4).
- Decision (2026-12-10): R4 thêm FR-60 phần client (Story 4.2, A1), FR-62 (Story 4.3), FR-71, FR-72, FR-74 phần client (Story 4.4–4.6) theo header story và bảng phủ FR → Story của epics.md; R3–R6 của epic-client-integration đã ghi các id này (Decision 2026-12-10 ở Notes của epic đó hẹn bổ sung khi gộp nhánh). R7 thêm D9 (Story 7.1), NFR-11 phần rà soát (Story 7.2), NFR-02 phần đo trên VPS (Story 7.3). FR-110–111 và FR-115 vẫn thuộc R3 (server); Story 4.6 chỉ hiển thị chúng qua FR-71, 72, 85, 86 nên R4 không ghi lại.
- Decision (2026-12-10): ghi phần NFR mỗi R gánh theo header của các epic: R1 NFR-01 phần log, cấu hình, NFR-09 phần log JSON, NFR-10 phần migration, seed; R2 NFR-11; R3 và R6 NFR-02 (đo ở máy dev, 50.000 khách); R7 NFR-01 phần HTTPS và rà soát, NFR-09 phần `/health`, NFR-10 phần Docker Compose. NFR-04–08 là ràng buộc xuyên suốt (C5, C6 và AGENTS.md), không gán cho R riêng.
- Decision (2026-12-10): epic 7 thêm `after` epic 1, 2, 3 cho đúng epics.md › Tổng quan (Epic 7 phụ thuộc 1–3, 5, 6 và Story 4.1), vì Story 7.1–7.3 chờ story cụ thể của ba epic này (Notes của epic-trash-security-deploy). Story 7.3 và 7.5 là `hitl`: bước trên VPS (domain chưa chốt) và nghiệm thu trên app thật cần người.
