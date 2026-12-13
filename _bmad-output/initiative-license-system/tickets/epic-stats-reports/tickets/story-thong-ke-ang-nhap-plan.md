---
title: 'Story 6.6: Thống kê đăng nhập'
type: feature
ticket: '6'
created: '2026-12-13'
status: built
baseline_revision: '56f7e92e81b6bfc141a1247deeccccc4fd334304'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-thong-ke-ang-nhap.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa xem được lượt đăng nhập phần mềm: trang `/stats/logins` còn là trang giữ chỗ, tab Lịch sử đăng nhập của chi tiết khách chỉ có khung, chưa có `GET /stats/logins` hay `GET /customers/:id/logins` (FR-102, FR-24). `LoginEvent` đã được Story 3.2 ghi.

**Approach:** Thêm `LoginsService` vào module `stats`, đọc `LoginEvent LEFT JOIN "Customer"` bằng SQL thô có tham số. `GET /api/admin/stats/logins` trả chuỗi thành công / thất bại theo ngày VN và một trang chi tiết (cả `format=xlsx`). `GET /api/admin/customers/:id/logins` trả trang lượt của một khách (cả `format=xlsx`). Web có trang Đăng nhập (biểu đồ cột chồng, bộ lọc, bảng, Xuất Excel) và tab Lịch sử đăng nhập thật.

## Boundaries & Constraints

**Always:**
- Phạm vi: dòng có khách chỉ thấy khi `c.id IS NOT NULL AND customerScopeSql(user, staffId)` (khách chưa xóa mềm, đúng người phụ trách). Dòng `customerId IS NULL` (sai username) chỉ thấy khi `CustomerScopeService.seesUnknownCustomer(user, staffId)` (mới) là true: ADMIN và không có `staffId`. STAFF luôn bỏ qua `staffId`, không bao giờ thấy dòng không có khách (fail closed).
- Chuỗi, bảng, số đếm và file dùng cùng một điều kiện `WHERE` (phạm vi + mọi bộ lọc). `customerId` ngoài phạm vi cho kết quả rỗng và chuỗi bằng 0, không 404.
- Khoảng ngày theo `createdAt` trong `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))`; nhóm ngày bằng `AT TIME ZONE 'Asia/Ho_Chi_Minh'`. Mỗi ngày của `[from, to]` có đúng một dòng (ngày trống 0 / 0). `count` qua `toSafeNumber`.
- Bảng mới nhất trước (`createdAt` rồi `id` giảm dần). `id` (BigInt) trả dạng chuỗi.
- `GET /customers/:id/logins` lấy khách bằng `findCustomerOrThrow` (ngoài phạm vi, đã xóa, không tồn tại, id sai dạng: 404 `NOT_FOUND`).
- File xuất: chụp id (tối đa `EXPORT_MAX_ROWS + 1`), `assertWithinLimit` trước khi gửi byte nào (413 `EXPORT_TOO_LARGE`), đọc lô lại với cùng `WHERE`.
- Chỉ đọc: không ghi audit. Chỉ `$queryRaw` tagged template với fragment `Prisma.sql` / `Prisma.join`, không nối chuỗi, không `$queryRawUnsafe`. Test đúng với `TZ=UTC`.

**Never:**
- Không thêm migration, thư viện, mã lỗi. Không sửa cách ghi `LoginEvent` (Story 3.2, `client-auth.service.ts`).
- Không sửa nội dung các tab khác của chi tiết khách (2.5, 2.12, 3.7, 6.5): chỉ thay tab khung `logins`.
- Không làm Dashboard (6.2), Theo tài khoản (6.7). Không đổi `path` trong `navigation.ts`. Không gọi axios trong component. Không chạm worktree khác. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Sai username | Dòng `customerId` null | ADMIN (không `staffId`) thấy, khách "Không xác định" kèm `usernameAttempted`; ADMIN có `staffId`, STAFF: không thấy, không đếm | — |
| STAFF gửi `staffId` | A gửi `staffId=<B>` | Số và dòng của A | Không lỗi |
| Khách đã xóa mềm | Lượt của khách A đã xóa | Không ai thấy, kể cả ADMIN | — |
| `customerId` ngoài phạm vi | A gửi `customerId=<K2 của B>` | `items: []`, `total: 0`, mọi ngày 0 / 0 | Không lỗi |
| Ranh giới 00:00 VN | Lượt 16:59Z / 17:00Z ngày 09/12 | Ngày 09/12 / 10/12 | — |
| Trang quá cuối | `page=99` | `items: []`, `total` đúng | — |
| Tham số sai | `result=ABC`; `reason=FOO`; `reason=DELETED`; `from` > `to`; thiếu `from`; `customerId=abc`; `staffId=abc`; `format=csv`; `pageSize=101` (JSON); quá `STATS_MAX_PERIODS` ngày | — | 400 `VALIDATION_ERROR` (khoảng ngày gắn `to`) |
| Tab của khách | B gọi `/customers/<K1 của A>/logins`; id sai dạng; khách đã xóa | — | 404 `NOT_FOUND`; `result=ABC`: 400 |
| Xuất quá lớn | 50.001 dòng khớp | — | 413 `EXPORT_TOO_LARGE` JSON, không file |

</intent-contract>

## Code Map

- `apps/api/src/modules/stats/`: `stats.controller.ts` (handler JSON / file qua `@Res({ passthrough: true })`), `customer-stats.controller.ts` (`@Controller('admin/customers/:id')`, thêm `@Get('logins')`), `stats.module.ts` (providers), `dto/stats.dto.ts` (DTO `createZodDto`), `usage.service.ts` (mẫu `$queryRaw` + fragment, hàm thuần `build…` ném lỗi khi ngày ngoài khoảng), `revenue.service.ts` (`toSafeNumber`), `usage.service.spec.ts` (mẫu `flatten` câu SQL, `exportStub`, `setup`).
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `customerScopeSql`, `creditedStaffId` (mẫu quyết theo vai trò), `findCustomerOrThrow`.
- `apps/api/src/modules/audit-logs/audit-logs.service.ts`: mẫu danh sách + xuất (chụp id BigInt dạng chuỗi, `rowsInIdOrder`, `assertWithinLimit`).
- `apps/api/src/modules/exports/export.service.ts`: `ExportColumn`, kiểu `datetime` (ghi giờ VN), `rowsInIdOrder`.
- `apps/api/src/common/time/vnTime.ts`: `startOfVnDate`, `vnStartOfDayAfter`.
- `apps/api/prisma/schema.prisma` `LoginEvent` (dòng 272): `id BigInt`, `customerId String?`, `usernameAttempted`, `result LoginResult` (enum `SUCCESS` / `FAILED`), `reason String?`, `ip`, `deviceName`, `os`, `appVersion`, `createdAt`; không có relation. Cột camelCase phải có ngoặc kép.
- `apps/api/src/modules/client-auth/client-auth.service.ts` (chỉ đọc): `reason` = mã lỗi `INVALID_CREDENTIALS`, `RATE_LIMITED`, `DELETED`, `LOCKED`, `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, `SESSION_ACTIVE_ELSEWHERE`.
- `packages/shared/src/`: `schemas/stats.ts` (`STATS_MAX_PERIODS`, `STATS_RANGE_*_MESSAGE`, `statsPeriodCount`, `statsPeriods`, `formatStatsPeriod`; mẫu `usageQuerySchema`), `schemas/paging.ts` (`PAGING_FIELDS`, `checkJsonPageSize`, `Paginated`, `EXPORT_MAX_ROWS`), `schemas/audit-logs.ts` (`isCalendarDate`), `messages.vi.ts` (`ERROR_MESSAGES`, `CLIENT_LOGIN_RATE_LIMITED_MESSAGE`), `index.ts`.
- `apps/api/test/`: `stats-usage.e2e-spec.ts` (mẫu e2e thống kê), `exports-limit.e2e-spec.ts` (sinh 50.001 dòng bằng `INSERT … generate_series`), `scope-matrix.e2e-spec.ts` (thêm dòng cuối `ROWS`, fixture `:customerA`), `support/` (`createTestApp({ clock })`, `FakeClock`, `createScopeActors`, `sales-data.ts` `createCustomer`, `xlsx.ts`).
- `apps/api/package.json`: `test:vn-tz` liệt kê từng spec.
- `apps/admin/src/`:
  - `api/stats.ts` (mẫu hook), `api/customers.ts` (`fetchCustomers`, `CUSTOMERS_KEY`).
  - `pages/stats/usage-page.tsx` (+ test): khung trang, thanh lọc, `errorText`, Skeleton, Alert; `revenue-chart.tsx`: mẫu cột chồng.
  - `components/`: `date-range-filter.tsx`, `staff-select.tsx`, `export-button.tsx`, `order-columns.tsx` (mẫu cột dùng chung); `utils/date-range-presets.ts`, `utils/vn-time.ts` (`formatVnDateTime`).
  - `pages/customers/customer-detail-page.tsx` (+ test dòng 369–377, 803–830): `PLACEHOLDER_TABS` chỉ còn `logins`, `?tab=`; `customer-orders-tab.tsx`: mẫu tab phân trang.
  - `router.tsx` `PAGE_COMPONENTS`; `test-utils.tsx` (`renderApp`, `mockApi`, `captureDownloads`, `ADMIN_ME`, `STAFF_ME`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/login-stats.ts` (mới), `login-stats.spec.ts`, `index.ts` -- hằng số, nhãn, schema, kiểu theo Design Notes. File riêng (không sửa `stats.ts`) để không va với Story 6.4, 6.8. Spec: mọi lỗi 400 của Matrix, `loginReasonLabel`, `loginCustomerName`.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `seesUnknownCustomer(user, staffId?)`. Spec: ADMIN có / không `staffId`, STAFF.
- [x] `apps/api/src/modules/stats/logins.service.ts`, `logins.service.spec.ts` (mới), `dto/stats.dto.ts`, `stats.controller.ts`, `customer-stats.controller.ts`, `stats.module.ts` -- `GET admin/stats/logins` và `GET admin/customers/:id/logins` (JSON và `format=xlsx`), mọi vai trò đã đăng nhập. Unit test: hàm thuần dựng chuỗi (điền ngày trống, ném lỗi ngày ngoài khoảng), tham số SQL (khoảng `TZ=UTC`, phạm vi theo vai trò, dòng không khách, từng bộ lọc, LIMIT / OFFSET), map dòng (`id` chuỗi), file (`exportStub`: tên, cột, nhãn, "Không xác định (ghost)").
- [x] `apps/api/package.json` -- thêm `src/modules/stats/logins.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/support/login-events.ts` (mới) -- `createLoginEvent(prisma, { customerId?, usernameAttempted?, result, reason?, createdAt, ip?, deviceName?, os?, appVersion? })`.
- [x] `apps/api/test/stats-logins.e2e-spec.ts` (mới) -- TCCN 1–4, 6 với số đúng story và mọi dòng Matrix. `FakeClock` ở `2026-12-10T03:00:00Z`. Thêm: lượt của khách đã xóa mềm; 413 với 50.001 dòng `INSERT … generate_series` ở khoảng riêng.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- bốn dòng: `GET /api/admin/stats/logins?from=2026-12-01&to=2026-12-31` và thêm `&format=xlsx` (cả ba vai trò 200); `GET /api/admin/customers/:customerA/logins` và `?format=xlsx` (staffA 200, staffB 404, admin 200).
- [x] `apps/admin/src/api/login-stats.ts` (mới), `api/customers.ts` -- `useLoginStats(query)`, `useCustomerLogins(customerId, query)` (`keepPreviousData`); `useCustomerOptions(q)` trong `customers.ts`.
- [x] `apps/admin/src/components/customer-select.tsx` (+ test), `components/login-event-columns.tsx` -- ô chọn khách tìm qua `GET /customers?q=`; cột bảng dùng chung cho trang và tab.
- [x] `apps/admin/src/pages/stats/logins-chart-data.ts` (+ test), `logins-chart.tsx`, `logins-page.tsx` (+ `logins-page.test.tsx`), `router.tsx` -- trang theo Design Notes. Test: tham số khi đổi từng bộ lọc và về trang 1; trang 2; ADMIN có ô Nhân viên, STAFF không; Skeleton; dòng "Không xác định" kèm username; nhãn lý do; `ExportButton` gửi bộ lọc + `format=xlsx` (không `page`).
- [x] `apps/admin/src/pages/customers/customer-logins-tab.tsx` (+ test), `customer-detail-page.tsx` (+ test) -- tab thật thay `PLACEHOLDER_TABS` (bỏ `PLACEHOLDER_TEXT` nếu không còn dùng); sửa test tab khung; thêm test `?tab=logins` mở thẳng tab và gọi `/customers/:id/logins`.

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 của story (`TZ=UTC`), when A, B, ADMIN gọi `GET /api/admin/stats/logins?from=2026-12-09&to=2026-12-10`, then `days` của A là 09/12: 1/0, 10/12: 0/1; của B là 09/12: 0/0, 10/12: 1/0; của ADMIN là 09/12: 1/0, 10/12: 1/2; `total` lần lượt 2, 1, 4, mới nhất trước, mỗi dòng đủ trường của Design Notes; ADMIN gửi `staffId=<B>` chỉ nhận lượt của K2 (chuỗi 10/12: 1/0, `total` 1), A gửi `staffId=<B>` vẫn nhận số của A.
- Given dữ liệu TCCN 1, when A gọi với `result=FAILED`, `reason=INVALID_CREDENTIALS`, `format=xlsx`, and ADMIN gọi `result=FAILED`, then không phản hồi nào của A có dòng "ghost" hay đếm nó; ADMIN có dòng `usernameAttempted: "ghost"`, `customerId: null`.
- Given dữ liệu TCCN 1 cộng 30 lượt thành công của K1, when A gọi `customerId=<K1>&result=SUCCESS&page=2&pageSize=20`, then nhận 11 dòng, `total` 31, chỉ lượt thành công của K1; `customerId=<K2>` cho `items: []` và chuỗi 0.
- Given K1 của A có 3 lượt thành công và 2 thất bại, when A gọi `GET /api/admin/customers/<K1>/logins?result=FAILED&page=1`, then nhận đúng 2 lượt thất bại, mới nhất trước, `{ items, total: 2, page: 1, pageSize: 20 }`.
- Given ADMIN và A mở `/stats/logins`, when đổi khoảng, kết quả "Thất bại", một lý do, một khách (và nhân viên với ADMIN), then mỗi request gửi đúng `from`, `to`, `customerId`, `result`, `reason`, `staffId`, `page=1`; trang có các ô lọc, [Xuất Excel], biểu đồ cột chồng thành công / thất bại theo ngày, bảng phân trang; A không có ô Nhân viên.
- Given trang chi tiết K1, when mở tab Lịch sử đăng nhập và chọn "Thất bại", then request có `result=FAILED&page=1`, bảng có Thời gian, Kết quả, Lý do, IP, Thiết bị, Hệ điều hành, Phiên bản và phân trang.
- Given dữ liệu TCCN 1, 3, when A tải `GET /api/admin/stats/logins?from=2026-12-09&to=2026-12-10&customerId=<K1>&result=SUCCESS&format=xlsx`, then file tên `dang-nhap_2026-12-10.xlsx` có đúng 31 dòng, cột của Design Notes, không có dòng "ghost" hay của khách B; 50.001 dòng khớp thì 413 `EXPORT_TOO_LARGE`.

## Implementation Notes

- Thư viện, migration, mã lỗi: không thêm. Không sửa `client-auth.service.ts`, `navigation.ts`, nội dung các tab khác của chi tiết khách.
- Shared (`schemas/login-stats.ts`, export ở `index.ts`): đúng Design Notes. Thêm kiểu `LoginFailureReason`, `LoginStatsQueryInput` / `LoginStatsQuery`, `CustomerLoginsQueryInput` / `CustomerLoginsQuery`. `calendarDate` khai báo lại trong file (bản ở `stats.ts` không export, plan không cho sửa `stats.ts`). `loginReasonLabel` dùng `Object.hasOwn` nên mã như `toString` trả nguyên mã. `loginCustomerName` cũng trả "Không xác định (<username>)" khi `customerName` null (phòng thủ; với điều kiện phạm vi thì lượt có `customerId` luôn có khách).
- API:
  - `CustomerScopeService.seesUnknownCustomer(user, staffId?)`: `role === ADMIN && staffId === undefined`; vai trò khác luôn false (fail closed).
  - `LoginsService` (`modules/stats/logins.service.ts`): một hàm dựng `where` (private) cho mọi truy vấn: phạm vi (`customerScopeSql` + `seesUnknownCustomer`), khoảng `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))`, `customerId::uuid`, `result::"LoginResult"`, `reason`, ghép bằng `Prisma.join(parts, ' AND ')`. `FROM`, cột và `ORDER BY` là fragment `Prisma.sql` dùng chung. Cột `result` đọc bằng `e.result::text` để chắc chắn là chuỗi. `LIMIT ${pageSize}::int OFFSET ${offset}::bigint` (bigint vì `page` không có giới hạn trên). `/stats/logins`: chuỗi + đếm + trang song song (`Promise.all`); hàm thuần `buildLoginDays` (ném lỗi ngày ngoài khoảng, `toSafeNumber`) và `toLoginEventItem` (`id` chuỗi).
  - Xuất file (cả hai endpoint): chụp `SELECT e.id … LIMIT EXPORT_MAX_ROWS + 1`, `assertWithinLimit`, rồi `rowsInIdOrder` đọc lô bằng cùng `where` thêm `AND e.id IN (?::bigint, …)` (id dạng chuỗi ép `bigint`). Cột: Thời gian (`datetime`), Mã khách, Khách (`loginCustomerName`), Kết quả, Lý do (`loginReasonLabel`), IP, Thiết bị, Hệ điều hành, Phiên bản.
  - `GET /customers/:id/logins` nằm trong `CustomerStatsController` (`@Res({ passthrough: true })` cho `format=xlsx`); `findCustomerOrThrow` trước mọi truy vấn. Tham số sai (`result=ABC`) bị pipe Zod chặn 400 trước khi kiểm phạm vi.
  - `test:vn-tz` thêm `logins.service.spec.ts` (khoảng ngày đúng với cả `TZ=UTC` lẫn `TZ=Asia/Ho_Chi_Minh`).
- E2E: `test/support/login-events.ts` (`createLoginEvent`, mặc định IP `203.0.113.10`, thiết bị "Máy test", `macOS 15`, `1.2.0`). `stats-logins.e2e-spec.ts` (34 test), mỗi nhóm xóa hết `LoginEvent` rồi tạo dữ liệu riêng: TCCN 1, 2, 3, 6 (thêm khách của A đã xóa mềm có hai lượt trong khoảng, hai lượt của K1 ngay ngoài khoảng 16:59:59.999Z ngày 08/12 và 17:00Z ngày 10/12), nhóm ranh giới 00:00 VN (16:59:59.999Z / 17:00Z ngày 09/12), TCCN 4 (thêm khách khác của A, lượt sai username trùng username của K1, khách đã xóa), nhóm 413 (50.001 lượt bằng `INSERT … generate_series` trong 06/2026, A xuất thì 413 JSON, không `Content-Disposition`). Mọi dòng 400 của Matrix (cả `pageSize=101` JSON; `format=xlsx` thì nhận `pageSize=101`). `scope-matrix.e2e-spec.ts`: bốn dòng (12 test) đúng plan.
- Web:
  - `api/login-stats.ts`: `useLoginStats`, `useCustomerLogins` (cả hai `keepPreviousData`), khóa query dưới `'stats'`. `api/customers.ts`: `useCustomerOptions(q)` + `CUSTOMER_OPTIONS_PAGE_SIZE = 20`; `q` được trim và cắt ở `CUSTOMER_SEARCH_MAX_LENGTH` trước khi qua `customerListQuerySchema.parse` (không thì gõ quá 100 ký tự sẽ làm `parse` ném lỗi trong hook).
  - `CustomerSelect`: antd 6 dùng `showSearch={{ filterOption: false, onSearch }}` (prop `onSearch` / `filterOption` ở gốc đã deprecated); debounce 300 ms bằng `setTimeout` trong `useEffect`; nhớ option đang chọn và chèn lên đầu danh sách khi kết quả tìm không còn khách đó; chọn xong thì xóa từ khóa tìm.
  - `loginEventColumns({ withCustomer })`: cột Khách là họ tên (link `/customers/<id>?tab=logins`) và mã chữ phụ, giống cột Khách của bảng đơn; Tag `green` / `red`.
  - `LoginsPage`: bộ lọc trong một state, đổi bộ lọc hay khoảng ngày đều `setPage(1)`; `ExportButton` nhận bộ lọc không có `page`, `pageSize`. Dữ liệu biểu đồ và màu ở `logins-chart-data.ts` (`LOGIN_CHART_SERIES`, thành công dưới, thất bại trên).
  - `CustomerLoginsTab`: `Segmented aria-label="Kết quả"` (Tất cả | Thành công | Thất bại), đổi thì về trang 1; Skeleton khi chưa có dữ liệu, Alert khi lỗi, Empty "Khách chưa có lượt đăng nhập nào.".
  - `customer-detail-page.tsx`: bỏ `PLACEHOLDER_TABS`, `PLACEHOLDER_TEXT` và import `Empty`; thêm `LOGINS_TAB` đúng vị trí cũ. Test tab khung đổi thành: mở tab Lịch sử đăng nhập chỉ gửi đúng một request `/customers/:id/logins` (`page=1&pageSize=20`); thêm test `?tab=logins`.
- Quyết định nhỏ: nhãn lý do `RATE_LIMITED` trong ô lọc "Lý do" là cả câu `CLIENT_LOGIN_RATE_LIMITED_MESSAGE` ("Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.") theo đúng plan; các nhãn khác cũng là câu thông điệp lỗi, nên ô lọc đặt `popupMatchSelectWidth={false}`. Nếu PO muốn nhãn ngắn hơn cho bộ lọc / cột (ví dụ "Sai mật khẩu", "Khóa tạm"), cần thêm bảng nhãn riêng ở shared.
- Kết quả kiểm thử (2026-12-13):
  - `pnpm lint`: xanh. `pnpm typecheck`: xanh.
  - `pnpm test`: shared 24 file / 754 test; api 65 suite / 1446 test; admin 58 file / 637 test (chạy song song, không cần chạy lại); `test:vn-tz` 5 suite / 177 test (có `logins.service.spec.ts`). Tất cả xanh.
  - E2E (`TEST_DATABASE_URL=…/license_test_w4`): `stats-logins.e2e-spec.ts` 34/34; `scope-matrix.e2e-spec.ts` 255/255 (12 test mới). Toàn bộ `pnpm --filter api test:e2e`: 58 suite, 1216 test xanh.
- Kiểm thử thủ công (đăng nhập client tham chiếu đúng / sai vài lần; xem trang Đăng nhập và tab Lịch sử đăng nhập bằng ADMIN và nhân viên; mở file Excel): chưa làm, chờ người dùng.
- Môi trường: trong lúc build, ổ đĩa của máy gần đầy (khoảng 420 MB trống trên volume chứa `/tmp`), có một lần lệnh không chạy được vì ENOSPC; không ảnh hưởng tới kết quả test ở trên.
- Sửa sau review (2026-12-13): test đổi bộ lọc của `logins-page.test.tsx` chạy cho cả ADMIN và STAFF (`it.each`): trước mỗi lần đổi Kết quả, Lý do, Khách, khoảng ngày thì sang trang 2, rồi kiểm request mang đúng `from`, `to`, `result`, `reason`, `customerId`, `page=1`; STAFF bỏ bước Nhân viên và không request nào có `staffId`. Chạy lại `logins-page.test.tsx`: 10/10 xanh; eslint, prettier, typecheck admin xanh.
- Kiểm thử lại sau patch review (2026-12-13, phiên điều phối): `pnpm lint`, `pnpm typecheck` xanh; shared 754, api 1446, `test:vn-tz` 177, admin 58 file / 638 test (song song, không cần chạy lại) xanh. E2E (`license_test_w4`): đủ 58 file, chạy tuần tự thành hai lượt 29 + 29 file (máy không có lệnh `timeout`, mỗi lệnh phải xong trong 10 phút), 527 + 689 = 1216 test xanh.
- Gợi ý cho story sau (không sửa ticket khác): Story 6.2 (Dashboard, lượt đăng nhập 30 ngày) có thể dùng lại `seesUnknownCustomer` cùng `customerScopeSql` cho `LEFT JOIN "Customer"`; Story 6.7 có thể dùng `CustomerSelect` / `useCustomerOptions` và mở `/customers/<id>?tab=logins`.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` `apps/api/src/modules/stats/logins.service.ts` `customerLogins` / `exportCustomerLogins`: `GET /customers/:id/logins` dùng SQL thô (`$queryRaw` qua `where` / `page`) dù khách đã qua `findCustomerOrThrow`, trái AGENTS.md "SQL thô chỉ dùng cho thống kê…" — có thật (đường này đọc được bằng `loginEvent.findMany`), nhưng không đáng sửa. Endpoint thuộc story thống kê (FR-24 / FR-102), nằm trong `StatsModule`. Decision 2026-12-10 của epic chọn SQL thô có tham số cho phạm vi `LoginEvent`. Truy vấn có tham số, an toàn, người dùng không thấy khác biệt. Một hàm dựng `WHERE` dùng chung giữ cột, nhãn và phạm vi của tab giống trang. Đổi sang Prisma phải thêm một đường map dòng và một bộ đọc lô xuất file thứ hai (thêm code, không sửa trực tiếp).
  - `[low]` `[patch]` `apps/admin/src/pages/stats/logins-page.test.tsx`: TCCN 5 (ADMIN và A đổi khoảng, kết quả, lý do, khách thì về trang 1 với đúng tham số) chỉ được kiểm hết chuỗi bước cho ADMIN; STAFF chỉ kiểm thiếu ô Nhân viên và `result=SUCCESS` — đã sửa: test đổi bộ lọc chạy `it.each` cho ADMIN và STAFF, sang trang 2 trước mỗi lần đổi Kết quả, Lý do, Khách, khoảng ngày; kiểm `from`, `to`, `result`, `reason`, `customerId`, `page=1`. STAFF bỏ bước Nhân viên, kiểm không có ô Nhân viên và không request nào mang `staffId`.
  - `[low]` `[reject]` `apps/admin/src/components/customer-select.tsx`: khi `GET /customers` lỗi (500, mất mạng), `notFoundContent` vẫn hiện "Không tìm thấy khách." vì `error` của `useCustomerOptions` không được đọc — có thật (có `retry` của TanStack thì mới tới đây). Hiếm gặp: chỉ khi API khách lỗi, lúc đó các trang khác cũng lỗi. `q` đã được trim và cắt dài nên schema không ném lỗi. Sửa phải thêm một nhánh lỗi. `StaffSelect` cũng không hiện lỗi y như vậy.

## Design Notes

**Shared** (`schemas/login-stats.ts`, chỉ import `zod`, `../messages.vi`, `./audit-logs`, `./paging`, `./stats`):

```ts
export const LoginResult = { SUCCESS: 'SUCCESS', FAILED: 'FAILED' } as const; // cùng enum Prisma
export const LOGIN_RESULT_LABELS = { SUCCESS: 'Thành công', FAILED: 'Thất bại' };
export const LOGIN_FAILURE_REASONS = ['INVALID_CREDENTIALS', 'RATE_LIMITED', 'LOCKED', 'DEVICE_LIMIT',
  'TRIAL_USED_ON_DEVICE', 'SESSION_ACTIVE_ELSEWHERE'] as const; // không có DELETED
export const LOGIN_UNKNOWN_CUSTOMER_LABEL = 'Không xác định';
export interface LoginEventItem { id: string; createdAt: string; customerId: string | null;
  customerCode: string | null; customerName: string | null; usernameAttempted: string;
  result: LoginResult; reason: string | null; ip: string | null; deviceName: string | null;
  os: string | null; appVersion: string | null }
export interface LoginDayRow { period: string; success: number; failed: number } // YYYY-MM-DD
export interface LoginStats extends Paginated<LoginEventItem> { from: string; to: string; days: LoginDayRow[] }
```

- `loginReasonLabel(code)`: `RATE_LIMITED` → `CLIENT_LOGIN_RATE_LIMITED_MESSAGE` (câu Story 3.2 thật sự trả cho lần đăng nhập); mã có trong `ERROR_MESSAGES` → câu đó; mã lạ → nguyên mã; null → null.
- `loginCustomerName(item)`: `customerName`, hoặc `Không xác định (<usernameAttempted>)` khi `customerId` null.
- `loginStatsQuerySchema`: `from`, `to` (bắt buộc), `customerId`, `staffId` (UUID chữ thường), `result`, `reason`, `PAGING_FIELDS`; refine `from <= to` và số ngày ≤ `STATS_MAX_PERIODS` ở `to` (như `usageQuerySchema`), `superRefine(checkJsonPageSize)`. `customerLoginsQuerySchema`: `PAGING_FIELDS` + `result`.

**Phạm vi + `WHERE`** (`LoginsService`, một hàm dựng dùng cho mọi truy vấn):

```ts
const visible = this.scope.seesUnknownCustomer(user, staffId)
  ? Prisma.sql`((c.id IS NOT NULL AND ${scope}) OR e."customerId" IS NULL)`
  : Prisma.sql`(c.id IS NOT NULL AND ${scope})`;      // scope = customerScopeSql(user, staffId)
// + khoảng createdAt, e."customerId" = ${id}::uuid, e.result = ${result}::"LoginResult", e.reason = ${reason}
Prisma.join(parts, ' AND ')
```

`FROM "LoginEvent" e LEFT JOIN "Customer" c ON c.id = e."customerId"`. Ba truy vấn song song cho `/stats/logins`:
- Chuỗi: `to_char(e."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`, `count(*) FILTER (WHERE e.result = 'SUCCESS')`, `… 'FAILED'`, `GROUP BY 1`.
- `count(*)`.
- Trang: các cột của `LoginEventItem` (`c.code`, `c."fullName"`), `ORDER BY e."createdAt" DESC, e.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`.

`/customers/:id/logins`: `findCustomerOrThrow` rồi cùng hàm dựng với `customerId = customer.id`, không khoảng ngày, không `staffId`; chỉ count + trang.

**Excel** (`fileName: 'dang-nhap'`, `sheetName: 'Đăng nhập'`, cả hai endpoint): Thời gian (`datetime`), Mã khách, Khách (`loginCustomerName`), Kết quả (nhãn), Lý do (`loginReasonLabel`), IP, Thiết bị, Hệ điều hành, Phiên bản.

**Web:**
- `LoginsPage` (`/stats/logins`, khung như `UsagePage`): tiêu đề "Đăng nhập" hiện ngay; `ExportButton path="/stats/logins"` với bộ lọc (không `page`, `pageSize`). Thanh lọc: `DateRangeFilter`, `CustomerSelect`, `Select aria-label="Kết quả"`, `Select aria-label="Lý do"` (nhãn `loginReasonLabel`), `StaffSelect label="Nhân viên"` chỉ ADMIN. Đổi bộ lọc nào cũng về trang 1.
- Card "Thành công / thất bại theo ngày": `BarChart` cột chồng (`stackId` chung), Thành công `#52c41a`, Thất bại `#ff4d4f`, nhãn trục `DD/MM/YYYY`, trục Y `allowDecimals={false}`. Dữ liệu từ hàm thuần `loginChartData`.
- Bảng `loginEventColumns({ withCustomer })`: Thời gian (`formatVnDateTime`), Khách (mã + họ tên, link `/customers/<id>?tab=logins`; không khách thì "Không xác định" và username chữ phụ), Kết quả (Tag xanh / đỏ), Lý do, IP, Thiết bị, Hệ điều hành, Phiên bản; ô trống "—". Phân trang server, `showSizeChanger`.
- `CustomerSelect({ value, onChange })`: `Select` `showSearch` lọc ở server (`filterOption={false}`), từ khóa trễ 300 ms, `useCustomerOptions(q)` = `GET /customers?q=&pageSize=20`; nhãn `<mã> · <họ tên>`; giữ nhãn của khách đang chọn khi danh sách đổi; `allowClear`.
- `CustomerLoginsTab({ customerId })`: `Segmented aria-label="Kết quả"` (Tất cả | Thành công | Thất bại), bảng không cột Khách, Skeleton / Alert như `CustomerOrdersTab`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` -- expected: xanh, gồm `stats-logins.e2e-spec.ts`, `scope-matrix.e2e-spec.ts`. Không dùng `license_test`, `_w2`, `_w3`.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh; chỉ lỗi timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: đăng nhập client tham chiếu đúng và sai vài lần; xem trang Đăng nhập và tab Lịch sử đăng nhập bằng ADMIN và nhân viên; mở file Excel.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm thống kê đăng nhập phần mềm (FR-102, FR-24).
  - API `GET /api/admin/stats/logins?from&to&customerId&result&reason&staffId&page&pageSize[&format=xlsx]` (`LoginsService` trong module `stats`).
    - Trả chuỗi thành công / thất bại theo ngày VN và một trang lượt, mới nhất trước. File `dang-nhap` không phân trang, tối đa 50.000 dòng (quá thì 413).
    - Phạm vi: lượt có khách theo `customerScopeSql`; lượt sai username chỉ ADMIN không lọc nhân viên thấy (`CustomerScopeService.seesUnknownCustomer`).
  - API `GET /api/admin/customers/:id/logins?result&page&pageSize[&format=xlsx]`: ngoài phạm vi trả 404.
  - Web: trang `/stats/logins` (bộ lọc, biểu đồ cột chồng, bảng, Xuất Excel) và tab Lịch sử đăng nhập thật (`?tab=logins`).
- **File đổi:**
  - `packages/shared/src/schemas/login-stats.ts` (+ spec, mới), `index.ts`: enum, nhãn, schema, kiểu phản hồi.
  - `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `seesUnknownCustomer`.
  - `apps/api/src/modules/stats/`:
    - `logins.service.ts` (+ spec, mới).
    - `stats.controller.ts`, `customer-stats.controller.ts`: route mới.
    - `stats.module.ts`, `dto/stats.dto.ts`.
  - `apps/api/package.json`: `test:vn-tz`.
  - `apps/api/test/stats-logins.e2e-spec.ts` (mới, 34 test), `support/login-events.ts` (mới), `scope-matrix.e2e-spec.ts` (4 dòng).
  - `apps/admin/src/`:
    - `api/login-stats.ts` (mới), `api/customers.ts` (`useCustomerOptions`).
    - `components/customer-select.tsx` (+ test), `components/login-event-columns.tsx`.
    - `pages/stats/logins-{page,chart,chart-data}` (+ test), `router.tsx`.
    - `pages/customers/customer-logins-tab.tsx` (+ test), `customer-detail-page.tsx` (+ test).
- **Review (quick, 1 lượt):** 3 phát hiện, đều `low`.
  - 1 patch: test TCCN 5 của trang chạy cho cả STAFF.
  - 0 deferred.
  - 2 bị loại:
    - SQL thô ở `/customers/:id/logins`: endpoint thuộc story thống kê, theo Decision của epic, một `WHERE` dùng chung, đổi sang Prisma chỉ thêm code.
    - Ô chọn khách hiện "Không tìm thấy khách." khi API lỗi: hiếm gặp, sửa phải thêm nhánh, `StaffSelect` cũng vậy.
- **Đề xuất review tiếp:** `false`. Chỉ patch 1 phát hiện `low` (test), không có `high` hay `medium`.
- **Kiểm thử:**
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - shared 754, api 1446, `test:vn-tz` 177, admin 638: xanh.
  - E2E đầy đủ trên `license_test_w4`: 58 suite, 1216 test xanh (sau patch).
  - Audit Matrix: mọi dòng có test e2e trong `stats-logins.e2e-spec.ts`, đã chạy và xanh.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công chưa làm (đăng nhập client thật, biểu đồ, file Excel): chờ người dùng.
  - Nhãn lý do là cả câu thông điệp lỗi, khá dài (PO có thể muốn nhãn ngắn).
  - Ổ đĩa máy gần đầy.
