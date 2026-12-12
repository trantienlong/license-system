---
title: 'Story 2.12: Lịch sử giao dịch và danh sách đơn'
type: feature
ticket: '12'
created: '2026-12-12'
status: built
baseline_revision: '97206a2adcd986785a3ad37272ce6b8eaf3d2c0d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Tab Giao dịch của chi tiết khách còn là khung trống và trang `/orders` là trang giữ chỗ; API chưa có `GET /customers/:id/orders`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/receipt-image`, nên người dùng không xem được lịch sử đơn (FR-51), danh sách đơn có lọc (FR-53) hay ảnh biên lai, và không có chỗ bấm các luồng QR / xác nhận / hủy / void / phiếu thu đã làm ở Story 2.7–2.13.

**Approach:** Thêm một service đọc đơn (`OrderListService`) đi qua `CustomerScopeService`, trả dòng đơn mở rộng (khách, tên gói, người tạo, người xác nhận, có ảnh) và ẩn người được tính doanh số / hoa hồng với STAFF khi đơn không tính cho chính họ; rồi dựng tab Giao dịch, trang Đơn hàng và một cụm nút thao tác dùng chung gọi lại hook, component của các story trước.

## Boundaries & Constraints

**Always:**
- Mọi truy vấn đơn / khách qua `scope.orderWhere` / `scope.customerWhere` / `scope.findOrderOrThrow`; ngoài phạm vi, không tồn tại, id sai dạng, đơn không có ảnh: cùng 404 `NOT_FOUND`.
- STAFF không bao giờ nhận khóa `creditedToId`, `commissionRate` của đơn có `creditedToId !== user.id` (FR-106, note review Story 2.9), ở cả ba route đọc.
- Khoảng ngày theo giờ VN trọn ngày: `gte startOfVnDate(from)`, `lt vnStartOfDayAfter(startOfVnDate(to), 1)`; test chạy với `TZ=UTC`.
- `createdById` bị bỏ qua với STAFF (không giao với phạm vi, không lỗi).
- Tiền hiện bằng `formatVnd` / `Money`, ngày giờ bằng `DateTimeText` / `formatVnDate` (giờ VN). Chuỗi giao diện tiếng Việt, nút bắt đầu bằng động từ.
- Nút gọi lại `QrModal`, `OrderConfirmModal`, route cancel / void / receipt.pdf có sẵn; không viết lại logic.
- E2E dùng DB riêng `license_test_s212` (đã tạo trong `postgres-test`) và `UPLOAD_DIR` tạm (`mkdtemp`), không để file trong `uploads/`.

**Never:**
- Không đổi `schema.prisma`, migration, `customerStatus`, hành vi của `confirmInTx` / `cancel` / `void` / QR / `ReceiptsService`, không thêm mã lỗi, audit action hay thư viện.
- Không xuất Excel (`?format=xlsx`: Story 6.1), không doanh thu / hoa hồng theo nhân viên (Epic 6), không bảng "Đơn chờ thanh toán" của Dashboard (Story 6.x). Không làm tab Thiết bị / Phiên (Story 3.7), Lịch sử đăng nhập (6.6), Sử dụng (6.5).
- Không ghi audit cho route đọc. Không chạm `.claude/worktrees/`, không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Lịch sử khách | Khách K của A có 4 đơn PENDING, COMPLETED (mã giảm, ảnh), CANCELLED, VOIDED; A / ADMIN gọi `GET /customers/K/orders` | 200 `{ items (4, createdAt giảm dần, id giảm dần khi trùng), total: 4, page: 1, pageSize: 20 }`; mỗi item = `OrderItem` + `customer {id,code,fullName}`, `planName`, `createdBy {id,fullName}`, `confirmedBy` (null khi chưa xác nhận), `hasReceiptImage` | — |
| Khách ngoài phạm vi | B gọi với K; uuid lạ; `abc` | 404 `NOT_FOUND` thân giống nhau | không truy vấn đơn |
| Lọc ngày tạo (VN) | Đơn tạo `2027-01-09T16:30Z` (09/01 23:30 VN) và `2027-01-09T17:30Z` (10/01 00:30 VN); `from=to=2027-01-09` | chỉ đơn 23:30 | — |
| Lọc ngày thu | `dateField=paidAt` + khoảng | so `paidAt`; đơn `paidAt` null không khớp | — |
| Bộ lọc kết hợp | `status`, `planId`, `createdById` (ADMIN), ngày | chỉ đơn khớp mọi bộ lọc, có phân trang | — |
| Query sai | `from > to`; `status=FOO`; `dateField=x`; `pageSize=101`; `planId` không phải uuid | 400 `VALIDATION_ERROR` (field `to`, `status`, …) | — |
| STAFF lọc người tạo | A gửi `createdById=B` | như không gửi: mọi đơn của khách A | — |
| Ẩn hoa hồng | Khách của A có đơn COMPLETED `creditedToId=B`, `commissionRate=10` | A: item không có khóa `creditedToId`, `commissionRate` (list theo khách, `GET /orders`, `GET /orders/:id`); ADMIN: có giá trị; đơn `creditedToId=A`: A thấy giá trị | — |
| Ảnh biên lai | Đơn của khách A có `receiptImageKey` PNG (và một JPEG); ADMIN, A gọi `receipt-image` | 200 đúng byte, `Content-Type` `image/png` / `image/jpeg`, `Cache-Control: private, no-store` | — |
| Ảnh không có | B gọi; đơn không có ảnh; file đã mất; byte không phải ảnh | 404 `NOT_FOUND` giống id không tồn tại | — |
| Void không phải mới nhất (admin) | Bấm [Hủy giao dịch], API 409 `VOID_NOT_LATEST` | `message.error` câu của API, hộp vẫn mở | — |
| Tải phiếu thu lỗi | `receipt.pdf` trả 409 (body Blob) | `message.error` câu của API (đọc lại Blob) | — |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/orders.ts` -- `OrderItem` (có `creditedToId`, `commissionRate`, trường void), `orderVoidSchema`; `enums.ts` (`OrderStatus`, `OrderType`); `schemas/audit-logs.ts` (`DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `Paginated`, `isCalendarDate`; `calendarDate` cục bộ, đã chép ở `customers.ts:264`); `duration.ts`; spec `schemas/orders.spec.ts`. `index.ts` đã export `./schemas/orders`.
- `apps/api/src/modules/orders/orders.service.ts` -- `ORDER_SELECT`, `OrderRow`, `toOrderItem` (đang private; chỉ thêm `export`), `notFound`. Constructor 7 tham số, spec dựng tay: không đổi.
- `apps/api/src/modules/orders/receipt-image.service.ts` -- `ReceiptImageService` (`storage: FileStorage` có `get(key) → Buffer | null`), `RECEIPT_EXTENSIONS`; `files/image-type.ts` `detectImageType`. Spec `receipt-image.service.spec.ts`.
- `apps/api/src/modules/orders/orders.controller.ts` -- mẫu trả ảnh `qrPng` (`@Res({ passthrough: true })`, `StreamableFile`); class không `@Roles`. `orders.module.ts` (providers, exports `OrdersService`, `ReceiptImageService`; imports `FilesModule`). `order-payment.service.ts` là tiền lệ service tách riêng trong module. `dto/order.dto.ts`.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere`, `orderWhere`, `findOrderOrThrow` (trả `Order` đủ cột, có `receiptImageKey`). Không sửa.
- `apps/api/src/common/time/vnTime.ts` -- `startOfVnDate`, `vnStartOfDayAfter`; mẫu lọc khoảng ngày `audit-logs.service.ts:35`, `customers.service.ts:230`. `common/validation/uuid.ts` `parseUuid`.
- `apps/api/src/modules/customers/customers.controller.ts` -- route `@Get(':id/audit')` là mẫu; constructor chỉ có `CustomersService`. `customers.module.ts` đã import `OrdersModule`.
- Test API: `test/support/sales-data.ts` `createOrder` (chưa nhận `createdAt`, `type`, `listPrice`, `discountAmount`, `receiptImageKey`, `commissionRate`, `cancelled*`, `voided*`), `createCustomer`, `createPlan`, `createDiscountCode`; `support/scope-actors.ts`, `support/admin-users.ts`, `support/png-images.ts` (`rgbaPng`); mẫu `UPLOAD_DIR` tạm `test/receipts.e2e-spec.ts:99-116`; `test/scope-matrix.e2e-spec.ts` (`Fixtures`, `rows()`, `orderA` PENDING, `orderCompletedA`, nhóm Phiếu thu PDF ở cuối trước dòng VietQR preview, `jest.setTimeout(30_000)`).
- Admin API: `apps/admin/src/api/orders.ts` (`ORDERS_KEY`, `useInvalidateOrders` invalidate `['orders']` + `['customers']`, mẫu mutation không trả promise trong `onSuccess`), `api/image.ts` (`parseBlobError` cục bộ, `fetchImageDataUrl`), `api/http.ts`.
- Admin component dùng lại: `components/qr-modal.tsx` (`QrModal({ orderId, onClose })`, có nút Xác nhận đã thu bên trong), `components/order-confirm-modal.tsx` (`OrderConfirmModal({ orderId, onClose, onConfirmed? })`), `components/money.tsx`, `date-time-text.tsx`, `utils/vn-time.ts` (`formatVnDate`, `formatVnDateTime`), `utils/payment-form.ts` `termsLabel(planName, terms)`, `utils/zod-rule.ts`, `utils/api-error.ts`, `hooks/use-me.ts`, `api/plans.ts` `usePlans`, `api/staff.ts` `useStaffList`.
- Admin trang: `pages/customers/customer-detail-page.tsx` (`PLACEHOLDER_TABS` có `orders`; tab Nhật ký chỉ render khi chọn), `customer-audit-tab.tsx` (mẫu tab bảng phân trang server, Skeleton, Alert), `customers-page.tsx:128` `OwnerSelect` (chính mình + `useStaffList` 100), mẫu `RangePicker` / `Select` lọc; `customer-actions.tsx` (mẫu `App.useApp().modal.confirm`), `customer-set-expiry-modal.tsx` (mẫu Modal + Form + lỗi field). `router.tsx` `PAGE_COMPONENTS`; `navigation.ts` đã có `/orders` "Đơn hàng".
- Test admin: `test-utils.tsx` (`renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`), `api/image.test.ts` (mẫu Blob trong mock), `pages/customers/customer-detail-page.test.tsx:745` (vòng lặp tab khung có 'Giao dịch'), `layouts/admin-layout.test.tsx:165` (bắt đầu ở `/orders` vì "trang giữ chỗ không gọi API", kiểm `api.calls` rỗng), `auth/require-auth.test.tsx:67,142` (chỉ kiểm không thấy heading).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/orders.ts` (+ `orders.spec.ts`) -- thêm `ORDER_STATUS_LABELS`, `ORDER_TYPE_LABELS`, `ORDER_DATE_FIELDS`, `orderListQuerySchema`, `customerOrdersQuerySchema`, `OrderPerson`, `OrderListItem` theo Design Notes; test mặc định, khóa lạ bị bỏ, lỗi `to` khi `from > to`, status / dateField sai -- hợp đồng chung API và form.
- [x] `apps/api/src/modules/orders/orders.service.ts` -- `export` `ORDER_SELECT`, `OrderRow`, `toOrderItem`; không đổi gì khác -- service đọc dùng lại cùng hình dạng `OrderItem`.
- [x] `apps/api/src/modules/orders/receipt-image.service.ts` (+ spec) -- `read(key)` → `{ data, contentType } | null` (file không có hoặc `detectImageType` null → null) -- gom đọc ảnh biên lai cạnh nơi ghi.
- [x] `apps/api/src/modules/orders/order-list.service.ts` (mới, + `order-list.service.spec.ts`) -- `list`, `listForCustomer`, `get`, `receiptImage` theo Design Notes; unit test mọi dòng I/O Matrix phía API (bộ lọc, STAFF bỏ `createdById`, ẩn hoa hồng, tên người, 404) -- tách đọc khỏi `OrdersService` (916 dòng, constructor dựng tay ở spec), như `OrderPaymentService`.
- [x] `apps/api/src/modules/orders/dto/order.dto.ts` -- `OrderListQueryDto`, `CustomerOrdersQueryDto` -- validation Zod.
- [x] `apps/api/src/modules/orders/orders.controller.ts`, `orders.module.ts` -- inject `OrderListService`; `@Get()` list, `@Get(':id')`, `@Get(':id/receipt-image')` (header `Cache-Control: private, no-store`, `StreamableFile` với `contentType`); module thêm provider và export `OrderListService`.
- [x] `apps/api/src/modules/customers/customers.controller.ts` -- inject `OrderListService`; `@Get(':id/orders')` gọi `listForCustomer`.
- [x] `apps/api/test/support/sales-data.ts` -- `createOrder` nhận thêm `createdAt`, `type`, `listPrice`, `discountAmount`, `receiptImageKey`, `commissionRate`, `cancelledById`, `cancelledAt`, `voidedById`, `voidedAt`, `voidReason` (mặc định giữ hành vi cũ).
- [x] `apps/api/test/orders-list.e2e-spec.ts` (mới) -- `UPLOAD_DIR` tạm, file ảnh ghi qua `FILE_STORAGE`; một test cho mỗi dòng I/O Matrix phía API và mỗi TCCN 1, 3, 4, 6 của story (gồm so thân 404 của B với uuid lạ).
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- `UPLOAD_DIR` tạm; fixture `orderWithImageA` (đơn COMPLETED của khách A có ảnh PNG đã ghi); thêm `rows` `GET /customers/:customerA/orders` {200,404,200}, `GET /orders` {200,200,200}, `GET /orders/:orderA` {200,404,200}, `GET /orders/:orderWithImageA/receipt-image` {200,404,200} (nhóm "Lịch sử giao dịch (Story 2.12)" ngay sau nhóm Phiếu thu PDF).
- [x] `apps/admin/src/api/image.ts` -- export `fetchBlob(url, params?)` (blob, lỗi đi qua `parseBlobError`); `fetchImageDataUrl` dùng nó.
- [x] `apps/admin/src/utils/save-blob.ts` (+ test) -- `saveBlob(blob, fileName)`: `URL.createObjectURL`, `<a download>` click, `revokeObjectURL`.
- [x] `apps/admin/src/api/orders.ts` -- `fetchOrders` / `useOrders`, `fetchCustomerOrders` / `useCustomerOrders`, `cancelOrder` / `useCancelOrder`, `voidOrder` / `useVoidOrder` (`orderVoidSchema.parse`), `fetchOrderReceiptImage` / `useOrderReceiptImage(id | null)`, `downloadReceiptPdf` / `useDownloadReceiptPdf` (tên file `${receiptNo ?? transferCode}.pdf`); mutation ghi gọi `useInvalidateOrders`.
- [x] `apps/admin/src/components/order-status-tag.tsx`, `order-void-modal.tsx`, `receipt-image-modal.tsx`, `order-actions.tsx` (+ `order-actions.test.tsx`) -- theo Design Notes; test nút theo trạng thái × vai trò và từng luồng (QR, xác nhận, hủy đơn, hủy giao dịch có lý do + 409, tải PDF, xem ảnh).
- [x] `apps/admin/src/components/staff-select.tsx` + `pages/customers/customers-page.tsx` -- chuyển `OwnerSelect` thành `StaffSelect({ me, label, value, onChange })` dùng chung; trang khách giữ hành vi, test cũ xanh.
- [x] `apps/admin/src/pages/customers/customer-orders-tab.tsx` + `customer-detail-page.tsx` -- tab Giao dịch thật (bỏ `orders` khỏi `PLACEHOLDER_TABS`, giữ thứ tự tab UX 3.5, chỉ render khi tab được chọn); cập nhật `customer-detail-page.test.tsx` (vòng lặp tab khung bỏ 'Giao dịch', thêm test tab Giao dịch).
- [x] `apps/admin/src/pages/orders/orders-page.tsx` (+ `orders-page.test.tsx`), `router.tsx` -- trang Đơn hàng thật cho `/orders`; `layouts/admin-layout.test.tsx` đổi trang khởi đầu "không gọi API" sang `/expiry` (heading "Lịch hết hạn").
- [x] `docs/planning/architecture.md` mục 7.1 dòng "Đơn" -- ghi query của `GET /orders` (`status`, `dateField`, `from`, `to`, `planId`, `createdById` bỏ qua với STAFF, phân trang), dòng trả về (`OrderListItem`, STAFF không nhận `creditedToId` / `commissionRate` của đơn tính cho người khác), `GET /customers/:id/orders` mới nhất trước, `receipt-image` (404 khi không có ảnh, `Cache-Control: private, no-store`).

**Acceptance Criteria:**
- Given khách của STAFF A có 4 đơn ở TCCN 1, when ADMIN rồi A mở tab Giao dịch, then bảng hiện 4 dòng mới nhất trước với cột Ngày · Loại · Gói / thời hạn · Giá gốc · Giảm giá · Thực thu · Mã CK · Người tạo · Người xác nhận · Hạn trước → hạn sau · Ảnh biên lai · Trạng thái · Thao tác, tiền dạng `450.000 ₫`, ngày giờ VN.
- Given bảng đó, when xem cột Thao tác, then PENDING có [Xem QR] [Xác nhận đã thu] [Hủy đơn]; COMPLETED có [Tải phiếu thu PDF] và [Hủy giao dịch] chỉ với ADMIN; VOIDED có [Tải phiếu thu PDF]; đơn có ảnh có [Xem ảnh biên lai]; CANCELLED không có nút.
- Given mỗi nút, when bấm, then mở đúng Modal QR, hộp xác nhận có khối tóm tắt, hộp xác nhận hủy đơn, tải file `PT-….pdf`, hộp Hủy giao dịch có ô Lý do bắt buộc, ảnh biên lai; làm xong (xác nhận, hủy đơn, hủy giao dịch) thì bảng và đầu trang khách tải lại.
- Given ADMIN mở menu "Đơn hàng", when trang tải xong, then bảng có cột Mã CK · Khách · Loại · Gói / thời hạn · Thực thu · Trạng thái · Người tạo · Người xác nhận · Ngày · Thao tác, bộ lọc Trạng thái, Theo ngày (Ngày tạo / Ngày thu) + khoảng ngày, Gói, Người tạo; STAFF không có ô Người tạo.
- Given trang Đơn hàng, when đổi bộ lọc, then request `GET /orders` mang đúng `status`, `dateField`, `from`/`to` dạng `YYYY-MM-DD`, `planId`, `createdById` và về trang 1; bấm tên khách mở `/customers/:id`; đang tải lần đầu hiện Skeleton; không có đơn hiện câu dẫn, có bộ lọc mà rỗng hiện "Không có đơn nào khớp bộ lọc.".
- Given e2e, when chạy ma trận phạm vi, then có 12 dòng mới cho bốn route và tất cả xanh.

## Implementation Notes

- API: `OrderListService` (`order-list.service.ts`) có thêm hàm thuần `orderListFilters(query, user)` (export để unit test bộ lọc, như `auditLogWhere`). `listForCustomer` dùng `scope.findCustomerOrThrow` (chính là `parseUuid` ?? 404 → `findFirst(customerWhere(user, { id }))` ?? 404 của Design Notes), rồi `orderWhere(user, { customerId })`. `count` + `findMany` chạy trong `$transaction([...])` như `AuditLogsService.list`. `ReceiptImageService.read` trả `ReceiptImage { data, contentType }` (interface export). Không đổi schema, migration, `OrdersService` (chỉ thêm `export` cho `ORDER_SELECT`, `OrderRow`, `toOrderItem`), không thêm mã lỗi, audit action hay thư viện.
- Route mới: `GET /orders`, `GET /orders/:id`, `GET /orders/:id/receipt-image` (header `Cache-Control: private, no-store`, `StreamableFile` theo `contentType`), `GET /customers/:id/orders`. `OrdersModule` export thêm `OrderListService`; `CustomersController` inject nó.
- Admin: thêm `components/order-columns.tsx` (định nghĩa cột dùng chung theo khóa, `orderColumns(keys)`) để hai bảng không chép cột "Cột dùng chung" của Design Notes; tab Giao dịch và trang Đơn hàng chỉ khai báo thứ tự cột. `StaffSelect` thay `OwnerSelect` (trang khách truyền `label="Người phụ trách"`, hành vi giữ nguyên, test cũ xanh).
- Cột "Hạn trước → hạn sau": đơn chưa từng xác nhận (`newExpiresAt` null: chờ, đã hủy) hiện "—" thay vì "Chưa kích hoạt → —" (đơn chờ của khách đang hoạt động không phải "chưa kích hoạt"); đơn đã xác nhận theo đúng Design Notes (`Chưa kích hoạt` khi `prevExpiresAt` null).
- `saveBlob` thu hồi URL của Blob sau `REVOKE_DELAY_MS` (10 giây) thay vì ngay sau `click()`: một số trình duyệt đọc Blob sau khi `click()` trả về.
- `useOrderReceiptImage` đặt `gcTime: 0` (ảnh tới 5 MB, không giữ data URL sau khi hộp đóng). `useDownloadReceiptPdf` là mutation chỉ đọc (không invalidate).
- Test admin: thêm `src/test-orders.ts` (bốn đơn mẫu của TCCN 1, dùng chung cho `order-actions`, `orders-page`, `customer-detail-page`). `vi.mock('../utils/save-blob')` không tác dụng vì `setup-tests.ts` nạp cả app (qua `test-utils`) trước khi mock đăng ký, nên test tải PDF thay `URL.createObjectURL` và `HTMLAnchorElement.prototype.click` để đọc Blob và tên file.
- E2E: `orders-list.e2e-spec.ts` (23 test: mỗi dòng I/O Matrix phía API, TCCN 1, 3, 4, 6, thêm khách đã xóa mềm 404, giữ tên người tạo đã xóa mềm, giữ tên gói đã xóa mềm, phân trang theo khách). Ảnh ghi qua `FILE_STORAGE` dưới `mkdtemp`; đọc thân ảnh bằng parser `pdfBody` sẵn có (gom byte, dùng được cho mọi `Content-Type`). Ma trận phạm vi: 120 → 132 dòng, fixture `orderWithImageA`, `UPLOAD_DIR` tạm.
- Kết quả kiểm thử (2026-12-12): `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 473, admin 443, api 859; lần chạy song song đầu `renew-modal.test.tsx` "quotes the default renewal plan…" đỏ một lần do máy bận, chạy riêng, chạy `pnpm -r --workspace-concurrency=1 test` và chạy lại `pnpm test` đều xanh); `TEST_DATABASE_URL=…/license_test_s212 pnpm --filter api test:e2e` xanh 34 suite / 716 test; `git status --short` không có file trong `uploads/`.
- Chưa kiểm thử tay trên trình duyệt (tải PDF thật, xem ảnh biên lai thật).

## Plan Change Log

- Thêm file ngoài Code Map: `apps/admin/src/components/order-columns.tsx` (cột dùng chung) và `apps/admin/src/test-orders.ts` (dữ liệu mẫu cho test).
- Cột "Hạn trước → hạn sau" hiện "—" cho đơn chưa xác nhận (xem Implementation Notes).

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 2, false 1, maybe-false 0
- findings:
  - `[low]` `[reject]` Ô lọc "Người tạo" của trang Đơn hàng (`StaffSelect`: chính mình + nhân viên chưa xóa, tối đa 100) không chọn được người tạo đã xóa mềm hay ADMIN khác, dù bảng vẫn hiện tên họ — có thật (`staff.service.ts:149` lọc `deletedAt: null`, `role: STAFF`), nhưng hiếm gặp hằng ngày (lọc đơn theo người đã nghỉ) và sửa cần nguồn dữ liệu mới (route liệt kê người tạo), không phải sửa trực tiếp; cùng giới hạn với ô "Người phụ trách" của trang khách.
  - `[low]` `[reject]` Trang Đơn hàng đang lọc, ở trang cuối chỉ còn một đơn: xác nhận / hủy đơn đó làm lần tải lại trả `items: []` với `total > 0`, bảng báo "Không có đơn nào khớp bộ lọc." vì state `page` không tự lùi — có thật (`orders-page.tsx` chỉ đặt lại `page` khi đổi lọc), nhưng chỉ xảy ra ở trang thứ hai trở đi với đúng một đơn còn lại, và sửa phải thêm nhánh kẹp trang; tab Giao dịch không bị (không lọc, thao tác không bỏ dòng khỏi danh sách). Trang Khách hàng có sẵn cùng mẫu.
  - `[false]` `[reject]` STAFF suy ra được người được tính doanh số từ `confirmedBy` / `createdBy` dù `creditedToId` bị ẩn — không phải lỗi: TCCN 1 và 5 của story bắt buộc hiện Người tạo, Người xác nhận cho người dùng trong phạm vi; FR-106 giới hạn xem doanh số, hoa hồng của người khác, và `commissionRate` vẫn bị ẩn đúng như note review Story 2.9.

## Design Notes

- **Shared:**

```ts
export const ORDER_STATUS_LABELS = { PENDING: 'Chờ thanh toán', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy', VOIDED: 'Đã hủy giao dịch' } // Readonly<Record<OrderStatus,string>>, Object.freeze
export const ORDER_TYPE_LABELS = { NEW: 'Mua mới', RENEWAL: 'Gia hạn' }
export const ORDER_DATE_FIELDS = ['createdAt', 'paidAt'] as const; // OrderDateField
export const orderListQuerySchema = z.object({ page, pageSize /* như customerAuditQuerySchema */,
  status: z.enum(OrderStatus).optional(), planId: z.uuid().toLowerCase().optional(),
  createdById: z.uuid().toLowerCase().optional(), dateField: z.enum(ORDER_DATE_FIELDS).default('createdAt'),
  from: calendarDate.optional(), to: calendarDate.optional() })
  .refine(q => !q.from || !q.to || q.from <= q.to, { path: ['to'], error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' });
export const customerOrdersQuerySchema = z.object({ page, pageSize });
export interface OrderPerson { id: string; fullName: string }
export interface OrderListItem extends Omit<OrderItem, 'creditedToId' | 'commissionRate'> {
  creditedToId?: string | null; commissionRate?: number | null; // vắng khi STAFF và đơn không tính cho mình
  customer: { id: string; code: string; fullName: string }; planName: string | null;
  createdBy: OrderPerson | null; confirmedBy: OrderPerson | null; hasReceiptImage: boolean;
}
```
  `calendarDate` chép cục bộ lần thứ ba (3 dòng) thay vì gom: gom phải sửa `audit-logs.ts` và `customers.ts` mà các epic đang chạy song song có thể sửa.
- **`OrderListService`** (prisma, scope, `ReceiptImageService`): `LIST_SELECT = { ...ORDER_SELECT, receiptImageKey: true, customer: { select: { id, code, fullName } }, plan: { select: { name: true } } }`; `orderBy [{ createdAt: 'desc' }, { id: 'desc' }]`, `skip`/`take`, `findMany` + `count` cùng `where`.
  - `list(query, user)`: `scope.orderWhere(user, { AND: filters })`; `createdById` chỉ thêm khi ADMIN; khoảng ngày `{ [dateField]: { gte, lt } }`.
  - `listForCustomer(rawId, query, user)`: `parseUuid` ?? 404 → khách `findFirst(customerWhere(user, { id }))` ?? 404 → `orderWhere(user, { customerId: id })`.
  - `get(rawId, user)`: `parseUuid` ?? 404 → `findFirst(orderWhere(user, { id }))` ?? 404.
  - `receiptImage(rawId, user)`: `scope.findOrderOrThrow` → `receiptImageKey` null → 404 → `receipts.read(key)` null → 404.
  - Dựng item: một `adminUser.findMany({ where: { id: { in: [createdById, confirmedById không null, bỏ trùng] } }, select: { id, fullName } })` cho cả trang (không lọc `deletedAt`: lịch sử giữ tên người đã xóa); bỏ `receiptImageKey`, `customer`, `plan` khỏi row trước `toOrderItem`; `hasReceiptImage = receiptImageKey !== null`; `if (user.role !== ADMIN && row.creditedToId !== user.id) { delete item.creditedToId; delete item.commissionRate }`.
- **Nhãn nút** (AGENTS: tiếng Việt, động từ đầu): story [QR] → "Xem QR", [Hủy] → "Hủy đơn", [Phiếu thu PDF] → "Tải phiếu thu PDF", [Void] → "Hủy giao dịch" (trùng nhãn audit `ORDER_VOID`), [Xem ảnh biên lai], [Xác nhận đã thu] giữ nguyên.
- **`OrderActions({ order: OrderListItem })`**: `Space size={4} wrap` các `Button size="small"`; state đơn đang mở cho `QrModal` / `OrderConfirmModal` / `OrderVoidModal` / `ReceiptImageModal` (render khi mở). Hủy đơn: `modal.confirm({ title: 'Hủy đơn {mã CK}?', okText: 'Hủy đơn', okButtonProps: { danger: true }, cancelText: 'Đóng' })` → `useCancelOrder`, xong `message.success('Đã hủy đơn.')`, lỗi `message.error(apiErrorMessage)`. PDF: `useDownloadReceiptPdf`, nút `loading` khi đang tải, lỗi `message.error`.
- **`OrderVoidModal({ order, onClose })`**: tiêu đề `Hủy giao dịch {mã CK}`, dòng "Khách trở về hạn {prevExpiresAt | 'chưa kích hoạt'}.", TextArea Lý do (`zodRule(orderVoidSchema.shape.reason)`, `maxLength` `REASON_MAX_LENGTH`, `showCount`), nút [Hủy giao dịch] danger (loading, chặn bấm hai lần) và [Đóng]; xong `message.success('Đã hủy giao dịch.')` + đóng; lỗi field `reason` gắn vào ô, lỗi khác `message.error` và hộp vẫn mở.
- **`ReceiptImageModal({ order, onClose })`**: `useOrderReceiptImage(order.id)`; tiêu đề `Ảnh biên lai {mã CK}`; `<img alt="Ảnh biên lai {mã CK}" style={{ maxWidth: '100%' }}>`; Skeleton khi tải, Alert khi lỗi; footer [Đóng].
- **Cột dùng chung:** Ngày = `DateTimeText createdAt`, thêm dòng phụ `Thu: {formatVnDateTime(paidAt)}` khi có; Loại = `ORDER_TYPE_LABELS`; Gói / thời hạn = `termsLabel(planName, order)`; Thực thu = `amountReceived` hoặc "—"; Người tạo / xác nhận = `fullName` hoặc "—"; Hạn = `{prev ? formatVnDate : 'Chưa kích hoạt'} → {new ? formatVnDate : '—'}`; Ảnh biên lai = "Có" / "—"; Trạng thái = `OrderStatusTag` (PENDING gold, COMPLETED green, CANCELLED default, VOIDED red). Bảng `scroll={{ x: 'max-content' }}`, phân trang server như `CustomerAuditTab`.
- **Tab Giao dịch:** rỗng "Khách chưa có giao dịch nào.". **Trang Đơn hàng:** tiêu đề "Đơn hàng"; bộ lọc Select Trạng thái (allowClear), Select "Theo ngày" (Ngày tạo / Ngày thu), `RangePicker` `DD/MM/YYYY`, Select Gói (`usePlans`), `StaffSelect` "Người tạo" chỉ ADMIN; đổi lọc về trang 1; Khách = `Link` tên + mã phụ; rỗng không lọc: "Chưa có đơn nào. Đơn được tạo khi tạo khách hoặc gia hạn." + nút [Mở danh sách khách] (`/customers`).
- **Gom code:** `OrderActions`, `OrderStatusTag` dùng ở hai bảng nên đặt `components/`; `OwnerSelect` có người dùng thứ hai nên thành `StaffSelect`; `fetchBlob` dùng chung cho ảnh và PDF.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh, có test schema mới.
- `pnpm --filter api test -- order-list receipt-image orders.service` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s212 pnpm --filter api test:e2e -- orders-list scope-matrix` -- expected: xanh; ma trận có 12 dòng mới.
- `pnpm --filter admin test -- order-actions orders-page customer-detail-page customers-page admin-layout save-blob image` -- expected: xanh (chỉ `Test timed out in 5000ms` thì chạy lại từng gói).
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (timeout 5000ms của admin: chạy lại `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s212 pnpm --filter api test:e2e` -- expected: toàn bộ xanh.
- `git status --short` -- expected: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

## Auto Run Result

Status: built

**Tóm tắt:** Thêm `OrderListService` (đọc đơn qua `CustomerScopeService`) với `GET /orders` (lọc `status`, `planId`, `createdById` chỉ ADMIN, khoảng ngày VN theo `createdAt` / `paidAt`, phân trang), `GET /orders/:id`, `GET /orders/:id/receipt-image` (`Cache-Control: private, no-store`, 404 khi không có ảnh) và `GET /customers/:id/orders`; dòng `OrderListItem` có khách, tên gói, người tạo, người xác nhận, cờ có ảnh; STAFF không nhận `creditedToId` / `commissionRate` của đơn tính cho người khác. Admin có tab Giao dịch thật, trang `/orders` thật và cụm nút `OrderActions` dùng chung (Xem QR, Xác nhận đã thu, Hủy đơn, Tải phiếu thu PDF, Hủy giao dịch chỉ ADMIN, Xem ảnh biên lai).

**File thay đổi:**
- `packages/shared/src/schemas/orders.ts` (+ spec): nhãn trạng thái / loại đơn, `orderListQuerySchema`, `customerOrdersQuerySchema`, `OrderPerson`, `OrderListItem`.
- `apps/api/src/modules/orders/order-list.service.ts` (+ spec, mới): đọc đơn, bộ lọc, ẩn hoa hồng, ảnh biên lai.
- `apps/api/src/modules/orders/receipt-image.service.ts` (+ spec): `read(key)`.
- `apps/api/src/modules/orders/orders.service.ts`: chỉ thêm `export` cho `ORDER_SELECT`, `OrderRow`, `toOrderItem`.
- `apps/api/src/modules/orders/orders.controller.ts`, `orders.module.ts`, `dto/order.dto.ts`: ba route GET, provider / export `OrderListService`, DTO query.
- `apps/api/src/modules/customers/customers.controller.ts`, `customers.module.ts`: `GET /customers/:id/orders` (chú thích module).
- `apps/api/test/orders-list.e2e-spec.ts` (mới, 23 test), `scope-matrix.e2e-spec.ts` (+12 dòng, `UPLOAD_DIR` tạm), `support/sales-data.ts` (`createOrder` nhận thêm cột).
- `apps/admin/src/api/orders.ts`, `api/image.ts` (+ test): hook đọc / hủy / void / ảnh / tải PDF, `fetchBlob`.
- `apps/admin/src/components/order-actions.tsx` (+ test), `order-columns.tsx`, `order-status-tag.tsx`, `order-void-modal.tsx`, `receipt-image-modal.tsx`, `staff-select.tsx`; `utils/save-blob.ts` (+ test); `test-orders.ts`.
- `apps/admin/src/pages/customers/customer-orders-tab.tsx` (mới), `customer-detail-page.tsx` (+ test), `customers-page.tsx` (dùng `StaffSelect`); `pages/orders/orders-page.tsx` (+ test, mới); `router.tsx`; `layouts/admin-layout.test.tsx` (trang khởi đầu `/expiry`).
- `docs/planning/architecture.md` mục 7.1: query và dạng trả về của các route mới.

**Review (quick, 1 lượt):** 3 phát hiện — 0 patch, 0 defer, 3 bị loại: (1) ô "Người tạo" không chọn được người đã xóa mềm hay ADMIN khác (low, hiếm, sửa cần route mới); (2) trang cuối có thể trống sau thao tác khi đang lọc (low, hiếm, sửa phải thêm nhánh kẹp trang); (3) STAFF suy ra người được tính doanh số từ Người tạo / Người xác nhận (false: story bắt buộc hai cột này, `commissionRate` vẫn ẩn).

**Đề xuất review tiếp:** `false` (không có patch nào: high 0, medium 0, low 0 được vá).

**Kiểm thử:**
- `pnpm lint && pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 473, admin 36 file / 443, api 43 suite / 859, `test:vn-tz` 107); `pnpm --filter admin test` chạy lại riêng: xanh 443.
- `TEST_DATABASE_URL=…/license_test_s212 pnpm --filter api test:e2e`: xanh 34 suite / 716 test; chạy riêng `orders-list scope-matrix` (JSON): 155 test xanh, đủ 12 dòng ma trận mới và mọi test phủ các dòng I/O Matrix.
- `git status`: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

**Rủi ro còn lại:** chưa kiểm thử tay trên trình duyệt (tải phiếu thu PDF thật, xem ảnh biên lai thật); hai giới hạn low ở trên chưa sửa; câu "Khách trở về hạn chưa kích hoạt." trong hộp Hủy giao dịch hơi gượng (PO có thể muốn đổi câu).
