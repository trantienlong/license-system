---
title: 'Story 2.10: Dùng thử'
type: feature
ticket: '10'
created: '2026-12-12'
status: built
baseline_revision: '64ecc09aa7e6c9d768c2d69f67df5e9825d07c10'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-dung-thu.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa tạo được khách dùng thử: `customerCreateSchema` từ chối `activation: "TRIAL"`, Drawer Tạo khách không có lựa chọn "Dùng thử {trialDays} ngày" (FR-21c, FR-55, UX 3.4), và nhân viên không có nguồn đọc `trialDays` (`GET /settings/public` chỉ trả `warnDays`, Story 1.9 TCCN 2).

**Approach:** Thêm `TRIAL` vào `CustomerActivation`; `CustomersService.create` nhánh `TRIAL` đặt `isTrial` true và `expiresAt = computeNewExpiry(null, now, license.trialDays, DAY)` trong cùng transaction tạo khách, không tạo đơn, audit `CUSTOMER_CREATE` ghi `activation`. Route chỉ đọc `GET /customers/trial-days` cho mọi người đã đăng nhập; Drawer thêm lựa chọn có nhãn theo route đó. Đơn đầu tiên dùng nguyên `confirmInTx` (Story 2.9: `isTrial` false, cộng nối tiếp, đơn `NEW` vì `firstActivatedAt` null); Tag và bộ lọc đã có từ Story 2.4: chỉ thêm test.

## Boundaries & Constraints

**Always:**
- Hạn thử chỉ bằng `computeNewExpiry(null, now, license.trialDays, DurationUnit.DAY)`, `now` từ `CLOCK`; không đặt `firstActivatedAt`, `currentPlanId` (null). `maxDevices` như cũ (gửi hoặc `license.defaultMaxDevices`).
- Tạo khách thử: mã, insert, audit trong một transaction, số đơn không đổi. Body sai → 400 `VALIDATION_ERROR`, không ghi gì: `TRIAL` + `order` → field `order`; `TRIAL` + `payment` → field `payment`; `TRIAL` + file → field `receiptImage` (nhánh có sẵn, trước khi chạm DB); giá trị lạ → field `activation`.
- Audit `CUSTOMER_CREATE` thêm `after.activation` (`'TRIAL'`, `'PENDING'`, `'ACTIVATE_NOW'` hoặc `null`) cho mọi chế độ; `after` vẫn không có mật khẩu / hash.
- `GET /customers/trial-days` trả đúng `{ trialDays }` từ `settings.get('license')`, không đụng dữ liệu khách; ADMIN và STAFF 200.
- Chuỗi giao diện tiếng Việt; Tag theo `StatusTag` sẵn có.

**Never:**
- Không thêm `trialDays` vào `GET /settings/public`, không sửa module settings (Story 1.9 TCCN 2 "chỉ nhận company và license.warnDays").
- Không sửa `OrdersService.confirmInTx` / `createForCustomer`, `customerStatus`, `customerStatusWhere`, `StatusTag`, schema Prisma, migration, mã lỗi, `audit-actions.ts`.
- Không chặn dùng thử lặp trên một máy (Story 3.2); không thẻ Dashboard (Story 6.2); không đặt hạn / void (Story 2.11); không tab Giao dịch (Story 2.12). Không thêm thư viện. Không chạm `.claude/worktrees/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Tạo khách thử (TCCN 1) | `trialDays` 3; now 08/01/2027 10:00 VN; STAFF A `POST /customers` body hợp lệ + `activation: 'TRIAL'` | 201: `isTrial` true, `expiresAt` `2027-01-11T16:59:59.000Z`, `daysLeft` 3, `status` `TRIAL`, `plan` null, không có khóa `order`; DB `firstActivatedAt` null, `currentPlanId` null; số đơn 0; đúng một audit `CUSTOMER_CREATE` có `customerId`, `after` `{ activation: 'TRIAL', isTrial: true, expiresAt }` | — |
| `trialDays` đã cấu hình | ADMIN `PUT /settings/license` `trialDays` 5; STAFF `GET /customers/trial-days`; STAFF tạo khách thử | `{ trialDays: 5 }`; `expiresAt` `2027-01-13T16:59:59.000Z` | — |
| Body thử sai | `TRIAL` + `order`; `TRIAL` + `payment`; multipart `activation=TRIAL` + `receiptImage`; `activation: 'BOGUS'` | số khách, đơn, audit, file không đổi | 400, field `order` / `payment` / `receiptImage` / `activation` |
| Đơn đầu tiên (TCCN 2) | K1 thử tạo 08/01 (hạn 11/01); K2 thử tạo 02/01 (hạn 05/01); now 09/01; `POST /orders` 1 MONTH cho mỗi khách rồi `POST /orders/:id/confirm` | hai đơn `type` `NEW`; `newExpiresAt` K1 `2027-02-11T16:59:59.000Z`, K2 `2027-02-09T16:59:59.000Z`; `GET /customers/:id`: `isTrial` false, `status` `ACTIVE`, `firstActivatedAt` = now | — |
| Tag thử (TCCN 3) | khách thử còn 3 ngày, `warnDays` 2 | `GET /customers` và `GET /customers/:id`: `status` `TRIAL`, `isTrial` true | — |
| Thử sắp hết hạn (TCCN 4) | khách thử hạn 11/01, now 10/01 (còn 1 ngày), `warnDays` 2 | `status` `EXPIRING_SOON`, `isTrial` true; có trong `?status=EXPIRING_SOON` và `?status=TRIAL`; `counts.EXPIRING_SOON`, `counts.TRIAL` đều tính | — |
| Phạm vi (TCCN 5) | `POST /customers` `TRIAL` mỗi vai trò; `GET /customers/trial-days` mỗi vai trò | 201 ×3; 200 ×3 | — |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/customers.ts` -- `CustomerActivation` (PENDING, ACTIVATE_NOW), `withOrder()`, `customerCreateSchema` + `superRefine` (issue `order` / `payment`), `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE` ('Chưa hỗ trợ…'), `CustomerCreateResult`. Spec `customers.spec.ts:154-187` đang coi `'TRIAL'` là bị từ chối, `:177` so `CustomerActivation` nguyên văn.
- `apps/api/src/modules/customers/customers.service.ts:342` `create` -- kiểm `file && !activateNow` (giữ), đọc `license` ngoài transaction, `tx.customer.create({ data, select })`, audit `after` (`:400`), nhánh `input.order === undefined` trả không `order` (TRIAL đi nhánh này), `toItem(row, this.clock.now(), license.warnDays)`. Đã inject `SettingsService`, `CLOCK`. `computeNewExpiry` ở `common/time/vnTime.ts` (import `DurationUnit` từ shared).
- `apps/api/src/modules/customers/customers.controller.ts` -- không `@Roles`; `@Get(':id')` khai báo sau `@Post()`: route tĩnh mới phải đứng trước `:id`.
- `apps/api/src/modules/customers/customers.service.spec.ts:163` `setup()` -- mock `tx.customer.create` luôn trả `expiresAt: null` (đổi để phản chiếu `args.data.expiresAt`, `args.data.isTrial`); `settings.get` mock `SETTING_DEFAULTS` (`trialDays` 3); test audit `:585`.
- `apps/api/src/modules/orders/orders.service.ts:396` (đơn `NEW` khi `firstActivatedAt` null), `:501-509` (`confirmInTx` đặt `isTrial` false, `firstActivatedAt ?? now`). Chỉ đọc.
- `apps/api/test/customers.e2e-spec.ts:247` -- bảng `cases` có hai dòng `TRIAL` mong lỗi `activation`; mẫu `body()`, `asA()`, `LICENSE_SETTINGS_URL`, `apiError`, `png()`, `listFiles`, `UPLOAD_DIR` = `mkdtemp`. `test/orders-confirm.e2e-spec.ts` -- mẫu tạo đơn + confirm qua HTTP. `test/support/fake-clock.ts` (chỉ `advance`), `support/scope-actors.ts`, `support/create-test-app.ts` (`{ clock }`).
- `apps/api/test/scope-matrix.e2e-spec.ts:83` `ScopeRow`, `:154` ba dòng `POST /customers` (username riêng mỗi vai trò), `:418` tên test `${method} ${path} as ${role} → ${status}`.
- `docs/planning/architecture.md:673` -- dòng "Khách" của bảng 7.1.
- Admin: `apps/admin/src/api/customers.ts` (`CUSTOMERS_KEY`, `createCustomer` gửi JSON khi không `ACTIVATE_NOW`, `useCreateCustomer`), `pages/customers/customer-create-drawer.tsx` (`ACTIVATION_OPTIONS`, `activation` qua `Form.useWatch`, `OrderTermsFields` luôn hiện, `submit`, `onSuccess`: không đơn chờ → `navigate('/customers/:id')`), `pages/customers/renew-modal.tsx:65,178` (`customer.expiresAt === null` quyết định chữ "kích hoạt"), `components/status-tag.tsx` (đã hiện hai Tag khi `EXPIRING_SOON` + `isTrial`). Test: `customers-page.test.tsx` (`customersApi()` switch theo `${method} ${url}`, mặc định 404; fixture `HAI` là thử sắp hết hạn; helper `drawer()`), `customer-detail-page.test.tsx`, `renew-modal.test.tsx:366`, `status-tag.test.tsx` (kiểm màu bằng class `ant-tag-<màu>`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/customers.ts`, `customers.spec.ts` -- theo Design Notes: `TRIAL`, refine, câu `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE`, `CustomerTrialDays`, chú thích; spec: `TRIAL` không `order` / `payment` hợp lệ, `TRIAL` + `order` → issue `order`, `TRIAL` + `payment` → issue `payment`, `'BOGUS'` / `null` / `''` → issue `activation`, `CustomerActivation` có đủ ba giá trị.
- [x] `apps/api/src/modules/customers/customers.service.ts`, `customers.controller.ts` -- nhánh `TRIAL` của `create`, `after.activation`, `trialDays()`, route `GET trial-days` trước `:id` -- TCCN 1, 5.
- [x] `apps/api/src/modules/customers/customers.service.spec.ts` -- mock `create` phản chiếu `expiresAt` / `isTrial`; ca: `TRIAL` ghi `isTrial` true, `expiresAt` đúng theo `trialDays` của settings (thử 3 và 5, now ở ranh giới ngày VN `2027-01-07T17:30:00Z` = 08/01 00:30 VN), không có `firstActivatedAt` / `currentPlanId` trong `data`, không gọi `createForCustomer` / `confirmInTx`, kết quả không có khóa `order`; `TRIAL` + file → 400 `receiptImage` trước khi chạm DB; `after.activation` cho `TRIAL` và không `activation` (`null`); `trialDays()` trả `{ trialDays }`.
- [x] `apps/api/test/customers-trial.e2e-spec.ts` (mới) -- mọi dòng I/O Matrix trừ Phạm vi qua HTTP: `FakeClock` bắt đầu 02/01/2027 10:00 VN rồi `advance`, `TZ=UTC`, `UPLOAD_DIR` = `mkdtemp` (ca multipart), `trialDays` đổi bằng `PUT /api/admin/settings/license`; TCCN 5 đọc `GET /api/admin/audit-logs?entityType=Customer`.
- [x] `apps/api/test/customers.e2e-spec.ts` -- hai dòng `TRIAL` của bảng `cases` đổi thành `TRIAL` + `order` → `order` / `CUSTOMER_ORDER_UNEXPECTED_MESSAGE`, `'BOGUS'` → `activation`; đổi tên test cho đúng.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- `ScopeRow.label?` nối vào tên test (`… [TRIAL] as …`); ba `ScopeRow` `POST /api/admin/customers` `activation: 'TRIAL'`, username `scope.trial.<role>`, 201, label `TRIAL`; `...rows('GET', '/api/admin/customers/trial-days', { staffA: 200, staffB: 200, admin: 200 })` -- TCCN 5 (6 test mới), đặt cạnh các dòng khách (không ở cuối ROWS).
- [x] `docs/planning/architecture.md` -- 7.1 dòng "Khách": thêm `GET /customers/trial-days` (`{ trialDays }`, nhãn "Dùng thử N ngày" của Drawer Tạo khách; `/settings/public` giữ nguyên) và `POST /customers` nhận `activation` `PENDING` / `ACTIVATE_NOW` / `TRIAL`.
- [x] `apps/admin/src/api/customers.ts` -- `fetchTrialDays()`, `useTrialDays()` (key `[CUSTOMERS_KEY, 'trial-days']`).
- [x] `apps/admin/src/pages/customers/customer-create-drawer.tsx` -- lựa chọn thứ ba theo Design Notes; `TRIAL` ẩn `OrderTermsFields` và `PaymentFields`, `submit` gửi `order: undefined, payment: undefined` -- TCCN 1.
- [x] `apps/admin/src/pages/customers/renew-modal.tsx`, `renew-modal.test.tsx` -- chữ "kích hoạt" theo `customer.firstActivatedAt === null` (đơn sẽ là `NEW`, FR-57); test khách thử (`expiresAt` có, `firstActivatedAt` null) thấy "… & kích hoạt".
- [x] `apps/admin/src/pages/customers/customers-page.test.tsx`, `customer-detail-page.test.tsx` -- `customersApi()` thêm `get /customers/trial-days`; các AC bên dưới -- TCCN 1, 3, 4.
- [x] Sau khi xong: ghi vào Implementation Notes; chỉ chạy `tickets.py note` nếu phát hiện việc ticket sau của epic (11, 12, 13) phải làm.

**Acceptance Criteria:**
- Given `GET /customers/trial-days` trả `{ trialDays: 5 }`, when mở Drawer Tạo khách, then phần Kích hoạt có ba lựa chọn "Chờ thanh toán", "Kích hoạt ngay", "Dùng thử 5 ngày"; route lỗi thì lựa chọn thứ ba là "Dùng thử".
- Given Drawer đã nhập đủ ô Thông tin, when chọn "Dùng thử 5 ngày" rồi bấm [Tạo khách], then không còn ô Gói / mã giảm giá / ô đã thu, có đúng một `POST /customers` JSON với `activation: 'TRIAL'`, không có khóa `order`, `payment`; thành công thì Drawer đóng, chuyển tới `/customers/<id mới>`, không gọi `payment-info`.
- Given bảng khách có dòng `status` `TRIAL`, `isTrial` true, `daysLeft` 3 (`warnDays` 2), when trang tải xong, then dòng đó có Tag "Dùng thử" class `ant-tag-blue`; given trang chi tiết của khách đó, then đầu trang có Tag "Dùng thử" class `ant-tag-blue`.
- Given trang chi tiết khách `EXPIRING_SOON`, `isTrial` true, `daysLeft` 1, when tải xong, then đầu trang có Tag "Sắp hết hạn" class `ant-tag-orange` và Tag "Dùng thử" class `ant-tag-blue`.
- Given `TEST_DATABASE_URL=…/license_test_s210 pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 6 test (`POST /api/admin/customers [TRIAL]` ×3 là 201, `GET /api/admin/customers/trial-days` ×3 là 200) xanh.

## Implementation Notes

- Shared: `CustomerActivation.TRIAL`, câu `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE` mới, `CustomerTrialDays`. Refine giữ nguyên (TRIAL + `order` báo `order` nhờ `withOrder`, TRIAL + `payment` báo `payment`).
- API: `create` đọc `now` một lần trước transaction (dùng cho hạn thử và `toItem` của mọi chế độ, thay cho lần đọc `clock.now()` sau transaction); nhánh TRIAL chỉ thêm `isTrial`, `expiresAt` vào `data` của `tx.customer.create` nên các chế độ khác ghi `data` y như cũ. Audit `after.activation` đứng đầu `after`. Route `GET trial-days` khai báo trước `@Get(':id')`.
- Ma trận: `ScopeRow.label?`, tên test thêm ` [TRIAL]`; 6 dòng mới đặt ngay sau ba dòng `POST /customers` của Story 2.4.
- Admin: `useTrialDays()` gọi trong Drawer nên trang Danh sách khách gọi `GET /customers/trial-days` một lần khi tải (Drawer luôn được mount); nhãn sẵn sàng khi mở Drawer. Chọn TRIAL: `OrderTermsFields` bị gỡ (ô Gói / mã giảm giá / dòng tổng biến mất), `submit` gửi `order: undefined, payment: undefined` nên điều khoản đã chọn trước đó không bị gửi (có test). RenewModal nhận `firstActivatedAt` thay cho `expiresAt` (chỉ trang chi tiết dùng, truyền `CustomerDetail`).
- Không thêm thư viện. Không đổi settings, `OrdersService`, `customerStatus`, `StatusTag`, Prisma, mã lỗi, `audit-actions.ts`.
- Kiểm thử: `pnpm --filter @license-system/shared test` xanh (411); `pnpm --filter api test -- customers` xanh (104); e2e `customers-trial customers scope-matrix` trên `license_test_s210` xanh (154, ma trận thêm đúng 6 test, đã liệt kê tên); `pnpm --filter admin test` xanh; `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 411, api 741, admin 389); toàn bộ `pnpm --filter api test:e2e` trên `license_test_s210` xanh (31 file, 639 test). Máy tải cao (load ~8): một lần chạy riêng ma trận bị timeout 30 s ở dòng `GET /api/admin/vietqr/preview.png … as admin` (vẽ PNG, đã biết là chậm trong sandbox Jest), lần chạy khác của cùng file xanh; không liên quan story này.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Drawer gỡ `OrderTermsFields` khi chọn "Dùng thử": mã giảm giá đã áp nằm trong state (`appliedCode`) nên mất, còn ô mã (không có `preserve={false}`, khác ô Gói / thời hạn) vẫn giữ giá trị trong store; quay lại "Chờ thanh toán" / "Kích hoạt ngay" thì báo giá, "Phải trả" và số tiền thực nhận điền sẵn không có giảm giá nhưng `order.discountCode` vẫn được gửi (đơn có giảm giá, "Kích hoạt ngay" ghi `amountReceived` lớn hơn số phải trả) -- đã xác minh ở `order-terms-fields.tsx:73,79,189`. Đã sửa: thêm `preserve={false}` cho ô Mã giảm giá (`order-terms-fields.tsx`, kèm chú thích); thêm test "drops an applied discount code when switching to the trial and back…" ở `customers-page.test.tsx` (đỏ khi bỏ `preserve={false}`, xanh khi có). Sửa trực tiếp trong phiên chính vì subagent cài đặt chỉ tiếp tục được bất đồng bộ.
  - `[low]` `[patch]` Chú thích đầu `customerCreateSchema` (`packages/shared/src/schemas/customers.ts`) và JSDoc `CustomersService.create` vẫn mở bằng "tạo khách chưa kích hoạt (chưa có hạn / chờ thanh toán)", mâu thuẫn với chế độ `TRIAL` có hạn ngay khi tạo -- đã sửa câu mở đầu của cả hai chú thích (chưa kích hoạt chỉ khi không có `activation`).

## Design Notes

- **Shared:** `CustomerActivation = { PENDING, ACTIVATE_NOW, TRIAL }`. Refine giữ nguyên logic (`withOrder` chỉ PENDING / ACTIVATE_NOW nên `TRIAL` + `order` tự báo `order` bằng câu hiện có; `payment` chỉ với ACTIVATE_NOW). `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE` = 'Chọn Chờ thanh toán, Kích hoạt ngay hoặc Dùng thử.' (giữ tên hằng). `export interface CustomerTrialDays { trialDays: number }`.
- **Vì sao route riêng:** `GET /settings/public` "trả đúng" `{ company, license: { warnDays } }` (architecture 7.1, Story 1.9 TCCN 2, spec `settings.service.spec.ts` kiểm `trialDays` không lộ) và `GET /settings/license` chỉ ADMIN; nhân viên cũng tạo khách thử (FR-55). Route `GET /customers/trial-days` trong `CustomersController` (mọi người đã đăng nhập) không đổi hợp đồng Story 1.9 và không chạm file settings mà Epic 3 cũng sửa.
- **`create` nhánh thử** (giữ cấu trúc hiện có, chỉ thêm):

```ts
const trial = input.activation === CustomerActivation.TRIAL;
const now = this.clock.now(); // đọc một lần, dùng cho hạn thử và toItem
// trong tx.customer.create({ data: { ...như cũ,
...(trial ? { isTrial: true, expiresAt: computeNewExpiry(null, now, license.trialDays, DurationUnit.DAY) } : {}),
// } })
// audit after: { ...như cũ, activation: input.activation ?? null }
```

- **`trialDays()`:** `const { trialDays } = await this.settings.get('license'); return { trialDays };` Controller `@Get('trial-days') trialDays(): Promise<CustomerTrialDays>` đặt trước `@Get(':id')`.
- **Drawer:** `const trialDays = useTrialDays().data?.trialDays;` lựa chọn `{ value: TRIAL, label: trialDays === undefined ? 'Dùng thử' : \`Dùng thử ${trialDays} ngày\` }` (dựng trong component); `{activation !== TRIAL && <OrderTermsFields … />}`. `submit`: nhánh `TRIAL` → `{ input: { ...values, order: undefined, payment: undefined } }`. Không thêm khối xem trước hạn (UX 3.4 không có cho dùng thử).
- **Gom code:** không gom; e2e thử ở file riêng vì đồng hồ khác `customers.e2e-spec.ts` (15/12/2026).

## Verification

**Commands:**
- `docker exec license-system-dev-postgres-test-1 psql -U license -d postgres -c 'CREATE DATABASE license_test_s210'` -- expected: tạo DB riêng ("already exists" thì bỏ qua); agent khác có thể đang dùng `license_test`.
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- customers` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s210 pnpm --filter api test:e2e -- customers-trial customers scope-matrix` -- expected: xanh, ma trận thêm 6 test.
- `pnpm --filter admin test -- customers customer-detail renew-modal` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (máy tải nặng: admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s210 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- `git status --short` -- expected: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

## Auto Run Result

Status: built

**Tóm tắt:** Tạo khách dùng thử (`POST /customers` `activation: TRIAL`): `isTrial` true, hạn `computeNewExpiry(null, now, license.trialDays, DAY)` (23:59:59 giờ VN), không đơn, không `firstActivatedAt` / `currentPlanId`; audit `CUSTOMER_CREATE` ghi `after.activation`. Route chỉ đọc `GET /customers/trial-days` (`{ trialDays }`, mọi người đã đăng nhập) cho nhãn "Dùng thử N ngày" của Drawer Tạo khách; `/settings/public` giữ nguyên. Đơn trả phí đầu tiên dùng nguyên luồng xác nhận của Story 2.9 (đơn `NEW`, `isTrial` false, cộng nối tiếp hạn thử). RenewModal nói "kích hoạt" theo `firstActivatedAt` null (khách thử).

**File thay đổi:**
- `packages/shared/src/schemas/customers.ts` (+spec) -- `CustomerActivation.TRIAL`, câu lỗi `activation` mới, `CustomerTrialDays`, chú thích.
- `apps/api/src/modules/customers/customers.service.ts` (+spec), `customers.controller.ts` -- nhánh `TRIAL`, `after.activation`, `trialDays()`, route `GET trial-days`.
- `apps/api/test/customers-trial.e2e-spec.ts` (mới) -- mọi dòng I/O Matrix trừ Phạm vi.
- `apps/api/test/customers.e2e-spec.ts` -- ca `TRIAL` không còn bị từ chối, thêm ca `BOGUS`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `ScopeRow.label`, 6 dòng mới (`POST /customers [TRIAL]` ×3, `GET /customers/trial-days` ×3).
- `docs/planning/architecture.md` -- 7.1 dòng "Khách": `GET /customers/trial-days`, giá trị `activation`.
- `apps/admin/src/api/customers.ts` -- `fetchTrialDays`, `useTrialDays`.
- `apps/admin/src/pages/customers/customer-create-drawer.tsx` -- lựa chọn "Dùng thử N ngày", ẩn ô đơn, không gửi `order` / `payment`.
- `apps/admin/src/pages/customers/order-terms-fields.tsx` -- ô Mã giảm giá `preserve={false}` (sửa sau review).
- `apps/admin/src/pages/customers/renew-modal.tsx` (+test), `customers-page.test.tsx`, `customer-detail-page.test.tsx` -- chữ "kích hoạt" cho khách thử; test Drawer, Tag danh sách / chi tiết.

**Review (quick, 1 lượt):** 2 phát hiện. Đã sửa 2: medium 1 (mã giảm giá đã áp bị mất khi đổi sang "Dùng thử" rồi quay lại nhưng vẫn được gửi: thêm `preserve={false}` + test hồi quy), low 1 (chú thích mở đầu mâu thuẫn với `TRIAL`). Hoãn 0. Bác bỏ 0.

**Đề xuất review tiếp:** `false` -- lượt đầu, patch high 0, medium 1, low 1 (không có `high`, chưa tới hai `medium`).

**Kiểm thử (sau patch, `license_test_s210`):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm -r --workspace-concurrency=1 test` + `pnpm --filter api test:vn-tz`: shared 411, admin 390 / 33 file, api 741 / 40 suite, vn-tz 107, đều xanh.
- `TEST_DATABASE_URL=…/license_test_s210 pnpm --filter api test:e2e`: 31 suite, 639 test xanh (gồm `customers-trial`, ma trận +6 test).
- Test hồi quy mã giảm giá đỏ khi bỏ `preserve={false}`, xanh khi khôi phục (`cmp` giống bản sao).
- `git status`: không có `uploads/`, không chạm `.claude/worktrees/`.

**Rủi ro còn lại:**
- Chưa chạy app thật trên trình duyệt (chỉ jsdom).
- Trang Danh sách khách gọi `GET /customers/trial-days` một lần mỗi lần tải (Drawer luôn mount).
- Máy tải cao: một lần chạy riêng ma trận từng timeout ở dòng `GET /api/admin/vietqr/preview.png` (vẽ PNG, có từ trước), các lần khác xanh.
