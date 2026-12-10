---
title: 'Story 2.5: Chi tiết khách, sửa, khóa, reset mật khẩu, xóa'
type: feature
ticket: '5'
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
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-chi-tiet-khach-sua-khoa-reset-mat-khau-xoa.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Có danh sách khách (Story 2.4) nhưng chưa có `GET/PATCH/DELETE /customers/:id`, khóa / mở khóa, reset mật khẩu, nhật ký theo khách và route admin `/customers/:id`: nút [Xem] dẫn tới trang 404, người dùng không sửa, khóa, reset hay xóa được khách.

**Approach:** Thêm vào `CustomersModule` sáu endpoint ghi / đọc theo phạm vi (`CustomerScopeService`), mỗi thao tác ghi khóa dòng khách trong một transaction và ghi đúng một bản ghi audit có `customerId`; `GET /customers/:id/audit` đọc qua `AuditLogsService` lọc `customerId`. Web admin: trang Chi tiết khách (đầu trang, tab Thông tin sửa được, khung 5 tab, tab Nhật ký), thao tác Khóa / Mở khóa / Reset mật khẩu / Xóa dùng chung cho đầu trang và menu ⋯ của dòng danh sách; Drawer Tạo khách chuyển về trang chi tiết.

## Boundaries & Constraints

**Always:** Mọi route `/customers/:id*` 404 `NOT_FOUND` khi id sai dạng UUID, không tồn tại, đã xóa mềm hoặc STAFF không phụ trách; 404 không ghi gì. Đọc khách bằng `scope.customerWhere(user, { id })`; kết thúc phiên lọc `customer: scope.customerWhere(user, { id })`. Thao tác ghi (PATCH, lock, unlock, reset-password, DELETE) chạy trong một `$transaction`: khóa dòng `SELECT … FOR UPDATE`, đọc lại trong phạm vi, ghi, rồi `audit.log(entry, tx)` với `entityType` `Customer`, `entityId` = `customerId` = id khách. Không đổi gì thì không ghi DB, không ghi audit. PATCH body là `z.strictObject` chỉ gồm `fullName`, `username`, `phone`, `email`, `note`, `maxDevices`; khóa khác (kể cả `code`, `createdById`, `ownerId`, `expiresAt`, `password`) → 400 `VALIDATION_ERROR`, không ghi DB. Username đổi thì trim + chữ thường, trùng khách chưa xóa khác (kiểm tra trước, P2002 lúc ghi) → 409 `USERNAME_TAKEN`. Khóa và xóa mềm không kết thúc phiên. Reset: mật khẩu tạm `generateTempPassword()` băm `hashPassword`, `mustChangePassword` true, mọi phiên đang mở (`endedAt` null) kết thúc `endedAt = clock.now()`, `endReason` `PASSWORD_RESET`; mật khẩu tạm chỉ có trong phản hồi `{ tempPassword }`, không vào audit, log, cache query. STAFF không nhận khóa `createdBy`, `owner` (PRD mục 3, như Story 2.4). `GET /audit-logs` giữ nguyên (chỉ ADMIN, query không nhận `customerId`).

**Never:** Không nút [Gia hạn] (Story 2.9), không mục "Đặt hạn tùy chỉnh", "Chuyển người phụ trách" (Story 2.11), không nội dung tab Giao dịch (2.12), Thiết bị và Phiên đăng nhập (3.7), Lịch sử đăng nhập (6.6), Sử dụng (6.5); tab khung không gọi API. Không khôi phục khách / Thùng rác (7.1), không envelope `LOCKED` / `DELETED` (3.3). Không đổi `expiresAt`, `firstActivatedAt`, `isTrial`, `currentPlanId`, `ownerId`, `createdById`, `code`. Không đổi schema Prisma, migration, `docs/planning/*`, `GET /settings/public`; không thêm thư viện.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Chi tiết | K của A (có ghi chú, gói, 1 máy chưa thu hồi); ADMIN rồi STAFF A gọi `GET /customers/:K` | 200 `CustomerDetail`: các trường của `CustomerListItem` + `note`, `firstActivatedAt`, `lockedReason`, `lockedAt`; ADMIN có `createdBy`, `owner`; STAFF A không có hai khóa đó | — |
| Ngoài phạm vi | STAFF B gọi GET, PATCH, DELETE, lock, unlock, reset-password, audit với K; id `abc`; id UUID không tồn tại; K' đã xóa mềm (ADMIN) | Dòng DB của K không đổi (`updatedAt`, `passwordHash`, `locked`, `deletedAt`), không thêm audit, phiên của K không đổi | 404 `NOT_FOUND`, `details` rỗng |
| Sửa | PATCH `{ fullName: 'Tên mới', username: 'Khach.Moi', phone: '0909 000 111', email: '', note: 'Ghi chú mới', maxDevices: 3 }` | 200, `username` `khach.moi`, `email` null; đúng một `CUSTOMER_UPDATE`, `before` / `after` chỉ gồm trường đổi | — |
| Không đổi | PATCH `{}`; PATCH các giá trị đang có (username khác hoa thường) | 200 dữ liệu như cũ, không thêm audit | — |
| Trường cấm | PATCH `{ code }`, `{ createdById }`, `{ ownerId }`, `{ expiresAt }`, `{ password }`, `{ fullName: 'X', ownerId }` | Không ghi DB, không audit; bốn cột cấm giữ nguyên | 400 `VALIDATION_ERROR` |
| Username trùng | username = username khách chưa xóa khác (khác hoa thường); = username khách đã xóa mềm | lần 1 không đổi; lần 2 200 | 409 `USERNAME_TAKEN` |
| Khóa | K có một phiên mở; lock `{ reason: '  Nợ phí  ' }` | 200 `status` `LOCKED`, `lockedReason` `Nợ phí`, `lockedAt` = now; phiên vẫn `endedAt` null; một `CUSTOMER_LOCK`. Khóa lại với lý do khác: lý do và `lockedAt` mới, thêm một `CUSTOMER_LOCK` | — |
| Khóa thiếu lý do | không body, `{}`, `{ reason: '' }`, `{ reason: '   ' }`, lý do > 500 ký tự | K không bị khóa, không audit | 400 `VALIDATION_ERROR`, field `reason` |
| Mở khóa | K đang khóa, hạn còn 30 ngày; rồi mở khóa lần nữa | lần 1: 200 `status` `ACTIVE`, `lockedReason` / `lockedAt` null, một `CUSTOMER_UNLOCK`; lần 2: 200, không audit | — |
| Reset | K có 2 phiên mở + 1 phiên đã kết thúc `LOGOUT`; khách khác có 1 phiên mở | 200 body chỉ `{ tempPassword }` (12 ký tự của `TEMP_PASSWORD_ALPHABET`); `verifyPassword(hash, tempPassword)` đúng, `mustChangePassword` true; 2 phiên mở `endReason` `PASSWORD_RESET`, `endedAt` = now; phiên `LOGOUT` và phiên khách khác không đổi; một `CUSTOMER_PASSWORD_RESET` (`after.endedSessions` 2); mật khẩu tạm không có trong bảng `AuditLog` và trong log JSON | — |
| Xóa | K có một phiên mở; `DELETE /customers/:K` | 204; `deletedAt` = now; `GET /customers` không có K; `GET /customers/:K` 404; phiên vẫn mở; một `CUSTOMER_DELETE`; tạo khách mới cùng username được 201 | — |
| Nhật ký | K có tạo (qua `POST /customers`), sửa, khóa, reset; khách khác có audit | `GET /customers/:K/audit?page=1&pageSize=2` → `{ items, total, page, pageSize }`, chỉ dòng `customerId` K, mới nhất trước, `total` = số dòng của K, phần tử cùng dạng `AuditLogItem`; STAFF A đọc 200; STAFF A `GET /audit-logs` 403 | `pageSize=101` → 400 |

</intent-contract>

## Code Map

- `apps/api/src/modules/customers/customers.service.ts` -- `ROW_SELECT` / `ADMIN_ROW_SELECT`, `toItem`, `isUniqueViolation`, `usernameTaken`, `create` (mẫu kiểm tra username trước + P2002). Thêm `get`, `update`, `lock`, `unlock`, `resetPassword`, `remove`, `audit`. `customers.controller.ts` (guard `JwtAdminGuard, RolesGuard`, không `@Roles`), `dto/customer.dto.ts`, `customers.module.ts` (thêm import `AuditLogsModule`).
- `apps/api/src/modules/staff/staff.service.ts` -- mẫu `update` (`changedFields`, `pick`, audit chỉ trường đổi, không đổi thì trả ngay), `resetPassword` (`generateTempPassword`, `hashPassword` ngoài transaction), `remove`; `staff.controller.ts` (`@HttpCode(HttpStatus.OK)` cho POST reset, `NO_CONTENT` cho DELETE).
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere(user, extra)`, `parseUuid` (`common/validation/uuid.ts`). Không sửa.
- `apps/api/src/modules/settings/settings.service.ts:270-290` -- mẫu `$queryRaw … FOR UPDATE` trong transaction.
- `apps/api/src/common/auth/password.ts` -- `generateTempPassword`, `TEMP_PASSWORD_ALPHABET`, `hashPassword`, `verifyPassword`. `common/audit/audit-record.ts` -- `SENSITIVE_KEYS` đã che `tempPassword`, `password`, `passwordHash`.
- `apps/api/src/modules/audit-logs/audit-logs.service.ts` (`auditLogWhere`, `list`), `audit-logs.module.ts` (chưa export service), `audit-logs.service.spec.ts`.
- `apps/api/prisma/schema.prisma:116` `Customer` (`locked`, `lockedReason`, `lockedAt`, `mustChangePassword`, `deletedAt`, `firstActivatedAt`), `:254` `ClientSession` (`endedAt`, `endReason`), `:62` `SessionEndReason.PASSWORD_RESET`, `:232` `Device`. Bảng tên `"Customer"`. Không sửa.
- `packages/shared/src/schemas/customers.ts` -- `fullNameText`, `usernameText`, `optionalPhone`, `optionalEmail`, `optionalText(trimmedText(…))`, `maxDevices`, `CustomerListItem`, `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`; `schemas/audit-logs.ts` (`Paginated`, `AuditLogItem`); `audit-actions.ts` + spec.
- `apps/api/test/support/sales-data.ts` (`createCustomer` có `expiresAt`, `locked`, `currentPlanId`), `support/scope-actors.ts`, `support/capture-stream.ts` + `test/logging.e2e-spec.ts` (đọc log JSON: `LOG_LEVEL=info`, `createTestApp({ logDestination })`), `test/customers.e2e-spec.ts` (mẫu `FakeClock`, `apiError`, `errorFields`), `test/staff.e2e-spec.ts:282` (mẫu e2e reset), `test/scope-matrix.e2e-spec.ts` (chú thích đầu file: route ghi nhiều vai trò cùng 204 khai báo `ScopeRow` riêng).
- `apps/admin/src/router.tsx` (thêm route `/customers/:id`), `navigation.ts` `pageForPath` (đã chọn "Khách hàng" cho `/customers/x`; không sửa).
- `apps/admin/src/api/customers.ts`, `api/staff.ts` (`useResetStaffPassword` `gcTime: 0` + `reset()` khi đóng modal), `api/audit-logs.ts`.
- `apps/admin/src/pages/customers/customers-page.tsx` (cột Thao tác), `customer-create-drawer.tsx` (`PasswordField`, `showError`, `onSuccess` đóng tại chỗ), `customers-page.test.tsx` (fixture `MOT`, test "creates a customer … closes it and reloads the list").
- `apps/admin/src/pages/staff/temp-password-modal.tsx` (`ONE_TIME_NOTE` cố định cho nhân viên), `staff-page.tsx`, `staff-page.test.tsx:263`.
- `apps/admin/src/pages/audit/audit-diff.tsx`, `audit-page.tsx` (`actorName`, `actorText`, cột Thời gian / Người thực hiện / Hành động, `expandable`).
- `apps/admin/src/components/status-tag.tsx`, `days-left-tag.tsx`, `customer-color.ts`, `date-time-text.tsx`, `hooks/use-me.ts`, `hooks/use-warn-days.ts`, `utils/vn-time.ts` (`formatVnDate`), `utils/api-error.ts` (`apiErrorCode`, `apiFieldErrors`), `utils/zod-rule.ts`, `test-utils.tsx` (`renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/customers.ts`, `customers.spec.ts` -- thêm `customerUpdateSchema`, `customerLockSchema`, `customerAuditQuerySchema`, `CUSTOMER_LOCK_REASON_MAX_LENGTH`, `CustomerDetail`, `CustomerTempPassword` theo Design Notes; spec phủ khóa lạ / cấm bị từ chối, `{}` hợp lệ, username chữ thường, `email: ''` → null, `maxDevices` null / 0 bị từ chối, lý do trống / toàn dấu cách / thiếu / quá dài, `pageSize` > 100.
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `CUSTOMER_UPDATE` 'Sửa khách', `CUSTOMER_LOCK` 'Khóa khách', `CUSTOMER_UNLOCK` 'Mở khóa khách', `CUSTOMER_PASSWORD_RESET` 'Reset mật khẩu khách', `CUSTOMER_DELETE` 'Xóa khách'.
- [x] `apps/api/src/modules/audit-logs/audit-logs.service.ts`, `audit-logs.module.ts`, `audit-logs.service.spec.ts` -- `auditLogWhere` nhận thêm `customerId?` (đặt `where.customerId`); `list(query)` nhận kiểu `AuditLogQuery & { customerId?: string }`; module export `AuditLogsService`. Spec: `customerId` vào `where`.
- [x] `apps/api/src/modules/customers/dto/customer.dto.ts`, `customers.controller.ts`, `customers.module.ts`, `customers.service.ts` -- route và service theo Design Notes (`GET :id`, `PATCH :id`, `DELETE :id` 204, `POST :id/lock|unlock|reset-password` 200, `GET :id/audit`).
- [x] `apps/api/src/modules/customers/customers.service.spec.ts` -- Prisma giả: PATCH không đổi gì thì không gọi `update` / audit; username trùng (loại chính khách) → 409; `before` / `after` chỉ trường đổi; reset: audit không chứa mật khẩu tạm, `clientSession.updateMany` có `customer: scope.customerWhere(user, { id })`, `endedAt: null`, `endReason: 'PASSWORD_RESET'`; mở khóa khách không khóa không ghi; id sai dạng → 404 trước khi chạm DB; STAFF không nhận `createdBy` / `owner`.
- [x] `apps/api/test/support/sales-data.ts` -- `createDevice(prisma, { customerId, revokedAt? })` (fingerprint hex 64 ký tự khác nhau), `createClientSession(prisma, { customerId, deviceId, endedAt?, endReason? })` (`tokenHash` duy nhất).
- [x] `apps/api/test/customer-detail.e2e-spec.ts` -- mọi dòng I/O Matrix qua HTTP với `FakeClock`; app tạo một lần với `LOG_LEVEL=info` và `CaptureStream` (như `logging.e2e-spec.ts`) để kiểm log không chứa mật khẩu tạm; TCCN 7: mỗi thao tác hợp lệ của TCCN 2–5 thêm đúng một audit có `customerId` K (đếm theo `prisma.auditLog`).
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `customerToDeleteByA` (của A), `customerToDeleteByAdmin`; dòng: `GET /customers/:customerA` 200/404/200; `PATCH` (`{ fullName: 'Khách đã sửa' }`) 200/404/200; `POST …/lock` (`{ reason: 'Kiểm tra phạm vi' }`), `…/unlock`, `…/reset-password` 200/404/200; `GET …/audit` 200/404/200; `DELETE` ba `ScopeRow` riêng: staffA `:customerToDeleteByA` 204, staffB `:customerA` 404, admin `:customerToDeleteByAdmin` 204.
- [x] `apps/admin/src/components/temp-password-modal.tsx` (chuyển từ `pages/staff/`), `pages/staff/staff-page.tsx` -- thêm prop `note`; trang Nhân viên truyền câu cũ (test nhân viên không đổi), khách dùng "Mật khẩu chỉ hiện một lần. Khách phải đổi mật khẩu khi đăng nhập phần mềm.".
- [x] `apps/admin/src/components/audit-diff.tsx` (chuyển từ `pages/audit/`), `utils/audit-actor.ts` (`actorName`, `actorText` chuyển từ `audit-page.tsx`), `pages/audit/audit-page.tsx` -- dùng chung cho trang Nhật ký và tab Nhật ký; hành vi trang Nhật ký không đổi.
- [x] `apps/admin/src/api/customers.ts` -- `fetchCustomer`, `updateCustomer` (parse `customerUpdateSchema`), `lockCustomer`, `unlockCustomer`, `resetCustomerPassword`, `deleteCustomer`, `fetchCustomerAudit`; hook `useCustomer(id)` (key `['customers','detail',id]`), `useCustomerAudit(id, query)` (`keepPreviousData`), `useUpdateCustomer`, `useLockCustomer`, `useUnlockCustomer`, `useDeleteCustomer` (xong thì invalidate `['customers']`), `useResetCustomerPassword` (`gcTime: 0`, invalidate `['customers']`).
- [x] `apps/admin/src/pages/customers/customer-actions.tsx`, `customer-lock-modal.tsx` -- thao tác dùng chung theo Design Notes.
- [x] `apps/admin/src/pages/customers/customer-edit-drawer.tsx` -- Drawer "Sửa thông tin khách" 560px: Họ tên*, Username*, Số điện thoại, Email, Ghi chú, Số máy tối đa*; điền sẵn; `zodRule(customerUpdateSchema.shape.x)`; 409 → lỗi ở ô Username; thành công `message.success('Đã lưu thông tin khách.')`, đóng.
- [x] `apps/admin/src/pages/customers/customer-detail-page.tsx`, `customer-audit-tab.tsx`, `apps/admin/src/router.tsx` -- trang theo Design Notes; route `<Route path="/customers/:id" …>` trong `AdminLayout`, ngoài `RequireRole`.
- [x] `apps/admin/src/pages/customers/customers-page.tsx`, `customer-create-drawer.tsx` -- cột Thao tác: [Xem] + `CustomerActions` dạng dòng; tạo khách thành công thì `navigate('/customers/' + created.id)`.
- [x] `apps/admin/src/pages/customers/customer-detail-page.test.tsx`, `customers-page.test.tsx` -- các AC trang bên dưới; sửa test tạo khách của Story 2.4 sang "chuyển về trang chi tiết".
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation <entry id> "<note>"` cho entry 7 (Drawer Tạo khách giờ chuyển về chi tiết; "Chờ thanh toán" mở Modal QR), 9 (đầu trang chi tiết chưa có [Gia hạn], chỗ đặt ở `customer-detail-page.tsx`), 11 (`CustomerActions` là chỗ thêm "Đặt hạn tùy chỉnh", "Chuyển người phụ trách"), 12 (tab Giao dịch đang là khung); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given ADMIN mở `/customers/:id` của khách đang hoạt động còn 31 ngày, when trang tải xong, then đầu trang có tên, mã, `StatusTag`, "Hết hạn dd/mm/yyyy · còn 31 ngày", nút [Khóa] và [⋯]; tab Thông tin có các trường, Người tạo, Người phụ trách, Ngày tạo, Ngày kích hoạt đầu tiên; có đủ 7 tab theo thứ tự Thông tin, Giao dịch, Thiết bị, Phiên đăng nhập, Lịch sử đăng nhập, Sử dụng, Nhật ký; mục menu "Khách hàng" được chọn; given STAFF, then không có Người tạo, Người phụ trách.
- Given API trả 404, when mở `/customers/:id`, then hiện "Không tìm thấy khách hàng." kèm nút về danh sách; given đang tải, then hiện Skeleton.
- Given tab Thông tin, when bấm [Sửa thông tin], đổi họ tên rồi [Lưu], then `PATCH /customers/:id` chỉ có sáu khóa cho phép, Drawer đóng; when API trả 409 `USERNAME_TAKEN`, then lỗi ở ô Username, Drawer còn mở.
- Given khách chưa khóa, when bấm [Khóa] và bấm xác nhận khi ô Lý do trống, then không có request; when nhập lý do, then `POST …/lock` có `{ reason }`; given khách bị khóa, then đầu trang hiện lý do và nút [Mở khóa], xác nhận thì `POST …/unlock`.
- Given menu ⋯, when chọn Reset mật khẩu và xác nhận, then modal hiện mật khẩu tạm, nút Sao chép gọi `navigator.clipboard.writeText` với mật khẩu đó; when bấm Đóng, then mật khẩu không còn trong `document.body`.
- Given menu ⋯, when chọn Xóa và xác nhận, then gửi `DELETE /customers/:id` và về `/customers`; when bấm Hủy, then không có request.
- Given tab Nhật ký, when mở tab, then gọi `GET /customers/:id/audit?page=1&pageSize=20`, bảng có Thời gian, Người thực hiện, Hành động (nhãn tiếng Việt), mở dòng thấy bảng Trước / Sau; tab Giao dịch, Thiết bị, Phiên đăng nhập, Lịch sử đăng nhập, Sử dụng không gọi API.
- Given danh sách khách, when mở ⋯ của một dòng, then có Khóa (hoặc Mở khóa với khách bị khóa), Reset mật khẩu, Xóa; given Drawer Tạo khách, when tạo thành công, then về `/customers/<id mới>`.
- Given ma trận phạm vi, when chạy `pnpm --filter api test:e2e -- scope-matrix`, then có thêm 21 test `/api/admin/customers/:id*` xanh; e2e `customers`, `audit-logs`, `staff` xanh.

## Implementation Notes

- Cài trực tiếp trong phiên, không giao plan cho subagent. Không thêm thư viện. Không đổi schema Prisma, migration, `docs/planning/*`, `GET /settings/public`, `GET /audit-logs` (query vẫn bỏ khóa `customerId`; e2e kiểm tổng có và không có `customerId` bằng nhau).
- Shared: `maxDevicesRequired` tách khỏi `maxDevices` của tạo (`.nullish()`), sửa khách dùng bản không nullish. Thêm kiểu `CustomerUpdateInput` / `CustomerUpdate`, `CustomerLockInput` / `CustomerLock`, `CustomerAuditQueryInput` / `CustomerAuditQuery`.
- API:
  - `parseCustomerId` chạy ở đầu mỗi method (trước `settings.get`, trước băm mật khẩu và trước `$transaction`), nên `lockInScope(tx, user, id)` nhận id đã parse thay vì `rawId` như Design Notes; hành vi như nhau, id sai dạng trả 404 trước khi chạm DB (unit test kiểm `$transaction` và `findFirst` không được gọi).
  - `DETAIL_SELECT` có thêm `mustChangePassword` (cho `before` của nhật ký reset; `toDetail` không trả ra API). Ghi bằng `tx.customer.update({ select: detailSelect(user) })` nên một truy vấn vừa ghi vừa trả chi tiết.
  - `update` không đổi gì vẫn khóa dòng trong transaction rồi trả ngay (không `update`, không audit). Kiểm tra username trùng chạy trong transaction, sau khi khóa dòng.
  - `CustomerLockDto` = `z.preprocess((body) => body ?? {}, customerLockSchema)`: body-parser 2 để `req.body` là `undefined` khi request không có body, nếu không thì lỗi nằm ở path rỗng thay vì `reason` (I/O Matrix "không body").
  - `resetPassword` băm mật khẩu tạm trước transaction như Design Notes, nên request ngoài phạm vi (STAFF B) vẫn tốn một lần Argon2 trước khi nhận 404. Chấp nhận, không thêm truy vấn kiểm tra trước.
  - Method đọc nhật ký tên `auditLog` (trùng tên field `audit` là `AuditService`); route vẫn là `GET /customers/:id/audit`.
- Test hỗ trợ: `createCustomer` nhận thêm `email`, `note`, `firstActivatedAt`, `lockedReason`, `lockedAt`. `createDevice` (fingerprint là số thứ tự hex đủ 64 ký tự), `createClientSession` (`tokenHash` `e2e-session-<n>` đủ 64 ký tự).
- E2E `customer-detail.e2e-spec.ts`: 24 test, một app với `FakeClock` + `CaptureStream` ở `LOG_LEVEL=info`. Kiểm mật khẩu tạm không có trong mọi dòng `AuditLog`, mọi dòng log JSON (sau khi có dòng log của request reset), chi tiết và nhật ký. Ma trận phạm vi thêm đúng 21 test (39 → 60).
- Admin:
  - Gom code thêm `utils/label-of.ts` (`labelOf`, chuyển từ `audit-page.tsx`) vì tab Nhật ký cũng cần "mã lạ hiện nguyên". `TempPasswordModal`, `AuditDiff` chuyển bằng `git mv`; `ONE_TIME_NOTE` của nhân viên chuyển sang `staff-page.tsx`.
  - Nút [⋯] là chữ "⋯" với `aria-label="Thao tác khác"` (admin không phụ thuộc trực tiếp `@ant-design/icons`, không thêm thư viện).
  - `useDeleteCustomer` invalidate `['customers']` trừ query có `queryKey[2] === id` (chi tiết, nhật ký của khách vừa xóa): tránh tải lại chi tiết đã 404 làm trang nháy "Không tìm thấy" trước khi về danh sách. Test kiểm chỉ có một `GET /customers/:id`.
  - Trang chi tiết: 404 (`NOT_FOUND`) ưu tiên trước dữ liệu cũ; lỗi khác khi chưa có dữ liệu thì `Alert`. Tab Nhật ký chỉ render khi `activeKey` là `audit` (Tabs điều khiển bằng state).
  - Drawer sửa: điền lại form chỉ khi mở (`useEffect` theo `[open, form]`, có `eslint-disable-next-line react-hooks/exhaustive-deps` kèm lý do) để chi tiết tải lại không đè giá trị đang sửa.
  - Hộp xác nhận `modal.confirm` của antd 6 có tiêu đề hai lần trong DOM (tiêu đề modal và tiêu đề confirm): helper test `dialog()` lấy phần tử đầu tiên.
- Ticket 7, 9, 11, 12 đã nhận note (`uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation <id> …`), ghi vào `## Notes` của từng file story.
- Kiểm tra cục bộ (2026-12-10):
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 308 (12 file), api 571 (33 suite), admin 311 (25 file), vn-tz 107, đều xanh.
  - `pnpm --filter api test:e2e -- customer-detail customers scope-matrix audit-logs staff`: 5 suite, 167 test xanh.
  - `pnpm --filter api test:e2e` (toàn bộ): 26 suite, 454 test xanh.
- Chưa làm: kiểm thử thủ công trang `/customers/:id` trên trình duyệt thật; chỉ có test jsdom. Trường `status` của plan giữ nguyên `in-progress` (để luồng điều phối cập nhật).
- Sau review (2026-12-10):
  - `createClientSession` đổi `tokenHash` thành `session-<n đệm trái 56 chữ số>` (trước đó đệm phải nên n=1 và n=10 trùng nhau).
  - JSDoc của `CustomerCreateDrawer` ghi Story 2.8 (không phải 2.7) là story mở Modal QR cho "Chờ thanh toán".
  - Note của ticket 7 (ghi sai rằng Story 2.7 mở Modal QR, trái Notes của chính ticket 7) được thay: trả file ticket 7 về bản ở baseline rồi ghi lại note đúng bằng `tickets.py note … 7`; thêm note cho ticket 8 (Story 2.8 đổi riêng "Chờ thanh toán" sang mở Modal QR, chỗ sửa ở `customer-create-drawer.tsx`).

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 4, false 1, maybe-false 0
- findings:
  - `[low]` `[patch]` `createClientSession` (`apps/api/test/support/sales-data.ts`) tạo `tokenHash` bằng `padEnd(64, '0')`, nên n=1 và n=10 (2 và 20, …) trùng nhau trên cột `@unique`; test nào tạo phiên ở số đếm k và 10k sẽ lỗi P2002 — đã kiểm: `"e2e-session-1".padEnd(64,'0') === "e2e-session-10".padEnd(64,'0')`. Đã sửa: `session-${String(n).padStart(56, '0')}` (64 ký tự, mỗi n một chuỗi); e2e `customer-detail` 24/24 và toàn bộ e2e 454 test xanh.
  - `[low]` `[patch]` JSDoc của `CustomerCreateDrawer` và note mới ở ticket 7 gán việc mở Modal QR cho Story 2.7, trái ticket 7 (dòng 71, 90: Modal QR là Story 2.8; trước 2.8 thì chuyển về trang chi tiết) — agent làm 2.7 có thể đi mở modal chưa tồn tại. Đã sửa: JSDoc ghi Story 2.8; file ticket 7 trả về bản baseline (bỏ note sai của build này) rồi ghi note đúng qua `tickets.py note`; thêm note cho ticket 8 (`story-vietqr.md`).
  - `[false]` `[reject]` STAFF nhận nguyên `AuditLogItem` (tên người thực hiện, `ip`, `userAgent`, `after.createdById` / `ownerId` của `CUSTOMER_CREATE`) ở `GET /customers/:id/audit`, được cho là trái PRD mục 3 — không phải lỗi: PRD mục 3 cho nhân viên "thấy nhật ký trong trang chi tiết khách của mình"; dòng "Xem cột Người tạo, Người phụ trách" của PRD nói về cột của khách, không về người thực hiện của nhật ký; Notes của ticket chốt "dùng lại dạng phần tử của `GET /audit-logs`"; không tài liệu nào ẩn IP hay user agent với nhân viên. Ghi vào rủi ro còn lại để PO quyết có lược `ip` / `userAgent` cho STAFF hay không.
  - `[low]` `[reject]` `useDeleteCustomer` (`apps/admin/src/api/customers.ts`) so `queryKey[2]` với id chữ thường từ API: mở `/customers/<UUID viết hoa>` rồi xóa thì trang nháy "Không tìm thấy" trước khi về danh sách; xóa từ menu ⋯ của dòng thì chi tiết đã cache của khách đó còn tới 5 phút (quay lại bằng nút Back thấy dữ liệu cũ rồi tải lại ra 404) — có thật nhưng hiếm trong dùng hằng ngày (link trong app luôn dùng id chữ thường; trường hợp Back thì `refetchOnMount` đưa về 404 ngay), sửa cần chuẩn hóa id và xử lý xóa query khỏi cache, không phải sửa trực tiếp.
  - `[low]` `[reject]` Trang chi tiết ghép `useParams().id` (đã giải mã) thẳng vào đường dẫn API, nên URL tự chế `/customers/..%2Fstaff` gọi `GET /api/admin/staff` và render dữ liệu sai dạng — có thật nhưng chỉ xảy ra với URL cố ý tạo, chỉ là GET dưới quyền của chính người dùng, thao tác ghi dùng `customer.id` từ phản hồi; sửa cần thêm kiểm tra UUID (guard mới), không phải sửa trực tiếp.

## Design Notes

- Shared (`customers.ts`):

```ts
export const customerUpdateSchema = z.strictObject({
  fullName: fullNameText(CUSTOMER_FULL_NAME_MAX_LENGTH).optional(),
  username: customerUsernameSchema.optional(),
  phone: optionalPhone(CUSTOMER_PHONE_MAX_LENGTH).optional(),
  email: optionalEmail(CUSTOMER_EMAIL_MAX_LENGTH).optional(),
  note: optionalText(trimmedText('Ghi chú', CUSTOMER_NOTE_MAX_LENGTH)).optional(),
  maxDevices: maxDevicesRequired.optional(), // như `maxDevices` của tạo nhưng không nullish
});
export const customerLockSchema = z.object({ reason: z.string({ error: 'Nhập lý do khóa.' }).trim()
  .min(1, { error: 'Nhập lý do khóa.' }).max(500, { error: 'Lý do tối đa 500 ký tự.' }) });
export const customerAuditQuerySchema = z.object({ page, pageSize }); // như staffListQuerySchema
export interface CustomerDetail extends CustomerListItem {
  note: string | null; firstActivatedAt: string | null; lockedReason: string | null; lockedAt: string | null;
}
export interface CustomerTempPassword { tempPassword: string }
```

- Service: `DETAIL_SELECT = { ...ROW_SELECT, note, firstActivatedAt, lockedReason, lockedAt }` (+ `createdBy`, `owner` khi ADMIN); `toDetail(row) = { ...toItem(row, now, warnDays), note, firstActivatedAt?.toISOString() ?? null, lockedReason, lockedAt?.toISOString() ?? null }`. Mọi thao tác ghi đi qua một helper khóa dòng trong phạm vi:

```ts
private async lockInScope(tx: Prisma.TransactionClient, user: AdminMe, rawId: string) {
  const id = parseUuid(rawId);
  if (id === null) throw notFound();
  await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const row = await tx.customer.findFirst({ where: this.scope.customerWhere(user, { id }), select: … });
  if (!row) throw notFound();
  return row;
}
```

- `update`: so từng trường gửi lên với giá trị hiện tại (như `StaffService.changedFields`); username đổi thì `findFirst({ username, deletedAt: null, id: { not: id } })` → 409 trước khi ghi; `tx.customer.update({ where: { id } })`; P2002 → 409. Trả `CustomerDetail`.
- `lock`: luôn ghi `{ locked: true, lockedReason: reason, lockedAt: now }` (khóa lại = đổi lý do và mốc), audit `before` / `after` ba trường đó. `unlock`: khách không khóa thì trả chi tiết, không ghi; ngược lại `{ locked: false, lockedReason: null, lockedAt: null }`. Cả hai trả `CustomerDetail`.
- `resetPassword`: sinh và băm mật khẩu tạm trước transaction (Argon2 chậm, không giữ khóa dòng); trong transaction: `lockInScope`, `update { passwordHash, mustChangePassword: true }`, `clientSession.updateMany({ where: { endedAt: null, customer: scope.customerWhere(user, { id }) }, data: { endedAt: now, endReason: SessionEndReason.PASSWORD_RESET } })`, audit `before { mustChangePassword }`, `after { mustChangePassword: true, endedSessions: count }`.
- `remove`: `deletedAt = clock.now()`, audit `before { deletedAt: null }`, `after { deletedAt }`; không đụng phiên, thiết bị.
- `audit(rawId, query, user)`: khách phải trong phạm vi (`findFirst` select `id`, 404 nếu không) rồi `auditLogs.list({ page, pageSize, customerId: id })`.
- Gom code: `TempPasswordModal` và `AuditDiff` / `actorText` có người dùng thứ hai nên chuyển vào `components/` / `utils/` (AGENTS.md: component dùng chung ở `components/`). Không gom service ghi của staff và khách (khác bảng, khác phạm vi).
- `customer-actions.tsx`: `CustomerActions({ customer: { id, fullName, status }, placement: 'header' | 'row' })`. `header`: Button [Khóa] / [Mở khóa] (theo `status === LOCKED`) + Dropdown [⋯] gồm Reset mật khẩu, Xóa (danger). `row`: Dropdown [⋯] gồm Khóa / Mở khóa, Reset mật khẩu, Xóa. Xác nhận bằng `modal.confirm` của `App.useApp()`: Mở khóa "Mở khóa khách {tên}?"; Reset "Reset mật khẩu của {tên}?" + "Mật khẩu cũ hết hiệu lực và mọi phiên phần mềm đang mở bị đăng xuất."; Xóa "Xóa khách {tên}?" + "Khách không đăng nhập được nữa. Khôi phục được từ Thùng rác." (okText "Xóa", danger). Khóa mở `CustomerLockModal` (TextArea Lý do bắt buộc, `zodRule(customerLockSchema.shape.reason)`, nút "Khóa"). Thông báo: "Đã khóa khách.", "Đã mở khóa khách.", "Đã xóa khách."; lỗi `message.error(apiErrorMessage(err))`. Xóa ở `header` thì `navigate('/customers')`. Reset xong render `TempPasswordModal`; đóng thì gỡ modal và `reset()` mutation.
- Trang chi tiết: `useParams().id`; đầu trang `Title` "{fullName}" + `Text` mã + `StatusTag` (`isTrial`) + dòng hạn: `expiresAt` null → "Chưa kích hoạt"; `daysLeft > 0` → "Hết hạn {dd/mm/yyyy} · còn N ngày"; `0` → "… · hết hạn hôm nay"; `< 0` → "… · quá hạn N ngày". Khách bị khóa: `Alert` warning "Đang bị khóa. Lý do: {lockedReason}". Tab Thông tin: `Descriptions` (Mã, Họ tên, Username, Số điện thoại, Email, Ghi chú, Số máy tối đa, Máy đang dùng, Gói, Người tạo*, Người phụ trách*, Ngày tạo, Ngày kích hoạt đầu tiên, Đăng nhập cuối; trống là "—") + nút [Sửa thông tin]. Năm tab khung: `Empty` "Nội dung tab này sẽ có ở bản cập nhật sau.". Tab Nhật ký render `CustomerAuditTab` chỉ khi tab được chọn (`destroyOnHidden` hoặc `activeKey`), phân trang server, `pageSize` mặc định 20, cột Thời gian (`DateTimeText`), Người thực hiện (`actorText`), Hành động (`AUDIT_ACTION_LABELS`, mã lạ hiện nguyên), `expandable` → `AuditDiff`. 404 → `Result` 404 "Không tìm thấy khách hàng." + nút "Về danh sách khách"; lỗi khác → `Alert`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (customers, audit-actions).
- `pnpm --filter api test -- customers audit-logs` -- expected: xanh.
- `pnpm --filter api test:e2e -- customer-detail customers scope-matrix audit-logs staff` -- expected: xanh (Docker `postgres-test`).
- `pnpm --filter admin test -- customers staff audit` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.

## Auto Run Result

- Status: built
- Tóm tắt: thêm chi tiết khách và các thao tác trên một khách theo phạm vi: `GET/PATCH/DELETE /api/admin/customers/:id`, `POST …/lock`, `…/unlock`, `…/reset-password`, `GET …/audit`. Mọi thao tác ghi khóa dòng khách (`SELECT … FOR UPDATE`), đọc lại qua `CustomerScopeService.customerWhere`, ghi đúng một audit (`CUSTOMER_UPDATE`, `CUSTOMER_LOCK`, `CUSTOMER_UNLOCK`, `CUSTOMER_PASSWORD_RESET`, `CUSTOMER_DELETE`) có `customerId`; ngoài phạm vi / đã xóa / sai dạng 404 không ghi gì. PATCH là `strictObject` 6 trường (trường cấm 400), username trùng 409. Khóa và xóa mềm không kết thúc phiên; reset mật khẩu sinh mật khẩu tạm một lần, bật `mustChangePassword`, kết thúc mọi phiên mở với `PASSWORD_RESET`. Web admin: trang `/customers/:id` (đầu trang, tab Thông tin sửa được, 5 tab khung, tab Nhật ký), thao tác dùng chung cho đầu trang và menu ⋯ của danh sách, Drawer Tạo khách chuyển về trang chi tiết.
- File đã đổi:
  - `packages/shared/src/schemas/customers.ts` (+ spec): schema sửa, khóa, query nhật ký; kiểu `CustomerDetail`, `CustomerTempPassword`.
  - `packages/shared/src/audit-actions.ts` (+ spec): 5 hành động `CUSTOMER_*` mới kèm nhãn.
  - `apps/api/src/modules/audit-logs/audit-logs.service.ts`, `audit-logs.module.ts` (+ spec): lọc theo `customerId`, export service.
  - `apps/api/src/modules/customers/` (`customers.controller.ts`, `customers.service.ts`, `customers.module.ts`, `dto/customer.dto.ts`, `customers.service.spec.ts`): 7 route mới và unit test.
  - `apps/api/test/customer-detail.e2e-spec.ts`: 24 test e2e phủ mọi dòng I/O Matrix (gồm mật khẩu tạm không có trong `AuditLog` và log JSON).
  - `apps/api/test/scope-matrix.e2e-spec.ts`: 21 dòng `/api/admin/customers/:id*`; `test/support/sales-data.ts`: `createDevice`, `createClientSession`, thêm tùy chọn cho `createCustomer`.
  - `apps/admin/src/pages/customers/` (`customer-detail-page.tsx`, `customer-actions.tsx`, `customer-lock-modal.tsx`, `customer-edit-drawer.tsx`, `customer-audit-tab.tsx`, `customer-detail-page.test.tsx`, `customers-page.tsx`, `customer-create-drawer.tsx`, `customers-page.test.tsx`), `router.tsx`, `api/customers.ts`: trang chi tiết, thao tác, hook, test.
  - `apps/admin/src/components/temp-password-modal.tsx`, `components/audit-diff.tsx` (chuyển từ `pages/`), `utils/audit-actor.ts`, `utils/label-of.ts`, `pages/audit/audit-page.tsx`, `pages/staff/staff-page.tsx`: gom code dùng chung.
  - Ticket 7, 8, 9, 11, 12: note cho story sau (qua `tickets.py note`).
- Review (quick, 1 lượt): 5 phát hiện. Patch 2 (low: `tokenHash` của `createClientSession` trùng giữa n và 10n; low: chú thích và note ticket 7 gán Modal QR cho Story 2.7 thay vì 2.8). Hoãn 0. Bác bỏ 3: false (STAFF nhận nguyên `AuditLogItem` của nhật ký khách: đúng PRD mục 3 và Notes của ticket, ghi rủi ro cho PO), low (`useDeleteCustomer` so id khác hoa thường / cache chi tiết sau khi xóa từ dòng: hiếm, sửa không trực tiếp), low (id trên URL ghép thẳng vào đường dẫn API: chỉ với URL tự chế, chỉ GET, sửa cần guard mới).
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 0, low 2.
- Kiểm thử (sau patch): `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 308, api 571, admin 311, `test:vn-tz` 107); `pnpm --filter api test:e2e` xanh 26 suite / 454 test (`customer-detail` 24, `scope-matrix` 60 = thêm 21). Ma trận I/O: mọi dòng có test e2e chạy và xanh.
- Rủi ro còn lại: STAFF đọc nhật ký khách thấy tên, IP, user agent của ADMIN / người khác đã thao tác (đúng dạng `AuditLogItem` theo ticket; PO quyết có lược `ip` / `userAgent` cho STAFF không). Reset mật khẩu ngoài phạm vi vẫn tốn một lần băm Argon2 trước khi trả 404. Xóa khách khi đang ở URL có UUID viết hoa làm trang nháy "Không tìm thấy" trước khi về danh sách. Chưa thử tay trang `/customers/:id` trên trình duyệt thật (chỉ test jsdom). Kiểm tra thủ công VietQR không áp dụng cho story này.
