---
title: 'Story 4.2: Màn hình đăng nhập trong phần mềm'
type: feature
ticket: '2'
created: '2026-12-13'
status: built
baseline_revision: '3cb09300138996238ad8cbe8c5e043adc5c226b4'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-man-hinh-ang-nhap-trong-phan-mem.md'
  - '{project-root}/docs/planning/ux-design.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** App desktop "AI Video Factory" (Tauri, repo src_code) mở thẳng vào app chính, chưa có đăng nhập license; Story 4.3–4.6 cần một mô-đun license trong app (port `LicenseClient` của Story 4.1) để dùng tiếp.

**Approach:** Theo phương án (b) của Open question ngôn ngữ SDK (build không người giám sát): mô-đun Rust `license_gate` trong lõi Tauri (cấu hình lúc build, `PUBLIC_KEYS` `k1`/`k2`, dấu vân tay `IOPlatformUUID`, Keychain, HTTP, xác minh envelope, login, meta + logo, đổi mật khẩu) và ba lệnh Tauri; webview chỉ gọi lệnh và dựng màn hình Đăng nhập (UX 4.2), Đổi mật khẩu bắt buộc (UX 4.8), màn hình chặn tạm (TCCN 4), đặt trước `StartupScreen`/`App` khi `isTauri()`.

## Boundaries & Constraints

**Always:**
- Xác minh như `verifyEnvelope` của Story 4.1: `kid` có trong `PUBLIC_KEYS`, khóa base64 chuẩn 32 byte, `sig` base64url không padding 64 byte (giải mã nghiêm ngặt, dạng chuẩn tắc), Ed25519 nghiêm ngặt (`verify_strict`) trên `utf8(license)`, payload JSON `v == 1` đúng kiểu từng trường (thời gian ISO UTC `YYYY-MM-DDTHH:MM:SS(.fff)?Z`, `heartbeatSec` nguyên dương…), `nonce` đúng nonce vừa gửi, `fingerprint` đúng máy, `status` thuộc tập của endpoint (login 200: 7 trạng thái check; lỗi login: đúng mã lỗi). Chưa xác minh thì không tin trường nào.
- Login: body đủ 7 trường (`username`, `password`, `fingerprint`, `deviceName` ≤ 100 ký tự, `os` ≤ 100, `appVersion` = `version` của `tauri.conf.json`, `nonce` 16 byte base64url 22 ký tự mới mỗi request); header `X-App-Version`, `X-Device-Fingerprint`; không `Authorization` ở login, meta, logo; không theo chuyển hướng; chờ tối đa 15 s.
- Phân loại lỗi login như `#loginError` của 4.1: không có phản hồi → `NETWORK`; body lỗi không đọc được → `NETWORK` (5xx) / `INVALID_RESPONSE`; `LOCKED`/`DELETED`/`DEVICE_LIMIT`/`TRIAL_USED_ON_DEVICE` (mọi mã HTTP) phải có `details.envelope` xác minh được với `status == code`, không thì `INVALID_RESPONSE`; `reason` chỉ cho `LOCKED`, `devices` chỉ cho `DEVICE_LIMIT`. Lỗi login không ghi gì vào store.
- Store ba khóa `sessionToken`, `envelope` (JSON `{kid,license,sig}`), `lastServerTime` (max cũ / `serverTime`). Ghi nhớ bật: ghi vào Keychain (generic password, service `com.aivideofactory.desktop`, account `license.sessionToken` / `license.envelope` / `license.lastServerTime`); tắt: chỉ trong bộ nhớ, xóa ba mục Keychain. Token không bao giờ trả về webview, không vào localStorage, file hay log.
- `fingerprint = sha256(utf8(APP_SALT + rawId))` hex thường 64 ký tự, tính một lần; `rawId` (`IOPlatformUUID`), mật khẩu, token không xuất hiện trong request (trừ trường cần thiết), log hay `Debug`.
- Thông điệp theo `error.code` từ bản sao UX 4.2 / bảng 8.5 trong app (i18n: khóa tiếng Anh, `vi.ts` đúng từng câu); mã lạ hiện `error.message` của server; `NETWORK`/`INVALID_RESPONSE` hiện câu lỗi mạng.
- Cấu hình lúc build (build.rs): `AVF_LICENSE_API_URL` (debug mặc định `http://127.0.0.1:3000/api/client`), `AVF_LICENSE_PUBLIC_KEY_K1`, `AVF_LICENSE_PUBLIC_KEY_K2`; URL phải `https` hoặc `http` loopback; bản release thiếu URL hoặc một trong hai khóa (hay khóa sai) thì build dừng; bản debug thiếu khóa chỉ cảnh báo.
- Crate thêm (ghi lý do vào Implementation Notes): `ed25519-dalek` 3, `sha2` 0.11, `base64` 0.23, `ureq` 3 (`native-tls`, không rustls/aws-lc), `security-framework` 3 (chỉ macOS).

**Never:**
- Không sửa license-system (`apps/api`, `packages/shared`, `client-sdk`, `docs/planning`), không đổi CSP, không đổi định dạng envelope; không commit khóa bí mật (test sinh khóa ngẫu nhiên lúc chạy), `.env`, binary.
- Không đổi `StartupScreen`, vòng đời engine (`backend.rs`, `get_backend_info`…), chế độ trình duyệt (`isTauri()` sai thì như cũ), `apps/ai-engine`.
- Không làm check/heartbeat/offline/splash, dùng token đã ghi nhớ khi mở app, giữ `get_backend_info` tới khi gate qua (Story 4.3); màn hình hết hạn/khóa thật, đăng xuất (4.5); đổi mật khẩu thường, tài khoản (4.4); màn hình cập nhật thật, thông báo (4.6). Không sửa `docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md` (4.3).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Login OK | 200, envelope `k1` hoặc `k2`, đúng nonce, fingerprint | `{ state: open…, mustChangePassword, appVersion }`; store có 3 khóa | – |
| Login từ chối có envelope | 403 `LOCKED` (reason) / `DEVICE_LIMIT` (2 máy) / `DELETED` / `TRIAL_USED_ON_DEVICE` | lỗi đúng `code`, `reason`/`devices` | envelope sai, thiếu, `kid` lạ → `INVALID_RESPONSE`, câu lỗi mạng |
| Login lỗi khác | 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED`, 409 `SESSION_ACTIVE_ELSEWHERE`, mất mạng / hết giờ | lỗi đúng `code` | store không đổi |
| 200 không tin được | sai chữ ký, nonce, fingerprint, `v`, thiếu `sessionToken` | `INVALID_RESPONSE` | không lưu |
| Meta / logo | `/meta` 200 có `logoUrl`; logo 200 png | `{ supportPhone, supportZalo, companyName, logoDataUrl: "data:image/png;base64,…" }` | logo 404 / lỗi / mime lạ / > 5 MB → `logoDataUrl: null`; `/meta` lỗi → `NETWORK` |
| Đổi mật khẩu bắt buộc | token có, `newPassword` | `POST /auth/change-password {newPassword}` + Bearer; 204 → trạng thái của envelope đã lưu (xác minh lại) | 400 → `fields[]`; 401 → xóa 3 khóa, lỗi kèm mã; không token → `NOT_LOGGED_IN` |
| Keychain lỗi | ghi / xóa ném | lỗi `KEYCHAIN` | không mở app |

</intent-contract>

## Code Map

Repo app: `SRC` = `/Users/trantienlong/Projects/AI Video Factory/src_code-license` (worktree src_code, nhánh `license/epic-4-client-integration`). Repo này (license-system) chỉ đọc, trừ plan. Không bao giờ sửa, đổi nhánh hay chạy lệnh ghi trong checkout của người dùng `/Users/trantienlong/Projects/AI Video Factory/src_code`; không commit, không push (commit làm sau review). `baseline_revision` là HEAD của `SRC`; license-system bắt đầu ở `24b59e7630e2190239bab3fa32f4d98cc3aaf8d1`. Máy này cần `DEVELOPER_DIR=/Library/Developer/CommandLineTools` cho cargo (xcrun thiếu Xcode.app).

- `client-sdk/reference-ts/src/envelope.ts`, `crypto.ts`, `encoding.ts`, `license-client.ts` (`login`, `#loginError`, `#route`, `#commit`, `getMeta`, `changePassword`, `#sessionRequest`, `#send`), `errors.ts`, `types.ts` -- chỉ đọc: hành vi cần port (Design Notes của plan Story 4.1).
- `client-sdk/test-vectors/gate-vectors.json` (commit `fdde2d17e73e0451d2b993755d3dc1d9b5393959`) -- chép sang `SRC`, test Rust chạy phần xác minh / route / dấu vân tay.
- `docs/planning/ux-design.md` 4.2, 4.8; `architecture.md` 7.2, 8.1–8.5 -- câu chữ và hợp đồng API (đã chép ở Boundaries).
- `apps/api/src/common/filters/all-exceptions.filter.ts` -- chỉ đọc: `400 VALIDATION_ERROR` có `details.fields: [{ field, message }]`.
- `SRC/apps/desktop/src-tauri/src/lib.rs` -- thêm `mod license_gate;`, `app.manage(...)` trong `setup` (phiên bản từ `app.package_info().version`), 3 lệnh vào cả hai nhánh `generate_handler!`. Không đổi phần engine.
- `SRC/apps/desktop/src-tauri/build.rs`, `Cargo.toml` (`rust-version` lên 1.85 vì crate mới), `Cargo.lock` -- cấu hình build, crate mới.
- `SRC/apps/desktop/src/main.tsx` -- `isTauri()`: render `LicenseGate` trước, `onOpen` mới chạy luồng cũ (`StartupScreen` → `getBackend().then(renderApp)` / nhánh `catch` giữ nguyên); trình duyệt: như cũ.
- `SRC/apps/desktop/src/components/StartupScreen.test.tsx` -- mẫu mock `@tauri-apps/api/core`; `src/components/ui/index.tsx` (`Button` có `loading`, `Input`, `Field`, `Notice`, `Card`) -- dựng màn hình theo giao diện sẵn có; `src/lib/i18n.ts` (`t`, `setLang`), `src/i18n/vi.ts` (thêm mục), `src/test-setup.ts` (test mặc định `en`; test license `setLang("vi")`, `afterEach` trả `en`).
- `SRC/scripts/test_all.sh` -- thêm `cargo test` (kèm fallback `DEVELOPER_DIR` như `scripts/dev_desktop.sh` dòng 7). `SRC/README.md` -- mục cấu hình license (biến build, lấy khóa công khai dev).

## Tasks & Acceptance

**Execution:**
- [x] `SRC/apps/desktop/src-tauri/Cargo.toml`, `Cargo.lock`, `build.rs`, `src/license_gate/build_config.rs` -- crate theo Always; `build_config.rs` (dùng chung bằng `#[path]` trong build.rs và crate) có `validate_api_url`, `validate_public_key`; build.rs đọc 3 biến, `cargo:rerun-if-env-changed`, phát `cargo:rustc-env=…`, release thiếu/sai thì `panic!` kèm tên biến, debug thiếu khóa thì `cargo:warning` -- cấu hình lúc build.
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/{mod.rs, encoding.rs, envelope.rs, types.rs, store.rs, transport.rs, device.rs, client.rs, commands.rs}` -- port theo Design Notes; `lib.rs` đăng ký -- mô-đun dùng tiếp cho 4.3–4.6.
- [x] `SRC/apps/desktop/src-tauri/test-vectors/gate-vectors.json` -- bản sao, thêm khóa đầu tiên `"source": { "repo": "license-system", "path": "client-sdk/test-vectors/gate-vectors.json", "commit": "fdde2d17e73e0451d2b993755d3dc1d9b5393959" }`, phần còn lại giữ nguyên.
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/tests/` (`support.rs` transport giả ghi request, khóa ký sinh ngẫu nhiên lúc chạy, máy giả; `login.rs`, `envelope.rs`, `vectors.rs`, `store.rs`, `meta.rs`, `change_password.rs`, `http.rs` server TCP cục bộ cho transport thật, `config.rs`, `live.rs` bỏ qua trừ khi `AVF_LICENSE_IT=1`) -- phủ I/O matrix và TCCN 2–9 ở lõi; Keychain thật bằng service `com.aivideofactory.desktop.test-<ngẫu nhiên>`, tự xóa.
- [x] `SRC/apps/desktop/src/license-gate/{commands.ts, messages.ts, LicenseGate.tsx, LoginScreen.tsx, ChangePasswordScreen.tsx, BlockedScreen.tsx}`, `src/main.tsx`, `src/i18n/vi.ts` -- webview theo Design Notes.
- [x] `SRC/apps/desktop/src/license-gate/*.test.tsx` -- vitest mock `invoke`, `setLang("vi")`: TCCN 1–7 ở giao diện, không `console.*` nào chứa mật khẩu, mọi `t("…")` trong `src/license-gate/` có mục `VI`.
- [x] `SRC/scripts/test_all.sh`, `SRC/README.md` -- cổng test và hướng dẫn.
- [x] Kiểm tra với API thật (Implementation Notes): `pnpm --filter api build` ở license-system, DB `license_test_w2` (`TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2`), khóa `k1`, `k2` sinh vào scratchpad, api trên cổng riêng, tạo khách qua admin API; chạy `live.rs` với `k1`, rồi chạy lại api `LICENSE_ACTIVE_KID=k2` (khóa `k2`) và chạy lại; thêm một lần sai mật khẩu, khóa khách (`LOCKED` có lý do), reset mật khẩu (`mustChangePassword` → đổi → 204). Không tạo `.env`. Docker không chạy được thì ghi "chưa chạy" kèm lý do.
- [x] Kiểm tra đột biến (sửa tạm, hoàn lại, `git diff` sạch): bỏ so `nonce`; bỏ so `fingerprint`; nhận `kid` lạ; tin `reason` khi envelope lỗi đăng nhập không xác minh được. Mỗi đột biến làm đỏ ít nhất một test; ghi kết quả.

**Acceptance Criteria:**
- Given app Tauri chưa đăng nhập, `/meta` có logo, when cửa sổ hiện, then thấy logo (ảnh `data:`), "Đăng nhập", "Tên đăng nhập", "Mật khẩu" + nút hiện/ẩn, "Ghi nhớ đăng nhập" (bật sẵn), [Đăng nhập], "Quên mật khẩu?", không có thanh điều hướng hay trang app chính; `/meta` lỗi hoặc không logo thì hiện chữ "AI Video Factory".
- Given tài khoản `ACTIVE`, when đăng nhập đúng, then nút đang tải và bị vô hiệu tới khi có kết quả, request login có đủ 7 trường đúng định dạng, envelope xác minh bằng `PUBLIC_KEYS` (kể cả ký bằng `k2`), rồi luồng `StartupScreen` → app chính chạy; `kid` lạ bị từ chối như chữ ký sai.
- Given server trả lần lượt 7 mã lỗi của TCCN 3 rồi mất mạng, when bấm [Đăng nhập], then vẫn ở màn hình Đăng nhập với đúng câu UX 4.2 (DEVICE_LIMIT liệt kê "MacBook của Lan, iMac văn phòng", LOCKED "…bị khóa: Chưa thanh toán…"); envelope sai thì câu lỗi mạng; store không đổi.
- Given đăng nhập thành công với `EXPIRED`, `PENDING_PAYMENT` hoặc `UPDATE_REQUIRED`, when xong, then màn hình chặn với thông điệp bảng 8.5 / UX 4.5–4.6, không lối vào app chính, `StartupScreen`/`App` không render.
- Given "Ghi nhớ đăng nhập" bật / tắt, when đăng nhập thành công, then bật: ba mục ở Keychain (test Keychain thật trên macOS), không ở bộ nhớ webview; tắt: chỉ trong bộ nhớ lõi, mục Keychain cũ bị xóa.
- Given `/meta` có SĐT "0901234567", Zalo "0907654321", when bấm "Quên mật khẩu?", then hiện "Liên hệ người bán để được đặt lại mật khẩu: 0901234567 · Zalo 0907654321"; thiếu Zalo bỏ "· Zalo …"; `/meta` lỗi hiện câu lỗi mạng; request `/meta` không có `Authorization`.
- Given `mustChangePassword`, when đăng nhập bằng mật khẩu tạm, then màn hình Đổi mật khẩu chỉ có "Mật khẩu mới", "Nhập lại mật khẩu mới", không có nút quay lại; < 8 ký tự hoặc không khớp báo lỗi tại ô, không gọi lệnh; hợp lệ gửi `{ newPassword }`, 204 rồi đi tiếp như TCCN 2 hoặc 4; lỗi `fields` của server hiện tại ô.
- Given cùng máy, when đọc `IOPlatformUUID` hai lần (hai instance client), then cùng `fingerprint` = sha256(salt + ID); ID thô, mật khẩu, token không có trong request (ngoài trường cần thiết), `Debug`, log lõi hay console webview.
- Given build release thiếu `AVF_LICENSE_PUBLIC_KEY_K2` hoặc URL `http://` không phải loopback, when build, then build dừng với thông điệp nêu tên biến.

## Implementation Notes

Làm trong `SRC` (nhánh `license/epic-4-client-integration`, chưa commit). license-system không đổi gì ngoài plan này (chỉ `pnpm --filter api build` tạo `apps/api/dist`, đã có trong `.gitignore`).

**Crate thêm (lý do):**
- `ed25519-dalek` 3.0.0: `VerifyingKey::verify_strict` (RFC 8032 nghiêm ngặt, như `zip215: false` của 4.1). Test sinh khóa ký bằng `SigningKey::from_bytes(&<32 byte getrandom>)` lúc chạy, không cần feature `rand_core`, không có khóa bí mật cố định.
- `sha2` 0.11.2: dấu vân tay. `base64` 0.23.1: `STANDARD` / `URL_SAFE_NO_PAD`, thêm kiểm dạng chuẩn tắc bằng mã hóa lại như `encoding.ts`.
- `ureq` 3.6.0, `default-features = false`, feature `native-tls-no-default` (không phải `native-tls`): vẫn là native-tls (Security.framework), không rustls / aws-lc, nhưng không nhúng bộ root Mozilla `webpki-root-certs`; agent đặt `RootCerts::PlatformVerifier` = kho tin cậy của hệ thống. `http_status_as_error(false)`, `max_redirects(0)` + `max_redirects_will_error(false)` (3xx là một phản hồi, không theo), `timeout_global(15 s)`. Cargo.lock có thêm `openssl*` chỉ cho target Linux của native-tls.
- `security-framework` 3.7.0 (chỉ macOS): generic password. `rust-version` 1.80 → 1.85 (ed25519-dalek 3 đòi 1.85).

**Quyết định nhỏ:**
- Bản release nhận biết bằng `PROFILE=release` trong build.rs. Lỗi cấu hình liệt kê mọi biến sai cùng lúc. Thêm: `k2` trùng `k1` thì release dừng, debug chỉ cảnh báo. Khóa sai định dạng thì cả debug cũng dừng (chỉ thiếu khóa mới là cảnh báo). Crate kiểm lại cấu hình lúc chạy (`ClientConfig::compiled`); điểm Ed25519 hợp lệ được kiểm khi xác minh và trong test `config.rs`.
- Lỗi HTTP của `/meta` theo `httpError` của 4.1 (mã server; 5xx không đọc được → `NETWORK`; còn lại `INVALID_RESPONSE`); webview hiện câu lỗi mạng cho mọi lỗi `/meta`. Logo: ngoài mime và ≤ 5 MB còn kiểm chữ ký file (PNG / JPEG / WebP), ảnh hỏng thì hiện chữ "AI Video Factory".
- Store: `lastServerTime` = max(Keychain, bộ nhớ, `serverTime`). Ghi Keychain theo thứ tự envelope → `lastServerTime` → token; lỗi giữa chừng xóa cả ba mục (không để phiên dở); lỗi đọc / ghi / xóa Keychain → `KEYCHAIN`, trạng thái cũ giữ nguyên.
- `deviceName` rỗng → "Computer" (server đòi 1–100 ký tự); ký tự điều khiển thành khoảng trắng; cắt 100 ký tự. `os` cắt 100. Lỗi của `spawn_blocking` → `NETWORK`.
- Đổi mật khẩu: 401 xóa ba khóa; webview quay về Đăng nhập kèm câu của mã khi mã là `SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET`, `NOT_LOGGED_IN`. Lỗi `fields` ở `newPassword` hiện tại ô, trường khác hiện thành thông báo chung.
- Câu thêm ngoài UX (giữ tối thiểu, cùng câu dự phòng của server trong `messages.vi.ts`): `DEVICE_LIMIT` không có danh sách máy → "Tài khoản đã dùng hết số máy cho phép. Liên hệ người bán để gỡ bớt máy."; `LOCKED` không có lý do → "Tài khoản đã bị khóa. Liên hệ người bán."; `KEYCHAIN` → "Không lưu được thông tin đăng nhập vào Keychain. Thử lại."; `DEVICE_ID` → "Không đọc được mã của máy này."; không có SĐT lẫn Zalo → "Liên hệ người bán để được đặt lại mật khẩu."; ba câu của màn hình đổi mật khẩu theo Design Notes. Nút hiện / ẩn có nhãn "Hiện mật khẩu" / "Ẩn mật khẩu". Màn hình chặn tạm chỉ có câu của trạng thái, không nút.
- Clippy `-D warnings`: `#![allow(clippy::result_large_err)]` ở `license_gate` (`ClientError` trả thẳng cho webview), `#[allow(dead_code)]` cho `LoginRequired`, `MustChangePassword` (dùng từ 4.3), `#[cfg_attr(not(target_os = …), allow(dead_code))]` cho parser của nền tảng khác (theo `explorer_path`). lib.rs: thêm một dòng `//!` trống trước "The frontend only gets…" để hết cảnh báo `doc_lazy_continuation` có từ trước; phần engine không đổi.
- Vector: bản sao có `source` là khóa đầu (test đọc chuỗi thô vì `serde_json::Map` sắp xếp khóa). Test chạy phần xác minh (k1, k2, kid lạ, chữ ký, nonce, fingerprint, `v`, sửa byte), `route` và envelope đã lưu (không so nonce); các bước giờ / offline để 4.3. Thêm `tests/device.rs` (parser `ioreg`, `reg`, `machine-id`, cắt tên, hằng `APP_SALT`, máy thật đọc `IOPlatformUUID` hai lần) ngoài danh sách file của plan.
- In-app self-test (`VITE_AVF_SELFTEST`) giờ cần đăng nhập trước vì cổng đứng trước App (công cụ dev chạy tay).

**Kiểm thử (2026-12-13):**
- `cargo test` (src-tauri): 73 passed (72 của `license_gate` + 1 có sẵn), `live` bỏ qua khi thiếu `AVF_LICENSE_IT`; chạy lại với `AVF_LICENSE_PUBLIC_KEY_K1/K2` dev đặt lúc build: 73 passed. Keychain thật: service `com.aivideofactory.desktop.test-<ngẫu nhiên>`, tự xóa.
- `cargo clippy --all-targets -- -D warnings`: sạch (có đặt khóa dev: không cảnh báo nào; không đặt: chỉ 2 dòng `cargo:warning` cố ý của bản debug thiếu khóa).
- `cargo check --release` không đặt biến: build.rs dừng, nêu `AVF_LICENSE_API_URL`, `AVF_LICENSE_PUBLIC_KEY_K1`, `AVF_LICENSE_PUBLIC_KEY_K2`. Có URL + K1, thiếu K2: dừng, chỉ nêu `AVF_LICENSE_PUBLIC_KEY_K2`. `http://license.example.com/api/client`: dừng, nêu `AVF_LICENSE_API_URL`. Đủ ba biến: `Finished release`.
- `pnpm --filter desktop typecheck`: sạch. `pnpm --filter desktop test`: 92 passed, 1 skipped (live engine) — 24 test mới trong `src/license-gate/` (TCCN 1–7 ở giao diện, `main.tsx` thứ tự màn hình, console không có mật khẩu, localStorage không có phiên, mọi `t("…")` có mục `VI`).
- `scripts/test_all.sh`: lần 1 venv mới của worktree chỉ có gói gốc → ruff sạch, pytest 9 failed / 362 passed vì thiếu gói tùy chọn (yt-dlp, eSpeak, onnxruntime, sea_g2p; `apps/ai-engine` không bị story đụng tới). Sau `uv sync --extra tts --extra tts-en-permissive --extra tts-ja --extra tts-vi --extra translator` (trong worktree): ruff sạch, pytest 2 failed / 370 passed / 7 skipped, cả hai ở `tests/test_setup.py` (hàng chờ tải lần đầu, trạng thái model `diarization:sherpa:pyannote-eres2net` là `missing` thay vì `failed`): phụ thuộc môi trường, `apps/ai-engine` không đổi. Script dừng ở pytest (`set -e`), nên hai bước sau chạy riêng đúng như trong script (cùng `PATH`, fallback `DEVELOPER_DIR`): `pnpm typecheck && pnpm test` xanh, `cargo test` 73 passed. `pnpm --filter desktop build` (tsc + vite) cũng xanh (đã xóa `dist`). pytest (`tests/test_render_spec.py`) ghi lại `apps/desktop/src/player/__fixtures__/spec_sample.json` mỗi lần chạy (có từ trước): đã hoàn lại bằng `git checkout`, vitest chạy lại 92 passed.
- license-system (worktree): `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434).
- `git grep --untracked -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\["` trong `apps/desktop`: không có kết quả.

**Kiểm tra với API thật:** Docker `postgres-test` chạy; DB `license_test_w2` (migrate deploy: không còn migration chờ). api build của worktree chạy trên cổng 3942 (`node dist/main.js`, biến môi trường đặt trên dòng lệnh, không tạo `.env`), khóa `k1`, `k2` sinh bằng `cli generate-keys --out` vào scratchpad. Admin `smokeadmin` có sẵn trong DB: đặt lại mật khẩu bằng `cli reset-admin-password`, đổi mật khẩu qua admin API; cấu hình công ty (SĐT 0901234567, Zalo 0907654321, logo PNG) và tạo khách qua admin API. Kết quả `live.rs` (transport thật, `IOPlatformUUID` thật đọc hai lần cùng `fingerprint` = sha256(APP_SALT + ID), store bộ nhớ):
- API ký `k1`: `/meta` có logo (data URL) → đăng nhập khách dùng thử → `open`, envelope `kid` k1. Sai mật khẩu → `INVALID_CREDENTIALS`. Khóa khách lý do "Chưa thanh toán" → `LOCKED`, `reason` "Chưa thanh toán" (envelope xác minh được). Khách dùng thử thứ hai trên cùng máy → `TRIAL_USED_ON_DEVICE`. Khách chưa kích hoạt → đăng nhập được, trạng thái `expired` / `PENDING_PAYMENT`. Reset mật khẩu → `mustChangePassword` → đổi mật khẩu (204) → `open`.
- API chạy lại với `LICENSE_ACTIVE_KID=k2` (khóa `k2`): reset → đổi mật khẩu → `open` với `kid` k2; đăng nhập thường → `open`, `kid` k2; client chỉ có `k1` → `INVALID_RESPONSE` (kid lạ bị từ chối). Log api không chứa mật khẩu khách.

**Kiểm tra đột biến** (sửa tạm bằng script, khôi phục từ bản sao, so byte giống hệt; các file là file mới nên dùng bản sao thay `git diff`):
- Bỏ so `nonce` → 4 test đỏ (`nonce_fingerprint_and_status_are_compared`, `rejections_without_a_verifiable_envelope_are_invalid_responses`, `untrusted_200_answers_…`, `answers_of_the_server_verify_…` của vector).
- Bỏ so `fingerprint` → 4 test đỏ (cùng bốn test).
- Nhận `kid` lạ (dùng khóa đầu tiên) → 2 test đỏ (`keys_signatures_and_kids_are_checked_strictly`, `unknown_kid_is_refused_like_a_bad_signature`).
- Tin `reason` của envelope lỗi đăng nhập không xác minh được → 1 test đỏ (`rejections_without_a_verifiable_envelope_are_invalid_responses`).

**Chưa làm / rủi ro:** chưa chạy app thật bằng `scripts/dev_desktop.sh` (kiểm thử thủ công của người dùng ở Verification). Nhánh Windows / Linux của `device.rs` chưa biên dịch trên máy này (chỉ macOS; parser có test). Bản dev không ký có thể hỏi quyền Keychain sau mỗi lần build lại. Build release (`scripts/build_macos*.sh`) giờ cần ba biến license.

**Sửa sau review (2026-12-13):**
- `client.rs` `change_password`: server trả 2xx nhưng envelope đã lưu không đọc / xác minh được → xóa phiên (bỏ qua lỗi xóa), trả `NOT_LOGGED_IN` (webview về Đăng nhập kèm câu "Phiên đăng nhập đã kết thúc…") thay vì kẹt ở màn hình đổi mật khẩu; 401 luôn trả mã 401 của server dù xóa Keychain lỗi (như `try … finally` của 4.1). Test mới: `keychain_read_failure_after_the_change_ends_the_session`, `a_401_keeps_its_code_when_the_keychain_cannot_be_cleared`; `a_tampered_stored_envelope_is_not_trusted_after_the_change` nay kỳ vọng `NOT_LOGGED_IN` và phiên rỗng.
- `device.rs` `clean_text`: giới hạn 100 đếm theo đơn vị UTF-16 (như Zod `.max(100)` của server), không cắt đôi ký tự; test emoji trong `tests/device.rs` và `device_name_and_os_fit_the_login_limits`.
- `LoginScreen.tsx`: bấm "Quên mật khẩu?" khi `/meta` đang lỗi thì gọi lại `/meta`; test mới `asks /meta again when it failed at start-up`. `LicenseGate.test.tsx` thêm hai mã cục bộ `KEYCHAIN`, `DEVICE_ID` vào bảng câu lỗi (vẫn ở màn hình Đăng nhập).
- `build_config.rs`, README: câu cảnh báo thiếu khóa ở bản debug nói đúng là chỉ envelope ký bằng khóa thiếu (`k1` / `k2`) bị từ chối.
- Kiểm lại toàn bộ sau sửa: `cargo test` 75 passed; `cargo clippy --all-targets -- -D warnings` sạch; `cargo check --release` không biến vẫn dừng và nêu đủ ba biến; `pnpm --filter desktop typecheck` sạch, `pnpm --filter desktop test` 93 passed / 1 skipped; `scripts/test_all.sh` (trước sửa, `apps/ai-engine` không đổi): ruff sạch, pytest 2 failed / 370 passed / 7 skipped (hai test môi trường của `tests/test_setup.py`, xem trên), `spec_sample.json` bị pytest ghi lại đã hoàn lại; license-system `pnpm lint && pnpm typecheck && pnpm test` xanh.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `change_password` 2xx: lỗi đọc Keychain / envelope đã lưu không xác minh được sau khi server đã đổi mật khẩu trả `KEYCHAIN` / `INVALID_RESPONSE`, webview ở lại màn hình đổi mật khẩu và mọi lần thử lại đều hỏng (server nay đòi `currentPassword`) — đã xác minh ở nhánh 2xx và `SESSION_ENDED_CODES`; hiếm (envelope vừa ghi trong cùng lần chạy). Đã sửa: xóa phiên, trả `NOT_LOGGED_IN` → về Đăng nhập; 2 test.
  - `[low]` `[patch]` `change_password` 401: `store.clear()?` lỗi xóa Keychain biến mã 401 thành `KEYCHAIN`, webview không về Đăng nhập, token đã bị thu hồi còn trong Keychain gây 401 lặp — đã xác minh (`clear()` đặt `remembered = true` rồi mới xóa Keychain). Đã sửa: vẫn xóa, luôn trả lỗi 401 của server; 1 test.
  - `[low]` `[patch]` `clean_text` cắt 100 theo Unicode scalar, server đếm UTF-16 (`z.string().max(100)`): tên máy nhiều emoji qua cắt của client mà vẫn bị 400 — đã xác minh với `clientLoginSchema`; hiếm. Đã sửa: đếm UTF-16, không cắt đôi ký tự; test emoji.
  - `[low]` `[patch]` `LoginScreen` chỉ gọi `/meta` một lần lúc mở: lỗi mạng lúc khởi động làm mất logo và "Quên mật khẩu?" hiện câu lỗi mạng suốt lần chạy dù mạng đã có lại — đã xác minh (effect chạy một lần, bấm link chỉ bật `forgot`). Đã sửa: bấm link khi `/meta` lỗi thì gọi lại; 1 test.
  - `[low]` `[patch]` Cảnh báo thiếu khóa ở bản debug và README nói "từ chối mọi lần đăng nhập", sai khi chỉ thiếu một khóa (`PublicKeys::new` chỉ bỏ khóa rỗng) — đã xác minh. Đã sửa câu ở `build_config.rs` và README.

## Design Notes

**Quyết định Open question (build không người giám sát):** ngôn ngữ SDK theo (b) Rust trong lõi Tauri; "Ghi nhớ đăng nhập" mặc định bật (a); màn hình license theo i18n của app (a); cổng chỉ trong bản Tauri (a). Tên mô-đun `license_gate` (Rust) / `license-gate` (webview) để không lẫn "licence" của model.

**Lõi Rust** (đồng bộ, lệnh chạy trong `tauri::async_runtime::spawn_blocking` như `get_backend_info`):
```rust
pub trait Transport: Send + Sync { fn send(&self, req: &HttpRequest) -> Result<HttpResponse, NetworkError>; } // ureq: http_status_as_error(false), max_redirects(0), timeout 15 s, native-tls + system roots
pub trait SecureStore: Send + Sync { fn get(&self, k: &str) -> Result<Option<String>, StoreError>; fn set(..); fn delete(..); } // MemoryStore, KeychainStore{service} (macOS)
pub trait Machine: Send + Sync { fn raw_id(&self) -> Result<String, DeviceError>; fn device_name(&self) -> String; fn os(&self) -> String; }
impl LicenseClient { login(&self, user, pass, remember) -> Result<LoginResult, ClientError>; meta(&self) -> Result<MetaView, ClientError>; change_password(&self, new) -> Result<LicenseState, ClientError> }
```
- `LicenseState`: enum `#[serde(tag = "type", rename_all = "camelCase")]`, cùng tên và trường với `LicenseState` của 4.1 (`open`, `updateRequired`, `expired`, `locked`, `noConnection`, `loginRequired`, `mustChangePassword`); `route(payload)` như `#route`.
- `SessionStore`: Keychain + bộ nhớ; `remember` chọn nơi ghi; `remember=false` xóa ba mục Keychain trước khi ghi bộ nhớ. Mặc định (khi chưa đăng nhập) đọc Keychain, để 4.3 dùng.
- `Machine` macOS: `/usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice` lấy `IOPlatformUUID`; tên máy `scutil --get ComputerName`; `os` = "macOS {sw_vers -productVersion} ({arm64|x86_64})". Windows: `MachineGuid` qua `reg query`, `COMPUTERNAME`; Linux: `/etc/machine-id` (giữ app chạy được từ mã nguồn; Keychain chỉ macOS, nơi khác dùng bộ nhớ). Parser là hàm thuần có test.
- `meta()`: `GET /meta`; `logoUrl` chỉ nhận đường dẫn bắt đầu bằng một `/`, ghép với origin của API URL; logo nhận `image/png|jpeg|webp` ≤ 5 MB thành `data:` URL.
- `change_password()`: thành công trả `route()` của envelope đã lưu, xác minh lại với nonce bỏ qua.
- Lệnh: `license_login({ username, password, remember }) → { state, mustChangePassword, appVersion }`, `license_meta() → { supportPhone, supportZalo, companyName, logoDataUrl }`, `license_change_password({ newPassword }) → LicenseState`. Lỗi: `{ code, message, reason?, devices?, fields? }`. Mã cục bộ: `NETWORK`, `INVALID_RESPONSE`, `NOT_LOGGED_IN`, `KEYCHAIN`, `DEVICE_ID`.
- `APP_SALT = "com.aivideofactory.desktop/fingerprint/v1:"`: hằng số sản phẩm trong mã, không bao giờ đổi (đổi là mọi máy thành máy mới).

**Webview:** `LicenseGate` giữ bước `login | changePassword | blocked`; `onOpen()` chỉ gọi khi trạng thái `open`. `messages.ts`: `loginErrorMessage(error)` trả câu theo mã (`DEVICE_LIMIT`: `{n}` = số máy, danh sách nối ", "; `LOCKED`: lý do; mã lạ: `error.message`). Màn hình chặn tạm: `expired` → "Tài khoản đã hết hạn" / "Tài khoản chưa được kích hoạt"; `updateRequired` → câu UX 4.6 với `appVersion`; `locked` → câu 8.5; không nút vào app. Câu phụ ngoài UX giữ tối thiểu, giọng ngắn như admin ("Bạn đang dùng mật khẩu tạm. Đổi mật khẩu để tiếp tục.", "Mật khẩu phải có ít nhất 8 ký tự.", "Mật khẩu nhập lại không khớp.").

## Verification

**Commands:**
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test` -- expected: mọi test xanh (live bỏ qua).
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo clippy --all-targets -- -D warnings` -- expected: không cảnh báo.
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo check --release` (không đặt biến khóa) -- expected: build.rs dừng, thông điệp nêu `AVF_LICENSE_PUBLIC_KEY_K1`.
- `cd SRC && pnpm --filter desktop typecheck && pnpm --filter desktop test` -- expected: xanh, test cũ không đỏ.
- `cd SRC && scripts/test_all.sh` -- expected: xanh; phần Python không chạy được vì môi trường thì ghi Implementation Notes.
- Ở license-system: `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (story không đổi license-system).
- `git -C SRC grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop` -- expected: không có khóa bí mật cố định.

**Manual checks (if no CLI):**
- Người dùng (không chặn build): `scripts/dev_desktop.sh` với API dev và `AVF_LICENSE_PUBLIC_KEY_K1/K2`; đăng nhập có ghi nhớ, mở Keychain Access xem mục `com.aivideofactory.desktop`; bản dev không ký có thể hỏi quyền Keychain (bấm "Always Allow"); thử sai mật khẩu, khóa, quá số máy; build release cần đặt ba biến.

## Auto Run Result

Status: built

- **Tóm tắt:** App desktop "AI Video Factory" (repo src_code, worktree `src_code-license`, nhánh `license/epic-4-client-integration`) có màn hình Đăng nhập đúng UX 4.2 đứng trước `StartupScreen` / app chính trong bản Tauri (chế độ trình duyệt giữ nguyên). Theo phương án (b) của Open question ngôn ngữ SDK: mô-đun Rust `license_gate` trong lõi Tauri port phần login của `LicenseClient` (Story 4.1): cấu hình lúc build (`AVF_LICENSE_API_URL`, `AVF_LICENSE_PUBLIC_KEY_K1/K2`, release thiếu / sai thì build dừng), xác minh envelope Ed25519 nghiêm ngặt (`kid` k1/k2, nonce, fingerprint, `v`, trạng thái), dấu vân tay `sha256(APP_SALT + IOPlatformUUID)`, phiên trong Keychain (ghi nhớ bật, mặc định) hoặc bộ nhớ, `/meta` + logo dạng `data:`, đổi mật khẩu bắt buộc; ba lệnh Tauri, token không bao giờ tới webview. Webview: thông điệp lỗi theo mã (bản Việt đúng câu UX 4.2 / 8.5), "Quên mật khẩu?", màn hình Đổi mật khẩu bắt buộc (UX 4.8), màn hình chặn tạm cho `EXPIRED` / `PENDING_PAYMENT` / `UPDATE_REQUIRED` / `LOCKED` / `DELETED`. Các Open question khác theo phương án (a): ghi nhớ mặc định bật, i18n của app, cổng chỉ trong bản Tauri.
- **File thay đổi (src_code):**
  - `apps/desktop/src-tauri/src/license_gate/` — mô-đun (build_config, encoding, envelope, types, store, transport, device, client, commands) và `tests/` (75 test Rust gồm Keychain thật, server HTTP cục bộ, vector, live bỏ qua mặc định).
  - `apps/desktop/src-tauri/build.rs`, `Cargo.toml`, `Cargo.lock`, `src/lib.rs` — cấu hình build, crate mới, đăng ký lệnh (engine không đổi).
  - `apps/desktop/src-tauri/test-vectors/gate-vectors.json` — bản sao vector Story 4.1 kèm `source` (commit `fdde2d17e73e0451d2b993755d3dc1d9b5393959`).
  - `apps/desktop/src/license-gate/` — `commands.ts`, `messages.ts`, `LicenseGate.tsx`, `LoginScreen.tsx`, `ChangePasswordScreen.tsx`, `BlockedScreen.tsx`, test vitest (`LicenseGate.test.tsx`, `main.test.tsx`).
  - `apps/desktop/src/main.tsx` (cổng trước luồng cũ), `src/i18n/vi.ts` (câu Việt), `scripts/test_all.sh` (thêm `cargo test`, fallback `DEVELOPER_DIR`), `README.md` (mục License gate).
  - license-system: chỉ plan này.
- **Commit:** src_code (worktree `src_code-license`, nhánh `license/epic-4-client-integration`, không push) `8b2489e85e0a520265d7b9b34a76653aa6892dce`; license-system: commit chứa plan này trên nhánh `epic-4-client-integration`.
- **Crate thêm:** `ed25519-dalek` 3.0.0, `sha2` 0.11.2, `base64` 0.23.1, `ureq` 3.6.0 (`native-tls-no-default`, kho tin cậy hệ thống), `security-framework` 3.7.0 (chỉ macOS); `rust-version` 1.85.
- **Review (quick, 5 phát hiện):** patch 5 (đều `low`: phiên kẹt sau đổi mật khẩu khi envelope đã lưu hỏng; 401 mất mã khi xóa Keychain lỗi; cắt tên máy theo UTF-16; gọi lại `/meta` khi bấm "Quên mật khẩu?"; câu cảnh báo thiếu khóa). Không defer, không reject.
- **Đề xuất review tiếp:** `false` — lượt đầu patch high 0, medium 0, low 5.
- **Kiểm tra:** `cargo test` 75 passed; `cargo clippy --all-targets -- -D warnings` sạch; `cargo check --release` không biến dừng và nêu đủ ba biến; `pnpm --filter desktop typecheck` sạch; `pnpm --filter desktop test` 93 passed / 1 skipped; `scripts/test_all.sh`: ruff sạch, pytest 2 failed / 370 passed (hai test môi trường `tests/test_setup.py`, `apps/ai-engine` không đổi; hai bước sau chạy riêng xanh); license-system `pnpm lint && pnpm typecheck && pnpm test` xanh (không có endpoint mới nên không chạy e2e); API thật (DB `license_test_w2`, khóa k1 rồi k2): login `open`, `INVALID_CREDENTIALS`, `LOCKED` kèm lý do, `TRIAL_USED_ON_DEVICE`, `PENDING_PAYMENT`, đổi mật khẩu bắt buộc → `open`, k2 nhận / client chỉ có k1 từ chối, `IOPlatformUUID` thật hai lần cùng fingerprint; 4 đột biến đều bị test bắt; không có khóa bí mật cố định.
- **Rủi ro còn lại / để người dùng:** chạy app thật `scripts/dev_desktop.sh` với API dev và `AVF_LICENSE_PUBLIC_KEY_K1/K2` (Keychain Access xem mục `com.aivideofactory.desktop`, bản dev không ký có thể hỏi quyền Keychain); build release (`scripts/build_macos*.sh`) nay bắt buộc ba biến license; nhánh Windows / Linux của `device.rs` chưa biên dịch thử; self-test trong app (`VITE_AVF_SELFTEST`) cần đăng nhập trước; hai test pytest môi trường của `tests/test_setup.py` đỏ sẵn; token đã ghi nhớ chưa được dùng khi mở app (Story 4.3).
