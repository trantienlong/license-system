---
type: epic
title: "Thông báo trên web"
parent: initiative-license-system
covers: [R5]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Thông báo trên web

## Description

Epic 5 của `docs/planning/epics.md` (Story 5.1–5.3), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Cảnh báo trước `warn_days` ngày (mặc định 2), chuông realtime, hộp thoại khi đăng nhập (epics.md › Tổng quan), để nhân viên liên hệ khách gia hạn kịp lúc (PRD mục 4 H2).

## Requirements

- R1 (parent R5; epics.md › Story 5.1; FR-90, 91, 94, A8; architecture 9): Tác vụ định kỳ mỗi giờ và khi khởi động tạo `EXPIRING_SOON` (kể cả khách thử), `EXPIRED`, `ORDER_PENDING_LONG` đúng người nhận (người phụ trách hiện tại và mọi Admin đang hoạt động), không trùng khi chạy lại, không chạy chồng; phát realtime mọi thông báo mới, kể cả `ORDER_COMPLETED_BY_STAFF` do Story 2.9 ghi; nhận cron dọn token hết hạn (deferred-work mục 3). Đạt khi Story 5.1 đạt tiêu chí chấp nhận.
- R2 (parent R5; epics.md › Story 5.2; FR-92, D1, FR-01, 02, 05, 06 phần WebSocket; architecture 7.1, 11): WebSocket `/ws` xác thực bằng access token, mỗi người chỉ nhận thông báo của mình; API đọc, đếm chưa đọc, đánh dấu đã đọc; chuông và toast trên web admin; tự kết nối lại kèm làm mới token; tắt / xóa nhân viên thì ngắt socket ngay và chặn kết nối lại. Đạt khi Story 5.2 đạt tiêu chí chấp nhận.
- R3 (parent R5; epics.md › Story 5.3; FR-93, 95): Hộp thoại tóm tắt một lần mỗi phiên đăng nhập với số khách sắp hết hạn / vừa hết hạn trong phạm vi (cùng điều kiện với cron), [Xem danh sách] tạm mở Danh sách khách có bộ lọc; trang Tất cả thông báo có lọc loại, đã đọc / chưa đọc, phân trang. Đích Lịch hết hạn thuộc Story 6.4. Đạt khi Story 5.3 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C1; AGENTS.md quy tắc 1; architecture 6.3, 9; PRD FR-91): nhân viên không bao giờ nhận hay thấy thông báo, số đếm về khách của người khác; số trong hộp thoại tóm tắt đi qua `CustomerScopeService`; thông báo của người khác trả 404; mỗi endpoint mới thêm dòng vào ma trận phạm vi.
- C2 (parent C2; architecture 6.2, 9): điều kiện sắp hết hạn / hết hạn tính từ `expiresAt`, không lưu cột trạng thái; dùng cùng điều kiện với `customerStatusWhere` của danh sách khách (Story 2.4).
- C3 (parent C5): lưu UTC, ngày nghiệp vụ theo giờ VN (`daysLeft`, `warnDays`), test đúng với `TZ=UTC`; `dedupeKey` dùng `expiresAt` dạng ISO UTC.
- C4 (parent C7, C10; architecture 11): không ghi access token vào log hay nhật ký; lỗi theo định dạng chuẩn, mã mới thêm vào `packages/shared`.
- C5 (parent C11; architecture mục 3, ADR-10): `@nestjs/schedule`, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io-client` có trong danh sách; Socket.IO chạy một instance; thư viện khác ghi lý do vào Dev Notes và dòng bảng phiên bản.

## Done when

- Story 5.1–5.3 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Nhân viên B không bao giờ nhận thông báo về khách của A (Story 5.1 TCCN 4); ma trận phạm vi e2e xanh cho mọi endpoint `/notifications*`.
- Cron chạy lại không tạo trùng thông báo (Story 5.1 TCCN 2).
- Admin tắt hoặc xóa nhân viên thì socket của họ bị ngắt ngay và kết nối lại bị từ chối (Story 5.2 TCCN 5).
- Số "sắp hết hạn" trong hộp thoại khi đăng nhập bằng số của thẻ và bộ lọc "Sắp hết hạn" (Story 5.1 TCCN 6, Story 5.3 TCCN 1).
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).

## Boundaries

- Nút [Xem danh sách] ở Story 5.3 tạm mở Danh sách khách với bộ lọc tương ứng; đổi đích sang Lịch hết hạn thuộc Story 6.4 (TCCN 4).
- Bản ghi `ORDER_COMPLETED_BY_STAFF` do Story 2.9 ghi; Story 5.1 chỉ bổ sung phát realtime (Story 5.1 TCCN 3).
- Tắt / xóa nhân viên thuộc Story 1.10; Story 5.2 chỉ ngắt socket của họ (Story 5.2 TCCN 5).
- Proxy `/ws` qua Caddy ở production: Story 7.3. Proxy `/ws` của Vite khi dev đã có từ Story 1.1.
- Chạy nhiều instance (Redis adapter cho Socket.IO): ngoài phạm vi (ADR-10).
- Thông báo xuống phần mềm (Announcements): Story 3.5. Email, Telegram, Zalo nhắc hạn: ngoài phạm vi (PRD mục 7 "Đã loại").
- Không có nguồn nào tạo thông báo loại `SYSTEM` trong epic này; giao diện chỉ cần hiện được nhãn của loại đó.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 5
- prd — docs/planning/PRD.md mục 3, 4 (H2), 5.1 (FR-06), 5.9
- architecture — docs/planning/architecture.md mục 2 (ADR-10), 3, 5 (`Notification`), 6.2, 6.3, 6.4 (bước 9), 7.1 (Thông báo web, WebSocket), 9, 11, 13
- design — docs/planning/ux-design.md mục 1, 2, 3.1, 3.11, 5
- deferred — _bmad-output/initiative-license-system/deferred-work.md (mục 3)
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): Story 5.3 TCCN 2 mở trang Lịch hết hạn, nhưng trang này chỉ có ở Story 6.4 (Epic 6, làm sau Epic 5).
- Decision (2026-12-03): Story 5.3 TCCN 2 tạm mở Danh sách khách với bộ lọc tương ứng; Story 6.4 TCCN 4 đổi đích sang Lịch hết hạn, tab tương ứng. (architect-review mục 1.12)
- Decision (2026-12-10): Không cần `prd-epic`, `ux-epic`, `arch-epic`: epics.md › Epic 5 cùng PRD mục 5.9, architecture mục 7.1, 9, 11 và ux-design mục 3.1, 3.11 (References) đã chốt người nhận, chống trùng, giao thức và giao diện. Câu chưa chốt ghi Open question ở Notes của story, kèm lựa chọn cho build không người giám sát.
- Decision (2026-12-10): Chia đúng 3 story của epics.md › Epic 5, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `5.2` là Story 5.2).
- Decision (2026-12-10): Thứ tự build 5.2 → 5.1 → 5.3. Story 5.1 TCCN 3 phát realtime qua gateway mà Story 5.2 TCCN 1 dựng; Story 5.3 dùng API danh sách thông báo của 5.2 và điều kiện `EXPIRED` của 5.1. (Plan Story 1.1 ghi "gateway làm ở Story 5.1"; epics.md đặt gateway ở Story 5.2 TCCN 1, theo epics.md.)
- Decision (2026-12-10): `after` ghim mức story. 5.2 sau 1.4 (access token, cache của guard), 1.5 (khung web, làm mới token), 1.10 (tắt / xóa nhân viên), 2.2 (phạm vi, ma trận e2e), 2.5 (trang chi tiết khách, xóa mềm khách), 2.11 (chuyển người phụ trách ở TCCN 5). 5.1 sau 5.2 (gateway, đường ghi thông báo), 1.9 (`warnDays`), 2.1, 2.4 (`vnTime`, `customerStatusWhere`), 2.9 (`OrdersService.confirm`), 2.11 (chuyển người phụ trách ở TCCN 5, cùng sửa `OrdersService`). 5.3 sau 5.1 (điều kiện `EXPIRED`), 5.2 (API danh sách, route giữ chỗ), 1.9 (`useWarnDays`), 2.2, 2.4 (phạm vi, trang Khách hàng), 2.11 (cùng sửa trang Khách hàng). Các file Epic 2 khác mà Epic 5 sửa (ví dụ `orders.service.ts` của Story 2.12, 2.13) được bảo đảm bởi thứ tự epic 2 → 5 (Decision 2026-12-03 của initiative), không ghim thêm.
- Decision (2026-12-10): Story 5.1 nhận việc hoãn số 3 của `deferred-work.md` (cron dọn `RefreshToken`, `PasswordResetToken` hết hạn): architecture mục 9 xếp cron này cạnh `NotificationsCron`, Story 5.1 cài `@nestjs/schedule`, và chưa story nào nhận.
- Decision (2026-12-10): Không ticket nào `hitl`. Kiểm tra thủ công trong trình duyệt (toast, kết nối lại, hộp thoại tóm tắt) ghi ở Notes của story để người dùng làm sau; build không chờ.
- Decision (2026-12-10): Không đặt `plan_checkpoint`, `done_checkpoint`: người dùng yêu cầu build mọi epic không người giám sát, ticket nối tiếp không dừng.
