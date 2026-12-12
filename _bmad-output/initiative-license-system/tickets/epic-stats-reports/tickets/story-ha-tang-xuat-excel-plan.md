---
title: 'Story 6.1: Hạ tầng xuất Excel'
type: feature
ticket: '1'
created: '2026-12-13'
status: built
baseline_revision: '4b0e103cb490368d77fc0ba7ee6a476c16a94651'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-ha-tang-xuat-excel.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Không có cách nào tải danh sách khách, đơn, nhật ký ra Excel; architecture mục 7 yêu cầu mọi danh sách phân trang nhận `format=xlsx` (cùng bộ lọc, phạm vi, tối đa 50.000 dòng, ghi theo stream) và Story 6.2–6.8 cần một `ExportService` dùng chung.

**Approach:** Thêm module `exports` với `ExportService.stream(res, { fileName, sheetName, columns, rowsIterator })` dùng `exceljs` streaming writer ghi thẳng vào response; bảy endpoint phân trang hiện có nhận `format=xlsx` (dùng lại đúng `where`/`orderBy`/phạm vi của JSON, đọc theo lô); web có `ExportButton` ở trang Khách hàng, Đơn hàng, Nhật ký và thao tác hàng loạt "Xuất Excel" cho khách đã chọn.

## Boundaries & Constraints

**Always:**
- Mọi truy vấn xuất đi qua `CustomerScopeService` / đúng `where` của danh sách JSON (STAFF bị bỏ `ownerId`, `createdById`); quyền và mã lỗi (403/404/400) giống hệt khi gọi JSON.
- Đếm (snapshot id, `take: EXPORT_MAX_ROWS + 1`) **trước** khi gửi header; vượt 50.000 thì ném `AppException(413, EXPORT_TOO_LARGE, { limit: 50000 })`, không byte file nào được gửi.
- Ngày giờ trong file là ô ngày Excel mang giờ VN (không phụ thuộc TZ máy chủ), `dd/mm/yyyy hh:mm` (trường chỉ có ngày `dd/mm/yyyy`); tiền là số nguyên, định dạng `#,##0`; tiêu đề cột tiếng Việt; một sheet.
- Tên file `<ten-danh-sach>_<vnDate(clock.now())>.xlsx`; `Content-Type` `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`; `Content-Disposition: attachment; filename="…"`; `Cache-Control: no-store`.
- Test chạy đúng với `TZ=UTC`; ghim `exceljs` chính xác (`4.4.0`) và thêm dòng bảng phiên bản architecture mục 3.

**Never:**
- Không đổi dạng JSON, phân trang (`pageSize` ≤ 100), `counts`, bộ lọc, quyền của mọi danh sách khi không có `format`; `ids` chỉ có tác dụng khi `format=xlsx`.
- Không ghi audit khi xuất; không thêm migration; không dùng `window.open` hay gọi axios trong component.
- Không thêm nút Xuất Excel ở trang khác ngoài Khách hàng, Đơn hàng, Nhật ký; không làm `/stats/*` (Story 6.2–6.8), Thùng rác (Story 7.1); không sửa phạm vi Story 3.6, 3.7, 5.3; không chạm `.claude/worktrees/`; không push.
- Không nạp toàn bộ dòng vào bộ nhớ cùng lúc (chỉ snapshot id, đọc chi tiết theo lô 1.000).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Xuất khách | `GET /customers?status=EXPIRING_SOON&format=xlsx` | File đúng dòng của bộ lọc + phạm vi, thứ tự `sort` | — |
| Bỏ phân trang | `format=xlsx&page=1&pageSize=20`, 120 khách; `format=xlsx&pageSize=500` | 120 dòng; file đủ dòng (giới hạn 100 không áp khi xuất) | JSON `pageSize=500` vẫn 400 ở trường `pageSize` |
| Định dạng lạ | `format=csv` / `status=ABC&format=xlsx` | — | 400 `VALIDATION_ERROR`, không file |
| Quá giới hạn | bộ lọc khớp 50.001 dòng | — | 413 `EXPORT_TOO_LARGE`, `details: { limit: 50000 }` |
| Đúng giới hạn | 50.000 dòng | File 50.000 dòng dữ liệu | — |
| Ngoài phạm vi | B: `/customers/<khách A>/orders?format=xlsx` | — | 404 `NOT_FOUND` |
| Không đủ quyền | STAFF: `/audit-logs?format=xlsx`, `/staff?format=xlsx` | — | 403 `FORBIDDEN` |
| Chọn dòng | `ids=a,b,c&sort=…&format=xlsx` (có id ngoài phạm vi) | Chỉ khách trong phạm vi trong `ids`, theo `sort` | id sai dạng / > 100 id: 400 |
| Lỗi giữa chừng | DB lỗi sau khi đã gửi header | Hủy response (`res.destroy`) | Filter thấy `headersSent`, không gửi JSON |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/audit-logs.ts` -- `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `Paginated`, `auditLogQuerySchema`, `AuditLogItem`; nơi đặt nhãn người thực hiện dùng chung.
- `packages/shared/src/schemas/{customers,orders,staff,notifications}.ts` -- `customerListQuerySchema` (`.refine`), `customerAuditQuerySchema`, `orderListQuerySchema`, `customerOrdersQuerySchema`, `staffListQuerySchema`, `notificationListQuerySchema`; nhãn `ORDER_STATUS_LABELS`, `ORDER_TYPE_LABELS`, `NOTIFICATION_TYPE_LABELS` (enums.ts), `AUDIT_ACTION_LABELS`, `AUDIT_ENTITY_TYPE_LABELS`, `formatDuration` (duration.ts) đã có.
- `packages/shared/src/{error-codes.ts,messages.vi.ts,index.ts}` -- thêm mã, thông điệp, export file mới.
- `apps/api/src/common/time/vnTime.ts` -- `vnDate`, `VN_ZONE` (Luxon). `common/time/clock.ts` -- `CLOCK`.
- `apps/api/src/common/filters/all-exceptions.filter.ts` -- đã xử lý `res.headersSent` (chỉ `res.end()`).
- `apps/api/src/modules/customers/customers.service.ts` -- `filterWhere`, `orderBy(sort)` (nulls last + `id`), `ROW_SELECT`/`ADMIN_ROW_SELECT`, `toItem(row, now, warnDays)`, `list`, `auditLog` (scope check rồi `auditLogs.list({ customerId })`); spec dựng bằng `new CustomersService(...)` ở `customers.service.spec.ts:306`.
- `apps/api/src/modules/customers/customers.controller.ts` -- `GET /customers`, `GET /customers/:id/audit`, `GET /customers/:id/orders` (gọi `OrderListService.listForCustomer`).
- `apps/api/src/modules/orders/order-list.service.ts` -- `orderListFilters`, `LIST_SELECT`, `ORDER_BY`, `toItems` (tên người tạo/xác nhận), `list`, `listForCustomer` (`scope.findCustomerOrThrow`); `orders.controller.ts` route `GET /orders`; mẫu `@Res({ passthrough: true })` có ở `receipt.pdf`.
- `apps/api/src/modules/audit-logs/audit-logs.service.ts` -- `auditLogWhere`, `toItem`, `actorsById`; controller chỉ ADMIN.
- `apps/api/src/modules/staff/staff.service.ts` -- `list` (where STAFF chưa xóa, `createdAt desc, id desc`), `stats(ids, user)`.
- `apps/api/src/modules/notifications/notifications.service.ts` -- `list`, `visibleWhere(user)`, `ITEM_SELECT`, `toItem`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `ROWS`, `rows(method, path, expected)`; query string giữ nguyên; 200 so với `expect.anything()`.
- `apps/api/test/support/{create-test-app,fake-clock,scope-actors,sales-data,admin-users}.ts` -- `createTestApp({ clock })`, `FakeClock`, `createScopeActors`, `createCustomer`, `createOrder`, `createPlan`.
- `apps/admin/src/api/image.ts` -- `fetchBlob`, `parseBlobError` (đọc JSON lỗi từ Blob; hiện chưa export). `apps/admin/src/utils/save-blob.ts` -- `saveBlob(blob, fileName)`. `apps/admin/src/utils/api-error.ts` -- `apiErrorMessage`.
- `apps/admin/src/utils/audit-actor.ts` -- `SYSTEM_ACTOR`, `DELETED_ACTOR`, `actorName`, `actorText` (chuyển nhãn sang shared, giữ tên hàm export để không sửa nơi gọi).
- `apps/admin/src/components/customer-color.ts` -- `CUSTOMER_STATUS_LABELS` (chuyển sang shared, file này re-export).
- `apps/admin/src/pages/{customers/customers-page.tsx,orders/orders-page.tsx,audit/audit-page.tsx}` -- `toQuery(...)` của từng trang; thanh "Đã chọn N khách" (ADMIN) ở trang khách; test dùng `mockApi` của `src/test-utils.tsx`.
- `apps/admin/src/pages/staff/staff-page.tsx` -- cột bảng Nhân viên (nguồn cột file `nhan-vien`).
- `docs/planning/architecture.md` mục 3 -- bảng phiên bản.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- thêm `"exceljs": "4.4.0"` (dependencies, ghim chính xác) bằng `pnpm --filter api add exceljs@4.4.0 --save-exact` -- thư viện có sẵn trong architecture mục 3.
- [x] `docs/planning/architecture.md` -- thêm dòng bảng phiên bản `exceljs (Story 6.1) | 4.4.0 | –`.
- [x] `packages/shared/src/schemas/paging.ts` (mới) + `index.ts` -- chuyển `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `Paginated` từ `audit-logs.ts` sang (sửa import ở `customers.ts`, `orders.ts`, `staff.ts`, `notifications.ts`; `isCalendarDate` giữ nguyên chỗ); thêm `EXPORT_MAX_ROWS = 50_000`, `EXPORT_FORMATS = ['xlsx']`, `type ExportFormat`, trường dùng chung `page`, `pageSize` (không còn `.max` ở trường), `format: z.enum(EXPORT_FORMATS).optional()`, và hàm `superRefine` `checkJsonPageSize` (khi `format` khác `xlsx` mà `pageSize` > `MAX_PAGE_SIZE` thì issue `too_big` ở path `pageSize`, cùng thông điệp như `.max` cũ). Chỉ import `zod`; không có import vòng giữa các file schema.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts` -- `EXPORT_TOO_LARGE` (413) với thông điệp tiếng Việt nêu giới hạn 50.000 dòng và gợi ý thu hẹp bộ lọc.
- [x] `packages/shared/src/schemas/{customers,orders,audit-logs,staff,notifications}.ts` -- 7 query schema dùng trường phân trang + `format` của `paging.ts` và `.superRefine(checkJsonPageSize)`; `customerListQuerySchema` thêm `ids` (chuỗi id cách nhau dấu phẩy → mảng 1–`MAX_PAGE_SIZE` UUID chữ thường); chuyển `CUSTOMER_STATUS_LABELS` vào shared; thêm `AUDIT_SYSTEM_ACTOR_LABEL` ("Hệ thống"), `AUDIT_DELETED_ACTOR_LABEL` ("Tài khoản đã xóa"), `auditActorName(actor)`, `auditActorText(item)`; spec shared tương ứng.
- [x] `apps/api/src/modules/exports/{exports.module.ts,export.service.ts,export.service.spec.ts}` (mới) -- `ExportService` (xem Design Notes): `assertWithinLimit(count)`, `stream(res, options)`; hàm `rowsInIdOrder(ids, load, idOf, batchSize = 1000)`, `excelVnDate(date)`; unit test: định dạng ô, giờ VN với `TZ=UTC`, cắt chuỗi > 32.767 ký tự, 413, thứ tự theo id, bỏ dòng đã mất.
- [x] `apps/api/src/modules/customers/customers.service.ts` (+ spec, module) -- `export(query, user, res)`: snapshot id với `scope.customerWhere(user, { AND: [filterWhere(...), ids?] })` + `orderBy(query.sort)`, một `now`, `warnDays` như `list`, dòng qua `toItem`; file `khach-hang`, cột UX 3.3 (Design Notes). `exportAuditLog(rawId, user, res)`: kiểm phạm vi như `auditLog` rồi `auditLogs.export({ customerId }, res)`. Thêm `ExportService` cuối constructor, cập nhật `new CustomersService(...)`.
- [x] `apps/api/src/modules/customers/customers.controller.ts` -- `list`, `audit`, `orders` nhận `@Res({ passthrough: true }) res`; `format === 'xlsx'` thì gọi hàm xuất, không thì giữ nguyên JSON.
- [x] `apps/api/src/modules/orders/order-list.service.ts` (+ spec, module), `orders.controller.ts` -- `exportList(query, user, res)` (file `don-hang`) và `exportForCustomer(rawId, user, res)` (404 trước khi xuất); dòng qua `toItems` theo lô.
- [x] `apps/api/src/modules/audit-logs/audit-logs.service.ts` (+ spec, module), `audit-logs.controller.ts` -- `export(query, res)` (file `nhat-ky`), `auditLogWhere`, mới nhất trước, `actorsById` theo lô, `id` dạng chuỗi.
- [x] `apps/api/src/modules/staff/staff.service.ts` (+ spec, module), `staff.controller.ts` -- `export(user, res)` (file `nhan-vien`), số liệu `stats(ids, user)` theo lô, cột bảng trang Nhân viên trừ Thao tác.
- [x] `apps/api/src/modules/notifications/notifications.service.ts` (+ spec, module), `notifications.controller.ts` -- `export(user, res)` (file `thong-bao`): Thời gian, Loại, Tiêu đề, Nội dung, Mã khách, Khách, Đã đọc lúc.
- [x] `apps/api/test/support/xlsx.ts` (mới) -- parser supertest gom Buffer + đọc workbook bằng `exceljs`.
- [x] `apps/api/test/exports.e2e-spec.ts` (mới) -- mọi dòng của I/O Matrix (trừ quá / đúng giới hạn và lỗi giữa chừng: unit test), TCCN 1, 2, 3, 5, 7, 8 (bảng: mỗi endpoint × A, B, ADMIN, số dòng file = `total` JSON cùng bộ lọc, lỗi giống JSON) và kiểm tra thêm risk high (B với `ownerId`=A, `q` = mã / username / SĐT khách A, từng `status`, khoảng hạn, `ids` gồm id khách A: không file nào có khách A).
- [x] `apps/api/test/exports-limit.e2e-spec.ts` (mới) -- TCCN 4: 50.001 / 50.000 dòng nhật ký sinh bằng `INSERT … SELECT generate_series` (`$executeRaw` có tham số), timeout đủ dài.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm dòng `?format=xlsx` cho `/staff`, `/customers`, `/customers/:customerA/audit`, `/customers/:customerA/orders`, `/orders`, `/audit-logs`, `/notifications`.
- [x] `apps/admin/src/api/image.ts`, `apps/admin/src/api/exports.ts` (mới, + test) -- export `parseBlobError`; `downloadXlsx(path, params)`: `http.get(path, { params: { ...params, format: 'xlsx' }, responseType: 'blob' })`, tên file từ `Content-Disposition` (dự phòng `export.xlsx`), `saveBlob`; lỗi thì `parseBlobError` rồi ném; `useDownloadXlsx()` (`useMutation`).
- [x] `apps/admin/src/components/export-button.tsx` (mới, + test) -- `ExportButton({ path, params, children = 'Xuất Excel' })`: `loading={isPending}`, lỗi → `App.useApp().message.error(apiErrorMessage(err))`.
- [x] `apps/admin/src/utils/audit-actor.ts`, `apps/admin/src/components/customer-color.ts` -- dùng nhãn/hàm từ shared.
- [x] `apps/admin/src/pages/customers/customers-page.tsx` (+ test) -- `ExportButton` ở tiêu đề với tham số lọc + `sort` (không `page`, `pageSize`); thanh chọn nhiều dòng (ADMIN) thêm `ExportButton` với `{ ids: <id các dòng đã chọn, theo thứ tự hiển thị>.join(','), sort }`.
- [x] `apps/admin/src/pages/orders/orders-page.tsx`, `apps/admin/src/pages/audit/audit-page.tsx` (+ test) -- `ExportButton` ở tiêu đề với bộ lọc hiện tại, không `page`, `pageSize`.

**Acceptance Criteria:**
- Given `CLOCK` = 2026-12-03T17:30:00Z, khách có `expiresAt` 2026-12-03T16:59:59Z, đơn thực thu 1.234.567 trả lúc 2026-12-03T16:30:00Z, when ADMIN gọi `GET /customers?format=xlsx` và `GET /orders?format=xlsx` rồi đọc file bằng `exceljs` với `TZ=UTC`, then header đúng `Content-Type`, `Content-Disposition` attachment `khach-hang_2026-12-04.xlsx` / `don-hang_2026-12-04.xlsx`, một sheet, dòng 1 là tiêu đề tiếng Việt, ô hạn dùng là ngày 03/12/2026 23:59 (giờ VN) định dạng `dd/mm/yyyy hh:mm`, ô ngày thu 03/12/2026 23:30, ô thực thu là số 1234567 định dạng `#,##0`.
- Given `warnDays` 2, A có 120 khách (2 sắp hết hạn), B có 2 khách (1 sắp hết hạn), when A xuất `status=EXPIRING_SOON`, A xuất với `page=1&pageSize=20`, B xuất `ownerId=<A>&q=<mã khách A>`, ADMIN xuất `status=EXPIRING_SOON`, then số dòng lần lượt 2, 120 (đúng thứ tự `sort`), 0, 3; file STAFF không có cột Người tạo, Người phụ trách, file ADMIN có; trạng thái và số ngày còn lại trong file bằng nhãn của `status` và `daysLeft` của `GET /customers` cùng lúc.
- Given khách A có 2 đơn `COMPLETED` + 1 `PENDING`, khách B 1 đơn `COMPLETED`, nhật ký có 7 dòng `STAFF_CREATE` ngày 02/12/2026 giờ VN, một dòng `actorId` null và một dòng actor đã bị xóa hẳn, when A xuất `GET /orders?status=COMPLETED&format=xlsx`, ADMIN xuất nhật ký lọc `action=STAFF_CREATE&from=2026-12-02&to=2026-12-02` và không lọc, A gọi `GET /audit-logs?format=xlsx`, then file đơn của A có đúng 2 dòng của A; file nhật ký lọc có 7 dòng mới nhất trước; file không lọc có người thực hiện "Hệ thống" và "Tài khoản đã xóa"; A nhận 403.
- Given bộ lọc nhật ký khớp 50.001 dòng (và lượt khác 50.000), when ADMIN xuất, then lượt đầu nhận 413 `{ error: { code: "EXPORT_TOO_LARGE", message (tiếng Việt), details: { limit: 50000 } } }` với `Content-Type` JSON; lượt sau nhận file 50.000 dòng dữ liệu.
- Given người dùng đã đăng nhập, when gọi `GET /customers?format=csv` và `GET /customers?status=ABC&format=xlsx`, then cả hai 400 `VALIDATION_ERROR`; và `GET /customers`, `GET /orders`, `GET /audit-logs` không `format` vẫn trả `{ items, total, page, pageSize }` (khách kèm `counts`) như trước.
- Given trang Khách hàng lọc "Sắp hết hạn" + từ khóa "an", trang Đơn hàng lọc "Hoàn tất", trang Nhật ký lọc hành động "Tạo nhân viên" + khoảng ngày, when bấm [Xuất Excel], then request có đúng tham số lọc, `sort` (trang khách), `format=xlsx`, không `page`/`pageSize`, file được lưu với tên server đặt, nút ở trạng thái loading và không bấm lại được khi đang tải; server trả 413 thì hiện `message.error` với thông điệp tiếng Việt và không lưu file.
- Given ADMIN chọn 3 dòng ở danh sách khách, when bấm "Xuất Excel" ở thanh thao tác hàng loạt, then request gửi `ids` của 3 dòng và `sort` hiện tại, file có đúng 3 khách theo thứ tự đang hiển thị; STAFF không có ô chọn; gửi `ids` có id khách ngoài phạm vi thì khách đó không có trong file.
- Given 7 endpoint phân trang (`/staff`, `/customers`, `/customers/:id/orders`, `/customers/:id/audit`, `/orders`, `/audit-logs`, `/notifications`), when e2e dạng bảng gọi từng endpoint với `format=xlsx` bằng A, B, ADMIN, then người được phép nhận file có số dòng bằng `total` của JSON cùng bộ lọc, người không được phép nhận đúng mã lỗi như JSON (B → 404 với đơn/nhật ký khách của A, STAFF → 403 với `/staff`, `/audit-logs`); mỗi biến thể có dòng trong ma trận phạm vi.

## Implementation Notes

- Thư viện: `exceljs` 4.4.0 (dependencies của api, ghim chính xác, đã có trong architecture mục 3; thêm dòng bảng phiên bản). Không thêm thư viện nào khác.
- Danh sách phân trang nhận `format=xlsx` lúc build (TCCN 8, đủ 7 endpoint trả `{ items, total, page, pageSize }`): `GET /staff` (`nhan-vien`), `GET /customers` (`khach-hang`, thêm `ids`), `GET /customers/:id/orders` (`don-hang`), `GET /customers/:id/audit` (`nhat-ky`), `GET /orders` (`don-hang`), `GET /audit-logs` (`nhat-ky`), `GET /notifications` (`thong-bao`). Mỗi biến thể có 3 dòng trong ma trận phạm vi.
- Đọc chi tiết theo lô vẫn đi qua điều kiện phạm vi của danh sách (`scope.customerWhere(user, { id: { in } })`, `scope.orderWhere`, `visibleWhere`, STAFF chưa xóa), không chỉ `{ id: { in } }`: dòng ra khỏi phạm vi trong lúc xuất bị bỏ. Nhật ký chỉ ADMIN (hoặc đã kiểm phạm vi khách trước) nên đọc theo id.
- `ExportService.stream`: người dùng đóng kết nối giữa chừng (`res.destroyed` hoặc `ERR_STREAM_PREMATURE_CLOSE`) thì dừng, không ném lỗi (không ghi log 500); lỗi khác sau khi bắt đầu ghi thì `res.destroy(err)` rồi ném lại. `workbook.commit()` chạy song song với `finished(res)` để không chờ mãi khi kết nối đã đóng.
- `ids` được kiểm ở schema cả khi không có `format` (id sai dạng / > 100 id: 400 ở `ids`), nhưng chỉ ghép vào điều kiện khi xuất; JSON vẫn bỏ qua `ids`.
- File `nhan-vien`: "Kích hoạt" ghi `Bật` / `Tắt`; "Tỉ lệ HH" là chữ `10,5%` như trang Nhân viên (không có kiểu ô phần trăm trong 5 kiểu của Design Notes). Người tạo / người xác nhận đã bị xóa hẳn: ô trống (như "—" trên web).
- Unit test của service danh sách dùng `test/support/export-stub.ts` (stub `ExportService`: `assertWithinLimit` thật, `stream` đọc hết `rowsIterator` và giữ giá trị ô).
- Web: `vi.mock('../utils/save-blob')` không có tác dụng vì `setup-tests.ts` đã nạp cả cây module của app; test bắt lượt lưu file bằng `captureDownloads()` mới trong `test-utils.tsx` (spy `URL.createObjectURL` và `click` của `<a download>`), và `FakeReply` nhận thêm `headers` (cho `Content-Disposition`).
- Kiểm tra thêm (risk high), `exports.e2e-spec.ts` › "scope of the customer file": B xuất `GET /customers?format=xlsx` với `ownerId` = A, `q` = mã / username / SĐT khách A, khoảng hạn phủ mọi khách, `ids` gồm 99 id khách A + 1 khách B, từng `status` (6 giá trị): không file nào có khách của A (mọi mã đều `KHB…`); cùng bộ lọc B vẫn thấy khách của mình. B với `ids` có id khách A chỉ nhận khách B. Tất cả xanh.
- Kết quả kiểm thử (2026-12-13): `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 685, admin 541, api 1312, vn-tz 126; lượt đầu admin có 3 test đầu file `Test timed out in 5000ms` khi chạy song song cả ba gói, chạy lại `--no-file-parallelism` và chạy lại song song đều xanh); `pnpm --filter api test:e2e` xanh (51 file, 1031 test, gồm `exports.e2e-spec.ts` 60 test, `exports-limit.e2e-spec.ts` 2 test, ma trận phạm vi 210 test). `nest build` + chạy `ExportService` từ `dist` ổn.
- Rủi ro nhỏ còn lại: request có `If-None-Match: *` làm `res.send()` mà Nest gọi sau khi file đã gửi xong ném `ERR_HTTP_HEADERS_SENT` (Express coi là "fresh" → 304); file vẫn tới đủ, chỉ có một dòng log 500. Trình duyệt không gửi header này với GET thường.
- Kiểm thử thủ công (mở ba file bằng Excel / LibreOffice / Numbers: tiếng Việt có dấu, cột tiền `#,##0`, ngày giờ VN, tiêu đề cột): chưa làm, chờ người dùng.

- Ghi chú cho ticket sau cùng epic: đã thêm một dòng vào Notes của Story 6.3 (`tickets.py note epic-stats-reports 3`) về cách dùng `ExportService`, `PAGING_FIELDS` / `checkJsonPageSize` và `ExportButton`.
- Sửa sau review (2026-12-13): `ExportService.stream` chờ `'drain'` (đua với `done`) khi `res.writableNeedDrain`, để người tải chậm không làm exceljs đệm cả file trong bộ nhớ; thêm unit test tương ứng (`export.service.spec.ts`).
- Kết quả kiểm thử sau sửa (2026-12-13): `pnpm lint`, `pnpm typecheck` xanh; shared 685, api 1313, vn-tz 126, admin 541 (`TZ=UTC npx vitest run`, không timeout); `pnpm --filter api test:e2e` xanh (51 file, 1031 test).

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `apps/api/src/modules/exports/export.service.ts`: vòng ghi dòng không chờ response `drain`; `StreamBuf.write` của exceljs luôn trả `true` và đệm không giới hạn (`lib/utils/stream-buf.js`, `worksheet-writer.js` `_writeRow`), nên người tải chậm làm XML / zip tới 50.000 dòng dồn trong RAM — đã sửa: khi `res.writableNeedDrain` thì `await Promise.race([once(res, 'drain'), done])` rồi kiểm lại `res.destroyed`; unit test mới (tắt đoạn chờ thì đỏ); chạy lại toàn bộ Verification xanh.
  - `[low]` `[reject]` `packages/shared/src/schemas/customers.ts`: `ids` được kiểm cả khi gọi JSON (`GET /customers?ids=abc` không `format` nay 400, trước đây bỏ qua) — có thật nhưng không client nào gửi `ids` khi không xuất (web chỉ gửi `ids` kèm `format=xlsx`), JSON hợp lệ không đổi; sửa cần kiểm `ids` có điều kiện theo `format` (preprocess / nhánh refine), thêm độ phức tạp cho trường hợp không gặp khi dùng thường.
  - `[low]` `[reject]` `apps/admin/src/components/export-button.tsx` + thanh chọn ở `customers-page.tsx`: `onError` truyền theo lượt `mutate` không chạy nếu nút hàng loạt unmount (đổi trang / lọc / sắp xếp) trước khi request lỗi xong — cần đồng thời request lỗi (mạng / 500) và ADMIN đổi trang trong lúc tải tối đa 100 khách (dưới một giây); tải thành công vẫn lưu file (`saveBlob` nằm trong `mutationFn`); sửa cần thêm tham số cho hook `useDownloadXlsx`.

## Design Notes

**ExportService** (`modules/exports`, inject `CLOCK`; module export `ExportService`, được import bởi Customers, Orders, AuditLogs, Staff, Notifications):

```ts
interface ExportColumn<T> { header: string; width?: number;
  type?: 'text' | 'int' | 'money' | 'date' | 'datetime';   // numFmt: '@'/'0'/'#,##0'/'dd/mm/yyyy'/'dd/mm/yyyy hh:mm'
  value: (row: T) => string | number | Date | null; }
interface ExportOptions<T> { fileName: string /* 'khach-hang' */; sheetName: string;
  columns: readonly ExportColumn<T>[]; rowsIterator: AsyncIterable<T>; }
assertWithinLimit(count: number): void        // > EXPORT_MAX_ROWS → AppException 413
stream<T>(res: Response, o: ExportOptions<T>): Promise<void>
```

- `stream`: đặt header, `new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false })`, dòng tiêu đề in đậm, `addRow(...).commit()` từng dòng (dừng nếu `res.destroyed`), `worksheet.commit()`, `await workbook.commit()`, rồi `await finished(res)` (`node:stream/promises`): chỉ resolve khi response đã kết thúc, nên `res.send()` Nest gọi sau đó (passthrough, giá trị `undefined`) là no-op. Lỗi sau khi đã gửi header: `res.destroy(err)` rồi ném lại.
- Ô `date`/`datetime`: `excelVnDate(d)` = `DateTime.fromJSDate(d, { zone: VN_ZONE }).setZone('UTC', { keepLocalTime: true }).toJSDate()` (exceljs ghi Date theo giờ UTC của nó). `null` → ô trống. Chuỗi cắt ở 32.767 ký tự (giới hạn ô Excel).
- Đọc theo lô (dùng chung): `ids = findMany({ where, orderBy, select: { id: true }, take: EXPORT_MAX_ROWS + 1 })` → `assertWithinLimit(ids.length)` → `rowsInIdOrder(ids, (chunk) => findMany({ where: { id: { in: chunk } }, select }) → dựng item, (row) => row.id)` (lô 1.000, trả đúng thứ tự snapshot, bỏ id đã biến mất). Snapshot id giữ nguyên `orderBy` kèm `id` của danh sách JSON, không trùng/sót dòng khi dữ liệu đổi trong lúc xuất. Item dựng bằng đúng hàm của JSON (`toItem`, `toItems`, `stats`), nên trạng thái, tên người, phạm vi giống hệt.
- Controller: một handler cho cả hai dạng, ví dụ:

```ts
@Get()
list(@Query() query: CustomerListQueryDto, @CurrentUser() me: AdminMe,
     @Res({ passthrough: true }) res: Response): Promise<CustomerList | void> {
  return query.format === 'xlsx' ? this.customers.export(query, me, res) : this.customers.list(query, me);
}
```

- `page`/`pageSize` bị bỏ qua khi xuất; giới hạn `MAX_PAGE_SIZE` chỉ kiểm khi không xuất (Notes của story), bằng `superRefine` ở mức object vì trường không thấy `format`. JSON giữ giới hạn 100, path `pageSize` và thông điệp như cũ (refine của Zod 4 không chạy khi trường khác đã lỗi: chấp nhận). `ids` chỉ ghép vào `where` khi xuất (JSON bỏ qua như khóa lạ trước đây), luôn bên trong `scope.customerWhere`.
- Mỗi service danh sách thêm `ExportService` làm tham số cuối constructor (spec cập nhật `new X(...)` bằng một stub), giữ một service cho mỗi module thay vì thêm service xuất riêng: hàm `where`/`toItem` đang là hàm nội bộ của file đó.
- Cột (tiêu đề tiếng Việt): **khach-hang** (sheet "Khách hàng"): Mã, Họ tên, Username, Gói, Hết hạn (datetime), Số ngày còn lại (int), Trạng thái (`CUSTOMER_STATUS_LABELS[status]`), Máy đang dùng (int), Máy tối đa (int), Đăng nhập cuối (datetime), và chỉ khi item có `createdBy`/`owner` (ADMIN): Người tạo, Người phụ trách. **don-hang** ("Đơn hàng"): Mã CK, Mã khách, Khách, Loại, Gói / thời hạn (`planName ?? formatDuration`), Thực thu (money), Trạng thái, Người tạo, Người xác nhận, Ngày tạo, Ngày thu (datetime). **nhat-ky** ("Nhật ký"): ID (chuỗi), Thời gian, Người thực hiện (`auditActorText`), Hành động (nhãn, mã lạ giữ nguyên), Đối tượng (nhãn), Mã đối tượng, IP, Trước (JSON), Sau (JSON). **nhan-vien**, **thong-bao**: như Tasks. File của `/customers/:id/orders` dùng cột và tên `don-hang`, của `/customers/:id/audit` dùng `nhat-ky`.
- Frontend: tham số rỗng (`undefined`) bị axios bỏ; `ids` gửi dạng chuỗi nối dấu phẩy (không qua `parse` của schema để không thành mảng). `ExportButton` không biết gì về trang: nhận `path` và `params`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` -- expected: xanh (gồm `export.service.spec.ts`, spec các service đã đổi constructor).
- `pnpm --filter api test:e2e` (Docker `postgres-test`, DB mặc định `license_test`) -- expected: xanh, gồm `exports.e2e-spec.ts`, `exports-limit.e2e-spec.ts`, `scope-matrix.e2e-spec.ts`.
- `cd apps/admin && TZ=UTC npx vitest run` (máy bận: nếu chỉ lỗi `Test timed out in 5000ms` / `findBy*` timeout thì chạy lại với `--no-file-parallelism`) -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau (build không chờ): mở ba file đã xuất bằng Excel / LibreOffice / Numbers, kiểm tra tiếng Việt có dấu, cột tiền `#,##0`, ngày giờ VN, tiêu đề cột; ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm hạ tầng xuất Excel: module `exports` (`ExportService.stream(res, { fileName, sheetName, columns, rowsIterator })` dùng `exceljs` 4.4.0 streaming writer, `assertWithinLimit` → 413 `EXPORT_TOO_LARGE`, `rowsInIdOrder`, `excelVnDate`); 7 danh sách phân trang (`/staff`, `/customers`, `/customers/:id/orders`, `/customers/:id/audit`, `/orders`, `/audit-logs`, `/notifications`) nhận `format=xlsx` cùng bộ lọc, phạm vi, quyền; giới hạn 100 dòng/trang chỉ áp cho JSON; web có `ExportButton` ở trang Khách hàng (kể cả xuất các khách đã chọn qua `ids`), Đơn hàng, Nhật ký.
- **File đổi:**
  - `packages/shared/src/schemas/paging.ts` (mới): hằng phân trang, `EXPORT_MAX_ROWS`, `PAGING_FIELDS`, `checkJsonPageSize`.
  - `packages/shared/src/schemas/{customers,orders,audit-logs,staff,notifications}.ts`, `error-codes.ts`, `messages.vi.ts`, `index.ts` (+ spec): `format`, `ids`, `EXPORT_TOO_LARGE`, `CUSTOMER_STATUS_LABELS`, nhãn người thực hiện nhật ký.
  - `apps/api/src/modules/exports/*` (mới): `ExportService`, module, unit test.
  - `apps/api/src/modules/{customers,orders,audit-logs,staff,notifications}/*` (+ spec, module): hàm xuất, nhánh `format=xlsx` ở controller.
  - `apps/api/test/exports.e2e-spec.ts`, `exports-limit.e2e-spec.ts`, `support/xlsx.ts`, `support/export-stub.ts` (mới); `scope-matrix.e2e-spec.ts`: 21 dòng `?format=xlsx`.
  - `apps/admin/src/api/exports.ts`, `components/export-button.tsx` (mới, + test); `api/image.ts`, `test-utils.tsx`, `utils/audit-actor.ts`, `components/customer-color.ts`; trang khách, đơn, nhật ký (+ test).
  - `apps/api/package.json`, `pnpm-lock.yaml`: `exceljs` 4.4.0; `docs/planning/architecture.md` mục 3: dòng bảng phiên bản.
  - `_bmad-output/.../story-doanh-thu-va-so-luong-ban.md`: một dòng Notes cho Story 6.3.
- **Review (quick, 1 lượt):** 3 phát hiện; 1 patch (`medium`: chờ `drain` khi ghi file); 0 deferred; 2 bị loại (`low`): `ids` bị kiểm cả khi gọi JSON (không client nào gửi, sửa cần nhánh điều kiện), `onError` mất khi nút hàng loạt unmount giữa lúc request lỗi (hiếm, sửa cần thêm tham số hook).
- **Đề xuất review tiếp:** `false` (patched: high 0, medium 1, low 0).
- **Kiểm thử:** `pnpm lint`, `pnpm typecheck` xanh; `pnpm --filter @license-system/shared test` 685 xanh; `pnpm --filter api test` 1313 xanh; `test:vn-tz` 126 xanh; admin `TZ=UTC npx vitest run` 541 xanh; `pnpm --filter api test:e2e` 51 file / 1031 test xanh (DB `license_test`).
- **Rủi ro còn lại:** request có `If-None-Match: *` làm `res.send()` của Nest sau khi file đã gửi xong ném `ERR_HTTP_HEADERS_SENT` (file vẫn đủ, thêm một dòng log 500; trình duyệt không gửi header này). Kiểm thử thủ công mở file bằng Excel / LibreOffice / Numbers chưa làm, chờ người dùng. Các danh sách phân trang mới do Epic 3 / 5 thêm song song (ví dụ Story 3.7) chưa có `format=xlsx`.
