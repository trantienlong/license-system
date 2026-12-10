---
title: 'Story 2.2: Phạm vi dữ liệu theo vai trò'
type: feature
ticket: '2'
created: '2026-12-10'
status: built
baseline_revision: '5c0245bc3d1e8b1b49489087ceabdc6b5bd8af2f'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-pham-vi-du-lieu-theo-vai-tro.md'
warnings: [oversized]
deferred:
  - summary: >-
      architecture.md mục 6.3 chưa đồng bộ với CustomerScopeService: mã mẫu còn dạng phẳng `{ ...deletedAt, ...ownerId (role === 'STAFF'), ...extra }` và `orderWhere(user)` không có `extra`, trong khi code trả `{ AND: [scope, extra] }`, chỉ ADMIN bỏ `ownerId` (fail closed) và `orderWhere` nhận `extra`.
    evidence: |-
      Story sau đọc 6.3 có thể kỳ vọng dạng phẳng; bẫy cụ thể: `{ ...scope.customerWhere(user), AND: [...] }` đè khóa `AND` duy nhất và mất cả `ownerId` lẫn `deletedAt`. Cách gọi đúng là truyền bộ lọc qua tham số `extra` (chữ ký giống 6.3).
      Sửa là chỉnh tài liệu kiến trúc, nguồn quy tắc "làm thế nào" mà AGENTS.md dẫn tới (thấy mâu thuẫn thì hỏi), nên để PO/architect quyết, như mục hoãn tương tự của Story 2.1 (6.1). Đã ghi Notes vào Story 2.4 (`tickets.py note … 4`).
    location: >-
      docs/planning/architecture.md mục 6.3; apps/api/src/common/scope/customer-scope.service.ts
    severity: low
---

<intent-contract>

## Intent

**Problem:** Chưa có `CustomerScopeService` (architecture 6.3), nên chưa có cổng duy nhất buộc nhân viên chỉ thấy khách và đơn mình phụ trách (ngoài phạm vi 404), chưa có tiện ích e2e `asStaff` / `asAdmin` và mẫu ma trận phạm vi để story sau thêm dòng; `StaffService.stats` và `StaffService.remove` (Story 1.10) còn đếm khách bằng Prisma trực tiếp.

**Approach:** Thêm `CustomerScopeService` toàn cục (`customerWhere`, `orderWhere`, `findCustomerOrThrow`, `findOrderOrThrow`, `assertCanManage`), chuyển hai truy vấn khách của `StaffService` sang `customerWhere` với người gọi do controller truyền xuống, và thêm file e2e ma trận phạm vi khai báo theo dòng có sẵn các dòng `/api/admin/staff*`.

## Boundaries & Constraints

**Always:** Điều kiện phạm vi không bao giờ bị `extra` nới rộng (ghép bằng `AND`, không spread đè). Chỉ ADMIN thấy mọi khách; vai trò khác bị giới hạn `ownerId = user.id` (fail closed). Mặc định loại khách đã xóa mềm; đơn chỉ thấy khi khách của đơn trong phạm vi. Id không phải UUID trả 404 trước khi chạm DB; UUID chữ hoa được đổi chữ thường. Mọi trường hợp ngoài phạm vi, đã xóa, không tồn tại, sai dạng ném cùng một lỗi `AppException(404, NOT_FOUND)` (cùng status, code, message, details `{}`). Đếm đơn, doanh thu theo `creditedToId` trong `StaffService.stats` giữ nguyên (ngoại lệ quy tắc 1). Điều kiện dùng được với `tx` của transaction.

**Never:** Không thêm endpoint khách hay đơn (Story 2.4, 2.5, 2.7, 2.12), không thêm route thùng rác hay dùng `includeDeleted` ngoài test (Story 7.1). Không thêm dòng ma trận cho `/auth*`, `/settings*`, `/audit-logs*`, `/vietqr*` (Story 7.2). Không đổi kết quả, mã lỗi, quyền của mọi route `/staff*` (Story 1.10). Không đổi schema Prisma, `packages/shared`, giao diện admin, `docs/planning/*`. Không thêm thư viện.

## I/O & Edge-Case Matrix

Dữ liệu: nhân viên A có khách a1 và a2 (a2 đã xóa mềm), nhân viên B có khách b1; mỗi khách có một đơn (oa1, oa2, ob1).

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| `customerWhere` theo vai trò | `findMany` với điều kiện của A, B, ADMIN, A + `{ includeDeleted: true }` | A: a1; B: b1; ADMIN: a1, b1; A + includeDeleted: a1, a2 (không b1) | — |
| `extra` không nới phạm vi | A với `extra` `{ ownerId: B.id }`; A với `{ deletedAt: { not: null } }` không includeDeleted | rỗng; rỗng | — |
| `orderWhere` theo vai trò | `findMany` đơn với điều kiện của A, rồi ADMIN | A: oa1; ADMIN: oa1, ob1 (không oa2) | — |
| Tìm trong phạm vi | A `findCustomerOrThrow(a1.id)`, A với id a1 viết hoa, A `findOrderOrThrow(oa1.id)`, ADMIN `findCustomerOrThrow(b1.id)` và `findOrderOrThrow(ob1.id)` | trả đúng bản ghi | — |
| Ngoài phạm vi / không tồn tại | A `findCustomerOrThrow` với b1, a2, UUID ngẫu nhiên, `'abc'`; A `findOrderOrThrow` với ob1, oa2, UUID ngẫu nhiên, `'abc'`; ADMIN với a2, oa2 | lỗi giống hệt nhau | `404 NOT_FOUND`; `'abc'` không gọi Prisma, không 500 |
| `assertCanManage` | A với b1, a2, `null`; ADMIN với a2 | lỗi giống hệt trên | `404 NOT_FOUND` |
| `assertCanManage` qua | A với a1; ADMIN với b1 | không ném | — |
| Số khách của nhân viên | A có 2 khách chưa xóa + 1 đã xóa; ADMIN `GET /staff` rồi `DELETE /staff/:A` | `customerCount` của A là 2; xóa nhận 409 `STAFF_HAS_CUSTOMERS` `{ customerCount: 2 }` | — |
| Ma trận `/staff*` | 6 route × `asStaff(a)`, `asStaff(b)`, `asAdmin()` | STAFF: 403 `FORBIDDEN`; ADMIN: `GET /staff` 200, `POST /staff` 201, `GET /staff/:id` 200, `PATCH /staff/:id` 200, `DELETE /staff/:id` 204, `POST /staff/:id/reset-password` 200 | — |

</intent-contract>

## Code Map

- `apps/api/src/modules/staff/staff.service.ts` -- `UUID_PATTERN` + `parseStaffId` (dòng 59-71) mẫu chặn 404 trước DB; `stats()` (`this.prisma.customer.groupBy` `{ ownerId: { in: ids }, deletedAt: null }`), `remove()` (`tx.customer.count({ where: { ownerId: id, deletedAt: null } })` sau `lockUserTokens`). `withStats` dùng ở `get`, `update`; `list` gọi `stats`. Giữ nguyên `order.groupBy` theo `creditedToId`.
- `apps/api/src/modules/staff/staff.controller.ts` -- class `@Roles(ADMIN)`; `create` đã nhận `@CurrentUser() me: AdminMe`. `resetPassword` không đụng khách.
- `apps/api/src/modules/staff/staff.service.spec.ts` -- `setup()` dựng service bằng Prisma giả (`prisma.customer.groupBy`, `tx.customer.count`); mọi lời gọi `list/get/update/remove` phải thêm người gọi ADMIN.
- `apps/api/src/common/auth/access-token.service.ts:14` -- bản sao thứ hai của `UUID_PATTERN`.
- `apps/api/src/common/auth/current-user.decorator.ts`, `packages/shared` `AdminMe` (`id`, `role`, …), `AdminRole` -- kiểu người gọi.
- `apps/api/src/common/errors/app.exception.ts` -- `AppException(status, code, details = {}, message = ERROR_MESSAGES[code])`.
- `apps/api/src/prisma/prisma.module.ts`, `common/audit/audit.module.ts` -- mẫu module `@Global()`; `apps/api/src/app.module.ts` -- danh sách imports.
- `apps/api/src/generated/prisma/client` -- `Prisma`, `Customer`, `Order`, `AdminRole`. `Order.customer` là quan hệ bắt buộc.
- `apps/api/test/staff.e2e-spec.ts` -- đã phủ dòng "Số khách của nhân viên" (test dòng 325 và 421) và 403/401 của `/staff*`; ký token bằng `AccessTokenService.sign(id)`; `apiError(code, details)`; không sửa.
- `apps/api/test/support/` -- `createAdminUser` (mặc định STAFF, `mustChangePassword: false`), `createCustomer({ ownerId, deletedAt })`, `createOrder({ customerId, createdById })`, `createTestApp()`. Mỗi file e2e có DB vừa reset; app đặt `trust proxy` 1, throttler 300 request / phút / IP (`X-Forwarded-For`).

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/common/validation/uuid.ts` -- xuất `UUID_PATTERN` và `parseUuid(raw: string): string | null` (chữ thường, hoặc null); `staff.service.ts` (`parseStaffId`) và `access-token.service.ts` dùng lại, bỏ bản sao -- một nguồn cho phép chặn id sai dạng.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` -- `CustomerScopeService` theo Design Notes: `customerWhere`, `orderWhere`, `findCustomerOrThrow`, `findOrderOrThrow`, `assertCanManage` -- TCCN 1.
- [x] `apps/api/src/common/scope/customer-scope.module.ts`, `apps/api/src/app.module.ts` -- module `@Global()` cung cấp và export service, import vào `AppModule`.
- [x] `apps/api/src/common/scope/customer-scope.service.spec.ts` -- unit: dạng điều kiện từng vai trò (ADMIN, STAFF, includeDeleted, có `extra`); `findCustomerOrThrow` / `findOrderOrThrow` với `'abc'` ném 404 mà không gọi Prisma, UUID chữ hoa gửi xuống chữ thường; `findFirst` trả null thì 404; `assertCanManage` cho mọi dòng Matrix; mọi lỗi 404 so bằng nhau (status, code, message, details).
- [x] `apps/api/src/modules/staff/staff.service.ts`, `staff.controller.ts` -- inject `CustomerScopeService`; `list`, `get`, `update`, `remove` nhận thêm `user: AdminMe` (controller truyền `@CurrentUser()`); `stats(ids, user)` dùng `scope.customerWhere(user, { ownerId: { in: ids } })`; `remove` đếm bằng `tx.customer.count({ where: scope.customerWhere(user, { ownerId: id }) })` trong transaction hiện có -- deferred-work mục 1.
- [x] `apps/api/src/modules/staff/staff.service.spec.ts` -- dựng service với `new CustomerScopeService(prisma)`, gọi bằng người gọi ADMIN; thêm assert `where` của `customer.groupBy` và `tx.customer.count` bằng đúng dạng `{ AND: [{ deletedAt: null }, { ownerId: … }] }`.
- [x] `apps/api/test/support/scope-actors.ts` -- `createScopeActors(app)`: tạo một ADMIN và hai STAFF (A, B), trả `{ admin, staffA, staffB, asAdmin(), asStaff(user) }`; mỗi actor gửi request có `Authorization: Bearer` (ký bằng `AccessTokenService`) và `X-Forwarded-For` riêng mỗi request (dải `203.0.113.x`) -- TCCN 2.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- mẫu ma trận theo Design Notes; fixture: hai nhân viên đích (một cho GET/PATCH/reset, một cho DELETE), khách `customerA` (của A), `customerB` (của B) cho dòng story sau; dòng 6 route `/api/admin/staff*` × 3 vai trò; lỗi thì kiểm tra thêm `error.code` (403 `FORBIDDEN`, 404 `NOT_FOUND`); chú thích đầu file hướng dẫn thêm dòng (endpoint dữ liệu khách: STAFF ngoài phạm vi 404; endpoint chỉ ADMIN: STAFF 403) -- TCCN 2, Requirements 4, 5.
- [x] `apps/api/test/customer-scope.e2e-spec.ts` -- `app.get(CustomerScopeService)` trên PostgreSQL thật với dữ liệu của Matrix; phủ các dòng `customerWhere`, `extra`, `orderWhere`, tìm, 404, `assertCanManage` -- Requirements 1, 2, 3.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (sửa tạm, không commit) -- kiểm thử đột biến: lần lượt bỏ `ownerId` của STAFF, rồi bỏ `deletedAt: null` trong `customerWhere`; chạy unit `customer-scope`, `staff` và e2e `customer-scope`, `staff`; ghi test nào đỏ vào Implementation Notes rồi khôi phục.

**Acceptance Criteria:**
- Given `apps/api/test/scope-matrix.e2e-spec.ts`, when chạy `pnpm --filter api test:e2e -- scope-matrix`, then log Jest có 18 test riêng, tên mỗi test nêu phương thức, đường dẫn và vai trò (ví dụ `PATCH /api/admin/staff/:staff as staff A → 403`), tất cả xanh.
- Given mẫu ma trận, when thêm tạm một dòng khai báo cho một route có sẵn (ví dụ `GET /api/admin/auth/me`, mong đợi 200 cho cả ba vai trò) rồi chạy lại `pnpm --filter api test:e2e -- scope-matrix`, then có thêm 3 test xanh mang tên route và vai trò mà không sửa chỗ nào khác của file (không viết code đăng nhập hay ký token); bỏ dòng tạm sau khi kiểm tra và ghi kết quả vào Implementation Notes.
- Given e2e `staff` có sẵn, when chạy sau thay đổi, then xanh không sửa test nào (kết quả, mã lỗi, quyền của `/staff*` không đổi).
- Given kiểm thử đột biến, when bỏ điều kiện `ownerId` hoặc `deletedAt: null`, then ít nhất một unit test hoặc e2e đỏ cho mỗi đột biến.

## Implementation Notes

- Cài trực tiếp trong phiên, không dùng subagent. Không thêm thư viện, không đổi schema Prisma, `packages/shared`, giao diện admin, `docs/planning/*`.
- `common/validation/uuid.ts`: `UUID_PATTERN` + `parseUuid`. `staff.service.ts` (`parseStaffId`) và `access-token.service.ts` dùng lại; không còn bản sao nào khác của regex.
- `CustomerScopeService` đúng Design Notes. `ScopeUser = Pick<AdminMe, 'id' | 'role'>` (export cùng `CustomerScopeOptions`). `assertCanManage` nhận cả `undefined`. Unit spec và e2e khai báo biến service có kiểu tường minh để gọi được hàm assertion (TS2775).
- `StaffService`: `CustomerScopeService` là tham số thứ hai của constructor (sau `PrismaService`). `list`, `get`, `update`, `remove` nhận `user: AdminMe`; `withStats`, `stats` nhận tiếp. Đếm đơn theo `creditedToId` không đổi. Controller truyền `@CurrentUser()`; route đã qua `JwtAdminGuard` nên decorator không thêm lỗi mới.
- `test/support/scope-actors.ts`: actor `scope.admin`, `scope.staff.a`, `scope.staff.b`; mỗi request ký token mới bằng `AccessTokenService` (theo clock của app) và lấy IP kế tiếp trong `203.0.113.1` đến `.254` (quay vòng). Client có `get`, `post`, `put`, `patch`, `delete`.
- `scope-matrix.e2e-spec.ts`: `rows(method, path, { staffA, staffB, admin }, body?)`; `body` có thể là hàm nhận fixture (cho route của story sau cần id trong body). Fixture: `staff`, `staffToDelete`, `customerA`, `customerB`; tên fixture không có thì test ném lỗi rõ ràng. Với 403 / 404 so cả thân lỗi `{ error: { code, message, details: {} } }`; mã khác chỉ so status, thân phản hồi in ra khi sai.
- Log Jest: Jest 30 rút gọn output khi có biến môi trường của agent (`AI_AGENT`, `CLAUDECODE`), không in tên từng test kể cả với `--verbose`. Chạy `env -u AI_AGENT -u CLAUDECODE TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand --verbose scope-matrix` thì in đủ 18 test, ví dụ `PATCH /api/admin/staff/:staff as staff A → 403`, tất cả xanh.
- TCCN 2 (thêm dòng tạm): thêm đúng một dòng `...rows('GET', '/api/admin/auth/me', { staffA: 200, staffB: 200, admin: 200 })` vào `ROWS`, không sửa chỗ khác: 21 test xanh, thêm `GET /api/admin/auth/me as staff A → 200`, `… as staff B → 200`, `… as admin → 200`. Đã bỏ dòng tạm (file giống bản trước khi thêm).
- Kiểm thử đột biến (sửa tạm `customer-scope.service.ts`, đã khôi phục, `cmp` với bản sao lưu khớp):
  - Bỏ `ownerId` của STAFF: unit đỏ 7/42 (`customer-scope.service.spec.ts`: customerWhere STAFF, includeDeleted, extra, fail closed; orderWhere; findCustomerOrThrow và findOrderOrThrow với điều kiện phạm vi). E2E đỏ 7/24 (`customer-scope.e2e-spec.ts`: customerWhere theo vai trò, includeDeleted, extra, transaction; orderWhere theo vai trò và extra; 404 giống nhau). `staff` unit và e2e xanh (đúng dự kiến: người gọi là ADMIN).
  - Bỏ `deletedAt: null`: unit đỏ 9/42 (7 test `customer-scope` + `StaffService.remove` STAFF_HAS_CUSTOMERS + `StaffService stats`). E2E đỏ 8/24 (5 test `customer-scope` + `staff.e2e-spec.ts`: 409 STAFF_HAS_CUSTOMERS, xóa mềm nhân viên chỉ có khách đã xóa, số liệu `GET /staff`).
- Kết quả cổng: `pnpm lint && pnpm typecheck && pnpm test` xanh (api 459 test, shared 9 file, admin 21 file, test:vn-tz 74 test). `pnpm --filter api test:e2e` xanh 23 suite, 327 test. `staff.e2e-spec.ts` không sửa.
- Sau review (patch, chỉ `scope-matrix.e2e-spec.ts`): chú thích đầu file thêm hướng dẫn cho route ghi mà nhiều vai trò cùng thành công (khai báo `ScopeRow` riêng cho từng vai trò, mỗi dòng có đích / body riêng, không dùng `rows()`); `resolvePath` chỉ thay `:name` ở phần trước `?`, query string giữ nguyên.
- Ghi chú cho story sau: đã thêm một dòng Notes vào Story 2.4 (`tickets.py note … 4`): `customerWhere` / `orderWhere` trả `{ AND: [scope, extra] }`, truyền bộ lọc qua `extra`, không trải kết quả rồi thêm khóa `AND`; vị trí file ma trận và cách khai báo route ghi nhiều vai trò cùng thành công.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 3, false 2, maybe-false 0
- findings:
  - `[false]` `[reject]` `StaffService.remove` / `stats` đếm khách bằng `customerWhere(user, …)` nên với người gọi STAFF sẽ đếm 0 và cho xóa nhân viên còn khách — không xảy ra: `StaffController` có `@Roles(AdminRole.ADMIN)` ở class, `RolesGuard` trả 403 trước khi vào service (ma trận kiểm `DELETE` / `GET` với STAFF → 403); truyền người gọi xuống là yêu cầu của ticket (Notes của story, deferred-work mục 1).
  - `[false]` `[reject]` `customerWhere` mở phạm vi khi `user.id` là `undefined` (Prisma bỏ qua điều kiện `undefined`) — không tới được: `ScopeUser.id` là `string` bắt buộc, người gọi duy nhất lấy từ `@CurrentUser()` do `JwtAdminGuard` gắn từ bản ghi DB (id không null); không đường nào dựng `ScopeUser` thiếu id ngoài ép kiểu trong test (test đó có id).
  - `[low]` `[defer]` `docs/planning/architecture.md` 6.3 còn mã mẫu dạng phẳng, khác `{ AND: [scope, extra] }` của code; story sau trải kết quả rồi thêm `AND` sẽ mất phạm vi — có thật nhưng chữ ký và cách dùng qua `extra` giống 6.3. Sửa là chỉnh tài liệu kiến trúc (nguồn quy tắc "làm thế nào" theo AGENTS.md), để PO/architect quyết như mục hoãn 6.1 của Story 2.1; đã ghi `deferred` và Notes vào Story 2.4.
  - `[low]` `[patch]` Mẫu ma trận: `rows()` gửi cùng path và body cho mọi vai trò, chú thích không hướng dẫn route ghi mà nhiều vai trò cùng thành công (Story 2.4 `POST /customers` 201 cho cả ba vai trò sẽ nhận 409 ở request thứ hai) — đã sửa: thêm hướng dẫn khai báo `ScopeRow` riêng cho từng vai trò với đích / body riêng (`ScopeRow` literal vốn đã được `ROWS` nhận).
  - `[low]` `[patch]` `resolvePath` thay cả `:00` trong query (ví dụ `?from=2026-12-01T00:00:00Z`) và ném "Không có fixture" — đã sửa: chỉ thay ở phần trước `?`, nối lại query nguyên vẹn.

## Design Notes

- Ghép phạm vi bằng `AND` thay cho spread của mã mẫu 6.3: kết quả như 6.3 khi `extra` không đụng `deletedAt` / `ownerId`, và `extra` của người gọi (bộ lọc của Story 2.4, 2.12) không thể đè `ownerId` của STAFF. Fail closed: chỉ `role === ADMIN` bỏ `ownerId`.

```ts
type ScopeUser = Pick<AdminMe, 'id' | 'role'>;
customerWhere(user: ScopeUser, extra: Prisma.CustomerWhereInput = {}, opts: { includeDeleted?: boolean } = {}): Prisma.CustomerWhereInput {
  const scope: Prisma.CustomerWhereInput = {
    ...(opts.includeDeleted ? {} : { deletedAt: null }),
    ...(user.role === AdminRole.ADMIN ? {} : { ownerId: user.id }),
  };
  return { AND: [scope, extra] };
}
orderWhere(user, extra: Prisma.OrderWhereInput = {}) { return { AND: [{ customer: this.customerWhere(user) }, extra] }; }
```

- `findCustomerOrThrow(user, rawId): Promise<Customer>`: `parseUuid` null → 404; `findFirst({ where: customerWhere(user, { id }) })` null → 404. `findOrderOrThrow(user, rawId): Promise<Order>` tương tự với `orderWhere`. Một hàm `notFound()` duy nhất dựng lỗi.
- `assertCanManage<T extends { ownerId: string; deletedAt: Date | null }>(user, customer: T | null | undefined): asserts customer is T` -- cho khách đã tải bằng đường khác (`SELECT … FOR UPDATE` ở Story 2.9, 2.11): null, đã xóa mềm, hoặc STAFF khác `ownerId` → 404. Lời gọi assertion cần biến có chú thích kiểu tường minh (TS2775).
- `UUID_PATTERN` đang lặp ở hai nơi; gom vào `common/validation/uuid.ts` thay vì thêm bản thứ ba, vì cả ba cùng một nghĩa và sai lệch giữa chúng là lỗi 500.
- Ma trận khai báo theo dòng, ví dụ:

```ts
const ROWS: ScopeRow[] = [
  ...rows('GET', '/api/admin/staff', { staffA: 403, staffB: 403, admin: 200 }),
  ...rows('PATCH', '/api/admin/staff/:staff', { staffA: 403, staffB: 403, admin: 200 }, { fullName: 'Tên mới' }),
];
// :name trong path thay bằng id fixture cùng tên lúc chạy; mỗi dòng một it(), tên `${METHOD} ${path} as ${role} → ${status}`
```

- `X-Forwarded-For` riêng mỗi request để ma trận lớn dần (Story 7.2 phủ mọi endpoint) không chạm giới hạn 300 request / phút / IP. Hai actor STAFF (A, B) không bao giờ là đích của route ghi: reset mật khẩu bật `mustChangePassword`, sửa hay xóa sẽ làm request sau của actor nhận 403 / 401.

## Verification

**Commands:**
- `pnpm --filter api test -- customer-scope staff` -- expected: xanh.
- `pnpm --filter api test:e2e -- scope-matrix customer-scope staff` -- expected: xanh; `scope-matrix` liệt kê 18 test có tên route và vai trò (cần Docker `postgres-test`).
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.

## Auto Run Result

- Status: built
- Tóm tắt: thêm `CustomerScopeService` toàn cục (`apps/api/src/common/scope/`) với `customerWhere`, `orderWhere`, `findCustomerOrThrow`, `findOrderOrThrow`, `assertCanManage` theo architecture 6.3 (ghép phạm vi bằng `AND`, chỉ ADMIN bỏ `ownerId`, ngoài phạm vi / đã xóa / không tồn tại / sai dạng UUID cùng một lỗi 404 `NOT_FOUND`); chuyển hai truy vấn khách của `StaffService` (`stats`, `remove`) sang điều kiện của service này; thêm tiện ích e2e `asStaff` / `asAdmin` và mẫu ma trận phạm vi với 18 dòng `/api/admin/staff*`.
- File đã đổi:
  - `apps/api/src/common/validation/uuid.ts` — `UUID_PATTERN`, `parseUuid` dùng chung (bỏ hai bản sao regex).
  - `apps/api/src/common/scope/customer-scope.service.ts`, `customer-scope.module.ts`, `customer-scope.service.spec.ts` — service, module `@Global()`, unit test.
  - `apps/api/src/app.module.ts` — import `CustomerScopeModule`.
  - `apps/api/src/common/auth/access-token.service.ts` — dùng `UUID_PATTERN` chung.
  - `apps/api/src/modules/staff/staff.service.ts`, `staff.controller.ts`, `staff.service.spec.ts` — đếm khách qua `customerWhere` với người gọi do controller truyền (`@CurrentUser()`); đếm đơn theo `creditedToId` giữ nguyên.
  - `apps/api/test/support/scope-actors.ts` — `createScopeActors(app)`: ADMIN + STAFF A, B; token ký bằng `AccessTokenService`, `X-Forwarded-For` riêng mỗi request.
  - `apps/api/test/scope-matrix.e2e-spec.ts` — ma trận khai báo theo dòng, mỗi dòng một test tên `METHOD path as vai trò → status`.
  - `apps/api/test/customer-scope.e2e-spec.ts` — service trên PostgreSQL thật (Requirements 1–3, cả dùng trong `$transaction`).
- Review (quick, 1 lượt): 5 phát hiện. Patch 2 (low: hướng dẫn route ghi nhiều vai trò cùng thành công trong chú thích ma trận; low: `resolvePath` không chạm query string). Hoãn 1 (low: đồng bộ architecture.md 6.3 với dạng `{ AND: [scope, extra] }`, đã ghi Notes vào Story 2.4). Bác bỏ 2 (false: `StaffService` với người gọi STAFF không tới được vì `@Roles(ADMIN)` + `RolesGuard`; false: `user.id` `undefined` không tới được vì `ScopeUser.id` bắt buộc và lấy từ bản ghi DB qua `JwtAdminGuard`).
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 0, low 2.
- Kiểm thử: `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 256, api 459, admin 258, `test:vn-tz` 74); `pnpm --filter api test:e2e` xanh 23 suite / 327 test (trước và sau patch); `scope-matrix` liệt kê đủ 18 test có tên route và vai trò (chạy `--verbose` không có biến môi trường agent). Kiểm thử đột biến: bỏ `ownerId` → 7 unit + 7 e2e đỏ; bỏ `deletedAt: null` → 9 unit + 8 e2e đỏ (gồm 3 test `staff.e2e`). Thêm tạm một dòng ma trận → thêm 3 test xanh, không sửa chỗ khác.
- Rủi ro còn lại: architecture.md 6.3 còn mã mẫu dạng phẳng (đã hoãn). `deferred-work.md` mục 1 đã được story này giải quyết nhưng chưa gỡ (để PO dọn). Fixture `customerA`, `customerB` của ma trận chưa dòng nào dùng (để sẵn cho Story 2.4 trở đi); nhánh query string của `resolvePath` chưa có dòng nào chạy qua. Kiểm tra thủ công VietQR không áp dụng cho story này.
