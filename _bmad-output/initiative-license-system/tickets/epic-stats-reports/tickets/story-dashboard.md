---
id: 2
type: story
title: "Dashboard"
parent: epic-stats-reports
covers: [R2]
after: [3, 4, '1.10', '2.4', '2.9', '2.10', '3.2', '3.3']
refined: true
hitl: false
risk: high
---

# Dashboard

## Description

Admin và nhân viên mở trang đầu (`/`) thấy hàng thẻ số, lưới biểu đồ và hai danh sách nhanh của FR-100 trong phạm vi của mình; Admin lọc toàn trang theo một nhân viên (UX 3.2). Số về khách tính theo người phụ trách hiện tại, cùng điều kiện với danh sách khách (Story 2.4); số tính từ đơn hoàn tất (doanh thu, số đơn, khách mới, top 5) tính cho `creditedToId` bằng truy vấn của Story 6.3. Thẻ "Sắp hết hạn", "Đã hết hạn" mở trang Lịch hết hạn của Story 6.4. Phản hồi được cache 60 giây theo người gọi, và nhân viên không bao giờ thấy số của người khác qua cache.

## Requirements

1. **Thẻ về khách khớp danh sách khách** (R2; TCCN 1, 5; FR-100; C1, C2)
   **Given** `warnDays` = 2, giờ hiện tại 10:00 ngày 10/12/2026 giờ VN; nhân viên A phụ trách K1 đang hoạt động (còn 30 ngày), K2 dùng thử còn 1 ngày, K3 trả phí còn 2 ngày, K4 hết hạn hôm qua, K5 chờ thanh toán, K6 bị khóa; B phụ trách K7 đang hoạt động, K8 đã hết hạn; K1 có phiên chưa kết thúc với heartbeat cuối 5 phút trước; K3 có phiên chưa kết thúc với heartbeat 15 phút trước và một phiên đã kết thúc có heartbeat 1 phút trước; K7 có phiên chưa kết thúc với heartbeat 2 phút trước
   **When** A, B, ADMIN lần lượt gọi `GET /stats/dashboard`, rồi ADMIN gọi với `staffId=<A>`, rồi A gọi với `staffId=<B>`
   **Then** A nhận Tổng khách 6, Đang hoạt động 1, Dùng thử 1, Sắp hết hạn 2, Đã hết hạn 1, Chờ thanh toán 1, Đang online 1; B nhận Tổng 2, Đang hoạt động 1, Đã hết hạn 1, Đang online 1, các thẻ còn lại 0; ADMIN nhận Tổng 8, Đang hoạt động 2, Dùng thử 1, Sắp hết hạn 2, Đã hết hạn 2, Chờ thanh toán 1, Đang online 2
   **And** sáu thẻ đầu của mỗi người bằng `counts` (`ALL`, `ACTIVE`, `TRIAL`, `EXPIRING_SOON`, `EXPIRED`, `PENDING_PAYMENT`) của `GET /customers` khi chính người đó gọi; ADMIN với `staffId=<A>` nhận đúng số của A; A gửi `staffId=<B>` vẫn nhận số của A

2. **Doanh thu và số đơn theo người được tính doanh số** (R2; TCCN 1, 5; PRD mục 5.10; architecture 10; C1, C3)
   **Given** giờ hiện tại ngày 10/12/2026 giờ VN, test chạy với `TZ=UTC`; đơn hoàn tất: Đ1 500.000 ₫ do A được tính, trả 09:00 hôm nay; Đ2 300.000 ₫ do A được tính, trả 05/12, khách của đơn sau đó được chuyển sang B; Đ3 200.000 ₫ do B được tính, trả hôm nay; Đ4 400.000 ₫ do A được tính, trả 23:30 ngày 30/11/2026 giờ VN; Đ5 100.000 ₫ do A được tính, trả 00:30 ngày 01/12/2026 giờ VN; Đ6 1.000.000 ₫ do A được tính, trả hôm nay rồi bị void
   **When** A, B, ADMIN gọi `GET /stats/dashboard`, rồi ADMIN gọi với `staffId=<A>`
   **Then** A nhận Doanh thu hôm nay 500.000 ₫, Doanh thu tháng 900.000 ₫ (tháng trước 400.000 ₫, +125%), Số đơn tháng 3; B nhận 200.000 ₫, 200.000 ₫ (tháng trước 0, không hiện phần trăm), 1 đơn (Đ2 không tính cho B); ADMIN nhận 700.000 ₫, 1.100.000 ₫ (tháng trước 400.000 ₫, +175%), 4 đơn
   **And** ADMIN với `staffId=<A>` nhận đúng số của A; Đ6 không tính ở đâu; Top 5 nhân viên của ADMIN (tháng này) là A 900.000 ₫ rồi B 200.000 ₫, phản hồi của STAFF không có trường top 5

3. **Biểu đồ** (R2; TCCN 1; FR-100; C3)
   **Given** dữ liệu của TCCN 2, thêm Đ7 400.000 ₫ loại `NEW` do A được tính (gói "1 tháng"), trả 15/10/2026; khách của A có 3 lượt đăng nhập thành công ngày 08/12 và 1 lượt thất bại ngày 09/12; khách của B có 2 lượt thành công ngày 09/12
   **When** A và ADMIN gọi `GET /stats/dashboard`
   **Then** phản hồi có: doanh thu 30 ngày (30 điểm theo ngày giờ VN, kết thúc hôm nay, ngày không có đơn là 0); doanh thu 12 tháng (12 điểm, kết thúc tháng này); khách mới theo tháng (12 điểm, đếm đơn `NEW` hoàn tất); lượt đăng nhập 30 ngày (30 điểm, chỉ lượt thành công của khách trong phạm vi); tỉ trọng doanh thu tháng này theo gói (đơn không gói ghi "Tự nhập")
   **And** của A: điểm 10/2026 của "khách mới" là 1, điểm 08/12 của "lượt đăng nhập" là 3, điểm 09/12 là 0; của ADMIN: điểm 09/12 của "lượt đăng nhập" là 2; mọi điểm tiền của A và B tính theo `creditedToId` như TCCN 2

4. **Danh sách nhanh** (R2; TCCN 1; FR-100; UX 3.2, 3.6)
   **Given** A phụ trách 12 khách sắp hết hạn và 11 đơn chờ thanh toán; B phụ trách 1 khách sắp hết hạn và 1 đơn chờ
   **When** A mở Dashboard
   **Then** bảng "Sắp hết hạn" có 10 dòng, hạn gần nhất trước, chỉ khách của A, mỗi dòng có nút [Gia hạn] mở `RenewModal` (Story 2.9) của khách đó; bảng "Đơn chờ thanh toán" có 10 dòng, chỉ đơn của khách A phụ trách, mỗi dòng có nút [Xác nhận] mở luồng xác nhận có khối tóm tắt hạn trước → hạn sau và số tiền (Story 2.9)
   **And** gia hạn hoặc xác nhận xong thì hai bảng tải lại và khách, đơn vừa xử lý không còn ở đó (Open question ở Notes, phương án b)

5. **Cache không lộ số giữa nhân viên** (R2; TCCN 1, 4; architecture 10; architect-review mục 3.2; C1)
   **Given** đồng hồ giả (`CLOCK`) cố định; A và B có số liệu khác nhau như TCCN 1, 2
   **When** A gọi `GET /stats/dashboard`; ngay sau đó (cache của A còn hiệu lực) B gọi; ADMIN gọi không `staffId`, rồi với `staffId=<A>`, rồi với `staffId=<B>`; sau đó A có thêm một đơn hoàn tất 50.000 ₫ hôm nay và gọi lại sau 30 giây, rồi sau 61 giây
   **Then** B nhận đúng số của B; mỗi lượt của ADMIN nhận đúng số của toàn hệ thống, của A, của B
   **And** A nhận Doanh thu hôm nay 500.000 ₫ ở lượt sau 30 giây (cache) và 550.000 ₫ ở lượt sau 61 giây; ma trận phạm vi có dòng cho `GET /stats/dashboard` (STAFF và ADMIN đều 200) và e2e "B gọi ngay sau A" so nội dung phản hồi

6. **Trang Dashboard** (R2; TCCN 2, 3; UX 1, 3.2, 5)
   **Given** ADMIN và nhân viên A đã đăng nhập
   **When** mỗi người mở `/`
   **Then** hàng thẻ theo thứ tự UX 3.2 (4 cột, xuống dòng): Tổng khách · Đang hoạt động · Dùng thử · Sắp hết hạn (cam) · Đã hết hạn (đỏ) · Chờ thanh toán · Đang online · Doanh thu hôm nay · Doanh thu tháng (± % so tháng trước) · Số đơn tháng; lưới biểu đồ 2 cột như UX 3.2; hai bảng nhỏ; đang tải hiện Skeleton cho thẻ và bảng
   **And** bấm thẻ Sắp hết hạn mở `/expiry?tab=warn`, bấm thẻ Đã hết hạn mở `/expiry?tab=expired` (Story 6.4); ADMIN có ô "Nhân viên: Tất cả ▾" ở góc phải, chọn A thì cả trang gửi `staffId=<A>`; A không có ô này và không có biểu đồ Top 5 nhân viên

7. **Doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm** (R2; initiative Done when; product-brief mục 6)
   **Given** Admin vừa đăng nhập và đang ở Dashboard
   **When** đếm số cú bấm để xem doanh thu tháng này và danh sách khách sắp hết hạn
   **Then** doanh thu tháng hiện ngay trên thẻ (0 cú bấm); danh sách đầy đủ khách sắp hết hạn mở bằng 1 cú bấm vào thẻ "Sắp hết hạn"
   **And** test giao diện (Vitest) kiểm tra thẻ Doanh thu tháng có mặt khi tải xong và một cú bấm vào thẻ Sắp hết hạn chuyển tới `/expiry?tab=warn`

8. **Xuất Excel thẻ số** (R2; Story 6.1 TCCN 2; R1; Open question ở Notes, phương án b)
   **Given** dữ liệu của TCCN 1, 2
   **When** A gọi `GET /stats/dashboard?format=xlsx`; ADMIN gọi với `staffId=<A>&format=xlsx`
   **Then** cả hai nhận file `dashboard_<ngày VN>.xlsx` một sheet, mỗi thẻ của TCCN 6 một dòng (Chỉ số, Giá trị), số trùng với JSON của chính lượt gọi đó, cột tiền định dạng `#,##0`
   **And** ma trận phạm vi có dòng cho `GET /stats/dashboard?format=xlsx`; trang Dashboard không có nút Xuất Excel

## Boundaries

- Truy vấn doanh thu theo kỳ, `DateRangeFilter`, ô chọn nhân viên: Story 6.3; story này dùng lại, không viết truy vấn doanh thu thứ hai.
- Trang Lịch hết hạn và tab của nó: Story 6.4. `RenewModal`, luồng xác nhận đơn: Story 2.9.
- Trang Dashboard không có nút Xuất Excel (UX 3.2); API vẫn nhận `format=xlsx` (TCCN 8).
- Cache nhiều instance (Redis): ngoài phạm vi (ADR-10).
- Must not change: điều kiện và số đếm của danh sách khách (Story 2.4); số đơn, doanh thu tháng ở trang Nhân viên (Story 1.10).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 6, Story 6.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1 (nguyên tắc 2, 3), 3.2 (Dashboard), 3.6 (Gia hạn), 5
- architecture — docs/planning/architecture.md mục 2 (ADR-10), 6.2, 6.3, 7.1 (Thống kê), 10 ("Đang online", cache dashboard)
- prd — docs/planning/PRD.md mục 5.10 (FR-100)
- brief — docs/planning/product-brief.md mục 6 (≤ 2 cú bấm từ dashboard)
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 3.2 (cache dashboard)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10 và 2.9)
- rules — AGENTS.md quy tắc 1, 2, 5, 6

## Notes

- Open question: "doanh thu tháng này (so với tháng trước)" so với gì. Phương án: (a) cả tháng trước; (b) cùng số ngày đầu tháng trước (1 tới ngày hôm nay). Build không người giám sát làm theo (a) (TCCN 2); tháng trước bằng 0 thì không hiện phần trăm.
- Open question: cache 60 giây làm hai danh sách nhanh cũ sau khi bấm [Gia hạn] / [Xác nhận] ngay trên Dashboard, người dùng có thể gia hạn lần hai cho cùng khách. Phương án: (a) cache cả phản hồi, chấp nhận trễ tới 60 giây; (b) cache thẻ và biểu đồ 60 giây, hai danh sách nhanh đọc mới mỗi lần gọi. Build không người giám sát làm theo (b) (TCCN 4, 5).
- Open question: Dashboard xuất Excel thế nào (Story 6.1 TCCN 2 nói "mọi endpoint thống kê nhận `format=xlsx`", UX 3.2 không có nút). Phương án: (a) không có `format=xlsx`; (b) API nhận `format=xlsx`, trả một sheet mỗi thẻ một dòng (Chỉ số, Giá trị), không thêm nút trên trang; (c) thêm cả nút và hai danh sách nhanh. Build không người giám sát làm theo (b) (TCCN 8), để đúng chữ Story 6.1 TCCN 2 mà không đổi bố cục UX 3.2.
- Assumption: Top 5 nhân viên và tỉ trọng theo gói tính trên tháng này (giờ VN); khi Admin chọn một nhân viên, Top 5 chỉ còn người đó. Top 5 gồm cả tài khoản Admin được tính doanh số và nhân viên đã xóa (tên kèm "(đã xóa)").
- Assumption: "Đang online" đếm số khách (không phải số phiên) trong phạm vi có ít nhất một phiên chưa kết thúc với `lastHeartbeatAt` trong 10 phút gần nhất (architecture mục 10).
- Assumption: "khách mới theo tháng" là số đơn `NEW` hoàn tất theo tháng giờ VN, gắn nhân viên qua `creditedToId` (PRD mục 5.10 xếp "khách mới" vào số liệu tính từ đơn hoàn tất); "lượt đăng nhập 30 ngày" chỉ đếm `LoginEvent` thành công của khách trong phạm vi, theo người phụ trách.
- Assumption: danh sách "Đơn chờ thanh toán" xếp đơn tạo sớm nhất trước (chờ lâu nhất lên đầu); phạm vi theo khách của đơn (`CustomerScopeService.orderWhere`), Admin chọn nhân viên thì lọc theo người phụ trách của khách. Danh sách "Sắp hết hạn" dùng điều kiện `EXPIRING_SOON` như tab `warn` của Story 6.4.
- Thẻ về khách dùng `customerStatusWhere` (`apps/api/src/modules/customers/customer-status.ts`) ghép qua `CustomerScopeService.customerWhere(user, …)`; Admin có `staffId` thì thêm `{ ownerId: staffId }`. `staffId` bị bỏ qua với STAFF (architecture 7.1).
- Doanh thu, số đơn, khách mới, top 5 dùng truy vấn doanh thu của Story 6.3 (lọc `creditedToId`, tính cả đơn của khách đã xóa mềm, xem Notes Story 6.3); doanh thu hôm nay, tháng này, tháng trước theo giờ VN (`vnMonthRange`, `vnStartOfDay` ở `apps/api/src/common/time/vnTime.ts`).
- Cache trong bộ nhớ, khóa `ADMIN:{staffId|all}` hoặc `STAFF:{user.id}` (architecture mục 10), hạn 60 giây đo bằng `CLOCK` để e2e dùng `FakeClock` (`apps/api/test/support/fake-clock.ts`). `staffId` được kiểm tra là UUID trước khi đưa vào khóa; sai dạng thì `400 VALIDATION_ERROR`. Tiền lệ cache trong bộ nhớ: `AdminUserCache` (Story 1.4). Một instance (ADR-10).
- `LoginEvent` chưa có quan hệ Prisma tới `Customer` (`apps/api/prisma/schema.prisma`): biểu đồ lượt đăng nhập lọc phạm vi bằng SQL thô có tham số `JOIN "Customer"` (người phụ trách, `deletedAt IS NULL`), không thêm migration quan hệ (Decision 2026-12-10 ở Notes của epic); Story 6.6 dùng lại cách này.
- Biểu đồ dùng Recharts (Story 6.3 đã cài). Trang thay giữ chỗ `/` qua `PAGE_COMPONENTS` (`apps/admin/src/router.tsx`).
- Kiểm tra thêm (risk high): e2e gọi liên tiếp trong 60 giây A → B → ADMIN → ADMIN `staffId=<B>` → B → A, mỗi lượt so từng thẻ với `GET /customers` (counts) và với `GET /stats/revenue` (Story 6.3) của chính người đó; không lượt nào nhận số của người gọi trước. Ghi kết quả vào Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): xem Dashboard bằng ADMIN và một nhân viên trên trình duyệt; bấm hai thẻ cam, đỏ; gia hạn một khách từ bảng "Sắp hết hạn". Ghi kết quả vào Dev Notes.
- Story 6.3: dùng lại RevenueService.revenue(query, user) (apps/api/src/modules/stats, StatsModule export RevenueService) cho doanh thu, số đơn; CustomerScopeService.creditedStaffId(user, staffId) cho lọc creditedToId; web: DateRangeFilter + defaultDateRange (components/date-range-filter.tsx, utils/date-range-presets.ts), StaffSelect label Nhân viên, STATS_GROUP_BY / statsPeriods / formatStatsPeriod ở packages/shared/src/schemas/stats.ts.
- Story 6.4 đã build: thẻ Sắp hết hạn mở /expiry?tab=warn, thẻ Đã hết hạn mở /expiry?tab=expired (tab lạ mở Hôm nay); query của trang Lịch hết hạn nằm dưới CUSTOMERS_KEY (apps/admin/src/api/expiry.ts).
