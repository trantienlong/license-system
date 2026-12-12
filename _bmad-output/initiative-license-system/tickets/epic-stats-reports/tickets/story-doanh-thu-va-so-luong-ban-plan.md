---
title: 'Story 6.3: Doanh thu và số lượng bán'
type: feature
ticket: '3'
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
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-doanh-thu-va-so-luong-ban.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có API và trang Doanh thu: Admin và nhân viên không xem được số đơn, khách mới, lượt gia hạn, tổng gốc, giảm giá, thực thu theo ngày / tháng / năm giờ VN, theo gói, theo người được tính doanh số (FR-104, FR-107). Các story thống kê sau (6.2, 6.4–6.8) cần module `stats`, `DateRangeFilter` và ô chọn nhân viên dùng chung.

**Approach:** Module API `stats` với `GET /api/admin/stats/revenue` (SQL thô có tham số theo architecture mục 10, lọc `o."creditedToId"`, điền đủ mọi kỳ, `format=xlsx` qua `ExportService`). Web có `DateRangeFilter` dùng chung và trang `/stats/revenue` gồm thẻ tổng, biểu đồ cột chồng Recharts theo gói, bảng và nút Xuất Excel.

## Boundaries & Constraints

**Always:**
- Chỉ tính đơn `COMPLETED` có `paidAt` trong `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))`. Nhóm kỳ theo giờ VN bằng `date_trunc(<groupBy là tham số>, o."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')`. Không lọc `deletedAt` của khách hay gói, nên đơn của khách đã xóa mềm vẫn được tính. Không join `"Customer"`, để số khớp `StaffService.stats`.
- Người được tính doanh số: STAFF luôn lọc `creditedToId = user.id` (`staffId` bị bỏ qua, không lỗi). ADMIN dùng `staffId` tùy chọn; không có `staffId` thì tính mọi đơn, kể cả đơn có `creditedToId` null. Quyết định theo vai trò nằm ở `CustomerScopeService.creditedStaffId(user, staffId)`, fail closed: vai trò khác ADMIN luôn là chính mình.
- Phản hồi chỉ có số tổng hợp, không có id hay tên khách, không có id đơn. Tiền là `Int` VND. `count`/`sum` (`bigint`) đổi bằng `Number` kèm kiểm `Number.isSafeInteger`; không an toàn thì ném lỗi, không làm tròn.
- Dùng `$queryRaw` tagged template, không nối chuỗi, không dùng `$queryRawUnsafe`.
- Mỗi kỳ trong `[from, to]` có đúng một dòng, sắp tăng dần; kỳ không có đơn có mọi số bằng 0. Tổng bằng Σ các dòng.
- Test chạy đúng với `TZ=UTC`. Ghim chính xác phiên bản `recharts` và thêm dòng bảng phiên bản.

**Never:**
- Không thêm migration (đã có index `[creditedToId, paidAt]`). Không đổi `StaffService.stats` hay cách Story 2.9 chốt `creditedToId`, `paidAt`. Không ghi audit (endpoint chỉ đọc).
- Không làm Dashboard (6.2), Lịch hết hạn (6.4), Sử dụng / Đăng nhập / Theo tài khoản (6.5–6.7), Hoa hồng hay bảng theo nhân viên (6.8). Không thêm route danh sách tài khoản admin cho ô Nhân viên: Open question của story, build chọn (a).
- Không đổi `path` trong `navigation.ts`. Không gọi axios trong component. Không chạm `.claude/worktrees/`. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Ranh giới 00:00 VN | Đ1 trả 16:30Z ngày 09/12, Đ2 trả 17:30Z ngày 09/12; `from=2026-12-09&to=2026-12-10&groupBy=day` | Đ1 nằm ở dòng `2026-12-09`, Đ2 ở dòng `2026-12-10`; đơn `VOIDED`, `PENDING`, `CANCELLED` không được tính | — |
| Kỳ trống | `groupBy=day`, 29/12/2026–02/01/2027 | 5 dòng, ngày không có đơn có mọi số bằng 0 | — |
| STAFF gửi `staffId` | A gọi kèm `staffId=<B>` | Số của A | Không lỗi |
| `planId` không tồn tại | UUID hợp lệ không có gói nào | 200, đủ dòng, mọi số bằng 0 | — |
| `from` > `to` | `from=2026-12-10&to=2026-12-09` | — | 400 `VALIDATION_ERROR`, field `to` |
| Tham số sai | `groupBy=week`; thiếu `from`; `staffId=abc`; `format=csv` | — | 400 `VALIDATION_ERROR` |
| Khoảng quá dài | Số kỳ > `STATS_MAX_PERIODS` (5.000), ví dụ `from=1000-01-01&to=9999-12-31&groupBy=day` | — | 400 `VALIDATION_ERROR`, field `to` |
| Chưa đăng nhập | Không có token | — | 401 |
| Xuất Excel | Cùng tham số + `format=xlsx` | File `doanh-thu_<vnDate(now)>.xlsx`: mỗi kỳ một dòng, dòng "Tổng" ở cuối | Lỗi tham số: 400 như JSON |

</intent-contract>

## Code Map

- `apps/api/src/app.module.ts` -- `imports`: đăng ký `StatsModule`. Prefix `api` ở `app.setup.ts`; route admin là `@Controller('admin/…')`.
- `apps/api/src/modules/orders/orders.controller.ts`, `orders/dto/order.dto.ts`, `orders/orders.module.ts` -- mẫu cần theo:
  - Controller: `@UseGuards(JwtAdminGuard, RolesGuard)`. Không gắn `@Roles` thì mọi người đã đăng nhập đều qua.
  - DTO: `class X extends createZodDto(schema)`.
  - Một handler phục vụ cả JSON lẫn file: `@Res({ passthrough: true }) res` rồi `query.format === 'xlsx' ? export… : …`.
  - Module: `imports: [ExportsModule]`.
- `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `ScopeUser`, `customerWhere`. Thêm `creditedStaffId` vào đây.
- `apps/api/src/common/time/vnTime.ts` -- `startOfVnDate(date)`, `vnStartOfDayAfter(d, days)`, `vnMonthRange(now)`, `vnDate`. `common/time/clock.ts` -- `CLOCK`, `Clock`.
- `apps/api/src/modules/staff/staff.service.ts` (khoảng dòng 455–492) -- `stats()`: `order.groupBy` theo `creditedToId`, `status COMPLETED`, `paidAt: vnMonthRange(now)`, không join khách. Đây là số phải khớp. Chỉ đọc, không sửa.
- `apps/api/src/modules/exports/export.service.ts` -- `ExportService.stream(res, { fileName, sheetName, columns, rowsIterator })`, `ExportColumn<T>` (`type`: `text`/`int`/`money`), `ExportsModule`. `test/support/export-stub.ts` có `exportStub()` → `{ exports, captured }`.
- `apps/api/prisma/schema.prisma` -- bảng `"Order"`:
  - `type`: `NEW` | `RENEWAL`; `status`: `COMPLETED` …
  - `listPrice`, `discountAmount`: Int; `amountReceived`: `Int?`; `paidAt`
  - `planId`, `creditedToId`: uuid nullable
  - Bảng `"Plan"` có `name`, `deletedAt`. Cột camelCase có ngoặc kép, không có `@@map`.
- `apps/api/src/prisma/prisma.service.ts` -- `PrismaService`. Ví dụ `$queryRaw` có kiểu: `customers.service.ts:482`.
- `packages/shared/src/schemas/orders.ts:333-358` -- mẫu cần theo:
  - `calendarDate` (`isCalendarDate` import từ `./audit-logs`)
  - `z.uuid().toLowerCase()`
  - `.refine(from <= to, { path: ['to'], error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.' })`
- `packages/shared/src/schemas/paging.ts` -- `EXPORT_FORMATS`. `src/index.ts` export theo dạng `export * from './schemas/x'`. `src/money.ts` -- `formatVnd`.
- `apps/api/test/support/` -- `createTestApp({ clock })`, `FakeClock`, `createScopeActors(app)` → `{ admin, staffA, staffB, asAdmin(), asStaff(u) }`.
  - `sales-data.ts`: `createCustomer`, `createPlan({ deletedAt? })`, `createOrder(prisma, { status, type, listPrice, discountAmount, amountReceived, paidAt, planId, creditedToId, … })`
  - `xlsx.ts`: `asBuffer`, `readXlsx`, `column`
  - Mẫu ranh giới tháng: `staff.e2e-spec.ts:430-480`.
- `apps/api/test/scope-matrix.e2e-spec.ts` -- `rows(method, path, { staffA, staffB, admin })`. Chỉ phần trước `?` được thay `:name`; query giữ nguyên.
- `apps/api/package.json` -- script `test:vn-tz` chỉ chạy các file được liệt kê.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS`: thêm `'/stats/revenue'`. `navigation.ts` đã có trang này (`adminOnly: false`).
- `apps/admin/src/utils/vn-time.ts` -- `VN_TZ`, `vnDay`, `vnDateString`. Plugin `utc`/`timezone` đã bật. `dayjs()` vẫn theo giờ máy, nên dùng `dayjs().tz(VN_TZ)`.
- `apps/admin/src/api/orders.ts` -- mẫu hook `useQuery({ queryKey: [KEY, 'list', query], queryFn, placeholderData: keepPreviousData })` gọi `http.get(path, { params })`.
- `apps/admin/src/components/` -- dùng lại:
  - `staff-select.tsx`: `StaffSelect({ me, label, value, onChange })`, chỉ ADMIN; tùy chọn là chính mình cộng `GET /staff`.
  - `export-button.tsx`: `ExportButton({ path, params })`.
  - `money.tsx`: `Money`.
- `apps/admin/src/api/plans.ts` -- `usePlans()`. `apps/admin/src/hooks/use-me.ts` -- `useMe()`, dùng `me?.role === AdminRole.ADMIN`.
- `apps/admin/src/pages/orders/orders-page.tsx` (+ test) -- mẫu khung trang:
  - `Flex` gồm `Title level={3}` và nút; thanh lọc `Flex wrap gap={12}`; `Alert` lỗi, `Skeleton` khi `isPending`.
  - Ô chọn gói `aria-label="Gói"`.
  - Test có `choose`, `pickRange`, `lastListParams`.
- `apps/admin/src/test-utils.tsx` -- `renderApp(path, { me })`, `ADMIN_ME`/`STAFF_ME`, `mockApi`, `captureDownloads`. `setup-tests.ts` đã stub `ResizeObserver` (không bao giờ gọi callback), nên biểu đồ không vẽ trong jsdom.
- `apps/admin/src/layouts/admin-layout.test.tsx:155` -- render `/stats/revenue` không có `mockApi` và kiểm heading "Doanh thu" ngay. Trang phải hiện tiêu đề đồng bộ.
- `docs/planning/architecture.md` mục 3 -- bảng phiên bản.

## Tasks & Acceptance

**Execution:**
- [x] `apps/admin/package.json`, `pnpm-lock.yaml` -- cài `recharts` bản ổn định mới nhất với `--save-exact`. Nếu peer dependency bắt buộc (ví dụ `react-is`) chưa có thì ghim cùng bản React 19.3.1. -- architecture mục 3.
- [x] `docs/planning/architecture.md` -- thêm dòng bảng phiên bản `recharts (Story 6.3)`, kèm peer nếu có.
- [x] `packages/shared/src/schemas/stats.ts` (mới), `index.ts`, `stats.spec.ts` -- xem Design Notes. Gồm:
  - `STATS_GROUP_BY`, `StatsGroupBy`, `STATS_MAX_PERIODS = 5000`
  - `revenueQuerySchema`: `from`, `to` bắt buộc; `groupBy` mặc định `day`; `planId`, `staffId` tùy chọn; `format`; refine `from <= to` ở `to`; refine số kỳ ≤ giới hạn ở `to`, đếm bằng số học
  - `statsPeriods(from, to, groupBy)`, `formatStatsPeriod(period, groupBy)`, `REVENUE_NO_PLAN_LABEL = 'Tự nhập'`
  - Kiểu phản hồi
  - Spec: kỳ qua năm nhuận và qua năm mới, nhãn kỳ, mọi lỗi 400 của Matrix.
- [x] `apps/api/src/common/scope/customer-scope.service.ts` (+ spec) -- `creditedStaffId(user, staffId?: string): string | null`: ADMIN trả `staffId ?? null`, vai trò khác luôn trả `user.id`. -- Một chỗ quyết định cho 6.2 và 6.8.
- [x] `apps/api/src/modules/stats/{stats.module.ts,stats.controller.ts,revenue.service.ts,revenue.service.spec.ts,dto/stats.dto.ts}` (mới), `app.module.ts` -- `GET admin/stats/revenue` (mọi vai trò đã đăng nhập), `RevenueQueryDto`, `RevenueService.revenue(query, user): Promise<RevenueStats>` (public, để Story 6.2 dùng lại), `exportRevenue(query, user, res)`. Unit test:
  - Tham số SQL (`gte`/`lt` với `TZ=UTC`, `staffId` theo vai trò)
  - Điền kỳ trống, gộp theo gói
  - `bigint` không an toàn thì ném lỗi
  - Cột và dòng tổng của file (`exportStub`)
- [x] `apps/api/package.json` -- thêm `src/modules/stats/revenue.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/stats-revenue.e2e-spec.ts` (mới) -- TCCN 1, 2, 3, 4, 7 của story, các dòng của I/O Matrix, và kiểm tra thêm cho risk high (Acceptance cuối). Chuyển K sang B bằng `POST /customers/transfer-owner`. Tạo đơn bằng `createOrder` với `creditedToId` đặt rõ: cách chốt thuộc Story 2.9.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm `GET /api/admin/stats/revenue?from=2026-12-01&to=2026-12-31` và cùng đường dẫn có `&format=xlsx`: staffA, staffB, admin đều 200.
- [x] `apps/admin/src/utils/date-range-presets.ts` (+ test) -- `DateRangePreset`, `DATE_RANGE_PRESET_LABELS`, `presetRange(preset, now = new Date())`, `defaultDateRange(now)` (mặc định "Tháng này"). Tính theo ngày VN. Để file riêng vì quy tắc `react-refresh`.
- [x] `apps/admin/src/components/date-range-filter.tsx` (+ test) -- `DateRangeFilter({ value, onChange })` (Design Notes). Test với `vi.useFakeTimers({ toFake: ['Date'] })` và `vi.setSystemTime('2026-12-09T17:30:00Z')` cho sáu mốc của TCCN 5.
- [x] `apps/admin/src/api/stats.ts` -- `fetchRevenue(query)`, `useRevenue(query)` (`STATS_KEY = 'stats'`, key `[STATS_KEY, 'revenue', query]`, `keepPreviousData`).
- [x] `apps/admin/src/pages/stats/revenue-page.tsx`, `revenue-chart.tsx` (+ `revenue-page.test.tsx`), `router.tsx` -- trang theo Design Notes. Test:
  - Tham số gửi đi khi đổi từng bộ lọc
  - ADMIN có ô Nhân viên, STAFF không
  - Skeleton khi đang tải; sáu thẻ, bảng, `formatVnd`
  - `ExportButton` gửi đúng tham số cộng `format=xlsx`

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 của story và `TZ=UTC`, when ADMIN gọi `GET /api/admin/stats/revenue?from=2026-12-09&to=2026-12-10&groupBy=day`, then dòng `2026-12-09` là {1 đơn, 1 khách mới, 0 gia hạn, gốc 550.000, giảm 50.000, thực thu 500.000}; dòng `2026-12-10` là {1, 0, 1, 300.000, 0, 300.000}; tổng là {2, 1, 1, 850.000, 50.000, 800.000}.
- Given Đ6 (23:30 VN ngày 31/12/2026) và Đ7 (00:30 VN ngày 01/01/2027), when gọi `groupBy=month` (12/2026–01/2027), `groupBy=year` (2026–2027) và `groupBy=day` (29/12–02/01), then Đ6 thuộc `2026-12` và `2026`; Đ7 thuộc `2027-01` và `2027`; lượt theo ngày có 5 dòng.
- Given dữ liệu TCCN 3 (K chuyển từ A sang B; Đ12 thuộc khách đã xóa mềm), when gọi `groupBy=month` cho tháng 12/2026, then:
  - A nhận thực thu 1.000.000, cả khi gửi `staffId=<B>`; B nhận 2.000.000.
  - ADMIN nhận 3.100.000 khi không lọc, 1.000.000 với `staffId=<A>`, 500.000 với gói "1 tháng".
  - Phản hồi không có khóa nào chứa id hay tên khách, id đơn.
- Given trình duyệt ở UTC và giờ hiện tại 2026-12-09T17:30:00Z, when chọn lần lượt Hôm nay, 7 ngày, Tháng này, Tháng trước, Năm nay, rồi Tùy chọn (05/12–08/12/2026), then `from`–`to` lần lượt là:
  - `2026-12-10`–`2026-12-10`
  - `2026-12-04`–`2026-12-10`
  - `2026-12-01`–`2026-12-10`
  - `2026-11-01`–`2026-11-30`
  - `2026-01-01`–`2026-12-10`
  - `2026-12-05`–`2026-12-08`

  Mặc định khi mở trang là "Tháng này".
- Given ADMIN và nhân viên A mở `/stats/revenue`, when đổi Nhóm theo sang Tháng và chọn gói "1 tháng", then:
  - Request gửi đúng `from`, `to`, `groupBy`, `planId` (và `staffId` khi ADMIN chọn).
  - Trang có thanh lọc, sáu thẻ, biểu đồ, bảng mỗi kỳ một dòng, tiền định dạng bằng `formatVnd`.
  - A không có ô Nhân viên; khi đang tải thì hiện Skeleton.
- Given dữ liệu TCCN 1, when ADMIN tải `…&groupBy=day&format=xlsx`, then:
  - File tên `doanh-thu_<vnDate(now)>.xlsx`, cột Kỳ, Số đơn, Khách mới, Lượt gia hạn, Tổng gốc, Giảm giá, Thực thu.
  - Có 2 dòng kỳ và dòng "Tổng"; số trùng với JSON cùng tham số; cột tiền định dạng `#,##0`.
  - File A xuất chỉ có số của A.
- Given dữ liệu TCCN 3 cộng vài đơn ngẫu nhiên trong tháng hiện tại của `FakeClock`, when ADMIN so `GET /stats/revenue?staffId=<X>&groupBy=month` (khoảng = tháng hiện tại giờ VN) với `GET /staff`, then thực thu và số đơn của từng nhân viên X bằng `monthRevenue` và `monthOrderCount`.

## Implementation Notes

- Thư viện: `recharts` 3.11.3 (bản ổn định mới nhất) và `react-is` 19.3.1 (peer bắt buộc của recharts, ghim trùng React) vào `apps/admin`, `--save-exact`; thêm một dòng vào bảng phiên bản ở `architecture.md` mục 3.
- Open question ô Nhân viên: build chọn (a), dùng lại `StaffSelect` (chính Admin đang đăng nhập + `GET /staff`, chỉ STAFF chưa xóa, tối đa 100). Thiếu sót để PO / PM xử lý: không chọn được Admin khác và nhân viên đã xóa (đơn tính doanh số cho họ vẫn nằm trong số "không lọc" của ADMIN).
- Shared: thêm `STATS_GROUP_BY_LABELS` (nhãn Ngày / Tháng / Năm cho Segmented), `statsPeriodCount` (đếm kỳ bằng số học, dùng cho refine giới hạn), `STATS_RANGE_ORDER_MESSAGE`, `STATS_RANGE_TOO_LONG_MESSAGE`. `statsPeriods` ném `RangeError` khi ngày sai hoặc quá `STATS_MAX_PERIODS` kỳ.
- API: `buildRevenueStats` (hàm thuần, export để unit test) gộp các nhóm (kỳ, gói) của SQL; kỳ nằm ngoài `[from, to]` thì ném lỗi thay vì bỏ qua (không xảy ra vì SQL đã lọc). `toSafeNumber` kiểm cả từng nhóm lẫn mọi phép cộng dồn.
- Web: `fetchRevenue` không parse query bằng schema ở client (khác `fetchOrders`): khoảng quá 5.000 kỳ để server trả 400, trang hiện câu của trường lỗi đầu tiên (`apiFieldErrors`) thay vì lỗi hệ thống của ZodError. Thẻ số đếm nhóm nghìn bằng dấu chấm; trục Y và tooltip của biểu đồ hiện tiền bằng `formatVnd` (trục chỉ có mốc số nguyên); dữ liệu và series của biểu đồ dựng ở `revenue-chart-data.ts` (hàm thuần, có test).
- Kiểm tra thêm (risk high): `stats-revenue.e2e-spec.ts` thêm 40 đơn "ngẫu nhiên" (PRNG có hạt giống, lặp lại được: trạng thái, loại, gói, người được tính doanh số kể cả null, khách kể cả khách đã xóa mềm; 4 đơn sát hai mốc 00:00 VN đầu và cuối tháng) vào dữ liệu TCCN 3, rồi so `GET /stats/revenue?staffId=<X>&groupBy=month` (tháng 12/2026 theo `FakeClock`) với `GET /staff`: thực thu và số đơn của A và B bằng đúng `monthRevenue`, `monthOrderCount`; tổng không lọc của ADMIN bằng `prisma.order.aggregate` trên cùng khoảng. Kết quả: khớp.
- Phát hiện ngoài phạm vi (không sửa): `from=0001-01-01` qua `isCalendarDate` nhưng mốc `gte` rơi vào năm 0 mà PostgreSQL không nhận, nên 500 `INTERNAL_ERROR`; `GET /orders?dateField=paidAt&from=0001-01-01&to=0001-01-02` đã lỗi y như vậy từ trước. Nên chặn năm tối thiểu ở `isCalendarDate` hoặc các schema ngày (PO / PM quyết).
- Phát hiện của review tiếp (không sửa, PO / PM quyết): ô "Gói" dùng `GET /plans` nên thiếu gói đã xóa mềm (cả ADMIN) và gói ngừng bán (STAFF), dù doanh thu của chúng vẫn hiện trên biểu đồ; trang Đơn hàng cũng vậy. `DateRangeFilter` không tự tính lại khoảng khi trang để mở qua 00:00 giờ VN.
- Kiểm thử thủ công (mở trang Doanh thu bằng ADMIN và một nhân viên, đổi từng mốc và cách nhóm, xem biểu đồ, mở file Excel): chưa làm, chờ người dùng.
- Ghi chú cho ticket sau cùng epic (`tickets.py note`): đã thêm một dòng vào Notes của Story 6.2, 6.5, 6.6, 6.8 về `RevenueService.revenue`, `CustomerScopeService.creditedStaffId`, `StatsModule`, `DateRangeFilter` / `defaultDateRange` và các hàm kỳ ở `packages/shared/src/schemas/stats.ts`.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 4 findings — high 0, medium 2, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `apps/admin/src/pages/stats/revenue-chart.tsx`: nhãn trục Y làm tròn một chữ số thập phân (`compactVnd`, `toFixed(1)`), nên mốc 1.250.000 hiện "1,3 tr", 1.050.000 hiện "1,1 tr"; trái AGENTS.md quy tắc 6 (hiển thị tiền bằng `formatVnd`) — đã sửa: trục Y dùng `formatVnd`, `allowDecimals={false}` (mốc nguyên), rộng 120; bỏ `compactVnd`/`oneDecimal`.
  - `[medium]` `[patch]` `apps/admin/src/pages/stats/revenue-page.test.tsx`: không test nào phủ biểu đồ cột chồng của TCCN 6 (chỉ kiểm có `.recharts-responsive-container`; `ResizeObserver` stub nên jsdom không vẽ) — đã sửa: tách `revenueChartSeries` / `revenueChartData` sang `revenue-chart-data.ts` (hàm thuần) và thêm `revenue-chart-data.test.ts` (mỗi gói một series chung `stackId`, "Tự nhập" cho `planId` null, giá trị theo kỳ, mỗi cột cộng bằng thực thu kỳ).
  - `[low]` `[reject]` `packages/shared/src/schemas/stats.ts` refine `from <= to`: ngày sai dạng (ví dụ `from=2026-1-5`) sinh thêm lỗi giả ở `to` (đã thử: hai issue `from` và `to`) — chỉ người gọi API trực tiếp gặp (web luôn gửi `YYYY-MM-DD`, lỗi đúng ở `from` vẫn có), cùng hành vi với `orderListQuerySchema`; sửa cần thêm điều kiện chặn vào refine.
  - `[low]` `[reject]` `apps/api/src/modules/stats/revenue.service.ts` + `isCalendarDate`: `from=0001-01-01` qua validation nhưng mốc rơi vào năm 0, PostgreSQL từ chối, trả 500 — đầu vào vô lý, không ai gặp khi dùng thường; lỗi có sẵn ở `GET /orders?dateField=paidAt`; sửa cần chặn năm tối thiểu cho mọi schema ngày (đã ghi ở Implementation Notes cho PO / PM).

### 2026-12-13 — Review pass (follow-up)
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` `apps/admin/src/pages/stats/revenue-page.tsx` ô "Gói": tùy chọn lấy từ `usePlans()` (`GET /plans` bỏ gói đã xóa mềm, STAFF chỉ nhận gói đang bán), nên không lọc được gói đã xóa hay ngừng bán dù SQL và biểu đồ vẫn có doanh thu của chúng — đúng (`plans.service.ts` `listWhere`). Không đáng sửa: doanh thu từng gói đó vẫn xem được trên biểu đồ cột chồng (chú thích, tooltip); lọc theo gói đã ngừng bán không phải việc hằng ngày; trang Đơn hàng có cùng giới hạn. Sửa không phải chỉnh trực tiếp: phải gộp tùy chọn từ `revenue.data.plans` và giữ nhãn gói đang chọn khi khoảng đổi (thêm state). Đã ghi ở Implementation Notes cho PO / PM.
  - `[low]` `[reject]` `apps/api/src/modules/stats/revenue.service.ts` + `isCalendarDate`: `from=0001-01-01` (hoặc `0000-01-01`) qua validation, mốc `gte` rơi vào năm 0, PostgreSQL từ chối, trả 500 — carried: cùng vị trí, cùng nhận định với dòng của lượt trước; code vẫn như mô tả (đã ghi cho PO / PM ở Implementation Notes).
  - `[low]` `[reject]` `apps/admin/src/components/date-range-filter.tsx`, `revenue-page.tsx`: khoảng của mốc chỉ tính lúc mở trang (`useState(() => defaultDateRange())`) hoặc lúc đổi mốc. Vì vậy trang để mở qua 00:00 giờ VN vẫn giữ `to` của hôm qua, và bấm lại mốc đang chọn không tính lại (`Segmented` không phát `onChange` cho mục đã chọn) — đúng. Không đáng sửa: phải để trang mở qua nửa đêm mới gặp; tải lại hoặc rời trang rồi quay lại là có khoảng mới. Sửa không phải chỉnh trực tiếp: cần tính lại khoảng theo đồng hồ (timer, hoặc đổi kiểu giá trị của component dùng chung mà Story 6.4–6.8 dùng lại).

## Design Notes

**Shared (`schemas/stats.ts`)** -- chỉ import `zod` và `./audit-logs`, `./paging`:

```ts
export const STATS_GROUP_BY = ['day', 'month', 'year'] as const;
export interface RevenueTotals { orders: number; newCustomers: number; renewals: number; listTotal: number; discount: number; revenue: number }
export interface RevenuePlanSeries { planId: string | null; planName: string | null } // null = "Tự nhập"
export interface RevenueRow extends RevenueTotals { period: string; byPlan: { planId: string | null; revenue: number }[] }
export interface RevenueStats { from: string; to: string; groupBy: StatsGroupBy; total: RevenueTotals; rows: RevenueRow[]; plans: RevenuePlanSeries[] }
```

- Mã kỳ: `YYYY-MM-DD` / `YYYY-MM` / `YYYY`. Nhãn kỳ: `DD/MM/YYYY` / `MM/YYYY` / `YYYY`.
- `statsPeriods` là phép tính lịch thuần (UTC), không phụ thuộc múi giờ.
- `plans` là các gói có đơn trong khoảng, sắp theo tên (`localeCompare` `vi`), "Tự nhập" cuối. Tên gói lấy cả gói đã xóa mềm.
- `byPlan` của mỗi dòng chỉ có gói có đơn trong kỳ đó.

**SQL** (một truy vấn, gộp trong TS thành dòng, theo gói và tổng; nhóm kỳ được ghép theo mã đã cắt):

```ts
this.prisma.$queryRaw<RawRow[]>`
  SELECT to_char(date_trunc(${groupBy}::text, o."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS bucket,
         o."planId" AS "planId", p.name AS "planName", count(*) AS orders,
         count(*) FILTER (WHERE o.type = 'NEW') AS "newCustomers", count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals,
         coalesce(sum(o."listPrice"), 0) AS "listTotal", coalesce(sum(o."discountAmount"), 0) AS discount,
         coalesce(sum(o."amountReceived"), 0) AS revenue
  FROM "Order" o LEFT JOIN "Plan" p ON p.id = o."planId"
  WHERE o.status = 'COMPLETED' AND o."paidAt" >= ${gte} AND o."paidAt" < ${lt}
    AND (${staffId}::uuid IS NULL OR o."creditedToId" = ${staffId}::uuid)
    AND (${planId}::uuid IS NULL OR o."planId" = ${planId}::uuid)
  GROUP BY 1, 2, 3`;
```

- Mã kỳ là `bucket` cắt 10, 7 hoặc 4 ký tự.
- `to_char` trả chuỗi, tránh việc `timestamp` không zone bị đọc thành `Date` UTC.
- Bỏ join `"Customer"` của SQL tham chiếu: SQL đó không lọc gì trên khách, và bỏ join giúp số bằng `StaffService.stats`.

**Excel** -- `fileName: 'doanh-thu'`, `sheetName: 'Doanh thu'`:
- Cột: Kỳ (`formatStatsPeriod`), Số đơn, Khách mới, Lượt gia hạn (`int`), Tổng gốc, Giảm giá, Thực thu (`money`).
- `rowsIterator` là async generator trên `rows`, thêm dòng Kỳ "Tổng" ở cuối.
- Dữ liệu lấy từ chính `revenue()`, nên file khớp JSON. Không cần `assertWithinLimit`: giới hạn 5.000 kỳ nhỏ hơn 50.000 dòng.

**`STATS_MAX_PERIODS`** -- 5.000 kỳ, khoảng 13 năm nếu nhóm theo ngày. Đây là quyết định phòng thủ, story không nêu: chặn request làm server dựng hàng triệu dòng. Thông điệp lỗi gợi ý thu hẹp khoảng hoặc nhóm theo tháng / năm.

**Web**:
- `DateRangeFilter`:
  - `Segmented` `aria-label="Khoảng thời gian"` với sáu nhãn FR-107, cộng `DatePicker.RangePicker` `aria-label="Khoảng ngày"` (`DD/MM/YYYY`, `allowClear={false}`).
  - Value là `{ preset, from, to }`, trong đó `from`, `to` là ngày VN `YYYY-MM-DD`.
  - Chọn một mốc thì điền khoảng của mốc đó. Chọn "Tùy chọn" thì giữ khoảng hiện tại. Sửa RangePicker thì chuyển sang "Tùy chọn".
  - Picker dùng `dayjs(from)` (nửa đêm theo giờ máy của ngày đó) và trả về `format('YYYY-MM-DD')`.
- Trang Doanh thu:
  - Tiêu đề "Doanh thu" cộng `ExportButton path="/stats/revenue"` với đúng tham số đang lọc.
  - Thanh lọc: `DateRangeFilter`, `Segmented` "Nhóm theo" (Ngày | Tháng | Năm), `Select` "Gói" (`usePlans`, `allowClear`), và `StaffSelect` `label="Nhân viên"` chỉ khi ADMIN.
  - Tham số: `{ from, to, groupBy, planId, staffId }`; giá trị `undefined` bị bỏ.
  - Sáu thẻ (antd `Card` + `Statistic`, tiền bằng `formatVnd`), `Skeleton` khi `isPending`, `Alert` khi lỗi.
- Biểu đồ: `ResponsiveContainer` cao 320, `BarChart`, mỗi gói trong `plans` một `Bar stackId="revenue"` (`name = planName ?? REVENUE_NO_PLAN_LABEL`, màu xoay vòng từ một bảng cố định), `Tooltip`/`Legend`, trục Y định dạng gọn.
- Bảng: mỗi kỳ một dòng, Kỳ bằng `formatStatsPeriod`, tiền bằng `Money`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh.
- `pnpm --filter api test:e2e` (Docker `postgres-test`, DB mặc định `license_test`) -- expected: xanh, gồm `stats-revenue.e2e-spec.ts` và `scope-matrix.e2e-spec.ts`.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh. Máy bận: nếu chỉ lỗi `Test timed out in 5000ms` hoặc `findBy*` timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: mở trang Doanh thu bằng ADMIN và một nhân viên, đổi từng mốc và cách nhóm, xem biểu đồ; mở file Excel đã xuất. Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm API và trang Doanh thu.
  - Module `stats` có `GET /api/admin/stats/revenue?from&to&groupBy&planId&staffId[&format=xlsx]`, dùng SQL thô có tham số. Chỉ tính đơn `COMPLETED`, nhóm theo kỳ ngày / tháng / năm giờ VN. Lọc theo `creditedToId` qua `CustomerScopeService.creditedStaffId`, không join khách. Mỗi kỳ có một dòng, kể cả kỳ bằng 0. Có số theo gói và tổng. File `doanh-thu` có dòng "Tổng". Giới hạn 5.000 kỳ.
  - Web có `DateRangeFilter` dùng chung (sáu mốc FR-107, theo ngày VN).
  - Trang `/stats/revenue` có sáu thẻ, biểu đồ cột chồng Recharts theo gói, bảng, ô Nhân viên chỉ cho ADMIN và nút Xuất Excel.
- **File đổi:**
  - `packages/shared/src/schemas/stats.ts` (mới, + spec), `index.ts`: schema query, kiểu phản hồi, `statsPeriods`, `formatStatsPeriod`, `STATS_MAX_PERIODS`.
  - `apps/api/src/common/scope/customer-scope.service.ts` (+ spec): `creditedStaffId`.
  - `apps/api/src/modules/stats/*` (mới, + spec), `app.module.ts`: `StatsModule`, `StatsController`, `RevenueService`, `RevenueQueryDto`.
  - `apps/api/package.json`: `test:vn-tz` gồm `revenue.service.spec.ts`.
  - `apps/api/test/stats-revenue.e2e-spec.ts` (mới); `scope-matrix.e2e-spec.ts`: 2 dòng (JSON, xlsx).
  - `apps/admin/src/utils/date-range-presets.ts`, `components/date-range-filter.tsx`, `api/stats.ts`, `pages/stats/{revenue-page,revenue-chart,revenue-chart-data}.ts(x)` (mới, + test); `router.tsx`.
  - `apps/admin/package.json`, `pnpm-lock.yaml`: `recharts` 3.11.3, `react-is` 19.3.1. `docs/planning/architecture.md` mục 3: dòng bảng phiên bản.
  - Notes của Story 6.2, 6.5, 6.6, 6.8 (`tickets.py note`): mỗi story một dòng về chỗ dùng lại.
- **Review (quick, 1 lượt):** 4 phát hiện.
  - 2 patch (`medium`):
    - Trục Y của biểu đồ làm tròn tiền; nay dùng `formatVnd`.
    - Biểu đồ cột chồng chưa có test; nay tách hàm thuần và thêm test.
  - 0 deferred.
  - 2 bị loại (`low`):
    - Lỗi giả ở `to` khi ngày sai dạng: chỉ gặp khi gọi API trực tiếp, giống schema đơn hàng.
    - `from=0001-01-01` trả 500: đầu vào vô lý, lỗi có sẵn ở `GET /orders`, đã ghi để PO / PM xử lý.
- **Review tiếp (quick, lượt follow-up 2026-12-13):** 3 phát hiện, đều `low`, đều bị loại; 0 patch, 0 deferred.
  - Ô "Gói" lấy từ `GET /plans` nên thiếu gói đã xóa mềm (ADMIN) và gói ngừng bán (STAFF): doanh thu của chúng vẫn xem được trên biểu đồ, lọc theo gói đã ngừng bán không phải việc hằng ngày, trang Đơn hàng cũng vậy; sửa cần thêm state. Đã ghi cho PO / PM.
  - `from=0001-01-01` trả 500: carried từ lượt trước, vẫn loại.
  - `DateRangeFilter` không tự tính lại khoảng khi trang để mở qua 00:00 giờ VN: hiếm, tải lại trang là hết; sửa cần timer hoặc đổi kiểu giá trị của component dùng chung. Đã ghi cho PO / PM.
  - Mã biểu đồ (trục Y `formatVnd`, cột chồng theo gói, "Tự nhập") được đọc lại trong lượt này: không có phát hiện.
- **Đề xuất review tiếp:** `false` (lượt follow-up, patched: high 0, medium 0, low 0; công việc đã hội tụ).
- **Kiểm thử (sau patch):**
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - shared: 727 test xanh.
  - api: 1400 test xanh; `test:vn-tz`: 139 test xanh.
  - admin: 593 test xanh. Lượt song song có 1 test `orders-page` timeout 5000ms do máy bận; lượt `--no-file-parallelism` xanh hết.
  - `pnpm --filter api test:e2e` (DB `license_test`): trước patch 56 file / 1129 test xanh. Sau patch có 1 timeout 5000ms ở `settings-api.e2e-spec.ts` (upload PNG 1 MB, không liên quan); chạy riêng file đó thì 73/73 xanh.
  - `stats-revenue.e2e-spec.ts`: 26 test xanh.
  - Phép so với `GET /staff` (risk high): khớp.
  - Lượt follow-up không đổi code (HEAD vẫn `b419e3dd4b08924e0f1994bcc4e2df24518f3c1d`), nên kết quả trên vẫn đúng; không chạy lại.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công chưa làm, chờ người dùng: xem trang bằng ADMIN và một nhân viên, mở file Excel.
  - Ô Nhân viên theo phương án (a): không chọn được Admin khác hay nhân viên đã xóa.
  - Ranh giới ngày VN đúng khi phiên DB chạy UTC, như mọi truy vấn Prisma khác.
  - Biểu đồ thật trên trình duyệt (Recharts) chưa ai xem: jsdom không vẽ; nằm trong kiểm thử thủ công của người dùng.
  - Ô Gói thiếu gói đã xóa / ngừng bán; khoảng thời gian không tự cập nhật qua nửa đêm (xem Review Triage Log).
