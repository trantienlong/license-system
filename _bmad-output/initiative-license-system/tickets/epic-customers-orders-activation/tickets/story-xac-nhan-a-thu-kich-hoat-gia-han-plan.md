---
title: 'Story 2.9: Xác nhận đã thu & kích hoạt / gia hạn'
type: feature
ticket: '9'
created: '2026-12-12'
status: built
baseline_revision: 'c8d42bf11ea2d962f3bc557d1a91c0eeb791ad19'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-xac-nhan-a-thu-kich-hoat-gia-han.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Đơn chờ (Story 2.7, 2.8) chưa xác nhận được: không có nút "Xác nhận đã thu" để áp hạn mới (FR-44, 46), không kích hoạt / gia hạn nhanh trong một bước (FR-21b, 45), không ảnh biên lai, không chốt người được tính doanh số / hoa hồng, không báo Admin khi nhân viên xác nhận (FR-94), không an toàn khi bấm song song (NFR-11, C4).

**Approach:** `OrdersService.confirmInTx` chạy 9 bước architecture 6.4 trong transaction khóa dòng `Order → Customer → DiscountCode → Counter`; dùng chung cho `POST /orders/:id/confirm`, `POST /orders?confirm=true` (Gia hạn nhanh) và `POST /customers` `activation: ACTIVATE_NOW`. Ảnh biên lai ghi qua `FileStorage` trước transaction, xóa khi lỗi. Admin: RenewModal ở chi tiết khách, "Kích hoạt ngay" ở Drawer Tạo khách, nút [Xác nhận đã thu] trong Modal QR mở hộp xác nhận có tóm tắt hạn trước → sau do server tính (`GET /orders/:id/confirm-preview`).

## Boundaries & Constraints

**Always:**
- Đơn / khách tìm qua `CustomerScopeService` (`orderWhere`, `customerWhere`) sau khi khóa dòng; ngoài phạm vi, đã xóa, không tồn tại, id sai dạng → 404 `NOT_FOUND`, không ghi gì, không còn file.
- Thứ tự lỗi khi xác nhận: body Zod 400 → id sai dạng 404 → loại ảnh 400 → `paidAt` sau hôm nay 400 → 404 → đơn không `PENDING` 409 `ORDER_NOT_PENDING` → thiếu ảnh khi `license.requireReceiptImage` 422 `RECEIPT_REQUIRED` → hết lượt mã 422 `DISCOUNT_EXHAUSTED`. Ảnh > 5 MB: multer trả 413 `PAYLOAD_TOO_LARGE`.
- Hạn mới chỉ bằng `computeNewExpiry(customer.expiresAt, now, order.durationValue, order.durationUnit)`; `now` từ `CLOCK`. Tiền số nguyên VND. `receiptNo` = `PT-{YYYYMM giờ VN của now}-{số đếm ≥ 4 chữ số}` từ `Counter` key `receipt:YYYYMM`.
- Một transaction cho tạo + xác nhận (và tạo khách + đơn + xác nhận): lỗi bất kỳ bước nào → không còn khách mới, đơn mới, file. Audit `ORDER_CONFIRM` (`entityType` `Order`, `customerId`) trong cùng transaction; tạo đơn vẫn ghi `ORDER_CREATE`, tạo khách vẫn ghi `CUSTOMER_CREATE`.
- SQL thô chỉ cho khóa dòng, cập nhật nguyên tử `usedCount`, `Counter`; luôn `$queryRaw` / `$executeRaw` có tham số.
- Thư viện: không thêm. Upload theo mẫu `FileInterceptor` bộ nhớ có `limits` (`settings.controller.ts`). Chuỗi giao diện tiếng Việt; mã lỗi / thông điệp mới ở `packages/shared`.

**Never:**
- Không thêm guard trùng lặp (`WHERE status = 'PENDING'` khi cập nhật đơn) thay cho `FOR UPDATE`: kiểm tra đột biến phải đỏ khi bỏ khóa.
- Không job / cron nào đổi `expiresAt` hay trạng thái đơn. Không phát realtime `notification:new` (Story 5.1). Không đổi `GET /settings/public`.
- Không làm void, `prevState` khôi phục (Story 2.11), phiếu thu PDF (2.13), tab Giao dịch / `GET /orders*` danh sách, `GET /orders/:id`, `GET /orders/:id/receipt-image` (2.12), dùng thử `TRIAL` (2.10), License API `EXPIRED` (Epic 3).
- Không đổi schema Prisma, migration; không commit ảnh / `uploads/`; không chạm `.claude/worktrees/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Xác nhận gia hạn (TCCN 1) | K hết hạn 10/01/2027 23:59:59 VN, `firstActivatedAt` có; đơn RENEWAL `PENDING` gói 1 MONTH (maxDevices 1); now 08/01/2027 VN; STAFF A `POST /orders/:id/confirm` multipart `amountReceived=450000`, `paidAt`, `paymentMethod=BANK_TRANSFER` | 200 `OrderItem` `COMPLETED`, `prevExpiresAt` `2027-01-10T16:59:59.000Z`, `newExpiresAt` `2027-02-10T16:59:59.000Z`, `receiptNo` `PT-202701-0001`, `confirmedById` A; DB: `prevState` = khách trước khi đổi; khách `expiresAt` mới, `isTrial` false, `currentPlanId` = gói đơn; một audit `ORDER_CONFIRM` có `customerId` | — |
| Body JSON / thiếu `paidAt` | `{ amountReceived, paymentMethod }` JSON | như trên, `paidAt` = now | — |
| Body sai | thiếu `amountReceived`; `amountReceived=-1` / `abc`; `paymentMethod=CARD`; `paidAt` sai dạng; `paidAt` sau 23:59:59 hôm nay VN | đơn không đổi | 400 `VALIDATION_ERROR` field tương ứng |
| Ảnh biên lai (TCCN 2) | `requireReceiptImage` bật: không ảnh; WebP 1 MB; > 5 MB; file chữ đặt tên `.png` | lần lượt: 422 `RECEIPT_REQUIRED`; 200 và file `receipts/<uuid>.webp` đúng byte, `receiptImageKey` = khóa đó; 413; 400 field `receiptImage` | mỗi lần bị từ chối: đơn `PENDING`, danh sách file trong `UPLOAD_DIR` không đổi |
| Song song cùng đơn (TCCN 3) | 2 request confirm một đơn cùng lúc (lặp 5 vòng) | đúng một 200, một 409 `ORDER_NOT_PENDING`; hạn cộng một lần; một `receiptNo` | — |
| Hai đơn cùng khách (TCCN 4) | 2 đơn RENEWAL 1 tháng của K, confirm cùng lúc (lặp 5 vòng) | cả hai 200; hạn cuối = cộng đủ 2 tháng; hai `receiptNo` khác nhau | — |
| Không tự gia hạn (TCCN 7) | K hết hạn + đơn `PENDING`; tua `FakeClock` 30 ngày | `expiresAt`, đơn không đổi; `GET /customers/:K` `status` `EXPIRED` | — |
| Thông báo (TCCN 8) | 2 ADMIN hoạt động, 1 ADMIN `isActive` false, 1 ADMIN đã xóa; STAFF xác nhận Đ1, ADMIN xác nhận Đ2 | mỗi ADMIN hoạt động đúng 1 `Notification` `ORDER_COMPLETED_BY_STAFF` `orderId` Đ1, `customerId`, `dedupeKey` `ORDER_COMPLETED_BY_STAFF:{Đ1}`; ADMIN tắt / xóa: 0; Đ2: 0 | — |
| Doanh số, hoa hồng (TCCN 9) | A (10%) tạo Đ1, Đ2; A xác nhận Đ1, ADMIN xác nhận Đ2; rồi `PATCH /staff/:A {commissionRate:15}` | Đ1, Đ2: `creditedToId` A, `commissionRate` 10 (không đổi sau PATCH); `GET /staff` A: `monthOrderCount` 2, `monthRevenue` = tổng thực thu | — |
| Lỗi không để file (TCCN 10) | đơn có mã đã hết lượt, kèm PNG hợp lệ | đơn `PENDING`, `usedCount` không đổi, không file | 422 `DISCOUNT_EXHAUSTED` |
| Số máy (TCCN 11) | K `maxDevices` 5; xác nhận đơn gói 2 máy rồi đơn gói 10 máy | sau đơn đầu 5; sau đơn sau 10; đơn tự nhập (không gói) không đổi `maxDevices` | — |
| Mã lúc xác nhận (TCCN 12) | Đ1 mã sau đó bị tắt + qua `endsAt`; Đ2 mã sau đó hết lượt | Đ1 200, `usedCount` +1; Đ2 `PENDING` | Đ2 422 `DISCOUNT_EXHAUSTED` |
| Đơn không chờ | đơn `COMPLETED` / `CANCELLED` | không đổi | 409 `ORDER_NOT_PENDING` |
| Gia hạn nhanh (TCCN 5) | `POST /orders?confirm=true` `{customerId, planId, payment:{…}}` (JSON hoặc multipart `payment[amountReceived]`…) | 201 đơn `COMPLETED`; khách hạn mới; audit `ORDER_CREATE` + `ORDER_CONFIRM` | `requireReceiptImage` bật, không ảnh: 422 `RECEIPT_REQUIRED`, số đơn không đổi, không file |
| Sai kết hợp ở `/orders` | `?confirm=true` thiếu `payment`; không confirm mà có `payment` hoặc có file; `confirm=yes` | không tạo gì | 400 field `payment` / `receiptImage` / `confirm` |
| Kích hoạt ngay (TCCN 5) | `POST /customers` `activation:ACTIVATE_NOW`, `order`, `payment` (+ ảnh) | 201 khách đã kích hoạt (`expiresAt` = hôm nay VN + thời hạn, 23:59:59 VN; `firstActivatedAt` = now) + `order` `COMPLETED` loại `NEW`; 3 audit cùng `customerId` | lỗi phần xác nhận (thiếu ảnh khi bắt buộc): không khách, đơn, audit, file; username dùng lại được |
| Body tạo khách sai | `ACTIVATE_NOW` thiếu `order` / `payment`; `payment` với `PENDING`; file với `PENDING` | không tạo gì | 400 field `order` / `payment` / `receiptImage` |
| Xem trước xác nhận | `GET /orders/:id/confirm-preview` đơn `PENDING` | 200 `OrderConfirmPreview` (khách, gói, tiền, `prevExpiresAt`, `newExpiresAt` theo now); không ghi gì | 409 đơn không chờ; 404 ngoài phạm vi |
| Phạm vi (TCCN 13) | STAFF B: confirm đơn của khách A; `POST /orders?confirm=true` khách A; preview đơn của A | không gì đổi | 404 `NOT_FOUND` |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma` -- `Order` đã đủ cột xác nhận (`amountReceived`, `paymentMethod`, `paidAt`, `receiptImageKey`, `receiptNo @unique`, `prevExpiresAt`, `newExpiresAt`, `prevState Json?`, `commissionRate Decimal?`, `confirmedById`, `creditedToId`); `Counter { key @id, value }`; `Notification` (`@@unique([recipientId, dedupeKey])`, `type NotificationType`, `customerId?`, `orderId?`, `title`, `body`); enum `PaymentMethod`, `NotificationType.ORDER_COMPLETED_BY_STAFF`; `AdminUser.commissionRate Decimal(5,2)`, `isActive`, `deletedAt`; `Plan.maxDevices`. Không sửa.
- `apps/api/src/modules/orders/orders.service.ts` -- `ORDER_SELECT`, `toOrderItem`, `create` (khóa `Customer` rồi `createForCustomer`), `createForCustomer(tx, customer, terms, user, fieldPrefix)`, `cancel` (mẫu `SELECT "id" FROM "Order" … FOR UPDATE` + `orderWhere`), `notFound`. Constructor 6 tham số (spec dựng tay: `orders.service.spec.ts`). `orders.controller.ts` (không `@Roles`), `orders.module.ts`, `dto/order.dto.ts`, `order-payment.service.ts` (không sửa).
- `apps/api/src/modules/customers/customers.service.ts:334` `create` (kiểm username, `hashPassword` + `settings.get('license')` ngoài transaction, nhánh `PENDING` gọi `createForCustomer(..., 'order.')`, `catch` P2002 → `USERNAME_TAKEN`); `customers.controller.ts` `@Post()`; `dto/customer.dto.ts`; `customers.service.spec.ts` (constructor dựng tay).
- `apps/api/src/modules/files/` -- `FILE_STORAGE` / `FileStorage` (`put`, `get`, `delete`), `FilesModule` (export `FILE_STORAGE`), `image-type.ts` `detectImageType` (PNG, JPEG; spec coi WebP là null: đổi). `apps/api/src/modules/settings/settings.service.ts:216` `setCompanyLogo` (mẫu ghi file trước, `deleteQuietly` khi lỗi; `LOGO_EXTENSIONS` theo `LogoContentType`), `settings.controller.ts:44` `UploadedLogoFile` cục bộ + `FileInterceptor('file', { limits: { fileSize, files: 1 } })`.
- `apps/api/src/common/` -- `scope/customer-scope.service.ts` (`orderWhere`, `customerWhere`, `findOrderOrThrow`), `time/vnTime.ts` (`computeNewExpiry`, `vnDate`, `endOfVnDay`), `time/clock.ts`, `audit/audit.service.ts` (`log(entry, tx)`), `errors/app.exception.ts`, `validation/uuid.ts`; `filters/all-exceptions.filter.ts` (413 → `PAYLOAD_TOO_LARGE`; multer `LIMIT_FILE_SIZE` thành 413).
- `apps/api/src/modules/staff/staff.service.ts:380` `stats` -- đếm đơn `COMPLETED` theo `creditedToId` + `paidAt` trong tháng VN (`monthOrderCount`, `monthRevenue`). Không sửa.
- `packages/shared/src/` -- `schemas/orders.ts` (`TERMS`, `checkOrderTerms`, `orderTermsSchema`, `orderCreateSchema`, `OrderItem`, `OrderQuoteResult`), `schemas/customers.ts` (`CustomerActivation`, `customerCreateSchema` + refine, `CUSTOMER_ORDER_*_MESSAGE`), `schemas/fields.ts` (`intInRange`), `schemas/plans.ts` (`PLAN_PRICE_MAX`), `enums.ts` + spec, `error-codes.ts` + `messages.vi.ts` + spec, `audit-actions.ts` + spec, `discount.ts`, `money.ts` (`formatVnd`), `duration.ts` (`DURATION_UNIT_LABELS`).
- Test API: `test/support/sales-data.ts` (`createCustomer`, `createPlan`, `createDiscountCode`, `createOrder`), `support/admin-users.ts` (`createAdminUser` có `isActive`, `deletedAt`), `support/scope-actors.ts`, `support/create-test-app.ts` (`{ clock }`), `support/fake-clock.ts`; mẫu e2e `test/orders.e2e-spec.ts` (FakeClock, ký token mỗi request), `test/settings-api.e2e-spec.ts:98` (`UPLOAD_DIR` = `mkdtemp` đặt trước `createTestApp`, `listFiles`, `.attach`), `test/scope-matrix.e2e-spec.ts` (`rows()`, `ScopeRow` riêng, fixture `orderA`). Bài test so `OrderItem` nguyên văn phải thêm trường mới: `test/orders.e2e-spec.ts:309,542,561`, `test/customers.e2e-spec.ts:372`, `orders.service.spec.ts:85`, `customers.service.spec.ts:66`.
- Admin: `apps/admin/src/pages/customers/customer-create-drawer.tsx` (`ACTIVATION_OPTIONS`, `showError`, `onSuccess`: đơn `PENDING` → QrModal, còn lại → `/customers/:id`), `order-terms-fields.tsx` (`OrderTermsFields({ customerId })`, quote nội bộ), `customer-detail-page.tsx:158` (`<CustomerActions placement="header">`), `components/qr-modal.tsx` (footer [Tải ảnh QR] [Đóng]), `api/orders.ts`, `api/customers.ts` (`createCustomer`, `useCreateCustomer`), `api/settings.ts:67` (mẫu `FormData`), `api/plans.ts` (`usePlans`, `isDefaultRenewal`), `utils/api-error.ts`, `utils/discount-error.ts`, `utils/vn-time.ts`, `components/money.tsx`. Test: `test-utils.tsx` (`mockApi`, `apiError`, `renderApp`), `customers-page.test.tsx` (`PENDING_ORDER: OrderItem` dòng 144), `customer-detail-page.test.tsx`, `qr-modal.test.tsx`, `pages/settings/settings-page.test.tsx:534` (mẫu kiểm `FormData`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts` -- `PaymentMethod = { BANK_TRANSFER, CASH }` cùng mẫu.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- `RECEIPT_REQUIRED` "Cần đính kèm ảnh biên lai." (422), `DISCOUNT_EXHAUSTED` "Mã giảm giá đã hết lượt." (422).
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `ORDER_CONFIRM` 'Xác nhận đã thu'.
- [x] `packages/shared/src/schemas/orders.ts`, `orders.spec.ts` -- theo Design Notes: hằng ảnh biên lai, `PAYMENT_METHOD_LABELS`, `orderPaymentSchema`, `payment` trong `orderCreateSchema`, `orderCreateQuerySchema`, trường xác nhận của `OrderItem`, `OrderConfirmPreview`. Spec: payment hợp lệ / thiếu / sai từng trường, `paidAt` null và vắng; query `true` / `false` / vắng / `yes`.
- [x] `packages/shared/src/schemas/customers.ts`, `customers.spec.ts` -- `ACTIVATE_NOW`, `payment`, refine theo Design Notes; sửa test "rejects every activation value" (`ACTIVATE_NOW` + `order` + `payment` hợp lệ; `TRIAL`, `null`, `''` vẫn bị từ chối).
- [x] `apps/api/src/common/validation/multipart.ts`, `multipart.spec.ts` -- `multipartBody(schema, intPaths)` theo Design Notes.
- [x] `apps/api/src/modules/files/uploaded-file.ts`, `image-type.ts`, `image-type.spec.ts`, `apps/api/src/modules/settings/settings.controller.ts`, `settings.service.ts`, `apps/api/test/settings-api.e2e-spec.ts` -- `MemoryFile { buffer; size }` dùng chung (bỏ `UploadedLogoFile`); `detectImageType` nhận thêm WebP (`RIFF` byte 0–3 + `WEBP` byte 8–11), kiểu trả `'image/png' | 'image/jpeg' | 'image/webp' | null`; logo vẫn chỉ PNG / JPEG (WebP → 400 `LOGO_TYPE_MESSAGE`); thêm ca WebP vào `it.each` logo bị từ chối.
- [x] `apps/api/src/modules/orders/receipt-image.service.ts`, `receipt-image.service.spec.ts` -- `ReceiptImageService.run` theo Design Notes; spec: không file → `work(null)`, không `put`; loại sai → 400 field `receiptImage`, không `put`, không gọi `work`; PNG / JPEG / WebP → khóa `receipts/<uuid>.png|jpg|webp`; `work` lỗi → `delete(key)` rồi ném lại lỗi gốc (kể cả khi `delete` lỗi).
- [x] `apps/api/src/modules/orders/orders.service.ts`, `dto/order.dto.ts`, `orders.controller.ts`, `orders.module.ts` -- `confirmInTx`, `confirm`, `create(input, user, opts)`, `confirmPreview`, mở rộng `ORDER_SELECT` / `toOrderItem`; route `POST :id/confirm` (200), `POST` nhận `?confirm` + file, `GET :id/confirm-preview`; module import `FilesModule`, provider + export `ReceiptImageService` -- TCCN 1–4, 8–12.
- [x] `apps/api/src/modules/orders/orders.service.spec.ts` -- thêm tham số constructor; confirm: thứ tự lệnh khóa (`Order` FOR UPDATE trước `Customer` FOR UPDATE trước `UPDATE "DiscountCode"` trước `INSERT … "Counter"`); `creditedToId` STAFF = người gọi, ADMIN = `createdById`, `commissionRate` của người đó; `maxDevices` max với gói, không gói giữ nguyên; `currentPlanId` = `order.planId`; `firstActivatedAt` giữ nếu có; notification chỉ khi STAFF (`createMany` `skipDuplicates`, người nhận lọc `role ADMIN, isActive, deletedAt null`); `RECEIPT_REQUIRED` / `DISCOUNT_EXHAUSTED` (0 dòng) không `order.update`; 409; id sai dạng 404 không chạm DB; `receiptNo` ở ranh giới tháng (now `2026-12-31T17:30:00Z` → `receipt:202701`, `PT-202701-0001`); `paidAt` sau hôm nay VN → 400.
- [x] `apps/api/src/modules/customers/customers.controller.ts`, `customers.service.ts`, `dto/customer.dto.ts`, `customers.service.spec.ts` -- `FileInterceptor('receiptImage', …)` trên `POST`; DTO bọc `multipartBody`; `create(input, user, file?)` theo Design Notes. Spec: nhánh `ACTIVATE_NOW` gọi `createForCustomer` rồi `confirmInTx` với cùng `tx`, `fieldPrefix` `'payment.'`; file với `PENDING` → 400 trước khi chạm DB; lỗi của `confirmInTx` lan ra (không thành `USERNAME_TAKEN`).
- [x] `apps/api/test/orders-confirm.e2e-spec.ts` -- mọi dòng I/O Matrix về `/orders*` qua HTTP, `FakeClock`, `TZ=UTC`, `UPLOAD_DIR` = `mkdtemp` (mẫu `settings-api.e2e-spec.ts`), `requireReceiptImage` bật bằng `PUT /api/admin/settings/license`; song song bằng `Promise.all` hai supertest, lặp 5 vòng với đơn mới mỗi vòng; đếm `Counter`, `AuditLog`, `Notification`, file trên đĩa; TCCN 9 đọc `GET /api/admin/staff`.
- [x] `apps/api/test/customers.e2e-spec.ts`, `test/orders.e2e-spec.ts` -- sửa test activation; thêm dòng "Kích hoạt ngay" / "Body tạo khách sai" của I/O Matrix (JSON và multipart `order[planId]`, `payment[amountReceived]`, `receiptImage`; lỗi xác nhận: số khách / đơn / audit / file không đổi, tạo lại cùng username được 201); thêm trường mới vào các so sánh `OrderItem` nguyên văn.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `orderToConfirmByA` (đơn `PENDING` của `customerA`), `orderToConfirmByAdmin` (của `customerB`); dòng: confirm ba `ScopeRow` riêng (staffA `:orderToConfirmByA` 200, staffB `:orderA` 404, admin `:orderToConfirmByAdmin` 200, body `{ amountReceived: 100000, paymentMethod: 'BANK_TRANSFER' }`); `...rows('POST', '/api/admin/orders?confirm=true', {201, 404, 201}, (fx) => ({ customerId: fx.customerA, planId: fx.plan, payment: { amountReceived: 100000, paymentMethod: 'BANK_TRANSFER' } }))`; `...rows('GET', '/api/admin/orders/:orderA/confirm-preview', {200, 404, 200})` -- TCCN 13 (9 test mới).
- [x] `apps/admin/src/api/form-data.ts` (+test), `api/orders.ts`, `api/customers.ts` -- `toFormData`; `createOrder` / `useCreateOrder`, `createConfirmedOrder` / `useCreateConfirmedOrder` (`POST /orders` `params: { confirm: 'true' }`, FormData), `confirmOrder` / `useConfirmOrder` (FormData phẳng), `fetchOrderConfirmPreview` / `useOrderConfirmPreview(id | null)`; mutation xong invalidate `['customers']` và `['orders']`; `createCustomer(input, receiptImage?)`: `ACTIVATE_NOW` gửi FormData, còn lại JSON như cũ.
- [x] `apps/admin/src/components/payment-fields.tsx`, `components/order-summary.tsx`, `utils/payment-form.ts` (+test) -- theo Design Notes.
- [x] `apps/admin/src/components/order-confirm-modal.tsx` (+test), `components/qr-modal.tsx`, `qr-modal.test.tsx` -- hộp xác nhận đơn có sẵn; nút [Xác nhận đã thu] trong footer Modal QR.
- [x] `apps/admin/src/pages/customers/order-terms-fields.tsx`, `renew-modal.tsx` (+test `renew-modal.test.tsx`), `customer-detail-page.tsx`, `customer-detail-page.test.tsx` -- `onQuoteChange`; RenewModal; nút [Gia hạn] cạnh `CustomerActions` header -- TCCN 5, 6.
- [x] `apps/admin/src/pages/customers/customer-create-drawer.tsx`, `customers-page.test.tsx` -- lựa chọn "Kích hoạt ngay" + `PaymentFields`; `PENDING_ORDER` thêm trường mới -- TCCN 5.
- [x] `docs/planning/architecture.md` -- mục 7.1 dòng "Đơn": `POST /orders?confirm=true` (tạo + xác nhận), `GET /orders/:id/confirm-preview`, dạng body của confirm (JSON hoặc multipart `amountReceived`, `paidAt?`, `paymentMethod`, `receiptImage?`).
- [x] Kiểm tra đột biến (risk high, tạm sửa rồi hoàn lại, `git diff` của file sạch sau đó): bỏ `FOR UPDATE` trên `Order` → test TCCN 3 phải đỏ; bỏ `FOR UPDATE` trên `Customer` → test TCCN 4 phải đỏ; mỗi lần chạy test đó 3 lượt; ghi kết quả vào Implementation Notes.
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation <id> "<note>"` cho 10 (`CustomerActivation` đã có `ACTIVATE_NOW`; thêm `TRIAL` vào refine `order` / `payment`; `confirmInTx` đặt `isTrial` false và cộng nối tiếp hạn thử), 11 (`prevState` = `{ expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt }` ISO / null; `usedCount` đã +1 lúc xác nhận; `receiptNo` giữ khi void), 12 (`OrderConfirmModal` `{ orderId, onClose, onConfirmed? }` cho [Xác nhận đã thu]; `OrderItem` có trường xác nhận; ảnh ở `receiptImageKey` `receipts/<uuid>.<ext>`), 13 (`receiptNo` `PT-YYYYMM-NNNN`, `paidAt`, `paymentMethod`, `amountReceived` trên đơn); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given khách còn hạn tới 10/01/2027, now 08/01/2027, gói 1 tháng 500.000 ₫ và mã giảm 50.000 ₫, when mở chi tiết khách, bấm [Gia hạn], chọn gói, nhập mã, chọn "Đã nhận tiền, gia hạn ngay", then modal hiện "Khách: {tên} ({mã})", gói và giá, "Giảm: 50.000 ₫", "Thực thu: 450.000 ₫", "Hạn hiện tại: 10/01/2027 → Hạn mới: 10/02/2027" theo `POST /orders/quote` có `customerId`, nút chính "Xác nhận đã thu 450.000 ₫ & gia hạn".
- Given modal đó, when bấm đúp nút chính, then có đúng một `POST /orders?confirm=true` (FormData có `customerId`, `planId`, `discountCode`, `payment[amountReceived]=450000`, `payment[paymentMethod]`, `payment[paidAt]`), nút ở trạng thái loading khi chờ; thành công thì modal đóng, ở lại trang chi tiết, chi tiết khách được tải lại.
- Given RenewModal, when chọn "Tạo đơn chờ thanh toán" và bấm nút chính, then một `POST /orders` JSON không có `payment`, RenewModal đóng, Modal QR của đơn vừa tạo mở (gọi `GET /orders/:id/payment-info`).
- Given Modal QR của đơn `NEW` 450.000 ₫, when bấm [Xác nhận đã thu], then gọi `GET /orders/:id/confirm-preview`, hộp xác nhận hiện "Hạn hiện tại: Chưa kích hoạt → Hạn mới: {ngày}", nút "Xác nhận đã thu 450.000 ₫ & kích hoạt"; gửi thì `POST /orders/:id/confirm` FormData phẳng (`amountReceived`, `paymentMethod`, `paidAt`, `receiptImage` nếu chọn); API trả 422 `RECEIPT_REQUIRED` thì lỗi hiện dưới ô Ảnh biên lai, hộp còn mở.
- Given Drawer Tạo khách, when chọn "Kích hoạt ngay", chọn gói, đính kèm ảnh rồi [Tạo khách], then ô Số tiền thực nhận đã điền sẵn bằng "Phải trả", có một `POST /customers` FormData với `activation=ACTIVATE_NOW`, `order[planId]`, `payment[amountReceived]`, `receiptImage`, rồi chuyển tới `/customers/<id mới>`; API trả 422 `RECEIPT_REQUIRED` thì Drawer còn mở, lỗi dưới ô Ảnh biên lai.
- Given `TEST_DATABASE_URL=…/license_test_s29 pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 9 test (confirm, `orders?confirm=true`, `confirm-preview`) xanh, STAFF B nhận 404 `NOT_FOUND` ở cả ba route.

## Implementation Notes

**Quyết định nhỏ (backend):**
- `MemoryFile` chuyển vào `modules/files/uploaded-file.ts`; logo vẫn chỉ PNG / JPEG (`isLogoContentType`), WebP ở logo trả 400 `LOGO_TYPE_MESSAGE`.
- `multipartBody` sao chép body (không sửa object của multer, vốn là object không prototype) rồi đổi chuỗi chữ số ở các path đã khai báo.
- `create` / `confirm` của `OrdersService` và `CustomersService.create` đọc `settings.get('license')` ngoài transaction, ảnh ghi qua `ReceiptImageService.run` trước transaction và bị xóa khi bất kỳ bước nào lỗi (kể cả P2002 → `USERNAME_TAKEN`).
- Cập nhật đơn lúc xác nhận chỉ `where: { id }`, không thêm guard `status = 'PENDING'`: an toàn đồng thời nằm ở `SELECT … FOR UPDATE`.

- Sau review lượt 2: nhật ký `ORDER_CONFIRM` ghi `after` = đơn bỏ `creditedToId`, `commissionRate` (`auditedOrder`) vì `GET /customers/:id/audit` mở cho STAFF phụ trách (FR-106); hai giá trị vẫn trên dòng đơn. Thay cho `after { ...item, … }` ở Design Notes.
- Sau review: mốc chặn `paidAt` là `paidAt >= vnStartOfDayAfter(now, 1)` (00:00 VN ngày mai), không dùng `endOfVnDay` (23:59:59.000) để mili giây cuối của ngày và xác nhận không gửi `paidAt` trong giây cuối vẫn được nhận; đọc lại khách sau "Kích hoạt ngay" đi qua `scope.customerWhere`.

**Quyết định nhỏ (admin):**
- `applyPaymentError(form, err, prefix)`: field `payment.*` và `receiptImage` giữ nguyên, field khác thêm `prefix` (RenewModal `'order.'`, OrderConfirmModal `'payment.'`, Drawer `''`); chỉ gắn vào ô đang có trong form, không gắn được thì trả `false` để nơi gọi báo lỗi chung. Drawer chỉ gọi hàm này cho mã khác `VALIDATION_ERROR`, giữ nhánh lỗi trường + toast cũ.
- `termsLabel`, `confirmButtonText` đặt trong `utils/payment-form.ts` (rule `react-refresh/only-export-components` cấm export hàm từ file component).
- `OrderTermsFields.onQuoteChange` gọi qua `useEffectEvent` (React 19.3) để nơi gọi truyền hàm mới mỗi lần render mà effect chỉ chạy khi báo giá đổi.
- `OrderSummary` hiện từng dòng chữ ("Khách: …", "Gói: … — …", "Giảm: …", "Thực thu: …", "Hạn hiện tại: … → Hạn mới: …") như khối UX 3.6.
- `PaymentFields`: Ngày nhận bắt buộc trên form (mặc định bây giờ, không xóa được; API vẫn nhận vắng). Thêm câu "Chọn ngày nhận." (chỉ ở admin).
- QrModal: nút [Xác nhận đã thu] bật khi `payment-info` đang tải hoặc lỗi `BANK_NOT_CONFIGURED` (thu tiền mặt), tắt khi lỗi khác; hộp xác nhận gắn với id đơn đang mở nên chuyển / đóng Modal QR thì hộp cũng đóng.
- `useOrderConfirmPreview` đặt `gcTime: 0`: mở lại hộp thì tính lại hạn sau theo lúc mở.
- RenewModal nhánh chờ thanh toán hiện toast "Đã tạo đơn chờ thanh toán." trước khi mở Modal QR.
- Sau review: hook mutation đơn không trả promise tải lại trong `onSuccess` (toast, đóng hộp chạy ngay, không hiện lỗi 409 của query đơn vừa hoàn tất); ô Ngày nhận chặn theo ngày VN (`vnDay`); RenewModal tắt nút "Xác nhận đã thu …" khi chưa có báo giá hiện tại (đang báo giá lại); `PaymentFields` điền sẵn số tiền bằng `setFields` (không đánh dấu đã chạm như `setFieldValue`) để báo giá mới vẫn điền lại khi người dùng chưa sửa ô.
- Sau review lượt 2: ô Số tiền thực nhận chỉ dùng `zodRule(shape.amountReceived)` (câu ô trống lấy từ shared), bỏ rule `required` chép tay; prop `required` giữ dấu *, như `plan-form-drawer.tsx`.
- Không thêm thư viện.

**Kiểm tra đột biến (2026-12-12, `license_test_s29`):**
- Bỏ `FOR UPDATE` ở `SELECT "id" FROM "Order"` trong `confirmInTx` → `orders-confirm.e2e-spec.ts` "lets exactly one of two concurrent confirmations of an order through (TCCN 3)" đỏ 3/3 lượt.
- Bỏ `FOR UPDATE` ở `SELECT "id" FROM "Customer"` trong `confirmInTx` → "adds both months when two orders of a customer are confirmed at once (TCCN 4)" đỏ 3/3 lượt.
- Hoàn lại từ bản sao; `cmp` với bản sao giống hệt, cả hai test xanh lại.

**Ghi chú ticket (`tickets.py note`):**
- 10 (Dùng thử): `CustomerActivation` đã có `ACTIVATE_NOW`; thêm `TRIAL` vào refine `order` / `payment`; `confirmInTx` đặt `isTrial` false và cộng nối tiếp từ hạn thử còn lại.
- 11 (Công cụ Admin): `prevState` = `{ expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt }` (ISO / null); `usedCount` đã +1 lúc xác nhận (void giảm lại theo architecture 6.4); `receiptNo` giữ khi void.
- 12 (Lịch sử giao dịch): `OrderConfirmModal` `{ orderId, onClose, onConfirmed? }`; `OrderItem` có trường xác nhận; ảnh ở `receiptImageKey` `receipts/<uuid>.<png|jpg|webp>`.
- 13 (Phiếu thu PDF): `receiptNo` `PT-YYYYMM-NNNN`, `paidAt`, `paymentMethod`, `amountReceived` trên đơn.

**Kết quả kiểm thử:**
- `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 410 test, api 732 test / 40 suite, admin 381 test / 33 file).
- `TEST_DATABASE_URL=…/license_test_s29 pnpm --filter api test:e2e`: 30 suite, 626 test xanh (`orders-confirm` 39 test; ma trận phạm vi thêm 9 dòng).
- `pnpm --filter @license-system/shared build && pnpm --filter api build`: được.
- `git status`: không có file trong `uploads/`, không chạm `.claude/worktrees/`.
- Cảnh báo `pg` "Calling client.query() when the client is already executing a query" trong e2e `customers` / `scope-matrix` đến từ bên trong `@prisma/adapter-pg`; đã có ở baseline (chạy `customers.e2e-spec.ts` trên bản `HEAD`), không do story này.
- Chưa kiểm thử thủ công trên trình duyệt (chưa chạy app thật, chưa quét ảnh biên lai thật).

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 6 findings — high 0, medium 2, low 3, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` Hook mutation đơn (`apps/admin/src/api/orders.ts`) trả promise `invalidateQueries` trong `onSuccess`, TanStack Query v5 chờ các query đơn tải lại (409 `ORDER_NOT_PENDING`) rồi mới gọi callback `mutate`: hộp xác nhận, Modal QR hiện lỗi đỏ, RenewModal đổi tóm tắt trước khi đóng — đã sửa: `onSuccess: () => { void invalidate(); }` cho `useCreateOrder`, `useCreateConfirmedOrder`, `useConfirmOrder`.
  - `[low]` `[patch]` Mốc chặn `paidAt` là `endOfVnDay` (23:59:59.000 VN) nên `paidAt` vắng (= now) hoặc có mili giây trong giây cuối ngày VN bị 400 — đã sửa: `paidAt >= vnStartOfDayAfter(now, 1)` mới từ chối; trả chú thích `endOfVnDay` trong `vnTime.ts` về nguyên bản; thêm ca `23:59:59.999+07:00` (unit, e2e) và ca không gửi `paidAt` lúc 16:59:59.500Z (unit).
  - `[low]` `[patch]` Ô Ngày nhận (`payment-fields.tsx`) chặn ngày sau hôm nay theo giờ máy thay vì ngày VN mà API dùng — đã sửa: `current.isAfter(vnDay(new Date()), 'day')` (helper sẵn có); giờ hiển thị vẫn theo giờ máy (người dùng ở VN, API vẫn chặn đúng), ghi ở rủi ro còn lại.
  - `[medium]` `[patch]` RenewModal cho gửi "Gia hạn nhanh" khi khối tóm tắt đang ẩn (đang báo giá lại sau khi nhập mã), gửi mã mới với số tiền thực nhận cũ chưa giảm, trái UX 3.6 — đã sửa: nút chính tắt và `submit` dừng khi ở nhánh xác nhận mà chưa có báo giá hiện tại hoặc nhãn gói; thêm test "keeps the quick renewal disabled while the quote reloads"; kèm sửa phát hiện khi viết test: `PaymentFields` điền sẵn bằng `form.setFields` (không đánh dấu ô đã chạm như `setFieldValue`) để báo giá mới vẫn điền lại số tiền.
  - `[low]` `[patch]` `CustomersService.create` nhánh "Kích hoạt ngay" đọc lại khách bằng `findUniqueOrThrow` không qua `CustomerScopeService` (AGENTS.md quy tắc 1, chú thích của chính service) — đã sửa: `tx.customer.findFirstOrThrow({ where: this.scope.customerWhere(user, { id: created.id }), select })`, spec assert `where` theo scope.
  - `[false]` `[reject]` `OrderItem` lộ `commissionRate` của người được tính doanh số khác cho STAFF — hiện không route nào trả cho STAFF một đơn tính cho người khác: confirm, `?confirm=true`, "Kích hoạt ngay" do STAFF gọi đều tính cho chính họ, `cancel` chỉ áp cho đơn `PENDING` (hai trường null); đã ghi chú cho ticket 12 (liệt kê đơn) ẩn hai trường khi `creditedToId` khác người gọi.

### 2026-12-12 — Review pass
- verdicts: 4 findings — high 0, medium 1, low 2, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` Nhật ký `ORDER_CONFIRM` (`orders.service.ts` `confirmInTx`) lưu `after: { ...item }` gồm `creditedToId`, `commissionRate`; `GET /customers/:id/audit` trả nguyên `after` cho STAFF phụ trách, nên STAFF thấy tỉ lệ hoa hồng của người khác (hôm nay: ADMIN tạo và xác nhận đơn cho khách của STAFF; sau khi chuyển người phụ trách ở Story 2.11: của nhân viên khác), trái FR-106 — đã sửa: hàm `auditedOrder(item)` bỏ hai trường khỏi `after` (dòng đơn vẫn giữ); spec unit so `after` không có hai trường; e2e mới "keeps the credited person and rate out of the customer audit STAFF reads (FR-106)" đọc qua `GET /api/admin/customers/:id/audit` của STAFF A, đỏ khi hoàn lại `...item`.
  - `[low]` `[reject]` `CustomersService.create` đổi mọi P2002 thành `USERNAME_TAKEN`, kể cả `Order.receiptNo` trùng do `confirmInTx` — chỉ xảy ra khi dòng `Counter` của tháng bị mất hoặc tụt so với số phiếu đã cấp (không gặp khi dùng thường: `Counter` tăng nguyên tử trong cùng DB); sửa phải thêm nhánh đọc tên ràng buộc từ lỗi Prisma (meta khác nhau qua `@prisma/adapter-pg`), không đáng.
  - `[low]` `[patch]` `payment-fields.tsx` ô Số tiền thực nhận có rule `required` chép tay câu 'Nhập số tiền thực nhận.' của `orderPaymentSchema` cạnh `zodRule` vốn đã báo câu đó khi ô trống; shared đổi câu thì hai rule lệch nhau — đã sửa: xóa rule chép tay, giữ prop `required`, như `plan-form-drawer.tsx`. Phần 'Chọn ngày nhận.' giữ ở admin: API nhận `paidAt` vắng, câu chỉ thuộc form (cùng kiểu câu bắt buộc của trang đăng nhập, đổi mật khẩu), đã ghi ở Implementation Notes.
  - `[false]` `[reject]` Drawer "Kích hoạt ngay" gọi `POST /customers` `ACTIVATE_NOW` thay vì `POST /orders?confirm=true` như TCCN 5 — Notes của ticket nêu đúng câu hỏi này và chốt phương án (a) `POST /customers` với `activation: "ACTIVATE_NOW"` cho build không người giám sát; hai đường dùng chung `confirmInTx`, một transaction.

## Design Notes

- **Shared `schemas/orders.ts`:** `RECEIPT_IMAGE_MAX_BYTES = 5_242_880`; `RECEIPT_IMAGE_TYPE_MESSAGE` 'Ảnh biên lai chỉ nhận JPEG, PNG hoặc WebP.'; `RECEIPT_IMAGE_TOO_LARGE_MESSAGE` 'Ảnh biên lai tối đa 5 MB.'; `RECEIPT_IMAGE_UNEXPECTED_MESSAGE` 'Chỉ gửi ảnh biên lai khi xác nhận đã thu.'; `ORDER_PAID_AT_FUTURE_MESSAGE` 'Ngày nhận không được sau hôm nay.'; `ORDER_PAYMENT_REQUIRED_MESSAGE` 'Nhập thông tin đã thu.'; `ORDER_PAYMENT_UNEXPECTED_MESSAGE` 'Chỉ gửi thông tin đã thu khi xác nhận ngay.'; `PAYMENT_METHOD_LABELS` { BANK_TRANSFER: 'Chuyển khoản', CASH: 'Tiền mặt' }.

```ts
export const orderPaymentSchema = z.object({
  amountReceived: intInRange('Nhập số tiền thực nhận.', 'Số tiền thực nhận phải là số nguyên VND từ 0 đến 1.000.000.000.', 0, PLAN_PRICE_MAX),
  paidAt: z.iso.datetime({ offset: true, error: 'Ngày nhận không hợp lệ.' }).nullish(), // vắng / null = lúc xác nhận
  paymentMethod: z.enum(PaymentMethod, { error: 'Chọn phương thức: chuyển khoản hoặc tiền mặt.' }),
});
// orderCreateSchema: thêm `payment: orderPaymentSchema.optional()` vào object (trước superRefine).
export const orderCreateQuerySchema = z.object({ confirm: z.enum(['true', 'false'], { error: 'confirm chỉ nhận true hoặc false.' }).optional().transform((v) => v === 'true') });
```

- `OrderItem` thêm: `amountReceived: number | null; paymentMethod: PaymentMethod | null; paidAt; receiptNo; prevExpiresAt; newExpiresAt; confirmedById; creditedToId` (chuỗi / ISO hoặc null) và `commissionRate: number | null` (`Number(Decimal)`). Không trả `receiptImageKey`, `prevState`. `OrderConfirmPreview = { orderId; transferCode; type; customer: { id; code; fullName }; planName: string | null; durationValue; durationUnit; listPrice; discountAmount; amountDue; prevExpiresAt: string | null; newExpiresAt: string }`.
- **`customers.ts`:** `CustomerActivation = { PENDING, ACTIVATE_NOW }`; thêm `payment: orderPaymentSchema.optional()`. Refine: activation `PENDING`/`ACTIVATE_NOW` thiếu `order` → issue `order` (câu cũ); có `order` mà activation khác hai giá trị đó → issue `order`, `CUSTOMER_ORDER_UNEXPECTED_MESSAGE` đổi câu thành 'Chỉ gửi đơn khi chọn Chờ thanh toán hoặc Kích hoạt ngay.'; `ACTIVATE_NOW` thiếu `payment` → issue `payment` `ORDER_PAYMENT_REQUIRED_MESSAGE`; có `payment` mà không `ACTIVATE_NOW` → issue `payment` 'Chỉ gửi thông tin đã thu khi chọn Kích hoạt ngay.'.
- **Multipart:** text field cùng tên với JSON, object lồng dùng ngoặc (`order[planId]`, `payment[amountReceived]`; multer 2.5 + `append-field` dựng object lồng), file ở field `receiptImage`, `null` thì bỏ field. `multipartBody(schema, intPaths)` = `z.preprocess(body => { const b = body ?? {}; với mỗi path (chấm), giá trị là chuỗi khớp /^\d+$/ thì đổi thành Number; trả bản sao }, schema)`. Dùng: `OrderConfirmDto` (`orderPaymentSchema`, `['amountReceived']`), `OrderCreateDto` (`['durationValue', 'listPrice', 'payment.amountReceived']`), `CustomerCreateDto` (`['maxDevices', 'order.durationValue', 'order.listPrice', 'payment.amountReceived']`). Body JSON chuỗi số ở các path đó cũng được nhận (chấp nhận). Controller: `@UseInterceptors(FileInterceptor('receiptImage', { limits: { fileSize: RECEIPT_IMAGE_MAX_BYTES, files: 1 } }))` + `@UploadedFile() file: MemoryFile | undefined`; request JSON đi qua interceptor bình thường.
- **`ReceiptImageService.run<T>(file: MemoryFile | undefined, work: (key: string | null) => Promise<T>)`:** không file → `work(null)`; `detectImageType` null → `AppException(400, VALIDATION_ERROR, { fields: [{ field: 'receiptImage', message: RECEIPT_IMAGE_TYPE_MESSAGE }] })`; khóa `receipts/${randomUUID()}.${png|jpg|webp}`; `storage.put`; `try { return await work(key) } catch (e) { await xóa im lặng (lỗi xóa chỉ ghi log như SettingsService.deleteQuietly); throw e }`.
- **`OrdersService.confirmInTx(tx, orderId, { payment, receiptKey, requireReceipt, user, fieldPrefix })`** (public, CustomersService dùng):

```ts
// paidAt = payment.paidAt ? new Date(paidAt) : now; paidAt > endOfVnDay(vnDate(now)) → 400 field `${fieldPrefix}paidAt`
await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
const order = await tx.order.findFirst({ where: scope.orderWhere(user, { id: orderId }), select }) ?? 404; status !== PENDING → 409
await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${order.customerId}::uuid FOR UPDATE`;
const c = await tx.customer.findFirst({ where: scope.customerWhere(user, { id }), select: {expiresAt,isTrial,currentPlanId,maxDevices,firstActivatedAt,fullName,code} }) ?? 404
requireReceipt && !receiptKey → 422 RECEIPT_REQUIRED
order.discountCodeId → n = $executeRaw`UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1 WHERE "id" = ${id}::uuid AND ("maxUses" IS NULL OR "usedCount" < "maxUses")`; n === 0 → 422 DISCOUNT_EXHAUSTED
newExpiresAt = computeNewExpiry(c.expiresAt, now, …); plan = order.planId ? tx.plan.findUnique (mọi trạng thái) : null
prevState = { expiresAt: iso|null, isTrial, currentPlanId, maxDevices, firstActivatedAt: iso|null }
tx.customer.update({ expiresAt: newExpiresAt, firstActivatedAt: c.firstActivatedAt ?? now, isTrial: false, currentPlanId: order.planId, maxDevices: plan ? Math.max(c.maxDevices, plan.maxDevices) : c.maxDevices })
[{ value }] = $queryRaw`INSERT INTO "Counter" ("key","value") VALUES (${'receipt:' + yyyymm}, 1) ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1 RETURNING "value"`
creditedToId = user.role === STAFF ? user.id : order.createdById; commissionRate = adminUser(creditedToId)?.commissionRate ?? 0
tx.order.update({ COMPLETED, amountReceived, paidAt, paymentMethod, receiptImageKey, receiptNo, prevExpiresAt: c.expiresAt, newExpiresAt, prevState, creditedToId, commissionRate, confirmedById: user.id })
audit ORDER_CONFIRM before { status: PENDING, customer: prevState } after { ...item, customer: giá trị mới }
user.role === STAFF → tx.notification.createMany({ skipDuplicates: true, data: admin hoạt động.map(...) })
```
  Thông báo: `title` 'Nhân viên xác nhận đã thu', `body` `${user.fullName} đã xác nhận thu ${formatVnd(amountReceived)} của khách ${c.fullName} (${c.code}), đơn ${transferCode}.`, `dedupeKey` `ORDER_COMPLETED_BY_STAFF:${orderId}`. `yyyymm` = `vnDate(now)` bỏ `-`, cắt 6 ký tự. Số `NNNN` = `String(value).padStart(4, '0')`.
- **Gọi `confirmInTx`:** `confirm(rawId, payment, file, user)`: `parseUuid` ?? 404 (trước mọi thứ) → `settings.get('license')` ngoài transaction → `receipts.run(file, key => prisma.$transaction(tx => confirmInTx(tx, id, { …, fieldPrefix: '' })))`. `create(input, user, { confirm, receiptImage })`: `confirm` thiếu `payment` → 400 field `payment`; không `confirm` mà có `payment` → 400 field `payment`, có file → 400 field `receiptImage`; không confirm: như cũ; confirm: license trước, `receipts.run(file, key => $transaction(khóa khách + scope như `create` cũ → `createForCustomer` → `confirmInTx(tx, order.id, { fieldPrefix: 'payment.' })`))`. `confirmPreview(rawId, user)`: `findOrderOrThrow` → 409 nếu không `PENDING` → khách (scope) + tên gói (nếu có, mọi trạng thái) → `computeNewExpiry` với `clock.now()`; chỉ đọc.
- **`CustomersService.create(input, user, file?)`:** có file mà `activation !== ACTIVATE_NOW` → 400 field `receiptImage` (trước khi chạm DB); giữ kiểm username, băm, đọc license; bọc transaction bằng `receipts.run(activation === ACTIVATE_NOW ? file : undefined, key => …)` (P2002 → `USERNAME_TAKEN` vẫn trong `catch`, file đã được `run` xóa). Nhánh `ACTIVATE_NOW`: `createForCustomer(tx, { id, firstActivatedAt: null }, input.order, user, 'order.')` → `confirmInTx(tx, pending.id, { payment: input.payment, receiptKey: key, requireReceipt: license.requireReceiptImage, user, fieldPrefix: 'payment.' })` → đọc lại dòng khách trong `tx` (cùng select) để trả trạng thái đã kích hoạt; trả `{ ...item, order }`. `CustomersService` inject thêm `ReceiptImageService`.
- **Gom code:** `MemoryFile` có người dùng thứ hai nên chuyển vào `modules/files/uploaded-file.ts`. Không gom khóa `Customer` của `OrdersService.create` với `CustomersService.lockInScope` (khác select, khác module; giữ như Story 2.7). Admin: `OrderSummary`, `PaymentFields`, `utils/payment-form.ts` có 2–3 người dùng nên dùng chung; chống bấm hai lần viết tại chỗ trong 3 form (ref 4 dòng), không tạo hook.
- **Admin `toFormData(body, file?)`:** khóa cấp 1 và object lồng một cấp thành `cha[con]`; bỏ `null` / `undefined`; số, boolean → `String`; file → `receiptImage`.
- **`PaymentFields({ defaultAmount? })`** (`components/`): `['payment','amountReceived']` InputNumber hậu tố ₫ (rule bắt buộc + `zodRule`), khi `defaultAmount` đổi và ô chưa chạm thì `setFieldValue`; `['payment','paidAt']` DatePicker `showTime` format `DD/MM/YYYY HH:mm`, mặc định `dayjs()`, `disabledDate` sau hôm nay; `['payment','paymentMethod']` Radio (`PAYMENT_METHOD_LABELS`), mặc định `BANK_TRANSFER`; `receiptImage` Upload (`beforeUpload` trả false, `maxCount` 1, `accept` jpeg/png/webp, `valuePropName="fileList"`), rule: > 5 MB → `RECEIPT_IMAGE_TOO_LARGE_MESSAGE`. `utils/payment-form.ts`: `paymentFromForm(values)` → `{ payment: { amountReceived, paymentMethod, paidAt: toISOString | undefined }, receiptImage?: File }`; `applyPaymentError(form, err, prefix)` → true khi đã đặt lỗi ô: `RECEIPT_REQUIRED` → `receiptImage`, `PAYLOAD_TOO_LARGE` → `receiptImage` (câu quá 5 MB), `DISCOUNT_EXHAUSTED` → `['order','discountCode']` nếu form có ô đó, field lỗi API → `prefix + field` tách theo `.` (`receiptImage` giữ nguyên).
- **`OrderSummary`** (`components/`): props `{ customerName, customerCode, termsLabel, listPrice, discountAmount, amountReceived, prevExpiresAt, newExpiresAt }`; các dòng "Khách: {tên} ({mã})", "Gói: {termsLabel} — {formatVnd(listPrice)}", "Giảm: {formatVnd}" (khi > 0), "Thực thu: {formatVnd(amountReceived)}", "Hạn hiện tại: {formatVnDate | 'Chưa kích hoạt'} → Hạn mới: {formatVnDate}". `termsLabel` = tên gói, hoặc `${durationValue} ${DURATION_UNIT_LABELS[unit]}` khi tự nhập.
- **`RenewModal({ customer, open, onClose })`:** form `renew` có `OrderTermsFields customerId` (chọn sẵn gói `isDefaultRenewal` đang bán khi gói tải xong và ô Gói còn trống), Radio "Hành động": "Tạo đơn chờ thanh toán" (mặc định) · "Đã nhận tiền, gia hạn ngay". Nhánh đã nhận tiền: `PaymentFields defaultAmount={quote.amountDue}` + `OrderSummary` (từ quote qua `onQuoteChange`); nút chính `Xác nhận đã thu ${formatVnd(amountReceived)} & ${customer.expiresAt === null ? 'kích hoạt' : 'gia hạn'}` → `useCreateConfirmedOrder`; thành công: `message.success('Đã gia hạn.')`, đóng. Nhánh chờ: nút "Tạo đơn chờ thanh toán" → `useCreateOrder` → đóng, mở `QrModal` (state giữ id, render ngoài Modal). Nút `loading` khi đang gửi + ref chặn `onFinish` lần hai. "Gia hạn nhanh" (TCCN 5) chính là nhánh "Đã nhận tiền" của nút [Gia hạn] (FR-45, UX 3.5 chỉ có một nút).
- **`OrderTermsFields`:** prop `onQuoteChange?: (quote: OrderQuoteResult | undefined) => void`, gọi trong `useEffect` theo `quote.data` (lỗi / đang tải → `undefined`).
- **`OrderConfirmModal({ orderId, onClose, onConfirmed? })`** (`components/`): `useOrderConfirmPreview(orderId)`; `OrderSummary` + `PaymentFields defaultAmount={amountDue}`; nút `Xác nhận đã thu ${…} & ${type === NEW ? 'kích hoạt' : 'gia hạn'}` → `useConfirmOrder`; lỗi ô: `applyPaymentError(form, err, 'payment.')`, còn lại `message.error`. QrModal: thêm nút primary [Xác nhận đã thu] (tắt khi `payment-info` lỗi khác `BANK_NOT_CONFIGURED`), nút [Đóng] thành nút thường; xác nhận xong đóng cả hai.
- **Drawer:** `ACTIVATION_OPTIONS` thêm `{ ACTIVATE_NOW, 'Kích hoạt ngay' }`; nhánh này hiện `PaymentFields defaultAmount` (quote qua `onQuoteChange`); submit: `paymentFromForm` → `create.mutate({ input: { ...values, payment }, receiptImage })` (`PENDING` không gửi `payment`); `showError` gọi `applyPaymentError(form, err, '')` trước nhánh field chung. `onSuccess` giữ: đơn `COMPLETED` → `/customers/:id`.

## Verification

**Commands:**
- `docker exec license-system-dev-postgres-test-1 psql -U license -d postgres -c 'CREATE DATABASE license_test_s29'` -- expected: tạo DB riêng (lỗi "already exists" thì bỏ qua); agent khác đang dùng `license_test`.
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- orders receipt-image multipart image-type customers settings` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s29 pnpm --filter api test:e2e -- orders-confirm orders customers scope-matrix settings-api` -- expected: xanh, ma trận có thêm 9 dòng.
- `pnpm --filter admin test -- form-data payment-form order-confirm-modal qr-modal renew-modal customer-detail customers` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (máy tải nặng: admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s29 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build` -- expected: build được.
- `git status --short` -- expected: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

## Auto Run Result

Status: built

**Tóm tắt:** Xác nhận đã thu một đơn chờ (`POST /orders/:id/confirm`, JSON hoặc multipart kèm ảnh biên lai JPEG/PNG/WebP ≤ 5 MB), Gia hạn nhanh (`POST /orders?confirm=true`), tạo khách "Kích hoạt ngay" (`POST /customers` `ACTIVATE_NOW` + `order` + `payment`) và xem trước (`GET /orders/:id/confirm-preview`). Xác nhận chạy trong một transaction khóa `Order` → `Customer` → `DiscountCode` → `Counter`, hạn mới bằng `computeNewExpiry`, số phiếu thu `PT-YYYYMM-NNNN`, chốt người được tính doanh số và tỉ lệ hoa hồng, snapshot `prevState`, audit `ORDER_CONFIRM`, thông báo Admin khi nhân viên xác nhận. Admin: hộp xác nhận từ Modal QR, nút [Gia hạn] + RenewModal ở chi tiết khách, lựa chọn "Kích hoạt ngay" trong Drawer Tạo khách.

**File thay đổi:**
- `packages/shared/src/{enums,error-codes,audit-actions,messages.vi}.ts`, `schemas/{orders,customers}.ts` (+spec) -- `PaymentMethod`, `RECEIPT_REQUIRED`, `DISCOUNT_EXHAUSTED`, `ORDER_CONFIRM`, `orderPaymentSchema`, `payment` trong tạo đơn / tạo khách, trường xác nhận của `OrderItem`, `OrderConfirmPreview`.
- `apps/api/src/modules/orders/orders.service.ts` (+spec) -- `confirm`, `confirmPreview`, `confirmInTx`, `create` có `confirm`.
- `apps/api/src/modules/orders/receipt-image.service.ts` (+spec) -- ghi ảnh biên lai trước transaction, xóa khi lỗi.
- `apps/api/src/modules/orders/{orders.controller,orders.module,dto/order.dto}.ts` -- route multipart, DTO.
- `apps/api/src/common/validation/multipart.ts` (+spec) -- `multipartBody` đổi chuỗi số ở path khai báo.
- `apps/api/src/modules/customers/*` -- "Kích hoạt ngay" trong `create`, multipart, đọc lại khách qua scope.
- `apps/api/src/modules/files/{image-type,uploaded-file}.ts`, `modules/settings/*` -- WebP cho biên lai, logo vẫn PNG/JPEG, `MemoryFile` dùng chung.
- `apps/api/test/orders-confirm.e2e-spec.ts` (mới), `customers`, `orders`, `scope-matrix` (+9 dòng), `settings-api` e2e.
- `apps/admin/src/api/{form-data,orders,customers}.ts` -- FormData, hook tạo / xác nhận / xem trước đơn.
- `apps/admin/src/components/{payment-fields,order-summary,order-confirm-modal,qr-modal}.tsx` -- ô đã thu, khối tóm tắt, hộp xác nhận, nút [Xác nhận đã thu].
- `apps/admin/src/pages/customers/{renew-modal,customer-detail-page,customer-create-drawer,order-terms-fields}.tsx`, `utils/payment-form.ts` (+test) -- RenewModal, nút [Gia hạn], "Kích hoạt ngay".
- `docs/planning/architecture.md` 7.1 -- route và dạng body mới.
- Ticket 10, 11, 12, 13 -- ghi chú bàn giao.

**Review lượt 1 (quick):** 6 phát hiện. Đã sửa 5: medium 2 (hook mutation chờ tải lại làm hiện lỗi 409 trước khi đóng hộp; RenewModal cho gửi khi khối tóm tắt ẩn), low 3 (mốc `paidAt` giây cuối ngày VN; ô Ngày nhận theo ngày VN; đọc lại khách qua scope). Hoãn: 0. Bác bỏ 1 (`false`): `OrderItem` lộ `commissionRate`, hiện không route nào trả cho STAFF đơn tính cho người khác, đã ghi chú cho ticket 12.

**Review lượt 2 (quick, lượt theo dõi):** 4 phát hiện. Đã sửa 2:
- medium 1: nhật ký `ORDER_CONFIRM` không còn lưu `creditedToId`, `commissionRate` (tab Nhật ký của khách mở cho STAFF, FR-106). Có thêm test unit và e2e qua `GET /customers/:id/audit`.
- low 1: ô Số tiền thực nhận bỏ rule `required` chép tay câu của shared.

Hoãn: 0. Bác bỏ 2:
- low: P2002 của `receiptNo` thành `USERNAME_TAKEN`. Chỉ xảy ra khi `Counter` bị mất hoặc tụt; muốn sửa phải thêm nhánh đọc tên ràng buộc.
- `false`: Drawer gọi `POST /customers` `ACTIVATE_NOW`. Notes của ticket đã chốt phương án (a).

**Đề xuất review tiếp:** `false`. Đây là lượt theo dõi, không sửa phát hiện `high` nào (đã sửa medium 1, low 1); công việc đã hội tụ.

**Kiểm thử (sau lượt 2):**
- `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 410, api 732 / 40 suite, admin 382 / 33 file).
- `TEST_DATABASE_URL=…/license_test_s29 pnpm --filter api test:e2e`: 30 suite, 627 test xanh (`orders-confirm` 40 test).
- Test e2e mới đỏ khi tạm hoàn lại `...item` trong nhật ký, xanh sau khi khôi phục (`cmp` giống hệt bản sao).
- `pnpm --filter @license-system/shared build && pnpm --filter api build`: được.
- Kiểm tra đột biến khóa dòng (`Order`, `Customer`) ở lượt 1: test TCCN 3, 4 đỏ 3/3 lượt khi bỏ `FOR UPDATE`.
- `git status`: không có `uploads/`, không chạm `.claude/worktrees/`.

**Rủi ro còn lại:**
- Chưa chạy app thật trên trình duyệt, chưa thử ảnh biên lai thật.
- Ô Ngày nhận hiện giờ theo giờ máy. Ngày bị chặn đã theo ngày VN, và API chặn đúng.
- Cảnh báo `pg` "client.query() when the client is already executing a query" có từ baseline.
