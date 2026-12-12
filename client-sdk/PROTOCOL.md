# Giao thức license (bản sao cho đội làm phần mềm)

File này là **bản sao nguyên văn** của mục 7.2 (Client API) và mục 8 (giao thức license) trong
`docs/planning/architecture.md`, dành cho đội làm phần mềm "AI Video Factory".

- Mọi endpoint trong bảng 7.2 có tiền tố `/api/client`, ví dụ `POST /api/client/license/check`,
  `GET /api/client/meta`.
- Không sửa trực tiếp hai khối dưới đây. Muốn đổi giao thức: sửa `architecture.md` trước, rồi chép
  lại nguyên văn vào đây. `client-sdk/reference-ts/test/protocol-sync.test.ts` (chạy trong `pnpm test`)
  báo đỏ khi hai bản khác nhau.
- Đổi định dạng payload thì phải tăng `v` (AGENTS.md quy tắc 8).
- Client tham chiếu hiện thực giao thức: `client-sdk/reference-ts/`. Vector kiểm thử license gate
  (offline, chỉnh giờ, phản hồi không xác minh được): `client-sdk/test-vectors/gate-vectors.json`.

<!-- BEGIN architecture.md 7.2 -->

### 7.2 Client API (phần mềm của khách)

Mọi request gửi header `X-App-Version`, `X-Device-Fingerprint` (đã băm), và `Authorization: Bearer <sessionToken>` (trừ login, meta và logo).

Dấu vân tay (`fingerprint` trong body login và header `X-Device-Fingerprint`) là chuỗi client đã băm theo mục 8.4. Server kiểm tra đúng định dạng hex chữ thường 64 ký tự (sai thì `400 VALIDATION_ERROR`), lưu nguyên chuỗi vào `fingerprintHash`, không băm lại, và envelope trả lại đúng chuỗi đó trong `fingerprint`.

Lỗi dùng định dạng chung của mục 7: `{ error: { code, message, details: { reason?, devices?, envelope? } } }`. Mã nào bắt buộc kèm envelope ký trong `details.envelope`: xem bảng mã ở mục 8.5.

| Endpoint | Body | Trả về |
|---|---|---|
| `GET /meta` | – | `{ supportPhone, supportZalo, companyName, logoUrl }` (công khai; SĐT, Zalo, tên công ty như đã lưu ở Setting `company`; `logoUrl` là đường dẫn tương đối `/api/client/logo` khi đã có logo, `null` khi chưa có) |
| `GET /logo` | – | ảnh logo công ty (công khai, `Cache-Control: no-store`), `404 NOT_FOUND` khi chưa có |
| `POST /auth/login` | `{ username, password, fingerprint, deviceName, os, appVersion, nonce }` | `200 { sessionToken, mustChangePassword, envelope }` · `401 INVALID_CREDENTIALS` · `429 RATE_LIMITED` · `403 LOCKED / DELETED / DEVICE_LIMIT / TRIAL_USED_ON_DEVICE` (có `details.envelope`) · `409 SESSION_ACTIVE_ELSEWHERE` |
| `POST /auth/logout` | – | `204` (kết thúc phiên của request: `endReason` `LOGOUT`; không ghi nhật ký). Khách bị buộc đổi mật khẩu vẫn gọi được |
| `POST /auth/change-password` | `{ currentPassword?, newPassword }` | `204` (ghi nhật ký `CUSTOMER_PASSWORD_CHANGE`, phiên hiện tại giữ nguyên) · `400 VALIDATION_ERROR` (body sai; `newPassword` theo `customerPasswordSchema`; thiếu hoặc rỗng `currentPassword` khi không bị buộc đổi, lỗi ở trường `currentPassword`; `newPassword` trùng mật khẩu đang dùng, kể cả mật khẩu tạm khi bị buộc đổi, lỗi ở trường `newPassword`) · `400 INVALID_CURRENT_PASSWORD` · `409 CONFLICT` (mật khẩu vừa bị đổi bởi request khác). Khách bị buộc đổi (`mustChangePassword`) thì `currentPassword` bị bỏ qua; route không chịu chặn `MUST_CHANGE_PASSWORD` |
| `POST /license/check` | `{ nonce }` | `200 { envelope }` (mọi trạng thái, kể cả EXPIRED, LOCKED, DELETED) · `401 SESSION_REVOKED / DEVICE_REVOKED / PASSWORD_RESET` · `403 MUST_CHANGE_PASSWORD` |
| `POST /license/heartbeat` | `{ nonce }` | giống check, đồng thời cộng thời gian sử dụng |
| `GET /account` | – | thông tin FR-69: `{ fullName, code, username, planName, firstActivatedAt, expiresAt, daysLeft, status, devices{used, max, currentName}, renewals[{paidAt, planName, durationValue, durationUnit, amount, newExpiresAt}], support{name, phone, zalo} }` (`ClientAccount` của `packages/shared`). `status` tính như envelope (8.1) nhưng không xét phiên bản app (không bao giờ `UPDATE_REQUIRED`); `expiresAt`, `daysLeft` là `null` khi chưa kích hoạt (`PENDING_PAYMENT`); `firstActivatedAt` là `null` khi chưa có đơn trả phí nào được xác nhận, kể cả khách dùng thử (có `expiresAt`); `renewals` là tối đa 5 đơn `COMPLETED` mới nhất theo `paidAt`; `support` là người phụ trách |
| `GET /renewal-info` | – | `{ plans[], bank{bankName, accountNo, accountName}, transferContent: "GH KH000123", defaultPlanId, qrPngBase64, qrPayload, support{name, phone, zalo} }`. Luôn `200`: `plans` là gói đang bán theo thứ tự sắp xếp; `bank` là `null` khi chưa cấu hình ngân hàng (BIN hoặc số tài khoản rỗng); `defaultPlanId`, `qrPngBase64`, `qrPayload` là `null` khi chưa cấu hình ngân hàng hoặc không có gói mặc định khi gia hạn đang bán (gói mặc định ngừng bán / xóa mềm coi như không có). `qrPayload` là chuỗi VietQR (6.5) với số tiền là giá gói mặc định và nội dung `transferContent`; `qrPngBase64` là base64 thuần của ảnh PNG |

<!-- END architecture.md 7.2 -->

<!-- BEGIN architecture.md 8 -->

## 8. Giao thức license (dành cho phần mềm)

### 8.1 Envelope đã ký

```json
{
  "kid": "k1",
  "license": "eyJ2IjoxLCJzdGF0dXMiOiJBQ1RJVkUiLC4uLn0",
  "sig": "q8Zb…(base64url, 64 byte)"
}
```
`sig = Ed25519.sign(privateKey, utf8Bytes(license))`. `license` là base64url của JSON payload:

```json
{
  "v": 1,
  "status": "ACTIVE",
  "reason": null,
  "customerId": "6f1c…",
  "customerCode": "KH000123",
  "deviceId": "a3b9…",
  "fingerprint": "9f86d0…",
  "sessionId": "c0de…",
  "expiresAt": "2027-01-03T16:59:59Z",
  "daysLeft": 31,
  "warn": false,
  "serverTime": "2026-12-03T14:00:00Z",
  "offlineValidUntil": "2026-12-04T14:00:00Z",
  "heartbeatSec": 300,
  "nonce": "b64url-16-bytes-from-client",
  "update": { "required": false, "available": true, "latest": "1.4.0", "min": "1.2.0", "url": "https://…", "notes": "…" },
  "announcements": [ { "id": "…", "title": "…", "content": "…", "level": "INFO" } ]
}
```
- `status` ∈ `ACTIVE | TRIAL | EXPIRED | PENDING_PAYMENT | LOCKED | DELETED | UPDATE_REQUIRED`. Thứ tự ưu tiên: `DELETED` > `LOCKED` > `EXPIRED` / `PENDING_PAYMENT` > `UPDATE_REQUIRED` (khi `appVersion < min`) > `TRIAL` / `ACTIVE`. Như vậy khách hết hạn luôn thấy màn hình gia hạn trước. Envelope kèm lỗi đăng nhập (mục 8.5) có thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`.
- `offlineValidUntil = min(serverTime + offlineGraceHours, expiresAt)`. Chỉ có với `ACTIVE` hoặc `TRIAL`. Các trạng thái khác thì là `null`.
- `warn = daysLeft <= warnDays`.
- Envelope không có trạng thái `EXPIRING_SOON` của web admin (6.2): khách còn hạn nhận `TRIAL` nếu `isTrial`, ngược lại `ACTIVE`; sắp hết hạn chỉ thể hiện qua `warn`.

### 8.2 Quản lý khóa

- `pnpm --filter api cli generate-keys` sinh cặp Ed25519, ghi khóa bí mật PEM ra đường dẫn `LICENSE_PRIVATE_KEY_PATH` (quyền 600, **không commit**), in khóa công khai (base64 raw 32 byte) để nhúng vào phần mềm.
- `kid` cho phép xoay khóa: phần mềm nhúng danh sách `{kid: publicKey}`. Server ký bằng khóa hiện hành `LICENSE_ACTIVE_KID`.
- Sinh sẵn cặp khóa dự phòng `k2` và nhúng khóa công khai `k2` vào phần mềm ngay từ bản đầu. Khóa bí mật `k1`, `k2` cất ngoại tuyến theo `docs/VAN-HANH.md`. Mất hoặc lộ `k1` thì chuyển `LICENSE_ACTIVE_KID=k2` mà không phải phát hành lại app.

### 8.3 Thuật toán license gate phía phần mềm (giả mã)

```text
const PUBLIC_KEYS = { "k1": "<base64 32 bytes>", "k2": "<khóa dự phòng, mục 8.2>" }

function verify(envelope, expectedNonce):
    key = PUBLIC_KEYS[envelope.kid] or fail
    ok = ed25519_verify(key, utf8(envelope.license), b64url_decode(envelope.sig)) or fail
    p = json(b64url_decode(envelope.license))
    p.nonce == expectedNonce or fail
    p.fingerprint == localFingerprintHash() or fail
    return p

function licenseGate():
    if no stored sessionToken: return showLogin()
    nonce = random16()
    try:
        res = POST /license/check {nonce}
    catch NetworkError:
        return offlineGate()
    if res.status == 401: clearLocal(); return showLogin(reason=res.error.code)
    if res.status == 403 and res.error.code == MUST_CHANGE_PASSWORD: return showForceChangePassword()   # UX 4.8
    p = verify(res.envelope, nonce)
    store.lastServerTime = max(store.lastServerTime, p.serverTime)
    store.lastServerTimeMonotonic = monotonicNow()
    store.envelope = res.envelope                      # lưu cả trạng thái từ chối để offline không vượt qua được
    return route(p)

function route(p):
    switch p.status:
        UPDATE_REQUIRED          -> showForceUpdate(p.update)
        ACTIVE, TRIAL            -> showAnnouncements(p); openMainApp(); if p.warn: showBanner(p.daysLeft, p.expiresAt)
                                    startHeartbeat(p.heartbeatSec)
        EXPIRED, PENDING_PAYMENT -> showExpiredScreen()      # gọi /renewal-info
        LOCKED, DELETED          -> showLockedScreen(p.status, p.reason)   # UX 4.5, ẩn khối thanh toán

function offlineGate():
    env = store.envelope or return showNoConnection()
    p = verify(env, env_payload_nonce)                 # nonce cũ đã lưu cùng envelope
    if p.status not in (ACTIVE, TRIAL): return route(p)
    now = systemClock()
    if now < store.lastServerTime - 5min: return showNoConnection("Phát hiện giờ hệ thống bất thường")
    elapsed = monotonicNow() - store.lastServerTimeMonotonic   # chỉ tin được trong cùng một lần chạy
    if sameProcessRun and abs((now - store.lastServerTime) - elapsed) > 5min: return showNoConnection(...)
    if now > p.offlineValidUntil: return showNoConnection("Cần kết nối mạng để xác minh bản quyền")
    openMainApp(offline=true, remaining=p.offlineValidUntil - now)
    retry online every 60s

heartbeat loop: giống licenseGate nhưng khi đang ở app chính:
    - envelope không hợp lệ hoặc trạng thái không phải ACTIVE/TRIAL -> khóa app chính ngay, route(p)
    - lỗi mạng -> tiếp tục nếu offlineGate() còn hợp lệ, ngược lại khóa
```

### 8.4 Dấu vân tay thiết bị (gợi ý theo nền tảng)

Gửi `fingerprint = sha256(appSalt + rawId)` dạng hex chữ thường (64 ký tự). Không gửi ID thô. Server lưu nguyên chuỗi này, không băm lại (mục 7.2).

| Nền tảng | rawId gợi ý | Lưu token an toàn |
|---|---|---|
| Windows (.NET / C++) | `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid` + serial ổ hệ thống | DPAPI (`ProtectedData`) |
| macOS | `IOPlatformUUID` | Keychain |
| Linux | `/etc/machine-id` | File quyền 600 hoặc Secret Service |
| Electron | `node-machine-id` | `safeStorage` |
| Android | `Settings.Secure.ANDROID_ID` | EncryptedSharedPreferences / Keystore |
| iOS | `identifierForVendor` (lưu vào Keychain để giữ qua lần cài lại) | Keychain |
| Web | UUID sinh lần đầu lưu `localStorage` (yếu, chấp nhận) | `localStorage` |

Đồng hồ đơn điệu: `Stopwatch` (.NET), `performance.now()` / `process.hrtime` (JS), `SystemClock.elapsedRealtime()` (Android), `ProcessInfo.systemUptime` (iOS / macOS).

### 8.5 Bảng mã trạng thái

Bảng duy nhất cho mọi mã của Client API (PRD mục 5.7 trỏ về đây; chép nguyên sang `client-sdk/PROTOCOL.md`; thông điệp đặt ở `packages/shared/messages.vi.ts`, khớp UX 4.2). Lỗi trả theo định dạng chung `{ error: { code, message, details } }`. Cột "Envelope ký" là "Có" thì envelope nằm ở `details.envelope` (với lỗi) hoặc `envelope` (với 200), và phần mềm phải xác minh như mục 8.3 trước khi tin `status` và `reason`.

| Mã | HTTP | Envelope ký | Thông điệp tiếng Việt / màn hình (UX) |
|---|---|---|---|
| `ACTIVE`, `TRIAL` | 200 | Có | Vào app chính; `warn` thì hiện banner (4.3) |
| `EXPIRED` | 200 | Có | Màn hình "Tài khoản đã hết hạn" (4.5) |
| `PENDING_PAYMENT` | 200 | Có | Màn hình "Tài khoản chưa được kích hoạt" (4.5) |
| `UPDATE_REQUIRED` | 200 | Có | Màn hình Bắt buộc cập nhật (4.6) |
| `LOCKED` | 200 (check, heartbeat) · 403 (login) | Có, kèm `reason` | "Tài khoản đã bị khóa: {lý do}. Liên hệ người bán." (4.2, 4.5) |
| `DELETED` | 200 (check, heartbeat) · 403 (login) | Có | "Tài khoản không còn tồn tại." (4.2, 4.5) |
| `DEVICE_LIMIT` | 403 (login) | Có; danh sách máy ở `details.devices` | "Tài khoản đang dùng trên tối đa {n} máy: {danh sách}. Liên hệ người bán để gỡ bớt máy." |
| `TRIAL_USED_ON_DEVICE` | 403 (login) | Có | "Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục." |
| `SESSION_ACTIVE_ELSEWHERE` | 409 (login, chính sách `REJECT_NEW`) | Không | "Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại." |
| `INVALID_CREDENTIALS` | 401 (login) | Không | "Sai tên đăng nhập hoặc mật khẩu." |
| `RATE_LIMITED` | 429 | Không | Login: "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút." |
| `SESSION_REVOKED` | 401 (mọi endpoint cần phiên) | Không | "Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại." |
| `DEVICE_REVOKED` | 401 (mọi endpoint cần phiên) | Không | "Máy này đã bị gỡ khỏi tài khoản. Đăng nhập lại hoặc liên hệ người bán." |
| `PASSWORD_RESET` | 401 (mọi endpoint cần phiên) | Không | "Mật khẩu đã được đặt lại. Đăng nhập bằng mật khẩu mới từ người bán." |
| `MUST_CHANGE_PASSWORD` | 403 (mọi endpoint cần phiên, trừ change-password và logout) | Không | Màn hình Đổi mật khẩu bắt buộc (4.8) |
| `INVALID_CURRENT_PASSWORD` | 400 (change-password) | Không | "Mật khẩu hiện tại không đúng." (4.8) |
| `VALIDATION_ERROR` | 400 (body hoặc header sai; change-password: thiếu `currentPassword` khi không bị buộc đổi, `newPassword` ngắn hoặc trùng mật khẩu đang dùng) | Không | Thông điệp của từng trường ở `details.fields[]` (4.8) |
| `CONFLICT` | 409 (change-password: mật khẩu vừa bị đổi bởi request khác) | Không | "Dữ liệu bị trùng hoặc đã thay đổi." Thử lại |
| `NOT_FOUND` | 404 (`GET /logo` khi chưa có logo) | Không | Màn hình đăng nhập không hiện logo (4.2) |

Envelope kèm lỗi đăng nhập có payload như mục 8.1 với `status` bằng mã lỗi, `sessionId`, `deviceId`, `offlineValidUntil` bằng `null`, `fingerprint` và `nonce` lấy từ request. Phần mềm không lưu envelope này.

<!-- END architecture.md 8 -->
