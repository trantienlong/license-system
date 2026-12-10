---
id: 1
type: story
title: "Hạ tầng xuất Excel"
parent: epic-stats-reports
covers: [R1]
after: ['1.8', '2.2', '2.4', '2.11', '2.12']
refined: true
hitl: false
risk: high
---

# Hạ tầng xuất Excel

## Description

Người dùng bấm [Xuất Excel] ở trang Khách hàng, Đơn hàng và Nhật ký (Nhật ký chỉ Admin) để tải file `.xlsx` đúng bộ lọc và phạm vi đang xem, tối đa 50.000 dòng (FR-28, FR-53, FR-121); mọi endpoint danh sách phân trang đang có cũng nhận `format=xlsx` (TCCN 2). Backend có `ExportService` ghi theo stream bằng `exceljs`; Story 6.2–6.8 dùng lại service này cho `format=xlsx` của endpoint thống kê của mình. Story nhận phần xuất Excel nhật ký đã bỏ khỏi Story 1.8 và phần "Xuất Excel" của danh sách khách, danh sách đơn mà Story 2.4, 2.12 để lại.

## Requirements

1. **File Excel đúng tên, định dạng tiền và giờ VN** (R1; TCCN 1, 4; C3, C4)
   **Given** đồng hồ hệ thống (`CLOCK`) ở 2026-12-03T17:30:00Z (tức 00:30 ngày 04/12/2026 giờ VN); một khách có `expiresAt` 2026-12-03T16:59:59Z và một đơn có thực thu 1.234.567 ₫, trả lúc 2026-12-03T16:30:00Z
   **When** ADMIN gọi `GET /customers?format=xlsx` và `GET /orders?format=xlsx`, test đọc lại hai file bằng `exceljs` với `TZ=UTC`
   **Then** phản hồi có `Content-Type` `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` và `Content-Disposition` attachment với tên `khach-hang_2026-12-04.xlsx`, `don-hang_2026-12-04.xlsx`; mỗi file có một sheet, dòng đầu là tiêu đề cột tiếng Việt
   **And** ô hạn dùng hiện 03/12/2026 23:59 và ô ngày trả hiện 03/12/2026 23:30 (giờ VN, định dạng `dd/mm/yyyy hh:mm`); ô thực thu có giá trị số 1234567 với định dạng `#,##0`

2. **Xuất khách đúng bộ lọc và phạm vi** (R1; TCCN 2; FR-28; C1)
   **Given** `warnDays` = 2; nhân viên A phụ trách 120 khách, trong đó 2 khách sắp hết hạn; nhân viên B phụ trách 2 khách, 1 khách sắp hết hạn
   **When** A gọi `GET /customers?status=EXPIRING_SOON&format=xlsx`; A gọi `GET /customers?format=xlsx&page=1&pageSize=20`; B gọi `GET /customers?ownerId=<A>&q=<mã khách của A>&format=xlsx`; ADMIN gọi `GET /customers?status=EXPIRING_SOON&format=xlsx`
   **Then** file của A lượt đầu có đúng 2 dòng; lượt hai có đủ 120 dòng theo đúng thứ tự `sort` của danh sách (`page`, `pageSize` bị bỏ qua khi xuất); file của B không có dòng nào của A; file của ADMIN có 3 dòng
   **And** file của STAFF không có cột Người tạo, Người phụ trách; file của ADMIN có hai cột đó; trạng thái và số ngày còn lại trong file giống hệt cột tương ứng của `GET /customers` cùng lúc; ma trận phạm vi có dòng cho `GET /customers?format=xlsx`, `GET /orders?format=xlsx` (STAFF và ADMIN 200) và `GET /audit-logs?format=xlsx` (STAFF 403)

3. **Xuất đơn và nhật ký** (R1; TCCN 2, 3; FR-53, FR-121)
   **Given** khách của A có 2 đơn `COMPLETED` và 1 đơn `PENDING`, khách của B có 1 đơn `COMPLETED`; nhật ký có 7 dòng `STAFF_CREATE` trong ngày 02/12/2026 giờ VN và nhiều dòng khác, một dòng do hệ thống ghi (`actorId` null)
   **When** A gọi `GET /orders?status=COMPLETED&format=xlsx`; ADMIN gọi `GET /audit-logs?action=STAFF_CREATE&from=2026-12-02&to=2026-12-02&format=xlsx`; ADMIN gọi `GET /audit-logs?format=xlsx`; A gọi `GET /audit-logs?format=xlsx`
   **Then** file đơn của A có đúng 2 dòng của A; file nhật ký lượt đầu có đúng 7 dòng, mới nhất trước; lượt sau có dòng hệ thống với người thực hiện "Hệ thống" (và "Tài khoản đã xóa" cho người không còn bản ghi), như trang Nhật ký
   **And** A nhận `403` với nhật ký, giống `GET /audit-logs` không có `format`

4. **Giới hạn 50.000 dòng** (R1; TCCN 2; C6)
   **Given** bộ lọc nhật ký khớp đúng 50.001 dòng; và (lượt khác) đúng 50.000 dòng
   **When** ADMIN gọi `GET /audit-logs?…&format=xlsx`
   **Then** lượt đầu nhận `413` với body `{ error: { code: "EXPORT_TOO_LARGE", message, details: { limit: 50000 } } }`, `message` tiếng Việt, không có byte file nào được gửi
   **And** lượt sau nhận file đủ 50.000 dòng dữ liệu

5. **Tham số sai** (R1; TCCN 2; C5)
   **Given** người dùng đã đăng nhập
   **When** gọi `GET /customers?format=csv`; gọi `GET /customers?status=ABC&format=xlsx`
   **Then** cả hai nhận `400 VALIDATION_ERROR` như danh sách thường, không có file
   **And** `GET /customers`, `GET /orders`, `GET /audit-logs` không có `format` vẫn trả JSON `{ items, total, page, pageSize }` (khách kèm `counts`) như trước

6. **Nút Xuất Excel trên ba trang** (R1; TCCN 3; UX 3.3, 3.8, 5)
   **Given** trang Khách hàng đang lọc "Sắp hết hạn" với từ khóa "an"; trang Đơn hàng lọc "Hoàn tất"; trang Nhật ký lọc hành động "Tạo nhân viên" và khoảng ngày
   **When** người dùng bấm [Xuất Excel] ở mỗi trang
   **Then** request gửi đúng các tham số lọc và `sort` đang áp dụng kèm `format=xlsx` (không kèm `page`, `pageSize`) và trình duyệt tải file với tên server đặt; nút hiện Spin và không bấm lại được khi đang tải
   **And** server trả `413` thì hiện `message.error` với thông điệp tiếng Việt của server và không tải file; STAFF không thấy trang Nhật ký (Story 1.8)

7. **Xuất các khách đã chọn** (R1; UX 3.3; Open question ở Notes, phương án a)
   **Given** ADMIN chọn 3 dòng ở danh sách khách (ô chọn nhiều dòng của Story 2.11)
   **When** bấm thao tác hàng loạt "Xuất Excel"
   **Then** file chỉ có 3 khách đó, đúng thứ tự đang hiển thị
   **And** STAFF không có ô chọn nhiều dòng; gửi danh sách id kèm id khách ngoài phạm vi thì khách đó không có trong file

8. **Mọi danh sách phân trang nhận `format=xlsx`** (R1; TCCN 2; architecture 7; C1, C6; Open question ở Notes, phương án b)
   **Given** mọi endpoint của API admin đang trả `{ items, total, page, pageSize }` lúc build (ví dụ `/staff`, `/customers/:id/orders`, `/customers/:id/audit`, `/notifications`; danh sách đầy đủ ghi vào Dev Notes); nhân viên A, B và ADMIN
   **When** một e2e dạng bảng gọi từng endpoint đó với `format=xlsx` bằng A, B, ADMIN, dùng đúng tham số lọc mà endpoint nhận
   **Then** người được phép nhận file `.xlsx` có cùng số dòng với `total` của JSON cùng bộ lọc; người không được phép nhận đúng mã lỗi như khi gọi JSON (ví dụ B gọi `GET /customers/<khách của A>/orders?format=xlsx` nhận `404`, STAFF gọi `GET /staff?format=xlsx` nhận `403`)
   **And** mỗi biến thể `format=xlsx` có dòng trong ma trận phạm vi

## Boundaries

- `format=xlsx` của `/stats/*`: story sở hữu endpoint đó (6.2–6.8) gọi `ExportService`. Danh sách tạo sau story này (ví dụ Thùng rác, Story 7.1) tự thêm `format=xlsx` (ghi ở Notes của epic cho PO).
- Nút [Xuất Excel] chỉ thêm ở trang Khách hàng, Đơn hàng, Nhật ký (TCCN 3); các trang danh sách khác chưa có nút.
- Must not change: dạng JSON, phân trang (`pageSize` ≤ 100), `counts`, bộ lọc, phạm vi và quyền của `GET /customers`, `GET /orders`, `GET /audit-logs` (Story 1.8, 2.4, 2.12) và của các danh sách ở TCCN 8 khi không có `format`; nhật ký chỉ ADMIN (FR-121, Story 1.8).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 6, Story 6.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.3 (Xuất Excel, chọn nhiều dòng), 3.8, 5
- architecture — docs/planning/architecture.md mục 3 (`exceljs`), 6.3, 7 (phân trang, `format=xlsx`, 50.000 dòng)
- prd — docs/planning/PRD.md mục 5.3 (FR-28), 5.5 (FR-53), 5.10, 5.13 (FR-121), 6 (NFR-04, NFR-05)
- decision — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Notes (Decision 2026-12-03: xuất Excel nhật ký thuộc Story 6.1)
- rules — AGENTS.md quy tắc 1, 6, 10

## Notes

- Open question: TCCN 2 ghi "mọi endpoint danh sách / thống kê nhận `format=xlsx`" (architecture mục 7 cũng vậy), TCCN 3 chỉ nêu nút ở Khách, Đơn, Nhật ký, còn PRD C9 chỉ nêu FR-28, FR-53, FR-121 và mục 5.10. Phương án: (a) chỉ `GET /customers`, `GET /orders`, `GET /audit-logs` ở story này, mỗi story thống kê làm cho endpoint của mình; (b) như (a) và thêm mọi endpoint đang trả `{ items, total, page, pageSize }` lúc build (không thêm nút ở các trang đó). Build không người giám sát làm theo (b) (TCCN 8), để đúng chữ TCCN 2 và architecture mục 7.
- Open question: UX 3.3 có thao tác hàng loạt "Xuất Excel" cho các dòng Admin đã chọn; ticket Story 2.4 chuyển phần này sang Story 6.1, nhưng TCCN 6.1 không nêu. Phương án: (a) làm ở story này: thao tác hàng loạt gửi danh sách id đã chọn cùng `format=xlsx`, vẫn qua `CustomerScopeService`; (b) bỏ, chỉ xuất theo bộ lọc. Build không người giám sát làm theo (a) (TCCN 7).
- Open question: cột của file khách. Phương án: (a) đúng cột bảng UX 3.3 (Mã, Họ tên, Username, Gói, Hết hạn, Số ngày còn lại, Trạng thái, Máy đang dùng / tối đa, Đăng nhập cuối; Người tạo, Người phụ trách chỉ ADMIN); (b) thêm SĐT, Email, Ghi chú. Build không người giám sát làm theo (a). File đơn dùng cột UX 3.8 (Mã CK, Khách, Loại, Gói / thời hạn, Thực thu, Trạng thái, Người tạo, Người xác nhận, Ngày); file nhật ký dùng cột của trang Nhật ký, dữ liệu trước / sau ghi dạng JSON.
- Assumption: ô ngày giờ là ô ngày của Excel mang giờ VN (giờ UTC cộng 7, không đổi theo TZ của máy chủ), định dạng `dd/mm/yyyy hh:mm` (trường chỉ có ngày: `dd/mm/yyyy`), để sắp xếp và lọc được trong Excel.
- Assumption: tên file `<tên-danh-sách>_<ngày giờ VN lúc xuất, YYYY-MM-DD>.xlsx`, tên danh sách viết thường không dấu: `khach-hang`, `don-hang`, `nhat-ky`; Story 6.2–6.8 dùng `dashboard`, `doanh-thu`, `hoa-hong`, `lich-het-han`, `su-dung`, `dang-nhap`, `tai-khoan`. Ngày lấy bằng `vnDate(clock.now())` (`apps/api/src/common/time/vnTime.ts`).
- Assumption: không ghi audit khi xuất (chỉ đọc; AGENTS.md quy tắc 7 chỉ buộc thao tác thay đổi dữ liệu).
- Assumption: `413` có `details: { limit: 50000 }`. Mã `EXPORT_TOO_LARGE` thêm vào `packages/shared/src/error-codes.ts` và `messages.vi.ts`; không dùng lại `PAYLOAD_TOO_LARGE` (dành cho upload). Đếm số dòng trước khi gửi header, vượt thì ném `AppException` như mọi lỗi khác.
- Giao diện service theo epics.md (TCCN 1): `ExportService.stream(res, { sheetName, columns, rowsIterator })`, dùng streaming writer của `exceljs` (`stream.xlsx.WorkbookWriter` ghi thẳng vào response); Story 6.2–6.8 gọi đúng giao diện này. `exceljs` có trong architecture mục 3 nhưng chưa cài: ghim phiên bản chính xác và thêm dòng "exceljs (Story 6.1)" vào bảng phiên bản. `rowsIterator` đọc dòng theo lô (ví dụ 1.000 dòng, giữ đúng `orderBy` kèm `id`) để 50.000 dòng không nạp cùng lúc.
- Tham số: thêm `format` (chỉ nhận `xlsx`) vào schema Zod ở `packages/shared` của ba danh sách (`customerListQuerySchema`, `auditLogQuerySchema`, schema danh sách đơn của Story 2.12). Khi xuất thì bỏ `page`, `pageSize`; giới hạn `MAX_PAGE_SIZE` 100 chỉ áp cho JSON.
- Khách: dùng lại đúng điều kiện `where` của `CustomersService.list` (`scope.customerWhere(user, { AND: [...] })`, `q` qua `escapeLike`, `ownerId` bị bỏ qua với STAFF; `apps/api/src/modules/customers/customers.service.ts`), không viết lại bộ lọc. Trạng thái và số ngày còn lại tính bằng `customerStatus()`, `daysLeft()` với `clock.now()` và `warnDays` như danh sách. Dòng của STAFF không có khóa `createdBy`, `owner` (Story 2.4), nên hai cột đó chỉ có ở file của ADMIN.
- Nhật ký: dùng lại `auditLogWhere(query)` và cách lấy tên người thực hiện của `AuditLogsService` (`apps/api/src/modules/audit-logs/audit-logs.service.ts`); `id` là BigInt, ghi dạng chuỗi. Nhãn "Hệ thống", "Tài khoản đã xóa" hiện chỉ có ở web (`SYSTEM_ACTOR`, `DELETED_ACTOR` trong `apps/admin/src/pages/audit/audit-page.tsx`; API trả `actor: null`): chuyển nhãn sang `packages/shared` để file xuất và trang dùng chung.
- Đơn: `GET /orders` và điều kiện lọc là của Story 2.12 (chưa build lúc viết ticket này); dùng lại `scope.orderWhere(user, …)` của story đó.
- Frontend: `ExportButton` đặt ở `apps/admin/src/components/`, tải file qua hook trong `apps/admin/src/api/` dùng `http` (`responseType: 'blob'`, có header Authorization và làm mới token như mọi request), không dùng `window.open` vì API cần Bearer token. Khi lỗi, blob chứa JSON lỗi: đọc ra để hiện `message`.
- Dữ liệu mẫu 50.001 dòng nhật ký sinh bằng SQL `generate_series` trong e2e (nhanh hơn gọi API); xóa sau test theo `reset-db`.
- Kiểm tra thêm (risk high): ngoài TCCN 2, chạy `GET /customers?format=xlsx` bằng tài khoản B với từng bộ lọc (`ownerId` = A, `q` = mã, username, SĐT khách của A, `status` từng giá trị, khoảng hạn) và với danh sách id của TCCN 7 gồm id khách của A: không file nào có khách của A. Ghi kết quả vào Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): mở ba file đã xuất bằng Excel, LibreOffice hoặc Numbers; kiểm tra tiếng Việt có dấu, cột tiền `#,##0`, ngày giờ VN, tiêu đề cột. Ghi kết quả vào Dev Notes.
