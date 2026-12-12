---
id: 3
type: story
title: "Kiểm tra license và heartbeat"
parent: epic-license-api
covers: [R3]
after: [1, '1.9', '2.1', '2.5']
refined: true
hitl: false
risk: high
---

# Kiểm tra license và heartbeat

## Description

Phần mềm có token phiên gọi check khi mở app và heartbeat trong lúc dùng, nhận envelope ký đúng trạng thái (kể cả `EXPIRED`, `LOCKED`, `DELETED`) để biết có được chạy không; server cộng thời gian dùng theo ngày giờ VN và chặn phiên đã kết thúc theo đúng lý do. Story làm trước 3.2 (Decision của epic): phiên và thiết bị trong test tạo thẳng qua Prisma; Story 3.2 dùng lại `ClientSessionGuard` và bộ xây envelope của story này, Story 3.4, 3.5 điền khối `update`, `announcements`.

## Requirements

1. **Check trả envelope ký** (R3; TCCN 1; architecture 7.4, 8.1)
   **Given** khách còn hạn 10 ngày, một phiên mở trên thiết bị có fingerprint F
   **When** phần mềm gọi `POST /api/client/license/check {nonce}` với `Authorization: Bearer <token>`, `X-Device-Fingerprint: F`, `X-App-Version`
   **Then** nhận `200 {envelope}`; envelope xác minh được bằng khóa công khai (Story 3.1), payload có `v` 1, `status` `ACTIVE`, đúng `nonce` đã gửi, `fingerprint` F, `sessionId`, `deviceId`, `serverTime`, `daysLeft` 10, `warn` false, `heartbeatSec` = `heartbeatIntervalMinutes` × 60
   **And** payload có đủ mọi khóa của 8.1, trong đó `update` không bắt buộc và `announcements` rỗng; `POST /api/client/license/heartbeat {nonce}` trả cùng dạng

2. **Hạn dùng offline** (R3; TCCN 1; FR-66 phần server)
   **Given** `offlineGraceHours` = 24
   **When** check cho khách còn hạn 10 ngày, khách còn hạn 3 giờ, và khách đã hết hạn
   **Then** `offlineValidUntil` lần lượt là `serverTime` + 24 giờ, đúng `expiresAt`, và `null`

3. **Thứ tự trạng thái** (R3; TCCN 2; architecture 8.1)
   **Given** các khách: đã xóa mềm và đang khóa; đang khóa và đã hết hạn; hết hạn trước `now` 1 giây; chưa kích hoạt (`expiresAt` null); dùng thử còn 1 ngày với `warnDays` = 2
   **When** mỗi khách gọi check bằng phiên đang mở của mình
   **Then** lần lượt nhận `DELETED`, `LOCKED` kèm `reason` là lý do khóa, `EXPIRED`, `PENDING_PAYMENT`, `TRIAL` với `warn` true
   **And** không trạng thái nào là `EXPIRING_SOON`; mọi phiên vẫn mở sau khi gọi

4. **Khóa, xóa, reset từ web admin** (R3; TCCN 2, 4; FR-25, FR-27; Story 2.5)
   **Given** khách K có phiên đang mở
   **When** nhân viên phụ trách khóa K kèm lý do, rồi mở khóa; xóa mềm một khách khác; reset mật khẩu một khách thứ ba (các endpoint của Story 2.5)
   **Then** check của K nhận `LOCKED` kèm lý do trong khi khóa và `ACTIVE` sau khi mở khóa; khách bị xóa nhận `DELETED`; cả hai phiên vẫn mở
   **And** phiên của khách bị reset mật khẩu nhận `401 PASSWORD_RESET`

5. **Phiên đã kết thúc** (R3; TCCN 4; architecture 7.4, 8.5)
   **Given** các phiên đã kết thúc với lý do `DEVICE_REVOKED`, `PASSWORD_RESET`, `KICKED_BY_NEW_LOGIN`, `LOGOUT`, `REVOKED_BY_ADMIN`, và một phiên còn mở trên thiết bị đã bị thu hồi
   **When** mỗi phiên gọi check và heartbeat
   **Then** nhận `401` với `error.code` lần lượt `DEVICE_REVOKED`, `PASSWORD_RESET`, `SESSION_REVOKED`, `SESSION_REVOKED`, `SESSION_REVOKED`, `DEVICE_REVOKED`
   **And** thân lỗi đúng định dạng `{ error: { code, message, details } }`, không có envelope

6. **Sai thiết bị** (R3; TCCN 5; architecture 7.2)
   **Given** phiên mở trên thiết bị có fingerprint F
   **When** gọi check với `X-Device-Fingerprint` là một chuỗi hex chữ thường 64 ký tự khác F; rồi với header thiếu hoặc không phải hex chữ thường 64 ký tự
   **Then** lần đầu nhận `401 SESSION_REVOKED`
   **And** lần sau nhận `400 VALIDATION_ERROR`; phiên vẫn mở

7. **Cộng phút sử dụng** (R3; TCCN 3; FR-62; architecture 7.4)
   **Given** `heartbeatIntervalMinutes` = 5, phiên có `lastHeartbeatAt` cách `now` 5 phút; một phiên khác cách 3 giờ
   **When** mỗi phiên gọi heartbeat (test chạy với `TZ=UTC`)
   **Then** `UsageDaily` của ngày giờ VN chứa `now` tăng 5 phút cho phiên đầu và 10 phút (chặn ở 2 × interval) cho phiên sau
   **And** `lastHeartbeatAt` của phiên và `lastSeenAt` của khách bằng `now`; heartbeat lúc 00:03 giờ VN cộng vào ngày mới, không cộng vào ngày hôm trước

8. **Check không cộng phút** (R3; TCCN 7)
   **Given** phiên có `lastHeartbeatAt` cách `now` 2 ngày (app đã tắt)
   **When** gọi check, rồi 5 phút sau gọi heartbeat
   **Then** check không đổi `UsageDaily` và đặt `lastHeartbeatAt` = `now`
   **And** heartbeat chỉ cộng 5 phút

9. **Giới hạn tần suất** (R3; TCCN 6; FR-76)
   **Given** phiên P và phiên Q của hai khách khác nhau
   **When** P gọi check, heartbeat tổng cộng 31 lần trong một phút
   **Then** lần thứ 31 nhận `429 RATE_LIMITED`
   **And** Q gọi check trong cùng phút vẫn nhận 200

10. **Hiệu năng** (R3; TCCN 6; NFR-02)
    **Given** DB test có ít nhất 100 khách, mỗi khách một phiên mở
    **When** chạy test tải check và heartbeat ở 50 request / giây trong ít nhất 60 giây
    **Then** p95 thời gian phản hồi < 300 ms và không có phản hồi 5xx
    **And** số đo (p50, p95, p99, số request, máy chạy) ghi vào Dev Notes

11. **Chỉ khách của phiên** (R3; C2; Notes của epic, Open question về Client API)
    **Given** phiên của khách K và một access token web admin hợp lệ
    **When** gọi check bằng token của K, rồi bằng token admin
    **Then** envelope chỉ mang `customerId`, `customerCode` của K
    **And** token admin nhận `401 SESSION_REVOKED`

12. **Ghi lại check bị từ chối** (R3; FR-75 phần check; Open question ở Notes, phương án (a))
    **Given** các lần check, heartbeat bị từ chối ở tiêu chí 5, 6
    **When** đọc log JSON của API trong lúc chạy test
    **Then** mỗi lần có một dòng mức warn ghi mã lỗi, `sessionId` và `customerId` (khi tìm được phiên), IP, fingerprint, `X-App-Version`
    **And** dòng log không chứa token phiên hay `tokenHash`

## Boundaries

- Đăng nhập, tạo phiên và thiết bị, `403 MUST_CHANGE_PASSWORD` ở guard: Story 3.2 (TCCN 6).
- Khối `update` và `UPDATE_REQUIRED`: Story 3.4. Khối `announcements`: Story 3.5.
- Thu hồi thiết bị, đá phiên từ web admin: Story 3.7. Đăng xuất: Story 3.6.
- Offline grace và chống chỉnh giờ phía phần mềm: Story 4.1. Đo tải trên VPS thật: Story 7.3, 7.4.
- Must not change: khóa và xóa mềm khách không kết thúc phiên (Story 2.5); cron dọn dẹp không kết thúc `ClientSession` vì lâu không heartbeat (architecture mục 9).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 3, Story 3.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 5 (`ClientSession`, `Device`, `UsageDaily`, `SessionEndReason`), 6.1, 6.2, 7.2, 7.4, 8.1, 8.5, 9, 10, 11, 13
- prd — docs/planning/PRD.md mục 5.3 (FR-25, FR-27), 5.7 (FR-61, 62, 66, 67, 75, 76), 6 (NFR-02)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Notes (thứ tự build, envelope v1, Open question về Client API)

## Notes

- Open question: FR-75 đòi "mỗi lần check bị từ chối đều được ghi lại cùng IP, thiết bị, phiên bản app", tiêu chí chấp nhận không nói ghi ở đâu. Phương án: (a) log JSON mức warn (mã lỗi, `sessionId`, `customerId`, IP, fingerprint, `X-App-Version`), không ghi DB; (b) `LoginEvent` FAILED với `reason` là mã; (c) bảng mới. Build không người giám sát làm theo (a): không làm lệch thống kê đăng nhập của Story 6.6, thêm vào DB sau vẫn được.
- `status` không dùng `customerStatus` (architecture 6.2, 8.1; Story 2.1). `daysLeft` dùng `daysLeft` và ngày của `UsageDaily` dùng `vnDate` (`apps/api/src/common/time/vnTime.ts`); thời gian lấy từ `CLOCK` (`common/time/clock.ts`), test tua giờ bằng `FakeClock` với `createTestApp({ clock })`. Còn hạn khi `expiresAt > now`.
- Assumption: `warn` = `daysLeft !== null && daysLeft <= warnDays` đúng công thức 8.1 (khách `EXPIRED` có thể có `warn` true; phần mềm chỉ dùng `warn` khi `ACTIVE` / `TRIAL`, architecture 8.3); `daysLeft` null khi chưa kích hoạt.
- Assumption: thiếu header `Authorization` hoặc token không khớp phiên nào → `401 SESSION_REVOKED`; `X-App-Version` thiếu hoặc không phải semver → `400 VALIDATION_ERROR`. `X-Device-Fingerprint` thiếu hoặc sai định dạng → `400 VALIDATION_ERROR` (architecture 7.2). Sai thiết bị không kết thúc phiên.
- Log của API đọc được trong test bằng `createTestApp({ logDestination })` và `test/support/capture-stream.ts` (Story 1.3).
- Assumption: check và heartbeat cập nhật `customer.lastSeenAt`, `Device.lastSeenAt`, và `appVersion` của phiên và thiết bị theo `X-App-Version` (cùng một token dùng qua nhiều lần mở app và nhiều bản cập nhật; Story 6.5 thống kê phiên bản từ phiên, tab Thiết bị của Story 3.7 hiện "lần cuối").
- Cộng phút nguyên tử: upsert `UsageDaily` bằng `$executeRaw` có tham số (`INSERT … ON CONFLICT … DO UPDATE SET minutes = minutes + …`, AGENTS.md cho phép SQL thô cho cập nhật nguyên tử); đọc và đặt `lastHeartbeatAt` trong cùng transaction có khóa dòng phiên để hai heartbeat song song không cộng hai lần.
- Thiết lập đọc từ `SettingsService` (Story 1.9): `license.offlineGraceHours` (0–720), `heartbeatIntervalMinutes` (1–10), `warnDays`.
- Guard gắn phiên vào request ở khóa riêng (ví dụ `req.clientSession`), không dùng `req.user`: `AuditService` lấy actor từ `req.user` (`common/audit/audit-record.ts`), nên `req.user` là khách sẽ ghi sai người thực hiện. `JwtAdminGuard` không phải `APP_GUARD` nên không chặn `/api/client`.
- Giới hạn 30 lần / phút / phiên cần tracker theo phiên (token đã băm hoặc `sessionId`), riêng cho check và heartbeat; giới hạn chung 300 request / phút / IP (`IpThrottlerGuard`, `common/throttle/ip-throttler.guard.ts`) vẫn giữ. Vì vậy test tải cần ≥ 100 phiên (mỗi phiên ≤ 0,5 request / giây) và `X-Forwarded-For` riêng cho mỗi nhóm phiên (`trust proxy` = 1).
- Assumption: công cụ đo tải là `autocannon` (devDependency của api, ghim chính xác, ghi lý do vào Dev Notes và bảng phiên bản architecture mục 3), chạy bằng một script riêng (ví dụ `pnpm --filter api test:load`) trên `postgres-test`, không nằm trong `pnpm test`. k6 cần cài ngoài nên không chọn.
- Mã mới trong `packages/shared`: `SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET` (401) và hằng số trạng thái license, kiểu payload v1 (architecture mục 4 đặt ở `packages/shared/src/license-status.ts`), thông điệp đúng bảng 8.5. `AuditAction.PASSWORD_RESET` ("Đặt lại mật khẩu qua email") là hằng số khác, đừng dùng lẫn.
- Kiểm tra thêm (risk high): kiểm thử đột biến: đổi thứ tự `DELETED` / `LOCKED` / `EXPIRED` trong bộ tính trạng thái, hoặc bỏ chặn `2 × interval`, thì test tiêu chí 3, 7 đỏ; chạy 20 heartbeat song song cho một phiên và kiểm tra phút cộng thêm không vượt `2 × interval`; ghi kết quả vào Dev Notes.
- Kiểm thử thủ công cho người dùng (không chặn build): chạy lại test tải trên VPS 2 vCPU / 4 GB khi triển khai (PRD NFR-02; Story 7.3, 7.4).
- Story 3.1 (Ký số license): ký envelope bằng `LicenseSigner.sign(payload)` → `{kid, license, sig}` (`apps/api/src/modules/license/license-signer.ts`), module nào cần thì import `LicenseSignerModule` (`modules/license/license-signer.module.ts`, chỉ phụ thuộc ENV, không @Global); e2e đã có khóa `k1` tạm từ `test/setup/global-setup.ts` (`LICENSE_PRIVATE_KEY_PATH`, `LICENSE_ACTIVE_KID=k1`) và helper `test/support/license-envelope.ts` (`verifyEnvelope(envelope, { k1: publicKey })`, `decodeLicense(envelope)`), khóa công khai lấy bằng `app.get(LicenseSigner).publicKey()`.
