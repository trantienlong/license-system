---
id: 6
type: story
title: "Tài khoản, gia hạn, meta, đổi mật khẩu, đăng xuất (client)"
parent: epic-license-api
covers: [R6]
after: [2, 3, 4, '1.9', '2.3', '2.8', '2.9']
refined: true
hitl: false
risk: medium
---

# Tài khoản, gia hạn, meta, đổi mật khẩu, đăng xuất (client)

## Description

Phần mềm lấy được mọi dữ liệu cho các màn hình của Epic 4: thông tin tài khoản (UX 4.4), thông tin gia hạn kèm VietQR gói mặc định với nội dung "GH " + mã khách để khách tự chuyển khoản (UX 4.5), liên hệ hỗ trợ và logo công khai cho màn hình đăng nhập (UX 4.2); khách đổi được mật khẩu, kể cả khi bị buộc đổi (UX 4.8), và đăng xuất. Story tạo `POST /auth/change-password`, `POST /auth/logout` và mở chúng khỏi chặn `MUST_CHANGE_PASSWORD` của Story 3.2.

## Requirements

1. **Thông tin tài khoản** (R6; TCCN 1; FR-69; UX 4.4)
   **Given** khách K (gói G, `maxDevices` 2, một thiết bị đang dùng M1 và một thiết bị đã gỡ) có 6 đơn hoàn tất, 1 đơn chờ, 1 đơn đã void; người phụ trách A có tên, SĐT, Zalo
   **When** phiên của K trên M1 gọi `GET /api/client/account`
   **Then** nhận họ tên, mã khách, username, tên gói G, ngày kích hoạt đầu tiên, ngày hết hạn, số ngày còn lại, trạng thái, số máy đang dùng 1 / tối đa 2, tên máy M1
   **And** danh sách gia hạn gồm đúng 5 đơn hoàn tất mới nhất theo ngày thu tiền (không có đơn chờ, đơn void); người phụ trách gồm tên, SĐT, Zalo của A; không có trường mật khẩu hay dữ liệu khách khác

2. **Thông tin gia hạn** (R6; TCCN 2; FR-70; UX 4.5)
   **Given** cấu hình ngân hàng đã lưu; gói P1 (mặc định khi gia hạn, 200.000 ₫), P2 đang bán, P3 ngừng bán; khách K mã `KH000123`, người phụ trách A
   **When** phiên của K gọi `GET /api/client/renewal-info`
   **Then** nhận `plans` gồm P1, P2 theo thứ tự sắp xếp của gói; `bank` {bankName, accountNo, accountName}; `transferContent` "GH KH000123"; `defaultPlanId` P1; `support` của A
   **And** `qrPayload` là chuỗi VietQR có số tiền 200000 và nội dung "GH KH000123" đúng ngân hàng đã lưu; `qrPngBase64` giải mã ra ảnh PNG chứa đúng `qrPayload`

3. **Thiếu ngân hàng hoặc gói mặc định** (R6; TCCN 2; Open question ở Notes, phương án (a))
   **Given** lần một chưa cấu hình ngân hàng; lần hai ngân hàng đã lưu nhưng gói mặc định đã ngừng bán
   **When** phiên của K gọi `GET /api/client/renewal-info` mỗi lần
   **Then** cả hai lần nhận 200 với `plans`, `transferContent`, `support` như TCCN 2, và `defaultPlanId`, `qrPngBase64`, `qrPayload` null
   **And** `bank` null ở lần một, có dữ liệu ở lần hai

4. **Meta và logo công khai** (R6; TCCN 3; FR-130; UX 4.2)
   **Given** cấu hình công ty có tên, SĐT, Zalo, chưa có logo
   **When** gọi `GET /api/client/meta` và `GET /api/client/logo` không kèm token; rồi Admin tải logo PNG (Story 1.9) và gọi lại
   **Then** lần đầu `meta` trả `{supportPhone, supportZalo, companyName, logoUrl: null}` và `logo` trả 404
   **And** sau khi có logo, `logoUrl` khác null và `GET /api/client/logo` trả đúng ảnh với `Content-Type` `image/png`

5. **Đổi mật khẩu thường** (R6; TCCN 4; FR-73)
   **Given** phiên của K, K không bị buộc đổi mật khẩu
   **When** `POST /api/client/auth/change-password` thiếu mật khẩu hiện tại, sai mật khẩu hiện tại, mật khẩu mới ngắn hơn 8 ký tự; rồi đúng mật khẩu hiện tại và mật khẩu mới hợp lệ
   **Then** ba lần đầu lần lượt nhận `400 VALIDATION_ERROR` nêu trường `currentPassword`, `400 INVALID_CURRENT_PASSWORD`, `400 VALIDATION_ERROR` nêu trường `newPassword`; mật khẩu không đổi
   **And** lần sau nhận 204; đăng nhập bằng mật khẩu mới được, bằng mật khẩu cũ nhận `401 INVALID_CREDENTIALS`; phiên hiện tại vẫn check được

6. **Đổi mật khẩu bắt buộc** (R6; TCCN 4; Story 3.2 TCCN 6; UX 4.8)
   **Given** K có `mustChangePassword` = true và vừa đăng nhập
   **When** K gọi `GET /account` và `GET /renewal-info`, rồi `POST /auth/change-password {newPassword}` không có mật khẩu hiện tại, rồi check
   **Then** `GET /account`, `GET /renewal-info` nhận `403 MUST_CHANGE_PASSWORD`; đổi mật khẩu nhận 204
   **And** K có `mustChangePassword` false; check sau đó nhận 200 kèm envelope

7. **Đăng xuất** (R6; TCCN 5; FR-74)
   **Given** phiên P của K đang mở; một khách khác đang bị buộc đổi mật khẩu
   **When** P gọi `POST /api/client/auth/logout`, rồi check bằng cùng token; khách kia gọi logout
   **Then** logout nhận 204, P có `endReason` `LOGOUT`, check sau đó nhận `401 SESSION_REVOKED`
   **And** khách bị buộc đổi mật khẩu cũng đăng xuất được (204)

8. **Chỉ khách của phiên, không lộ bí mật** (R6; C2, C5; Notes của epic, Open question về Client API)
   **Given** phiên của K, phiên của khách khác, một access token web admin hợp lệ
   **When** gọi `GET /account`, `GET /renewal-info`, `POST /auth/change-password`, `POST /auth/logout` bằng từng token
   **Then** mỗi phiên chỉ nhận và đổi dữ liệu của chính khách đó; token admin nhận `401 SESSION_REVOKED`
   **And** đổi mật khẩu có một bản ghi audit gắn `customerId` của K, không chứa mật khẩu; mật khẩu không có trong log

## Boundaries

- Màn hình Đăng nhập, Thông tin tài khoản, Đã hết hạn / Bị khóa, Đổi mật khẩu trong phần mềm: Story 4.2, 4.4, 4.5.
- Reset mật khẩu khách từ web admin (đặt `mustChangePassword`): Story 2.5. Đổi mật khẩu web admin: Story 1.6.
- QR đơn hàng trên web admin (nội dung là mã chuyển khoản của đơn): Story 2.8.
- Must not change: chuỗi VietQR theo architecture 6.5 do `VietQrService` sinh (Story 2.8); `GET /settings/company/logo` của web admin giữ nguyên quyền ADMIN (Story 1.9).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 3, Story 3.6 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 5 (`Customer`, `Order`, `Plan`, khóa Setting `company`, `bank`), 6.5, 7.2, 8.3, 8.5, 11
- design — docs/planning/ux-design.md mục 4.2, 4.4, 4.5, 4.8
- prd — docs/planning/PRD.md mục 5.7 (FR-69, 70, 73, 74), 5.15 (FR-130, 131, 132)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Notes (`MUST_CHANGE_PASSWORD`, Open question về Client API)

## Notes

- Open question: `GET /renewal-info` khi chưa cấu hình ngân hàng, hoặc không có gói mặc định đang bán. Phương án: (a) vẫn 200: `bank` null khi thiếu ngân hàng; `defaultPlanId`, `qrPngBase64`, `qrPayload` null khi thiếu ngân hàng hoặc gói mặc định; màn hình hết hạn vẫn có bảng giá và người hỗ trợ; (b) `409 BANK_NOT_CONFIGURED` như Story 2.8. Build không người giám sát làm theo (a).
- Assumption: gói mặc định khi gia hạn đã ngừng bán hoặc đã xóa mềm được coi như không có (Story 2.3 giữ cờ trên gói đó, Open question của Story 2.3 phương án (a)).
- QR: dùng lại `VietQrService` của Story 2.8 (sinh chuỗi EMVCo và PNG, architecture 6.5), số tiền là giá gói mặc định, nội dung `"GH " + customer.code`. Story 2.8 trả `409 BANK_NOT_CONFIGURED` khi `bank.bin` hoặc `bank.accountNo` rỗng: endpoint này bắt trường hợp đó theo Open question ở trên.
- Assumption: trạng thái, số ngày còn lại ở `GET /account` tính cùng cách với envelope của check (architecture 8.1, Story 3.3, 3.4), không dùng `customerStatus` của web admin, và không xét phiên bản app (không bao giờ là `UPDATE_REQUIRED`: màn hình tài khoản nói về tài khoản, bắt buộc cập nhật đã có ở envelope).
- Đơn `VOIDED` của tiêu chí 1 tạo thẳng qua Prisma trong test (void là Story 2.11).
- Assumption: `logoUrl` là đường dẫn tương đối `/api/client/logo` (phần mềm ghép với địa chỉ API); logo đọc bằng `SettingsService.readCompanyLogo` và `FileStorage` (Story 1.9), trả như `GET /settings/company/logo` của web admin (404 khi chưa có).
- Mật khẩu mới theo `customerPasswordSchema` (`packages/shared/src/schemas/customers.ts`, Story 2.4); sai mật khẩu hiện tại trả `400 INVALID_CURRENT_PASSWORD` như web admin (Story 1.6). Băm bằng `hashPassword` (`common/auth/password.ts`).
- Ngoại lệ `MUST_CHANGE_PASSWORD` cho change-password và logout theo cách của web admin (`@AllowMustChangePassword()`, Story 1.6): một decorator riêng cho guard của Client API.
- Audit đổi mật khẩu dùng hằng số mới trong `audit-actions.ts`, `actorId` null (khách không phải `AdminUser`), `customerId` của khách; đăng xuất không ghi audit (Assumption ở Notes của epic về thao tác của phần mềm). Không gắn khách vào `req.user` (xem Notes của Story 3.3).
- `GET /meta`, `GET /logo` công khai, chỉ chịu giới hạn chung theo IP (architecture 11).
- Kiểm thử thủ công cho người dùng (không chặn build): quét QR của `GET /renewal-info` bằng ít nhất một app ngân hàng thật, thấy đúng người nhận, số tiền và nội dung "GH KH…" (như Story 2.8 TCCN 4); ghi kết quả vào Dev Notes khi làm.
- Story 3.2: `ClientSessionGuard` (`common/auth/client-session.guard.ts`) trả 403 `MUST_CHANGE_PASSWORD` ở bước 5 (sau bước so fingerprint, đọc `customer.mustChangePassword` trong cùng truy vấn phiên); `POST /auth/change-password` và `POST /auth/logout` cần ngoại lệ cho bước này. Login nằm ở `apps/api/src/modules/client-auth` (`ClientAuthModule`, `@Controller('client/auth')`, `ClientAuthService`): thêm logout, change-password vào module này. Khóa tạm đăng nhập phần mềm là `ClientLoginAttempts` (lớp con rỗng của `LoginAttemptsService`, instance riêng, không chung với web admin).
- Story 3.2 (review): ClientSessionGuard trả 403 MUST_CHANGE_PASSWORD trước khi service trả envelope LOCKED / DELETED, nên khách vừa bị buộc đổi mật khẩu vừa bị khóa hoặc xóa mềm chỉ thấy màn hình khóa sau khi đổi mật khẩu; change-password của story này cần quyết định có cho khách bị khóa / đã xóa đổi mật khẩu hay trả LOCKED / DELETED.
- Story 3.4: licenseStatus(customer, now, updateRequired) có tham số thứ ba bắt buộc. Cần trạng thái license (ví dụ GET /account) thì tính updateRequired = licenseUpdate(ctx.appVersion, await AppVersionsService.updateConfig()).required (AppVersionsModule export AppVersionsService; appVersion là X-App-Version đã qua ClientSessionGuard).
- Story 3.5: buildLicensePayload (apps/api/src/modules/license/license-payload.ts) nhận thêm trường bắt buộc announcements: LicenseAnnouncement[], lấy bằng AnnouncementsService.activeFor({ownerId, currentPlanId}, now) (AnnouncementsModule export AnnouncementsService; SELECT khóa khách cần thêm "ownerId", "currentPlanId"). Dựng payload mới thì truyền cùng danh sách đó.
