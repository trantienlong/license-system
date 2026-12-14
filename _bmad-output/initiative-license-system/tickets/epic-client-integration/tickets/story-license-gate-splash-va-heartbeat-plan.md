---
title: 'Story 4.3: License gate, splash và heartbeat'
type: feature
ticket: '3'
created: '2026-12-13'
status: built
baseline_revision: '8b2489e85e0a520265d7b9b34a76653aa6892dce'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-license-gate-splash-va-heartbeat.md'
  - '{project-root}/docs/planning/ux-design.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred:
  - summary: >-
      Sự kiện `backend-ready` của lõi vẫn mang cổng và token engine tới webview bất kể license gate, nên một giao diện bị sửa (bundle JS bị can thiệp) lấy được token engine mà không qua gate.
    evidence: |-
      `backend::start` phát `app.emit("backend-ready", info())` (url + token) khi engine sẵn sàng: lúc mở app, song song với splash / Đăng nhập, và mỗi lần `monitor` khởi động lại engine; `core:default` cho webview quyền `listen`. Có từ trước story (commit 7d56dcb), story không đụng `backend.rs`. Không mã nào trong `apps/desktop/src` nghe sự kiện này, bản release không bật devtools, CSP `script-src 'self'`: chỉ người cố tình sửa bundle mới dùng được, cùng loại với Open question (a) của epic (engine không tự kiểm tra license; PRD không đòi chống can thiệp ngoài FR-66–68). Lệnh `get_backend_info` / `restart_backend` vẫn bị chặn đúng. Bản sửa một dòng (phát sự kiện không kèm payload; không ai dùng payload) nằm trong `backend.rs`, file plan cấm sửa: cần PO / Winston quyết cùng câu hỏi chống can thiệp engine.
    location: >-
      src_code apps/desktop/src-tauri/src/backend.rs:246 (gọi từ setup trong lib.rs)
    severity: low
---

<intent-contract>

## Intent

**Problem:** App "AI Video Factory" (repo src_code) mới có đăng nhập (Story 4.2): token đã ghi nhớ không được dùng khi mở app, không có check, heartbeat, offline grace, chống chỉnh giờ; sau khi đăng nhập app chính chạy mãi dù tài khoản bị khóa hay hết hạn, và lõi Rust trả cổng / token engine cho bất kỳ ai gọi `get_backend_info`.

**Approach:** Port phần gate của `LicenseClient` (Story 4.1: `gate`, `#evaluate`, `#offlineState`, `#run`, lập lịch, thế hệ / số thứ tự) vào `LicenseClient` Rust của Story 4.2 với đồng hồ và bộ hẹn giờ thay được; một luồng nền chạy hẹn giờ, mỗi trạng thái phát sự kiện `license-state` cho webview; lõi chỉ trả `get_backend_info` / `restart_backend` khi trạng thái hiện hành là `open` kể từ lần tải trang gần nhất. Webview: splash, bộ định tuyến UX 4.1 phủ toàn cửa sổ lên app chính (phương án (a): không gỡ app chính, `#root` thành `inert`), màn hình "Không kết nối được", nhãn offline.

## Boundaries & Constraints

**Always:**
- Đúng giả mã architecture 8.3 và hành vi của `license-client.ts` (4.1): phân loại phản hồi check / heartbeat (lỗi mạng, hết giờ, 5xx, 429 → offline gate; 401 → xóa 3 khóa + `loginRequired{code}`; 403 `MUST_CHANGE_PASSWORD` → `mustChangePassword`, giữ token; 200 xác minh được (nonce vừa gửi, fingerprint, 7 trạng thái check) → lưu envelope, `lastServerTime = max`, mốc đồng hồ đơn điệu, `route`; còn lại → `noConnection INVALID_RESPONSE`, không offline, không ghi store). Offline theo đúng thứ tự 8.3: envelope đã lưu → xác minh (bỏ so nonce) → trạng thái từ chối thì `route` → `now < lastServerTime − 5 phút` → cùng lần chạy `abs((now − anchor.serverTime) − (mono − anchor.mono)) > 5 phút` → `now > offlineValidUntil` (bằng thì còn mở; `null` → `OFFLINE_EXPIRED`). Hằng số: thử lại 60 000 ms, dung sai 300 000 ms, heartbeat mặc định 300 s.
- Lập lịch một hẹn giờ như `#scheduleAfter`: `open` offline → 60 s (heartbeat nếu đang bật, không thì check); `open` online + heartbeat bật → `heartbeatSec` của envelope mới nhất; trạng thái khác → tắt heartbeat, không hẹn. Mỗi lần đánh giá còn hiện hành phát đúng một trạng thái; lần bị thay thế (thế hệ đổi, hoặc có lần mới hơn) không ghi store, không phát, không hẹn. Lỗi store / ID máy → phát `noConnection NETWORK`; 401 vẫn phát `loginRequired` dù xóa store lỗi.
- Đồng hồ đơn điệu theo 8.3 / 8.4 như đang viết: `std::time::Instant` (mốc chỉ trong bộ nhớ của lần chạy), kiểm `abs()`; không tự thêm quy tắc mới (rủi ro máy ngủ: Design Notes).
- Không có token → `loginRequired`, không gửi request. Mọi check / heartbeat có `Authorization: Bearer`, `X-App-Version`, `X-Device-Fingerprint`, body `{ nonce }` 16 byte mới.
- Chuỗi giao diện qua `t()`, bản Việt đúng câu chữ UX 4.1, 4.2 và ticket (Design Notes); test license `setLang("vi")`.
- Chạy toàn bộ `test-vectors/gate-vectors.json` (bản sao đã có, khớp license-system `fdde2d1`) qua `LicenseClient` Rust với đồng hồ, nonce và transport giả, đủ mọi kiểm của runner TS.

**Never:**
- Không sửa license-system ngoài plan này; không đổi định dạng envelope, CSP, capabilities; không đổi `StartupScreen`, `backend.rs`, vòng đời engine, `apps/ai-engine`, chế độ trình duyệt (`isTauri()` sai: như cũ); không xóa dữ liệu dự án khi bị chặn.
- Không làm màn hình hết hạn / khóa thật, đăng xuất, khối thanh toán (Story 4.5); banner `warn`, tài khoản, đổi mật khẩu thường (4.4); màn hình cập nhật thật, gợi ý cập nhật, hộp thông báo (4.6). Màn hình chặn vẫn là `BlockedScreen` tạm.
- Không dùng đồng hồ tính thời gian ngủ, không đổi kiểm `abs()` thành một chiều (chờ Winston).
- Không commit khóa bí mật, `.env`, binary; không push; không đụng checkout `/Users/trantienlong/Projects/AI Video Factory/src_code`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Mở app có token | check 200 `ACTIVE`/`TRIAL` | splash → `open` → StartupScreen → app; heartbeat bật | – |
| Mở app bị chặn | 200 `EXPIRED`/`PENDING_PAYMENT`/`LOCKED`(lý do)/`DELETED`/`UPDATE_REQUIRED` | `BlockedScreen` câu 8.5; `get_backend_info` bị từ chối | – |
| Phiên hết | 401 `SESSION_REVOKED`/`DEVICE_REVOKED`/`PASSWORD_RESET`; 403 `MUST_CHANGE_PASSWORD` | 401: xóa 3 khóa, Đăng nhập + câu UX 4.2; 403: Đổi mật khẩu bắt buộc | – |
| Không token | store rỗng | Đăng nhập, 0 request | – |
| Phản hồi không tin được | sai chữ ký, `kid` lạ, nonce khác, fingerprint khác, 400/404 | "Không kết nối được" + câu lỗi mạng + [Thử lại] | không offline, store giữ nguyên |
| Offline khi mở | envelope `ACTIVE`, `offlineValidUntil` = T+24h, now = T+3h20m, lỗi mạng | app mở, "Đang offline (còn 21 giờ)", thử lại 60 s | có mạng lại → theo envelope mới (kể cả `locked`) |
| Offline không hợp lệ | không envelope / quá hạn / giờ lùi > 5 phút / envelope `EXPIRED`, `LOCKED` | 3 câu 8.3 tương ứng + [Thử lại]; envelope từ chối → `BlockedScreen` | – |
| Heartbeat | `heartbeatSec` 300 → khóa / hết hạn / `KICK_OLD` lúc t | 1 heartbeat mỗi 300 s nonce mới; ≤ 300 s sau t phủ `locked`/`expired`/Đăng nhập `SESSION_REVOKED`; `heartbeatSec` 120 → chu kỳ 120 s | sau trạng thái chặn: không heartbeat nữa |
| Mất mạng khi đang dùng | lỗi mạng; rồi quá `offlineValidUntil`; hoặc giờ máy lệch > 5 phút so với đồng hồ đơn điệu | nhãn offline + 60 s; rồi phủ "Không kết nối được" (`OFFLINE_EXPIRED` / `CLOCK_TAMPERED`) | – |
| Tải lại cửa sổ | trang mới bắt đầu tải | lõi: dừng hẹn giờ, chặn `get_backend_info` tới khi gate mới cho `open` | – |

</intent-contract>

## Code Map

`SRC` = `/Users/trantienlong/Projects/AI Video Factory/src_code-license` (worktree src_code, nhánh `license/epic-4-client-integration`, HEAD = `baseline_revision`); license-system bắt đầu ở `802fff2461b6064b16308346c73ced2ba48f4dd7`, chỉ đọc trừ plan. cargo cần `DEVELOPER_DIR=/Library/Developer/CommandLineTools`.

- `client-sdk/reference-ts/src/license-client.ts` (gate, `#evaluate`, `#run`, `#superseded`, `#offlineState`, `#commit`, `#finish`, `#scheduleAfter`, `#heartbeatDelay`, `startHeartbeat`, `stopHeartbeat`, `#resetSession`, `#clearLocal`) -- chỉ đọc: hành vi cần port; `client-sdk/reference-ts/test/gate-vectors.test.ts` -- runner cần port; `test/heartbeat.test.ts`, `test/gate.test.ts` -- ca tham khảo.
- `SRC/apps/desktop/src-tauri/src/license_gate/client.rs` -- `LicenseClient` (login, meta, change_password, `send`, `verify_options`, `fingerprint`); thêm gate, heartbeat, hẹn giờ, đồng hồ, listener. `login` phải bắt đầu phiên mới (thế hệ, hủy hẹn giờ, xóa mốc), đặt mốc và phát trạng thái.
- `.../license_gate/store.rs` -- `SessionStore` (`get` đọc nơi đang dùng, `save_login`, `clear`); thêm ghi envelope + `lastServerTime` vào nơi đang dùng (Keychain khi ghi nhớ, bộ nhớ khi không).
- `.../license_gate/envelope.rs` -- `verify_envelope`, `route`, `iso_millis`, `later_iso`; `route` hiện luôn `offline: false`.
- `.../license_gate/types.rs` -- `LicenseState` (bỏ `#[allow(dead_code)]` khi đã dùng); `transport.rs` -- `NetworkError::{Timeout, TooLarge, Failed}`.
- `.../license_gate/commands.rs` -- lệnh Tauri, `Gate = Arc<LicenseClient>`.
- `.../license_gate/tests/support.rs` (`Harness`, `FakeTransport`, `Keys`, `payload`, `sign`, `TestKeychain`), `tests/vectors.rs` (test 4.2 giữ nguyên), `tests/mod.rs`.
- `SRC/apps/desktop/src-tauri/src/lib.rs` -- `setup` (đã `app.manage(new_gate(..))`), `get_backend_info`, `restart_backend`, `generate_handler!` (hai nhánh); Tauri 2.12.7 có `Builder::on_page_load(|webview, payload|)` với `payload.event() == tauri::webview::PageLoadEvent::Started`, `tauri::Emitter::emit`.
- `SRC/apps/desktop/src/main.tsx` -- hiện render `LicenseGate` vào `#root` rồi `startApp` thay bằng StartupScreen → App.
- `SRC/apps/desktop/src/license-gate/` -- `LicenseGate.tsx`, `commands.ts`, `messages.ts`, `LoginScreen.tsx` (prop `notice`), `ChangePasswordScreen.tsx`, `BlockedScreen.tsx`, test `LicenseGate.test.tsx`, `main.test.tsx` (mẫu mock `invoke`, `../lib/api`, `../App`, `StartupScreen`).
- `SRC/apps/desktop/src/i18n/vi.ts` (mục license gate ~dòng 1166; "Try again" → "Thử lại" đã có), `src/lib/api.ts` (`getBackend`, `resetBackend`: không sửa).
- `SRC/docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md` dòng 3; `SRC/README.md` mục License gate.

## Tasks & Acceptance

**Execution:**
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/client.rs` (tách `gate.rs` / `clock.rs` nếu gọn hơn), `store.rs`, `envelope.rs`, `types.rs` -- gate, heartbeat, offline gate, hẹn giờ, đồng hồ, listener, cờ mở app theo Design Notes -- lõi của TCCN 1–10.
- [x] `.../license_gate/commands.rs`, `SRC/apps/desktop/src-tauri/src/lib.rs` -- lệnh `license_gate`, hậu xử lý `license_login` / `license_change_password`, listener phát `license-state`, luồng hẹn giờ, `on_page_load`, `get_backend_info` / `restart_backend` gọi `require_open` trước (phần engine không đổi) -- TCCN 4.
- [x] `.../license_gate/tests/` (`support.rs`: `FakeClock`, nonce theo hàng đợi, harness có listener; mới `gate.rs`, `heartbeat.rs`, `offline.rs`, `gate_vectors.rs`) -- runner vector đủ kiểm của TS (một trạng thái mỗi bước, khớp `expect`, 0/1 request `POST /license/check` đúng nonce + header fingerprint, store sau bước, hẹn giờ 60 000 ms đúng sau `open` offline, bước `retry`); test riêng cho TCCN 1–3, 6, 7, 8 (T+3h20m → `remainingMs` 74 400 000), 10, cờ mở app + `page_loaded` + `require_open`, 401 xóa store, lỗi Keychain → `NETWORK`, đánh giá bị thay thế, login bắt đầu phiên mới.
- [x] `SRC/apps/desktop/src/license-gate/commands.ts`, `LicenseGate.tsx`, mới `CheckingScreen.tsx`, `NoConnectionScreen.tsx`, `OfflineBadge.tsx`, `messages.ts`, `src/main.tsx`, `src/i18n/vi.ts` -- webview theo Design Notes.
- [x] `SRC/apps/desktop/src/license-gate/*.test.tsx` -- sửa test 4.2 theo luồng mới (mount gọi `license_gate`), thêm: splash rồi app (TCCN 1), từng trạng thái / mã của TCCN 2 (câu đúng, không App / StartupScreen, `getBackend` 0 lần), không token (TCCN 3), tải lại (boot lại) chạy lại gate (TCCN 4), "Không kết nối được" 3 câu + [Thử lại] + tự thử 60 s (TCCN 5, 9), sự kiện `locked`/`expired`/`loginRequired SESSION_REVOKED` khi app đang mở → lớp phủ, `#root` có `inert` + `aria-hidden`, app chính vẫn trong DOM, focus trong lớp phủ, đăng nhập lại không gọi `onOpen` lần hai (TCCN 6), nhãn "Đang offline (còn 21 giờ)" rồi biến mất (TCCN 8, 10).
- [x] `SRC/docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md`, `SRC/README.md` -- dòng 3 trỏ tới cổng license; README: check khi mở app, heartbeat, offline 24 h, chống chỉnh giờ, `get_backend_info` chỉ sau gate.
- [x] Kiểm tra đột biến (sửa tạm, hoàn lại, `git diff` sạch): bỏ kiểm giờ lùi 5 phút; bỏ so `offlineValidUntil`; cho `EXPIRED` vào `open` (online và offline); bỏ `require_open`. Mỗi đột biến làm đỏ ít nhất một test; ghi kết quả.
- [x] Kiểm tra với API thật (như Story 4.2, mở rộng `tests/live.rs`, bỏ qua trừ khi `AVF_LICENSE_IT=1`): `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2`, api build của license-system worktree chạy cổng riêng, khóa dev trong scratchpad, env trên dòng lệnh (không `.env`); login → check `open` → heartbeat `open` nonce mới → khóa khách → heartbeat `locked` kèm lý do → mở khóa → đăng nhập máy khác (`KICK_OLD`, fingerprint khác) → heartbeat máy đầu `loginRequired SESSION_REVOKED`; đổi chu kỳ heartbeat 2 phút qua admin API nếu có → `heartbeatSec` 120. Dừng api. Docker không chạy thì ghi "chưa chạy".

**Acceptance Criteria:**
- Given token `ACTIVE` đã ghi nhớ, when mở app, then thấy "Đang kiểm tra bản quyền…" trong lúc check, không App / StartupScreen; `ACTIVE` hay `TRIAL` thì StartupScreen → app chính.
- Given app đang ở splash, Đăng nhập, Đổi mật khẩu, màn hình chặn hoặc "Không kết nối được", when tải lại cửa sổ hoặc gọi thẳng `get_backend_info` / `restart_backend`, then lõi từ chối (không cổng, token engine) và giao diện chạy lại gate, không request nào tới engine.
- Given app chính đang mở, `heartbeatSec` 300, when Admin khóa / hết hạn / `KICK_OLD` lúc t, then mỗi 300 s đúng một heartbeat nonce mới, và trong ≤ 300 s sau t lớp phủ toàn cửa sổ hiện `locked` kèm lý do / `expired` / Đăng nhập với câu `SESSION_REVOKED`; app chính không thao tác được nhưng vẫn giữ (chỉnh sửa dở còn nguyên).
- Given heartbeat trả `heartbeatSec` 120, when chạy tiếp, then các heartbeat sau cách nhau 120 s.
- Given toàn bộ `gate-vectors.json`, when `cargo test`, then mọi ca xanh.

## Implementation Notes

Làm trong `SRC` (nhánh `license/epic-4-client-integration`, chưa commit, HEAD `8b2489e`). license-system không đổi gì ngoài plan này (api chạy từ `apps/api/dist` có sẵn, không build lại; không tạo `.env`).

**Không thêm thư viện:** lõi dùng `std` (`Mutex`, `Condvar`, `Instant`, `SystemTime`); webview dùng `@tauri-apps/api/event` (`listen`) của gói `@tauri-apps/api` đã có. Capabilities không đổi (`core:default` đã cho `listen`).

**Lõi Rust:**
- File mới `clock.rs` (`Clock`, `SystemClock`: `SystemTime` + `Instant`, ghi rủi ro máy ngủ) và `gate.rs` (`GateState`, `TimerKind`, `gate`, `run`, `superseded`, `evaluate`, `offline_state`, `stored_payload`, `commit`, `commit_login`, `finish`, `emit`, `schedule_after`, `start_heartbeat`, `stop_heartbeat`, `pending_timer`, `run_due_timer`, `run_timers`, `page_loaded`, `reset_session`, `clear_local`). `client.rs` giữ login / meta / change_password; `new` giữ chữ ký (đồng hồ mặc định `SystemClock`), thêm `with_clock`, `#[cfg(test)] with_app_salt`; vài hàm / kiểu thành `pub(super)` cho `gate.rs`.
- `store.rs`: `save_login` trả `lastServerTime` đã ghi (để đặt mốc); thêm `save_check` (envelope + `lastServerTime = max` vào nơi đang dùng, token giữ nguyên). `envelope.rs`: thêm `route_offline(payload, remaining_ms)`, `route` giữ chữ ký (test 4.2 không đổi). `types.rs`: bỏ `#[allow(dead_code)]`, thêm `is_open()` và hằng `no_connection::*`.
- Đồng bộ: khóa `gate` (trạng thái), `emit_order` (thứ tự phát = thứ tự trạng thái), `store_order` (ghi / xóa store tuần tự). Thứ tự khóa luôn `emit_order` → `gate`, `store_order` → `gate`; không giữ `gate` khi gửi HTTP hay đụng Keychain. Kiểm "còn hiện hành", đặt `current` / `main_app_allowed` và hẹn giờ trong cùng một lần giữ khóa, nên một `open` cũ không mở lại được app sau `page_loaded`. Listener chạy ngoài khóa `gate`, lỗi của nó bị `catch_unwind`. Khóa bị poison vẫn dùng tiếp.
- Luồng `license-gate-timers` (`run_timers`): chờ `Condvar` tối đa 1 s rồi xem lại hẹn giờ theo đồng hồ đơn điệu của client (đồng hồ giả trong test chạy được; không phụ thuộc cách `Condvar` đếm giờ khi máy ngủ).
- Khác tham chiếu (ghi rõ): `start_heartbeat` đọc envelope lỗi (Keychain) thì hẹn 300 s thay vì ném lỗi (lần heartbeat đó gặp lỗi store và phát `NETWORK`: fail-closed). `page_loaded` (khái niệm mới) không xóa mốc đồng hồ: cùng tiến trình nên kiểm "cùng lần chạy" vẫn áp dụng sau khi tải lại cửa sổ.
- Lệnh (`commands.rs`): `license_gate` → `{ state, appVersion }`, không bao giờ lỗi (lỗi của `spawn_blocking` → `current()`); `gate_and_heartbeat` dùng chung cho `license_gate` và `license_change_password`; `license_login` bật heartbeat khi `open` và không `mustChangePassword`. `start_gate` gắn listener `emit("license-state", state)` và tạo luồng hẹn giờ (không tạo được luồng thì app dừng lúc khởi động, không mở mà thiếu heartbeat). `require_open` → `Err("The license gate has not opened the app")`. `lib.rs`: `get_backend_info`, `restart_backend` gọi `require_open` trước (phần engine không đổi), `on_page_load(Started)` → `page_loaded()` qua `try_state` (chưa có gate thì bỏ qua: mặc định đã đóng).

**Webview:**
- `main.tsx`: tạo `<div id="license-gate">` ngay sau `#root`, `createRoot` riêng cho `LicenseGate onOpen={startApp} appRoot={#root}` (không StrictMode như trước); chế độ trình duyệt như cũ.
- `LicenseGate`: `listen("license-state")` trước rồi `license_gate`; `CheckingScreen` tới khi có kết quả; sự kiện và kết quả lệnh cùng qua `route` (trùng trạng thái vô hại, `onOpen` có cờ một lần). Mọi màn hình không phải `open` nằm trong lớp phủ `fixed inset-0 z-[1000]` nền đặc (z cao nhất của app là `z-50`), `tabIndex=-1`, focus vào lớp phủ nếu focus chưa ở trong (màn hình Đăng nhập tự focus ô tên). `inert` + `aria-hidden="true"` đặt bằng `setAttribute` lên `appRoot` khi có lớp phủ, gỡ khi `open`. App không có portal hay phím tắt toàn cục (đã grep: không `createPortal`, không `window.addEventListener("keydown")`).
- `licenseGate()` bắt lỗi IPC → `noConnection NETWORK`. `loginRequired` có mã → câu UX 4.2 của mã trên màn hình Đăng nhập.
- `NoConnectionScreen`: tiêu đề "Không kết nối được", câu theo lý do, [Thử lại] (bận thì không gọi chồng), tự gọi mỗi 60 s khi đang hiện. `OfflineBadge`: góc phải dưới, `pointer-events-none`, `role="status"`, `h = max(0, ceil(remainingMs / 3 600 000))`.
- Câu mới (`vi.ts`): "Đang kiểm tra bản quyền…", "Không kết nối được", "Cần kết nối mạng để xác minh bản quyền", "Phát hiện giờ hệ thống bất thường", "Đang offline (còn {h} giờ)". `BlockedScreen` chỉ sửa chú thích.

**Test:**
- `support.rs`: `FakeClock`, `Script` (một phản hồi mỗi request, đếm request ngoài kịch bản), `queued_nonces`, `Harness` có đồng hồ giả + listener ghi trạng thái + `advance` chạy hẹn giờ đến hạn, `stored_session`, `license_reply`; `FakeTransport` gọi handler ngoài khóa (test giữ phản hồi đồng thời).
- Mới: `gate_vectors.rs` (2 test: toàn bộ 30 ca / 37 bước của vector, đủ kiểm của runner TS, thêm `Authorization`, `X-App-Version`; chuỗi "PRIVATE KEY" viết bằng `concat!` để `git grep` sạch), `gate.rs` (18), `heartbeat.rs` (10, gồm khóa / hết hạn / `KICK_OLD` tại t ∈ {T+1 ms, T+299 999 ms, T+777 s, T+1200 s} đóng app ở heartbeat đầu tiên ≥ t, < 300 s sau t), `offline.rs` (7), `lib.rs` (1: `get_backend_info` / `restart_backend` gọi `require_open` trước engine, có `on_page_load`), `live.rs` thêm kịch bản 4.3. `tests/vectors.rs` giữ nguyên.
- Webview: `LicenseGate.test.tsx` 44 test (22 của 4.2 sửa theo luồng mới + 22 mới), `main.test.tsx` 8 test (3 cũ sửa + 5 mới).

**Kiểm thử (2026-12-13):**
- `cargo test` (src-tauri): 114 passed (75 trước + 39 mới), live bỏ qua. `cargo clippy --all-targets -- -D warnings`: sạch, chỉ 2 dòng `cargo:warning` cố ý (thiếu khóa dev).
- `pnpm --filter desktop typecheck`: sạch. `pnpm --filter desktop test`: 120 passed, 1 skipped (live engine).
- `scripts/test_all.sh`: ruff sạch; pytest 2 failed / 370 passed / 7 skipped, đúng hai test môi trường có sẵn của `tests/test_setup.py` (`test_download_all_installs_one_item_after_another_and_opens_the_app`, `test_a_failed_download_is_shown_and_the_others_go_on`); script dừng ở pytest (`set -e`) nên chạy tay các bước sau (cùng `PATH`, `DEVELOPER_DIR`): typecheck, vitest, `cargo test` như trên. `spec_sample.json` bị pytest ghi lại đã hoàn lại bằng `git checkout`.
- license-system worktree: `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434).
- `git grep --untracked -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\["` trong `apps/desktop`: không có kết quả.

**Kiểm tra đột biến** (script sửa tạm từng chỗ, chạy `cargo test --lib`, ghi lại nội dung gốc, so SHA-256 giống hệt; dùng hash thay `git diff` vì file đã có thay đổi chưa commit):
- Bỏ kiểm giờ lùi 5 phút → 2 đỏ (`every_gate_vector_runs_through_the_client`, `offline_without_a_valid_grace_never_opens_the_app`).
- Bỏ so `offlineValidUntil` → 4 đỏ (vector, `heartbeat_network_error_past_the_grace_closes_the_app`, `losing_the_network_while_open_continues_offline_until_offline_valid_until`, `offline_without_a_valid_grace_never_opens_the_app`).
- `EXPIRED` vào `open` trong `route` (online và offline) → 9 đỏ (vector, `vectors.rs` envelope đã lưu, `the_seven_statuses_…`, `open_starts_the_heartbeat_…`, `a_login_emits_…`, `locked_expired_or_kicked_at_t_…`, `offline_without_a_valid_grace_…`, login và change_password của 4.2). `EXPIRED` vào `open` chỉ offline → 2 đỏ (vector, `offline_without_a_valid_grace_…`).
- `require_open` luôn cho qua → 6 đỏ (`a_page_load_closes_…`, `require_open_follows_the_last_state`, `the_seven_statuses_…`, `without_a_stored_token_…`, `locked_expired_or_kicked_at_t_…`, `losing_the_network_while_open_…`). Bỏ lời gọi `require_open` trong `get_backend_info` hoặc `restart_backend` → mỗi lần 1 đỏ (`tests::engine_commands_check_the_license_gate_first`).

**Kiểm tra với API thật:** Docker `postgres-test` chạy; DB `license_test_w2` (`prisma migrate deploy`: không còn migration chờ). `apps/api/dist` của worktree chạy cổng 3943 (`node dist/main.js`, env trên dòng lệnh, `LOG_LEVEL=warn`), khóa `k1`, `k2` sinh bằng `cli generate-keys --out` vào scratchpad. Admin `smokeadmin`: `cli reset-admin-password` rồi đổi mật khẩu qua admin API. `live_gate_and_heartbeat_against_the_license_api` (transport thật, hai máy giả ID ngẫu nhiên, store bộ nhớ, đồng hồ đơn điệu giả để không phải chờ): tạo khách dùng thử (maxDevices 2) qua admin API → đăng nhập `open` TRIAL → check `open`, `heartbeatSec` 300 → heartbeat `open`, nonce mới → khóa khách lý do "Chưa thanh toán (IT 4.3)" → heartbeat `locked` đúng lý do, không hẹn tiếp → mở khóa → check `open` → máy thứ hai đăng nhập (`KICK_OLD`, fingerprint khác) → heartbeat máy đầu `loginRequired SESSION_REVOKED`, store bị xóa → `heartbeatIntervalMinutes` 2 qua `PUT /settings/license` → check máy hai `heartbeatSec` 120 → heartbeat sau 120 s, hẹn tiếp 120 s. Cấu hình license khôi phục như cũ (KICK_OLD, 5 phút). Log api (3 dòng) không có mật khẩu, không lỗi. Đã dừng api.

**Sửa sau review (2026-12-13):**
- `apps/desktop/src/pages/VideoTranslator.tsx` (ngoài danh sách file của plan): kéo thả file của Tauri (`onDragDropEvent`) đi qua IPC chứ không qua DOM, nên `inert` + lớp phủ không chặn được; khi cổng phủ app (`#root` có `inert`) handler bỏ qua `over` / `drop` (một dòng `return` sớm), không gọi `importPaths`, không tạo job engine (TCCN 6). Không thêm test (`VideoTranslator.test.tsx` không mock `@tauri-apps/api/webview`); test sẵn có 17 passed.
- `lib.rs` `engine_commands_check_the_license_gate_first`: chỉ tìm trong phần code trước `#[cfg(test)]` (trước đó chuỗi của chính test làm kiểm `PageLoadEvent::Started` luôn xanh); kiểm khối `.on_page_load(…)` có `PageLoadEvent::Started` và `gate.page_loaded();`. Xác nhận: bỏ tạm `gate.page_loaded();` → test đỏ, hoàn lại giống hệt.
- `gate_vectors.rs`: thêm các kiểm còn thiếu so với runner TS: `version == 1`, tên ca không trùng, `publicKeys` đúng `k1`, `k2`, quét tên khóa ở mọi độ sâu không có `privateKey`, `secretKey`, `seed`, `private`, `secret`, `d` (khóa `source` của bản sao được phép).
- Chú thích `login` (`client.rs`) và `commit_login` (`gate.rs`) nói đúng hành vi: phiên mới bắt đầu sau khi `/auth/login` trả lời; tải lại trang / đăng nhập khác lúc request còn bay không thay thế nó (như tham chiếu), chỉ khi đang lưu mới thay thế. Không đổi hành vi.
- Chạy lại: test của hai file Rust đã sửa xanh, `cargo clippy --all-targets -D warnings` sạch, `pnpm --filter desktop typecheck` sạch, `VideoTranslator.test.tsx` 17 passed.

**Chưa làm / rủi ro:**
- Chưa chạy app thật (`scripts/dev_desktop.sh`): kiểm thử thủ công của người dùng ở Verification (mở lại app có ghi nhớ, tắt Wi-Fi, chỉnh giờ, khóa trên web admin, gập máy lúc mất mạng).
- 401 mà xóa Keychain lỗi: đã phát `loginRequired`, nhưng token / envelope còn trong Keychain; lần gate sau, nếu đúng lúc mất mạng, offline gate mở theo envelope cũ (giống tham chiếu 4.1, không có cờ "đã thu hồi" trong bộ nhớ). Hiếm (Keychain xóa lỗi + mất mạng); không sửa trong story này, cần PO / Winston quyết nếu muốn chặt hơn.
- Rủi ro máy ngủ (Design Notes) giữ nguyên: `Instant` = `CLOCK_UPTIME_RAW`, kiểm `abs()`.
- Màn hình chặn hiện khi app đang mở (khóa / hết hạn) chưa có nút kiểm tra lại hay đăng xuất (Story 4.5); muốn thử lại thì tải lại cửa sổ hoặc mở lại app.
- Một sự kiện của trang cũ có thể tới trang mới trong khoảng rất nhỏ giữa lúc đặt trạng thái và lúc gọi listener; lõi vẫn từ chối engine vì `page_loaded` đã đóng cờ.
- Nhánh Windows / Linux không đổi gì riêng; chưa biên dịch trên máy khác macOS.

**Kiểm lại của bước Verify (2026-12-13):**
- `LicenseGate.test.tsx` "tries again by itself every 60 s while shown" đỏ ổn định khi chạy cả file (xanh khi chạy riêng): test giả `setInterval`, mà `waitFor` của Testing Library cũng dò bằng `setInterval`, nên chỉ còn trông vào MutationObserver (phụ thuộc thời điểm `import()` động). Sửa trong test: hàm `settle(done)` chờ bằng `setTimeout` thật trong `act` thay cho hai `waitFor`; không đổi mã chạy. Chạy lại cả file 3 lần và `pnpm --filter desktop test` 2 lần: xanh.
- Ghi note cho Story 4.5 (`tickets.py note`): màn hình chặn là lớp phủ trong `LicenseGate` (`#root` `inert`), nút kiểm tra lại gọi `license_gate`, giữ `#root` `inert` khi phủ vì `VideoTranslator` bỏ qua kéo thả theo `#root[inert]`.

**Lượt review tiếp (2026-12-13):**
- Test tự động cho bản sửa kéo thả của lượt trước (theo yêu cầu của người điều phối, không phải phát hiện của lượt này): `apps/desktop/src/pages/VideoTranslator.test.tsx` mock `@tauri-apps/api/webview` (giữ handler `onDragDropEvent`) và `isTauri` của `../lib/api` (mặc định `false`, như cũ cho 17 test có sẵn), trả dự án cho `POST /api/translator/projects/import-path`. Test mới: có `<div id="root" inert>` thì sự kiện `over` không tô vùng thả và `drop` không gọi `import-path` / `batch`; gỡ `inert` thì `over` tô vùng thả và cùng `drop` gọi đúng một `import-path` với đường dẫn file. Đột biến: xóa dòng chặn `#root[inert]` → test đỏ; hoàn lại, SHA-256 giống hệt. Commit src_code `701825ed42188ab3b97d102636a5ea802f9f1a3d`.
- Ghi note cho Story 4.6 (`tickets.py note`): sự kiện `license-state` tới trước kết quả lệnh `license_gate` mang `appVersion`, nên màn hình cập nhật thật phải có phiên bản app trước khi hiện.
- Kiểm thử lại: `cargo test` 114 passed; `cargo clippy --all-targets -- -D warnings` thoát 0 (chỉ 2 dòng `cargo:warning` cố ý thiếu khóa dev); `pnpm --filter desktop typecheck` sạch; `pnpm --filter desktop test` 121 passed / 1 skipped; `scripts/test_all.sh`: ruff sạch, pytest 2 failed / 370 passed / 7 skipped (đúng hai test môi trường có sẵn của `tests/test_setup.py`), `spec_sample.json` bị pytest ghi lại đã hoàn lại; license-system worktree `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434; không có endpoint nên không chạy e2e); grep khóa bí mật trong `apps/desktop`: không có kết quả.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 6 findings — high 1, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[high]` `[patch]` Kéo thả file gốc của Tauri (`VideoTranslator.tsx` `onDragDropEvent` → `importPaths`, tạo dự án / job engine với `auto_run`) vẫn chạy khi lớp phủ che app chính sau heartbeat `locked` / `expired` — đã xác minh: sự kiện đi qua IPC, không qua DOM, `inert` và lớp phủ không chặn; `dragDropEnabled` mặc định bật; đây là đường dùng chức năng chính duy nhất ngoài DOM (grep `@tauri-apps/api/` ngoài cổng chỉ thấy `core` và chỗ này). Đã sửa: handler bỏ qua `over` / `drop` khi `#root` có `inert` (một dòng); chưa có test tự động (test của trang không mock `@tauri-apps/api/webview`).
  - `[low]` `[patch]` `lib.rs` `engine_commands_check_the_license_gate_first`: `include_str!("lib.rs")` chứa chính test nên kiểm `PageLoadEvent::Started` luôn xanh, hook `on_page_load` / `gate.page_loaded()` thực chất không có test — đã xác minh. Đã sửa: chỉ tìm trong phần code trước `#[cfg(test)]`, kiểm khối `.on_page_load(…)` có `PageLoadEvent::Started` và `gate.page_loaded();`; bỏ tạm lời gọi thì test đỏ.
  - `[low]` `[patch]` Runner vector Rust thiếu kiểm của runner TS (plan: "đủ mọi kiểm"): `version == 1`, tên ca không trùng, `publicKeys` đúng `k1`, `k2`, quét tên khóa mọi độ sâu cho `private`, `secret`, `d` — đã xác minh ở `the_vector_file_covers_tccn_5_to_10_of_story_4_1`. Đã sửa: thêm đủ các kiểm (khóa `source` của bản sao được phép).
  - `[low]` `[reject]` Luồng hẹn giờ không `catch_unwind`: panic (ví dụ `getrandom` hỏng trong `random_nonce_bytes`) làm luồng chết, không còn heartbeat trong khi `main_app_allowed` vẫn đúng — có thật về lý thuyết, nhưng nguồn ngẫu nhiên của hệ điều hành gần như không bao giờ lỗi trên macOS và mọi lỗi khác đã thành `Result`; bản sửa phải thêm nhánh bắt panic và đóng app (guard mới), không đáng với khả năng gặp.
  - `[low]` `[reject]` `listen("license-state")` lỗi bị nuốt, app vẫn mở và heartbeat không còn đường lên giao diện — chỉ xảy ra khi IPC sự kiện hỏng trong lúc `invoke` vẫn chạy (`core:default` đã cho `listen`), không gặp khi dùng thường; lõi vẫn chặn `get_backend_info` mới; bản sửa phải dựng lại luồng thử lại (thử lại cả `listen`), không phải sửa trực tiếp.
  - `[low]` `[patch]` Chú thích `login` / `commit_login` nói tải lại trang trong lúc đăng nhập làm nó bị thay thế, thực tế thế hệ chỉ lấy sau khi `/auth/login` trả lời (giống tham chiếu) — đã xác minh; vô hại về bảo mật (phiên đã được server xác minh). Đã sửa chú thích cho đúng hành vi, không đổi hành vi.

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 0, low 3, false 0, maybe-false 0
- findings:
  - `[low]` `[defer]` Sự kiện `backend-ready` (`backend.rs:246`, chạy từ `setup` của `lib.rs`) vẫn đưa cổng và token engine tới webview khi gate còn đóng, nên mục đích "kể cả khi giao diện bị lách" của TCCN 4 không đủ — đã xác minh: payload là `BackendInfo { url, token }`, phát lúc mở app và mỗi lần engine khởi động lại, `core:default` cho `listen`. Có từ trước story (commit 7d56dcb, story không đụng `backend.rs`); không mã nào trong `apps/desktop/src` nghe sự kiện này, bản release không bật devtools, CSP `script-src 'self'`, nên chỉ bundle bị cố tình sửa mới lấy được (cùng loại Open question (a) của epic: engine không tự kiểm tra license, PRD không đòi chống can thiệp ngoài FR-66–68); lệnh `get_backend_info` / `restart_backend` vẫn bị chặn đúng, README và chú thích `lib.rs` chỉ nói về hai lệnh đó nên không sai. Bản sửa một dòng nằm trong `backend.rs` mà plan cấm sửa: ghi vào `deferred` để PO / Winston quyết cùng câu hỏi chống can thiệp engine.
  - `[low]` `[reject]` `page_loaded` không đặt lại `current` / `timer_epoch`: một `license_gate` đang bay lúc tải lại trả `current` cũ (`open`) rồi `gate_and_heartbeat` bật lại heartbeat trong thế hệ mới; heartbeat lấy khỏi hẹn giờ ngay trước `page_loaded` chạy với thế hệ mới và có thể đặt `main_app_allowed` trước gate của trang mới — đã xác minh hai đường có thật (`gate.rs` `page_loaded`, `start_heartbeat`, `run_due_timer`, `run`, `superseded`). Không sửa: cần tải lại cửa sổ (menu chuột phải của WKWebView, hay "Try again" của StartupScreen) đúng lúc một check / heartbeat đang bay, hiếm khi dùng thường (lần tải đầu không có gì đang bay, heartbeat 300 s một lần); trang mới gọi `license_gate` ngay khi mount và `gate()` hủy hẹn giờ đó; `main_app_allowed` chỉ thành đúng sau một lần đánh giá đã xác minh với server (hoặc offline hợp lệ), không phải lối vào không giấy phép; bản sửa phải thêm guard (`start_heartbeat` xét `main_app_allowed`, mang thế hệ từ lúc gỡ hẹn giờ vào `run`).
  - `[low]` `[reject]` Lúc mở app với `UPDATE_REQUIRED`, sự kiện `license-state` tới trước kết quả lệnh nên `BlockedScreen` hiện câu thiếu phiên bản hiện tại cho tới khi `appVersion` được gán (`LicenseGate.tsx` `route` / `runGate`) — đã xác minh. Không sửa: chỉ một khoảnh khắc giữa hai tin IPC liên tiếp, chỉ ở lần gate đầu (đăng nhập và heartbeat đã có `appVersion`), trên màn hình tạm mà Story 4.6 thay; bản sửa phải thêm nhánh (chờ kết quả lệnh đầu hoặc lấy phiên bản riêng). Đã ghi note cho Story 4.6.

## Design Notes

**Lõi Rust** (port 1-1, tên như reference; đồng bộ, khóa trạng thái không giữ trong lúc gửi HTTP):
```rust
pub trait Clock: Send + Sync { fn now_ms(&self) -> i64; fn mono_ms(&self) -> i64; } // SystemClock: SystemTime, Instant
pub enum TimerKind { Check, Heartbeat }
impl LicenseClient {
    pub fn with_clock(self, clock: Arc<dyn Clock>) -> Self;            // mặc định SystemClock; `new` giữ chữ ký
    #[cfg(test)] pub fn with_app_salt(self, salt: &str) -> Self;       // vector dùng `avf-vector-salt:`
    pub fn set_listener(&self, f: Box<dyn Fn(&LicenseState) + Send + Sync>);
    pub fn gate(&self) -> Result<LicenseState, ClientError>;           // hủy hẹn giờ, POST /license/check
    pub fn start_heartbeat(&self); pub fn stop_heartbeat(&self);
    pub fn pending_timer(&self) -> Option<(TimerKind, i64)>;           // loại, ms còn lại
    pub fn run_due_timer(&self) -> bool;                               // chạy hẹn giờ đã tới hạn (test, luồng nền)
    pub fn run_timers(self: Arc<Self>);                                // vòng lặp Condvar của luồng nền, không trả về
    pub fn current(&self) -> LicenseState; pub fn main_app_allowed(&self) -> bool; pub fn page_loaded(&self);
}
```
- Trạng thái trong một `Mutex` + `Condvar` (báo khi hẹn giờ đổi và khi một lần đánh giá xong): thế hệ, epoch hẹn giờ, số thứ tự đánh giá, kết quả lần mới nhất, `heartbeat_on`, hẹn giờ `{kind, due_mono_ms}`, mốc `{server_time_ms, mono_ms}`, `current`, `main_app_allowed`. Ghi / xóa store tuần tự qua một khóa riêng. Lần bị thay thế: chờ (tối đa 20 s) lần mới nhất xong rồi trả kết quả của nó, không có thì `current`.
- `emit`: `current = state`, `main_app_allowed = state là Open`, gọi listener. `page_loaded()`: thế hệ +1 (bỏ kết quả đang bay), tắt heartbeat, hủy hẹn giờ, `main_app_allowed = false`.
- `login` thành công: bắt đầu phiên mới, lưu, đặt mốc, phát `mustChangePassword` hoặc trạng thái. `change_password` giữ nguyên (Story 4.2); lệnh của nó chạy tiếp `gate` như app tham chiếu ("sau changePassword gate phát open").
- Lệnh: `license_gate() → { state, appVersion }` không bao giờ lỗi (lỗi → `current()`, đã phát `noConnection NETWORK` / `loginRequired`); `open` → `start_heartbeat()`. `license_login`: `open` và không `mustChangePassword` → `start_heartbeat()`. `license_change_password(newPassword) → LicenseState`: `change_password` rồi như `license_gate`. Sự kiện `license-state` mang `LicenseState`. `require_open(&LicenseClient) -> Result<(), String>` là hàm thuần có test.

**Webview:** `main.tsx` (Tauri): thêm `<div id="license-gate">` sau `#root`, `createRoot` riêng cho `LicenseGate onOpen={startApp} appRoot={#root}`; `startApp` như cũ. `LicenseGate`: đăng ký `listen("license-state")` trước, rồi `license_gate`; hiện `CheckingScreen` tới khi có kết quả; định tuyến: `open` → `onOpen()` một lần, không lớp phủ, `OfflineBadge` khi `offline`; `mustChangePassword` → `ChangePasswordScreen`; `loginRequired{code}` → `LoginScreen` với câu của mã; `expired`/`locked`/`updateRequired` → `BlockedScreen`; `noConnection` → `NoConnectionScreen`. Mọi màn hình không phải `open` nằm trong lớp phủ `fixed inset-0` nền đặc, z cao nhất, focus vào lớp phủ; khi app đã mở thì đặt `inert` + `aria-hidden="true"` lên `appRoot`, gỡ khi `open` lại. App không có phím tắt toàn cục (đã grep), nên `inert` + lớp phủ đủ chặn chuột, phím, focus.
- `NoConnectionScreen`: tiêu đề "Không kết nối được", câu theo lý do (`NETWORK`, `INVALID_RESPONSE` → "Không kết nối được máy chủ. Kiểm tra mạng và thử lại."; `OFFLINE_EXPIRED` → "Cần kết nối mạng để xác minh bản quyền"; `CLOCK_TAMPERED` → "Phát hiện giờ hệ thống bất thường"), nút [Thử lại] gọi `license_gate` ngay, tự gọi mỗi 60 s khi đang hiện.
- `OfflineBadge`: "Đang offline (còn {h} giờ)", `h = ceil(remainingMs / 3 600 000)`, nhỏ, `role="status"`, `pointer-events-none`, không che nav. Splash: "Đang kiểm tra bản quyền…". Khóa i18n tiếng Anh, bản Việt trong `vi.ts`.

**Rủi ro máy ngủ (ghi lại, không sửa):** `Instant` trên macOS là `CLOCK_UPTIME_RAW`, không chạy khi máy ngủ; kiểm cùng lần chạy dùng `abs()` (8.3) nên gập máy > 5 phút rồi mở lại lúc mất mạng sẽ báo `CLOCK_TAMPERED` nhầm (deferred của Story 4.1). Khi Winston chốt (đồng hồ tính thời gian ngủ như `mach_continuous_time`, hoặc kiểm một chiều), chỉ cần đổi `SystemClock::mono_ms` hoặc một điều kiện trong offline gate.

## Verification

**Commands:**
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test` -- expected: xanh (live bỏ qua).
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo clippy --all-targets -- -D warnings` -- expected: không cảnh báo (ngoài 2 dòng `cargo:warning` cố ý khi thiếu khóa dev).
- `cd SRC && pnpm --filter desktop typecheck && pnpm --filter desktop test` -- expected: xanh, test cũ không đỏ.
- `cd SRC && scripts/test_all.sh` -- expected: ruff sạch; pytest chỉ đỏ 2 test môi trường có sẵn của `tests/test_setup.py` (báo, không sửa); hoàn lại `apps/desktop/src/player/__fixtures__/spec_sample.json` nếu pytest ghi lại.
- Ở license-system worktree: `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (không có endpoint mới, không chạy e2e).
- `git -C SRC grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop` -- expected: không có kết quả.

**Manual checks (if no CLI):**
- Người dùng (không chặn build): `scripts/dev_desktop.sh` với API dev và `AVF_LICENSE_PUBLIC_KEY_K1/K2`: mở lại app có ghi nhớ (splash → app); tắt Wi-Fi khi đang dùng rồi mở lại app khi vẫn mất mạng (nhãn offline); chỉnh giờ hệ thống lùi 1 giờ (Phát hiện giờ hệ thống bất thường); khóa tài khoản trên web admin, đợi tối đa một chu kỳ heartbeat; gập máy > 5 phút lúc mất mạng rồi mở lại (rủi ro `CLOCK_TAMPERED` nhầm); ghi kết quả.

## Auto Run Result

Status: built

- **Tóm tắt:** App "AI Video Factory" (repo src_code, worktree `src_code-license`, nhánh `license/epic-4-client-integration`) có license gate đầy đủ theo architecture 8.3, port từ `LicenseClient` của Story 4.1 vào lõi Rust (phương án (b)): mở app có phiên đã ghi nhớ thì splash "Đang kiểm tra bản quyền…" rồi `POST /license/check` và luồng UX 4.1 (app chính / màn hình chặn tạm / Đăng nhập kèm câu của 401 / Đổi mật khẩu bắt buộc / "Không kết nối được" với [Thử lại] và tự thử 60 s); không có phiên thì Đăng nhập, không request. Heartbeat theo `heartbeatSec` (mặc định 300 s, đổi theo server), mỗi lần nonce mới; trạng thái không hợp lệ phủ toàn cửa sổ lên app chính (phương án (a): app chính vẫn mount, `#root` `inert` + `aria-hidden`, kéo thả file bị bỏ qua). Offline grace (nhãn "Đang offline (còn X giờ)", thử lại 60 s), chống chỉnh giờ (giờ lùi > 5 phút, lệch đồng hồ đơn điệu `Instant` trong cùng lần chạy), phản hồi không xác minh được không bao giờ vào offline. Lõi chỉ trả `get_backend_info` / `restart_backend` sau khi gate cho `open` kể từ lần tải trang gần nhất; mọi trạng thái tới webview qua sự kiện `license-state`.
- **File thay đổi (src_code):**
  - `apps/desktop/src-tauri/src/license_gate/gate.rs`, `clock.rs` (mới) — gate, heartbeat, offline gate, hẹn giờ + luồng nền, đồng hồ; `client.rs`, `store.rs`, `envelope.rs`, `types.rs`, `commands.rs`, `mod.rs` — login bắt đầu phiên mới và phát trạng thái, `save_check`, `route_offline`, lệnh `license_gate`, `require_open`, `start_gate`.
  - `apps/desktop/src-tauri/src/lib.rs` — `require_open` trước `get_backend_info` / `restart_backend`, `on_page_load` → `page_loaded()`, đăng ký lệnh; phần engine không đổi.
  - `apps/desktop/src-tauri/src/license_gate/tests/` — `gate.rs`, `heartbeat.rs`, `offline.rs`, `gate_vectors.rs` (mới; toàn bộ 30 ca vector), `support.rs` (đồng hồ giả, kịch bản), `live.rs` (kịch bản API thật 4.3).
  - `apps/desktop/src/license-gate/` — `LicenseGate.tsx` (viết lại: sự kiện, splash, lớp phủ), `CheckingScreen.tsx`, `NoConnectionScreen.tsx`, `OfflineBadge.tsx` (mới), `commands.ts`, `messages.ts`, `BlockedScreen.tsx` (chú thích), test `LicenseGate.test.tsx`, `main.test.tsx`; `src/main.tsx` (root riêng `#license-gate`); `src/i18n/vi.ts` (5 câu); `src/pages/VideoTranslator.tsx` (bỏ qua kéo thả khi bị phủ).
  - `apps/desktop/src/pages/VideoTranslator.test.tsx` (lượt review tiếp) — test kéo thả file gốc của Tauri: bị phủ (`#root` `inert`) thì không tô vùng thả, không tạo dự án; gỡ `inert` thì nhập đúng file.
  - `README.md` (mục License gate), `docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md` (dòng 3 trỏ tới cổng license).
  - license-system: plan này và một note cho Story 4.5 (`tickets.py note`).
- **Commit:** src_code (worktree `src_code-license`, nhánh `license/epic-4-client-integration`, không push) `32a0a623c68aff7ca12e2b1328d0097e54c9870d` (story) và `701825ed42188ab3b97d102636a5ea802f9f1a3d` (test kéo thả của lượt review tiếp); license-system: các commit chứa plan này, note của Story 4.5 và note của Story 4.6 trên nhánh `epic-4-client-integration`.
- **Thư viện thêm:** không (chỉ `std` và `@tauri-apps/api/event` của gói đã có).
- **Review lượt 1 (quick, 6 phát hiện):** patch 4 (high 1: kéo thả file gốc của Tauri vẫn tạo job dưới lớp phủ; low 3: test `lib.rs` tự khớp chuỗi của chính nó, runner vector thiếu kiểm của runner TS, chú thích `login` sai). Reject 2 (low: luồng hẹn giờ chết khi panic — gần như không xảy ra, bản sửa thêm guard mới; `listen` lỗi bị nuốt — không gặp khi dùng thường, bản sửa phải dựng lại luồng thử lại). Không defer.
- **Review lượt 2 (follow-up, quick, 3 phát hiện, low cả 3):** patch 0. Defer 1: sự kiện `backend-ready` có từ trước (`backend.rs`) vẫn đưa cổng và token engine tới webview bất kể gate — chỉ bundle bị cố tình sửa mới dùng được; bản sửa một dòng nằm trong `backend.rs` mà plan cấm sửa, chờ PO / Winston (mục `deferred`). Reject 2: `page_loaded` không chặn một check / heartbeat đang bay bật lại heartbeat hay mở `main_app_allowed` trước gate của trang mới — cần tải lại đúng lúc đang bay, chỉ mở sau một lần đánh giá đã xác minh, bản sửa phải thêm guard; màn hình `UPDATE_REQUIRED` lúc mở app thoáng thiếu phiên bản hiện tại — một khoảnh khắc trên màn hình tạm, bản sửa phải thêm nhánh, đã ghi note cho Story 4.6. Thêm (theo yêu cầu người điều phối): test tự động cho bản sửa kéo thả của lượt 1, đột biến xóa dòng chặn làm test đỏ.
- **Đề xuất review tiếp:** `false` — lượt follow-up không patch mục `high` nào (patch: high 0, medium 0, low 0); rủi ro chưa kiểm của lượt 1 (chặn kéo thả dựa vào `#root[inert]` chưa có test) đã có test tự động; reviewer lượt 2 không tìm thêm đường vào app chính ngoài DOM khi bị phủ ngoài `backend-ready` (đã defer).
- **Kiểm tra (lượt 2, sau khi thêm test):** `cargo test` 114 passed (live bỏ qua); `cargo clippy --all-targets -- -D warnings` thoát 0 (ngoài 2 dòng `cargo:warning` cố ý thiếu khóa dev); `pnpm --filter desktop typecheck` sạch; `pnpm --filter desktop test` 121 passed / 1 skipped; `scripts/test_all.sh`: ruff sạch, pytest 2 failed / 370 passed / 7 skipped (hai test môi trường có sẵn của `tests/test_setup.py`, báo, không sửa; script dừng ở pytest nên các bước sau chạy riêng, xanh; `spec_sample.json` bị pytest ghi lại đã hoàn lại); license-system `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434; không có endpoint mới nên không chạy e2e); grep khóa bí mật trong `apps/desktop`: không có. Lượt 1: 7 đột biến (giờ lùi, `offlineValidUntil`, `EXPIRED` vào `open`, `require_open`) đều bị test bắt; API thật (DB `license_test_w2`): check, heartbeat nonce mới, khóa → `locked` kèm lý do, `KICK_OLD` → `SESSION_REVOKED`, chu kỳ 2 phút → `heartbeatSec` 120.
- **Rủi ro còn lại / để người dùng:** kiểm thử thủ công trên app thật (`scripts/dev_desktop.sh`: mở lại app có ghi nhớ, tắt Wi-Fi, chỉnh giờ lùi 1 giờ, khóa trên web admin và đợi một chu kỳ, kéo thả video khi bị khóa); `backend-ready` mang token engine bất kể gate (deferred, chờ PO / Winston); rủi ro máy ngủ: gập máy > 5 phút lúc mất mạng báo `CLOCK_TAMPERED` nhầm (`Instant` = `CLOCK_UPTIME_RAW`, kiểm `abs()` của 8.3, chờ Winston chốt); 401 mà xóa Keychain lỗi thì envelope cũ còn và có thể mở offline (giống tham chiếu 4.1); màn hình chặn giữa chừng chưa có nút kiểm tra lại (Story 4.5); admin `smokeadmin` trên DB test đã đổi mật khẩu ngẫu nhiên (dùng lại: `cli reset-admin-password smokeadmin`); nhánh Windows / Linux chưa biên dịch thử; hai test pytest môi trường đỏ sẵn.
