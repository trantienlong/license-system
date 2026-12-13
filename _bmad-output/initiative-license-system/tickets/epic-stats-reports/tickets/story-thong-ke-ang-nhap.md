---
id: 6
type: story
title: "Thống kê đăng nhập"
parent: epic-stats-reports
covers: [R6]
after: [3, 5, '2.5', '3.2', '3.7']
refined: true
hitl: false
risk: medium
---

# Thống kê đăng nhập

## Description

Người dùng mở trang Đăng nhập (`/stats/logins`) để xem số lượt đăng nhập phần mềm thành công / thất bại theo ngày và bảng chi tiết (thời gian, khách, kết quả, lý do, IP, thiết bị, phiên bản) có lọc theo khách, kết quả, lý do, khoảng ngày, phân trang và xuất Excel (FR-102). Trong chi tiết khách, tab Lịch sử đăng nhập liệt kê các lượt của khách đó, lọc theo kết quả (FR-24). Lượt thất bại không xác định được khách (sai username) chỉ Admin thấy. Dữ liệu là `LoginEvent` do Story 3.2 ghi; trang dùng module thống kê, `DateRangeFilter`, ô chọn nhân viên của Story 6.3, `ExportService` của Story 6.1, và đặt tab cạnh tab Sử dụng của Story 6.5.

## Requirements

1. **Chuỗi thành công / thất bại theo ngày giờ VN** (R6; TCCN 1; FR-102; C1, C3)
   **Given** test chạy với `TZ=UTC`; `LoginEvent`: khách K1 của A thành công lúc 23:30 ngày 09/12/2026 giờ VN (16:30Z), thất bại `INVALID_CREDENTIALS` lúc 00:30 ngày 10/12 giờ VN (17:30Z ngày 09/12); khách K2 của B thành công ngày 10/12; một lượt sai username "ghost" thất bại ngày 10/12 (`customerId` null)
   **When** A, B, ADMIN gọi `GET /stats/logins?from=2026-12-09&to=2026-12-10`
   **Then** A nhận 09/12: 1 thành công, 0 thất bại; 10/12: 0 thành công, 1 thất bại; B nhận 10/12: 1 thành công; ADMIN nhận 09/12: 1 / 0; 10/12: 1 thành công, 2 thất bại
   **And** bảng chi tiết dạng `{ items, total, page, pageSize }`, mới nhất trước, mỗi dòng có thời gian (giờ VN), khách (mã, họ tên), kết quả, lý do (nhãn tiếng Việt), IP, tên thiết bị, hệ điều hành, phiên bản; A có 2 dòng, B có 1 dòng, ADMIN có 4 dòng

2. **Lượt không xác định được khách chỉ Admin thấy** (R6; TCCN 3; C1)
   **Given** dữ liệu của TCCN 1
   **When** A gọi `GET /stats/logins` với `result=FAILED`, với `reason=INVALID_CREDENTIALS`, và xuất `format=xlsx`; ADMIN gọi với `result=FAILED`
   **Then** không lượt nào của A có dòng "ghost" hay đếm nó vào chuỗi
   **And** ADMIN thấy dòng "ghost" với khách "Không xác định" kèm username đã nhập (Assumption ở Notes)

3. **Lọc bảng chi tiết** (R6; TCCN 1; FR-102; C5)
   **Given** dữ liệu của TCCN 1 và thêm 30 lượt thành công của K1 trong khoảng
   **When** A gọi với `customerId=<K1>&result=SUCCESS&page=2&pageSize=20`; với `customerId=<K2>` (khách của B); với `result=ABC`; với `from` > `to`
   **Then** lượt đầu trả trang 2 gồm 11 dòng, `total` 31, chỉ lượt thành công của K1
   **And** lượt `customerId` của khách B trả danh sách rỗng và chuỗi bằng 0 (không lộ dữ liệu); hai lượt sau nhận `400 VALIDATION_ERROR`; ma trận phạm vi có dòng cho `GET /stats/logins` và `GET /stats/logins?format=xlsx`

4. **Tab Lịch sử đăng nhập** (R6; TCCN 2; FR-24; UX 3.5)
   **Given** K1 của A có 3 lượt thành công và 2 lượt thất bại
   **When** A gọi `GET /customers/<K1>/logins?result=FAILED&page=1`; B gọi `GET /customers/<K1>/logins`; A mở tab Lịch sử đăng nhập của K1 và chọn "Thất bại"
   **Then** A nhận đúng 2 lượt thất bại của K1, mới nhất trước, dạng `{ items, total, page, pageSize }`; B nhận `404` giống id không tồn tại
   **And** tab hiện bảng thời gian, kết quả, lý do, IP, thiết bị, phiên bản, có bộ lọc kết quả và phân trang; ma trận phạm vi có dòng cho `GET /customers/:id/logins`

5. **Trang Thống kê đăng nhập** (R6; TCCN 1; UX 3.10)
   **Given** ADMIN và nhân viên A
   **When** mỗi người mở `/stats/logins`, chọn khoảng ngày, kết quả "Thất bại", một lý do, một khách
   **Then** trang có `DateRangeFilter`, ô chọn khách (tìm trong khách của mình), kết quả, lý do, [Nhân viên ▾] (chỉ ADMIN), nút [Xuất Excel]; biểu đồ cột chồng thành công / thất bại theo ngày; bảng chi tiết phân trang
   **And** mỗi lần đổi bộ lọc gửi lại đúng tham số và về trang 1; ADMIN chọn nhân viên B thì chuỗi và bảng chỉ còn lượt của khách B phụ trách (`staffId` bị bỏ qua với STAFF); A không có ô Nhân viên

6. **Xuất Excel** (R6; TCCN 1; R1)
   **Given** dữ liệu của TCCN 1, 3
   **When** A bấm [Xuất Excel] với bộ lọc `customerId=<K1>&result=SUCCESS`
   **Then** tải file `dang-nhap_<ngày VN>.xlsx` đủ 31 dòng (không phân trang), cùng cột với bảng
   **And** file của A không có dòng "ghost" hay dòng của khách B; vượt 50.000 dòng nhận `413 EXPORT_TOO_LARGE` (Story 6.1)

## Boundaries

- Ghi `LoginEvent`, chặn đăng nhập sai nhiều lần: Story 3.2. Story này chỉ đọc.
- Đăng nhập web admin của Admin / nhân viên không có trong thống kê này (không được ghi ở đâu, Story 1.4).
- Must not change: các tab khác của chi tiết khách (Story 2.5, 2.12, 3.7, 6.5).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 6, Story 6.6 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.5 (tab Lịch sử đăng nhập), 3.10 (khung chung, Đăng nhập), 5
- architecture — docs/planning/architecture.md mục 5 (`LoginEvent`), 6.3, 7.1 (`/customers/:id/logins`, Thống kê), 7.3, 8.5 (bảng mã)
- prd — docs/planning/PRD.md mục 5.3 (FR-24), 5.10 (FR-102)
- rules — AGENTS.md quy tắc 1, 5

## Notes

- Assumption: lượt của khách đã xóa mềm không hiện với ai (phạm vi mặc định loại khách đã xóa, architecture 6.3; `includeDeleted` chỉ cho thùng rác); ADMIN thấy thêm mọi lượt có `customerId` null.
- Assumption: lọc khách bằng `customerId`; ô chọn khách trên web tìm qua `GET /customers?q=` (đã theo phạm vi). `customerId` ngoài phạm vi cho kết quả rỗng, không 404 (bộ lọc, không phải đường dẫn tới bản ghi).
- Assumption: lượt không xác định được khách hiện khách là "Không xác định" kèm username đã nhập (`usernameAttempted`).
- Assumption: `reason` nhận các mã lỗi đăng nhập trong bảng mã architecture 8.5 (ví dụ `INVALID_CREDENTIALS`, `LOCKED`, `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, `RATE_LIMITED`, `SESSION_ACTIVE_ELSEWHERE`), giá trị khác nhận 400; `DELETED` không có trong bộ lọc vì lượt của khách đã xóa mềm nằm ngoài phạm vi (Assumption trên), khách được khôi phục từ thùng rác (Story 7.1) thì lượt cũ hiện lại; nhãn tiếng Việt lấy từ `ERROR_MESSAGES` (`packages/shared/src/messages.vi.ts`), mã chưa có nhãn thì hiện nguyên mã. Danh sách mã thật lấy theo những gì Story 3.2 ghi.
- Assumption: ADMIN có ô chọn nhân viên của Story 6.3 (PRD mục 5.10 "Admin có thêm bộ lọc Nhân viên"), lọc theo người phụ trách hiện tại của khách; khi lọc theo nhân viên thì không còn lượt có `customerId` null.
- `LoginEvent` chưa có quan hệ Prisma tới `Customer` (`apps/api/prisma/schema.prisma`): lọc phạm vi bằng SQL thô có tham số `LEFT JOIN "Customer"`, không thêm migration quan hệ (Decision 2026-12-10 ở Notes của epic; Story 6.2 đã dùng cách này cho lượt đăng nhập 30 ngày). Với STAFF, điều kiện phạm vi luôn có `ownerId = user.id`, `deletedAt IS NULL` và loại `customerId` null.
- Khoảng ngày theo `createdAt` giờ VN, tính cả hai đầu, như Story 6.3. `id` của `LoginEvent` là BigInt: trả dạng chuỗi.
- `GET /customers/:id/logins` lấy khách bằng `CustomerScopeService.findCustomerOrThrow`. Tab đặt trong trang chi tiết khách của Story 2.5, cùng trang với tab Sử dụng của Story 6.5.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): đăng nhập client tham chiếu đúng và sai vài lần, xem trang Đăng nhập và tab Lịch sử đăng nhập bằng ADMIN và nhân viên. Ghi kết quả vào Dev Notes.
- Story 6.3: bộ lọc thời gian dùng chung là DateRangeFilter + defaultDateRange (apps/admin/src/components/date-range-filter.tsx, utils/date-range-presets.ts); kỳ ngày và giới hạn kỳ: STATS_GROUP_BY, STATS_MAX_PERIODS, statsPeriods, formatStatsPeriod (packages/shared/src/schemas/stats.ts); thêm route vào StatsModule.
- Story 6.4 thêm CustomerScopeService.customerOwnerId(user, staffId?) (ADMIN: staffId ?? null, vai trò khác: user.id) cho điều kiện người phụ trách của SQL thô về khách; dùng kèm deletedAt IS NULL.
- Story 6.5: phạm vi cho SQL thô dùng CustomerScopeService.customerScopeSql(user, staffId) (alias c, gồm deletedAt; 6.6 dùng LEFT JOIN thì tự xử lý lượt không có khách); thêm GET /customers/:id/logins vào CustomerStatsController (apps/api/src/modules/stats/customer-stats.controller.ts); chi tiết khách đọc/ghi tab qua ?tab=<key> (customer-detail-page.tsx, thay tab khung 'logins' trong PLACEHOLDER_TABS); bảng màu ở apps/admin/src/utils/chart-colors.ts.
