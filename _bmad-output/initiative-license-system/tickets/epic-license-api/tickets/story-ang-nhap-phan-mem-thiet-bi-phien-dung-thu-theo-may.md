---
id: 2
type: story
title: "Đăng nhập phần mềm, thiết bị, phiên, dùng thử theo máy"
parent: epic-license-api
covers: [R2]
after: [1, 3, '2.4', '2.10']
refined: true
hitl: false
risk: high
---

# Đăng nhập phần mềm, thiết bị, phiên, dùng thử theo máy

## Description

Khách đăng nhập trong phần mềm bằng tài khoản do nhân viên tạo (Story 2.4, 2.10) và nhận token phiên kèm envelope ký, trong giới hạn số máy, một phiên cùng lúc, mỗi máy chỉ dùng thử một lần, khóa tạm khi sai nhiều và cờ buộc đổi mật khẩu; mọi lần đăng nhập được ghi `LoginEvent`. Story dùng `LicenseSigner` (3.1), `ClientSessionGuard` và bộ xây envelope (3.3), nên kiểm được "lần check kế tiếp" bằng check thật. Mỗi tiêu chí dưới đây có e2e (TCCN 7).

## Requirements

1. **Đăng nhập rồi check, heartbeat** (R2; TCCN 1; FR-60; architecture 7.3)
   **Given** khách K còn hạn, `maxDevices` = 1, chưa có thiết bị
   **When** phần mềm gọi `POST /api/client/auth/login {username, password, fingerprint, deviceName, os, appVersion, nonce}` (username viết hoa vẫn khớp), rồi check, rồi 5 phút sau heartbeat bằng token nhận được
   **Then** login trả `200 {sessionToken, mustChangePassword: false, envelope}`; envelope xác minh được, `status` `ACTIVE`, đúng `nonce`, `fingerprint`, `sessionId` và `deviceId` của phiên, thiết bị vừa tạo; check trả 200, heartbeat cộng 5 phút
   **And** K có `lastLoginAt` = thời điểm login, `UsageDaily.sessions` của ngày giờ VN tăng 1, một `LoginEvent` SUCCESS ghi IP, tên máy, fingerprint, hệ điều hành, phiên bản

2. **Đăng nhập khi hết hạn hoặc chưa kích hoạt** (R2; TCCN 1; architecture 7.3 bước 7)
   **Given** khách hết hạn hôm qua và khách chưa kích hoạt
   **When** mỗi khách đăng nhập đúng mật khẩu
   **Then** cả hai nhận 200 kèm token, envelope có `status` lần lượt `EXPIRED`, `PENDING_PAYMENT` và `offlineValidUntil` null

3. **Sai thông tin** (R2; TCCN 5; architecture 7.3 bước 1)
   **Given** khách K
   **When** đăng nhập sai mật khẩu của K, và đăng nhập bằng username không tồn tại
   **Then** cả hai nhận `401 INVALID_CREDENTIALS`, không có envelope, không tạo phiên hay thiết bị
   **And** mỗi lần có một `LoginEvent` FAILED lý do `INVALID_CREDENTIALS`; lần sai mật khẩu gắn `customerId` của K, lần sai username có `customerId` null

4. **Giới hạn máy** (R2; TCCN 2, 8; FR-63)
   **Given** khách K có `maxDevices` = 2 và đã đăng nhập trên máy M1, M2
   **When** đăng nhập từ máy M3, rồi đăng nhập lại từ M1
   **Then** M3 nhận `403 DEVICE_LIMIT` với `details.devices` gồm tên và lần cuối của M1, M2, và `details.envelope` ký có `status` `DEVICE_LIMIT`
   **And** M1 đăng nhập được, K vẫn chỉ có 2 thiết bị chưa thu hồi

5. **Máy đã bị gỡ đăng nhập lại** (R2; TCCN 2; architecture 7.3 bước 3)
   **Given** khách K có `maxDevices` = 1, máy M1 đã bị thu hồi, máy M2 đang dùng
   **When** đăng nhập từ M1; rồi M2 bị thu hồi và M1 đăng nhập lại
   **Then** lần đầu nhận `403 DEVICE_LIMIT`, M1 vẫn bị thu hồi
   **And** lần sau thành công, M1 hết bị thu hồi và không có thiết bị mới

6. **KICK_OLD** (R2; TCCN 3; FR-64)
   **Given** `sessionPolicy` = `KICK_OLD`, khách K (`maxDevices` = 2) có phiên P1 đang mở trên M1
   **When** K đăng nhập từ M2, rồi P1 gọi check
   **Then** đăng nhập M2 thành công; P1 nhận `401 SESSION_REVOKED`
   **And** P1 có `endReason` `KICKED_BY_NEW_LOGIN`

7. **REJECT_NEW** (R2; TCCN 3; FR-64; architecture 7.3 bước 5)
   **Given** `sessionPolicy` = `REJECT_NEW`, `heartbeatIntervalMinutes` = 5, khách K (`maxDevices` = 2) có phiên P1 trên M1 với heartbeat cuối cách 3 phút
   **When** K đăng nhập từ M2; rồi tua giờ để heartbeat cuối của P1 cách 11 phút và đăng nhập lại từ M2
   **Then** lần đầu nhận `409 SESSION_ACTIVE_ELSEWHERE`, không có envelope, P1 vẫn mở
   **And** lần sau thành công và P1 kết thúc với `KICKED_BY_NEW_LOGIN`, K chỉ còn một phiên mở

8. **Mỗi máy dùng thử một lần** (R2; TCCN 4, 8; FR-56)
   **Given** khách dùng thử T1 đã đăng nhập trên máy F
   **When** khách dùng thử T2 đăng nhập trên F; T1 đăng nhập lại trên F; khách trả phí K đăng nhập trên F
   **Then** T2 nhận `403 TRIAL_USED_ON_DEVICE` kèm `details.envelope` ký
   **And** T1 và K đăng nhập được

9. **Khách bị khóa, đã xóa** (R2; TCCN 8; FR-25, FR-27; architecture 7.3 bước 2)
   **Given** khách L đang khóa với lý do "Nợ tiền", khách D đã xóa mềm
   **When** mỗi khách đăng nhập đúng mật khẩu
   **Then** L nhận `403 LOCKED`, D nhận `403 DELETED`, theo định dạng `{ error: { code, message, details } }`
   **And** `details.envelope` ký có `status` bằng mã lỗi (`reason` "Nợ tiền" với L); `sessionId`, `deviceId`, `offlineValidUntil` đều null; `fingerprint` và `nonce` lấy từ request

10. **Từ chối thì không ghi gì khác** (R2; TCCN 9)
    **Given** các lần đăng nhập bị từ chối ở tiêu chí 4, 5, 7, 8, 9 ở trên
    **When** so dữ liệu trước và sau mỗi lần
    **Then** không thiết bị nào được tạo hay bỏ thu hồi, không có `TrialDeviceUsage` mới, không phiên nào bị kết thúc, `lastLoginAt` không đổi
    **And** chỉ có thêm một `LoginEvent` FAILED với `reason` là mã lỗi

11. **Đăng nhập song song** (R2; TCCN 9; C7)
    **Given** khách K có `maxDevices` = 1, chưa có thiết bị
    **When** hai request đăng nhập từ hai máy mới chạy song song
    **Then** đúng một request nhận 200, request kia nhận `403 DEVICE_LIMIT`
    **And** K có đúng một thiết bị chưa thu hồi và một phiên mở

12. **Khóa tạm khi sai nhiều** (R2; TCCN 5; FR-76)
    **Given** username U từ IP A đã sai mật khẩu 5 lần trong 15 phút
    **When** U đăng nhập đúng mật khẩu từ IP A; U đăng nhập đúng từ IP B; tua 15 phút rồi U đăng nhập đúng từ IP A
    **Then** lần đầu nhận `429 RATE_LIMITED` với thông điệp "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút." và có `LoginEvent` FAILED lý do `RATE_LIMITED`
    **And** lần từ IP B và lần sau 15 phút thành công

13. **Buộc đổi mật khẩu** (R2; TCCN 6; FR-73)
    **Given** khách K có `mustChangePassword` = true
    **When** K đăng nhập, rồi gọi check và heartbeat bằng token nhận được
    **Then** login trả 200 với `mustChangePassword: true` và envelope
    **And** check, heartbeat nhận `403 MUST_CHANGE_PASSWORD`

14. **Định dạng fingerprint** (R2; TCCN 10)
    **Given** khách K
    **When** đăng nhập với `fingerprint` có chữ hoa, dài 63 ký tự, hoặc có ký tự ngoài hex; rồi với một chuỗi hex chữ thường 64 ký tự hợp lệ
    **Then** ba lần đầu nhận `400 VALIDATION_ERROR` nêu trường `fingerprint`
    **And** lần sau thành công; `Device.fingerprintHash` và `fingerprint` trong envelope đúng nguyên chuỗi đã gửi

## Boundaries

- Check, heartbeat, `ClientSessionGuard`, bộ xây envelope: Story 3.3 (story này chỉ thêm `403 MUST_CHANGE_PASSWORD` vào guard).
- Ngoại lệ `MUST_CHANGE_PASSWORD` cho `POST /auth/change-password`, `POST /auth/logout`: Story 3.6, nơi tạo hai endpoint này.
- Gỡ thiết bị, đá phiên từ web admin: Story 3.7. Thống kê và tab Lịch sử đăng nhập đọc `LoginEvent`: Story 6.6.
- Màn hình đăng nhập và thông điệp lỗi trong phần mềm: Story 4.2.
- Must not change: khóa tạm đăng nhập web admin (`ACCOUNT_TEMP_LOCKED`, Story 1.4) giữ bộ đếm và hành vi riêng; tạo khách dùng thử không tạo đơn (Story 2.10).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 3, Story 3.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 5 (`Customer`, `Device`, `TrialDeviceUsage`, `ClientSession`, `LoginEvent`, `UsageDaily`), 7.2, 7.3, 8.1, 8.5, 11, 13
- prd — docs/planning/PRD.md mục 5.6 (FR-56), 5.7 (FR-60, 63, 64, 73, 75, 76)
- design — docs/planning/ux-design.md mục 4.2 (thông điệp lỗi theo mã)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Notes (thứ tự build, envelope v1, `MUST_CHANGE_PASSWORD`)

## Notes

- Open question: chính sách `REJECT_NEW` khi phiên đang mở nằm trên chính máy đang đăng nhập lại (ví dụ app bị tắt ngang, chưa quá `2 × interval`). Phương án: (a) không tính là "máy khác": kết thúc phiên cũ (`KICKED_BY_NEW_LOGIN`) rồi cho đăng nhập; (b) vẫn trả `SESSION_ACTIVE_ELSEWHERE` tới khi phiên cũ quá `2 × interval`. Build không người giám sát làm theo (a), đúng thông điệp 8.5 "đang được dùng trên máy khác"; thêm một e2e cho ca này.
- Assumption: với `REJECT_NEW`, khi đăng nhập mới được phép (mọi phiên mở đã quá `2 × interval` không heartbeat) thì các phiên mở cũ kết thúc với `KICKED_BY_NEW_LOGIN`, để khách chỉ có một phiên hoạt động (FR-64); architecture 7.3 bước 5 không nói rõ.
- Thứ tự kiểm tra và ghi theo architecture 7.3: kiểm hết bước 1–5 trong một transaction có `SELECT … FOR UPDATE` trên dòng khách (`$queryRaw` có tham số), ghi ở bước 6; `LoginEvent` FAILED ghi ngoài transaction. Tìm khách theo username chữ thường, ưu tiên khách chưa xóa (username chỉ duy nhất trong khách chưa xóa, index một phần).
- Khóa tạm: dùng lại cách đếm của `LoginAttemptsService` (`apps/api/src/modules/admin-auth/login-attempts.service.ts`: `isLocked`, `registerFailure`, `clear`; cửa sổ trượt 5 lần / 15 phút, trong bộ nhớ) nhưng bộ đếm riêng cho khách, không chung với web admin. IP lấy bằng `clientIp(req)` (`common/http/client-ip.ts`). Assumption: chỉ lần `INVALID_CREDENTIALS` được đếm; đăng nhập đúng thì xóa bộ đếm.
- Username không tồn tại vẫn chạy `verifyPassword` với một hash giả để thời gian phản hồi như nhau (cách của Story 1.4, `common/auth/password.ts`).
- `LoginEvent.customerId` null khi không tìm thấy username: Story 6.6 TCCN 3 chỉ cho Admin thấy các dòng này.
- Token phiên: 32 byte ngẫu nhiên base64url, lưu `sha256` ở `tokenHash`; không ghi token vào log, audit hay `LoginEvent`.
- Đăng nhập phần mềm không ghi `AuditLog`; `LoginEvent` là bản ghi (Assumption ở Notes của epic về thao tác của phần mềm, giống đăng nhập web admin ở Story 1.4).
- Assumption: "khách dùng thử" ở TCCN 4 là khách có `isTrial` true, kể cả khi hạn thử đã hết; `TrialDeviceUsage` chỉ ghi cho khách dùng thử, ở bước 6.
- Assumption: thiết bị đã có được cập nhật `name`, `os`, `appVersion`, `lastSeenAt` mỗi lần đăng nhập thành công; `ClientSession` lưu `ip`, `appVersion` (Story 6.5 thống kê phiên bản, hệ điều hành).
- Assumption: `nonce` là base64url của 16 byte (22 ký tự, không padding), `appVersion` là semver, `deviceName` 1–100 ký tự, `os` tối đa 100 ký tự; sai thì `400 VALIDATION_ERROR` và không ghi `LoginEvent` (request chưa phải một lần đăng nhập).
- Envelope kèm lỗi theo cuối mục 8.5; phần mềm không lưu envelope này. Mã mới trong `packages/shared`: `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, `SESSION_ACTIVE_ELSEWHERE`, `LOCKED`, `DELETED`, thông điệp đúng bảng 8.5 (thông điệp `DEVICE_LIMIT` điền số máy và danh sách). `RATE_LIMITED` đã có với thông điệp chung: lỗi của login dùng thông điệp riêng ở tiêu chí 12.
- Đọc `license.sessionPolicy`, `license.heartbeatIntervalMinutes` từ `SettingsService` (Story 1.9); giới hạn máy dùng `Customer.maxDevices`.
- Danh sách khách (Story 2.4) đã có cột "Đăng nhập cuối" (`lastLoginAt`) và số máy đang dùng (thiết bị `revokedAt` null), chờ dữ liệu thật từ story này.
- Kiểm tra thêm (risk high): kiểm thử đột biến: bỏ `FOR UPDATE` trên dòng khách thì test tiêu chí 11 đỏ khi chạy 20 vòng liên tiếp; ghi kết quả vào Dev Notes.
- Story 3.1 (Ký số license): ký envelope bằng `LicenseSigner.sign(payload)` → `{kid, license, sig}` (`apps/api/src/modules/license/license-signer.ts`), module nào cần thì import `LicenseSignerModule` (`modules/license/license-signer.module.ts`, chỉ phụ thuộc ENV, không @Global); e2e đã có khóa `k1` tạm từ `test/setup/global-setup.ts` (`LICENSE_PRIVATE_KEY_PATH`, `LICENSE_ACTIVE_KID=k1`) và helper `test/support/license-envelope.ts` (`verifyEnvelope(envelope, { k1: publicKey })`, `decodeLicense(envelope)`), khóa công khai lấy bằng `app.get(LicenseSigner).publicKey()`.
- Story 3.3 đã có sẵn: ClientSessionGuard (apps/api/src/common/auth/client-session.guard.ts, gắn req.clientSession, log từ chối bằng logClientRejection), hashSessionToken (common/auth/client-request.ts, dùng khi tạo phiên), buildLicensePayload (modules/license/license-payload.ts), fingerprintSchema / appVersionSchema / clientNonceSchema (nonce của licenseCheckSchema) trong packages/shared/src/schemas/client-license.ts; Story 3.2 thêm 403 MUST_CHANGE_PASSWORD vào guard (sau bước kiểm fingerprint) và mở rộng LicenseStatus cho DEVICE_LIMIT / TRIAL_USED_ON_DEVICE của envelope kèm lỗi đăng nhập (LicensePayloadV1 đã cho sessionId, deviceId là null).
