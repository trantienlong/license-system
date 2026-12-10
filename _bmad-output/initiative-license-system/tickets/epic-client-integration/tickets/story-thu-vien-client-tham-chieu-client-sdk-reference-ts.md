---
id: 1
type: story
title: "Thư viện client tham chiếu (`client-sdk/reference-ts`)"
parent: epic-client-integration
covers: [R1]
after: ['3.1', '3.2', '3.3', '3.6']
refined: true
hitl: false
risk: medium
---

# Thư viện client tham chiếu (`client-sdk/reference-ts`)

## Description

Thư viện TypeScript `LicenseClient` trong `client-sdk/reference-ts` hiện thực đúng thuật toán license gate phía phần mềm (architecture 8.3) trên Client API của Epic 3, kèm bộ test với server giả chứng minh offline grace, chống chỉnh giờ và chặn phản hồi không xác minh được; `client-sdk/PROTOCOL.md` là bản sao mục 8 cho đội làm phần mềm. Story 4.2, 4.3 port thư viện này vào app "AI Video Factory"; Story 7.4 dùng nó làm client tham chiếu trong kịch bản nghiệm thu toàn trình.

## Requirements

1. **Đăng nhập** (R1; TCCN 1, 2; architecture 7.2, 7.3, 8.3)
   **Given** server giả ký envelope bằng khóa `k1`; `LicenseClient` tạo với `PUBLIC_KEYS` `{k1, k2}`, `MemoryStore`, nguồn ID máy, `appSalt` và phiên bản app `1.0.0`
   **When** gọi `login(username, password)` với tài khoản đúng
   **Then** server giả nhận `POST /auth/login` có `username`, `password`, `fingerprint` (hex chữ thường 64 ký tự, bằng `sha256(appSalt + rawId)`), `deviceName`, `os`, `appVersion` `1.0.0` và `nonce` mới (16 byte ngẫu nhiên, base64url)
   **And** client xác minh envelope (chữ ký theo `kid`, `nonce` vừa gửi, `fingerprint` của máy), lưu token phiên, envelope và `lastServerTime` vào store, trả về trạng thái theo envelope kèm `mustChangePassword`

2. **Lỗi đăng nhập** (R1; TCCN 1, 2; architecture 8.5)
   **Given** server giả trả lần lượt `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED`, `409 SESSION_ACTIVE_ELSEWHERE`, `403 DEVICE_LIMIT` kèm `details.devices` và `details.envelope` ký đúng, `403 LOCKED` kèm envelope có `reason`, và `403 LOCKED` kèm envelope bị sửa 1 byte
   **When** gọi `login` mỗi lần
   **Then** client báo lỗi với đúng `code`; `devices` của `DEVICE_LIMIT` và `reason` của `LOCKED` chỉ được trả khi envelope trong `details.envelope` xác minh được (chữ ký, `nonce` của request, `fingerprint`)
   **And** envelope bị sửa thì lỗi là phản hồi không tin được, không kèm lý do; không lần nào lưu token hay envelope vào store

3. **Gate theo trạng thái** (R1; TCCN 1; architecture 8.1, 8.3)
   **Given** store có token phiên; server giả trả check với `status` lần lượt `ACTIVE` (`warn` true), `TRIAL`, `UPDATE_REQUIRED`, `EXPIRED`, `PENDING_PAYMENT`, `LOCKED` (kèm `reason`), `DELETED`
   **When** gọi `gate()` mỗi lần
   **Then** `onStateChange` phát lần lượt `open` (kèm `warn`, `daysLeft`, `expiresAt`, `announcements`, `update`), `open`, `updateRequired` (kèm `update`), `expired`, `expired`, `locked` (kèm `reason`), `locked`
   **And** sau mỗi lần store giữ envelope mới nhất, kể cả trạng thái từ chối, và `lastServerTime` = max(giá trị cũ, `serverTime`); store không có token thì `gate()` phát `loginRequired` mà không gọi server

4. **Phiên kết thúc và buộc đổi mật khẩu** (R1; TCCN 1; architecture 7.4, 8.3, 8.5)
   **Given** store có token và envelope
   **When** check trả `401` với `SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET`; lần khác trả `403 MUST_CHANGE_PASSWORD`
   **Then** mỗi lần `401` client xóa token, envelope và `lastServerTime` khỏi store và phát `loginRequired` kèm mã lỗi
   **And** `403 MUST_CHANGE_PASSWORD` phát `mustChangePassword` và giữ token; sau `changePassword({ newPassword })` thành công, `gate()` kế tiếp phát `open`

5. **Phản hồi không xác minh được** (R1; TCCN 2, 4; architecture 8.2, 8.3)
   **Given** store có envelope `ACTIVE` hợp lệ, còn hạn offline
   **When** check trả envelope `ACTIVE` ký bằng `k2`; rồi lần lượt envelope sửa 1 byte của `license`, `sig` sai, `kid` không có trong `PUBLIC_KEYS`, `nonce` khác nonce vừa gửi, `fingerprint` của máy khác, payload có `v` khác 1
   **Then** envelope ký bằng `k2` được nhận (`open`)
   **And** sáu trường hợp sau đều phát `noConnection` lý do `INVALID_RESPONSE`, không mở app, không ghi đè envelope đã lưu và không rơi về offline grace

6. **Offline trong hạn** (R1; TCCN 4; FR-66; architecture 8.3)
   **Given** envelope `ACTIVE` đã lưu có `serverTime` T, `offlineValidUntil` T + 24 giờ; đồng hồ hệ thống và đồng hồ đơn điệu là đồng hồ giả
   **When** server giả không kết nối được (lỗi mạng) và gọi `gate()` lúc T + 2 giờ
   **Then** phát `open` ở chế độ offline với thời gian còn lại 22 giờ
   **And** client thử lại mỗi 60 giây (tua đồng hồ giả); khi server giả hoạt động lại, lần thử kế tiếp phát `open` online với envelope mới

7. **Hết hạn offline, không có envelope** (R1; TCCN 4; FR-66)
   **Given** như tiêu chí 6, mạng vẫn mất
   **When** gọi `gate()` lúc T + 24 giờ + 1 giây; rồi với store có token nhưng không có envelope
   **Then** lần một phát `noConnection` lý do `OFFLINE_EXPIRED`
   **And** lần hai phát `noConnection` lý do `NETWORK`; không lần nào mở app

8. **Chỉnh giờ** (R1; TCCN 4; FR-67; architecture 8.3)
   **Given** `lastServerTime` T đã lưu, envelope `ACTIVE` còn hạn offline, mạng mất
   **When** gọi `gate()` với giờ hệ thống T − 6 phút; rồi T − 4 phút; rồi, trong cùng một lần chạy, giờ hệ thống lệch 10 phút so với thời gian đo bằng đồng hồ đơn điệu kể từ lần nhận `serverTime`
   **Then** lần một phát `noConnection` lý do `CLOCK_TAMPERED`; lần hai phát `open` offline (trong dung sai 5 phút)
   **And** lần ba phát `noConnection` lý do `CLOCK_TAMPERED`

9. **Envelope từ chối không bị vượt khi offline** (R1; TCCN 4; architecture 8.3)
   **Given** store có envelope `EXPIRED` đã xác minh từ lần check trước; lần khác là envelope `LOCKED`
   **When** mạng mất và gọi `gate()`, kể cả khi giờ hệ thống lùi về trước `expiresAt`
   **Then** phát `expired` (lần khác `locked`), không bao giờ `open`
   **And** đổi 1 byte của envelope đã lưu thì `gate()` khi mất mạng cũng không mở app

10. **Lỗi nào là mất kết nối** (R1; FR-66; NFR-03; Open question ở Notes, phương án (a))
    **Given** envelope `ACTIVE` đã lưu còn hạn offline
    **When** check gặp lỗi mạng, hết thời gian chờ, `500`, `502`, `503`, `504`, `429`; lần khác gặp `400` hoặc `404`
    **Then** nhóm đầu được xử lý như mất kết nối (offline grace như tiêu chí 6)
    **And** nhóm sau phát `noConnection` lý do `INVALID_RESPONSE`, không dùng offline grace

11. **Heartbeat** (R1; TCCN 1; FR-62; architecture 8.3)
    **Given** `gate()` vừa phát `open` với `heartbeatSec` 300, đồng hồ giả
    **When** `startHeartbeat()`, tua 300 giây ba lần trong khi server giả trả `ACTIVE`, `ACTIVE` kèm `heartbeatSec` 120, rồi `LOCKED`; lần khác heartbeat gặp lỗi mạng; rồi gọi `stopHeartbeat()`
    **Then** mỗi chu kỳ có đúng một `POST /license/heartbeat` với `nonce` mới, chu kỳ sau envelope có `heartbeatSec` 120 dài 120 giây; envelope `LOCKED` phát `locked` ngay và heartbeat dừng
    **And** lỗi mạng giữ `open` offline khi offline grace còn hợp lệ, ngược lại phát `noConnection`; sau `stopHeartbeat()` không còn request nào

12. **Tài khoản, gia hạn, đổi mật khẩu, đăng xuất** (R1; TCCN 1; architecture 7.2; FR-69, 70, 73, 74)
    **Given** token phiên trong store
    **When** gọi `getAccount()`, `getRenewalInfo()`, `changePassword({ currentPassword, newPassword })`, `logout()`; rồi `logout()` lúc mất mạng
    **Then** mọi request trừ login, meta, logo có `Authorization: Bearer <token>`, `X-App-Version`, `X-Device-Fingerprint`; hàm trả đúng dữ liệu server, lỗi `{ error: { code, message } }` thành lỗi có `code`
    **And** `logout()` gọi `POST /auth/logout`, xóa token, envelope và `lastServerTime` khỏi store, phát `loginRequired`; mất mạng vẫn xóa dữ liệu cục bộ

13. **SecureStore** (R1; TCCN 3; architecture 8.4)
    **Given** `FileStore` trỏ tới một file tạm
    **When** đăng nhập, tạo một `LicenseClient` mới với cùng file (mô phỏng mở lại app), rồi đăng xuất
    **Then** file có quyền 600 và client mới đọc được token, envelope, `lastServerTime` cho `gate()`
    **And** sau đăng xuất file không còn token, envelope và `lastServerTime`; `MemoryStore` cùng interface `SecureStore` dùng cho các test khác

14. **PROTOCOL.md** (R1; TCCN 5; AGENTS.md quy tắc 8)
    **Given** `docs/planning/architecture.md` mục 8
    **When** mở `client-sdk/PROTOCOL.md` và chạy `pnpm test`
    **Then** file có nội dung mục 8.1–8.5 (envelope, quản lý khóa, giả mã gate, dấu vân tay, bảng mã kèm thông điệp tiếng Việt) và bảng endpoint, header của mục 7.2
    **And** một test so văn bản báo đỏ khi mục 8 của architecture và bản trong `PROTOCOL.md` khác nhau

## Boundaries

- Port vào app "AI Video Factory": mô-đun license và đăng nhập ở Story 4.2, check, heartbeat, offline, chống chỉnh giờ ở Story 4.3. Màn hình: Story 4.2–4.6.
- Client API, envelope, bảng mã do Epic 3 làm; story này không sửa `apps/api` (kể cả CORS) hay `packages/shared`.
- Kịch bản nghiệm thu toàn trình với API thật: Story 7.4.
- Must not change: `pnpm lint && pnpm typecheck && pnpm test` của các package có sẵn vẫn xanh; tài liệu kế hoạch (`docs/planning/`) không sửa trong story này, trừ thêm dòng thư viện vào bảng phiên bản architecture mục 3; `PROTOCOL.md` chép theo chúng.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 4, Story 4.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 3, 4 (`client-sdk/`), 7.2, 7.3, 7.4, 8.1–8.5, 13, 14
- prd — docs/planning/PRD.md mục 5.7 (FR-61, 62, 66, 67, 68, 69, 70, 73, 74), 6 (NFR-03)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Notes (Decision 2026-12-10 về Story 3.1 TCCN 5 và `PROTOCOL.md`)
- readme — client-sdk/README.md

## Notes

- Nơi làm: repo license-system (nhánh của Epic 4), thư mục `client-sdk/reference-ts/` và file `client-sdk/PROTOCOL.md`. Không đụng repo src_code.
- Open question: FR-66 chỉ cho offline "khi không gọi được server (lỗi mạng, không phải lỗi từ chối)", không nói lỗi 5xx hay 429. Phương án: (a) lỗi mạng, hết thời gian chờ, 5xx và `429` vào offline grace, các mã 4xx khác không bao giờ; (b) chỉ lỗi mạng và hết thời gian chờ. Build không người giám sát làm theo (a): NFR-03 muốn offline grace che "server gián đoạn ngắn", và khi container API dừng thì Caddy trả 502.
- Assumption: tên trạng thái của `onStateChange`: `loginRequired` (kèm mã khi do 401), `mustChangePassword`, `open` (kèm `offline` và thời gian còn lại khi offline), `updateRequired`, `expired`, `locked`, `noConnection` (lý do `NETWORK`, `OFFLINE_EXPIRED`, `CLOCK_TAMPERED`, `INVALID_RESPONSE`). App ở Story 4.2, 4.3 giữ cùng tên để dễ đối chiếu.
- Assumption: đồng hồ (`now()`, `monotonicNow()`), `fetch`, nguồn ID máy và `appSalt` được truyền vào constructor để test thay được; "cùng một lần chạy" của 8.3 là cùng một instance `LicenseClient` (mốc đồng hồ đơn điệu chỉ giữ trong bộ nhớ, không lưu store).
- Assumption: payload có `v` khác 1 bị từ chối như phản hồi không xác minh được (AGENTS.md quy tắc 8: đổi payload phải tăng `v`, client cũ không được đọc nhầm).
- Assumption: thêm `getMeta()` (công khai, không token) ngoài danh sách TCCN 1, vì màn hình Đăng nhập (Story 4.2) cần liên hệ hỗ trợ và logo.
- Assumption: Ed25519 bằng `@noble/ed25519` (kèm `@noble/hashes` cho SHA-512 và SHA-256 của dấu vân tay), không dùng `node:crypto`, để thư viện chạy được cả ngoài Node (webview, nếu Story 4.2 chọn phương án (a)); ghim chính xác, ghi lý do vào Dev Notes và bảng phiên bản architecture mục 3. epics.md TCCN 2 cho phép cả hai.
- Assumption: thêm `client-sdk/*` vào `pnpm-workspace.yaml`; package ESM TypeScript (ví dụ `@license-system/client-reference`), test bằng Vitest (bản 5.1.2 đã ghim ở architecture mục 3) để `pnpm lint`, `pnpm typecheck`, `pnpm test` ở gốc chạy cả package này. Thư viện không phụ thuộc lúc chạy vào `packages/shared` hay `apps/api`, để đứng riêng và dễ port.
- Assumption: kịch bản tiêu chí 5–10 viết thành vector dữ liệu (trạng thái store, đồng hồ, phản hồi server, trạng thái mong đợi) trong `client-sdk/test-vectors/`, giống `expiry-vectors.ts` của Story 2.1, để Story 4.3 chạy lại cùng bộ vector bằng ngôn ngữ của app. Script sinh vector tạo cặp khóa mới mỗi lần và chỉ ghi khóa công khai cùng envelope đã ký; không commit khóa bí mật nào, kể cả khóa thử (AGENTS.md quy tắc 9).
- Assumption: `FileStore` ghi file JSON quyền 600 bằng cách ghi file tạm rồi đổi tên; `MemoryStore` và `FileStore` cùng interface `get`, `set`, `delete`.
- Tài liệu chưa cập nhật theo nền tảng đã chốt (Source conflict ở Notes của epic; Decision 2026-12-09): architecture 8.4 chưa có dòng riêng cho app Tauri trên macOS (dòng macOS hiện có: `IOPlatformUUID`, Keychain vẫn đúng), mục 14 còn ghi "port sang ngôn ngữ thật khi đã chốt nền tảng", epics.md › Epic 4 còn khối ⚠, PRD mục 8 câu 1 chưa ghi câu trả lời. `PROTOCOL.md` chép mục 8 như hiện có; khi Winston sửa 8.4 hay 14 thì chép lại (test so văn bản sẽ báo). Không sửa tài liệu kế hoạch trong story này, trừ dòng thư viện ở bảng phiên bản architecture mục 3.
- `client-sdk/README.md` ghi `PROTOCOL.md` thuộc "Story 3.1 và 4.1"; Decision 2026-12-10 của Epic 3 chốt thuộc Story 4.1. Story này sửa README cho khớp và mô tả cách chạy thư viện.
- Cổng hoàn thành: `pnpm lint && pnpm typecheck && pnpm test` ở gốc license-system; story không thêm endpoint nên không cần `pnpm --filter api test:e2e`.
- Kiểm tra thêm: một script nhỏ chạy `LicenseClient` với API dev thật (`pnpm dev`, khóa dev của Story 3.1, khách tạo trên web admin): login → gate → heartbeat → account → renewal-info → logout, envelope xác minh bằng khóa công khai do `cli generate-keys` in ra; ghi kết quả vào Dev Notes. Nếu server giả và API thật khác nhau ở định dạng nào thì sửa server giả theo API thật.
- Kiểm thử thủ công cho người dùng (không chặn build; architecture mục 13 hàng "Thủ công", Done when của epic): chạy script trên, tắt API để thử offline, chỉnh giờ hệ thống lùi (cần quyền quản trị máy), ghi kết quả vào Dev Notes của story.
