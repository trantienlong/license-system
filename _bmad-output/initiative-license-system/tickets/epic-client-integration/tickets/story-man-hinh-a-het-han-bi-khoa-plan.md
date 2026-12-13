---
title: 'Story 4.5: Màn hình Đã hết hạn / Bị khóa'
type: feature
ticket: '5'
created: '2026-12-13'
status: built
baseline_revision: '701825ed42188ab3b97d102636a5ea802f9f1a3d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-man-hinh-a-het-han-bi-khoa.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Trong app "AI Video Factory" (repo src_code), khách hết hạn, chưa kích hoạt, bị khóa hay đã bị xóa chỉ thấy `BlockedScreen` tạm của Story 4.3 (một câu, không nút): không tự gia hạn được, không kiểm tra lại được, không đăng xuất được.

**Approach:** Lõi Rust thêm `renewal_info()` (`GET /renewal-info`, như `#sessionRequest` của client tham chiếu 4.1) và `logout()` (port `logout()` của 4.1), hai lệnh Tauri `license_renewal_info`, `license_logout`. Webview thay `BlockedScreen` cho `expired` / `locked` bằng màn hình toàn cửa sổ đúng UX 4.5, với khối thanh toán, bảng giá, người hỗ trợ dựng thành component dùng lại được cho Story 4.4; `updateRequired` vẫn dùng `BlockedScreen` tạm (Story 4.6).

## Boundaries & Constraints

**Always:**
- Chuỗi qua `t()`, bản Việt đúng câu chữ UX 4.5 và ticket (Design Notes); test license `setLang("vi")`. Ngày giờ theo giờ VN (UTC+7) bất kể múi giờ máy; tiền "200.000 ₫" (NBSP trước ₫ như `formatVnd` của license-system).
- Ảnh QR, nội dung chuyển khoản, STK hiện nguyên như server trả (architecture 6.5); app không tự sinh QR hay nội dung. Sao chép đúng chuỗi, không thêm ký tự.
- Màn hình nằm trong lớp phủ sẵn có của `LicenseGate` (`#root` `inert` + `aria-hidden`, focus trong lớp phủ); không bắt đầu heartbeat; gate chỉ chạy lại khi bấm nút hoặc mở lại / tải lại app.
- `renewal_info`: không token → `NOT_LOGGED_IN`, 0 request; lỗi mạng → `NETWORK`; 401 (thế hệ chưa đổi) → xóa 3 khóa + phát `loginRequired{code}` rồi trả lỗi; body sai → `INVALID_RESPONSE`.
- `logout`: lấy token, `clear_local()` (thế hệ mới, tắt heartbeat / hẹn giờ, xóa token, envelope, `lastServerTime` ở Keychain và bộ nhớ), phát `loginRequired{code: null}` (đóng `main_app_allowed`), rồi `POST /auth/logout` kèm Bearer nếu có token, bỏ qua mọi lỗi; xóa lỗi vẫn phát rồi trả `KEYCHAIN`.

**Never:**
- Không làm banner, Thông tin tài khoản, nút Gia hạn ngay, đổi mật khẩu thường (Story 4.4); màn hình Bắt buộc cập nhật, gợi ý cập nhật, hộp thông báo (Story 4.6).
- Không đổi định dạng envelope, CSP, capabilities, `backend.rs`, vòng đời engine, `apps/ai-engine`, logic gate / heartbeat / offline của 4.3; không sửa code license-system (chỉ plan và note).
- Không thêm thư viện (clipboard qua `navigator.clipboard.writeText`, app đã dùng ở `ExportCenter.tsx`); không thêm câu báo "chưa thấy gia hạn" (Open question (b) bị loại).
- Không commit khóa bí mật, `.env`, binary; không push; không đụng checkout `/Users/trantienlong/Projects/AI Video Factory/src_code`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Hết hạn | `expired EXPIRED`, `expiresAt` `2026-12-03T16:59:59Z`, renewal-info đủ | tiêu đề, "Hết hạn lúc 23:59 ngày 03/12/2026.", bảng giá, khối thanh toán đủ, hỗ trợ, 2 nút | – |
| Chưa kích hoạt | `expired PENDING_PAYMENT` | tiêu đề riêng + câu "Thanh toán theo…", như trên | – |
| Khóa / xóa | `locked LOCKED` lý do; `locked DELETED` | tiêu đề + lý do / tiêu đề xóa; chỉ hỗ trợ + [Đăng xuất] | renewal-info lỗi → SĐT, Zalo từ `/meta` |
| Thiếu cấu hình | `bank` null; hoặc `defaultPlanId`/`qrPngBase64` null | không khối thanh toán; hoặc khối không QR, không Số tiền | `qrPngBase64` không phải PNG → không QR |
| Lỗi renewal-info | `NETWORK` / `INVALID_RESPONSE` / 5xx | tiêu đề, dòng hạn, 2 nút, câu lỗi mạng thay phần dữ liệu | 401 → Đăng nhập kèm câu của mã |
| Kiểm tra lại | gate vẫn `expired`; rồi `open` | nút đang tải, màn hình giữ, tải lại renewal-info; rồi vào app chính, không đăng nhập lại | – |
| Đăng xuất | có mạng / mất mạng | `POST /auth/logout` (khi có mạng), 3 khóa bị xóa, về Đăng nhập; gate sau: Đăng nhập, 0 request | Keychain lỗi → vẫn về Đăng nhập |

</intent-contract>

## Code Map

`SRC` = `/Users/trantienlong/Projects/AI Video Factory/src_code-license` (worktree src_code, nhánh `license/epic-4-client-integration`, HEAD = `baseline_revision`). license-system ở `290d29f55f0644d4d0eb5482042197039ee7d822`, chỉ đọc trừ plan và note. cargo cần `DEVELOPER_DIR=/Library/Developer/CommandLineTools`. Không đổi toolchain toàn cục (rustup, Node, pnpm), không push, commit chỉ trong `SRC` (nhánh trên) và plan / note trong license-system worktree.

- `client-sdk/reference-ts/src/license-client.ts` -- chỉ đọc: `logout()` (~dòng 331), `#sessionRequest` (~727), `#clearLocal` (~633) cần port; `packages/shared/src/schemas/client-account.ts` -- `ClientRenewalInfo`, `ClientRenewalPlan`, `ClientBankInfo`, `ClientSupportContact` (hình JSON server trả).
- `SRC/apps/desktop/src-tauri/src/license_gate/client.rs` -- `send`, `Outcome`, `api_error_of`, `http_error`, `meta()` + `logo()` (mẫu ảnh → `data:` URL, `image_matches`); thêm `renewal_info`, `logout`.
- `.../license_gate/gate.rs` -- `clear_local`, `reset_session`, `emit` (private, dùng được trong cùng `impl LicenseClient` nếu đổi `pub(super)`), `GateState.generation`; `stop_heartbeat` giữ nguyên (logout dùng `clear_local`).
- `.../license_gate/types.rs` -- thêm view serde camelCase; `encoding.rs` `base64_decode` (chặt), `base64_encode`; `store.rs` `KEY_SESSION_TOKEN`, `clear()` (xóa cả bộ nhớ lẫn Keychain).
- `.../license_gate/commands.rs` -- mẫu `blocking`, `license_meta`; doc "four commands". `SRC/apps/desktop/src-tauri/src/lib.rs` -- doc dòng ~10, hai `generate_handler!` (~177, ~192).
- `.../license_gate/tests/support.rs` (`Harness`, `FakeTransport`, `Script`, `json_reply`, `error_body`, `stored_session`, `emitted`, `session`), `tests/meta.rs` (mẫu test), `tests/mod.rs`, `tests/live.rs` (bỏ qua trừ khi `AVF_LICENSE_IT=1`).
- `SRC/apps/desktop/src/license-gate/LicenseGate.tsx` -- `screenOf`, `route`, `runGate`, lớp phủ; `BlockedScreen.tsx`, `messages.ts` (`blockedMessage`, `lockedMessage`, `networkMessage`), `commands.ts` (`call`, kiểu), `NoConnectionScreen.tsx` (mẫu nút bận), `LoginScreen.tsx` (mẫu tải `licenseMeta`).
- `SRC/apps/desktop/src/license-gate/LicenseGate.test.tsx` (mock `invoke` qua `handlers`, `calls`; các test 4.3 đang khẳng định câu `BlockedScreen` cho `expired` / `locked` cần sửa), `main.test.tsx`.
- `SRC/apps/desktop/src/components/ui/index.tsx` (`Button` có `loading`, `Notice`), `src/i18n/vi.ts` (mục license gate ~1166; khóa "Copy …" đã có nghĩa khác: dùng khóa riêng), `src/lib/i18n.test.ts`.

## Tasks & Acceptance

**Execution:**
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/types.rs`, `client.rs`, `gate.rs` -- `RenewalInfoView` và `LicenseClient::renewal_info`, `LicenseClient::logout` theo Design Notes -- lõi TCCN 1–6, 8.
- [x] `.../license_gate/commands.rs`, `SRC/apps/desktop/src-tauri/src/lib.rs` -- lệnh `license_renewal_info`, `license_logout` (qua `blocking`), đăng ký ở cả hai `generate_handler!`, sửa doc số lệnh -- webview gọi được.
- [x] `.../license_gate/tests/renewal.rs`, `tests/logout.rs` (mới), `tests/mod.rs` -- renewal: header + Bearer + `GET {API_URL}/renewal-info`, đủ trường, `bank` null, QR / gói mặc định null, QR không phải PNG / base64 hỏng → `qrDataUrl` null, body thiếu trường / giá không nguyên → `INVALID_RESPONSE`, không token → `NOT_LOGGED_IN` 0 request, mạng → `NETWORK`, 401 → store rỗng + `loginRequired{code}`; logout: `POST /auth/logout` Bearer, store rỗng (Keychain lẫn bộ nhớ), phát `loginRequired{code: None}`, `main_app_allowed` false, không hẹn giờ; mất mạng vẫn xóa + phát, `Ok`; sau đó `gate()` → `loginRequired`, 0 request; không token → không request.
- [x] `SRC/apps/desktop/src/license-gate/commands.ts`, mới `format.ts`, `RenewalBlocks.tsx`, `AccountBlockedScreen.tsx`; `LicenseGate.tsx`, `messages.ts`, `BlockedScreen.tsx` (chú thích: chỉ còn `updateRequired`), `src/i18n/vi.ts` -- webview theo Design Notes.
- [x] `SRC/apps/desktop/src/license-gate/AccountBlockedScreen.test.tsx` (mới), `format.test.ts` (mới), sửa `LicenseGate.test.tsx` -- test cho từng TCCN ở Acceptance Criteria; test 4.3 về `expired` / `locked` sửa theo màn hình mới (vẫn khẳng định không App / StartupScreen, `getBackend` 0 lần, `#root` `inert`).
- [x] `SRC/README.md` mục License gate -- một đoạn: màn hình hết hạn / khóa từ `/renewal-info`, kiểm tra lại, đăng xuất.
- [x] Kiểm tra đột biến (sửa tạm, hoàn lại, so SHA-256): logout bỏ `clear_local`; `renewal_info` bỏ nhánh 401; màn hình `locked` hiện khối thanh toán; nút kiểm tra lại không gọi `license_gate`. Mỗi đột biến làm đỏ ít nhất một test; ghi kết quả.
- [x] (chưa chạy: Docker treo; test `live_renewal_…` đã viết, xem Implementation Notes) Kiểm tra với API thật (mở rộng `tests/live.rs`, bỏ qua trừ khi `AVF_LICENSE_IT=1`; như 4.3: `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2`, `apps/api/dist` chạy cổng riêng, khóa dev trong scratchpad, env trên dòng lệnh): khách đăng nhập → `renewal_info` parse được JSON thật (`plans`, `transferContent` "GH KH…", `bank`/QR theo cấu hình DB) → `logout` → token cũ bị server từ chối (check bằng token đã lưu trước khi logout trả 401) và store rỗng. Dừng api. Docker không chạy thì ghi "chưa chạy".

**Acceptance Criteria:**
- Given gate trả `expired EXPIRED` `expiresAt` `2026-12-03T16:59:59Z`, renewal-info có "1 tháng" 200 000 (mặc định), "3 tháng" 550 000, ngân hàng, QR, `GH KH000123`, hỗ trợ "Lan" kèm SĐT, Zalo, chạy với `TZ=UTC`, when màn hình mở, then thấy "Tài khoản đã hết hạn", "Hết hạn lúc 23:59 ngày 03/12/2026.", hai dòng giá "200.000 ₫", "550.000 ₫", ảnh QR, Ngân hàng, STK, Chủ TK, Số tiền "200.000 ₫", Nội dung "GH KH000123", câu "Sau khi chuyển khoản…", Lan + SĐT + Zalo, nút [Tôi đã chuyển khoản, kiểm tra lại] và [Đăng xuất]; không App / StartupScreen.
- Given `expired PENDING_PAYMENT`, when màn hình mở, then tiêu đề "Tài khoản chưa được kích hoạt", câu "Thanh toán theo thông tin dưới đây, người bán sẽ kích hoạt cho bạn.", không có "Hết hạn lúc", vẫn có bảng giá, khối thanh toán, hỗ trợ, hai nút.
- Given `locked LOCKED` lý do "Chưa thanh toán" (lần khác `locked DELETED`), when màn hình mở, then "Tài khoản đang bị khóa" kèm "Chưa thanh toán" (lần khác "Tài khoản không còn tồn tại"); không bảng giá, khối thanh toán, nút kiểm tra lại; có người hỗ trợ và [Đăng xuất]; renewal-info lỗi thì SĐT, Zalo từ `/meta`.
- Given màn hình hết hạn, when bấm [Tôi đã chuyển khoản, kiểm tra lại] lúc gate vẫn trả `expired`, then nút đang tải, `license_gate` được gọi lại, màn hình giữ nguyên và renewal-info tải lại; when bấm lại lúc gate trả `open`, then lớp phủ biến mất, app chính hiện (`onOpen` một lần), không qua Đăng nhập.
- Given khối thanh toán, when bấm [Sao chép] cạnh STK rồi cạnh Nội dung, then `navigator.clipboard.writeText` nhận đúng số tài khoản rồi đúng "GH KH000123".
- Given renewal-info `bank` null (lần khác bank có nhưng `defaultPlanId`, QR null; lần khác lỗi mạng), when màn hình hết hạn mở, then không khối thanh toán, còn bảng giá và hỗ trợ (lần hai: Ngân hàng, STK, Chủ TK, Nội dung, không QR, không Số tiền; lần ba: tiêu đề, dòng hạn, hai nút và "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.").
- Given màn hình hết hạn hoặc khóa đang mở, when tải lại cửa sổ hay mở lại app (gate mount lại), then `#root` vẫn `inert`, không App, `license_gate` chạy lại và quay về đúng màn hình; lõi vẫn từ chối `get_backend_info` (test 4.3 xanh).
- Given màn hình hết hạn (lần khác khóa), when bấm [Đăng xuất] (lần khác core trả lỗi), then `license_logout` được gọi và màn hình Đăng nhập hiện không kèm câu lỗi; lõi: store rỗng, gate sau đó cho Đăng nhập mà không gửi request, mất mạng vẫn xóa.

## Implementation Notes

Làm trong `SRC` (nhánh `license/epic-4-client-integration`, HEAD `701825e`, chưa commit). license-system không đổi gì ngoài plan này (không có note mới).

**Không thêm thư viện:** clipboard qua `navigator.clipboard.writeText` (như `ExportCenter.tsx`, không cần plugin Tauri), icon `Copy` / `Check` của `lucide-react` đã có; lõi dùng `serde_json` và `base64` đã có. Capabilities, CSP (`img-src` đã cho `data:`), `backend.rs`, engine, logic gate / heartbeat / offline của 4.3 không đổi.

**Lõi Rust:**
- `types.rs`: `RenewalPlanView`, `BankView`, `SupportView`, `RenewalInfoView` (serde camelCase; `qrPayload` không có trong view).
- `client.rs`: `renewal_info()` (port `#sessionRequest` GET): đọc thế hệ trước request; không token → `NOT_LOGGED_IN`, 0 request; lỗi đọc Keychain → `KEYCHAIN`, 0 request; mất mạng / timeout / quá cỡ / 5xx không body → `NETWORK`; 200 với object → parse `renewal_info_of` (đọc từ `Value`, bỏ trường lạ; `plans` mảng, mỗi gói `id`/`name`/`durationUnit` chuỗi, `durationValue`/`price` số nguyên JSON (`as_i64`: `200000.0`, `"200000"` bị từ chối); `bank` null hoặc đủ 3 chuỗi; `defaultPlanId`, `qrPngBase64`, `support.phone`, `support.zalo` null / thiếu hoặc chuỗi; `transferContent`, `support.name` chuỗi bắt buộc; sai → `INVALID_RESPONSE` kèm 200); 200 không phải object → `INVALID_RESPONSE`; 401 → `end_session_after_401` rồi `http_error` (xóa lỗi → `KEYCHAIN`, như tham chiếu); 403 / 4xx khác → `http_error`. `qr_data_url` = `data:image/png;base64,{chuỗi server nguyên văn}` chỉ khi `base64_decode` chặt ra byte có chữ ký PNG (`image_matches` của 4.2).
- `client.rs`: `logout()` (port `logout()`): đọc token → `clear_local()` (thế hệ mới, timer / heartbeat / mốc bỏ, 3 khóa xóa ở bộ nhớ và Keychain) → `emit(loginRequired{null})` (đóng `main_app_allowed`) → nếu có token và đọc được fingerprint thì `POST /auth/logout` Bearer, không body, bỏ qua mọi kết quả → lỗi đọc token hoặc lỗi xóa → `KEYCHAIN` (đã xóa hết mức có thể và đã phát).
- `gate.rs`: `emit`, `clear_local` thành `pub(super)`; thêm `generation()` và `end_session_after_401(generation, code)` (chỉ xóa + phát khi thế hệ chưa đổi). `stop_heartbeat` giữ nguyên (chỉ sửa chú thích).
- `commands.rs`: `license_renewal_info`, `license_logout` qua `blocking`; doc "six commands". `lib.rs`: đăng ký ở cả hai `generate_handler!`, doc dòng đầu; `mod.rs`: doc.

**Webview:**
- `commands.ts`: kiểu `RenewalInfo`, `RenewalPlan`, `RenewalBank`, `SupportContactInfo`, `AccountBlockedState`; `licenseRenewalInfo()`, `licenseLogout()` qua `call`.
- `format.ts`: `formatVnd` (như `formatVnd` của license-system, NBSP, không ném lỗi: NaN / ∞ → chuỗi rỗng), `vnDateTime` (+7 giờ rồi `getUTC*`; ISO hỏng → null, ẩn dòng hạn).
- `RenewalBlocks.tsx` (Story 4.4 dùng lại): `PriceTable`, `PaymentBlock`, `SupportContact`, `CopyButton` (`COPIED_MS` = 2 s; clipboard thiếu / từ chối → không đổi icon, không câu). Khối thanh toán: QR khi có `qrDataUrl`; Số tiền chỉ khi gói `defaultPlanId` nằm trong `plans`; Nội dung in đậm; câu "Sau khi chuyển khoản…" nằm trong khối (không ngân hàng thì không có).
- `AccountBlockedScreen.tsx`: tiêu đề đỏ (UX 1), dòng hạn / câu chưa kích hoạt / "Lý do: …"; renewal-info tải bằng effect theo bộ đếm `loads` (mount và sau mỗi lần kiểm tra lại còn mount; effect không chạy khi gate đã thay màn hình, nên mở app không gọi thêm renewal-info); lần tải lại giữ dữ liệu cũ tới khi có kết quả (không nháy "Đang tải…"); lỗi → câu `networkMessage()` + `licenseMeta()` cho SĐT, Zalo. `locked` chỉ dùng `support`. Nút kiểm tra lại: cờ bận như `NoConnectionScreen`, khóa khi đang đăng xuất; [Đăng xuất] bấm được cả lúc đang kiểm tra lại (lõi bỏ kết quả check đang bay).
- `LicenseGate.tsx`: `expired` / `locked` → `AccountBlockedScreen key={type:status}`, `onRecheck={runGate}`; `onLogout`: `licenseLogout().catch()` rồi về Đăng nhập không câu **chỉ khi màn hình vẫn là màn hình lúc bấm** (lõi đã phát `loginRequired` nên thường đã ở Đăng nhập; điều kiện này để kết quả về muộn — `POST /auth/logout` có thể chờ tới 15 s — không đá người vừa đăng nhập lại). `updateRequired` vẫn `BlockedScreen`. `ChangePasswordScreen` dùng chung callback `sessionEnded`.
- `messages.ts`: `blockedMessage` chỉ còn `updateRequired`; thêm `accountBlockedTitle`, `expiryLine`, `lockReasonLine`. `BlockedScreen.tsx`: chỉ chú thích.
- `vi.ts`: 19 câu mới đúng chữ UX 4.5 / ticket (khóa Anh riêng: "Copy to clipboard" → "Sao chép", "The account no longer exists" (không dấu chấm, khác khóa có chấm của lỗi đăng nhập), …). "Đang tải…" dùng khóa có sẵn "Loading…".

**Khác plan (nhỏ, ghi rõ):**
- `AccountBlockedScreen` có thêm prop `onSessionEnded`: renewal-info trả mã phiên đã hết (`SESSION_ENDED_CODES`: 401 của lõi, `NOT_LOGGED_IN`) thì về Đăng nhập kèm câu của mã (như `ChangePasswordScreen`). Với 401 lõi đã phát sự kiện nên đây chỉ là dự phòng; với `NOT_LOGGED_IN` (lõi không phát gì) thì không kẹt ở màn hình hết hạn.
- Thêm test `lib.rs` `license_commands_are_registered_in_both_builds` (sáu lệnh license có trong cả hai `generate_handler!`) và sửa `main.test.tsx` (tiêu đề khóa mới + một test tải lại / kiểm tra lại qua `main.tsx`); plan chỉ nêu `LicenseGate.test.tsx`.

**Test mới:**
- Rust: `tests/renewal.rs` (11: request + header + Bearer, đủ trường, JSON camelCase không `qrPayload`, `bank` / gói mặc định / QR null, QR không phải PNG hay base64 không chặt (6 ca) → `qrDataUrl` null, 17 body hỏng → `INVALID_RESPONSE` giữ phiên, không token, Keychain đọc lỗi, mạng / 5xx / 403 / 404, 401 xóa + phát + heartbeat tắt + gate sau đó 0 request, 401 khi xóa Keychain lỗi, 401 của thế hệ cũ không đụng phiên), `tests/logout.rs` (6: thứ tự xóa → phát → `POST /auth/logout` Bearer (kiểm trong handler của transport), mất mạng / 5xx / 401 vẫn `Ok`, không token 0 request, Keychain xóa lỗi / đọc lỗi → `KEYCHAIN` mà vẫn phát, check đang bay lúc đăng xuất bị bỏ), `lib.rs` (1: đăng ký lệnh), `live.rs` (1, bỏ qua trừ khi `AVF_LICENSE_IT=1`).
- Webview: `AccountBlockedScreen.test.tsx` (29: TCCN 1–8, 401 / `NOT_LOGGED_IN`, tiếng Anh), `format.test.ts` (7: VND; giờ VN với `TZ` = UTC, Los Angeles, Tokyo, Hồ Chí Minh — test kiểm `getHours()` để chắc đổi `TZ` có tác dụng), `main.test.tsx` (+1: tải lại vẫn về màn hình hết hạn / khóa, `#root` `inert`, `getBackend` 0 lần; kiểm tra lại → StartupScreen, `getBackend` 1 lần). Test 4.2 / 4.3 về `expired` / `locked` trong `LicenseGate.test.tsx`, `main.test.tsx` sửa theo tiêu đề và nút mới, vẫn khẳng định không App / StartupScreen, `#root` `inert`, `getBackend` 0 lần; test i18n quét thêm `AccountBlockedScreen.tsx`, `RenewalBlocks.tsx`.

**Kiểm thử (2026-12-13):**
- `cargo test` (src-tauri): 133 passed (114 trước + 19 mới), live bỏ qua. `cargo clippy --all-targets -- -D warnings`: thoát 0, chỉ 2 dòng `cargo:warning` cố ý (thiếu khóa dev).
- `pnpm --filter desktop typecheck`: sạch. `TZ=UTC pnpm --filter desktop test`: 158 passed / 1 skipped (121 trước + 37 mới); chạy thêm không đặt `TZ` và `TZ=America/Los_Angeles` (thư mục license-gate): xanh.
- `scripts/test_all.sh`: ruff sạch; pytest 2 failed / 370 passed / 7 skipped, đúng hai test môi trường có sẵn của `tests/test_setup.py` (`test_download_all_installs_one_item_after_another_and_opens_the_app`, `test_a_failed_download_is_shown_and_the_others_go_on`), không sửa; script dừng ở pytest nên chạy tay typecheck, vitest, `cargo test` như trên (xanh). `spec_sample.json` bị pytest ghi lại đã hoàn lại bằng `git checkout`.
- license-system worktree: `pnpm lint` (eslint + prettier) và `pnpm typecheck` xanh; `pnpm test`: shared 595, reference-ts 132, api 1106 xanh; admin lần đầu 5 test hết giờ 5 s (`TestTimeoutError`, máy đang chạy pytest và vitest của phiên khác cùng lúc; không file nào của license-system bị sửa), chạy lại `pnpm --filter admin test`: 434 passed. Không có endpoint mới nên không chạy e2e.
- `git grep --untracked -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\["` trong `apps/desktop`: không có kết quả.

**Kiểm tra đột biến** (script trong scratchpad: thay tạm một đoạn, chạy test, ghi lại nội dung gốc, so SHA-256: cả 10 lần giống hệt):
- Logout bỏ `clear_local` → 5 đỏ (cả 5 test logout có xóa phiên).
- `renewal_info` bỏ nhánh 401 → 2 đỏ (`a_401_ends_the_session_…`, `a_401_still_asks_to_sign_in_…`).
- Màn hình `locked` hiện khối thanh toán → 3 đỏ (locked có lý do, không lý do, deleted).
- Nút kiểm tra lại không gọi `license_gate` → 3 đỏ (TCCN 4 hai test, `main.test.tsx` kiểm tra lại → StartupScreen).
- Thêm: QR bỏ kiểm PNG → 1 đỏ; 401 của thế hệ cũ vẫn xóa → 1 đỏ; kết quả đăng xuất về muộn đá người vừa đăng nhập lại → 1 đỏ; giờ hết hạn theo múi giờ máy → 8 đỏ; sao chép thêm một ký tự → 2 đỏ; Số tiền lấy gói đầu thay gói mặc định → 2 đỏ.

**Kiểm tra với API thật: chưa chạy.** `live_renewal_info_and_logout_against_the_license_api` đã viết (khách dùng thử tạo qua admin API → đăng nhập → `renewal_info` so với `GET /admin/plans` (gói đang bán, đúng thứ tự, giá, thời hạn), `GH <mã khách>`, `GET /admin/settings/bank` (có ngân hàng ⇔ `bank`, QR ⇔ có ngân hàng và gói mặc định, QR là PNG) → token đã lưu dùng được trên cùng máy → `logout` → store rỗng, `gate()` → `loginRequired` → token đã lưu bị server từ chối, `loginRequired` kèm mã). Không chạy được: Docker Desktop không phản hồi (`docker version` / `docker ps` treo, bị cắt sau 20 s), cổng 5433 nhận TCP nhưng Postgres không trả lời (gửi SSLRequest: hết giờ 5 s), nên `apps/api/dist` (đã khởi động ở cổng 3945 với khóa dev mới trong scratchpad `live45/`) treo ở mọi request cần DB (`/api/health` trả `ok`, `/api/client/meta` hết giờ). Đã dừng api (cổng 3945 không còn tiến trình nghe). Không khởi động lại Docker (ảnh hưởng phiên khác). Lệnh chạy lại khi Docker ổn: api như 4.3 (`DATABASE_URL=…/license_test_w2`, khóa trong scratchpad), admin `smokeadmin` (`cli reset-admin-password` rồi đổi mật khẩu qua admin API), rồi `AVF_LICENSE_IT=1 AVF_LICENSE_IT_API_URL=http://127.0.0.1:<cổng>/api/client AVF_LICENSE_IT_PUBLIC_KEY_K1=… AVF_LICENSE_IT_ADMIN_USERNAME=smokeadmin AVF_LICENSE_IT_ADMIN_PASSWORD=… cargo test live_renewal -- --nocapture`.

**Chưa làm / rủi ro:**
- Chưa commit (src_code lẫn plan); chưa review.
- Kiểm tra với API thật chưa chạy (Docker treo, ở trên).
- Chưa chạy app thật (`scripts/dev_desktop.sh`): kiểm thử thủ công ở Verification (quét QR bằng app ngân hàng, dán sau [Sao chép] — `navigator.clipboard` trong WKWebView của Tauri chưa thử trên app thật; nếu bị chặn thì nút không đổi icon và không chép được, khi đó cần plugin clipboard của Tauri và ghi lý do — xác nhận đơn rồi bấm kiểm tra lại, khóa khách, đăng xuất rồi mở lại app).
- `bank` null trong lúc vẫn có `defaultPlanId` (server không trả như vậy) thì không có khối thanh toán; `qrDataUrl` có mà `defaultPlanId` không nằm trong `plans` thì có QR nhưng không có Số tiền (hiện đúng như server).
- Hai câu hỏi đang chờ của Design Notes (`CLOCK_TAMPERED` sau khi máy ngủ, `backend-ready`) không đổi.

**Kiểm lại của bước Verify (2026-12-13, phiên điều phối):** diff từ `701825e` (16 file sửa, 7 file mới) đã đọc. `cargo test` 133 passed; `cargo clippy --all-targets -- -D warnings` thoát 0 (2 dòng `cargo:warning` cố ý); `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 158 passed / 1 skipped; `scripts/test_all.sh`: ruff sạch, pytest 2 failed / 370 passed / 7 skipped (hai test môi trường có sẵn của `tests/test_setup.py`), `spec_sample.json` hoàn lại; license-system `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434); grep khóa bí mật: không có. Docker vẫn treo (`docker ps` không trả lời), nên kiểm tra với API thật vẫn chưa chạy. Mọi hàng của I/O Matrix có test chạy và xanh (hết hạn, chưa kích hoạt, khóa / xóa + `/meta`, thiếu cấu hình + QR không phải PNG, lỗi renewal-info + 401, kiểm tra lại, đăng xuất có mạng / mất mạng / Keychain lỗi).

**Sửa sau review (2026-12-13, phiên điều phối tự áp vì lệnh tiếp tục subagent không chạy đồng bộ được):**
- `AccountBlockedScreen.tsx`: tiêu đề đỏ cho `EXPIRED` / `LOCKED`, xám (`text-zinc-300`) cho `PENDING_PAYMENT` / `DELETED` (UX 1 mục 2). Test mới "title colours (UX 1)" (4 ca).
- `AccountBlockedScreen.tsx`: renewal-info lỗi lần nữa (sau [kiểm tra lại]) giữ SĐT, Zalo của `/meta` lần trước trong lúc chờ và khi `/meta` lần này lỗi. Test mới "a check that fails again keeps the contact of /meta…".
- Đột biến: hoàn lại từng bản sửa → test mới tương ứng đỏ (1 và 2 test); khôi phục, SHA-256 giống hệt.
- Chạy lại: `AccountBlockedScreen.test.tsx` 34 passed; `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 163 passed / 1 skipped; `cargo test` 133 passed; `cargo clippy --all-targets -- -D warnings` thoát 0; `scripts/test_all.sh` ruff sạch, pytest 2 failed / 370 passed / 7 skipped (hai test môi trường có sẵn), `spec_sample.json` hoàn lại; license-system `pnpm lint && pnpm typecheck && pnpm test` xanh; grep khóa bí mật: không có.
- Note cho Story 4.4 (`tickets.py note`): `RenewalBlocks.tsx`, `licenseRenewalInfo()`, `licenseLogout()`, `format.ts` dùng lại được.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Tiêu đề `AccountBlockedScreen.tsx:136` đỏ cho cả `PENDING_PAYMENT` và `DELETED`, trong khi UX 1 mục 2 (màu "thống nhất ở mọi nơi") cho chờ thanh toán / đã xóa màu xám — đã xác minh (class cố định `text-red-300`). Đã sửa: xám cho `PENDING_PAYMENT` / `DELETED`, đỏ cho `EXPIRED` / `LOCKED`; test "title colours (UX 1)".
  - `[low]` `[patch]` renewal-info lỗi lần nữa sau [kiểm tra lại] đặt `meta: null` trước khi chờ `/meta`, nên liên hệ đang hiện biến mất (tới 15 s) và mất hẳn nếu `/meta` cũng lỗi — đã xác minh (`AccountBlockedScreen.tsx:66-68`, trái ghi chú "lần tải lại giữ dữ liệu cũ"). Đã sửa: cập nhật hàm giữ `meta` của lần lỗi trước; test giữ liên hệ khi `/meta` treo rồi lỗi.

## Design Notes

**Lõi Rust** (kiểu mới trong `types.rs`, serde `rename_all = "camelCase"`; đọc JSON server bằng struct `Deserialize` riêng hoặc từ `Value`, bỏ qua trường lạ):
```rust
pub struct RenewalPlanView { id: String, name: String, duration_value: i64, duration_unit: String, price: i64 }
pub struct BankView { bank_name: String, account_no: String, account_name: String }
pub struct SupportView { name: String, phone: Option<String>, zalo: Option<String> }
pub struct RenewalInfoView { plans: Vec<RenewalPlanView>, bank: Option<BankView>, transfer_content: String,
                             default_plan_id: Option<String>, qr_data_url: Option<String>, support: SupportView }
impl LicenseClient { pub fn renewal_info(&self) -> Result<RenewalInfoView, ClientError>; pub fn logout(&self) -> Result<(), ClientError>; }
```
- `qr_data_url` = `data:image/png;base64,{qrPngBase64 nguyên văn}` chỉ khi `base64_decode` (chặt) ra byte bắt đầu bằng chữ ký PNG; còn lại `None` (giống `logo()` của 4.2). `qrPayload` không đưa sang webview.
- `price`, `durationValue` phải là số nguyên JSON; thiếu trường bắt buộc / sai kiểu → `INVALID_RESPONSE`.
- `renewal_info`: đọc thế hệ trước request; 401 chỉ xóa + phát khi thế hệ chưa đổi (như `#sessionRequest`); 403, 4xx khác → `http_error`.
- `logout`: lỗi đọc token vẫn xóa và phát (fail-closed), trả `KEYCHAIN`. `POST` gửi sau khi phát nên webview về Đăng nhập ngay; timeout 15 s của transport không giữ giao diện.

**Webview:**
- `commands.ts`: kiểu `RenewalInfo` khớp view; `licenseRenewalInfo()`, `licenseLogout()` qua `call`.
- `format.ts`: `formatVnd(n)` nhóm 3 chữ số bằng ".", NBSP, "₫"; `vnDateTime(iso)` → `{ time: "HH:mm", date: "dd/MM/yyyy" }` bằng cộng 7 giờ rồi đọc `getUTC*` (VN không có giờ mùa hè), ISO hỏng → `null` (ẩn dòng hạn).
- `RenewalBlocks.tsx` (Story 4.4 dùng lại): `PriceTable({ plans })` (tên, giá); `PaymentBlock({ info })` (`null` khi `bank` null; QR khi `qrDataUrl`; Số tiền khi gói `defaultPlanId` có trong `plans`; [Sao chép] cạnh STK và Nội dung; câu sau chuyển khoản); `SupportContact({ name, phone, zalo })` bỏ phần null / rỗng; `CopyButton` gọi `navigator.clipboard?.writeText(value)`, đổi biểu tượng `Copy` → `Check` (lucide) 2 s, không thêm câu.
- `AccountBlockedScreen({ state, onRecheck, onLogout })`: tải renewal-info khi mount và sau mỗi `onRecheck` còn mount; lỗi (không phải 401: lõi đã phát Đăng nhập) → câu `networkMessage()` thay phần dữ liệu + thử `licenseMeta()` lấy SĐT, Zalo cho hỗ trợ. `locked` chỉ dùng phần `support`. Nút kiểm tra lại: cờ bận như `NoConnectionScreen`, `Button loading`. Đăng xuất: bận, gọi `onLogout`.
- `LicenseGate`: `expired` / `locked` → `AccountBlockedScreen key={type + status}` với `onRecheck={runGate}`, `onLogout` = `licenseLogout().catch(() => {})` rồi `route({ type: "loginRequired", code: null })`; `updateRequired` → `BlockedScreen`.
- Câu mới (khóa Anh → `vi.ts`): "Tài khoản đang bị khóa", "Lý do: {reason}", "Tài khoản không còn tồn tại", "Hết hạn lúc {time} ngày {date}.", "Thanh toán theo thông tin dưới đây, người bán sẽ kích hoạt cho bạn.", "Bảng giá", "Ngân hàng", "STK", "Chủ TK", "Số tiền", "Nội dung", "Sao chép", "Mã QR chuyển khoản", "Sau khi chuyển khoản, người bán sẽ xác nhận và gia hạn cho bạn.", "Người hỗ trợ", "SĐT", "Zalo", "Tôi đã chuyển khoản, kiểm tra lại", "Đăng xuất". Khóa Anh không trùng khóa sẵn có mang nghĩa khác.

**Hai câu hỏi đang chờ (không quyết ở đây):** `CLOCK_TAMPERED` sau khi máy ngủ chỉ ảnh hưởng `noConnection`, không phải màn hình này (offline với envelope `EXPIRED` vẫn ra màn hình này, renewal-info lỗi mạng → câu lỗi mạng). `backend-ready` (`backend.rs`) không đổi: màn hình này không mở thêm đường tới engine; mức lộ như deferred của 4.3.

## Verification

**Commands:**
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test` -- expected: xanh (live bỏ qua).
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo clippy --all-targets -- -D warnings` -- expected: thoát 0 (ngoài 2 dòng `cargo:warning` cố ý thiếu khóa dev).
- `cd SRC && pnpm --filter desktop typecheck && TZ=UTC pnpm --filter desktop test` -- expected: xanh, test cũ không đỏ.
- `cd SRC && scripts/test_all.sh` -- expected: ruff sạch; pytest chỉ đỏ 2 test môi trường có sẵn của `tests/test_setup.py` (báo, không sửa; script dừng ở pytest thì chạy tay các bước sau); hoàn lại `apps/desktop/src/player/__fixtures__/spec_sample.json` nếu pytest ghi lại.
- Ở license-system worktree: `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (không có endpoint mới, không chạy e2e).
- `git -C SRC grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop` -- expected: không có kết quả.

**Manual checks (if no CLI):**
- Người dùng (không chặn build): `scripts/dev_desktop.sh` với API dev; khách hết hạn: quét QR trên màn hình bằng app ngân hàng thật (đúng người nhận, số tiền, nội dung "GH KH…"); bấm [Sao chép] rồi dán; nhân viên xác nhận đơn trên web admin rồi bấm "Tôi đã chuyển khoản, kiểm tra lại" (vào app ngay); khóa khách (lý do hiện, không khối thanh toán); [Đăng xuất] rồi mở lại app (vào Đăng nhập); ghi kết quả.

## Auto Run Result

Status: built

- **Tóm tắt:** App "AI Video Factory" (repo src_code, worktree `src_code-license`, nhánh `license/epic-4-client-integration`) có màn hình Đã hết hạn / Bị khóa đúng UX 4.5 thay `BlockedScreen` tạm của 4.3 cho `expired` / `locked`: tiêu đề (đỏ / xám theo UX 1), "Hết hạn lúc 23:59 ngày 03/12/2026." theo giờ VN bất kể múi giờ máy, hoặc câu chưa kích hoạt, hoặc "Lý do: …"; bảng giá, khối thanh toán từ `GET /renewal-info` hiện nguyên như server (QR PNG của server, Ngân hàng, STK [Sao chép], Chủ TK, Số tiền của gói mặc định, Nội dung "GH KH…" [Sao chép], câu sau chuyển khoản), người hỗ trợ (SĐT, Zalo từ `/meta` khi renewal-info lỗi); [Tôi đã chuyển khoản, kiểm tra lại] chạy lại gate (vào app ngay khi đã gia hạn, không đăng nhập lại; chưa thì giữ màn hình, tải lại dữ liệu); [Đăng xuất] xóa phiên ở lõi, phát `loginRequired`, rồi `POST /auth/logout` (mất mạng vẫn xóa). Bị khóa / đã xóa chỉ có lý do, hỗ trợ và [Đăng xuất]. Thiếu ngân hàng / gói mặc định / mất mạng xử lý theo phương án (a) của Story 3.6. `updateRequired` vẫn màn hình tạm (Story 4.6).
- **File thay đổi (src_code, commit `d4baecde1c1a77523b3c069ad41f30a699431aac`):**
  - `apps/desktop/src-tauri/src/license_gate/client.rs` — `renewal_info` (parse chặt, QR → `data:` chỉ khi là PNG, 401 kết thúc phiên), `logout`; `types.rs` — `RenewalInfoView` và kiểu con; `gate.rs` — `emit`, `clear_local` `pub(super)`, `generation`, `end_session_after_401`; `commands.rs`, `lib.rs`, `mod.rs` — lệnh `license_renewal_info`, `license_logout`, đăng ký hai bản build.
  - `apps/desktop/src-tauri/src/license_gate/tests/renewal.rs`, `logout.rs` (mới), `mod.rs`, `live.rs` (kịch bản API thật 4.5, bỏ qua mặc định); `lib.rs` test đăng ký lệnh.
  - `apps/desktop/src/license-gate/AccountBlockedScreen.tsx`, `RenewalBlocks.tsx`, `format.ts` (mới; khối dùng lại cho 4.4); `LicenseGate.tsx`, `commands.ts`, `messages.ts`, `BlockedScreen.tsx` (chú thích); `src/i18n/vi.ts` (19 câu).
  - Test: `AccountBlockedScreen.test.tsx`, `format.test.ts` (mới), `LicenseGate.test.tsx`, `main.test.tsx` (sửa theo màn hình mới).
  - `README.md` (mục License gate).
  - license-system: plan này và một note cho Story 4.4 (`tickets.py note`).
- **Thư viện thêm:** không (clipboard qua `navigator.clipboard`, icon `lucide-react`, `serde_json`, `base64` đã có).
- **Review (quick, 2 phát hiện, low cả 2):** patch 2 (màu tiêu đề xám cho chờ thanh toán / đã xóa theo UX 1; giữ liên hệ `/meta` khi kiểm tra lại mà renewal-info và `/meta` lỗi lần nữa). Defer 0. Reject 0.
- **Đề xuất review tiếp:** `false` — lượt đầu chỉ patch 2 mục `low` (high 0, medium 0, low 2); cả hai có test và đột biến làm đỏ.
- **Kiểm tra:** `cargo test` 133 passed (live bỏ qua); `cargo clippy --all-targets -- -D warnings` thoát 0 (2 dòng `cargo:warning` cố ý thiếu khóa dev); `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 163 passed / 1 skipped (xanh cả khi không đặt `TZ` và với `TZ=America/Los_Angeles`); `scripts/test_all.sh`: ruff sạch, pytest 2 failed / 370 passed / 7 skipped — đúng hai test môi trường có sẵn của `tests/test_setup.py`, báo, không sửa (script dừng ở pytest, các bước sau chạy riêng, xanh; `spec_sample.json` hoàn lại); license-system `pnpm lint && pnpm typecheck && pnpm test` xanh (shared 595, reference-ts 132, api 1106 + 107 TZ VN, admin 434; không endpoint mới nên không chạy e2e); grep khóa bí mật trong `apps/desktop`: không có. Đột biến: 10 đột biến của lượt build + 2 của lượt sửa đều bị test bắt.
- **Rủi ro còn lại / để người dùng:** kiểm tra với API thật **chưa chạy** (Docker Desktop treo: `docker ps` không trả lời, Postgres cổng 5433 không phản hồi); test `live_renewal_info_and_logout_against_the_license_api` đã viết, lệnh chạy lại ở Implementation Notes. Chưa thử trên app thật (`scripts/dev_desktop.sh`): quét QR trên màn hình bằng app ngân hàng thật (người nhận, số tiền, "GH KH…"), [Sao chép] rồi dán (`navigator.clipboard` trong WKWebView chưa thử thật; bị chặn thì cần plugin clipboard của Tauri), nhân viên xác nhận đơn rồi bấm kiểm tra lại, khóa khách, đăng xuất rồi mở lại app. Hai câu hỏi chờ Winston / PO không đổi: `CLOCK_TAMPERED` sau khi máy ngủ (không ảnh hưởng màn hình này) và `backend-ready` mang token engine (deferred của 4.3, màn hình này không mở thêm đường tới engine). Hai test pytest môi trường đỏ sẵn.
