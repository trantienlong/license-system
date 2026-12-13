---
title: 'Story 6.7: Thống kê theo tài khoản'
type: feature
ticket: '7'
created: '2026-12-13'
status: built
baseline_revision: '622574cd081bbfc74fc2fb9ae47e632184f6547f'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-thong-ke-theo-tai-khoan.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred:
  - summary: "NFR-02 (TCCN 5): lượt đo GET /api/admin/stats/accounts với 50.000 khách (mọi sort, ADMIN và nhân viên, < 1 giây, bảng ms và EXPLAIN) dời sang Story 7.3, đo trên VPS thật như Story 3.3 (quyết định của người dùng, 2026-12-13)."
    evidence: "postgres-test là tmpfs 985 MB, đầy và sập khi sinh dữ liệu; người dùng không cho dùng Postgres dev. Script giữ lại: apps/api/test/load/stats-accounts.load-spec.ts (chưa chạy lần nào). Note đã thêm vào ticket 7.3."
    location: "apps/api/test/load/stats-accounts.load-spec.ts"
    severity: medium
  - summary: >-
      accountsSql gộp toàn bộ Order và UsageDaily ở mọi request (kể cả STAFF và khi sắp theo cột của khách với LIMIT 20), nên thời gian tăng theo tổng số dòng UsageDaily tích lũy; load spec chỉ sinh 30 ngày mỗi khách.
    evidence: |-
      Review 2026-12-13 (Quick). Nguyên mẫu psql: gộp 1,5 triệu dòng UsageDaily mất khoảng 250 ms (seq scan song song). Sau một năm dữ liệu có thể vượt 1 giây. Story 7.3 đo trên VPS thật. Nếu vượt thì cân nhắc trước khi thêm index: dùng LATERAL sau LIMIT cho các cột của khách, hoặc thêm index phủ.
    location: >-
      apps/api/src/modules/stats/accounts.service.ts (accountsSql)
    severity: medium (unverified)
---

<intent-contract>

## Intent

**Problem:** Trang `/stats/accounts` vẫn là trang giữ chỗ và chưa có `GET /stats/accounts`: chưa xem được mỗi khách một dòng với tổng đã trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online (FR-103), chưa sắp xếp, xuất Excel được, chưa chứng minh dưới 1 giây với 50.000 khách (NFR-02).

**Approach:** Thêm `AccountsService` vào module `stats` với `GET /api/admin/stats/accounts` (JSON phân trang và `format=xlsx`): một câu SQL thô có tham số gộp `Order` hoàn tất và `UsageDaily` theo `customerId`, ghép khách trong phạm vi, `ORDER BY` biểu thức cố định theo `sort`. Web có trang Tài khoản (bảng sắp xếp ở server, `StaffSelect`, `ExportButton`, bấm dòng mở tab Sử dụng). Một load spec riêng sinh 50.000 khách bằng `generate_series`, đo mọi cách sắp xếp và in `EXPLAIN (ANALYZE, BUFFERS)`.

## Boundaries & Constraints

**Always:**
- Phạm vi: `CustomerScopeService.customerScopeSql(user, query.staffId)` trên alias `c` (chưa xóa mềm; ADMIN lọc `ownerId` theo `staffId` nếu có; STAFF luôn là mình, `staffId` bị bỏ qua). Bảng, đếm `total` và file cùng một điều kiện.
- Chỉ số: tổng đã trả = Σ `amountReceived` đơn `COMPLETED` (bất kể `creditedToId`); số lần gia hạn = số đơn `RENEWAL` `COMPLETED`; `VOIDED`, `PENDING`, `CANCELLED` không tính. Tổng giờ = Σ `UsageDaily.minutes` (trả phút, hiển thị bằng `minutesToHours` / `formatHours`); số lần đăng nhập = Σ `UsageDaily.sessions`; kích hoạt đầu = `firstActivatedAt`; hết hạn = `expiresAt`; lần cuối online = `lastSeenAt`. Không có khoảng thời gian.
- `sort` chỉ nhận danh sách cố định trong Zod (`<cột>:asc|desc`), ánh xạ sang fragment SQL cố định; mọi giá trị (phạm vi, LIMIT, OFFSET) là tham số. Ngày trống luôn cuối (`NULLS LAST` cả hai chiều), cùng giá trị thì `c.code ASC`.
- `count` / `sum` đổi qua `toSafeNumber`; ngày trả ISO 8601 hoặc `null`. Chỉ đọc: không ghi audit. Test đúng với `TZ=UTC`.

**Never:**
- Không sửa danh sách khách và cách sắp xếp của nó (Story 2.4), dữ liệu đơn, cách ghi `UsageDaily` / `lastSeenAt` / `LoginEvent` (Story 3.2, 3.3). Không thêm relation Prisma.
- Không thêm thư viện, mã lỗi. Migration chỉ khi lượt đo vượt 1 giây (index, timestamp ≥ 2026-12-17, nêu lý do).
- Không thêm `DateRangeFilter`. Không làm Dashboard (6.2), Lịch hết hạn (6.4), Hoa hồng (6.8). Không đổi `path` trong `navigation.ts`. Không gọi axios trong component.
- Không chạy e2e trên DB nào khác `license_test_w4`; không tạo, xóa container Docker; không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Khách chưa có gì | Không đơn, không `UsageDaily`, chưa kích hoạt, chưa online | `totalPaid` 0, `renewals` 0, `usageMinutes` 0, `loginCount` 0, ba ngày `null` | — |
| Đơn không tính | `VOIDED`, `PENDING`, `CANCELLED` | Không vào tổng đã trả, số lần gia hạn | — |
| Đơn tính cho người khác | `COMPLETED` có `creditedToId` của người khác | Vẫn tính cho khách | — |
| Khách đã xóa mềm | Có đơn, `UsageDaily` | Không có dòng, không vào `total` | — |
| STAFF gửi `staffId` | B gửi `staffId=<A>` | Khách của B | Không lỗi |
| Trang quá cuối | `page=9` khi 25 khách, `pageSize=10` | `items: []`, `total: 25` | — |
| Tham số sai | `sort=abc`; `pageSize=101` (không `format`); `staffId=abc`; `format=csv` | — | 400 `VALIDATION_ERROR` ở trường đó |
| File quá lớn | > 50.000 khách khớp | — | 413 `EXPORT_TOO_LARGE`, không gửi byte file |
| File | `format=xlsx` có `page`, `pageSize` | Bỏ qua phân trang, mọi khách khớp theo `sort` | — |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/paging.ts`: `PAGING_FIELDS`, `checkJsonPageSize`, `Paginated`, `EXPORT_MAX_ROWS`. Mẫu `sort` cố định: `CUSTOMER_SORTS` ở `schemas/customers.ts` (dòng 261–324). `schemas/stats.ts`: `minutesToHours`, `formatHours`. `schemas/login-stats.ts`: mẫu file schema thống kê riêng (Story 6.6). `src/index.ts`: export.
- `apps/api/src/modules/stats/`:
  - `logins.service.ts`: mẫu nhiều nhất (`FROM` / `ORDER_BY` là fragment cố định, `count` và trang song song, `LIMIT ${n}::int OFFSET ${m}::bigint`, `exportStub` trong spec).
  - `usage.service.ts` `exportUsage`: mẫu xuất từ dữ liệu đã có trong bộ nhớ.
  - `revenue.service.ts`: `toSafeNumber`.
  - `stats.controller.ts`, `stats.module.ts`, `dto/stats.dto.ts`: thêm route, provider, DTO.
- `apps/api/src/common/scope/customer-scope.service.ts`: `customerScopeSql`. `modules/exports/export.service.ts`: `ExportService.stream`, `assertWithinLimit`, kiểu ô `money`, `decimal`, `datetime`, `int`.
- `apps/api/prisma/schema.prisma`: `Customer` (`code`, `fullName`, `firstActivatedAt`, `expiresAt`, `lastSeenAt`, `ownerId`, `deletedAt`), `Order` (`customerId`, `type`, `status`, `amountReceived`), `UsageDaily` (`customerId`, `minutes`, `sessions`, PK `(customerId, date)`, không relation). Cột camelCase phải trong ngoặc kép.
- `apps/api/test/`:
  - `stats-logins.e2e-spec.ts`, `stats-usage.e2e-spec.ts`: mẫu e2e (FakeClock, `errorFields`, `asBuffer` / `readXlsx`, `numFmt`).
  - `support/sales-data.ts`: `createCustomer` (code `KH9xxxxx`, nhận `code`, `fullName`, `firstActivatedAt`, `expiresAt`, `deletedAt`; chưa nhận `lastSeenAt`, dùng `prisma.customer.update` hoặc thêm tham số tùy chọn), `createOrder` (`type`, `status`, `amountDue`, `amountReceived`, `creditedToId`).
  - `support/scope-actors.ts`, `support/xlsx.ts`, `support/fake-clock.ts`.
  - `scope-matrix.e2e-spec.ts`: dòng `stats/logins` ở cuối `ROWS` (dòng 681–700).
  - `load/license.load-spec.ts`, `jest-load.json`, `setup/global-setup.ts` (xóa schema của `TEST_DATABASE_URL`, `migrate deploy`): khung đo tải có sẵn (`pnpm --filter api test:load`).
- `apps/admin/src/`:
  - `api/login-stats.ts`: mẫu hook (`keepPreviousData`).
  - `pages/stats/logins-page.tsx` (+ test): khung trang, `StaffSelect`, `ExportButton`, `Table` phân trang server.
  - `pages/customers/customers-page.tsx` (dòng 185–215): sắp xếp server qua `sorter` / `sortOrder` / `onChange`.
  - `pages/stats/usage-page.test.tsx` (dòng 375–385): test bấm dòng mở tab Sử dụng.
  - `components/money.tsx`, `components/date-time-text.tsx`, `utils/vn-time.ts` (`formatVnDate`), `test-utils.tsx` (`renderApp`, `mockApi`, `captureDownloads`, `ADMIN_ME`, `STAFF_ME`).
  - `router.tsx`: `PAGE_COMPONENTS`.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/account-stats.ts` (mới, + `account-stats.spec.ts`), `src/index.ts` -- `ACCOUNT_SORT_FIELDS`, `ACCOUNT_SORTS` (18 giá trị viết tường minh), `DEFAULT_ACCOUNT_SORT = 'code:asc'`, `accountStatsQuerySchema`, kiểu `AccountSort`, `AccountSortField`, `AccountStatsQueryInput`, `AccountStatsQuery`, `AccountStatsItem` (Design Notes). Spec: mặc định, mọi lỗi 400 của Matrix, `pageSize` 500 hợp lệ khi `format=xlsx`, khóa lạ bị bỏ.
- [x] `apps/api/src/modules/stats/accounts.service.ts` (mới, + `accounts.service.spec.ts`), `dto/stats.dto.ts`, `stats.controller.ts`, `stats.module.ts` -- `GET admin/stats/accounts` (JSON và `format=xlsx`) cho mọi vai trò đã đăng nhập. Export hàm thuần `accountsSql(scope, sort, limit, offset)` và `toAccountStatsItem`. Unit test: tham số phạm vi (STAFF bỏ `staffId`, ADMIN có / không `staffId`), mỗi `sort` cho đúng fragment `ORDER BY` và không có chuỗi người dùng trong SQL, LIMIT / OFFSET, đổi dòng (bigint, `Date`, `null`), file (`exportStub`: tên, cột, kiểu ô, thứ tự), 413 khi trả 50.001 dòng.
- [x] `apps/api/test/support/sales-data.ts` -- `createCustomer` nhận thêm `lastSeenAt?` (mặc định cũ giữ nguyên).
- [x] `apps/api/test/stats-accounts.e2e-spec.ts` (mới) -- TCCN 1, 2, 4 và mọi dòng Matrix với số đúng như story. Giữa các nhóm xóa `Order`, `UsageDaily`, `Customer`. Thứ tự mong đợi tính trong test bằng một hàm so sánh độc lập (null cuối, hòa thì theo mã). Tên khách ASCII cùng tiền tố, số đệm 0, xáo khác thứ tự mã, để collation nào cũng cho cùng thứ tự.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- hai dòng `GET /api/admin/stats/accounts` và `?format=xlsx`: staffA, staffB, admin đều 200.
- [x] `apps/api/test/load/stats-accounts.load-spec.ts` (mới) -- đo NFR-02 theo Design Notes; in bảng thời gian và kế hoạch `EXPLAIN`, mọi lượt < 1000 ms.
- [x] `apps/admin/src/api/account-stats.ts` (mới) -- `fetchAccountStats`, `useAccountStats(query)` (key `['stats', 'accounts', query]`, `keepPreviousData`).
- [x] `apps/admin/src/pages/stats/accounts-page.tsx` (mới, + `accounts-page.test.tsx`), `router.tsx` -- trang theo Design Notes. Test: chín tiêu đề cột; tiền, giờ, ngày, "—"; bấm tiêu đề gửi `sort` (lần 1 `asc`, lần 2 `desc`, về trang 1); trang 2 gửi `page=2`; ADMIN có ô Nhân viên (đổi thì gửi `staffId`, về trang 1), STAFF không; Skeleton, Alert lỗi; bấm dòng mở `/customers/<id>?tab=usage` (tab Sử dụng gọi `/customers/<id>/usage`); [Xuất Excel] gửi `sort`, `staffId` cộng `format=xlsx`, không gửi `page`, `pageSize`.
- [ ] (dời sang Story 7.3, quyết định của người dùng 2026-12-13; xem `deferred`) `_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-thong-ke-theo-tai-khoan-plan.md` -- chạy lệnh đo (Verification) trên DB đo, ghi bảng thời gian (ms, mỗi `sort` × vai trò) và phần chính của `EXPLAIN` (`totalPaid:desc`, `lastSeenAt:desc`) vào Implementation Notes, kèm lệnh chạy và lệnh xóa DB đo cho DB dev của người dùng (`createdb` / `dropdb` một DB riêng như `license_perf` trên service `postgres`, không bao giờ DB `license`).

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 (K1 của A: `NEW` 500.000 ₫ hoàn tất, `RENEWAL` 500.000 ₫ hoàn tất tính cho người khác, `RENEWAL` 1.000.000 ₫ `VOIDED`, đơn chờ 300.000 ₫, đơn `CANCELLED`; `UsageDaily` 150 phút / 3 phiên; kích hoạt đầu 01/10/2026; `lastSeenAt` 21:00 09/12/2026 giờ VN; K2 của A trống; K3 của B có đơn hoàn tất; một khách đã xóa của A có đơn và `UsageDaily`), when A, B, ADMIN, ADMIN với `staffId=<A>`, B với `staffId=<A>` gọi `GET /api/admin/stats/accounts`, then A nhận đúng 2 dòng (K1: `totalPaid` 1.000.000, `renewals` 1, `firstActivatedAt` và `expiresAt` đúng như DB, `usageMinutes` 150 (2,5 giờ), `loginCount` 3, `lastSeenAt` `2026-12-09T14:00:00.000Z`; K2: 0, 0, 0, 0, ngày `null`); B và B với `staffId=<A>` chỉ có K3; ADMIN 3 dòng; ADMIN với `staffId=<A>` 2 dòng.
- Given A phụ trách 25 khách khác nhau ở mọi cột (có khách chưa kích hoạt, chưa từng online) và B có khách, when A gọi với `sort=<cột>:asc` và `:desc` cho cả 9 cột và `pageSize=100`, then mỗi lượt trả 25 dòng đúng thứ tự (null cuối, hòa theo mã); `page=2&pageSize=10` trả 10 dòng (dòng 11–20 của `code:asc`) và `total` 25; `sort=abc` nhận 400 `VALIDATION_ERROR` ở `sort`.
- Given FakeClock 00:30 ngày 10/12/2026 giờ VN và 25 khách của A, when A gọi `?sort=totalPaid:desc&format=xlsx`, then file `tai-khoan_2026-12-10.xlsx` có sheet "Tài khoản", 25 dòng đúng thứ tự JSON cùng `sort`, đủ 9 cột, cột tiền `#,##0`, ngày giờ là giờ VN (`dd/mm/yyyy hh:mm`), giờ bằng `minutesToHours`; file của B không có khách nào của A.
- Given ADMIN và A mở `/stats/accounts`, when bấm tiêu đề cột, sang trang 2, bấm một dòng, then request gửi đúng `sort`, `page`; bảng có 9 cột, tiền bằng `formatVnd`, ngày giờ VN; ADMIN có ô Nhân viên, A không; bấm dòng mở chi tiết khách ở tab Sử dụng.
- Given DB đo có 50.000 khách sinh bằng `generate_series` (mỗi khách 2 đơn hoàn tất, 1 đơn `VOIDED`, 30 dòng `UsageDaily`; 5 nhân viên chia đều), when lệnh đo gọi `GET /api/admin/stats/accounts?page=1&pageSize=20` bằng ADMIN và một nhân viên, mỗi cột, mỗi chiều, sau một lượt làm nóng, then mọi lượt < 1 giây, và Implementation Notes có bảng thời gian cùng `EXPLAIN (ANALYZE, BUFFERS)` cho `totalPaid:desc` và `lastSeenAt:desc`.

## Implementation Notes

**Đã làm (2026-12-13):**
- Shared: `packages/shared/src/schemas/account-stats.ts` (+ spec, 6 test): `ACCOUNT_SORT_FIELDS`, `ACCOUNT_SORTS` (18 giá trị viết tường minh), `DEFAULT_ACCOUNT_SORT = 'code:asc'`, `accountStatsQuerySchema` (`PAGING_FIELDS`, `staffId`, `sort`, `checkJsonPageSize`), các kiểu `AccountSort`, `AccountSortField`, `AccountStatsQueryInput`, `AccountStatsQuery`, `AccountStatsItem`; export ở `src/index.ts`.
- API: `apps/api/src/modules/stats/accounts.service.ts` (`AccountsService`, hàm thuần `accountsSql(scope, sort, limit, offset)` đúng hình dạng SQL ở Design Notes, `toAccountStatsItem`), route `GET admin/stats/accounts` (JSON và `format=xlsx`) trong `stats.controller.ts`, `AccountStatsQueryDto`, provider trong `stats.module.ts`. `SORT_EXPR` là `Record` cố định, `ASC` / `DESC` là hai `Prisma.sql` cố định; phạm vi, `LIMIT`, `OFFSET` là tham số. Trang: `count(*)` và `accountsSql` chạy song song. File: `accountsSql(scope, sort, EXPORT_MAX_ROWS + 1, 0)`, `assertWithinLimit`, rồi `stream` từ mảng (async generator), `tai-khoan` / sheet "Tài khoản", 9 cột (text, text, `money`, `int`, `datetime`, `datetime`, `decimal` qua `minutesToHours`, `int`, `datetime`). Không thêm thư viện, mã lỗi, migration, relation Prisma; không ghi audit.
- Unit test `accounts.service.spec.ts` (31 test): câu SQL đầy đủ; mỗi `sort` một `ORDER BY` cố định (`… NULLS LAST, c.code ASC`), không có chuỗi `sort` trong SQL, 18 `ORDER BY` khác nhau; tham số phạm vi (STAFF bỏ `staffId`, ADMIN có / không `staffId`); `LIMIT` / `OFFSET`; đổi dòng (bigint, `Date`, `null`, bigint không an toàn); file qua `exportStub` (tên, sheet, cột, kiểu ô, thứ tự, bỏ `page` / `pageSize`); 413 khi trả 50.001 dòng.
- Test support: `createCustomer` nhận thêm `lastSeenAt?` (mặc định null như cũ).
- E2E: `apps/api/test/stats-accounts.e2e-spec.ts` (40 test): TCCN 1 (đúng số của K1, K2, K3, khách đã xóa, STAFF gửi `staffId`, file của A với ngày giờ VN), TCCN 2 (25 khách của A, cả 18 `sort` so với hàm so sánh độc lập, trang 2 của 10, trang quá cuối, `sort=abc`), TCCN 4 (file `tai-khoan_2026-12-10.xlsx` theo `totalPaid:desc` khớp JSON, định dạng số từng cột, bỏ `page` / `pageSize`, file của B không có khách của A), mọi dòng lỗi 400 của Matrix, 400 JSON khi `format=xlsx`, 401, 413 với 50.001 khách sinh bằng `generate_series`. Ma trận phạm vi: thêm hai dòng `GET /api/admin/stats/accounts` và `?format=xlsx` (staffA, staffB, admin đều 200).
- Load spec: `apps/api/test/load/stats-accounts.load-spec.ts` theo Design Notes, chỉ chạy khi có `STATS_ACCOUNTS_LOAD=1` (không có thì `describe.skip`, để `pnpm --filter api test:load` của Story 3.3, 3.5, 3.6 trên `postgres-test` không sinh 1,5 triệu dòng làm đầy tmpfs) (1 ADMIN + 5 STAFF, 50.000 khách, 150.000 đơn, 1,5 triệu dòng `UsageDaily` bằng `generate_series`, `ANALYZE`; làm nóng 18 `sort` × 2 vai trò rồi đo, in bảng ms và `EXPLAIN (ANALYZE, BUFFERS)` của `totalPaid:desc`, `lastSeenAt:desc` cho ADMIN và nhân viên; mọi lượt `< 1000` ms; `afterAll` xóa dữ liệu đã sinh).
- Web: `apps/admin/src/api/account-stats.ts` (`fetchAccountStats`, `useAccountStats`, key `['stats', 'accounts', query]`, `keepPreviousData`), `apps/admin/src/pages/stats/accounts-page.tsx` (+ test, 21 test), `router.tsx` (`'/stats/accounts': AccountsPage`). `navigation.ts` không đổi.

**Quyết định nhỏ:**
- Dữ liệu TCCN 2 của e2e: giá trị có thì khác nhau ở mọi cột; khách chưa kích hoạt (5) không có đơn nên tổng đã trả, số lần gia hạn là 0, khách chưa từng online (6) không có `UsageDaily` nên tổng giờ, số lần đăng nhập là 0. Các số 0 này hòa nhau có chủ ý: kiểm `coalesce` trong `ORDER BY` (khách không có dòng gộp vẫn xếp như 0, không bị đẩy cuối như null) và hòa thì theo mã.
- Bấm tiêu đề lần thứ ba (bỏ sắp xếp) về `code:asc`, nên khi đó cột Mã hiện mũi tên tăng dần.

**Kết quả kiểm thử (2026-12-13):**
- `pnpm lint`: xanh. `pnpm typecheck`: xanh. `pnpm test`: xanh (shared 760, admin 659, api 1477, `test:vn-tz` 177).
- `cd apps/admin && TZ=UTC npx vitest run src/pages/stats/accounts-page.test.tsx`: 21/21 xanh (cả bộ admin xanh trong `pnpm test`).
- `TEST_DATABASE_URL=…/license_test_w4 … jest --config ./test/jest-e2e.json --runInBand stats-accounts`: 40/40 xanh (chạy trước khi Docker ngừng trả lời).
- **Chưa chạy được:** `scope-matrix.e2e-spec.ts` và cả bộ `pnpm --filter api test:e2e`, và lượt đo NFR-02 (`stats-accounts.load-spec.ts` trên `license_perf`). Từ khoảng 21:20 (giờ VN) máy ảo Linux của Docker ngừng: cổng 5433, 5434 vẫn nhận TCP nhưng PostgreSQL không trả lời (kết nối hết giờ sau 5 s), `docker ps` treo. Lượt đo đầu tiên treo ở bước global setup (chưa sinh dữ liệu) và đã bị dừng. **Chưa có số đo, chưa có `EXPLAIN`**; bảng thời gian và kế hoạch truy vấn phải điền sau khi chạy lại. Chưa có migration index (chỉ thêm nếu lượt đo vượt 1 giây).

**Chạy lại khi Docker hoạt động:**
- E2E: `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e`.
- Đo trên DB đo riêng của người điều phối: `cd apps/api && STATS_ACCOUNTS_LOAD=1 TEST_DATABASE_URL=postgresql://license:license@localhost:5434/license_perf TZ=UTC npx jest --config ./test/jest-load.json --runInBand stats-accounts` (không có `STATS_ACCOUNTS_LOAD=1` thì bộ đo bị bỏ qua; không bao giờ chạy trên `postgres-test`: 1,5 triệu dòng làm đầy tmpfs).
- Đo trên DB dev của người dùng (service `postgres`, cổng 5432), dùng một DB riêng, **không bao giờ DB `license`** (global setup xóa schema của `TEST_DATABASE_URL`):
  - Tạo: `docker compose -f docker-compose.dev.yml exec postgres createdb -U license license_perf`
  - Đo: `cd apps/api && STATS_ACCOUNTS_LOAD=1 TEST_DATABASE_URL=postgresql://license:license@localhost:5432/license_perf TZ=UTC npx jest --config ./test/jest-load.json --runInBand stats-accounts`
  - Xóa: `docker compose -f docker-compose.dev.yml exec postgres dropdb -U license license_perf`
- Sau khi đo: chép bảng ms (18 `sort` × ADMIN / STAFF) và phần chính của `EXPLAIN (ANALYZE, BUFFERS)` (`totalPaid:desc`, `lastSeenAt:desc`) vào đây.

**Kiểm thử thủ công:** người dùng làm sau (mở trang Tài khoản bằng ADMIN và một nhân viên, sắp xếp vài cột, bấm một dòng mở tab Sử dụng, mở file Excel).

**Lượt chạy lại sau khi Docker hoạt động (2026-12-13, khoảng 23:00 giờ VN):**
- Cả bộ e2e: `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` cho 59 suite và 1262 test, tất cả xanh. Lượt này gồm `stats-accounts.e2e-spec.ts` và `scope-matrix.e2e-spec.ts` có 2 dòng mới.
- Lượt đo NFR-02 trên DB riêng `license_perf_w4` trong `postgres-test` (theo hướng dẫn của người điều phối) **thất bại và làm sập `postgres-test`**:
  - Thư mục dữ liệu của container là tmpfs chỉ 985 MB. Câu sinh 1,5 triệu dòng `UsageDaily` báo `No space left on device` khi ghi WAL.
  - PostgreSQL PANIC rồi không khôi phục được (lại hết chỗ khi redo), nên container dừng.
  - Build này đã `docker start` lại container. Vì tmpfs mất hết dữ liệu, đã tạo lại các DB rỗng `license_test_w2`, `license_test_w3`, `license_test_w4`; global setup của e2e sẽ tự migrate. Lượt e2e của agent khác chạy quanh 23:06 có thể đã lỗi vì sự cố này.
  - Không được chạy lại trên `postgres-test`: dữ liệu đo (khoảng 300 MB, cộng WAL) không vừa tmpfs.
- Chạy đo trên một DB riêng (`license_perf_w4`) của service `postgres` dev (cổng 5432, lưu trên đĩa, còn trống 210 GB, đúng "DB dev" của story) bị bộ phân loại quyền chặn, vì global setup xóa schema trên máy chủ DB dev. Cần người dùng duyệt, hoặc một DB đo khác.
- Hiện **chưa có số đo HTTP và chưa có `EXPLAIN`** từ load spec. Số tham khảo duy nhất là nguyên mẫu SQL đo bằng psql trước khi viết code: cùng dữ liệu (50.000 khách, 1,5 triệu `UsageDaily`), trên container postgres:18-alpine lưu trên đĩa, đã xóa. Kết quả nguyên mẫu:
  - `totalPaid:desc` của ADMIN: 290–330 ms (gộp `UsageDaily` song song khoảng 250 ms, seq scan).
  - Sắp theo cột của khách: 300 ms trở xuống với cùng hình dạng câu SQL.
  - Phạm vi một nhân viên, `usageMinutes:desc`: 250–290 ms.
  - Chưa cần index.

**Ghi chú sau review (2026-12-13):** Các dòng "Chưa chạy được" và "Chạy lại khi Docker hoạt động" ở trên đã cũ. Cả bộ e2e đã xanh sau đó. Lượt đo NFR-02 dời sang Story 7.3. Load spec chỉ chạy khi có `STATS_ACCOUNTS_LOAD=1`.

## Plan Change Log

- 2026-12-13 (sau verify): lượt đo NFR-02 (task đo, dòng đo của Verification, TCCN 5) dời sang Story 7.3, đo trên VPS thật như Story 3.3. Đây là quyết định của người dùng, sau khi `postgres-test` (tmpfs 985 MB) sập lúc sinh dữ liệu đo. Đã ghi vào `deferred` và thêm Note vào ticket 7.3. Giữ lại `apps/api/test/load/stats-accounts.load-spec.ts` để 7.3 dùng. KEEP: hình dạng SQL, không có migration index.

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 4 findings — high 0, medium 2, low 0, false 2, maybe-false 0
- findings:
  - `[medium]` `[defer]` TCCN 5 / NFR-02 chưa đạt: chưa có số đo HTTP và `EXPLAIN`, load spec chưa chạy lần nào, `accountsSql` gộp toàn bộ `UsageDaily` nên chậm dần khi dữ liệu tăng — thật. Người dùng đã quyết dời lượt đo sang Story 7.3 (VPS thật, như Story 3.3, ngày 2026-12-13). Đã ghi trong `deferred`: lượt đo, cộng một mục về dữ liệu tăng. Note cho 7.3 đã thêm qua `tickets.py note`.
  - `[medium]` `[patch]` `apps/api/test/load/stats-accounts.load-spec.ts` bị `jest-load.json` (`*.load-spec.ts`) gom vào, nên `pnpm --filter api test:load` (lệnh Story 3.3, 3.5, 3.6 chạy trên `postgres-test`) sẽ sinh 1,5 triệu dòng, làm đầy tmpfs 985 MB và làm sập container dùng chung (đã xảy ra một lần). Đã sửa: bộ đo chỉ chạy khi có `STATS_ACCOUNTS_LOAD=1`, không có thì `describe.skip`; chú thích đầu file cảnh báo không chạy trên `postgres-test` và DB `license`. Đã kiểm: không có biến thì jest báo bộ đo là skipped. Đã thêm Note thứ hai cho 7.3 về biến này.
  - `[false]` `[reject]` Thêm Note vào ticket Story 7.3 là sửa phạm vi story khác (AGENTS.md bước 5) — không đúng. Việc dời lượt đo sang 7.3 là quyết định của người dùng (vai PO / PM), người điều phối chuyển lại ngày 2026-12-13 và yêu cầu thêm Note. Note đi qua `tickets.py note`, đúng kênh ghi việc cho ticket sau; build này không tự mở rộng phạm vi.
  - `[false]` `[reject]` Plan tự mâu thuẫn và có phần cũ (task đo đánh `[x]`, `## Auto Run Result` cũ ghi `blocked`, ghi chú "chưa chạy được" đã bị thay) — đây chỉ là chuyện của file plan, không có lỗi hay lệch nào trong code, nên bị loại theo quy tắc. Bước Finalize vẫn đã sửa: task đo về `[ ]` và nêu trong rủi ro còn lại, `## Auto Run Result` viết lại, Implementation Notes thêm dòng nói rõ dòng nào đã bị thay.

## Design Notes

**Shared** (`schemas/account-stats.ts`):

```ts
export const ACCOUNT_SORT_FIELDS = ['code', 'fullName', 'totalPaid', 'renewals', 'firstActivatedAt',
  'expiresAt', 'usageMinutes', 'loginCount', 'lastSeenAt'] as const;
export const accountStatsQuerySchema = z.object({ ...PAGING_FIELDS,
  staffId: z.uuid().toLowerCase().optional(),
  sort: z.enum(ACCOUNT_SORTS).default(DEFAULT_ACCOUNT_SORT) }).superRefine(checkJsonPageSize);
export interface AccountStatsItem { customerId: string; code: string; fullName: string;
  totalPaid: number; renewals: number; firstActivatedAt: string | null; expiresAt: string | null;
  usageMinutes: number; loginCount: number; lastSeenAt: string | null }
```

**SQL** (một hình dạng cho mọi `sort`, đúng Notes của story; nguyên mẫu đo trước: ~300 ms trên 50.000 khách, chủ yếu là gộp 1,5 triệu dòng `UsageDaily`, nên chưa cần index):

```sql
SELECT c.id, c.code, c."fullName", c."firstActivatedAt", c."expiresAt", c."lastSeenAt",
  coalesce(o."totalPaid", 0) AS "totalPaid", coalesce(o.renewals, 0) AS renewals,
  coalesce(u.minutes, 0) AS "usageMinutes", coalesce(u.sessions, 0) AS "loginCount"
FROM "Customer" c
LEFT JOIN (SELECT o."customerId", sum(o."amountReceived") AS "totalPaid",
    count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals
  FROM "Order" o WHERE o.status = 'COMPLETED' GROUP BY o."customerId") o ON o."customerId" = c.id
LEFT JOIN (SELECT u."customerId", sum(u.minutes) AS minutes, sum(u.sessions) AS sessions
  FROM "UsageDaily" u GROUP BY u."customerId") u ON u."customerId" = c.id
WHERE ${scope}
ORDER BY ${SORT_EXPR[field]} ${dir === 'asc' ? ASC : DESC} NULLS LAST, c.code ASC
LIMIT ${limit}::int OFFSET ${offset}::bigint
```

- `SORT_EXPR`: `Record<AccountSortField, Prisma.Sql>` cố định (`c.code`, `c."fullName"`, `coalesce(o."totalPaid", 0)`, …, `c."lastSeenAt"`); `ASC` / `DESC` là hai `Prisma.sql` cố định.
- Trang: `accountsSql` và `SELECT count(*) AS total FROM "Customer" c WHERE ${scope}` chạy song song.
- File: `accountsSql(scope, sort, EXPORT_MAX_ROWS + 1, 0)`, `assertWithinLimit(rows.length)`, rồi `stream` từ mảng (async generator), như `exportUsage`.
- Excel: `fileName: 'tai-khoan'`, `sheetName: 'Tài khoản'`. Cột: Mã, Họ tên (text); Tổng đã trả (`money`); Số lần gia hạn (`int`); Kích hoạt đầu, Hết hạn (`datetime`, như file khách); Tổng giờ dùng (`decimal`, `minutesToHours`); Số lần đăng nhập (`int`); Lần cuối online (`datetime`).

**Web `/stats/accounts`** (`AccountsPage`, khung như `LoginsPage`):
- Tiêu đề "Tài khoản", `ExportButton path="/stats/accounts" params={{ staffId, sort }}`. Thanh lọc chỉ có `StaffSelect label="Nhân viên"` khi ADMIN.
- `Table` `rowKey="customerId"`, phân trang server (`showTotal` "`N` khách", `PAGE_SIZE_OPTIONS` như trang Đăng nhập), `sorter: true` + `sortOrder` cho cả 9 cột. Bỏ sắp xếp (lần bấm thứ ba) thì về `code:asc`. Đổi sort, nhân viên thì về trang 1.
- Cột: Mã; Họ tên; Tổng đã trả (`Money`); Số lần gia hạn; Kích hoạt đầu, Hết hạn (`formatVnDate`, "—" khi null); Tổng giờ dùng (`formatHours`); Số lần đăng nhập; Lần cuối online (`DateTimeText`).
- `onRow` click: `navigate('/customers/<id>?tab=usage')`, con trỏ `pointer`. Skeleton khi đang tải, `Alert` khi lỗi, `Empty` "Chưa có khách nào.".

**Load spec** (`test/load/stats-accounts.load-spec.ts`, chạy bằng `test:load`, xóa schema của `TEST_DATABASE_URL` qua global setup):
- `beforeAll`: `createTestApp()`, sinh dữ liệu bằng `$executeRaw` dùng `generate_series`, mỗi câu một lệnh: 1 ADMIN + 5 STAFF; 50.000 khách (code `KH` + 6 số; mỗi khách thứ 20 chưa kích hoạt, thứ 10 chưa online); mỗi khách đơn `NEW`, `RENEWAL` hoàn tất và một `RENEWAL` `VOIDED`; 30 dòng `UsageDaily`; rồi `ANALYZE`. Token ký bằng `AccessTokenService`, mỗi request đặt `X-Forwarded-For`.
- Lượt làm nóng gọi đủ 18 `sort` × 2 vai trò, rồi lượt đo; in bảng ms; mỗi lượt đo `< 1000`.
- In `EXPLAIN (ANALYZE, BUFFERS)` của `accountsSql` (`totalPaid:desc`, `lastSeenAt:desc`, phạm vi ADMIN và nhân viên).
- `afterAll`: xóa dữ liệu đã sinh, đóng app.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` -- expected: xanh, gồm `stats-accounts.e2e-spec.ts` và `scope-matrix.e2e-spec.ts`. Không dùng `license_test`, `_w2`, `_w3`. Chỉ timeout khi máy bận thì chạy lại riêng file đó.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh; chỉ lỗi timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- Lượt đo NFR-02 (`stats-accounts.load-spec.ts`): dời sang Story 7.3, đo trên VPS thật (quyết định của người dùng, 2026-12-13). Không chạy trên `postgres-test`, không dùng Postgres dev. Build này chỉ kiểm script qua lint và typecheck.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: mở trang Tài khoản bằng ADMIN và một nhân viên, sắp xếp vài cột, bấm một dòng mở tab Sử dụng, mở file Excel. Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm thống kê theo tài khoản (FR-103).
  - API: `GET /api/admin/stats/accounts?page&pageSize&staffId&sort[&format=xlsx]` trong module `stats` (`AccountsService`). Mỗi khách trong phạm vi một dòng: tổng đã trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng (phút), số lần đăng nhập, lần cuối online.
    - Sắp xếp được 9 cột × 2 chiều: ngày trống luôn cuối, hòa thì theo mã.
    - Phạm vi qua `customerScopeSql`.
    - File `tai-khoan` có 9 cột.
  - Web: trang `/stats/accounts` với bảng sắp xếp ở server, ô Nhân viên (chỉ ADMIN), [Xuất Excel]. Bấm một dòng mở tab Sử dụng.
- **File đổi:**
  - Shared: `packages/shared/src/schemas/account-stats.ts` (+ spec) cho schema, 18 cách sắp xếp, kiểu dòng; `src/index.ts`.
  - API: `apps/api/src/modules/stats/accounts.service.ts` (+ spec), `stats.controller.ts`, `stats.module.ts`, `dto/stats.dto.ts`.
  - Test API:
    - `apps/api/test/stats-accounts.e2e-spec.ts` (mới, 40 test).
    - `scope-matrix.e2e-spec.ts` (2 dòng).
    - `support/sales-data.ts` (`lastSeenAt`).
    - `load/stats-accounts.load-spec.ts` (mới; chỉ chạy khi có `STATS_ACCOUNTS_LOAD=1`).
  - Web: `apps/admin/src/api/account-stats.ts`, `pages/stats/accounts-page.tsx` (+ test), `router.tsx`.
  - Ticket 7.3 (`epic-trash-security-deploy/tickets/story-ong-goi-va-trien-khai-production.md`): 2 Note về lượt đo NFR-02 của 6.7.
- **Review (quick, 1 lượt), 4 phát hiện:**
  - 1 patch (`medium`): load spec bị `test:load` gom vào và có thể làm sập `postgres-test`. Đã sửa bằng cổng `STATS_ACCOUNTS_LOAD=1`.
  - 1 defer (`medium`): TCCN 5 / NFR-02 chưa đo, và dữ liệu `UsageDaily` tăng dần.
  - 2 bị loại (`false`):
    - Note cho 7.3 không phải tự mở rộng phạm vi: người dùng đã quyết dời lượt đo và yêu cầu Note.
    - Mâu thuẫn trong file plan không phải lỗi code; đã dọn ở bước Finalize.
- **Đề xuất review tiếp:** `false`. Lượt đầu chỉ patch 1 `medium`, không có `high`.
- **Kiểm thử (2026-12-13, sau patch):**
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 760, api 1477 xanh. Admin có 1 timeout 5000 ms ở `customers-page.test.tsx` (story này không chạm file đó); chạy lại `--no-file-parallelism` thì 59 file / 659 test xanh. `test:vn-tz` 177 xanh.
  - E2E đầy đủ trên `license_test_w4`: 59 suite, 1262 test xanh.
  - Cổng của load spec: chạy `jest-load` không có biến thì bộ đo báo skipped, không sinh dữ liệu.
- **Thư viện, migration:** không thêm.
- **Rủi ro còn lại:**
  - Task đo NFR-02 (TCCN 5) chưa làm, dời sang Story 7.3 (`deferred`). Load spec chưa chạy lần nào.
  - `accountsSql` gộp toàn bộ `UsageDaily` nên chậm dần khi dữ liệu tăng (chưa kiểm).
  - Kiểm thử thủ công trên giao diện chờ người dùng.
  - Sự cố `postgres-test` lúc khoảng 23:06 đã khắc phục: container đã khởi động lại, đã tạo lại các DB rỗng `license_test_w2`, `_w3`, `_w4`.
