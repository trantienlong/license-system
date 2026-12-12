---
id: 5
type: story
title: "Thống kê sử dụng"
parent: epic-stats-reports
covers: [R5]
after: [3, '2.5', '3.2', '3.3', '3.7']
refined: true
hitl: false
risk: medium
---

# Thống kê sử dụng

## Description

Người dùng mở trang Sử dụng (`/stats/usage`) để xem trong khoảng ngày đã chọn: số khách hoạt động theo ngày (DAU), tổng giờ dùng theo ngày và theo tháng, thời lượng trung bình mỗi phiên, top 20 khách dùng nhiều nhất, phân bố phiên bản app và hệ điều hành, lọc theo gói và (Admin) nhân viên (FR-101). Trong chi tiết khách, tab Sử dụng hiện biểu đồ cột phút mỗi ngày trong 30 hoặc 90 ngày, tổng giờ và số phiên (FR-24). Số liệu đọc từ `UsageDaily` và `ClientSession` mà Story 3.2, 3.3 ghi; trang dùng module thống kê, `DateRangeFilter`, ô chọn nhân viên của Story 6.3 và `ExportService` của Story 6.1. Story 6.6 thêm tab cạnh tab này, Story 6.7 mở tab này từ bảng theo tài khoản.

## Requirements

1. **Chuỗi theo ngày và tháng** (R5; TCCN 1; FR-101; C1, C3)
   **Given** `UsageDaily`: K1 của A ngày 08/12/2026 120 phút 2 phiên, ngày 09/12 60 phút 1 phiên; K2 của A ngày 09/12 30 phút 1 phiên; K3 của B ngày 09/12 90 phút 3 phiên; K1 ngày 30/11 45 phút 1 phiên
   **When** A gọi `GET /stats/usage?from=2026-12-08&to=2026-12-09`; ADMIN gọi cùng khoảng; ADMIN gọi với `staffId=<B>`; A gọi với `from=2026-11-30&to=2026-12-09`
   **Then** A nhận DAU 08/12: 1, 09/12: 2; tổng phút 08/12: 120, 09/12: 90; trung bình mỗi phiên 52,5 phút (210 phút / 4 phiên); ADMIN nhận DAU 09/12: 3, tổng phút 09/12: 180, trung bình 300 / 7 ≈ 42,9 phút; ADMIN với `staffId=<B>` chỉ có số của K3
   **And** lượt cuối của A có tổng phút theo tháng: 11/2026 45 phút, 12/2026 210 phút; ngày trong khoảng không có dữ liệu có DAU 0 và 0 phút; B không bao giờ thấy phút của K1, K2

2. **Top 20 khách** (R5; TCCN 1; FR-101)
   **Given** A phụ trách 25 khách có số phút khác nhau trong khoảng; B phụ trách một khách có số phút lớn nhất
   **When** A gọi `GET /stats/usage` với khoảng đó
   **Then** danh sách top có đúng 20 khách của A, nhiều phút nhất trước, mỗi dòng có mã, họ tên, tổng phút
   **And** khách của B không có trong danh sách của A; ADMIN thấy khách của B đứng đầu

3. **Phân bố phiên bản và hệ điều hành** (R5; TCCN 1; FR-101)
   **Given** khách của A có 3 phiên bắt đầu trong khoảng với phiên bản 1.2.0 trên máy có hệ điều hành "macOS 14", 1 phiên phiên bản 1.1.0 và 1 phiên không có phiên bản, cả hai trên máy "macOS 15"; 1 phiên phiên bản 1.0.0 bắt đầu trước khoảng
   **When** A gọi `GET /stats/usage` với khoảng đó
   **Then** phân bố phiên bản là 1.2.0: 3, 1.1.0: 1, "Không rõ": 1; phân bố hệ điều hành là macOS 14: 3, macOS 15: 2
   **And** phiên bắt đầu ngoài khoảng và phiên của khách ngoài phạm vi không được đếm

4. **Lọc gói và tham số sai** (R5; FR-101; C5)
   **Given** K1 có gói hiện tại "1 tháng", K2 có gói "1 năm"
   **When** A gọi với `planId=<gói 1 tháng>`; với `from` > `to`; thiếu `from`
   **Then** lượt đầu chỉ có số của K1
   **And** hai lượt sau nhận `400 VALIDATION_ERROR`; ma trận phạm vi có dòng cho `GET /stats/usage` và `GET /stats/usage?format=xlsx`

5. **Tab Sử dụng của chi tiết khách** (R5; TCCN 2; FR-24; UX 3.5)
   **Given** hôm nay 10/12/2026 giờ VN; K1 của A có `UsageDaily` trong 30 ngày gần nhất tổng 600 phút, 12 phiên, và một dòng 40 ngày trước 100 phút, 2 phiên
   **When** A gọi `GET /customers/<K1>/usage?days=30`, rồi `days=90`; B gọi `GET /customers/<K1>/usage?days=30`; A gọi `days=7`
   **Then** `days=30` trả đúng 30 điểm theo ngày giờ VN kết thúc 10/12 (ngày không dùng là 0), tổng 10 giờ, 12 phiên; `days=90` trả 90 điểm, tổng 700 phút, 14 phiên
   **And** B nhận `404` giống id không tồn tại; `days=7` nhận `400 VALIDATION_ERROR`; ma trận phạm vi có dòng cho `GET /customers/:id/usage`; tab Sử dụng hiện biểu đồ cột phút / ngày, nút chọn 30 / 90 ngày, tổng giờ, số phiên

6. **Trang Thống kê sử dụng** (R5; TCCN 3; UX 3.10)
   **Given** ADMIN và nhân viên A, dữ liệu của TCCN 1–3
   **When** mỗi người mở `/stats/usage` và đổi khoảng thời gian, gói
   **Then** trang có thanh lọc [Khoảng thời gian] [Gói ▾] [Nhân viên ▾ (chỉ ADMIN)] [Xuất Excel], thẻ tổng (tổng giờ, trung bình mỗi phiên), biểu đồ đường DAU, biểu đồ cột tổng giờ, bảng top khách (bấm một dòng mở chi tiết khách, tab Sử dụng), hai biểu đồ tròn phiên bản và hệ điều hành
   **And** mỗi lần đổi bộ lọc gửi lại đúng `from`, `to`, `planId`, `staffId`; A không có ô Nhân viên

7. **Xuất Excel** (R5; R1; Open question ở Notes, phương án a)
   **Given** dữ liệu của TCCN 1
   **When** A bấm [Xuất Excel] (`GET /stats/usage?from=2026-12-08&to=2026-12-09&format=xlsx`)
   **Then** tải file `su-dung_<ngày VN>.xlsx`, mỗi ngày một dòng: Ngày, Số khách hoạt động, Tổng giờ, Số phiên
   **And** số trùng với JSON cùng tham số; file của B không có số của khách A

## Boundaries

- Ghi `UsageDaily` (phút, phiên), `ClientSession`, `Device`: Story 3.2, 3.3. Story này chỉ đọc.
- Tab Thiết bị và Phiên đăng nhập của chi tiết khách: Story 3.7; tab Lịch sử đăng nhập: Story 6.6.
- Must not change: các tab khác của chi tiết khách (Story 2.5, 2.12, 3.7) và cách đếm phút của heartbeat (Story 3.3).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 6, Story 6.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.5 (tab Sử dụng), 3.10 (khung chung, Sử dụng), 5
- architecture — docs/planning/architecture.md mục 5 (`UsageDaily`, `ClientSession`, `Device`), 6.3, 7.1 (`/customers/:id/usage`, Thống kê), 7.3 (bước 6), 7.4
- prd — docs/planning/PRD.md mục 5.3 (FR-24), 5.10 (FR-101)
- rules — AGENTS.md quy tắc 1, 5

## Notes

- Open question: TCCN 6.5 không nêu Excel, nhưng UX 3.10 đặt [Xuất Excel] trên mọi trang thống kê và PRD mục 5.10 ghi "mọi bảng đều xuất được Excel". Phương án: (a) xuất chuỗi theo ngày (Ngày, Số khách hoạt động, Tổng giờ, Số phiên); (b) xuất bảng top khách; (c) không xuất. Build không người giám sát làm theo (a) (TCCN 7).
- Assumption: DAU của một ngày là số khách có dòng `UsageDaily` ngày đó (dòng chỉ có khi heartbeat cộng phút hoặc đăng nhập cộng phiên; architecture 7.3 bước 6, 7.4).
- Assumption: thời lượng trung bình mỗi phiên = Σ `minutes` / Σ `sessions` của `UsageDaily` trong khoảng (đăng nhập thành công cộng `sessions += 1`, architecture 7.3 bước 6); không có phiên thì hiện "—". Giờ hiện bằng phút / 60, một chữ số thập phân.
- Assumption: phân bố đếm số phiên có `startedAt` trong khoảng (ngày giờ VN); phiên bản lấy từ `ClientSession.appVersion`, hệ điều hành từ `Device.os` của thiết bị của phiên; giá trị rỗng là "Không rõ".
- Assumption: lọc gói theo gói hiện tại của khách (`Customer.currentPlanId`); `staffId` lọc theo người phụ trách (số liệu về khách theo người phụ trách hiện tại, PRD mục 5.10), bị bỏ qua với STAFF; khách đã xóa mềm không tính (architecture 6.3).
- `UsageDaily` chưa có quan hệ Prisma tới `Customer` (chỉ có cột `customerId`, `apps/api/prisma/schema.prisma`): lọc phạm vi bằng SQL thô có tham số `JOIN "Customer"` với điều kiện người phụ trách và `deletedAt`, không thêm migration quan hệ (Decision 2026-12-10 ở Notes của epic). `ClientSession` đã có quan hệ `customer`, `device`.
- `UsageDaily.date` là `@db.Date` và đã là ngày giờ VN (architecture 7.4): so sánh trực tiếp với `from`, `to` dạng `YYYY-MM-DD`, không đổi múi giờ lần nữa; Prisma trả cột này là `Date` lúc 00:00 UTC, đọc ngày bằng các thành phần UTC. Test chạy với `TZ=UTC`.
- `GET /customers/:id/usage` lấy khách bằng `CustomerScopeService.findCustomerOrThrow` (404 khi ngoài phạm vi), `days` chỉ nhận 30 hoặc 90. Tab đặt trong trang chi tiết khách của Story 2.5 (cùng trang với tab của Story 2.12, 3.7); tab đang mở nên nằm trên URL (ví dụ `?tab=usage`) để Story 6.7 và bảng top khách mở thẳng tab này.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): sau khi có dữ liệu từ client tham chiếu hoặc dữ liệu mẫu, xem trang Sử dụng và tab Sử dụng của một khách trên trình duyệt. Ghi kết quả vào Dev Notes.
- Story 6.3: bộ lọc thời gian dùng chung là DateRangeFilter + defaultDateRange (apps/admin/src/components/date-range-filter.tsx, utils/date-range-presets.ts); kỳ ngày/tháng/năm và giới hạn kỳ: STATS_GROUP_BY, STATS_MAX_PERIODS, statsPeriods, formatStatsPeriod (packages/shared/src/schemas/stats.ts); thêm route vào StatsModule.
