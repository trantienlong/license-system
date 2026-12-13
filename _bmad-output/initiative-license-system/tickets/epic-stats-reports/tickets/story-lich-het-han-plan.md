---
title: 'Story 6.4: Lịch hết hạn'
type: feature
ticket: '4'
created: '2026-12-13'
status: built
baseline_revision: '82af42dc269ab91ca9a0f4466ab964d9ee22617e'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-lich-het-han.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có trang Lịch hết hạn (FR-105): người dùng không xem được khách trong phạm vi sắp / đã hết hạn theo tab nhanh hay theo lịch tháng, không gia hạn hay xuất Excel từ đó; nút [Xem danh sách] của hộp thoại tóm tắt khi đăng nhập (Story 5.3) vẫn mở `/customers?status=…`.

**Approach:** API thêm `GET /api/admin/stats/expiry-calendar?month=YYYY-MM[&staffId]` (SQL thô có tham số, đếm khách theo ngày VN) và `GET /api/admin/stats/expiring?range=today|warn|7d|30d|expired[&staffId&page&pageSize&format=xlsx]` (Prisma qua `CustomerScopeService.customerWhere`, dòng như danh sách khách). Web có trang `/expiry` gồm sáu tab (tab trên URL), lịch tháng Ant `Calendar` có badge màu, danh sách theo ngày (`GET /customers?expiresFrom&expiresTo`), nút [Gia hạn] mở `RenewModal`, [Xuất Excel]; hộp thoại tóm tắt đổi đích sang `/expiry?tab=warn|expired`.

## Boundaries & Constraints

**Always:**
- Phạm vi: STAFF chỉ thấy khách `ownerId = user.id` (bỏ qua `staffId`, không lỗi); ADMIN không có `staffId` thấy mọi khách, có `staffId` thì `ownerId = staffId`. Khách đã xóa mềm không bao giờ được tính. Quyết định người phụ trách theo vai trò nằm ở `CustomerScopeService.customerOwnerId(user, staffId?)` (mới), fail closed như `creditedStaffId`.
- Tab: `warn` = `customerStatusWhere(EXPIRING_SOON, now, warnDays)`, `expired` = `customerStatusWhere(EXPIRED, now, warnDays)` (cùng điều kiện, cùng số với `counts` của `GET /customers`); `today`/`7d`/`30d` = `{ locked: false, expiresAt: { gt: now, lt: vnStartOfDayAfter(now, N + 1) } }` với N = 0/7/30. Khách dùng thử được tính; khách bị khóa, chờ thanh toán không ở tab nào. `now` từ `CLOCK`, `warnDays` từ `SettingsService.get('license')`.
- Sắp xếp: tab sắp hết hạn `expiresAt asc, code asc`; tab `expired` `expiresAt desc, code asc`. File Excel cùng thứ tự, không phân trang.
- Lịch: SQL tham chiếu architecture mục 10 qua `$queryRaw` tagged template (không nối chuỗi): `deletedAt IS NULL`, `expiresAt` trong `[00:00 VN ngày 1, 00:00 VN ngày 1 tháng sau)`, nhóm theo `(c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, gồm khách bị khóa (để bằng số dòng của danh sách theo ngày). `count` đổi bằng `toSafeNumber`.
- Danh sách theo ngày của chế độ Lịch dùng `GET /customers?expiresFrom=<d>&expiresTo=<d>` (Story 2.4) với `ownerId = staffId` khi ADMIN chọn nhân viên, nên số dòng bằng badge.
- Test chạy đúng với `TZ=UTC`. Mọi endpoint mới có dòng trong ma trận phạm vi.

**Never:**
- Không đổi điều kiện, số đếm, bộ lọc, dạng JSON của `GET /customers` (Story 2.4); không đổi số và cách hiện hộp thoại tóm tắt (Story 5.3), chỉ đổi đích nút; không đổi cron / điều kiện thông báo (Story 5.1). Không viết lại `RenewModal` hay luồng xác nhận (Story 2.9).
- Không làm thẻ Dashboard (Story 6.2 làm, chỉ bảo đảm URL `/expiry?tab=warn|expired`), không làm 6.5–6.7. Không thêm `format=xlsx` cho lịch (story chỉ yêu cầu danh sách). Không thêm tham số ngày vào `/stats/expiring`.
- Không thêm migration, không thêm thư viện, không ghi audit (chỉ đọc). Không gọi axios trong component. Không chạm `.claude/worktrees/`. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Ranh giới cuối tháng VN | K4 hết hạn 2026-12-31T16:59:59Z (23:59:59 VN), K5 01/01/2027 | `month=2026-12`: K4 ở ngày `2026-12-31`; K5 không có; `month=2027-01` có K5 ở `2027-01-01` | — |
| Tháng không có khách | `month=2026-02` | `{ month: '2026-02', days: [] }` | — |
| STAFF gửi `staffId` | B gọi kèm `staffId=<A>` (lịch và tab) | Chỉ số / dòng của B | Không lỗi |
| Tham số sai | `month=2026-13`, `month=2026-1`, `month=0999-01`, thiếu `month`; `range=abc`, thiếu `range`; `staffId=abc`; `format=csv`; `pageSize=101` (JSON) | — | 400 `VALIDATION_ERROR` |
| Khách chờ thanh toán / bị khóa | `expiresAt` null; khách khóa hết hạn 11/12 | Không ở tab nào; khách khóa vẫn được đếm trên lịch | — |
| Hết hạn đúng lúc `now` | `expiresAt = now` | Ở tab `expired`, không ở `today` | — |
| Chưa đăng nhập | Không token | — | 401 |
| Xuất vượt giới hạn | > 50.000 dòng | — | 413 `EXPORT_TOO_LARGE` trước khi gửi byte nào (như Story 6.1) |

</intent-contract>

## Code Map

- `packages/shared/src/schemas/stats.ts` -- mẫu: `calendarDate`, `revenueQuerySchema`, `z.uuid().toLowerCase()`; `paging.ts`: `PAGING_FIELDS`, `checkJsonPageSize`, `Paginated`, `EXPORT_FORMATS`. `customers.ts`: `CustomerListItem`, `CustomerSort` (`'code:asc'`). `index.ts`: một dòng `export * from './schemas/x'`. Không sửa `stats.ts` (Story 6.5 đang sửa song song): schema mới ở file riêng.
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `customerWhere(user, extra)`, `creditedStaffId` (mẫu cho `customerOwnerId`). Đặt method mới ngay sau `customerWhere` (giảm va chạm với Story 6.5 cũng sửa file này).
- `apps/api/src/modules/customers/customer-status.ts` -- `customerStatusWhere(filter, now, warnDays)`; chỉ import, không sửa.
- `apps/api/src/modules/customers/customers.service.ts` -- private `ROW_SELECT`, `ADMIN_ROW_SELECT`, `toItem(row, now, warnDays)`, `EXPORT_COLUMNS`, `ADMIN_EXPORT_COLUMNS` (dòng 66–304); mẫu `list` (count + findMany trong `$transaction`) và `export` (snapshot id `take: EXPORT_MAX_ROWS + 1`, `assertWithinLimit`, `rowsInIdOrder` đọc lại trong `scope.customerWhere(user, { id: { in: chunk } })`). Chỉ thêm một khối `export { … as … }` (Design Notes), không đổi logic.
- `apps/api/src/common/time/vnTime.ts` -- `startOfVnDate`, `vnStartOfDayAfter`, `vnMonthRange(now)`. Khoảng tháng = `vnMonthRange(startOfVnDate(\`${month}-01\`))`.
- `apps/api/src/modules/stats/` -- `stats.module.ts` (thêm controller, provider, `imports: [SettingsModule]`), `stats.controller.ts` (mẫu guard `@UseGuards(JwtAdminGuard, RolesGuard)`, `@Res({ passthrough: true })`; không sửa), `revenue.service.ts` (`toSafeNumber`, mẫu `$queryRaw` + `PrismaService`), `dto/stats.dto.ts` (mẫu `createZodDto`; không sửa).
- `apps/api/src/modules/settings/settings.module.ts` -- `SettingsModule` không global, export `SettingsService`.
- `apps/api/src/modules/exports/export.service.ts` -- `ExportService.stream(res, { fileName, sheetName, columns, rowsIterator })`, `assertWithinLimit`, `rowsInIdOrder`. `test/support/export-stub.ts`: `exportStub()`.
- `apps/api/test/support/` -- `createTestApp({ clock })`, `FakeClock`, `createScopeActors` (`asAdmin()`, `asStaff(u)`), `sales-data.ts` `createCustomer(prisma, { ownerId, expiresAt, isTrial, locked, deletedAt, code })`, `client-sessions.ts` `setLicenseSettings(prisma, { warnDays })`, `xlsx.ts` `asBuffer`, `readXlsx`, `column`. Mẫu: `notifications-login-summary.e2e-spec.ts`, `stats-revenue.e2e-spec.ts`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `rows(method, path, { staffA, staffB, admin })`; nhóm stats ở cuối mảng (dòng ~646–671).
- `apps/api/package.json` -- script `test:vn-tz` liệt kê file chạy với giờ VN.
- `apps/admin/src/navigation.ts` -- `/expiry` "Lịch hết hạn" đã có (`adminOnly: false`); không sửa. `router.tsx` -- thêm `'/expiry': ExpiryPage` vào `PAGE_COMPONENTS`.
- `apps/admin/src/api/customers.ts` -- `CUSTOMERS_KEY`, `useCustomers(query)` (dùng cho danh sách theo ngày), `useCustomer(id)` (chi tiết, có `firstActivatedAt` cho `RenewModal`). `api/orders.ts` `useInvalidateOrders` tải lại mọi query `[CUSTOMERS_KEY]` sau gia hạn / xác nhận / hủy giao dịch.
- `apps/admin/src/pages/customers/renew-modal.tsx` -- `RenewModal({ customer: Pick<CustomerDetail,'id'|'code'|'fullName'|'firstActivatedAt'>, open, onClose })`, `RENEW_TITLE`; Modal QR nằm trong cùng fragment nên component phải còn mount sau `onClose`.
- `apps/admin/src/pages/customers/customers-page.tsx` -- mẫu cột (Mã, Họ tên / username, Gói, Hết hạn + `DaysLeftTag`, `StatusTag`, Người phụ trách chỉ ADMIN), `formatVnDate`, `EMPTY = '—'`, Table pagination `showTotal`.
- `apps/admin/src/components/` -- `staff-select.tsx` `StaffSelect({ me, label, value, onChange })` (chỉ ADMIN), `export-button.tsx` `ExportButton({ path, params })`, `status-tag.tsx`, `days-left-tag.tsx`, `customer-color.ts` (`CustomerColor`, private `SOON_DAYS = 7`: export ra để dùng chung).
- `apps/admin/src/components/login-summary-modal.tsx` -- `listPath(summary)` (đổi đích). Test: `login-summary-modal.test.tsx` mục "[Xem danh sách] (TCCN 4)" (dòng ~269–330), `summaryApi` mock.
- `apps/admin/src/layouts/admin-layout.test.tsx:172-190` -- dùng `/expiry` làm "trang giữ chỗ không gọi API": đổi sang `/trash` (vẫn là trang giữ chỗ, Story 7.1).
- `apps/admin/src/hooks/use-warn-days.ts` `useWarnDays()`, `hooks/use-me.ts` `useMe()`. `utils/vn-time.ts` `VN_TZ`, `vnDateString`, `formatVnDate`; `utils/api-error.ts` `apiErrorMessage`, `apiFieldErrors`.
- `apps/admin/src/test-utils.tsx` -- `renderApp(path, { me })`, `ADMIN_ME`, `STAFF_ME`, `mockApi`, `captureDownloads`, `apiError`. `customers-page.test.tsx:606` đã phủ "mở thẳng `/customers?status=EXPIRING_SOON` vẫn lọc".

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/stats-expiry.ts` (mới, + `stats-expiry.spec.ts`), `index.ts` -- `EXPIRY_RANGES`, `ExpiryRange`, `expiryRangeLabel(range, warnDays)`, `expiryCalendarQuerySchema`, `expiringQuerySchema`, kiểu `ExpiryCalendarDay`, `ExpiryCalendar`, `ExpiringList` (Design Notes). Spec: mọi lỗi 400 của Matrix, `month` hợp lệ biên (`1000-01`, `9999-12`), nhãn tab.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `customerOwnerId(user, staffId?: string): string | null`: ADMIN trả `staffId ?? null`, vai trò khác luôn `user.id`.
- [x] `apps/api/src/modules/customers/customers.service.ts` -- thêm khối export bí danh (Design Notes), không đổi gì khác.
- [x] `apps/api/src/modules/stats/expiry.service.ts` (mới, + `expiry.service.spec.ts`) -- `ExpiryService`: `calendar(query, user)`, `expiring(query, user)`, `exportExpiring(query, user, res)`; hàm thuần export để test: `expiringWhere(range, now, warnDays)`, `expiringOrderBy(range)`. Unit test: điều kiện từng range với `now` = 2026-12-10T03:00:00Z (mốc `lt` đúng 00:00 VN), thứ tự, tham số SQL lịch (`gte`/`lt` của tháng, `ownerId` theo vai trò), `count` `bigint` → `number`, cột và thứ tự dòng file (`exportStub`), ADMIN có cột Người phụ trách / STAFF không.
- [x] `apps/api/src/modules/stats/dto/expiry.dto.ts` (mới), `expiry.controller.ts` (mới), `stats.module.ts` -- `ExpiryCalendarQueryDto`, `ExpiringQueryDto`; `ExpiryController` `@Controller('admin/stats')` với `GET expiry-calendar`, `GET expiring` (`format === 'xlsx'` → `exportExpiring`); module: `imports: [ExportsModule, SettingsModule]`, thêm controller và provider. Cập nhật JSDoc của module.
- [x] `apps/api/package.json` -- thêm `src/modules/stats/expiry.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/stats-expiry-calendar.e2e-spec.ts` (mới) -- TCCN 1 của story nguyên dữ liệu (K1–K6, khách xóa mềm), bốn lượt gọi, `staffId` của B gửi `staffId=<A>`, `month=2026-13`, dòng Matrix ranh giới và tháng trống.
- [x] `apps/api/test/stats-expiring.e2e-spec.ts` (mới) -- TCCN 2 nguyên dữ liệu (FakeClock 2026-12-10T03:00:00Z, `warnDays` 2, H1–H10, khách của B): từng tab, so `warn`/`expired` với `counts` của `GET /customers` do A gọi, dạng `{ items, total, page, pageSize }`, khóa `owner` chỉ ADMIN, thứ tự, phân trang (`pageSize=2`), `range=abc` 400, ADMIN `staffId=<B>`.
- [x] `apps/api/test/stats-expiring-export.e2e-spec.ts` (mới) -- TCCN 4: A có 25 khách trong `30d` (+ khách của B): file `lich-het-han_<vnDate(now)>.xlsx`, 25 dòng cùng thứ tự với JSON (`pageSize=100`), file B không có mã khách A; `GET /customers?expiresFrom=<d>&expiresTo=<d>&format=xlsx` của A trả đúng khách của ngày đó.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- ba dòng: `GET /api/admin/stats/expiry-calendar?month=2026-12`, `GET /api/admin/stats/expiring?range=30d`, `GET /api/admin/stats/expiring?range=30d&format=xlsx`; staffA, staffB, admin đều 200 (số đúng theo vai trò ở các file e2e trên).
- [x] `apps/admin/src/api/expiry.ts` (mới) -- `fetchExpiryCalendar`, `useExpiryCalendar(query)`, `fetchExpiring`, `useExpiring(query)`; khóa dưới `CUSTOMERS_KEY` (Design Notes), `keepPreviousData`.
- [x] `apps/admin/src/components/customer-color.ts` -- export `SOON_DAYS`.
- [x] `apps/admin/src/pages/expiry/` (mới): `expiry-tabs.ts` (+ test: `EXPIRY_TABS`, `parseExpiryTab`), `expiry-day-color.ts` (+ test), `expiry-customer-table.tsx`, `expiry-renew-modal.tsx`, `expiry-calendar-view.tsx`, `expiry-page.tsx` (+ `expiry-page.test.tsx`); `apps/admin/src/router.tsx` -- trang theo Design Notes.
- [x] `apps/admin/src/components/login-summary-modal.tsx` (+ test) -- `listPath`: `expiringSoon > 0` → `/expiry?tab=warn`, ngược lại `/expiry?tab=expired`; sửa JSDoc. Test mục [Xem danh sách]: mock thêm `/stats/expiring`, kiểm heading "Lịch hết hạn", tab đang chọn, `range` gửi đi, hộp thoại đóng, không còn request `/customers?status=…`.
- [x] `apps/admin/src/layouts/admin-layout.test.tsx` -- trang giữ chỗ của test "Đổi mật khẩu" đổi từ `/expiry` sang `/trash`.

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 và `TZ=UTC`, when A, B, ADMIN, ADMIN `staffId=<B>` gọi `GET /api/admin/stats/expiry-calendar?month=2026-12`, then `days` lần lượt là `[{2026-12-05,1},{2026-12-15,2},{2026-12-31,1}]`, `[{2026-12-15,1}]`, `[{2026-12-05,1},{2026-12-15,3},{2026-12-31,1}]`, như của B; B gửi `staffId=<A>` vẫn nhận số của B; `month=2026-13` nhận 400 `VALIDATION_ERROR`.
- Given dữ liệu TCCN 2, when A gọi `GET /api/admin/stats/expiring?range=` `today`, `warn`, `7d`, `30d`, `expired`, then mã khách lần lượt là [H1], [H1,H3,H2] (theo hạn), [H1,H3,H2,H4], [H1,H3,H2,H4,H5], [H7,H8]; H6, H9, H10, khách của B không ở tab nào; `total` của `warn`, `expired` bằng `counts.EXPIRING_SOON`, `counts.EXPIRED` của `GET /customers` do A gọi; dòng có đủ khóa của `CustomerListItem`, không có `owner` với A, có `owner` với ADMIN.
- Given A mở `/expiry` (settings `warnDays` = 2, đồng hồ 10/12/2026), when xem tab, then có đúng các tab "Hôm nay", "Trong 2 ngày", "7 ngày", "30 ngày", "Đã hết hạn chưa gia hạn", "Lịch"; chọn từng tab gửi `GET /stats/expiring` với `range` tương ứng và URL thành `/expiry?tab=<range>`; mở thẳng `/expiry?tab=expired` chọn đúng tab đó; `/expiry?tab=abc` mở tab "Hôm nay".
- Given A ở tab Lịch với dữ liệu lịch tháng 12 có ngày 15/12 = 3, when bấm "Tháng sau" rồi "Tháng trước" rồi bấm ô 15/12, then các request lịch lần lượt có `month` `2026-12`, `2027-01`, `2026-12`; ô 15/12 hiện badge 3; bên dưới hiện danh sách gửi `GET /customers` với `expiresFrom=expiresTo=2026-12-15` và có 3 dòng; badge ngày đã qua màu đỏ, còn ≤ 2 ngày cam, ≤ 7 ngày vàng, > 7 ngày xanh lá.
- Given một dòng ở tab hoặc ở danh sách theo ngày, when bấm [Gia hạn], then Modal "Gia hạn" (`RenewModal`) của đúng khách mở (sau `GET /customers/:id`); gia hạn ngay thành công thì danh sách tab, lịch và danh sách theo ngày được tải lại; "Tạo đơn chờ thanh toán" vẫn mở Modal QR.
- Given ADMIN mở `/expiry`, when chọn nhân viên B trong ô "Nhân viên", then request tab / lịch gửi `staffId=<B>` và danh sách theo ngày gửi `ownerId=<B>`; A (STAFF) không có ô "Nhân viên".
- Given A có 25 khách trong tab 30 ngày, when bấm [Xuất Excel] ở tab đó, then request là `GET /stats/expiring?range=30d&format=xlsx` (không `page`, `pageSize`) và file `lich-het-han_<ngày VN>.xlsx` có 25 dòng cùng thứ tự với tab; ở chế độ Lịch đã chọn ngày, [Xuất Excel] của danh sách theo ngày gửi `GET /customers?expiresFrom=<d>&expiresTo=<d>&…&format=xlsx`.
- Given hộp thoại tóm tắt đang hiện, when bấm [Xem danh sách] với `expiringSoon` > 0 (lượt khác: `expiringSoon` = 0, `expired` > 0), then hộp thoại đóng và trang "Lịch hết hạn" mở ở tab "Trong 2 ngày" (lượt khác: "Đã hết hạn chưa gia hạn"); không có request `GET /customers?status=…`; mở thẳng `/customers?status=EXPIRING_SOON` vẫn lọc như Story 5.3.

## Implementation Notes

- Quyết định nhỏ (không đổi phạm vi): `EXPIRY_MONTH_MESSAGE` export từ shared để e2e và web dùng chung câu lỗi của `month`; `expiryCalendarQuerySchema` bỏ khóa `format` (lịch không xuất Excel). `ExpiryService.where` gom `customerOwnerId` + `expiringWhere` vào `customerWhere` cho cả JSON và file (snapshot), đọc lại theo lô vẫn qua `customerWhere(user, { id: { in } })`.
- Web: badge của lịch nhỏ (`fullscreen={false}`) đặt tuyệt đối ở góc trên bên phải ô ngày (ô chỉ cao một dòng chữ); chỉ vẽ khi số đã là của tháng đang xem (`calendar.data.month === month`), nên ô của tháng bên cạnh không có badge. Danh sách theo ngày và tab danh sách là component con có `key` (ngày / tab + nhân viên) để về trang 1. `ExpiryRenewModal` báo lỗi tải chi tiết bằng `message.error` rồi đóng; mở lại cùng khách sau một lần lỗi dùng lỗi đã cache (không tự tải lại).
- Test trang kiểm URL bằng một `LocationProbe` (`useLocation`) render cạnh `AppRoutes` trong `MemoryRouter` của chính file test. Test [Xem danh sách] thứ ba của Story 5.3 (mở từ danh sách khách đang mở) đổi thành mở từ `/expiry` đang mở rồi chuyển sang tab `warn`.
- Không thêm thư viện, migration, audit.
- Kiểm thử tự động: `pnpm lint`, `pnpm typecheck`, `pnpm test` (shared 760, admin 630, api 1437, vn-tz 173) xanh; `pnpm --filter api test:e2e` xanh (60 suite, 1199 test, gồm `stats-expiry-calendar`, `stats-expiring`, `stats-expiring-export`, `scope-matrix`). Kiểm thử thủ công (mở `/expiry`, gia hạn từ danh sách, đăng nhập lại để thấy hộp thoại mở đúng tab): chưa làm, người dùng làm sau.
- Sửa sau review (2026-12-13), thay cho hai ghi chú web ở trên:
  - Mỗi lần bấm [Gia hạn], `ExpiryRenewModal` được mount lại (`key` = số lần bấm), nên chi tiết khách được tải lại, kể cả sau một lần lỗi. Lỗi chỉ được báo khi không còn đang tải.
  - Lịch chỉ vẽ badge khi số không phải dữ liệu tạm của nhân viên hoặc tháng trước (`!isPlaceholderData`).
  - Ô của tháng bên cạnh bị khóa (`disabledDate`), vì không có badge.
  - Có thêm 2 test trang. Test "ô tháng sau" đổi thành kiểm ô bị khóa.
- Ghi chú cho ticket sau cùng epic (`tickets.py note`):
  - Story 6.2: thẻ Dashboard mở `/expiry?tab=warn|expired`; query của trang nằm dưới `CUSTOMERS_KEY`.
  - Story 6.6, 6.7: có `CustomerScopeService.customerOwnerId` cho SQL thô về khách.
  - Story 6.5 không được ghi chú vì đang build song song ở worktree khác.
- Va chạm khi gộp nhánh: `stats.module.ts` và `customer-scope.service.ts` (+ spec) chắc chắn va chạm với Story 6.5, vì cả hai cùng thêm vào. Cũng có thể va chạm ở `scope-matrix.e2e-spec.ts`, `apps/api/package.json` (`test:vn-tz`), `router.tsx`, `packages/shared/src/index.ts`. Đều chỉ là các dòng đăng ký: giữ cả hai bên.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 4 findings — high 0, medium 1, low 3, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `apps/admin/src/pages/expiry/expiry-renew-modal.tsx`, `expiry-page.tsx`: sau một lần `GET /customers/:id` lỗi (mạng, 500), bấm lại [Gia hạn] cùng khách chỉ hiện lại lỗi cũ rồi đóng. Lý do: component vẫn mount, cùng `customerId`, `retry: false`, `refetchOnWindowFocus: false`. Đã kiểm: đúng như mô tả.
    - Đã sửa: `RenewTarget.seq` tăng mỗi lần bấm và làm `key` của `ExpiryRenewModal`, nên component mount lại và tải lại chi tiết; `failed` thêm điều kiện `!customer.isFetching`.
    - Test mới "loads the customer again on the next [Gia hạn] after a failed load" (lần 1 trả 500, lần 2 mở Modal). Bỏ `key` thì test này đỏ.
  - `[low]` `[patch]` `apps/admin/src/pages/expiry/expiry-calendar-view.tsx`: ADMIN đổi nhân viên khi vẫn ở cùng tháng thì badge của nhân viên cũ vẫn hiện tới khi có số mới. Lý do: `keepPreviousData`, mà điều kiện chặn chỉ so `month`. Đã kiểm: đúng.
    - Đã sửa: thêm `!calendar.isPlaceholderData` vào điều kiện vẽ badge.
    - Test mới "shows no badge of the previous staff while the calendar of the new one loads" (phản hồi của nhân viên mới bị giữ lại). Bỏ điều kiện thì test này đỏ.
  - `[low]` `[reject]` `apps/admin/src/pages/expiry/expiry-calendar-view.tsx:129`: Ant `Calendar` luôn tô ô `value` là ô đang chọn. Vì vậy khi chưa chọn ngày, ô hôm nay (hoặc cùng số ngày ở tháng sau) vẫn được tô, mà bên dưới không có danh sách. Đúng, đây là hành vi sẵn có của antd. Lý do không sửa:
    - Ô được tô là mốc "hôm nay" / ngày tương ứng, không sai dữ liệu nào; bấm ô thì danh sách hiện như mong đợi.
    - Lịch nhỏ dùng style ô của picker, không có token riêng. Muốn bỏ phải tự vẽ ô (`fullCellRender`) hoặc thêm stylesheet, không phải sửa trực tiếp.
  - `[low]` `[patch]` `apps/admin/src/pages/expiry/expiry-calendar-view.tsx`: ô của tháng bên cạnh (đầu và cuối lưới) có khách nhưng không có badge, mà bấm vào vẫn ra danh sách, nên lệch với "ô có khách hiện badge". Đã kiểm: đúng.
    - Đã sửa: `disabledDate={(date) => !date.isSame(month, 'month')}` khóa ô của tháng khác; JSDoc cập nhật.
    - Test "ô tháng sau" đổi thành kiểm ô bị khóa, bấm vào không tải danh sách và không đổi tháng.

## Design Notes

**Shared (`schemas/stats-expiry.ts`)** -- chỉ import `zod`, `./paging`, `./customers` (type):

```ts
export const EXPIRY_RANGES = ['today', 'warn', '7d', '30d', 'expired'] as const;
export type ExpiryRange = (typeof EXPIRY_RANGES)[number];
// 'Hôm nay' | `Trong ${warnDays} ngày` | '7 ngày' | '30 ngày' | 'Đã hết hạn chưa gia hạn'
export function expiryRangeLabel(range: ExpiryRange, warnDays: number): string;
// month: /^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'Tháng không hợp lệ, cần dạng YYYY-MM.'; staffId: z.uuid().toLowerCase().optional()
export const expiryCalendarQuerySchema = z.object({ month, staffId });
export const expiringQuerySchema = z.object({ ...PAGING_FIELDS, range: z.enum(EXPIRY_RANGES), staffId }).superRefine(checkJsonPageSize);
export interface ExpiryCalendarDay { date: string /* YYYY-MM-DD giờ VN */; count: number }
export interface ExpiryCalendar { month: string; days: ExpiryCalendarDay[] } // chỉ ngày có khách, tăng dần
export type ExpiringList = Paginated<CustomerListItem>;
```
Năm 1000–9999: tránh mốc rơi vào năm 0 làm PostgreSQL lỗi 500 (phát hiện của Story 6.3).

**Dùng lại dòng danh sách khách** -- cuối khối helper của `customers.service.ts` (sau `ADMIN_EXPORT_COLUMNS`), một hunk duy nhất; không đổi tên hay logic:

```ts
/** Dòng và cột của danh sách khách, dùng lại ở `GET /stats/expiring` (Story 6.4). */
export {
  ROW_SELECT as CUSTOMER_ROW_SELECT,
  ADMIN_ROW_SELECT as CUSTOMER_ADMIN_ROW_SELECT,
  toItem as toCustomerListItem,
  EXPORT_COLUMNS as CUSTOMER_EXPORT_COLUMNS,
  ADMIN_EXPORT_COLUMNS as CUSTOMER_ADMIN_EXPORT_COLUMNS,
};
```
Chọn bí danh thay vì chuyển code sang file mới hay thêm method vào `CustomersService`: diff nhỏ nhất ở file nóng, logic thống kê nằm ở module `stats` (Decision 2026-12-10 của epic).

**`ExpiryService`** (`PrismaService`, `CustomerScopeService`, `SettingsService`, `ExportService`, `@Inject(CLOCK)`):
- `expiring`: `ownerId = scope.customerOwnerId(user, query.staffId)`; `where = scope.customerWhere(user, { AND: [ownerId ? { ownerId } : {}, expiringWhere(range, now, warnDays)] })`; `$transaction([count, findMany({ orderBy: expiringOrderBy(range), skip, take, select: isAdmin ? CUSTOMER_ADMIN_ROW_SELECT : CUSTOMER_ROW_SELECT })])`; dòng qua `toCustomerListItem(row, now, warnDays)`.
- `exportExpiring`: như `CustomersService.export` (snapshot id cùng `where`/`orderBy`, `take: EXPORT_MAX_ROWS + 1`, `assertWithinLimit`, `rowsInIdOrder` đọc lại trong phạm vi); `fileName: 'lich-het-han'`, `sheetName: 'Lịch hết hạn'`, cột `CUSTOMER_ADMIN_EXPORT_COLUMNS` (ADMIN) / `CUSTOMER_EXPORT_COLUMNS`.
- `expiringOrderBy`: `expired` → `[{ expiresAt: 'desc' }, { code: 'asc' }]`, còn lại `[{ expiresAt: 'asc' }, { code: 'asc' }]`.
- `calendar`:
```ts
const { gte, lt } = vnMonthRange(startOfVnDate(`${query.month}-01`));
const ownerId = this.scope.customerOwnerId(user, query.staffId);
this.prisma.$queryRaw<{ day: string; count: bigint }[]>`
  SELECT to_char((c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day, count(*) AS count
  FROM "Customer" c
  WHERE c."deletedAt" IS NULL AND c."expiresAt" >= ${gte} AND c."expiresAt" < ${lt}
    AND (${ownerId}::uuid IS NULL OR c."ownerId" = ${ownerId}::uuid)
  GROUP BY 1 ORDER BY 1`;
```
`to_char` trả chuỗi (tránh `date` bị đọc thành `Date` UTC).

**Web**:
- `api/expiry.ts`: khóa `[CUSTOMERS_KEY, 'expiry-calendar', query]` và `[CUSTOMERS_KEY, 'expiring', query]` để mọi thao tác ghi đơn / khách (gia hạn, xác nhận, hủy giao dịch, đặt hạn, khóa, xóa) đã tải lại `[CUSTOMERS_KEY]` cũng tải lại trang này, không sửa `api/orders.ts`. Gửi nguyên query (giá trị `undefined` bị bỏ), như `fetchRevenue`.
- `expiry-tabs.ts`: `EXPIRY_TABS = [...EXPIRY_RANGES, 'calendar']`, `CALENDAR_TAB = 'calendar'`, `parseExpiryTab(raw: string | null)` (lạ → `'today'`). File riêng vì quy tắc `react-refresh`.
- `expiry-day-color.ts`: `expiryDayColor(date: 'YYYY-MM-DD', today: 'YYYY-MM-DD', warnDays): CustomerColor` theo số ngày lịch `date − today`: < 0 `red`, ≤ `warnDays` `orange`, ≤ `SOON_DAYS` `gold`, còn lại `green` (Open question (b) của story: build chọn (a)). `today` = `vnDateString(new Date())`.
- `ExpiryPage` (`/expiry`): tiêu đề "Lịch hết hạn" hiện ngay (đồng bộ) + `ExportButton path="/stats/expiring" params={{ range, staffId }}` chỉ ở tab danh sách; `StaffSelect label="Nhân viên"` chỉ ADMIN; `Tabs` `activeKey = parseExpiryTab(searchParams.get('tab'))`, đổi tab → `setSearchParams({ tab })`; nhãn tab bằng `expiryRangeLabel(range, useWarnDays())` và "Lịch"; chỉ tab đang mở được render (chỉ gọi API của tab đó). Đổi tab / nhân viên → về trang 1.
- `ExpiryCustomerTable` (dùng cho tab và danh sách theo ngày): props `data`, `loading`, `page`, `pageSize`, `onPageChange`, `onRenew(id)`; cột Mã · Họ tên / username · Gói · Hết hạn (`formatVnDate` + `DaysLeftTag`) · Trạng thái (`StatusTag` + `isTrial`) · Người phụ trách (chỉ ADMIN) · Thao tác ([Gia hạn] `Button size="small"`, link "Xem" `/customers/:id`). Pagination `showSizeChanger`, `showTotal` "`N` khách"; rỗng: "Không có khách nào.".
- `ExpiryCalendarView({ staffId, onRenew })`: state `month` (`Dayjs` = `dayjs(vnDateString(now))`, giờ máy) và `selectedDate: string | null`; Ant `Calendar fullscreen={false}`, `headerRender` riêng: nút "Tháng trước" / "Tháng sau" (aria-label) và chữ "Tháng MM/YYYY"; đổi tháng → bỏ chọn ngày; `cellRender(date, info)` chỉ cho `info.type === 'date'`: `Badge count={n} color={expiryDayColor(...)}`; `onSelect(date, { source })` với `source === 'date'` → chọn ngày (và đổi tháng nếu ô thuộc tháng khác). Bên dưới khi có ngày: tiêu đề "Khách hết hạn ngày DD/MM/YYYY", `ExportButton path="/customers" params={{ expiresFrom: d, expiresTo: d, ownerId: staffId, sort: 'code:asc' }}`, `ExpiryCustomerTable` từ `useCustomers({ expiresFrom: d, expiresTo: d, ownerId: staffId, sort: 'code:asc', page, pageSize })`.
- `ExpiryRenewModal({ customerId, open, onClose })`: `useCustomer(customerId)`; lỗi → `message.error(apiErrorMessage)` rồi `onClose`; có dữ liệu → `<RenewModal customer={data} open={open} onClose={onClose} />`. Trang giữ state `{ id, open }`: đóng chỉ đặt `open: false`, không unmount (Modal QR của "Tạo đơn chờ thanh toán" nằm trong `RenewModal`).
- Test trang: `vi.useFakeTimers({ toFake: ['Date'] })`, `vi.setSystemTime('2026-12-10T03:00:00Z')`; ô lịch tìm bằng `td[title="2026-12-15"]`; `jsdom` không vẽ gì khác cần chờ.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh.
- `pnpm --filter api test:e2e` (Docker `postgres-test`, DB mặc định `license_test`) -- expected: xanh, gồm `stats-expiry-calendar`, `stats-expiring`, `stats-expiring-export`, `scope-matrix`. Một file chỉ timeout khi máy bận thì chạy riêng file đó lại trước khi coi là lỗi.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh. Chỉ lỗi `Test timed out` hoặc `findBy*` timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: mở `/expiry` bằng một nhân viên có khách sắp hết hạn, xem lịch tháng, bấm một ngày, gia hạn một khách từ danh sách; đăng nhập lại để thấy hộp thoại mở đúng tab. Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm trang và API Lịch hết hạn (FR-105).
  - `GET /api/admin/stats/expiry-calendar?month=YYYY-MM[&staffId]`: SQL thô có tham số, đếm khách hết hạn theo ngày VN. Không tính khách đã xóa mềm, có tính khách bị khóa.
  - `GET /api/admin/stats/expiring?range=today|warn|7d|30d|expired[&staffId&page&pageSize&format=xlsx]`: dòng như danh sách khách. `warn` và `expired` dùng đúng điều kiện của bộ lọc danh sách khách. File `lich-het-han` không phân trang, cùng thứ tự.
  - Phạm vi lọc qua `CustomerScopeService.customerWhere` và `customerOwnerId` (mới): STAFF chỉ thấy khách của mình, `staffId` bị bỏ qua.
  - Trang `/expiry` có sáu tab, tab đang mở ghi trên URL. Tab Lịch là lịch tháng có badge màu theo số ngày còn lại; bấm ô thì hiện danh sách của ngày qua `GET /customers?expiresFrom&expiresTo`.
  - Mỗi dòng có [Gia hạn] mở `RenewModal`; ADMIN có ô Nhân viên; có nút [Xuất Excel].
  - Hộp thoại tóm tắt khi đăng nhập giờ mở `/expiry?tab=warn` hoặc `/expiry?tab=expired`.
- **File đổi:**
  - `packages/shared/src/schemas/stats-expiry.ts` (mới, + spec), `index.ts`: tab, nhãn, schema query, kiểu phản hồi.
  - `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `customerOwnerId`.
  - `apps/api/src/modules/customers/customers.service.ts`: export bí danh dòng / cột danh sách khách (không đổi logic).
  - `apps/api/src/modules/stats/{expiry.service.ts,expiry.service.spec.ts,expiry.controller.ts,dto/expiry.dto.ts}` (mới), `stats.module.ts`: route, service, `SettingsModule`.
  - `apps/api/package.json`: `test:vn-tz` gồm `expiry.service.spec.ts`.
  - `apps/api/test/stats-expiry-calendar.e2e-spec.ts`, `stats-expiring.e2e-spec.ts`, `stats-expiring-export.e2e-spec.ts` (mới); `scope-matrix.e2e-spec.ts`: 3 dòng.
  - `apps/admin/src/api/expiry.ts` (mới); `pages/expiry/*` (mới, + test); `router.tsx`; `components/customer-color.ts` (export `SOON_DAYS`).
  - `components/login-summary-modal.tsx` (+ test): đổi đích nút. `layouts/admin-layout.test.tsx`: trang giữ chỗ đổi sang `/trash`.
  - Notes của Story 6.2, 6.6, 6.7 (`tickets.py note`).
- **Review (quick, 1 lượt):** 4 phát hiện.
  - 3 đã sửa (1 `medium`, 2 `low`):
    - [Gia hạn] sau một lần tải chi tiết lỗi giờ tải lại.
    - Lịch không còn hiện badge của nhân viên cũ trong lúc tải.
    - Ô của tháng bên cạnh bị khóa.
  - 0 hoãn.
  - 1 bị loại (`low`): Ant `Calendar` luôn tô ô `value` dù chưa chọn ngày. Đây là hành vi sẵn có của antd, không sai dữ liệu; muốn bỏ phải tự vẽ ô hoặc thêm stylesheet.
- **Đề xuất review tiếp:** `false` (lượt đầu, đã sửa: high 0, medium 1, low 2).
- **Kiểm thử (sau patch):**
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 760, api 1437, admin 632, vn-tz 173, đều xanh.
  - `pnpm --filter api test:e2e` (DB `license_test`): 60 suite, 1199 test xanh.
  - Đã kiểm hai test mới: bỏ phần sửa tương ứng thì test đỏ.
  - Matrix: mọi dòng có test và đã chạy.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công chưa làm, chờ người dùng. Vị trí badge trên lịch nhỏ chưa ai xem trên trình duyệt (jsdom không vẽ).
  - Va chạm khi gộp với Story 6.5 ở `stats.module.ts` và `customer-scope.service.ts` (+ spec). Có thể va chạm ở `scope-matrix.e2e-spec.ts`, `apps/api/package.json`, `router.tsx`, `packages/shared/src/index.ts`. Đều chỉ cần giữ cả hai bên.
  - Lịch không xuất Excel: story chỉ yêu cầu xuất danh sách, khác ràng buộc C6 chung của epic.
