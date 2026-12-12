---
id: 3
type: story
title: "Doanh thu và số lượng bán"
parent: epic-stats-reports
covers: [R3]
after: [1, '1.10', '2.3', '2.9', '2.11']
refined: true
hitl: false
risk: high
---

# Doanh thu và số lượng bán

## Description

Người dùng mở trang Doanh thu (`/stats/revenue`), chọn khoảng thời gian bằng `DateRangeFilter` (FR-107), nhóm theo ngày / tháng / năm, lọc theo gói và (Admin) theo nhân viên, rồi thấy thẻ tổng, biểu đồ cột chồng theo gói, bảng chi tiết và xuất Excel (FR-104). Số liệu theo SQL tham chiếu của architecture mục 10: chỉ đơn `COMPLETED`, nhóm theo `paidAt` giờ VN, gắn nhân viên qua `creditedToId` (PRD mục 5.10). Story dựng module thống kê phía API, `DateRangeFilter` và ô chọn nhân viên dùng chung mà Story 6.2, 6.4–6.8 dùng lại; xuất Excel dùng `ExportService` của Story 6.1.

## Requirements

1. **Nhóm theo ngày giờ VN, bỏ đơn không hoàn tất** (R3; TCCN 1, 4; FR-104; C3)
   **Given** test chạy với `TZ=UTC` trên PostgreSQL thật; đơn Đ1 loại `NEW` giá gốc 550.000 ₫, giảm 50.000 ₫, thực thu 500.000 ₫, trả lúc 23:30 ngày 09/12/2026 giờ VN (16:30Z); Đ2 loại `RENEWAL` giá gốc 300.000 ₫, thực thu 300.000 ₫, trả lúc 00:30 ngày 10/12/2026 giờ VN (17:30Z ngày 09/12); Đ3 1.000.000 ₫ trả 09/12 rồi bị void (`VOIDED`); Đ4 `PENDING`; Đ5 `CANCELLED`
   **When** ADMIN gọi `GET /stats/revenue?from=2026-12-09&to=2026-12-10&groupBy=day`
   **Then** có hai dòng: 09/12 gồm 1 đơn, 1 khách mới, 0 lượt gia hạn, tổng gốc 550.000, giảm giá 50.000, thực thu 500.000; 10/12 gồm 1 đơn, 0 khách mới, 1 lượt gia hạn, tổng gốc 300.000, giảm giá 0, thực thu 300.000
   **And** phần tổng có 2 đơn, 1 khách mới, 1 lượt gia hạn, tổng gốc 850.000, giảm giá 50.000, thực thu 800.000; Đ3, Đ4, Đ5 không được tính ở đâu

2. **Nhóm theo tháng, năm và ngày trống** (R3; TCCN 1, 4; C3)
   **Given** Đ6 thực thu 200.000 ₫ trả lúc 23:30 ngày 31/12/2026 giờ VN; Đ7 thực thu 100.000 ₫ trả lúc 00:30 ngày 01/01/2027 giờ VN
   **When** ADMIN gọi `groupBy=month` với `from=2026-12-01&to=2027-01-31`; `groupBy=year` với `from=2026-01-01&to=2027-12-31`; `groupBy=day` với `from=2026-12-29&to=2027-01-02`
   **Then** Đ6 nằm ở tháng 12/2026 và năm 2026; Đ7 nằm ở tháng 01/2027 và năm 2027
   **And** lượt `groupBy=day` có đủ 5 dòng từ 29/12/2026 tới 02/01/2027, ngày không có đơn có mọi số bằng 0 (Assumption ở Notes)

3. **Lọc theo gói và người được tính doanh số** (R3; TCCN 1, 5; PRD mục 5.10; architecture 6.3, 10; C1)
   **Given** trong tháng 12/2026: A xác nhận Đ8 (gói "1 tháng", 500.000 ₫) cho khách K của A, sau đó Admin chuyển K sang B; B xác nhận Đ9 (gói "1 năm", 2.000.000 ₫); Admin xác nhận Đ10 do A tạo (tự nhập thời hạn, không gói, 300.000 ₫, `creditedToId` = A); Admin tạo và xác nhận Đ11 (không gói, 100.000 ₫, `creditedToId` = Admin); Đ12 (gói "1 năm", 200.000 ₫, `creditedToId` = A) thuộc một khách của A đã bị xóa mềm
   **When** A gọi `GET /stats/revenue?from=2026-12-01&to=2026-12-31&groupBy=month`, rồi gọi thêm `staffId=<B>`; B gọi; ADMIN gọi không lọc, với `staffId=<A>`, với `planId=<gói 1 tháng>`
   **Then** A nhận thực thu 1.000.000 ₫ (Đ8, Đ10, Đ12) ở cả hai lượt, dù K đã thuộc B; B nhận 2.000.000 ₫; ADMIN nhận 3.100.000 ₫, với `staffId=<A>` nhận 1.000.000 ₫, với gói 1 tháng nhận 500.000 ₫
   **And** phản hồi chỉ có số tổng hợp, không có danh sách khách hay đơn; ma trận phạm vi có dòng cho `GET /stats/revenue` và `GET /stats/revenue?format=xlsx` (STAFF và ADMIN đều 200)

4. **Tham số sai** (R3; C5)
   **Given** người dùng đã đăng nhập
   **When** gọi với `from=2026-12-10&to=2026-12-09`; với `groupBy=week`; thiếu `from`; với `staffId=abc`; với `planId` là UUID không tồn tại
   **Then** bốn lượt đầu nhận `400 VALIDATION_ERROR` (lỗi `from` > `to` gắn vào `to`)
   **And** lượt `planId` không tồn tại nhận 200 với mọi số bằng 0

5. **DateRangeFilter dùng chung** (R3; TCCN 2; FR-107)
   **Given** trình duyệt chạy ở múi giờ UTC, giờ hiện tại 2026-12-09T17:30:00Z (00:30 ngày 10/12/2026 giờ VN)
   **When** người dùng chọn lần lượt Hôm nay · 7 ngày · Tháng này · Tháng trước · Năm nay · Tùy chọn (05/12/2026 – 08/12/2026)
   **Then** giá trị `from`–`to` lần lượt là 2026-12-10–2026-12-10; 2026-12-04–2026-12-10; 2026-12-01–2026-12-10; 2026-11-01–2026-11-30; 2026-01-01–2026-12-10; 2026-12-05–2026-12-08
   **And** mốc mặc định khi mở trang là "Tháng này"; component nằm trong `components/` của web admin để Story 6.4–6.8 dùng lại (Vitest)

6. **Trang Doanh thu** (R3; TCCN 3; UX 3.10; C4)
   **Given** ADMIN và nhân viên A, dữ liệu của TCCN 3
   **When** mỗi người mở `/stats/revenue`, đổi Nhóm theo sang Tháng, chọn gói "1 tháng"
   **Then** trang có thanh lọc [Khoảng thời gian] [Nhóm theo: Ngày | Tháng | Năm] [Gói ▾] [Nhân viên ▾ (chỉ ADMIN)] [Xuất Excel]; sáu thẻ tổng Số đơn, Khách mới, Lượt gia hạn, Tổng gốc, Giảm giá, Thực thu; biểu đồ cột chồng thực thu theo gói (đơn không gói ghi "Tự nhập"); bảng mỗi kỳ một dòng; tiền hiện bằng `formatVnd`
   **And** mỗi lần đổi bộ lọc gửi lại đúng `from`, `to`, `groupBy`, `planId`, `staffId`; nhân viên A không có ô Nhân viên; đang tải hiện Skeleton

7. **Xuất Excel doanh thu** (R3; TCCN 3; R1)
   **Given** dữ liệu của TCCN 1
   **When** ADMIN bấm [Xuất Excel] (gọi `GET /stats/revenue?from=2026-12-09&to=2026-12-10&groupBy=day&format=xlsx`)
   **Then** tải file `doanh-thu_<ngày VN>.xlsx` có cột Kỳ, Số đơn, Khách mới, Lượt gia hạn, Tổng gốc, Giảm giá, Thực thu, mỗi kỳ một dòng và một dòng tổng cuối, số trùng với JSON cùng tham số
   **And** cột tiền có định dạng `#,##0`; nhân viên A xuất chỉ ra số của A

## Boundaries

- Dashboard (Story 6.2) dùng lại truy vấn doanh thu của story này; hoa hồng theo nhân viên thuộc Story 6.8.
- Bảng theo nhân viên (mỗi nhân viên một dòng) thuộc trang Hoa hồng (Story 6.8); "theo nhân viên" ở trang này là bộ lọc `staffId` (architecture 7.1).
- Must not change: số đơn và doanh thu tháng ở trang Nhân viên (`StaffService.stats`, Story 1.10) và cách Story 2.9 chốt `creditedToId`, `paidAt`; story chỉ đọc.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 6, Story 6.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.10 (khung chung, Doanh thu), 5
- architecture — docs/planning/architecture.md mục 3 (Recharts), 6.3, 7.1 (Thống kê), 10 (SQL doanh thu)
- prd — docs/planning/PRD.md mục 5.10 (FR-104, FR-107), 6 (NFR-04, NFR-05)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 2.9)
- rules — AGENTS.md quy tắc 1, 5, 6

## Notes

- Doanh thu tính cả đơn của khách đã xóa mềm (Đ12): SQL tham chiếu ở architecture mục 10 không lọc `c."deletedAt"`, và `StaffService.stats` (Story 1.10) cũng đếm theo `creditedToId` mà không qua khách; nhờ vậy doanh thu tháng của một nhân viên ở trang Nhân viên và ở trang này bằng nhau. Không dùng `CustomerScopeService.orderWhere` cho doanh thu (điều kiện đó ẩn đơn của khách đã xóa); đây là ngoại lệ của AGENTS.md quy tắc 1, chỉ trả số tổng hợp.
- Open question: ô chọn nhân viên của Admin trên các trang thống kê liệt kê ai. Phương án: (a) như bộ lọc Người phụ trách của trang Khách hàng (Story 2.4): chính Admin đang đăng nhập và `GET /staff` (chỉ STAFF, tối đa 100 người); thiếu Admin khác và nhân viên đã xóa; (b) thêm một danh sách chỉ ADMIN gồm mọi tài khoản admin (ADMIN, STAFF, kể cả đã tắt, đã xóa). Build không người giám sát làm theo (a); ghi thiếu sót vào Dev Notes. Ô này dùng lại ở Story 6.2, 6.4, 6.5, 6.7.
- Assumption: `from`, `to` (ngày giờ VN `YYYY-MM-DD`, tính cả hai đầu) bắt buộc; `groupBy` mặc định `day`. Khoảng `paidAt` là `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))` (`apps/api/src/common/time/vnTime.ts`); kiểm tra ngày bằng `isCalendarDate` của `packages/shared` như các bộ lọc ngày khác.
- Assumption: mọi kỳ trong khoảng đều có dòng, kỳ không có đơn có số 0 (để biểu đồ liền mạch); "Tháng này", "Năm nay" kết thúc ở hôm nay; "7 ngày" là hôm nay và 6 ngày trước.
- Assumption: "khách mới" là số đơn `NEW` hoàn tất, "lượt gia hạn" là số đơn `RENEWAL` hoàn tất (architecture mục 10); "tổng gốc" là Σ `listPrice` (SQL tham chiếu chưa có, thêm `sum(o."listPrice")`).
- SQL thô theo architecture mục 10 qua `$queryRaw` có tham số: `groupBy` chỉ nhận `day | month | year` và truyền làm tham số của `date_trunc`, không nối chuỗi; `$staffId` là `creditedToId`. `sum` trả `bigint`: đổi sang `number` và kiểm tra `Number.isSafeInteger` (như `formatVnd`, `packages/shared/src/money.ts`).
- Biểu đồ cột chồng cần thực thu theo kỳ và theo gói: thêm một nhóm `planId` (null là "Tự nhập"); tên gói lấy cả gói đã xóa mềm.
- `staffId` bị bỏ qua với STAFF (architecture 7.1): STAFF luôn lọc `creditedToId = user.id`.
- Module: tạo `apps/api/src/modules/stats/` (module, controller dưới `admin/stats`), schema Zod của tham số và kiểu phản hồi ở `packages/shared/src/schemas/stats.ts`. Story 6.2, 6.4–6.8 thêm service và route của mình vào module này (xem Decision 2026-12-10 ở Notes của epic).
- Web: thay trang giữ chỗ của `/stats/revenue` bằng cách đăng ký trang trong `PAGE_COMPONENTS` (`apps/admin/src/router.tsx`), không đổi `path` ở `apps/admin/src/navigation.ts`. `DateRangeFilter` dùng dayjs với zone `Asia/Ho_Chi_Minh` (`VN_TZ` ở `apps/admin/src/utils/vn-time.ts`) để "Hôm nay" là ngày VN dù máy người dùng ở múi giờ khác. Gọi API qua hook trong `apps/admin/src/api/`.
- Recharts có trong architecture mục 3 nhưng chưa cài (Story 1.5 không thêm): ghim phiên bản chính xác, thêm dòng "recharts (Story 6.3)" vào bảng phiên bản.
- Unit test mới của API về ngày (ví dụ dựng khoảng `paidAt` từ `from`, `to`) thêm tên file vào script `test:vn-tz` của `apps/api/package.json` (script đó chỉ chạy các file được liệt kê, với `TZ=Asia/Ho_Chi_Minh`), để chạy đúng ở cả hai múi giờ.
- Kiểm tra thêm (risk high): với dữ liệu TCCN 3 và thêm vài đơn ngẫu nhiên trong tháng hiện tại, doanh thu tháng và số đơn của từng nhân viên từ `GET /stats/revenue?staffId=<X>` (khoảng = tháng hiện tại giờ VN) bằng đúng cột tương ứng của `GET /staff` (Story 1.10). Ghi kết quả vào Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): xem trang Doanh thu bằng ADMIN và một nhân viên, đổi từng mốc thời gian và nhóm theo; mở file Excel đã xuất. Ghi kết quả vào Dev Notes.
- Story 6.1: xuất Excel dùng ExportService (apps/api/src/modules/exports): chụp id take EXPORT_MAX_ROWS+1 → assertWithinLimit → stream(res, { fileName, sheetName, columns, rowsIterator: rowsInIdOrder(...) }); controller dùng @Res({ passthrough: true }) và nhánh format=xlsx; schema query dùng PAGING_FIELDS + .superRefine(checkJsonPageSize) (packages/shared/src/schemas/paging.ts); web dùng ExportButton(path, params).
