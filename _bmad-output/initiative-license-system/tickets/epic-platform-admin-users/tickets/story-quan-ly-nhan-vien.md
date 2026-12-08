---
id: 10
type: story
title: "Quản lý nhân viên"
parent: epic-platform-admin-users
covers: [R10]
after: [5, 6, 8]
refined: true
hitl: false
risk: medium
---

# Quản lý nhân viên

## Description

Admin quản lý vòng đời tài khoản nhân viên trên trang Nhân viên: tạo, sửa, bật / tắt, reset mật khẩu, xóa mềm. Dựa vào cơ chế chặn tài khoản của Story 1.4 và buộc đổi mật khẩu của Story 1.6; email nhân viên dùng cho Story 1.7.

## Requirements

1. **Tạo nhân viên** (R10; TCCN 1, 7; FR-10)
   **Given** ADMIN ở trang Nhân viên
   **When** tạo nhân viên với họ tên, username `An.Nguyen`, mật khẩu tạm, SĐT, Zalo, email, tỉ lệ hoa hồng
   **Then** username lưu `an.nguyen`, `mustChangePassword=true`, nhân viên hiện trong bảng
   **And** email sai định dạng bị từ chối với `VALIDATION_ERROR`; bỏ trống email thì vẫn tạo được

2. **Username trùng** (R10; TCCN 1)
   **Given** đã có tài khoản web admin chưa xóa `an.nguyen`, và một tài khoản đã xóa mềm `binh`
   **When** tạo nhân viên `AN.NGUYEN`, rồi tạo nhân viên `binh`
   **Then** lần đầu nhận `409 USERNAME_TAKEN`
   **And** lần sau tạo được

3. **Sửa và chỉ ADMIN** (R10; TCCN 1; FR-11)
   **Given** một nhân viên
   **When** ADMIN sửa họ tên, SĐT, Zalo, email, tỉ lệ hoa hồng; và STAFF gọi bất kỳ endpoint `/staff`
   **Then** thay đổi hiện trong bảng
   **And** STAFF nhận 403

4. **Bật / tắt** (R10; TCCN 2; FR-11)
   **Given** nhân viên đang đăng nhập
   **When** Admin tắt Switch "Kích hoạt"
   **Then** trong ≤ 30 giây request của nhân viên bị từ chối và họ về trang đăng nhập
   **And** Admin bật lại thì nhân viên đăng nhập được

5. **Reset mật khẩu** (R10; TCCN 3; FR-11)
   **Given** một nhân viên
   **When** Admin bấm [Reset mật khẩu]
   **Then** modal hiện mật khẩu tạm một lần, có nút sao chép; đóng modal thì không xem lại được
   **And** nhân viên đăng nhập bằng mật khẩu tạm bị buộc đổi mật khẩu

6. **Số liệu trên bảng** (R10; TCCN 4; FR-12)
   **Given** dữ liệu seed tạo thẳng qua Prisma: khách và đơn của hai nhân viên, có đơn ở ranh giới đầu tháng giờ VN
   **When** Admin mở trang Nhân viên
   **Then** cột số khách phụ trách, số đơn và doanh thu tháng này của từng nhân viên khớp số tính tay theo quy tắc đã chốt (xem Notes)
   **And** tiền hiện bằng `Money`

7. **Xóa nhân viên** (R10; TCCN 5; FR-14)
   **Given** nhân viên A còn 2 khách phụ trách, nhân viên B không còn khách
   **When** Admin xóa A, rồi xóa B
   **Then** xóa A nhận `409 STAFF_HAS_CUSTOMERS` với số khách 2 trong `details`
   **And** B bị xóa mềm, biến khỏi bảng và đăng nhập nhận `403 ACCOUNT_DISABLED`

8. **Ghi audit** (R10; TCCN 6; C1)
   **Given** các thao tác tạo, sửa, bật / tắt, reset mật khẩu, xóa ở trên
   **When** xem trang Nhật ký
   **Then** mỗi thao tác có một bản ghi, không chứa mật khẩu

## Boundaries

- Chuyển khách giữa nhân viên (FR-13) thuộc Story 2.11; khôi phục nhân viên từ thùng rác thuộc Story 7.1.
- Ngắt WebSocket khi tắt / xóa nhân viên thuộc Story 5.2 (TCCN 5).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R10)
- epics — docs/planning/epics.md › Epic 1, Story 1.10 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Nhân viên)
- architecture — docs/planning/architecture.md mục 5 (`AdminUser`), 7.1 (Nhân viên), 10, 11
- prd — docs/planning/PRD.md mục 5.2

## Notes

- Unknown (đã giải quyết bằng Decision ngay dưới): TCCN 4 chờ hai câu: doanh thu tháng này (và số đơn) của nhân viên tính theo người tạo đơn hay người phụ trách hiện tại (architect-review mục 2.9, chờ PM); "số đơn" là trong tháng này hay tổng (PRD FR-12 không rõ). Thêm nữa ux-design mục 3.12 không có cột Số đơn, còn PRD FR-12 và epics.md Story 1.10 TCCN 4 có. Entry 1.10 bị chặn tới khi có Decision.
- Decision (2026-12-05): đã chốt cả hai câu. Doanh thu và số đơn tính theo `Order.creditedToId` (nhân viên xác nhận thu tiền, hoặc người tạo đơn khi Admin xác nhận thay); "số đơn" là đơn hoàn tất trong tháng này (giờ VN); ux-design 3.12 đã thêm cột Số đơn tháng. Story này thêm migration cột `creditedToId` và index `(creditedToId, paidAt)`, test bằng dữ liệu seed (epics.md Story 1.10 TCCN 8). (architect-review mục 2.9)
- Story 1.4: tắt, xóa mềm, đổi vai trò hay reset mật khẩu nhân viên phải gọi AdminUserCache.invalidate(id) (common/auth/admin-user.cache.ts; không thì access token cũ còn dùng được tới 30 giây) và thu hồi mọi refresh token của nhân viên trong một transaction gọi lockUserTokens(tx, adminUserId) trước (hàm export từ modules/admin-auth/refresh-tokens.service.ts), rồi updateMany theo adminUserId. Không dùng RefreshTokensService.revokeFamily (chỉ thu hồi một họ, service không được export). Login không lấy khóa này; refresh sau đó vẫn trả 403 vì rotate kiểm tra lại user.
- Mọi thao tác nhân viên ghi audit bằng AuditService.log, thêm hằng số và nhãn vào packages/shared/src/audit-actions.ts (entityType AdminUser đã có). Ô lọc người thực hiện của trang Nhật ký dùng GET /audit-logs/actors, không cần StaffSelect (Story 1.8).
- Story 1.6: reset mật khẩu nhân viên bật mustChangePassword, gọi lockUserTokens(tx, id) rồi RefreshTokensService.revokeUserTokensIn(tx, id) trong cùng transaction, sau commit AdminUserCache.invalidate(id). JwtAdminGuard đã trả 403 MUST_CHANGE_PASSWORD và web admin tự chuyển sang /change-password khi nhận mã này.
