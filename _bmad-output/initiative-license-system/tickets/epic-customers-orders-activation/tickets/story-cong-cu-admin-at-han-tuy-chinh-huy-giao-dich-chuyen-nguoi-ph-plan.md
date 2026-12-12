---
title: 'Story 2.11: Công cụ Admin: đặt hạn tùy chỉnh, hủy giao dịch, chuyển người phụ trách'
type: feature
ticket: '11'
created: '2026-12-12'
status: built
baseline_revision: '53345da7a853611a5171cb1eb30ce4ed5d4a1acf'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-cong-cu-admin-at-han-tuy-chinh-huy-giao-dich-chuyen-nguoi-ph.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Admin chưa đặt được hạn tùy chỉnh (FR-47), chưa hủy (void) được đơn hoàn tất mới nhất để khôi phục khách (FR-48), chưa chuyển được khách giữa nhân viên (FR-13), nên nhân viên nghỉ việc không xóa được vì `STAFF_HAS_CUSTOMERS` (FR-14).

**Approach:** Ba route chỉ ADMIN (`@Roles(ADMIN)` trên từng route, STAFF 403): `POST /customers/:id/set-expiry` (`CustomersService.setExpiry`, `endOfVnDay`, khóa `Customer`), `POST /customers/transfer-owner` (`CustomersService.transferOwner`, khóa các `Customer` theo id tăng dần), `POST /orders/:id/void` (`OrdersService.void`, khóa `Order` → `Customer` → `DiscountCode`, khôi phục `prevState`). Web admin (chỉ ADMIN): menu ⋯ của `CustomerActions` thêm "Đặt hạn tùy chỉnh" (đầu trang) và "Chuyển người phụ trách" (đầu trang và dòng), danh sách khách có chọn nhiều dòng với thao tác hàng loạt "Chuyển người phụ trách".

## Boundaries & Constraints

**Always:**
- id trên URL sai dạng → 404 trước khi chạm DB. Khóa dòng (`SELECT … FOR UPDATE`, `$queryRaw` có tham số) rồi đọc lại qua `CustomerScopeService` (`customerWhere` / `orderWhere`); không có, đã xóa mềm → 404, không ghi gì.
- Hạn chỉ đổi qua `setExpiry` (`endOfVnDay(expiryDate)`) và `void` (gán lại `prevState`). `setExpiry` luôn ghi (kể cả cùng ngày), không đổi `firstActivatedAt`, `isTrial`, `currentPlanId`, `maxDevices`.
- Void chỉ khi đơn `COMPLETED` và `order.newExpiresAt` bằng `customer.expiresAt` (so sau khi khóa `Customer`); ngược lại 409 `VOID_NOT_LATEST`, không đổi gì. Khôi phục đủ 5 trường của `prevState`; `usedCount` giảm 1 chỉ khi đơn có mã và `usedCount > 0`; đơn thành `VOIDED` với `voidedById`, `voidedAt` (= now của `CLOCK`), `voidReason`; giữ nguyên `receiptNo` và các cột đã thu.
- Transfer: nhân viên đích phải là `AdminUser` `role STAFF`, `isActive`, `deletedAt` null (Notes phương án (a)); khác → 400 `VALIDATION_ERROR` field `toStaffId`. Một id khách không có hoặc đã xóa → 404 cả request. Chỉ đổi `ownerId`, không đổi `createdById`. Khách đã thuộc nhân viên đích: không ghi, không audit. Tất cả trong một transaction.
- Audit trong cùng transaction, có `customerId`, hằng số ở `packages/shared` (chi tiết ở Design Notes). Không ghi `creditedToId`, `commissionRate` vào audit (FR-106).
- Mã lỗi, thông điệp, hằng audit mới thêm vào **cuối** object tương ứng trong `packages/shared` (nhánh Epic 3 chèn mã ở giữa `error-codes.ts` / `messages.vi.ts`). Dòng ma trận phạm vi mới đặt cạnh nhóm khách / đơn, **không** ở cuối `ROWS` (Epic 3 thêm dòng cuối).
- Chuỗi giao diện tiếng Việt, nút bắt đầu bằng động từ. Không thêm thư viện.

**Never:**
- Nút [Void] trong tab Giao dịch và hook gọi void ở admin (Story 2.12); loại đơn `VOIDED` khỏi thống kê (6.3); người nhận `ORDER_PENDING_LONG` (5.1); Xuất Excel hàng loạt (6.1).
- Không đổi schema Prisma, migration (đã có `voidedById`, `voidedAt`, `voidReason`, `OrderStatus.VOIDED`). Không đổi hành vi `confirmInTx`, `StaffService`, `customerStatus`. Không cho ADMIN làm nhân viên đích. Không khóa dòng `AdminUser` khi chuyển (architecture 6.4). Không chạm `.claude/worktrees/`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Đặt hạn (TCCN 1) | K còn hạn; ADMIN `POST /customers/:K/set-expiry {expiryDate:'2027-03-15', reason:'Bù lỗi'}` | 200 `CustomerDetail`, `expiresAt` `2027-03-15T16:59:59.000Z`; đúng một `CUSTOMER_SET_EXPIRY` `customerId` K, `before.expiresAt` cũ, `after { expiresAt, reason: 'Bù lỗi' }` | — |
| Body đặt hạn sai | không body; thiếu / `'   '` / 501 ký tự `reason`; thiếu `expiryDate`, `'2027-02-30'`, `'15/03/2027'`, `'2027-03-15T10:00'` | khách, audit không đổi | 400 `VALIDATION_ERROR` field `reason` / `expiryDate` |
| Quá khứ, chờ TT, thử (TCCN 2) | now 08/01/2027; K1 còn hạn đặt `'2027-01-07'`; K2 chờ TT (`expiresAt`, `firstActivatedAt` null) và K3 thử đặt `'2027-02-01'` | K1 `status` `EXPIRED`; K2 có hạn, `firstActivatedAt` null; K3 `isTrial` true, `status` `TRIAL` | — |
| Void Đ2 (TCCN 4) | K có Đ1, Đ2 tạo và xác nhận qua API; Đ2 dùng mã (`usedCount` 1); ADMIN `POST /orders/:Đ2/void {reason}` | 200 `OrderItem` `VOIDED`, `voidedById` admin, `voidedAt` now, `voidReason`, `receiptNo` giữ; khách = `prevState` của Đ2 (5 trường, `expiresAt` = `newExpiresAt` của Đ1); `usedCount` 0; một `ORDER_VOID` `customerId` K | — |
| Void bị từ chối (TCCN 5) | void Đ1 khi Đ2 còn hoàn tất; đơn `PENDING`; đơn `CANCELLED`; đơn đã `VOIDED`; đơn hoàn tất rồi khách được set-expiry | khách, đơn, `usedCount`, audit không đổi | 409 `VOID_NOT_LATEST` |
| Void khách từng thử (TCCN 6) | khách thử hạn 11/01/2027 23:59:59 VN, đơn 1 tháng xác nhận (đơn `NEW`) | `isTrial` true, `expiresAt` `2027-01-11T16:59:59.000Z`, `firstActivatedAt` null, `plan` null | — |
| Chuyển (TCCN 3, 7) | k1, k2 do A tạo và phụ trách; B hoạt động; C `isActive` false; `{customerIds:[k1,k2], toStaffId:B}` rồi `{[k1], C}` | lần 1: 200 `{ transferred: 2 }`, owner B, `createdById` A, 2 `CUSTOMER_TRANSFER_OWNER`; lần 2: k1 vẫn của B; A `GET /customers/:k1` 404, B 200; `DELETE /staff/:A` 204 | lần 2: 400 field `toStaffId` |
| Chuyển sai | `toStaffId` là ADMIN / đã xóa / không tồn tại; `customerIds` có id không tồn tại hoặc khách đã xóa; `[]`, 101 phần tử, phần tử không phải UUID; id lặp; khách đã của B | không khách nào đổi; id lặp gộp một; khách đã của B không có audit, không tính vào `transferred` | 400 `toStaffId`; 404 `NOT_FOUND`; 400 `customerIds` |
| Phạm vi (TCCN 1, 5, 7) | STAFF gọi ba route | không gì đổi | 403 `FORBIDDEN` |
| Song song (risk high) | mỗi vòng K có Đ1 hoàn tất mới nhất + Đ2 chờ; `Promise.all([void Đ1, confirm Đ2])`, 5 vòng | khớp một thứ tự tuần tự: (void 200, confirm 200, hạn cuối = `computeNewExpiry(prevState Đ1)` + Đ2) hoặc (confirm 200, void 409, hạn cuối nối từ `newExpiresAt` Đ1); `prevState` của Đ2 = khách ngay trước Đ2 | — |

</intent-contract>

## Code Map

- `apps/api/prisma/schema.prisma:171` `Order` (`voidedById`, `voidedAt`, `voidReason`, `prevState Json?`, `newExpiresAt`), `enum OrderStatus` có `VOIDED`. Không sửa.
- `apps/api/src/modules/customers/customers.service.ts` -- `parseCustomerId`, `notFound`, `detailSelect`, `toDetail`, `lockInScope(tx, user, id)` (khóa + đọc lại, dùng lại cho `setExpiry`), mẫu `lock` (luôn ghi + audit). Constructor đã có `prisma`, `scope`, `audit`, `settings`, `clock`. `customers.controller.ts` (class không `@Roles`), `dto/customer.dto.ts` (mẫu `CustomerLockDto` `z.preprocess(body => body ?? {}, …)`), `customers.service.spec.ts` (Prisma giả, constructor dựng tay).
- `apps/api/src/modules/orders/orders.service.ts` -- `ORDER_SELECT`, `toOrderItem`, `CustomerSnapshot`, `confirmInTx` (dựng `prevState` tại chỗ), `cancel` (mẫu khóa `Order` + `orderWhere` + 409), `notFound`, `validationError`. `orders.controller.ts`, `dto/order.dto.ts`, `orders.service.spec.ts` (thứ tự lệnh khóa kiểm qua mock `$queryRaw`).
- `apps/api/src/common/auth/roles.decorator.ts` (`Roles`), `roles.guard.ts` (handler ghi đè class; guard chạy trước pipe nên STAFF nhận 403 với mọi body). Mẫu `@Roles` theo route: `plans.controller.ts`, `discount-codes.controller.ts`.
- `apps/api/src/common/time/vnTime.ts` -- `endOfVnDay(YYYY-MM-DD)` (chuỗi khác ném `RangeError`: validate bằng Zod trước), `computeNewExpiry`.
- `apps/api/src/modules/staff/staff.service.ts:318` `remove` -- đếm khách `ownerId` → `STAFF_HAS_CUSTOMERS`. Không sửa.
- `packages/shared/src/` -- `schemas/fields.ts`, `schemas/customers.ts` (`customerLockSchema`, `CUSTOMER_LOCK_REASON_MAX_LENGTH`, `isCalendarDate` đã import), `schemas/orders.ts` (`OrderItem`), `audit-actions.ts`, `error-codes.ts`, `messages.vi.ts` cùng các spec.
- Test API: `test/support/sales-data.ts` (`createOrder` chưa nhận `newExpiresAt` / `prevState` / `discountCodeId`), `support/admin-users.ts` (`createAdminUser` mặc định STAFF, `isActive` true), `support/scope-actors.ts`, `support/fake-clock.ts`, `support/create-test-app.ts`; mẫu `test/orders-confirm.e2e-spec.ts` (tạo + confirm qua HTTP, `Promise.all` song song, `apiError`), `test/customers-trial.e2e-spec.ts` (khách thử qua API), `test/scope-matrix.e2e-spec.ts` (`Fixtures`, `rows()`, fixture `staff` "Nhân viên đích").
- So `OrderItem` nguyên văn (phải thêm 3 trường void): `apps/api/test/orders.e2e-spec.ts:308,550,569`, `test/customers.e2e-spec.ts:423`, `src/modules/orders/orders.service.spec.ts:91`, `src/modules/customers/customers.service.spec.ts:67`, `apps/admin/src/components/order-confirm-modal.test.tsx:55`, `pages/customers/renew-modal.test.tsx:100`, `pages/customers/customers-page.test.tsx:178`.
- Admin: `apps/admin/src/pages/customers/customer-actions.tsx` (`CustomerActions` `header` / `row`, `run(key)`), `customer-lock-modal.tsx` (mẫu Modal + Form + lỗi field), `customers-page.tsx` (Table, `updateFilters`, `onTableChange`), `customer-detail-page.tsx` (`CustomerActions placement="header"`), `api/customers.ts` (`useInvalidateCustomers`), `api/staff.ts` (`useStaffList`, key `'staff'`), `hooks/use-me.ts`, `utils/vn-time.ts` (`vnDay`, `formatVnDate`), `utils/zod-rule.ts`, `utils/api-error.ts`; test `test-utils.tsx` (`mockApi`, `renderApp`, `ADMIN_ME`, `STAFF_ME`), `customers-page.test.tsx` (`customersApi()`), `customer-detail-page.test.tsx` (helper `dialog()`).

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/schemas/fields.ts`, `schemas/customers.ts`, `schemas/orders.ts`, `customers.spec.ts`, `orders.spec.ts` -- `reasonText`, `customerSetExpirySchema`, `customerTransferOwnerSchema`, `orderVoidSchema`, `OrderItem` thêm `voidedById`, `voidedAt`, `voidReason` theo Design Notes; spec: hợp lệ, từng trường sai, id viết hoa thành chữ thường, `customerLockSchema` giữ câu cũ.
- [x] `packages/shared/src/audit-actions.ts`, `error-codes.ts`, `messages.vi.ts` (+ spec) -- thêm cuối: `CUSTOMER_SET_EXPIRY` 'Đặt hạn tùy chỉnh', `CUSTOMER_TRANSFER_OWNER` 'Chuyển người phụ trách', `ORDER_VOID` 'Hủy giao dịch'; `VOID_NOT_LATEST` 'Chỉ hủy được giao dịch hoàn tất mới nhất của khách.' (409).
- [x] `apps/api/src/modules/customers/dto/customer.dto.ts`, `customers.controller.ts`, `customers.service.ts` -- `setExpiry`, `transferOwner` theo Design Notes; route `POST :id/set-expiry`, `POST transfer-owner` (200, `@Roles(AdminRole.ADMIN)`) -- TCCN 1, 2, 3, 7.
- [x] `apps/api/src/modules/customers/customers.service.spec.ts` -- set-expiry: `endOfVnDay`, chỉ ghi `expiresAt`, audit trước / sau + lý do, id sai dạng 404 không chạm DB; transfer: kiểm nhân viên đích (STAFF, active, chưa xóa) trước khi khóa, khóa theo id tăng dần, thiếu khách → 404 không `updateMany`, khách đã của đích không audit, `transferred` đúng.
- [x] `apps/api/src/modules/orders/orders.service.ts`, `orders.controller.ts`, `dto/order.dto.ts` -- `ORDER_SELECT` / `toOrderItem` thêm 3 trường void; helper `toSnapshot` dùng chung với `confirmInTx` (hành vi không đổi); `void` + route `POST :id/void` (200, `@Roles(AdminRole.ADMIN)`) -- TCCN 4, 5, 6.
- [x] `apps/api/src/modules/orders/orders.service.spec.ts` -- thứ tự khóa `Order` → `Customer` → `UPDATE "DiscountCode"`; 409 cho từng trạng thái khác `COMPLETED` và khi `newExpiresAt` ≠ `expiresAt` (không `customer.update`); khôi phục 5 trường; giảm lượt chỉ khi có mã; audit không có `creditedToId`, `commissionRate`; `prevState` sai dạng → lỗi, không ghi.
- [x] Các test so `OrderItem` nguyên văn ở Code Map -- thêm `voidedById: null, voidedAt: null, voidReason: null`.
- [x] `apps/api/test/support/sales-data.ts` -- `createOrder` nhận thêm `newExpiresAt?`, `prevExpiresAt?`, `prevState?`, `discountCodeId?`, `receiptNo?` (mặc định như cũ).
- [x] `apps/api/test/admin-tools.e2e-spec.ts` (mới) -- mọi dòng I/O Matrix qua HTTP (`FakeClock` 08/01/2027, `TZ=UTC`); đơn tạo và xác nhận qua `POST /orders` + `/confirm`; TCCN 6 tạo khách thử qua `POST /customers` `TRIAL`; đếm `AuditLog`, đọc `usedCount`; STAFF gọi ba route nhận 403 và DB không đổi; song song theo dòng cuối của Matrix, giá trị mong đợi tính bằng `computeNewExpiry` của `src/common/time/vnTime`.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- fixture `customerToTransfer` (của B), `customerWithVoid` (của B, `expiresAt` = hạn đơn) + `orderToVoid` (`COMPLETED`, `newExpiresAt` = hạn đó, `prevState` hợp lệ); `rows('POST', '/api/admin/customers/:customerA/set-expiry', {403,403,200}, { expiryDate: '2030-01-01', reason: 'Kiểm tra phạm vi' })` sau nhóm Story 2.5; `rows('POST', '/api/admin/customers/transfer-owner', {403,403,200}, fx => ({ customerIds: [fx.customerToTransfer], toStaffId: fx.staff }))`; `rows('POST', '/api/admin/orders/:orderToVoid/void', {403,403,200}, { reason: 'Kiểm tra phạm vi' })` sau nhóm Story 2.9 -- 9 test mới.
- [x] `docs/planning/architecture.md` 7.1 -- ba dòng `set-expiry`, `transfer-owner`, `void`: kết quả trả (`CustomerDetail`, `{ transferred }`, `OrderItem`), nhân viên đích STAFF đang hoạt động, 409 `VOID_NOT_LATEST`.
- [x] `apps/admin/src/api/customers.ts` -- `setCustomerExpiry` / `useSetCustomerExpiry` (invalidate `['customers']`), `transferCustomerOwner` / `useTransferCustomerOwner` (invalidate `['customers']` và `['staff']`); body qua schema shared.
- [x] `apps/admin/src/pages/customers/customer-set-expiry-modal.tsx`, `customer-transfer-modal.tsx` (mới) -- theo Design Notes.
- [x] `apps/admin/src/pages/customers/customer-actions.tsx` -- mục chỉ ADMIN (`useMe`), prop `customer` thêm `expiresAt` -- TCCN 3, 8.
- [x] `apps/admin/src/pages/customers/customers-page.tsx` -- `rowSelection` chỉ ADMIN, thanh thao tác hàng loạt -- TCCN 8.
- [x] `apps/admin/src/pages/customers/customer-detail-page.test.tsx`, `customers-page.test.tsx` -- các AC dưới đây.
- [x] Kiểm tra đột biến (risk high; tạm sửa rồi hoàn lại, `cmp` với bản sao): bỏ `FOR UPDATE` trên `Customer` trong `void`, chạy test song song 3 lượt; ghi kết quả (đỏ / xanh) vào Implementation Notes.
- [x] Sau khi xong: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-customers-orders-activation 12 "<note>"` (route void, `OrderItem` có `voidedById` / `voidedAt` / `voidReason`, 409 `VOID_NOT_LATEST`, [Void] chỉ ADMIN và chưa có hook admin) và `… 13 "<note>"` (đơn `VOIDED` giữ `receiptNo`, có `voidedAt`, `voidReason`); ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given ADMIN ở chi tiết khách hạn 10/01/2027, when chọn ⋯ → "Đặt hạn tùy chỉnh", then modal có ô chọn ngày không chọn giờ, điền sẵn 10/01/2027, chọn được ngày đã qua; chọn 15/03/2027 thì hiện "Hết hạn lúc 23:59:59 ngày 15/03/2027"; bấm [Lưu] khi Lý do trống thì không có request.
- Given modal đó có ngày 15/03/2027 và lý do, when bấm [Lưu], then có một `POST /customers/:id/set-expiry` body `{ expiryDate: '2027-03-15', reason }`, modal đóng, hiện "Đã đặt hạn mới.", đầu trang hiện "Hết hạn 15/03/2027" theo chi tiết tải lại.
- Given ADMIN ở danh sách khách, when tick 2 dòng, bấm "Chuyển người phụ trách", chọn nhân viên B (danh sách không có nhân viên đã tắt) rồi [Chuyển], then một `POST /customers/transfer-owner` `{ customerIds: [2 id], toStaffId: B }`, modal đóng, bỏ chọn, danh sách tải lại; API trả 400 field `toStaffId` thì lỗi hiện dưới ô nhân viên, modal còn mở.
- Given ADMIN, when mở ⋯ ở đầu trang chi tiết và ở một dòng danh sách, then đầu trang có Reset mật khẩu, Đặt hạn tùy chỉnh, Chuyển người phụ trách, Xóa; dòng có Khóa, Reset mật khẩu, Chuyển người phụ trách, Xóa; "Chuyển người phụ trách" ở chi tiết gửi `customerIds` chỉ gồm khách đó.
- Given STAFF, when mở danh sách và chi tiết khách, then không có cột chọn dòng, không có "Đặt hạn tùy chỉnh", "Chuyển người phụ trách", không gọi `GET /staff`.
- Given `TEST_DATABASE_URL=…/license_test_s211 pnpm --filter api test:e2e -- scope-matrix`, when chạy, then có thêm 9 test xanh, STAFF nhận 403 `FORBIDDEN` ở cả ba route.

## Implementation Notes

- Shared: `REASON_MAX_LENGTH`, `reasonText()` trong `fields.ts`; `customerLockSchema` dùng `reasonText('Nhập lý do khóa.')` (câu cũ giữ nguyên, có test). `REASON_MAX_LENGTH` được re-export từ `schemas/customers.ts` (`fields.ts` không qua `index.ts`) cho `maxLength` của modal. `customerTransferOwnerSchema` dùng `z.uuid().toLowerCase()` như các id khác của shared (thay cho `.transform`, cùng kết quả). Phần tử không phải UUID báo ở `customerIds.<i>`. `VOID_NOT_LATEST`, `CUSTOMER_SET_EXPIRY`, `CUSTOMER_TRANSFER_OWNER`, `ORDER_VOID` thêm ở cuối các object.
- API: `transferOwner` thêm `orderBy: { id: 'asc' }` cho `findMany` để thứ tự nhật ký ổn định. Audit `ORDER_VOID` truyền `voidedAt` dạng `Date` như `ORDER_CANCEL` (AuditService ghi ISO). `parseSnapshot` kiểm từng trường của `prevState` (ISO hoặc null, boolean, chuỗi hoặc null, số nguyên); sai dạng thì ném `Error` thường (500, rollback). `toSnapshot` dùng chung cho `confirmInTx` (test confirm cũ vẫn xanh, `prevState` không đổi).
- Test support: `createOrder` nhận thêm `discountCodeId`, `receiptNo`, `prevExpiresAt`, `newExpiresAt`, `prevState` (mặc định như cũ).
- Ma trận phạm vi: fixture `customerToTransfer`, `customerWithVoid`, `orderToVoid` (hạn chung `2030-06-30T16:59:59Z`); 6 dòng set-expiry / transfer-owner ngay sau dòng DELETE khách của Story 2.5, 3 dòng void ngay sau `confirm-preview` của Story 2.9 (trước dòng VietQR preview cuối). Đúng 9 test mới (117 so với 108), STAFF nhận 403 `FORBIDDEN` ở cả ba route.
- E2E `admin-tools.e2e-spec.ts` (18 test): mọi dòng I/O Matrix. Test song song đổi thứ tự gửi mỗi vòng (vòng chẵn void trước, vòng lẻ confirm trước, vẫn `Promise.all`) để cả hai thứ tự tuần tự có cơ hội xảy ra; quan sát 15 vòng (3 lượt): 14 vòng "void → confirm", 1 vòng "confirm → void 409", tất cả khớp một thứ tự tuần tự.
- Kiểm tra đột biến: bỏ `FOR UPDATE` trên `Customer` trong `void` (sao lưu rồi chép lại, `cmp` khớp) → test song song **đỏ 3/3 lượt** (mất lần gia hạn: Đ2 hoàn tất với hạn 10/03 nhưng khách bị ghi đè về 10/01); khôi phục → `admin-tools` **xanh 3/3 lượt** (18/18).
- Admin: `STAFF_KEY` export từ `api/staff.ts` để `useTransferCustomerOwner` invalidate `['staff']`. Hai modal dùng `mask={{ closable: false }}` (antd báo `maskClosable` đã deprecated; modal cũ giữ nguyên). Lỗi field của API gắn vào ô và không hiện `message.error`; lỗi khác `message.error`. Danh sách khách: cột chọn dòng (chỉ ADMIN) làm `headers()` của ADMIN có thêm ô rỗng đầu; menu ⋯ của dòng (ADMIN) có thêm "Chuyển người phụ trách" (đã sửa hai test cũ theo). Test mở bảng chọn ngày bằng `click` (`mouseDown` không mở popup trong jsdom).
- Không thêm thư viện. Không đổi Prisma, migration, `StaffService`, `customerStatus`, hành vi `confirmInTx`.
- Ghi chú ticket: `tickets.py note … 12` (route void, `OrderItem` có `voidedById` / `voidedAt` / `voidReason`, 409 `VOID_NOT_LATEST`, [Void] chỉ ADMIN, admin chưa có hook void) và `… 13` (đơn `VOIDED` giữ `receiptNo` và cột đã thu, có `voidedAt`, `voidReason`) đã ghi vào hai file story.
- Kiểm thử: `pnpm --filter @license-system/shared test` xanh (424); `pnpm --filter api test -- customers.service` (81) và `orders.service` (76) xanh; e2e `admin-tools scope-matrix orders-confirm orders customers staff` trên `license_test_s211` xanh (8 file, 271 test); `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 424, api 773, admin 401); toàn bộ `pnpm --filter api test:e2e` trên `license_test_s211` xanh (32 file, 666 test); `pnpm --filter @license-system/shared build && pnpm --filter api build` được; `git status` không có file trong `uploads/`.
- Sau review (sửa trong phiên chính, vì subagent cài đặt chỉ tiếp tục được bất đồng bộ): `void` từ chối 409 `VOID_NOT_LATEST` khi khách còn đơn `COMPLETED` khác có số phiếu thu cấp sau (`receiptRank` / `issuedAfter`: so `[tháng, số]` của `PT-YYYYMM-N…`, thứ tự cấp = thứ tự xác nhận). Đọc các đơn đó sau khi khóa `Customer`. Lý do: Admin đặt hạn tùy chỉnh giữa hai lần xác nhận thì hai đơn có thể cùng `newExpiresAt`. Thêm 4 unit test và e2e "refuses the older of two completed orders with the same expiry…" (đỏ khi tạm tắt điều kiện, xanh khi khôi phục; `cmp` giống bản sao).

## Plan Change Log

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `OrdersService.void` (`orders.service.ts`) chỉ so `order.newExpiresAt` với hạn của khách. Khi Admin đặt hạn tùy chỉnh giữa hai lần xác nhận cùng ngày của một khách đã hết hạn, Đ1 và Đ2 cùng `newExpiresAt`. Void Đ1 (đơn cũ) khi đó trả 200: khách về `prevState` của Đ1, mất lần gia hạn của Đ2 dù Đ2 vẫn `COMPLETED`, và Đ2 không void được nữa. Điều này trái dòng "void Đ1 khi Đ2 còn hoàn tất → 409" của I/O Matrix và FR-48 ("mới nhất"). Đã xác minh bằng `computeNewExpiry` (khách hết hạn thì tính từ hôm nay). Đã sửa: sau khi khóa khách, đọc các đơn `COMPLETED` khác của khách; có đơn nào có số phiếu thu cấp sau thì 409. Có thêm unit test (cùng tháng, tháng sau, số 5 chữ số, các đơn đều cũ hơn thì vẫn void được) và e2e tình huống đặt hạn xen giữa. E2E đỏ khi tắt điều kiện.
  - `[low]` `[reject]` `CustomerTransferModal` báo "Đã chuyển người phụ trách." cả khi `transferred` là 0 (chọn đúng người đang phụ trách). Trạng thái sau đó vẫn đúng ý Admin (khách do nhân viên đã chọn phụ trách), không mất dữ liệu, không ghi gì. Việc này ít gặp khi dùng hằng ngày, còn muốn sửa thì phải thêm nhánh thông báo riêng hoặc lọc người phụ trách hiện tại khỏi ô chọn, không chỉ đổi một chỗ.

## Design Notes

- **Shared:**

```ts
// fields.ts — 3 nơi dùng (khóa khách, đặt hạn, void) nên gom; customerLockSchema đổi sang reasonText('Nhập lý do khóa.'), câu không đổi.
export const REASON_MAX_LENGTH = 500;
export function reasonText(emptyMessage: string) {
  return z.string({ error: emptyMessage }).trim().min(1, { error: emptyMessage })
    .max(REASON_MAX_LENGTH, { error: `Lý do tối đa ${REASON_MAX_LENGTH} ký tự.` });
}
// customers.ts: CUSTOMER_LOCK_REASON_MAX_LENGTH = REASON_MAX_LENGTH
export const customerSetExpirySchema = z.object({
  expiryDate: z.string({ error: 'Chọn ngày hết hạn.' }).refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' }),
  reason: reasonText('Nhập lý do.'),
});
export const CUSTOMER_TRANSFER_MAX = 100; // = một trang danh sách tối đa
export const CUSTOMER_TRANSFER_TARGET_MESSAGE = 'Nhân viên nhận không tồn tại hoặc đã bị tắt.';
export const customerTransferOwnerSchema = z.object({
  customerIds: z.array(z.uuid({ error: 'Khách không hợp lệ.' }).transform((v) => v.toLowerCase()), { error: 'Chọn khách cần chuyển.' })
    .min(1, { error: 'Chọn khách cần chuyển.' }).max(CUSTOMER_TRANSFER_MAX, { error: `Chuyển tối đa ${CUSTOMER_TRANSFER_MAX} khách mỗi lần.` }),
  toStaffId: z.uuid({ error: 'Chọn nhân viên nhận.' }).transform((v) => v.toLowerCase()),
});
export interface CustomerTransferOwnerResult { transferred: number }
// orders.ts
export const orderVoidSchema = z.object({ reason: reasonText('Nhập lý do hủy giao dịch.') });
```

  DTO ba route bọc `z.preprocess((body) => body ?? {}, schema)` như `CustomerLockDto`.
- **`setExpiry(rawId, input, user)`:** `parseCustomerId` → `settings.get('license')` → `expiresAt = endOfVnDay(input.expiryDate)` → transaction: `lockInScope` → `tx.customer.update({ data: { expiresAt }, select: detailSelect(user) })` → audit `CUSTOMER_SET_EXPIRY` (`entityType` Customer, `before { expiresAt }`, `after { expiresAt, reason }`) → `toDetail`.
- **`transferOwner(input, user)`:**

```ts
const ids = [...new Set(input.customerIds)].sort();
// trong $transaction:
const target = await tx.adminUser.findFirst({ where: { id: input.toStaffId, role: STAFF, isActive: true, deletedAt: null }, select: { id: true } });
if (!target) → 400 VALIDATION_ERROR fields [{ field: 'toStaffId', message: CUSTOMER_TRANSFER_TARGET_MESSAGE }]
for (const id of ids) await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
const rows = await tx.customer.findMany({ where: scope.customerWhere(user, { id: { in: ids } }), select: { id: true, ownerId: true } });
if (rows.length !== ids.length) → 404
const moving = rows.filter((r) => r.ownerId !== target.id);
updateMany({ where: { id: { in: moving ids } }, data: { ownerId: target.id } }) khi moving không rỗng
mỗi r: audit CUSTOMER_TRANSFER_OWNER (Customer, entityId = customerId = r.id, before { ownerId: r.ownerId }, after { ownerId: target.id })
return { transferred: moving.length };
```

- **`OrdersService.void(rawId, input, user)`** (tên khớp AGENTS.md quy tắc 3; controller method `voidOrder`):

```ts
parseUuid ?? 404; $transaction:
$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id}::uuid FOR UPDATE`;
order = tx.order.findFirst({ where: scope.orderWhere(user, { id }), select: { id, customerId, status, newExpiresAt, prevState, discountCodeId } }) ?? 404
status !== COMPLETED || newExpiresAt === null → 409 VOID_NOT_LATEST
$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${order.customerId}::uuid FOR UPDATE`;
c = tx.customer.findFirst({ where: scope.customerWhere(user, { id: order.customerId }), select: 5 trường }) ?? 404
c.expiresAt?.getTime() !== order.newExpiresAt.getTime() → 409 VOID_NOT_LATEST
prev = parseSnapshot(order.prevState) // kiểm kiểu từng trường; sai dạng → throw Error (500, rollback)
discountCodeId → $executeRaw`UPDATE "DiscountCode" SET "usedCount" = "usedCount" - 1 WHERE "id" = ${…}::uuid AND "usedCount" > 0`
tx.customer.update({ data: { expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt } từ prev (ISO → Date / null) })
row = tx.order.update({ data: { status: VOIDED, voidedById: user.id, voidedAt: now, voidReason: input.reason }, select: ORDER_SELECT })
audit ORDER_VOID (Order, customerId) before { status: COMPLETED, customer: toSnapshot(c) } after { status: VOIDED, voidedById, voidedAt, voidReason, customer: prev }
return toOrderItem(row)
```

  `toSnapshot(c)` (Date → ISO / null) thay cho khối dựng `prevState` trong `confirmInTx`: hai nơi dùng nên gom.
- **`CustomerSetExpiryModal({ customer: { id, fullName, expiresAt }, onClose })`:** tiêu đề `Đặt hạn tùy chỉnh cho {tên}`; DatePicker `DD/MM/YYYY` không `showTime`, không `disabledDate`, giá trị đầu `vnDay(expiresAt)` khi có; rule bắt buộc 'Chọn ngày hết hạn.'; dưới ô: "Hết hạn lúc 23:59:59 ngày {DD/MM/YYYY}" khi đã chọn (`Form.useWatch`); TextArea Lý do (`maxLength` `REASON_MAX_LENGTH`, `showCount`, `zodRule(customerSetExpirySchema.shape.reason)`); nút [Lưu] (loading khi gửi), [Hủy]; gửi `expiryDate: day.format('YYYY-MM-DD')`; xong `message.success('Đã đặt hạn mới.')`, đóng; lỗi field `reason` / `expiryDate` gắn vào ô, còn lại `message.error`.
- **`CustomerTransferModal({ customers: { id, fullName }[], onClose, onTransferred? })`:** tiêu đề một khách `Chuyển người phụ trách của {tên}`, nhiều khách `Chuyển người phụ trách của {n} khách`; Select "Nhân viên nhận" (`useStaffList({ page: 1, pageSize: 100 })` lọc `isActive`, nhãn `{fullName} ({username})`, `showSearch`), rule 'Chọn nhân viên nhận.'; dòng phụ "Người tạo khách giữ nguyên."; nút [Chuyển] (loading), [Hủy]; xong `message.success('Đã chuyển người phụ trách.')`, `onTransferred?.()`, đóng; lỗi field `toStaffId` dưới Select, còn lại `message.error`.
- **`CustomerActions`:** `isAdmin = useMe()?.role === ADMIN`; `header`: Reset mật khẩu, [ADMIN] Đặt hạn tùy chỉnh (`set-expiry`), [ADMIN] Chuyển người phụ trách (`transfer-owner`), Xóa; `row`: Khóa / Mở khóa, Reset mật khẩu, [ADMIN] Chuyển người phụ trách, Xóa. Modal render khi mở, gỡ khi đóng (như `CustomerLockModal`).
- **`CustomersPage`:** state `selectedIds`; `rowSelection` chỉ khi ADMIN (`selectedRowKeys`, `onChange`); xóa chọn trong `updateFilters`, khi đổi trang / sắp xếp và sau khi chuyển xong. ADMIN có dòng chọn > 0: "Đã chọn {n} khách" + nút "Chuyển người phụ trách" mở `CustomerTransferModal` với các dòng đã chọn của trang hiện tại.

## Verification

**Commands:**
- `docker exec license-system-dev-postgres-test-1 psql -U license -d postgres -c 'CREATE DATABASE license_test_s211'` -- expected: tạo DB riêng ("already exists" thì bỏ qua).
- `pnpm --filter @license-system/shared test` -- expected: xanh.
- `pnpm --filter api test -- customers orders` -- expected: xanh.
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s211 pnpm --filter api test:e2e -- admin-tools scope-matrix orders-confirm orders customers staff` -- expected: xanh, ma trận thêm 9 test.
- `pnpm --filter admin test -- customers customer-detail renew-modal order-confirm-modal` -- expected: xanh.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (máy tải nặng: admin chỉ lỗi `Test timed out in 5000ms` thì chạy lại `pnpm -r --workspace-concurrency=1 test` trước khi coi là lỗi thật).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_s211 pnpm --filter api test:e2e` -- expected: toàn bộ suite xanh.
- `pnpm --filter @license-system/shared build && pnpm --filter api build` -- expected: build được.
- `git status --short` -- expected: không có file trong `uploads/`, không chạm `.claude/worktrees/`.

## Auto Run Result

Status: built

**Tóm tắt:** Ba công cụ chỉ ADMIN (STAFF nhận 403):
- `POST /customers/:id/set-expiry` (`CustomersService.setExpiry`): đặt hạn 23:59:59 giờ VN của ngày đã chọn bằng `endOfVnDay`, được chọn ngày đã qua; không đổi `firstActivatedAt` / `isTrial`; nhật ký `CUSTOMER_SET_EXPIRY` kèm lý do.
- `POST /customers/transfer-owner` (`CustomersService.transferOwner`): chuyển 1 đến 100 khách sang một STAFF đang hoạt động; khóa khách theo id tăng dần; giữ `createdById`; mỗi khách đổi một nhật ký `CUSTOMER_TRANSFER_OWNER`; trả `{ transferred }`.
- `POST /orders/:id/void` (`OrdersService.void`): khóa `Order` → `Customer` → `DiscountCode`; chỉ void đơn hoàn tất mới nhất (`newExpiresAt` bằng hạn khách và không có đơn hoàn tất nào xác nhận sau), ngược lại 409 `VOID_NOT_LATEST`; khôi phục 5 trường `prevState`; trả lại lượt mã; đơn `VOIDED` giữ `receiptNo`; nhật ký `ORDER_VOID`.

Web admin: menu ⋯ có "Đặt hạn tùy chỉnh" (đầu trang chi tiết) và "Chuyển người phụ trách" (đầu trang và dòng); danh sách khách có chọn nhiều dòng với thao tác hàng loạt. Tất cả chỉ ADMIN.

**File thay đổi:**
- `packages/shared/src/schemas/{fields,customers,orders}.ts` (+spec): `reasonText`, `REASON_MAX_LENGTH`, `customerSetExpirySchema`, `customerTransferOwnerSchema`, `orderVoidSchema`, trường void của `OrderItem`.
- `packages/shared/src/{audit-actions,error-codes,messages.vi}.ts` (+spec): `CUSTOMER_SET_EXPIRY`, `CUSTOMER_TRANSFER_OWNER`, `ORDER_VOID`, `VOID_NOT_LATEST` (thêm ở cuối object).
- `apps/api/src/modules/customers/{customers.controller,customers.service,dto/customer.dto}.ts` (+spec): `setExpiry`, `transferOwner`, hai route.
- `apps/api/src/modules/orders/{orders.controller,orders.service,dto/order.dto}.ts` (+spec): `void`, `toSnapshot` dùng chung, trường void trong `ORDER_SELECT`, route.
- `apps/api/test/admin-tools.e2e-spec.ts` (mới, 19 test); `scope-matrix.e2e-spec.ts` (+9 dòng); `support/sales-data.ts` (`createOrder` nhận thêm cột); `orders`, `customers` e2e (trường `OrderItem` mới).
- `apps/admin/src/api/{customers,staff}.ts`: hook đặt hạn, hook chuyển người phụ trách, export `STAFF_KEY`.
- `apps/admin/src/pages/customers/{customer-set-expiry-modal,customer-transfer-modal}.tsx` (mới); `customer-actions.tsx`, `customers-page.tsx` cùng test; fixture `OrderItem` của test `order-confirm-modal`, `renew-modal`.
- `docs/planning/architecture.md` 7.1: kết quả và lỗi của ba route.
- Ticket 12, 13: ghi chú bàn giao.

**Review (quick, 1 lượt):** 2 phát hiện.
- Đã sửa 1 (medium): void đơn cũ khi hai đơn hoàn tất cùng `newExpiresAt` (do Admin đặt hạn tùy chỉnh xen giữa). Nay thêm điều kiện thứ tự số phiếu thu, kèm unit test và e2e.
- Hoãn: 0.
- Bác bỏ 1 (low): thông báo "Đã chuyển người phụ trách." khi `transferred` là 0. Trạng thái vẫn đúng ý Admin, ít gặp, muốn sửa phải thêm nhánh.

**Đề xuất review tiếp:** `false`. Lượt đầu chỉ sửa medium 1, high 0, chưa tới hai medium.

**Kiểm thử (sau patch, `license_test_s211`):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- Unit: shared 424, api 777, api vn-tz 107, admin 401, đều xanh.
- `pnpm --filter api test:e2e`: 32 suite, 667 test xanh. Ma trận phạm vi thêm đúng 9 test, STAFF nhận 403 `FORBIDDEN`; `admin-tools` 19 test.
- `pnpm --filter @license-system/shared build && pnpm --filter api build`: exit 0.
- Đột biến: bỏ `FOR UPDATE` trên `Customer` của `void` thì test song song đỏ 3/3 lượt. Tắt điều kiện thứ tự số phiếu thì e2e đặt hạn xen giữa đỏ. Khôi phục thì xanh, `cmp` giống bản sao.
- `git status`: không có `uploads/`, không chạm `.claude/worktrees/`.

**Rủi ro còn lại:**
- Chưa chạy app thật trên trình duyệt (chỉ jsdom).
- Thứ tự "mới nhất" dựa vào số phiếu thu `PT-YYYYMM-N…`. Đơn hoàn tất không có số phiếu (chỉ có trong dữ liệu test tạo tay) thì không so được và bị bỏ qua.
- Nút [Void] và hook admin gọi void thuộc Story 2.12 (đã ghi chú cho ticket 12).
- Cảnh báo `pg` "client.query() when the client is already executing a query" có từ baseline.
