---
title: 'Story 4.6: Bắt buộc cập nhật và hộp thông báo'
type: feature
ticket: '6'
created: '2026-12-13'
status: built
baseline_revision: '06551b4dfa2dea4227c15c1f6dae9f6f4a77e2b9'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-bat-buoc-cap-nhat-va-hop-thong-bao.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Trong app "AI Video Factory" (repo src_code), `UPDATE_REQUIRED` chỉ hiện `BlockedScreen` tạm của Story 4.3 (một câu, không nút, có thể thoáng thiếu phiên bản hiện tại lúc mở app); `update.available` và `announcements` của envelope đã tới webview (`OpenLicenseState`) nhưng không ai hiện; src_code không có lệnh mở URL ngoài.

**Approach:** Lõi Rust (phương án (b) của 4.2): trạng thái `open` mang thêm `customerId` của payload; lệnh mới `license_open_download` mở link tải `https://` lấy từ trạng thái đã xác minh hiện hành của gate (không nhận gì từ webview) bằng trình duyệt mặc định. Webview: `UpdateRequiredScreen` thay `BlockedScreen` trong lớp phủ của gate; dòng gợi ý `UpdateHint` ngay sau `ExpiryBanner` trong `App.tsx`; hộp thông báo lần lượt (`AnnouncementDialogs`) trong `App.tsx`, id đã xem lưu `localStorage` theo `customerId`.

## Boundaries & Constraints

**Always:**
- Chuỗi qua `t()`, bản Việt đúng câu chữ UX 4.6, 4.7 và ticket (Design Notes); test license `setLang("vi")`. Màn hình cập nhật theo phương án (a) của Open question: câu UX 4.6 + dòng "Phiên bản tối thiểu: {min}".
- App không tự so phiên bản: màn hình cập nhật chỉ theo trạng thái `updateRequired` của lõi, dòng gợi ý chỉ theo `update.available` của trạng thái `open` mới nhất; thứ tự trạng thái do server quyết.
- Ghi chú phát hành và nội dung thông báo là văn bản thuần (`whitespace-pre-wrap`, phần tử văn bản React; không `dangerouslySetInnerHTML`, không markdown).
- Hộp thông báo, dòng gợi ý nằm trong cây React của `#root` (không portal): lớp phủ của gate (`#root` `inert`) chặn chúng như app chính. Dòng gợi ý trong dòng bố cục (không `fixed`/`absolute`), không che banner.
- Danh sách thông báo cần hiện chốt lúc vào app chính của một phiên (`session` của `license-store`); heartbeat sau đó không bật modal. Đã xem = bấm [Đã hiểu]; lưu id theo `customerId`, chỉ giữ id còn trong envelope của lần vào app đó. Lỗi `localStorage` không chặn app (bỏ qua, lần sau hiện lại).
- Màn hình cập nhật chỉ hiện khi đã có phiên bản app (kết quả lệnh `license_gate` / `license_login`); trước đó vẫn là splash.

**Never:**
- Không đổi định dạng envelope, logic gate / heartbeat / offline, CSP, capabilities (không thêm plugin opener), `backend.rs`, vòng đời engine, `apps/ai-engine`; không sửa code license-system (chỉ plan và note); không đổi chế độ trình duyệt (`isTauri()` sai).
- Không tự cập nhật trong app, không tải file trong app; không thêm nút bỏ qua / [Đăng xuất] / [Kiểm tra lại] vào màn hình cập nhật.
- Không dùng đồng hồ tính thời gian ngủ hay sửa `CLOCK_TAMPERED`, không sửa `backend-ready` (câu hỏi chờ Winston / PO).
- Không thêm thư viện; không commit khóa bí mật, `.env`, binary; không push; không đụng checkout `/Users/trantienlong/Projects/AI Video Factory/src_code`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Bắt buộc cập nhật | `updateRequired` `{latest "1.4.0", min "1.2.0", url https, notes "Dòng 1\nDòng 2"}`, app "1.1.9" | lớp phủ: "Đã có phiên bản mới 1.4.0. Phiên bản 1.1.9 không còn được hỗ trợ.", "Phiên bản tối thiểu: 1.2.0", ghi chú giữ xuống dòng, đúng một nút [Tải bản mới] → `license_open_download`; `onOpen` không chạy, `#root` `inert` | `notes` null → không khối ghi chú; `latest` null → dùng `min`; lệnh lỗi → "Không mở được link tải. Liên hệ người bán." |
| Sự kiện trước kết quả lệnh | `license-state` `updateRequired` tới khi `license_gate` chưa trả | vẫn "Đang kiểm tra bản quyền…", không câu thiếu phiên bản | – |
| Gợi ý cập nhật | `open`, `update.available` true, `latest` "1.4.0" | dưới banner (hoặc đầu cột nội dung): "Đã có phiên bản 1.4.0." [Tải về] [×] | [×] → ẩn hết lần chạy; kho mới → hiện lại; `available` false / `latest` null → không có; [Tải về] lỗi → toast câu lỗi trên |
| Lõi mở link | trạng thái hiện hành `updateRequired`, hoặc `open` có `available` | `url` bắt đầu `https://` (không phân biệt hoa thường), có host, không khoảng trắng / ký tự điều khiển, ≤ 2000 → mở bằng trình duyệt mặc định | `http://`, `file:`, `javascript:`, rỗng, null, `open` không `available`, trạng thái khác → `DOWNLOAD_LINK`, không chạy tiến trình nào |
| Thông báo | `open` customer c1: A (INFO, đã xem), B (WARNING), C (INFO) | modal B (cam) → [Đã hiểu] → C (xanh) → [Đã hiểu] → hết; lưu `[A,B,C]` cho c1; lần chạy mới không hiện gì | id đã lưu không còn trong envelope → bị bỏ khi lưu |
| Chỉ khi vào app | `expired` / `locked` / `updateRequired`, rồi `open` có A chưa xem | không modal khi chặn; modal A khi `open` (phiên mới) | heartbeat `open` thêm D giữa chừng → không modal D tới phiên sau |
| Hai khách, nội dung lạ | c1 đã xem X; c2 đăng nhập với X, Y (`<b>…</b><script>…</script>`) | c2 thấy X rồi Y; Y hiện nguyên văn, không phần tử `b`/`script` trong hộp, script không chạy | – |

</intent-contract>

## Code Map

`SRC` = `/Users/trantienlong/Projects/AI Video Factory/src_code-license` (worktree src_code, nhánh `license/epic-4-client-integration`, HEAD = `baseline_revision`). license-system worktree (HEAD `0c03081e1746a72255b542f9c73b6ce12921afe9`) chỉ đọc trừ plan và note. cargo cần `DEVELOPER_DIR=/Library/Developer/CommandLineTools`. Không đổi toolchain toàn cục, không push.

- license-system (chỉ đọc): `packages/shared/src/license-status.ts` (`LicenseUpdateInfo`: `required = min && app < min`, `available = latest && app < latest`, `url`/`notes` của bản mới nhất, có thể null; `LicenseAnnouncement` `{id,title,content,level}` theo `startsAt` tăng dần, có ở mọi trạng thái); `packages/shared/src/schemas/app-versions.ts` (server nhận link `http://` lẫn `https://`); `apps/admin/src/pages/announcements/announcement-preview.tsx` (khung xem trước: thanh tiêu đề màu theo mức — INFO `#1677ff`, WARNING `#fa8c16` — nhãn "Thông tin"/"Cảnh báo", tiêu đề, nội dung `pre-wrap`, [Đã hiểu]).
- `SRC/apps/desktop/src-tauri/src/license_gate/types.rs` -- `LicenseState::Open` (thêm `customer_id`), `UpdateInfo`, `Announcement`, `code::*`, `ClientError::local` (thêm `DOWNLOAD_LINK`).
- `.../license_gate/envelope.rs` -- `route` (~146) và `route_offline` (~128): hai chỗ duy nhất dựng `Open`; `Payload.customer_id` đã có.
- `.../license_gate/commands.rs` -- mẫu lệnh, `Gate`, doc "eight commands"; `gate.rs` `current()` (~163). `mod.rs` doc (đã nói "Story 4.6 adds the update screens").
- `SRC/apps/desktop/src-tauri/src/lib.rs` -- `reveal_path` (mẫu kiểm đầu vào + `/usr/bin/open`, nhánh Windows / Linux), doc dòng ~9–11, hai `generate_handler!`, test `license_commands_are_registered_in_both_builds`.
- `.../license_gate/tests/` -- `support.rs` (`Harness`, `payload`, `payload_at`, `json_reply`, `APP_VERSION`), `gate.rs`, `login.rs`, `vectors.rs` (mẫu), `mod.rs`, `live.rs` (kịch bản API thật, bỏ qua trừ khi `AVF_LICENSE_IT=1`; `config()` lấy `app_version` từ tauri.conf.json).
- `SRC/apps/desktop/src/license-gate/LicenseGate.tsx` -- `screenOf` (nhánh `default` → `blocked`), `appVersion`, `runGate`, `loggedIn`, lớp phủ; `BlockedScreen.tsx` (xóa); `messages.ts` `blockedMessage` (thay); `commands.ts` (`OpenLicenseState`, `call`); `license-store.ts` (`publishLicense`, `session`, `dismissExpiryBanner`, `resetLicenseStore`); `ExpiryBanner.tsx` (mẫu dòng trên cùng); `RenewalDialog.tsx` (mẫu modal: `role="dialog"`, `aria-modal`, `fixed inset-0 z-40`, focus); `CheckingScreen.tsx`.
- `SRC/apps/desktop/src/App.tsx` -- cột nội dung: `<ExpiryBanner />` là phần tử đầu; `src/lib/toast.tsx` (`useToast().error`); `src/components/ui` (`Button`).
- Test mẫu: `license-gate/LicenseGate.test.tsx` (mock `invoke`/`listen`, quét `t("…")` bằng import `?raw` ~5–20 — có `BlockedScreen.tsx`; afterEach kiểm `localStorage` chỉ có `avf.ui_language`; ca `updateRequired` ~243, ~483 kỳ vọng nút `[]`), `main.test.tsx` (~128), `App.license.test.tsx` (`desktop()`, `banner()` theo `#root strong`), `ExpiryBanner.test.tsx`; fixture `open` ở `App.license.test.tsx`, `ExpiryBanner.test.tsx`, `main.test.tsx`, `LicenseGate.test.tsx`, `AccountBlockedScreen.test.tsx`, `AccountScreen.test.tsx`. `src/i18n/vi.ts` mục license gate (~1166–1252; "Download" → "Tải về", "Close" → "Đóng" đã có).

## Tasks & Acceptance

**Execution:**
- [x] `SRC/apps/desktop/src-tauri/src/license_gate/types.rs`, `envelope.rs` -- `Open` thêm `customer_id: String` (JSON `customerId`) lấy từ payload ở `route` / `route_offline`; `code::DOWNLOAD_LINK` + câu của `ClientError::local` -- khóa lưu "đã xem" theo khách (TCCN 5).
- [x] `.../license_gate/update.rs` (mới), `mod.rs`, `commands.rs`, `SRC/apps/desktop/src-tauri/src/lib.rs` -- `download_link(&LicenseState) -> Option<String>`, `open_in_browser(url)`; lệnh `license_open_download` (Design Notes), đăng ký cả hai `generate_handler!`, doc "nine commands", test đăng ký thêm tên -- [Tải bản mới] / [Tải về] (TCCN 1, 2).
- [x] `.../license_gate/tests/update.rs` (mới), `tests/mod.rs`, test sẵn có cần `customerId` -- phủ hàng "Lõi mở link" của I/O Matrix; `Open` mang `customerId` (online, offline, JSON camelCase); gate với envelope `UPDATE_REQUIRED` (app `1.1.9` qua `ClientConfig`) giữ nguyên khối `update` (notes nhiều dòng) và `download_link(&client.current())` trả đúng link.
- [x] `SRC/apps/desktop/src/license-gate/commands.ts`, `messages.ts`, mới `UpdateRequiredScreen.tsx`, `UpdateHint.tsx`, `AnnouncementDialogs.tsx`, `announcements-seen.ts`; `license-store.ts`, `LicenseGate.tsx`, xóa `BlockedScreen.tsx`; `src/App.tsx`, `src/i18n/vi.ts` -- webview theo Design Notes.
- [x] `SRC/apps/desktop/src/license-gate/UpdateRequiredScreen.test.tsx`, `UpdateHint.test.tsx`, `AnnouncementDialogs.test.tsx` (mới), `src/App.license.test.tsx`, `LicenseGate.test.tsx`, `main.test.tsx` -- test cho từng Acceptance Criteria; sửa kỳ vọng `updateRequired` của 4.2 / 4.3 (nút `[]` → `["Tải bản mới"]`), import quét `t("…")` sang file mới; fixture `open` thêm `customerId`; test cũ khác không đổi kỳ vọng.
- [x] `SRC/README.md` mục License gate -- một đoạn: màn hình cập nhật, gợi ý, thông báo, `license_open_download`.
- [x] `SRC/apps/desktop` (các file vừa sửa: `update.rs`, `announcements-seen.ts`, `AnnouncementDialogs.tsx`, `LicenseGate.tsx`) -- kiểm tra đột biến (sửa tạm, hoàn lại, so SHA-256): `download_link` nhận `http://`; khóa "đã xem" không theo `customerId`; hộp thông báo theo `open` mới nhất thay vì chốt theo phiên; màn hình cập nhật hiện khi chưa có `appVersion`; nội dung thông báo dựng bằng `innerHTML`. Mỗi đột biến làm đỏ ≥ 1 test; ghi kết quả.
- [x] `.../license_gate/tests/live.rs` -- `live_update_and_announcements_against_the_license_api` (bỏ qua trừ khi `AVF_LICENSE_IT=1`, như 4.4): admin tạo bản 1.2.0, 1.4.0 (link `https://`, ghi chú nhiều dòng), đặt mới nhất 1.4.0 / tối thiểu 1.2.0, tạo khách dùng thử và một thông báo `WARNING` cho mọi khách → client app `1.1.9` đăng nhập: `updateRequired` đúng khối `update`, `download_link` = link; client app `1.3.0`: `open`, `available` true, `required` false, thông báo có mặt với nội dung giữ `\n` và `customerId` khớp admin API; cuối cùng khôi phục cấu hình `app` như trước (null/null) và xóa thông báo, hai phiên bản. Chạy thật với `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2` như plan 4.4 (`apps/api/dist` của license-system worktree trên cổng riêng, env trên dòng lệnh, khóa dev trong scratchpad, không `.env`, không seed lớn), dừng api khi xong; Docker không chạy thì ghi "chưa chạy".

**Acceptance Criteria:**
- Given app 1.1.9, gate trả `updateRequired` (min 1.2.0, latest 1.4.0, ghi chú nhiều dòng, link `https://…`), when mở app, then lớp phủ toàn cửa sổ có "Đã có phiên bản mới 1.4.0. Phiên bản 1.1.9 không còn được hỗ trợ.", "Phiên bản tối thiểu: 1.2.0", ghi chú với đúng các dòng, đúng một nút [Tải bản mới]; app chính không mở; bấm nút gọi `license_open_download` và lõi chỉ mở link `https://` của trạng thái hiện hành.
- Given app 1.3.0, `open` `ACTIVE` với `update.available` true, latest 1.4.0, when app chính mở, then ngay sau vị trí banner hạn (sau banner khi có) là "Đã có phiên bản 1.4.0." [Tải về] [×], app thao tác được (không `inert`); [×] ẩn qua các heartbeat của lần chạy; kho mới hiện lại; `available` false thì không có dòng này.
- Given `open` có A (đã xem từ trước), B (Cảnh báo), C (Thông tin), when vào app chính, then modal B (`data-level="WARNING"`, cam) với tiêu đề, nội dung giữ xuống dòng, [Đã hiểu]; bấm → modal C (xanh); bấm → hết; mở lại app (kho mới, cùng `localStorage`) không hiện A, B, C.
- Given trạng thái `expired`, `locked` hoặc `updateRequired`, when gate chạy, then không modal thông báo nào; when sau đó `open` mang thông báo chưa xem (phiên mới), then modal hiện; heartbeat `open` thêm thông báo mới giữa phiên không bật modal.
- Given khách 1 đã xem X trên máy, when khách 2 đăng nhập và `open` có X, Y (Y chứa `<b>` và `<script>`), then khách 2 thấy X rồi Y, Y hiện nguyên chuỗi, trong hộp không có phần tử `b` / `script`, script không chạy.

## Implementation Notes

**Nơi làm:** `SRC` (nhánh `license/epic-4-client-integration`, baseline `06551b4`), chưa commit, không push. license-system: chỉ plan này. Không thêm thư viện; không đổi envelope, CSP, capabilities, `backend.rs`, `apps/ai-engine`; checkout `src_code` gốc không đụng.

**Lõi Rust:**
- `types.rs`: `LicenseState::Open` thêm `customer_id` (sau `status`, JSON `customerId`); `code::DOWNLOAD_LINK`, câu `ClientError::local` "Could not open the download link.". `envelope.rs`: `route` / `route_offline` lấy `customer_id` của payload (hai chỗ duy nhất dựng `Open`).
- `update.rs` (mới): `download_link(&LicenseState)` (chỉ `updateRequired`, hoặc `open` khi `update.available`); `is_https_link` (`https://` ASCII không phân biệt hoa thường, host khác rỗng sau khi bỏ user info / cổng, IPv6 trong `[]`; không whitespace / ký tự điều khiển; ≤ 2000 ký tự); `browser_command` (macOS `/usr/bin/open <url>`, Windows `rundll32.exe url.dll,FileProtocolHandler <url>`, khác `xdg-open <url>`); `open_in_browser` (chờ exit status thành công); `open_download(state, opener)` (không có link thì opener không chạy; lỗi → `DOWNLOAD_LINK`).
- `commands.rs`: `license_open_download` không tham số: `gate.current()` → `open_download(&state, open_in_browser)` trên `spawn_blocking`; lỗi join → `DOWNLOAD_LINK`. `lib.rs`: doc, hai `generate_handler!`, test đăng ký thêm tên; `mod.rs` doc "nine commands".
- Quyết định nhỏ: tách `open_download(state, opener)` và `browser_command(url)` để test được "link bị từ chối thì không chạy tiến trình nào" và chương trình / tham số mà không mở trình duyệt thật. Không thêm plugin opener (lý do ở Design Notes).
- `tests/support.rs`: `Harness::with_version` (app 1.1.9 qua `ClientConfig`); `Harness::with` gọi lại nó. `tests/envelope.rs`: JSON `open` có thêm `customerId` (test sẵn có duy nhất cần sửa).

**Webview:**
- `commands.ts`: `OpenLicenseState.customerId`; `licenseOpenDownload()`. `messages.ts`: `blockedMessage` → `updateRequiredMessage(update, appVersion)` (`latest ?? min ?? ""`), `downloadLinkMessage()`.
- `LicenseGate.tsx`: `screenOf` `updateRequired` → `{ kind: "update", update }`; `appVersion === ""` → `CheckingScreen`, còn lại `UpdateRequiredScreen`. `BlockedScreen.tsx` xóa.
- `UpdateRequiredScreen.tsx`: "AI Video Factory", `h1` câu UX 4.6, "Phiên bản tối thiểu: {min}", khối "Ghi chú phát hành" (`whitespace-pre-wrap`, chỉ khi `notes` có chữ), một nút [Tải bản mới] (`loading`, chống bấm hai lần), lỗi → `role="alert"` "Không mở được link tải. Liên hệ người bán." (bấm lại thì xóa câu lỗi).
- `license-store.ts`: `updateHintDismissed`, `dismissUpdateHint()`. `UpdateHint.tsx` (ngay sau `<ExpiryBanner />`): `role="status"`, nền xanh nhạt, `text-xs`, "Đã có phiên bản {latest}." [Tải về] (nút chữ) [×] (`aria-label` "Đóng"), không `<strong>`; [Tải về] lỗi → `useToast().error`.
- `announcements-seen.ts`: khóa `avf.license.seenAnnouncements.<customerId>`, `readSeen` (JSON hỏng / lỗi → rỗng, chỉ lấy chuỗi), `markSeen` ghi `(seen ∩ currentIds) ∪ {id}` theo thứ tự envelope, mọi lỗi `localStorage` bị nuốt.
- `AnnouncementDialogs.tsx` (sau `UpdateHint` trong `App.tsx`): `session > 0` → `<AnnouncementQueue key={session} />`, chốt danh sách lúc mount; mỗi hộp `key={id}` (nút [Đã hiểu] `autoFocus` lại), `role="dialog"`, `aria-modal`, `aria-labelledby` tiêu đề, `aria-describedby` nội dung, `data-level`, thanh màu (INFO `bg-blue-600`, WARNING `bg-orange-500`, mức lạ như INFO) với nhãn "Thông tin" / "Cảnh báo", nội dung `whitespace-pre-wrap break-words`; Tab / Shift+Tab giữ trên nút; Esc và bấm nền không đóng.
- `vi.ts`: 8 câu mới đúng Design Notes (không trùng khóa sẵn có); dùng lại "Download" / "Close".

**Khác plan (nhỏ, ghi rõ):**
- `screenOf` giữ một nhánh `default` đóng kín: trạng thái lạ (không thể có theo type) → `noConnection INVALID_RESPONSE` thay vì `undefined` (nhánh `default` cũ cũng là màn hình chặn); test mới trong `LicenseGate.test.tsx`.
- Hộp thông báo có `tabIndex={-1}`: bấm vào nền mờ thì focus vào chính hộp (phím vẫn trong hộp, Tab về nút), như `RenewalDialog`.
- `tests/live.rs`: `config_of(app_version)`, `configured_client(config, …)`, `Admin.call` thêm `DELETE`, guard `RestoreUpdateSetup`.

**Test mới:**
- Rust (+10): `tests/update.rs` (9: link `https://` mở được kể cả `HTTPS://X/a`, cổng, IPv6, 2000 ký tự; 25 link bị từ chối gồm `http://`, `file:///`, `javascript:`, `data:`, `https://`, `https:///p`, user info / cổng không host, khoảng trắng, `\n`, `\t`, NUL, DEL, NBSP, rỗng, 2001 ký tự, `None`; `open` `available` false và 9 trạng thái khác → không; `open_download` chỉ gọi opener với link của trạng thái, 10 trạng thái / link bị từ chối không gọi, lỗi opener → `DOWNLOAD_LINK` với JSON đúng; `/usr/bin/open` chỉ nhận link; `customerId` online, offline (envelope đã lưu, mất mạng), JSON camelCase; đăng nhập `open` giữ `customerId` / thông báo có HTML nguyên văn / `download_link`; gate app 1.1.9 (`X-App-Version` 1.1.9) với `UPDATE_REQUIRED` giữ nguyên khối `update` (ghi chú nhiều dòng), không heartbeat, `download_link(&client.current())` đúng link; link theo trạng thái mới nhất (`http://` sau đó, `EXPIRED`, `ACTIVE` không cập nhật → không)), `tests/live.rs` (+1, bỏ qua trừ khi `AVF_LICENSE_IT=1`), `lib.rs` (thêm tên).
- Webview (+37): `UpdateRequiredScreen.test.tsx` (9: TCCN 1 đủ câu / dòng tối thiểu / ghi chú giữ xuống dòng / đúng một nút / `onOpen` không chạy / `#root` `inert`; nút gọi `license_open_download` không tham số, bận thì không gọi lần hai; lỗi → câu lỗi, bấm lại xóa; `notes` null / rỗng / khoảng trắng; `latest` null → `min`; ghi chú có `<b>`, `<script>`, markdown hiện nguyên văn; tiếng Anh; sự kiện `updateRequired` trước kết quả `license_gate` vẫn là splash; phiên bản từ kết quả đăng nhập; heartbeat `updateRequired` phủ app đang mở), `UpdateHint.test.tsx` (7), `AnnouncementDialogs.test.tsx` (12: TCCN 3 B cam → C xanh, lưu `[a,b,c]`, lần chạy mới không hiện; thứ tự server; chỉ giữ id còn trong envelope; Tab / Esc / bấm nền; tiếng Anh; mức lạ; TCCN 4 phiên và heartbeat; TCCN 5 hai khách + HTML / `<img onerror>` / `<script>` không dựng, không chạy; khóa theo khách, JSON hỏng, `getItem` / `setItem` ném lỗi vẫn đi tiếp), `App.license.test.tsx` (+8: dòng gợi ý ngay sau banner / là phần tử đầu cột khi không có banner, không tổ tiên `fixed`/`absolute`/`sticky`, không `inert`, app thao tác được, [×] qua heartbeat, lần chạy mới hiện lại, `available` false; thông báo với gate thật trong `#root` kèm banner; `expired` / `locked` / `updateRequired` không modal, mở app → modal, heartbeat thêm D không bật, lớp phủ rồi mở lại → D; khách 2 với X, Y), `LicenseGate.test.tsx` (+1 trạng thái lạ). Sửa kỳ vọng `updateRequired` của 4.2 / 4.3 (`[]` → `["Tải bản mới"]`, 2 chỗ), quét `t("…")` bỏ `BlockedScreen.tsx`, thêm 3 file mới; fixture `open` thêm `customerId: "c1"` (6 file); không test cũ nào khác đổi kỳ vọng; afterEach của `LicenseGate.test.tsx` (chỉ `avf.ui_language`) giữ nguyên, `App.license.test.tsx` xóa các khóa `avf.license.seenAnnouncements.*` sau mỗi test.

**Kiểm thử (2026-12-14):**
- `cargo test` (src-tauri): 164 passed (154 trước + 10 mới), live bỏ qua. `cargo clippy --all-targets -- -D warnings`: thoát 0, chỉ 2 dòng `cargo:warning` cố ý (thiếu khóa dev).
- `pnpm --filter desktop typecheck`: sạch. `TZ=UTC pnpm --filter desktop test`: 266 passed / 1 skipped (229 trước + 37 mới). `license-gate` + `App.license.test.tsx` với `TZ=America/Los_Angeles` và không đặt `TZ`: 197 passed mỗi lần.
- `pnpm typecheck` ở gốc `SRC` (`pnpm -r typecheck`): desktop sạch; `packages/contracts` đỏ vì môi trường ("tsc: command not found", worktree không có `node_modules` của gói đó, có sẵn trước story, không file nào của gói bị sửa); chạy tay `apps/desktop/node_modules/.bin/tsc --noEmit -p .` trong `packages/contracts`: sạch.
- `scripts/test_all.sh`: thoát 0 — ruff sạch; pytest 372 passed / 7 skipped (hai test môi trường của `tests/test_setup.py` xanh); vitest 266 / 1 skipped; `cargo test` 164. `apps/desktop/src/player/__fixtures__/spec_sample.json` bị pytest ghi lại đã hoàn lại bằng `git checkout`.
- `git grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop`: không có kết quả; không có `.env` / khóa / binary mới.
- license-system worktree: `pnpm lint` (eslint + prettier) và `pnpm typecheck` xanh; `pnpm test` thoát 0: shared 595, reference-ts 132, api 1106 + 107 (TZ VN), admin 434 (lần này không hết giờ). Không có endpoint mới nên không chạy e2e; không file nào của license-system sửa ngoài plan này.

**Kiểm tra đột biến** (script `/private/tmp/claude-501/s/848949623874/scratchpad/mut46/mutate.py`: thay tạm một đoạn, chạy test, ghi lại nội dung gốc, so SHA-256 từng file và cả diff + file mới: giống hệt):
- `download_link` nhận thêm `http://` → 3 đỏ (`other_links_are_refused`, `open_download_runs_the_opener_only_with_the_link_of_the_state`, `the_link_follows_the_newest_state`).
- Khóa "đã xem" không theo `customerId` → 3 đỏ (TCCN 5 ở `AnnouncementDialogs.test.tsx` và `App.license.test.tsx`, test khóa theo khách).
- Hộp thông báo theo `open` mới nhất (key theo danh sách id) thay vì chốt theo phiên → 5 đỏ (TCCN 4: 2 ở `AnnouncementDialogs.test.tsx`, 3 ở `App.license.test.tsx`).
- Màn hình cập nhật hiện khi chưa có `appVersion` → 2 đỏ (`UpdateRequiredScreen.test.tsx`: sự kiện trước kết quả lệnh, heartbeat `updateRequired`).
- Nội dung thông báo dựng bằng `dangerouslySetInnerHTML` → 2 đỏ (TCCN 5 ở hai file).
- Lần chạy đột biến đầu có thêm 1 đỏ không liên quan (`AccountBlockedScreen.test.tsx` "follows the interface language", hết giờ khi máy tải nặng); chạy riêng 3 lần: 34 / 34 xanh.

**Kiểm tra với API thật: đã chạy, xanh.** `postgres-test` (cổng 5433) đang chạy, DB `license_test_w2` (đã có migration, admin `smokeadmin`). Script `/private/tmp/claude-501/s/848949623874/scratchpad/live46/run-live.sh` (dùng lại khóa dev `k1` và mật khẩu admin trong `scratchpad/live44`): `prisma migrate deploy` (không có migration mới), `cli seed-admin` (đã có, bỏ qua), `apps/api/dist` của license-system worktree trên cổng 3947 (env trên dòng lệnh, `LOG_LEVEL=warn`, không `.env`), `AVF_LICENSE_IT=1 … cargo test live_update`; api dừng bằng `trap` (đã kiểm: tiến trình không còn, cổng 3947 trống).
- `live_update_and_announcements_against_the_license_api`: cấu hình `app` trước đó null / null → tạo 1.2.0, 1.4.0 (link `https://downloads.example.test/avf/AI-Video-Factory-1.4.0.dmg`, ghi chú "Sửa lỗi xuất video\nThêm giọng đọc mới\n\n- Cần macOS 14"), mới nhất 1.4.0 / tối thiểu 1.2.0, khách dùng thử `it4659704667`, thông báo `WARNING` cho mọi khách → app 1.1.9 đăng nhập và check: `updateRequired` đúng nguyên khối `update` (`required` / `available` true, ghi chú giữ `\n`), `download_link` = link 1.4.0, app chính không mở → app 1.3.0 cùng máy đăng nhập và check: `open`, `available` true, `required` false, thông báo có mặt (tiêu đề, nội dung giữ `\n`, `WARNING`), `customerId` = id của admin API, `download_link` = link → khôi phục `app` null / null (200), xóa thông báo (204), hai phiên bản (204). Log api: chỉ cảnh báo deprecation của `pg`.
- Chạy lại: script trên (cần `postgres-test` cổng 5433 và `license_test_w2`; khóa, mật khẩu admin trong `scratchpad/live44`, có thể bị dọn: khi đó script `live44` tạo lại).

**Ghi cho PO (thiếu sót tìm thấy, không tự quyết):** server (Story 3.4, `packages/shared/src/schemas/app-versions.ts`: trim + `/^https?:\/\//i` + `URL.canParse`) lưu được hai loại link mà app không mở (app chỉ mở `https://` không khoảng trắng, đúng ma trận I/O của plan): (1) link `http://`; (2) link có khoảng trắng thô, ví dụ tên DMG của Tauri `https://x.test/AI Video Factory_1.4.0_aarch64.dmg` (phải nhập dạng mã hóa `%20`). Cả hai trường hợp [Tải bản mới] / [Tải về] hiện "Không mở được link tải. Liên hệ người bán." mà Admin không được báo. Có thể (a) web admin cảnh báo hoặc chỉ nhận `https://` không khoảng trắng (hay tự mã hóa khoảng trắng), (b) giữ như hiện tại và ghi vào hướng dẫn.

**Câu hỏi đang chờ (Design Notes, không đổi):** `CLOCK_TAMPERED` sau khi máy ngủ chỉ ảnh hưởng `noConnection`, không đụng màn hình cập nhật / dòng gợi ý / hộp thông báo (chỉ hiện khi `updateRequired` / `open`); `backend-ready` (`backend.rs`) không đổi, story không mở thêm đường tới engine.

**Chưa làm / rủi ro:**
- Chưa commit (src_code lẫn plan); chưa review.
- Chưa chạy app thật (`scripts/dev_desktop.sh`): kiểm thử thủ công ở Verification (màn hình cập nhật, [Tải bản mới] mở trình duyệt mặc định; dòng gợi ý, [×], mở lại app; hai thông báo so với khung xem trước của trang Thông báo app). `browser_command` chỉ được test chương trình / tham số; việc `/usr/bin/open` thật mở trình duyệt chưa kiểm bằng tay.
- Dev build (`StrictMode`) chạy hàm khởi tạo `useState` của hàng thông báo hai lần (chỉ đọc `localStorage`, không tác dụng phụ).
- Danh sách thông báo chốt lúc `App` mount (sau màn hình khởi động engine); nếu heartbeat đổi danh sách trong lúc chờ engine thì danh sách lúc mount được dùng.
- DB `license_test_w2` thêm khách thử `it4659704667` (phiên bản, thông báo, cấu hình `app` đã khôi phục / xóa).

## Plan Change Log

## Review Triage Log

### 2026-12-14 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` Link tải có khoảng trắng thô (ví dụ tên DMG của Tauri `AI Video Factory_1.4.0_aarch64.dmg`) được server lưu nhưng app không mở, mà README và ghi chú PO chỉ nêu `http://` — đã xác minh: `packages/shared/src/schemas/app-versions.ts` chỉ trim + `/^https?:\/\//i` + `URL.canParse` (`URL.canParse("https://x.test/AI Video Factory_1.4.0_aarch64.dmg")` = true), `update.rs` `is_https_link` từ chối khoảng trắng đúng ma trận I/O. Code giữ nguyên; đã sửa tài liệu: `README.md` (mục Updates and announcements) và ghi chú PO trong Implementation Notes nêu cả hai loại link (`http://`, khoảng trắng thô → nhập `%20`).
  - `[low]` `[patch]` Chú thích nói trạng thái có "cùng tên và trường" với `client-sdk/reference-ts/src/types.ts` trong khi `open` nay có `customerId` mà client tham chiếu không có — đã xác minh: `types.ts` của reference (~179–197) không có `customerId`; hại: người so hai bản cài đặt (khi Winston chốt ngôn ngữ SDK) bị dẫn sai. Đã sửa chú thích `types.rs` (doc mô-đun, doc `LicenseState`) và `commands.ts`: giống tham chiếu trừ `customerId` của `open` (Story 4.6). Chỉ sửa chú thích.

## Design Notes

**Lõi Rust:**
```rust
// update.rs
pub fn download_link(state: &LicenseState) -> Option<String>; // UpdateRequired{update} | Open{update, ..} khi update.available
fn is_https_link(url: &str) -> bool;                        // "https://" (ascii, không phân biệt hoa thường) + host ≠ "" + không whitespace/control + len ≤ 2000
pub fn open_in_browser(url: &str) -> Result<(), String>;    // macOS: /usr/bin/open <url> (status thành công); Windows: rundll32.exe url.dll,FileProtocolHandler <url>; khác: xdg-open
// commands.rs
#[tauri::command] pub async fn license_open_download(gate: State<'_, Gate>) -> Result<(), ClientError>;
// download_link(&gate.current()) hoặc DOWNLOAD_LINK; open_in_browser trên spawn_blocking; lỗi → DOWNLOAD_LINK
```
- Lệnh không nhận tham số: link chỉ đến từ envelope đã xác minh (an toàn hơn nhận URL từ webview, giống tinh thần kiểm của `reveal_path`). Không thêm plugin opener (thêm crate + gói npm + capability). Link `http://` (server cho phép) không mở được: ghi Notes cho người dùng.
- `LicenseState::Open` thêm `customer_id` (đặt sau `status`); không đổi trạng thái khác. Runner vector so `toMatchObject` nên không đổi.

**Webview:**
- `commands.ts`: `OpenLicenseState` có `customerId: string`; `licenseOpenDownload(): Promise<void>` qua `call("license_open_download")`.
- `LicenseGate.tsx`: `screenOf` `updateRequired` → `{ kind: "update", update }`; render: `appVersion === ""` → `CheckingScreen`, còn lại `UpdateRequiredScreen update appVersion`. `BlockedScreen.tsx` và `blockedMessage` bỏ; câu tiêu đề chuyển vào `messages.ts` `updateRequiredMessage(update, appVersion)` (`latest ?? min ?? ""`).
- `UpdateRequiredScreen`: khung như `AccountBlockedScreen` (giữa màn hình, nền tối), dòng "AI Video Factory", `h1` câu tiêu đề, "Phiên bản tối thiểu: {min}" khi có `min`, khối ghi chú (`whitespace-pre-wrap`, tiêu đề nhỏ "Ghi chú phát hành") khi `notes` không rỗng, [Tải bản mới] (`loading` khi đang gọi); lỗi → `role="alert"` câu lỗi link.
- `license-store.ts`: thêm `updateHintDismissed` + `dismissUpdateHint()` (như `bannerDismissed`).
- `UpdateHint` (ngay sau `<ExpiryBanner />` trong `App.tsx`): hiện khi `open?.update.available && open.update.latest && !updateHintDismissed`; một dòng nhỏ `role="status"`, nền xanh nhạt, chữ `text-xs`: "Đã có phiên bản {latest}." + [Tải về] (nút chữ) + [×] (`aria-label` "Đóng"); [Tải về] lỗi → `useToast().error(...)`. Không có `<strong>` (test 4.4 tìm banner theo `#root strong`).
- `announcements-seen.ts`: khóa `avf.license.seenAnnouncements.<customerId>` → mảng id JSON; `readSeen(customerId): Set<string>` (JSON hỏng / lỗi → rỗng), `markSeen(customerId, id, currentIds)` ghi `(seen ∩ currentIds) ∪ {id}`; mọi lỗi `localStorage` bị nuốt.
- `AnnouncementDialogs` (trong `App.tsx`, sau `UpdateHint`): `session > 0` → `<AnnouncementQueue key={session} />`. `AnnouncementQueue` chốt lúc mount `entry = { customerId, items }` từ `open` hiện tại (null → không gì), `queue = items` chưa có trong `readSeen` (giữ thứ tự envelope). Hiện `queue[0]`: `role="dialog" aria-modal`, `aria-labelledby` tiêu đề, `fixed inset-0 z-40` nền mờ, `data-level`, thanh trên màu theo mức (INFO `bg-blue-600`, WARNING `bg-orange-500`, mức lạ như INFO) với nhãn "Thông tin"/"Cảnh báo" và tiêu đề, nội dung `whitespace-pre-wrap break-words`, [Đã hiểu] autoFocus; Tab giữ focus trên nút (một điều khiển duy nhất), không đóng bằng Esc / nền. [Đã hiểu] → `markSeen` rồi bỏ phần tử đầu. Không trích hook focus chung với `RenewalDialog`: hộp này chỉ có một nút, bẫy Tab một dòng.
- Câu mới (khóa Anh → `vi.ts`): "Minimum version: {min}" → "Phiên bản tối thiểu: {min}", "Release notes" → "Ghi chú phát hành", "Download the new version" → "Tải bản mới", "Version {latest} is available." → "Đã có phiên bản {latest}.", "Could not open the download link. Contact the seller." → "Không mở được link tải. Liên hệ người bán.", "Got it" → "Đã hiểu", "Information" → "Thông tin", "Warning" → "Cảnh báo" (kiểm không trùng khóa sẵn có khác nghĩa; trùng thì đổi khóa Anh). Dùng lại "Download" → "Tải về", "Close" → "Đóng".

**Test:** Rust `update.rs`: `https://x/a.dmg` và `HTTPS://X/a` → mở; `http://`, `file:///`, `javascript:alert(1)`, `https://`, `https:///p`, có khoảng trắng / `\n`, > 2000 ký tự, `None` → không; `open` `available` false → không; `expired`/`locked`/`loginRequired`/`noConnection` → không. Webview: mỗi AC một hoặc nhiều test; `localStorage.clear()` trong afterEach của file mới; afterEach của `LicenseGate.test.tsx` (chỉ `avf.ui_language`) giữ nguyên.

**Câu hỏi đang chờ (không quyết ở đây):** `CLOCK_TAMPERED` sau khi máy ngủ chỉ ảnh hưởng `noConnection`, không đụng màn hình / dòng / hộp của story này; `backend-ready` (`backend.rs`) không đổi, story không mở thêm đường tới engine. Ghi lại ở Implementation Notes.

## Verification

**Commands:**
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test` -- expected: xanh (live bỏ qua).
- `cd SRC/apps/desktop/src-tauri && DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo clippy --all-targets -- -D warnings` -- expected: thoát 0 (ngoài 2 dòng `cargo:warning` cố ý thiếu khóa dev).
- `cd SRC && pnpm --filter desktop typecheck && TZ=UTC pnpm --filter desktop test` -- expected: xanh, test cũ không đỏ.
- `cd SRC && pnpm typecheck` (`pnpm -r typecheck`; src_code không có lint JS, lint là ruff trong `test_all.sh` và clippy) -- expected: sạch.
- `cd SRC && scripts/test_all.sh` -- expected: ruff sạch; pytest chỉ có thể đỏ 2 test môi trường có sẵn của `tests/test_setup.py` (báo, không sửa; script dừng thì chạy tay các bước sau); hoàn lại `apps/desktop/src/player/__fixtures__/spec_sample.json` nếu pytest ghi lại.
- Ở license-system worktree: `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (không có endpoint mới, không chạy e2e). `pnpm lint` đỏ chỉ vì thư mục `.github/modernize/` chưa track → `npx eslint . --ignore-pattern '.github/**'` + prettier trên file dự án, ghi rõ. Admin Vitest chỉ hết giờ → `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism`.
- `git -C SRC grep -nE "PRIVATE KEY|secret_key|SigningKey::from_bytes\(&\[" -- apps/desktop` -- expected: không có kết quả.

**Manual checks (if no CLI):**
- Người dùng (không chặn build): `scripts/dev_desktop.sh` với API dev; trên web admin tạo phiên bản `0.1.0` và một bản mới hơn (link `https://`), đặt bản tối thiểu cao hơn `0.1.0` → mở app: màn hình cập nhật, bấm [Tải bản mới] mở trình duyệt mặc định; bỏ bản tối thiểu → dòng gợi ý, [×], mở lại app; tạo hai thông báo (Thông tin, Cảnh báo) → modal lần lượt, so với khung xem trước của trang Thông báo app, mở lại app không hiện lại; ghi kết quả.

## Auto Run Result

Status: built

- **Tóm tắt:** App "AI Video Factory" (repo src_code, worktree `src_code-license`, nhánh `license/epic-4-client-integration`): `UPDATE_REQUIRED` hiện màn hình Bắt buộc cập nhật toàn cửa sổ (UX 4.6 + "Phiên bản tối thiểu: {min}" theo Open question (a), ghi chú phát hành văn bản thuần giữ xuống dòng, một nút [Tải bản mới], không lối vào app chính), chỉ hiện khi đã biết phiên bản app (trước đó vẫn splash, xử lý note của Story 4.3); `update.available` hiện dòng nhỏ "Đã có phiên bản {latest}." [Tải về] [×] ngay dưới banner hạn, [×] ẩn hết lần chạy; thông báo admin chưa xem hiện lần lượt khi vào app chính của một phiên (Thông tin xanh, Cảnh báo cam, văn bản thuần, [Đã hiểu]), không bật giữa phiên, không hiện khi bị chặn, id đã xem lưu `localStorage` theo `customerId`. Lõi Rust (phương án (b)): `open` mang `customerId`; lệnh `license_open_download` mở link `https://` của trạng thái đã xác minh hiện hành bằng `/usr/bin/open`, không nhận gì từ webview.
- **File thay đổi (src_code):**
  - `apps/desktop/src-tauri/src/license_gate/update.rs` (mới) — `download_link`, kiểm `https://`, `browser_command`, `open_in_browser`, `open_download`; `types.rs` — `customer_id` của `Open`, `DOWNLOAD_LINK`; `envelope.rs` — `customerId` online / offline; `commands.rs`, `mod.rs`, `lib.rs` — lệnh `license_open_download`, đăng ký cả hai bản build, doc "nine commands".
  - `apps/desktop/src-tauri/src/license_gate/tests/update.rs` (mới), `tests/support.rs` (`Harness::with_version`), `tests/envelope.rs` (JSON có `customerId`), `tests/live.rs` (kịch bản API thật 4.6), `tests/mod.rs`.
  - `apps/desktop/src/license-gate/UpdateRequiredScreen.tsx`, `UpdateHint.tsx`, `AnnouncementDialogs.tsx`, `announcements-seen.ts` (mới); `BlockedScreen.tsx` (xóa); `LicenseGate.tsx`, `commands.ts`, `messages.ts`, `license-store.ts`; `src/App.tsx`, `src/i18n/vi.ts` (8 câu).
  - Test: `UpdateRequiredScreen.test.tsx`, `UpdateHint.test.tsx`, `AnnouncementDialogs.test.tsx` (mới); `App.license.test.tsx`, `LicenseGate.test.tsx` (kỳ vọng `updateRequired` → `["Tải bản mới"]`, quét `t("…")`), fixture `customerId` ở `main.test.tsx`, `ExpiryBanner.test.tsx`, `AccountScreen.test.tsx`, `AccountBlockedScreen.test.tsx`.
  - `README.md` (mục License gate).
  - license-system: chỉ plan này.
- **Commit:** src_code (worktree `src_code-license`, nhánh `license/epic-4-client-integration`, không push) `65404b6e989247b2450e3996ad4c2ef63f8eea03`; license-system: commit chứa plan này trên nhánh `epic-4-client-integration`.
- **Thư viện thêm:** không (không plugin opener; `std::process::Command`).
- **Review (quick, 2 phát hiện, low cả 2):** patch 2 — README và ghi chú PO nêu thêm link có khoảng trắng thô (server lưu, app từ chối; nhập `%20`); chú thích `types.rs` / `commands.ts` ghi `customerId` của `open` là khác biệt với client tham chiếu 4.1. Chỉ sửa tài liệu / chú thích, code không đổi. Defer 0. Reject 0.
- **Đề xuất review tiếp:** `false` — lượt đầu patch high 0, medium 0, low 2 (dưới ngưỡng).
- **Kiểm tra (sau bản sửa review):** `scripts/test_all.sh` thoát 0 (ruff sạch, pytest 372 passed / 7 skipped, vitest 266 passed / 1 skipped, `cargo test` 164 passed, live bỏ qua); `cargo clippy --all-targets -- -D warnings` thoát 0 (2 dòng `cargo:warning` cố ý thiếu khóa dev); `pnpm --filter desktop typecheck` sạch; `spec_sample.json` bị pytest ghi lại đã hoàn lại; grep khóa bí mật trong `apps/desktop`: không có. license-system worktree: `pnpm lint` (eslint + prettier), `pnpm typecheck` xanh; `pnpm test`: shared 595, reference-ts 132, api 1106 + 107 (TZ VN), admin 434 — không có endpoint mới nên không chạy e2e. Lượt build: 5 đột biến đều bị test bắt; API thật (`license_test_w2`, cổng 3947, đã dừng): `live_update_and_announcements_against_the_license_api` xanh. Matrix audit: mọi hàng có test chạy và xanh (`UpdateRequiredScreen.test.tsx`, `UpdateHint.test.tsx`, `AnnouncementDialogs.test.tsx`, `App.license.test.tsx`, Rust `tests/update.rs`).
- **Rủi ro còn lại / để người dùng:** chưa chạy app thật (`scripts/dev_desktop.sh`): màn hình cập nhật và [Tải bản mới] mở trình duyệt mặc định, dòng gợi ý / [×] / mở lại app, hai thông báo so với khung xem trước của trang Thông báo app. PO: server lưu link `http://` và link có khoảng trắng thô mà app không mở (khách thấy "Không mở được link tải. Liên hệ người bán.", Admin không được báo). Danh sách thông báo chốt lúc `App` mount (sau màn hình khởi động engine). `pnpm typecheck` ở gốc src_code đỏ chỉ vì `packages/contracts` thiếu `node_modules` trong worktree (có sẵn, tsc chạy tay sạch). DB `license_test_w2` thêm khách thử `it4659704667`. Hai câu hỏi chờ Winston / PO không đổi: `CLOCK_TAMPERED` sau khi máy ngủ (chỉ ảnh hưởng `noConnection`, không đụng màn hình của story này) và `backend-ready` mang token engine (deferred của 4.3; story không mở thêm đường tới engine).
