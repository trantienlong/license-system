---
id: 8
type: story
title: "Doanh số và hoa hồng nhân viên"
parent: epic-stats-reports
covers: [R8]
after: [3, '1.10', '2.9']
refined: true
hitl: false
risk: high
---

# Doanh số và hoa hồng nhân viên

## Description

Admin mở trang Hoa hồng (`/stats/commission`), chọn khoảng thời gian và thấy, với từng người được tính doanh số, số đơn, thực thu, tỉ lệ và tiền hoa hồng, kèm dòng tổng (FR-106); nhân viên mở cùng trang chỉ thấy dòng của mình. Tỉ lệ lấy từ `Order.commissionRate` mà Story 2.9 chốt lúc xác nhận, nên đổi tỉ lệ của nhân viên không làm đổi các tháng cũ; tiền hoa hồng tính bằng Decimal / `numeric`, làm tròn xuống tới đồng (architecture mục 10). Trang dùng `DateRangeFilter`, module thống kê của Story 6.3 và `ExportService` của Story 6.1.

## Requirements

1. **Nhóm theo người được tính doanh số và tỉ lệ đã chốt** (R8; TCCN 1; FR-106; architecture 10; C4)
   **Given** tỉ lệ của A là 10%, của B là 12,5%; trong tháng 12/2026 giờ VN: A xác nhận Đ1 (thực thu 333.335 ₫) và Đ2 (500.000 ₫); Admin xác nhận thay Đ3 do A tạo (100.005 ₫, `creditedToId` = A, `commissionRate` = 10); sau đó Admin đổi tỉ lệ của A thành 15% và A xác nhận Đ4 (200.000 ₫); B xác nhận Đ5 (1.000.001 ₫); Admin tạo và xác nhận Đ6 (400.000 ₫, `creditedToId` = Admin, tỉ lệ 0); Đ7 của A (900.000 ₫) bị void; Đ8 của A (200.000 ₫, `commissionRate` = 10) trả lúc 23:30 ngày 30/11/2026 giờ VN
   **When** ADMIN gọi `GET /stats/commission?from=2026-12-01&to=2026-12-31` (test chạy với `TZ=UTC`)
   **Then** nhận ba dòng, mỗi người một dòng: A — 4 đơn, thực thu 1.133.340 ₫, tỉ lệ "10% · 15%", hoa hồng 123.334 ₫; B — 1 đơn, 1.000.001 ₫, 12,5%, 125.000 ₫; Admin — 1 đơn, 400.000 ₫, 0%, 0 ₫
   **And** dòng tổng có 6 đơn, thực thu 2.533.341 ₫, hoa hồng 248.334 ₫; Đ7 và Đ8 không được tính; hoa hồng của A là Σ(thực thu × tỉ lệ đã chốt của từng đơn) / 100 rồi làm tròn xuống một lần (làm tròn từng đơn sẽ ra 123.333 ₫)

2. **Đổi tỉ lệ không làm đổi số cũ** (R8; TCCN 1)
   **Given** dữ liệu của TCCN 1
   **When** Admin đổi tỉ lệ của A thành 20% rồi gọi lại `GET /stats/commission?from=2026-12-01&to=2026-12-31`
   **Then** ba dòng và dòng tổng giống hệt TCCN 1
   **And** gọi với `from=2026-11-30&to=2026-11-30` chỉ có dòng A — 1 đơn, 200.000 ₫, 10%, 20.000 ₫ (Đ8, tỉ lệ đã chốt trên đơn)

3. **Nhân viên chỉ thấy dòng của mình** (R8; TCCN 2; PRD mục 3; C1)
   **Given** dữ liệu của TCCN 1
   **When** A gọi `GET /stats/commission?from=2026-12-01&to=2026-12-31`, rồi gọi thêm `staffId=<B>`; B gọi cùng khoảng; ADMIN gọi với `staffId=<B>`
   **Then** A nhận đúng dòng của A và dòng tổng 4 đơn, 1.133.340 ₫, 123.334 ₫ ở cả hai lượt; B nhận dòng của B và dòng tổng của B; ADMIN với `staffId=<B>` nhận đúng dòng của B
   **And** không nhân viên nào thấy dòng của Admin hay người khác; ADMIN không lọc thấy cả dòng Admin (TCCN 1); phản hồi chỉ có số tổng hợp, không có danh sách đơn; ma trận phạm vi có dòng cho `GET /stats/commission` và `GET /stats/commission?format=xlsx`

4. **Tham số sai** (R8; C5)
   **Given** người dùng đã đăng nhập
   **When** gọi với `from` > `to`, thiếu `to`, hoặc ngày sai dạng
   **Then** nhận `400 VALIDATION_ERROR`
   **And** khoảng không có đơn nào trả không dòng nào và dòng tổng bằng 0

5. **Trang Hoa hồng** (R8; TCCN 3; UX 2, 3.10)
   **Given** ADMIN và nhân viên A, dữ liệu của TCCN 1
   **When** mỗi người mở `/stats/commission` (menu Thống kê › Hoa hồng) và chọn "Tháng này"
   **Then** trang có `DateRangeFilter`, [Nhân viên ▾] (chỉ ADMIN) và [Xuất Excel]; bảng cột Nhân viên · Số đơn · Thực thu · Tỉ lệ · Hoa hồng với dòng tổng; tỉ lệ hiện dạng `12,5%` (nhiều mức thì `10% · 15%`), tiền bằng `formatVnd`
   **And** nhân viên A thấy menu và trang với dòng của mình, không có ô Nhân viên; nhân viên đã xóa vẫn có dòng với tên kèm "(đã xóa)" ở trang của ADMIN (Assumption ở Notes)

6. **Xuất Excel hoa hồng** (R8; TCCN 3; R1)
   **Given** dữ liệu của TCCN 1
   **When** ADMIN bấm [Xuất Excel] (`GET /stats/commission?from=2026-12-01&to=2026-12-31&format=xlsx`)
   **Then** tải file `hoa-hong_<ngày VN>.xlsx` có ba dòng như TCCN 1 và dòng tổng; cột tiền định dạng `#,##0`, cột tỉ lệ ghi như trên trang ("10% · 15%", "12,5%", "0%")
   **And** A xuất chỉ có dòng của A và dòng tổng của A

## Boundaries

- Chốt `creditedToId` và `commissionRate` vào đơn lúc xác nhận: Story 2.9 (TCCN 9, 13). Sửa tỉ lệ của nhân viên: Story 1.10. Story này chỉ đọc.
- Doanh thu theo kỳ, gói: Story 6.3.
- Must not change: `Order.commissionRate`, `creditedToId` của đơn đã xác nhận; tỉ lệ trên trang Nhân viên (Story 1.10).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R8)
- epics — docs/planning/epics.md › Epic 6, Story 6.8 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 2 (menu Hoa hồng cho nhân viên), 3.10 (Hoa hồng), 5
- architecture — docs/planning/architecture.md mục 5 (`Order.commissionRate`, `creditedToId`, `AdminUser.commissionRate`), 6.3, 10
- prd — docs/planning/PRD.md mục 3, 5.10 (FR-106)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 2.9); _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 2.10
- rules — AGENTS.md quy tắc 1, 6

## Notes

- Open question: trong khoảng đã chọn, một người có thể có đơn ở nhiều tỉ lệ (tỉ lệ đổi giữa kỳ), nhưng UX 3.10 chỉ có một cột Tỉ lệ. Phương án: (a) mỗi người một dòng (đúng chữ TCCN 1 "nhóm theo người được tính doanh số"), cột Tỉ lệ liệt kê các mức đã chốt tăng dần ("10% · 15%"), hoa hồng tính theo tỉ lệ của từng đơn; (b) mỗi cặp (người, tỉ lệ) một dòng, để thực thu × tỉ lệ = hoa hồng trên từng dòng. Build không người giám sát làm theo (a) (TCCN 1, 5, 6).
- Assumption: tiền hoa hồng của một dòng = `floor(Σ(amountReceived × commissionRate) / 100)` trên mọi đơn của người đó trong khoảng; dòng tổng = tổng tiền hoa hồng các dòng (để cộng tay khớp bảng). Tính trong SQL bằng `numeric` hoặc bằng `Prisma.Decimal`, không đổi sang float trước khi làm tròn; kết quả đổi sang `number` sau khi kiểm tra `Number.isSafeInteger`.
- Assumption: đơn hoàn tất có `commissionRate` null (không có ở dữ liệu đúng của Story 2.9) tính như tỉ lệ 0. Tài khoản Admin có `commissionRate` mặc định 0 (Story 1.10, architecture mục 5).
- Assumption: khoảng ngày là ngày giờ VN theo `paidAt`, tính cả hai đầu, như Story 6.3; ADMIN có `staffId` (ô chọn nhân viên của Story 6.3, PRD mục 5.10) để chỉ xem dòng của một người, lọc theo `creditedToId`; `staffId` bị bỏ qua với STAFF (architecture 7.1).
- Assumption: dòng của nhân viên đã xóa vẫn hiện (doanh số đã phát sinh), tên lấy từ `AdminUser` kể cả đã xóa mềm, kèm "(đã xóa)"; dòng sắp theo tên người.
- Lọc theo `o."creditedToId"` và chỉ trả số tổng hợp, không qua `CustomerScopeService` (ngoại lệ AGENTS.md quy tắc 1; architecture 6.3, mục 10); tính cả đơn của khách đã xóa mềm, giống Story 6.3 (Notes).
- Tỉ lệ hiện bằng hàm của `apps/admin/src/pages/staff/format-percent.ts` (Story 1.10, ví dụ `10,5%`); nên chuyển hàm này sang `apps/admin/src/utils/` khi dùng chung.
- Trang `/stats/commission` đã có trong menu với `adminOnly: false` (`apps/admin/src/navigation.ts`); đăng ký trang ở `PAGE_COMPONENTS` (`apps/admin/src/router.tsx`).
- Kiểm tra thêm (risk high): với dữ liệu TCCN 1, tổng thực thu của từng người ở trang Hoa hồng bằng thực thu của `GET /stats/revenue?staffId=<người đó>` cùng khoảng (Story 6.3); cộng tay cột Hoa hồng trong file Excel bằng dòng tổng. Ghi kết quả vào Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): đăng nhập bằng một nhân viên và bằng Admin, xem trang Hoa hồng tháng này; mở file Excel. Ghi kết quả vào Dev Notes.
- Story 6.3: lọc người được tính doanh số qua CustomerScopeService.creditedStaffId(user, staffId) (ADMIN staffId hoặc null, STAFF luôn chính mình); thêm service, route vào StatsModule (apps/api/src/modules/stats, controller admin/stats); web dùng DateRangeFilter + defaultDateRange và mẫu trang pages/stats/revenue-page.tsx.
