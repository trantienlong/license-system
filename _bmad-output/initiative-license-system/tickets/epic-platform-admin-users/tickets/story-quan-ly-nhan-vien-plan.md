---
title: 'Story 1.10: Quản lý nhân viên'
type: feature
ticket: '10'
created: '2026-12-08'
status: built
baseline_revision: '6d51c897e995f810c45b9f1536e8ae7b455d6d52'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Admin chưa có cách tạo và quản lý tài khoản nhân viên trên web admin; trang `/staff` mới là trang giữ chỗ, và bảng `Order` chưa có cột `creditedToId` để tính số đơn, doanh thu tháng theo người được tính doanh số (epics.md Story 1.10, TCCN 1–8).

**Approach:** Thêm migration `Order.creditedToId` + index, module API `staff` (CRUD, bật / tắt, reset mật khẩu, xóa mềm, số liệu tháng) dùng lại cơ chế khóa / thu hồi token của Story 1.4, 1.6 và `AuditService`; thay trang giữ chỗ `/staff` bằng trang Nhân viên thật (bảng + Drawer + modal mật khẩu tạm).

## Boundaries & Constraints

**Always:**
- Mọi route `/api/admin/staff*` chỉ ADMIN (`JwtAdminGuard`, `RolesGuard`, `@Roles(ADMIN)`). Đối tượng thao tác chỉ là tài khoản `role = STAFF`, chưa xóa mềm; còn lại trả 404.
- Tắt, xóa, reset mật khẩu: trong một transaction gọi `lockUserTokens(tx, id)` rồi `RefreshTokensService.revokeUserTokensIn(tx, id)`; sau commit gọi `AdminUserCache.invalidate(id)`. Mọi PATCH cũng `invalidate` sau commit.
- Mỗi thao tác thay đổi ghi đúng một dòng `AuditService.log(..., tx)` (entityType `AdminUser`), không chứa mật khẩu dạng rõ hay hash.
- Số đơn và doanh thu tháng: đơn `COMPLETED`, `creditedToId = nhân viên`, `paidAt` trong `[đầu tháng VN, đầu tháng VN kế tiếp)` theo `CLOCK`. Doanh thu = Σ `amountReceived` (VND, số nguyên). Số khách = khách chưa xóa có `ownerId = nhân viên`.
- Username trim + chữ thường; trùng với bất kỳ `AdminUser` chưa xóa (mọi vai trò) thì `409 USERNAME_TAKEN`.

**Never:**
- Không chuyển khách giữa nhân viên (Story 2.11), không khôi phục nhân viên từ thùng rác (Story 7.1), không ngắt WebSocket (Story 5.2), không tạo `CustomerScopeService` hay ma trận phạm vi (Story 2.2).
- Không cho tạo / sửa / xóa tài khoản ADMIN qua `/staff`, không đổi vai trò, không sửa username.
- Không trả lại mật khẩu tạm ở bất kỳ endpoint nào khác ngoài phản hồi của `POST /staff/:id/reset-password`.
- Không sửa luồng login, refresh, guard của Story 1.4 / 1.6.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Tạo | `POST /staff` username `' An.Nguyen '`, mật khẩu tạm 8–256 ký tự, email `''` | 201 `StaffItem` username `an.nguyen`, email null, số liệu 0; DB `role STAFF`, `mustChangePassword=true`; audit `STAFF_CREATE` | — |
| Email sai | email `abc` | Không tạo | 400 `VALIDATION_ERROR`, `details.fields[0].field = 'email'` |
| Username trùng | `AN.NGUYEN` khi `an.nguyen` chưa xóa; `binh` khi chỉ có `binh` đã xóa mềm | Lần đầu không tạo; lần sau 201 | 409 `USERNAME_TAKEN` |
| Sửa | `PATCH` họ tên, SĐT, Zalo, email, tỉ lệ HH | 200 item mới; audit `STAFF_UPDATE` chỉ các trường đổi | Body không đổi gì: 200, không ghi DB, không audit |
| Tắt | `PATCH {isActive:false}` khi nhân viên đang đăng nhập | 200; access token cũ nhận ngay 403 `ACCOUNT_DISABLED`; mọi refresh token bị thu hồi; audit `STAFF_DEACTIVATE` | — |
| Bật lại | `PATCH {isActive:true}` | Nhân viên đăng nhập được; audit `STAFF_ACTIVATE` | — |
| Reset mật khẩu | `POST /staff/:id/reset-password` | 200 `{tempPassword}` 12 ký tự; mật khẩu cũ 401; mật khẩu tạm đăng nhập được nhưng route khác `/auth/me`, `/auth/change-password` trả 403 `MUST_CHANGE_PASSWORD`; token cũ bị thu hồi; audit `STAFF_PASSWORD_RESET` | — |
| Xóa khi còn khách | nhân viên có 2 khách chưa xóa | Không đổi gì | 409 `STAFF_HAS_CUSTOMERS`, `details = { customerCount: 2 }` |
| Xóa | nhân viên không còn khách chưa xóa | 204; `deletedAt` = giờ `CLOCK`; biến khỏi `GET /staff`; login đúng mật khẩu 403 `ACCOUNT_DISABLED`; audit `STAFF_DELETE` | — |
| Đối tượng không hợp lệ | id của ADMIN, nhân viên đã xóa, id không tồn tại, id không phải UUID | — | 404 `NOT_FOUND` ở GET / PATCH / DELETE / reset |
| Quyền | STAFF gọi bất kỳ route `/staff*`; không có token | — | 403 `FORBIDDEN`; 401 `UNAUTHORIZED` |
| Số liệu | Seed Prisma: đơn `COMPLETED` của A lúc `2026-11-30T17:00:00Z` (00:00 VN 1/12) và `2026-11-30T16:59:59.999Z`; đơn `PENDING`, `VOIDED`; đơn credited A trên khách của B; khách đã xóa của A; clock `2026-12-15` | Chỉ đơn đầu tháng VN và đơn trên khách của B tính cho A; chuyển khách A→B (sửa `ownerId` bằng Prisma) thì số đơn, doanh thu của A không đổi, số khách đổi | — |

</frozen-after-approval>

## Code Map

**DB:**
- `apps/api/prisma/schema.prisma` `model Order` -- thêm `creditedToId String? @db.Uuid` (comment như `architecture.md` mục 5) sau `confirmedById`, và `@@index([creditedToId, paidAt])`. Không thêm relation.
- `apps/api/prisma/migrations/` -- chỉ có `20261204142715_init` (partial unique index viết tay ở cuối). Migration mới: `ALTER TABLE "Order" ADD COLUMN "creditedToId" UUID;` + `CREATE INDEX "Order_creditedToId_paidAt_idx" ...`. E2E áp bằng `prisma migrate deploy` (`test/setup/global-setup.ts`).
- `apps/api/test/schema.e2e-spec.ts` `INDEXES` -- thêm `Order_creditedToId_paidAt_idx`.

**API, dùng lại:**
- `src/modules/admin-auth/refresh-tokens.service.ts` -- `lockUserTokens(tx, id)` (export), `RefreshTokensService.revokeUserTokensIn(tx, id, keep=null)`. `AdminAuthModule` chưa export service: thêm `exports: [RefreshTokensService]`, `StaffModule` import `AdminAuthModule`.
- `src/common/auth/password.ts` -- `hashPassword`, `generateTempPassword()` (12 ký tự). `admin-user.cache.ts` -- `invalidate(id)`. `AuthModule`, `AuditModule` global.
- `src/modules/admin-auth/admin-auth.service.ts` `changePassword` -- mẫu: băm ngoài transaction, `lockUserTokens`, `updateMany` kiểm tra `count`, audit trong `tx`, `invalidate` sau commit. `login` đã trả 403 `ACCOUNT_DISABLED` cho user đã xóa mềm đúng mật khẩu.
- `src/cli/seed-admin.ts:11` -- nhận diện `P2002` (partial unique index sinh P2002).
- `src/modules/settings/` -- mẫu controller (`@Controller('admin/...')`, guard, `@CurrentUser`), `dto/` re-export schema bằng `createZodDto`. `src/modules/audit-logs/audit-logs.service.ts` -- mẫu phân trang `$transaction([count, findMany])` và Luxon giờ VN.
- `src/common/time/clock.ts` `CLOCK`; `test/support/fake-clock.ts`, `create-test-app.ts` (`clock` option), `admin-users.ts` (`createAdminUser`, `TEST_PASSWORD`), `admin-auth.ts` (URL, cookie helper).

**Shared:** `packages/shared/src/{error-codes.ts,messages.vi.ts,audit-actions.ts,index.ts}`; `schemas/settings.ts` có `trimmedText`, `PHONE_PATTERN` (private); `schemas/audit-logs.ts` có `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `Paginated<T>`; `schemas/admin-auth.ts` có `ADMIN_USERNAME_MAX_LENGTH`, `ADMIN_PASSWORD_MIN_LENGTH`, `ADMIN_PASSWORD_MAX_LENGTH`.

**Admin:**
- `apps/admin/src/router.tsx` `PAGE_COMPONENTS` -- thêm `'/staff': StaffPage`. `navigation.ts` đã có `/staff` adminOnly, không đổi.
- `apps/admin/src/api/{settings.ts,audit-logs.ts}` -- mẫu hook (parse bằng schema shared trước khi gửi). `api/http.ts` đã đưa người dùng về `/login` khi nhận 403 `ACCOUNT_DISABLED` (TCCN 2 phía client có sẵn).
- `apps/admin/src/utils/{api-error.ts,zod-rule.ts}` -- `apiErrorMessage`, `apiErrorCode`, `apiFieldErrors`, `zodRule`. `components/money.tsx` `Money`. `pages/settings/public-key-card.tsx` -- mẫu nút sao chép `navigator.clipboard`.
- `apps/admin/src/test-utils.tsx` -- `renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261208120000_order_credited_to/migration.sql`, `apps/api/test/schema.e2e-spec.ts` -- cột, index, kiểm tra index (TCCN 8).
- [x] `packages/shared/src/schemas/fields.ts` (mới, không re-export), `schemas/settings.ts` -- chuyển `trimmedText`, `PHONE_PATTERN` sang `fields.ts`, settings import lại; spec settings giữ xanh.
- [x] `packages/shared/src/schemas/staff.ts` + `staff.spec.ts`, `index.ts` -- `staffCreateSchema`, `staffUpdateSchema`, `staffListQuerySchema`, type `StaffItem`, `StaffTempPassword`, `StaffHasCustomersDetails` (Design Notes).
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts` -- `USERNAME_TAKEN` ("Tên đăng nhập đã được dùng."), `STAFF_HAS_CUSTOMERS` ("Nhân viên còn khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.").
- [x] `packages/shared/src/audit-actions.ts` -- `STAFF_CREATE` "Tạo nhân viên", `STAFF_UPDATE` "Sửa nhân viên", `STAFF_ACTIVATE` "Kích hoạt nhân viên", `STAFF_DEACTIVATE` "Tắt nhân viên", `STAFF_PASSWORD_RESET` "Reset mật khẩu nhân viên", `STAFF_DELETE` "Xóa nhân viên".
- [x] `apps/api/src/modules/admin-auth/admin-auth.module.ts` -- export `RefreshTokensService`.
- [x] `apps/api/src/modules/staff/{staff.module.ts,staff.controller.ts,staff.service.ts,staff-month.ts,dto/staff.dto.ts}`, `src/app.module.ts` -- 6 route của `architecture.md` 7.1 theo Matrix và Design Notes.
- [x] `apps/api/src/modules/staff/{staff.service.spec.ts,staff-month.spec.ts}` -- unit: ranh giới tháng VN (TZ=UTC, tháng 12 → 1), map P2002 → `USERNAME_TAKEN`, PATCH không đổi gì thì không ghi.
- [x] `apps/api/test/support/sales-data.ts`, `apps/api/test/staff.e2e-spec.ts` -- helper tạo `Customer`, `Order` bằng Prisma; phủ mọi dòng Matrix, kiểm tra DB (hash, cờ, `revokedAt`, `deletedAt`, dòng audit) và không dòng audit nào chứa mật khẩu dạng rõ.
- [x] `apps/admin/src/api/staff.ts` -- `useStaffList(query)` (`keepPreviousData`) và các mutation `useCreateStaff`, `useUpdateStaff`, `useDeleteStaff`, `useResetStaffPassword`; body đi qua schema shared trước khi gửi; mutation thành công thì invalidate khóa `['staff']`.
- [x] `apps/admin/src/pages/staff/{staff-page.tsx,staff-form-drawer.tsx,temp-password-modal.tsx,staff-page.test.tsx}`, `router.tsx` -- trang theo Design Notes.
- [x] `docs/planning/architecture.md` §7.1 dòng Nhân viên -- ghi "chỉ tài khoản STAFF; Admin tạo bằng CLI"; §5 comment `creditedToId` bỏ "(schema Story 1.2 chưa có)".

**Acceptance Criteria:**
- Given ADMIN ở `/staff` với API trả hai nhân viên, when trang tải xong, then bảng có cột Họ tên, Tên đăng nhập, SĐT, Kích hoạt, Tỉ lệ HH, Số khách, Số đơn tháng, Doanh thu tháng và doanh thu hiện `1.250.000 ₫`.
- Given Drawer "Tạo nhân viên", when nhập username `An.Nguyen` và email `abc`, then hiện lỗi dưới ô Email và không gửi request; sửa email thành rỗng rồi bấm "Tạo nhân viên", then body có `username: 'an.nguyen'`, `email: null`, và bảng tải lại. When server trả `USERNAME_TAKEN`, then lỗi hiện dưới ô Tên đăng nhập.
- Given một dòng nhân viên, when tắt Switch "Kích hoạt", then gửi `PATCH /staff/:id {isActive:false}` và hiện "Đã tắt nhân viên.".
- Given bấm "Reset mật khẩu" và xác nhận, when server trả `{tempPassword}`, then modal hiện mật khẩu và nút "Sao chép"; đóng modal thì mật khẩu không còn trong DOM, và mở lại chỉ được bằng một lần reset mới.
- Given xóa nhân viên, when server trả 409 `STAFF_HAS_CUSTOMERS` với `customerCount: 2`, then hiện "Nhân viên còn 2 khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.".
- Given trang Nhật ký sau các thao tác của e2e, when lọc theo hành động, then có đủ 6 nhãn mới (đi qua `AUDIT_ACTION_LABELS`, spec shared kiểm tra mỗi action có nhãn).

## Implementation Notes

- Cài trực tiếp trong phiên (không dùng subagent: người dùng chưa cho phép).
- Shared: `schemas/fields.ts` giữ `trimmedText`, `PHONE_PATTERN` và thêm `PHONE_PATTERN_MESSAGE` (câu báo lỗi SĐT dùng ở cả settings và staff). `StaffListQuery` là kiểu output (giống `AuditLogQuery`). Phân trang của `staffListQuerySchema` lặp 2 dòng của `auditLogQuerySchema`: giữ lặp vì audit có `refine` riêng, chưa đáng tách.
- API: `USERNAME_TAKEN` trả `details: {}`, web admin gắn lỗi vào ô username theo mã. Audit `STAFF_CREATE` ghi `id, username, các trường sửa được, createdAt, mustChangePassword`. Số liệu dùng `groupBy` của Prisma; e2e xác nhận tổng doanh thu > int32 (3.500.000.000) vẫn đúng.
- `createdAt` của nhân viên lấy `now()` của DB (không theo `CLOCK`); chỉ `deletedAt` theo `CLOCK`.
- Admin: thêm `apiErrorDetails` vào `utils/api-error.ts` để đọc `customerCount`. `formatPercent` ở `pages/staff/format-percent.ts` (quy tắc react-refresh không cho export hàm từ file component). Drawer antd 6 dùng `size={480}`. Test layout "lets ADMIN open /staff" thêm API giả vì trang giờ gọi `GET /staff`.
- Kiểm tra drift: `prisma migrate diff --from-config-datasource --to-schema` trên DB test trả migration rỗng.

## Plan Change Log

## Review Triage Log

**Lượt 1 (lens `quick`, 2026-12-09):** high 0 · medium 1 · low 5 · false 0 · maybe-false 0.

| # | Phát hiện | Verdict | Route | Bằng chứng / xử lý |
|---|---|---|---|---|
| 1 | `staff.service.ts`: id UUID chữ hoa qua `UUID_PATTERN` (cờ `i`) rồi dùng nguyên chuỗi cho `lockUserTokens`, `AdminUserCache.invalidate`, `entityId` | medium | patch | `JwtAdminGuard` đọc cache theo `payload.sub` (id chữ thường từ DB), nên `invalidate('ABC…')` không xóa gì: token cũ còn dùng được tới 30 giây. Đã thêm `parseStaffId()` đổi id sang chữ thường ở mọi route `:id`, kèm 2 unit test. |
| 2 | `schemas/staff.ts`: thiếu `fullName` báo "Họ tên phải là chuỗi ký tự." (`trimmedText` đặt `error` cho cả `undefined`) | low | patch | Đã chạy thử: `shape.fullName.safeParse(undefined)` trả đúng câu đó, và Drawer tạo để trống họ tên sẽ gặp. Đã viết `fullName` riêng với "Nhập họ tên.", kèm test cho trường hợp thiếu và trường hợp chỉ có khoảng trắng. |
| 3 | `stats()` và `remove()` đếm khách theo `ownerId` mà không qua `CustomerScopeService` (AGENTS.md quy tắc 1); không ghi lại để Story 2.2 xử lý | low | defer | Intent (Never) loại `CustomerScopeService` và ma trận phạm vi khỏi story này. Endpoint chỉ cho ADMIN và chỉ trả số tổng hợp. Đã ghi vào `deferred-work.md` để Story 2.2 chuyển hai truy vấn này và thêm `/staff*` vào ma trận. |
| 4 | `staff.e2e-spec.ts`: bước chuyển khách dời `a2`, khách này không có đơn nào được tính, nên không chứng minh số liệu theo `creditedToId` | low | patch | Đúng: các đơn trên `a2` gồm đơn tháng sau, PENDING và VOIDED. Đã đổi sang chuyển `a1` (có đơn 1.000.000 tính cho A); số kỳ vọng giữ nguyên. |
| 5 | `staff-page.tsx`: xóa dòng duy nhất của trang cuối (page > 1) thì hiện trạng thái rỗng | low | reject | Có thật, nhưng chỉ gặp khi có hơn 20 nhân viên và xóa đúng dòng duy nhất của trang cuối. Cách sửa phải thêm nhánh điều chỉnh trang, nên bỏ qua theo quy tắc triage. |
| 6 | `staff-page.tsx`: tải lần đầu lỗi thì hiện Alert kèm bảng rỗng "Chưa có nhân viên nào…" | low | patch | Đúng: `isPending` false, `data` undefined, nên bảng hiện với `[]`. Đã chỉ render bảng khi có `data`; test lỗi kiểm thêm là không có bảng và không có câu rỗng. |
| 7 | `api/staff.ts`: sau `reset()`, mutation còn giữ `tempPassword` trong `MutationCache` tới `gcTime` (5 phút) | low | patch | `reset()` chỉ gỡ observer, mutation không còn observer thì được dọn sau `gcTime`. Đã đặt `gcTime: 0` cho `useResetStaffPassword`. |

## Design Notes

**Schema shared (`schemas/staff.ts`):**
- `fullName` trim 1–100; `username` trim → lowercase, 1–`ADMIN_USERNAME_MAX_LENGTH`, regex `^[a-z0-9][a-z0-9._-]*$` ("Tên đăng nhập chỉ gồm chữ không dấu, số và . _ -"); `password` `ADMIN_PASSWORD_MIN_LENGTH`–`MAX` ("Mật khẩu tạm phải có ít nhất 8 ký tự."), không trim.
- `phone` (≤30, `PHONE_PATTERN`), `zalo` (≤100), `email` (≤254, `z.email`, "Email không đúng định dạng."): `''` hoặc `null` → `null`.
- `commissionRate` số 0–100, tối đa 2 chữ số thập phân (`Math.round(v*100)/100 === v`), mặc định 0; `isActive` mặc định `true`.
- `staffUpdateSchema`: `fullName`, `phone`, `zalo`, `email`, `commissionRate`, `isActive` đều tùy chọn; khóa lạ (username, password, role) bị bỏ.
- `StaffItem = { id, username, fullName, phone, zalo, email, commissionRate: number, isActive, createdAt (ISO), customerCount, monthOrderCount, monthRevenue }`. `GET /staff` trả `Paginated<StaffItem>`, sắp `createdAt desc, id desc`.

**Số liệu tháng** (`staff-month.ts` + service), Prisma `groupBy`, không SQL thô, chỉ cho id của trang hiện tại:
```ts
const start = DateTime.fromJSDate(now, { zone: VN }).startOf('month');
const range = { gte: start.toJSDate(), lt: start.plus({ months: 1 }).toJSDate() };
prisma.order.groupBy({ by: ['creditedToId'], where: { status: 'COMPLETED', creditedToId: { in: ids }, paidAt: range },
  _count: { _all: true }, _sum: { amountReceived: true } });
prisma.customer.groupBy({ by: ['ownerId'], where: { ownerId: { in: ids }, deletedAt: null }, _count: { _all: true } });
```
Endpoint chỉ ADMIN và chỉ trả số tổng hợp (ngoại lệ AGENTS.md quy tắc 1); `CustomerScopeService` chưa có (Story 2.2).

**Ghi:**
- Tạo: `findFirst({ username, deletedAt: null })` → 409; thêm bắt `P2002` khi create (đua) → 409. Băm ngoài transaction. Audit `after` gồm các trường của item trừ số liệu, thêm `mustChangePassword: true`.
- PATCH: đọc bản ghi, bỏ trường bằng giá trị cũ (so `commissionRate` bằng `Number(decimal)`). Còn lại rỗng → trả item, không ghi. Chỉ đổi `isActive` → action `STAFF_ACTIVATE` / `STAFF_DEACTIVATE`, ngược lại `STAFF_UPDATE`; `before` / `after` chỉ các trường đổi. `isActive` thành false → thu hồi token trong cùng transaction.
- Reset: `generateTempPassword()`, `updateMany({ where: { id, role: STAFF, deletedAt: null } })`, `count === 0` → 404; audit `before/after` chỉ `mustChangePassword`.
- Xóa: trong transaction `lockUserTokens`, đếm khách chưa xóa → 409 kèm `{ customerCount }`; không có thì `deletedAt = clock.now()`, thu hồi token, audit `before {deletedAt:null}` / `after {deletedAt}`. Rủi ro chấp nhận: khách mới gán cho nhân viên đúng lúc xóa (Epic 2) không bị khóa chặn.
- id không phải UUID → 404 trước khi chạm DB (tránh lỗi Prisma 500).

**Trang Nhân viên:**
- Tiêu đề "Nhân viên", nút chính "Tạo nhân viên". Bảng phân trang server; rỗng: "Chưa có nhân viên nào. Tạo nhân viên đầu tiên" + nút; tải: Skeleton; lỗi: `Alert` `apiErrorMessage`.
- Cột Kích hoạt là `Switch` (`aria-label` "Kích hoạt {họ tên}", `loading` khi gửi); thông báo "Đã tắt nhân viên." / "Đã kích hoạt nhân viên.". Tỉ lệ HH hiện `10,5%`; Doanh thu tháng bằng `Money`.
- Cột Thao tác: "Sửa" (mở Drawer), "Reset mật khẩu" và "Xóa" qua `Popconfirm`.
- Drawer (480px) "Tạo nhân viên" / "Sửa nhân viên": Họ tên*, Tên đăng nhập* và Mật khẩu tạm* (chỉ khi tạo; sửa thì username hiện disabled), SĐT, Zalo, Email (help "Dùng để nhận link quên mật khẩu."), Tỉ lệ hoa hồng (%) `InputNumber`, Kích hoạt (chỉ khi tạo). Rule bằng `zodRule(shape.x)`. Lỗi server: `apiFieldErrors` → `form.setFields`; `USERNAME_TAKEN` → ô username. Nút [Hủy] [Tạo nhân viên | Lưu].
- Modal mật khẩu tạm: tiêu đề "Mật khẩu tạm của {họ tên}", mật khẩu font monospace, nút "Sao chép", dòng "Mật khẩu chỉ hiện một lần. Nhân viên phải đổi mật khẩu khi đăng nhập.". Mật khẩu chỉ nằm trong state của trang; đóng modal thì xóa state và `mutation.reset()`, không đưa vào cache query.

**Gom code lặp:** `trimmedText` và `PHONE_PATTERN` chuyển sang `schemas/fields.ts` vì đây là lần dùng thứ hai; email vẫn viết tại chỗ (settings không có email tùy chọn).

## Verification

**Commands:**
- `pnpm --filter api prisma validate` -- expected: schema hợp lệ.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `docker compose -f docker-compose.dev.yml up -d postgres-test && pnpm --filter api test:e2e` -- expected: tất cả xanh, gồm `staff.e2e-spec.ts` và `schema.e2e-spec.ts`.
- `pnpm --filter admin build` -- expected: build Vite thành công.

**Manual checks (if no CLI):**
- `migration.sql` mới chỉ có `ADD COLUMN "creditedToId"` và `CREATE INDEX "Order_creditedToId_paidAt_idx"`, không đụng partial unique index hay sequence của migration init.
