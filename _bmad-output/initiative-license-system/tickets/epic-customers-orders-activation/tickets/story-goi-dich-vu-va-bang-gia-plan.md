---
title: 'Story 2.3: Gói dịch vụ và bảng giá'
type: feature
ticket: '3'
created: '2026-12-10'
status: built
baseline_revision: 'dd91b732adcbcf492e0ed42ff37695a23a9e5a6a'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-goi-dich-vu-va-bang-gia.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có module gói: bảng `Plan` đã có trong schema nhưng không có API `/plans`, trang `/plans` vẫn là trang giữ chỗ, nên Admin không quản lý được gói, giá, thứ tự, gói mặc định khi gia hạn, và Story 2.4, 2.6, 2.7 chưa có `GET /plans` để chọn gói.

**Approach:** Thêm `PlansModule` (`GET /plans` cho mọi người đã đăng nhập, STAFF chỉ gói đang bán; `POST`, `PATCH /:id`, `DELETE /:id` xóa mềm, `POST /reorder` chỉ ADMIN), mọi thao tác ghi xếp hàng bằng một advisory lock trong transaction và ghi audit; schema Zod ở `packages/shared`; trang Gói & giá thật với bảng kéo thả (HTML5 drag & drop, không thêm thư viện), Switch "Đang bán", nút đặt mặc định, Drawer tạo / sửa.

## Boundaries & Constraints

**Always:** Gói đã xóa mềm không bao giờ trả về và mọi thao tác trên nó (hoặc id không tồn tại, id sai dạng UUID) là 404 `NOT_FOUND`. Danh sách sắp `sortOrder` tăng, rồi `createdAt`, `id`. Tối đa một gói `isDefaultRenewal = true` mọi lúc, kể cả khi hai request song song. `DELETE` luôn xóa mềm (`deletedAt = clock.now()`), không đổi `isActive`, `isDefaultRenewal`, không chạm `Order`, `Customer.currentPlanId`. Tiền là số nguyên VND. Mỗi thao tác thay đổi dữ liệu ghi đúng một bản ghi audit (`entityType` `Plan`) trong cùng transaction; không đổi gì thì không ghi DB, không ghi audit. Body sai schema → 400 `VALIDATION_ERROR` (pipe toàn cục).

**Never:** Không thêm `GET /renewal-info` hay bảng giá cho phần mềm (Story 3.6). Không thêm khôi phục, xóa vĩnh viễn, route thùng rác (Story 7.1). Không đổi `Customer.currentPlanId` (Story 2.9, 2.11). Không thêm quy tắc cho gói mặc định bị ngừng bán / xóa (Notes của story: phương án (a), giữ cờ). Không đổi schema Prisma, không thêm migration, không thêm index một phần. Không thêm thư viện kéo thả. Không làm phần chọn gói của khách, mã giảm giá, đơn (Story 2.4, 2.6, 2.7).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Đọc theo vai trò | G1 đang bán, G2 ngừng bán, G3 xóa mềm; `GET /plans` | STAFF: `[G1]`; ADMIN: `[G1, G2]` theo `sortOrder` | — |
| STAFF ghi | `POST /plans`, `PATCH /plans/:id`, `DELETE /plans/:id`, `POST /plans/reorder` | dữ liệu không đổi, không có audit | 403 `FORBIDDEN` |
| Tạo | ADMIN `POST` hợp lệ | 201 `PlanItem`, `sortOrder` = max của gói chưa xóa + 1 (0 nếu chưa có), `isActive` mặc định true, `isDefaultRenewal` mặc định false | — |
| Body sai | thiếu tên, giá âm / lẻ, đơn vị lạ, `maxDevices` 0, reorder có id trùng | không ghi DB | 400 `VALIDATION_ERROR` có `fields` |
| Đặt mặc định | G1 mặc định; `PATCH G2 { isDefaultRenewal: true }` | G2 true, G1 false; audit `PLAN_SET_DEFAULT_RENEWAL` before `{ defaultRenewalPlanId: G1 }`, after `{ defaultRenewalPlanId: G2 }` | — |
| Đặt mặc định song song | `PATCH G2` và `PATCH G3` `{ isDefaultRenewal: true }` cùng lúc | đúng một gói true sau khi cả hai xong | — |
| Bật / tắt | `PATCH { isActive: false }` | `PLAN_DEACTIVATE` before `{ isActive: true }` after `{ isActive: false }` | — |
| Không đổi | `PATCH {}` hoặc giá trị như cũ | 200 gói hiện tại, không audit | — |
| Xóa | G1 có đơn; tắt rồi `DELETE G1` | 204; G1 có `deletedAt`, không còn ở `GET`; đơn vẫn `planId = G1`, tên gói, `durationValue`, `durationUnit`, `listPrice` như trước | `DELETE` / `PATCH` lần nữa → 404 |
| Sắp xếp | G1, G2, G3; `POST /reorder { ids: [G3, G1, G2] }` | 200 danh sách mới; `GET` trả G3, G1, G2; audit `PLAN_REORDER` before / after `{ planIds }` | — |
| Sắp xếp lệch | `ids` thiếu, thừa, hoặc có id đã xóa / không tồn tại so với tập gói chưa xóa | không ghi DB | 409 `CONFLICT` |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:153` -- `Plan` đã đủ cột (`durationValue`, `durationUnit`, `price` Int, `maxDevices`, `sortOrder`, `isActive`, `isDefaultRenewal`, `deletedAt`); `Order` chụp lại `durationValue`, `durationUnit`, `listPrice`, `planId` (FK `SET NULL`). Không sửa.
- `apps/api/src/modules/staff/` -- mẫu module: controller mỏng (`@UseGuards(JwtAdminGuard, RolesGuard)`, `@CurrentUser()`), `dto/` re-export schema shared bằng `createZodDto`, service với `changedFields` / `pick` / chọn action theo trường đổi, `$transaction(async (tx) => …)` + `this.audit.log(entry, tx)`, `parseUuid` → 404, `this.clock.now()`. `staff.service.spec.ts` -- mẫu unit với Prisma giả.
- `apps/api/src/common/auth/roles.guard.ts` -- `getAllAndOverride` (method thắng class); không có `@Roles` thì mọi người đã đăng nhập qua. Đặt `@Roles(AdminRole.ADMIN)` trên từng route ghi, không đặt ở class.
- `apps/api/src/modules/admin-auth/refresh-tokens.service.ts:49-54` -- mẫu advisory lock: `` tx.$executeRaw`SELECT pg_advisory_xact_lock(${NS}::int4, …)` `` với hằng số không gian khóa riêng.
- `apps/api/src/common/validation/uuid.ts` (`parseUuid`), `common/errors/app.exception.ts`, `common/time/clock.ts` (`CLOCK`, `now()`), `common/audit/audit.service.ts` (`log(entry, tx)`; `entityId` là string tự do, ví dụ `SETTINGS_UPDATE` dùng tên nhóm).
- `apps/api/src/app.module.ts` -- thêm `PlansModule` vào imports.
- `packages/shared/src/schemas/staff.ts` -- mẫu schema (`trimmedText`, thông điệp tiếng Việt, `.optional()` từng trường cho update); `optionalText` đang là hàm cục bộ ở đây. `schemas/fields.ts` -- trường dùng chung nội bộ. `enums.ts` -- `DurationUnit` đã có. `index.ts` -- export.
- `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- thêm mã + nhãn; spec đang `toEqual` đúng hai `AuditEntityType`, phải cập nhật.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm fixture và dòng; dòng chạy theo thứ tự khai báo trên cùng fixture. `test/support/scope-actors.ts`, `test/support/sales-data.ts` (`createOrder` chưa nhận `planId`), `test/staff.e2e-spec.ts` (mẫu e2e: `createTestApp({ clock })`, `FakeClock`, `apiError`, đọc `prisma.auditLog`). Mỗi file e2e có DB vừa reset.
- `apps/admin/src/api/staff.ts` -- mẫu hàm `http` + hook (`useQuery` key `[KEY, 'list']`, mutation `onSuccess` invalidate `[KEY]`); `api/http.ts` (`http`, baseURL `/api/admin`); `api/query-client.ts`.
- `apps/admin/src/pages/staff/staff-page.tsx`, `staff-form-drawer.tsx` -- mẫu trang (Title + nút chính, `Alert` lỗi, `Skeleton` khi tải, `Empty` có nút, `Switch` với `loading` theo `variables.id`, `Popconfirm` xóa, `App.useApp().message`) và Drawer (`zodRule(shape.x)`, `apiFieldErrors` → `form.setFields`, `destroyOnHidden`). `components/money.tsx` (`Money`). `utils/api-error.ts`, `utils/zod-rule.ts` (cần `z.object` thường để có `.shape`).
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS` thêm `'/plans': PlansPage`; `navigation.ts:33` đã có `/plans` (`adminOnly`), không sửa. `layouts/admin-layout.test.tsx:102` kiểm STAFF mở `/plans` thấy 403: vẫn phải xanh.
- `apps/admin/src/test-utils.tsx` -- `mockApi(handler)`, `apiError`, `renderApp(path, { me: ADMIN_ME })`; `pages/staff/staff-page.test.tsx` mẫu test (switch theo `` `${method} ${url}` ``, `fireEvent`, không có user-event). Không có `@ant-design/icons` trực tiếp trong admin.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/fields.ts`, `schemas/staff.ts` -- chuyển `optionalText` sang `fields.ts` (export nội bộ), `staff.ts` import lại -- dùng chung cho mô tả gói, không thêm bản sao.
- [x] `packages/shared/src/schemas/plans.ts`, `plans.spec.ts`, `index.ts` -- `planCreateSchema`, `planUpdateSchema`, `planReorderSchema`, kiểu input / output, `PlanItem`, hằng số giới hạn theo Design Notes; spec phủ trường hợp hợp lệ, biên, thông điệp, `planUpdateSchema.parse({})` trả `{}`, id trùng của reorder.
- [x] `packages/shared/src/duration.ts`, `duration.spec.ts`, `index.ts` -- `DURATION_UNIT_LABELS` (`ngày`, `tháng`, `năm`) và `formatDuration(value, unit)` → `"3 tháng"` -- cột Thời hạn và Select đơn vị; story đơn dùng lại.
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- thêm `PLAN_CREATE` 'Tạo gói', `PLAN_UPDATE` 'Sửa gói', `PLAN_ACTIVATE` 'Mở bán gói', `PLAN_DEACTIVATE` 'Ngừng bán gói', `PLAN_SET_DEFAULT_RENEWAL` 'Đặt gói mặc định khi gia hạn', `PLAN_REORDER` 'Sắp xếp gói', `PLAN_DELETE` 'Xóa gói'; `AuditEntityType.PLAN: 'Plan'` nhãn 'Gói' -- TCCN 7.
- [x] `apps/api/src/modules/plans/dto/plan.dto.ts`, `plans.controller.ts`, `plans.service.ts`, `plans.module.ts`, `apps/api/src/app.module.ts` -- module theo Design Notes; `GET` không có `@Roles`; `POST /reorder` khai báo trước route `:id`, `@HttpCode(200)`; `DELETE` 204 -- TCCN 1–5, 7.
- [x] `apps/api/src/modules/plans/plans.service.spec.ts` -- unit với Prisma giả: điều kiện `where` theo vai trò; id sai dạng → 404 không gọi Prisma; chọn action theo trường đổi (chỉ `isActive`, chỉ `isDefaultRenewal: true`, nhiều trường, không đổi gì); đặt mặc định gọi lock rồi bỏ cờ gói khác; reorder lệch tập → 409; tạo tính `sortOrder`.
- [x] `apps/api/test/support/sales-data.ts` -- thêm `createPlan(prisma, input)` (mặc định hợp lệ, ghi đè được `name`, `sortOrder`, `isActive`, `isDefaultRenewal`, `deletedAt`, `price`) và `planId?` cho `createOrder`.
- [x] `apps/api/test/plans.e2e-spec.ts` -- mọi dòng I/O Matrix qua HTTP (STAFF ký token như `scope-actors` hoặc `AccessTokenService`); đặt mặc định song song lặp 5 vòng bằng `Promise.all`, mỗi vòng kiểm đúng một gói true; TCCN 4 đọc đơn bằng `prisma.order.findUnique({ include: { plan: true } })`; TCCN 7 đọc qua `GET /api/admin/audit-logs?entityType=Plan` có `before` / `after`.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `plan`, `planToDelete` (tạo trong `beforeAll`); dòng: `GET /plans` 200 / 200 / 200; `POST /plans/reorder` 403 / 403 / 200 với body `(fx) => ({ ids: [fx.planToDelete, fx.plan] })` đặt trước các dòng tạo / xóa gói (ghi chú lý do); `PATCH /plans/:plan` 403 / 403 / 200; `POST /plans` 403 / 403 / 201; `DELETE /plans/:planToDelete` 403 / 403 / 204 -- TCCN 7.
- [x] `apps/admin/src/api/plans.ts` -- `fetchPlans`, `createPlan`, `updatePlan`, `deletePlan`, `reorderPlans` (parse bằng schema shared) và `usePlans`, `useCreatePlan`, `useUpdatePlan`, `useDeletePlan`, `useReorderPlans` (key `'plans'`; reorder cập nhật lạc quan `setQueryData` trong `onMutate`, hoàn lại khi lỗi, invalidate khi xong).
- [x] `apps/admin/src/pages/plans/plans-page.tsx`, `plan-form-drawer.tsx`, `apps/admin/src/router.tsx` -- trang theo Design Notes, đăng ký ở `PAGE_COMPONENTS` -- TCCN 5, 6.
- [x] `apps/admin/src/pages/plans/plans-page.test.tsx` -- mock API có trạng thái: bảng đúng cột và thứ tự API, giá `1.250.000 ₫`, thời hạn `3 tháng`; rỗng (câu dẫn + nút), lỗi (Alert, không có bảng), đang tải (Skeleton); tạo (body JSON đúng, Zod chặn ô trống không gửi POST); sửa (PATCH chỉ trường đổi); Switch gửi `{ isActive: false }`; đặt G2 mặc định → sau khi tải lại G2 có Tag "Mặc định", G1 không; kéo G3 thả lên G1 → `POST /plans/reorder` `{ ids: [G3, G1, G2] }`, bảng hiện G3, G1, G2, render lại app vẫn G3, G1, G2; xóa qua Popconfirm gửi `DELETE`.

**Acceptance Criteria:**
- Given ADMIN trên `/plans`, when tạo gói bằng Drawer, sửa, tắt Switch "Đang bán", bấm đặt mặc định một gói khác, kéo thả đổi thứ tự rồi xóa một gói, then bảng cập nhật sau mỗi thao tác không cần tải lại trang, và `GET /api/admin/audit-logs?entityType=Plan` có đúng một bản ghi cho mỗi thao tác, mỗi bản ghi có `before` hoặc `after` (test e2e `plans` và test trang).
- Given `pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 15 test `/api/admin/plans*` (5 route × 3 vai trò) xanh, STAFF nhận 403 `FORBIDDEN` ở mọi route ghi và 200 ở `GET`.
- Given STAFF đăng nhập vào web admin, when mở `/plans`, then thấy trang 403 và không có request `/plans` nào (test `admin-layout` hiện có vẫn xanh).

## Implementation Notes

- Cài trực tiếp trong phiên, không dùng subagent. Không thêm thư viện.
- Kéo thả: HTML5 drag & drop gốc qua `onRow` của antd `Table` (`draggable`, `dragstart` ghi id và gọi `dataTransfer?.setData('text/plain', id)` cho Firefox, `dragover` `preventDefault` khi đang kéo một dòng của bảng, `drop` → `arrayMove` → `useReorderPlans`). Không dùng `@dnd-kit` (gợi ý trong Notes của story) vì antd 6 không có sẵn, phải thêm ba gói ngoài architecture mục 3, và kéo của dnd-kit khó giả lập trong jsdom; HTML5 gốc đủ cho web admin chạy desktop và test được bằng `fireEvent.dragStart / dragOver / drop`. Kéo bị tắt khi reorder đang chờ (kể cả lúc tải lại danh sách sau khi lưu, vì `onSettled` chờ invalidate).
- Shared:
  - `optionalText` chuyển sang `schemas/fields.ts`, `staff.ts` import lại.
  - `schemas/plans.ts`: số nguyên để trống (`undefined` / `null` của `InputNumber`) báo "Nhập thời hạn." / "Nhập giá." / "Nhập số máy.", sai khoảng hoặc số lẻ báo câu có khoảng (`PLAN_*_MESSAGE`). `planReorderSchema` dùng `z.uuid()` (như `actorId` của nhật ký) rồi `toLowerCase()`, refine trùng sau khi đổi chữ thường. `PlanItem` có thêm `updatedAt`.
  - `duration.ts`: `DURATION_UNIT_LABELS` đóng băng (`Object.freeze`), `formatDuration` dùng dấu cách thường.
- API (`modules/plans`):
  - `update` đọc gói trong `lockPlans` để `before` / `after` đúng khi có request song song. `PATCH` không đổi gì vẫn lấy advisory lock nhưng không ghi DB, không ghi nhật ký.
  - Bỏ cờ mặc định cũ áp cho mọi gói khác, kể cả gói đã xóa mềm, để khôi phục gói ở Story 7.1 không sinh hai gói mặc định. Vì phương án (a), `before.defaultRenewalPlanId` có thể là id của gói đã ngừng bán / xóa mềm còn giữ cờ.
  - `PLAN_SET_DEFAULT_RENEWAL` theo Design Notes ("có thêm"): before `{ isDefaultRenewal: false, defaultRenewalPlanId: G1 }`, after `{ isDefaultRenewal: true, defaultRenewalPlanId: G2 }`; I/O Matrix chỉ ghi phần `defaultRenewalPlanId`. `PATCH { isDefaultRenewal: false }` được phép, ghi `PLAN_UPDATE`, không chạm gói khác.
  - Reorder chỉ `update` các gói có `sortOrder` khác vị trí mới (vòng lặp Prisma trong transaction, không SQL thô). `createdAt` / `updatedAt` của gói theo DB / Prisma; chỉ `deletedAt` theo `CLOCK`.
- Test hỗ trợ: `createPlan` nhận thêm `description`, `durationValue`, `durationUnit`, `maxDevices` ngoài các trường của plan. `plans.e2e-spec` xóa đơn, gói, nhật ký trước mỗi test vì tập gói chưa xóa quyết định kết quả của reorder và danh sách.
- Admin: Drawer sửa không đổi gì thì đóng, không gửi request. Switch và nút "Đặt làm mặc định" dùng hai instance `useUpdatePlan` để loading riêng. Ô Thời hạn: `Space.Compact` + hai `Form.Item noStyle` (lỗi hiện dưới hàng), nhãn "Thời hạn" trỏ vào ô số qua `htmlFor`, Select có `aria-label` "Đơn vị thời hạn". Thêm test `admin-layout` "blocks STAFF from /plans without requesting the plans" cho phần "không có request `/plans`" của TCCN 3.
- Kiểm tra đột biến (đã khôi phục): bỏ `lockPlans` ở `update` thì test e2e đặt mặc định song song đỏ (hai gói mặc định); đặt `/plans` `adminOnly: false` thì test layout mới đỏ.
- Kiểm tra cục bộ (2026-12-10):
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 279 (11 file), api 484, admin 271 (22 file), vn-tz 74, đều xanh.
  - `pnpm --filter api test:e2e`: 24 suite, 372 test xanh; `plans` 30 test; `scope-matrix` 33 test (thêm 15 dòng `/api/admin/plans*`).
- Chưa làm: kiểm thử thủ công kéo thả trên trình duyệt thật (Chrome / Firefox); chỉ có test jsdom.
- Sau review (patch, phiên chính tự sửa vì subagent cài đặt chỉ tiếp tục được bất đồng bộ): `useUpdatePlan`, `useDeletePlan` (`apps/admin/src/api/plans.ts`) tải lại danh sách ở `onSettled` thay cho `onSuccess`, để lỗi 404 / 409 (gói vừa bị xóa ở nơi khác) không để bảng giữ dòng cũ. Thêm test "reloads the list when a plan was already deleted elsewhere (404)" trong `plans-page.test.tsx`; đổi tạm lại `onSuccess` thì test này đỏ.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 2, false 1, maybe-false 0
- findings:
  - `[false]` `[reject]` Kéo thả chưa được thử trên trình duyệt thật, TCCN 5 thiếu bằng chứng ngoài jsdom (`plans-page.tsx` `onRow`) — không có lỗi ở dòng được nêu: `onRow` theo đúng hợp đồng HTML5 drag & drop (`draggable` trên `tr`, `dragover` gọi `preventDefault` khi đang kéo một dòng, `setData` trong `dragstart` cho Firefox, `drop` trên `td` nổi bọt lên `tr`); phát hiện chỉ nêu thiếu kiểm thử thủ công, không nêu hành vi sai. Ghi vào rủi ro còn lại để người dùng thử tay.
  - `[low]` `[reject]` Callback truyền vào `mutate` của `toggle` / `makeDefault` / `remove` dùng chung một instance nên chỉ lần gọi sau cùng nhận thông báo, spinner dòng trước tắt sớm (`plans-page.tsx`) — có thật (TanStack Query v5), nhưng chỉ xảy ra khi bấm hai dòng trong cùng một vòng request; dữ liệu vẫn đúng (hook invalidate, Switch theo dữ liệu server). Sửa cần trạng thái chờ theo từng dòng (thêm phức tạp, không phải sửa trực tiếp); cùng mẫu với trang Nhân viên.
  - `[low]` `[patch]` `useUpdatePlan`, `useDeletePlan` chỉ tải lại danh sách khi thành công, nên 404 (gói đã bị xóa ở nơi khác) để bảng giữ dòng cũ tới khi tải lại trang (`apps/admin/src/api/plans.ts`) — đã sửa: invalidate ở `onSettled`; thêm test 404 tải lại danh sách và dòng biến mất (đỏ khi bỏ bản sửa).

## Design Notes

- Schema (`packages/shared/src/schemas/plans.ts`), `z.object` thường để form dùng `.shape`. Update khai báo lại từng trường với `.optional()`, **không** dùng `.partial()` của create (trường có `.default()` sẽ tự điền và `PATCH {}` thành bật bán lại):
  - `name`: trim, 1–100, "Nhập tên gói." · `description`: `optionalText(trimmedText('Mô tả', 500))`, mặc định `null` · `durationValue`: số nguyên 1–3650 · `durationUnit`: `z.enum(DurationUnit)` · `price`: số nguyên 0–1.000.000.000 (VND, vừa cột Int) · `maxDevices`: số nguyên 1–100, mặc định 1 · `isActive` mặc định true, `isDefaultRenewal` mặc định false (chỉ có trong body API; Drawer không có hai ô này, bảng làm).
  - `planReorderSchema = { ids: uuid[] (1–500, chữ thường) }`, refine không trùng → `fields` `ids`.
- Service: mọi thao tác ghi bắt đầu transaction bằng `lockPlans(tx)` = `pg_advisory_xact_lock(PLAN_LOCK_NS::int4, 0)` (`PLAN_LOCK_NS = 0x504c414e`, "PLAN"). Một khóa cho cả bảng là đủ (ít ghi) và xếp hàng cùng lúc ba bất biến: một gói mặc định (không có index một phần; bỏ cờ cũ rồi đặt cờ mới trong lock), `sortOrder` max + 1, tập id của reorder.
- Chọn action cho `PATCH` theo trường thực sự đổi (mẫu `StaffService.update`): chỉ `isActive` → `PLAN_ACTIVATE` / `PLAN_DEACTIVATE`; chỉ `isDefaultRenewal: true` → `PLAN_SET_DEFAULT_RENEWAL`; còn lại `PLAN_UPDATE` (before / after chỉ trường đổi). Khi thao tác (tạo hoặc sửa) đặt cờ mặc định cho gói P, bản ghi có thêm `before.defaultRenewalPlanId` (id gói mặc định cũ hoặc `null`) và `after.defaultRenewalPlanId = P.id`. `PLAN_CREATE`: `after` là gói vừa tạo. `PLAN_DELETE`: before `{ deletedAt: null }`, after `{ deletedAt }`. `PLAN_REORDER`: `entityId` `'*'`, before / after `{ planIds }`; thứ tự gửi lên giống hiện tại thì không ghi.
- Reorder: trong lock, đọc id gói chưa xóa; tập `ids` khác tập đó (thiếu, thừa, lạ) → 409 `CONFLICT` (dùng mã có sẵn, thông điệp "Dữ liệu bị trùng hoặc đã thay đổi."); khớp thì đặt `sortOrder = index` cho từng gói, trả danh sách ADMIN.
- `GET`: `where = { deletedAt: null, ...(role === ADMIN ? {} : { isActive: true }) }` (fail closed như `CustomerScopeService`: chỉ ADMIN thấy gói ngừng bán), trả `PlanItem[]` không phân trang (như `GET /banks`). Gói không thuộc dữ liệu khách nên không đi qua `CustomerScopeService`.
- Kéo thả: HTML5 drag & drop gốc qua `onRow` của antd `Table` (`draggable`, `onDragStart` ghi id đang kéo và gọi `dataTransfer?.setData('text/plain', id)` cho Firefox, `onDragOver` `preventDefault`, `onDrop` → `arrayMove(from, to)` rồi `useReorderPlans`); cột đầu là ký hiệu `⠿` có `title` "Kéo để đổi thứ tự". Tắt kéo khi reorder đang chờ. Lý do không dùng `@dnd-kit` (gợi ý trong Notes của story): antd 6 không có sẵn, thêm ba gói ngoài architecture mục 3, và kéo của dnd-kit khó giả lập trong jsdom; HTML5 gốc đủ cho web admin chạy desktop và test được bằng `fireEvent.dragStart / dragOver / drop`. Ghi lý do này vào Implementation Notes (thay cho Dev Notes).
- Trang: tiêu đề "Gói & giá", nút "Tạo gói". Cột: kéo, Tên gói (mô tả nhỏ, màu phụ bên dưới), Thời hạn (`formatDuration`), Giá (`Money`, canh phải), Số máy (canh phải), Đang bán (`Switch`, aria-label `Đang bán ${name}`), Mặc định khi gia hạn (Tag "Mặc định" hoặc nút link "Đặt làm mặc định"), Thao tác (Sửa, Xóa trong `Popconfirm` "Xóa gói này? Đơn cũ vẫn giữ gói."). Rỗng: "Chưa có gói nào. Tạo gói đầu tiên" + nút. Drawer: Tên, Mô tả (TextArea), Thời hạn = `InputNumber` + `Select` đơn vị cùng hàng, Giá (`InputNumber` số nguyên, hậu tố ₫), Số máy.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (plans, duration, audit-actions).
- `pnpm --filter api test -- plans` -- expected: xanh.
- `pnpm --filter api test:e2e -- plans scope-matrix` -- expected: xanh (cần Docker `postgres-test`).
- `pnpm --filter admin test -- plans admin-layout navigation` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.

## Auto Run Result

- Status: built
- Tóm tắt: thêm module gói `/api/admin/plans` (`GET` cho mọi người đã đăng nhập, STAFF chỉ thấy gói đang bán; `POST`, `PATCH /:id`, `DELETE /:id` xóa mềm, `POST /reorder` chỉ ADMIN). Mọi thao tác ghi xếp hàng bằng advisory lock `PLAN` trong transaction (tối đa một gói mặc định khi gia hạn kể cả khi song song, `sortOrder` max + 1, tập id của reorder) và ghi đúng một bản ghi audit `PLAN_*`. Có schema Zod dùng chung, `formatDuration`, trang Gói & giá thật (kéo thả HTML5, Switch "Đang bán", "Đặt làm mặc định", Drawer tạo / sửa, xóa có xác nhận) và 15 dòng ma trận phạm vi.
- File đã đổi:
  - `packages/shared/src/schemas/plans.ts`, `plans.spec.ts`: schema tạo / sửa / sắp xếp, `PlanItem`, giới hạn và thông điệp.
  - `packages/shared/src/duration.ts`, `duration.spec.ts`: `DURATION_UNIT_LABELS`, `formatDuration`.
  - `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts`: 7 hành động `PLAN_*`, loại đối tượng `Plan`.
  - `packages/shared/src/schemas/fields.ts`, `schemas/staff.ts`, `index.ts`: `optionalText` dùng chung, export mới.
  - `apps/api/src/modules/plans/` (`plans.controller.ts`, `plans.service.ts`, `plans.module.ts`, `dto/plan.dto.ts`, `plans.service.spec.ts`), `apps/api/src/app.module.ts`: module gói và unit test.
  - `apps/api/test/plans.e2e-spec.ts`: 30 test e2e phủ mọi dòng I/O Matrix (cả đặt mặc định song song 5 vòng, đơn cũ giữ gói sau khi ngừng bán và xóa, nhật ký qua `GET /audit-logs`).
  - `apps/api/test/scope-matrix.e2e-spec.ts`, `test/support/sales-data.ts`: fixture `plan`, `planToDelete`, 5 route × 3 vai trò; `createPlan`, `createOrder` nhận `planId`.
  - `apps/admin/src/api/plans.ts`: hàm gọi API và hook (reorder cập nhật lạc quan, hoàn lại khi lỗi).
  - `apps/admin/src/pages/plans/plans-page.tsx`, `plan-form-drawer.tsx`, `plans-page.test.tsx`, `apps/admin/src/router.tsx`: trang Gói & giá và 13 test.
  - `apps/admin/src/layouts/admin-layout.test.tsx`: STAFF mở `/plans` thấy 403, không có request `/plans`.
- Review (quick, 1 lượt): 3 phát hiện. Patch 1 (low: `useUpdatePlan` / `useDeletePlan` tải lại danh sách cả khi lỗi, thêm test 404). Hoãn 0. Bác bỏ 2: false (kéo thả chưa thử trên trình duyệt thật: code đúng hợp đồng HTML5 drag & drop, phát hiện chỉ nêu thiếu kiểm thử thủ công); low (callback của `mutate` chỉ chạy cho lần gọi sau cùng khi bấm hai dòng trong cùng một vòng request: hiếm, dữ liệu vẫn đúng, sửa cần thêm trạng thái theo dòng).
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 0, low 1.
- Kiểm thử (sau patch): `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 279, api 484, admin 272, `test:vn-tz` 74); `pnpm --filter api test:e2e` xanh 24 suite / 372 test (`plans` 30, `scope-matrix` 33, liệt kê đủ tên route và vai trò khi chạy `--verbose` không có biến môi trường agent). Kiểm thử đột biến: bỏ `lockPlans` ở `update` thì test đặt mặc định song song đỏ; `/plans` `adminOnly: false` thì test layout đỏ; đổi lại `onSuccess` ở `useDeletePlan` thì test 404 đỏ.
- Rủi ro còn lại: kéo thả mới chỉ được kiểm bằng jsdom; nên kéo thử G3 lên đầu bảng trên Chrome và Firefox thật. Câu hỏi mở về gói mặc định bị ngừng bán / xóa mềm vẫn chờ PO / PM (code theo phương án (a): giữ cờ; đặt gói mặc định mới thì bỏ cờ của mọi gói khác, kể cả gói đã xóa mềm). Không thêm thư viện, không sửa `docs/planning/*`.
