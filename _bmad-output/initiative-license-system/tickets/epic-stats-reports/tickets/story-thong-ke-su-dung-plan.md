---
title: 'Story 6.5: Thống kê sử dụng'
type: feature
ticket: '5'
created: '2026-12-13'
status: built
baseline_revision: 'd70d99b9c7e5fb90e12bc32cb459a06e95bbbf91'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-thong-ke-su-dung.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có số liệu sử dụng phần mềm: trang `/stats/usage` vẫn là trang giữ chỗ, tab Sử dụng của chi tiết khách chỉ có khung, chưa có `GET /stats/usage` hay `GET /customers/:id/usage` (FR-101, FR-24). Dữ liệu `UsageDaily`, `ClientSession`, `Device` đã được Story 3.2, 3.3 ghi.

**Approach:** Thêm `UsageService` vào module `stats`. Service có hai endpoint, đều dùng SQL thô có tham số. `GET /api/admin/stats/usage` trả DAU, phút theo ngày và tháng, trung bình mỗi phiên, top 20, phân bố phiên bản và hệ điều hành, kèm `format=xlsx`. `GET /api/admin/customers/:id/usage?days=30|90` trả số của một khách. Web có trang Sử dụng (Recharts, `DateRangeFilter`, `StaffSelect`, `ExportButton`) và tab Sử dụng. Tab đang mở ghi trên URL (`?tab=usage`).

## Boundaries & Constraints

**Always:**
- Phạm vi: mọi truy vấn join `"Customer" c` và dùng điều kiện từ `CustomerScopeService.customerScopeSql(user, staffId)` (mới). Điều kiện gồm `c."deletedAt" IS NULL`. ADMIN lọc `c."ownerId"` theo `staffId`, không có `staffId` thì không lọc. Vai trò khác luôn lọc theo `user.id`, `staffId` bị bỏ qua (fail closed). `planId` lọc theo `c."currentPlanId"`.
- `GET /customers/:id/usage` lấy khách bằng `findCustomerOrThrow`: ngoài phạm vi, đã xóa, không tồn tại, id sai dạng đều trả 404 `NOT_FOUND`.
- `UsageDaily.date` đã là ngày VN: so trực tiếp với `from`, `to` (`::date`), đọc ra bằng `to_char`. Phiên lọc theo `startedAt` trong `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))`. Khoảng 30/90 ngày của khách kết thúc ở `vnDate(clock.now())`.
- Mỗi ngày trong `[from, to]` có đúng một dòng, mỗi tháng chạm khoảng có đúng một dòng; ngày không có dữ liệu có mọi số bằng 0. `count` / `sum` đổi qua `toSafeNumber` (export từ `revenue.service.ts`).
- Chỉ đọc: không ghi audit. Chỉ dùng `$queryRaw` tagged template (fragment `Prisma.sql`), không nối chuỗi, không dùng `$queryRawUnsafe`. Test đúng với `TZ=UTC`.

**Never:**
- Không thêm migration, thư viện hay mã lỗi mới. Không sửa cách ghi `UsageDaily` / `ClientSession` (Story 3.2, 3.3). Không sửa nội dung các tab khác của chi tiết khách (2.5, 2.12, 3.7).
- Không làm tab Lịch sử đăng nhập và `/customers/:id/logins` (Story 6.6), bảng theo tài khoản (Story 6.7), Dashboard (Story 6.2). Không thêm `format=xlsx` cho `/customers/:id/usage`: TCCN 5 chỉ ghi dòng JSON vào ma trận, UX 3.5 không có nút xuất.
- Không đổi `path` trong `navigation.ts`. Không gọi axios trong component. Không chạm worktree khác. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Ngày trống | Khoảng có ngày không có `UsageDaily` | Dòng ngày đó: DAU 0, 0 phút, 0 phiên | — |
| Không có phiên | Σ `sessions` = 0 | `avgSessionMinutes: null` (web hiện "—") | — |
| Phiên không có phiên bản / OS | `appVersion` hoặc `Device.os` null hoặc chuỗi rỗng | Gộp vào mục `value: null` (web hiện "Không rõ") | — |
| Ranh giới 00:00 VN | Phiên bắt đầu 16:59Z hôm trước `from` và 17:00Z | Phiên đầu không được đếm, phiên sau được đếm | — |
| STAFF gửi `staffId` | A gửi `staffId=<B>` | Số của A | Không lỗi |
| Khách đã xóa mềm | Khách của A đã xóa có `UsageDaily`, có phiên | Không có trong số nào | — |
| Tham số sai | `from` > `to`; thiếu `from`; `staffId=abc`; `planId=abc`; `format=csv`; quá `STATS_MAX_PERIODS` ngày | — | 400 `VALIDATION_ERROR` (lỗi khoảng ngày gắn vào `to`) |
| `days` sai | `days=7`, `days=abc` | — | 400 `VALIDATION_ERROR` |
| Không có `days` | `GET /customers/:id/usage` | Như `days=30` | — |

</intent-contract>

## Code Map

- `apps/api/src/modules/stats/` (Story 6.3). Mẫu cần theo:
  - `stats.controller.ts`: `@Controller('admin/stats')`, guard, một handler phục vụ cả JSON lẫn file qua `@Res({ passthrough: true })`.
  - `revenue.service.ts`: `$queryRaw`, `buildRevenueStats` (hàm thuần, export để test), `toSafeNumber`, export qua `ExportService.stream`.
  - `stats.module.ts`, `dto/stats.dto.ts`, `revenue.service.spec.ts` (bắt tham số SQL, `exportStub`).
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `creditedStaffId` là mẫu chọn theo vai trò, `findCustomerOrThrow`. `Prisma` (có `Prisma.sql`) import từ `../../generated/prisma/client`.
- `apps/api/src/common/time/vnTime.ts`: `vnDate`, `startOfVnDate`, `vnStartOfDayAfter`. `common/time/clock.ts`: `CLOCK`, `Clock`.
- `apps/api/src/modules/exports/export.service.ts` (+ spec dòng 130–146): `ExportCellType`, `NUM_FMT`.
- `apps/api/src/modules/customers/customer-devices.controller.ts`: mẫu `@Controller('admin/customers/:id')`, `@Param('id')`.
- `apps/api/prisma/schema.prisma`: các bảng cần đọc.
  - `UsageDaily(customerId, date @db.Date, minutes, sessions)`, PK `(customerId, date)`, không có relation.
  - `ClientSession(customerId, deviceId, startedAt, appVersion?)`.
  - `Device(os?)`; `Customer(code, fullName, ownerId, currentPlanId, deletedAt)`.
  - Cột camelCase phải đặt trong ngoặc kép.
- `packages/shared/src/schemas/stats.ts` (+ `stats.spec.ts`): dùng lại `calendarDate`, `statsPeriods`, `statsPeriodCount`, `formatStatsPeriod`, `STATS_MAX_PERIODS`, `STATS_RANGE_*_MESSAGE`, mẫu `revenueQuerySchema`.
- `apps/api/test/support/`:
  - `sales-data.ts`: `createCustomer({ ownerId, currentPlanId, deletedAt })`, `createPlan`, `createDevice`, `createClientSession`.
  - `scope-actors.ts`, `create-test-app.ts` (`{ clock }`), `fake-clock.ts`, `xlsx.ts`.
  - Mẫu e2e: `stats-revenue.e2e-spec.ts`. `scope-matrix.e2e-spec.ts` có các dòng `stats/revenue` ở cuối `ROWS` và fixture `:customerA`.
- `apps/api/package.json`: `test:vn-tz` liệt kê từng file spec.
- `apps/admin/src/api/stats.ts`: `STATS_KEY`, mẫu `useRevenue`.
- `apps/admin/src/pages/stats/`:
  - `revenue-page.tsx` (+ test): khung trang, thanh lọc, `Skeleton`, `Alert` qua `errorText`; tiêu đề hiện ngay, không chờ API.
  - `revenue-chart.tsx`, `revenue-chart-data.ts` (+ test): mẫu Recharts và hàm thuần dựng dữ liệu biểu đồ. `SERIES_COLORS` chưa export.
- `apps/admin/src/components/`: `date-range-filter.tsx` cùng `utils/date-range-presets.ts` (`defaultDateRange`), `staff-select.tsx`, `export-button.tsx`.
- `apps/admin/src/router.tsx`: thêm trang vào `PAGE_COMPONENTS`.
- `apps/admin/src/pages/customers/customer-detail-page.tsx` (+ test dòng 307–330 và 759–775): tab đang ở `useState`, tab `usage` nằm trong `PLACEHOLDER_TABS`. `customer-sessions-tab.tsx` là mẫu tab chỉ render khi được chọn.
- `apps/admin/src/test-utils.tsx`: `renderApp`, `mockApi`, `captureDownloads`, `ADMIN_ME`, `STAFF_ME`. `setup-tests.ts` stub `ResizeObserver`, nên biểu đồ không vẽ trong jsdom.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/stats.ts`, `stats.spec.ts` -- thêm (xem Design Notes):
  - `usageQuerySchema` (`from`, `to` bắt buộc; `planId`, `staffId` UUID tùy chọn; `format`; refine `from <= to` và số ngày ≤ `STATS_MAX_PERIODS` ở `to`).
  - `CUSTOMER_USAGE_DAYS = [30, 90]`, `customerUsageQuerySchema` (`days` mặc định 30).
  - `USAGE_TOP_LIMIT = 20`, `USAGE_UNKNOWN_LABEL = 'Không rõ'`, `minutesToHours`, `formatHours`, các kiểu phản hồi.
  - Spec: mọi lỗi 400 của Matrix, cách làm tròn giờ.
- [x] `apps/api/src/modules/exports/export.service.ts` (+ spec) -- thêm kiểu ô `decimal` (`'0.0'`) cho cột Tổng giờ.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `customerScopeSql(user, staffId?): Prisma.Sql`. Spec: ADMIN có và không có `staffId`; STAFF gửi `staffId` của người khác.
- [x] `apps/api/src/modules/stats/usage.service.ts`, `usage.service.spec.ts`, `dto/stats.dto.ts`, `stats.controller.ts`, `customer-stats.controller.ts` (mới), `stats.module.ts`:
  - `GET admin/stats/usage` (JSON và `format=xlsx`) và `GET admin/customers/:id/usage`, cho mọi vai trò đã đăng nhập.
  - Hàm thuần `buildUsageStats`, `buildCustomerUsage`.
  - Unit test: điền ngày / tháng trống, trung bình (52,5; 42,9; null), sắp xếp phân bố, tham số SQL (khoảng, phạm vi), file (`exportStub`: tên, cột, số giờ).
- [x] `apps/api/package.json` -- thêm `src/modules/stats/usage.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/support/sales-data.ts` -- thêm tham số tùy chọn, giữ mặc định cũ: `createDevice({ os })`, `createClientSession({ startedAt, appVersion })`.
- [x] `apps/api/test/stats-usage.e2e-spec.ts` (mới) -- TCCN 1–5, 7 với số đúng như story và các dòng của Matrix. `FakeClock` đặt ở `2026-12-09T17:30:00Z` (00:30 ngày 10/12 giờ VN).
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm ba dòng:
  - `GET /api/admin/stats/usage?from=2026-12-01&to=2026-12-31`: cả ba vai trò 200.
  - Cùng đường dẫn thêm `&format=xlsx`: cả ba vai trò 200.
  - `GET /api/admin/customers/:customerA/usage?days=30`: staffA 200, staffB 404, admin 200.
- [x] `apps/admin/src/api/stats.ts` -- `fetchUsage` / `useUsage(query)` (key `[STATS_KEY, 'usage', query]`, `keepPreviousData`), `fetchCustomerUsage` / `useCustomerUsage(customerId, days)`.
- [x] `apps/admin/src/pages/stats/chart-colors.ts` (mới), `revenue-chart-data.ts` -- chuyển bảng màu sang `CHART_COLORS` dùng chung, biểu đồ doanh thu giữ nguyên màu.
- [x] `apps/admin/src/pages/stats/usage-chart-data.ts` (+ test), `usage-charts.tsx`, `usage-page.tsx` (+ `usage-page.test.tsx`), `router.tsx` -- trang theo Design Notes. Test:
  - Tham số gửi đi khi đổi khoảng, gói, nhân viên.
  - ADMIN có ô Nhân viên, STAFF không.
  - Skeleton khi đang tải; hai thẻ ("3,5", "52,5 phút", "—").
  - Bảng top; bấm một dòng mở chi tiết khách ở tab Sử dụng.
  - `ExportButton` gửi đúng tham số cộng `format=xlsx`; hàm dữ liệu biểu đồ (DAU, giờ theo ngày / tháng, "Không rõ").
- [x] `apps/admin/src/pages/customers/customer-usage-tab.tsx` (+ `customer-usage-tab.test.tsx`), `customer-detail-page.tsx` (+ test):
  - Tab Sử dụng thật.
  - Tab đọc và ghi `?tab=` trên URL; khóa lạ hoặc không có thì mở Thông tin.
  - Sửa test cũ: chỉ còn "Lịch sử đăng nhập" là tab khung.
  - Thêm test `/customers/:id?tab=usage` mở thẳng tab Sử dụng.

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 của story, when A, ADMIN, ADMIN với `staffId=<B>` gọi `GET /api/admin/stats/usage?from=2026-12-08&to=2026-12-09`, and A gọi `from=2026-11-30&to=2026-12-09`, then:
  - A nhận DAU 08/12: 1, 09/12: 2; phút 120, 90; `avgSessionMinutes` 52,5.
  - ADMIN nhận DAU 09/12: 3, phút 09/12: 180, trung bình 42,9.
  - ADMIN với `staffId=<B>` chỉ có số của K3; B không bao giờ thấy phút của K1, K2.
  - Lượt cuối của A có tháng `2026-11` 45 phút, `2026-12` 210 phút, và đủ 10 dòng ngày (ngày trống là 0).
- Given A phụ trách 25 khách có số phút khác nhau và B có khách nhiều phút nhất, when A và ADMIN gọi cùng khoảng, then:
  - Top của A có đúng 20 khách của A, nhiều phút trước, mỗi dòng có `code`, `fullName`, `minutes`.
  - Top của ADMIN có khách của B đứng đầu.
- Given phiên như TCCN 3 (thêm một phiên của khách B trong khoảng), when A gọi, then phiên bản là 1.2.0: 3, 1.1.0: 1, `null`: 1, và hệ điều hành là macOS 14: 3, macOS 15: 2.
- Given K1 gói "1 tháng", K2 gói "1 năm", when A gọi với `planId=<1 tháng>`, then chỉ có số của K1. Ma trận phạm vi có ba dòng mới và xanh.
- Given hôm nay 10/12/2026 giờ VN và dữ liệu TCCN 5, when A gọi `GET /api/admin/customers/<K1>/usage?days=30`, rồi `days=90`, then:
  - `days=30` trả 30 điểm `2026-11-11`…`2026-12-10`, 600 phút, 12 phiên.
  - `days=90` trả 90 điểm, 700 phút, 14 phiên.
  - B gọi nhận 404 giống id không tồn tại.
- Given ADMIN và A mở `/stats/usage`, when đổi khoảng thời gian, gói (và nhân viên với ADMIN), then:
  - Mỗi lần request gửi đúng `from`, `to`, `planId`, `staffId`.
  - Trang có thanh lọc, hai thẻ, biểu đồ đường DAU, biểu đồ cột tổng giờ (theo ngày / tháng), bảng top, hai biểu đồ tròn.
  - A không có ô Nhân viên; bấm một dòng top mở `/customers/<id>?tab=usage`.
- Given trang chi tiết khách K1, when mở tab Sử dụng rồi chọn "90 ngày", then:
  - Request lần lượt có `days=30` rồi `days=90`.
  - Tab hiện biểu đồ cột phút / ngày, Tổng giờ ("10" với 600 phút) và Số phiên.
- Given dữ liệu TCCN 1, when A tải `GET /api/admin/stats/usage?from=2026-12-08&to=2026-12-09&format=xlsx`, then:
  - File tên `su-dung_2026-12-10.xlsx`.
  - Mỗi ngày một dòng với các cột Ngày, Số khách hoạt động, Tổng giờ, Số phiên; số trùng JSON cùng tham số (giờ bằng `minutesToHours`).
  - File của B không có số của khách A.

## Implementation Notes

- Thư viện: không thêm. Migration, mã lỗi: không thêm.
- Shared (`schemas/stats.ts`): `usageQuerySchema`, `customerUsageQuerySchema` (`days` `'30'`/`'90'` → `30 | 90`, mặc định 30), `CUSTOMER_USAGE_DAYS`, `USAGE_TOP_LIMIT`, `USAGE_UNKNOWN_LABEL`, `minutesToHours`, `formatHours` và các kiểu phản hồi đúng Design Notes. Thêm `formatOneDecimal` (export, ngoài danh sách của plan): `formatHours` dùng nó, web dùng cho "52,5 phút", số phiên và trục / tooltip biểu đồ, để mọi số thập phân cùng một cách viết (nhóm nghìn dấu chấm, dấu phẩy thập phân, bỏ `,0`). `groupThousands` (nội bộ) nhận cả chuỗi.
- Lỗi khoảng quá dài của `/stats/usage` dùng lại `STATS_RANGE_TOO_LONG_MESSAGE` theo plan. Câu này gợi ý "hoặc nhóm theo tháng, năm" nhưng trang Sử dụng không có ô Nhóm theo (chỉ gặp khi chọn hơn 5.000 ngày, khoảng 13 năm). Ghi lại để PO / PM quyết có cần câu riêng.
- API:
  - `CustomerScopeService.customerScopeSql` đúng mẫu Design Notes; import `Prisma` đổi từ `import type` sang import giá trị để dùng `Prisma.sql`.
  - `UsageService.usage`: bốn `$queryRaw` chạy song song, fragment `Prisma.sql` cho phạm vi, gói, khoảng; `LIMIT ${USAGE_TOP_LIMIT}::int` (tham số, ép kiểu). Top có `HAVING sum(u.minutes) > 0` nên khách chỉ có phiên mà 0 phút không vào top. `buildUsageStats` và `buildCustomerUsage` ném lỗi khi gặp ngày ngoài khoảng (như `buildRevenueStats`), mọi `count` / `sum` qua `toSafeNumber`.
  - `customerUsageRange(today, days)` (hàm thuần, export để test): `from = today − (days − 1)` bằng Luxon trên ngày lịch (zone UTC của chuỗi ngày VN), `today = vnDate(clock.now())`.
  - `CustomerStatsController` (`admin/customers/:id`, `@Get('usage')`) nằm trong `StatsModule`; `StatsController` thêm `@Get('usage')` (JSON và `format=xlsx`). `days` sai bị pipe Zod chặn (400) trước khi kiểm phạm vi.
  - `ExportService`: kiểu ô `decimal` (`'0.0'`), có test riêng trong `export.service.spec.ts`.
- E2E helper: `createDevice({ os })`, `createClientSession({ startedAt, appVersion })`, mặc định cũ giữ nguyên (`os` / `appVersion` null, `startedAt` của DB).
- `stats-usage.e2e-spec.ts` (32 test): dữ liệu TCCN 1 thêm một khách của A đã xóa mềm có `UsageDaily` và phiên (không có trong số nào); phiên của B có `appVersion` chỉ toàn khoảng trắng, máy `os` null (ADMIN thấy gộp vào `null`); phiên ở 16:59Z / 17:00Z quanh 00:00 VN cả đầu lẫn cuối khoảng; TCCN 2 thêm khách đã xóa nhiều phút nhất, khách 0 phút, dòng ngoài khoảng; TCCN 5 thêm dòng 91 ngày trước, khách khác cùng ngày, khách đã xóa, id sai dạng.
- Web:
  - `apps/admin/src/utils/chart-colors.ts` (không nằm trong `pages/stats/`, để trang khác dùng mà không import chéo thư mục trang): `CHART_COLORS` (đúng 8 màu cũ, cùng thứ tự) và `chartColor(index)`, test ở `utils/chart-colors.test.ts`. `revenue-chart-data.ts` dùng lại, test doanh thu kiểm màu không đổi.
  - Biểu đồ của tab Sử dụng nằm trong `pages/customers/` (`customer-usage-chart.tsx`, dữ liệu ở `customer-usage-chart-data.ts` + test), không import gì từ `pages/stats/`. Số phiên của tab hiện bằng `formatOneDecimal`.
  - DAU: khoảng chỉ có một ngày (ví dụ "Hôm nay") thì vẽ chấm (`dot` khi có đúng một điểm), vì đường dài 0 không thấy được. Trục Y của Tổng giờ chỉ có mốc nguyên (`allowDecimals={false}`): mốc lẻ 0,25 / 0,75 làm tròn một chữ số sẽ lệch vị trí.
  - Biểu đồ tròn đặt `fill` trong từng phần tử dữ liệu (Recharts 3.11 đánh dấu `Cell` là deprecated). Mục "Không rõ" màu xám `#bfbfbf` để không lẫn với giá trị thật (quyết định nhỏ).
  - Nhãn trục của DAU và Tổng giờ theo ngày dùng `DD/MM/YYYY` (như trang Doanh thu, khoảng có thể qua năm); tab Sử dụng dùng `DD/MM` theo plan.
  - `useCustomerUsage` không dùng `keepPreviousData`: đổi 30 / 90 ngày thì hiện Skeleton tới khi có số mới (không để số 30 ngày nằm dưới nút "90 ngày"); có test riêng.
  - Chi tiết khách: tab đọc từ `useSearchParams`, ghi `?tab=<key>` bằng `replace`, giữ các tham số khác; chọn Thông tin cũng ghi `?tab=info`. Test ghi URL dùng `LocationProbe` (render `AppRoutes` + `useLocation`) ngay trong `customer-detail-page.test.tsx`.
- Kết quả kiểm thử (2026-12-13):
  - `pnpm lint`: xanh. `pnpm typecheck`: xanh.
  - `pnpm --filter @license-system/shared test`: 23 file, 738 test xanh.
  - `pnpm --filter api test`: 64 suite, 1424 test xanh. `pnpm --filter api test:vn-tz`: 4 suite, 158 test xanh (có `usage.service.spec.ts`).
  - Admin: `pnpm test` (song song cùng API) có một lần đỏ ở `renew-modal.test.tsx` (ô số tiền chưa kịp điền `450000` khi máy bận; story này không chạm file đó). Chạy lại `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism`: 52 file, 618 test xanh.
  - E2E (`TEST_DATABASE_URL=…/license_test_w4`): `stats-usage.e2e-spec.ts` 32 test xanh; `scope-matrix.e2e-spec.ts` 243 test xanh, trong đó 9 test của ba dòng mới. Toàn bộ `pnpm --filter api test:e2e`: 57 suite, 1170 test xanh.
- Kiểm thử thủ công (mở trang Sử dụng bằng ADMIN và một nhân viên, đổi khoảng và gói, xem biểu đồ; mở tab Sử dụng của một khách, đổi 30 / 90 ngày; mở file Excel): chưa làm, chờ người dùng.
- Ghi chú cho ticket sau cùng epic (`tickets.py note`): thêm một dòng vào Notes của Story 6.6 (`customerScopeSql`, thêm `logins` vào `CustomerStatsController`, `?tab=`, `utils/chart-colors.ts`) và Story 6.7 (`/customers/<id>?tab=usage`, `customerScopeSql`, `minutesToHours` / `formatHours`).
- Kiểm thử lại sau patch review (2026-12-13): `pnpm lint`, `pnpm typecheck` xanh; shared 738, api 1424, `test:vn-tz` 158, admin 54 file / 618 test xanh. E2E không chạy lại vì patch chỉ sửa `apps/admin` (diff của `apps/api`, `packages/shared` không đổi). Lượt e2e đầy đủ trước patch (`license_test_w4`): 1169/1170, một timeout 5000 ms ở `settings-api.e2e-spec.ts` (upload PNG 1 MB khi máy bận, không liên quan); chạy riêng file đó 73/73 xanh; `stats-usage` và `scope-matrix` chạy lại riêng 275/275 xanh.

## Plan Change Log

- 2026-12-13 (sau review): bảng màu chuyển từ `apps/admin/src/pages/stats/chart-colors.ts` (Tasks) sang `apps/admin/src/utils/chart-colors.ts`; biểu đồ và dữ liệu của tab Sử dụng chuyển sang `pages/customers/`, để không trang nào import thư mục của trang khác (AGENTS.md: một thư mục mỗi trang). `useCustomerUsage` bỏ `keepPreviousData`.

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 5 findings — high 0, medium 1, low 4, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `apps/admin/src/pages/stats/usage-charts.tsx` `DauChart`: `<Line type="monotone" dot={false}>` với một điểm dữ liệu vẽ path dài 0 và không có chấm, nên biểu đồ DAU trống với mốc "Hôm nay" và "Tháng này" ngày mùng 1 (`date-range-presets.ts`) — đã sửa: `dot={data.length === 1}`.
  - `[low]` `[patch]` `apps/admin/src/api/stats.ts` `useCustomerUsage` + `customer-usage-tab.tsx`: `keepPreviousData` làm tab vẫn hiện thẻ và biểu đồ 30 ngày, không có dấu hiệu đang tải, khi "90 ngày" đã được chọn — đã sửa: bỏ `keepPreviousData`, Skeleton hiện tới khi có số mới; thêm test giữ phản hồi `days=90` và kiểm Skeleton.
  - `[low]` `[patch]` `apps/admin/src/pages/customers/customer-usage-tab.tsx`: import `../stats/usage-chart-data`, `../stats/usage-charts` là import chéo thư mục trang duy nhất trong app (grep), trái AGENTS.md "một thư mục mỗi trang"; Story 6.6, 6.7 sẽ sửa cùng các file này — đã sửa: `chart-colors.ts` sang `apps/admin/src/utils/` (kèm test), `CustomerMinutesChart` và `customerUsageChartData` sang `pages/customers/customer-usage-chart{.tsx,-data.ts}` (kèm test), bỏ `formatCount`, tab dùng `formatOneDecimal`; grep không còn import chéo.
  - `[low]` `[reject]` `apps/admin/src/pages/stats/usage-page.tsx` thiếu ô "Nhóm theo" của khung UX 3.10, và lỗi khoảng quá dài dùng `STATS_RANGE_TOO_LONG_MESSAGE` gợi ý "nhóm theo tháng, năm" — phần thiếu ô không phải lỗi: TCCN 6 của story liệt kê đúng thanh lọc [Khoảng thời gian] [Gói] [Nhân viên] [Xuất Excel] và tham số `from`, `to`, `planId`, `staffId`; khung UX 3.10 là mẫu chung (trang Tài khoản, Hoa hồng cũng không nhóm kỳ); "theo ngày / tháng" của FR-101 có ở `days` / `months` và nút "Tổng giờ theo" của biểu đồ. Phần câu lỗi là thật nhưng chỉ gặp khi chọn hơn 5.000 ngày (khoảng 13,7 năm, phải dùng Tùy chọn), và sửa cần thêm hằng số thông điệp mới ở shared; đã ghi cho PO / PM ở Implementation Notes.
  - `[low]` `[patch]` `apps/admin/src/pages/stats/usage-charts.tsx` `HoursChart` YAxis: mốc "đẹp" của Recharts với khoảng nhỏ là bước 0,25 / 0,15 (đã chạy `getNiceTickValues([0, 1], 5)` → 0, 0.25, 0.5, 0.75, 1), `formatOneDecimal` làm tròn nên mốc 0,25 ghi "0,3", 0,75 ghi "0,8" — đã sửa: `allowDecimals={false}` (chỉ mốc giờ nguyên; tooltip vẫn giờ chính xác).

## Design Notes

**Shared** (`schemas/stats.ts`, kiểu phản hồi):

```ts
export interface UsageTotals { minutes: number; sessions: number; avgSessionMinutes: number | null } // TB làm tròn 1 chữ số
export interface UsageDayRow { period: string; activeCustomers: number; minutes: number; sessions: number } // YYYY-MM-DD
export interface UsageMonthRow { period: string; minutes: number; sessions: number } // YYYY-MM
export interface UsageTopCustomer { customerId: string; code: string; fullName: string; minutes: number }
export interface UsageShare { value: string | null; sessions: number } // null = "Không rõ"
export interface UsageStats { from: string; to: string; total: UsageTotals; days: UsageDayRow[]; months: UsageMonthRow[];
  topCustomers: UsageTopCustomer[]; appVersions: UsageShare[]; osList: UsageShare[] }
export interface CustomerUsagePoint { date: string; minutes: number; sessions: number }
export interface CustomerUsage { days: 30 | 90; from: string; to: string; points: CustomerUsagePoint[]; minutes: number; sessions: number }
```

- `minutesToHours(m)` = `Math.round(m / 6) / 10`. `formatHours(m)` nhóm nghìn bằng dấu chấm và dùng dấu phẩy thập phân (600 → "10", 210 → "3,5"). API (file) và web dùng chung hai hàm này.
- `avgSessionMinutes` = `Math.round(minutes * 10 / sessions) / 10`, `null` khi `sessions = 0`. Đây là Σ `minutes` / Σ `sessions` của `UsageDaily` trong khoảng.
- `customerUsageQuerySchema`: `days` nhận chuỗi `'30'` hoặc `'90'` (mặc định `'30'`), rồi đổi sang số.

**Phạm vi SQL** (`CustomerScopeService`; alias cố định `c`, Story 6.6, 6.7 dùng lại):

```ts
customerScopeSql(user: ScopeUser, staffId?: string): Prisma.Sql {
  const ownerId = user.role === AdminRole.ADMIN ? (staffId ?? null) : user.id;
  return Prisma.sql`c."deletedAt" IS NULL AND (${ownerId}::uuid IS NULL OR c."ownerId" = ${ownerId}::uuid)`;
}
```

**SQL** (bốn truy vấn chạy song song bằng `Promise.all`; `scope` = fragment trên, `plan` = `(${planId}::uuid IS NULL OR c."currentPlanId" = ${planId}::uuid)`):
- Theo ngày:
  - `SELECT to_char(u.date,'YYYY-MM-DD') AS day, count(*) AS "activeCustomers", sum(u.minutes), sum(u.sessions)`
  - `FROM "UsageDaily" u JOIN "Customer" c ON c.id = u."customerId"`
  - `WHERE u.date BETWEEN ${from}::date AND ${to}::date AND scope AND plan GROUP BY u.date`
  - `count(*)` là số khách hoạt động, vì PK là `(customerId, date)`.
  - Tháng, tổng và trung bình gộp từ các dòng ngày trong TS; ngày và tháng lấy từ `statsPeriods(from, to, 'day' | 'month')`.
- Top: cùng `FROM` / `WHERE`, rồi:
  - `GROUP BY c.id, c.code, c."fullName" HAVING sum(u.minutes) > 0`
  - `ORDER BY sum(u.minutes) DESC, c.code LIMIT ${USAGE_TOP_LIMIT}`
- Phiên bản:
  - `SELECT nullif(btrim(s."appVersion"), '') AS value, count(*)`
  - `FROM "ClientSession" s JOIN "Customer" c ON c.id = s."customerId"`
  - `WHERE s."startedAt" >= ${gte} AND s."startedAt" < ${lt} AND scope AND plan GROUP BY 1`
- Hệ điều hành: như phiên bản, thêm `JOIN "Device" d ON d.id = s."deviceId"` và dùng `nullif(btrim(d.os), '')`.
- Phân bố sắp theo số phiên giảm dần, cùng số thì theo `value`; mục `null` luôn cuối.

**Khách** (`customerUsage(user, rawId, days)`):
- `findCustomerOrThrow`, rồi `to = vnDate(clock.now())`, `from = to − (days − 1)` ngày.
- Đọc dòng bằng `prisma.usageDaily.findMany({ where: { customerId, date: { gte: new Date(from + 'T00:00:00Z'), lte: new Date(to + 'T00:00:00Z') } } })`. Đọc ngày bằng thành phần UTC.
- Điền đủ `days` điểm theo `statsPeriods(from, to, 'day')`.

**Route**:
- `CustomerStatsController` (`@Controller('admin/customers/:id')`, trong `StatsModule`) có `@Get('usage')`. Story 6.6 thêm `logins` vào đây.
- `StatsController` thêm `@Get('usage')`.

**Excel**:
- `fileName: 'su-dung'`, `sheetName: 'Sử dụng'`, lấy từ chính `usage()`.
- Cột: Ngày (text, `formatStatsPeriod(period, 'day')`), Số khách hoạt động (`int`), Tổng giờ (`decimal`, `minutesToHours`), Số phiên (`int`).
- Không có dòng tổng: DAU không cộng dồn được. Số dòng ≤ `STATS_MAX_PERIODS`, nên không cần `assertWithinLimit`.

**Web — trang `/stats/usage`** (khung như `RevenuePage`):
- Tiêu đề "Sử dụng" và `ExportButton path="/stats/usage"` gửi đúng `{ from, to, planId, staffId }`.
- Thanh lọc: `DateRangeFilter`, `Select aria-label="Gói"` (`usePlans`), `StaffSelect label="Nhân viên"` chỉ khi ADMIN. Không có "Nhóm theo": TCCN 6 không có ô này.
- Hai thẻ `Statistic`:
  - "Tổng giờ" (`formatHours`).
  - "Trung bình mỗi phiên" (`"52,5 phút"`, hoặc "—" khi null).
- Biểu đồ:
  - Card "Khách hoạt động mỗi ngày": `LineChart` DAU.
  - Card "Tổng giờ": `BarChart`. `Segmented aria-label="Tổng giờ theo"` (Ngày | Tháng) chỉ đổi dữ liệu trên máy, không gửi request.
  - Bảng "Top khách dùng nhiều nhất": Mã, Họ tên, Tổng giờ. `onRow` click thì `navigate('/customers/<id>?tab=usage')`.
  - Hai Card "Phiên bản app", "Hệ điều hành": `PieChart`. Mục null hiện `USAGE_UNKNOWN_LABEL`; không có phiên thì hiện `Empty`.
- Dữ liệu biểu đồ dựng bằng hàm thuần trong `usage-chart-data.ts`.
- Màu lấy từ `CHART_COLORS` (`chart-colors.ts`). Bảng màu chuyển ra file riêng để không lặp với doanh thu.

**Web — tab Sử dụng** (`CustomerUsageTab({ customerId })`, chỉ render khi tab được chọn):
- `Segmented aria-label="Số ngày"` (30 ngày | 90 ngày), mặc định 30.
- Hai `Statistic`: Tổng giờ (`formatHours`), Số phiên.
- `BarChart` phút / ngày, nhãn trục `DD/MM`.
- `Skeleton` khi đang tải, `Alert` khi lỗi.
- Trang chi tiết đọc tab từ `useSearchParams` và ghi `?tab=<key>` bằng `replace`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w4 pnpm --filter api test:e2e` -- expected: xanh, gồm `stats-usage.e2e-spec.ts` và `scope-matrix.e2e-spec.ts`. Không dùng DB `license_test`, `_w2`, `_w3`.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh. Nếu chỉ lỗi timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ. Mở trang Sử dụng bằng ADMIN và một nhân viên, đổi khoảng và gói, xem các biểu đồ. Mở tab Sử dụng của một khách, đổi 30 / 90 ngày. Mở file Excel đã xuất. Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm thống kê sử dụng.
  - API: `GET /api/admin/stats/usage?from&to&planId&staffId[&format=xlsx]` (module `stats`, `UsageService`).
    - Trả DAU, phút và phiên theo ngày và tháng giờ VN, trung bình mỗi phiên, top 20 khách, phân bố phiên bản và hệ điều hành.
    - Phạm vi theo người phụ trách qua `CustomerScopeService.customerScopeSql`; khách đã xóa mềm không tính.
    - File `su-dung` mỗi ngày một dòng.
  - API: `GET /api/admin/customers/:id/usage?days=30|90`: 404 khi ngoài phạm vi.
  - Web: trang `/stats/usage` và tab Sử dụng thật của chi tiết khách. Tab đang mở nằm trên URL (`?tab=`).
- **File đổi:**
  - `packages/shared/src/schemas/stats.ts` (+ spec): schema query, kiểu phản hồi, `minutesToHours`, `formatHours`, `formatOneDecimal`.
  - `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `customerScopeSql`.
  - `apps/api/src/modules/exports/export.service.ts` (+ spec): kiểu ô `decimal`.
  - `apps/api/src/modules/stats/{usage.service.ts, usage.service.spec.ts, customer-stats.controller.ts}` (mới), `stats.controller.ts`, `stats.module.ts`, `dto/stats.dto.ts`; `apps/api/package.json` (`test:vn-tz`).
  - `apps/api/test/stats-usage.e2e-spec.ts` (mới, 32 test); `scope-matrix.e2e-spec.ts` (3 dòng); `support/sales-data.ts` (`os`, `startedAt`, `appVersion`).
  - `apps/admin/src/api/stats.ts`; `utils/chart-colors.ts` (+ test, chuyển từ màu của Story 6.3); `pages/stats/{usage-page, usage-charts, usage-chart-data}` (+ test), `revenue-chart-data.ts` (+ test); `router.tsx`.
  - `apps/admin/src/pages/customers/{customer-usage-tab, customer-usage-chart, customer-usage-chart-data}` (+ test), `customer-detail-page.tsx` (+ test).
  - Notes của Story 6.6, 6.7 (`tickets.py note`).
- **Review (quick, 1 lượt):** 5 phát hiện.
  - 4 patch:
    - `medium`: biểu đồ DAU trống khi chỉ có một ngày.
    - `low`: tab hiện số 30 ngày khi đang tải 90 ngày.
    - `low`: tab import chéo thư mục `pages/stats`.
    - `low`: nhãn trục giờ làm tròn lệch mốc.
  - 0 deferred.
  - 1 bị loại (`low`): thiếu ô "Nhóm theo" và câu lỗi "nhóm theo tháng, năm".
    - Story TCCN 6 liệt kê thanh lọc không có ô này.
    - Câu lỗi chỉ gặp khi chọn hơn 5.000 ngày; sửa cần thông điệp mới, đã ghi cho PO / PM.
- **Đề xuất review tiếp:** `false`. Lượt đầu chỉ patch 1 `medium` và 3 `low`, không có `high`.
- **Kiểm thử:**
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - shared 738, api 1424, `test:vn-tz` 158, admin 54 file / 618 test: xanh (sau patch).
  - `pnpm --filter api test:e2e` (`license_test_w4`, trước patch; patch không chạm API): 1169/1170.
    - Test lỗi là timeout 5000 ms ở `settings-api.e2e-spec.ts` khi máy bận; chạy riêng thì 73/73 xanh.
    - `stats-usage` cùng `scope-matrix` chạy lại riêng: 275/275 xanh.
  - Audit Matrix: mọi dòng có test e2e trong `stats-usage.e2e-spec.ts`, đã chạy và xanh.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công chưa làm (biểu đồ Recharts thật, file Excel): chờ người dùng.
  - Câu lỗi khoảng quá dài nhắc "nhóm theo" (PO / PM quyết).
  - Ô Gói thiếu gói đã xóa / ngừng bán, như trang Doanh thu.
