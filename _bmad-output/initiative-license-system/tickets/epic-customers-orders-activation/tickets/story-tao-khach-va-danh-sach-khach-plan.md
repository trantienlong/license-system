---
title: 'Story 2.4: Tạo khách và danh sách khách'
type: feature
ticket: '4'
created: '2026-12-10'
status: built
baseline_revision: '059a5aa24e7365de0f2bfa53af8636326695dd3c'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-tao-khach-va-danh-sach-khach.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có module khách: không có `POST/GET /api/admin/customers`, trang `/customers` vẫn là trang giữ chỗ, nên nhân viên và Admin chưa tạo được khách chưa kích hoạt, chưa xem được danh sách khách trong phạm vi với trạng thái, số ngày còn lại và số đếm thẻ lọc do server tính.

**Approach:** Thêm `CustomersModule`: `POST /customers` tạo khách chưa kích hoạt (mã từ `customer_code_seq`, trường `activation` tùy chọn chưa nhận giá trị nào), `GET /customers` tìm / lọc / sắp xếp / phân trang kèm `counts` theo phạm vi; mọi truy vấn qua `CustomerScopeService.customerWhere`; lọc trạng thái bằng điều kiện Prisma tương đương `customerStatus()`. Schema Zod ở `packages/shared`; trang Danh sách khách và Drawer Tạo khách phần Thông tin.

## Boundaries & Constraints

**Always:** Truy vấn danh sách và số đếm dùng `scope.customerWhere(user, extra)`, bộ lọc chỉ đi qua `extra` (không trải kết quả rồi thêm `AND`). STAFF: `ownerId` của query bị bỏ qua; dòng không có khóa `createdBy`, `owner` (không có khóa, không phải `null`). `status` và `daysLeft` của dòng tính bằng `customerStatus()` / `daysLeft()` với `clock.now()` và `warnDays` của `SettingsService.get('license')`; lọc trạng thái và số đếm bằng điều kiện SQL tương đương (Design Notes), không lọc trong bộ nhớ, và cho cùng kết quả với `customerStatus()`. Số đếm chỉ theo phạm vi (Notes phương án (a)), không áp bộ lọc nào khác. Username trim + chữ thường, duy nhất trong khách chưa xóa (kiểm tra trước, P2002 lúc insert) → 409 `USERNAME_TAKEN`. Mật khẩu băm bằng `hashPassword` (Argon2id). Khách mới: `createdById = ownerId = người gọi`, `expiresAt`, `firstActivatedAt`, `currentPlanId` null, `isTrial` false, `maxDevices` = giá trị gửi hoặc `license.defaultMaxDevices`. Lấy mã, insert và một bản ghi audit `CUSTOMER_CREATE` (`entityType` `Customer`, `entityId` = `customerId` = id khách, `after` không có mật khẩu / hash) trong một transaction. Body / query sai → 400 `VALIDATION_ERROR`, không ghi DB.

**Never:** Không nhận giá trị `activation` nào, không tạo đơn, không đặt hạn (Story 2.7 `PENDING`, 2.9 `ACTIVATE_NOW`, 2.10 `TRIAL`). Không `GET/PATCH/DELETE /customers/:id`, khóa, reset mật khẩu, menu ⋯, route admin `/customers/:id` (Story 2.5); không chuyển người phụ trách, chọn nhiều dòng (2.11); không nút Gia hạn (2.9); không Xuất Excel / `format=xlsx` (6.1). Không đổi `GET /settings/public`, schema Prisma, migration, `docs/planning/*`; không đổi route `/staff*` và số khách trang Nhân viên; không thêm thư viện.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Tạo | STAFF A, chưa có khách; body đủ trường, `username` `Khach.Mot`, không `activation` | 201 dòng: `code` `KH000001`, `username` `khach.mot`, `status` `PENDING_PAYMENT`, `expiresAt` / `daysLeft` null, không có `createdBy` / `owner`; DB `createdById = ownerId = A`, `passwordHash` bắt đầu `$argon2id$`; khách kế tiếp `KH000002` | — |
| Số máy mặc định | không gửi `maxDevices` (hoặc `null`), Setting `license.defaultMaxDevices` = 3 | `maxDevices` 3 | — |
| Username trùng | `khach.mot` chưa xóa, `binh` đã xóa mềm; tạo `KHACH.MOT` rồi `binh` | lần 1 không thêm khách; lần 2 201 | 409 `USERNAME_TAKEN` |
| `activation` | không gửi; rồi `"PENDING"`, `"ACTIVATE_NOW"`, `"TRIAL"` | lần đầu 201; ba lần sau lỗi ở field `activation`, số khách không đổi | 400 `VALIDATION_ERROR` |
| Body sai | thiếu họ tên, username có dấu cách / dấu tiếng Việt, mật khẩu < 8, email sai, `maxDevices` 0 | không ghi DB | 400 có `fields` |
| Lọc trạng thái | khách mọi trạng thái, gồm hạn = now, hạn ngày today + `warnDays`, hạn ngày today + `warnDays` + 1, khách thử sắp hết hạn, khách khóa đã hết hạn | `status=S` trả đúng khách có `customerStatus` = S (riêng `TRIAL`: `isTrial`, còn hạn, không khóa, gồm khách thử sắp hết hạn); `counts[S]` = `total` của lọc đó | — |
| Tìm, lọc, trang | 25 khách, 2 gói, 2 nhân viên; `q` theo mã, tên (không phân biệt hoa thường), username, SĐT; `planId`; `ownerId`; `expiresFrom` / `expiresTo`; `sort=expiresAt:asc`; `page=2&pageSize=10` | `{ items, total, page, pageSize, counts }`; `total` đếm mọi khách khớp; khoảng hạn tính cả hai đầu theo ngày VN; khách chưa có hạn ở cuối khi sắp theo hạn | `sort` lạ, `pageSize` > 100, `expiresFrom` > `expiresTo` → 400 |
| Ký tự đại diện | `q=_`, `q=%` | chỉ khách có đúng ký tự đó trong các trường tìm | — |
| Phạm vi | STAFF B: danh sách, `q` = mã / tên / username khách A, `ownerId=A` | không có khách A; `counts` không tính khách A | — |
| ADMIN | `GET`; `GET ?ownerId=B` | mọi khách chưa xóa, mỗi dòng có `createdBy {id, fullName}`, `owner {id, fullName}`; lần 2 chỉ khách của B | — |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:116` `Customer` -- đủ cột; `Device.revokedAt` (máy đang dùng = `revokedAt` null), `lastLoginAt`, quan hệ `plan` (`currentPlanId`), `createdBy`, `owner`. Không sửa. `customer_code_seq` và index một phần `Customer_username_active_key` ở migration init.
- `apps/api/src/modules/staff/staff.service.ts` -- mẫu `create` (kiểm tra username trước, `hashPassword`, `$transaction` + `audit.log(entry, tx)`, `isUniqueViolation` P2002 → `USERNAME_TAKEN`), `list` (`$transaction([count, findMany])`). `staff.controller.ts`, `dto/staff.dto.ts` -- mẫu controller mỏng, `createZodDto`.
- `apps/api/src/modules/plans/plans.controller.ts` -- mẫu route cho mọi người đã đăng nhập: `@UseGuards(JwtAdminGuard, RolesGuard)` không `@Roles`.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere(user, extra)` trả `{ AND: [scope, extra] }`; global module.
- `apps/api/src/modules/customers/customer-status.ts` (+ spec, chạy cả trong `test:vn-tz`) -- `customerStatus`; thêm điều kiện SQL tương đương ở đây.
- `apps/api/src/common/time/vnTime.ts` -- `VN_ZONE`, `daysLeft`, `vnStartOfDay`, `endOfVnDay` (mẫu parse chặt `fromFormat('yyyy-MM-dd')`). `apps/api/src/modules/audit-logs/audit-logs.service.ts:9-16` -- hai helper cục bộ `startOfVnDay(date)`, `startOfNextVnDay(date)` cần gom.
- `apps/api/src/modules/settings/settings.service.ts:127` `get('license')` (`warnDays`, `defaultMaxDevices`); `SettingsModule` không global, export `SettingsService`.
- `apps/api/src/common/auth/password.ts` (`hashPassword`, `TEMP_PASSWORD_ALPHABET`), `common/time/clock.ts` (`CLOCK`), `common/audit/audit.service.ts`, `common/audit/audit-record.ts` (`AuditEntry.customerId`).
- `apps/api/src/common/audit/audit.service.spec.ts:109` -- `@ts-expect-error` "'Customer' chưa có trong AuditEntityType": đổi sang `'Order'`.
- `packages/shared/src/schemas/staff.ts` -- `username`, `fullName`, `phone`, `email` cục bộ (quy tắc phương án (a)); `schemas/fields.ts` (`trimmedText`, `optionalText`, `PHONE_PATTERN`); `schemas/audit-logs.ts` (`isCalendarDate`, `Paginated`, `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`); `schemas/admin-auth.ts` (`ADMIN_USERNAME_MAX_LENGTH`, `ADMIN_PASSWORD_MIN/MAX_LENGTH`); `schemas/plans.ts` (`PLAN_MAX_DEVICES_MAX`); `enums.ts` (`CustomerStatus`); `audit-actions.ts` + spec (spec `toEqual` đúng tập `AuditEntityType`).
- `apps/api/test/setup/reset-db.ts` -- TRUNCATE … RESTART IDENTITY không reset `customer_code_seq` (không thuộc cột nào).
- `apps/api/test/support/sales-data.ts` (`createCustomer` chỉ nhận `ownerId`, `createdById`, `deletedAt`; mã `KH9xxxxx`), `test/scope-matrix.e2e-spec.ts` (fixture `customerA`, `customerB`; chú thích đầu file: route ghi nhiều vai trò cùng 201 khai báo `ScopeRow` riêng), `test/plans.e2e-spec.ts` (mẫu e2e: `createTestApp({ clock })`, `FakeClock`, `AccessTokenService.sign`, `apiError`, đọc `GET /audit-logs`).
- `apps/admin/src/router.tsx` (`PAGE_COMPONENTS` thêm `'/customers'`), `navigation.ts:23` (`/customers` đã có, không sửa).
- `apps/admin/src/pages/staff/staff-page.tsx`, `staff-form-drawer.tsx`, `temp-password-modal.tsx` (sao chép bằng `navigator.clipboard`), `staff-page.test.tsx` -- mẫu trang, Drawer (`zodRule(shape.x)`, `USERNAME_TAKEN` → ô username, `apiFieldErrors`), test (`mockApi` theo `` `${method} ${url}` ``, `fireEvent`).
- `apps/admin/src/components/status-tag.tsx` (prop `isTrial`), `days-left-tag.tsx`, `customer-color.ts` (`CUSTOMER_STATUS_LABELS`), `date-time-text.tsx`, `hooks/use-warn-days.ts`, `hooks/use-me.ts`, `api/plans.ts` (`usePlans`), `api/staff.ts` (`useStaffList`, mẫu hook), `utils/vn-time.ts` (`formatVnDateTime`, chưa có hàm chỉ ngày), `test-utils.tsx` (`ADMIN_ME`, `STAFF_ME`, `renderApp`, `mockApi`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/fields.ts`, `schemas/staff.ts` -- chuyển builder `username`, `fullName`, `phone`, `email` của staff thành helper export nội bộ ở `fields.ts`; `staff.ts` dùng lại, thông điệp không đổi -- một nguồn cho quy tắc chung (phương án (a)).
- [x] `packages/shared/src/schemas/customers.ts`, `customers.spec.ts`, `index.ts` -- theo Design Notes: `customerUsernameSchema`, `customerPasswordSchema` (Story 3.6 dùng lại), `customerCreateSchema`, `customerListQuerySchema`, `CustomerStatusFilter`, `CUSTOMER_SORTS`, `CustomerListItem`, `CustomerCounts`, `CustomerList`; spec phủ hợp lệ, biên, thông điệp, `activation` bị từ chối, `q` rỗng thành không lọc, `expiresFrom` > `expiresTo`.
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `CUSTOMER_CREATE` 'Tạo khách'; `AuditEntityType.CUSTOMER: 'Customer'` nhãn 'Khách hàng'.
- [x] `apps/api/src/common/time/vnTime.ts`, `vnTime.spec.ts`, `modules/audit-logs/audit-logs.service.ts` -- thêm `startOfVnDate(date: string)` (parse chặt, `RangeError`), `vnStartOfDayAfter(d: Date, days: number)`; audit-logs dùng chúng thay hai helper cục bộ (kết quả không đổi).
- [x] `apps/api/src/modules/customers/customer-status.ts`, `customer-status.spec.ts` -- `customerStatusWhere(filter, now, warnDays)` theo Design Notes; spec kiểm điều kiện và mốc `warnEnd` (cả `TZ=Asia/Ho_Chi_Minh`).
- [x] `apps/api/src/modules/customers/dto/customer.dto.ts`, `customers.controller.ts`, `customers.service.ts`, `customers.module.ts` (import `SettingsModule`), `apps/api/src/app.module.ts` -- `GET /api/admin/customers`, `POST /api/admin/customers` (201) theo Design Notes.
- [x] `apps/api/src/modules/customers/customers.service.spec.ts` -- Prisma giả: `where` của list / count với STAFF bỏ `ownerId` query; dòng STAFF không có khóa `createdBy` / `owner`; username trùng → 409 không gọi `nextval`; P2002 → 409; mã `KH000001` và `KH1234567` (không cắt); `after` của audit không có `password` / `passwordHash`; `maxDevices` mặc định từ settings.
- [x] `apps/api/src/common/audit/audit.service.spec.ts` -- `@ts-expect-error` đổi sang loại chưa có (`'Order'`).
- [x] `apps/api/test/setup/reset-db.ts` -- sau TRUNCATE, `ALTER SEQUENCE … RESTART` mọi sequence của schema `public` (tên ghép bằng `format('%I')`) để mỗi file e2e bắt đầu ở `KH000001`.
- [x] `apps/api/test/support/sales-data.ts` -- `createCustomer` nhận thêm tùy chọn `code`, `username`, `fullName`, `phone`, `expiresAt`, `isTrial`, `locked`, `currentPlanId`, `maxDevices`, `lastLoginAt`; lời gọi cũ không đổi.
- [x] `apps/api/test/customers.e2e-spec.ts` -- mọi dòng I/O Matrix qua HTTP với `FakeClock`; TCCN 10: `GET /api/admin/audit-logs?entityType=Customer` có đúng một bản ghi `CUSTOMER_CREATE`, `customerId` = id khách, JSON của bản ghi không chứa mật khẩu đã gửi, `passwordHash`, `$argon2`.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- `...rows('GET', '/api/admin/customers', 200/200/200)`; `POST /api/admin/customers` ba `ScopeRow` riêng (201 mỗi vai trò, username khác nhau) -- TCCN 7.
- [x] `apps/admin/src/utils/vn-time.ts` (+ test) -- `formatVnDate` → `DD/MM/YYYY` giờ VN.
- [x] `apps/admin/src/utils/generate-password.ts` (+ test) -- 12 ký tự từ bảng chữ không gây nhầm (như `TEMP_PASSWORD_ALPHABET`), `crypto.getRandomValues`.
- [x] `apps/admin/src/api/customers.ts` -- `fetchCustomers`, `createCustomer` (parse bằng schema shared), `useCustomers(query)` (`keepPreviousData`), `useCreateCustomer` (invalidate key `'customers'`).
- [x] `apps/admin/src/pages/customers/customers-page.tsx`, `customer-create-drawer.tsx`, `apps/admin/src/router.tsx` -- trang và Drawer theo Design Notes -- TCCN 8, 9.
- [x] `apps/admin/src/pages/customers/customers-page.test.tsx` -- các AC trang bên dưới.
- [x] Sau khi xong: `tickets.py note epic-customers-orders-activation 5 "…"` báo nút [Xem] trỏ `/customers/:id` và Drawer Tạo khách đóng tại chỗ; ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given ADMIN trên `/customers`, when bấm [+ Tạo khách], nhập đủ ô rồi bấm [Tạo khách], then Drawer rộng 560px đóng, request `POST /customers` có body đúng (username chữ thường, không có `activation`), danh sách được tải lại.
- Given Drawer mở, when API trả 409 `USERNAME_TAKEN`, then lỗi hiện ở ô Username và Drawer còn mở; when bỏ trống Họ tên, then không gửi request; when bấm [Hủy], then Drawer đóng, không có `POST`; when bấm nút sinh mật khẩu, then ô Mật khẩu có 12 ký tự; when bấm sao chép, then `navigator.clipboard.writeText` nhận mật khẩu đó.
- Given ADMIN mở `/customers`, when bảng tải xong, then bảng có cột Mã, Họ tên / username, Gói, Hết hạn (ngày + `DaysLeftTag`), Trạng thái (`StatusTag`), Máy (`đang dùng/tối đa`), Đăng nhập cuối, Người tạo, Người phụ trách, Thao tác [Xem] và có bộ lọc Người phụ trách; given STAFF mở `/customers`, when bảng tải xong, then không có hai cột đó, không có bộ lọc đó, không có request `/staff`.
- Given API trả `counts`, when trang tải xong, then Segmented hiện 7 thẻ kèm số; when bấm "Sắp hết hạn", then request kế có `status=EXPIRING_SOON` và `page=1`; when tìm "KH000001" (Enter), then request có `q=KH000001`.
- Given API trả danh sách rỗng, when trang tải xong, then hiện "Chưa có khách nào. Tạo khách đầu tiên" kèm nút [+ Tạo khách]; given API chưa trả, when trang đang tải, then hiện Skeleton; given API lỗi, when trang tải xong, then hiện Alert, không có bảng.
- Given ma trận phạm vi, when chạy `pnpm --filter api test:e2e -- scope-matrix`, then có thêm 6 test `/api/admin/customers` xanh; e2e `staff` xanh không sửa.

## Implementation Notes

- Cài trực tiếp trong phiên, không dùng subagent. Không thêm thư viện. Không đổi schema Prisma, migration, `docs/planning/*`, route `/staff*`.
- Shared:
  - `schemas/fields.ts` thêm `USERNAME_PATTERN`, `fullNameText(max)`, `usernameText(max)`, `optionalPhone(max)`, `optionalEmail(max)`; `staff.ts` dùng lại (thông điệp giữ nguyên, `STAFF_USERNAME_PATTERN = USERNAME_PATTERN`).
  - `schemas/customers.ts`: `customerPasswordSchema` thêm `min(1, abort)` để ô trống báo "Nhập mật khẩu." thay vì "ít nhất 8 ký tự". `maxDevices` sai báo `PLAN_MAX_DEVICES_MESSAGE`. `q` rỗng / toàn dấu cách thành `undefined`. Thêm hằng `CUSTOMER_*_MAX_LENGTH`, `CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE`, `DEFAULT_CUSTOMER_SORT`, kiểu `CustomerPerson`, `CustomerListQueryInput`.
- API:
  - Tìm kiếm: e2e "Ký tự đại diện" xác nhận Prisma 7 **không** thoát `%`, `_` trong `contains` (bỏ `escapeLike` thì `q=_` / `q=%` khớp cả khách không có ký tự đó). Đã thoát `\`, `%`, `_` bằng `\` (`escapeLike`); unit test và e2e (gồm `q=\\`) giữ hành vi này.
  - `list`: 9 truy vấn trong một `$transaction([...])` (count trang, trang, Tất cả, 6 trạng thái). Mọi `where` là `scope.customerWhere(user, extra)`. Select ADMIN thêm `createdBy`, `owner`; STAFF không chọn hai quan hệ này nên dòng không có khóa.
  - `create`: kiểm tra username trùng (toàn bảng, không phạm vi) trước khi băm mật khẩu; đọc `license` một lần cho `defaultMaxDevices` và `warnDays`; `nextval`, insert, audit trong một transaction. `after` của `CUSTOMER_CREATE`: id, code, username, fullName, phone, email, note, maxDevices, expiresAt, isTrial, currentPlanId, createdById, ownerId, createdAt.
  - P2002 nào lúc insert cũng thành 409 `USERNAME_TAKEN` (như `StaffService`); vi phạm `code` unique chỉ xảy ra nếu dữ liệu tay trùng số của sequence.
- Test hỗ trợ: `reset-db.ts` restart mọi sequence của schema `public` qua `pg_sequences` + `format('%I')`. `createCustomer` nhận thêm các tùy chọn của plan (trải `...rest` sau mặc định).
- Sửa 4 test ngoài danh sách của plan (`packages/shared/src/schemas/audit-logs.spec.ts`, `apps/api/test/audit-logs.e2e-spec.ts`, `apps/admin/src/pages/audit/audit-page.test.tsx`, `apps/admin/src/layouts/admin-layout.test.tsx`; không phải loopback `bad_plan` nên ghi ở đây thay cho Plan Change Log):
  - Thêm `AuditEntityType.CUSTOMER` làm ba test đang dùng `'Customer'` làm loại "lạ" sai nghĩa: `packages/shared/src/schemas/audit-logs.spec.ts` và `apps/api/test/audit-logs.e2e-spec.ts` (400 cho entityType lạ) đổi sang `'Order'` như `audit.service.spec.ts`; dòng cũ "không còn là hằng số" ở `audit-logs.e2e-spec.ts` và `audit-page.test.tsx` đổi sang `'LegacyEntity'`.
  - `/customers` thành trang thật (gọi `/customers`, `/plans`, `/settings/public` khi mở), nên test "puts Đổi mật khẩu before Đăng xuất…" của `admin-layout.test.tsx` (kiểm trang Đổi mật khẩu không gọi API) bắt đầu ở `/orders` (còn là trang giữ chỗ) thay cho `/customers`.
- Admin:
  - Drawer: ô Mật khẩu là component con `PasswordField` (`Form.useFormInstance`) để trạng thái hiện / ẩn mất khi Drawer `destroyOnHidden` (lint `react-hooks/set-state-in-effect` chặn reset bằng effect). "Tạo ngẫu nhiên" điền 12 ký tự và hiện mật khẩu; "Sao chép" báo khi ô trống hoặc trình duyệt không có `navigator.clipboard`. Nhãn "Mật khẩu" trỏ ô qua `htmlFor` (`customer-create_password`).
  - Trang: Segmented ghi `Nhãn (số)`, chưa có số đếm thì chỉ nhãn. Bảng rỗng khi đang có bộ lọc hiện "Không có khách nào khớp bộ lọc." (không có nút tạo); không lọc gì thì "Chưa có khách nào. Tạo khách đầu tiên" + nút. Ô Người phụ trách là component riêng chỉ render cho ADMIN, nên STAFF không gọi `/staff`. Sắp xếp qua `onChange` của Table (`extra.action`), bỏ sắp xếp thì về `createdAt:desc`.
  - `generatePassword` lấy mẫu loại bỏ (byte ≥ 224 bị bỏ) để 56 ký tự đều xác suất.
- Ticket 5 đã nhận note (`tickets.py note … 5`, chạy bằng `uv run` vì script cần `pyyaml`): nút [Xem] trỏ `/customers/:id` chưa có route, Drawer đóng tại chỗ.
- Kiểm tra cục bộ (2026-12-10):
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 296 (12 file), api 539 (33 suite), admin 292 (24 file), vn-tz 107, đều xanh.
  - `pnpm --filter api test:e2e`: 25 suite, 409 test xanh; `customers` 31 test; `scope-matrix` 39 test (thêm 6 dòng `/api/admin/customers`); `staff` xanh không sửa.
- Chưa làm: kiểm thử thủ công trang `/customers` trên trình duyệt thật; chỉ có test jsdom.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 3, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` Ô tìm của trang khách không giới hạn độ dài: chuỗi > 100 ký tự làm `customerListQuerySchema.parse` trong `queryFn` ném `ZodError`, `apiErrorMessage` trả "lỗi hệ thống", query lỗi (`retry: false`) nên bảng và số đếm biến mất (`customers-page.tsx` `Input.Search`, `api/customers.ts`) — đã kiểm `api-error.ts` chỉ hiểu lỗi Axios. Đã sửa: `maxLength={CUSTOMER_SEARCH_MAX_LENGTH}` trên `Input.Search`; test "searches when Enter is pressed" kiểm thêm thuộc tính `maxlength` 100.
  - `[low]` `[reject]` Tìm SĐT bằng dãy số liền (`0988777666`) không thấy khách lưu có dấu cách (`0988 777 666`) vì `contains` chạy trên chuỗi đã lưu (`customers.service.ts` `filterWhere`) — có thật, nhưng hành vi đúng hợp đồng của plan (`contains` trên giá trị đã lưu, gõ đúng định dạng đã lưu hoặc một phần của nó vẫn thấy) và TCCN không đòi chuẩn hóa chữ số. Sửa cần SQL thô bỏ ký tự phân cách (AGENTS.md không cho SQL thô cho tìm kiếm) hoặc cột chuẩn hóa (đổi schema, ngoài phạm vi): không phải sửa trực tiếp. Ghi vào rủi ro còn lại để PO quyết.
  - `[low]` `[patch]` Test e2e "409 USERNAME_TAKEN" dựa vào khách `khach.mot` do test trước tạo, chạy riêng (`-t`) thì nhận 201 và đỏ (`apps/api/test/customers.e2e-spec.ts`) — đã sửa: test tự xóa rồi tạo khách chưa xóa `khach.mot` (của A) và khách đã xóa mềm `binh`; chạy riêng bằng `jest -t "409 USERNAME_TAKEN"` xanh (1 passed, 30 skipped), cả file xanh.
  - `[low]` `[reject]` Sắp xếp theo Mã là sắp chuỗi, nên từ `KH1000000` (7 chữ số) trở đi thứ tự sai so với số (`customers.service.ts` `orderBy`) — có thật nhưng chỉ xảy ra sau 1.000.000 khách (không gặp trong sử dụng thực tế của hệ thống nhỏ này); sửa cần sắp theo biểu thức số của mã (SQL thô hoặc cột mới), không phải sửa trực tiếp.
  - `[false]` `[reject]` Nhãn "Username" của Drawer, tiêu đề cột "Họ tên / username" và placeholder "Tìm theo mã, tên, username, SĐT" là tiếng Anh, trái AGENTS.md, lệch với thông điệp lỗi "tên đăng nhập" — không phải lỗi: cả ba chuỗi đúng nguyên văn tài liệu UX chi phối (UX 3.3 cột "Họ tên / username", ô "[Tìm theo mã, tên, username, SĐT]"; UX 3.4 "Username*") và ticket TCCN 8, 9; "username" là từ chính tài liệu tiếng Việt dùng, thông điệp lỗi cùng nghĩa, không có hành vi sai.

## Design Notes

- Shared (`z.object` thường để form dùng `.shape`): `customerCreateSchema = { fullName (1–100), username: customerUsernameSchema (trim, chữ thường, `STAFF_USERNAME_PATTERN`, ≤ `ADMIN_USERNAME_MAX_LENGTH`), password: customerPasswordSchema ("Nhập mật khẩu.", ≥ 8, ≤ 256), phone (≤ 30, `PHONE_PATTERN`), email (≤ 254), note (≤ 1000, "Ghi chú"), maxDevices: số nguyên 1–`PLAN_MAX_DEVICES_MAX` `.nullish()`, activation: z.never({ error: 'Chưa hỗ trợ kích hoạt khi tạo khách.' }).optional() }`. Chuỗi tùy chọn `''` / null → null. Story 2.7, 2.9, 2.10 thay `activation` bằng `z.enum` chuỗi.
- `customerListQuerySchema = { page, pageSize (mặc định 20, ≤ 100), q (trim, ≤ 100, '' → bỏ), status: z.enum(CustomerStatusFilter), planId, ownerId (z.uuid → chữ thường), expiresFrom, expiresTo (isCalendarDate, refine from ≤ to ở `expiresTo`), sort: z.enum(CUSTOMER_SORTS) mặc định 'createdAt:desc' }`. `CUSTOMER_SORTS` = `code|fullName|expiresAt|lastLoginAt|createdAt` × `asc|desc`; cột nullable sắp `{ sort, nulls: 'last' }`, thêm `{ id: dir }` phá hòa.
- `CustomerListItem = { id, code, username, fullName, phone, email, plan: { id, name } | null, expiresAt: string | null, daysLeft: number | null, status, isTrial, maxDevices, activeDevices, lastLoginAt: string | null, createdAt, createdBy?: { id, fullName }, owner?: { id, fullName } }`. `CustomerCounts = Record<'ALL' | CustomerStatusFilter, number>`. `CustomerList = Paginated<CustomerListItem> & { counts: CustomerCounts }`. `POST` trả `CustomerListItem` của khách vừa tạo (ADMIN có `createdBy` / `owner`).
- Điều kiện trạng thái (`warnEnd = vnStartOfDayAfter(now, warnDays + 1)`, tức đầu ngày VN sau ngày today + `warnDays`; `daysLeft ≤ warnDays` ⇔ `expiresAt < warnEnd`):

```ts
LOCKED:          { locked: true }
PENDING_PAYMENT: { locked: false, expiresAt: null }
EXPIRED:         { locked: false, expiresAt: { lte: now } }
EXPIRING_SOON:   { locked: false, expiresAt: { gt: now, lt: warnEnd } }   // gồm khách thử
TRIAL:           { locked: false, isTrial: true, expiresAt: { gt: now } } // gồm khách thử sắp hết hạn
ACTIVE:          { locked: false, isTrial: false, expiresAt: { gte: warnEnd } }
```

- List: `where = scope.customerWhere(user, { AND: [search, status, planId, ownerId (chỉ ADMIN), expiresAt range] })`; khoảng hạn `{ gte: startOfVnDate(from), lt: vnStartOfDayAfter(startOfVnDate(to), 1) }`. `$transaction([count, findMany, …7 count của counts])`, counts dùng `scope.customerWhere(user, customerStatusWhere(f, now, warnDays))`, `ALL` = `customerWhere(user)`. Select gồm `plan { id, name }`, `_count: { select: { devices: { where: { revokedAt: null } } } }`, `createdBy` / `owner` `{ id, fullName }` chỉ khi ADMIN.
- Tìm: `OR` `contains` + `mode: 'insensitive'` trên `code`, `fullName`, `username`, `phone`. Nếu e2e "Ký tự đại diện" cho thấy Prisma không escape, thoát `\`, `%`, `_` bằng `\` trước khi truyền.
- Mã khách: trong transaction `` tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('customer_code_seq') AS n` `` rồi `` `KH${n.toString().padStart(6, '0')}` `` (không dùng `lpad` của SQL vì cắt khi ≥ 1.000.000). Số bị bỏ khi transaction lỗi là chấp nhận được. Kiểm tra username trùng là truy vấn toàn bảng (không qua phạm vi) vì tính duy nhất là toàn cục; chỉ trả 409.
- Gom helper: builder username / họ tên / SĐT / email dùng chung staff và khách (cùng quy tắc theo phương án (a)); hai helper ngày của audit-logs chuyển vào `vnTime.ts` vì có người dùng thứ hai. Không gom gì khác.
- Trang: tiêu đề "Khách hàng", nút "+ Tạo khách". Thanh lọc: `Input.Search` (placeholder "Tìm theo mã, tên, username, SĐT", tìm khi Enter / bấm), Select Trạng thái, Select Gói (`usePlans`), Select Người phụ trách (chỉ ADMIN; lựa chọn = chính mình + `useStaffList({ page: 1, pageSize: 100 })`), `DatePicker.RangePicker` hạn (`YYYY-MM-DD`). Segmented "Tất cả · Đang hoạt động · Dùng thử · Sắp hết hạn · Hết hạn · Chờ thanh toán · Bị khóa" với số đếm, dùng chung state `status` với Select Trạng thái. Đổi bộ lọc / sắp xếp về trang 1. Sắp xếp ở server qua sorter của Table (Mã, Họ tên, Hết hạn, Đăng nhập cuối). Cột Hết hạn: `formatVnDate` + `DaysLeftTag`; Trạng thái: `StatusTag` với `isTrial`; Gói: tên hoặc "—"; [Xem]: `Link` tới `/customers/:id` (route có ở Story 2.5). Không render Xuất Excel, Gia hạn, menu ⋯.
- Drawer (`size={560}`, `destroyOnHidden`): Họ tên*, Username*, Mật khẩu* (`Input.Password` + nút "Tạo ngẫu nhiên" + "Sao chép"), SĐT, Email, Ghi chú (TextArea), Số máy tối đa (`InputNumber`, để trống = theo cấu hình; `GET /settings/public` không có `defaultMaxDevices` và architecture 7.1 chốt khóa của nó). Footer [Hủy] [Tạo khách]. Thành công: `message.success('Đã tạo khách.')`, đóng Drawer.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (customers, staff, audit-actions).
- `pnpm --filter api test -- customers customer-status vnTime audit` -- expected: xanh.
- `pnpm --filter api test:e2e -- customers scope-matrix staff audit-logs` -- expected: xanh (Docker `postgres-test`).
- `pnpm --filter admin test -- customers vn-time generate-password` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.

## Auto Run Result

- Status: built
- Tóm tắt: thêm module khách `/api/admin/customers` (`POST` tạo khách chưa kích hoạt với mã `KH` + `customer_code_seq`, username chữ thường duy nhất trong khách chưa xóa, mật khẩu Argon2id, `maxDevices` mặc định theo `license.defaultMaxDevices`, `activation` chưa nhận giá trị nào, audit `CUSTOMER_CREATE` có `customerId`; `GET` tìm / lọc trạng thái bằng điều kiện SQL tương đương `customerStatus()`, gói, người phụ trách (chỉ ADMIN), khoảng hạn theo ngày VN, sắp xếp, phân trang, kèm `counts` 7 thẻ chỉ theo phạm vi). Mọi truy vấn qua `CustomerScopeService.customerWhere`; STAFF không nhận `createdBy` / `owner`. Trang Danh sách khách (Segmented có số đếm, bộ lọc, cột theo UX 3.3) và Drawer Tạo khách phần Thông tin (560px, sinh / sao chép mật khẩu).
- File đã đổi:
  - `packages/shared/src/schemas/customers.ts`, `customers.spec.ts`, `index.ts`: schema tạo khách, query danh sách, `CustomerStatusFilter`, `CUSTOMER_SORTS`, kiểu dòng / số đếm.
  - `packages/shared/src/schemas/fields.ts`, `schemas/staff.ts`: gom builder username / họ tên / SĐT / email dùng chung nhân viên và khách (thông điệp không đổi).
  - `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts`: `CUSTOMER_CREATE`, loại đối tượng `Customer`.
  - `apps/api/src/modules/customers/` (`customers.controller.ts`, `customers.service.ts`, `customers.module.ts`, `dto/customer.dto.ts`, `customers.service.spec.ts`), `apps/api/src/app.module.ts`: module khách và unit test.
  - `apps/api/src/modules/customers/customer-status.ts`, `customer-status.spec.ts`: `customerStatusWhere`, spec so khớp với `customerStatus()` ở mọi mốc biên (chạy cả `TZ=Asia/Ho_Chi_Minh`).
  - `apps/api/src/common/time/vnTime.ts`, `vnTime.spec.ts`, `modules/audit-logs/audit-logs.service.ts`: `startOfVnDate`, `vnStartOfDayAfter`; audit-logs bỏ hai helper cục bộ.
  - `apps/api/src/common/audit/audit.service.spec.ts`: `@ts-expect-error` đổi sang `'Order'`.
  - `apps/api/test/customers.e2e-spec.ts`: 31 test e2e phủ mọi dòng I/O Matrix và TCCN 10.
  - `apps/api/test/scope-matrix.e2e-spec.ts`: 6 dòng `/api/admin/customers`.
  - `apps/api/test/setup/reset-db.ts`: restart mọi sequence (mỗi file e2e bắt đầu ở `KH000001`); `test/support/sales-data.ts`: `createCustomer` nhận thêm tùy chọn.
  - `apps/api/test/audit-logs.e2e-spec.ts`, `packages/shared/src/schemas/audit-logs.spec.ts`, `apps/admin/src/pages/audit/audit-page.test.tsx`, `apps/admin/src/layouts/admin-layout.test.tsx`: đổi ví dụ "loại lạ" / trang giữ chỗ vì `Customer` đã là hằng số và `/customers` là trang thật.
  - `apps/admin/src/api/customers.ts`, `pages/customers/customers-page.tsx`, `customer-create-drawer.tsx`, `customers-page.test.tsx`, `router.tsx`: trang, Drawer, hook và 12 test trang.
  - `apps/admin/src/utils/vn-time.ts`, `generate-password.ts` (+ test): `formatVnDate`, sinh mật khẩu 12 ký tự đều xác suất.
  - `_bmad-output/.../story-chi-tiet-khach-sua-khoa-reset-mat-khau-xoa.md`: note cho Story 2.5 (nút [Xem] trỏ `/customers/:id` chưa có route; Drawer đóng tại chỗ).
- Review (quick, 1 lượt): 5 phát hiện. Patch 2 (low: ô tìm giới hạn 100 ký tự; low: test e2e 409 tự dựng dữ liệu). Hoãn 0. Bác bỏ 3: low (tìm SĐT không chuẩn hóa dấu phân cách: đúng hợp đồng `contains`, sửa cần SQL thô hoặc cột mới), low (sắp Mã theo chuỗi chỉ sai từ 1.000.000 khách, sửa không trực tiếp), false (nhãn "Username" và chữ "username" đúng nguyên văn UX 3.3, 3.4 và TCCN 8, 9).
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 0, low 2.
- Kiểm thử (sau patch): `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 296, api 539, admin 292, `test:vn-tz` 107); `pnpm --filter api test:e2e` xanh 25 suite / 409 test (`customers` 31, `scope-matrix` 39 = thêm 6 dòng khách, `staff` không sửa). Test 409 chạy riêng bằng `jest -t` xanh. Ma trận I/O: mọi dòng có test e2e chạy và xanh.
- Rủi ro còn lại: tìm SĐT chỉ khớp theo định dạng đã lưu (gõ `0988777666` không thấy `0988 777 666`), PO quyết có cần chuẩn hóa không. Sắp theo Mã là sắp chuỗi (chỉ lệch khi mã có 7 chữ số). Nút [Xem] dẫn tới trang 404 tới khi Story 2.5 thêm route `/customers/:id`. Ô lọc Người phụ trách chỉ liệt kê chính Admin đang đăng nhập và tối đa 100 nhân viên (Admin khác không có trong danh sách). Chưa thử tay trang `/customers` trên trình duyệt thật (chỉ test jsdom). `admin-layout.test.tsx` giờ bắt đầu ở `/orders` (trang giữ chỗ): story làm trang Đơn hàng phải đổi lại. Kiểm tra thủ công VietQR không áp dụng cho story này.
