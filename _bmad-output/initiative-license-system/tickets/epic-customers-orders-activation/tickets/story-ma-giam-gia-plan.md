---
title: 'Story 2.6: Mã giảm giá'
type: feature
ticket: '6'
created: '2026-12-10'
status: built
baseline_revision: 'e905744dcd38ef5890acfb3e87ea84303317645b'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-ma-giam-gia.md'
warnings: [oversized]
deferred:
  - summary: >-
      docs/planning/architecture.md mục 6.1 còn ghi endOfVnDay "Chỉ dùng cho setExpiry (6.4)", trong khi Story 2.6 dùng nó cho ngày kết thúc mã giảm giá (DiscountCode.endsAt).
    evidence: |-
      DiscountCodesService.endsAtOf() gọi endOfVnDay(date) để đặt endsAt = 23:59:59 giờ VN của ngày chọn (Notes của story, phương án (a)); JSDoc trong apps/api/src/common/time/vnTime.ts đã ghi thêm cách dùng này và nhắc AGENTS.md quy tắc 3, nhưng mã mẫu ở architecture.md:565 vẫn ghi "Chỉ dùng cho setExpiry". Hành vi không sai (không đụng hạn dùng của khách); chỉ tài liệu kiến trúc lệch code. Sửa là chỉnh tài liệu kiến trúc (nguồn quy tắc "làm thế nào" theo AGENTS.md), nên để PO / architect quyết, như mục hoãn 6.1 của Story 2.1 và 6.3 của Story 2.2.
    location: >-
      docs/planning/architecture.md:565; apps/api/src/modules/discount-codes/discount-codes.service.ts (endsAtOf)
    severity: low
---

<intent-contract>

## Intent

**Problem:** Bảng `DiscountCode` đã có (index unique một phần `code` từ Story 1.2) nhưng chưa có API `/discount-codes`, chưa có hàm `calcDiscount`, và trang `/discounts` còn là trang giữ chỗ, nên Admin không quản lý được mã và Story 2.7 (tạo đơn), 2.9 (xác nhận) chưa có cách kiểm tra mã và tính tiền giảm.

**Approach:** Thêm `DiscountCodesModule`: CRUD chỉ ADMIN (`GET`, `POST`, `PATCH /:id`, `DELETE /:id` xóa mềm) có audit, và `POST /discount-codes/validate` cho mọi người đã đăng nhập trả `{ valid, discountAmount, reason? }`; `calcDiscount`, lý do từ chối, schema Zod ở `packages/shared`; trang Mã giảm giá thật (bảng, Switch Bật, Drawer tạo / sửa, xóa có xác nhận).

## Boundaries & Constraints

**Always:** Mã trim rồi đổi chữ hoa trước khi lưu, tìm và so trùng; duy nhất trong mã chưa xóa (pre-check + bắt P2002 → 409 `DISCOUNT_CODE_TAKEN`). Hiệu lực chọn theo ngày (Notes của story, phương án (a)): `startDate` → `startsAt` = 00:00:00 giờ VN, `endDate` → `endsAt` = 23:59:59 giờ VN của ngày đó; mỗi đầu có thể null (không giới hạn). Thời điểm hiện tại lấy từ `CLOCK`. Lý do từ chối trả theo thứ tự cố định `NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `EXHAUSTED`, `PLAN_NOT_APPLICABLE` (lý do đầu tiên đúng). `calcDiscount` dùng số nguyên, làm tròn xuống tới đồng, kết quả trong `[0, listPrice]`. `usedCount` không bao giờ bị ghi bởi tạo, sửa, xóa, validate. Mã đã xóa mềm không trả về và mọi thao tác trên nó (hoặc id không tồn tại / sai dạng UUID) là 404 `NOT_FOUND`. Mỗi thao tác ghi đúng một bản ghi audit (`entityType` `DiscountCode`) trong cùng transaction; không đổi gì thì không ghi DB, không ghi audit. Body sai → 400 `VALIDATION_ERROR` có `fields`.

**Never:** Không chốt mã vào đơn, không `quote` (Story 2.7). Không tăng `usedCount` (Story 2.9), không hoàn lượt (Story 2.11). Không khôi phục / xóa vĩnh viễn / route thùng rác (Story 7.1). Không xuất Excel (Story 6.1). Không làm ô mã giảm giá trong Drawer Tạo khách hay RenewModal (Story 2.7, 2.9). Không đổi schema Prisma, không thêm migration, không thêm thư viện. Không đi qua `CustomerScopeService` (mã không phải dữ liệu khách).

## I/O & Edge-Case Matrix

Giờ VN = UTC+7. Ví dụ ngày `2026-12-01` → `startsAt` `2026-11-30T17:00:00.000Z`; `2026-12-31` → `endsAt` `2026-12-31T16:59:59.000Z`.

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Tạo (TCCN 1) | ADMIN `POST { code: ' giam50 ', type: PERCENT, value: 50, startDate, endDate, maxUses: 10, planIds: [G1] }` | 201 `DiscountCodeItem` `code: 'GIAM50'`, đủ trường, `usedCount: 0`, `isActive: true`; audit `DISCOUNT_CODE_CREATE` có `after` | — |
| STAFF ghi / đọc danh sách | `GET`, `POST`, `PATCH /:id`, `DELETE /:id` | dữ liệu không đổi, không audit | 403 `FORBIDDEN` |
| Trùng (TCCN 2) | `GIAM50` chưa xóa, `CU` đã xóa mềm; tạo `giam50`, rồi `cu`; `PATCH` mã khác thành `giam50` | `cu` → 201 | `giam50` và PATCH → 409 `DISCOUNT_CODE_TAKEN` |
| Giá trị (TCCN 3) | PERCENT 0, PERCENT 101, FIXED 0, số lẻ; PATCH chỉ `value: 101` cho mã PERCENT | PERCENT 1, PERCENT 100, FIXED 1 → 201 | 400 `VALIDATION_ERROR` field `value` |
| Ngày ngược | `endDate < startDate` khi tạo; PATCH chỉ một đầu làm ngược với đầu đã lưu | không ghi DB | 400 field `endDate` |
| Gói lạ | `planIds` có id không tồn tại hoặc gói đã xóa mềm (chỉ kiểm id mới thêm khi PATCH) | không ghi DB | 400 field `planIds` |
| Validate (TCCN 4) | STAFF `POST /validate { code, planId: G1, listPrice: 100000 }` với 7 mã: hợp lệ, không tồn tại, tắt, `startsAt > now`, `endsAt < now`, `usedCount ≥ maxUses`, `planIds: [G2]` | 200 `{ valid: true, discountAmount }`; 6 mã còn lại 200 `{ valid: false, discountAmount: 0, reason }` lần lượt `NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `EXHAUSTED`, `PLAN_NOT_APPLICABLE`; `usedCount` không đổi | body sai → 400 |
| Biên thời gian | `now` = `startsAt`; `now` = `endsAt`; `now` = `endsAt` + 1 ms | hợp lệ; hợp lệ; `EXPIRED` | — |
| Đơn tự nhập (TCCN 5) | M1 `planIds: [G1]`, M2 `planIds: []`; validate không có / `null` `planId` | M1 `PLAN_NOT_APPLICABLE`; M2 hợp lệ | — |
| Tính tiền (TCCN 6) | `calcDiscount(99999, …)` PERCENT 15, FIXED 30000, FIXED 150000; `listPrice` 0 | 14999, 30000, 99999; 0 | — |
| Sửa | `PATCH { value: 20 }`; `PATCH { isActive: false }`; `PATCH {}` hoặc giá trị như cũ | audit `DISCOUNT_CODE_UPDATE` before / after chỉ trường đổi; `DISCOUNT_CODE_DEACTIVATE` (bật lại `…_ACTIVATE`); 200 không audit | — |
| Xóa | `DELETE` rồi `GET`, validate mã đó, `DELETE` lần nữa | 204; không còn trong `GET`; `NOT_FOUND`; audit `DISCOUNT_CODE_DELETE` before `{ deletedAt: null }` after `{ deletedAt }` | lần hai 404 |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:215` -- `DiscountCode` đủ cột (`value` Int, `startsAt`/`endsAt` timestamptz null, `maxUses` null, `usedCount`, `planIds String[] @db.Uuid`, `isActive`, `deletedAt`). Index `DiscountCode_code_active_key` (migration init dòng 453). Không sửa.
- `apps/api/src/modules/plans/` -- mẫu gần nhất: controller (`@UseGuards(JwtAdminGuard, RolesGuard)` ở class, `@Roles(AdminRole.ADMIN)` từng route), `dto/plan.dto.ts` (`createZodDto`), service (`changedFields`, `pick`, `updateAction` theo trường đổi, `$transaction(async (tx) => …)` + `this.audit.log(entry, tx)`, `parseUuid` → 404, `LIVE`, `this.clock.now()`), `plans.service.spec.ts` (Prisma giả). `customers.service.ts:68-74` -- `isUniqueViolation` (P2002) → 409.
- `apps/api/src/modules/settings/settings.service.ts:97` -- `validationError(field, message)` dựng 400 `VALIDATION_ERROR` `{ fields: [{ field, message }] }` khi service tự kiểm.
- `apps/api/src/common/time/vnTime.ts` -- `startOfVnDate(date)` (00:00 VN), `endOfVnDay(date)` (23:59:59.000 VN; JSDoc ghi "chỉ dùng cho setExpiry": sửa JSDoc thêm ngày kết thúc mã giảm giá, không đổi logic). `common/time/clock.ts` (`CLOCK`).
- `apps/api/src/app.module.ts` -- thêm `DiscountCodesModule`.
- `packages/shared/src/enums.ts`, `enums.spec.ts` -- chưa có `DiscountType`; thêm `{ PERCENT, FIXED }` (cùng enum Prisma).
- `packages/shared/src/schemas/plans.ts` -- mẫu schema (`intInRange`, `.optional()` từng trường cho update, không `.partial()`), `PLAN_PRICE_MAX`, `PLAN_PRICE_MESSAGE`. `schemas/audit-logs.ts` -- `isCalendarDate`. `schemas/fields.ts`. `index.ts` -- export.
- `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- thêm `DISCOUNT_CODE_TAKEN`. `audit-actions.ts`, `audit-actions.spec.ts` (spec `toEqual` đúng danh sách `AuditEntityType`).
- `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm fixture + dòng (xem Tasks). `test/support/sales-data.ts` -- thêm `createDiscountCode`. `test/plans.e2e-spec.ts` -- mẫu e2e (`createTestApp({ clock })`, `FakeClock`, `apiError`, đọc audit qua `GET /api/admin/audit-logs?entityType=…`).
- `apps/admin/src/api/plans.ts` -- mẫu hook (`usePlans` dùng lại cho tên gói và ô chọn gói; mutation invalidate ở `onSettled`). `pages/plans/plans-page.tsx`, `plan-form-drawer.tsx`, `plans-page.test.tsx` -- mẫu trang, Drawer (`zodRule(shape.x)`, `apiFieldErrors`), test (`mockApi`, `renderApp` trong `test-utils.tsx`). `pages/audit/audit-page.tsx` -- DatePicker + `format('YYYY-MM-DD')`. `utils/vn-time.ts` (`formatVnDate`, `VN_TZ`), `components/money.tsx`.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS` thêm `'/discounts': DiscountsPage`; `navigation.ts:34` đã có `/discounts` `adminOnly`, không sửa.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts` -- `DiscountType`.
- [x] `packages/shared/src/discount.ts`, `discount.spec.ts`, `index.ts` -- `calcDiscount`, `discountValueIssue`, `DiscountRejectReason` + nhãn, `DISCOUNT_TYPE_LABELS` (Design Notes); spec phủ dòng "Tính tiền" và biên PERCENT 1 / 100, FIXED > giá -- TCCN 6.
- [x] `packages/shared/src/schemas/discount-codes.ts`, `discount-codes.spec.ts`, `index.ts` -- schema tạo / sửa / validate, `DiscountCodeItem`, `DiscountValidateResult`, hằng số; spec phủ chữ hoa, ký tự lạ, giá trị theo loại, ngày ngược, `planIds` trùng, `updateSchema.parse({})` trả `{}` -- TCCN 1, 3.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `audit-actions.ts` (+ spec) -- `DISCOUNT_CODE_TAKEN` "Mã giảm giá đã tồn tại."; `DISCOUNT_CODE_CREATE` 'Tạo mã giảm giá', `_UPDATE` 'Sửa mã giảm giá', `_ACTIVATE` 'Bật mã giảm giá', `_DEACTIVATE` 'Tắt mã giảm giá', `_DELETE` 'Xóa mã giảm giá'; `AuditEntityType.DISCOUNT_CODE: 'DiscountCode'` nhãn 'Mã giảm giá' -- TCCN 8.
- [x] `apps/api/src/modules/discount-codes/discount-rules.ts`, `discount-rules.spec.ts` -- `discountRejection(code | null, planId | null, now)` thuần, export để Story 2.7 dùng lại; spec phủ mọi lý do, thứ tự khi nhiều lý do cùng đúng, biên thời gian, `maxUses` null.
- [x] `apps/api/src/modules/discount-codes/` (`dto/discount-code.dto.ts`, `discount-codes.controller.ts`, `discount-codes.service.ts`, `discount-codes.module.ts`), `apps/api/src/app.module.ts`, `apps/api/src/common/time/vnTime.ts` (JSDoc) -- module theo Design Notes; module export service -- TCCN 1–5, 8.
- [x] `apps/api/src/modules/discount-codes/discount-codes.service.spec.ts` -- unit với Prisma giả: id sai → 404 không gọi Prisma; trùng (pre-check và P2002) → 409; chọn action theo trường đổi; không đổi → không ghi; PATCH merge kiểm giá trị và ngày; `planIds` mới lạ → 400; validate không ghi DB.
- [x] `apps/api/test/support/sales-data.ts` -- `createDiscountCode(prisma, input)` (mặc định `E2E<n>` PERCENT 10, ghi đè mọi cột kể cả `usedCount`, `deletedAt`).
- [x] `apps/api/test/discount-codes.e2e-spec.ts` -- mọi dòng I/O Matrix qua HTTP, `FakeClock` cho thời gian, `TZ=UTC`; TCCN 8 đọc `GET /api/admin/audit-logs?entityType=DiscountCode` (mỗi thao tác tạo, sửa, bật / tắt, xóa đúng một bản ghi có `before` hoặc `after`); kiểm `usedCount` không đổi sau validate / sửa.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `discountCode`, `discountCodeToDelete`; dòng: `GET /discount-codes` 403/403/200; `POST /discount-codes/validate` 200/200/200 body `{ code: <mã fixture>, listPrice: 100000 }`; `PATCH /discount-codes/:discountCode` 403/403/200 `{ value: 20 }`; `POST /discount-codes` 403/403/201; `DELETE /discount-codes/:discountCodeToDelete` 403/403/204 -- TCCN 8.
- [x] `apps/admin/src/api/discount-codes.ts` -- fetch / create / update / delete (parse bằng schema shared) và `useDiscountCodes`, `useCreateDiscountCode`, `useUpdateDiscountCode`, `useDeleteDiscountCode` (key `'discount-codes'`, invalidate ở `onSettled`).
- [x] `apps/admin/src/pages/discounts/discounts-page.tsx`, `discount-form-drawer.tsx`, `apps/admin/src/router.tsx` (+ `utils/vn-time.ts` nếu cần hàm ISO → `Dayjs` giờ VN) -- trang theo Design Notes -- TCCN 7.
- [x] `apps/admin/src/pages/discounts/discounts-page.test.tsx` -- mock API có trạng thái: đủ cột và định dạng (`15%`, `30.000 ₫`, hiệu lực `01/12/2026 – 31/12/2026`, `3 / 10`, `0 / Không giới hạn`, `Mọi gói`, tên gói); rỗng (câu dẫn + nút), lỗi (Alert, không bảng), đang tải (Skeleton); tạo gửi body đã chuẩn hóa (`GIAM50`, ngày `YYYY-MM-DD`), ô trống / PERCENT 101 không gửi POST; sửa gửi PATCH chỉ trường đổi; Switch gửi `{ isActive: false }`; xóa qua Popconfirm gửi `DELETE`; bảng cập nhật sau mỗi thao tác.

**Acceptance Criteria:**
- Given ADMIN trên `/discounts`, when tạo mã bằng Drawer, sửa, tắt rồi bật Switch, xóa, then bảng cập nhật sau mỗi thao tác không cần tải lại trang (test trang), và `GET /api/admin/audit-logs?entityType=DiscountCode` có đúng một bản ghi cho mỗi thao tác kèm trước / sau (test e2e).
- Given `pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 15 test `/api/admin/discount-codes*` (5 route × 3 vai trò) xanh: STAFF 200 ở `validate`, 403 `FORBIDDEN` ở mọi route còn lại.
- Given `pnpm --filter @license-system/shared test`, when chạy, then test `calcDiscount` xanh với các ca của dòng "Tính tiền" (architecture 13: tính giảm giá có unit test).

## Implementation Notes

**Đã làm (theo Tasks, không lệch Design Notes):**

- Shared: `DiscountType` (`enums.ts`); `discount.ts` có `calcDiscount`, `discountValueIssue`, `DiscountRejectReason` (thứ tự khai báo = thứ tự kiểm), `DISCOUNT_REJECT_REASON_LABELS`, `DISCOUNT_TYPE_LABELS`, hằng số `DISCOUNT_PERCENT_MAX` / `DISCOUNT_FIXED_MAX` (= `PLAN_PRICE_MAX`) và thông điệp; `schemas/discount-codes.ts` có `discountCodeCreateSchema`, `discountCodeUpdateSchema`, `discountValidateSchema`, `DiscountCodeItem`, `DiscountValidateResult`, hằng số / thông điệp (kể cả `DISCOUNT_PLAN_UNKNOWN_MESSAGE` cho lỗi 400 `planIds` do server tự kiểm). `DISCOUNT_CODE_TAKEN`, năm `DISCOUNT_CODE_*`, `AuditEntityType.DISCOUNT_CODE` kèm nhãn.
- API: `DiscountCodesModule` (export service), `discountRejection` thuần trong `discount-rules.ts` (nhận thêm `deletedAt` tùy chọn → `NOT_FOUND`), JSDoc `endOfVnDay` ghi thêm ngày kết thúc mã giảm giá. Không đổi schema Prisma, không migration, không thêm thư viện.
- Admin: `api/discount-codes.ts`, trang `/discounts` + Drawer, `router.tsx`; `utils/vn-time.ts` thêm `vnDateString` (ISO → `YYYY-MM-DD` giờ VN) và `vnDay` (ISO → `Dayjs` 00:00 giờ máy của ngày VN, để đặt vào `DatePicker`).
- Test: `discount.spec.ts`, `discount-codes.spec.ts` (shared), `discount-rules.spec.ts`, `discount-codes.service.spec.ts` (unit API), `discount-codes.e2e-spec.ts` (mọi dòng I/O Matrix), 15 dòng mới trong `scope-matrix.e2e-spec.ts`, `discounts-page.test.tsx`; `createDiscountCode` trong `test/support/sales-data.ts`.

**Quyết định nhỏ:**

- `value` của schema chỉ kiểm "là số"; số nguyên và khoảng theo loại do `discountValueIssue` kiểm trong `superRefine` ở cấp object (issue path `value`), nên số lẻ như `12.5` cũng nhận đúng một lỗi với câu theo loại. Refine giữa trường chỉ chạy khi cả hai trường có mặt (Zod 4 bỏ qua khi trường đã sai kiểu); ngày chỉ so khi cả hai là ngày lịch hợp lệ, tránh lỗi `endDate` thừa.
- `PATCH` chỉ kiểm lại `value` theo loại khi `type` hoặc `value` đổi, kiểm thứ tự ngày khi một trong hai ngày đổi, kiểm gói chỉ với id mới thêm, kiểm trùng mã chỉ khi `code` đổi (bỏ qua chính mã đó). Không đổi gì → trả mã hiện tại, không ghi DB, không audit (kiểm trước các bước kiểm gộp).
- Mã trùng khi `create` / `update`: kiểm trước bằng `findFirst({ code, deletedAt: null })` trong transaction, và bắt P2002 từ index unique một phần → 409 (e2e có ca hai request tạo cùng lúc: đúng một 201, một 409, một bản ghi audit).
- Audit `create` ghi `after` là `DiscountCodeItem` vừa tạo; `update` ghi `before` / `after` theo tên cột, `startsAt` / `endsAt` dạng ISO; `remove` ghi `{ deletedAt: null }` → `{ deletedAt }` như `PlansService.remove`.
- `GET /discount-codes` trả mảng (không phân trang), sắp `createdAt` giảm rồi `id` giảm; bảng phân trang phía client (`hideOnSinglePage`).
- Drawer: ô Giá trị và Lượt tối đa không đặt `min` / `max` cho `InputNumber` (antd bỏ qua giá trị ngoài khoảng khi gõ, form sẽ báo "Nhập giá trị giảm." thay vì câu của API); rule Giá trị dùng `discountValueIssue` theo loại đang chọn (`dependencies: ['type']`), rule Ngày kết thúc so ngày lịch (`dependencies: ['startDate']`). Khi sửa chỉ gửi ô đổi (mã so sau chuẩn hóa, gói so như tập, ngày so `YYYY-MM-DD` giờ VN). Gói đã xóa sau khi gắn vào mã hiện nhãn "Gói đã xóa" ở bảng và trong ô chọn gói. Lỗi `DISCOUNT_CODE_TAKEN` hiện dưới ô Mã; lỗi `planIds.N` của API gắn vào ô `planIds`.
- Trang chờ cả `useDiscountCodes` và `usePlans`; lỗi của một trong hai → Alert, không bảng; đang tải → Skeleton.
- E2E `discount-codes`: token ký mới mỗi request theo đồng hồ của app, vì test tua `FakeClock` tới biên hiệu lực (token ký một lần lúc đầu sẽ hết hạn / chưa hiệu lực).

**Kết quả kiểm thử (2026-12-10, worktree, DB e2e `license_test_w2`):**

- `pnpm --filter @license-system/shared test`: 14 file, 354 test xanh (có `calcDiscount` với các ca dòng "Tính tiền").
- `pnpm --filter api test -- discount`: 2 suite, 50 test xanh.
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e -- discount-codes scope-matrix`: 2 suite, 99 test xanh (ma trận thêm 15 test `/api/admin/discount-codes*`).
- `pnpm --filter admin test` (file `discounts-page.test.tsx`): 12 test xanh.
- `pnpm lint && pnpm typecheck && pnpm test`: xanh (shared 354, api 589 + `test:vn-tz` 107, admin 307).
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e`: 26 suite, 469 test xanh.
- Ghi chú: một lần chạy admin khi máy rất tải (load ~16, nhiều agent chạy song song) có test đầu của `settings-page.test.tsx` quá 5 giây (timeout); chạy lại riêng file đó và chạy lại cả `pnpm test` đều xanh. Không liên quan thay đổi của story này.
- Không có kiểm thử thủ công trên trình duyệt (không chạy app dev trong worktree).

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 4 findings — high 0, medium 0, low 4, false 0, maybe-false 0
- findings:
  - `[low]` `[defer]` `endsAtOf()` dùng `endOfVnDay` cho `DiscountCode.endsAt`, trong khi mã mẫu `docs/planning/architecture.md` mục 6.1 (dòng 565) vẫn ghi `endOfVnDay` "Chỉ dùng cho setExpiry (6.4)"; diff chỉ sửa JSDoc trong `vnTime.ts` — có thật: tài liệu kiến trúc lệch code (hành vi đúng phương án (a) ở Notes của story, không đụng hạn dùng của khách). Sửa là chỉnh câu chú thích trong tài liệu kiến trúc, nguồn quy tắc "làm thế nào" (AGENTS.md: thấy mâu thuẫn thì hỏi), nên để PO / architect quyết như các mục hoãn 6.1 của Story 2.1 và 6.3 của Story 2.2; đã ghi `deferred`.
  - `[low]` `[reject]` `GET /discount-codes` trả mảng không phân trang, lệch dạng `{ items, total, page, pageSize }` của architecture mục 7 — có thật nhưng là quyết định đã ghi trong Design Notes (theo tiền lệ `GET /plans` đã qua review của Story 2.3); số mã giảm giá của một doanh nghiệp nhỏ là vài chục tới vài trăm, tải một lần không gây hại thấy được; story và epics không yêu cầu phân trang. Sửa cần thêm schema query, tham số và phân trang server (thêm phức tạp, không phải sửa trực tiếp).
  - `[low]` `[reject]` Khi `GET /plans` lỗi, nút "Tạo mã" vẫn mở Drawer với ô Gói áp dụng rỗng, admin có thể tạo mã `planIds: []` (mọi gói) mà không biết (`discounts-page.tsx`) — có thật nhưng hiếm và dễ thấy: trang đã hiện Alert lỗi, ô chọn gói không có lựa chọn nào nên người muốn giới hạn gói sẽ nhận ra; người không chọn gói vốn muốn mọi gói; sửa mã không tới được vì bảng ẩn khi lỗi. Sửa cần thêm guard / nhánh cho nút và Drawer.
  - `[low]` `[reject]` Lỗi 400 `planIds` (gói vừa bị xóa ở phiên khác) không làm mới cache `['plans']`, ô chọn vẫn hiện tên gói thay vì "Gói đã xóa" (`api/discount-codes.ts`, `discount-form-drawer.tsx`) — có thật nhưng chỉ khi một Admin khác xóa gói đúng lúc đang sửa mã: xóa gói trong cùng trình duyệt đã invalidate `['plans']` (`api/plans.ts`), mở lại trang thì `usePlans` tải lại; thông điệp lỗi đã nói rõ có gói bị xóa. Sửa cần thêm nhánh invalidate theo mã lỗi.

## Design Notes

- Shared `discount.ts` (dùng ở API, Drawer và Story 2.7, 2.9):

```ts
export function calcDiscount(listPrice: number, code: { type: DiscountType; value: number }): number {
  const raw = code.type === DiscountType.PERCENT ? Math.floor((listPrice * code.value) / 100) : code.value;
  return Math.max(0, Math.min(raw, listPrice));
}
// null khi hợp lệ, ngược lại thông điệp: PERCENT số nguyên 1–100, FIXED số nguyên 1–PLAN_PRICE_MAX.
export function discountValueIssue(type: DiscountType, value: number): string | null;
```

- Schema (`z.object` thường để form dùng `.shape`; refine ở cấp object, issue gắn `path`):
  - `code`: string, trim, `toUpperCase()`, 1–30 ký tự, `/^[A-Z0-9_-]+$/` ("Mã chỉ gồm chữ không dấu, số, - và _."). `type`: `z.enum(DiscountType)`. `value`: số nguyên (thông điệp chi tiết do `discountValueIssue` ở refine, path `value`). `startDate`, `endDate`: `isCalendarDate` hoặc null, mặc định null; refine `endDate ≥ startDate` path `endDate` ("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu."). `maxUses`: số nguyên 1–1.000.000.000 hoặc null (không giới hạn), mặc định null. `planIds`: uuid chữ thường, tối đa 500, không trùng (refine), mặc định `[]` (mọi gói). `isActive` mặc định true.
  - Update: từng trường `.optional()`, không default; refine chỉ khi cả hai trường liên quan có mặt. Service kiểm lại trên giá trị đã gộp với bản ghi.
  - Validate: `code` trim + chữ hoa, 1–30 (không áp pattern: mã lạ trả `NOT_FOUND`, không 400); `planId` uuid chữ thường `nullish`; `listPrice` số nguyên 0–`PLAN_PRICE_MAX` (`PLAN_PRICE_MESSAGE`).
  - `DiscountCodeItem`: `id, code, type, value, startsAt | null, endsAt | null` (ISO), `maxUses | null, usedCount, planIds, isActive, createdAt, updatedAt`. `DiscountValidateResult = { valid: true; discountAmount: number } | { valid: false; discountAmount: 0; reason: DiscountRejectReason }`.
- `discountRejection(row, planId, now)`: `row` null (hoặc đã xóa) → `NOT_FOUND`; `!isActive` → `INACTIVE`; `startsAt && now < startsAt` → `NOT_STARTED`; `endsAt && now > endsAt` → `EXPIRED`; `maxUses !== null && usedCount >= maxUses` → `EXHAUSTED`; `planIds.length > 0 && (planId == null || !planIds.includes(planId))` → `PLAN_NOT_APPLICABLE`; còn lại null. Service `validate` = `findFirst({ code, deletedAt: null })` → rule → `calcDiscount`. Không ghi gì.
- Service ghi: `create` (pre-check trùng, kiểm `planIds` tồn tại và chưa xóa, ghi, audit, P2002 → 409); `update` trong transaction mở bằng `SELECT id FROM "DiscountCode" WHERE id = ${id}::uuid AND "deletedAt" IS NULL FOR UPDATE` (`$queryRaw` có tham số; khóa một dòng, thứ tự khóa architecture 6.4 không bị ảnh hưởng) → so trường đổi (ngày so `getTime`, `planIds` so như tập) → kiểm gộp (giá trị theo loại, ngày, `planIds` mới thêm, trùng mã) → `update` chỉ trường đổi (không bao giờ có `usedCount`) → audit. Action: chỉ `isActive` → `_ACTIVATE` / `_DEACTIVATE`, còn lại `_UPDATE`; before / after dùng tên cột (`startsAt`, `endsAt` dạng ISO). `remove` như `PlansService.remove`.
- Danh sách `GET` trả mảng mã chưa xóa, `createdAt` giảm rồi `id` (không phân trang, như `GET /plans`; số mã nhỏ, bảng phân trang phía client).
- Trang: tiêu đề "Mã giảm giá", nút "Tạo mã". Cột: Mã, Loại (`DISCOUNT_TYPE_LABELS`: Phần trăm / Số tiền), Giá trị (`15%` hoặc `Money`), Hiệu lực (`DD/MM/YYYY – DD/MM/YYYY`, `Từ …`, `Đến …`, `Không giới hạn`, theo giờ VN), Đã dùng / Tối đa (`3 / 10`, `0 / Không giới hạn`), Gói áp dụng (`Mọi gói` hoặc tên gói từ `usePlans`, id không còn trong danh sách → "Gói đã xóa"), Bật (`Switch` aria-label `Bật ${code}`), Thao tác (Sửa; Xóa trong `Popconfirm` "Xóa mã này? Đơn đã dùng mã vẫn giữ số tiền đã giảm."). Trang chờ cả hai query; lỗi của một trong hai → Alert. Rỗng: "Chưa có mã giảm giá nào. Tạo mã đầu tiên" + nút. Drawer: Mã, Loại (Radio), Giá trị (`InputNumber`, hậu tố `%` / `₫` theo loại, rule `discountValueIssue` phụ thuộc `type`), Ngày bắt đầu, Ngày kết thúc (`DatePicker` `DD/MM/YYYY`, xóa được), Lượt tối đa (placeholder "Không giới hạn"), Gói áp dụng (`Select` nhiều, placeholder "Mọi gói"). Bật / tắt trên bảng.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (discount, discount-codes, enums, audit-actions, error-codes).
- `pnpm --filter api test -- discount` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e -- discount-codes scope-matrix` -- expected: xanh.
- `pnpm --filter admin test -- discounts` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.

## Auto Run Result

- Status: built
- Tóm tắt: thêm module mã giảm giá `/api/admin/discount-codes`: `GET`, `POST`, `PATCH /:id`, `DELETE /:id` (xóa mềm) chỉ ADMIN, mỗi thao tác ghi đúng một bản ghi audit `DISCOUNT_CODE_*` trong cùng transaction; `POST /validate` cho mọi người đã đăng nhập trả `{ valid, discountAmount, reason? }` theo thứ tự lý do cố định, không ghi gì. Mã lưu chữ hoa, trùng mã chưa xóa → 409 `DISCOUNT_CODE_TAKEN`; hiệu lực theo ngày giờ VN (00:00:00 / 23:59:59); `usedCount` không bao giờ bị ghi. `calcDiscount` (làm tròn xuống, trong `[0, listPrice]`), `discountValueIssue`, lý do từ chối và schema Zod ở `packages/shared`; `discountRejection` thuần và `DiscountCodesService` export để Story 2.7 dùng lại. Trang Mã giảm giá thật (bảng đủ cột UX 3.12, Switch Bật, Drawer tạo / sửa, xóa có xác nhận) và 15 dòng ma trận phạm vi.
- File đã đổi:
  - `packages/shared/src/enums.ts`, `enums.spec.ts`: `DiscountType`.
  - `packages/shared/src/discount.ts`, `discount.spec.ts`: `calcDiscount`, `discountValueIssue`, `DiscountRejectReason` + nhãn, `DISCOUNT_TYPE_LABELS`.
  - `packages/shared/src/schemas/discount-codes.ts`, `discount-codes.spec.ts`: schema tạo / sửa / validate, `DiscountCodeItem`, `DiscountValidateResult`.
  - `packages/shared/src/error-codes.ts`, `error-codes.spec.ts`, `messages.vi.ts`: `DISCOUNT_CODE_TAKEN`.
  - `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts`: 5 hành động `DISCOUNT_CODE_*`, loại đối tượng `DiscountCode`.
  - `packages/shared/src/index.ts`: export mới.
  - `apps/api/src/modules/discount-codes/` (`dto/discount-code.dto.ts`, `discount-codes.controller.ts`, `discount-codes.service.ts`, `discount-codes.module.ts`, `discount-rules.ts`, `discount-rules.spec.ts`, `discount-codes.service.spec.ts`): module và unit test.
  - `apps/api/src/app.module.ts`: đăng ký `DiscountCodesModule`.
  - `apps/api/src/common/time/vnTime.ts`: JSDoc `endOfVnDay` (không đổi logic).
  - `apps/api/test/discount-codes.e2e-spec.ts`: e2e phủ mọi dòng I/O Matrix (kể cả tạo trùng song song, biên thời gian tới mili giây, audit qua `GET /audit-logs`).
  - `apps/api/test/scope-matrix.e2e-spec.ts`, `test/support/sales-data.ts`: fixture `discountCode`, `discountCodeToDelete`, 5 route × 3 vai trò; `createDiscountCode`.
  - `apps/admin/src/api/discount-codes.ts`: hàm gọi API và hook.
  - `apps/admin/src/pages/discounts/discounts-page.tsx`, `discount-form-drawer.tsx`, `discounts-page.test.tsx`, `apps/admin/src/router.tsx`: trang Mã giảm giá và 12 test.
  - `apps/admin/src/utils/vn-time.ts`, `vn-time.test.ts`: `vnDateString`, `vnDay`.
- Review (quick, 1 lượt): 4 phát hiện, đều low. Patch 0. Hoãn 1 (architecture.md 6.1 còn ghi `endOfVnDay` chỉ dùng cho setExpiry). Bác bỏ 3: `GET` không phân trang (quyết định đã ghi, theo tiền lệ `GET /plans`, số mã nhỏ); nút "Tạo mã" vẫn mở khi tải gói lỗi (hiếm, trang đã báo lỗi, ô gói rỗng dễ thấy, sửa cần thêm guard); cache gói không làm mới sau 400 `planIds` (chỉ khi Admin khác xóa gói đúng lúc, thông điệp đã nói rõ, sửa cần thêm nhánh).
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 0, low 0.
- Kiểm thử (phiên chính chạy lại sau khi cài đặt): `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 354, api 589, admin 307, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh 26 suite / 469 test; chạy `--verbose` riêng `discount-codes scope-matrix` (không có biến môi trường agent): 99 test xanh, liệt kê đủ 15 dòng `/api/admin/discount-codes*` (STAFF 200 ở `validate`, 403 ở các route còn lại).
- Rủi ro còn lại: chưa thử trang trên trình duyệt thật (chỉ jsdom). `architecture.md` 6.1 lệch code (đã hoãn). Ô mã giảm giá trong Drawer Tạo khách / RenewModal thuộc Story 2.7, 2.9 (dùng `discountValidateSchema`, `DISCOUNT_REJECT_REASON_LABELS`, `calcDiscount`). Khi gộp với Story 2.5 chạy song song: các file đăng ký chỉ thêm dòng (`audit-actions.ts`, `error-codes.ts`, `messages.vi.ts`, `index.ts`, `app.module.ts`, `router.tsx`, `scope-matrix.e2e-spec.ts`, `sales-data.ts`) có thể xung đột vị trí. Không thêm thư viện, không đổi schema Prisma, không sửa `docs/planning/*`.
