---
title: 'Story 3.5: Thông báo từ admin xuống phần mềm'
type: feature
ticket: '5'
created: '2026-12-12'
status: built
baseline_revision: '57083c9fb9f63a0e49ba481230175c2c4cf49c19'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-thong-bao-tu-admin-xuong-phan-mem.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có API và trang quản lý thông báo app (FR-110, FR-111, D7); envelope của login, check, heartbeat luôn `announcements: []` nên phần mềm không bao giờ nhận thông báo (FR-72); `/announcements` vẫn là trang giữ chỗ.

**Approach:** Module mới `announcements` (`GET` list, `GET :id`, `POST`, `PATCH :id`, `DELETE :id` dưới `/api/admin/announcements`, ADMIN và STAFF) với phạm vi lấy từ `CustomerScopeService.announcementWhere` (STAFF chỉ `createdById` = mình, ngoài phạm vi 404; STAFF đặt đối tượng khác `OWNER` thì 403). `AnnouncementsService.activeFor(audience, now)` trả thông báo đang hiệu lực khớp khách bằng một truy vấn có điều kiện; `buildLicensePayload` nhận `announcements`. Trang Thông báo app thật ở admin: bảng, Drawer tạo / sửa, khung xem trước như hộp thông báo trong phần mềm.

## Boundaries & Constraints

**Always:**
- Đang hiệu lực = `deletedAt IS NULL AND isActive AND startsAt <= now AND (endsAt IS NULL OR endsAt > now)`; khớp khách = `target ALL` hoặc (`PLAN` và `planId = customer.currentPlanId`, chỉ khi khách có gói) hoặc (`OWNER` và `createdById = customer.ownerId` hiện tại). Sắp `startsAt`, `createdAt`, `id` tăng dần; không giới hạn số lượng. Lọc ở DB (Prisma `findMany` có `where`), không tải hết rồi lọc.
- Mỗi phần tử envelope là object literal đúng thứ tự `{id, title, content, level}`, không khóa nào khác. Login (cả envelope kèm lỗi 403), check, heartbeat dùng cùng hàm nên cùng danh sách; envelope mang thông báo ở mọi trạng thái khách (phần mềm chỉ hiện khi `ACTIVE` / `TRIAL`).
- Phạm vi admin (AGENTS quy tắc 1): mọi truy vấn và ghi trên `Announcement` ở admin dùng `CustomerScopeService.announcementWhere(user, extra)` (`deletedAt: null` + STAFF `createdById: user.id`, ghép `AND`). Ngoài phạm vi, đã xóa, id lạ hoặc không phải UUID → 404 `NOT_FOUND`, kiểm trước 403.
- STAFF: thông báo sau khi gộp body (tạo: body; sửa: body gộp với dòng đang lưu) phải có `target = OWNER`, ngược lại 403 `FORBIDDEN`, không ghi gì, không audit. `createdById` luôn là người tạo, không bao giờ đổi. `planId` lưu `null` khi `target` khác `PLAN`.
- 400 `VALIDATION_ERROR` có `fields`: `PLAN` thiếu `planId` (field `planId`), gói không tồn tại hoặc đã xóa mềm (`planId`, kiểm khi tạo hoặc khi PATCH đổi `target` / `planId`), `endsAt <= startsAt` trên giá trị đã gộp (`endsAt`; `startsAt` vắng khi tạo = `now` của `CLOCK`).
- Mỗi ghi chạy trong transaction kèm đúng một audit cùng transaction, `entityType` `Announcement`: `ANNOUNCEMENT_CREATE` (`after`), `ANNOUNCEMENT_UPDATE` / `ANNOUNCEMENT_ACTIVATE` / `ANNOUNCEMENT_DEACTIVATE` (chỉ `isActive` đổi; `before` / `after` chỉ trường đổi, mốc ISO), `ANNOUNCEMENT_DELETE` (`deletedAt`). PATCH không đổi gì → không ghi, không audit.
- API nhận và trả mốc ISO UTC; form chọn ngày giờ theo giờ VN. Chuỗi giao diện tiếng Việt; bảng có rỗng / đang tải / lỗi theo UX 5.

**Never:**
- Không đổi `schema.prisma`, không migration, không mã lỗi mới, không thêm / bỏ khóa payload, không tăng `v`, không đổi khối `update` (Story 3.4) hay thứ tự trạng thái.
- Không hộp thông báo trong phần mềm, không lưu id đã xem (Story 4.6); không thùng rác / khôi phục / xóa vĩnh viễn (Story 7.1); không chuông thông báo web admin (Epic 5); không route chuyển người phụ trách (Story 2.11, đổi `ownerId` trong test bằng Prisma).
- Không đổi `navigation.ts` (menu đã có, không `adminOnly`), không đổi path; không chạm `.env`, checkout chính, `sales-data.ts`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| CRUD ADMIN (TCCN 1) | tạo ALL, PLAN (gói G), OWNER; PATCH `content` nhiều dòng; PATCH `isActive:false`; DELETE | 201 / 200 / 204; list trả đủ `title`, `content` (giữ `\n`), `level`, `target`, `planId` + `planName`, `createdById` + `createdByName`, `startsAt`, `endsAt`, `isActive`; bản đã xóa có `deletedAt` trong DB, không còn trong list, `GET :id` 404 | — |
| Sai dữ liệu (TCCN 1) | PLAN không `planId`; `planId` lạ / gói đã xóa; `endsAt` = `startsAt` hoặc trước; PATCH `endsAt` trước `startsAt` đang lưu; thiếu `title` / `target` | 400 `VALIDATION_ERROR`, đúng `field` | không ghi, không audit |
| STAFF (TCCN 2) | A tạo ALL / PLAN; A PATCH OWNER của mình thành ALL / PLAN; A list; A `GET`/`PATCH`/`DELETE` thông báo của B và của ADMIN | 403 `FORBIDDEN` cả bốn, dòng không đổi; list chỉ của A; 404 `NOT_FOUND` cả sáu | không audit |
| Envelope (TCCN 3) | đang hiệu lực: ALL, PLAN G, OWNER A, OWNER B; K1 (owner A, gói G), K2 (owner B, gói khác) | check K1 `[ALL, PLAN G, OWNER A]`, K2 `[ALL, OWNER B]` theo thứ tự `startsAt`; heartbeat và login trả cùng danh sách; phần tử đúng 4 khóa | — |
| Hết hiệu lực (TCCN 4) | ALL đã tắt / `startsAt` sau now / `endsAt` trước now / xóa mềm; `endsAt` = now | không có trong envelope; bật lại bản đã tắt → check kế tiếp có | — |
| Chuyển người phụ trách | đổi `ownerId` của K1 sang B (Prisma) | check kế tiếp có OWNER B, không còn OWNER A | — |
| Envelope kèm lỗi | khách khóa có thông báo ALL đang hiệu lực, login | 403 `LOCKED`, `details.envelope` có cùng `announcements` | — |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:312` -- `Announcement {id, title, content, level, target, planId?, createdById, startsAt @default(now()), endsAt?, isActive, createdAt, updatedAt, deletedAt?}`, không quan hệ Prisma (tên gói, người tạo đọc riêng bằng `plan.findMany` / `adminUser.findMany` theo id, không lọc `deletedAt`). `Customer.ownerId` (bắt buộc), `currentPlanId?`; `Plan.deletedAt`; `AdminUser.fullName`. Không đổi.
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- thêm `announcementWhere` cạnh `customerWhere` (cùng dạng `{ AND: [scope, extra] }`, STAFF fail closed như `customerWhere`).
- `apps/api/src/modules/discount-codes/discount-codes.service.ts` -- mẫu chính: `parseUuid` → 404, khóa `SELECT id … FOR UPDATE` rồi đọc lại, `requestedColumns` / `changedColumns` / `auditColumns` / `updateAction` (ACTIVATE / DEACTIVATE khi chỉ `isActive` đổi), xóa mềm bằng `updateMany` + `count`, `validationError(field, message)`, `assertPlansExist`. Module, controller, `dto/` cùng thư mục là mẫu (`createZodDto`); `plans.controller.ts` mẫu `@CurrentUser() me: AdminMe` cho route mọi vai trò.
- `apps/api/src/modules/license/license-payload.ts` (+ spec dòng ~204, ~386 `announcements: []`) -- `BuildLicensePayloadInput`, `buildLicensePayload`, `LoginRejectionPayloadInput`, `buildLoginRejectionPayload`.
- `apps/api/src/modules/license/license.service.ts:79-140` -- `touch`: SELECT khóa khách (thêm `"ownerId"`, `"currentPlanId"`), dựng payload sau transaction. Spec dựng `new LicenseService(prisma, settings, appVersions, signer, clock, logger)`. `license.module.ts` imports.
- `apps/api/src/modules/client-auth/client-auth.service.ts:201-360` -- `loginLocked`: SELECT khóa khách (`LockedCustomer`), `rejection` (~dòng 219), payload thành công (~349). Spec dựng service trực tiếp. `client-auth.module.ts` imports.
- `packages/shared/src/enums.ts` (+ spec) -- thêm `AnnouncementLevel`, `AnnouncementTarget` (mẫu `DiscountType`). `license-status.ts` (+ spec) -- `LicenseAnnouncement.level: AnnouncementLevel`, sửa chú thích; thêm `LICENSE_ANNOUNCEMENT_KEYS` (chỉ để test, như `LICENSE_UPDATE_KEYS`). `schemas/fields.ts` (`trimmedText`), `schemas/orders.ts:159` (mẫu `z.iso.datetime({ offset: true })`), `schemas/discount-codes.ts` (mẫu schema tạo / sửa, thông điệp). `audit-actions.ts` (+ spec dòng ~109–143 `toEqual`), `index.ts`.
- `apps/api/test/support/scope-actors.ts` (`createScopeActors`, `asAdmin`/`asStaff`, `staffA`/`staffB` id), `client-sessions.ts` (`openClientSession`, `clientLicenseCall`, `createLoginCustomer`, `clientLogin`), `license-envelope.ts` (`decodeLicense`, `verifyEnvelope`), `fake-clock.ts`, `create-test-app.ts`, `sales-data.ts` (`createCustomer`, `createPlan`; không sửa). `scope-matrix.e2e-spec.ts` -- `Fixtures`, `beforeAll`, `rows()`, `ScopeRow` riêng cho route ghi. `test/load/license.load-spec.ts` -- seed của Story 3.4.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS`. Mẫu trang: `pages/app-versions/` (trang, Drawer, test API giả có trạng thái), `pages/discounts/` (Switch bật / tắt, Select gói); `api/app-versions.ts`, `api/plans.ts` (`usePlans`); `hooks/use-me.ts` (`useMe`); `test-utils.tsx` (`renderApp`, `mockApi`, `ADMIN_ME`, `STAFF_ME`, `apiError`); `utils/vn-time.ts` (+ `vn-time.test.ts`), `utils/zod-rule.ts`, `utils/api-error.ts` (`apiErrorMessage`, `apiFieldErrors`). Admin test chạy `TZ=UTC`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts`, `license-status.ts`, `license-status.spec.ts` -- `AnnouncementLevel {INFO, WARNING}`, `AnnouncementTarget {ALL, PLAN, OWNER}`; `LicenseAnnouncement.level: AnnouncementLevel`; `LICENSE_ANNOUNCEMENT_KEYS = ['id','title','content','level']`.
- [x] `packages/shared/src/schemas/announcements.ts`, `announcements.spec.ts`, `index.ts` -- schema và kiểu theo Design Notes. Spec: tiêu đề / nội dung trống, quá dài; nội dung giữ `\n` giữa; `level` / `target` thiếu hoặc lạ; PLAN thiếu `planId`; `endsAt` bằng / trước `startsAt`; ISO không múi giờ sai; PATCH `{}` hợp lệ, `startsAt: null` sai, `endsAt: null` hợp lệ.
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `ANNOUNCEMENT_CREATE` ("Tạo thông báo app"), `_UPDATE` ("Sửa thông báo app"), `_ACTIVATE` ("Bật thông báo app"), `_DEACTIVATE` ("Tắt thông báo app"), `_DELETE` ("Xóa thông báo app"); `AuditEntityType.ANNOUNCEMENT = 'Announcement'` nhãn "Thông báo app".
- [x] `apps/api/src/common/scope/customer-scope.service.ts`, `customer-scope.service.spec.ts` -- `announcementWhere(user, extra = {})`. Spec: ADMIN, STAFF, `extra` không đè được `createdById` / `deletedAt`.
- [x] `apps/api/src/modules/announcements/announcements.service.ts`, `announcements.service.spec.ts`, `announcements.controller.ts`, `announcements.module.ts`, `dto/announcement.dto.ts`, `apps/api/src/app.module.ts` -- `@Controller('admin/announcements')`, `@UseGuards(JwtAdminGuard, RolesGuard)`, không `@Roles`; `GET` list, `GET :id`, `POST` 201, `PATCH :id`, `DELETE :id` 204, mọi route nhận `@CurrentUser() me`. Service `list`, `get`, `create`, `update`, `remove`, `activeFor` theo Design Notes; module export service; `AppModule` import. Spec (Prisma giả): 403 STAFF tạo / sửa sang ALL, PLAN và sửa dòng đang ALL không kèm `target: OWNER`; 403 không gọi ghi / audit; 404 id không UUID trước DB; PATCH không đổi → không ghi; chỉ `isActive` → ACTIVATE / DEACTIVATE; `planId` thành null khi `target` khác PLAN; `startsAt` mặc định `CLOCK`; `activeFor` gửi đúng `where` (có PLAN khi có gói, không khi `currentPlanId` null) và trả đúng 4 khóa.
- [x] `apps/api/src/modules/license/license-payload.ts`, `license-payload.spec.ts` -- `BuildLicensePayloadInput.announcements: LicenseAnnouncement[]` (bắt buộc), payload trả nguyên; envelope kèm lỗi giữ nguyên. Spec: danh sách đi thẳng vào payload, thứ tự khóa không đổi.
- [x] `apps/api/src/modules/license/license.service.ts`, `license.service.spec.ts`, `license.module.ts` -- inject `AnnouncementsService`; SELECT khóa khách thêm `"ownerId"`, `"currentPlanId"`; sau transaction `activeFor(customer, now)`; truyền vào payload; module import `AnnouncementsModule`.
- [x] `apps/api/src/modules/client-auth/client-auth.service.ts`, `client-auth.service.spec.ts`, `client-auth.module.ts` -- như trên trong `loginLocked`: SELECT thêm hai cột, `activeFor(customer, now, tx)` ngay sau khi có `now`, cho cả `rejection` và payload thành công.
- [x] `apps/api/test/support/announcements.ts` -- `createAnnouncement(prisma, partial)` (mặc định ALL, INFO, `isActive` true, `startsAt` cố định trong quá khứ, `createdById` bắt buộc).
- [x] `apps/api/test/announcements.e2e-spec.ts` -- dòng CRUD ADMIN, Sai dữ liệu, STAFF của I/O Matrix qua `createScopeActors`; sau mỗi lần 400 / 403 / 404 dòng DB không đổi; audit: đúng một dòng mỗi lần tạo / sửa / bật / tắt / xóa với đúng hằng số, `entityType` `Announcement`, lần lỗi và PATCH không đổi không thêm dòng -- TCCN 1, 2, 6.
- [x] `apps/api/test/license-announcements.e2e-spec.ts` -- `createTestApp({ clock: FakeClock })`; dòng Envelope, Hết hiệu lực (bật lại qua `PATCH` admin), Chuyển người phụ trách, Envelope kèm lỗi; envelope xác minh bằng `app.get(LicenseSigner).publicKey()`; check, heartbeat, login cùng danh sách -- TCCN 3, 4.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `announcementA` (OWNER của A), `announcementAdmin` (của ADMIN), `announcementToDeleteByA` (của A), `announcementToDeleteByAdmin` (của B); dòng: `GET /announcements` 200 ×3; `POST` OWNER 201 ×3; `POST` ALL (label) staff 403, admin 201; `GET`/`PATCH :announcementA` A 200, B 404, admin 200; `GET :announcementAdmin` (label) A 404, B 404, admin 200; `DELETE` từng vai trò: B `:announcementA` 404, A `:announcementToDeleteByA` 204, admin `:announcementToDeleteByAdmin` 204 -- TCCN 6.
- [x] `apps/api/test/load/license.load-spec.ts` -- seed thêm thông báo đang hiệu lực (ALL, OWNER của người phụ trách các khách, PLAN của gói khách nếu khách có gói) để mỗi request chạy truy vấn `activeFor` có kết quả.
- [x] `apps/admin/src/utils/vn-time.ts`, `vn-time.test.ts` -- `vnWallClock(iso)` (Dayjs giờ máy mang ngày giờ VN, cho `DatePicker showTime`) và `vnWallClockToIso(day)` (ngược lại). Test với `TZ=UTC`: `2026-12-12T01:00:00.000Z` ↔ 08:00 ngày 12/12.
- [x] `apps/admin/src/api/announcements.ts` -- `fetchAnnouncements`, `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement`; hook `useAnnouncements`, `useCreateAnnouncement`, `useUpdateAnnouncement`, `useDeleteAnnouncement` (invalidate `['announcements']` `onSettled`).
- [x] `apps/admin/src/pages/announcements/announcements-page.tsx`, `announcement-form-drawer.tsx`, `announcement-preview.tsx`, `announcements-page.test.tsx`, `apps/admin/src/router.tsx` -- trang theo Design Notes; `'/announcements': AnnouncementsPage`. Test (API giả có trạng thái): bảng đủ cột và dữ liệu; Skeleton; Alert lỗi; rỗng có câu dẫn + nút; tạo gửi đúng body (`content` nhiều dòng, `startsAt` ISO); sửa chỉ gửi trường đổi; Switch gửi `{isActive:false}`; xóa có xác nhận; xem trước có tiêu đề, nội dung giữ xuống dòng, màu INFO / WARNING (`data-level`), nút "Đã hiểu"; STAFF chỉ thấy lựa chọn "Khách của tôi" và không gọi `/plans`; ADMIN chọn "Theo gói" hiện ô Gói, bỏ trống báo lỗi; 400 field gắn vào ô -- TCCN 5.
- [x] `apps/api/src/modules/announcements/announcements.service.ts`, `apps/api/src/common/scope/customer-scope.service.ts` (sửa tạm, hoàn lại, `diff` với bản sao lưu rỗng) -- kiểm tra đột biến: (1) bỏ điều kiện `endsAt` trong `activeFor`; (2) bỏ `createdById` của STAFF trong `announcementWhere`; (3) bỏ kiểm 403 của STAFF. Mỗi lần spec hoặc e2e phải đỏ; ghi kết quả vào Implementation Notes.
- [x] `_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/` (qua `tickets.py note`, không sửa tay) -- sau khi xong, từ gốc worktree: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api 6 "…"` (`buildLicensePayload` nhận thêm trường bắt buộc `announcements`, lấy bằng `AnnouncementsService.activeFor({ownerId, currentPlanId}, now)`); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, then mọi file xanh, gồm hai file e2e mới, ma trận phạm vi có dòng cho 5 route `/announcements*`, và e2e của Story 3.2–3.4 vẫn xanh.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh, gồm `announcements-page.test.tsx` dựng `/announcements` bằng `renderApp` cho cả ADMIN và STAFF.
- Given cùng DB, when `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load`, then xanh (p95 < 300 ms) với thông báo đã seed; số đo ghi vào Implementation Notes.
- Given cây git sau khi build, when `git diff --stat <baseline> -- apps/api/prisma` và `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`, then cả hai rỗng.

## Implementation Notes

**Đã làm (theo lớp):**
- `packages/shared`: `AnnouncementLevel`, `AnnouncementTarget` (`enums.ts`); `LicenseAnnouncement.level: AnnouncementLevel` và `LICENSE_ANNOUNCEMENT_KEYS` (`license-status.ts`); `schemas/announcements.ts` (`announcementCreateSchema`, `announcementUpdateSchema`, `AnnouncementItem`, thông điệp, `ANNOUNCEMENT_LEVEL_LABELS`, `ANNOUNCEMENT_TARGET_LABELS`); 5 hằng số `ANNOUNCEMENT_*` và `AuditEntityType.ANNOUNCEMENT` kèm nhãn.
- `apps/api`: `CustomerScopeService.announcementWhere`; module `announcements` (controller 5 route không `@Roles`, service `list` / `get` / `create` / `update` / `remove` / `activeFor`, DTO, export service, `AppModule` import); `buildLicensePayload` nhận `announcements` bắt buộc; `LicenseService.touch` SELECT thêm `"ownerId"`, `"currentPlanId"` và gọi `activeFor(customer, now)` sau transaction; `ClientAuthService.loginLocked` SELECT thêm hai cột và gọi `activeFor(customer, now, tx)` ngay sau `now`, dùng cho cả `rejection` lẫn payload thành công; `LicenseModule`, `ClientAuthModule` import `AnnouncementsModule`.
- Test api: `announcements.service.spec.ts` (Prisma giả), cập nhật spec scope / payload / license / client-auth; `test/support/announcements.ts`; `announcements.e2e-spec.ts` (28 test), `license-announcements.e2e-spec.ts` (7 test); 21 dòng mới trong `scope-matrix.e2e-spec.ts`; seed thông báo trong `license.load-spec.ts`.
- `apps/admin`: `vnWallClock` / `vnWallClockToIso` (`utils/vn-time.ts`); `api/announcements.ts` (4 hàm + 4 hook, invalidate `['announcements']` `onSettled`); `pages/announcements/` (trang, Drawer, khung xem trước, test 16 ca); `'/announcements': AnnouncementsPage` trong `router.tsx`. Không đổi `navigation.ts`.

**Quyết định nhỏ:**
- `announcementUpdateSchema` cũng kiểm thứ tự hai mốc khi body có cả hai (như `discountCodeUpdateSchema`); server vẫn kiểm lại trên giá trị đã gộp. Ngoài ba thông điệp của Design Notes, thêm thông điệp cho tiêu đề / nội dung quá dài, mức độ, đối tượng, mã gói sai dạng, mốc sai dạng, `isActive` (đều trong `schemas/announcements.ts`). Không thêm mã lỗi.
- Thứ tự kiểm khi PATCH: 404 (id lạ, ngoài phạm vi) → gộp → 403 STAFF → `planId` null khi khác `PLAN` → 400 `PLAN` thiếu gói → không đổi gì thì trả luôn → kiểm gói nếu đổi `target` / `planId` → kiểm thứ tự mốc nếu đổi mốc. Hệ quả: STAFF PATCH thông báo của mình mà Admin đã đổi sang ALL / PLAN thì 403 nếu không gửi `target: 'OWNER'` (kể cả `PATCH {}`); form của STAFF luôn đặt đối tượng "Khách của tôi" nên lưu từ trang gửi `target: 'OWNER'`.
- `createdAt` / `updatedAt` theo giờ DB / Prisma (không theo `CLOCK`), như mã giảm giá; e2e không so hai cột này với `NOW`. `createdByName` là `''` nếu không thấy người tạo (bảng không có quan hệ); `planName` đọc cả gói đã xóa mềm, bảng hiện `Gói: gói đã xóa` khi null.
- Form: `Bắt đầu` mặc định là bây giờ giờ VN tròn phút, không xóa được, luôn gửi ISO; `Kết thúc` `allowClear`, placeholder "Không thời hạn", gửi `null` khi trống. Ô Gói là component con `PlanField`, chỉ mount khi đối tượng `PLAN` nên chỉ lúc đó mới gọi `GET /plans`; thông báo đang sửa có gói không còn trong danh sách thì hiện thêm lựa chọn "(đã xóa)". Drawer rộng 560 px để chứa khung xem trước.
- Khung xem trước: `section` `aria-label="Xem trước"`, hộp `data-testid="preview-box"` có `data-level`, thanh tiêu đề nền `#1677ff` / `#fa8c16` kèm nhãn mức độ, nội dung `white-space: pre-wrap`, nút [Đã hiểu] không làm gì. Ô trống hiện chữ gợi ý.
- Load spec: khách lẻ có gói `Gói tải`, khách chẵn chưa có gói (chạy cả hai nhánh của `activeFor`); 8 thông báo (3 khớp: ALL, OWNER, PLAN; 5 không khớp: tắt, hết hạn, xóa mềm, OWNER người khác, PLAN gói khác). Trước khi đo, một lần `fetch` check xác nhận khách có gói nhận 3, khách không gói nhận 2.
- Không thêm thư viện. Không đổi `schema.prisma`, không migration, không tăng `v`, không đổi khối `update`. `client-sdk/PROTOCOL.md` chưa tồn tại (chỉ có `README.md`) và định dạng payload không đổi nên không sửa.

**Kết quả kiểm thử (2026-12-12, worktree, `license_test_w2`):**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/announcements.spec.ts src/enums.spec.ts src/license-status.spec.ts src/audit-actions.spec.ts`: 4 file, 88 test xanh.
- `pnpm --filter api exec jest src/modules/announcements src/common/scope src/modules/license src/modules/client-auth` (`TZ=UTC`): 8 suite, 220 test xanh.
- `pnpm --filter admin exec vitest run src/pages/announcements src/utils/vn-time.test.ts` với `TZ=UTC` (như script `test`): 2 file, 37 test xanh. Chạy không có `TZ=UTC` thì test có sẵn "runs with the process time zone set to UTC" của `vn-time.test.ts` đỏ (đúng ý đồ của test đó, không do story này).
- `pnpm lint`: xanh. `pnpm typecheck`: xanh. `pnpm test`: xanh (shared 581 test / 20 file, api 1062 test / 50 suite, admin 433 test / 35 file, `test:vn-tz` 107 test), không gặp `Test timed out`.
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e`: 40 suite, 826 test xanh (95 s), gồm hai file e2e mới, 21 dòng ma trận cho 5 route `/announcements*` và e2e của Story 3.2–3.4.
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load`: xanh. 3000 request trong 60,1 s, tất cả 200, p50 27,4 ms, p95 52,39 ms, p99 78,35 ms, max 123,42 ms, 0 lỗi / timeout / non2xx (Apple M1 × 8, 16 GB, Node v24.9.0, Darwin 25.6.0 arm64).
- Kiểm tra đột biến (sao lưu vào scratchpad, sửa tạm, chạy, chép lại bản sao lưu, `diff` rỗng cả ba lần):
  1. Bỏ điều kiện `endsAt` trong `activeFor`: `announcements.service.spec.ts` 2 test đỏ; `license-announcements.e2e-spec.ts` 2 test đỏ.
  2. Bỏ `createdById` của STAFF trong `announcementWhere`: spec scope + announcements 7 test đỏ; e2e `scope-matrix` + `announcements` 10 test đỏ.
  3. Bỏ kiểm 403 của STAFF (`assertTargetAllowed`): spec 6 test đỏ; e2e `scope-matrix` + `announcements` 7 test đỏ.
- `git diff --stat 57083c9fb9f63a0e49ba481230175c2c4cf49c19 -- apps/api/prisma`: rỗng. `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`: rỗng.
- `uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api 6 "Story 3.5: buildLicensePayload (…) nhận thêm trường bắt buộc announcements: LicenseAnnouncement[], lấy bằng AnnouncementsService.activeFor({ownerId, currentPlanId}, now) (…)"`: đã ghi vào `## Notes` của story 6.

**Còn lại / rủi ro:**
- Bảng `Announcement` không có index (story cấm đổi schema); bộ lọc chạy mỗi check / heartbeat. Với số thông báo nhỏ p95 vẫn 52 ms; nếu bảng lớn lên nhiều thì cần index (ví dụ `(isActive, deletedAt, startsAt)`) ở story khác.
- Chưa mở trang trong trình duyệt thật; giao diện chỉ được kiểm bằng Vitest + Testing Library (jsdom). So khung xem trước với hộp thông báo của phần mềm thật để Story 7.5 / Epic 4.

**Kiểm lại ở bước Verify (orchestrator, 2026-12-12, `license_test_w2`):** đọc diff từ baseline; chạy lại mọi lệnh của `## Verification`: spec shared 88, api 220, admin 37 (lệnh admin cần `TZ=UTC` như script `test`) xanh; `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 581, api 1062, admin 433, `test:vn-tz` 107); `test:e2e` 40 suite / 826 test xanh; `test:load` xanh (3 000 request, p50 25,99 ms, p95 46,01 ms, p99 57,03 ms); `apps/api/prisma` không đổi, không có `.pem` / `keys/` / `.env`. Kiểm ma trận: mỗi dòng I/O Matrix có test e2e đã chạy và xanh (`announcements.e2e-spec.ts`: CRUD ADMIN, Sai dữ liệu, STAFF; `license-announcements.e2e-spec.ts`: Envelope, Hết hiệu lực gồm `endsAt` = now, Chuyển người phụ trách, Envelope kèm lỗi).

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Drawer: khi ADMIN sửa thông báo do người khác tạo, lựa chọn `OWNER` vẫn ghi "Khách của tôi" dù server giữ `createdById` nên `OWNER` đến khách của người tạo (bảng đã ghi `Khách của {createdByName}`) — đã xác minh ở `targetOptions` (nhãn cố định `ANNOUNCEMENT_TARGET_LABELS`) và `EditableColumns` không có `createdById`. Đã sửa: `targetOptions(me, announcement)` ghi `Khách của ${createdByName}` khi `createdById !== me.id`; test mới (ADMIN mở thông báo OWNER của nhân viên thấy nhãn người tạo, không có "Khách của tôi").
  - `[low]` `[reject]` STAFF không bật / tắt được (Switch gửi `{isActive}` → 403) thông báo của mình mà ADMIN đã đổi sang ALL / PLAN, trong khi vẫn xóa được — có thật (gộp với `target` đang lưu rồi `assertTargetAllowed`; `remove` không xét `target`), nhưng đúng quy tắc đã chốt "STAFF: thông báo sau khi gộp phải `OWNER`" của Boundaries, chỉ gặp khi ADMIN chủ động đổi đối tượng thông báo của nhân viên (hiếm), không đổi dữ liệu (403 kèm thông điệp), và xóa thông báo của chính mình nằm trong phạm vi "chỉ thấy / sửa thông báo của mình"; sửa cần thêm nhánh tắt Switch theo vai trò và đối tượng.
  - `[low]` `[reject]` STAFF `POST` `target: 'PLAN'` thiếu `planId` (hoặc ALL kèm `endsAt <= startsAt`) nhận 400 từ superRefine của schema trước khi service trả 403 — có thật (`ZodValidationPipe` chạy trước handler), nhưng request đó sai dạng, không có gì được ghi ở cả hai đường, form của nhân viên không bao giờ gửi ALL / PLAN (chỉ có "Khách của tôi"), TCCN 2 với PLAN hợp lệ vẫn 403 (e2e); sửa cần bỏ refine dùng chung của schema (lệch Design Notes, đổi spec shared và kiểm tra form).
  - `[low]` `[patch]` `PlanField`: khi `/plans` đang tải hoặc lỗi, gói còn sống của thông báo đang sửa hiện "… (đã xóa)" vì `list = plans.data ?? []` — đã xác minh. Đã sửa: hậu tố "(đã xóa)" chỉ thêm khi `plans.data` đã tải xong mà không có gói; đang tải / lỗi vẫn có lựa chọn với tên thường.
  - `[low]` `[patch]` Khung xem trước hiện `content` chưa trim nên dòng trống đầu / cuối hiện trong xem trước nhưng không có trong bản lưu (schema `.trim()`) — đã xác minh ở `announcement-preview.tsx`. Đã sửa: hiện `content.trim()`, xuống dòng giữa giữ nguyên; test xem trước gõ `\n\n  …  \n\n` và khẳng định `textContent` bằng nội dung đã trim.
- Kiểm lại sau patch (`license_test_w2`): spec shared 88, api 220, admin 38 (`TZ=UTC`) xanh; `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 581, api 1062, admin 434, `test:vn-tz` 107); `test:e2e` 40 suite / 826 test xanh; `test:load` xanh (3 003 request, p50 41,48 ms, p95 195,59 ms, p99 278,79 ms — máy bận hơn lần đo trước, vẫn < 300 ms; api không đổi sau patch); `apps/api/prisma` không đổi, không có `.pem` / `keys/` / `.env`.

## Design Notes

**Schema shared (`schemas/announcements.ts`):**

```ts
const title = z.string({ error: 'Nhập tiêu đề.' }).trim().min(1, …).max(200, { error: 'Tiêu đề tối đa 200 ký tự.' });
const content = z.string({ error: 'Nhập nội dung.' }).trim().min(1, …).max(5000, …); // chỉ trim hai đầu, giữ \n
const instant = (msg) => z.iso.datetime({ offset: true, error: msg }); // 'Thời điểm bắt đầu không hợp lệ.' / '… kết thúc …'
announcementCreateSchema = z.object({ title, content, level: z.enum(AnnouncementLevel, …), target: z.enum(AnnouncementTarget, …),
  planId: z.uuid(…).toLowerCase().nullish(), startsAt: instant(…).nullish(), endsAt: instant(…).nullish(), isActive: z.boolean().default(true) })
  .superRefine(/* PLAN && !planId → path planId 'Chọn gói cho thông báo theo gói.'; cả hai mốc có và endsAt <= startsAt → path endsAt 'Thời điểm kết thúc phải sau thời điểm bắt đầu.' */);
announcementUpdateSchema = z.object({ title?, content?, level?, target?, planId: …nullable().optional(), startsAt: instant(…).optional(), endsAt: …nullable().optional(), isActive? });
interface AnnouncementItem { id; title; content; level; target; planId: string | null; planName: string | null;
  createdById; createdByName: string; startsAt /* ISO */; endsAt: string | null; isActive; createdAt; updatedAt }
```

Thông điệp dùng chung cho server và form: `ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE`, `ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE` ("Gói không tồn tại hoặc đã bị xóa."), `ANNOUNCEMENT_TIME_ORDER_MESSAGE`. Nhãn `ANNOUNCEMENT_LEVEL_LABELS` (Thông tin / Cảnh báo), `ANNOUNCEMENT_TARGET_LABELS` (Tất cả khách / Theo gói / Khách của tôi).

**Service:** lặp lại mẫu `DiscountCodesService` (không gộp helper chung: hai module khác cột, gộp là cấu trúc thừa).
- `list(me)`: `findMany({ where: scope.announcementWhere(me), orderBy: [{createdAt:'desc'},{id:'desc'}] })`, không phân trang (số ít, như mã giảm giá; bảng admin phân trang phía client); đọc tên gói / người tạo theo tập id.
- `create(me, input)`: STAFF và `target !== OWNER` → 403; `startsAt = input.startsAt ?? clock.now()`; kiểm `endsAt > startsAt`; PLAN → `plan.count({ id, deletedAt: null })`; `createdById: me.id`.
- `update(me, rawId, input)`: `parseUuid` → 404; transaction: `SELECT id FROM "Announcement" WHERE id = ${id}::uuid FOR UPDATE` → `findFirst({ where: announcementWhere(me, { id }) })` null → 404 → gộp → STAFF và `merged.target !== OWNER` → 403 → `merged.planId = target === PLAN ? planId : null` → PLAN không gói → 400; đổi `target`/`planId` → kiểm gói; đổi `startsAt`/`endsAt` → kiểm thứ tự → chỉ ghi trường đổi.
- `remove(me, rawId)`: `updateMany({ where: announcementWhere(me, { id }), data: { deletedAt: clock.now() } })`, `count` 0 → 404.

```ts
async activeFor({ ownerId, currentPlanId }: AnnouncementAudience, now: Date, db: Db = this.prisma): Promise<LicenseAnnouncement[]> {
  const rows = await db.announcement.findMany({
    where: { deletedAt: null, isActive: true, startsAt: { lte: now }, AND: [
      { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      { OR: [{ target: 'ALL' }, ...(currentPlanId ? [{ target: 'PLAN', planId: currentPlanId }] : []), { target: 'OWNER', createdById: ownerId }] } ] },
    orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], select: { id, title, content, level } });
  return rows.map(({ id, title, content, level }) => ({ id, title, content, level }));
}
```

`LicenseService.touch` gọi `activeFor` sau transaction (không giữ khóa khách lâu hơn), `now` là mốc đọc dưới khóa. `loginLocked` gọi trong transaction với `tx` vì envelope kèm lỗi được dựng ở đó.

**Trang Thông báo app** (`/announcements`, mọi vai trò): tiêu đề + nút "Tạo thông báo". Bảng: "Tiêu đề", "Mức độ" (Tag xanh "Thông tin" / cam "Cảnh báo"), "Đối tượng" (Tất cả khách · `Gói: {planName}` · "Khách của tôi" nếu `createdById === me.id`, ngược lại `Khách của {createdByName}`), "Người tạo", "Hiệu lực" (`formatVnDateTime(startsAt)` – `endsAt` hoặc "Không thời hạn"), "Bật" (Switch → PATCH `{isActive}`), "Thao tác" ([Sửa], [Xóa] Popconfirm "Xóa thông báo này?"). Rỗng: "Chưa có thông báo nào. Tạo thông báo đầu tiên" + nút. Tải: Skeleton; lỗi: Alert `apiErrorMessage`. Drawer "Tạo thông báo" / "Sửa thông báo": Tiêu đề, Nội dung (TextArea), Mức độ (Radio), Đối tượng (Radio; STAFF chỉ "Khách của tôi", giá trị buộc `OWNER`), Gói (Select trong component con gọi `usePlans`, chỉ hiện khi PLAN, bắt buộc), Bắt đầu (DatePicker `showTime` `DD/MM/YYYY HH:mm`, mặc định bây giờ giờ VN), Kết thúc (như trên, `allowClear`, placeholder "Không thời hạn"), Bật (Switch); rule bằng `zodRule` của schema shared; lỗi 400 gắn vào ô theo `field`. Khung "Xem trước" (`Form.useWatch`): hộp như modal phần mềm (UX 4.7), viền / thanh tiêu đề xanh `#1677ff` (INFO) hoặc cam `#fa8c16` (WARNING), `data-level`, tiêu đề, nội dung `white-space: pre-wrap`, nút "Đã hiểu" (không làm gì).

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/announcements.spec.ts src/enums.spec.ts src/license-status.spec.ts src/audit-actions.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/modules/announcements src/common/scope src/modules/license src/modules/client-auth` -- expected: xanh.
- `pnpm --filter admin exec vitest run src/pages/announcements src/utils/vn-time.test.ts` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (admin chỉ `Test timed out in 5000ms` thì chạy `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh. Không dùng `license_test` hay `license_test_w3`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:load` -- expected: xanh, p95 < 300 ms.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` và `git diff --stat <baseline_revision> -- apps/api/prisma` -- expected: rỗng.

## Auto Run Result

Status: built

- **Tóm tắt:** Admin và nhân viên quản lý thông báo app tại `/api/admin/announcements` (`GET` list, `GET :id`, `POST`, `PATCH :id`, `DELETE :id` xóa mềm). Phạm vi lấy từ `CustomerScopeService.announcementWhere`: nhân viên chỉ thấy / sửa / xóa thông báo của mình (ngoài phạm vi 404) và chỉ đối tượng "Khách của tôi" (khác thì 403, không ghi gì); PLAN cần gói còn tồn tại, `endsAt` phải sau `startsAt` (400 đúng trường); mỗi lần tạo / sửa / bật / tắt / xóa một dòng audit `ANNOUNCEMENT_*` (`entityType` `Announcement`). Envelope của login (cả envelope kèm lỗi 403), check, heartbeat mang `announcements` đang hiệu lực khớp khách (ALL; PLAN theo `currentPlanId`; OWNER theo `ownerId` hiện tại), lọc bằng một truy vấn ở DB, mỗi phần tử đúng `{id, title, content, level}`, sắp `startsAt` tăng dần; không đổi định dạng payload, không tăng `v`. Trang Thông báo app thật ở admin: bảng (Switch bật / tắt, sửa, xóa có xác nhận, rỗng / tải / lỗi), Drawer tạo / sửa chọn ngày giờ theo giờ VN, khung xem trước như hộp thông báo trong phần mềm.
- **File:**
  - `packages/shared/src/enums.ts`, `license-status.ts`, `audit-actions.ts`, `index.ts` (+ spec) — enum `AnnouncementLevel` / `AnnouncementTarget`, `LicenseAnnouncement.level`, `LICENSE_ANNOUNCEMENT_KEYS`, 5 hằng số audit và entity `Announcement`.
  - `packages/shared/src/schemas/announcements.ts` (+ spec) — schema tạo / sửa, `AnnouncementItem`, thông điệp, nhãn.
  - `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) — `announcementWhere`.
  - `apps/api/src/modules/announcements/` (service + spec, controller, module, dto) và `apps/api/src/app.module.ts` — CRUD và `activeFor`.
  - `apps/api/src/modules/license/` (`license-payload.ts`, `license.service.ts`, `license.module.ts` + spec) và `apps/api/src/modules/client-auth/` (`client-auth.service.ts`, `client-auth.module.ts` + spec) — điền `announcements` vào envelope.
  - `apps/api/test/` — `announcements.e2e-spec.ts`, `license-announcements.e2e-spec.ts`, `support/announcements.ts` mới; `scope-matrix.e2e-spec.ts` (+21 dòng), `load/license.load-spec.ts` (seed thông báo).
  - `apps/admin/src/api/announcements.ts`, `apps/admin/src/pages/announcements/` (trang, Drawer, xem trước, test), `apps/admin/src/utils/vn-time.ts` (+ test), `apps/admin/src/router.tsx` — trang Thông báo app.
  - Ticket 3.6 (`## Notes`, qua `tickets.py note`) — `buildLicensePayload` cần `announcements`.
- **Review (quick):** 5 phát hiện, đều `low`. 3 patch (nhãn "Khách của tôi" khi ADMIN sửa thông báo của người khác; hậu tố "(đã xóa)" lúc `/plans` đang tải; xem trước chưa trim nội dung). 2 reject: nhân viên không bật / tắt được thông báo của mình mà ADMIN đã đổi sang ALL / PLAN (đúng quy tắc gộp đã chốt, hiếm, không đổi dữ liệu); nhân viên gửi PLAN thiếu gói nhận 400 trước 403 (request sai dạng, form nhân viên không gửi được, không ghi gì). Không defer.
- **Follow-up review:** `false` — vòng đầu, patch 0 high, 0 medium, 3 low.
- **Kiểm chứng (sau patch):** `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (shared 581, api 1062, admin 434, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (40 suite / 826 test, gồm `announcements` 28, `license-announcements` 7, ma trận +21 dòng); `test:load` xanh (p95 46,01 ms lúc máy rảnh, 195,59 ms lúc máy bận, đều < 300 ms); `apps/api/prisma` không đổi; không có `.pem` / `keys/` / `.env`. Kiểm tra đột biến (bỏ điều kiện `endsAt`, bỏ phạm vi STAFF, bỏ 403 STAFF): đều đỏ. Lệnh admin của `## Verification` cần `TZ=UTC` (như script `test`).
- **Rủi ro còn lại:** bảng `Announcement` không có index (story cấm đổi schema), bộ lọc chạy mỗi check / heartbeat / login — cần index nếu bảng lớn; giao diện chỉ kiểm bằng Vitest (jsdom), chưa mở trình duyệt thật; so xem trước với hộp thông báo trong phần mềm thật để Story 7.5 / Epic 4; nhân viên không tắt được thông báo của mình mà ADMIN đã đổi sang ALL / PLAN (Switch báo 403).
