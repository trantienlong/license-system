---
id: 2
type: story
title: "Màn hình đăng nhập trong phần mềm"
parent: epic-client-integration
covers: [R2]
after: [1, '3.1', '3.2', '3.6']
refined: true
hitl: false
risk: high
---

# Màn hình đăng nhập trong phần mềm

## Description

Khách mở app "AI Video Factory" (Tauri, macOS Apple Silicon) mà chưa có token phiên đã lưu thì gặp màn hình Đăng nhập đúng UX 4.2: đăng nhập bằng tài khoản người bán cấp, đọc thông điệp lỗi tiếng Việt theo mã, chọn ghi nhớ đăng nhập (token vào Keychain), xem liên hệ khi quên mật khẩu, và bị chuyển sang đổi mật khẩu bắt buộc khi `mustChangePassword`. Story dựng mô-đun license trong app (port `LicenseClient` của Story 4.1: địa chỉ API, `PUBLIC_KEYS` `k1` và `k2`, dấu vân tay, Keychain, xác minh envelope) mà Story 4.3–4.6 dùng tiếp, và màn hình Đổi mật khẩu ở chế độ bắt buộc (UX 4.8) mà Story 4.4 thêm chế độ thường.

## Requirements

1. **Màn hình đăng nhập** (R2; TCCN 1; FR-80; UX 4.2)
   **Given** app (bản Tauri) mở trên máy chưa có token phiên đã lưu; cấu hình công ty có logo, SĐT, Zalo
   **When** cửa sổ hiện ra
   **Then** thấy logo (từ `logoUrl` của `GET /meta`), tiêu đề "Đăng nhập", ô "Tên đăng nhập", ô "Mật khẩu" có nút hiện / ẩn, ô chọn "Ghi nhớ đăng nhập", nút [Đăng nhập], link "Quên mật khẩu?"
   **And** thanh điều hướng và mọi trang của app chính không hiển thị; chưa có logo hoặc `/meta` lỗi thì hiện chữ "AI Video Factory" thay cho logo

2. **Đăng nhập thành công** (R2; TCCN 1; FR-60; architecture 7.2, 7.3, 8.3)
   **Given** tài khoản `ACTIVE`, không bị buộc đổi mật khẩu
   **When** nhập đúng tên đăng nhập, mật khẩu và bấm [Đăng nhập]
   **Then** nút ở trạng thái đang tải và không bấm lại được; request login mang `fingerprint` hex chữ thường 64 ký tự, `deviceName`, `os`, `appVersion` bằng phiên bản của app, `nonce` mới
   **And** envelope trả về xác minh được bằng `PUBLIC_KEYS` (chữ ký, `nonce`, `fingerprint`) rồi app chính mở ra

3. **Thông điệp lỗi theo mã** (R2; TCCN 1; FR-87; UX 4.2; architecture 8.5)
   **Given** server trả lần lượt `INVALID_CREDENTIALS`, `RATE_LIMITED`, `DEVICE_LIMIT` (hai máy "MacBook của Lan", "iMac văn phòng"), `TRIAL_USED_ON_DEVICE`, `LOCKED` (lý do "Chưa thanh toán"), `DELETED`, `SESSION_ACTIVE_ELSEWHERE`; lần cuối mất mạng
   **When** bấm [Đăng nhập] mỗi lần
   **Then** màn hình vẫn là Đăng nhập và hiện đúng câu UX 4.2 của mã đó, ví dụ "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.", "Tài khoản đang dùng trên tối đa 2 máy: MacBook của Lan, iMac văn phòng. Liên hệ người bán để gỡ bớt máy.", "Tài khoản đã bị khóa: Chưa thanh toán. Liên hệ người bán."; mất mạng hiện "Không kết nối được máy chủ. Kiểm tra mạng và thử lại."
   **And** với `LOCKED`, `DELETED`, `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`, lý do và danh sách máy chỉ hiện khi envelope trong `details.envelope` xác minh được (sai thì hiện câu lỗi mạng); không lần nào lưu token hay envelope

4. **Đăng nhập được nhưng không được dùng** (R2; architecture 7.3 bước 7, 8.5)
   **Given** tài khoản đã hết hạn; lần khác chưa kích hoạt; lần khác app cũ hơn bản tối thiểu
   **When** đăng nhập đúng mật khẩu
   **Then** đăng nhập thành công nhưng app chính không mở; hiện màn hình chặn với thông điệp của trạng thái theo bảng 8.5
   **And** màn hình đó không có lối vào app chính

5. **Ghi nhớ đăng nhập** (R2; TCCN 2; FR-80; architecture 8.4; Open question ở Notes)
   **Given** ô "Ghi nhớ đăng nhập" đang bật
   **When** đăng nhập thành công; lần khác tắt ô rồi đăng nhập thành công
   **Then** lần bật: token phiên được ghi vào macOS Keychain (mục của app), không nằm trong localStorage, file dữ liệu của app hay log
   **And** lần tắt: token chỉ giữ trong bộ nhớ của lần chạy đó, mục Keychain cũ (nếu có) bị xóa

6. **Quên mật khẩu** (R2; TCCN 3; FR-80; UX 4.2)
   **Given** `GET /meta` trả `supportPhone` "0901234567", `supportZalo` "0907654321"
   **When** bấm "Quên mật khẩu?"
   **Then** hiện "Liên hệ người bán để được đặt lại mật khẩu: 0901234567 · Zalo 0907654321"
   **And** `/meta` được gọi không kèm token; thiếu Zalo thì bỏ phần "· Zalo …"; `/meta` lỗi thì hiện câu lỗi mạng

7. **Buộc đổi mật khẩu** (R2; TCCN 4; FR-73; UX 4.8; Story 3.6 TCCN 4)
   **Given** khách có `mustChangePassword` (vừa được người bán đặt lại mật khẩu)
   **When** đăng nhập bằng mật khẩu tạm
   **Then** app chuyển sang màn hình Đổi mật khẩu với ô "Mật khẩu mới" (≥ 8 ký tự) và "Nhập lại mật khẩu mới", không có ô mật khẩu hiện tại, không có nút quay lại hay lối vào app chính
   **And** mật khẩu mới dưới 8 ký tự hoặc hai ô không khớp thì báo lỗi tại ô, không gọi server; hợp lệ thì gửi `POST /auth/change-password { newPassword }`, nhận 204, rồi đi tiếp như tiêu chí 2 (hoặc 4 nếu trạng thái không cho dùng)

8. **Khóa dự phòng `k2`** (R2; C2; Story 3.1 TCCN 5 phần phần mềm; architecture 8.2)
   **Given** server ký bằng `k2` (`LICENSE_ACTIVE_KID=k2`)
   **When** đăng nhập
   **Then** envelope xác minh được và đăng nhập thành công
   **And** envelope có `kid` không có trong `PUBLIC_KEYS` bị từ chối như envelope sai chữ ký

9. **Dấu vân tay ổn định, không lộ bí mật** (R2; C3; architecture 7.2, 8.4)
   **Given** cùng một máy Mac
   **When** đăng nhập ở hai lần chạy app khác nhau
   **Then** `fingerprint` gửi lên giống nhau và bằng `sha256(appSalt + IOPlatformUUID)`; ID thô không xuất hiện trong request hay log
   **And** mật khẩu và token phiên không có trong log của app (lõi Rust, console của webview)

## Boundaries

- Splash, check khi mở app có token đã lưu, heartbeat, offline: Story 4.3. Trước Story 4.3, mỗi lần mở app đều vào màn hình Đăng nhập (token đã ghi nhớ chưa được dùng).
- Màn hình Đã hết hạn / Bị khóa và đăng xuất: Story 4.5. Bắt buộc cập nhật: Story 4.6. Đổi mật khẩu chế độ thường, Thông tin tài khoản: Story 4.4. Màn hình chặn ở tiêu chí 4 là bản tạm cho tới các story đó.
- Client API và bảng mã: Epic 3, không sửa.
- Must not change: màn hình khởi động engine (`StartupScreen`, tải thư viện lần đầu của bản light) và vòng đời engine; chế độ trình duyệt của src_code (Open question ở Notes); test có sẵn của src_code (`scripts/test_all.sh`) xanh.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 4, Story 4.2 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 4.1, 4.2, 4.8, 5
- architecture — docs/planning/architecture.md mục 7.2, 7.3, 8.1–8.5, 11, 12
- prd — docs/planning/PRD.md mục 5.7 (FR-60, 73), 5.8 (FR-80, 87), 6 (NFR-01), 8 (câu 1, câu 4)
- decision — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Notes (Decision 2026-12-09 nền tảng, Decision 2026-12-10 phần dùng chung)
- client — ../src_code/README.md (bố cục repo, cách chạy, build macOS)

## Notes

- Nơi làm: repo src_code (`/Users/trantienlong/Projects/AI Video Factory/src_code`, repo git riêng), không phải license-system. Commit trong src_code trên nhánh riêng của Epic 4. Ticket và plan vẫn nằm ở `_bmad-output` của license-system. Phần webview: `apps/desktop/src` (màn hình Đăng nhập, Đổi mật khẩu, thứ tự render ở `main.tsx`); phần lõi Rust: `apps/desktop/src-tauri/src` (`lib.rs` đăng ký lệnh), `Cargo.toml`, `tauri.conf.json` (`version`, CSP).
- Open question: SDK license trong app viết bằng TypeScript chạy trong webview hay Rust trong lõi Tauri (Notes của epic; người dùng 2026-12-09: không tự quyết, Winston chốt). Phương án:
  (a) TypeScript trong webview: dùng lại gần nguyên `LicenseClient` của Story 4.1 và vitest sẵn có của src_code. Vẫn cần lệnh Rust lấy `IOPlatformUUID` và đọc ghi Keychain (webview không làm được). Webview gọi License API bị chặn hai lớp: CORS của API chỉ cho `ADMIN_ORIGIN` (architecture 11) và CSP `connect-src`, `img-src` của `tauri.conf.json` chỉ cho `127.0.0.1`; phải thêm `@tauri-apps/plugin-http` (gọi qua Rust) hoặc mở CORS cho `/api/client/*` ở license-system và sửa CSP. `PUBLIC_KEYS` nằm trong bundle JS; đồng hồ đơn điệu (`performance.now()`) đặt lại khi webview tải lại; token engine vẫn được trao cho webview khi chưa qua gate, nên cổng chỉ chặn ở giao diện.
  (b) Rust trong lõi Tauri: port `LicenseClient` sang Rust (thêm crate HTTP có TLS, Ed25519, SHA-256, Keychain), webview chỉ gọi lệnh và nghe sự kiện trạng thái. Gọi API từ Rust nên không đụng CORS, CSP; `PUBLIC_KEYS` biên dịch vào binary; token, envelope, `lastServerTime` trong Keychain; `Instant` làm đồng hồ đơn điệu; lõi có thể giữ thông tin kết nối engine (`get_backend_info`) tới khi gate qua (Story 4.3), nên chức năng chính không chạy được kể cả khi giao diện bị lách. Giá: hai bản hiện thực (TS tham chiếu, Rust) phải giữ khớp (giảm bằng bộ vector của Story 4.1), src_code chưa có test Rust (`docs/PROJECT_AUDIT.md` của src_code), binary và thời gian build tăng.
  Build không người giám sát làm theo (b). Tiêu chí của Story 4.2–4.6 viết theo hành vi thấy được trong app nên vẫn đúng với (a); chọn (a) thì chỉ đổi chỗ đặt code trong Notes và thêm thay đổi CORS / CSP.
- Tài liệu chưa cập nhật theo nền tảng đã chốt (Source conflict ở Notes của epic): architecture 8.4 chưa có dòng riêng cho app Tauri trên macOS (dòng macOS: `IOPlatformUUID`, Keychain vẫn áp dụng), architecture 14 còn ghi "port khi đã chốt nền tảng", epics.md › Epic 4 còn khối ⚠ (đòi thay "phần mềm" bằng công nghệ cụ thể trước khi chia), PRD mục 8 câu 1 chưa ghi câu trả lời; `client-sdk/PROTOCOL.md` (Story 4.1) chép mục 8 như hiện có. Story không sửa các tài liệu đó; đề xuất Winston (`bmad-agent-architect`) chốt ngôn ngữ SDK và sửa 8.4, 14, John (`bmad-agent-pm`) sửa PRD mục 8 và khối ⚠, mỗi việc ở một chat mới.
- Open question: ô "Ghi nhớ đăng nhập" mặc định bật hay tắt (UX 4.2 không ghi). Phương án: (a) bật; (b) tắt. Build không người giám sát làm theo (a): architecture 9 giữ phiên để "khách tắt app qua cuối tuần vẫn vào lại được".
- Open question: ngôn ngữ màn hình license khi người dùng chọn English (app có nút VI / EN, `src/lib/i18n.ts`). Phương án: (a) theo i18n của app: khóa tiếng Anh, bản tiếng Việt trong `src/i18n/vi.ts` đúng từng câu UX 4.2, 4.8 và bảng 8.5; (b) luôn tiếng Việt. NFR-06 và AGENTS.md (Ngôn ngữ) chỉ đòi giao diện tiếng Việt, app đã mặc định `vi`. Build không người giám sát làm theo (a), khớp C5 của epic. Test màn hình license đặt ngôn ngữ `vi` để kiểm câu tiếng Việt (`src/test-setup.ts` đặt `en` cho test có sẵn).
- Open question: chế độ trình duyệt của src_code (`pnpm dev` với `scripts/dev_engine.sh`, e2e `pnpm --filter desktop test:e2e` chạy giao diện trong Chrome headless) có qua cổng license không. Phương án: (a) cổng chỉ có trong bản Tauri (`isTauri()`), chế độ trình duyệt giữ nguyên cho phát triển và e2e; (b) cổng cả ở trình duyệt. Build không người giám sát làm theo (a): chế độ trình duyệt cần engine chạy tay với token dev, không phát hành cho khách.
- Assumption: địa chỉ License API đặt lúc build (biến, ví dụ `AVF_LICENSE_API_URL`), dev mặc định `http://127.0.0.1:3000/api/client` (API dev của license-system, `PORT=3000`, tiền tố `api`); bản phát hành dùng HTTPS của domain production (PRD mục 8 câu 4, Story 7.3) và từ chối địa chỉ `http` không phải loopback (NFR-01).
- Assumption: `PUBLIC_KEYS` (`k1`, `k2`) đặt lúc build từ khóa công khai base64 do `cli generate-keys` in ra (Story 3.1); bản phát hành thiếu một trong hai khóa thì build dừng; bản dev dùng khóa của API dev.
- Assumption: `appSalt` là hằng số của sản phẩm trong mã app, không bao giờ đổi giữa các bản (đổi là mọi máy thành máy mới: khách gặp `DEVICE_LIMIT`, dùng thử theo máy mất tác dụng); `rawId` = `IOPlatformUUID`; `deviceName` = tên máy (Computer Name); `os` = "macOS {phiên bản} ({kiến trúc})"; `appVersion` = `version` trong `tauri.conf.json` (hiện 0.1.0).
- Assumption: thông điệp lấy theo `error.code` từ bản sao bảng 8.5 / UX 4.2 trong app, không hiện `error.message` của server: server trả `RATE_LIMITED` với câu chung "Bạn gửi quá nhiều yêu cầu…" (`packages/shared/src/messages.vi.ts`), còn UX 4.2 cho đăng nhập là "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút."; mã lạ thì hiện `error.message`. `{n}` của `DEVICE_LIMIT` là số máy trong `details.devices`.
- Assumption: mục Keychain là generic password, service = identifier của app (`com.aivideofactory.desktop`), một account riêng cho token; test Keychain dùng service riêng và tự xóa mục đã tạo.
- Assumption: sau khi đăng nhập, envelope đi qua cùng bộ định tuyến mà Story 4.3 dùng cho check; trong story này chỉ có hai nhánh: `ACTIVE` / `TRIAL` vào app chính, còn lại là màn hình chặn tạm (tiêu chí 4).
- Assumption: logo lấy qua `logoUrl` của `/meta` là `/api/client/logo` trên server; CSP `img-src` hiện chặn ảnh từ máy chủ ngoài. Với (b): lõi Rust tải ảnh và trả về dạng `data:` (CSP đã cho phép); với (a): sửa CSP.
- Đặt tên mô-đun để không lẫn với "licence" của mô hình và thư viện bên thứ ba trong src_code (Model Manager, `docs/LICENSES.md`, `open_notices`), ví dụ `account` hoặc `license_gate`.
- Cổng hoàn thành: trong src_code chạy `scripts/test_all.sh` (ruff, pytest, tsc, vitest) và, với (b), `cargo test` trong `apps/desktop/src-tauri` (thêm vào `scripts/test_all.sh`); phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng `pnpm --filter desktop typecheck`, `pnpm --filter desktop test` và `cargo test` phải xanh; license-system không đổi nhưng vẫn chạy `pnpm lint && pnpm typecheck && pnpm test` theo CLAUDE.md.
- Kiểm tra thêm (risk high): một test tích hợp của mô-đun license, bỏ qua mặc định và bật bằng biến môi trường, đăng nhập vào API dev thật của license-system (khách tạo trên web admin, khóa `k1`, rồi chạy lại với `LICENSE_ACTIVE_KID=k2`), xác minh envelope bằng khóa dev và đọc `IOPlatformUUID` thật hai lần cho cùng `fingerprint`; ghi kết quả vào Dev Notes.
- Kiểm thử thủ công cho người dùng (không chặn build): chạy app thật (`scripts/dev_desktop.sh`) với API dev; đăng nhập có ghi nhớ, thoát, mở Keychain Access xem mục của app; bản dev không ký có thể hỏi quyền Keychain sau mỗi lần build lại (bấm "Always Allow"); thử các lỗi UX 4.2 bằng tài khoản thật (sai mật khẩu, khóa, quá số máy).
