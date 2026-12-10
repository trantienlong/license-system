---
id: 4
type: story
title: "Tạo khách và danh sách khách"
parent: epic-customers-orders-activation
covers: [R4]
after: [1, 2, 3]
refined: true
hitl: false
risk: medium
---

# Tạo khách và danh sách khách

## Description

Nhân viên và Admin tạo khách chưa kích hoạt và xem danh sách khách trong phạm vi, có tìm kiếm, bộ lọc, số đếm từng thẻ lọc nhanh, trạng thái và số ngày còn lại do server tính (Story 2.1, 2.2). Phần 2 (kích hoạt) của Drawer Tạo khách được nối vào ở Story 2.7 (Chờ thanh toán), 2.9 (Kích hoạt ngay), 2.10 (Dùng thử).

## Requirements

1. **Tạo khách chưa kích hoạt** (R4; TCCN 1, 2; FR-20)
   **Given** STAFF A đăng nhập, chưa có khách nào
   **When** `POST /api/admin/customers` với họ tên, username `Khach.Mot`, mật khẩu, SĐT, email, ghi chú, số máy, không có `activation`
   **Then** khách có `code` `KH000001`, username `khach.mot`, `createdById = ownerId = A`, `expiresAt` null, trạng thái `PENDING_PAYMENT`
   **And** mật khẩu lưu dạng băm Argon2id; khách tạo tiếp theo nhận `KH000002`

2. **Username trùng** (R4; TCCN 1)
   **Given** khách chưa xóa `khach.mot` và khách đã xóa mềm `binh`
   **When** tạo khách `KHACH.MOT`, rồi tạo khách `binh`
   **Then** lần đầu nhận `409 USERNAME_TAKEN`
   **And** lần sau tạo được

3. **Trường `activation` mở rộng được** (R4; TCCN 2)
   **Given** body tạo khách có trường `activation` tùy chọn
   **When** gửi không có `activation`, rồi gửi một giá trị story này chưa hỗ trợ (`PENDING`, `ACTIVATE_NOW`, `TRIAL`)
   **Then** lần đầu tạo khách chưa kích hoạt
   **And** lần sau nhận `400 VALIDATION_ERROR`, không tạo khách (Story 2.7, 2.9, 2.10 thêm từng giá trị mà không đổi phần còn lại của API)

4. **Danh sách, tìm kiếm, bộ lọc** (R4; TCCN 3; FR-22)
   **Given** 25 khách ở mọi trạng thái, thuộc hai gói, của hai nhân viên
   **When** `GET /customers` tìm theo mã, tên, username, SĐT; lọc trạng thái, gói, `ownerId`, khoảng ngày hết hạn; sắp xếp; `page=2&pageSize=10`
   **Then** nhận `{ items, total, page, pageSize }` đúng bộ lọc, `total` đếm mọi khách khớp chứ không chỉ trang hiện tại
   **And** mỗi dòng có `status`, `daysLeft`, `activeDevices`, `createdBy {id, fullName}`, `owner {id, fullName}`

5. **Nhân viên không thấy người tạo, người phụ trách** (R4; TCCN 3; PRD mục 3)
   **Given** STAFF A
   **When** `GET /customers`, kể cả khi gửi `ownerId` của B
   **Then** chỉ nhận khách của A
   **And** dòng không có `createdBy`, `owner`

6. **Số đếm thẻ lọc nhanh** (R4; TCCN 4; FR-22, FR-23)
   **Given** trong phạm vi có khách mỗi trạng thái, gồm một khách dùng thử còn ≤ `warnDays` ngày (tạo thẳng qua Prisma)
   **When** `GET /customers`
   **Then** phản hồi kèm số đếm cho Tất cả, Đang hoạt động, Dùng thử, Sắp hết hạn, Hết hạn, Chờ thanh toán, Bị khóa
   **And** khách thử sắp hết hạn được đếm ở cả Dùng thử và Sắp hết hạn; số đếm chỉ tính khách trong phạm vi

7. **Ma trận phạm vi** (R4; TCCN 6; C1)
   **Given** khách của A và của B
   **When** B gọi danh sách, đọc số đếm, tìm theo mã, tên, username của khách A
   **Then** khách A không xuất hiện ở đâu, số đếm không tính khách A
   **And** ma trận phạm vi có dòng cho `GET /customers` và `POST /customers`

8. **Trang Danh sách khách** (R4; TCCN 5; UX 3.3)
   **Given** người dùng mở `/customers`
   **When** tìm, lọc, đổi thẻ lọc nhanh (Segmented có số đếm)
   **Then** bảng có cột Mã, Họ tên / username, Gói, Hết hạn (ngày + `DaysLeftTag`), Trạng thái (`StatusTag`), Máy (đang dùng / tối đa), Đăng nhập cuối, Thao tác [Xem]; ADMIN có thêm cột Người tạo, Người phụ trách và bộ lọc Người phụ trách, STAFF không có
   **And** bảng rỗng hiện "Chưa có khách nào. Tạo khách đầu tiên" kèm nút [+ Tạo khách]; đang tải, lỗi theo UX mục 5

9. **Drawer Tạo khách, phần Thông tin** (R4; TCCN 5; UX 3.4 mục 1, 3)
   **Given** người dùng bấm [+ Tạo khách]
   **When** nhập Họ tên, Username, Mật khẩu (nút sinh ngẫu nhiên và nút sao chép), SĐT, Email, Ghi chú, Số máy tối đa, rồi bấm [Tạo khách]
   **Then** Drawer rộng 560px đóng lại, khách mới có trong danh sách
   **And** lỗi kiểm tra hiện ở đúng ô (username trùng hiện ở ô Username); [Hủy] đóng Drawer không tạo gì

10. **Nhật ký** (R4; C6)
    **Given** khách vừa tạo ở trên
    **When** ADMIN xem trang Nhật ký
    **Then** có một bản ghi tạo khách gắn với khách đó
    **And** bản ghi không chứa mật khẩu hay hash

## Boundaries

- Phần 2 (kích hoạt) của Drawer: Story 2.7, 2.9, 2.10. Thành công thì về trang chi tiết (UX 3.4 bước 3) khi Story 2.5 có trang.
- Xuất Excel và thao tác hàng loạt "Xuất Excel" (FR-28): Story 6.1. Chọn nhiều dòng và "Chuyển người phụ trách": Story 2.11.
- Nút [Gia hạn] trên dòng: Story 2.9. Menu ⋯ (Khóa, Reset mật khẩu, Xóa): Story 2.5; Chuyển người phụ trách: Story 2.11.
- "Đăng nhập cuối" và số máy đang dùng có dữ liệu thật từ Story 3.2.
- Must not change: mọi route `/staff*` và số khách trên trang Nhân viên (Story 1.10, 2.2).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-customers-orders-activation/epic-customers-orders-activation.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 2, Story 2.4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1, 3.3, 3.4, 5
- architecture — docs/planning/architecture.md mục 5 (`Customer`, khối SQL thêm tay), 6.2, 6.3, 7, 7.1 (Khách)
- prd — docs/planning/PRD.md mục 3, 5.3 (FR-20, FR-22, FR-23)

## Notes

- Open question: quy tắc username và mật khẩu của khách. Tài liệu chỉ nói username chữ thường, duy nhất trong khách chưa xóa. Phương án: (a) dùng quy tắc của nhân viên: `STAFF_USERNAME_PATTERN` (`packages/shared/src/schemas/staff.ts`), tối đa `ADMIN_USERNAME_MAX_LENGTH`, mật khẩu ≥ `ADMIN_PASSWORD_MIN_LENGTH` (8); (b) quy tắc riêng cho khách. Build không người giám sát làm theo (a), đặt schema trong `packages/shared` để Story 3.6 (đổi mật khẩu trong phần mềm) dùng lại.
- Open question: số đếm thẻ lọc nhanh có áp các bộ lọc khác (tìm kiếm, gói, người phụ trách, khoảng ngày) không. Phương án: (a) chỉ theo phạm vi, đúng chữ TCCN 4; (b) theo mọi bộ lọc trừ trạng thái. Build không người giám sát làm theo (a).
- Assumption: STAFF gửi `ownerId` thì bị bỏ qua, giống `staffId` với STAFF ở `/stats` (architecture 7.1).
- Assumption: ô Số máy tối đa mặc định lấy `license.defaultMaxDevices` (Setting, mặc định 1; PRD FR-20 "mặc định theo gói hoặc cấu hình").
- Assumption: `activeDevices` là số `Device` của khách có `revokedAt` null (bảng có từ Story 1.2, được ghi từ Story 3.2).
- Thêm `AuditEntityType` `Customer` thì `@ts-expect-error` ở `apps/api/src/common/audit/audit.service.spec.ts` (dòng "'Customer' chưa có trong AuditEntityType") hết tác dụng và `pnpm typecheck` báo lỗi: đổi test đó sang một loại chưa có. Mọi audit về khách đặt `customerId` (`AuditEntry.customerId`) để Story 2.5 lọc nhật ký của khách.
- `customer_code_seq` có từ migration init (Story 1.2; mã = `'KH' || lpad(nextval, 6, '0')`, architecture mục 5); username khách có unique index một phần, vi phạm (P2002) trả `409 USERNAME_TAKEN` như `StaffService.create`. Tiện ích e2e `createCustomer` (`apps/api/test/support/sales-data.ts`) đặt mã `KH9xxxxx` thẳng qua Prisma, không qua sequence.
- Dùng lại: `hashPassword` (`apps/api/src/common/auth/password.ts`), `PHONE_PATTERN`, `trimmedText` (`packages/shared/src/schemas/fields.ts`), `Paginated`, `useWarnDays` (`apps/admin/src/hooks/use-warn-days.ts`), `StatusTag` (prop `isTrial` để hiện hai Tag ở Story 2.10), `DaysLeftTag`. `/customers` đã có trong `PAGES` với trang giữ chỗ.
- Story 2.2: `CustomerScopeService.customerWhere` / `orderWhere` trả `{ AND: [scope, extra] }` (khác dạng phẳng của architecture 6.3): truyền bộ lọc qua tham số `extra`, không trải (`...`) kết quả rồi thêm khóa `AND` (mất phạm vi). Dòng ma trận ở `apps/api/test/scope-matrix.e2e-spec.ts`; route ghi mà nhiều vai trò cùng thành công (ví dụ `POST /customers`) khai báo `ScopeRow` riêng cho từng vai trò thay vì `rows()`.
