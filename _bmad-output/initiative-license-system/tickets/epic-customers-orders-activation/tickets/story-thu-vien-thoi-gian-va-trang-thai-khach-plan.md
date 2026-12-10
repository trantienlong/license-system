---
title: 'Story 2.1: Thư viện thời gian giờ VN và trạng thái khách'
type: feature
ticket: '1'
created: '2026-12-09'
status: built
baseline_revision: '299b90141a253ad56e2f8227f4e6bcc147381430'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/tickets/story-thu-vien-thoi-gian-va-trang-thai-khach.md'
warnings: [oversized]
deferred:
  - summary: >-
      architecture.md mục 6.1 chưa đồng bộ với vnTime.ts: hằng zone tên VN_ZONE (tài liệu ghi VN), endOfVnDay parse chặt yyyy-MM-dd và ném RangeError, unit có kiểu DurationUnit của shared.
    evidence: |-
      Mã tham chiếu 6.1 ghi `export const VN` và `DateTime.fromISO` không kiểm tra hợp lệ; code mới xuất `VN_ZONE`, dùng `DateTime.fromFormat(date, 'yyyy-MM-dd')` + `RangeError`.
      Story sau chép theo 6.1 (`import { VN }`) sẽ lỗi typecheck. Sửa là chỉnh tài liệu kiến trúc (nguồn quy tắc "làm thế nào"), nên để PO/architect quyết. Đã ghi Notes vào Story 2.11.
    location: >-
      docs/planning/architecture.md mục 6.1; apps/api/src/common/time/vnTime.ts
    severity: low
---

<intent-contract>

## Intent

**Problem:** Backend chưa có bộ hàm ngày giờ VN (`computeNewExpiry`, `daysLeft`, `vnDate`, `vnStartOfDay`, `endOfVnDay`) và `customerStatus`; Story 2.4, 2.7, 2.9, 2.10, 2.11 cần chúng để tính hạn, số ngày còn lại và trạng thái, cho kết quả như nhau ở mọi múi giờ máy chủ.

**Approach:** Thêm `apps/api/src/common/time/vnTime.ts` đúng mã mẫu architecture 6.1 (gom thêm `vnMonthRange` từ module `staff`), `apps/api/src/modules/customers/customer-status.ts` đúng 6.2, bộ test vector cộng hạn trong `packages/shared`, và một lần chạy test `vnTime` + `customerStatus` với `TZ=Asia/Ho_Chi_Minh` nằm trong `pnpm test`.

## Boundaries & Constraints

**Always:** Luxon với zone `Asia/Ho_Chi_Minh` tường minh, không dựa vào múi giờ máy. Hạn luôn là 23:59:59.000 giờ VN (mili giây 0). Còn hạn hay không quyết định bằng `expiresAt > now`, không bằng `daysLeft`. Thứ tự `customerStatus`: DELETED → LOCKED → PENDING_PAYMENT → EXPIRED (`expiresAt <= now`) → EXPIRING_SOON (`daysLeft <= warnDays`, kể cả khách thử) → TRIAL / ACTIVE. Số liệu `vnMonthRange` không đổi.

**Never:** Không endpoint, không đổi schema Prisma, không giao diện (StatusTag/DaysLeftTag thuộc 2.4, 2.10). Không viết hàm dayjs tương đương ở admin (TCCN 3: "Hết hạn dự kiến" lấy `newExpiresAt` của quote, Story 2.7, 2.9). Không dùng `customerStatus` cho envelope License API (Story 3.3). Không tạo `CustomerScopeService` hay sửa `StaffService` ngoài dòng import (Story 2.2). Không thêm thư viện.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Còn hạn +1 tháng | hạn 10/01 23:59:59 VN, now 08/01 | 10/02 23:59:59 VN | — |
| Hết hạn / chưa có hạn +1 tháng | hạn 05/01 hoặc `null`, now 08/01 | 08/02 23:59:59 VN | — |
| Cuối tháng, năm nhuận | 31/01/2027 +1T; 31/01/2028 +1T; 29/02/2028 +1N; 28/02/2027 +1T | 28/02/2027; 29/02/2028; 28/02/2029; 28/03/2027 | — |
| Ranh giới hạn | hạn 10/01 23:59:59 VN; now = hạn −1 ms, = hạn, +1 ms; 11/01 00:00:00 VN ±1 ms | trước 00:00 VN 11/01 → 10/02; từ 00:00 VN 11/01 → 11/02 | — |
| Ngày VN khác ngày UTC | hết hạn, now 07/01 18:00Z (08/01 01:00 VN) +1T | 08/02 23:59:59 VN | — |
| `daysLeft` | hạn 10/01 23:59:59 VN | 1 lúc 09/01 23:59:59.999 VN; 0 trong cả ngày 10/01; −1 từ 11/01 00:00:00 VN | — |
| `vnDate` / `vnStartOfDay` / `endOfVnDay` | 2026-12-31T17:30Z; `'2027-01-03'` | `'2027-01-01'`; 2026-12-31T17:00:00.000Z; 2027-01-03T16:59:59.000Z | `endOfVnDay` chuỗi không hợp lệ → ném `RangeError` |
| `customerStatus` (`warnDays` 2) | 8 khách của TCCN 6 + xóa&khóa, khóa&hết hạn, trả phí còn 3 ngày, now = hạn | DELETED, LOCKED, PENDING_PAYMENT, EXPIRED, EXPIRING_SOON, EXPIRING_SOON, TRIAL, ACTIVE; DELETED; LOCKED; ACTIVE; EXPIRED | — |

</intent-contract>

## Code Map

- `apps/api/src/common/time/clock.ts` -- `Clock`/`CLOCK` đã có; không sửa. `vnTime.ts` đặt cạnh, hàm thuần nhận `now: Date`.
- `apps/api/src/modules/staff/staff-month.ts` (+ `.spec.ts`) -- `vnMonthRange` và `DateRange`; chuyển sang `vnTime.ts` (kèm 3 test), xóa hai file cũ.
- `apps/api/src/modules/staff/staff.service.ts:22` -- đổi import sang `../../common/time/vnTime`; dòng 376 giữ nguyên.
- `apps/api/src/modules/audit-logs/audit-logs.service.ts:7-8` -- hằng `VN_ZONE` cục bộ kèm ghi chú "Story 2.1 gom…"; thay bằng import `VN_ZONE` từ `vnTime`, giữ hai helper chuỗi ngày cục bộ.
- `packages/shared/src/enums.ts` -- mẫu `const … as const` + type; thêm `DurationUnit` (DAY, MONTH, YEAR) trùng enum Prisma `DurationUnit`. Spec mẫu: `enums.spec.ts`.
- `packages/shared/src/index.ts` -- re-export file mới. Shared test chạy vitest `TZ=UTC`; api đọc shared qua condition `@license-system/source` (src).
- `apps/api/package.json` -- `"test": "TZ=UTC jest"`; Jest 30. `package.json` (gốc) -- `"test": "pnpm -r test"`.
- `apps/api/prisma/schema.prisma` model `Customer` -- `deletedAt`, `locked`, `expiresAt` (null = chưa kích hoạt), `isTrial`; chỉ đọc.

## Tasks & Acceptance

**Execution:**
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts` -- thêm `DurationUnit` và test -- kiểu cho `unit`.
- [x] `packages/shared/src/expiry-vectors.ts` (+ `index.ts`, `expiry-vectors.spec.ts`) -- `EXPIRY_TEST_VECTORS: readonly ExpiryTestVector[]` (`name`, `current: string | null`, `now`, `value`, `unit`, `expected`, ISO UTC) phủ mọi dòng cộng hạn của Matrix; spec kiểm tra mỗi `expected` kết thúc `T16:59:59.000Z` và tên không trùng -- TCCN 7.
- [x] `apps/api/src/common/time/vnTime.ts` -- `VN_ZONE`, `computeNewExpiry`, `endOfVnDay`, `daysLeft` (mã architecture 6.1), `vnDate(d): string` (`YYYY-MM-DD` giờ VN), `vnStartOfDay(d): Date`, `vnMonthRange`, `DateRange` -- TCCN 1–5.
- [x] `apps/api/src/common/time/vnTime.spec.ts` -- `it.each(EXPIRY_TEST_VECTORS)`, test `daysLeft`, `vnDate`, `vnStartOfDay`, `endOfVnDay` (cả lỗi), 3 test `vnMonthRange` chuyển sang, và test khẳng định `getTimezoneOffset()` khớp `process.env.TZ` (0 với UTC, −420 với VN; bỏ qua khi TZ khác) -- chứng minh chạy hai múi giờ thật.
- [x] `apps/api/src/modules/customers/customer-status.ts` (+ `.spec.ts`) -- `customerStatus(c: {deletedAt, locked, expiresAt, isTrial}, now, warnDays): CustomerStatus` theo 6.2, dùng `daysLeft`; spec phủ dòng `customerStatus` của Matrix và mốc hạn −1 ms → EXPIRING_SOON -- TCCN 3, 6.
- [x] `apps/api/src/modules/staff/staff.service.ts`, `audit-logs.service.ts`; xóa `staff-month.ts`, `staff-month.spec.ts` -- import từ `vnTime`.
- [x] `apps/api/package.json` -- thêm `"test:vn-tz": "TZ=Asia/Ho_Chi_Minh jest src/common/time/vnTime.spec.ts src/modules/customers/customer-status.spec.ts"`; `package.json` gốc -- `"test": "pnpm -r test && pnpm --filter api test:vn-tz"` -- TCCN 4 nằm trong cổng `pnpm test`, `pnpm --filter api test <file>` vẫn chạy được.

**Acceptance Criteria:**
- Given cùng bộ test, when chạy `pnpm test` ở gốc, then test `vnTime` + `customerStatus` xanh với `TZ=UTC` và xanh lần nữa với `TZ=Asia/Ho_Chi_Minh` (log Jest thể hiện hai lần chạy).
- Given `EXPIRY_TEST_VECTORS` trong `packages/shared`, when test api chạy, then `computeNewExpiry` đạt mọi vector, gồm ba ví dụ PRD FR-46.
- Given e2e `staff`, when chạy sau khi chuyển `vnMonthRange`, then xanh, số đơn và doanh thu tháng không đổi.

## Implementation Notes

- Cài trực tiếp trong phiên, không dùng subagent.
- Hai lần chạy TZ: `pnpm test` ở gốc = `pnpm -r test` (api chạy toàn bộ unit với `TZ=UTC`) rồi `pnpm --filter api test:vn-tz` (chỉ hai file `vnTime.spec.ts` và `customer-status.spec.ts` với `TZ=Asia/Ho_Chi_Minh`, để spec sau này trong `modules/customers` không lọt vào). Test `test process time zone › runs with TZ=…` trong `vnTime.spec.ts` khẳng định `getTimezoneOffset()` là 0 (UTC) hoặc −420 (VN), nên lần chạy nào sai TZ sẽ đỏ; TZ khác thì test này bị skip. Đã chạy thêm tay với `America/Los_Angeles`, `Pacific/Kiritimati`, `Australia/Lord_Howe`: 71 xanh, 1 skip.
- `EXPIRY_TEST_VECTORS` có 23 vector: ba ví dụ PRD FR-46 (ví dụ 31/01 → 28/02 → 28/03 tách hai bước, tên bắt đầu `PRD FR-46:`), chưa có hạn, cuối tháng/năm nhuận (gồm 30/11 + 3 tháng), +N ngày, +N năm, ranh giới ±1 ms quanh 23:59:59 và 00:00:00 VN, ngày VN khác ngày UTC (cả `now` lẫn `current`). Spec shared kiểm tra thêm: mốc ISO UTC chuẩn, `value` nguyên dương, phủ đủ 3 đơn vị.
- `computeNewExpiry` nhận `unit: DurationUnit` (shared) và so bằng hằng `DurationUnit.*`; logic giữ đúng mã 6.1. `vnDate`, `vnStartOfDay` đúng mã trong Design Notes.
- `customerStatus` nhận `CustomerStatusFields` (`deletedAt`, `locked`, `expiresAt`, `isTrial`), so hạn bằng `getTime()`, trả hằng `CustomerStatus` của shared.
- `audit-logs.service.ts` bỏ hằng cục bộ, import `VN_ZONE` từ `vnTime`; hai helper chuỗi ngày giữ nguyên. `staff.service.ts` chỉ đổi dòng import; `staff-month.ts` và spec bị xóa, 3 test chuyển nguyên vào `vnTime.spec.ts`.
- Kết quả: `pnpm lint`, `pnpm typecheck` xanh. `pnpm test`: shared 256, api 432, admin 258, `test:vn-tz` 72 (2 suite) đều xanh. `pnpm --filter api test:e2e` toàn bộ 21 suite / 299 test xanh (gồm `staff`, `audit-logs`).
- Sau review (patch, không phải loopback bad_plan nên chuyển từ Plan Change Log về đây): `endOfVnDay` parse chặt bằng `DateTime.fromFormat(date, 'yyyy-MM-dd')` thay cho `fromISO` (vốn nhận `'2027-01'`, `'20270103'`, và dời `'2027-01-03T20:00:00Z'` sang 04/01 VN mà không báo lỗi); thêm hai ca `RangeError` tương ứng. `test:vn-tz` trỏ thẳng hai file spec.
- Ghi chú cho story sau: đã thêm một dòng Notes vào Story 2.11 (`tickets.py note … 11`): `endOfVnDay` chỉ nhận `YYYY-MM-DD`, ném `RangeError` với chuỗi khác; validate `expiryDate` bằng Zod trước khi gọi; hằng zone tên `VN_ZONE`.

## Plan Change Log

## Review Triage Log

### 2026-12-10 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `endOfVnDay` dùng `DateTime.fromISO` nên nhận mọi dạng ISO (`'2027'`, `'2027-01'`, `'20270103'`, `'2027-W01-1'`) và dời `'2027-01-03T20:00:00Z'` sang 04/01 23:59:59 VN không báo lỗi, trái hợp đồng `YYYY-MM-DD` — đã kiểm bằng Node với luxon 3.7.2; caller sẽ lệch là `CustomersService.setExpiry` (Story 2.11) nếu schema nhận chuỗi ngày giờ. Đã sửa: `DateTime.fromFormat(date, 'yyyy-MM-dd', { zone: VN_ZONE })`, thêm hai ca `RangeError` (`'2027-01'`, `'2027-01-03T20:00:00Z'`).
  - `[low]` `[defer]` `docs/planning/architecture.md` 6.1 chưa đồng bộ với code (hằng `VN` so với `VN_ZONE`, `endOfVnDay` ném `RangeError` và parse chặt, `unit: DurationUnit`) — có thật: story sau chép `import { VN }` sẽ lỗi biên dịch (lộ ngay ở typecheck). TCCN 1 vẫn đạt vì bốn hàm có hành vi đúng 6.1 và `DurationUnit` cùng kiểu với union literal. Cách sửa là chỉnh tài liệu kiến trúc, nguồn quy tắc "làm thế nào" mà AGENTS.md dẫn tới, nên hoãn; đã ghi Notes vào Story 2.11.
  - `[low]` `[patch]` `test:vn-tz` truyền mẫu thư mục `src/common/time src/modules/customers`, spec mới của Story 2.4, 2.5, 2.11 trong `modules/customers` sẽ tự vào lần chạy `TZ=Asia/Ho_Chi_Minh`, rộng hơn phạm vi plan ghi — đã sửa: trỏ thẳng `src/common/time/vnTime.spec.ts src/modules/customers/customer-status.spec.ts`.

## Design Notes

- Vector để trong index của shared (dữ liệu nhỏ) thay vì subpath export, tránh đổi cấu hình `exports` và cách Jest/tsc phân giải. Admin chưa dùng.
- Hai lần chạy TZ bằng script riêng thay vì test sinh tiến trình con: đơn giản, nhanh, đúng nghĩa "tiến trình chạy với TZ=…". Ghi vào Dev Notes của story qua Implementation Notes.
- Tên file `vnTime.ts` theo architecture và story (ngoại lệ kebab-case chỉ áp cho frontend). Hằng xuất ra tên `VN_ZONE` theo mã hiện có.
- `endOfVnDay` parse chặt `DateTime.fromFormat(date, 'yyyy-MM-dd')` và ném `RangeError` khi không hợp lệ, tránh `Invalid Date` lọt xuống DB (Story 2.11 vẫn validate bằng Zod).

```ts
export function vnDate(d: Date): string { return DateTime.fromJSDate(d, { zone: VN_ZONE }).toISODate()!; }
export function vnStartOfDay(d: Date): Date { return DateTime.fromJSDate(d, { zone: VN_ZONE }).startOf('day').toJSDate(); }
```

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test` -- expected: xanh, có spec vector.
- `pnpm --filter api test` -- expected: xanh với `TZ=UTC`.
- `pnpm --filter api test:vn-tz` -- expected: xanh, chỉ chạy spec `vnTime` và `customer-status`.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: tất cả xanh.
- `pnpm --filter api test:e2e -- staff` -- expected: xanh (cần Docker `postgres-test`).

## Auto Run Result

- Status: built
- Tóm tắt: thêm thư viện ngày giờ VN `apps/api/src/common/time/vnTime.ts` (`computeNewExpiry`, `endOfVnDay`, `daysLeft`, `vnDate`, `vnStartOfDay`, `vnMonthRange` chuyển từ module staff) và `customerStatus` theo architecture 6.1, 6.2; bộ 23 test vector cộng hạn trong `packages/shared`; lần chạy test `TZ=Asia/Ho_Chi_Minh` nằm trong `pnpm test`.
- File đã đổi:
  - `packages/shared/src/enums.ts`, `enums.spec.ts` — thêm `DurationUnit`.
  - `packages/shared/src/expiry-vectors.ts`, `expiry-vectors.spec.ts`, `index.ts` — `EXPIRY_TEST_VECTORS` và kiểm tra dạng.
  - `apps/api/src/common/time/vnTime.ts`, `vnTime.spec.ts` — bộ hàm giờ VN và test (vector, ranh giới ±1 ms, kiểm tra TZ của tiến trình).
  - `apps/api/src/modules/customers/customer-status.ts`, `customer-status.spec.ts` — `customerStatus` và test TCCN 6.
  - `apps/api/src/modules/staff/staff.service.ts` — import `vnMonthRange` từ `vnTime`; xóa `staff-month.ts`, `staff-month.spec.ts`.
  - `apps/api/src/modules/audit-logs/audit-logs.service.ts` — dùng `VN_ZONE` từ `vnTime`.
  - `apps/api/package.json` — script `test:vn-tz`; `package.json` gốc — `test` chạy thêm `test:vn-tz`.
- Review (quick, 1 lượt): 3 phát hiện. Patch 2 (medium: `endOfVnDay` parse chặt `yyyy-MM-dd`; low: `test:vn-tz` trỏ thẳng hai file spec). Hoãn 1 (low: đồng bộ architecture.md 6.1). Không bác bỏ phát hiện nào.
- Follow-up review recommendation: false — patch theo verdict: high 0, medium 1, low 1; không có patch high và chỉ một patch medium.
- Kiểm thử: `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 256, api 434 với `TZ=UTC`, admin 258, `test:vn-tz` 74 test / 2 suite với `TZ=Asia/Ho_Chi_Minh`, test khẳng định múi giờ chạy cả hai lần); `pnpm --filter api test:e2e -- staff audit-logs` xanh (2 suite, 52 test). Trước review, toàn bộ e2e 21 suite / 299 test xanh.
- Rủi ro còn lại: architecture.md 6.1 còn ghi `VN` và `fromISO` (đã hoãn, có Notes ở Story 2.11). Mã chạy thật của api đọc shared từ `dist`, cần build shared trước (`pnpm dev` đã làm). Kiểm tra thủ công VietQR không áp dụng cho story này.
