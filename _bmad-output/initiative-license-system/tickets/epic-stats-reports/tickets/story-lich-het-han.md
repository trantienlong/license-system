---
id: 4
type: story
title: "Lịch hết hạn"
parent: epic-stats-reports
covers: [R4]
after: [1, 3, '1.9', '2.4', '2.9', '5.3']
refined: true
hitl: false
risk: medium
---

# Lịch hết hạn

## Description

Người dùng mở trang Lịch hết hạn (`/expiry`) để thấy khách trong phạm vi của mình sắp hoặc đã hết hạn: các tab nhanh Hôm nay · Trong `warnDays` ngày · 7 ngày · 30 ngày · Đã hết hạn chưa gia hạn, và chế độ lịch tháng có badge số khách mỗi ngày; mỗi dòng có nút [Gia hạn] mở `RenewModal` của Story 2.9, danh sách xuất được Excel (FR-105). Story đổi đích nút [Xem danh sách] của hộp thoại tóm tắt khi đăng nhập (Story 5.3) sang trang này; thẻ "Sắp hết hạn", "Đã hết hạn" của Dashboard (Story 6.2) cũng mở các tab ở đây. Trang dùng module thống kê, ô chọn nhân viên của Story 6.3 và `ExportService` của Story 6.1.

## Requirements

1. **Lịch tháng theo ngày giờ VN** (R4; TCCN 1; FR-105; architecture 10; C1, C3)
   **Given** test chạy với `TZ=UTC`; nhân viên A phụ trách K1 hết hạn 05/12/2026, K2 và K3 hết hạn 15/12/2026 (K3 bị khóa), K4 hết hạn 31/12/2026 23:59:59 giờ VN (16:59:59Z), K5 hết hạn 01/01/2027, và một khách đã xóa mềm hết hạn 15/12/2026; nhân viên B phụ trách K6 hết hạn 15/12/2026
   **When** A gọi `GET /stats/expiry-calendar?month=2026-12`; B gọi; ADMIN gọi; ADMIN gọi với `staffId=<B>`
   **Then** A nhận 05/12: 1, 15/12: 2, 31/12: 1 (K4 không rơi sang 01/01, K5 thuộc tháng 1, khách đã xóa không tính); B nhận 15/12: 1; ADMIN nhận 05/12: 1, 15/12: 3, 31/12: 1; ADMIN với `staffId=<B>` nhận như B
   **And** B gửi `staffId=<A>` vẫn chỉ nhận số của B; `month=2026-13` nhận `400 VALIDATION_ERROR`

2. **Danh sách theo tab** (R4; TCCN 1; FR-105; C2)
   **Given** `warnDays` = 2; giờ hiện tại 10:00 ngày 10/12/2026 giờ VN; A phụ trách: H1 hết hạn hôm nay 23:59:59, H2 hết hạn 12/12, H3 khách dùng thử hết hạn 11/12, H4 hết hạn 15/12, H5 hết hạn 30/12, H6 hết hạn 24/01/2027, H7 hết hạn hôm qua, H8 hết hạn 10/11/2026, H9 bị khóa hết hạn 11/12, H10 chờ thanh toán; B phụ trách một khách hết hạn 11/12
   **When** A gọi `GET /stats/expiring?range=` lần lượt `today`, `warn`, `7d`, `30d`, `expired`
   **Then** `today` trả H1; `warn` trả H1, H2, H3; `7d` trả H1–H4; `30d` trả H1–H5; `expired` trả H7, H8; H6, H9, H10 và khách của B không ở tab nào
   **And** số dòng `warn` bằng `counts.EXPIRING_SOON`, số dòng `expired` bằng `counts.EXPIRED` của `GET /customers` do A gọi cùng lúc; phản hồi dạng `{ items, total, page, pageSize }`, mỗi dòng như một dòng của danh sách khách (mã, họ tên, username, gói, hạn, số ngày còn lại, trạng thái; Người phụ trách chỉ có với ADMIN); tab sắp hết hạn sắp hạn gần nhất trước, tab `expired` sắp hạn mới nhất trước; `range=abc` nhận `400 VALIDATION_ERROR`; ma trận phạm vi có dòng cho `GET /stats/expiry-calendar`, `GET /stats/expiring` và `GET /stats/expiring?format=xlsx`

3. **Trang Lịch hết hạn** (R4; TCCN 2; UX 1, 3.9)
   **Given** dữ liệu của TCCN 1, 2, người dùng là A
   **When** A mở `/expiry`, chọn từng tab, rồi tab Lịch, sang tháng sau rồi về tháng 12, bấm ô 15/12
   **Then** có các tab Hôm nay · Trong 2 ngày · 7 ngày · 30 ngày · Đã hết hạn chưa gia hạn · Lịch (số ngày lấy từ `warnDays`); chế độ Lịch là Ant `Calendar` dạng tháng, ô có khách hiện badge số khách tô màu theo mức (Open question ở Notes); bấm ô 15/12 hiện bên dưới đúng 3 khách của ngày đó (K2, K3 bị khóa, H4), bằng badge của ô
   **And** mỗi dòng ở tab và ở danh sách theo ngày có nút [Gia hạn] mở `RenewModal` (Story 2.9) của khách đó; gia hạn xong thì danh sách và lịch tải lại; tab đang mở nằm trên URL (ví dụ `/expiry?tab=warn`), mở thẳng URL đó ra đúng tab; giá trị `tab` lạ mở tab Hôm nay

4. **Xuất Excel danh sách** (R4; TCCN 3; R1)
   **Given** A có 25 khách trong tab `30d`
   **When** A bấm [Xuất Excel] ở tab 30 ngày (`GET /stats/expiring?range=30d&format=xlsx`)
   **Then** tải file `lich-het-han_<ngày VN>.xlsx` đủ 25 dòng (không phân trang), cùng thứ tự với tab
   **And** file của nhân viên B không có khách của A; danh sách theo ngày ở chế độ Lịch xuất được bằng `GET /customers?expiresFrom=<ngày>&expiresTo=<ngày>&format=xlsx` (Story 6.1)

5. **Đổi đích hộp thoại tóm tắt** (R4; TCCN 4; FR-93; Story 5.3 TCCN 2)
   **Given** hộp thoại tóm tắt sau khi đăng nhập (Story 5.3) đang hiện
   **When** bấm [Xem danh sách] khi `expiringSoon` > 0; và (lượt khác) khi `expiringSoon` = 0, `expired` > 0
   **Then** lượt đầu mở `/expiry` tab "Trong {warnDays} ngày"; lượt sau mở tab "Đã hết hạn chưa gia hạn"; hộp thoại đóng
   **And** nút không còn mở `/customers?status=…`; mở thẳng `/customers?status=EXPIRING_SOON` vẫn lọc như Story 5.3

## Boundaries

- Thẻ "Sắp hết hạn", "Đã hết hạn" của Dashboard mở `/expiry?tab=warn`, `/expiry?tab=expired`: Story 6.2 làm phía Dashboard, story này chỉ bảo đảm URL có tab.
- Gia hạn: dùng nguyên `RenewModal` và luồng xác nhận của Story 2.9, không viết lại.
- Must not change: điều kiện, số đếm thẻ và bộ lọc của danh sách khách (Story 2.4); số và cách hiện hộp thoại tóm tắt, chỉ đổi đích nút (Story 5.3); cron và điều kiện thông báo (Story 5.1).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 6, Story 6.4; Epic 5, Story 5.3 TCCN 2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1 (nguyên tắc 2, màu theo số ngày còn lại), 3.1 (Modal tóm tắt), 3.6 (Gia hạn), 3.9 (Lịch hết hạn), 5
- architecture — docs/planning/architecture.md mục 6.2, 6.3, 7.1 (Thống kê: `expiry-calendar`, `expiring`), 9 (điều kiện `EXPIRED`), 10 (SQL lịch hết hạn)
- prd — docs/planning/PRD.md mục 5.9 (FR-93), 5.10 (FR-105)
- decision — _bmad-output/initiative-license-system/tickets/epic-web-notifications/epic-web-notifications.md, section Notes (Decision 2026-12-03: đổi đích ở Story 6.4); _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10: khách thử tính vào sắp hết hạn)
- rules — AGENTS.md quy tắc 1, 2, 5

## Notes

- Open question: tab "Đã hết hạn chưa gia hạn" gồm những ai. Phương án: (a) mọi khách đã hết hạn, chưa khóa, chưa xóa (bằng bộ lọc "Hết hạn" của danh sách khách và thẻ "Đã hết hạn" của Dashboard); (b) chỉ khách hết hạn trong 7 ngày qua (bằng số "vừa hết hạn" của hộp thoại, điều kiện cron `EXPIRED`). Build không người giám sát làm theo (a) (TCCN 2, 5); khi đó số Y trong hộp thoại có thể nhỏ hơn số dòng của tab, như Notes của Story 5.3 đã chấp nhận.
- Open question: badge "màu theo mức" (UX 3.9, FR-105). Phương án: (a) theo số ngày còn lại của ngày đó, cùng thang màu UX mục 1 nguyên tắc 2 (ngày đã qua: đỏ; còn ≤ `warnDays` ngày: cam; ≤ 7 ngày: vàng; > 7 ngày: xanh lá); (b) theo số khách trong ngày (càng nhiều càng đậm). Build không người giám sát làm theo (a).
- Assumption: `warn` dùng đúng `customerStatusWhere(EXPIRING_SOON, now, warnDays)` và `expired` dùng `customerStatusWhere(EXPIRED, …)` (`apps/api/src/modules/customers/customer-status.ts`), ghép qua `CustomerScopeService.customerWhere`; `today`, `7d`, `30d` dùng `{ locked: false, expiresAt: { gt: now, lt: vnStartOfDayAfter(now, N + 1) } }` với N = 0, 7, 30 (loại khách bị khóa như `warn`; gồm khách dùng thử theo Decision 2026-12-05).
- Assumption: danh sách khi bấm một ngày ở chế độ Lịch dùng `GET /customers?expiresFrom=<ngày>&expiresTo=<ngày>` (Story 2.4: cùng phạm vi, ngày giờ VN, gồm cả khách bị khóa), để số dòng bằng badge (SQL lịch ở architecture mục 10 không loại khách bị khóa). Không thêm tham số ngày vào `/stats/expiring`.
- Assumption: tab sắp hết hạn (`today`, `warn`, `7d`, `30d`) sắp hạn gần nhất trước, tab `expired` sắp hạn mới nhất trước (vừa hết hạn lên đầu), cùng hạn thì theo mã; giá trị `tab` lạ trên URL mở tab Hôm nay.
- Assumption: Admin có ô chọn nhân viên của Story 6.3 trên trang này (PRD mục 5.10 "Admin có thêm bộ lọc Nhân viên"); `staffId` lọc theo người phụ trách (`ownerId`), bị bỏ qua với STAFF (architecture 7.1, 10).
- Lịch dùng SQL thô của architecture mục 10 qua `$queryRaw` có tham số; với STAFF luôn thêm `ownerId = user.id`, với ADMIN có `staffId` thì `ownerId = staffId` (architecture 6.3, "Thống kê SQL thô"). `month` dạng `YYYY-MM`, khoảng tháng tính theo giờ VN.
- `warnDays` phía API đọc từ `SettingsService.get('license')` (module Settings không global, phải import); phía web dùng `useWarnDays()` (`apps/admin/src/hooks/use-warn-days.ts`) cho nhãn tab. `now` lấy từ `CLOCK`.
- Thẻ trạng thái và số ngày còn lại dùng `StatusTag`, `DaysLeftTag` (`apps/admin/src/components/`), số ngày do server tính.
- Hộp thoại tóm tắt và nút [Xem danh sách] là code của Story 5.3 (chưa build lúc viết ticket này); chỉ đổi đích điều hướng, giữ luồng một lần mỗi phiên.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): mở `/expiry` bằng một nhân viên có khách sắp hết hạn, xem lịch tháng, bấm một ngày, gia hạn một khách từ danh sách; đăng nhập lại để thấy hộp thoại mở đúng tab. Ghi kết quả vào Dev Notes.
