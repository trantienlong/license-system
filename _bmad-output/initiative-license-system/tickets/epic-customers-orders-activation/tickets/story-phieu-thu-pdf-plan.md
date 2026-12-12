---
title: 'Story 2.13: Phiếu thu PDF'
type: feature
ticket: '13'
created: '2026-12-12'
status: built
baseline_revision: 'ef865e4b2d034cf2f345574e494ba170372afa48'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-phieu-thu-pdf.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Đơn đã thu tiền chưa in được phiếu thu (FR-52, C10). Chưa có hàm đọc số tiền bằng chữ (architecture 6.6). Chưa có route `GET /orders/:id/receipt.pdf`.

**Approach:** Thêm `toVietnameseWords` vào `packages/shared/src/money.ts`. Thêm module `receipts/` dựng phiếu thu A5 bằng `pdfmake` 0.2.23, nhúng Roboto (`apps/api/assets/fonts`). Route `GET /orders/:id/receipt.pdf` nằm trong `OrdersController`, theo phạm vi. Đơn `COMPLETED` in bình thường. Đơn `VOIDED` in kèm dấu "ĐÃ HỦY". Đơn khác trả 409 `ORDER_NOT_COMPLETED`. Story này không có giao diện admin.

## Boundaries & Constraints

**Always:**
- Thứ tự kiểm: id sai dạng → 404 trước khi chạm DB. Đơn qua `scope.findOrderOrThrow`: ngoài phạm vi, không tồn tại, khách đã xóa → 404 `NOT_FOUND`. Sau đó trạng thái khác `COMPLETED` / `VOIDED` → 409 `ORDER_NOT_COMPLETED`. Khách đọc qua `scope.customerWhere`.
- Chỉ đọc: không ghi DB, không audit, không đổi `receiptNo`.
- Nội dung phiếu đúng FR-52 và Design Notes. Tiền dùng `formatVnd`, bằng chữ dùng `toVietnameseWords`. Ngày theo giờ VN (`vnDate`), dạng `DD/MM/YYYY`, đúng với `TZ=UTC`.
- Một trang A5 dọc (MediaBox `[0 0 419.53 595.28]`), font Roboto nhúng, không dùng font chuẩn của PDF. Phải vẫn một trang khi mọi trường dài tối đa.
- Chuỗi người dùng nhập chỉ đặt vào node `text`, không bao giờ vào `image` / `svg` / `attachments` (pdfmake 0.2 đọc file local từ chuỗi đường dẫn). Logo chỉ truyền dạng data URL dựng từ byte PNG / JPEG (`detectImageType`). Khác thì bỏ logo.
- Mã lỗi, thông điệp mới thêm vào **cuối** object trong `packages/shared`. Dòng ma trận phạm vi đặt cạnh nhóm đơn, **không** ở cuối `ROWS`. Dòng bảng phiên bản ở architecture mục 3 đặt ngay sau dòng `jsqr` (Story 2.8), không ở cuối bảng: nhánh Epic 3, 5 cũng thêm vào cuối.
- Phiên bản ghim chính xác: `pdfmake` 0.2.23 (dependency), `@types/pdfmake` 0.2.13 và `pdf-parse` 2.4.5 (devDependency của api).

**Never:**
- Nút "Phiếu thu PDF", hook admin, tab Giao dịch (Story 2.12). Gửi phiếu thu qua email (không có trong PRD).
- Không đổi schema Prisma, migration, `confirmInTx`, `void`, `receiptNo`. Không thêm import vào `app.module.ts` (`OrdersModule` import `ReceiptsModule`).
- Không dùng `pdfmake` 0.3.x (kéo `fontkit` 3 chỉ ESM, Jest CJS không nạp được). Không đặt ký tự `→` trong PDF (Roboto không có glyph).
- Không chạm `.claude/worktrees/`. Không commit file trong `uploads/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Đơn hoàn tất (TCCN 1, 2) | FakeClock 08/01/2027 12:00 VN. Công ty: tên, địa chỉ, điện thoại, zalo (qua `PUT /settings/company`). Khách "Nguyễn Văn B" `KH000123` của A, hạn 10/01/2027. Gói "1 tháng" 500.000 ₫, mã giảm 50.000 ₫. A tạo đơn rồi xác nhận qua API: 450.000, `BANK_TRANSFER`. A gọi `GET /orders/:id/receipt.pdf` | 200 `application/pdf`, `Content-Disposition` `inline; filename="PT-202701-0001.pdf"`, một trang A5. Chữ trích ra có: tên, địa chỉ, điện thoại, zalo công ty; `PT-202701-0001`; `Nguyễn Văn B (KH000123)`; `1 tháng`; `Từ 10/01/2027 đến 10/02/2027`; `500.000 ₫`; `50.000 ₫`; `450.000 ₫`; `Bốn trăm năm mươi nghìn đồng`; `Chuyển khoản`; "Nhân viên A"; `08/01/2027`. Có `/FontFile2` và `Roboto`, không có `/BaseFont /Helvetica` / `Times` / `Courier` | — |
| Đơn đã void (TCCN 3) | đơn trên, ADMIN `POST /orders/:id/void {reason:'Nhập nhầm'}` | 200 PDF, vẫn `PT-202701-0001`, chữ có `ĐÃ HỦY` và `Nhập nhầm`. PDF ở dòng trên không có `ĐÃ HỦY` | — |
| Chưa hoàn tất (FR-52) | đơn `PENDING`, đơn `CANCELLED` (hủy qua API) | không ghi gì | 409 `ORDER_NOT_COMPLETED`, message tiếng Việt |
| Phạm vi (TCCN 6) | B gọi đơn của A; B và ADMIN gọi uuid không tồn tại; id `abc` | ADMIN và A nhận 200 | B (đơn của A) và uuid lạ: 404 thân giống hệt nhau; `abc`: 404 |
| Khách hết hạn / tự nhập | khách hết hạn 01/01, xác nhận 08/01 đơn tự nhập 3 tháng (`planId` null) | `3 tháng`; `Từ 08/01/2027 đến 08/04/2027` | — |
| Công ty trống, logo | cấu hình công ty mặc định (rỗng); có logo PNG | vẫn 200, không có dòng trống hay nhãn treo ("Điện thoại:" không giá trị). Có logo thì ảnh nằm đầu phiếu (`/Subtype /Image` có trong PDF) | — |

</intent-contract>

## Code Map

- `packages/shared/src/money.ts`, `money.spec.ts` (Vitest) -- `formatVnd` (mẫu kiểm tra, `RangeError`). Thêm `toVietnameseWords` cạnh đó (`index.ts` đã export `./money`). `duration.ts` có `formatDuration(3,'MONTH')` → `3 tháng`. `schemas/orders.ts:51` có `PAYMENT_METHOD_LABELS`. `error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`: thêm ở cuối, sau `VOID_NOT_LATEST`.
- `apps/api/src/modules/orders/orders.controller.ts` -- mẫu route ảnh `qrPng` (`@Res({ passthrough: true })`, `StreamableFile`, `Cache-Control: no-store`). `orders.module.ts`: imports `SettingsModule`, `FilesModule`.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `findOrderOrThrow(user, rawId)` (parseUuid + `orderWhere`, trả `Order` đủ cột), `customerWhere`.
- `apps/api/src/modules/settings/settings.service.ts` -- `get('company')` trả `{ name, address, phone, zalo, logoKey }` (mặc định chuỗi rỗng, `logoKey` null). `readCompanyLogo()` trả `{ data, contentType }` hoặc ném 404 `AppException`. `SettingsModule` export `SettingsService`.
- `apps/api/src/modules/files/image-type.ts` -- `detectImageType` (png / jpeg / webp / null).
- `apps/api/src/common/time/vnTime.ts` -- `vnDate(d)` → `YYYY-MM-DD` giờ VN. Api chưa có hàm hiện `DD/MM/YYYY`.
- `apps/api/prisma/schema.prisma` `Order`: `receiptNo`, `paidAt`, `paymentMethod`, `amountReceived`, `listPrice`, `discountAmount`, `amountDue`, `planId`, `durationValue`, `durationUnit`, `prevExpiresAt`, `newExpiresAt`, `confirmedById`, `voidedAt`, `voidReason`, `status`. `confirmedById` không có relation, đọc `adminUser.findUnique` (cả người đã xóa). Gói đọc `plan.findUnique` ở mọi trạng thái.
- `apps/api/tsconfig.build.json` -- `rootDir: src`, nên `dist/modules/receipts` và `src/modules/receipts` đều cách `apps/api` ba cấp. Dùng `resolve(__dirname, '../../../assets/fonts')`, không cần khai báo assets cho `nest-cli`. Story 7.3 đã ghi image api chép `apps/api/assets/fonts`.
- Test api -- tiền lệ spec unit import `../../../test/support/qr-image` (`vietqr.service.spec.ts`). `test/support/sales-data.ts`: `createCustomer({ code, fullName, ownerId, expiresAt, firstActivatedAt })`, `createPlan({ name, price, durationValue, durationUnit })`, `createDiscountCode({ code, type, value })`, `createOrder` (COMPLETED mặc định `amountReceived = amountDue`, chưa nhận `paymentMethod` / `confirmedById` / `paidAt` khác null). `support/scope-actors.ts` (staffA "Nhân viên A"). Mẫu e2e có FakeClock, tạo + xác nhận + void qua HTTP: `test/admin-tools.e2e-spec.ts`, `test/orders-confirm.e2e-spec.ts`. `test/scope-matrix.e2e-spec.ts`: `Fixtures`, `rows()`, nhóm "Hủy giao dịch (Story 2.11)".
- Thư viện đã thử trong scratchpad (2026-12-12). `pdfmake` 0.2.23 chạy được trong Jest. API: `new PdfPrinter(fonts).createPdfKitDocument(doc)` trả stream pdfkit, gọi `.end()`. `pdf-parse` 2.4.5 **không** chạy trong Jest: pdfjs fake worker gọi `import()` động. Nó chạy được trong tiến trình Node riêng: `new PDFParse({ data }).getText()` → `{ text }`, `getInfo()` → `{ total }`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/money.ts`, `money.spec.ts` -- `toVietnameseWords` theo Design Notes. Spec có mọi vector ở Design Notes, `it.each` RangeError cho -1, 1.5, NaN, Infinity, `MAX_SAFE_INTEGER + 1` -- TCCN 2.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- thêm cuối `ORDER_NOT_COMPLETED`: 'Đơn chưa hoàn tất nên chưa in được phiếu thu.' (409). Comment "Phiếu thu (Story 2.13, 409)". Spec kiểm câu.
- [x] `apps/api/package.json`, `pnpm-lock.yaml` -- `pnpm --filter api add --save-exact pdfmake@0.2.23` và `pnpm --filter api add -D --save-exact @types/pdfmake@0.2.13 pdf-parse@2.4.5`. Nếu pnpm báo build script bị bỏ qua cho gói mới thì ghi vào Implementation Notes, không sửa `pnpm-workspace.yaml` trừ khi cài lỗi.
- [x] `apps/api/assets/fonts/Roboto-Regular.ttf`, `Roboto-Medium.ttf`, `OFL.txt` -- Roboto 3.016 (OFL 1.1). Chép từ `/private/tmp/claude-501/s/848949623874/scratchpad/spike/node_modules/pdfmake/fonts/Roboto/`. Nếu đã mất thì `npm pack pdfmake@0.3.16` trong scratchpad, lấy `package/fonts/Roboto/`. SHA-256 phải là Regular `a6ec0ffaad7339c18c90c6a9728465e9003ae725a8769401af356a8afe523690`, Medium `71f5e045584ffccfe28e89abc8b4d91841c824c9c9a8379009ef6711f22b462d`. `OFL.txt` lấy từ `/private/tmp/claude-501/s/848949623874/scratchpad/dl/OFL.txt`, nếu mất thì tải `https://raw.githubusercontent.com/googlefonts/roboto-classic/main/OFL.txt`.
- [x] `apps/api/src/modules/receipts/receipt-pdf.ts` -- `RECEIPT_FONT_DIR`, `ReceiptPdfRenderer` (`@Injectable`, một `PdfPrinter`, font `Roboto` normal / italics = Regular, bold / bolditalics = Medium), `render(doc): Promise<Buffer>` gom stream, `error` → reject.
- [x] `apps/api/src/modules/receipts/receipt-document.ts` -- hàm thuần `receiptView(input)` → `ReceiptView` (chuỗi đã định dạng) và `receiptDocument(view, logoDataUrl | null)` → `TDocumentDefinitions` theo Design Notes.
- [x] `apps/api/src/modules/receipts/receipts.service.ts`, `receipts.module.ts` -- `ReceiptsService.receiptPdf(rawId, user)` → `{ fileName, pdf }` theo Design Notes. Module imports `SettingsModule`, providers `ReceiptsService`, `ReceiptPdfRenderer`, export `ReceiptsService`.
- [x] `apps/api/src/modules/orders/orders.controller.ts`, `orders.module.ts` -- `@Get(':id/receipt.pdf')` theo mẫu `qrPng`, `StreamableFile(pdf, { type: 'application/pdf', length, disposition: \`inline; filename="${fileName}"\` })`, `Cache-Control: no-store`. Không có `@Roles`. Module import `ReceiptsModule`.
- [x] `apps/api/test/support/pdf-text.ts`, `pdf-text-child.mjs` -- `readPdf(pdf: Buffer): { text: string; pages: number }`: `execFileSync(process.execPath, [child], { input: pdf })`. Child đọc stdin bằng `pdf-parse`, in JSON. `text` đã gộp khoảng trắng (`/\s+/g` → `' '`, gồm NBSP). Thêm `pdfBody` (parser supertest gom byte thành `Buffer`: `.buffer(true).parse(pdfBody)`).
- [x] `apps/api/src/modules/receipts/receipt-document.spec.ts` -- `receiptView`: các luật "từ" ở Design Notes (prev sau paidAt; prev null; prev trước paidAt; ranh giới ngày VN `paidAt` `2027-01-07T17:30:00Z` → `08/01/2027`); gói null → `3 tháng`; công ty rỗng bỏ dòng; đơn VOIDED có `voided`. `receiptDocument` + `ReceiptPdfRenderer` render thật rồi `readPdf`: một trang; MediaBox A5; font nhúng; chữ có dấu khớp nguyên văn; `ĐÃ HỦY` chỉ khi void; mọi trường dài tối đa vẫn 1 trang (tên công ty 200, địa chỉ 500, zalo 100, tên khách, tên gói, tên người thu theo max của schema shared, lý do void 500).
- [x] `apps/api/src/modules/receipts/receipts.service.spec.ts` -- Prisma / scope / settings giả. PENDING / CANCELLED → 409 và không đọc khách, công ty. Khách không thấy → 404. `logoKey` null không gọi `readCompanyLogo`. Logo `readCompanyLogo` ném 404 hoặc byte không phải PNG / JPEG → không có logo, vẫn trả PDF. `fileName` = `${receiptNo}.pdf`.
- [x] `apps/api/test/receipts.e2e-spec.ts` -- mọi dòng I/O Matrix qua HTTP (FakeClock, `TZ=UTC`, `UPLOAD_DIR` = `mkdtemp` như `orders-confirm.e2e-spec.ts` cho dòng logo: `POST /settings/company/logo`). Đơn tạo, xác nhận, hủy, void đều qua API. Đếm `AuditLog` trước / sau GET: không đổi.
- [x] `apps/api/test/support/sales-data.ts` -- `createOrder` nhận thêm `paymentMethod?`, `confirmedById?` (mặc định null như cũ).
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `orderCompletedA` (COMPLETED của `customerA`, `receiptNo` `PT-203001-0001`, `paidAt`, `paymentMethod`, `confirmedById` = staffA). Thêm `...rows('GET', '/api/admin/orders/:orderCompletedA/receipt.pdf', { staffA: 200, staffB: 404, admin: 200 })` ngay sau nhóm "Hủy giao dịch (Story 2.11)" -- TCCN 6 (3 test mới).
- [x] `docs/planning/architecture.md` -- mục 3: một dòng bảng phiên bản sau dòng `jsqr` (`pdfmake` 0.2.23 kèm lý do không dùng 0.3.16; `@types/pdfmake` 0.2.13; `pdf-parse` 2.4.5 devDependency, ngoài danh sách: trích chữ PDF trong test, chạy ở tiến trình Node riêng). Mục 4: `toVietnameseWords` ở `packages/shared/src/money.ts`. Mục 6.6: font Roboto 3.016 OFL, cách đọc nhóm rỗng (1.000.005), luật ngày "từ". Mục 7.1: chú thích dòng `receipt.pdf` (đơn `COMPLETED` / `VOIDED` kèm "ĐÃ HỦY", khác 409 `ORDER_NOT_COMPLETED`, `application/pdf` A5 inline).
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation 12 "<note>"` (route `GET /orders/:id/receipt.pdf` cần header Bearer nên admin tải bằng axios `responseType: 'blob'` rồi mở / lưu, không dùng `<a href>`; nút chỉ cho `COMPLETED` / `VOIDED`; 409 `ORDER_NOT_COMPLETED`; tên file `PT-….pdf`). Ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given `pnpm --filter @license-system/shared test -- money`, when chạy, then mọi vector của TCCN 2 và Design Notes xanh, giá trị sai ném `RangeError`.
- Given `TEST_DATABASE_URL=…/license_test_s213 pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 3 test `receipt.pdf` xanh, STAFF B nhận 404 `NOT_FOUND`.
- Given bản build (`pnpm --filter @license-system/shared build && pnpm --filter api build`), when chạy `node -e` dựng `ReceiptPdfRenderer` từ `dist/modules/receipts/receipt-pdf.js` và render một tài liệu có chữ "Phiếu thu", then ra Buffer bắt đầu bằng `%PDF-`, tức đường dẫn font đúng ở `dist`.

## Implementation Notes

- Cài đặt: `pdfmake` 0.2.23 (dependency), `@types/pdfmake` 0.2.13, `pdf-parse` 2.4.5 (devDependency), ghim chính xác. pnpm không báo build script bị bỏ qua cho gói mới; `pnpm-workspace.yaml` giữ nguyên. Lockfile chỉ thêm dòng.
- Font: chép `Roboto-Regular.ttf`, `Roboto-Medium.ttf` từ spike scratchpad, SHA-256 khớp plan (Regular `a6ec0ffa…3690`, Medium `71f5e045…462d`); `OFL.txt` từ `scratchpad/dl/OFL.txt`.
- `pdf-parse` (ngoài architecture mục 3): trích chữ PDF trong test, chạy ở tiến trình Node riêng (`test/support/pdf-text-child.mjs`) vì pdfjs nạp worker bằng `import()` động. Đã ghi vào bảng phiên bản.
- Bố cục: theo Design Notes ban đầu (lề 28, chữ 10, dòng công ty 9, tiêu đề 16, bảng `noBorders` `[92, '*']`) ca mọi trường dài tối đa tràn sang trang 2 (đo được đáy nội dung ở 746–780 pt, giới hạn 567 pt). Đã giảm như Design Notes cho phép: lề 20, chữ 9, tên công ty 9 đậm, dòng công ty / dòng ĐÃ HỦY / chú thích ký 8, tiêu đề 14, bảng không viền tự định nghĩa (đệm dọc 1 pt, cột nhãn 76), khoảng ký 20 pt. Ca dài tối đa bằng chữ HOA có dấu (rộng nhất còn thực tế) còn dư ~17 pt; chữ thường dư ~47 pt. Không dùng `maxPagesNumber`.
- Dòng ĐÃ HỦY là một node `text` dạng mảng inline: "ĐÃ HỦY ngày …. " đậm, "Lý do: …" thường (chỉ node `text`, không đổi chữ trích ra).
- `ReceiptView` có thêm `collector` (tên người thu cho khối ký, null thì để trống).
- `ReceiptPdfRenderer.render` đổi lỗi ném ra thành `Error` (pdfmake 0.2 ném chuỗi khi ảnh hỏng, ví dụ `Invalid image: …`).
- Thêm ngoài plan: logo đúng magic bytes nhưng hỏng (tải lên chỉ kiểm magic bytes) làm pdfmake ném lỗi, nên mọi phiếu thu sẽ 500. `ReceiptsService` bắt lỗi khi dựng có logo, ghi `warn` và dựng lại không có logo; lỗi khi không có logo vẫn ném tiếp. Có unit test và e2e.
- Sửa sau review: logo PNG có cấu trúc chunk đúng nhưng dữ liệu IDAT hỏng (đa số logo RGBA / xám có alpha / interlaced / palette + tRNS) qua được `detectImageType`; pdfkit (png-js) giải nén nó bất đồng bộ và ném lỗi trong callback của zlib, lỗi không bắt được làm sập cả tiến trình API (đã tái hiện: Z_DATA_ERROR). `ReceiptsService.logoDataUrl` giờ giải mã thử PNG bằng `PNG.sync.read`, lỗi thì bỏ logo. `pngjs` 7.0.0 chuyển từ devDependencies sang dependencies của api (`@types/pngjs` vẫn là devDependency); đã ghi vào dòng pdfmake của bảng phiên bản. Test: unit (PNG RGBA IDAT hỏng → không logo, chỉ dựng một lần) và e2e (tải logo IDAT hỏng lên, phiếu vẫn 200 không có `/Subtype /Image`, request sau vẫn được phục vụ). Helper `test/support/png-images.ts` (`rgbaPng`, `corruptIdatPng`).
- Sửa sau review: chuỗi người dùng nhập có thể chứa `\n` (schema shared chỉ trim; lý do nhập từ TextArea), pdfmake 0.2 coi mỗi `\n` là xuống dòng bắt buộc nên phiếu có thể tràn nhiều trang. `receiptView` gộp mọi khoảng trắng (`/\s+/g` → `' '`, rồi trim) ở tên, địa chỉ, điện thoại, Zalo công ty, tên và mã khách, tên gói, tên người thu, lý do hủy. Thêm test: mọi trường dài tối đa toàn `\n` vẫn một trang (không gộp thì ra 16 trang).
- Lỗi khác 404 khi đọc logo (ví dụ lỗi I/O) không bị nuốt: ném tiếp (500), đúng Design Notes "(AppException → null)".
- e2e đọc phản hồi bằng `.buffer(true).parse(pdfBody)`; lỗi JSON của route được đọc lại bằng `JSON.parse` của Buffer.
- Ghi chú cho Story 2.12 đã thêm bằng `tickets.py note … 12` (vào `## Notes` của `story-lich-su-giao-dich-va-danh-sach-on.md`).
- Kiểm thử tay đã làm: dựng 3 phiếu mẫu (thường có logo, đã hủy, dài tối đa) từ bản build `dist`, đổi sang PNG bằng `sips` và xem: chữ có dấu, ₫, dấu chìm ĐÃ HỦY, bố cục một trang đúng. Chưa làm: mở bằng hai trình xem PDF (Chrome, Preview) và in thử A5 (Notes của story, người dùng làm sau).

- Sửa sau review lượt 2 (follow-up): `PNG.sync.read` chưa đủ chặn logo làm sập tiến trình. Đã tái hiện ba loại PNG pngjs nhận nhưng png-js trong pdfkit ném lỗi trong callback zlib: luồng zlib của IDAT thiếu Adler-32, dữ liệu deflate hỏng mà CRC đúng (pngjs 7 trên Node 24 bỏ qua lỗi zlib và trả byte chưa khởi tạo), PNG interlace rộng ≤ 4 px hợp lệ. `ReceiptsService` giờ dùng `normalizedPng`: chặn ảnh quá 2048 × 2048 điểm ảnh (đọc ở IHDR, trước khi giải mã), giải nén thử luồng IDAT bằng `zlib.inflateSync` của Node (`maxOutputLength` = 9 byte mỗi điểm ảnh), giải mã bằng `pngjs` rồi viết lại thành RGB 8 bit không interlace, alpha trộn lên nền trắng. pdfkit nhúng thẳng loại PNG này (nhánh `finalize()`, không giải nén bất đồng bộ). JPEG giữ nguyên byte. Logo PNG bị bỏ thì ghi `warn`.
- Kiểm thêm ở scratchpad: PNG 16 bit RGBA, bảng màu + tRNS, xám + alpha, RGB + tRNS, luồng zlib hợp lệ nhưng thiếu dòng đều qua đường mới và pdfmake dựng được; phần thiếu dòng ra điểm ảnh 0, không phải byte bộ nhớ. Logo RGBA có vùng trong suốt và bán trong suốt dựng thành PDF, đổi sang PNG bằng `sips` và xem: nền trắng, màu trộn đúng.
- Test lượt 2: `test/support/png-images.ts` thêm `crashingPngs` (hai loại CRC đúng), `tinyInterlacedPng`, `blackBitmapPng`, `pngHeader`; sửa chú thích `corruptIdatPng` (CRC sai nên pngjs từ chối ngay ở bước CRC). Unit: logo PNG được viết lại thành RGB không interlace (cả ảnh interlace 4 × 1), biên 2048 × 2048 nhận, 2048 × 2048 + 1024 điểm ảnh bỏ, các loại hỏng bỏ logo và chỉ dựng một lần. E2E: tải lên từng loại hỏng, phiếu 200 không ảnh và request sau vẫn được phục vụ; ảnh interlace 4 × 1 in được logo. Chạy e2e mới với code cũ: Jest treo ở ca đầu tiên (tiến trình test hỏng vì lỗi không bắt được), đã dừng.
- Sửa sau review lượt 2: `oneLine` gộp cả U+0085 (NEL), ký tự không thuộc `\s` nhưng linebreak của pdfmake coi là ngắt dòng bắt buộc (250 lần `X\u0085` ra 7 trang). Test: ca dài tối đa chạy với `\n` và U+0085, ca gộp khoảng trắng có U+0085.

## Plan Change Log

- Design Notes `receiptDocument`: thông số khung trang và cỡ chữ đổi như Implementation Notes (lề 20, chữ 9, …) vì ca dài tối đa tràn trang; đây là nhánh "Nếu ca dài tối đa ra 2 trang" của chính Design Notes.
- Thêm dựng lại không có logo khi ảnh logo hỏng (không có trong plan).
- Sau review: giải mã thử logo PNG bằng `pngjs` (chuyển sang dependencies) trước khi nhúng; gộp khoảng trắng ở mọi chuỗi người dùng nhập trong `receiptView`.

- Sau review lượt 2: logo PNG không chỉ giải mã thử mà được viết lại thành RGB 8 bit không interlace trên nền trắng sau khi qua giới hạn 2048 × 2048 điểm ảnh và `zlib.inflateSync`; `oneLine` gộp thêm U+0085. Architecture mục 3 (dòng pdfmake) và 6.6 đã sửa theo.

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 3 findings — high 1, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[high]` `[patch]` Logo PNG có cấu trúc chunk nguyên vẹn nhưng dữ liệu IDAT hỏng (RGBA, xám + alpha, interlace, bảng màu + tRNS) qua được `detectImageType`. Sau đó png-js trong pdfkit giải nén bất đồng bộ và ném lỗi trong callback zlib, nên cả tiến trình API sập ở mỗi lần gọi `GET /orders/:id/receipt.pdf`. Đã tái hiện: PNG RGBA 8×8, IDAT toàn `0xff`, Node thoát với `Z_DATA_ERROR`. Đã sửa: `ReceiptsService.logoDataUrl` giải mã thử bằng `PNG.sync.read` (`pngjs` 7.0.0 chuyển sang dependencies), lỗi thì in không logo. Có unit test, và e2e `corruptIdatPng()` trả 200 không ảnh, request sau vẫn 200.
  - `[low]` `[patch]` Chuỗi người dùng nhập có `\n` (shared chỉ trim, lý do nhập bằng TextArea). pdfmake coi mỗi `\n` là xuống dòng bắt buộc, nên phiếu tràn nhiều trang, trái "một trang khi mọi trường dài tối đa". Đã sửa: `oneLine` (`/\s+/g` → `' '`, trim) cho mọi chuỗi người dùng nhập trong `receiptView`. Test dài tối đa toàn `'X\n'` ra 1 trang; bỏ `oneLine` thì ra 16 trang.
  - `[low]` `[reject]` `toVietnameseWords` đọc số từ 10^12 có nhóm tỷ khác 0 thành "… nghìn tỷ … tỷ" (1.500.000.000.000 → "Một nghìn tỷ năm trăm tỷ đồng"), test `MAX_SAFE_INTEGER` khóa cách đọc đó. Lỗi có thật, nhưng không ai gặp khi dùng: phiếu thu chặn số tiền ở `PLAN_PRICE_MAX` = 1 tỷ, và hàm chưa có nơi gọi nào khác. Sửa phải đổi cách gắn "tỷ" theo khối 9 chữ số mà Design Notes đã chốt, không chỉ sửa một chỗ.

### 2026-12-12 — Review pass (follow-up)
- verdicts: 3 findings — high 1, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[high]` `[patch]` Bản sửa lượt 1 (`decodesAsPng` bằng `PNG.sync.read`) chưa chặn hết: luồng zlib của IDAT thiếu Adler-32, dữ liệu deflate hỏng mà CRC đúng (pngjs 7 trên Node 24 nuốt lỗi zlib), PNG interlace rộng ≤ 4 px hợp lệ đều qua pngjs rồi làm png-js trong pdfkit ném lỗi trong callback zlib, sập tiến trình API; test cũ dùng `corruptIdatPng` CRC sai nên không chạm bước giải nén. Đã tái hiện cả ba (Node thoát với `unexpected end of file`, `invalid block type`, `Invalid filter algorithm: 200`). Đã sửa: `normalizedPng` kiểm `zlib.inflateSync` của Node, giải mã bằng pngjs rồi viết lại thành RGB 8 bit không interlace trên nền trắng, pdfkit nhúng thẳng không giải nén. Unit + e2e cho từng loại; e2e mới treo khi chạy với code cũ.
  - `[medium]` `[patch]` Mỗi lần in phiếu giải mã trọn logo PNG đồng bộ, không giới hạn số điểm ảnh: PNG xám 1 bit 8000 × 8000 chỉ 7,8 KB (qua giới hạn 1 MB) làm mỗi request chặn event loop 3 giây và cấp 256 MB. Đã tái hiện. Đã sửa: bỏ logo PNG quá 2048 × 2048 điểm ảnh, đọc ở IHDR trước khi giải mã, kèm `maxOutputLength` cho bước giải nén thử. Logo trong giới hạn vẫn giải mã mỗi request (khoảng 0,3 giây ở 2048 × 2048), chấp nhận cho thao tác in phiếu.
  - `[low]` `[patch]` `oneLine` dùng `/\s+/g`, không gộp U+0085 (NEL) mà linebreak của pdfmake coi là ngắt dòng bắt buộc, nên trường dài tối đa chứa NEL làm phiếu tràn trang. Đã tái hiện: 250 lần `X\u0085` ra 7 trang, dấu cách ra 1 trang. Sửa trực tiếp: regex `/[\s\u0085]+/g`; test ca dài tối đa với U+0085.

## Design Notes

- **`toVietnameseWords(amount)`**: `!Number.isSafeInteger(amount) || amount < 0` → `RangeError`. 0 → `Không đồng`. Chia nhóm 3 chữ số từ phải sang, đơn vị `['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']`. Bỏ qua nhóm bằng 0. Nhóm đầu (cao nhất) đọc không có số 0 đứng đầu. Mọi nhóm sau đọc đủ hàng trăm, kể cả "không trăm" (phương án (a) ở Notes). Hàng chục / đơn vị:
  - chục 0, đơn vị > 0: "lẻ X" khi có hàng trăm đã đọc, ngược lại chỉ "X".
  - chục 1: "mười", "mười một", "mười bốn", "mười lăm".
  - chục ≥ 2: "X mươi", "mốt" (1), "tư" (4), "lăm" (5).
  - Dùng "lẻ" (không "linh"), "nghìn" (không "ngàn").
  - Viết hoa chữ đầu, thêm " đồng".

  Vector: 0 `Không đồng` · 1 `Một đồng` · 10 `Mười đồng` · 11 `Mười một đồng` · 14 `Mười bốn đồng` · 15 `Mười lăm đồng` · 20 `Hai mươi đồng` · 21 `Hai mươi mốt đồng` · 24 `Hai mươi tư đồng` · 25 `Hai mươi lăm đồng` · 101 `Một trăm lẻ một đồng` · 104 `Một trăm lẻ bốn đồng` · 105 `Một trăm lẻ năm đồng` · 110 `Một trăm mười đồng` · 1.001 `Một nghìn không trăm lẻ một đồng` · 1.010 `Một nghìn không trăm mười đồng` · 450.000 `Bốn trăm năm mươi nghìn đồng` · 1.000.000 `Một triệu đồng` · 1.000.005 `Một triệu không trăm lẻ năm đồng` · 1.005.000 `Một triệu không trăm lẻ năm nghìn đồng` · 2.500.000 `Hai triệu năm trăm nghìn đồng` · 1.000.000.000 `Một tỷ đồng` · 1.234.567.891 `Một tỷ hai trăm ba mươi tư triệu năm trăm sáu mươi bảy nghìn tám trăm chín mươi mốt đồng` · 1.000.000.000.000 `Một nghìn tỷ đồng`.
- **`receiptPdf(rawId, user)`**:

```ts
const order = await this.scope.findOrderOrThrow(user, rawId);
if (order.status !== COMPLETED && order.status !== VOIDED) throw 409 ORDER_NOT_COMPLETED;
const [customer, plan, confirmer, company] = await Promise.all([
  prisma.customer.findFirst({ where: scope.customerWhere(user, { id: order.customerId }), select: { code, fullName } }), // null → 404
  order.planId ? prisma.plan.findUnique({ where: { id }, select: { name } }) : null,
  order.confirmedById ? prisma.adminUser.findUnique({ where: { id }, select: { fullName } }) : null,
  settings.get('company'),
]);
const logo = company.logoKey ? await readCompanyLogo() (AppException → null) : null; // chỉ giữ khi detectImageType(data) là png/jpeg → `data:${type};base64,…`
return { fileName: `${order.receiptNo ?? order.transferCode}.pdf`, pdf: await renderer.render(receiptDocument(receiptView({...}), logoUrl)) };
```

- **`ReceiptView`** (chuỗi đã định dạng; `d(x)` = `vnDate(x)` đổi thành `DD/MM/YYYY`; null → `—`):
  - `company`: `{ name, lines }`. `lines` lấy theo thứ tự `address`, `Điện thoại: {phone}`, `Zalo: {zalo}`, chỉ giữ dòng có giá trị.
  - `receiptNo`.
  - `rows`: `[nhãn, giá trị][]` theo đúng thứ tự:
    - Khách hàng `{fullName} ({code})`
    - Gói `{plan.name ?? formatDuration(durationValue, durationUnit)}`
    - Thời hạn áp dụng `Từ {d(from)} đến {d(newExpiresAt)}`
    - Giá `formatVnd(listPrice)`
    - Giảm giá `formatVnd(discountAmount)`
    - Thực thu `formatVnd(received)`
    - Bằng chữ `toVietnameseWords(received)`
    - Phương thức `PAYMENT_METHOD_LABELS[paymentMethod]`
    - Người thu `confirmer.fullName`
    - Ngày thu `d(paidAt)`
  - `received` = `amountReceived ?? amountDue` (đơn hoàn tất luôn có `amountReceived`).
  - `from` = `prevExpiresAt` khi `prevExpiresAt !== null && (paidAt === null || prevExpiresAt > paidAt)`, ngược lại `paidAt`. Đây là phương án (a) ở Notes.
  - `voided`: `{ date: d(voidedAt), reason }` khi `VOIDED`, ngược lại null.
- **`receiptDocument`**:
  - Khung trang: `pageSize: 'A5'`, `pageMargins: [28, 28, 28, 28]`, `defaultStyle: { font: 'Roboto', fontSize: 10 }`, `info: { title: 'Phiếu thu {receiptNo}' }`.
  - Đầu phiếu: `columns` gồm logo (`image: 'logo'`, `fit: [56, 56]`, `images: { logo: dataUrl }`) khi có, và khối công ty (tên đậm, các `lines` cỡ 9).
  - Tiêu đề: `PHIẾU THU` đậm cỡ 16, canh giữa. Dưới là `Số: {receiptNo}`.
  - Bảng `rows`: `layout: 'noBorders'`, `widths: [92, '*']`, nhãn màu xám.
  - Khối ký: hai cột "Người nộp tiền" / "Người thu tiền", dòng phụ "(Ký, ghi rõ họ tên)", tên người thu dưới cột phải.
  - Khi `voided`: `watermark: { text: 'ĐÃ HỦY', color: '#cf1322', opacity: 0.2, bold: true }` và một dòng đỏ dưới tiêu đề `ĐÃ HỦY ngày {date}. Lý do: {reason}`.
  - Nếu ca dài tối đa ra 2 trang: giảm cỡ chữ / lề, chữ không nhỏ hơn 8. Không dùng `maxPagesNumber`, vì nó cắt mất nội dung mà không báo.
- **Gom code:** không gom với `qrPng` (khác service, chỉ ba dòng header). Hàm `DD/MM/YYYY` đặt trong `receipt-document.ts`, vì api chưa có nơi dùng thứ hai.

## Verification

**Commands:**
- `docker exec license-system-dev-postgres-test-1 psql -U license -d postgres -c 'CREATE DATABASE license_test_s213'` -- expected: tạo DB riêng ("already exists" thì bỏ qua). Agent khác dùng `license_test`.
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- receipts receipt-document orders` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s213 pnpm --filter api test:e2e -- receipts scope-matrix orders-confirm admin-tools` -- expected: xanh, ma trận thêm 3 test.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh. Nếu admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s213 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build`, rồi kiểm render từ `dist` (AC 3) -- expected: build được, ra `%PDF-`.
- `git status --short` -- expected: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

## Auto Run Result

Status: built

**Tóm tắt:** Phiếu thu PDF A5 tiếng Việt có dấu cho đơn hoàn tất (`GET /orders/:id/receipt.pdf`, theo phạm vi, chỉ đọc). Nội dung theo FR-52, có số tiền bằng chữ (`toVietnameseWords` ở shared). Đơn `VOIDED` in kèm dấu "ĐÃ HỦY" và lý do, giữ số phiếu cũ. Đơn `PENDING` / `CANCELLED` trả 409 `ORDER_NOT_COMPLETED`. Phiếu dựng bằng `pdfmake` 0.2.23 với Roboto nhúng (`apps/api/assets/fonts`, OFL). Logo JPEG giữ nguyên byte; logo PNG tối đa 2048 × 2048 điểm ảnh, giải nén thử bằng zlib của Node rồi viết lại thành RGB không interlace trên nền trắng, nên pdfkit không giải nén bất đồng bộ; logo hỏng hoặc quá lớn thì in không logo.

**File thay đổi (cả story):**
- `packages/shared/src/money.ts` (+spec): `toVietnameseWords`.
- `packages/shared/src/{error-codes,messages.vi}.ts` (+spec): `ORDER_NOT_COMPLETED`.
- `apps/api/src/modules/receipts/` (mới): `ReceiptsService` (kèm `normalizedPng`), `receiptView` / `receiptDocument`, `ReceiptPdfRenderer`, module, 2 spec.
- `apps/api/src/modules/orders/{orders.controller,orders.module}.ts`: route `receipt.pdf`, import `ReceiptsModule`.
- `apps/api/assets/fonts/`: Roboto Regular, Medium, `OFL.txt`.
- `apps/api/package.json`, `pnpm-lock.yaml`: thêm `pdfmake` 0.2.23; `pngjs` chuyển sang dependencies; dev: `@types/pdfmake` 0.2.13, `pdf-parse` 2.4.5.
- `apps/api/test/receipts.e2e-spec.ts` (mới); `scope-matrix.e2e-spec.ts` (+3 dòng); `support/{pdf-text.ts,pdf-text-child.mjs,png-images.ts}` (mới); `support/sales-data.ts`.
- `docs/planning/architecture.md`: mục 3 (bảng phiên bản), 4, 6.6, 7.1.
- Ticket 12: ghi chú bàn giao (tải PDF bằng blob, nút cho `COMPLETED` / `VOIDED`).

**Lượt này (review follow-up) sửa:** `receipts.service.ts` (`normalizedPng`, `idatStream`, giới hạn điểm ảnh), `receipt-document.ts` (`oneLine` gộp U+0085), hai spec unit, `receipts.e2e-spec.ts`, `test/support/png-images.ts`, `architecture.md` mục 3 và 6.6.

**Review:**
- Lượt 1 (quick): 3 phát hiện. Sửa 2 (high: logo PNG IDAT hỏng làm sập API; low: xuống dòng làm tràn trang). Bác bỏ 1 (low): `toVietnameseWords` đọc sai số từ 10^12; phiếu thu không chạm tới vì số tiền chặn ở 1 tỷ.
- Lượt 2 (quick, follow-up): 3 phát hiện, sửa cả 3 (high 1, medium 1, low 1), hoãn 0, bác bỏ 0.
  - high: ba loại PNG qua được `PNG.sync.read` vẫn làm sập tiến trình qua png-js của pdfkit;
  - medium: giải mã logo PNG không giới hạn điểm ảnh ở mỗi request (7,8 KB → 256 MB, 3 giây);
  - low: U+0085 không được gộp, phiếu tràn trang.

**Đề xuất review tiếp:** `false`. Lượt follow-up này có sửa 1 high, nhưng không còn rủi ro chưa kiểm nào gọi tên được. Đường sập (pdfkit giải nén PNG bất đồng bộ) đã bị bỏ hẳn: PNG nhúng vào luôn là RGB 8 bit, không interlace, không tRNS, và pdfkit đi thẳng tới `finalize()` (đã đọc mã pdfkit). Ba loại gây sập, PNG 16 bit, bảng màu + tRNS, xám + alpha, RGB + tRNS và luồng thiếu dòng đều đã chạy thử. Logo trộn alpha đã xem bằng mắt. Đã sửa: high 1, medium 1, low 1.

**Kiểm thử (sau sửa lượt 2):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: shared 455, admin 401, api 827, `test:vn-tz` 107; xanh ngay lần đầu, không cần chạy lại từng gói.
- `pnpm --filter api test:e2e` trên `license_test_s213`: 33 suite, 681 test xanh. Nhóm `receipts scope-matrix orders-confirm admin-tools`: 190 test xanh.
- E2E logo mới chạy với `receipts.service.ts` cũ: treo ở ca đầu tiên, đã dừng. Test bắt được lỗi cũ.
- Build shared + api được. Render từ `dist` ra `%PDF-`.
- `git status`: không có `uploads/`, không chạm `.claude/worktrees/`.

**Rủi ro còn lại:**
- Chưa mở bằng hai trình xem PDF và chưa in thử tờ A5 (Notes của story, người dùng làm sau). Phiếu mẫu đã đổi sang PNG và xem ở scratchpad.
- Bố cục nhỏ hơn Design Notes ban đầu (chữ 9, lề 20) để ca dài tối đa vừa một trang.
- Logo PNG lớn hơn 2048 × 2048 điểm ảnh không được in (chỉ ghi `warn` ở log server). Trang Cấu hình không báo điều này.
