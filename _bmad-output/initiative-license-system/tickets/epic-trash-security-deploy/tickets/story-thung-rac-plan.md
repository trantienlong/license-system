---
title: 'Story 7.1: Thùng rác'
type: feature
ticket: '1'
created: '2026-12-13'
status: built
baseline_revision: 'ca4ee55744b8ec9400d7be15a2784f54071df02b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/tickets/story-thung-rac.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Bản ghi xóa mềm (khách, nhân viên, gói, mã giảm giá, thông báo app) không xem lại, khôi phục hay xóa hẳn được; menu "Thùng rác" (`/trash`) mới là trang giữ chỗ (FR-125, FR-126, D9).

**Approach:** Thêm module `trash` (API `/api/admin/trash`): `GET ?type=` (JSON phân trang và `format=xlsx` qua `ExportService`), `POST /:type/:id/restore`, `DELETE /:type/:id` (ADMIN); mọi thao tác trong một transaction có khóa dòng và đúng một dòng nhật ký hằng số mới; trang Thùng rác thay trang giữ chỗ. Tiêu chí chấp nhận đầy đủ (TCCN 1–9) ở story file trong `context`.

## Boundaries & Constraints

**Always:**
- Khách: mọi truy vấn qua `CustomerScopeService` với `includeDeleted: true` và điều kiện `deletedAt: { not: null }`; STAFF chỉ khách `ownerId` = mình; ngoài phạm vi, chưa xóa, không có, id sai dạng UUID: 404 `NOT_FOUND` (cùng một lỗi).
- STAFF gọi `type` khác `customer` (GET, restore): 403 `FORBIDDEN`; `DELETE` có `@Roles(ADMIN)` nên STAFF nhận 403 trước mọi kiểm tra. `type` thiếu hoặc sai (query hoặc `:type`): 400 `VALIDATION_ERROR`.
- Restore và DELETE trả 204. Danh sách sắp `deletedAt` giảm dần rồi `id` giảm dần, trả `{ items, total, page, pageSize }`.
- Khôi phục không đổi `expiresAt`, `maxDevices`, `locked*`, `currentPlanId`, `ownerId`, thiết bị, `isActive`, `isDefaultRenewal`; khôi phục khách kết thúc mọi phiên đang mở với `endReason = ACCOUNT_DELETED`.
- Trùng username (khách: khách chưa xóa; nhân viên: mọi `AdminUser` chưa xóa) → 409 `USERNAME_TAKEN`; trùng mã → 409 `DISCOUNT_CODE_TAKEN`; kiểm trước rồi vẫn bắt Prisma `P2002` đổi thành 409 (chạy song song không có 500).
- Nhật ký: đúng một dòng mỗi thao tác thành công (`*_RESTORE`, `*_PURGE`), ghi trong cùng transaction; dòng của khách có `customerId`; `before` của `*_PURGE` là ảnh chụp ngắn (mã, tên, username, số dòng đã xóa từng bảng), không hash, token, mật khẩu. Không xóa, không sửa `AuditLog`.
- Lỗi mới ở `packages/shared` với `message` tiếng Việt; chuỗi giao diện tiếng Việt; test đúng với `TZ=UTC`.

**Never:**
- Không đổi các đường xóa mềm của Story 1.10, 2.3, 2.5, 2.6, 3.5; không đổi envelope hay bảng mã Client API; không thêm thư viện; không thêm migration (schema đủ: chỉ `Customer.createdById/ownerId`, `RefreshToken`, `Notification.recipientId/customer`, `Device`, `ClientSession`, `Order` có khóa ngoại).
- Không tự xóa sau 90 ngày; không xóa `TrialDeviceUsage`; không trả lại `usedCount` của mã giảm giá; không bỏ id gói khỏi `DiscountCode.planIds`.
- Không thêm nút Xuất Excel trên trang (endpoint vẫn nhận `format=xlsx`).
- Không làm phần rà soát bảo mật toàn bộ route, test liệt kê route (Story 7.2), nghiệm thu (Story 7.4).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Khôi phục khách | A, khách K của A đã xóa mềm, 2 máy, 1 phiên mở | 204; K về `GET /customers` nguyên trạng; phiên cũ `ACCOUNT_DELETED`; check bằng token cũ 401 `SESSION_REVOKED`; login lại máy cũ không tăng số máy; một dòng `CUSTOMER_RESTORE` | — |
| Ngoài phạm vi / chưa xóa / không có | B với K của A; A với khách chưa xóa; id lạ | 404 `NOT_FOUND`, không đổi gì, không nhật ký | — |
| Trùng khi khôi phục | username / mã đã có bản ghi chưa xóa, hoặc tạo song song | 409 `USERNAME_TAKEN` / `DISCOUNT_CODE_TAKEN`, bản cũ vẫn trong thùng rác | `P2002` → 409 |
| Khôi phục gói mặc định | gói đang `isDefaultRenewal` lúc xóa, chưa gói nào được đặt mặc định sau đó | gói về cuối thứ tự (`sortOrder` = max gói chưa xóa + 1), vẫn là gói mặc định duy nhất | Nếu một gói khác đang có cờ thì gói khôi phục bỏ cờ (phòng thủ) |
| Xóa vĩnh viễn khách | K đã xóa có đơn (ảnh biên lai), máy, phiên, `LoginEvent`, `UsageDaily`, thông báo web | 204; các dòng đó và file ảnh mất; khách khác không đổi; `AuditLog` cũ còn + `CUSTOMER_PURGE` | Một bước DB lỗi: rollback, 500, không dòng nào mất; lỗi xóa file chỉ log warn |
| Xóa vĩnh viễn bị chặn | nhân viên còn bị trỏ tới; gói / mã đã có đơn | 409 `STAFF_IN_USE` (`details.references`), `PLAN_HAS_ORDERS`, `DISCOUNT_CODE_HAS_ORDERS`; bản ghi vẫn trong thùng rác | — |
| Quyền | STAFF: `type≠customer` hoặc `DELETE`; chưa đăng nhập | 403 `FORBIDDEN`; 401 | — |

</intent-contract>

## Code Map

- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere(user, extra, { includeDeleted })` đã có; `orderWhere`, `announcementWhere` chưa nhận opts. `findCustomerOrThrow`/`assertCanManage` 404 cho khách đã xóa: không dùng cho thùng rác.
- `apps/api/src/modules/customers/customers.service.ts` -- mẫu: `lockInScope` (`SELECT … FOR UPDATE` rồi đọc lại trong phạm vi), `isUniqueViolation`/`usernameTaken`, `export` (snapshot id + `rowsInIdOrder`), `resetPassword` (kết thúc phiên bằng `clientSession.updateMany`). Không sửa.
- `apps/api/src/modules/staff/staff.service.ts` -- `remove` (mẫu `lockUserTokens`, `AdminUserCache.invalidate`); xóa mềm đã thu hồi refresh token. Không sửa.
- `apps/api/src/modules/plans/plans.service.ts` -- export `lockPlans`; `clearDefaultRenewal` bỏ cờ cả gói đã xóa (bất biến "tối đa một gói mặc định" vẫn đúng khi khôi phục); `reorder` 409 khi tập id khác gói chưa xóa. Không sửa.
- `apps/api/src/modules/discount-codes/discount-codes.service.ts`, `apps/api/src/modules/announcements/announcements.service.ts` -- mẫu xóa mềm, khóa dòng mã (`FOR UPDATE`), `toItems` (tên gói / người tạo). Không sửa.
- `apps/api/src/modules/admin-auth/refresh-tokens.service.ts` -- export `lockUserTokens(tx, id)`.
- `apps/api/src/modules/exports/export.service.ts` -- `ExportService.assertWithinLimit`, `stream(res, { fileName: 'thung-rac', sheetName, columns, rowsIterator })`, `rowsInIdOrder`; `ExportsModule`.
- `apps/api/src/modules/files/file-storage.ts`, `files.module.ts` -- `FILE_STORAGE` (`delete` bỏ qua file không có); import `FilesModule`.
- `apps/api/src/common/auth/admin-user.cache.ts` -- `AdminUserCache.invalidate(id)` (module toàn cục).
- `apps/api/src/common/auth/client-request.ts` -- `sessionEndedCode`: `ACCOUNT_DELETED` → `SESSION_REVOKED` (đã đúng).
- `apps/api/src/modules/staff/staff.controller.ts`, `customers.controller.ts` -- mẫu controller (`@Controller('admin/…')`, `JwtAdminGuard`, `RolesGuard`, `@Roles` theo route, `@Res({ passthrough: true })` cho xlsx).
- `apps/api/src/app.module.ts` -- đăng ký `TrashModule`.
- `packages/shared/src/schemas/paging.ts` -- `PAGING_FIELDS`, `checkJsonPageSize`, `Paginated`, `EXPORT_MAX_ROWS`.
- `packages/shared/src/audit-actions.ts` (+ `.spec.ts` ghim tập hằng và nhãn), `error-codes.ts`, `messages.vi.ts` (+ `error-codes.spec.ts`), `index.ts`; nhãn có sẵn: `DISCOUNT_TYPE_LABELS`, `ANNOUNCEMENT_TARGET_LABELS`, `formatDuration`, `formatVnd`, `AUDIT_DELETED_ACTOR_LABEL` ("Tài khoản đã xóa", trang Nhật ký đã hiện cho actor không còn).
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `ROWS`, `Fixtures`, `rows()`; dòng ghi thành công cho nhiều vai trò cần fixture riêng mỗi vai trò. Helpers: `test/support/sales-data.ts` (`createCustomer/Plan/DiscountCode/Order/Device/ClientSession` nhận `deletedAt`), `admin-users.ts`, `announcements.ts`, `client-sessions.ts` (`openClientSession`, `clientLicenseCall`, `clientLogin`, `createLoginCustomer`), `scope-actors.ts`, `xlsx.ts`.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS` (thêm `'/trash'`); `navigation.ts` đã có mục Thùng rác cho cả STAFF. `api/discount-codes.ts`, `api/audit-logs.ts` (mẫu hook, `keepPreviousData`), `hooks/use-me.ts`, `utils/api-error.ts` (`apiErrorMessage`), `utils/vn-time.ts`, `components/money.tsx`, `test-utils.tsx` (`renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/trash.ts` (+ `trash.spec.ts`, export ở `index.ts`) -- `TrashType` (`customer|staff|plan|discount|announcement`), `TRASH_TYPES`, `TRASH_TYPE_LABELS` (Khách hàng, Nhân viên, Gói & giá, Mã giảm giá, Thông báo app); `trashListQuerySchema` (`type` bắt buộc + `PAGING_FIELDS`, `checkJsonPageSize`); `trashParamsSchema` (`type`, `id` chuỗi); item theo loại (mọi item có `id`, `deletedAt` ISO): khách (`code`, `fullName`, `username`, `expiresAt`, `owner?` chỉ ADMIN), nhân viên (`fullName`, `username`, `role`), gói (`name`, `durationValue`, `durationUnit`, `price`), mã (`code`, `type`, `value`), thông báo (`title`, `target`, `planName`, `startsAt`, `endsAt`); `TrashItemMap`; `StaffInUseDetails { references: ('CUSTOMER'|'ORDER'|'ANNOUNCEMENT')[] }`; nhãn vai trò nếu chưa có -- hợp đồng dùng chung API và web.
- [x] `packages/shared/src/audit-actions.ts` (+ spec) -- 10 hằng `CUSTOMER|STAFF|PLAN|DISCOUNT_CODE|ANNOUNCEMENT` × `_RESTORE|_PURGE` kèm nhãn ("Khôi phục khách", "Xóa vĩnh viễn khách", …) -- C3.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+ spec) -- `STAFF_IN_USE`, `PLAN_HAS_ORDERS`, `DISCOUNT_CODE_HAS_ORDERS` (409) với thông điệp tiếng Việt nói rõ lý do không xóa vĩnh viễn được -- TCCN 7.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `orderWhere` và `announcementWhere` nhận `opts: CustomerScopeOptions` tùy chọn (`includeDeleted`), mặc định giữ nguyên hành vi -- đếm tham chiếu khi xóa vĩnh viễn và đọc thông báo đã xóa vẫn qua một nguồn phạm vi.
- [x] `apps/api/src/modules/trash/trash.module.ts`, `trash.controller.ts`, `dto/trash.dto.ts`, `trash.service.ts` (+ `trash.service.spec.ts`), `apps/api/src/app.module.ts` -- route như Intent; service điều phối theo `type`, một nhóm list / export / restore / purge mỗi loại theo Design Notes; unit test: STAFF `type≠customer` 403 trước khi chạm DB, `P2002` → 409, lỗi xóa file sau commit chỉ log warn -- TCCN 1–8.
- [x] `apps/api/test/trash.e2e-spec.ts` -- TCCN 1–8 đúng Given/When/Then của story (kể cả song song ở TCCN 4, lỗi giả lập ở TCCN 6, "Tài khoản đã xóa" ở TCCN 7 qua `GET /api/admin/audit-logs`), cộng kiểm tra thêm: STAFF B gọi restore và DELETE với id mọi bản ghi đã xóa của A và của ADMIN ở cả năm loại (404 / 403, không đổi gì), so số dòng mọi bảng trước và sau mỗi lần xóa vĩnh viễn ở TCCN 6, 7.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm cuối `ROWS` (sau mọi dòng gói để không phá `reorder`): `GET /api/admin/trash?type=<mỗi loại>` và `&format=xlsx` (customer 200 cả ba vai trò; loại khác 403/403/200); `POST /api/admin/trash/customer/:id/restore` (staffB 404 trên khách đã xóa của A, staffA 204 và admin 204 trên fixture riêng); `POST /api/admin/trash/<loại khác>/:id/restore` 403/403/204; `DELETE /api/admin/trash/<mỗi loại>/:id` 403/403/204; fixture mới đã xóa mềm trong `beforeAll` -- quy tắc 1, C1.
- [x] `apps/admin/src/api/trash.ts` -- `fetchTrash`, `restoreTrashItem`, `purgeTrashItem`, `useTrash(type, page)` (`keepPreviousData`), `useRestoreTrashItem`, `usePurgeTrashItem` (thành công thì invalidate `trash` và danh sách liên quan: customers, staff, plans, discount-codes, announcements).
- [x] `apps/admin/src/pages/trash/trash-page.tsx` (+ `trash-page.test.tsx`), `apps/admin/src/router.tsx` -- ADMIN: `Tabs` năm loại; STAFF: chỉ bảng khách, không Tabs, không [Xóa vĩnh viễn]; cột theo Design Notes; [Khôi phục] hỏi xác nhận, thành công `message.success` và dòng biến mất (tải lại), lỗi `message.error(apiErrorMessage)` (409 hiện `message` server); [Xóa vĩnh viễn] `modal.confirm` nút đỏ nêu dữ liệu sẽ mất và "Không hoàn tác được."; rỗng / đang tải (Skeleton) / lỗi (Alert) theo UX 5; phân trang server -- TCCN 9.
- [x] `docs/planning/architecture.md` -- dòng "Thùng rác" mục 7.1: giá trị `type`, 204, 403 STAFF với loại khác khách, 409 mới, `format=xlsx` (`thung-rac`).

**Acceptance Criteria:**
- Given dữ liệu TCCN 1, when A và ADMIN gọi `GET /api/admin/trash?type=…`, then A nhận đúng 2 khách của mình (xóa sau đứng trước), ADMIN 3 khách và 1 bản ghi mỗi loại còn lại, không bản ghi chưa xóa; A với loại khác nhận 403, `type` sai / thiếu 400, chưa đăng nhập 401.
- Given ADMIN khôi phục nhân viên, gói, mã, thông báo (TCCN 5), when mở danh sách tương ứng và đăng nhập nhân viên bằng mật khẩu cũ, then dữ liệu như trước khi xóa, đăng nhập thành công, refresh token cũ 401, gói đứng cuối, tối đa một gói mặc định, thông báo có lại trong check của khách thuộc đối tượng, mỗi thao tác đúng một dòng nhật ký.
- Given TCCN 8, when tải `format=xlsx`, then file `thung-rac_<YYYY-MM-DD giờ VN>.xlsx` có cùng số dòng và thứ tự với JSON cùng tham số; STAFF với `type=staff` nhận 403.
- Given web admin, when ADMIN và STAFF mở `/trash` (TCCN 9), then Vitest chứng minh ADMIN thấy 5 tab và hai nút mỗi dòng, STAFF chỉ thấy bảng khách không tab không [Xóa vĩnh viễn], khôi phục thành công làm dòng biến mất kèm thông báo, 409 hiện `message` server, hộp xóa vĩnh viễn có nút đỏ và câu "Không hoàn tác được.".
- Given toàn bộ thay đổi, when chạy cổng hoàn thành, then `pnpm lint && pnpm typecheck && pnpm test` và e2e đều xanh.

## Implementation Notes

- Shared: `schemas/trash.ts` thêm `ADMIN_ROLE_LABELS` (chưa có), `TRASH_TYPE_MESSAGE`, và `trashAnnouncementTargetText` dùng chung cho trang lẫn file. Đối tượng `OWNER` hiện "Khách của người tạo" thay cho nhãn "Khách của tôi" (phần tử thùng rác không có người tạo, người xem là ADMIN); `PLAN` hiện "Theo gói: <tên gói | gói đã xóa>".
- API: `TrashService` điều phối theo loại qua `TrashKind` (đếm, id theo thứ tự, đọc theo lô, cột file), danh sách và file cùng nguồn id nên cùng thứ tự. Truy vấn trong transaction chạy tuần tự (một kết nối). `purge` chặn thêm vai trò khác ADMIN (fail closed) ngoài `@Roles(ADMIN)`. Khôi phục khách kết thúc phiên qua `customer: scope.customerWhere(user, { id })`; xóa vĩnh viễn khách xóa thông báo web theo `customer` hoặc `orderId` của các đơn, rồi phiên, máy, đơn, `LoginEvent`, `UsageDaily`, khách; ảnh biên lai xóa sau commit, lỗi chỉ `Logger.warn`.
- Web: hộp khôi phục khách có thêm câu "Khách giữ nguyên hạn dùng và thiết bị; phần mềm đang mở phải đăng nhập lại."; cột Hết hạn chỉ hiện ngày (như danh sách khách); thành công thì tải lại cả danh sách đơn hàng; xóa / khôi phục dòng cuối của trang cuối thì lùi về trang trước.
- Không thêm thư viện, không thêm migration.
- Kiểm tra thêm (risk high, `test/trash.e2e-spec.ts`): STAFF B gọi restore và DELETE với id bản ghi đã xóa của A và ADMIN ở cả năm loại: restore khách 404, loại khác 403, DELETE 403 (STAFF A cũng 403), số dòng mọi bảng không đổi, bản ghi vẫn trong thùng rác. Mọi lần xóa vĩnh viễn ở TCCN 6, 7 so số dòng của mọi bảng (18 model) trước và sau: chỉ đúng các bảng mong đợi đổi, `AuditLog` +1; lần lỗi giả lập (trigger trên `UsageDaily`) 500 và không bảng nào đổi, ảnh biên lai còn.
- Kiểm thử: `pnpm lint`, `pnpm typecheck` xanh; shared 735, api 1426 (+ vn-tz 126), admin 596 (chạy lại `--no-file-parallelism` sau một lần `renew-modal.test.tsx` timeout 5 s do máy bận); e2e đầy đủ trên `license_test_w4`: 56 suite, 1189 test xanh.
- Kiểm thử thủ công trên trình duyệt: chưa làm (người dùng làm sau).
- Sau review (2026-12-13): `apps/admin/src/api/trash.ts` thêm `NOTIFICATIONS_KEY`, `UNREAD_COUNT_KEY` vào danh sách tải lại khi thành công (`RELATED_KEYS` thành mảng query key), test trang kiểm thêm; e2e TCCN 6 dùng `prisma.$executeRaw` tagged template cho DDL trigger thay cho `$executeRawUnsafe` (Design Notes ghi `$executeRawUnsafe` là sai với AGENTS.md, code theo bản sửa).

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Chuông thông báo không cập nhật sau khôi phục / xóa vĩnh viễn khách (`visibleWhere` lọc theo phạm vi khách chưa xóa; trash không invalidate key thông báo, `refetchOnWindowFocus: false`) — đã xác minh ở `notifications.service.ts` và `query-client.ts`; sửa: `apps/admin/src/api/trash.ts` invalidate `NOTIFICATIONS_KEY`, `UNREAD_COUNT_KEY` khi thành công, test trang kiểm `GET /notifications/unread-count` gọi lại. Phần đẩy `notification:count` qua socket cho người nhận khác chưa làm: cùng khoảng trống đã có ở đường xóa mềm khách (Story 2.5), ghi ở rủi ro còn lại.
  - `[low]` `[patch]` E2e TCCN 6 dùng `prisma.$executeRawUnsafe` trái quy ước SQL thô của AGENTS.md — đã xác minh (lần đầu `*Unsafe` trong repo, `reset-db.ts` dùng `$executeRaw` tagged cho khối `DO $$`); sửa: bốn lệnh DDL chuyển sang `prisma.$executeRaw\`…\``, giữ try/finally.
  - `[low]` `[reject]` Khôi phục nhân viên làm access token cấp trước lúc xóa dùng lại được trong `JWT_ACCESS_TTL` — đúng là guard chỉ kiểm trạng thái hiện tại, nhưng tài khoản đã khôi phục là tài khoản hợp lệ cùng quyền, token tự hết hạn sau TTL (mặc định 15 phút), giống hệt đường bật lại nhân viên đã tắt; TCCN 5 chỉ đòi refresh token cũ không dùng lại (e2e đã kiểm); sửa cần cột phiên bản token và đổi guard (thêm schema), không đáng.

## Design Notes

- Logic khôi phục / xóa vĩnh viễn nằm trong `TrashService` (không thêm method vào service của từng loại) để không chạm đường xóa mềm đã chốt và giảm xung đột; dùng lại helper đã export (`lockPlans`, `lockUserTokens`, `rowsInIdOrder`). Lặp nhỏ `isUniqueViolation` / `notFound` theo cách mỗi service hiện có tự khai báo.
- Trình tự từng loại (mọi bước trong `prisma.$transaction(async (tx) => …)`, nhật ký `tx`):
  - Khách: `SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE` → đọc lại với `scope.customerWhere(user, { id, deletedAt: { not: null } }, { includeDeleted: true })` (404). Restore: username trùng khách chưa xóa → 409; `deletedAt: null`; `clientSession.updateMany({ endedAt: null, customerId })` → `ACCOUNT_DELETED`; `after.endedSessions`. Purge: lấy đơn (`receiptImageKey`), xóa `notification` (theo `customerId` hoặc `orderId` của các đơn), `clientSession`, `device`, `order`, `loginEvent`, `usageDaily`, rồi `customer`; sau commit `FILE_STORAGE.delete` từng khóa, lỗi `logger.warn`.
  - Nhân viên: `lockUserTokens(tx, id)`; đọc `AdminUser` `deletedAt not null` (mọi vai trò). Restore: username trùng `AdminUser` chưa xóa → 409; sau commit `invalidate`. Purge: tham chiếu = khách có `createdById`/`ownerId` (kể cả đã xóa), đơn có `createdById`/`confirmedById`/`creditedToId` (kể cả khách đã xóa), thông báo app có `createdById` (kể cả đã xóa) → 409 `STAFF_IN_USE` `details.references`; `adminUser.updateMany({ createdById: id } → null)`; xóa `refreshToken`, `passwordResetToken`, `notification` (`recipientId`), `adminUser`; sau commit `invalidate`.
  - Gói: `lockPlans(tx)`. Restore: `sortOrder` = max gói chưa xóa + 1 (hoặc 0); nếu `isDefaultRenewal` mà gói khác đang có cờ thì bỏ cờ gói khôi phục. Purge: có đơn `planId` hoặc khách `currentPlanId` (qua scope, kể cả đã xóa) → 409 `PLAN_HAS_ORDERS`.
  - Mã: `SELECT … FROM "DiscountCode" … FOR UPDATE`. Restore: mã trùng mã chưa xóa → 409. Purge: có đơn `discountCodeId` → 409 `DISCOUNT_CODE_HAS_ORDERS`.
  - Thông báo app: đọc qua `scope.announcementWhere(user, { id, deletedAt: { not: null } }, { includeDeleted: true })`; restore đặt `deletedAt: null`, purge xóa.
- Cột (bảng và file; mọi loại thêm "Ngày xóa" giờ VN): khách Mã, Họ tên, Username, Hết hạn, Người phụ trách (chỉ ADMIN); nhân viên Họ tên, Username, Vai trò; gói Tên, Thời hạn (`formatDuration`), Giá (tiền); mã Mã, Loại, Giá trị (`15%` hoặc `formatVnd`); thông báo Tiêu đề, Đối tượng (nhãn + tên gói khi `PLAN`), Hiệu lực (file: hai cột Bắt đầu, Kết thúc). Sheet "Thùng rác".
- Lỗi giả lập TCCN 6 (e2e): tạo tạm trigger `BEFORE DELETE ON "UsageDaily"` `RAISE EXCEPTION` bằng `$executeRawUnsafe` trong test (DDL cố định, không có dữ liệu người dùng), gọi DELETE → 500, so số dòng không đổi, rồi `DROP TRIGGER`/`DROP FUNCTION` trong `finally`.
- Hộp xóa vĩnh viễn khách: "Xóa vĩnh viễn khách {code}? Đơn hàng, ảnh biên lai, thiết bị, phiên, lịch sử đăng nhập và sử dụng của khách sẽ mất; doanh thu cũ của khách không còn trong thống kê. Nhật ký vẫn giữ. Không hoàn tác được." Loại khác nêu bản ghi sẽ mất + "Không hoàn tác được.".

## Verification

Môi trường: mọi lần chạy e2e dùng đúng `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4` (không bao giờ `license_test`, `_w2`, `_w3`); không tạo hay chép `.env`; không commit; chỉ sửa file trong worktree này. Admin Vitest chỉ lỗi `Test timed out in 5000ms` / `findBy*` timeout thì chạy lại `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism` trước khi coi là lỗi thật.

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh (trash, audit-actions, error-codes spec).
- `cd apps/api && TZ=UTC npx jest src/modules/trash src/common/scope` -- expected: xanh.
- `cd apps/api && TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand test/trash.e2e-spec.ts test/scope-matrix.e2e-spec.ts` -- expected: xanh.
- `cd apps/admin && TZ=UTC npx vitest run src/pages/trash` -- expected: xanh (máy bận thì thêm `--no-file-parallelism`).
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` -- expected: xanh toàn bộ.

**Manual checks (if no CLI):**
- Người dùng làm sau (build không chờ): trên trình duyệt xóa rồi khôi phục một khách và một gói đang mặc định; xóa vĩnh viễn một khách có đơn và đọc hộp xác nhận; đăng nhập STAFF thấy chỉ khách của mình.

## Auto Run Result

Status: built

**Tóm tắt:** Thêm thùng rác (`/api/admin/trash`): danh sách theo loại (khách theo phạm vi, STAFF chỉ khách của mình, loại khác 403) kèm `format=xlsx` (`thung-rac`), khôi phục nguyên trạng (khách giữ hạn và máy, phiên cũ kết thúc `ACCOUNT_DELETED`; trùng username / mã 409 kể cả chạy song song), xóa vĩnh viễn chỉ ADMIN trong một transaction (khách kèm đơn, máy, phiên, `LoginEvent`, `UsageDaily`, thông báo web, ảnh biên lai sau commit; nhân viên / gói / mã bị chặn 409 khi còn bị trỏ tới), nhật ký `*_RESTORE` / `*_PURGE`; trang Thùng rác thay trang giữ chỗ.

**File đổi:**
- `packages/shared/src/schemas/trash.ts` (+ spec), `index.ts` -- hợp đồng thùng rác, `ADMIN_ROLE_LABELS`, `StaffInUseDetails`.
- `packages/shared/src/audit-actions.ts`, `error-codes.ts`, `messages.vi.ts` (+ spec) -- 10 hằng nhật ký, 3 mã lỗi 409.
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `orderWhere`, `announcementWhere` nhận `includeDeleted`.
- `apps/api/src/modules/trash/*` (+ spec), `app.module.ts` -- module, controller, service.
- `apps/api/test/trash.e2e-spec.ts`, `scope-matrix.e2e-spec.ts` -- e2e TCCN 1–8, dòng ma trận phạm vi.
- `apps/admin/src/api/trash.ts`, `pages/trash/*`, `router.tsx` -- hook và trang Thùng rác.
- `docs/planning/architecture.md` -- dòng Thùng rác mục 7.1.

**Review:** 3 phát hiện (low 3): 2 patch (làm mới chuông thông báo sau khôi phục / xóa vĩnh viễn; DDL e2e dùng `$executeRaw` tagged), 1 reject (access token cũ trong TTL sau khôi phục nhân viên: tài khoản hợp lệ, token tự hết hạn, giống bật lại nhân viên). Không mục nào defer.

**Đề xuất review tiếp:** false (patch: high 0, medium 0, low 2).

**Kiểm tra:** `pnpm lint`, `pnpm typecheck` xanh; shared 735, api 1426, vn-tz 126, admin 596 (chạy `--no-file-parallelism` do máy bận; lần song song chỉ lỗi timeout 5 s ở test có sẵn); e2e đầy đủ `license_test_w4` 56 suite / 1189 test xanh (chạy lại sau patch).

**Rủi ro còn lại:**
- Khôi phục / xóa vĩnh viễn khách không đẩy `notification:count` qua socket cho người nhận khác (chỉ người thao tác tự làm mới); cùng khoảng trống với xóa mềm khách hiện có.
- Đăng nhập thất bại của khách đã xóa ghi `LoginEvent` ngoài transaction: chạy đúng lúc xóa vĩnh viễn có thể sót một dòng `LoginEvent` mang `customerId` cũ.
- Xóa vĩnh viễn nhân viên không chặn theo `Order.cancelledById`, `voidedById`, `Device.revokedById` (không khóa ngoại; tên hiện trống).
- Kiểm thử thủ công trên trình duyệt chưa làm (người dùng làm sau).
