---
title: 'Story 6.2: Dashboard'
type: feature
ticket: '2'
created: '2026-12-13'
status: built
baseline_revision: '6c98e79e66c20dd22c0c1caae1fbbb9e441e801a'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-stats-reports/tickets/story-dashboard.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Trang đầu `/` vẫn là trang giữ chỗ. Admin và nhân viên chưa có Dashboard (FR-100, UX 3.2) để xem thẻ số, biểu đồ và hai danh sách nhanh trong phạm vi của mình. Chưa có `GET /stats/dashboard` có cache 60 giây mà không lộ số giữa nhân viên (architecture 10, architect-review 3.2).

**Approach:**
- API: thêm `GET /api/admin/stats/dashboard?staffId&format=xlsx` (controller và service mới trong module `stats`).
  - Thẻ về khách: `customerStatusWhere` qua `CustomerScopeService.customerWhere`.
  - Số tiền, số đơn, khách mới: dùng lại `RevenueService.revenue`. Top 5: dùng lại `CommissionService.commission`.
  - Lượt đăng nhập: SQL thô `LoginEvent JOIN "Customer"`.
  - Cache trong bộ nhớ 60 giây theo khóa `ADMIN:{staffId|all}` / `STAFF:{user.id}`, chỉ cho phần thẻ và biểu đồ. Hai danh sách nhanh đọc mới mỗi lần gọi.
- Web: trang Dashboard thay trang giữ chỗ `/`.

## Boundaries & Constraints

**Always:**
- Phạm vi khách (thẻ khách, Đang online, lượt đăng nhập, hai danh sách) theo người phụ trách hiện tại:
  - `customerWhere` + `customerOwnerId(user, staffId)`, `orderWhere`, `customerScopeSql`.
  - Khách đã xóa mềm không tính.
  - STAFF luôn là chính mình, `staffId` bị bỏ qua (không lỗi). ADMIN có `staffId` thì thu hẹp theo `ownerId = staffId`.
- Số tính từ đơn hoàn tất (doanh thu hôm nay / tháng / tháng trước, số đơn tháng, khách mới, tỉ trọng theo gói, top 5) theo `creditedToId`:
  - Chỉ qua `RevenueService.revenue` và `CommissionService.commission`.
  - Không viết truy vấn doanh thu thứ hai.
- Sáu thẻ đầu dùng đúng điều kiện của `counts` ở `GET /customers` (Story 2.4), với `now` từ `CLOCK` và `warnDays` từ `SettingsService.get('license')`.
- Đang online = số khách trong phạm vi có ít nhất một phiên `endedAt IS NULL` với `lastHeartbeatAt > now − 10 phút`. `now` lấy từ `CLOCK`, không dùng `now()` của DB.
- Cache:
  - Khóa tính từ vai trò: vai trò khác ADMIN luôn là `STAFF:{user.id}` (fail closed). `staffId` đã qua `z.uuid().toLowerCase()` trước khi vào khóa.
  - Hạn đo bằng `CLOCK`: trúng khi `now − storedAt < 60 000 ms`.
  - Giá trị cache không bị sửa sau khi lưu.
- `format=xlsx` dùng cùng phần đã cache, nên số trùng với JSON trong cùng cửa sổ cache.
- Mọi ngày VN tính bằng Luxon zone `Asia/Ho_Chi_Minh`. Test đúng với `TZ=UTC`. SQL thô chỉ `$queryRaw` tagged template.

**Never:**
- Không thêm migration, thư viện, audit (chỉ đọc). Không thêm Redis (ADR-10).
- Không sửa logic `RevenueService`, `CommissionService`, `ExpiryService`, `CustomersService.list` (số đếm Story 2.4), `StaffService.stats` (Story 1.10). Chỉ gọi lại.
- Không thêm route vào `stats.controller.ts` (Story 6.6 đang sửa song song). Không làm trang Đăng nhập (6.6), Theo tài khoản (6.7).
- Không có nút Xuất Excel trên trang Dashboard. Không gọi axios trong component.
- Không chạm `.claude/worktrees/`. Không push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| STAFF gửi `staffId` | A gọi kèm `staffId=<B>` | Số và danh sách của A; khóa cache `STAFF:<A>` | Không lỗi |
| `staffId` chữ hoa | ADMIN gửi UUID của A viết hoa | Như `staffId=<A>` (cùng khóa cache) | — |
| `staffId` không có ai | UUID hợp lệ không thuộc ai | 200, mọi số 0, danh sách rỗng, `topStaff` rỗng | — |
| Tham số sai | `staffId=abc`; `format=csv` | — | 400 `VALIDATION_ERROR` |
| Chưa đăng nhập | Không token | — | 401 |
| Tháng trước bằng 0 | B không có đơn tháng 11 | `revenuePrevMonth` 0, `revenueMonthChange` null | — |
| Đơn không gói | Đơn `planId` null tháng này | Tỉ trọng có phần `planId` null (web ghi "Tự nhập") | — |
| Người được tính đã xóa | Đơn tháng này của nhân viên đã xóa mềm | Có trong top 5 của ADMIN, `deleted: true` | — |
| Dữ liệu không tính | Đơn `VOIDED`; `LoginEvent` `FAILED` hoặc `customerId` null; phiên đã kết thúc hoặc heartbeat > 10 phút | Không tính vào số tiền, lượt đăng nhập, Đang online | — |
| Khách đã xóa mềm | Khách đã xóa có hạn, phiên mở, lượt đăng nhập, đơn chờ | Không có trong thẻ khách, Đang online, lượt đăng nhập, hai danh sách. Đơn hoàn tất của khách đó vẫn tính doanh thu (như Story 6.3) | — |
| Cache hết hạn | Cùng người gọi lại sau ≥ 60 giây theo `CLOCK` | Tính lại từ DB | — |

</intent-contract>

## Code Map

- `apps/api/src/modules/stats/stats.module.ts` -- thêm `DashboardController`, `DashboardService`, `DashboardCache` (chỉ dòng đăng ký và JSDoc). `ExportsModule`, `SettingsModule` đã import.
- `apps/api/src/modules/stats/expiry.controller.ts` -- mẫu controller riêng cùng tiền tố `admin/stats`: guard `JwtAdminGuard, RolesGuard`, `@Res({ passthrough: true })`, `format === 'xlsx'`.
- `apps/api/src/modules/stats/dto/expiry.dto.ts` -- mẫu DTO `createZodDto` ở file riêng.
- Các service để gọi lại (không sửa):
  - `apps/api/src/modules/stats/revenue.service.ts` -- `RevenueService.revenue(query: RevenueQuery, user)`. Trả `rows` đủ mọi kỳ (mỗi dòng có `orders`, `newCustomers`, `revenue`, `byPlan`) và `plans` (tên gói). Có `toSafeNumber` export.
  - `apps/api/src/modules/stats/commission.service.ts` -- `CommissionService.commission({ from, to, staffId }, user)`. Trả `rows` {`staffId`, `fullName`, `deleted`, `orders`, `revenue`}, chỉ đơn có `creditedToId`, `LEFT JOIN "AdminUser"`.
  - `apps/api/src/modules/stats/expiry.service.ts` -- `ExpiryService.expiring({ range: 'warn', page, pageSize, staffId }, user)`. Dòng `CustomerListItem`, thứ tự `expiresAt asc, code asc`, điều kiện `EXPIRING_SOON`.
- `apps/api/src/common/scope/customer-scope.service.ts` -- `customerWhere`, `customerOwnerId`, `creditedStaffId`, `customerScopeSql` (alias `c`), `orderWhere`. Không sửa.
- `apps/api/src/modules/customers/customer-status.ts` -- `customerStatusWhere(filter, now, warnDays)`. `customers.service.ts:358-390` là mẫu đếm `counts` (count trong `$transaction`).
- `apps/api/src/common/time/vnTime.ts` -- `VN_ZONE`, `vnDate`. `clock.ts` -- `CLOCK`, `Clock`. Tiền lệ cache: `common/auth/admin-user.cache.ts` (Map + `CLOCK`).
- `apps/api/prisma/schema.prisma` -- các bảng liên quan:
  - `Customer.sessions` (`ClientSession`: `endedAt`, `lastHeartbeatAt`).
  - `LoginEvent` (`customerId?`, `result` `SUCCESS`/`FAILED`, `createdAt`, index `[customerId, createdAt]`).
  - `Order.status` `PENDING`, `createdAt`, `amountDue`, quan hệ `customer`, `plan`.
- `apps/api/src/modules/exports/export.service.ts` -- `ExportService.stream`, `ExportColumn` (`money` = `#,##0`). `test/support/export-stub.ts` có `exportStub()`.
- `apps/api/package.json` -- `test:vn-tz` liệt kê spec chạy với giờ VN.
- Hỗ trợ e2e trong `apps/api/test/`:
  - `support/`: `createTestApp({ clock })`, `FakeClock` (`advance`), `createScopeActors`, `createAdminUser`.
  - `support/sales-data.ts`: `createCustomer`, `createPlan`, `createOrder`, `createDevice`, `createClientSession`. `lastHeartbeatAt` đặt bằng `prisma.clientSession.update`.
  - `support/client-sessions.ts`: `setLicenseSettings(prisma, { warnDays })`. `support/xlsx.ts`: `asBuffer`, `readXlsx`, `column`.
  - `LoginEvent` tạo bằng `prisma.loginEvent.create`.
  - Mẫu: `stats-expiring.e2e-spec.ts` (FakeClock 2026-12-10T03:00:00Z), `stats-revenue.e2e-spec.ts` (chuyển khách bằng `POST /customers/transfer-owner`), `orders-confirm.e2e-spec.ts` (xác nhận đơn qua API).
- `apps/api/test/scope-matrix.e2e-spec.ts` -- nhóm stats ở cuối mảng (dòng ~646–708), `rows(method, path, {...})`.
- `packages/shared/src/schemas/stats.ts` -- `statsPeriods`, `formatStatsPeriod`, `REVENUE_NO_PLAN_LABEL`, `commissionStaffLabel`, kiểu Revenue / Commission. Không sửa (Story 6.6 sửa song song). `stats-expiry.ts` là mẫu file schema riêng. `paging.ts` có `EXPORT_FORMATS`. `index.ts` thêm một dòng `export *`.
- `apps/admin/src/router.tsx` -- `PAGE_COMPONENTS`: thêm `'/': DashboardPage`. `navigation.ts` đã có `/` "Dashboard". Không sửa.
- `apps/admin/src/api/expiry.ts` -- mẫu hook dưới `CUSTOMERS_KEY` (`api/customers.ts`). `api/orders.ts` `useInvalidateOrders` tải lại `[CUSTOMERS_KEY]` sau gia hạn, tạo đơn, xác nhận, hủy.
- Component dùng lại ở `apps/admin/src/`:
  - `pages/expiry/expiry-renew-modal.tsx` -- `ExpiryRenewModal({ customerId, open, onClose })`. `expiry-page.tsx:68-145` là mẫu state `{ id, open, seq }` với `key={seq}`.
  - `components/order-confirm-modal.tsx` -- `OrderConfirmModal({ orderId, onClose })`, có khối tóm tắt hạn trước → hạn sau và số tiền (Story 2.9).
  - `components/`: `staff-select.tsx` (`StaffSelect`, placeholder hiện = `label`), `days-left-tag.tsx`, `money.tsx`.
  - Hook và tiện ích: `hooks/use-warn-days.ts`, `hooks/use-me.ts`, `utils/format-count.ts`, `utils/chart-colors.ts`, `utils/vn-time.ts` (`formatVnDate`), `utils/api-error.ts`.
- `apps/admin/src/pages/stats/revenue-page.tsx`, `usage-charts.tsx`, `revenue-chart-data.ts` (+ test) -- mẫu thẻ `Card` + `Statistic`, biểu đồ Recharts và hàm dữ liệu thuần có test.
- Test admin:
  - `test-utils.tsx` -- `renderApp`, `ADMIN_ME`, `STAFF_ME`, `mockApi`. Request chưa mock bị reject.
  - `setup-tests.ts` stub `ResizeObserver`, nên biểu đồ không vẽ trong jsdom.
  - Mẫu: `pages/expiry/expiry-page.test.tsx` (`LocationProbe`, `choose`), `pages/stats/revenue-page.test.tsx`.
- Test đang `renderApp('/')` và kiểm heading "Dashboard" (nhiều chỗ `getByRole` ngay sau render), nên tiêu đề phải hiện đồng bộ:
  - `App.test.tsx`, `auth/require-auth.test.tsx`, `layouts/admin-layout.test.tsx`
  - `components/login-summary-modal.test.tsx`, `components/notification-bell.test.tsx`
  - `pages/login/login-page.test.tsx`, `pages/change-password/change-password-page.test.tsx`

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/stats-dashboard.ts` (mới, + `stats-dashboard.spec.ts`), `index.ts` -- hằng số, `dashboardQuerySchema`, `DASHBOARD_CARDS`, `revenueChange`, `formatRevenueChange`, kiểu phản hồi (Design Notes). Spec:
  - Schema: `staffId` sai, `format=csv` lỗi; UUID chữ hoa thành chữ thường.
  - `revenueChange`: (900.000, 400.000) = 125; (1.100.000, 400.000) = 175; (200.000, 0) = null; giảm cho số âm.
  - `formatRevenueChange`; thứ tự và nhãn của `DASHBOARD_CARDS`.
- [x] `apps/api/src/modules/stats/dashboard-cache.ts` (mới, + `dashboard-cache.spec.ts`) -- `DASHBOARD_CACHE_TTL_MS`, `dashboardCacheKey`, `DashboardCache`. Spec:
  - Khóa của ADMIN không có / có `staffId`; STAFF gửi `staffId` vẫn là `STAFF:{id}`; hai STAFF khác khóa.
  - Trúng ở 59.999 ms, trượt ở 60.000 ms; `set` dọn mục hết hạn.
- [x] `apps/api/src/modules/stats/dashboard.service.ts` (mới, + `dashboard.service.spec.ts`), `dto/dashboard.dto.ts`, `dashboard.controller.ts` (mới), `stats.module.ts` -- `DashboardService.dashboard`, `exportDashboard` (Design Notes), `DashboardQueryDto`, `GET admin/stats/dashboard`. Unit test với mock Prisma / service:
  - Khoảng ngày gửi cho `revenue` / `commission` / SQL đăng nhập, cả lúc `now` = 2026-12-31T17:30:00Z (00:30 VN 01/01/2027).
  - Gộp thẻ từ dòng doanh thu; STAFF không có `topStaff` và không gọi `commission`.
  - Top 5: sắp theo thực thu giảm dần, cắt 5.
  - Cache: lần hai trong 60 giây không gọi lại DB, nhưng hai danh sách vẫn được gọi.
  - Ngưỡng online `now − 10 phút`. File có 10 dòng (`exportStub`).
- [x] `apps/api/package.json` -- thêm `src/modules/stats/dashboard.service.spec.ts` vào `test:vn-tz`.
- [x] `apps/api/test/stats-dashboard.e2e-spec.ts` (mới) -- TCCN 1 (K1–K8, phiên) và TCCN 4 (12 / 11 của A, 1 / 1 của B; bổ sung vào dữ liệu TCCN 1 sau khi kiểm thẻ, nhớ `clock.advance` qua hạn cache). Gồm:
  - So sáu thẻ với `counts` của `GET /customers` của chính người gọi.
  - Danh sách tươi: trong hạn cache, A xác nhận một đơn chờ (`POST /orders/:id/confirm`) và gia hạn một khách sắp hết hạn (`POST /orders?confirm=true`), lượt gọi tiếp không còn hai dòng đó.
  - Các dòng Matrix: `staffId=abc`, `format=csv`, 401, `staffId` không có ai, `staffId` chữ hoa, khách đã xóa mềm của A (sắp hết hạn, phiên mở heartbeat 1 phút trước, một đơn chờ) không làm đổi số của TCCN 1 và không có trong hai danh sách.
- [x] `apps/api/test/stats-dashboard-revenue.e2e-spec.ts` (mới) -- TCCN 2, 3, 8 (Đ1–Đ7, khách của Đ2 chuyển sang B, `LoginEvent`) và các dòng Matrix về số không tính (`LoginEvent` `customerId` null, lượt đăng nhập của khách đã xóa mềm). Để riêng vì việc chuyển khách làm đổi số khách của B ở TCCN 1.
  - Dòng Matrix "Người được tính đã xóa" kiểm sau cùng: thêm đơn tháng này cho một nhân viên đã xóa mềm, `clock.advance` qua hạn cache, rồi kiểm `topStaff` của ADMIN có người đó với `deleted: true`. Làm sau cùng để số của TCCN 2 không đổi.
- [x] `apps/api/test/stats-dashboard-cache.e2e-spec.ts` (mới) -- TCCN 5 và kiểm tra thêm risk high: gọi liên tiếp trong 60 giây A → B → ADMIN → ADMIN `staffId=<B>` → B → A; mỗi lượt so từng thẻ với `GET /customers` (counts) và `GET /stats/revenue` (hôm nay, tháng này, tháng trước) của chính người đó, hoặc của B khi ADMIN lọc B.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- hai dòng `GET /api/admin/stats/dashboard` và `…?format=xlsx`: staffA, staffB, admin đều 200.
- [x] `apps/admin/src/components/staff-select.tsx` -- thêm prop tùy chọn `placeholder` (mặc định `label`), không đổi hành vi nơi khác.
- [x] `apps/admin/src/api/dashboard.ts` (mới) -- `fetchDashboard`, `useDashboard`.
- [x] `apps/admin/src/pages/dashboard/` (mới), `router.tsx` -- trang theo Design Notes:
  - `dashboard-page.tsx`, `dashboard-charts.tsx`, `dashboard-chart-data.ts` (+ `dashboard-chart-data.test.ts`), `dashboard-lists.tsx`, `dashboard-page.test.tsx`.
- [x] Các test admin đang render `/` (Code Map) -- chỉ sửa test nào đỏ vì request mới `GET /stats/dashboard`: thêm mock tối thiểu, không đổi điều test kiểm.

**Acceptance Criteria:**
- Given dữ liệu TCCN 1 của story (`warnDays` 2, 10:00 VN 10/12/2026, `TZ=UTC`), when A, B, ADMIN gọi `GET /api/admin/stats/dashboard`, rồi ADMIN gọi với `staffId=<A>`, rồi A gọi với `staffId=<B>`, then:
  - A nhận {6, 1, 1, 2, 1, 1, online 1}.
  - B nhận {2, 1, 0, 0, 1, 0, online 1}.
  - ADMIN nhận {8, 2, 1, 2, 2, 1, online 2}.
  - Sáu thẻ đầu của mỗi người bằng `counts` (`ALL`, `ACTIVE`, `TRIAL`, `EXPIRING_SOON`, `EXPIRED`, `PENDING_PAYMENT`) của `GET /customers` do chính người đó gọi.
  - ADMIN `staffId=<A>` nhận đúng số của A; A gửi `staffId=<B>` vẫn nhận số của A.
- Given Đ1–Đ6 của TCCN 2, when A, B, ADMIN, ADMIN `staffId=<A>` gọi, then:
  - Hôm nay / tháng / tháng trước / % / số đơn tháng:
    - A: 500.000 / 900.000 / 400.000 / 125 / 3.
    - B: 200.000 / 200.000 / 0 / null / 1.
    - ADMIN: 700.000 / 1.100.000 / 400.000 / 175 / 4.
    - ADMIN `staffId=<A>`: như A.
  - Đ6 không tính ở đâu.
  - `topStaff` của ADMIN là [A 900.000, B 200.000].
  - Phản hồi của A, B không có khóa `topStaff`.
- Given dữ liệu TCCN 3, when A và ADMIN gọi, then:
  - Số điểm: `revenueDays` 30 điểm, điểm cuối là hôm nay (VN); `revenueMonths` và `newCustomerMonths` 12 điểm, điểm cuối là tháng này; `loginDays` 30 điểm. Ngày, tháng không có dữ liệu là 0.
  - Của A: `newCustomerMonths` điểm `2026-10` = 1; `loginDays` `2026-12-08` = 3, `2026-12-09` = 0.
  - Của ADMIN: `loginDays` `2026-12-09` = 2.
  - `planShare` là thực thu tháng này theo gói, đơn không gói có `planId` null.
- Given A phụ trách 12 khách sắp hết hạn và 11 đơn chờ, B có 1 và 1, when A gọi, then:
  - `expiringSoon` có 10 dòng, hạn gần nhất trước, chỉ khách của A.
  - `pendingOrders` có 10 dòng, đơn tạo sớm nhất trước, chỉ đơn của khách A phụ trách.
  - Sau khi A xác nhận một đơn và gia hạn một khách (cache thẻ còn hiệu lực), lượt gọi tiếp không còn đơn, khách đó.
- Given `FakeClock` cố định và số của A, B khác nhau, when A gọi, ngay sau đó B gọi, rồi ADMIN gọi không `staffId`, `staffId=<A>`, `staffId=<B>`, then:
  - B nhận đúng số của B, khác số của A; mỗi lượt của ADMIN đúng số toàn hệ thống / A / B.
  - A thêm một đơn hoàn tất 50.000 hôm nay: A gọi lại sau 30 giây (tính từ lượt đầu) nhận Doanh thu hôm nay 500.000, sau 61 giây nhận 550.000.
- Given dữ liệu TCCN 2, when A gọi `…?format=xlsx` và ADMIN gọi `…?staffId=<A>&format=xlsx`, then:
  - Cả hai nhận file `dashboard_2026-12-10.xlsx` một sheet, cột "Chỉ số", "Giá trị".
  - Có 10 dòng theo thứ tự và nhãn thẻ của UX 3.2.
  - Giá trị bằng JSON cùng lượt, cột "Giá trị" định dạng `#,##0`.
- Given ADMIN mở `/`, when trang tải xong, then:
  - Tiêu đề "Dashboard" hiện ngay; Skeleton cho thẻ và bảng khi đang tải.
  - 10 thẻ theo thứ tự UX 3.2. Thẻ "Doanh thu tháng" hiện tiền và "+125% so với tháng trước" (không hiện phần trăm khi `revenueMonthChange` null).
  - Sáu khung biểu đồ theo thứ tự UX 3.2, gồm "Top 5 nhân viên".
  - Hai bảng; không có nút Xuất Excel.
  - Ô "Nhân viên" placeholder "Tất cả": chọn A thì request gửi `staffId=<A>`.
- Given A (STAFF) mở `/`, when trang tải xong, then không có ô "Nhân viên" và không có khung "Top 5 nhân viên", và request không có `staffId`.
- Given Admin ở Dashboard đã tải, when bấm một lần thẻ "Sắp hết hạn" (lượt khác: thẻ "Đã hết hạn"), then URL là `/expiry?tab=warn` (lượt khác: `/expiry?tab=expired`) và trang "Lịch hết hạn" mở. Doanh thu tháng thấy ngay trên thẻ, 0 cú bấm.
- Given bảng "Sắp hết hạn" và "Đơn chờ thanh toán" có dòng, when bấm [Gia hạn] / [Xác nhận], then:
  - [Gia hạn] mở Modal "Gia hạn" của đúng khách (sau `GET /customers/:id`).
  - [Xác nhận] mở hộp "Xác nhận đã thu" của đúng đơn, có khối tóm tắt.
  - Thao tác thành công thì `GET /stats/dashboard` được gọi lại.

## Implementation Notes

**Quyết định nhỏ (build 2026-12-13):**
- `revenueChange`: `Math.round((current − previous) × 100 / previous)` (nửa thì lên, ví dụ −20,5 → −20), tháng trước ≤ 0 thì `null`, `-0` ghi thành `0`. `formatRevenueChange` có dấu và nhóm nghìn (`+1.250%`). Story không nêu cách làm tròn; mọi ví dụ đều chẵn.
- `DashboardCache.set` đóng băng sâu giá trị (`Object.freeze` đệ quy) để bảo đảm "giá trị cache không bị sửa sau khi lưu"; thêm getter `size` cho unit test việc dọn mục hết hạn. Khóa: `dashboardCacheKey(user, staffId)` đúng như Design Notes (vai trò khác ADMIN luôn `STAFF:{id}`).
- `DashboardService` tách các hàm thuần `dashboardRanges(now)`, `buildDashboardSummary`, `buildTopStaff` để unit test. Sáu thẻ đầu + "Đang online" là 7 `customer.count` trong một `$transaction`; đoạn đếm lặp với `CustomersService.list` như đã chấp nhận ở Design Notes.
- API không sửa `RevenueService`, `CommissionService`, `ExpiryService`, `CustomersService`, `StaffService`, `stats.controller.ts`, `packages/shared/src/schemas/stats.ts`. Route ở `DashboardController` riêng.
- Hỗ trợ e2e mới `apps/api/test/support/dashboard-data.ts`: dữ liệu TCCN 1 (K1–K8, phiên, thêm KX đã xóa mềm của A, sắp hết hạn, phiên mở heartbeat 1 phút trước) dùng chung cho `stats-dashboard` và `stats-dashboard-cache`.
- Web: biểu đồ tròn bỏ gói có thực thu 0 (không có phần để vẽ); tỉ trọng rỗng hoặc Top 5 rỗng hiện `Empty` "Chưa có thực thu tháng này.". Cột "Gói / thời hạn" dùng `termsLabel` có sẵn (`planName ?? '<n> <đơn vị>'`, cùng chữ với hộp xác nhận). Họ tên khách ở hai bảng là link tới chi tiết khách; "Ngày tạo" dùng `DateTimeText`. "Sắp hết hạn" màu `token.orange`, "Đã hết hạn" màu `token.colorError`.
- Test admin đang render `/`: `admin-layout.test.tsx` bỏ đúng một dòng kiểm chữ "Trang đang được xây dựng." (`/` không còn là trang giữ chỗ; các điều kiểm khác giữ nguyên); `login-summary-modal.test.tsx` thêm mock `GET /stats/dashboard` trả Dashboard rỗng. Các test khác render `/` vẫn xanh, không sửa.
- Không thêm thư viện, migration, audit.

**Kiểm thử:**
- `pnpm --filter @license-system/shared test`: 26 file, 779 test xanh (gồm `stats-dashboard.spec.ts`).
- `pnpm --filter api test` (TZ=UTC): 68 suite, 1483 test xanh (gồm `dashboard-cache.spec.ts`, `dashboard.service.spec.ts`). `pnpm --filter api test:vn-tz`: 7 suite, 206 test xanh.
- `cd apps/admin && TZ=UTC npx vitest run src/pages/dashboard`: 2 file, 20 test xanh (`dashboard-page.test.tsx` 11, `dashboard-chart-data.test.ts` 9).
- `cd apps/admin && TZ=UTC npx vitest run`: lượt song song có 9 test đỏ ở trang không liên quan (Thông báo app, Khách hàng, RenewModal, Lịch hết hạn, Thông báo, Đơn hàng), đều kiểu chờ quá giờ (~5 giây) khi máy bận; chạy lại với `--no-file-parallelism`: 61 file, 677 test xanh.
- `eslint .`, `prettier --check .`, typecheck api / admin / shared: xanh.
- `pnpm --filter api test:e2e`: **chưa chạy được**. Docker Desktop trên máy treo trong lúc build (`docker ps`, `docker info` không trả lời, cổng 5433 nhận TCP nhưng PostgreSQL không trả lời, `connect` hết giờ). Ba file e2e mới và hai dòng `scope-matrix` đã viết, qua typecheck và lint, nhưng chưa chạy trên DB thật. Cần chạy lại sau khi khởi động lại Docker: `pnpm --filter api test:e2e` (ít nhất `stats-dashboard`, `stats-dashboard-revenue`, `stats-dashboard-cache`, `scope-matrix`).
- Kiểm tra thêm risk high (A → B → ADMIN → ADMIN `staffId=<B>` → B → A trong 60 giây, so với `GET /customers` và `GET /stats/revenue`): đã viết ở `stats-dashboard-cache.e2e-spec.ts`, chưa chạy (cùng lý do). Unit test đã kiểm khóa cache theo người gọi và lần hai trong 60 giây không gọi lại DB.
- Kiểm thử thủ công trên trình duyệt (ADMIN và một nhân viên, bấm hai thẻ cam / đỏ, gia hạn từ bảng "Sắp hết hạn"): người dùng làm sau, chưa có kết quả.

**Cập nhật kiểm thử (2026-12-13, sau khi Docker chạy lại; thay cho hai dòng "chưa chạy" ở trên):**
- `pnpm --filter api test:e2e` (DB `license_test`) đã chạy hai lượt đầy đủ, cả hai đều 64 suite, 1265 test xanh:
  - Lượt 1: sau khi build xong.
  - Lượt 2: sau khi sửa theo review.
  - Riêng `stats-dashboard`, `stats-dashboard-revenue`, `stats-dashboard-cache`, `scope-matrix`: 4 suite, 283 test xanh ngay lượt đầu.
- Kiểm tra thêm risk high (`stats-dashboard-cache.e2e-spec.ts`): xanh.
  - Gọi liên tiếp trong 60 giây theo `FakeClock`: A → B → ADMIN → ADMIN `staffId=<B>` → B → A.
  - Mỗi lượt khớp `counts` của `GET /customers` và `GET /stats/revenue` (hôm nay, tháng này, tháng trước) của chính người đó, hoặc của B khi ADMIN lọc B.
  - Không lượt nào nhận số của người gọi trước.
- TCCN 5 (cache): A nhận 500.000 sau 30 giây và 550.000 sau 61 giây. Xanh.
- Sau khi sửa theo review:
  - `pnpm lint`: ESLint sạch trên mã của repo. Lỗi duy nhất nằm ở file lạ `.github/modernize/.runtime/agent-hooks/guardModernizeDelegation.mjs`: một công cụ khác tạo lúc 23:01, chưa track, đã tự gitignore, không thuộc thay đổi này và không bị sửa. Chạy lại `eslint`, `prettier --check` loại trừ đường dẫn đó thì xanh.
  - `pnpm typecheck`: xanh.
  - `pnpm test`: shared 779 xanh. Api 1483 và `test:vn-tz` 206 chạy riêng đều xanh.
  - Admin: lượt `pnpm test` có 20 test đỏ, đều `Test timed out in 5000ms` do máy bận (một agent khác chạy Vitest cùng lúc). Chạy lại `TZ=UTC npx vitest run --no-file-parallelism`: 61 file, 677 test xanh.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 1, false 1, maybe-false 0
- findings:
  - `[false]` `[reject]` Ba file e2e mới và hai dòng `scope-matrix` chưa từng chạy trên PostgreSQL; kết quả risk high chưa ghi; `pnpm test` chưa xanh trong một lượt — Sai: lượt review chỉ đọc ghi chú lúc Docker treo.
    - Sau đó `pnpm --filter api test:e2e` đã chạy đầy đủ hai lượt, đều 64 suite, 1265 test xanh, gồm `stats-dashboard*` và `scope-matrix`. Admin chạy song song 61 file, 677 test xanh.
    - Kết quả, kể cả phép kiểm risk high, đã ghi ở Implementation Notes và Auto Run Result.
  - `[low]` `[patch]` `apps/api/test/stats-dashboard.e2e-spec.ts` test "upper-case staffId … same cache key" không chứng minh được cùng khóa cache — Đúng: hai lượt so ở cùng trạng thái DB, mà `uuid` của PostgreSQL không phân biệt hoa thường, nên test vẫn xanh nếu bỏ `.toLowerCase()`. Mã chạy đúng (schema đổi `staffId` về chữ thường).
    - Đã sửa: ADMIN gọi bằng chữ thường, thêm khách `KC` của A khi đồng hồ đứng yên, rồi gọi bằng chữ hoa phải nhận số cũ (trúng cache).
    - `finally` xóa `KC` và tua qua `DASHBOARD_CACHE_TTL_MS`.
    - File xanh 11/11; e2e đầy đủ xanh lại.

## Design Notes

**Shared (`schemas/stats-dashboard.ts`)** -- chỉ import `zod`, `./paging`, kiểu từ `./customers` và enum `DurationUnit`:

```ts
export const DASHBOARD_LIST_LIMIT = 10; export const DASHBOARD_TOP_STAFF_LIMIT = 5;
export const DASHBOARD_DAYS = 30; export const DASHBOARD_MONTHS = 12; export const DASHBOARD_ONLINE_MINUTES = 10;
export const dashboardQuerySchema = z.object({ staffId: z.uuid().toLowerCase().optional(), format: z.enum(EXPORT_FORMATS).optional() });
export interface DashboardCards { totalCustomers; active; trial; expiringSoon; expired; pendingPayment; online;
  revenueToday; revenueMonth; revenuePrevMonth; revenueMonthChange: number | null; ordersMonth } // number
// Đúng 10 thẻ, thứ tự UX 3.2; nhãn dùng cho trang và file:
export const DASHBOARD_CARDS: readonly { key: DashboardCardKey; label: string; money: boolean }[];
// Tổng khách · Đang hoạt động · Dùng thử · Sắp hết hạn · Đã hết hạn · Chờ thanh toán · Đang online · Doanh thu hôm nay · Doanh thu tháng · Số đơn tháng
export function revenueChange(current: number, previous: number): number | null; // previous 0 → null; Math.round((current − previous) × 100 / previous)
export function formatRevenueChange(change: number): string; // '+125%', '-20%', '0%'
export interface DashboardPoint { period: string; value: number } // 'YYYY-MM-DD' hoặc 'YYYY-MM'
export interface DashboardSummary { cards: DashboardCards; revenueDays: DashboardPoint[]; revenueMonths: DashboardPoint[];
  newCustomerMonths: DashboardPoint[]; loginDays: DashboardPoint[];
  planShare: { planId: string | null; planName: string | null; revenue: number }[];
  topStaff?: { staffId: string; fullName: string; deleted: boolean; orders: number; revenue: number }[] } // chỉ ADMIN
export interface DashboardPendingOrder { id; transferCode; customer: { id; code; fullName }; planName: string | null;
  durationValue: number; durationUnit: DurationUnit; amountDue: number; createdAt: string }
export interface DashboardStats extends DashboardSummary { expiringSoon: CustomerListItem[]; pendingOrders: DashboardPendingOrder[] }
```

Phần trăm là số nguyên, làm tròn: story không nêu cách làm tròn, các ví dụ đều chẵn. Đây là quyết định nhỏ, ghi lại ở Implementation Notes.

**`DashboardCache`** (`@Inject(CLOCK)`):
- `Map<string, { value: DashboardSummary; storedAt: number }>`.
- `dashboardCacheKey(user, staffId)`: `user.role === ADMIN ? \`ADMIN:${staffId ?? 'all'}\` : \`STAFF:${user.id}\``.
- `set` xóa mục đã hết hạn, để khóa `staffId` ngẫu nhiên của ADMIN không làm Map lớn mãi.

**`DashboardService`** (`PrismaService`, `CustomerScopeService`, `SettingsService`, `RevenueService`, `CommissionService`, `ExpiryService`, `ExportService`, `DashboardCache`, `CLOCK`):
- `dashboard(query, user)`: chạy song song `summary(query, user)` (cache), `expiring({ range: 'warn', page: 1, pageSize: 10, staffId }, user).items` và `pendingOrders` (luôn mới). Trả `{ ...summary, expiringSoon, pendingOrders }` (object mới).
- `computeSummary`:
  - Mốc: `today = DateTime.fromJSDate(now, { zone: VN_ZONE })`.
    - Ngày: `dayFrom = today − 29 ngày`, `dayTo = today`.
    - Tháng: `monthFrom = đầu tháng (today − 11 tháng)`, `monthTo = cuối tháng của today`. `monthStart` = đầu tháng của today.
    - Tất cả là `YYYY-MM-DD`.
  - Truy vấn, chạy song song (`Promise.all`):
    - `revenue({ from: dayFrom, to: dayTo, groupBy: 'day', staffId })`.
    - `revenue({ from: monthFrom, to: monthTo, groupBy: 'month', staffId })`.
    - Đếm khách: 7 `customer.count` trong một `$transaction`. `where = customerWhere(user, { AND: [ownerId ? { ownerId } : {}, extra] })`. `extra` là `{}`, `customerStatusWhere(...)` × 5, và `{ sessions: { some: { endedAt: null, lastHeartbeatAt: { gt: now − 10 phút } } } }`.
    - Đăng nhập: SQL ở dưới.
    - ADMIN mới gọi `commission({ from: monthStart, to: monthTo, staffId }, user)`.
  - Lấy số ra:
    - `revenueToday = days.rows[29].revenue`; `revenueMonth`, `ordersMonth` = `months.rows[11]`; `revenuePrevMonth = months.rows[10].revenue`.
    - `newCustomerMonths` từ `rows[i].newCustomers`.
    - `planShare = months.rows[11].byPlan` ghép tên từ `months.plans`.
    - `topStaff`: sắp theo `revenue` giảm dần, rồi họ tên (`vi`), rồi `staffId`; cắt 5.
- SQL đăng nhập. Điền đủ 30 ngày bằng `statsPeriods(dayFrom, dayTo, 'day')`; `count` qua `toSafeNumber`.

```ts
this.prisma.$queryRaw<{ day: string; count: bigint }[]>`
  SELECT to_char((e."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day, count(*) AS count
  FROM "LoginEvent" e JOIN "Customer" c ON c.id = e."customerId"
  WHERE e.result = 'SUCCESS' AND e."createdAt" >= ${gte} AND e."createdAt" < ${lt}
    AND ${this.scope.customerScopeSql(user, query.staffId)}
  GROUP BY 1`;
```

- `pendingOrders`: `order.findMany`.
  - `where: scope.orderWhere(user, { AND: [{ status: PENDING }, ownerId ? { customer: { ownerId } } : {}] })`.
  - `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, `take: 10`.
  - `select` chỉ các trường của `DashboardPendingOrder` (`plan.name`, `customer`). `createdAt` trả `toISOString()`.
- `exportDashboard`: dùng cùng `summary()`. `fileName: 'dashboard'`, `sheetName: 'Dashboard'`. Cột `Chỉ số` (text) và `Giá trị` (`money`). Mỗi phần tử `DASHBOARD_CARDS` một dòng, giá trị `cards[key]`.
- Lặp lại so với code có sẵn: chấp nhận đoạn đếm `counts` lặp với `CustomersService.list`, không gom về một chỗ. Gom phải sửa file nóng của Story 2.4 mà story cấm đổi; điều kiện vẫn chung nhờ `customerStatusWhere`.

**Web**:
- `api/dashboard.ts`: khóa `[CUSTOMERS_KEY, 'dashboard', query]`, `keepPreviousData`. Gia hạn / tạo đơn / xác nhận đã tải lại `[CUSTOMERS_KEY]`, nên hai bảng tự tải lại.
- `DashboardPage`:
  - Dòng đầu: `Flex` gồm `Title level={3}` "Dashboard" (đồng bộ). Bên phải, chỉ ADMIN: chữ "Nhân viên:" và `StaffSelect label="Nhân viên" placeholder="Tất cả"`.
  - Query `{ staffId: isAdmin ? staffId : undefined }`. `Alert` khi lỗi; `Skeleton` cho thẻ và bảng khi `isPending`.
- Thẻ:
  - Bố cục: `Row gutter={[16,16]}`, mỗi thẻ `Col xs={24} sm={12} lg={6}` (4 cột, xuống dòng).
  - Giá trị: tiền bằng `formatVnd`, số đếm bằng `formatCount`. "Sắp hết hạn" chữ cam, "Đã hết hạn" chữ đỏ.
  - Hai thẻ đó bọc trong `Link` tới `/expiry?tab=warn` và `/expiry?tab=expired`.
  - "Doanh thu tháng" thêm dòng `formatRevenueChange(change) + ' so với tháng trước'` khi khác null.
- `DashboardCharts`: `Row` hai cột (`Col xs={24} lg={12}`), sáu `Card` theo thứ tự:
  - "Doanh thu 30 ngày" (`BarChart`), "Doanh thu 12 tháng" (`LineChart`).
  - "Khách mới theo tháng" (`BarChart`), "Lượt đăng nhập 30 ngày" (`BarChart`).
  - "Tỉ trọng doanh thu theo gói" (`PieChart`, rỗng thì `Empty`), "Top 5 nhân viên" (`BarChart layout="vertical"`, chỉ khi có `topStaff`).
  - Tiền trên trục và tooltip bằng `formatVnd`.
  - Dữ liệu dựng bằng hàm thuần ở `dashboard-chart-data.ts`:
    - Nhãn ngày `DD/MM`, tháng `MM/YYYY`.
    - Tên gói `planName ?? REVENUE_NO_PLAN_LABEL`. Tên nhân viên qua `commissionStaffLabel`.
- `DashboardLists`: hai `Card` cạnh nhau (`Col xs={24} lg={12}`), `Table size="small" pagination={false}`.
  - "Sắp hết hạn": Mã, Họ tên, Hết hạn (`formatVnDate` + `DaysLeftTag`), [Gia hạn] mở `ExpiryRenewModal` theo mẫu `{ id, open, seq }` của trang Lịch hết hạn.
  - "Đơn chờ thanh toán": Mã CK, Khách (mã + tên), Gói / thời hạn (`planName ?? formatDuration`), Số tiền (`Money` `amountDue`), Ngày tạo, [Xác nhận] mở `OrderConfirmModal`.
  - Rỗng: "Không có khách nào." / "Không có đơn nào.".
- Test trang dùng `vi.useFakeTimers({ toFake: ['Date'] })` nếu cần ngày. URL kiểm bằng `LocationProbe` như `expiry-page.test.tsx`.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh, gồm `stats-dashboard.spec.ts`.
- `pnpm --filter api test` và `pnpm --filter api test:vn-tz` -- expected: xanh, gồm `dashboard-cache.spec.ts`, `dashboard.service.spec.ts`.
- `pnpm --filter api test:e2e` (Docker `postgres-test`, DB mặc định `license_test`) -- expected: xanh, gồm `stats-dashboard`, `stats-dashboard-revenue`, `stats-dashboard-cache`, `scope-matrix`. Một file chỉ timeout khi máy bận thì chạy riêng file đó lại trước khi coi là lỗi.
- `cd apps/admin && TZ=UTC npx vitest run` -- expected: xanh. Chỉ lỗi `Test timed out` hoặc `findBy*` timeout thì chạy lại với `--no-file-parallelism`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau, build không chờ: xem Dashboard bằng ADMIN và một nhân viên trên trình duyệt; bấm hai thẻ cam, đỏ; gia hạn một khách từ bảng "Sắp hết hạn". Ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** thêm Dashboard (FR-100, UX 3.2).
  - `GET /api/admin/stats/dashboard?staffId&format=xlsx` (controller và service riêng trong module `stats`):
    - Sáu thẻ khách cùng điều kiện với `counts` của `GET /customers`. "Đang online" là khách có phiên mở, heartbeat trong 10 phút.
    - Số tiền, số đơn, khách mới, tỉ trọng theo gói lấy từ `RevenueService.revenue`. Top 5 (chỉ ADMIN) lấy từ `CommissionService.commission`. Lượt đăng nhập 30 ngày dùng SQL thô `LoginEvent JOIN "Customer"` qua `customerScopeSql`.
    - Hai danh sách nhanh luôn đọc mới: 10 khách sắp hết hạn (`ExpiryService.expiring`), 10 đơn chờ cũ nhất (`orderWhere`).
    - Phần thẻ và biểu đồ cache 60 giây trong bộ nhớ theo khóa `ADMIN:{staffId|all}` / `STAFF:{user.id}`, đo bằng `CLOCK`.
    - File `dashboard_<ngày VN>.xlsx` có 10 dòng (Chỉ số, Giá trị `#,##0`).
  - Web: trang `/` thay trang giữ chỗ.
    - 10 thẻ (4 cột). Thẻ cam / đỏ mở `/expiry?tab=warn|expired`. "Doanh thu tháng" có ± % so với tháng trước.
    - Lưới 6 biểu đồ Recharts. "Top 5 nhân viên" chỉ ADMIN.
    - Hai bảng có [Gia hạn] (`ExpiryRenewModal`) và [Xác nhận] (`OrderConfirmModal`).
    - Ô "Nhân viên: Tất cả" chỉ ADMIN. Không có nút Xuất Excel.
- **File đổi:**
  - `packages/shared/src/schemas/stats-dashboard.ts` (mới, + spec), `index.ts`: schema query, hằng số, `DASHBOARD_CARDS`, `revenueChange`, `formatRevenueChange`, kiểu phản hồi.
  - `apps/api/src/modules/stats/{dashboard-cache.ts,dashboard.service.ts,dashboard.controller.ts,dto/dashboard.dto.ts}` (mới, + 2 spec), `stats.module.ts`: route, service, cache.
  - `apps/api/package.json`: `test:vn-tz` gồm `dashboard.service.spec.ts`.
  - `apps/api/test/stats-dashboard{,-revenue,-cache}.e2e-spec.ts`, `test/support/dashboard-data.ts` (mới); `scope-matrix.e2e-spec.ts`: 2 dòng (JSON, xlsx).
  - `apps/admin/src/api/dashboard.ts`, `pages/dashboard/*` (mới, + test); `router.tsx` (`'/'`); `components/staff-select.tsx` (prop `placeholder`).
  - `layouts/admin-layout.test.tsx`, `components/login-summary-modal.test.tsx`: bỏ dòng kiểm chữ của trang giữ chỗ, thêm mock `/stats/dashboard`.
- **Review (quick, 1 lượt):** 2 phát hiện.
  - 1 sửa (`low`): test `staffId` chữ hoa giờ chứng minh trúng cùng khóa cache.
  - 0 hoãn.
  - 1 bị loại (`false`): "e2e chưa chạy". E2E đã chạy đầy đủ và xanh sau khi build và sau khi sửa.
- **Đề xuất review tiếp:** `false` (lượt đầu, đã sửa: high 0, medium 0, low 1).
- **Kiểm thử (sau khi sửa):**
  - `pnpm --filter api test:e2e`: 64 suite, 1265 test xanh (gồm `stats-dashboard*`, `scope-matrix`; phép kiểm risk high xanh).
  - Api 1483 và `test:vn-tz` 206 xanh; shared 779 xanh.
  - Admin 61 file, 677 test xanh (`--no-file-parallelism`; lượt song song chỉ đỏ vì timeout khi máy bận).
  - `pnpm typecheck` xanh.
  - ESLint và Prettier sạch trên mã repo. Lỗi duy nhất của `pnpm lint` nằm ở file lạ chưa track `.github/modernize/.runtime/agent-hooks/guardModernizeDelegation.mjs`, không thuộc thay đổi này.
- **Rủi ro còn lại:**
  - Kiểm thử thủ công trên trình duyệt chưa làm, chờ người dùng: biểu đồ thật (jsdom không vẽ), hai thẻ cam / đỏ, gia hạn từ bảng.
  - Cache có thể giữ số của hôm trước tối đa 60 giây quanh 00:00 giờ VN.
  - Cache chỉ đúng với một instance api (ADR-10).
  - Khi gộp nhánh với Story 6.6 có thể va chạm ở các dòng đăng ký: `stats.module.ts`, `scope-matrix.e2e-spec.ts`, `apps/api/package.json` (`test:vn-tz`), `packages/shared/src/index.ts`, `router.tsx`. Giữ cả hai bên.
  - File lạ `.github/modernize/...` làm `pnpm lint` đỏ trên máy này cho tới khi bị xóa hoặc thêm vào ignore của ESLint / Prettier (ngoài phạm vi story).
