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

- R1 (epics.md › Epic 1; FR-01–06, FR-10–14, FR-120–122, FR-130–134): Nền tảng & quản trị người dùng admin. Đạt khi Story 1.1–1.10 đạt tiêu chí chấp nhận.
- R2 (epics.md › Epic 2; PRD mục 3; FR-13, FR-20–27, FR-30–32, FR-40–53, FR-55, FR-57): Khách hàng, gói, đơn hàng & kích hoạt. Đạt khi Story 2.1–2.13 đạt tiêu chí chấp nhận.
- R3 (epics.md › Epic 3; FR-24 tab Thiết bị / Phiên, FR-56, FR-60–76 phần server, FR-110–111, FR-115, FR-134): License API cho phần mềm. Đạt khi Story 3.1–3.7 đạt tiêu chí chấp nhận.
- R4 (epics.md › Epic 4; FR-61, FR-66–68 phần client, FR-69–70, FR-73, FR-80–87): Tích hợp vào phần mềm. Đạt khi Story 4.1–4.6 đạt tiêu chí chấp nhận.
- R5 (epics.md › Epic 5; FR-90–95): Thông báo trên web. Đạt khi Story 5.1–5.3 đạt tiêu chí chấp nhận.
- R6 (epics.md › Epic 6; FR-24 tab Sử dụng / Lịch sử đăng nhập, FR-28, FR-53, FR-100–107): Thống kê & báo cáo. Đạt khi Story 6.1–6.8 đạt tiêu chí chấp nhận.
- R7 (epics.md › Epic 7; FR-125–126, NFR-01, NFR-03, NFR-10, PRD mục 7): Thùng rác, bảo mật & triển khai. Đạt khi Story 7.1–7.4 đạt tiêu chí chấp nhận.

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
- Bảng truy vết PRD mục 7: mỗi mục có ít nhất một test hoặc bước nghiệm thu thủ công đã ghi kết quả (epics.md › Story 7.4).

## Boundaries

- Ngoài phạm vi: kết nối ngân hàng / webhook nhận tiền, 2FA, email nhắc hạn cho khách, Telegram / Zalo (product-brief mục 5; PRD mục 7 "Đã loại").
- Touch point: phần mềm khách hàng (nền tảng chưa chốt), chỉ tích hợp qua License API; owner: epic-client-integration.
- Tracer path: Admin tạo nhân viên (Epic 1) → nhân viên tạo khách, đơn, VietQR, xác nhận đã thu (Epic 2) → phần mềm đăng nhập, check, heartbeat (Epic 3, Epic 4) → cảnh báo trên web (Epic 5) → thống kê (Epic 6) → nghiệm thu toàn trình (Epic 7, Story 7.4).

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
- Open question: PRD mục 8 câu 1, nền tảng và ngôn ngữ của phần mềm khách hàng. Chặn Story 4.2–4.6 (epic-client-integration).
- Open question: PRD mục 8 câu 2, ảnh biên lai có bắt buộc cho mọi đơn không (mặc định: không, cấu hình được). Liên quan Story 2.9.
- Open question: PRD mục 8 câu 3, hoa hồng tính cho người tạo đơn hay người xác nhận (mặc định: người tạo đơn; AGENTS.md: không tự quyết). Liên quan Story 6.8.
- Open question: PRD mục 8 câu 4, domain và nơi host (VPS). Cần cho Story 7.3.
- Source conflict: epics.md › Tổng quan ghi Epic 7 phụ thuộc Epic 1–6 (gồm cả Epic 4), nhưng thứ tự đã chốt làm Epic 7 trước Epic 4; Story 7.4 cần client tham chiếu của Story 4.1.
- Decision (2026-12-03): Story 7.4 chỉ nghiệm thu phần không gồm màn hình phần mềm (cần Story 4.1); phần màn hình phần mềm tách thành Story 7.5, làm sau Epic 4. epics.md › Tổng quan đã sửa cột Phụ thuộc của Epic 7. (architect-review mục 1.12)
