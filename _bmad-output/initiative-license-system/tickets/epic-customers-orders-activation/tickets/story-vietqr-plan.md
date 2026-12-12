---
title: 'Story 2.8: VietQR'
type: feature
ticket: '8'
created: '2026-12-10'
status: built
baseline_revision: '6ca14d5cde27549619e7732fb1d6a930fab65919'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-vietqr.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Đơn chờ của Story 2.7 chưa có mã VietQR: người bán không có ảnh QR (người nhận, số tiền phải trả, nội dung là mã chuyển khoản) để gửi khách, không có Modal QR để sao chép, tải ảnh; trang Cấu hình chưa xem trước được QR mẫu (FR-42, ADR-11, Story 1.9 TCCN 4).

**Approach:** `VietQrService` tự sinh chuỗi EMVCo (architecture 6.5) và PNG bằng `qrcode`; thêm `GET /orders/:id/qr.png`, `GET /orders/:id/payment-info` (ngân hàng nhận cho Modal, vì STAFF không đọc được `/settings/bank`) và `GET /vietqr/preview.png` (ADMIN, QR mẫu từ BIN và số tài khoản đang nhập); admin có `QrModal` mở sau khi tạo khách "Chờ thanh toán" và khối xem trước QR ở Card Ngân hàng.

## Boundaries & Constraints

**Always:**
- Đơn tìm qua `CustomerScopeService.findOrderOrThrow` (ngoài phạm vi, đã xóa, không tồn tại, id sai dạng → 404 `NOT_FOUND`). Thứ tự lỗi: 404 → đơn không `PENDING` 409 `ORDER_NOT_PENDING` → ngân hàng chưa cấu hình 409 `BANK_NOT_CONFIGURED`.
- "Chưa cấu hình ngân hàng" = `bank.bin === ''` hoặc `bank.accountNo === ''` (`SettingsService.get('bank')`).
- QR của đơn: `buildPayload({ bin, accountNo, amount: order.amountDue, content: order.transferCode })`; PNG `qrcode.toBuffer(payload, { width: 560, margin: 2 })`, `Content-Type: image/png`, `Cache-Control: no-store`.
- Chỉ đọc: không ghi DB, không audit. Không gọi dịch vụ ngoài lúc chạy (ADR-11).
- Mã lỗi mới ở `packages/shared` kèm thông điệp tiếng Việt; chuỗi giao diện tiếng Việt.
- Thư viện thêm, ghim chính xác: `qrcode` 1.5.4 (dependency api), `@types/qrcode` 1.5.6, `jsqr` 1.4.0, `pngjs` 7.0.0, `@types/pngjs` 6.0.5 (devDependency api, chỉ để test giải mã PNG); ghi dòng bảng phiên bản architecture mục 3.

**Never:**
- Không nút [Xác nhận đã thu] trong Modal QR (Story 2.9); không nút [QR] ở tab Giao dịch / trang Đơn hàng (Story 2.12); không `GET /renewal-info` hay QR "GH …" (Story 3.6).
- Không đổi các route, trường, hành vi khác của `/settings/*`, `GET /settings/public`, `GET /banks` (Story 1.9); không đổi `OrdersService` và các route đơn có sẵn.
- Không đổi schema Prisma, migration; không chạm `.claude/worktrees/`; không thêm thư viện vào admin.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Chuỗi EMVCo (TCCN 1) | `buildPayload({bin:'970436', accountNo:'0123456789', amount:450000, content:'LIC7K2Q9M'})` | đúng `REF_TCCN1` (Design Notes); trường theo thứ tự `00 01 38 53 54 58 62 63` | — |
| Đối chiếu thư viện có sẵn | `{bin:'970416', accountNo:'257678859', amount:10000, content:'Chuyen tien'}` | đúng `REF_LIB` | — |
| CRC (TCCN 2) | `crc16CcittFalse('123456789')`; `''` | `'29B1'`; `'FFFF'` | — |
| Giá trị quá dài | một giá trị TLV > 99 ký tự, `amount` không phải số nguyên ≥ 0 | không sinh chuỗi | `throw Error` (lỗi lập trình) |
| QR của đơn (TCCN 3) | bank đã lưu, đơn `PENDING` trong phạm vi, `GET /api/admin/orders/:id/qr.png` | 200 `image/png` 560×560; giải mã (jsqr) = `buildPayload` với `amountDue`, `transferCode` của đơn | — |
| Chưa cấu hình ngân hàng | Setting `bank` chưa có dòng; hoặc có `bin` mà `accountNo` `''` | không ảnh | 409 `BANK_NOT_CONFIGURED` (cả `payment-info`) |
| Đơn không chờ | đơn `COMPLETED` / `CANCELLED` | không ảnh | 409 `ORDER_NOT_PENDING` (cả `payment-info`) |
| Phạm vi (TCCN 6) | STAFF B gọi `qr.png`, `payment-info` với đơn của khách A; id sai dạng | — | 404 `NOT_FOUND` |
| Thông tin chuyển khoản | `GET /api/admin/orders/:id/payment-info` | 200 `{ orderId, transferCode, amountDue, bank: { bankName, accountNo, accountName } }` | — |
| QR mẫu (TCCN 5) | ADMIN `GET /api/admin/vietqr/preview.png?bin=970436&accountNo=0123456789` | 200 PNG; giải mã = `buildPayload({bin, accountNo, amount: VIETQR_PREVIEW_AMOUNT, content: VIETQR_PREVIEW_CONTENT})` | — |
| QR mẫu sai | thiếu `accountNo`; `accountNo` có dấu cách; `bin:'999999'` | — | 400 `VALIDATION_ERROR` field `accountNo` / `bin` (`UNKNOWN_BANK_MESSAGE`) |
| QR mẫu, STAFF | STAFF A / B gọi preview | — | 403 `FORBIDDEN` |

</intent-contract>

## Code Map

- `apps/api/src/modules/vietqr/` -- `banks.ts` (`BANKS`, `findBank(bin)`), `banks.controller.ts` (mẫu controller ADMIN: `@UseGuards(JwtAdminGuard, RolesGuard)`, `@Roles(AdminRole.ADMIN)`), `vietqr.module.ts` (chỉ có `BanksController`). Thêm service, controller, spec vào đây.
- `apps/api/src/modules/settings/settings.controller.ts:96` -- mẫu trả PNG: `@Res({ passthrough: true }) res`, `res.setHeader('Cache-Control','no-store')`, `new StreamableFile(buf, { type, length })`. Không sửa file này. `settings.service.ts:127` `get('bank')` → `{ bin, bankName, accountNo, accountName }` (mặc định `''`, `settings/defaults.ts`). `SettingsModule` export `SettingsService`.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `findOrderOrThrow(user, rawId)` (404 cả id sai dạng). Không sửa.
- `apps/api/src/modules/orders/orders.controller.ts`, `orders.module.ts` -- thêm hai route GET; module import thêm `VietqrModule`. `orders.service.ts` không sửa (constructor đã 6 tham số; spec dựng tay).
- `apps/api/src/common/errors/app.exception.ts` -- `new AppException(status, code, details?, message?)`.
- `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- mẫu thêm mã (Story 2.7: `DISCOUNT_INVALID`, `ORDER_NOT_PENDING`). `schemas/settings.ts:55` `bankSettingsSchema` (`bin` `^\d{6}$`, `accountNo` `^[0-9A-Za-z]{1,19}$`), `UNKNOWN_BANK_MESSAGE`. `schemas/orders.ts` (`OrderItem`).
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `rows()`, `Fixtures`; fixture `orderA` là đơn `PENDING` của `customerA` không bị hủy (dùng được cho route đọc). Thân 200 kiểm bằng `expect.anything()`. Setting là bảng `Setting { key, value Json, updatedById? }`: cấu hình bank trong `beforeAll` bằng `prisma.setting.create({ data: { key: 'bank', value: {...} } })`.
- `apps/api/test/support/sales-data.ts` -- `createCustomer`, `createOrder` (`status`, `amountDue` mặc định 100000, `transferCode` `E2E000001`…), `support/scope-actors.ts`, `support/create-test-app.ts`. Mẫu e2e: `test/orders.e2e-spec.ts`.
- `apps/admin/src/api/settings.ts` -- `blobToDataUrl` (cục bộ), `fetchCompanyLogo` (GET `responseType: 'blob'` → data URL; jsdom không có `URL.createObjectURL`), `useBanks`. `api/orders.ts` (`quoteOrder`, `useOrderQuote`). `utils/api-error.ts` (`apiErrorCode`, `apiErrorMessage`).
- `apps/admin/src/pages/settings/bank-card.tsx` -- `BankForm` (antd Form `bank-settings`, trường `bin`, `accountNo`, `accountName`); docstring nói khối xem trước chưa hiện. `settings-page.test.tsx:142` test "shows the five cards, no QR preview…" phải sửa (giờ có câu hướng dẫn chứa "QR"); `settingsApi` mock theo `"<method> <url>"`, `callsOf`, `card(title)`.
- `apps/admin/src/pages/customers/customer-create-drawer.tsx` -- `onSuccess` đang `navigate('/customers/' + created.id)`; `CustomerCreateResult.order?: OrderItem`. `customers-page.test.tsx:490` test "creates a customer … then opens its detail page" phải đổi sang mở Modal QR; `customersApi` mock.
- `apps/admin/src/components/temp-password-modal.tsx` -- mẫu nút sao chép (`navigator.clipboard.writeText` + `message`). `app-providers.tsx` (`AppProviders`) để render component trong test; test mock clipboard: `Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })` (`customers-page.test.tsx:701`). `test-utils.tsx` (`mockApi`, `apiError`, `renderApp`, `ADMIN_ME`, `STAFF_ME`); `setup-tests.ts` đặt `asyncUtilTimeout` 5000.
- `docs/planning/architecture.md` -- mục 3 bảng phiên bản; mục 7.1 dòng "Đơn" và "Cấu hình".

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- `pnpm --filter api add -E qrcode@1.5.4` và `pnpm --filter api add -D -E @types/qrcode@1.5.6 jsqr@1.4.0 pngjs@7.0.0 @types/pngjs@6.0.5`.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- `BANK_NOT_CONFIGURED` "Chưa cấu hình tài khoản ngân hàng nhận tiền." (API trả 409).
- [x] `packages/shared/src/schemas/settings.ts`, `settings.spec.ts` -- `vietQrPreviewQuerySchema = bankSettingsSchema.pick({ bin: true, accountNo: true })`, kiểu input; `VIETQR_PREVIEW_AMOUNT = 10_000`, `VIETQR_PREVIEW_CONTENT = 'QR MAU'`. Spec: hợp lệ; thiếu / sai `accountNo`; `bin` 5 chữ số.
- [x] `packages/shared/src/schemas/orders.ts` -- `interface OrderPaymentInfo { orderId; transferCode; amountDue; bank: { bankName; accountNo; accountName } }`.
- [x] `apps/api/src/modules/vietqr/vietqr.service.ts`, `vietqr.service.spec.ts` -- theo Design Notes. Spec: mọi dòng I/O Matrix về chuỗi / CRC; tách TLV kiểm thứ tự id và `38` lồng (`00` GUID, `01` {`00` BIN, `01` số TK}, `02` `QRIBFTTA`); `63` = CRC của phần trước kèm `6304`; `renderPng` giải mã bằng `pngjs` + `jsqr` ra đúng payload, ảnh 560×560 -- TCCN 1, 2.
- [x] `apps/api/src/modules/vietqr/vietqr.controller.ts`, `dto/vietqr.dto.ts`, `vietqr.module.ts` -- `@Controller('admin/vietqr')` ADMIN, `GET preview.png` (`@Query()` DTO từ `vietQrPreviewQuerySchema`; `findBank(bin)` không có → 400 field `bin` `UNKNOWN_BANK_MESSAGE`); module: controllers `BanksController`, `VietQrController`, provider và export `VietQrService` -- TCCN 5.
- [x] `apps/api/src/modules/orders/order-payment.service.ts`, `orders.controller.ts`, `orders.module.ts` -- `OrderPaymentService` (scope, settings, vietqr): `paymentInfo(rawId, user)`, `qrPng(rawId, user)`; controller `@Get(':id/qr.png')` (PNG, `no-store`), `@Get(':id/payment-info')` -- TCCN 3.
- [x] `apps/api/test/orders-qr.e2e-spec.ts` -- mọi dòng I/O Matrix về HTTP: giải mã PNG nhận được (supertest `.buffer(true)` nếu cần) so với `app.get(VietQrService).buildPayload(...)` của đơn; bank chưa có dòng / thiếu `accountNo` → 409; đơn `COMPLETED`, `CANCELLED` → 409 `ORDER_NOT_PENDING`; STAFF B → 404; id sai dạng → 404; `payment-info` đúng thân; preview ADMIN 200 giải mã đúng, 400, STAFF 403; số dòng `Order`, `AuditLog` không đổi.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- cấu hình bank trong `beforeAll`; `...rows('GET', '/api/admin/orders/:orderA/qr.png', {200, 404, 200})`, `...rows('GET', '/api/admin/orders/:orderA/payment-info', {200, 404, 200})`, `...rows('GET', '/api/admin/vietqr/preview.png?bin=970436&accountNo=0123456789', {403, 403, 200})` -- TCCN 6 (9 test mới).
- [x] `apps/admin/src/api/image.ts`, `api/settings.ts`, `api/orders.ts` -- `fetchImageDataUrl(url, params?)` (chuyển `blobToDataUrl` từ `settings.ts`, `fetchCompanyLogo` dùng lại); `fetchVietQrPreview` / `useVietQrPreview(input | null)`; `fetchOrderQrImage` / `useOrderQrImage(id | null)`, `fetchOrderPaymentInfo` / `useOrderPaymentInfo(id | null)`.
- [x] `apps/admin/src/components/qr-modal.tsx`, `qr-modal.test.tsx` -- theo Design Notes -- TCCN 4.
- [x] `apps/admin/src/pages/customers/customer-create-drawer.tsx`, `customers-page.test.tsx` -- tạo xong có `created.order` thì đóng Drawer, mở `QrModal` với `created.order.id`, ở lại danh sách; không có `order` thì như cũ về trang chi tiết. Sửa test tạo khách tương ứng.
- [x] `apps/admin/src/pages/settings/bank-card.tsx`, `settings-page.test.tsx` -- khối xem trước QR mẫu theo Design Notes; sửa test "five cards" -- TCCN 5.
- [x] `docs/planning/architecture.md` -- mục 7.1 dòng "Đơn": thêm `GET /orders/:id/payment-info`; dòng "Cấu hình": thêm `GET /vietqr/preview.png?bin&accountNo` (QR mẫu 10.000 ₫, nội dung `QR MAU`, không lưu); mục 3 bảng phiên bản: dòng `qrcode` · `@types/qrcode` (Story 2.8) và dòng `jsqr` · `pngjs` · `@types/pngjs` (Story 2.8, devDependency, ngoài danh sách: giải mã ảnh QR trong test).
- [x] Kiểm tra đột biến (risk high, tạm, hoàn lại sau): lần lượt đổi thứ tự hai trường, đổi init CRC thành `0x0000`, bỏ `6304` khỏi phần tính CRC; mỗi lần `vietqr.service.spec.ts` phải đỏ; ghi kết quả vào Implementation Notes.
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation <id> "<note>"` cho 9 (`QrModal` ở `components/qr-modal.tsx` chưa có nút [Xác nhận đã thu]; RenewModal "Tạo đơn chờ thanh toán" mở `QrModal` với id đơn) và 12 (nút [QR] mở `QrModal` `orderId`); ghi vào Implementation Notes, kèm ghi chú cho Story 3.6 dùng lại `VietQrService` (khác epic, không ghi ticket).

**Acceptance Criteria:**
- Given `QrModal` mở với đơn `LIC7K2Q9M` 450.000 ₫ và ngân hàng Vietcombank `0123456789` "CONG TY ABC", when hiện, then có ảnh 280×280 (`src` data URL PNG của `GET /orders/:id/qr.png`, `responseType` blob), "Vietcombank", "0123456789", "CONG TY ABC", "450.000 ₫", "LIC7K2Q9M".
- Given Modal đó, when bấm lần lượt ba nút sao chép, then `navigator.clipboard.writeText` nhận `'0123456789'`, `'450000'`, `'LIC7K2Q9M'`; nút [Tải ảnh QR] là link `download="LIC7K2Q9M.png"` trỏ data URL của ảnh.
- Given `payment-info` trả 409 `BANK_NOT_CONFIGURED`, when Modal mở, then hiện câu lỗi của mã đó, không có thẻ `img`.
- Given ADMIN tạo khách "Chờ thanh toán" thành công, when API trả `order`, then Drawer đóng, Modal QR của `order.id` mở, không chuyển tới trang chi tiết.
- Given ADMIN ở Card Ngân hàng chưa lưu gì, when chọn Vietcombank rồi nhập `0123456789`, then có một `GET /vietqr/preview.png` với `{ bin: '970436', accountNo: '0123456789' }` và ảnh QR mẫu hiện; when chỉ chọn ngân hàng hoặc số tài khoản sai dạng, then không request, không `img`, có câu hướng dẫn; when preview lỗi, then không `img`.

## Implementation Notes

- **Chuỗi đối chiếu (TCCN 1):** `REF_LIB` lấy từ README của `vietnam-qr-pay` 1.6.0 (github xuannghia/vietnam-qr-pay, ví dụ ACB 970416), theo Design Notes. `REF_TCCN1` ghép TLV theo bảng architecture 6.5, CRC bằng `binascii.crc_hqx(body, 0xFFFF)` của Python 3 stdlib; cùng script đó tái tạo đúng từng ký tự `REF_LIB` và cho `29B1` với `123456789` (chạy lại 2026-12-10). Hai chuỗi đặt nguyên văn trong `vietqr.service.spec.ts`. Không gọi dịch vụ ngoài lúc chạy.
- **Thư viện:** `qrcode` 1.5.4 (dependency api), `@types/qrcode` 1.5.6, `jsqr` 1.4.0, `pngjs` 7.0.0, `@types/pngjs` 6.0.5 (devDependency api, ngoài danh sách architecture mục 3: chỉ để giải mã ảnh PNG trong test). Cả năm là bản mới nhất trên npm (kiểm 2026-12-12). Đã thêm hai dòng vào bảng phiên bản mục 3.
- **Giải mã ảnh trong test:** `apps/api/test/support/qr-image.ts` (`decodeQrPng`, `pngjs` + `jsqr`) dùng chung cho `vietqr.service.spec.ts` và e2e; đặt ở `test/` để không vào `dist`.
- **Ảnh PNG chậm trong Jest (quyết định nhỏ):** bước lọc dòng của `pngjs` (vòng lặp gọi `Math.abs`) chạy trong sandbox vm của Jest chậm khoảng 100 lần: đo được ~1,5 s mỗi ảnh 560×560 (Node thường ~15 ms; `renderPng` trong Node thường ~20–30 ms, nên chạy thật không bị). Khi `pnpm test` chạy song song cả ba gói, test vẽ ảnh mất ~11 s và vượt 5 s mặc định (lặp lại 2 lần). Cách xử lý: test vẽ ảnh của `vietqr.service.spec.ts` có timeout 30 s; `orders-qr.e2e-spec.ts` và `scope-matrix.e2e-spec.ts` đặt `jest.setTimeout(30_000)` cho cả file; bỏ test vẽ lại `REF_LIB` (thừa, chuỗi đó đã kiểm ở `buildPayload`). Không đổi tùy chọn `toBuffer` của bản chạy thật.
- **`OrderPaymentService`** tách riêng như Design Notes; `VietqrModule` export `VietQrService`, `OrdersModule` import `VietqrModule`. Controller trả PNG theo mẫu `settings.controller.ts` (`Cache-Control: no-store`, `StreamableFile`), không tách hàm dùng chung (hai dòng).
- **`fetchImageDataUrl` đọc lại body lỗi:** request `responseType: 'blob'` lỗi thì body JSON của API cũng là Blob, `apiErrorMessage` sẽ luôn báo "Hệ thống gặp lỗi". `api/image.ts` đọc Blob đó thành object trước khi ném lại (không phải JSON thì để nguyên). Có test riêng `apps/admin/src/api/image.test.ts` (3 test).
- **`QrModal`:** `payment-info` lỗi thì chỉ hiện Alert (không ảnh, nút [Tải ảnh QR] tắt); `payment-info` được mà `qr.png` lỗi thì vẫn hiện thông tin chuyển khoản, chỗ ảnh là Alert lỗi. Nút [Tải ảnh QR] chỉ thành link (`href` data URL, `download="{mã}.png"`) khi có cả ảnh và mã.
- **Drawer Tạo khách:** mock `post /customers` mặc định trong `customers-page.test.tsx` giờ trả `order: OrderItem` thật (trước đây trả lại `order` của body, không có `id`). Test tạo khách đổi sang mở Modal QR và ở lại danh sách; thêm test "API không trả `order` thì về trang chi tiết" để giữ nhánh cũ.
- **Card Ngân hàng:** `BankQrPreview` như Design Notes; ngân hàng đã lưu thì QR mẫu cũng hiện ngay khi mở trang (thêm test). Mock `get /vietqr/preview.png` mặc định trong `settings-page.test.tsx` trả PNG.
- **Kiểm tra đột biến (2026-12-12, tạm sửa `vietqr.service.ts` rồi chép lại bản gốc, `diff` rỗng):** (1) đổi thứ tự trường `53` và `54`: 3 test đỏ (`REF_TCCN1`, `REF_LIB`, thứ tự trường); (2) init CRC `0x0000`: 4 test đỏ (`29B1`, `FFFF`, `REF_TCCN1`, `REF_LIB`); (3) tính CRC không kèm `6304`: 3 test đỏ (`REF_TCCN1`, `REF_LIB`, trường `63`). Bản gốc: xanh.
- **Ghi chú ticket đã thêm:** ticket 9 (QrModal ở `components/qr-modal.tsx` chưa có nút [Xác nhận đã thu]; RenewModal "Tạo đơn chờ thanh toán" mở QrModal với id đơn), ticket 12 (nút [QR] mở QrModal với `orderId` của dòng).
- **Cho Story 3.6 (khác epic, không ghi ticket):** QR gia hạn dùng lại `VietQrService.buildPayload({ bin, accountNo, amount, content: 'GH ' + code })` và `renderPng` (export từ `VietqrModule`); "chưa cấu hình ngân hàng" theo cùng điều kiện `bin === '' || accountNo === ''`.
- **Kiểm tra thủ công còn lại (TCCN 4 của epics, người dùng làm sau):** tạo đơn thử với tài khoản ngân hàng thật, quét ảnh QR bằng ít nhất 2 app ngân hàng khác nhau, so người nhận, số tiền, nội dung; ghi tên app, ngày, kết quả vào đây. Chưa làm.
- **Kết quả kiểm thử (2026-12-12):**
  - `pnpm --filter @license-system/shared test`: 15 file, 398 test xanh.
  - `pnpm --filter api test -- vietqr banks orders`: 4 suite, 56 test xanh.
  - `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 398, api 38 suite / 674 test, admin 29 file / 349 test, `test:vn-tz` 107 test). Trước khi nới timeout, `pnpm test` đỏ 2 lần ở test vẽ ảnh của `vietqr.service.spec.ts` (vượt 5 s, xem mục "Ảnh PNG chậm trong Jest").
  - E2E trên DB riêng `license_test_s28`: `-- orders-qr scope-matrix orders settings` 6 suite, 222 test xanh; ma trận phạm vi 93 dòng, có đủ 9 dòng mới (`qr.png`, `payment-info`: 200 / 404 / 200; `preview.png`: 403 / 403 / 200). Toàn bộ suite: 29 suite, 571 test xanh.
  - `pnpm --filter api build`: lỗi lúc đầu vì `packages/shared/dist` cũ (ngày 09/12, chưa có export của Story 2.4–2.7; build api đọc `dist` của shared). Sau `pnpm --filter @license-system/shared build` (như `pnpm build` làm) thì build được; `dist/modules/vietqr/vietqr.service.js` chạy bằng Node thường sinh đúng chuỗi (đuôi `63043509`) và PNG 4.441 byte trong ~33 ms.

- **Sửa sau review (2026-12-12, orchestrator tự sửa vì subagent cài đặt chỉ tiếp tục được bất đồng bộ):** `qr-modal.tsx` xét lỗi trước dữ liệu cho ảnh và chỉ bật link [Tải ảnh QR] khi cả hai query không lỗi (thêm test "hides the cached QR and its download when reloading the order fails"); `customer-create-drawer.tsx` chỉ mở Modal QR khi `created.order?.status === OrderStatus.PENDING`; logic QR mẫu chuyển từ `vietqr.controller.ts` sang `VietQrService.previewPng` (thêm test BIN lạ → 400 field `bin`, không vẽ ảnh); `bank-card.tsx` quyết định câu hướng dẫn theo giá trị đang có trong ô, không theo `input` đặt trễ (thêm kiểm tra trong test "previews the saved bank on load"). Sau sửa: lint, typecheck xanh; `pnpm test` xanh (shared 398, api 38 suite / 675, admin 29 file / 350, `test:vn-tz` 107); e2e toàn bộ trên `license_test_s28` xanh 29 suite / 571; `pnpm --filter @license-system/shared build && pnpm --filter api build` xanh.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 7 findings — high 0, medium 0, low 7, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `QrModal` hiện ảnh QR cũ và để link [Tải ảnh QR] bật khi lần tải lại lỗi (TanStack Query giữ `data` cũ, `isError` true; gặp khi mở lại đơn trong 5 phút `gcTime` sau khi đơn bị hủy, đường Story 2.12) — đã sửa: nhánh ảnh xét `qr.isError` trước `qr.data`, link tải cần `!qr.isError && !info.isError`; thêm test với cache có sẵn.
  - `[low]` `[patch]` Drawer Tạo khách mở Modal QR khi API trả bất kỳ `order` nào, không riêng đơn chờ (Story 2.9 "Kích hoạt ngay" sẽ trả đơn `COMPLETED`, Modal hiện 409 thay vì về trang chi tiết theo UX 3.4) — đã sửa: điều kiện `created.order?.status === OrderStatus.PENDING`.
  - `[low]` `[reject]` Request ảnh `responseType: 'blob'` không cho interceptor `http.ts` đọc mã 403 `ACCOUNT_DISABLED` / `MUST_CHANGE_PASSWORD` (body còn là Blob) — có thật nhưng hiếm: `fetchCompanyLogo` đã như vậy từ Story 1.9, Modal QR có request JSON `payment-info` song song kích hoạt đúng nhánh, trang Cấu hình có request JSON khác; sửa phải thêm nhánh đọc Blob vào interceptor dùng chung.
  - `[low]` `[patch]` `VietQrController.preview` tự kiểm BIN, dựng payload và vẽ ảnh, trái quy ước "Controller mỏng, logic ở service" (AGENTS.md) — đã sửa: chuyển sang `VietQrService.previewPng`, controller chỉ đặt header và trả `StreamableFile`; thêm unit test BIN lạ.
  - `[low]` `[patch]` Card Ngân hàng chớp câu "Chọn ngân hàng và nhập số tài khoản…" 300 ms mỗi lần mở trang có ngân hàng đã lưu (vì `input` khởi tạo `null`, đặt trễ) — đã sửa: câu hướng dẫn theo giá trị đang có trong ô (`ready`), lúc chờ hiện Skeleton; test "previews the saved bank on load" kiểm không có câu hướng dẫn.
  - `[low]` `[reject]` Nội dung Modal QR đổi sang Spin trong lúc hiệu ứng đóng (≈0,2 s) vì `orderId` về `null` ngay — chỉ là hình ảnh lúc mờ dần; sửa phải tách `open` khỏi id hoặc thêm state giữ id cũ và đổi chữ ký hook, giữ query hoạt động sau khi đóng (dễ hiện dữ liệu cũ khi mở lại).
  - `[low]` `[reject]` TCCN 4 của epics (quét bằng ít nhất 2 app ngân hàng thật) chưa làm — intent loại khỏi build: story ghi "Quét thử bằng app ngân hàng thật (TCCN 4) là việc người dùng làm sau … build không chờ bước này"; đã ghi ở Implementation Notes và Auto Run Result để người dùng làm.

## Design Notes

- `vietqr.service.ts`: export hàm thuần `crc16CcittFalse(text)` (poly `0x1021`, init `0xFFFF`, không đảo bit, không XOR cuối; trên byte UTF-8; trả 4 hex HOA) và `@Injectable() VietQrService` với `buildPayload(input): string` và `renderPng(payload): Promise<Buffer>`. `tlv(id, value)` = `id + len(2 chữ số) + value`, value rỗng hoặc > 99 ký tự thì `throw`. `amount` phải là số nguyên ≥ 0 (0 vẫn ghi `54` = `0`, theo bảng 6.5).

```ts
const body = tlv('00','01') + tlv('01','12')
  + tlv('38', tlv('00','A000000727') + tlv('01', tlv('00',bin) + tlv('01',accountNo)) + tlv('02','QRIBFTTA'))
  + tlv('53','704') + tlv('54', String(amount)) + tlv('58','VN') + tlv('62', tlv('08', content)) + '6304';
return body + crc16CcittFalse(body);
```

- Chuỗi đối chiếu (đặt nguyên văn trong spec):
  - `REF_LIB` = `00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA53037045405100005802VN62150811Chuyen tien630453E6` (README của `vietnam-qr-pay` 1.6.0, github xuannghia/vietnam-qr-pay, ví dụ ACB 970416).
  - `REF_TCCN1` = `00020101021238540010A00000072701240006970436011001234567890208QRIBFTTA530370454064500005802VN62130809LIC7K2Q9M63043509` (ghép TLV theo bảng 6.5, CRC bằng `binascii.crc_hqx(body, 0xFFFF)` của Python stdlib; cùng cách ghép tái tạo đúng `REF_LIB`). Ghi nguồn cả hai vào Implementation Notes.
- `OrderPaymentService`: `private async pending(rawId, user)` = `findOrderOrThrow` → `status !== PENDING` thì 409 `ORDER_NOT_PENDING` → `settings.get('bank')` thiếu `bin` / `accountNo` thì 409 `BANK_NOT_CONFIGURED`; trả `{ order, bank }`. Tách service riêng thay vì thêm vào `OrdersService` để không đụng constructor và spec của nó.
- Không gom ba đoạn sao chép clipboard có sẵn (`temp-password-modal.tsx`, `customer-create-drawer.tsx`, `public-key-card.tsx`): ngoài phạm vi; `QrModal` có một hàm `copy(value, label)` cục bộ cho ba nút. Gom `blobToDataUrl` vào `api/image.ts` vì giờ có ba người dùng.
- `QrModal({ orderId: string | null, onClose })`: `open={orderId !== null}`, tiêu đề "Mã QR thanh toán". `useOrderPaymentInfo(orderId)` + `useOrderQrImage(orderId)` (key `['orders', id, 'payment-info']`, `['orders', id, 'qr']`). Đang tải: Spin. Lỗi: Alert `apiErrorMessage`. Có dữ liệu: `img` 280×280 alt "Mã VietQR {transferCode}"; danh sách dọc: Ngân hàng · Số tài khoản [Sao chép] · Chủ tài khoản · Số tiền `formatVnd` [Sao chép] (sao chép chữ số `String(amountDue)`) · Nội dung **{transferCode}** [Sao chép]. Nút sao chép có `aria-label` "Sao chép số tài khoản" / "Sao chép số tiền" / "Sao chép nội dung"; thành công `message.success('Đã sao chép …')`, lỗi hoặc không có clipboard thì `message.error`. Footer: `Button href={dataUrl} download={transferCode + '.png'}` "Tải ảnh QR" (tắt khi chưa có ảnh) và "Đóng".
- `customer-create-drawer.tsx`: state `qrOrderId`; trả về Fragment gồm Drawer và `<QrModal orderId={qrOrderId} onClose={() => setQrOrderId(null)} />` (ngoài Drawer vì Drawer `destroyOnHidden`).
- Card Ngân hàng: component `BankQrPreview` dưới các ô, `Form.useWatch('bin')`, `Form.useWatch('accountNo')`, trễ 300 ms (`useEffect` + `setTimeout`) rồi `vietQrPreviewQuerySchema.safeParse`; hợp lệ thì `useVietQrPreview(data)` (key `['vietqr', 'preview', input]`, `staleTime: Infinity`), không thì `null`. Nhãn "Xem trước QR mẫu"; chưa đủ: Text secondary "Chọn ngân hàng và nhập số tài khoản để xem QR mẫu."; có ảnh: `img` 200×200 alt "QR mẫu" + chú thích "QR mẫu {formatVnd(VIETQR_PREVIEW_AMOUNT)}, nội dung {VIETQR_PREVIEW_CONTENT}. Quét thử để kiểm tra người nhận."; lỗi: Text danger `apiErrorMessage`. Sửa docstring `BankCard`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- vietqr banks orders` -- expected: xanh.
- `docker exec license-system-dev-postgres-test-1 psql -U license -d postgres -c 'CREATE DATABASE license_test_s28'` -- expected: tạo DB riêng (lỗi "already exists" thì bỏ qua), vì agent khác có thể đang dùng `license_test`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s28 pnpm --filter api test:e2e -- orders-qr scope-matrix orders settings` -- expected: xanh, ma trận có thêm 9 dòng.
- `pnpm --filter admin test -- qr-modal customers settings` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (máy tải nặng: test admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s28 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- `pnpm --filter api build` -- expected: build được (import `qrcode` CJS).

**Manual checks (if no CLI):**
- Quét QR bằng ít nhất 2 app ngân hàng thật (TCCN 4 của epics): người dùng làm sau, ghi vào Implementation Notes; build không chờ.

## Auto Run Result

- Status: built
- **Tóm tắt:** `VietQrService` tự sinh chuỗi EMVCo NAPAS (CRC-16/CCITT-FALSE) và ảnh PNG 560×560 bằng `qrcode`, không gọi dịch vụ ngoài. API mới: `GET /api/admin/orders/:id/qr.png` và `GET /api/admin/orders/:id/payment-info` (theo phạm vi; 404 → 409 `ORDER_NOT_PENDING` → 409 `BANK_NOT_CONFIGURED`), `GET /api/admin/vietqr/preview.png` (ADMIN, QR mẫu 10.000 ₫ nội dung `QR MAU`). Admin: `QrModal` (ảnh 280px, ngân hàng, số tài khoản, chủ tài khoản, số tiền, nội dung, ba nút sao chép, tải PNG) mở sau khi tạo khách "Chờ thanh toán"; Card Ngân hàng có khối "Xem trước QR mẫu".
- **File thay đổi:**
  - `apps/api/package.json`, `pnpm-lock.yaml`: `qrcode` 1.5.4; dev `@types/qrcode`, `jsqr`, `pngjs`, `@types/pngjs`.
  - `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+spec): mã `BANK_NOT_CONFIGURED`.
  - `packages/shared/src/schemas/settings.ts` (+spec): `vietQrPreviewQuerySchema`, `VIETQR_PREVIEW_AMOUNT`, `VIETQR_PREVIEW_CONTENT`.
  - `packages/shared/src/schemas/orders.ts`: kiểu `OrderPaymentInfo`.
  - `apps/api/src/modules/vietqr/vietqr.service.ts` (+spec), `vietqr.controller.ts`, `dto/vietqr.dto.ts`, `vietqr.module.ts`: sinh chuỗi, PNG, QR mẫu.
  - `apps/api/src/modules/orders/order-payment.service.ts`, `orders.controller.ts`, `orders.module.ts`: hai route QR của đơn.
  - `apps/api/test/orders-qr.e2e-spec.ts`, `test/support/qr-image.ts`, `test/scope-matrix.e2e-spec.ts`: e2e và 9 dòng ma trận phạm vi.
  - `apps/admin/src/api/image.ts` (+test), `api/orders.ts`, `api/settings.ts`: tải ảnh dạng data URL (đọc lại body lỗi), hook QR.
  - `apps/admin/src/components/qr-modal.tsx` (+test): Modal QR.
  - `apps/admin/src/pages/customers/customer-create-drawer.tsx`, `customers-page.test.tsx`: mở Modal QR sau khi tạo khách chờ thanh toán.
  - `apps/admin/src/pages/settings/bank-card.tsx`, `settings-page.test.tsx`: xem trước QR mẫu.
  - `docs/planning/architecture.md`: bảng phiên bản (mục 3), route mới (mục 7.1).
  - Ticket 9, 12 (`story-xac-nhan-a-thu-kich-hoat-gia-han.md`, `story-lich-su-giao-dich-va-danh-sach-on.md`): ghi chú qua `tickets.py note`.
- **Review (lens `quick`, 7 phát hiện, đều `low`):** 4 patch (link tải / ảnh cũ khi tải lại lỗi ở `QrModal`; Drawer chỉ mở QR cho đơn `PENDING`; logic QR mẫu chuyển vào service; bỏ chớp câu hướng dẫn ở Card Ngân hàng); 0 defer; 3 bác bỏ: request ảnh blob không cho interceptor đọc mã 403 (hiếm, đã có từ logo Story 1.9, sửa phải thêm nhánh vào interceptor dùng chung), Modal đổi sang Spin trong lúc đóng (chỉ hình ảnh ≈0,2 s, sửa phải đổi chữ ký hook), TCCN 4 quét app ngân hàng thật (intent giao cho người dùng làm sau build).
- **Follow-up review:** `false` — patch: high 0, medium 0, low 4.
- **Kiểm thử (sau patch):** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 15 file / 398; api 38 suite / 675; admin 29 file / 350; `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_s28 pnpm --filter api test:e2e` xanh 29 suite / 571 (có 16 test `orders-qr` và 9 dòng ma trận mới, không test nào bị skip); `pnpm --filter @license-system/shared build && pnpm --filter api build` xanh. Kiểm tra đột biến: đổi thứ tự trường, init CRC, bỏ `6304` đều làm spec đỏ.
- **Rủi ro còn lại:** chưa quét QR bằng app ngân hàng thật (TCCN 4 của epics, người dùng làm và ghi vào Implementation Notes; epic chưa đóng được tới lúc đó); test vẽ ảnh chậm trong sandbox Jest (~1,5–2 s mỗi ảnh) nên đã nới timeout 30 s; `pnpm --filter api build` chạy riêng cần build shared trước (`dist` của shared cũ); request ảnh blob không kích hoạt xử lý 403 `ACCOUNT_DISABLED` / `MUST_CHANGE_PASSWORD` của interceptor; DB `license_test_s28` còn trong container `postgres-test`.
