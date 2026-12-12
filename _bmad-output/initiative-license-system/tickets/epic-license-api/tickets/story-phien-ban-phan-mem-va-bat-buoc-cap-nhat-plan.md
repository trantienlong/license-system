---
title: 'Story 3.4: Phiên bản phần mềm và bắt buộc cập nhật'
type: feature
ticket: '4'
created: '2026-12-12'
status: built
baseline_revision: '1f2dddc540d33ffb59e927bc72cca13677c8e88f'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-phien-ban-phan-mem-va-bat-buoc-cap-nhat.md'
  - '{project-root}/docs/planning/architecture.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có danh sách phiên bản app, chưa chọn được bản mới nhất / tối thiểu, envelope luôn `update: null` và không bao giờ `UPDATE_REQUIRED`, nên phần mềm cũ không bị buộc cập nhật (FR-71, FR-115, D6); trang `/app-versions` vẫn là trang giữ chỗ.

**Approach:** Module mới `app-versions` (CRUD `/api/admin/app-versions`, ADMIN) và `GET`/`PUT /api/admin/settings/app` trong `SettingsController` (ghi qua `SettingsService.update` có `FOR UPDATE` + audit `SETTINGS_UPDATE`). Bộ xây payload dùng chung (check, heartbeat, login) nhận khối `update` tính bằng `semver` từ `appVersion` và cấu hình; `licenseStatus` chèn `UPDATE_REQUIRED` sau `EXPIRED`/`PENDING_PAYMENT`. Trang Phiên bản app thật ở admin.

## Boundaries & Constraints

**Always:**
- Thứ tự trạng thái (8.1): `DELETED` > `LOCKED` > `PENDING_PAYMENT` / `EXPIRED` > `UPDATE_REQUIRED` > `TRIAL` / `ACTIVE`. `UPDATE_REQUIRED` khi `min !== null && semver.lt(appVersion, min)`; `offlineValidUntil` null với `UPDATE_REQUIRED` (chỉ `ACTIVE`/`TRIAL` có).
- Khối `update` luôn là object, đúng thứ tự khóa `{required, available, latest, min, url, notes}`: `required` như trên (không phụ thuộc trạng thái, FR-71), `available = latest !== null && semver.lt(appVersion, latest)`, `url`/`notes` là `downloadUrl`/`releaseNotes` của bản `latest` (null khi chưa chọn hoặc không tìm thấy dòng). Envelope kèm lỗi đăng nhập cũng mang khối này. `appVersion`: header `X-App-Version` (check, heartbeat), body (login).
- So sánh bằng gói `semver` 7.8.6 (dependency của api, ghim chính xác) + `@types/semver` 7.8.0 (devDependency); không so chuỗi.
- `appVersionSchema` (shared) từ chối phần major/minor/patch > `Number.MAX_SAFE_INTEGER` (`semver` ném lỗi với số đó → 500 ở check); dùng chung cho header, body login và số phiên bản admin nhập.
- `PUT /settings/app` thay cả nhóm: hai khóa bắt buộc, mỗi khóa `null` hoặc semver; bản không có trong danh sách → 400 `VALIDATION_ERROR` ở đúng trường; `min` mới hơn `latest` → 400 ở `minSupportedVersion`; `min` có mà `latest` null → 400 ở `latestVersion` (UX 4.6: màn hình bắt buộc cập nhật cần bản mới nhất và link tải). Lỗi thì rollback, cấu hình không đổi.
- Mọi ghi chạy trong transaction kèm đúng một audit trong cùng transaction: `APP_VERSION_CREATE` / `_UPDATE` / `_DELETE` (`entityType` `AppVersion`), `SETTINGS_UPDATE` (`entityId` `app`, cả nhóm trước / sau).
- Mọi chuỗi giao diện tiếng Việt; trang có rỗng / đang tải / lỗi theo UX 5.

**Never:**
- Không đổi `schema.prisma`, không migration (`AppVersion` đã có), không thêm khóa payload, không tăng `v`, không `client-sdk/PROTOCOL.md` (Story 4.1); màn hình cập nhật trong phần mềm (Story 4.6); `announcements` (Story 3.5); `/account`, `/renewal-info` (Story 3.6).
- Không đổi `EDITABLE_SETTING_GROUPS`, route / dạng dữ liệu của bốn nhóm Story 1.9, `SETTING_GROUPS`; không đưa `app` vào trang Cấu hình.
- Không thêm thùng rác / xóa mềm cho phiên bản (xóa hẳn); không sửa được số phiên bản (khóa `version` của PATCH bị bỏ như khóa lạ).
- Không chạm `.env`, checkout chính, `sales-data.ts`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| CRUD (TCCN 1) | ADMIN tạo `1.2.0`, `1.4.0` (`releasedDate`, `downloadUrl`, `releaseNotes`), PATCH `downloadUrl` của `1.4.0`, xóa bản không chọn | 201 / 200 / 204; `GET` trả đúng dữ liệu, bản mới hơn trước | — |
| Sai dữ liệu | tạo `1.4`, `v1.2.0`; `downloadUrl` `ftp://…`; `releasedDate` `2026-02-30`; tạo lại `1.2.0`; PATCH/DELETE id lạ hoặc không phải UUID | 400 `VALIDATION_ERROR` nêu trường; 409 `APP_VERSION_TAKEN`; 404 `NOT_FOUND` | không ghi, không audit |
| Xóa bản đang chọn (Notes (a)) | `1.4.0` là latest hoặc min | 409 `APP_VERSION_IN_USE`, bản vẫn còn | không audit |
| Chọn cấu hình (TCCN 2) | `{latest:"1.4.0", min:"1.2.0"}`; rồi latest `1.5.0` (chưa có); rồi min `abc` | 200, `GET` trả đúng; 400 field `latestVersion`; 400 field `minSupportedVersion`; cấu hình giữ `1.4.0`/`1.2.0` | audit chỉ lần đầu |
| Cấu hình chéo (Notes (b)) | min `1.4.0` latest `1.2.0`; min `1.2.0` latest null; cả hai null | 400 `minSupportedVersion`; 400 `latestVersion`; 200 | — |
| Khối update (TCCN 3) | latest `1.4.0`, min `1.2.0`, khách còn hạn; app `1.3.0` / `1.4.0` | `ACTIVE`, `update` = `{false, true, "1.4.0", "1.2.0", url, notes}` / `available` false | — |
| Bắt buộc (TCCN 4) | min `1.2.0`, app `1.1.9`; khách còn hạn, dùng thử, hết hạn, chưa kích hoạt, khóa, xóa; check, heartbeat, login | còn hạn / dùng thử: `UPDATE_REQUIRED`, `update.required` true (login 200 + token); còn lại giữ `EXPIRED`, `PENDING_PAYMENT`, `LOCKED`, `DELETED` (login 403 kèm envelope) | — |
| Semver (TCCN 4) | min `1.9.0`, app `1.10.0`; app `1.2.0-beta.1` với min `1.2.0` | `ACTIVE`; `UPDATE_REQUIRED` | — |
| Chưa cấu hình (TCCN 5) | cả hai null, app bất kỳ | `update` = `{false, false, null, null, null, null}`, trạng thái không đổi | — |
| Header số lớn | `X-App-Version` `9007199254740992.0.0` | 400 `VALIDATION_ERROR` field `X-App-Version` (không 500) | log warn như guard |
| Phân quyền (TCCN 7) | STAFF gọi 4 route `/app-versions*`, `GET`/`PUT /settings/app` | 403 `FORBIDDEN`; ADMIN thành công | — |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:328` -- `AppVersion {id, version @unique, releasedAt, downloadUrl, releaseNotes?, createdAt}`; không `deletedAt`. Không đổi.
- `apps/api/src/modules/settings/defaults.ts` -- `AppSettings` (`latestVersion`, `minSupportedVersion`, mặc định null) đang khai báo tại chỗ; `SETTING_GROUPS` có `app`.
- `apps/api/src/modules/settings/settings.service.ts` -- `get(group)` (gộp nông lên mặc định), `VIEWS` (chỉ 4 nhóm), private `update<G extends EditableSettingGroup>(group, actorId, next)` (INSERT `{}` ON CONFLICT → `SELECT … FOR UPDATE` → `tx.setting.update` → `audit.log(SETTINGS_UPDATE, entityId: group, before, after)`), `validationError(field, message)`. `settings.service.spec.ts` kiểm `update` qua các writer công khai.
- `apps/api/src/modules/settings/settings.controller.ts` -- route tĩnh theo nhóm, `@Roles(ADMIN)` ở class; docstring nói `app` trả 404 (sửa). `dto/settings.dto.ts` -- mẫu `createZodDto`.
- `apps/api/src/modules/discount-codes/discount-codes.service.ts` -- mẫu CRUD admin: `parseUuid` → 404, kiểm trùng trước + bắt `P2002` → 409, `$queryRaw … FOR UPDATE` khi sửa, chỉ ghi / audit trường đổi, `toItem` (Date → ISO), `startOfVnDate` cho ngày `YYYY-MM-DD`. Controller / module / dto cùng thư mục là mẫu `@Controller('admin/…')`.
- `apps/api/src/modules/license/license-payload.ts` -- `licenseStatus`, `buildLicensePayload` (`update: null`), `buildLoginRejectionPayload` (`LoginRejectionPayloadInput = Omit<BuildLicensePayloadInput,'session'> & {fingerprint}`); spec `license-payload.spec.ts` (dòng 106, 246 kỳ vọng `update: null`).
- `apps/api/src/modules/license/license.service.ts:72-130` -- `touch`: `settings.get('license')` trước transaction, `buildLicensePayload({customer, session: ctx, license, now, nonce})`; `ctx.appVersion` là header đã kiểm. Spec dựng `new LicenseService(prisma, settings, signer, clock, logger)` (dòng 111).
- `apps/api/src/modules/client-auth/client-auth.service.ts:114-345` -- `login` đọc `settings.get('license')`; `loginLocked` dựng `rejection` (dòng ~207) và payload thành công (dòng ~330) với `input.appVersion`. Spec dựng `new ClientAuthService(...)` (dòng 160).
- `apps/api/src/modules/license/license.module.ts`, `client-auth/client-auth.module.ts`, `apps/api/src/app.module.ts` -- đăng ký module.
- `packages/shared/src/license-status.ts` -- `LicenseUpdateInfo` (đã đúng 6 khóa), `LicensePayloadV1.update: LicenseUpdateInfo | null`. `schemas/client-license.ts` -- `SEMVER_PATTERN`, `appVersionSchema`, `APP_VERSION_MESSAGE`. `schemas/fields.ts` -- `trimmedText`, `optionalText`. `schemas/audit-logs.ts` -- `isCalendarDate`. `schemas/discount-codes.ts` -- mẫu `calendarDate`.
- `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts`, `audit-actions.ts` (+ `AuditEntityType`, nhãn), `audit-actions.spec.ts:121` (`toEqual` danh sách entity type), `index.ts`.
- `apps/api/test/support/client-sessions.ts` -- `openClientSession`, `clientLicenseCall({appVersion})`, `createLoginCustomer`, `clientLogin({appVersion})`, `DEFAULT_APP_VERSION` `'1.2.0'`, `setLicenseSettings` (mẫu upsert `Setting`). `scope-actors.ts` -- `createScopeActors`, `asAdmin()`, `asStaff()`. `license-envelope.ts` -- `verifyEnvelope`, `decodeLicense`. `sales-data.ts` -- `createCustomer` (không sửa).
- `apps/api/test/license-check.e2e-spec.ts:161,181`, `client-login.e2e-spec.ts:198,364` -- kỳ vọng `update: null` (đổi sang khối "chưa cấu hình"). `settings-api.e2e-spec.ts:284` -- `it.each(['app','foo'])` "no route" (bỏ `app`). `scope-matrix.e2e-spec.ts` -- `Fixtures`, `beforeAll`, `rows()`.
- `apps/admin/src/navigation.ts` -- `/app-versions` đã có, `adminOnly`. `router.tsx` -- `PAGE_COMPONENTS`. Mẫu trang: `pages/discounts/discounts-page.tsx`, `discount-form-drawer.tsx`, `discounts-page.test.tsx` (`mockApi`, `renderApp`, API giả có trạng thái); `api/discount-codes.ts` (hook + invalidate `onSettled`); `pages/settings/use-settings-form.ts` (gắn `apiFieldErrors` vào ô); `utils/api-error.ts`, `utils/zod-rule.ts`, `utils/vn-time.ts` (`formatVnDate`, `vnDay`, `vnDateString`); `layouts/admin-layout.test.tsx:102` đã kiểm STAFF bị chặn ở `/app-versions`.
- `docs/planning/architecture.md:93` -- mẫu dòng bảng phiên bản (autocannon).

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-lock.yaml`, `docs/planning/architecture.md` mục 3 -- thêm `semver` 7.8.6 (dependency), `@types/semver` 7.8.0 (devDependency), `pnpm install`; dòng bảng phiên bản `semver · @types/semver (Story 3.4, api; ngoài danh sách: so sánh semver cho UPDATE_REQUIRED, FR-71)` `7.8.6 · 7.8.0` -- C8 của epic.
- [x] `packages/shared/src/schemas/client-license.ts`, `client-license.spec.ts` -- `appVersionSchema` thêm refine major/minor/patch ≤ `Number.MAX_SAFE_INTEGER` (thông điệp `APP_VERSION_MESSAGE`). Spec: `9007199254740991.0.0` hợp lệ, `9007199254740992.0.0` sai -- tránh 500 ở check.
- [x] `packages/shared/src/schemas/app-versions.ts`, `app-versions.spec.ts`, `index.ts` -- theo Design Notes: `appVersionNumberSchema`, `appVersionCreateSchema`, `appVersionUpdateSchema`, `appSettingsSchema`, `AppVersionItem`, `AppSettings`, các hằng thông điệp. Spec: `1.4`, `v1.2.0`, `' 1.2.0 '` (trim → hợp lệ), URL `ftp:`/không phải URL/2001 ký tự sai, ngày `2026-02-30` sai, `releaseNotes` `''` → null, PUT thiếu khóa sai, `null` hợp lệ, `abc` sai.
- [x] `packages/shared/src/error-codes.ts`, `messages.vi.ts`, `error-codes.spec.ts` -- `APP_VERSION_TAKEN` ("Phiên bản này đã có trong danh sách."), `APP_VERSION_IN_USE` ("Phiên bản đang được chọn làm bản mới nhất hoặc tối thiểu. Bỏ chọn trước khi xóa."), chú thích Story 3.4; spec khẳng định chuỗi.
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- `APP_VERSION_CREATE` ("Thêm phiên bản app"), `APP_VERSION_UPDATE` ("Sửa phiên bản app"), `APP_VERSION_DELETE` ("Xóa phiên bản app"); `AuditEntityType.APP_VERSION = 'AppVersion'` nhãn "Phiên bản app".
- [x] `packages/shared/src/license-status.ts`, `license-status.spec.ts` -- `LicensePayloadV1.update: LicenseUpdateInfo` (luôn object từ Story 3.4), sửa chú thích `LicenseUpdateInfo` / thứ tự trạng thái.
- [x] `apps/api/src/modules/settings/defaults.ts`, `settings.service.ts`, `settings.service.spec.ts` -- `AppSettings` lấy từ shared; `get(group, client = this.prisma)`; `update` nhận mọi `SettingGroup` và `next(current, tx)` có thể async; `viewApp()`, `updateApp(input, actorId)` theo Design Notes. Spec: hai trường lạ → `fields` có cả hai; min > latest; min không latest; null/null ghi được; truy vấn `FOR SHARE` được gọi; lỗi thì không `setting.update`, không audit; audit `SETTINGS_UPDATE` `entityId` `app`.
- [x] `apps/api/src/modules/settings/settings.controller.ts`, `dto/settings.dto.ts` -- `GET app` → `viewApp()`, `PUT app` (`AppSettingsDto`) → `updateApp(body, me.id)`; sửa docstring.
- [x] `apps/api/src/modules/app-versions/app-versions.service.ts`, `app-versions.service.spec.ts`, `app-versions.controller.ts`, `app-versions.module.ts`, `dto/app-version.dto.ts`, `apps/api/src/app.module.ts` -- `@Controller('admin/app-versions')`, `@Roles(ADMIN)` ở class: `GET` list, `POST` 201, `PATCH :id`, `DELETE :id` 204; service `list`, `create`, `update`, `remove`, `updateConfig()` (Design Notes); module import `SettingsModule`, export service; `AppModule` import. Spec: sắp semver giảm dần (`1.10.0` trước `1.9.0`), 409 trùng (kiểm trước và `P2002`), PATCH không đổi gì → không ghi / không audit, PATCH chỉ audit trường đổi, DELETE đang chọn → 409 không xóa, `FOR UPDATE` trước khi đọc cấu hình, id không UUID → 404 trước DB; `updateConfig` latest null / có / dòng mất.
- [x] `apps/api/src/modules/license/license-payload.ts`, `license-payload.spec.ts` -- `AppUpdateConfig`, `licenseUpdate(appVersion, config)`, `licenseStatus(customer, now, updateRequired)`, `BuildLicensePayloadInput.update` (Design Notes). Spec: ma trận trạng thái × `updateRequired` (6 loại khách), `1.10.0` vs `1.9.0`, prerelease, available/required, config null, `offlineValidUntil` null khi `UPDATE_REQUIRED`, khóa `update` đúng thứ tự, envelope kèm lỗi giữ `update`.
- [x] `apps/api/src/modules/license/license.service.ts`, `license.service.spec.ts`, `license.module.ts` -- inject `AppVersionsService`; `Promise.all([settings.get('license'), appVersions.updateConfig()])` trước transaction; `update: licenseUpdate(ctx.appVersion, config)`. Spec: min > header → `UPDATE_REQUIRED`.
- [x] `apps/api/src/modules/client-auth/client-auth.service.ts`, `client-auth.service.spec.ts`, `client-auth.module.ts` -- như trên với `input.appVersion`, truyền `update` vào cả `rejection` và payload thành công.
- [x] `apps/api/test/support/app-versions.ts` -- `createAppVersion(prisma, partial)` (mặc định `downloadUrl` `https://example.com/app-<version>.dmg`, `releasedAt` cố định), `setAppSettings(prisma, {latestVersion, minSupportedVersion})` (upsert `Setting` `app`), `NO_UPDATE` (khối "chưa cấu hình").
- [x] `apps/api/test/app-versions.e2e-spec.ts` -- dòng CRUD, Sai dữ liệu, Xóa bản đang chọn, Chọn cấu hình, Cấu hình chéo của I/O Matrix qua `createScopeActors().asAdmin()`; `GET /settings/app` sau mỗi lần lỗi vẫn giá trị cũ; audit: đúng một dòng mỗi lần tạo / sửa / xóa (`entityType` `AppVersion`, `after` / `before`), `SETTINGS_UPDATE` có `before`/`after` của nhóm `app`, lần lỗi không thêm dòng; STAFF 403 cả 6 route; song song 20 vòng `PUT` latest=X và `DELETE` X: sau mỗi vòng không bao giờ latest trỏ tới bản đã xóa -- TCCN 1, 2, 7.
- [x] `apps/api/test/license-update.e2e-spec.ts` -- app `createTestApp({ clock: FakeClock })`; dòng Khối update, Bắt buộc (6 khách × check, heartbeat, login; envelope xác minh bằng `app.get(LicenseSigner).publicKey()`, login 403 kiểm `details.envelope`), Semver, Chưa cấu hình, Header số lớn -- TCCN 3, 4, 5.
- [x] `apps/api/test/license-check.e2e-spec.ts`, `client-login.e2e-spec.ts`, `settings-api.e2e-spec.ts`, `scope-matrix.e2e-spec.ts` -- `update: null` → `NO_UPDATE`; "no route" chỉ còn `foo`; ma trận thêm fixture `appVersion`, `appVersionToDelete` (tạo trong `beforeAll` bằng `createAppVersion`) và dòng `GET`/`POST`/`PATCH`/`DELETE` `/app-versions`, `GET`/`PUT /settings/app` (STAFF 403, ADMIN 200/201/204; PUT body `{latestVersion: null, minSupportedVersion: null}`) -- TCCN 7.
- [x] `apps/admin/src/api/app-versions.ts` -- `fetchAppVersions`, `create…`, `update…`, `delete…`, `fetchAppSettings`, `updateAppSettings` (body qua schema shared) và hook `useAppVersions`, `useCreateAppVersion`, `useUpdateAppVersion`, `useDeleteAppVersion` (invalidate `['app-versions']` `onSettled`), `useAppSettings`, `useUpdateAppSettings` (`setQueryData(['settings','app'])`).
- [x] `apps/admin/src/pages/app-versions/app-versions-page.tsx`, `app-version-form-drawer.tsx`, `app-versions-page.test.tsx`, `apps/admin/src/router.tsx` -- trang theo Design Notes; đăng ký `'/app-versions': AppVersionsPage`. Test (API giả có trạng thái như `discounts-page.test.tsx`): bảng đủ 4 cột và dữ liệu; Skeleton khi tải; Alert khi lỗi; rỗng có câu dẫn + nút; thêm (body `releasedDate` `YYYY-MM-DD`), sửa link tải (chỉ gửi trường đổi), xóa có xác nhận, 409 `APP_VERSION_IN_USE` hiện `message.error`; hai Select chỉ có các bản trong danh sách, lưu gửi đúng body, 400 field gắn vào ô; lỗi 409 `APP_VERSION_TAKEN` gắn vào ô Số phiên bản; STAFF mở `/app-versions` thấy 403 và không có request `/app-versions` hay `/settings/app` -- TCCN 6.
- [x] `apps/api/src/modules/license/license-payload.ts`, `apps/api/src/modules/app-versions/app-versions.service.ts`, `apps/api/src/modules/settings/settings.service.ts` (sửa tạm, hoàn lại sau, `diff` với bản sao lưu rỗng) -- kiểm tra đột biến (risk high): (1) đặt `UPDATE_REQUIRED` trước `EXPIRED`; (2) so chuỗi thay `semver.lt`; (3) bỏ `FOR UPDATE` ở `remove` và `FOR SHARE` ở `updateApp` (chạy e2e song song 5 lần; không đỏ thì chèn tạm `pg_sleep(0.05)` giữa đọc cấu hình và xóa để xác nhận test bắt được). (1), (2) phải đỏ ở spec hoặc e2e; ghi kết quả thực tế vào Implementation Notes.
- [x] `_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/` (qua `tickets.py note`, không sửa tay) -- sau khi xong, từ gốc worktree: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api 5 "…"` (`buildLicensePayload` nhận thêm `update`, `announcements` vẫn `[]`) và `… note epic-license-api 6 "…"` (`licenseStatus(customer, now, updateRequired)`; tính trạng thái thì dùng `licenseUpdate` + `AppVersionsService.updateConfig()`); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, then mọi file xanh, gồm `app-versions.e2e-spec.ts`, `license-update.e2e-spec.ts`, ma trận phạm vi có dòng cho 6 route mới, và các e2e của Story 3.2, 3.3 vẫn xanh.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh, gồm `app-versions-page.test.tsx` dựng `/app-versions` bằng `renderApp` (ADMIN thấy bảng 4 cột, hai ô cấu hình chỉ có bản trong danh sách, thêm / sửa / xóa / lưu cấu hình gửi đúng request; STAFF thấy trang 403 và không gọi API phiên bản).
- Given cùng DB, when `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load`, then vẫn xanh (p95 < 300 ms) sau khi check đọc thêm cấu hình phiên bản; số đo ghi vào Implementation Notes.
- Given cây git sau khi build, when `git diff --stat <baseline> -- apps/api/prisma` và `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`, then cả hai rỗng.

## Implementation Notes

**Đã làm (theo Tasks):**
- Thư viện: `semver` 7.8.6 (dependency của api) và `@types/semver` 7.8.0 (devDependency), ghim chính xác, `pnpm install`; thêm dòng vào bảng phiên bản `architecture.md` mục 3. Lý do: so sánh semver cho `UPDATE_REQUIRED` (FR-71), không so chuỗi.
- `packages/shared`: `appVersionSchema` thêm refine major / minor / patch ≤ `Number.MAX_SAFE_INTEGER` (regex có `abort: true` nên mỗi lỗi chỉ một câu `APP_VERSION_MESSAGE`); `schemas/app-versions.ts` (`appVersionNumberSchema`, `appVersionCreateSchema`, `appVersionUpdateSchema`, `appSettingsSchema`, `AppVersionItem`, `AppSettings`, thông điệp); mã lỗi `APP_VERSION_TAKEN`, `APP_VERSION_IN_USE`; audit `APP_VERSION_CREATE` / `_UPDATE` / `_DELETE`, `AuditEntityType.APP_VERSION`; `LicensePayloadV1.update: LicenseUpdateInfo` (luôn object) và hằng `LICENSE_UPDATE_KEYS` (thứ tự 6 khóa, chỉ để test; không thêm khóa payload, không tăng `v`).
- `apps/api`: `SettingsService.get(group, client)`, `update` nhận mọi nhóm với `next(current, tx)` async, `viewApp()`, `updateApp()`; `GET` / `PUT /settings/app`; module `app-versions` (CRUD `/api/admin/app-versions`, `updateConfig()`); `licenseUpdate()`, `licenseStatus(customer, now, updateRequired)`, `BuildLicensePayloadInput.update`; `LicenseService` và `ClientAuthService` đọc `updateConfig()` song song với `license` trước transaction, envelope thành công và envelope kèm lỗi 403 mang cùng khối `update`.
- `apps/admin`: `api/app-versions.ts` (hàm + hook), trang `pages/app-versions/` (Card cấu hình, bảng, Drawer thêm / sửa), `router.tsx` đăng ký `/app-versions`.
- Test: spec shared (`app-versions` mới, `client-license`, `error-codes`, `audit-actions`, `license-status`), spec api (`app-versions.service.spec.ts` mới, `settings`, `license-payload`, `license.service`, `client-auth.service`), e2e mới `app-versions.e2e-spec.ts` (25 ca) và `license-update.e2e-spec.ts` (19 ca), sửa `license-check`, `client-login`, `settings-api`, `scope-matrix` (+18 dòng cho 6 route); admin `app-versions-page.test.tsx` (16 ca).

**Quyết định nhỏ (bổ sung so với Design Notes):**
- `releasedDate`: thiếu thì "Chọn ngày phát hành." (`RELEASED_DATE_REQUIRED_MESSAGE`), sai ngày (`2026-02-30`, sai dạng) thì "Ngày không hợp lệ, cần dạng YYYY-MM-DD." (`RELEASED_DATE_MESSAGE`, cùng câu với mã giảm giá). Link tải quá 2000 ký tự báo `DOWNLOAD_URL_TOO_LONG_MESSAGE` (một câu, `abort`).
- `updateApp` bỏ qua truy vấn `FOR SHARE` khi cả hai trường null (không có dòng nào cần khóa), tránh truyền mảng rỗng làm tham số `text[]`.
- `list` sắp bằng `semver.compareBuild` giảm dần (thay `rcompare`) để thứ tự xác định cả khi hai bản chỉ khác build metadata.
- Dòng phiên bản đọc dưới khóa bằng một hàm `lockAppVersion` dùng chung cho `update` và `remove` (`SELECT` đủ cột `… FOR UPDATE`, không có thì 404).
- Drawer: ô Số phiên bản khóa khi sửa (kèm dòng giải thích); ô Ghi chú trống gửi `null`. Card cấu hình: bỏ chọn gửi `null`; lỗi 400 gắn vào ô theo `field`, kèm `message.error`. Bảng: ghi chú null hiện "–".
- `docs/planning/architecture.md` mục 7.1: dòng Phiên bản thành `CRUD /app-versions` · `GET/PUT /settings/app` (Story 3.4), dòng Cấu hình ghi nhóm `app` chỉ qua `GET/PUT /settings/app` ở dòng Phiên bản (thêm route `GET /settings/app` mà trang Phiên bản app dùng).
- `test/load/license.load-spec.ts` (ngoài danh sách file của Tasks): seed `1.2.0`, `1.4.0` và cấu hình latest `1.4.0` / min `1.2.0`, để mỗi request đo tải thật sự chạy cả hai truy vấn thêm (`Setting` `app` và dòng `AppVersion` của bản mới nhất). `X-App-Version` `1.2.0` vẫn ≥ min nên mọi phản hồi vẫn 200.
- E2E song song (20 vòng `PUT` latest = X và `DELETE` X): `DELETE` gửi trễ `round % 10` ms để thử cả hai thứ tự; đo hai lần chạy: 12 / 13 vòng `PUT` thắng (`200` / `409`), 8 / 7 vòng `DELETE` thắng (`400` / `204`). Không trễ thì cả 20 vòng đều `DELETE` thắng.

**Kiểm thử (2026-12-12, worktree, DB `license_test_w2`, máy đang rất bận: load average 15–36 trên 8 nhân):**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/app-versions.spec.ts src/schemas/client-license.spec.ts src/error-codes.spec.ts src/audit-actions.spec.ts src/license-status.spec.ts`: 5 file, 124 test xanh.
- `pnpm --filter api exec jest src/modules/app-versions src/modules/settings src/modules/license src/modules/client-auth`: 10 suite, 241 test xanh.
- `pnpm --filter admin exec vitest run src/pages/app-versions`: 16 test xanh.
- `pnpm lint`: xanh. `pnpm typecheck`: xanh. `pnpm test`: shared 534 (19 file), api 1004 (49 suite), admin 410 (34 file), `test:vn-tz` 107, đều xanh (không gặp timeout 5000 ms).
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e`: lần 1 38 suite / 770 test xanh; lần 2 (sau khi thêm độ trễ vào e2e song song) 38 suite / 770 test xanh, gồm `app-versions` (25), `license-update` (19), `scope-matrix` (+18 dòng), `license-check`, `license-heartbeat`, `client-login`, `client-login-devices` của Story 3.2, 3.3.
- `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load` (có seed cấu hình phiên bản, mỗi request chạy cả hai truy vấn thêm; Apple M1 × 8, 16 GB, Node 24.9.0, Darwin 25.6.0). Lần cuối, load average ~10: **xanh**, 3 000 request / 60,09 s, toàn 200, p50 26,88 ms · p95 51,87 ms · p99 69,73 ms · max 139,3 ms (Story 3.3 đo p95 46,59 ms). Các lần trước đó lúc load average 18–36 (nhiều tiến trình node của worktree khác): xanh p95 279,76 ms (3 020 request); **đỏ** p95 322,83 ms (2 879 request < 2 900); A/B xen kẽ cùng lúc đó, B = `updateConfig()` thay bằng `{ latest: null, min: null }` (như trước story): B1 **đỏ** p95 772,92 ms (2 150 request), A1 xanh p95 113,81 ms, B2 xanh p95 57,87 ms, A2 xanh p95 199,11 ms. Kết luận: lần đỏ do máy quá tải (bản không đổi cũng đỏ), chi phí thêm của hai truy vấn nhỏ khi máy rảnh không đáng kể. File đã hoàn lại, `diff` với bản sao lưu rỗng.
- `git diff --stat 1f2dddc540d33ffb59e927bc72cca13677c8e88f -- apps/api/prisma`: rỗng. `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`: rỗng.

**Kiểm thử đột biến (risk high):** sao lưu `license-payload.ts`, `app-versions.service.ts`, `settings.service.ts` ra scratchpad, sửa tạm, chép lại bản sao lưu sau mỗi lần, `diff` với bản sao lưu rỗng.
1. Đặt `UPDATE_REQUIRED` trước `EXPIRED` / `PENDING_PAYMENT` trong `licenseStatus`: spec license / client-auth **đỏ 3 ca** (ma trận khách hết hạn, chưa kích hoạt; "keeps EXPIRED, PENDING_PAYMENT…"), e2e `license-update` **đỏ 2 ca** (khách hết hạn, chưa kích hoạt).
2. So chuỗi (`appVersion < min`) thay `semver.lt`: spec **đỏ 4 ca** (`1.2.0-beta.1`, `1.4.0-rc.1`, `1.10.0` vs `1.9.0`, `LicenseService` latest `1.10.0`), e2e **đỏ 2 ca** ("1.10.0 newer than 1.9.0", "1.2.0-beta.1 older than 1.2.0").
3. Bỏ `FOR UPDATE` ở dòng `AppVersion` (`lockAppVersion`) và `FOR SHARE` ở `updateApp`: e2e song song **đỏ ở vòng 0 cả 5/5 lần** (trước khi thêm độ trễ) và lại **5/5 lần** (sau khi thêm độ trễ): `PUT` 200, `DELETE` 204, latest trỏ tới bản đã xóa. Không cần chèn `pg_sleep`. Sau khi hoàn lại: 3 lần chạy liền xanh.

**Ghi chú cho ticket khác (qua `tickets.py note`, chạy từ gốc worktree):**
- Ticket 5 (Story 3.5): `buildLicensePayload` nhận thêm trường bắt buộc `update: LicenseUpdateInfo` (tính bằng `licenseUpdate(appVersion, await AppVersionsService.updateConfig())`); `announcements` vẫn `[]`.
- Ticket 6 (Story 3.6): `licenseStatus(customer, now, updateRequired)` có tham số thứ ba bắt buộc; cần trạng thái license thì dùng `licenseUpdate(...).required` với `AppVersionsService.updateConfig()` (`AppVersionsModule` export service).

**Sau review (patch) và kiểm lại (2026-12-12, DB `license_test_w2`):**
- `useUpdateAppSettings` thêm `onError: invalidate` (tải lại `['app-versions']` khi lưu cấu hình bị lỗi), test admin mới (17 ca); `architecture.md` mục 7.1 ghi `GET/PUT /settings/app`.
- `test/load/license.load-spec.ts`: `afterAll` đợi `DRAIN_MS` (2 s) rồi mới `app.close()`. Lý do: hai lần `test:load` sau review đều xanh về số đo nhưng tiến trình thoát mã 1 vì pool `pg` mở kết nối mới sau khi Jest teardown (stack `pg-pool` `_pulseQueue` → `pg/lib/stream.js` `getStream`: request đang xử lý còn truy vấn xếp hàng khi autocannon đóng socket; mỗi request giờ có thêm hai truy vấn nên cửa sổ này rộng hơn). Sau sửa: hai lần liền xanh, mã 0 (3 000 request, p95 46,46 / 45,93 ms, p99 62,46 / 62,17 ms).
- `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (shared 534, api 1004, admin 411, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (38 suite / 770 test); `git ls-files` không có `.pem` / `keys/` / `.env`; `apps/api/prisma` không đổi.

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `docs/planning/architecture.md` mục 7.1 không ghi route mới `GET /settings/app` (dòng Phiên bản chỉ có `PUT /settings/app`, dòng Cấu hình nói nhóm `app` "chỉ qua `PUT /settings/app`") dù `SettingsController` có `@Get('app')` và trang Phiên bản app dùng nó — đã xác minh ở dòng 692, 695; tài liệu kiến trúc là nguồn route cho story sau (CLAUDE.md: sửa thẳng file kế hoạch). Đã sửa: dòng Phiên bản thành `CRUD /app-versions` · `GET/PUT /settings/app` (Story 3.4), dòng Cấu hình ghi nhóm `app` chỉ qua `GET/PUT /settings/app`; Implementation Notes ghi lại.
  - `[low]` `[patch]` `apps/admin/src/api/app-versions.ts` `useUpdateAppSettings`: lưu cấu hình bị 400 (bản vừa bị xóa ở nơi khác) không tải lại `['app-versions']`, nên ô chọn và bảng vẫn hiện bản đã xóa, khác ba mutation cùng file làm mới ở `onSettled` — đã xác minh (chỉ có `onSuccess: setQueryData`). Đã sửa: thêm `onError: invalidate` (`useInvalidateAppVersions`); test mới "reloads the list after a rejected save…" khẳng định `GET /app-versions` được gọi lại sau 400 (đỏ khi bỏ `onError`).

## Design Notes

**Schema shared (`schemas/app-versions.ts`):**

```ts
export const appVersionNumberSchema = z.string({ error: APP_VERSION_MESSAGE }).trim().pipe(appVersionSchema);
const downloadUrl = z.string({ error: DOWNLOAD_URL_MESSAGE }).trim().max(2000, …)
  .refine((v) => /^https?:\/\//i.test(v) && URL.canParse(v), { error: DOWNLOAD_URL_MESSAGE }); // "Link tải phải là địa chỉ http:// hoặc https://."
appVersionCreateSchema = z.object({ version: appVersionNumberSchema, releasedDate: calendarDate /* YYYY-MM-DD, "Chọn ngày phát hành." */,
  downloadUrl, releaseNotes: optionalText(trimmedText('Ghi chú phát hành', 5000)).default(null) });
appVersionUpdateSchema = z.object({ releasedDate: …optional(), downloadUrl: …optional(), releaseNotes: …optional() });
appSettingsSchema = z.object({ latestVersion: appVersionNumberSchema.nullable(), minSupportedVersion: appVersionNumberSchema.nullable() });
interface AppVersionItem { id; version; releasedAt /* ISO, 00:00 giờ VN của releasedDate */; downloadUrl; releaseNotes: string | null; createdAt }
```

Thông điệp: `APP_VERSION_NOT_LISTED_MESSAGE` "Phiên bản chưa có trong danh sách.", `APP_VERSION_ORDER_MESSAGE` "Phiên bản tối thiểu không được mới hơn phiên bản mới nhất.", `APP_VERSION_LATEST_REQUIRED_MESSAGE` "Chọn phiên bản mới nhất trước khi đặt phiên bản tối thiểu.".

**`SettingsService.updateApp`** (khóa: dòng `Setting` rồi dòng `AppVersion`):

```ts
return VIEW_APP((await this.update('app', actorId, async (_current, tx) => {
  const wanted = [input.latestVersion, input.minSupportedVersion].filter((v) => v !== null);
  const found = await tx.$queryRaw<{ version: string }[]>`
    SELECT "version" FROM "AppVersion" WHERE "version" = ANY(${wanted}::text[]) FOR SHARE`;
  // từng trường không có trong found → fields[] (APP_VERSION_NOT_LISTED_MESSAGE); có lỗi thì ném 400 một lần
  // min !== null && latest === null → 400 latestVersion; semver.gt(min, latest) → 400 minSupportedVersion
  return { latestVersion: input.latestVersion, minSupportedVersion: input.minSupportedVersion };
})).after);
```

**`AppVersionsService.remove(id)`:** transaction: `SELECT "id","version" … FROM "AppVersion" WHERE "id" = ${id}::uuid FOR UPDATE` (không có → 404) → `settings.get('app', tx)` → `version` bằng `latestVersion` hoặc `minSupportedVersion` → 409 `APP_VERSION_IN_USE` → `tx.appVersion.delete` → audit `before: toItem(row)`. Hai phía cùng chạm dòng `AppVersion` nên `PUT` và `DELETE` xếp hàng: `DELETE` trước thì `FOR SHARE` của `PUT` (READ COMMITTED) không thấy dòng → 400; `PUT` trước thì `DELETE` đọc cấu hình mới → 409. `DELETE` không khóa `Setting` nên không vòng chờ.

**`create`:** kiểm `findUnique({ version })` → 409 `APP_VERSION_TAKEN`, bắt `P2002` → 409; `releasedAt = startOfVnDate(releasedDate)`. **`update`:** khóa dòng `FOR UPDATE`, gộp, chỉ ghi và audit trường đổi (`releasedAt` ISO), không đổi thì trả dòng hiện tại. **`list`:** `findMany` rồi sắp `semver.rcompare` (ít dòng, không phân trang, như mã giảm giá).

**`updateConfig()`:** `settings.get('app')` → `latest` có thì `prisma.appVersion.findUnique({ where: { version } })` → `{ latest: row ? { version, downloadUrl, releaseNotes } : { version, downloadUrl: null, releaseNotes: null }, min }` (giữ số `latest` kể cả khi dòng vừa mất).

**Payload:**

```ts
export function licenseUpdate(appVersion: string, { latest, min }: AppUpdateConfig): LicenseUpdateInfo {
  return { required: min !== null && semver.lt(appVersion, min),
    available: latest !== null && semver.lt(appVersion, latest.version),
    latest: latest?.version ?? null, min, url: latest?.downloadUrl ?? null, notes: latest?.releaseNotes ?? null };
}
// licenseStatus: … if (expiresAt <= now) EXPIRED; if (updateRequired) UPDATE_REQUIRED; TRIAL / ACTIVE
// buildLicensePayload: status = licenseStatus(customer, now, update.required); …; update, announcements: []
```

`buildLoginRejectionPayload` không đổi logic (nhận `update` qua input). Đọc cấu hình phiên bản ngoài transaction cùng lúc với `license` (như Story 3.3): thêm hai truy vấn nhỏ mỗi lần check, đo lại bằng `test:load`.

**Trang Phiên bản app** (`/app-versions`, chỉ ADMIN): tiêu đề "Phiên bản app" + nút "Thêm phiên bản". Card "Cấu hình phiên bản": hai `Select` `allowClear` "Phiên bản mới nhất", "Phiên bản tối thiểu" (placeholder "Chưa chọn", options = danh sách, bỏ chọn gửi `null`), nút "Lưu" ("Đã lưu cấu hình phiên bản."), lỗi 400 gắn vào ô theo `field`. Bảng: "Số phiên bản" (kèm Tag "Mới nhất" / "Tối thiểu" khi đang chọn), "Ngày phát hành" (`formatVnDate`), "Link tải" (link mở tab mới), "Ghi chú" (cắt dòng, ellipsis), "Thao tác" ([Sửa], [Xóa] có Popconfirm "Xóa phiên bản này?"). Drawer "Thêm phiên bản" / "Sửa phiên bản": Số phiên bản (khóa khi sửa), Ngày phát hành (DatePicker `DD/MM/YYYY`, mặc định hôm nay giờ VN), Link tải, Ghi chú phát hành (TextArea); rule bằng `zodRule` của schema shared. Rỗng: "Chưa có phiên bản nào. Thêm phiên bản đầu tiên" + nút. Đang tải: Skeleton; lỗi: Alert `apiErrorMessage`. Hai query (danh sách, cấu hình) phải xong mới dựng Card cấu hình và bảng. Trang mới, không gộp với trang Cấu hình (khác route, khác query).

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/schemas/app-versions.spec.ts src/schemas/client-license.spec.ts src/error-codes.spec.ts src/audit-actions.spec.ts src/license-status.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/modules/app-versions src/modules/settings src/modules/license src/modules/client-auth` -- expected: xanh.
- `pnpm --filter admin exec vitest run src/pages/app-versions` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (admin chỉ `Test timed out in 5000ms` thì chạy `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh. Không dùng `license_test`.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:load` -- expected: xanh, p95 < 300 ms.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` và `git diff --stat 1f2dddc540d33ffb59e927bc72cca13677c8e88f -- apps/api/prisma` -- expected: rỗng.

## Auto Run Result

Status: built

- **Tóm tắt:** Admin quản lý phiên bản app tại `/api/admin/app-versions` (CRUD, ADMIN; semver, `409 APP_VERSION_TAKEN` khi trùng, `409 APP_VERSION_IN_USE` khi xóa bản đang chọn, xóa hẳn) và chọn bản mới nhất / tối thiểu qua `GET`/`PUT /api/admin/settings/app` (bản phải có trong danh sách, bản tối thiểu cần bản mới nhất và không mới hơn nó; `SETTINGS_UPDATE` trước / sau). Envelope của check, heartbeat, login (cả envelope kèm lỗi 403) luôn có khối `update` `{required, available, latest, min, url, notes}` tính bằng `semver`; phần mềm cũ hơn bản tối thiểu nhận `UPDATE_REQUIRED` (sau `DELETED` > `LOCKED` > `EXPIRED` / `PENDING_PAYMENT`, `offlineValidUntil` null). `appVersionSchema` chặn số lớn hơn `Number.MAX_SAFE_INTEGER` (400 thay vì 500). Trang Phiên bản app thật ở admin (Card cấu hình, bảng, Drawer thêm / sửa, rỗng / tải / lỗi; STAFF bị chặn).
- **File:**
  - `packages/shared/src/schemas/app-versions.ts` (+ spec, `index.ts`) — schema tạo / sửa / `PUT /settings/app`, `AppVersionItem`, `AppSettings`, thông điệp.
  - `packages/shared/src/schemas/client-license.ts` (+ spec) — `appVersionSchema` chặn số lõi > `MAX_SAFE_INTEGER`.
  - `packages/shared/src/error-codes.ts`, `messages.vi.ts` (+ spec) — `APP_VERSION_TAKEN`, `APP_VERSION_IN_USE`.
  - `packages/shared/src/audit-actions.ts` (+ spec) — `APP_VERSION_CREATE/UPDATE/DELETE`, entity `AppVersion`.
  - `packages/shared/src/license-status.ts` (+ spec) — `update: LicenseUpdateInfo` luôn object, `LICENSE_UPDATE_KEYS`.
  - `apps/api/src/modules/app-versions/` (service + spec, controller, module, dto) — CRUD và `updateConfig()`.
  - `apps/api/src/modules/settings/` (`settings.service.ts` + spec, `settings.controller.ts`, `dto/settings.dto.ts`, `defaults.ts`) — `GET`/`PUT /settings/app`, `get(group, client)`, `update` mọi nhóm.
  - `apps/api/src/modules/license/` (`license-payload.ts`, `license.service.ts`, `license.module.ts` + spec) và `apps/api/src/modules/client-auth/` (`client-auth.service.ts`, `client-auth.module.ts` + spec) — khối `update`, `UPDATE_REQUIRED`.
  - `apps/api/src/app.module.ts` — import `AppVersionsModule`. `apps/api/package.json`, `pnpm-lock.yaml` — `semver` 7.8.6, `@types/semver` 7.8.0.
  - `apps/api/test/` — `app-versions.e2e-spec.ts`, `license-update.e2e-spec.ts`, `support/app-versions.ts` mới; sửa `license-check`, `client-login`, `settings-api`, `scope-matrix` (+18 dòng), `load/license.load-spec.ts` (seed cấu hình, đợi drain trước khi đóng app).
  - `apps/admin/src/api/app-versions.ts`, `apps/admin/src/pages/app-versions/` (trang, Drawer, test), `apps/admin/src/router.tsx` — trang Phiên bản app.
  - `docs/planning/architecture.md` — mục 3 (dòng `semver`), mục 7.1 (`GET/PUT /settings/app`).
  - Ticket 3.5, 3.6 (`## Notes`, qua `tickets.py note`) — điểm nối cho story sau.
- **Review (quick):** 2 phát hiện, đều `low`, cả hai `patch`: `architecture.md` mục 7.1 thiếu `GET /settings/app`; `useUpdateAppSettings` không tải lại danh sách khi lưu lỗi (thêm `onError`, test mới). Không defer, không reject.
- **Follow-up review:** `false` — vòng đầu, patch 0 high, 0 medium, 2 low.
- **Kiểm chứng (sau patch):** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 534, api 1004, admin 411, `test:vn-tz` 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (38 suite / 770 test, gồm `app-versions` 25, `license-update` 19, ma trận phạm vi +18 dòng); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:load` xanh hai lần liền (3 000 request, toàn 200, p95 46,46 / 45,93 ms); `git ls-files` không có `.pem` / `keys/` / `.env`; `apps/api/prisma` không đổi. Kiểm tra đột biến (UPDATE_REQUIRED trước EXPIRED, so chuỗi thay semver, bỏ hai khóa dòng): đều đỏ, xem Implementation Notes.
- **Rủi ro còn lại:** mỗi check / heartbeat / login đọc thêm hai truy vấn nhỏ (nhóm `app`, dòng bản mới nhất), đo trên máy dev p95 vẫn ~46–55 ms, cần đo lại trên VPS (Story 7.3, 7.4); `test:load` đợi cố định 2 s cho request đang xử lý trước khi đóng app (máy quá tải có thể cần lâu hơn); số đo lúc máy rất bận (load average 18–36) từng vượt 300 ms cả với mã trước story.
