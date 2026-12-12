---
title: 'Story 3.7: Quản lý thiết bị và phiên trên web admin'
type: feature
ticket: '7'
created: '2026-12-13'
status: built
baseline_revision: '5bdfad0f0dfb5a1164410eb638c849aa2bae99bf'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-quan-ly-thiet-bi-va-phien-tren-web-admin.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Web admin chưa xem, gỡ được thiết bị và chưa đá được phiên phần mềm của khách: chưa có `GET/DELETE /api/admin/customers/:id/devices[/:deviceId]`, `GET/DELETE /api/admin/customers/:id/sessions[/:sessionId]`, hai tab Thiết bị, Phiên đăng nhập của trang chi tiết khách vẫn là khung (FR-24, FR-65, FR-120).

**Approach:** Thêm controller + service mới trong module `customers` cho bốn route; thao tác ghi khóa dòng khách (`SELECT … FOR UPDATE`) rồi kiểm phạm vi, ghi thiết bị / phiên và đúng một dòng audit trong cùng transaction. Frontend thêm hook TanStack Query và hai component tab thay hai tab khung.

## Boundaries & Constraints

**Always:**
- Phạm vi qua `CustomerScopeService` (`findCustomerOrThrow` cho GET; `customerWhere(user, { id })` trong transaction cho DELETE). Khách ngoài phạm vi, đã xóa mềm, không tồn tại, id sai dạng (khách, thiết bị, phiên) hoặc thiết bị / phiên không thuộc khách của đường dẫn: 404 `NOT_FOUND`, không ghi gì.
- Gỡ máy (một transaction, khóa khách trước): `Device.revokedAt = now`, `revokedById = user.id`; mọi phiên mở (`endedAt` null) của thiết bị đó kết thúc `DEVICE_REVOKED` cùng `now`. Đá phiên: `endedAt = now`, `endReason = REVOKED_BY_ADMIN`, thiết bị giữ nguyên. `now` từ `CLOCK`, đọc sau khi có khóa.
- Máy đã gỡ / phiên đã kết thúc: 204, không ghi gì, không audit lần hai. Thành công: 204 không thân.
- Audit: `DEVICE_REVOKE` (entity `Device`) và `SESSION_REVOKE` (entity `ClientSession`) mới trong `audit-actions.ts` kèm nhãn, `customerId` = khách, có `before` / `after`; không bao giờ chọn hay ghi `tokenHash` / token.
- GET thiết bị trả mọi thiết bị (kể cả đã gỡ); GET phiên chỉ phiên đang mở. Chỉ đọc, không audit.
- Mỗi route có dòng ma trận phạm vi (A, ADMIN thành công; B 404), route ghi một `ScopeRow` riêng mỗi vai trò với đích riêng.
- UI tiếng Việt: nút "Gỡ máy", "Đá phiên" có hộp xác nhận; sau thao tác invalidate mọi query khách (`['customers']`: thiết bị, phiên, chi tiết, danh sách, nhật ký).

**Never:**
- Không đổi `schema.prisma`, không migration, không thêm thư viện, không thêm mã lỗi.
- Không sửa `CustomersService`, `customers.controller.ts`, `CustomerScopeService`, login / guard / `LicenseService` (Story 3.2, 3.3); không đụng `TrialDeviceUsage`.
- Không làm tab Lịch sử đăng nhập (Story 6.6), Sử dụng (Story 6.5); không kết thúc phiên `ACCOUNT_DELETED` (Story 7.1); không xuất Excel (Story 6.1); không làm endpoint client của Story 3.6.
- Không đổi hành vi khóa / xóa mềm (không kết thúc phiên) và reset mật khẩu (`PASSWORD_RESET`) của Story 2.5; các tab khác giữ nguyên.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Xem thiết bị (TCCN 1) | K `maxDevices` 2: M1 đang dùng, M0 đã gỡ; nhân viên phụ trách | 200 mảng hai `CustomerDeviceItem` (`name`, `os`, `appVersion`, `firstSeenAt`, `lastSeenAt`, `revokedAt`), máy đang dùng trước; tab: cột UX 3.5, "Đang dùng" / "Đã gỡ", [Gỡ máy] chỉ ở M1, "Máy đang dùng: 1 / 2" | — |
| Gỡ máy (TCCN 2) | K `maxDevices` 1, P mở trên M1 (login thật) | 204; M1 `revokedAt` = now, `revokedById` = người thao tác; P `DEVICE_REVOKED`; check bằng P → 401 `DEVICE_REVOKED`; `GET /customers/:id` `activeDevices` 0; login từ M2 mới → 200; tab hiện "Đã gỡ", "0 / 1" sau refetch | — |
| Xem phiên (TCCN 3) | 1 phiên mở, 2 phiên đã kết thúc | 200 chỉ phiên mở: `id`, `deviceId`, `deviceName`, `ip`, `appVersion`, `startedAt`, `lastHeartbeatAt`; tab có IP, Máy, Bắt đầu, Heartbeat cuối, [Đá phiên] | — |
| Đá phiên (TCCN 4) | P mở (login thật) | 204; P `REVOKED_BY_ADMIN`; check bằng P → 401 `SESSION_REVOKED`; GET phiên không còn P; thiết bị vẫn `revokedAt` null; login lại cùng máy → 200, không thêm thiết bị | — |
| Lặp lại | DELETE máy đã gỡ / phiên đã kết thúc | 204, `revokedAt` / `endedAt` không đổi, không thêm audit | — |
| Phạm vi (TCCN 5) | B gọi 4 route với KA; A gọi `deviceId` / `sessionId` của KB dưới đường dẫn KA; id sai dạng; KA đã xóa mềm | 404 `NOT_FOUND` `details` {} | thiết bị, phiên, audit không đổi |
| Nhật ký (TCCN 6) | sau TCCN 2, 4 | đúng một dòng mỗi thao tác, thấy ở `GET /audit-logs?action=…` (ADMIN) và `GET /customers/:id/audit`; JSON dòng không chứa token, `tokenHash` | — |
| Lỗi UI | DELETE trả lỗi | `message.error(apiErrorMessage)`, bảng giữ nguyên | — |

</intent-contract>

## Code Map

- `apps/api/src/modules/customers/customers.service.ts:825` -- mẫu `lockInScope` (raw `FOR UPDATE` rồi `findFirst` với `customerWhere`), `parseCustomerId` / `notFound` (:142-156), `resetPassword` (:745) mẫu `updateMany` phiên + `audit.log(…, tx)`. Không sửa file này.
- `apps/api/src/modules/customers/customers.controller.ts` -- mẫu guard `@UseGuards(JwtAdminGuard, RolesGuard)`, `@CurrentUser() me: AdminMe`, `@HttpCode`. Không sửa. `customers.module.ts` -- thêm controller, provider mới.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `findCustomerOrThrow`, `customerWhere`. `common/validation/uuid.ts` -- `parseUuid`. `common/audit/audit.service.ts` -- `log(entry, tx)` (tự che `tokenHash`). `common/time/clock.ts` -- `CLOCK`. Enum `SessionEndReason` từ `../../generated/prisma/client`.
- `apps/api/prisma/schema.prisma:233-270` -- `Device`, `ClientSession`. Không đổi.
- `packages/shared/src/audit-actions.ts` (+ `audit-actions.spec.ts`), `index.ts`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `Fixtures`, `ROWS`, `beforeAll`; `test/support/client-sessions.ts` (`clientLogin`, `createLoginCustomer`, `randomFingerprint`, `clientLicenseCall`, `openClientSession`, `setLicenseSettings`), `sales-data.ts` (`createDevice`, `createClientSession`, `createCustomer`), `scope-actors.ts`, `fake-clock.ts`; mẫu e2e `test/client-login-devices.e2e-spec.ts` (`expectError`, FakeClock `NOW`).
- `apps/admin/src/api/customers.ts` -- `CUSTOMERS_KEY` (đổi thành export), mẫu hook. `apps/admin/src/pages/customers/customer-detail-page.tsx` -- `PLACEHOLDER_TABS`, tab render khi được chọn (mẫu `ORDERS_TAB`). `customer-orders-tab.tsx` -- mẫu Skeleton / Alert / Table / Empty. `customer-actions.tsx` -- mẫu `App.useApp()` `modal.confirm`, `message`. `components/date-time-text.tsx`, `utils/api-error.ts`.
- `apps/admin/src/pages/customers/customer-detail-page.test.tsx` -- `detailApi`, `renderLoaded`, `dialog`, `callsOf`; test "loads the audit tab only when opened…" (:759) đang khẳng định bốn tab khung; `apps/admin/src/test-utils.tsx` (`mockApi`, `renderApp`, `apiError`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/audit-actions.ts`, `audit-actions.spec.ts` -- thêm `DEVICE_REVOKE` ("Gỡ máy"), `SESSION_REVOKE` ("Đá phiên") có chú thích Story 3.7; `AuditEntityType` `DEVICE: 'Device'` ("Thiết bị"), `CLIENT_SESSION: 'ClientSession'` ("Phiên phần mềm"); spec khẳng định mã và nhãn.
- [x] `packages/shared/src/schemas/customer-devices.ts`, `index.ts` -- `CustomerDeviceItem`, `CustomerSessionItem` (Design Notes).
- [x] `apps/api/src/modules/customers/customer-devices.service.ts`, `customer-devices.service.spec.ts` -- `listDevices`, `revokeDevice`, `listSessions`, `revokeSession` (Design Notes). Spec (Prisma giả): id sai dạng → 404 không chạm DB; khách ngoài phạm vi / thiết bị, phiên của khách khác → 404, không `update`, không audit; khóa khách trước mọi lệnh ghi; đã gỡ / đã kết thúc → không ghi, không audit; gỡ máy kết thúc phiên của đúng thiết bị; audit đúng `action`, `entityType`, `entityId`, `customerId`, before / after; select không có `tokenHash`.
- [x] `apps/api/src/modules/customers/customer-devices.controller.ts`, `customers.module.ts` -- `@Controller('admin/customers/:id')`, `GET devices`, `DELETE devices/:deviceId` (204), `GET sessions`, `DELETE sessions/:sessionId` (204).
- [x] `apps/api/test/customer-devices.e2e-spec.ts` -- app `FakeClock`, `createScopeActors`; mọi dòng I/O Matrix trừ Lỗi UI; TCCN 2, 4 dùng `clientLogin` + `clientLicenseCall` thật; TCCN 5 so ảnh chụp thiết bị, phiên, số audit trước / sau.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `deviceCustomerA` (khách của A, không route nào khác chạm) với `deviceA`, `deviceToRevokeByA`, `deviceToRevokeByAdmin` và phiên mở `sessionA`, `sessionToRevokeByA`, `sessionToRevokeByAdmin`; `rows()` cho hai GET; DELETE: B → 404 trên `deviceA` / `sessionA`, A và admin → 204 trên đích riêng.
- [x] `apps/admin/src/api/customers.ts`, `apps/admin/src/api/customer-devices.ts` -- export `CUSTOMERS_KEY`; `useCustomerDevices(id)` (`[customers, 'devices', id]`), `useCustomerSessions(id)` (`[customers, 'sessions', id]`), `useRevokeCustomerDevice()`, `useRevokeCustomerSession()` (onSuccess invalidate `[customers]`).
- [x] `apps/admin/src/pages/customers/customer-devices-tab.tsx`, `customer-sessions-tab.tsx`, `customer-detail-page.tsx` -- hai tab (Design Notes) thay hai tab khung, chỉ render khi được chọn; `PLACEHOLDER_TABS` còn Lịch sử đăng nhập, Sử dụng.
- [x] `apps/admin/src/pages/customers/customer-devices-tab.test.tsx`, `customer-detail-page.test.tsx` -- test mới qua `renderApp` trang chi tiết: cột, trạng thái, [Gỡ máy] chỉ máy đang dùng, "Máy đang dùng: 1 / 2"; gỡ máy xác nhận → `DELETE` đúng URL → refetch hiện "Đã gỡ", "0 / 1"; hủy xác nhận → không DELETE; lỗi → `message.error`; tab phiên: cột, đá phiên → dòng biến mất, rỗng → câu dẫn; chỉ gọi API khi mở tab. Sửa test tab khung hiện có cho hai tab còn lại.

**Acceptance Criteria:**
- Given postgres-test chạy, when `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e`, then mọi file xanh, gồm `customer-devices.e2e-spec.ts` và các dòng mới của `scope-matrix.e2e-spec.ts`.
- Given `pnpm lint && pnpm typecheck && pnpm test`, when chạy, then xanh.
- Given cây git sau build, when `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` và `git diff --stat 5bdfad0f0dfb5a1164410eb638c849aa2bae99bf -- apps/api/prisma`, then cả hai rỗng.

## Implementation Notes

- `AuditEntityType` có thêm `Device`: ba test cũ dùng `'Device'` làm ví dụ loại đối tượng chưa có nay đổi sang `'UnknownEntity'` (`apps/api/src/common/audit/audit.service.spec.ts` `@ts-expect-error`, `apps/api/test/audit-logs.e2e-spec.ts` và `packages/shared/src/schemas/audit-logs.spec.ts` ca 400 / reject `entityType` lạ). Chỉ đổi giá trị ví dụ, ý nghĩa test giữ nguyên.
- `revokeDevice` / `revokeSession` chạy `update` với `select: { id: true }` (không đọc lại cả dòng). Hai test hủy xác nhận ở `customer-devices-tab.test.tsx` chờ 50 ms rồi kiểm không có `DELETE` (cùng mẫu với test hủy xóa khách), vì hộp xác nhận antd còn trong DOM khi đóng ở jsdom.
- Không thêm thư viện, không đổi `schema.prisma`, không thêm mã lỗi; `CustomersService`, `customers.controller.ts`, `CustomerScopeService` giữ nguyên.

**Kiểm thử (2026-12-13, worktree `w-3.7`, DB `license_test_w4`):**
- `pnpm --filter @license-system/shared exec vitest run src/audit-actions.spec.ts`: 22 test xanh. `pnpm --filter api exec jest src/modules/customers`: 3 suite, 148 test xanh. `cd apps/admin && TZ=UTC npx vitest run src/pages/customers`: 4 file, 84 test xanh.
- `pnpm lint`, `pnpm typecheck`: xanh. `pnpm test` lần đầu: shared, api xanh; admin đỏ 2 test ở `orders-page.test.tsx`, `discounts-page.test.tsx` chỉ vì `Test timed out in 5000ms` (máy bận, file không liên quan). Chạy lại admin với `--no-file-parallelism`: 43 file, 554 test xanh. Sau patch review: `pnpm -r --workspace-concurrency=1 test` xanh (shared 671, admin 554, api 1301) và `pnpm --filter api test:vn-tz` 126 xanh.
- `TEST_DATABASE_URL=…/license_test_w4 pnpm --filter api test:e2e`: 51 suite, 987 test xanh (trước và sau patch). Chạy riêng `customer-devices.e2e-spec.ts` + `scope-matrix.e2e-spec.ts` với `--json`: 12 / 12 và 207 / 207 test `passed`, gồm 12 dòng ma trận mới.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'`: rỗng. `git diff --stat 5bdfad0f0dfb5a1164410eb638c849aa2bae99bf -- apps/api/prisma`: rỗng.
- Kiểm tra I/O Matrix: mọi dòng có test đã chạy và xanh (e2e cho API, `customer-devices-tab.test.tsx` cho UI, kể cả dòng Lỗi UI).

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 1 findings — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Test e2e `lists a real login with its IP and app version, newest first` (`apps/api/test/customer-devices.e2e-spec.ts:429`) hứa thứ tự "mới nhất trước" nhưng chỉ thấy được một phiên mở — đã xác minh: login luôn kết thúc mọi phiên mở của khách (`client-auth.service.ts` `updateMany` `KICKED_BY_NEW_LOGIN`), nên khách chỉ có tối đa một phiên mở từ luồng thật; thứ tự chỉ được kiểm ở spec qua tham số `orderBy`. Không phải lỗi runtime, chỉ là tên test gây hiểu nhầm. Đã sửa: đổi tên test thành `lists a real login with its IP and app version, and only that session after KICK_OLD`, giữ nguyên các khẳng định; lint, typecheck, unit, toàn bộ e2e xanh lại.

## Design Notes

**Service** (`CustomerDevicesService`, inject `PrismaService`, `CustomerScopeService`, `AuditService`, `CLOCK`):

```ts
async revokeDevice(rawId, rawDeviceId, user): Promise<void> {
  const id = parseUuid(rawId), deviceId = parseUuid(rawDeviceId); // null → 404
  await prisma.$transaction(async (tx) => {
    await lockInScope(tx, user, id); // $queryRaw SELECT "id" FROM "Customer" … FOR UPDATE; findFirst(customerWhere(user,{id}),{select:{id}}) ?? 404
    const device = await tx.device.findFirst({ where: { id: deviceId, customerId: id }, select: { id, name, revokedAt } }) ?? 404;
    if (device.revokedAt) return;
    const now = clock.now();
    await tx.device.update({ where: { id: deviceId }, data: { revokedAt: now, revokedById: user.id } });
    const { count } = await tx.clientSession.updateMany({ where: { deviceId, endedAt: null }, data: { endedAt: now, endReason: DEVICE_REVOKED } });
    await audit.log({ action: DEVICE_REVOKE, entityType: DEVICE, entityId: deviceId, customerId: id,
      before: { name, revokedAt: null, revokedById: null }, after: { name, revokedAt: now, revokedById: user.id, endedSessions: count } }, tx);
  });
}
```

`revokeSession` cùng khung: `tx.clientSession.findFirst({ where: { id: sessionId, customerId: id }, select: { id, deviceId, endedAt } })`; đã kết thúc → return; `update` `endedAt`, `endReason`; audit `SESSION_REVOKE`, entity `ClientSession`, before `{ deviceId, endedAt: null, endReason: null }`, after `{ deviceId, endedAt: now, endReason: 'REVOKED_BY_ADMIN' }`. Khóa khách trước để xếp hàng với login, check / heartbeat, reset mật khẩu (cùng thứ tự khóa, không deadlock). `lockInScope` là hàm riêng ~8 dòng lặp lại mẫu của `CustomersService` (hàm đó private, trả select chi tiết): giữ lặp lại thay vì sửa `CustomersService` hay `CustomerScopeService` (file dùng chung của nhiều story đang song song).

`listDevices`: `findCustomerOrThrow` rồi `device.findMany({ where: { customerId }, orderBy: [{ revokedAt: { sort: 'desc', nulls: 'first' } }, { lastSeenAt: 'desc' }, { id: 'asc' }] })`. `listSessions`: `clientSession.findMany({ where: { customerId, endedAt: null }, select: { id, ip, appVersion, startedAt, lastHeartbeatAt, device: { select: { id, name } } }, orderBy: [{ startedAt: 'desc' }, { id: 'asc' }] })`. Thời gian `toISOString()`.

**Shared types:** `CustomerDeviceItem { id; name; os: string | null; appVersion: string | null; firstSeenAt; lastSeenAt; revokedAt: string | null }`; `CustomerSessionItem { id; deviceId; deviceName; ip: string | null; appVersion: string | null; startedAt; lastHeartbeatAt }` (ISO UTC). GET trả mảng (danh sách ngắn theo khách, như `GET /plans`), không phân trang.

**Tab Thiết bị** (props `customer: Pick<CustomerDetail, 'id' | 'maxDevices'>`): dòng "Máy đang dùng: {số máy `revokedAt` null} / {maxDevices}" trên bảng; cột Tên máy, Hệ điều hành ("—" khi null), Lần đầu, Lần cuối (`DateTimeText`), Trạng thái (Tag xanh "Đang dùng" / Tag xám "Đã gỡ" kèm thời điểm gỡ), Thao tác ([Gỡ máy] chỉ máy đang dùng). Xác nhận: tiêu đề `Gỡ máy {name}?`, nội dung "Phần mềm trên máy này bị đăng xuất và khách được dùng một máy khác thay thế.", nút `Gỡ máy` (danger) / `Hủy`; thành công "Đã gỡ máy.". Rỗng: "Khách chưa đăng nhập trên máy nào.".

**Tab Phiên đăng nhập**: cột IP ("—" khi null), Máy, Bắt đầu, Heartbeat cuối, Thao tác [Đá phiên]. Xác nhận: `Đá phiên trên máy {deviceName}?`, nội dung "Phần mềm trên máy này bị đăng xuất. Khách đăng nhập lại được.", nút `Đá phiên` (danger) / `Hủy`; thành công "Đã đá phiên.". Rỗng: "Khách không có phiên nào đang mở.". Cả hai tab: Skeleton khi tải, Alert khi lỗi tải (mẫu `CustomerOrdersTab`).

## Verification

**Commands:**
- `pnpm --filter @license-system/shared exec vitest run src/audit-actions.spec.ts` -- expected: xanh.
- `pnpm --filter api exec jest src/modules/customers` -- expected: xanh.
- `cd apps/admin && TZ=UTC npx vitest run src/pages/customers` -- expected: xanh (chỉ timeout 5000 ms thì thêm `--no-file-parallelism`).
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` -- expected: xanh. Không dùng `license_test`, `_w2`, `_w3`.
- `git ls-files | grep -E '\.pem$|(^|/)keys/|(^|/)\.env$'` -- expected: rỗng.

## Auto Run Result

Status: built

- **Tóm tắt:** Web admin xem, gỡ thiết bị và đá phiên phần mềm của khách trong phạm vi (Story 3.7, FR-24, FR-65, FR-120). API mới `GET /api/admin/customers/:id/devices` (mọi máy, kể cả đã gỡ, máy đang dùng trước), `DELETE …/devices/:deviceId` (một transaction khóa dòng khách: `revokedAt`, `revokedById`, mọi phiên mở trên máy kết thúc `DEVICE_REVOKED`, trả lại một suất), `GET …/sessions` (chỉ phiên đang mở), `DELETE …/sessions/:sessionId` (`REVOKED_BY_ADMIN`, thiết bị giữ nguyên). Ngoài phạm vi, đã xóa, id sai dạng, thiết bị / phiên của khách khác: 404 không ghi gì; máy đã gỡ / phiên đã kết thúc: 204 không ghi gì. Audit `DEVICE_REVOKE`, `SESSION_REVOKE` (entity `Device`, `ClientSession`) có `customerId`, before / after, không token / `tokenHash`. Trang chi tiết khách có tab Thiết bị ("Máy đang dùng: n / tối đa", "Đang dùng" / "Đã gỡ", [Gỡ máy] có xác nhận) và tab Phiên đăng nhập (IP, Máy, Bắt đầu, Heartbeat cuối, [Đá phiên] có xác nhận); sau thao tác mọi query khách tải lại.
- **File:**
  - `packages/shared/src/audit-actions.ts` (+ spec) — `DEVICE_REVOKE` "Gỡ máy", `SESSION_REVOKE` "Đá phiên", entity `Device` "Thiết bị", `ClientSession` "Phiên phần mềm".
  - `packages/shared/src/schemas/customer-devices.ts`, `index.ts` — `CustomerDeviceItem`, `CustomerSessionItem`.
  - `apps/api/src/modules/customers/customer-devices.service.ts` (+ spec 20 test), `customer-devices.controller.ts`, `customers.module.ts` — bốn route.
  - `apps/api/test/customer-devices.e2e-spec.ts` (12 test), `apps/api/test/scope-matrix.e2e-spec.ts` (fixture `deviceCustomerA`, 12 dòng mới).
  - `apps/admin/src/api/customer-devices.ts`, `apps/admin/src/api/customers.ts` (export `CUSTOMERS_KEY`) — hook TanStack Query.
  - `apps/admin/src/pages/customers/customer-devices-tab.tsx`, `customer-sessions-tab.tsx`, `customer-detail-page.tsx` — hai tab thay khung; `customer-devices-tab.test.tsx` (12 test), `customer-detail-page.test.tsx` (test tab khung còn hai tab).
  - `apps/api/src/common/audit/audit.service.spec.ts`, `apps/api/test/audit-logs.e2e-spec.ts`, `packages/shared/src/schemas/audit-logs.spec.ts` — ví dụ loại đối tượng lạ `'Device'` đổi thành `'UnknownEntity'` (giờ `Device` là loại hợp lệ).
- **Review (quick):** 1 phát hiện. 1 patch (low): tên test e2e hứa thứ tự "mới nhất trước" cho phiên mà không kiểm được (login luôn đóng mọi phiên cũ) — đã đổi tên, giữ khẳng định. Không defer, không reject.
- **Follow-up review:** `false` — vòng đầu, patch 0 high, 0 medium, 1 low.
- **Kiểm chứng:** `pnpm lint`, `pnpm typecheck` xanh; unit xanh (shared 671, admin 554 khi chạy không song song file — lần chạy song song chỉ đỏ 2 test timeout 5000 ms ở file không liên quan, api 1301, `test:vn-tz` 126); `TEST_DATABASE_URL=…/license_test_w4 pnpm --filter api test:e2e` 51 suite / 987 test xanh trước và sau patch; mọi dòng I/O Matrix có test đã chạy và xanh; không file `.pem` / `keys/` / `.env` được theo dõi; `apps/api/prisma` không đổi.
- **Rủi ro còn lại:** thứ tự `startedAt desc` của danh sách phiên chỉ kiểm qua spec (khách chỉ có tối đa một phiên mở từ luồng thật); hai test "hủy xác nhận" của admin chờ 50 ms rồi kiểm không có `DELETE` (cùng mẫu test hủy xóa khách); `apps/admin/src/api/orders.ts` vẫn tự khai báo `CUSTOMERS_KEY` riêng (ngoài phạm vi). Không thêm thư viện, không migration.
