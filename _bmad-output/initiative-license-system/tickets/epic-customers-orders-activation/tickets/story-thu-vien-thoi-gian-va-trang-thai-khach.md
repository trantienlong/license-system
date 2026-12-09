---
id: 1
type: story
title: "Thư viện thời gian và trạng thái khách"
parent: epic-customers-orders-activation
covers: [R1]
after: []
refined: true
hitl: false
risk: high
---

# Thư viện thời gian và trạng thái khách

## Description

Backend có một bộ hàm thời gian theo giờ VN và hàm trạng thái khách, cho kết quả như nhau ở mọi múi giờ máy chủ. Story 2.4, 2.7, 2.9, 2.10, 2.11 gọi các hàm này để tính hạn, số ngày còn lại và trạng thái, không tự cộng ngày (AGENTS.md quy tắc 3). Story không có endpoint.

## Requirements

1. **Cộng thời hạn khi còn hạn và khi đã hết hạn** (R1; TCCN 1, 2; FR-46)
   **Given** khách A còn hạn tới 10/01 23:59:59 giờ VN, khách B đã hết hạn từ 05/01, hôm nay là 08/01
   **When** `computeNewExpiry` cộng 1 tháng cho từng khách
   **Then** hạn mới của A là 10/02 23:59:59 giờ VN, của B là 08/02 23:59:59 giờ VN
   **And** cộng N ngày và cộng N năm cũng cho 23:59:59 giờ VN của ngày đích

2. **Cuối tháng và năm nhuận** (R1; TCCN 2, 4; FR-46)
   **Given** hạn 31/01 của một năm thường, 31/01 của một năm nhuận, và hạn 29/02
   **When** cộng 1 tháng cho hai hạn đầu, cộng 1 năm cho hạn 29/02, và cộng tiếp 1 tháng cho kết quả 28/02
   **Then** lần lượt được 28/02, 29/02, 28/02 năm sau
   **And** 31/01 + 1 tháng = 28/02, rồi + 1 tháng = 28/03, không quay lại ngày 31 (hệ quả đã chấp nhận, PRD FR-46)

3. **Ranh giới 23:59:59** (R1; TCCN 2)
   **Given** khách có hạn 10/01 23:59:59 giờ VN
   **When** gia hạn 1 tháng lúc 10/01 23:59:58 giờ VN, và lúc 11/01 00:00:00 giờ VN
   **Then** lần đầu cộng từ ngày hết hạn (10/02), lần sau cộng từ hôm nay (11/02)
   **And** `customerStatus` trả `EXPIRED` từ đúng mốc hạn trở đi; `daysLeft` là 0 trong ngày 10/01 và -1 từ 11/01 00:00:00 giờ VN

4. **Không phụ thuộc múi giờ máy chủ** (R1; TCCN 2; C5)
   **Given** cùng một bộ test vector
   **When** chạy test của `vnTime` và `customerStatus` với `TZ=UTC`, rồi với `TZ=Asia/Ho_Chi_Minh`
   **Then** cả hai lần đều xanh với cùng kết quả

5. **Ngày theo giờ VN** (R1; TCCN 1, 4)
   **Given** mốc 31/12/2026 17:30 UTC (01/01/2027 00:30 giờ VN)
   **When** gọi `vnDate`, `vnStartOfDay` với mốc đó, và `endOfVnDay('2027-01-03')`
   **Then** `vnDate` cho ngày 01/01/2027; `vnStartOfDay` cho 01/01/2027 00:00:00 giờ VN (31/12/2026 17:00:00 UTC)
   **And** `endOfVnDay('2027-01-03')` cho 03/01/2027 23:59:59 giờ VN (16:59:59 UTC)

6. **Trạng thái khách** (R1; TCCN 1, 4; FR-23; architecture 6.2)
   **Given** `warnDays` = 2 và tám khách: đã xóa mềm, bị khóa, chưa có hạn, đã hết hạn, trả phí còn 2 ngày, dùng thử còn 1 ngày, dùng thử còn 3 ngày, trả phí còn 10 ngày
   **When** gọi `customerStatus` cho từng khách
   **Then** lần lượt nhận `DELETED`, `LOCKED`, `PENDING_PAYMENT`, `EXPIRED`, `EXPIRING_SOON`, `EXPIRING_SOON`, `TRIAL`, `ACTIVE`
   **And** khách vừa xóa mềm vừa bị khóa nhận `DELETED`; khách bị khóa đã hết hạn nhận `LOCKED`

7. **Bộ test vector dùng chung** (R1; TCCN 3)
   **Given** bộ test vector cộng hạn đặt trong `packages/shared`
   **When** test của api chạy
   **Then** `computeNewExpiry` đạt mọi vector của bộ này
   **And** nếu có hàm dayjs tương đương ở web admin thì hàm đó chạy cùng bộ vector; giao diện hiện "Hết hạn dự kiến" theo `newExpiresAt` của `POST /orders/quote` (kiểm tra ở Story 2.7, 2.9)

## Boundaries

- Story không có endpoint, không đổi schema. Hiện hạn và trạng thái trên giao diện thuộc Story 2.4, 2.7, 2.9, 2.10.
- Envelope của License API không dùng `customerStatus` để đặt `status` (architecture 6.2, 8.1; Story 3.3).
- Must not change: số đơn và doanh thu tháng của trang Nhân viên (`vnMonthRange`, Story 1.10).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 2, Story 2.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 6.1, 6.2, 13
- prd — docs/planning/PRD.md mục 5.3 (FR-23), 5.5 (FR-46)
- decision — _bmad-output/initiative-license-system/initiative-license-system.md, section Notes (Decision 2026-12-05, architect-review mục 1.10 và 3.13)

## Notes

- Đường file theo architecture 6.1, 6.2: `apps/api/src/common/time/vnTime.ts` (cạnh `clock.ts` đã có) và `customers/customer-status.ts`. Enum `CustomerStatus` đã có trong `packages/shared/src/enums.ts` (Story 1.5); `StatusTag`, `DaysLeftTag` ở web admin nhận `status`, `daysLeft` do server tính.
- Lệnh `test` của api, shared, admin đều đặt sẵn `TZ=UTC` (các `package.json`). TCCN 2 cần thêm một lần chạy test `vnTime` với `TZ=Asia/Ho_Chi_Minh` (ví dụ script riêng, hoặc test chạy tiến trình con với TZ khác); ghi cách làm vào Dev Notes.
- architecture 6.1 chỉ có mã mẫu `computeNewExpiry`, `endOfVnDay`, `daysLeft`. Assumption: `vnDate(d)` trả ngày lịch giờ VN dạng `YYYY-MM-DD` (Story 3.3 dùng cho `UsageDaily.date`), `vnStartOfDay(d)` trả `Date` lúc 00:00:00 giờ VN của ngày đó.
- `apps/api/src/modules/staff/staff-month.ts` (`vnMonthRange`) có ghi chú "Story 2.1 gom các helper ngày VN vào `common/time/vnTime.ts`". Được chuyển hàm này sang `vnTime.ts`; e2e `staff` phải xanh, không đổi số liệu. Story 2.2 sửa tiếp module `staff` nên chờ story này.
- Kiểm tra thêm (risk high): đối chiếu tay ba ví dụ của PRD FR-46 và chạy vector với `now` cách mốc hạn ±1 ms quanh 23:59:59 và quanh 00:00:00 giờ VN.
