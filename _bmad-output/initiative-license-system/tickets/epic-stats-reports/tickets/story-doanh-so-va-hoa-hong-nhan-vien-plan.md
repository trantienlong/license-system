---
title: 'Story 6.8: Doanh số và hoa hồng nhân viên'
type: feature
ticket: '8'
created: '2026-12-13'
status: built
baseline_revision: 'd70d99b9c7e5fb90e12bc32cb459a06e95bbbf91'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-doanh-so-va-hoa-hong-nhan-vien.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có API và trang Hoa hồng: Admin không xem được, với từng người được tính doanh số, số đơn, thực thu, tỉ lệ đã chốt và tiền hoa hồng trong một khoảng ngày; nhân viên không xem được hoa hồng của mình (FR-106, R8).

**Approach:** Thêm `GET /api/admin/stats/commission?from&to&staffId[&format=xlsx]` vào `StatsModule` (một truy vấn SQL thô có tham số, nhóm theo `o."creditedToId"`, hoa hồng tính bằng `numeric` rồi `floor` một lần mỗi người), file `hoa-hong` qua `ExportService`. Web có trang `/stats/commission` dùng `DateRangeFilter`, `StaffSelect` (chỉ ADMIN), bảng có dòng tổng và [Xuất Excel].

## Boundaries & Constraints

**Always:**
- Chỉ đơn `COMPLETED`, `o."creditedToId" IS NOT NULL`, `paidAt` trong `[startOfVnDate(from), vnStartOfDayAfter(startOfVnDate(to), 1))`. Không join `"Customer"`: đơn của khách đã xóa mềm vẫn tính, thực thu mỗi người bằng `GET /stats/revenue?staffId=<người đó>`.
- Người lọc: `CustomerScopeService.creditedStaffId(user, query.staffId)` (STAFF luôn chính mình, `staffId` bị bỏ qua không lỗi; ADMIN không lọc thì thấy mọi người kể cả Admin). Không qua `customerWhere` (ngoại lệ AGENTS.md quy tắc 1). Phản hồi chỉ có số tổng hợp theo người, không có id hay tên khách, không có id đơn.
- Hoa hồng một dòng = `floor(Σ(amountReceived × coalesce(commissionRate, 0)) / 100)` tính trong SQL bằng `numeric`, đổi sang `bigint` rồi `toSafeNumber`. Không bao giờ đổi sang float trước khi làm tròn; không làm tròn từng đơn. Dòng tổng = Σ các dòng (cả hoa hồng).
- Tỉ lệ lấy từ `Order.commissionRate` đã chốt (null tính 0), không đọc `AdminUser.commissionRate`.
- `$queryRaw` tagged template, không nối chuỗi. Test đúng với `TZ=UTC`.

**Never:**
- Không thêm migration, mã lỗi mới, thư viện mới. Không ghi audit (chỉ đọc). Không sửa `OrdersService.confirm`, `StaffService.stats`, `RevenueService`, cách chốt `creditedToId` / `commissionRate` (Story 2.9), tỉ lệ ở trang Nhân viên (Story 1.10).
- Không làm Dashboard (6.2), Lịch hết hạn (6.4), Sử dụng / Đăng nhập / Theo tài khoản (6.5–6.7). Không thêm route liệt kê Admin khác hay nhân viên đã xóa cho ô Nhân viên.
- Không đổi `navigation.ts`. Không gọi axios trong component. Không chạm `.claude/worktrees/`. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Nhiều tỉ lệ trong kỳ | A có đơn chốt 10% và 15% | Một dòng A, `rates: [10, 15]`, nhãn "10% · 15%" | — |
| Tỉ lệ null | Đơn hoàn tất `commissionRate` null | Tính như 0, `rates` có `0` | — |
| `creditedToId` null | Đơn hoàn tất không có người được tính | Không vào dòng nào, không vào tổng | — |
| Nhân viên đã xóa mềm | C (`deletedAt` có giá trị) có đơn trong kỳ | Dòng C có `deleted: true`; nhãn "C (đã xóa)" ở trang và file | — |
| Thứ tự dòng | Nhiều người | Theo `fullName` (`localeCompare` `vi`), cùng tên thì theo `staffId` | — |
| STAFF gửi `staffId` | A gọi kèm `staffId=<B>` | Chỉ dòng A, tổng của A | Không lỗi |
| ADMIN lọc | `staffId=<B>` hoặc UUID không có ai | Dòng B / không dòng nào, tổng tương ứng | — |
| Khoảng trống | Không có đơn | `rows: []`, tổng `{0, 0, 0}` | — |
| Tham số sai | `from` > `to`; thiếu `from` hoặc `to`; `from=2026-13-01`; `staffId=abc`; `format=csv` | — | 400 `VALIDATION_ERROR` (lỗi khoảng gắn `to`) |
| Chưa đăng nhập | Không token | — | 401 |
| Excel | Cùng tham số + `format=xlsx` | `hoa-hong_<vnDate(now)>.xlsx`, mỗi người một dòng, dòng "Tổng" cuối | Lỗi tham số: 400 như JSON |

</intent-contract>

## Code Map

- `apps/api/src/modules/stats/revenue.service.ts` -- mẫu cần theo: `toSafeNumber` (export, dùng lại), `startOfVnDate`/`vnStartOfDayAfter`, `this.scope.creditedStaffId`, `buildRevenueStats` (hàm thuần export để unit test), `EXPORT_COLUMNS` + async generator có dòng "Tổng", `exports.stream(res, { fileName, sheetName, columns, rowsIterator })`. Không sửa.
- `apps/api/src/modules/stats/{stats.module.ts,stats.controller.ts,dto/stats.dto.ts}` -- thêm provider, route `@Get('commission')` theo đúng mẫu `revenue` (`@Res({ passthrough: true })`, `query.format === 'xlsx' ? export… : …`), `CommissionQueryDto extends createZodDto(commissionQuerySchema)`.
- `apps/api/src/modules/stats/revenue.service.spec.ts` -- mẫu unit test: mock `$queryRaw` lấy tham số, `exportStub()` (`test/support/export-stub.ts`).
- `apps/api/src/common/scope/customer-scope.service.ts` -- `creditedStaffId(user, staffId)`, `ScopeUser`. Không sửa.
- `apps/api/prisma/schema.prisma` -- `"Order"."commissionRate"` `Decimal(5,2)?`, `"creditedToId"` uuid không có FK; `"AdminUser"` có `fullName`, `deletedAt`, không bao giờ xóa cứng.
- `apps/api/src/modules/orders/orders.service.ts:620-640` -- confirm chốt `creditedToId` (STAFF: chính mình; ADMIN: `order.createdById`) và `commissionRate` = tỉ lệ hiện tại của người đó. Chỉ đọc.
- `apps/api/src/modules/staff/staff.service.ts:93,104` -- `percentFormat` (Intl) cho cột "Tỉ lệ HH" của file `nhan-vien`: thay bằng `formatPercent` của shared.
- `packages/shared/src/schemas/stats.ts` -- `calendarDate`, `STATS_RANGE_ORDER_MESSAGE`, `EXPORT_FORMATS`, mẫu `revenueQuerySchema`. `packages/shared/src/money.ts` -- `formatVnd` (mẫu hàm định dạng không dùng `Intl`). `src/index.ts` -- `export * from './x'`.
- `apps/api/test/stats-revenue.e2e-spec.ts` -- mẫu e2e: `createTestApp({ clock })`, `FakeClock`, `createScopeActors`, `createCustomer`/`createOrder({ status, creditedToId, commissionRate, paidAt, amountReceived, … })` (`test/support/sales-data.ts`), `readXlsx`/`asBuffer`/`jsonBody` (`test/support/xlsx.ts`), kiểm khóa được phép (`ALLOWED_KEYS`).
- `apps/api/test/orders-confirm.e2e-spec.ts` -- cách gọi `POST /api/admin/orders/:id/confirm` (body `amountReceived`, `paymentMethod`, `paidAt` tùy chọn). `PATCH /api/admin/staff/:id` `{ commissionRate }` đổi tỉ lệ. `test/support/admin-users.ts` `createAdminUser` (không có `commissionRate`: đặt qua PATCH hoặc `prisma.adminUser.update`).
- `apps/api/test/scope-matrix.e2e-spec.ts:648-658` -- dòng `stats/revenue`: thêm hai dòng tương tự cho commission.
- `apps/api/package.json` -- `test:vn-tz` liệt kê file chạy với `TZ=Asia/Ho_Chi_Minh`.
- `apps/admin/src/pages/stats/revenue-page.tsx` (+ test) -- mẫu trang: `useMe`, `isAdmin`, `useState(() => defaultDateRange())`, `DateRangeFilter`, `StaffSelect label="Nhân viên"` chỉ ADMIN, `ExportButton path params`, `Alert` + `errorText`, `Skeleton` khi `isPending`; `formatCount` (cục bộ, chuyển ra utils). Test: `renderApp`, `mockApi`, `captureDownloads`, `ADMIN_ME`/`STAFF_ME` (`src/test-utils.tsx`).
- `apps/admin/src/api/stats.ts` -- `STATS_KEY`, mẫu `fetchRevenue`/`useRevenue`.
- `apps/admin/src/pages/staff/format-percent.ts` (+ dùng ở `staff-page.tsx:26,122`, `staff-page.test.tsx:13,127-129`) -- chuyển sang shared.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS`: thêm `'/stats/commission'`. `layouts/admin-layout.test.tsx:131-138` render `/stats/commission` bằng STAFF không `mockApi` và cần heading "Hoa hồng" ngay: tiêu đề phải hiện đồng bộ.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/percent.ts` (mới, + `percent.spec.ts`), `index.ts` -- `formatPercent(value)`: không dùng `Intl`, tối đa 2 chữ số thập phân, dấu phẩy, nhóm nghìn bằng dấu chấm, bỏ số 0 cuối (`10.5`→`10,5%`, `7.25`→`7,25%`, `12.5`→`12,5%`, `0`→`0%`, `100`→`100%`, `0.01`→`0,01%`); không hữu hạn thì `RangeError`.
- [x] `packages/shared/src/schemas/stats.ts` (+ `stats.spec.ts`) -- `commissionQuerySchema` (`from`, `to` bắt buộc, `staffId` uuid tùy chọn, `format`; refine `from <= to` ở `to`), `CommissionQueryInput`/`CommissionQuery`, kiểu phản hồi (Design Notes), `formatCommissionRates(rates)` (`formatPercent` nối `' · '`), `commissionStaffLabel(row)` (`fullName` + `' (đã xóa)'` khi `deleted`). Spec: mọi lỗi 400 của Matrix, nhãn tỉ lệ, nhãn tên.
- [x] `apps/admin/src/pages/staff/format-percent.ts` (xóa), `staff-page.tsx`, `staff-page.test.tsx`, `apps/api/src/modules/staff/staff.service.ts` -- dùng `formatPercent` của shared; bỏ `percentFormat`. Kết quả hiển thị không đổi.
- [x] `apps/api/src/modules/stats/commission.service.ts` (mới, + `commission.service.spec.ts`), `stats.module.ts`, `stats.controller.ts`, `dto/stats.dto.ts` -- `CommissionService.commission(query, user)`, `exportCommission(query, user, res)`, hàm thuần `buildCommissionStats(query, raw)` (export). Unit test: tham số SQL (`gte`/`lt` với `TZ=UTC`, `staffId` theo vai trò), sắp theo tên `vi`, `rates` từ chuỗi numeric, tổng, `toSafeNumber` ném lỗi, cột và dòng "Tổng" của file (`exportStub`).
- [x] `apps/api/package.json` -- thêm `src/modules/stats/commission.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/stats-commission.e2e-spec.ts` (mới) -- TCCN 1, 2, 3, 4, 6 của story và các dòng của Matrix trên PostgreSQL thật. Dữ liệu TCCN 1: tạo A (10%), B (12,5%) bằng `createAdminUser` + đặt tỉ lệ; Đ1–Đ6 tạo `PENDING` bằng `createOrder` rồi xác nhận qua `POST /orders/:id/confirm` (A cho Đ1, Đ2, Đ4; ADMIN cho Đ3 do A tạo và Đ6 do ADMIN tạo; B cho Đ5) với `paidAt` trong tháng 12/2026 giờ VN; giữa Đ3 và Đ4 đổi tỉ lệ A thành 15% bằng `PATCH /staff/:id`. Đ7 (`VOIDED`) và Đ8 (`COMPLETED`, `commissionRate` 10, `paidAt` 2026-11-30T16:30:00Z) tạo thẳng bằng `createOrder`. Kiểm thêm (risk high): thực thu và số đơn mỗi dòng bằng `GET /stats/revenue?staffId=<người đó>&groupBy=month` cùng khoảng; Σ cột Hoa hồng của file bằng dòng "Tổng"; nhân viên đã xóa mềm có dòng `deleted: true`.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- thêm `GET /api/admin/stats/commission?from=2026-12-01&to=2026-12-31` và cùng đường dẫn `&format=xlsx`: staffA, staffB, admin đều 200.
- [x] `apps/admin/src/utils/format-count.ts` (mới, + test), `pages/stats/revenue-page.tsx` -- chuyển `formatCount` ra utils, trang Doanh thu import lại (không đổi hiển thị).
- [x] `apps/admin/src/api/stats.ts` -- `fetchCommission(query)`, `useCommission(query)` (key `[STATS_KEY, 'commission', query]`, `keepPreviousData`).
- [x] `apps/admin/src/pages/stats/commission-page.tsx` (mới, + `commission-page.test.tsx`), `router.tsx` -- trang theo Design Notes. Test: ADMIN có ô "Nhân viên", STAFF không (và không gửi `staffId`); bảng có cột, nhãn tỉ lệ `10% · 15%` / `12,5%`, tên kèm "(đã xóa)", dòng Tổng, tiền bằng `formatVnd`; đổi mốc và nhân viên gửi đúng `from`, `to`, `staffId`; Skeleton khi tải; `ExportButton` gửi tham số + `format=xlsx`.

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 và `TZ=UTC`, when ADMIN gọi `GET /api/admin/stats/commission?from=2026-12-01&to=2026-12-31`, then có ba dòng: A {4 đơn, 1.133.340, rates [10, 15], 123.334}, B {1, 1.000.001, [12.5], 125.000}, Admin {1, 400.000, [0], 0}; tổng {6, 2.533.341, 248.334}; Đ7, Đ8 không được tính.
- Given dữ liệu TCCN 1, when Admin đổi tỉ lệ của A thành 20% rồi gọi lại, then mọi dòng và tổng giống hệt; và `from=2026-11-30&to=2026-11-30` chỉ có A {1, 200.000, [10], 20.000}.
- Given dữ liệu TCCN 1, when A gọi (có và không có `staffId=<B>`), B gọi, ADMIN gọi với `staffId=<B>`, then A nhận đúng dòng A và tổng {4, 1.133.340, 123.334} ở cả hai lượt; B và ADMIN-lọc-B nhận đúng dòng B; không phản hồi nào có khóa ngoài danh sách được phép (không id / tên khách, không id đơn).
- Given dữ liệu TCCN 1, when ADMIN tải `…&format=xlsx`, then file `hoa-hong_<vnDate(now)>.xlsx` có cột Nhân viên, Số đơn, Thực thu, Tỉ lệ, Hoa hồng; ba dòng như JSON với Tỉ lệ "10% · 15%", "12,5%", "0%", dòng "Tổng"; cột tiền `#,##0`; Σ Hoa hồng các dòng bằng dòng Tổng; file A xuất chỉ có dòng A và tổng của A.
- Given ADMIN và A mở `/stats/commission`, when trang tải "Tháng này", then có `DateRangeFilter`, [Xuất Excel], bảng Nhân viên · Số đơn · Thực thu · Tỉ lệ · Hoa hồng với dòng Tổng; ADMIN có ô Nhân viên, A không; dòng nhân viên đã xóa hiện tên kèm "(đã xóa)".

## Implementation Notes

- Quyết định nhỏ: `commissionQuerySchema` chỉ so `from <= to` khi cả hai là ngày có thật, để `from=2026-13-01` chỉ báo lỗi ở `from` (không kèm lỗi khoảng ở `to`). `formatPercent` ném `RangeError` cả khi `|value| >= 1e21` (`toFixed` ghi dạng mũ); spec so khớp với `Intl` `vi-VN` cũ trên mọi tỉ lệ 0,00–100,00 nên trang và file Nhân viên hiển thị không đổi. `buildCommissionStats` bỏ trùng và sắp lại `rates` bằng số (phòng `0` / `0.00` từ `coalesce`), tỉ lệ không phải số thì `RangeError`. `commissionStaffLabel` với tên rỗng (không còn bản ghi) trả "(đã xóa)". Bảng web không phân trang (`pagination={false}`), dòng Tổng chỉ hiện khi có dòng; bảng rỗng hiện "Không có đơn nào trong khoảng này.".
- Không thêm thư viện, migration, mã lỗi. Không sửa `RevenueService`, `OrdersService.confirm`, `navigation.ts`.
- Kiểm tra thêm (risk high), tự động trong `stats-commission.e2e-spec.ts`: với dữ liệu TCCN 1, thực thu và số đơn mỗi dòng bằng `GET /stats/revenue?staffId=<người đó>&groupBy=month` cùng khoảng, tổng ADMIN bằng tổng doanh thu; Σ cột Hoa hồng của file bằng dòng "Tổng"; 64 đơn ngẫu nhiên (có hạt giống, sát hai mốc tháng VN, tỉ lệ null / 0 / 7,25 / 12,5 / 33,33 / 99,99 / 100, người đã xóa, đơn không người) khớp phép tính BigInt chính xác `floor(Σ amount × rate / 100)` theo người.
- Kết quả: `pnpm lint`, `pnpm typecheck`, `pnpm test` (shared 752, admin 609, api 1414, vn-tz 153) xanh; `pnpm --filter api test:e2e` 57 suite / 1157 test xanh (gồm `stats-commission` 22 test, 6 dòng commission của ma trận phạm vi, `staff.e2e-spec.ts`). Một lần `pnpm test` đầu, `orders-page.test.tsx` (không sửa) timeout 5 s khi api và admin chạy song song; chạy lại riêng file và chạy lại `pnpm test` đều xanh.
- Kiểm thử thủ công (người dùng làm sau): chưa làm. Đăng nhập bằng một nhân viên và bằng Admin, xem trang Hoa hồng tháng này; mở file Excel.
- Sau review: thêm lượt B gọi tháng 12 không `staffId` vào test TCCN 3 (`stats-commission.e2e-spec.ts`); xuống dòng chú thích dài ở `stats.module.ts` (chỉ chú thích).
- Không thêm dòng `tickets.py note` cho ticket sau: story này không để lại việc nào cho 6.2, 6.4–6.7.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 1 findings — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `apps/api/test/stats-commission.e2e-spec.ts` test TCCN 3: lượt "B gọi cùng khoảng" (tháng 12, không `staffId`) của TCCN 3 không có trong e2e trên dữ liệu TCCN 1, B chỉ được gọi kèm `staffId=<A>` — đúng (hành vi đúng, đã có unit test `creditedStaffId`, chỉ thiếu test cho chữ của TCCN). Đã sửa: thêm `stats('staffB', DECEMBER)` phải bằng `{ rows: [rowB], total: {1, 1.000.001, 125.000} }` và lượt kèm `staffId=<A>` phải bằng đúng phản hồi đó; e2e `stats-commission` 22/22 xanh.

## Design Notes

**Shared:**

```ts
export interface CommissionTotals { orders: number; revenue: number; commission: number }
export interface CommissionRow extends CommissionTotals {
  staffId: string; fullName: string; deleted: boolean;
  rates: number[]; // tỉ lệ (%) đã chốt trên đơn, không trùng, tăng dần; null tính 0
}
export interface CommissionStats { from: string; to: string; rows: CommissionRow[]; total: CommissionTotals }
```

**SQL** (một truy vấn; `LEFT JOIN` để đơn của người không còn bản ghi vẫn vào tổng, khi đó `deleted` true, tên rỗng):

```sql
SELECT o."creditedToId" AS "staffId", coalesce(u."fullName", '') AS "fullName",
       (u.id IS NULL OR u."deletedAt" IS NOT NULL) AS deleted,
       count(*) AS orders, coalesce(sum(o."amountReceived"), 0) AS revenue,
       array_agg(DISTINCT coalesce(o."commissionRate", 0) ORDER BY coalesce(o."commissionRate", 0))::text[] AS rates,
       floor(coalesce(sum(o."amountReceived" * coalesce(o."commissionRate", 0)), 0) / 100)::bigint AS commission
FROM "Order" o LEFT JOIN "AdminUser" u ON u.id = o."creditedToId"
WHERE o.status = 'COMPLETED' AND o."creditedToId" IS NOT NULL AND o."paidAt" >= ${gte} AND o."paidAt" < ${lt}
  AND (${staffId}::uuid IS NULL OR o."creditedToId" = ${staffId}::uuid)
GROUP BY o."creditedToId", u.id
```

- `rates` về dạng chuỗi (`"10.00"`) rồi `Number()` ở TS; chỉ để hiển thị. Tiền không qua float.
- Đơn `creditedToId` null bị loại: không có người để tính (Story 2.9 luôn chốt người; `StaffService.stats` cũng bỏ qua).
- Không giới hạn số dòng (mỗi người một dòng, ít hơn nhiều so với 50.000), không cần `assertWithinLimit`.

**Excel** -- `fileName: 'hoa-hong'`, `sheetName: 'Hoa hồng'`. Cột: Nhân viên (`commissionStaffLabel`), Số đơn (`int`), Thực thu (`money`), Tỉ lệ (`formatCommissionRates`; dòng Tổng để trống), Hoa hồng (`money`). Số lấy từ chính `commission()` nên khớp JSON.

**Web** -- Tiêu đề "Hoa hồng" + `ExportButton path="/stats/commission" params={{ from, to, staffId }}`. Thanh lọc: `DateRangeFilter`, `StaffSelect label="Nhân viên"` chỉ ADMIN. Không có thẻ tổng hay biểu đồ (UX 3.10 chỉ có bảng). Bảng antd `rowKey="staffId"`: Nhân viên (`commissionStaffLabel`), Số đơn (`formatCount`), Thực thu (`Money`), Tỉ lệ (`formatCommissionRates`), Hoa hồng (`Money`), `summary` là dòng "Tổng"; bảng rỗng: "Không có đơn nào trong khoảng này."; `Alert` khi lỗi, `Skeleton` khi `isPending`.

**Gộp mã lặp:** `formatPercent` đang có hai bản (web staff, API staff) và story này cần thêm ở API (file) lẫn web: gộp vào shared, một nguồn cho mọi nơi hiện tỉ lệ. `formatCount` chuyển ra `utils` vì trang thứ hai cần.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh.
- `pnpm --filter api test:e2e` (Docker `postgres-test`, DB mặc định `license_test`) -- expected: xanh, gồm `stats-commission.e2e-spec.ts`, `scope-matrix.e2e-spec.ts`, `staff.e2e-spec.ts`. Test chỉ timeout khi máy bận thì chạy lại riêng file đó.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh; chỉ lỗi timeout / `findBy*` thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: đăng nhập bằng một nhân viên và bằng Admin, xem trang Hoa hồng tháng này; mở file Excel. Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm API và trang Hoa hồng.
  - `GET /api/admin/stats/commission?from&to&staffId[&format=xlsx]` trong `StatsModule`: một `$queryRaw` có tham số, chỉ đơn `COMPLETED` có `creditedToId`, nhóm theo người được tính doanh số; hoa hồng = `floor(Σ(amountReceived × commissionRate đã chốt, null tính 0) / 100)` bằng `numeric`, làm tròn một lần mỗi người; dòng tổng = Σ các dòng. Lọc người qua `CustomerScopeService.creditedStaffId` (STAFF luôn chính mình), không join khách, chỉ trả số tổng hợp theo người. Nhân viên đã xóa mềm vẫn có dòng (`deleted: true`, nhãn "(đã xóa)"). File `hoa-hong_<ngày VN>.xlsx` có dòng "Tổng".
  - Web: trang `/stats/commission` với `DateRangeFilter`, ô Nhân viên (chỉ ADMIN), [Xuất Excel], bảng Nhân viên · Số đơn · Thực thu · Tỉ lệ · Hoa hồng và dòng Tổng.
  - Gộp `formatPercent` (không `Intl`) vào `packages/shared`, dùng ở trang / file Nhân viên và Hoa hồng; `formatCount` ra `apps/admin/src/utils`.
- **File đổi:**
  - `packages/shared/src/percent.ts` (mới, + spec), `index.ts`; `schemas/stats.ts` (+ spec): `commissionQuerySchema`, kiểu phản hồi, `formatCommissionRates`, `commissionStaffLabel`.
  - `apps/api/src/modules/stats/commission.service.ts` (mới, + spec), `stats.module.ts`, `stats.controller.ts`, `dto/stats.dto.ts`; `staff/staff.service.ts` (dùng `formatPercent`); `package.json` (`test:vn-tz`).
  - `apps/api/test/stats-commission.e2e-spec.ts` (mới, 22 test); `scope-matrix.e2e-spec.ts` (2 đường dẫn × 3 vai trò).
  - `apps/admin/src/pages/stats/commission-page.tsx` (mới, + test), `api/stats.ts`, `router.tsx`, `utils/format-count.ts` (mới, + test), `pages/stats/revenue-page.tsx`, `pages/staff/staff-page.tsx` (+ test); xóa `pages/staff/format-percent.ts`.
- **Review (quick, 1 lượt):** 1 phát hiện `low`, đã patch (thêm lượt B gọi tháng 12 không `staffId` vào e2e TCCN 3). 0 deferred, 0 bị loại.
- **Đề xuất review tiếp:** `false` (patched: high 0, medium 0, low 1).
- **Kiểm thử (sau patch):** `pnpm lint`, `pnpm typecheck` xanh; shared 752, api 1414, `test:vn-tz` 153 xanh; admin 609 xanh (lượt song song có 1 timeout 5000ms ở `customers-page.test.tsx`, không sửa trong story này; lượt `--no-file-parallelism` xanh hết); `pnpm --filter api test:e2e` (DB `license_test`) 57 suite / 1157 test xanh, gồm `stats-commission`, ma trận phạm vi, `staff.e2e-spec.ts`. Kiểm tra thêm (risk high) tự động trong e2e: thực thu, số đơn mỗi dòng bằng `GET /stats/revenue?staffId=`; Σ cột Hoa hồng của file bằng dòng Tổng; 64 đơn ngẫu nhiên khớp phép tính BigInt chính xác.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công chưa làm, chờ người dùng: xem trang Hoa hồng bằng ADMIN và một nhân viên, mở file Excel.
  - Ô Nhân viên (`StaffSelect`, như Story 6.3) không chọn được Admin khác hay nhân viên đã xóa; dòng của họ vẫn hiện khi ADMIN không lọc.
  - `from=0001-01-01` vẫn trả 500 như các endpoint ngày khác (đã ghi ở Story 6.3 cho PO / PM).
