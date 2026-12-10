---
title: 'Story 2.7: Tạo đơn, báo giá, mã chuyển khoản, hủy đơn'
type: feature
ticket: '7'
created: '2026-12-10'
status: built
baseline_revision: 'a104851b4eff9d3df1a47051dc4cc5280ef39f0d'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-tao-on-bao-gia-ma-chuyen-khoan-huy-on.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có module đơn hàng: người bán không xem được báo giá (giá gốc, giảm, phải trả, hạn trước → sau), không tạo được đơn chờ thanh toán có mã chuyển khoản duy nhất, không hủy được đơn chờ, và Drawer Tạo khách chưa có phần "Chờ thanh toán" (FR-21a, 40, 41, 43, 46, FR-50 phần tạo đơn).

**Approach:** Thêm `OrdersModule` với `POST /orders/quote` (không ghi DB), `POST /orders` (đơn `PENDING`, loại theo `firstActivatedAt`, mã giảm giá chốt lúc tạo, mã chuyển khoản sinh ngẫu nhiên và thử lại khi trùng) và `POST /orders/:id/cancel`; `POST /customers` nhận `activation: "PENDING"` + `order` và tạo khách cùng đơn trong một transaction qua cùng hàm tạo đơn; Drawer Tạo khách có phần 2 "Chờ thanh toán" với báo giá theo `POST /orders/quote`.

## Boundaries & Constraints

**Always:**
- Mọi truy vấn khách, đơn qua `CustomerScopeService` (`customerWhere`, `orderWhere`); ngoài phạm vi, đã xóa, không tồn tại, id sai dạng → 404 `NOT_FOUND`, không ghi gì.
- Hạn mới chỉ tính bằng `computeNewExpiry` (`common/time/vnTime.ts`); tiền là số nguyên VND; giảm giá bằng `calcDiscount`, hiệu lực mã bằng `discountRejection` (Story 2.6), không viết lại.
- Tạo đơn và hủy đơn: một transaction, một bản ghi audit (`ORDER_CREATE` / `ORDER_CANCEL`, `entityType` `Order`, `customerId` của khách). Tạo khách "Chờ thanh toán": khách, đơn, `CUSTOMER_CREATE`, `ORDER_CREATE` trong cùng một transaction; lỗi phần đơn thì không có khách.
- Tạo đơn khóa dòng `Customer` (`SELECT … FOR UPDATE`) rồi đọc lại trong phạm vi; hủy khóa dòng `Order` trước (thứ tự khóa architecture 6.4). SQL thô chỉ cho khóa dòng và advisory lock, luôn `$queryRaw` / `$executeRaw` có tham số.
- Mã chuyển khoản = `license.transferCodePrefix` (Setting, mặc định `LIC`) + 6 ký tự từ `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, sinh bằng `crypto.randomInt`.
- Chuỗi giao diện tiếng Việt; mã lỗi mới ở `packages/shared` kèm thông điệp.

**Never:**
- Không đổi `expiresAt`, `firstActivatedAt`, `isTrial`, `currentPlanId`, `maxDevices` của khách khi báo giá, tạo hay hủy đơn (AGENTS.md quy tắc 3); không đặt `prevExpiresAt` / `newExpiresAt` / `prevState` lên đơn (Story 2.9 làm lúc xác nhận); không đổi `usedCount` của mã giảm giá.
- Không làm ảnh QR, Modal QR, `GET /orders/:id/qr.png` (Story 2.8); xác nhận đơn, `POST /orders?confirm=true`, RenewModal, "Kích hoạt ngay" (`ACTIVATE_NOW`), `paymentMethod` / ảnh biên lai (Story 2.9); dùng thử (`TRIAL`, Story 2.10); void (Story 2.11); `GET /orders`, `GET /orders/:id`, `GET /customers/:id/orders`, tab Giao dịch, nút [Hủy] trên giao diện, hook hủy đơn ở admin (Story 2.12); thông báo `ORDER_PENDING_LONG` (Story 5.1).
- Không đổi schema Prisma, migration, `docs/planning/*`; không thêm thư viện; không chạm `.claude/worktrees/`.
- Không bỏ cách tạo khách không có `activation` ở API (Story 2.4, ma trận phạm vi vẫn dùng).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Báo giá (TCCN 1) | K: `expiresAt` 10/01/2027 23:59:59 VN; now 08/01/2027 VN; gói 1 MONTH 500000; mã FIXED 50000; `POST /orders/quote {customerId, planId, discountCode}` | 200 `{listPrice:500000, discountAmount:50000, amountDue:450000, prevExpiresAt:'2027-01-10T16:59:59.000Z', newExpiresAt:'2027-02-10T16:59:59.000Z'}`; số dòng mọi bảng không đổi | — |
| Báo giá ở ranh giới | now = hạn − 1 s; now = hạn + 1 s; khách chưa kích hoạt; không gửi `customerId` | còn hạn: cộng từ ngày hạn; vừa hết hạn và chưa kích hoạt: cộng từ hôm nay; không `customerId`: `prevExpiresAt` null, cộng từ hôm nay | — |
| Tạo đơn, loại đơn (TCCN 2) | K1 `firstActivatedAt` null, K2 có; `POST /orders {customerId, planId}` | 201 hai đơn `PENDING`, `type` `NEW` / `RENEWAL`, tiền như báo giá, `transferCode` khớp `^LIC[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$`, khác nhau; khách không đổi; audit `ORDER_CREATE` có `customerId` | — |
| Trùng mã (TCCN 3) | lần sinh đầu trả đúng 6 ký tự của đơn đã có | 201 với mã khác; bộ sinh được gọi 2 lần | — |
| Tự nhập thời hạn (TCCN 4) | `{customerId, durationValue:15, durationUnit:'DAY'}` rồi thêm `listPrice:120000` | lần đầu 400; lần sau 201 `planId` null, `listPrice` 120000, thời hạn như gửi | 400 `VALIDATION_ERROR` field `listPrice` "Nhập giá." |
| Thiếu / thừa điều khoản | không gói, không thời hạn; hoặc vừa `planId` vừa thời hạn | không tạo đơn | 400 field `planId` |
| Gói không bán | `planId` đã xóa mềm, ngừng bán hoặc không tồn tại | không tạo đơn | 400 `VALIDATION_ERROR` field `planId` (`order.planId` khi tạo khách) "Gói không tồn tại hoặc đã ngừng bán." |
| Mã không dùng được (TCCN 6) | mã không có, tắt, chưa tới ngày, hết hạn, hết lượt, sai gói, giới hạn gói với đơn tự nhập | không tạo đơn, `usedCount` không đổi | 422 `DISCOUNT_INVALID`, `message` = `DISCOUNT_REJECT_REASON_LABELS[reason]`, `details: { reason }` (cả ở quote) |
| Chốt mã (TCCN 6) | đơn tạo với mã hợp lệ; sau đó Admin tắt mã, đồng hồ qua `endsAt` | đơn giữ `discountCodeId`, `discountAmount`, `amountDue`; `usedCount` của mã không đổi sau khi tạo | — |
| Hủy đơn chờ (TCCN 5) | đơn `PENDING`; `POST /orders/:id/cancel` | 200 `status` `CANCELLED`, `cancelledById` = người gọi, `cancelledAt` = now; audit `ORDER_CANCEL` có `customerId`; khách không đổi | — |
| Hủy đơn không chờ | đơn `COMPLETED` hoặc `CANCELLED` (tạo qua Prisma) | đơn không đổi, không audit | 409 `ORDER_NOT_PENDING` |
| Phạm vi (TCCN 8) | B gọi quote / tạo đơn với khách của A, hủy đơn của A; id sai dạng | không đơn nào được tạo hay đổi | 404 `NOT_FOUND` |
| Tạo khách Chờ thanh toán (TCCN 7) | `POST /customers {…, activation:'PENDING', order:{planId, discountCode}}` | 201 dòng khách + `order` (`PENDING`, `NEW`, tiền như quote); khách `expiresAt` null; audit `CUSTOMER_CREATE` + `ORDER_CREATE` cùng `customerId` | — |
| Tạo khách, lỗi phần đơn | mã không hợp lệ / gói ngừng bán | không có khách, đơn, audit; username dùng lại được ngay | 422 `DISCOUNT_INVALID` / 400 field `order.planId` |
| Tạo khách, body sai | `activation:'PENDING'` thiếu `order`; `order` không kèm `activation`; `activation` `ACTIVATE_NOW` / `TRIAL` | không tạo gì | 400 field `order`; 400 field `activation` `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE` |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:171` `Order` -- đủ cột (`transferCode @unique`, `type`, `planId?`, `durationValue`, `durationUnit`, `listPrice`, `discountCodeId?`, `discountAmount`, `amountDue`, `status`, `note`, `createdById`, `cancelledById`, `cancelledAt`); không có quan hệ tới `AdminUser`. Enum `OrderType` (NEW, RENEWAL), `OrderStatus` (PENDING, COMPLETED, CANCELLED, VOIDED). Không sửa.
- `apps/api/src/modules/customers/customers.service.ts` -- `create` (kiểm username trước, `hashPassword` + `settings.get('license')` ngoài transaction, `nextval`, `CUSTOMER_CREATE`, P2002 → `USERNAME_TAKEN`), `lockInScope` (mẫu `SELECT … FOR UPDATE` + `customerWhere`), `notFound`, `parseCustomerId`, `toItem`. `customers.controller.ts`, `dto/customer.dto.ts`, `customers.module.ts`, `customers.service.spec.ts:197` (`new CustomersService(...)`: thêm tham số).
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere(user, extra)`, `orderWhere(user, extra)`. Không sửa.
- `apps/api/src/modules/discount-codes/discount-rules.ts` -- `discountRejection(row, planId, now)` thuần; `discount-codes.service.ts:356` `validate` là mẫu tra mã (`findFirst({ deletedAt: null, code })`). Shared `calcDiscount`, `DiscountRejectReason`, `DISCOUNT_REJECT_REASON_LABELS` (`packages/shared/src/discount.ts`).
- `apps/api/src/modules/plans/plans.service.ts` -- mẫu advisory lock `` tx.$executeRaw`SELECT pg_advisory_xact_lock(${NS}::int4, 0)` `` và namespace hằng (`PLAN_LOCK_NS`). `plans.controller.ts` -- mẫu controller (`@UseGuards(JwtAdminGuard, RolesGuard)`, `@CurrentUser()`, `@HttpCode`).
- `apps/api/src/common/time/vnTime.ts` (`computeNewExpiry`), `common/time/clock.ts` (`CLOCK`), `common/audit/audit.service.ts` (`log(entry, tx)`), `common/errors/app.exception.ts` (`new AppException(status, code, details, message)`), `common/validation/uuid.ts` (`parseUuid`). `modules/settings/settings.service.ts:127` `get('license')` → `transferCodePrefix`; `SettingsModule` export `SettingsService`.
- `apps/api/src/app.module.ts` -- thêm `OrdersModule`.
- `packages/shared/src/schemas/plans.ts` -- `intInRange` (cục bộ), `PLAN_DURATION_VALUE_MAX`, `PLAN_DURATION_VALUE_MESSAGE`, `PLAN_PRICE_MAX`, `PLAN_PRICE_MESSAGE`. `schemas/fields.ts` (helper nội bộ, không re-export: `optionalText`, `trimmedText`). `schemas/discount-codes.ts` (`DISCOUNT_CODE_MAX_LENGTH`; mẫu `z.object(...).superRefine(checkCrossFields)` vẫn có `.shape` cho form). `schemas/customers.ts:61-75` (`customerCreateSchema`, `activation: z.never(...)`, `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE`), `customers.spec.ts:148`. `enums.ts` + spec, `error-codes.ts` + `messages.vi.ts` + spec, `audit-actions.ts` + spec, `index.ts`, `duration.ts` (`DURATION_UNIT_LABELS`), `money.ts` (`formatVnd`).
- Ba test đang dùng `'Order'` làm `entityType` lạ: `apps/api/src/common/audit/audit.service.spec.ts:109` (`@ts-expect-error`), `packages/shared/src/schemas/audit-logs.spec.ts:86`, `apps/api/test/audit-logs.e2e-spec.ts:295` -- đổi sang `'Device'`.
- `apps/api/test/support/sales-data.ts` -- `createCustomer` (có `expiresAt`, `firstActivatedAt`, `isTrial`), `createPlan` (`isActive`, `deletedAt`, `price`, `durationValue`, `durationUnit`), `createDiscountCode` (mọi cột, kể cả `usedCount`), `createOrder` (`status`, mặc định `COMPLETED`). `support/create-test-app.ts` (`{ clock }`), `support/fake-clock.ts`, `support/scope-actors.ts`. Mẫu e2e: `test/discount-codes.e2e-spec.ts` (ký token theo đồng hồ app mỗi request khi tua `FakeClock`), `test/customers.e2e-spec.ts:199` (test "rejects every activation value" phải sửa: `PENDING` giờ hợp lệ).
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `Fixtures`, `rows()`, `ScopeRow` riêng cho route ghi nhiều vai trò cùng thành công; fixture `customerA`, `plan` (đang bán).
- `apps/admin/src/pages/customers/customer-create-drawer.tsx` -- form `customer-create`, `showError` (`USERNAME_TAKEN` → ô username, `apiFieldErrors` → `field.split('.')`), `onSuccess` → `navigate('/customers/' + id)` (giữ ở story này). `customers-page.test.tsx:150` (`customersApi`, đã mock `get /plans`), `:416` (test tạo khách: body phải có `activation` + `order`), `:440+` các test Drawer khác phải chọn gói trước khi gửi.
- `apps/admin/src/api/customers.ts:39` (`createCustomer` parse bằng `customerCreateSchema`, kiểu trả về), `api/plans.ts` (`usePlans`; ADMIN nhận cả gói ngừng bán), `api/discount-codes.ts` (mẫu hook), `utils/api-error.ts` (`apiErrorCode`, `apiErrorMessage`, `apiErrorDetails`), `utils/vn-time.ts` (`formatVnDate`), `utils/zod-rule.ts`, `components/money.tsx`. Mẫu chọn option antd Select trong test: `pages/discounts/discounts-page.test.tsx:198-210`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts` -- `OrderType` (NEW, RENEWAL), `OrderStatus` (PENDING, COMPLETED, CANCELLED, VOIDED), cùng mẫu `const … as const` + type.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- `DISCOUNT_INVALID` "Mã giảm giá không dùng được." (API trả 422), `ORDER_NOT_PENDING` "Đơn không còn ở trạng thái chờ thanh toán." (409).
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `ORDER_CREATE` 'Tạo đơn', `ORDER_CANCEL` 'Hủy đơn'; `AuditEntityType.ORDER: 'Order'` nhãn 'Đơn hàng'. Đổi `'Order'` → `'Device'` ở ba test của Code Map.
- [x] `packages/shared/src/schemas/fields.ts`, `schemas/plans.ts` -- chuyển `intInRange` sang `fields.ts` (export nội bộ), `plans.ts` import lại; thông điệp không đổi.
- [x] `packages/shared/src/schemas/orders.ts`, `orders.spec.ts`, `index.ts` -- theo Design Notes: `orderTermsSchema`, `orderQuoteSchema`, `orderCreateSchema`, kiểu input/output, `OrderItem`, `OrderQuoteResult`, hằng thông điệp. Spec: gói; tự nhập đủ; tự nhập thiếu giá → `listPrice` "Nhập giá."; thiếu cả hai, có cả hai → `planId`; `discountCode` trim + chữ hoa, `''` → null; uuid chữ hoa → chữ thường; `customerId` bắt buộc ở create, tùy chọn ở quote.
- [x] `packages/shared/src/schemas/customers.ts`, `customers.spec.ts` -- `CustomerActivation = { PENDING: 'PENDING' }`; `activation: z.enum(CustomerActivation, { error: CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE }).optional()`; `order: orderTermsSchema.optional()`; refine: `PENDING` thiếu `order` → issue `order` "Chọn gói hoặc tự nhập thời hạn."; `order` không kèm `activation` → issue `order` "Chỉ gửi đơn khi chọn Chờ thanh toán."; `CustomerCreateResult = CustomerListItem & { order?: OrderItem }`. Sửa test "rejects every activation value" (giờ `PENDING` + `order` hợp lệ; `ACTIVATE_NOW`, `TRIAL`, `null`, `''` vẫn bị từ chối).
- [x] `apps/api/src/modules/orders/transfer-code.ts`, `transfer-code.spec.ts` -- `TRANSFER_CODE_ALPHABET`, `TRANSFER_CODE_LENGTH = 6`, `@Injectable() class TransferCodeGenerator { suffix(): string }` dùng `randomInt(alphabet.length)`; spec sinh 10.000 lần: mọi kết quả khớp `^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$`, không chứa `0 O 1 I L`, đủ 31 ký tự xuất hiện -- TCCN 3.
- [x] `apps/api/src/modules/orders/dto/order.dto.ts`, `orders.controller.ts`, `orders.service.ts`, `orders.module.ts`, `apps/api/src/app.module.ts` -- `@Controller('admin/orders')`, không `@Roles`: `POST quote` (`@HttpCode(200)`), `POST` (201), `POST :id/cancel` (`@HttpCode(200)`); service theo Design Notes; module import `SettingsModule`, providers `OrdersService`, `TransferCodeGenerator`, export `OrdersService` -- TCCN 1–6, 8.
- [x] `apps/api/src/modules/orders/orders.service.spec.ts` -- Prisma giả: loại `NEW` / `RENEWAL` theo `firstActivatedAt`; đơn gói lấy thời hạn, giá của gói; gói ngừng bán / đã xóa → 400 field `planId` không `create`; mã bị từ chối → 422 `DISCOUNT_INVALID` `details.reason`, không `create`; mã trùng ở lần sinh đầu → `findUnique` hai lần, mã thứ hai được dùng; hủy đơn không `PENDING` → 409, không `update` / audit; id sai dạng → 404 không chạm DB; không có lệnh ghi nào lên `customer` / `discountCode`.
- [x] `apps/api/src/modules/customers/customers.module.ts`, `customers.service.ts`, `customers.controller.ts`, `customers.service.spec.ts` -- import `OrdersModule`, inject `OrdersService`; `create` với `activation === PENDING` gọi `orders.createForCustomer(tx, { id, firstActivatedAt: null }, input.order, user, 'order.')` trong transaction tạo khách và trả `{ ...toItem(row), order }`; không `activation` thì như cũ (không có khóa `order`). Spec: nhánh PENDING gọi `createForCustomer` với `tx`; lỗi từ `createForCustomer` lan ra (không thành `USERNAME_TAKEN`).
- [x] `apps/api/test/orders.e2e-spec.ts` -- mọi dòng I/O Matrix về `/orders*` qua HTTP với `FakeClock`, `TZ=UTC`: TCCN 1 đếm dòng mọi bảng trước / sau quote (một `$queryRaw` dùng `query_to_xml` trên `information_schema.tables` schema `public`); ba báo giá ranh giới so với giá trị tính tay; tiền tố đổi qua `PUT /api/admin/settings/license` được dùng ở đơn sau; trùng mã bằng `jest.spyOn(app.get(TransferCodeGenerator), 'suffix')` (`mockReturnValueOnce` 6 ký tự của đơn đã có); khách không đổi sau tạo / hủy; audit đọc qua `prisma.auditLog` (đúng một dòng mỗi thao tác hợp lệ, `customerId` đúng, B không sinh dòng nào).
- [x] `apps/api/test/customers.e2e-spec.ts` -- sửa test activation; thêm các dòng "Tạo khách …" của I/O Matrix (lỗi phần đơn: số khách, đơn, audit không đổi; tạo lại cùng username sau đó được 201).
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `orderA`, `orderToCancelByA` (đơn `PENDING` của `customerA`), `orderToCancelByAdmin` (đơn `PENDING` của `customerB`), tạo sau `Promise.all` hiện có; dòng: `...rows('POST', '/api/admin/orders/quote', {200, 404, 200}, (fx) => ({ customerId: fx.customerA, planId: fx.plan }))`; `...rows('POST', '/api/admin/orders', {201, 404, 201}, cùng body)`; cancel ba `ScopeRow` riêng: staffA `:orderToCancelByA` 200, staffB `:orderA` 404, admin `:orderToCancelByAdmin` 200 -- TCCN 8 (9 test mới).
- [x] `apps/admin/src/api/orders.ts`, `apps/admin/src/api/customers.ts` -- `quoteOrder(input)` (parse `orderQuoteSchema`), `useOrderQuote(input | null)` (`useQuery`, key `['orders', 'quote', input]`, `enabled` khi khác null, `retry: false`); `createCustomer` trả `CustomerCreateResult`.
- [x] `apps/admin/src/pages/customers/order-terms-fields.tsx`, `customer-create-drawer.tsx` -- phần 2 theo Design Notes -- TCCN 7.
- [x] `apps/admin/src/pages/customers/customers-page.test.tsx` -- sửa các test Drawer hiện có (chọn gói trước khi gửi; body có `activation: 'PENDING'`, `order`); thêm các AC giao diện bên dưới.
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation <id> "<note>"` cho 8 (`POST /customers` "Chờ thanh toán" trả `order`; đổi `navigate` trong `onSuccess` của `customer-create-drawer.tsx` sang mở Modal QR với `created.order`), 9 (dùng lại `OrdersService.createForCustomer` và `order-terms-fields.tsx` cho RenewModal / Kích hoạt ngay; thêm `ACTIVATE_NOW` vào `CustomerActivation` và nới refine `order`), 10 (thêm `TRIAL` vào `CustomerActivation`, không gửi `order`), 12 (chưa có `cancelOrder` / `useCancelOrder` ở admin, API `POST /orders/:id/cancel` trả `OrderItem`, 409 `ORDER_NOT_PENDING`); ghi vào Implementation Notes.
- [x] `apps/api/test/orders-bulk.e2e-spec.ts` (tạm, xóa sau khi chạy) -- kiểm tra thêm (risk high): tạo 1.000 đơn liên tiếp qua `OrdersService` trên DB test, kiểm mọi `transferCode` khác nhau và đúng bảng chữ; ghi kết quả (số đơn, số mã khác nhau, thời gian) vào Implementation Notes rồi xóa spec tạm.

**Acceptance Criteria:**
- Given ADMIN mở Drawer Tạo khách, when Drawer hiện, then phần "Kích hoạt" có Radio "Chờ thanh toán" đã chọn, ô Gói chỉ có gói đang bán với nhãn "{tên} — {giá formatVnd}", và chưa gửi `POST /orders/quote` khi chưa chọn gói.
- Given đã chọn gói 500.000 ₫ và nhập "giam50" vào ô Mã giảm giá rồi rời ô, when API quote trả `{listPrice:500000, discountAmount:50000, amountDue:450000, prevExpiresAt:null, newExpiresAt:'2027-02-08T16:59:59.000Z'}`, then request quote có body `{ planId, discountCode: 'GIAM50' }` (không `customerId`) và Drawer hiện "Giảm 50.000 ₫", "Phải trả: 450.000 ₫", "Hết hạn dự kiến: 08/02/2027".
- Given quote trả 422 `DISCOUNT_INVALID`, when trả về, then câu lỗi của API hiện dưới ô Mã giảm giá; given bấm [Tạo khách] và `POST /customers` trả 422 `DISCOUNT_INVALID`, then Drawer còn mở, lỗi ở ô Mã giảm giá, không chuyển trang.
- Given bật "Tự nhập thời hạn", nhập 15, chọn Ngày, để trống Giá, when bấm [Tạo khách], then không có `POST /customers`; when nhập giá 120000 rồi bấm lại, then body có `activation: 'PENDING'` và `order` gồm `durationValue: 15`, `durationUnit: 'DAY'`, `listPrice: 120000`, không có `planId`.
- Given điền đủ thông tin và chọn gói, when tạo thành công, then `POST /customers` có `activation: 'PENDING'`, `order: { planId }`, Drawer đóng và trang chuyển tới `/customers/<id mới>`.
- Given `pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 9 test `/api/admin/orders*` xanh (STAFF B nhận 404 `NOT_FOUND` ở cả ba route).

## Implementation Notes

- **Gói "đang bán" cho mọi vai trò:** `price()` chỉ nhận gói `deletedAt: null, isActive: true`, kể cả với ADMIN (ADMIN thấy gói ngừng bán ở trang Gói nhưng không bán được); gói không đạt → 400 `VALIDATION_ERROR` field `planId` (`order.planId` khi tạo khách) "Gói không tồn tại hoặc đã ngừng bán.". E2E kiểm cả STAFF A lẫn ADMIN.
- **Câu lỗi mã giảm giá ở admin:** `apiErrorMessage` trả câu chung của mã lỗi ("Mã giảm giá không dùng được.") nên không khớp TCCN "câu lỗi của API". Thêm `apps/admin/src/utils/discount-error.ts` (`discountErrorMessage`: nhãn `DISCOUNT_REJECT_REASON_LABELS[details.reason]`, không có lý do hợp lệ thì `apiErrorMessage`), dùng cho `help` của ô mã (lỗi báo giá) và `showError` của Drawer (lỗi tạo khách). Đặt ở `utils/` vì `react-refresh/only-export-components` cấm export hàm từ file component.
- **`createdAt` của đơn** lấy `now()` của DB như `createdAt` của khách (không theo `CLOCK`); `cancelledAt` theo `CLOCK`. E2E so `createdAt` bằng `expect.any(String)`.
- **Tiền tố mã chuyển khoản** đọc bằng `SettingsService.get('license')` bên trong `createForCustomer` (một lần đọc qua pool, ngoài kết nối của transaction), để `createForCustomer(tx, customer, terms, user, fieldPrefix)` giữ đúng chữ ký của Design Notes.
- **Khóa advisory mã chuyển khoản:** `TRANSFER_CODE_LOCK_NS = 0x4f524452` ("ORDR"), khóa thứ hai `hashtext(mã)`, `$executeRaw` (hàm trả void, như `lockPlans`).
- **Báo giá ở admin:** khi chưa áp mã thì body báo giá không có khóa `discountCode` (`appliedCode ?? undefined`), nên request đầu sau khi chọn gói là `{ planId }`, sau khi rời ô mã là `{ planId, discountCode: 'GIAM50' }`. `OrderTermsFields` nhận prop tùy chọn `customerId` (thêm vào body báo giá) để RenewModal (Story 2.9) dùng lại. Ô đơn vị dùng nhãn `DURATION_UNIT_LABELS` (chữ thường "ngày / tháng / năm") như Drawer Gói.
- **Hằng thông điệp mới ở shared:** `ORDER_TERMS_REQUIRED_MESSAGE`, `ORDER_TERMS_BOTH_MESSAGE`, `ORDER_PLAN_INVALID_MESSAGE`, `ORDER_PLAN_UNAVAILABLE_MESSAGE`, `ORDER_DURATION_VALUE_REQUIRED_MESSAGE`, `ORDER_DURATION_UNIT_MESSAGE`, `ORDER_LIST_PRICE_REQUIRED_MESSAGE`, `ORDER_CUSTOMER_REQUIRED_MESSAGE`, `ORDER_CUSTOMER_INVALID_MESSAGE`, `ORDER_NOTE_MAX_LENGTH` (`schemas/orders.ts`); `CUSTOMER_ORDER_REQUIRED_MESSAGE`, `CUSTOMER_ORDER_UNEXPECTED_MESSAGE` (`schemas/customers.ts`). `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE` giữ nguyên câu.
- **Hành vi Zod 4 đã kiểm:** refine cấp object vẫn chạy khi trường con chỉ sai khoảng / định dạng (ví dụ `order.durationValue: 0` báo cả lỗi khoảng lẫn "Nhập giá."), không chạy khi trường con sai kiểu (`activation: 'TRIAL'` chỉ báo `activation`).
- **Báo giá ranh giới (tính tay, so trong `orders.e2e-spec.ts`):** khách hết hạn 10/01/2027 23:59:59 VN, gói 1 tháng. Còn hạn 1 giây → `newExpiresAt` 10/02/2027 23:59:59 VN (`2027-02-10T16:59:59.000Z`); vừa hết hạn 1 giây (11/01 00:00:00 VN) → 11/02/2027 (`2027-02-11T16:59:59.000Z`); chưa kích hoạt và không gửi khách (hôm nay 08/01) → 08/02/2027 (`2027-02-08T16:59:59.000Z`), `prevExpiresAt` null; tự nhập 15 ngày → 23/01/2027. Cả bốn khớp.
- **Kiểm tra 1.000 đơn (spec tạm `orders-bulk.e2e-spec.ts`, đã xóa):** 1.000 đơn liên tiếp qua `OrdersService.create` trên `license_test_s27`: 1.000 mã, 1.000 mã khác nhau, 1.000 mã khớp `^LIC[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$`, 5.941 ms.
- **Ghi chú cho story sau** (`tickets.py note`): 8 (`POST /customers` "Chờ thanh toán" trả `order`; đổi `navigate` trong `onSuccess` sang mở Modal QR với `created.order`), 9 (dùng lại `OrdersService.createForCustomer` và `order-terms-fields.tsx`; thêm `ACTIVATE_NOW` vào `CustomerActivation`, nới refine `order`), 10 (thêm `TRIAL`, không gửi `order`), 12 (chưa có `cancelOrder` / `useCancelOrder`; API cancel trả `OrderItem`, 409 `ORDER_NOT_PENDING`).
- **Cảnh báo có sẵn:** e2e in `DeprecationWarning: Calling client.query() when the client is already executing a query` của `pg` (truy vấn song song bên trong `@prisma/adapter-pg`); cảnh báo cũng có ở suite không đổi (`staff`, `customer-detail`), không do story này.
- **Kết quả kiểm thử:** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 15 file; api 37 suite / 654 test; admin 27 file; `test:vn-tz` 2 suite / 107 test); `TEST_DATABASE_URL=…/license_test_s27 pnpm --filter api test:e2e` xanh 28 suite / 546 test; ma trận phạm vi có thêm 9 dòng `/api/admin/orders*` (STAFF B nhận 404 ở cả ba route).

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 2, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` Refine của `customerCreateSchema` (`packages/shared/src/schemas/customers.ts`) chỉ báo lỗi `order` khi `activation === undefined`, trái với docstring của schema và ghi chú đã gửi cho Story 2.9 / 2.10 ("báo lỗi khi có `order` mà `activation` không phải `PENDING`"); khi thêm `TRIAL` thì `{activation:'TRIAL', order}` lọt qua và `CustomersService.create` bỏ qua `order` — đã sửa: điều kiện thành `data.activation !== CustomerActivation.PENDING && data.order !== undefined` (hành vi với giá trị hiện có không đổi, `customers.spec.ts` 30/30 xanh).
  - `[low]` `[reject]` `createForCustomer` đọc `SettingsService.get('license')` qua pool khi transaction đang giữ một kết nối (`orders.service.ts:204`), lệch mẫu đọc cấu hình trước `$transaction`; có thể cạn pool — chỉ xảy ra khi từ 10 transaction tạo đơn chạy cùng lúc (pool mặc định của `pg` là 10), không gặp trong dùng thường ngày của công cụ quản trị ít nhân viên; cách sửa phải thêm tham số cho `createForCustomer` hoặc `SettingsService.get`, nên không đáng sửa theo quy tắc triage (đã ghi trong Implementation Notes).
  - `[false]` `[reject]` Mọi P2002 trong transaction tạo khách thành `USERNAME_TAKEN` dù transaction giờ còn chèn `Order` (`customers.service.ts:408-412`) — bác bỏ: cột unique của `Order` là `transferCode` (chỉ chèn qua `transferCode()`, giữ advisory lock theo mã rồi kiểm dòng đã commit, nên không thể P2002) và `receiptNo` (null khi tạo, NULL không trùng nhau trong PostgreSQL); không có đường chèn đơn nào hiện nay sinh P2002, đường chèn giả định trong tương lai không thuộc thay đổi này.

## Design Notes

- Shared `schemas/orders.ts`: shape chung + một refine dùng cho ba schema (`z.object(...).superRefine`, không `.extend` schema đã refine). `orderTermsSchema = z.object(TERMS).superRefine(checkOrderTerms)` (phần `order` khi tạo khách); `orderQuoteSchema` = `TERMS` + `customerId` uuid chữ thường `.nullish()`; `orderCreateSchema` = `TERMS` + `customerId` bắt buộc + `note` (`optionalText(trimmedText('Ghi chú', 1000))`, mặc định null).

```ts
const TERMS = {
  planId: z.uuid({ error: 'Gói không hợp lệ.' }).toLowerCase().nullish(),
  durationValue: intInRange('Nhập thời hạn.', PLAN_DURATION_VALUE_MESSAGE, 1, PLAN_DURATION_VALUE_MAX).nullish(),
  durationUnit: z.enum(DurationUnit, { error: 'Chọn đơn vị thời hạn: ngày, tháng hoặc năm.' }).nullish(),
  listPrice: intInRange('Nhập giá.', PLAN_PRICE_MESSAGE, 0, PLAN_PRICE_MAX).nullish(),
  discountCode: optionalText(z.string().trim().toUpperCase()
    .max(DISCOUNT_CODE_MAX_LENGTH, { error: `Mã tối đa ${DISCOUNT_CODE_MAX_LENGTH} ký tự.` })).optional(),
};
// checkOrderTerms: có planId mà có trường tự nhập → issue planId "Chọn gói hoặc tự nhập thời hạn, không chọn cả hai.";
// không planId, không trường tự nhập nào → issue planId "Chọn gói hoặc tự nhập thời hạn.";
// tự nhập → issue riêng cho từng trường thiếu: durationValue "Nhập thời hạn.", durationUnit, listPrice "Nhập giá.".
```

- `OrderItem = { id, customerId, transferCode, type, status, planId, durationValue, durationUnit, listPrice, discountCodeId, discountAmount, amountDue, note, createdById, createdAt, cancelledById, cancelledAt }` (thời điểm ISO, null khi chưa có). `OrderQuoteResult = { listPrice, discountAmount, amountDue, prevExpiresAt: string | null, newExpiresAt: string }`.
- `OrdersService` (một nơi tính tiền, dùng cho quote, `POST /orders`, tạo khách):

```ts
quote(input, user)          // customerId → findFirst(customerWhere(user, {id}), select expiresAt) ?? 404; priced = price(this.prisma, input, now)
                            // → { ...amounts, prevExpiresAt: current?.toISOString() ?? null, newExpiresAt: computeNewExpiry(current, now, value, unit) }
create(input, user)         // $transaction: $queryRaw SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE;
                            // findFirst(customerWhere(user, {id}), select {id, firstActivatedAt}) ?? 404; createForCustomer(tx, customer, input, user)
createForCustomer(tx, customer, terms, user, fieldPrefix = '')  // price(tx, …) → transferCode(tx) → tx.order.create → audit ORDER_CREATE (after = OrderItem)
cancel(rawId, user)         // parseUuid ?? 404; $transaction: SELECT "id" FROM "Order" … FOR UPDATE; findFirst(orderWhere(user, {id})) ?? 404;
                            // status !== PENDING → 409 ORDER_NOT_PENDING; update {CANCELLED, cancelledById: user.id, cancelledAt: now};
                            // audit before { status: PENDING } after { status, cancelledById, cancelledAt }
```

- `price(db, terms, now, fieldPrefix)`: có `planId` → `plan.findFirst({ id, deletedAt: null, isActive: true })`, không có → `AppException(400, VALIDATION_ERROR, { fields: [{ field: fieldPrefix + 'planId', message: 'Gói không tồn tại hoặc đã ngừng bán.' }] })`; lấy `durationValue`, `durationUnit`, `price` của gói. Không gói → dùng trường tự nhập. Có `discountCode` → `discountCode.findFirst({ code, deletedAt: null })`, `discountRejection(row, planId ?? null, now)`; có lý do → `AppException(422, DISCOUNT_INVALID, { reason }, DISCOUNT_REJECT_REASON_LABELS[reason])`; hợp lệ → `discountAmount = calcDiscount(listPrice, row)`, `discountCodeId = row.id`. `amountDue = listPrice − discountAmount`. Gói "đang bán" là điều kiện cho mọi vai trò (ADMIN thấy gói ngừng bán ở trang Gói nhưng không bán được); quyết định này ghi vào Implementation Notes.
- Mã chuyển khoản: tối đa 10 lần `code = transferCodePrefix + codes.suffix()`; mỗi lần `` tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRANSFER_CODE_LOCK_NS}::int4, hashtext(${code}))` `` rồi `tx.order.findUnique({ where: { transferCode: code } })`; chưa có thì dùng. Khóa advisory xếp hàng hai transaction sinh trùng một mã (transaction sau thấy dòng đã commit và sinh lại), nên không bao giờ có P2002 trên `transferCode` (P2002 của tạo khách vẫn chỉ là username) và không cần savepoint. Hết 10 lần thì `throw new Error(...)` (500). `TRANSFER_CODE_LOCK_NS` là hằng riêng như `PLAN_LOCK_NS`. Tiền tố "LIC" có `L`, `I`: điều kiện không có `0 O 1 I L` áp cho 6 ký tự sinh ra (FR-41, ví dụ `LIC7K2Q9M`).
- Lỗi theo thứ tự: body (Zod 400) → phạm vi khách (404) → gói (400) → mã giảm giá (422). Tạo khách: username (409) trước, phần đơn chạy trong transaction tạo khách nên mọi lỗi của nó rollback cả khách.
- Gom code: không tách hàm dùng chung giữa `CustomersService.lockInScope` và khóa khách của `OrdersService.create` (khác select, khác module); `intInRange` chuyển sang `fields.ts` vì có người dùng thứ hai.
- Admin, Drawer phần 2 (UX 3.4): `Form.Item name="activation" label="Kích hoạt" initialValue="PENDING"` với `Radio.Group optionType="button"` chỉ một lựa chọn "Chờ thanh toán" (FR-21 chọn một trong ba; "Kích hoạt ngay", "Dùng thử" do Story 2.9, 2.10 thêm). Drawer luôn gửi `activation` + `order`; API vẫn nhận body không `activation`.
- `order-terms-fields.tsx` (`OrderTermsFields`, tên trường dưới `order`, `Form.useFormInstance` + `Form.useWatch(['order'])`): Select "Gói" (gói `isActive` từ `usePlans`, nhãn `` `${name} — ${formatVnd(price)}` ``, rule bắt buộc "Chọn gói hoặc tự nhập thời hạn."); Switch "Tự nhập thời hạn" (state cục bộ); khi bật: InputNumber "Số lượng" + Select đơn vị (`DURATION_UNIT_LABELS`) cùng hàng, InputNumber "Giá" hậu tố ₫, rule bắt buộc dùng đúng câu của shared + `zodRule` cho khoảng. Các `Form.Item` của nhánh không hiện có `preserve={false}` để body chỉ có trường của nhánh đang chọn. Ô "Mã giảm giá": mã áp dụng cho quote chỉ cập nhật khi rời ô hoặc Enter (trim, chữ hoa). Quote: `orderQuoteSchema.safeParse({ ...order, discountCode: applied })` thành công thì `useOrderQuote(data)`, không thì `null`. Hiện: lỗi `DISCOUNT_INVALID` của quote → `validateStatus="error"` + `help` = `apiErrorMessage` ở ô mã; `discountAmount > 0` → "Giảm {formatVnd}" dưới ô mã; khối tóm tắt "Phải trả: {formatVnd(amountDue)}" (đậm) và "Hết hạn dự kiến: {formatVnDate(newExpiresAt)}"; đang tải → Spin nhỏ; lỗi khác → Text danger `apiErrorMessage`.
- `customer-create-drawer.tsx` `showError`: `DISCOUNT_INVALID` → `form.setFields([{ name: ['order', 'discountCode'], errors: [apiErrorMessage(err)] }])`; giữ nhánh `USERNAME_TAKEN` và `apiFieldErrors` (`order.planId` → `['order', 'planId']`). `onSuccess` giữ `navigate('/customers/' + created.id)` (Story 2.8 đổi sang Modal QR).

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (orders, customers, enums, error-codes, audit-actions, audit-logs, plans).
- `pnpm --filter api test -- orders transfer-code customers audit` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s27 pnpm --filter api test:e2e -- orders customers scope-matrix audit-logs discount-codes plans` -- expected: xanh (Docker `postgres-test`; DB `license_test_s27` riêng cho story này, đã tạo, vì agent khác có thể đang chạy e2e trên `license_test`).
- `pnpm --filter admin test -- customers` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh (máy tải nặng: test admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s27 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- Không chạm `.claude/worktrees/`.

## Auto Run Result

- Status: built
- **Tóm tắt:** Thêm `OrdersModule` với `POST /api/admin/orders/quote` (báo giá, không ghi DB), `POST /api/admin/orders` (đơn `PENDING`, loại `NEW` / `RENEWAL` theo `firstActivatedAt`, giá và mã giảm giá chốt lúc tạo, mã chuyển khoản tiền tố + 6 ký tự sinh bằng `crypto.randomInt`, khóa advisory chống trùng) và `POST /api/admin/orders/:id/cancel` (khóa dòng đơn, 409 `ORDER_NOT_PENDING`). `POST /customers` nhận `activation: "PENDING"` + `order`, tạo khách và đơn trong một transaction qua `OrdersService.createForCustomer`. Drawer Tạo khách có phần "Kích hoạt" / "Chờ thanh toán" với báo giá trực tiếp. Mọi truy vấn qua `CustomerScopeService`, audit `ORDER_CREATE` / `ORDER_CANCEL`.
- **File thay đổi:**
  - `packages/shared/src/enums.ts` (+spec): enum `OrderType`, `OrderStatus`.
  - `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+spec): mã lỗi `DISCOUNT_INVALID`, `ORDER_NOT_PENDING`.
  - `packages/shared/src/audit-actions.ts` (+spec), `schemas/audit-logs.spec.ts`: hành động `ORDER_CREATE`, `ORDER_CANCEL`, loại `Order`.
  - `packages/shared/src/schemas/fields.ts`, `schemas/plans.ts`: chuyển `intInRange` sang `fields.ts`.
  - `packages/shared/src/schemas/orders.ts` (+spec), `index.ts`: schema điều khoản đơn, báo giá, tạo đơn; `OrderItem`, `OrderQuoteResult`.
  - `packages/shared/src/schemas/customers.ts` (+spec): `activation` / `order`, refine, `CustomerCreateResult`.
  - `apps/api/src/modules/orders/*` (controller, service, module, dto, `transfer-code.ts`, spec): module đơn hàng.
  - `apps/api/src/app.module.ts`: gắn `OrdersModule`.
  - `apps/api/src/modules/customers/*`: tạo khách "Chờ thanh toán" gọi `createForCustomer` trong cùng transaction.
  - `apps/api/src/common/audit/audit.service.spec.ts`, `apps/api/test/audit-logs.e2e-spec.ts`: đổi loại lạ `'Order'` → `'Device'`.
  - `apps/api/test/orders.e2e-spec.ts`, `customers.e2e-spec.ts`, `scope-matrix.e2e-spec.ts`: e2e cho I/O Matrix và 9 dòng ma trận phạm vi.
  - `apps/admin/src/api/orders.ts`, `api/customers.ts`: `quoteOrder`, `useOrderQuote`, kiểu trả về của `createCustomer`.
  - `apps/admin/src/pages/customers/order-terms-fields.tsx`, `customer-create-drawer.tsx`, `customers-page.test.tsx`: phần 2 Drawer và test giao diện.
  - `apps/admin/src/utils/discount-error.ts` (+test): câu lỗi mã giảm giá theo `details.reason`.
  - Ticket 8, 9, 10, 12 (`story-vietqr.md`, `story-xac-nhan-a-thu-kich-hoat-gia-han.md`, `story-dung-thu.md`, `story-lich-su-giao-dich-va-danh-sach-on.md`): ghi chú qua `tickets.py note`.
- **Review (lens `quick`, 3 phát hiện):** 1 patch (`low`: refine `order` của `customerCreateSchema` đổi thành `activation !== PENDING && order !== undefined`); 0 defer; 2 bác bỏ: đọc cấu hình qua pool trong transaction (`low`, chỉ cạn pool khi ≥ 10 transaction tạo đơn đồng thời, sửa phải thêm tham số), P2002 thành `USERNAME_TAKEN` (`false`, không đường chèn đơn nào hiện nay sinh P2002 trên `transferCode`, `receiptNo` null khi tạo).
- **Follow-up review:** `false` — đã patch: high 0, medium 0, low 1.
- **Kiểm thử sau patch:** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 15 file / 389 test; api 37 suite / 654 test; admin 27 file / 332 test; `test:vn-tz` 2 suite / 107 test); `TEST_DATABASE_URL=…/license_test_s27 pnpm --filter api test:e2e` xanh 28 suite / 546 test; không có test bị skip. Kiểm tra 1.000 đơn (trước review): 1.000 mã khác nhau, đúng bảng chữ.
- **Rủi ro còn lại:** tiền tố mã chuyển khoản đọc qua pool khi transaction đang mở (cạn pool nếu ≥ 10 transaction tạo đơn đồng thời); `cancelledAt` theo `CLOCK` còn `createdAt` theo giờ DB (chỉ lệch khi dùng đồng hồ giả); ô đơn vị hiện chữ thường "ngày" như Drawer Gói.
