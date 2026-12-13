---
id: 7
type: story
title: "Thống kê theo tài khoản"
parent: epic-stats-reports
covers: [R7]
after: [5, '2.9', '3.2', '3.3']
refined: true
hitl: false
risk: medium
---

# Thống kê theo tài khoản

## Description

Người dùng mở trang Tài khoản (`/stats/accounts`) để xem mỗi khách trong phạm vi một dòng: tổng đã trả, số lần gia hạn, ngày kích hoạt đầu, ngày hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online; sắp xếp được mọi cột, phân trang, xuất Excel, bấm một dòng mở chi tiết khách ở tab Sử dụng của Story 6.5 (FR-103). Truy vấn dùng tổng hợp có sẵn (`UsageDaily`, tổng theo `Order`) và trả lời dưới 1 giây với 50.000 khách (NFR-02); trang dùng module thống kê, ô chọn nhân viên của Story 6.3 và `ExportService` của Story 6.1.

## Requirements

1. **Một dòng mỗi khách trong phạm vi** (R7; TCCN 1; FR-103; C1, C4)
   **Given** K1 của A có đơn `NEW` 500.000 ₫ hoàn tất (kích hoạt đầu 01/10/2026), đơn `RENEWAL` 500.000 ₫ hoàn tất, đơn `RENEWAL` 1.000.000 ₫ đã bị void, đơn chờ 300.000 ₫; `UsageDaily` của K1 cộng lại 150 phút, 3 phiên; `lastSeenAt` của K1 là 21:00 ngày 09/12/2026 giờ VN; K2 của A chưa có đơn, chưa dùng; K3 của B có đơn hoàn tất
   **When** A gọi `GET /stats/accounts`; B gọi; ADMIN gọi, rồi gọi với `staffId=<A>`
   **Then** A nhận đúng 2 dòng: K1 có tổng đã trả 1.000.000 ₫, số lần gia hạn 1, kích hoạt đầu 01/10/2026, hết hạn đúng `expiresAt`, tổng giờ dùng 2,5 giờ, số lần đăng nhập 3, lần cuối online 09/12/2026 21:00; K2 có 0 ₫, 0 lần, 0 giờ, 0 lần, các ngày trống
   **And** B không thấy K1, K2; ADMIN thấy 3 dòng, với `staffId=<A>` thấy 2 dòng của A; B gửi `staffId=<A>` vẫn chỉ thấy khách của mình; khách đã xóa mềm không có dòng; ma trận phạm vi có dòng cho `GET /stats/accounts` và `GET /stats/accounts?format=xlsx`

2. **Sắp xếp mọi cột và phân trang** (R7; TCCN 1; C5)
   **Given** A phụ trách 25 khách có giá trị khác nhau ở mọi cột, vài khách chưa kích hoạt, chưa từng online
   **When** A gọi `GET /stats/accounts` với `sort=<cột>:asc` và `:desc` cho từng cột (mã, họ tên, tổng đã trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online), và với `page=2&pageSize=10`; với `sort=abc`
   **Then** mỗi lượt trả đúng thứ tự của cột đó; khách không có giá trị ngày (chưa kích hoạt, chưa online) luôn ở cuối, cùng giá trị thì xếp theo mã; trang 2 có 10 dòng, `total` 25
   **And** `sort=abc` nhận `400 VALIDATION_ERROR`

3. **Trang Thống kê theo tài khoản** (R7; TCCN 1; FR-103; UX 3.10)
   **Given** ADMIN và nhân viên A
   **When** mỗi người mở `/stats/accounts`, bấm tiêu đề một cột, sang trang 2, bấm một dòng
   **Then** bảng có đủ cột của TCCN 1, tiền bằng `formatVnd`, ngày giờ theo giờ VN; bấm tiêu đề cột gửi `sort` tương ứng; ADMIN có ô Nhân viên, A không có
   **And** bấm một dòng mở chi tiết khách đó ở tab Sử dụng (Story 6.5)

4. **Xuất Excel** (R7; TCCN 1; R1)
   **Given** A phụ trách 25 khách
   **When** A sắp bảng theo Tổng đã trả giảm dần rồi bấm [Xuất Excel]
   **Then** tải file `tai-khoan_<ngày VN>.xlsx` đủ 25 dòng theo đúng thứ tự đó, cột tiền `#,##0`, ngày giờ VN
   **And** file của B không có khách của A

5. **Dưới 1 giây với 50.000 khách** (R7; TCCN 2; NFR-02)
   **Given** cơ sở dữ liệu dev có 50.000 khách sinh bằng script (mỗi khách 2 đơn hoàn tất và 1 đơn bị void, 30 dòng `UsageDaily`; 5 nhân viên chia đều khách)
   **When** lệnh đo riêng (không chạy trong `pnpm test`) gọi `GET /stats/accounts?page=1&pageSize=20` bằng ADMIN và bằng một nhân viên, mỗi cột sắp xếp, mỗi chiều, sau một lượt làm nóng
   **Then** mọi lượt trả lời dưới 1 giây trên máy dev
   **And** kết quả đo và `EXPLAIN (ANALYZE, BUFFERS)` của truy vấn cho ít nhất cột tổng đã trả và lần cuối online được ghi vào Dev Notes; index mới (nếu cần) thêm bằng migration và nêu lý do

## Boundaries

- Tab Sử dụng (đích khi bấm dòng): Story 6.5.
- Ghi `UsageDaily`, `lastSeenAt`, `LoginEvent`: Story 3.2, 3.3. Story này chỉ đọc.
- Must not change: danh sách khách và cách sắp xếp của nó (Story 2.4); dữ liệu đơn.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 6, Story 6.7 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.10 (Theo tài khoản), 5
- architecture — docs/planning/architecture.md mục 5 (`Customer`, `Order`, `UsageDaily`, index), 6.3, 7 (phân trang, sắp xếp), 7.3 (bước 6), 7.4
- prd — docs/planning/PRD.md mục 5.10 (FR-103), 6 (NFR-02)
- rules — AGENTS.md quy tắc 1, 6

## Notes

- Assumption: số liệu cộng dồn từ trước tới nay (FR-103 không có khoảng thời gian), nên trang không có `DateRangeFilter`; có ô Nhân viên cho ADMIN (lọc theo người phụ trách, PRD mục 5.10), bị bỏ qua với STAFF.
- Assumption: "tổng đã trả" là Σ `amountReceived` các đơn `COMPLETED` của khách, ai được tính doanh số cũng vậy (đây là số về khách, không phải doanh số nhân viên); "số lần gia hạn" là số đơn `RENEWAL` hoàn tất; đơn `VOIDED`, `PENDING`, `CANCELLED` không tính.
- Assumption: "số lần đăng nhập" là Σ `UsageDaily.sessions` (đăng nhập thành công cộng `sessions += 1`, architecture 7.3 bước 6), không đếm `LoginEvent`, theo TCCN 2 "dùng tổng hợp có sẵn"; "tổng giờ dùng" là Σ `UsageDaily.minutes` / 60; "lần cuối online" là `Customer.lastSeenAt` (heartbeat cập nhật, architecture 7.4); "kích hoạt đầu" là `firstActivatedAt`.
- SQL thô có tham số: tổng theo `Order` và `UsageDaily` nhóm theo `customerId`, ghép với khách trong phạm vi (người phụ trách, `deletedAt IS NULL`), rồi `ORDER BY` cột được chọn kèm mã, `LIMIT` / `OFFSET`. `UsageDaily` chưa có quan hệ Prisma tới `Customer`, không thêm migration quan hệ (Decision 2026-12-10 ở Notes của epic); migration của story này chỉ để thêm index nếu `EXPLAIN` cho thấy cần. Cột sắp xếp chỉ nhận danh sách cố định trong schema Zod ở `packages/shared`, ánh xạ sang biểu thức SQL cố định, không nối chuỗi từ tham số.
- Sắp xếp theo mã là sắp xếp chuỗi như danh sách khách (Story 2.4, lỗi đã biết từ `KH1000000`); giữ nguyên cách đó.
- Script sinh 50.000 khách dùng SQL `generate_series` trên DB dev (không phải `postgres-test`), chạy và xóa bằng lệnh riêng ghi trong Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): xem trang Tài khoản, sắp xếp vài cột, bấm một dòng mở tab Sử dụng. Ghi kết quả vào Dev Notes.
- Story 6.4 thêm CustomerScopeService.customerOwnerId(user, staffId?) (ADMIN: staffId ?? null, vai trò khác: user.id) cho điều kiện người phụ trách của SQL thô về khách; dùng kèm deletedAt IS NULL.
- Story 6.5: bấm dòng mở tab Sử dụng bằng navigate('/customers/<id>?tab=usage'); phạm vi SQL thô dùng CustomerScopeService.customerScopeSql(user, staffId) (alias c); giờ hiển thị bằng minutesToHours / formatHours (packages/shared/src/schemas/stats.ts).
