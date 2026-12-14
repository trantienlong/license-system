---
title: 'Story 4.4: Banner sắp hết hạn, Thông tin tài khoản, Đổi mật khẩu'
type: feature
ticket: '4'
created: '2026-12-13'
status: built
baseline_revision: 'd4baecde1c1a77523b3c069ad41f30a699431aac'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-banner-sap-het-han-thong-tin-tai-khoan-oi-mat-khau.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Trong app "AI Video Factory" (repo src_code), khách sắp hết hạn không được nhắc, không xem được thông tin tài khoản và không tự đổi được mật khẩu; lõi Rust chưa gọi `GET /account` hay đổi mật khẩu có mật khẩu hiện tại.

**Approach:** Lõi Rust (phương án (b) của 4.2) thêm `account()` (`GET /account`) và `change_password_normal()` (`POST /auth/change-password` có `currentPassword`), hai lệnh Tauri. Webview: kho trạng thái license dùng chung (LicenseGate ghi, app chính đọc), banner cam ở đầu vùng nội dung của `App.tsx`, mục "Tài khoản" ở chân thanh điều hướng trái (Open question, phương án (a)) mở màn hình Thông tin tài khoản trong app chính, khung Gia hạn đóng được dùng lại khối của 4.5 (Open question, phương án (a)), chế độ thường của `ChangePasswordScreen`.

## Boundaries & Constraints

**Always:**
- Chuỗi qua `t()`, bản Việt đúng câu chữ UX 4.3, 4.4, 4.8 và ticket (Design Notes); test license `setLang("vi")`. Ngày theo giờ VN `dd/MM/yyyy` bất kể múi giờ máy (`vnDateTime`), tiền `formatVnd`.
- Banner, khung Gia hạn, màn hình tài khoản nằm trong cây React của `#root` (không portal), nên lớp phủ của gate (`#root` `inert`) vẫn chặn chúng như app chính. Banner nằm trong dòng bố cục (không `fixed`/`absolute`), không che chức năng chính.
- "Đã đóng banner" chỉ trong bộ nhớ của lần chạy; banner theo trạng thái `open` mới nhất (heartbeat đổi `warn` thành true thì hiện, trừ khi đã đóng).
- `account` / `change_password_normal` như `#sessionRequest` (giống `renewal_info` của 4.5): đọc thế hệ trước request; không token → `NOT_LOGGED_IN`, 0 request; lỗi đọc Keychain → `KEYCHAIN`; mất mạng / 5xx không body → `NETWORK`; 401 (thế hệ chưa đổi) → `end_session_after_401` (xóa 3 khóa + phát `loginRequired{code}`) rồi lỗi; lỗi khác → `http_error` (giữ `fields`). Đổi mật khẩu thường thành công: không đụng store, không phát trạng thái, heartbeat giữ nguyên.
- Màu ô Hết hạn theo Assumption của ticket: đỏ `EXPIRED`/`LOCKED`; xám `PENDING_PAYMENT`/`DELETED` (UX 1); cam khi `warn` của trạng thái `open` mới nhất; xanh dương `TRIAL`; vàng `daysLeft ≤ 7`; xanh lá còn lại.

**Never:**
- Không đổi hành vi chế độ bắt buộc của `ChangePasswordScreen` (không ô mật khẩu hiện tại, không thoát được; test 4.2 / 4.3 giữ nguyên), logic gate / heartbeat / offline, `AccountBlockedScreen` (ngoài việc dùng hook chung, test 4.5 giữ nguyên), định dạng envelope, CSP, capabilities, `backend.rs`, vòng đời engine, `apps/ai-engine`; không sửa code license-system (chỉ plan và note).
- Không làm gợi ý cập nhật, hộp thông báo, màn hình Bắt buộc cập nhật (Story 4.6).
- Không thêm thư viện; không commit khóa bí mật, `.env`, binary; không push; không đụng checkout `/Users/trantienlong/Projects/AI Video Factory/src_code`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Banner | `open` `ACTIVE`/`TRIAL`, `warn` true, `daysLeft` 2, `expiresAt` `2026-12-05T16:59:59Z`, `TZ=UTC` | "⚠ Tài khoản còn **2 ngày** (hết hạn 05/12/2026)." + [Gia hạn ngay] + [×] | `warn` false, hoặc thiếu `daysLeft` / `expiresAt` đọc được → không banner |
| Đóng banner | bấm [×], rồi các `open` mới `warn` true | ẩn suốt lần chạy; kho mới (lần mở sau) → hiện lại | – |
| Gia hạn | [Gia hạn ngay] / [Gia hạn] | khung có bảng giá, khối thanh toán, người hỗ trợ (4.5); đóng (× / Esc) → trang cũ còn nguyên | renewal-info lỗi → câu lỗi mạng + SĐT, Zalo từ `/meta` |
| Tài khoản | `GET /account` đủ trường | thẻ UX 4.4 + bảng 5 dòng + 3 nút | `null` → "—"; `daysLeft` âm → 0 |
| Tải lỗi | offline / `NETWORK` / 5xx | "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." + [Thử lại], app chính dùng được | 401 → lõi phát Đăng nhập; `NOT_LOGGED_IN` → gọi `license_gate` |
| Đổi mật khẩu thường | rỗng / 7 ký tự / không khớp | lỗi tại ô, không gọi lệnh | – |
| | sai hiện tại; `fields`; `CONFLICT`; mạng | "Mật khẩu hiện tại không đúng." tại ô hiện tại; `fields` tại ô; còn lại câu chung | 401 → lõi phát Đăng nhập |
| | đúng hết → 204 | về Thông tin tài khoản + "Đã đổi mật khẩu."; phiên giữ nguyên | – |
| Đăng xuất | [Đăng xuất] trên màn hình tài khoản | `license_logout` (4.5) → Đăng nhập; đăng nhập lại → tài khoản tải lại | Keychain lỗi → vẫn về Đăng nhập |

</intent-contract>

## Code Map

`SRC` = `/Users/trantienlong/Projects/AI Video Factory/src_code-license` (worktree src_code, nhánh `license/epic-4-client-integration`, HEAD = `baseline_revision`). license-system worktree chỉ đọc trừ plan và note. cargo cần `DEVELOPER_DIR=/Library/Developer/CommandLineTools`. Không đổi toolchain toàn cục, không push, commit chỉ trong `SRC` và plan / note ở license-system worktree.

- license-system (chỉ đọc): `packages/shared/src/schemas/client-account.ts` (`ClientAccount`, `ClientRenewalItem`, `ClientAccountDevices`, `ClientAccountStatus`: 6 trạng thái, không `UPDATE_REQUIRED`); `client-sdk/reference-ts/src/license-client.ts` `getAccount`, `changePassword` (~292–325), `#sessionRequest` (~730); `apps/api/src/modules/client-auth/client-auth.service.ts` `changePassword` (~420: rỗng → 400 `fields[currentPassword]` "Nhập mật khẩu hiện tại.", sai → 400 `INVALID_CURRENT_PASSWORD`, trùng → `fields[newPassword]`, 409 `CONFLICT`); `DurationUnit` = `DAY|MONTH|YEAR`.
- `SRC/apps/desktop/src-tauri/src/license_gate/client.rs` -- `renewal_info` (~434, mẫu đầy đủ), `renewal_info_of`/`plan_of`/`support_of`/`nullable`/`text_of`/`integer_of`, `change_password` (forced, giữ nguyên), `http_error`, `api_error_of`, `send`, `Outcome`.
- `.../license_gate/gate.rs` -- `generation()`, `end_session_after_401` (dùng lại, không sửa). `types.rs` -- thêm view; `SupportView` dùng lại. `store.rs` `KEY_SESSION_TOKEN`.
- `.../license_gate/commands.rs` (`blocking`, doc "six commands"), `mod.rs` (doc), `SRC/apps/desktop/src-tauri/src/lib.rs` (doc dòng ~10, hai `generate_handler!` ~178/~195, test `license_commands_are_registered_in_both_builds` ~247).
- `.../license_gate/tests/support.rs` (`Harness`, `FakeTransport`, `Script`, `json_reply`, `error_body`, `stored_session`, `emitted`), `tests/renewal.rs` (mẫu test gần nhất), `tests/change_password.rs` (forced, giữ nguyên), `tests/mod.rs`, `tests/live.rs` (bỏ qua trừ khi `AVF_LICENSE_IT=1`).
- `SRC/apps/desktop/src/license-gate/LicenseGate.tsx` -- `Screen` `open` (thêm `state`), `route`, `logout`; `commands.ts` (`call`, `licenseGate`, kiểu `LicenseState`); `messages.ts` (`loginErrorMessage`, `networkMessage`, `SESSION_ENDED_CODES`); `ChangePasswordScreen.tsx` (thêm chế độ thường); `AccountBlockedScreen.tsx` (effect tải renewal-info ~51–75 → hook chung); `RenewalBlocks.tsx` (`PriceTable`, `PaymentBlock`, `SupportContact`); `format.ts` (`formatVnd`, `vnDateTime`).
- `SRC/apps/desktop/src/App.tsx` -- cột nội dung `flex min-w-0 flex-1 flex-col` (banner đầu tiên), chân nav (`HealthDot`, `LangSwitch`), `TRANSLATOR_PAGES`, `OPEN_DURING_SETUP`, `pageNode`; `src/lib/project-context.tsx` (`PageId`, `PAGES`); `src/lib/toast.tsx` (`useToast`); `src/components/ui/index.tsx` (`Button` `loading`/`variant`/`size`, `Field`, `Input`, `Notice`, `Card`, `PageHeader`).
- Test mẫu: `license-gate/LicenseGate.test.tsx` (mock `invoke` qua `handlers`, quét `t("…")` bằng import `?raw` ~5–15), `AccountBlockedScreen.test.tsx`, `main.test.tsx`; `src/lib/i18n.test.ts` (quét `App.tsx`; placeholder phải khớp). `src/i18n/vi.ts` mục license gate (~1166–1227; "Close" → "Đóng", "Try again" → "Thử lại", "Loading…" đã có).

## Tasks & Acceptance

**Execution:**
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/types.rs`, `client.rs` -- `AccountView` (+ `AccountDevicesView`, `RenewalItemView`), `account_of`, `LicenseClient::account`, `LicenseClient::change_password_normal`; phần chung với `renewal_info` tách thành helper riêng (Design Notes) -- lõi TCCN 4, 6, 7, 8.
- [x] `.../license_gate/commands.rs`, `mod.rs`, `SRC/apps/desktop/src-tauri/src/lib.rs` -- lệnh `license_account`, `license_change_password_normal` qua `blocking`, đăng ký cả hai `generate_handler!`, doc "eight commands", test đăng ký thêm hai tên.
- [x] `.../license_gate/tests/account.rs`, `tests/change_password_normal.rs` (mới), `tests/mod.rs`, `tests/live.rs` -- phủ các hàng lõi của I/O Matrix (Design Notes › Test); `tests/renewal.rs`, `tests/change_password.rs` xanh không sửa.
- [x] `SRC/apps/desktop/src/license-gate/commands.ts`, mới `license-store.ts`, `ExpiryBanner.tsx`, `RenewalDialog.tsx`, `AccountScreen.tsx`; `LicenseGate.tsx`, `ChangePasswordScreen.tsx`, `RenewalBlocks.tsx` (hook `useRenewalInfo`), `AccountBlockedScreen.tsx` (dùng hook), `messages.ts`, `src/App.tsx`, `src/lib/project-context.tsx`, `src/i18n/vi.ts` -- webview theo Design Notes.
- [x] `SRC/apps/desktop/src/license-gate/ExpiryBanner.test.tsx`, `AccountScreen.test.tsx`, `ChangePasswordScreen.test.tsx`, `RenewalDialog.test.tsx` (mới), `src/App.license.test.tsx` (mới: `App` với `./lib/hooks` và các trang mock), thêm file mới vào quét `t("…")` của `LicenseGate.test.tsx` -- test cho từng Acceptance Criteria; test 4.2 / 4.3 / 4.5 xanh không đổi kỳ vọng.
- [x] `SRC/README.md` mục License gate -- một đoạn: banner, Tài khoản, đổi mật khẩu thường.
- [x] `SRC/apps/desktop` (các file vừa sửa) -- kiểm tra đột biến (sửa tạm, hoàn lại, so SHA-256): `account` bỏ nhánh 401; `change_password_normal` không gửi `currentPassword`; banner bỏ qua cờ đã đóng; màu cam không theo `warn`; chế độ bắt buộc hiện ô mật khẩu hiện tại. Mỗi đột biến làm đỏ ≥ 1 test; ghi kết quả.
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/tests/live.rs` -- kiểm tra với API thật (`live_account_and_password_change_against_the_license_api`, bỏ qua trừ khi `AVF_LICENSE_IT=1`, như 4.5: đăng nhập → `account` khớp admin API → đổi sai / đúng → `gate()` vẫn `open` → đăng xuất → đăng nhập mật khẩu mới): Docker đã chạy lại (`postgres-test` cổng 5433, DB `license_test_w2` có sẵn, rỗng) → chạy thật như Implementation Notes của plan 4.3 / 4.5 (`story-license-gate-splash-va-heartbeat-plan.md`, `story-man-hinh-a-het-han-bi-khoa-plan.md`: `prisma migrate deploy` lên `license_test_w2`, `apps/api/dist` của license-system worktree trên cổng riêng, env trên dòng lệnh, khóa dev trong scratchpad, không `.env`), chạy cả `live_renewal_…` của 4.5 chưa từng chạy; dừng api khi xong. Không khởi động lại Docker; Docker lại hỏng thì ghi "chưa chạy" kèm lý do và lệnh chạy lại.

**Acceptance Criteria:**
- Given `open` `ACTIVE` `warn` true `daysLeft` 2 `expiresAt` `2026-12-05T16:59:59Z` (`TZ=UTC`), when app chính mở, then trên cùng vùng nội dung (trước header / trang, trong dòng bố cục) có "⚠ Tài khoản còn 2 ngày (hết hạn 05/12/2026)." với "2 ngày" in đậm, [Gia hạn ngay], [×]; `warn` false thì không có; `TRIAL` `warn` true thì có.
- Given banner đang hiện, when bấm [×] rồi nhận thêm vài `open` `warn` true, then banner ẩn; when kho license mới (lần mở sau) nhận `warn` true, then banner hiện lại; `warn` false → true qua heartbeat khi chưa đóng thì banner hiện.
- Given app chính đang ở một trang, when bấm [Gia hạn ngay] (lần khác [Gia hạn] trên Thông tin tài khoản), then khung "Gia hạn tài khoản" có bảng giá, QR, Ngân hàng, STK, Nội dung "GH KH000123", người hỗ trợ; when đóng (× hoặc Esc), then khung biến mất và trang cũ còn nguyên (cùng phần tử DOM).
- Given `GET /account` của `KH000123` như TCCN 4 ticket, when bấm "Tài khoản" ở chân thanh điều hướng, then thấy Họ tên, Mã khách KH000123, Tên đăng nhập, Gói "1 tháng", Kích hoạt từ 01/11/2026, Hết hạn 05/12/2026 (cam), Còn lại 2 ngày, Thiết bị 1/2 (MacBook của Lan), Người hỗ trợ (tên, SĐT, Zalo), bảng "Gia hạn gần đây" 5 dòng, [Gia hạn] [Đổi mật khẩu] [Đăng xuất]; không có gate (chế độ trình duyệt) thì không có mục "Tài khoản" lẫn banner.
- Given còn 30 ngày; 5 ngày; 2 ngày `warn`; dùng thử 10 ngày; dùng thử 1 ngày `warn`, when mở Thông tin tài khoản, then ô Hết hạn lần lượt xanh lá, vàng, cam, xanh dương, cam (`data-tone`); `EXPIRED`/`LOCKED` đỏ, `PENDING_PAYMENT`/`DELETED` xám.
- Given màn hình tài khoản, when bấm [Đổi mật khẩu], gửi mật khẩu hiện tại sai, rồi mới 7 ký tự, rồi không khớp, rồi đúng hết, then có ba ô và [Quay lại] về Thông tin tài khoản; sai hiện "Mật khẩu hiện tại không đúng."; hai lỗi kiểm ở app báo tại ô và `license_change_password_normal` không được gọi; đúng hết gửi `{ currentPassword, newPassword }`, về Thông tin tài khoản; lõi: 204 không đổi store, không phát trạng thái, `gate()` sau đó vẫn `open` với cùng token.
- Given màn hình tài khoản, when bấm [Đăng xuất], then `license_logout` được gọi và lớp phủ Đăng nhập hiện; đăng nhập lại thì `license_account` được gọi lại.
- Given app chính offline (`open` `offline` true), when mở Thông tin tài khoản và `license_account` trả `NETWORK`, then câu "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." thay dữ liệu, app chính vẫn dùng được (không lớp phủ, không `inert`).

## Implementation Notes

Làm trong `SRC` (nhánh `license/epic-4-client-integration`, HEAD `d4baecd` = `baseline_revision`, chưa commit: 18 file sửa, 11 file mới). Lượt đầu bị ngắt khi khởi động lại phiên; lượt này đọc lại toàn bộ diff dở dang, đối chiếu từng mục của plan (code đã đủ, không phải sửa), rồi làm nốt kiểm tra đột biến, kiểm tra với API thật và cổng kiểm thử. license-system không đổi gì ngoài plan này (không có note mới).

**Không thêm thư viện:** icon `CircleUserRound`, `X` của `lucide-react` đã có; `useSyncExternalStore` của React; lõi dùng `serde_json` đã có. CSP, capabilities, `backend.rs`, engine, logic gate / heartbeat / offline của 4.3, envelope không đổi.

**Lõi Rust:**
- `types.rs`: `AccountView`, `AccountDevicesView`, `RenewalItemView` (serde camelCase), hằng `ACCOUNT_STATUSES` (6 trạng thái của `ClientAccountStatus`, không `UPDATE_REQUIRED` / `DEVICE_LIMIT` / `TRIAL_USED_ON_DEVICE`); `SupportView` dùng lại.
- `client.rs`: tách phần chung của `renewal_info` thành `session_request(method, path, body) -> Result<(u16, Option<Value>), ClientError>` (đọc thế hệ trước request; không token → `NOT_LOGGED_IN`, lỗi đọc Keychain → `KEYCHAIN`, cả hai 0 request; mất mạng / 5xx không body → `NETWORK`; 2xx → trả status + body; 401 → `end_session_after_401` rồi `http_error`; còn lại `http_error` giữ `fields`) và `session_get(path, of)` (200 + object đọc được, còn lại `INVALID_RESPONSE` kèm status, đúng như hành vi cũ của `renewal_info`). `renewal_info` = `session_get(RENEWAL_INFO_PATH, renewal_info_of)`; `account` = `session_get(ACCOUNT_PATH, account_of)`; `change_password_normal` = `POST /auth/change-password { currentPassword, newPassword }` qua `session_request`, 2xx bất kỳ → `Ok(())`, không đụng store, không phát trạng thái, không chạy gate. `account_of` đọc từ `Value` như `renewal_info_of`: chuỗi bắt buộc (`fullName`, `code`, `username`, `devices.currentName`, `renewals[].paidAt` / `durationUnit`, `support.name`), số nguyên JSON (`daysLeft`, `devices.used` / `max`, `renewals[].durationValue` / `amount`: `2.0`, `"2"` bị từ chối), nullable / thiếu (`planName`, `firstActivatedAt`, `expiresAt`, `daysLeft`, `renewals[].planName` / `newExpiresAt`, `support.phone` / `zalo`), `status` ∈ `ACCOUNT_STATUSES` (chữ hoa, đúng tên); trường lạ bỏ qua. `change_password` bắt buộc của 4.2 giữ nguyên.
- `commands.rs`: `license_account() → AccountView`, `license_change_password_normal(currentPassword, newPassword) → ()` qua `blocking`; doc "eight commands". `lib.rs`: đăng ký ở cả hai `generate_handler!`, doc dòng đầu, test `license_commands_are_registered_in_both_builds` thêm hai tên. `mod.rs`: doc.

**Webview:**
- `commands.ts`: kiểu `OpenLicenseState`, `AccountStatus`, `AccountRenewal`, `AccountInfo`; `licenseAccount()`, `licenseChangePasswordNormal()` qua `call`; `afterSessionEnded(error)` (hàm dùng chung của app chính: `NOT_LOGGED_IN` → `void licenseGate()`, mã 401 thì lõi đã phát `loginRequired`, không làm gì).
- `license-store.ts` (mới): `publishLicense(open | null)` (`session` +1 khi null → `open`: lần mở đầu, đăng nhập lại, gia hạn xong), `useLicense()` (`useSyncExternalStore`), `dismissExpiryBanner()`, `resetLicenseStore()`; chỉ trong bộ nhớ của lần tải trang. `LicenseGate.tsx`: `Screen` `open` mang `state`; effect theo `screen` → `publishLicense(...)`, unmount → `publishLicense(null)`.
- `ExpiryBanner.tsx` (mới): phần tử đầu của cột nội dung trong `App.tsx`, trong dòng bố cục; hiện khi `open.warn && !bannerDismissed`, có `daysLeft` và `vnDateTime(expiresAt)` đọc được; câu tách ở `{days}`, "N ngày" trong `<strong>` (`max(0, n)`); [Gia hạn ngay] (`size="sm"`) mở `RenewalDialog`, [×] (`aria-label` "Đóng") → `dismissExpiryBanner()`.
- `RenewalDialog.tsx` (mới): `role="dialog" aria-modal`, tiêu đề "Gia hạn tài khoản", `fixed inset-0 z-40`, focus vào khung, Esc / [×] đóng, trả focus về nút đã mở; không portal (nằm trong `#root`, bị `inert` của gate chặn như app chính); dữ liệu qua `useRenewalInfo(0, afterSessionEnded)`, hiện `PriceTable`, `PaymentBlock`, `SupportContact`; lỗi → câu mạng + SĐT, Zalo của `/meta`.
- `RenewalBlocks.tsx`: hook `useRenewalInfo(loads, onSessionEnded)` chuyển nguyên effect của `AccountBlockedScreen` (một lần tải mỗi `loads`, bỏ kết quả cũ, giữ `meta` cũ khi lỗi lại, callback qua ref). `AccountBlockedScreen.tsx` dùng hook (test 4.5 không đổi, xanh).
- `AccountScreen.tsx` (mới): `PageHeader` "Thông tin tài khoản"; `AccountPage key={session}` (phiên mới → tải lại, form / khung reset); tải `licenseAccount()` khi mount và khi [Thử lại]; "Đang tải…"; lỗi → `loginErrorMessage(error)` (mạng / `INVALID_RESPONSE` → câu mạng) + [Thử lại]; mã phiên hết → `afterSessionEnded`. Thẻ `dl` 8 dòng (Họ tên, Mã khách, Tên đăng nhập, Gói, Kích hoạt từ, Hết hạn có `data-tone` + màu, Còn lại `max(0, n)` ngày, Thiết bị `used/max (currentName)`), `SupportContact`, bảng "Gia hạn gần đây" (Ngày thu tiền, Gói = `planName` hoặc `{n} ngày|tháng|năm`, Số tiền `formatVnd`; rỗng → "Chưa có lần gia hạn nào."); `null` → "—". Ba nút luôn hiện (cả khi đang tải / lỗi). [Đổi mật khẩu] → `ChangePasswordScreen normal` thay phần thân trang, `onDone` → về thẻ (không tải lại) + toast "Đã đổi mật khẩu."; [Đăng xuất] → `licenseLogout().catch()`, nút bận. `expiryTone(status, daysLeft, warn)`: đỏ `EXPIRED`/`LOCKED` → xám `PENDING_PAYMENT`/`DELETED` → cam khi `warn` (của trạng thái `open` mới nhất) → xanh dương `TRIAL` → vàng ≤ 7 ngày → xanh lá.
- `ChangePasswordScreen.tsx`: prop tùy chọn `normal { onBack, onDone }`; ô mật khẩu tách thành `PasswordField` (id, `aria-describedby` của chế độ bắt buộc giữ nguyên). Không có `normal` → nguyên hành vi 4.2 (test 4.2 / 4.3 không đổi, xanh). Có `normal` → không `h-screen`, không dòng "AI Video Factory", không câu mật khẩu tạm; ô "Mật khẩu hiện tại" (autoFocus) trước hai ô cũ; kiểm ở app (rỗng → "Nhập mật khẩu hiện tại.", < 8, không khớp) không gọi lệnh; `INVALID_CURRENT_PASSWORD` và `fields[currentPassword]` tại ô hiện tại, `fields[newPassword]` tại ô mới, còn lại `loginErrorMessage`; [Quay lại] `variant="outline"`, tắt khi bận.
- `App.tsx`, `project-context.tsx`: `PageId` / `PAGES` thêm `account`; `TRANSLATOR_PAGES`, `OPEN_DURING_SETUP` thêm `account`; `pageNode` → `<AccountScreen />`; chân nav: nút "Tài khoản" (`CircleUserRound`, kiểu mục nav, `aria-current="page"` khi đang mở) trên `HealthDot`, chỉ khi `session > 0`; `#/account` khi chưa có phiên (chế độ trình duyệt) → trang Dịch video.
- `messages.ts`: `INVALID_CURRENT_PASSWORD` → "Mật khẩu hiện tại không đúng.". `vi.ts`: 24 câu mới đúng Design Notes (không trùng khóa; "Close", "Try again", "Loading…", "Username", "Amount", "Sign out", "Change password" dùng khóa có sẵn).
- `README.md` mục License gate: một đoạn (banner, Tài khoản, đổi mật khẩu thường) + lệnh `cargo test live_account`, "eight commands".

**Khác plan (nhỏ, ghi rõ):**
- Ngoài `session_request` thêm `session_get` (phần "200 + object + đọc") để `renewal_info` / `account` không lặp.
- Khung Gia hạn mở từ banner gắn với phiên lúc mở (`renewingIn === session`): đăng nhập lại thì khung đóng; trang tài khoản reset theo `key={session}`.
- `Thiết bị` không có `currentName` (chuỗi rỗng) thì chỉ hiện `used/max`; đơn có `durationUnit` lạ hiện `{n} {unit}`.
- Comment đầu `LicenseGate.test.tsx` đổi "six commands" → "its commands" (ngoài việc thêm 3 file vào quét `t("…")`); không đổi kỳ vọng nào.

**Test mới:**
- Rust: `tests/account.rs` (11: GET + Bearer + 2 header, đủ trường, JSON camelCase bỏ trường lạ, đủ 6 trạng thái, null / thiếu (`PENDING_PAYMENT`), 28 body hỏng + không phải JSON / rỗng / 204 → `INVALID_RESPONSE` giữ phiên, không token 0 request, Keychain đọc lỗi, mạng / timeout / quá cỡ / 503 / 500 / 403 / 404, 401 xóa + phát + heartbeat tắt + lần sau 0 request, 401 khi xóa Keychain lỗi, 401 của thế hệ cũ không đụng phiên), `tests/change_password_normal.rs` (9: body đúng 2 khóa + Bearer + header; 204 giữ store / Keychain / trạng thái / hẹn giờ heartbeat, heartbeat và check sau đó dùng cùng token; 2xx bất kỳ; 400 `INVALID_CURRENT_PASSWORD`; 400 `fields`; mạng / 502 / 409 / 429 / 400 không đọc được; không token; Keychain đọc lỗi; 401 xóa + phát + heartbeat tắt), `tests/live.rs` (+1, bỏ qua trừ khi `AVF_LICENSE_IT=1`), `lib.rs` (test đăng ký thêm 2 tên). `tests/renewal.rs`, `tests/change_password.rs` không sửa, xanh.
- Webview (65): `ExpiryBanner.test.tsx` (10: câu UX 4.3 giờ VN với `TZ=UTC`, "2 ngày" in đậm, nền cam, không `fixed`/`absolute`; `warn` false; `TRIAL`; offline; thiếu `daysLeft` / hạn hỏng; tiếng Anh; [×] qua nhiều heartbeat và đăng nhập lại cùng lần chạy, kho mới hiện lại; `warn` false → true; [Gia hạn ngay] mở / đóng khung, khung theo phiên), `AccountScreen.test.tsx` (25: thẻ UX 4.4, 5 dòng gia hạn, 3 nút; "—", ngày âm → 0; tiếng Anh; 9 ca màu + cam theo heartbeat + `expiryTone`; [Gia hạn] → khung, Esc giữ cùng phần tử `dl`; đổi mật khẩu sai → 7 ký tự → không khớp → đúng (2 lần gọi lệnh, toast, không tải lại); [Quay lại]; [Đăng xuất] bận / lỗi không hiện / phiên mới tải lại; `NETWORK` / `INVALID_RESPONSE` + [Thử lại], lỗi server, 401, `NOT_LOGGED_IN` → `license_gate`), `ChangePasswordScreen.test.tsx` (13: chế độ thường đủ ô / autocomplete / focus / không phần của màn hình bắt buộc, kiểm ở app không gọi lệnh, body + nút bận, sai mật khẩu hiện tại, `fields`, 4 lỗi khác, 401, `NOT_LOGGED_IN`, tiếng Anh; chế độ bắt buộc không đổi; mật khẩu không ra console / localStorage), `RenewalDialog.test.tsx` (8: bảng giá, QR, Ngân hàng, STK, Chủ TK, Số tiền, "GH KH000123", người hỗ trợ; focus vào / trả về, Esc, [×], trang dưới giữ nguyên; lỗi + `/meta`; không `/meta`; 401; `NOT_LOGGED_IN`; tiếng Anh), `App.license.test.tsx` (9: `App` thật với `./lib/hooks` và các trang mock, gate thật ở root riêng: banner là phần tử đầu cột nội dung trước `main`, không tổ tiên `fixed`; `warn` false / `TRIAL`; [×] qua heartbeat; [Gia hạn ngay] / [Gia hạn] → khung trong `#root`, Esc / [×] giữ nguyên bản nháp và thẻ, focus trả về; "Tài khoản" ở chân nav trước `HealthDot`, `aria-current`, `#/account`; chế độ trình duyệt không có mục / banner, `#/account` → Dịch video, 0 lệnh; [Đăng xuất] → lớp phủ Đăng nhập, `#root` `inert`, đăng nhập lại → `license_account` lần 2; offline `NETWORK` → câu mạng, không `inert` / `aria-hidden`, chuyển trang được). Quét `t("…")` của `LicenseGate.test.tsx` thêm `AccountScreen.tsx`, `ExpiryBanner.tsx`, `RenewalDialog.tsx`.

**Kiểm thử (2026-12-13):**
- `cargo test` (src-tauri): 154 passed (133 trước + 21 mới), live bỏ qua. `cargo clippy --all-targets -- -D warnings`: thoát 0, chỉ 2 dòng `cargo:warning` cố ý (thiếu khóa dev).
- `pnpm --filter desktop typecheck`: sạch. `TZ=UTC pnpm --filter desktop test`: 228 passed / 1 skipped (163 trước + 65 mới). Thư mục `license-gate` + `App.license.test.tsx` với `TZ=America/Los_Angeles` và không đặt `TZ`: 159 passed mỗi lần.
- `scripts/test_all.sh`: thoát 0 — ruff sạch; pytest 372 passed / 7 skipped (lần này hai test môi trường của `tests/test_setup.py` cũng xanh); vitest 228 / 1 skipped; `cargo test` 154. `apps/desktop/src/player/__fixtures__/spec_sample.json` bị pytest ghi lại đã hoàn lại bằng `git checkout`.
- license-system worktree: `pnpm lint` (eslint + prettier), `pnpm typecheck` xanh; `pnpm test`: shared 595, reference-ts 132, api 1106 + 107 (TZ VN), admin 434. Không có endpoint mới nên không chạy e2e.
- `git grep --untracked -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\["` trong `apps/desktop`: không có kết quả; không có `.env` / khóa / binary mới.

**Kiểm tra đột biến** (script trong scratchpad: thay tạm một đoạn, chạy test, ghi lại nội dung gốc, so SHA-256 từng file và cả 29 file của diff: giống hệt):
- `account` bỏ nhánh 401 (`session_request` bỏ qua 401 khi `path == /account`) → 2 đỏ (`account::a_401_ends_the_session_…`, `account::a_401_still_asks_to_sign_in_…`).
- `change_password_normal` không gửi `currentPassword` → 1 đỏ (`sends_the_current_and_the_new_password_with_the_session`).
- Banner bỏ qua cờ đã đóng → 2 đỏ (`ExpiryBanner.test.tsx` và `App.license.test.tsx`, TCCN 2).
- Màu cam theo `daysLeft ≤ 2` thay vì `warn` → 2 đỏ (`expiryTone: the rules in order`, `orange follows warn of the newest open state`).
- Chế độ bắt buộc hiện ô mật khẩu hiện tại → 2 đỏ (`ChangePasswordScreen.test.tsx` "forced mode unchanged", `LicenseGate.test.tsx` "has only the new password and its repetition…" của 4.2).

**Kiểm tra với API thật: đã chạy, xanh.** Lúc đầu `postgres-test` đã chết ("No space left on device" trên tmpfs lúc 16:06 UTC, khi đang chạy lệnh chèn `UsageDaily` hàng loạt, có vẻ là load test thống kê của phiên khác); không khởi động lại Docker hay container; vài phút sau container đã được người khác chạy lại (healthy, `license_test_w2` có sẵn, rỗng, không ai kết nối). Script `/private/tmp/claude-501/s/848949623874/scratchpad/live44/run-live.sh` (scratchpad của phiên, có thể bị dọn): `prisma migrate deploy` lên `license_test_w2`; `cli generate-keys --kid k1 --out` vào scratchpad; `cli seed-admin` (`smokeadmin`, mật khẩu ngẫu nhiên trong scratchpad); `apps/api/dist` của license-system worktree chạy cổng 3946 (`node dist/main.js`, env trên dòng lệnh, `LOG_LEVEL=warn`, không `.env`); rồi `AVF_LICENSE_IT=1 … cargo test live_account` và `… cargo test live_renewal`; api dừng bằng `trap` (cổng 3946 không còn tiến trình, không còn kết nối DB).
- `live_account_and_password_change_against_the_license_api`: khách dùng thử `KH000001` → `account` khớp `GET /admin/customers/:id` (tên, mã, username, gói, ngày kích hoạt đầu, hạn `2026-12-16T16:59:59.000Z`, còn 3 ngày, `TRIAL`, thiết bị 1/2 "MacBook của Lan", chưa có lần gia hạn, người hỗ trợ "Quản trị viên" không SĐT / Zalo) → mật khẩu hiện tại sai → `INVALID_CURRENT_PASSWORD` 400 → đúng → cùng token, `gate()` vẫn `open` → đăng xuất → mật khẩu cũ `INVALID_CREDENTIALS`, mật khẩu mới đăng nhập `open`. Trạng thái phát: `open` (đăng nhập), `open` (gate sau khi đổi), `loginRequired` (đăng xuất): đổi mật khẩu không phát gì.
- `live_renewal_info_and_logout_against_the_license_api` của 4.5 (lần đầu chạy): `KH000002`, 0 gói đang bán, `GH KH000002`, chưa cấu hình ngân hàng (không `bank`, không QR), người hỗ trợ "Quản trị viên" → đăng xuất → store rỗng, token cũ bị từ chối `SESSION_REVOKED`.
- Log api: một dòng warn `client_request_rejected SESSION_REVOKED` (đúng kịch bản 4.5, `authorization` bị che) và cảnh báo deprecation của `pg`; không có mật khẩu.
- Chạy lại: script trên (hoặc làm lại đúng các bước đó; cần `postgres-test` cổng 5433 và DB `license_test_w2`; khóa và mật khẩu admin nằm trong cùng thư mục scratchpad).

**Câu hỏi đang chờ (Design Notes, không đổi):** `CLOCK_TAMPERED` sau khi máy ngủ chỉ ảnh hưởng `noConnection` (banner / tài khoản chỉ hiện khi `open`); `backend-ready` (`backend.rs`) không đổi, story không mở thêm đường tới engine.

**Chưa làm / rủi ro:**
- Chưa commit (src_code lẫn plan); chưa review.
- Chưa chạy app thật (`scripts/dev_desktop.sh`): kiểm thử thủ công ở Verification (đặt hạn còn 2 ngày trên web admin, banner, [×], mở lại app; [Gia hạn ngay] về đúng trang; đối chiếu Tài khoản với web admin; đổi mật khẩu rồi đăng nhập lại).
- Kiểm tra API thật chỉ có khách dùng thử: chưa có gói, lần gia hạn, SĐT / Zalo người hỗ trợ, ngân hàng / QR thật (các nhánh này có test đơn vị với dữ liệu mẫu).
- `StrictMode` (chỉ bản dev) gọi `license_account` hai lần khi mở trang tài khoản, như renewal-info của 4.5.
- Sau khi đăng xuất, mục "Tài khoản" vẫn còn trong nav dưới lớp phủ Đăng nhập (`session > 0`); bị `inert` chặn, đăng nhập lại thì tải lại.
- DB `license_test_w2` giờ có migration, admin `smokeadmin` và 2 khách thử của lần chạy này.

**Kiểm lại của bước Verify (2026-12-13, phiên điều phối):** diff từ `d4baecd` (18 file sửa, 11 file mới, 3534 dòng) đã đọc. `cargo test` 154 passed; `cargo clippy --all-targets -- -D warnings` thoát 0 (2 dòng `cargo:warning` cố ý); `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 228 passed / 1 skipped; `license-gate` + `App.license.test.tsx` với `TZ=America/Los_Angeles` 159 passed; `scripts/test_all.sh` thoát 0 (ruff sạch, pytest 372 passed / 7 skipped, vitest 228, cargo 154), `spec_sample.json` hoàn lại; grep khóa bí mật: không có. license-system: `pnpm lint`, `pnpm typecheck` xanh; `pnpm test`: shared 595, reference-ts 132, api 1106 xanh, admin lần đầu 13 test hết giờ 5 s (`TestTimeoutError`, load average máy ~39 do phiên khác; license-system không có file nào sửa ngoài plan), chạy lại riêng còn 2 test hết giờ khác, chạy với `--testTimeout=20000`: 434 passed. Matrix audit: mọi hàng có test chạy và xanh (banner / đóng: `ExpiryBanner.test.tsx`, `App.license.test.tsx`; Gia hạn + lỗi + `/meta`: `RenewalDialog.test.tsx`; Tài khoản + "—" + ngày âm: `AccountScreen.test.tsx`; tải lỗi: `AccountScreen.test.tsx` `NETWORK` / `INVALID_RESPONSE` + Rust `network_and_server_failures_…` (5xx không body → `NETWORK`; 5xx có body lỗi đọc được hiện câu của server, như quy ước 4.2), 401 / `NOT_LOGGED_IN`; đổi mật khẩu: `ChangePasswordScreen.test.tsx`, `AccountScreen.test.tsx`, Rust `change_password_normal.rs`; đăng xuất: `App.license.test.tsx`, `AccountScreen.test.tsx`).

**Sửa sau review (2026-12-13, phiên điều phối tự áp vì lệnh tiếp tục subagent không chạy đồng bộ được, như 4.5):**
- `RenewalDialog.tsx`: khung `aria-modal` nay giữ focus cho bàn phím: Tab ở điều khiển cuối về điều khiển đầu, Shift+Tab ở điều khiển đầu (hoặc ở chính khung, lúc vừa mở) về điều khiển cuối; giữa chừng để trình duyệt tự chuyển. Trước đó Shift+Tab từ [×] tới [Đăng xuất] bị nền mờ che (trang tài khoản), Tab qua hết khung vào trang bên dưới (banner), và Esc không còn đóng được khi focus đã ra ngoài. Test mới `RenewalDialog.test.tsx` "keeps Tab and Shift+Tab inside the dialog…". Đột biến: bỏ nhánh Tab → test mới đỏ; hoàn lại, SHA-256 giống hệt.
- Chạy lại: `RenewalDialog.test.tsx` 9 passed; `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 229 passed / 1 skipped; `license-gate` + `App.license.test.tsx` với `TZ=America/Los_Angeles` 160 passed; `cargo test` 154 passed; `cargo clippy --all-targets -- -D warnings` thoát 0; `scripts/test_all.sh` thoát 0 (ruff sạch, pytest 372 passed / 7 skipped, vitest 229, cargo 154), `spec_sample.json` hoàn lại; grep khóa bí mật: không có.
- Note cho Story 4.6 (`tickets.py note`): `useLicense()` / `license-store.ts` mang trạng thái `open` mới nhất (kể cả `update`, `announcements`) tới app chính; vị trí banner; mẫu khung modal.

## Plan Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 1, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` `RenewalDialog.tsx` có `aria-modal` nhưng không giữ focus: Shift+Tab từ [×] tới [Đăng xuất] đang bị nền mờ che (khung nằm sau hàng nút trong `AccountScreen.tsx`), Tab qua hết khung mở từ banner vào trang bên dưới (khung đứng trước `header` / `main`), rồi Esc không đóng được nữa — đã xác minh theo thứ tự DOM; không test nào bấm Tab. Đã sửa: Tab / Shift+Tab vòng trong các điều khiển của khung; test mới, đột biến làm đỏ.
  - `[low]` `[reject]` [Đăng xuất] trên màn hình tài khoản và `afterSessionEnded` chỉ dựa vào sự kiện `license-state`; khi kênh sự kiện hỏng, lõi đã xóa phiên (engine bị từ chối) mà app chính vẫn hiện, khác dự phòng `current === from` của `LicenseGate.logout` (4.5) — đúng là không có đường dự phòng, nhưng chỉ xảy ra khi `listen` của IPC hỏng trong lúc `invoke` vẫn chạy (cùng loại phát hiện đã bị loại ở lượt review 4.3), lõi luôn phát `loginRequired` khi đăng xuất và khi gate không có token; sửa phải thêm đường mới từ app chính tới gate (callback đăng ký trong kho), không phải sửa trực tiếp.
  - `[false]` `[reject]` Hàng "Tải lỗi" của I/O Matrix ghi "5xx → câu lỗi mạng" mà 5xx có body lỗi đọc được hiện câu của server — Always của cùng intent-contract định nghĩa "mất mạng / 5xx không body → `NETWORK`; lỗi khác → `http_error`" và Design Notes "lỗi → `loginErrorMessage(error)` (mạng → câu mạng)"; code đúng như vậy (503 không body → `NETWORK` → câu mạng, test Rust và webview), 500 có `{error}` hiện câu tiếng Việt của server như quy ước 4.2 / 4.5; không có sai lệch so với plan.

## Design Notes

**Lõi Rust:**
```rust
pub struct AccountDevicesView { used: i64, max: i64, current_name: String }
pub struct RenewalItemView { paid_at: String, plan_name: Option<String>, duration_value: i64, duration_unit: String, amount: i64, new_expires_at: Option<String> }
pub struct AccountView { full_name: String, code: String, username: String, plan_name: Option<String>, first_activated_at: Option<String>,
    expires_at: Option<String>, days_left: Option<i64>, status: String, devices: AccountDevicesView, renewals: Vec<RenewalItemView>, support: SupportView }
impl LicenseClient { pub fn account(&self) -> Result<AccountView, ClientError>; pub fn change_password_normal(&self, current: &str, new: &str) -> Result<(), ClientError>; }
```
- serde `rename_all = "camelCase"`; `account_of` đọc từ `Value` như `renewal_info_of`: số nguyên JSON (`as_i64`), `status` ∈ `ACTIVE|TRIAL|EXPIRED|PENDING_PAYMENT|LOCKED|DELETED`, trường nullable theo `ClientAccount`; sai → `INVALID_RESPONSE`. `account`: 200 + object hợp lệ; `change_password_normal`: body đúng `{ "currentPassword", "newPassword" }`, 2xx → `Ok(())`.
- Gộp, không lặp: tách phần chung của `renewal_info` (thế hệ, token, fingerprint, gửi, mạng, 401 → `end_session_after_401`, `http_error`) thành một helper riêng (ví dụ `session_request(method, path, body) -> Result<(u16, Option<Value>), ClientError>` trả phản hồi 2xx), dùng cho cả ba; `renewal_info` giữ đúng hành vi (test 4.5 xanh không sửa). `change_password` bắt buộc giữ nguyên.
- Lệnh: `license_account() → AccountView`, `license_change_password_normal({ currentPassword, newPassword }) → ()` (không chạy gate sau đó).

**Webview:**
- `license-store.ts`: `publishLicense(open | null)` (`session` +1 khi chuyển từ null sang `open`), `useLicense() → { open, session, bannerDismissed }` (`useSyncExternalStore`), `dismissExpiryBanner()`, `resetLicenseStore()` (test). `LicenseGate`: `Screen` `open` mang `state`; `useEffect` theo `screen` → `publishLicense(screen.kind === "open" ? screen.state : null)`.
- `ExpiryBanner` (trong `App.tsx`, phần tử đầu của cột nội dung): hiện khi `open?.warn && !bannerDismissed` và có `daysLeft`, `vnDateTime(expiresAt)`; câu = `t("⚠ The account has {days} left (expires {date}).", { date })` tách ở `{days}`, chèn `<strong>{t("{n} days", { n })}</strong>`. Nền cam (`border-b border-orange-500/40 bg-orange-500/15`), [Gia hạn ngay] (`size="sm"`) mở `RenewalDialog`, [×] `aria-label` "Đóng" → `dismissExpiryBanner()`.
- `RenewalDialog({ onClose })`: `role="dialog" aria-modal` `aria-labelledby` tiêu đề "Gia hạn tài khoản", `fixed inset-0 z-40` (toast z-50 vẫn trên), focus vào khung, Esc / [×] đóng, trả focus về nút đã mở. Dữ liệu qua `useRenewalInfo(0, onSessionEnded)`; hiện `PriceTable`, `PaymentBlock`, `SupportContact`; lỗi như 4.5 (câu mạng + liên hệ `/meta`).
- `useRenewalInfo(loads, onSessionEnded)` trong `RenewalBlocks.tsx`: chuyển nguyên effect của `AccountBlockedScreen` (một lần tải mỗi `loads`, bỏ kết quả cũ, giữ `meta` cũ khi lỗi lại, callback qua ref). Gộp vì khung Gia hạn cần đúng hành vi đó.
- Phiên hết ở phía app chính (`AccountScreen`, `RenewalDialog`, chế độ thường): mã 401 thì lõi đã phát `loginRequired` (lớp phủ Đăng nhập), không làm gì thêm; `NOT_LOGGED_IN` (lõi không phát) → `void licenseGate()` để gate tự về Đăng nhập. Một hàm dùng chung trong `messages.ts` hoặc `commands.ts`.
- `AccountScreen`: `PageHeader` "Thông tin tài khoản"; tải `licenseAccount()` khi mount, khi `session` đổi và khi [Thử lại]; đang tải "Đang tải…"; lỗi → `loginErrorMessage(error)` (mạng → câu mạng) + [Thử lại]. Thẻ `dl`: Họ tên, Mã khách, Tên đăng nhập, Gói, Kích hoạt từ, Hết hạn (`data-tone` + màu), Còn lại `t("{n} days")` (`max(0, n)`), Thiết bị `{used}/{max} ({currentName})`; `SupportContact`. Bảng "Gia hạn gần đây": Ngày thu tiền, Gói (`planName` hoặc `{n} ngày|tháng|năm`), Số tiền; rỗng → "Chưa có lần gia hạn nào.". Ba nút luôn hiện (cả khi lỗi). [Đổi mật khẩu] → `ChangePasswordScreen normal={{ onBack, onDone }}` thay thẻ trong trang; `onDone` → về thẻ + `useToast().success("Đã đổi mật khẩu.")`. [Đăng xuất] → `licenseLogout().catch(() => {})`, nút bận. Hàm thuần `expiryTone(status, daysLeft, warn)` → `red|grey|orange|blue|yellow|green`.
- `ChangePasswordScreen`: prop tùy chọn `normal`; không có → nguyên hành vi bắt buộc. Có → không `h-screen`, không dòng "AI Video Factory", không câu mật khẩu tạm; ô "Mật khẩu hiện tại" (autoFocus) trước hai ô cũ; kiểm ở app: rỗng → "Nhập mật khẩu hiện tại.", < 8, không khớp; gọi `licenseChangePasswordNormal`; `INVALID_CURRENT_PASSWORD` và `fields[currentPassword]` tại ô hiện tại, `fields[newPassword]` tại ô mới, còn lại `loginErrorMessage`; [Quay lại] (`variant="outline"`, tắt khi bận).
- `App.tsx`: `PageId` + `PAGES` thêm `"account"`; thêm vào `TRANSLATOR_PAGES`, `OPEN_DURING_SETUP`; `pageNode` `account` → `<AccountScreen />`; chân nav: nút "Tài khoản" (icon `CircleUserRound`, kiểu như mục nav, sáng khi `page === "account"`) trên `HealthDot`, chỉ khi `session > 0`.
- `messages.ts`: `INVALID_CURRENT_PASSWORD` → "Mật khẩu hiện tại không đúng.".
- Câu mới (khóa Anh → `vi.ts`, không trùng khóa sẵn có khác nghĩa): "⚠ The account has {days} left (expires {date})." → "⚠ Tài khoản còn {days} (hết hạn {date}).", "{n} days" → "{n} ngày", "{n} months" → "{n} tháng", "{n} years" → "{n} năm", "Renew now" → "Gia hạn ngay", "Renew" → "Gia hạn", "Renew the account" → "Gia hạn tài khoản", "Account" → "Tài khoản", "Account information" → "Thông tin tài khoản", "Full name" → "Họ tên", "Customer code" → "Mã khách", "Plan" → "Gói", "Active since" → "Kích hoạt từ", "Expires" → "Hết hạn", "Time left" → "Còn lại", "Devices" → "Thiết bị", "Recent renewals" → "Gia hạn gần đây", "Paid on" → "Ngày thu tiền", "No renewal yet." → "Chưa có lần gia hạn nào.", "Current password" → "Mật khẩu hiện tại", "Enter the current password." → "Nhập mật khẩu hiện tại.", "The current password is wrong." → "Mật khẩu hiện tại không đúng.", "Back" → "Quay lại", "Password changed." → "Đã đổi mật khẩu.".

**Test:** Rust `account.rs`: `GET {API_URL}/account` + Bearer + 2 header; đủ trường → JSON camelCase; null (`PENDING_PAYMENT`: `expiresAt`/`daysLeft`/`firstActivatedAt`/`planName` null, renewal `planName`/`newExpiresAt` null, `phone`/`zalo` null); body hỏng (thiếu trường, số thực, chuỗi số, `status` lạ / `UPDATE_REQUIRED`) → `INVALID_RESPONSE` giữ phiên; không token 0 request; Keychain lỗi; mạng / 5xx; 403 → mã server; 401 xóa + phát + heartbeat tắt; 401 thế hệ cũ không đụng phiên. `change_password_normal.rs`: body + Bearer; 204 → store, trạng thái phát, hẹn giờ không đổi, `gate()` sau đó dùng cùng token; 400 `INVALID_CURRENT_PASSWORD`; 400 `fields`; 409; mạng; không token; 401. Webview: mỗi AC một hoặc nhiều test; banner với `TZ=UTC`.

**Câu hỏi đang chờ (không quyết ở đây):** `CLOCK_TAMPERED` sau khi máy ngủ chỉ ảnh hưởng `noConnection` (banner / tài khoản chỉ hiện khi `open`); `backend-ready` (`backend.rs`) không đổi, story không mở thêm đường tới engine. Ghi lại ở Implementation Notes.

## Verification

**Commands:**
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test` -- expected: xanh (live bỏ qua).
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo clippy --all-targets -- -D warnings` -- expected: thoát 0 (ngoài 2 dòng `cargo:warning` cố ý thiếu khóa dev).
- `cd SRC && pnpm --filter desktop typecheck && TZ=UTC pnpm --filter desktop test` -- expected: xanh, test cũ không đỏ (chạy thêm thư mục `license-gate` với `TZ=America/Los_Angeles`).
- `cd SRC && scripts/test_all.sh` -- expected: ruff sạch; pytest chỉ đỏ 2 test môi trường có sẵn của `tests/test_setup.py` (báo, không sửa; script dừng ở pytest thì chạy tay các bước sau); hoàn lại `apps/desktop/src/player/__fixtures__/spec_sample.json` nếu pytest ghi lại.
- Ở license-system worktree: `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (không có endpoint mới, không chạy e2e).
- `git -C SRC grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop` -- expected: không có kết quả.

**Manual checks (if no CLI):**
- Người dùng (không chặn build): `scripts/dev_desktop.sh` với API dev; đặt hạn còn 2 ngày trên web admin (Story 2.11), xem banner, bấm [×], đóng rồi mở lại app (banner hiện lại); [Gia hạn ngay] mở khung, đóng về đúng trang; mở Tài khoản đối chiếu với web admin; đổi mật khẩu rồi đăng xuất, đăng nhập lại bằng mật khẩu mới; ghi kết quả.

## Auto Run Result

Status: built

- **Tóm tắt:** App "AI Video Factory" (repo src_code, worktree `src_code-license`, nhánh `license/epic-4-client-integration`) có: banner cam ở đầu cột nội dung "⚠ Tài khoản còn **2 ngày** (hết hạn 05/12/2026)." khi trạng thái `open` mới nhất có `warn` (`ACTIVE` lẫn `TRIAL`, giờ VN bất kể múi giờ máy), [×] ẩn tới hết lần chạy (chỉ trong bộ nhớ), heartbeat bật `warn` thì hiện; [Gia hạn ngay] / [Gia hạn] mở khung "Gia hạn tài khoản" với bảng giá, khối thanh toán, người hỗ trợ của 4.5 (Open question (a)), đóng bằng [×] / Esc về đúng trang cũ; mục "Tài khoản" ở chân thanh điều hướng (Open question (a), chỉ khi gate đã mở app) mở "Thông tin tài khoản" từ `GET /account` (Họ tên, Mã khách, Tên đăng nhập, Gói, Kích hoạt từ, Hết hạn tô màu theo UX 1 với cam theo `warn`, Còn lại, Thiết bị, Người hỗ trợ, 5 lần gia hạn) với [Gia hạn] [Đổi mật khẩu] [Đăng xuất]; đổi mật khẩu chế độ thường (mật khẩu hiện tại, ≥ 8 ký tự, nhập lại; phiên giữ nguyên) trong khi chế độ bắt buộc của 4.2 không đổi; offline thì câu lỗi mạng thay dữ liệu. Lõi Rust (phương án (b)): `account()`, `change_password_normal()` qua helper chung `session_request` / `session_get` (cũng dùng cho `renewal_info`), lệnh `license_account`, `license_change_password_normal`.
- **File thay đổi (src_code, commit ở dòng Commit bên dưới):**
  - `apps/desktop/src-tauri/src/license_gate/client.rs` — `account`, `change_password_normal`, `session_request`, `session_get`, `account_of`; `types.rs` — `AccountView` và kiểu con, `ACCOUNT_STATUSES`; `commands.rs`, `lib.rs`, `mod.rs` — hai lệnh mới, đăng ký cả hai bản build, doc.
  - `apps/desktop/src-tauri/src/license_gate/tests/account.rs`, `change_password_normal.rs` (mới), `mod.rs`, `live.rs` (kịch bản API thật 4.4).
  - `apps/desktop/src/license-gate/license-store.ts`, `ExpiryBanner.tsx`, `RenewalDialog.tsx`, `AccountScreen.tsx` (mới); `LicenseGate.tsx` (ghi kho), `ChangePasswordScreen.tsx` (chế độ thường), `RenewalBlocks.tsx` (hook `useRenewalInfo`), `AccountBlockedScreen.tsx` (dùng hook), `commands.ts`, `messages.ts`; `src/App.tsx` (banner, mục Tài khoản, trang `account`), `src/lib/project-context.tsx`, `src/i18n/vi.ts` (24 câu).
  - Test: `ExpiryBanner.test.tsx`, `AccountScreen.test.tsx`, `ChangePasswordScreen.test.tsx`, `RenewalDialog.test.tsx`, `src/App.license.test.tsx` (mới); `LicenseGate.test.tsx` (quét thêm 3 file).
  - `README.md` (mục License gate).
  - license-system: plan này và một note cho Story 4.6 (`tickets.py note`).
- **Commit:** src_code (worktree `src_code-license`, nhánh `license/epic-4-client-integration`, không push) `06551b4dfa2dea4227c15c1f6dae9f6f4a77e2b9`; license-system: commit chứa plan này và note của Story 4.6 trên nhánh `epic-4-client-integration`.
- **Thư viện thêm:** không.
- **Review (quick, 3 phát hiện):** patch 1 (`medium`: khung Gia hạn giữ focus cho Tab / Shift+Tab). Defer 0. Reject 2: `low` dự phòng khi kênh sự kiện `license-state` hỏng (hiếm, cùng loại đã loại ở 4.3, sửa phải thêm đường mới); `false` hàng "5xx" của I/O Matrix (Always của plan chỉ đổi 5xx không body thành `NETWORK`, code đúng).
- **Đề xuất review tiếp:** `false` — lượt đầu patch high 0, medium 1, low 0 (dưới ngưỡng: không `high`, chưa tới hai `medium`); bản sửa có test và đột biến làm đỏ.
- **Kiểm tra:** `cargo test` 154 passed (live bỏ qua); `cargo clippy --all-targets -- -D warnings` thoát 0 (2 dòng `cargo:warning` cố ý thiếu khóa dev); `pnpm --filter desktop typecheck` sạch; `TZ=UTC pnpm --filter desktop test` 229 passed / 1 skipped (xanh với `TZ=America/Los_Angeles` và không đặt `TZ`); `scripts/test_all.sh` thoát 0 (ruff sạch, pytest 372 passed / 7 skipped — lần này hai test môi trường của `tests/test_setup.py` cũng xanh); license-system `pnpm lint && pnpm typecheck` xanh, `pnpm test`: shared 595, reference-ts 132, api 1106 + 107 TZ VN xanh, admin 434 passed khi chạy với `--testTimeout=20000` (chạy thường bị hết giờ 5 s ở vài test khác nhau mỗi lần do máy tải ~39 bởi phiên khác; không file nào của license-system bị sửa ngoài plan / note; không endpoint mới nên không chạy e2e); grep khóa bí mật: không có. Kiểm tra với API thật **đã chạy, xanh** (Docker chạy lại; DB `license_test_w2`, api cổng 3946 đã dừng): `live_account_and_password_change_…` và `live_renewal_info_and_logout_…` của 4.5 (lần đầu chạy). Đột biến: 5 của lượt build + 1 của lượt sửa đều bị test bắt.
- **Rủi ro còn lại / để người dùng:** chưa chạy app thật (`scripts/dev_desktop.sh`): đặt hạn còn 2 ngày trên web admin, xem banner, [×], mở lại app; [Gia hạn ngay] về đúng trang; đối chiếu Tài khoản với web admin; đổi mật khẩu rồi đăng nhập lại. Kiểm tra API thật mới có khách dùng thử (chưa có gói, lần gia hạn, SĐT / Zalo người hỗ trợ, ngân hàng / QR thật). Mục "Tài khoản" còn trong nav dưới lớp phủ Đăng nhập sau khi đăng xuất (bị `inert` chặn). DB `license_test_w2` giữ migration, admin `smokeadmin`, 2 khách thử. Hai câu hỏi chờ Winston / PO không đổi: `CLOCK_TAMPERED` sau khi máy ngủ (chỉ ảnh hưởng `noConnection`, banner / tài khoản chỉ hiện khi `open`) và `backend-ready` mang token engine (deferred của 4.3; story không mở thêm đường tới engine).
