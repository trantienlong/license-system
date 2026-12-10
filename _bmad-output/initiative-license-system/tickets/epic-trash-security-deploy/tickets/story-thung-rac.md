---
id: 1
type: story
title: "Thùng rác"
parent: epic-trash-security-deploy
covers: [R1]
after: ['1.10', '2.2', '2.3', '2.5', '2.6', '2.9', '3.2', '3.3', '3.5', '5.2', '6.1']
refined: true
hitl: false
risk: high
---

# Thùng rác

## Description

Admin và nhân viên mở trang Thùng rác (UX 3.12) thấy bản ghi đã xóa mềm theo loại: khách, nhân viên, gói, mã giảm giá, thông báo app (FR-125, D9); nhân viên chỉ thấy khách của mình. Khôi phục đưa bản ghi về nguyên trạng (khách giữ hạn và thiết bị, phiên cũ bị kết thúc, FR-126); chỉ Admin xóa vĩnh viễn, khách bị xóa kèm đơn, thiết bị, phiên, sự kiện đăng nhập, sử dụng trong một transaction, nhật ký giữ lại. Story dùng phần xóa mềm của Story 1.10, 2.3, 2.5, 2.6, 3.5, `includeDeleted` của `CustomerScopeService` (Story 2.2) và `ExportService` (Story 6.1) cho `format=xlsx`; Story 7.2 đưa các route này vào kiểm thử bảo mật.

## Requirements

1. **Danh sách thùng rác theo loại và phạm vi** (R1; TCCN 1; C1)
   **Given** nhân viên A có 2 khách đã xóa mềm (xóa lúc khác nhau) và 1 khách chưa xóa; nhân viên B có 1 khách đã xóa mềm; có 1 nhân viên, 1 gói, 1 mã giảm giá, 1 thông báo app đã xóa mềm và mỗi loại có thêm bản ghi chưa xóa
   **When** A gọi `GET /trash?type=customer`; ADMIN gọi `GET /trash?type=` lần lượt `customer`, `staff`, `plan`, `discount`, `announcement`; A gọi `GET /trash?type=staff`
   **Then** A nhận đúng 2 khách của mình dạng `{ items, total, page, pageSize }`, xóa sau đứng trước; ADMIN nhận 3 khách và đúng 1 bản ghi ở mỗi loại còn lại; không danh sách nào có bản ghi chưa xóa
   **And** A nhận `403` với mọi `type` khác `customer`; `type` sai hoặc thiếu nhận `400 VALIDATION_ERROR`; chưa đăng nhập nhận `401`; ma trận phạm vi có dòng cho `GET /trash` (mỗi `type`), `POST /trash/:type/:id/restore`, `DELETE /trash/:type/:id` và `GET /trash?format=xlsx`

2. **Khôi phục khách nguyên trạng** (R1; TCCN 2; FR-126; C2, C3)
   **Given** khách K của A có hạn 31/12/2026 23:59:59 giờ VN, `maxDevices` 2, 2 thiết bị chưa thu hồi và 1 phiên phần mềm đang mở, rồi bị xóa mềm (Story 2.5)
   **When** A gọi `POST /trash/customer/<K>/restore`
   **Then** K hiện lại trong `GET /customers` của A với cùng `expiresAt`, `maxDevices`, trạng thái khóa, gói, người phụ trách và 2 thiết bị như trước khi xóa; K không còn trong `GET /trash?type=customer`
   **And** phiên cũ có `endedAt` và `endReason = ACCOUNT_DELETED`; gọi `POST /api/client/license/check` bằng token phiên cũ nhận `401 SESSION_REVOKED`; đăng nhập lại từ máy cũ thành công mà không chiếm thêm suất máy; nhật ký có một dòng `CUSTOMER_RESTORE` của A với `customerId` = K

3. **Khôi phục ngoài phạm vi hoặc không có trong thùng rác** (R1; TCCN 2; C1)
   **Given** khách K của A đã xóa mềm; khách C của A chưa xóa
   **When** B gọi `POST /trash/customer/<K>/restore`; A gọi `POST /trash/customer/<C>/restore`; A gọi với id không tồn tại; A gọi `POST /trash/staff/<id nhân viên đã xóa>/restore`
   **Then** ba lượt đầu nhận `404 NOT_FOUND`, lượt cuối nhận `403`
   **And** không bản ghi nào đổi và không có dòng nhật ký mới

4. **Trùng username hoặc mã khi khôi phục** (R1; TCCN 2)
   **Given** khách `an01` đã xóa mềm rồi một khách mới được tạo với `an01`; nhân viên `nv01` đã xóa mềm rồi một nhân viên mới `nv01`; mã `TET2027` đã xóa mềm rồi một mã mới `TET2027`
   **When** khôi phục từng bản ghi cũ
   **Then** lần lượt nhận `409 USERNAME_TAKEN`, `409 USERNAME_TAKEN`, `409 DISCOUNT_CODE_TAKEN` với `message` tiếng Việt; bản ghi cũ vẫn ở thùng rác
   **And** khôi phục chạy song song với tạo bản ghi mới cùng username hoặc mã thì một bên thành công, bên kia nhận 409, không có `500`

5. **Khôi phục nhân viên, gói, mã giảm giá, thông báo app** (R1; TCCN 2; FR-125; C3)
   **Given** ADMIN; một nhân viên, một gói (đang là gói mặc định khi gia hạn lúc bị xóa, sau đó chưa gói nào được đặt mặc định), một mã giảm giá, một thông báo app đang trong thời gian hiệu lực, cả bốn đã xóa mềm
   **When** ADMIN khôi phục từng bản ghi
   **Then** mỗi bản ghi hiện lại ở danh sách của trang tương ứng với dữ liệu như trước khi xóa; nhân viên khôi phục đăng nhập được ngay bằng mật khẩu cũ (refresh token cũ không dùng lại được); gói khôi phục đứng cuối thứ tự và cả hệ thống vẫn có tối đa một gói mặc định; thông báo khôi phục lại có trong phản hồi check của khách thuộc đối tượng
   **And** mỗi thao tác có đúng một dòng nhật ký `STAFF_RESTORE`, `PLAN_RESTORE`, `DISCOUNT_CODE_RESTORE`, `ANNOUNCEMENT_RESTORE` (tên hằng theo `audit-actions.ts`, có nhãn tiếng Việt)

6. **Xóa vĩnh viễn khách** (R1; TCCN 3; C3)
   **Given** khách K đã xóa mềm có 2 đơn (1 `COMPLETED` có ảnh biên lai trong `UPLOAD_DIR`, 1 `CANCELLED`), 2 thiết bị, 3 phiên, 5 `LoginEvent`, 4 dòng `UsageDaily`, thông báo web về K và các dòng nhật ký về K; khách khác có dữ liệu tương tự
   **When** ADMIN gọi `DELETE /trash/customer/<K>`
   **Then** K, đơn, thiết bị, phiên, `LoginEvent`, `UsageDaily` và thông báo web của K không còn trong DB; file ảnh biên lai của các đơn đó bị xóa khỏi `UPLOAD_DIR`; dữ liệu của khách khác không đổi (so số dòng từng bảng trước và sau)
   **And** mọi dòng `AuditLog` cũ về K còn nguyên và có thêm một dòng `CUSTOMER_PURGE`; khi một bước xóa lỗi (giả lập trong test) thì không dòng nào bị xóa; STAFF gọi `DELETE` nhận `403`; xóa vĩnh viễn khách chưa xóa mềm nhận `404`

7. **Xóa vĩnh viễn nhân viên, gói, mã giảm giá, thông báo app** (R1; TCCN 3; Open question ở Notes, phương án a)
   **Given** nhân viên X đã xóa mềm không còn bản ghi nào trỏ tới (khách, đơn, thông báo app, nhân viên khác) và nhân viên Y đã xóa mềm từng tạo khách hoặc từng tạo, xác nhận hay được tính doanh số một đơn; gói P1 đã xóa mềm chưa có đơn và gói P2 đã xóa mềm có đơn; mã D1 đã xóa mềm chưa có đơn và mã D2 đã xóa mềm có đơn; một thông báo app đã xóa mềm
   **When** ADMIN gọi `DELETE /trash/:type/:id` cho từng bản ghi
   **Then** X bị xóa hẳn cùng refresh token, link đặt lại mật khẩu và thông báo web của X, trang Nhật ký vẫn hiện các dòng cũ của X với "Tài khoản đã xóa"; Y nhận `409 STAFF_IN_USE`; P1 bị xóa hẳn, P2 nhận `409 PLAN_HAS_ORDERS`; D1 bị xóa hẳn, D2 nhận `409 DISCOUNT_CODE_HAS_ORDERS`; thông báo bị xóa hẳn
   **And** mỗi lần xóa thành công có một dòng nhật ký `*_PURGE` đúng loại; mã lỗi mới có trong `packages/shared` với thông điệp tiếng Việt; bản ghi bị từ chối vẫn ở thùng rác

8. **Xuất Excel thùng rác** (R1; Notes của epic-stats-reports; architecture 7; C1)
   **Given** dữ liệu như TCCN 1
   **When** A gọi `GET /trash?type=customer&format=xlsx`; ADMIN gọi `GET /trash?type=<từng loại>&format=xlsx`; A gọi `GET /trash?type=staff&format=xlsx`
   **Then** mỗi file `.xlsx` có cùng số dòng và cùng thứ tự với JSON cùng tham số, ghi bằng `ExportService` của Story 6.1, tên file `thung-rac_<ngày giờ VN, YYYY-MM-DD>.xlsx`
   **And** lượt cuối nhận `403` như JSON

9. **Trang Thùng rác** (R1; TCCN 4; UX 2, 3.12, 5)
   **Given** ADMIN và STAFF đã đăng nhập web admin
   **When** mỗi người mở `/trash` từ menu "Thùng rác"
   **Then** ADMIN thấy các tab Khách hàng, Nhân viên, Gói & giá, Mã giảm giá, Thông báo app, mỗi dòng có [Khôi phục] và [Xóa vĩnh viễn]; STAFF chỉ thấy danh sách khách của mình, không có tab khác và không có [Xóa vĩnh viễn]
   **And** [Khôi phục] hỏi xác nhận, thành công thì dòng biến mất và hiện thông báo thành công; lỗi `409` hiện `message` của server; [Xóa vĩnh viễn] mở hộp xác nhận nút đỏ nêu rõ dữ liệu sẽ mất và không hoàn tác được; bảng rỗng, đang tải, lỗi theo UX 5

## Boundaries

- Xóa mềm từng loại là của Story 1.10 (nhân viên), 2.3 (gói), 2.5 (khách), 2.6 (mã giảm giá), 3.5 (thông báo app); story này không đổi các đường xóa đó. Khóa và xóa mềm khách không kết thúc phiên (Story 2.5); chỉ khôi phục mới kết thúc phiên cũ.
- `includeDeleted` chỉ dùng cho thùng rác; mọi danh sách và chi tiết khác vẫn loại bản ghi đã xóa (Story 2.2).
- Phiên bản app (`AppVersion`) không có `deletedAt`, không vào thùng rác (PRD FR-125; Story 3.4).
- Tự xóa vĩnh viễn sau 90 ngày: không làm (Open question ở Notes). Rà soát bảo mật toàn bộ route: Story 7.2.
- Must not change: `expiresAt` của khách khi khôi phục (C2); nhật ký không sửa, không xóa được (FR-122); envelope và bảng mã của Client API (architecture 8.5).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/epic-trash-security-deploy.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 7, Story 7.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 1 (màu xám cho đã xóa), 2 (menu Thùng rác), 3.12 (Thùng rác), 5
- architecture — docs/planning/architecture.md mục 5 (`deletedAt`, quan hệ, `SessionEndReason.ACCOUNT_DELETED`), 6.3, 7 (phân trang, `format=xlsx`), 7.1 (Thùng rác), 7.4 (`ClientSessionGuard`), 8.5
- prd — docs/planning/PRD.md mục 3 (Thùng rác: khôi phục, xóa vĩnh viễn), 5.13 (FR-120, FR-122), 5.14 (FR-125, FR-126), 7 (D9)
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 1.7 (index một phần), 2.11 (phạm vi cho thùng rác)
- decision — _bmad-output/initiative-license-system/tickets/epic-stats-reports/epic-stats-reports.md, section Notes (thùng rác tự thêm `format=xlsx`)
- rules — AGENTS.md quy tắc 1, 3, 7, 10

## Notes

- Open question: xóa vĩnh viễn nhân viên còn bị bản ghi khác trỏ tới. `Customer.createdById`, `ownerId`, `Order.createdById`, `confirmedById`, `creditedToId`, `Announcement.createdById` và `AdminUser.createdById` có khóa ngoại tới `AdminUser`, và PRD mục 2 nói người tạo không bao giờ đổi. Phương án: (a) chặn bằng mã mới `409 STAFF_IN_USE` (thông điệp tiếng Việt, `details` nêu loại bản ghi còn trỏ tới) khi nhân viên là người tạo hoặc người phụ trách của bất kỳ khách nào (kể cả khách trong thùng rác), hoặc là người tạo, người xác nhận, người được tính doanh số của bất kỳ đơn nào, hoặc là người tạo của thông báo app; không dùng lại `STAFF_HAS_CUSTOMERS` vì thông điệp của mã đó bảo chuyển khách, không đúng ở đây; `AdminUser.createdById` của nhân viên khác thì đặt về null; (b) cho xóa và đổi `createdById` sang người xóa; (c) giữ dòng `AdminUser` nhưng xóa thông tin cá nhân. Build không người giám sát làm theo (a) (TCCN 7).
- Open question: xóa vĩnh viễn gói hoặc mã giảm giá đã có đơn. Ticket Story 2.3 ghi "chặn xóa vĩnh viễn gói đã có đơn"; mã giảm giá chưa có quy tắc. Phương án: (a) chặn cả hai bằng `409 PLAN_HAS_ORDERS`, `409 DISCOUNT_CODE_HAS_ORDERS`; (b) cho xóa, đơn giữ giá trị đã chép và khóa ngoại về null. Build không người giám sát làm theo (a) (TCCN 7).
- Open question: `TrialDeviceUsage` của khách bị xóa vĩnh viễn. Phương án: (a) giữ, để máy đã dùng thử không được dùng thử lại (FR-56); (b) xóa cùng khách. Build không người giám sát làm theo (a); TCCN 3 không liệt kê bảng này.
- Open question: PRD FR-125 nói tự xóa vĩnh viễn sau 90 ngày "tắt theo mặc định", nhưng FR-132 không có tham số bật và epics.md không có TCCN. Phương án: (a) không làm, hệ thống luôn ở trạng thái tắt, báo PO / PM; (b) thêm tham số cấu hình và cron. Build không người giám sát làm theo (a).
- Open question: khôi phục khách có người phụ trách đã bị xóa mềm hoặc tắt (Story 1.10 chỉ chặn xóa nhân viên còn phụ trách khách chưa xóa). Phương án: (a) khôi phục nguyên trạng, chỉ ADMIN thấy, ADMIN chuyển người phụ trách bằng Story 2.11; (b) `409` cho tới khi chuyển người phụ trách; (c) chuyển cho người khôi phục. Build không người giám sát làm theo (a).
- Assumption: STAFF gọi `type` khác `customer` nhận `403` (PRD mục 3: nhân viên chỉ khôi phục khách của mình). Danh sách sắp `deletedAt` giảm dần, không có ô tìm; cột: khách (Mã, Họ tên, Username, Hết hạn; Người phụ trách chỉ ADMIN), nhân viên (Họ tên, Username, Vai trò), gói (Tên, Thời hạn, Giá), mã (Mã, Loại, Giá trị), thông báo (Tiêu đề, Đối tượng, Hiệu lực); mọi loại có cột Ngày xóa (giờ VN). Không có cột người xóa (schema không lưu; nhật ký có).
- Assumption: khôi phục giữ `isActive`, `locked`, `isDefaultRenewal` như lúc xóa; gói khôi phục lấy `sortOrder` = lớn nhất + 1. Xóa vĩnh viễn khách không trả lại lượt đã dùng của mã giảm giá (`usedCount`) và để lại khoảng trống số phiếu thu; doanh thu cũ của khách đó mất khỏi thống kê (hệ quả của TCCN 3, hộp xác nhận ở TCCN 9 nói rõ).
- Assumption: hằng nhật ký mới `CUSTOMER_RESTORE`, `CUSTOMER_PURGE`, `STAFF_RESTORE`, `STAFF_PURGE`, `PLAN_RESTORE`, `PLAN_PURGE`, `DISCOUNT_CODE_RESTORE`, `DISCOUNT_CODE_PURGE`, `ANNOUNCEMENT_RESTORE`, `ANNOUNCEMENT_PURGE` kèm nhãn tiếng Việt; `before` của `*_PURGE` là ảnh chụp ngắn (mã, tên, username, số đơn / thiết bị / phiên đã xóa), không có hash hay token. `audit-actions.spec.ts` ghim đủ tập hằng nên phải cập nhật.
- Index một phần đã có từ migration `20261204142715_init`: `AdminUser_username_active_key`, `Customer_username_active_key`, `DiscountCode_code_active_key` (`WHERE "deletedAt" IS NULL`). Khôi phục kiểm tra trước rồi vẫn bắt lỗi Prisma `P2002` để trả 409 khi chạy song song (TCCN 4). Username nhân viên là duy nhất trong mọi tài khoản admin; mã giảm giá lưu chữ hoa.
- Phạm vi: `CustomerScopeService.customerWhere(user, extra, { includeDeleted: true })` (`apps/api/src/common/scope/customer-scope.service.ts`) giữ điều kiện `ownerId` của STAFF; `findCustomerOrThrow`, `assertCanManage` hiện trả 404 cho khách đã xóa nên thùng rác cần đường tìm riêng có `includeDeleted`.
- Gói: đặt cờ mặc định giữ khóa tư vấn `lockPlans` và bỏ cờ ở mọi gói khác kể cả gói đã xóa mềm (plan Story 2.3), nên khôi phục cũng phải giữ khóa đó; `POST /plans/reorder` trả 409 khi tập id không khớp, nên phải tính lại thứ tự khi khôi phục. `DiscountCode.planIds` là mảng uuid không có khóa ngoại: xóa vĩnh viễn gói để nguyên các id đó (mã giới hạn gói đã xóa không áp cho gói nào; trang Mã giảm giá đã hiện "Gói đã xóa"), không xóa id khỏi mảng vì mảng rỗng nghĩa là mọi gói.
- Nhân viên: khôi phục và xóa vĩnh viễn gọi `AdminUserCache.invalidate` (`apps/api/src/common/auth/admin-user.cache.ts`) để guard không giữ trạng thái cũ 30 giây. `AuditLog`, `Order.createdById`, `Order.creditedToId`, `Announcement.createdById` không có khóa ngoại tới `AdminUser`; `RefreshToken`, `Notification.recipientId` có, nên xóa trong cùng transaction. `PasswordResetToken` không có quan hệ nhưng xóa theo `adminUserId`.
- Khách: `Device`, `ClientSession`, `Order` có khóa ngoại tới `Customer`; `LoginEvent`, `UsageDaily`, `TrialDeviceUsage` chỉ có cột `customerId`. `Notification.customer` có `onDelete: Cascade` từ Story 5.2 (kiểm lại lúc build; nếu chưa có thì xóa tay trong transaction). Ảnh biên lai xóa bằng `FileStorage.delete` (`apps/api/src/modules/files/file-storage.ts`, file không tồn tại thì bỏ qua) sau khi transaction commit; lỗi xóa file ghi log cảnh báo, không hoàn tác DB.
- Frontend: thay trang giữ chỗ `/trash` (menu đã có từ Story 1.5, STAFF cũng thấy); hook TanStack Query trong `apps/admin/src/api/`; không thêm nút Xuất Excel (UX 3.12 không có), endpoint vẫn nhận `format=xlsx`.
- Kiểm tra thêm (risk high): ngoài TCCN, gọi `restore` và `DELETE` bằng STAFF B với id của mọi bản ghi đã xóa của A và của ADMIN ở cả năm loại, và so số dòng mọi bảng trước và sau mỗi lần xóa vĩnh viễn ở TCCN 6, 7; ghi kết quả vào Dev Notes.
- Kiểm thử thủ công (người dùng làm sau, build không chờ): trên trình duyệt, xóa rồi khôi phục một khách, một gói đang là mặc định; xóa vĩnh viễn một khách có đơn và đọc hộp xác nhận; đăng nhập STAFF kiểm tra chỉ thấy khách của mình. Ghi kết quả vào Dev Notes.
