---
id: 3
type: story
title: "License gate, splash và heartbeat"
parent: epic-client-integration
covers: [R3]
after: [1, 2, '3.3']
refined: true
hitl: false
risk: high
---

# License gate, splash và heartbeat

## Description

Mỗi lần mở app "AI Video Factory" có token đã ghi nhớ, app hiện splash "Đang kiểm tra bản quyền…", gọi check và đi đúng luồng UX 4.1 trước khi cho vào chức năng chính; trong lúc dùng, heartbeat khóa app chính ngay khi tài khoản bị khóa hay hết hạn, và khi mất mạng app chạy offline trong hạn cho phép với nhãn "Đang offline (còn X giờ)". Story thêm check, heartbeat, offline grace và chống chỉnh giờ vào mô-đun license của Story 4.2, mở rộng màn hình chặn tạm tối thiểu của Story 4.2 (chỉ cho kết quả đăng nhập) thành bộ định tuyến UX 4.1 với màn hình chặn tạm cho các trạng thái không được dùng; Story 4.5, 4.6 thay các màn hình tạm đó bằng màn hình thật.

## Requirements

1. **Splash và vào app** (R3; TCCN 1; FR-61, FR-81; UX 4.1)
   **Given** token đã ghi nhớ của tài khoản `ACTIVE` còn 30 ngày
   **When** mở app
   **Then** hiện "Đang kiểm tra bản quyền…" trong lúc gọi check, không hiện app chính
   **And** check trả `ACTIVE` thì app chính mở; `TRIAL` cũng vậy

2. **Định tuyến theo kết quả check** (R3; TCCN 1; UX 4.1; architecture 8.3, 8.5)
   **Given** token đã ghi nhớ
   **When** check trả lần lượt `EXPIRED`, `PENDING_PAYMENT`, `LOCKED` (kèm lý do), `DELETED`, `UPDATE_REQUIRED`; rồi `401` với `SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET`; rồi `403 MUST_CHANGE_PASSWORD`
   **Then** năm trạng thái đầu hiện màn hình chặn toàn cửa sổ với thông điệp bảng 8.5 (`LOCKED` kèm lý do), không có lối vào app chính
   **And** mỗi `401` xóa token, envelope đã lưu và về màn hình Đăng nhập kèm câu UX 4.2 của mã đó; `403 MUST_CHANGE_PASSWORD` mở màn hình đổi mật khẩu bắt buộc của Story 4.2

3. **Không có token** (R3; TCCN 1; UX 4.1)
   **Given** máy chưa có token đã lưu (hoặc lần trước không ghi nhớ đăng nhập)
   **When** mở app
   **Then** vào thẳng màn hình Đăng nhập, không gọi check
   **And** đăng nhập thành công thì envelope đăng nhập đi qua cùng bộ định tuyến của tiêu chí 1, 2

4. **Không đường vòng** (R3; TCCN 1; FR-61)
   **Given** app đang ở splash, Đăng nhập, Đổi mật khẩu bắt buộc, màn hình chặn hoặc "Không kết nối được", chưa vào app chính kể từ lần mở hoặc tải lại cửa sổ gần nhất
   **When** tải lại cửa sổ, engine khởi động lại (nút "Try again" của màn hình khởi động engine), hoặc lần đầu chạy bản light đang tải thư viện
   **Then** app chính chỉ hiện sau khi gate cho `ACTIVE` / `TRIAL` hoặc offline hợp lệ; tải lại cửa sổ chạy lại gate
   **And** trong mọi trạng thái đó không trang nào của app chính mở được và giao diện không gửi request nào tới engine

5. **Phản hồi không xác minh được** (R3; TCCN 1; C1; architecture 8.3)
   **Given** token và envelope `ACTIVE` hợp lệ đã lưu
   **When** check trả envelope sai chữ ký, có `kid` lạ, `nonce` khác hoặc `fingerprint` của máy khác
   **Then** app không mở app chính, hiện màn hình "Không kết nối được" với câu "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." và nút [Thử lại]
   **And** không dùng offline grace và không ghi đè envelope đã lưu

6. **Heartbeat và khóa ngay** (R3; TCCN 2; FR-62, FR-64; architecture 7.4)
   **Given** app chính đang mở, `heartbeatSec` 300 (đồng hồ giả trong test)
   **When** Admin khóa tài khoản lúc t; lần khác hạn dùng qua lúc t; lần khác tài khoản đăng nhập ở máy khác lúc t (chính sách `KICK_OLD`)
   **Then** mỗi 300 giây có đúng một heartbeat với `nonce` mới
   **And** trong ≤ 300 giây sau t app chính bị khóa: màn hình chặn `LOCKED` kèm lý do (lần hai `EXPIRED`) phủ toàn cửa sổ, không thao tác được app chính bằng chuột, phím hay focus; lần ba hiện màn hình Đăng nhập với câu của `SESSION_REVOKED`

7. **Chu kỳ theo server** (R3; TCCN 2; architecture 8.1)
   **Given** app chính đang mở với `heartbeatSec` 300
   **When** Admin đổi chu kỳ heartbeat sang 2 phút và heartbeat kế tiếp trả envelope có `heartbeatSec` 120
   **Then** các heartbeat sau đó cách nhau 120 giây

8. **Offline khi mở app** (R3; TCCN 3; FR-66, FR-67; UX 4.1)
   **Given** envelope `ACTIVE` đã lưu có `offlineValidUntil` sau `serverTime` đã lưu 24 giờ, giờ máy không bị chỉnh
   **When** mở app lúc mất mạng, 3 giờ 20 phút sau `serverTime` đó
   **Then** app chính mở với nhãn "Đang offline (còn 21 giờ)"
   **And** app thử check lại mỗi 60 giây; có mạng lại thì nhãn biến mất và app theo envelope mới, kể cả bị chặn nếu tài khoản đã bị khóa trong lúc offline

9. **Offline không hợp lệ** (R3; TCCN 3; FR-66, FR-67; architecture 8.3)
   **Given** mất mạng
   **When** mở app khi: không có envelope đã lưu; envelope đã quá `offlineValidUntil`; giờ máy nhỏ hơn `serverTime` đã lưu hơn 5 phút; envelope đã lưu là `EXPIRED` (lần khác `LOCKED`)
   **Then** ba trường hợp đầu hiện màn hình "Không kết nối được" với câu lần lượt "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.", "Cần kết nối mạng để xác minh bản quyền", "Phát hiện giờ hệ thống bất thường", kèm nút [Thử lại]
   **And** trường hợp cuối hiện màn hình chặn của trạng thái đã lưu; không trường hợp nào mở app chính

10. **Mất mạng khi đang dùng** (R3; TCCN 2, 3; architecture 8.3)
    **Given** app chính đang mở online
    **When** heartbeat gặp lỗi mạng; mạng mất tiếp tới khi qua `offlineValidUntil`; lần khác giờ máy bị chỉnh lệch hơn 5 phút so với đồng hồ đơn điệu trong lúc offline
    **Then** app tiếp tục với nhãn "Đang offline (còn X giờ)" và thử lại mỗi 60 giây
    **And** khi qua `offlineValidUntil` (hoặc phát hiện chỉnh giờ) app chính bị khóa: màn hình "Không kết nối được" với câu tương ứng ở tiêu chí 9 phủ toàn cửa sổ, không thao tác được app chính

## Boundaries

- Màn hình Đã hết hạn / Bị khóa thật và đăng xuất: Story 4.5. Bắt buộc cập nhật, gợi ý cập nhật, hộp thông báo: Story 4.6. Banner `warn`: Story 4.4. Story này chỉ dựng màn hình chặn tạm (thông điệp bảng 8.5) cho các trạng thái đó.
- Màn hình Đăng nhập, Đổi mật khẩu bắt buộc, mô-đun license: Story 4.2.
- Engine tự kiểm tra license: ngoài phạm vi (Open question ở Notes của epic).
- Must not change: màn hình khởi động engine của bản light (tải thư viện lần đầu, "Try again") vẫn hiện khi engine chưa sẵn sàng; vòng đời engine (khởi động, giám sát, tắt; ADR 0008 của src_code); chế độ trình duyệt theo Open question ở Story 4.2; dữ liệu dự án của khách không bị xóa khi bị chặn.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-client-integration/epic-client-integration.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 4, Story 4.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 4.1, 4.2, 5
- architecture — docs/planning/architecture.md mục 7.2, 7.4, 8.1, 8.3, 8.5, 9, 13
- prd — docs/planning/PRD.md mục 5.7 (FR-61, 62, 64, 66, 67), 5.8 (FR-81), 6 (NFR-03)
- decision — _bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-man-hinh-ang-nhap-trong-phan-mem.md, section Notes (Open question ngôn ngữ SDK, chế độ trình duyệt)
- client — ../src_code/README.md (bản light, vòng đời engine)

## Notes

- Nơi làm: repo src_code, nhánh riêng của Epic 4. Webview: `apps/desktop/src/main.tsx` (hiện `StartupScreen` rồi `App` khi engine sẵn sàng; gate đứng trước `App`), `src/lib/api.ts` (`getBackend`, `resetBackend`). Lõi Rust: `apps/desktop/src-tauri/src/lib.rs` (lệnh `get_backend_info`, khởi động engine trong `setup`).
- Theo phương án (b) của Open question ngôn ngữ SDK (Story 4.2): check, heartbeat, offline, đồng hồ đơn điệu (`Instant`) nằm ở lõi Rust; webview nhận trạng thái qua lệnh và sự kiện. Lõi Rust không trả `get_backend_info` (cổng và token engine) khi gate chưa qua (mở app, tải lại cửa sổ), để chức năng chính không chạy được kể cả khi giao diện bị lách. Khi heartbeat khóa app giữa chừng, theo phương án (a) của Open question dưới, app chính vẫn được giữ dưới màn hình chặn nên webview giữ thông tin engine; tải lại cửa sổ thì chạy lại gate. Với (a): logic ở webview, cổng chỉ chặn ở giao diện.
- Open question: việc đang làm khi heartbeat khóa app giữa chừng: chỉnh sửa chưa lưu (ScriptStudio, Storyboard lưu bằng nút Save) và job engine đang chạy (dịch, lồng tiếng, render). Phương án: (a) màn hình chặn phủ toàn cửa sổ lên app chính vẫn được giữ (không unmount): chỉnh sửa chưa lưu còn nguyên khi gate cho vào lại, bẫy focus và phím tắt để không thao tác được, job engine chạy tiếp và kết quả lưu như thường; (b) gỡ app chính (unmount): đơn giản nhất nhưng mất chỉnh sửa chưa lưu; (c) tự lưu nháp trước khi khóa: giữ dữ liệu nhưng phải sửa ScriptStudio, Storyboard ngoài việc license; (d) tạm dừng job (app đã có Pause / Resume trên thẻ job) hoặc dừng engine. Build không người giám sát làm theo (a): UX 4.1 đòi "có lưu dữ liệu người dùng đang làm dở", (a) không mất dữ liệu và không đổi engine (C7 của epic).
- Assumption: engine vẫn khởi động song song với gate như hiện nay; app chính hiện khi gate qua và engine sẵn sàng; lần đầu chạy bản light, màn hình tải thư viện hiện sau khi gate qua nếu engine chưa xong.
- Assumption: envelope và `lastServerTime` lưu trong Keychain cùng token (architecture 8.3 `store.*`); `lastServerTime` để ở nơi sửa được (localStorage, file thường) thì chống chỉnh giờ mất tác dụng. 401, đăng xuất xóa cả ba.
- Assumption: X trong "Đang offline (còn X giờ)" là số giờ còn tới `offlineValidUntil`, làm tròn lên.
- Assumption: màn hình "Không kết nối được" có nút [Thử lại] chạy lại gate ngay, ngoài lần tự thử mỗi 60 giây; phản hồi không xác minh được dùng câu lỗi mạng của UX 4.2 (UX không có câu riêng).
- Assumption: lỗi 5xx, `429`, hết thời gian chờ coi như mất mạng (Open question ở Story 4.1, phương án (a)).
- Assumption: sau khi khóa app chính vì heartbeat, app không gọi heartbeat nữa cho tới khi gate lại cho vào (architecture 8.3: heartbeat chỉ chạy ở `ACTIVE` / `TRIAL`).
- Test: chạy lại bộ vector của Story 4.1 (`client-sdk/test-vectors/`) trong test của mô-đun license (với (b): `cargo test`); bộ vector chép vào src_code (repo riêng) kèm commit nguồn của license-system ghi ở đầu file, để biết khi nào cần chép lại; test giao diện bằng vitest, mock `@tauri-apps/api/core` như `src/components/StartupScreen.test.tsx`, cho từng nhánh UX 4.1.
- Tài liệu src_code: `docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md` dòng 3 ghi "No paid licensing, activation servers or user accounts are in scope" (Source conflict đã giải quyết ở Notes của epic). Story này sửa câu đó trong src_code, trỏ tới cổng license.
- Cổng hoàn thành: trong src_code `scripts/test_all.sh` (ruff, pytest, tsc, vitest) và `cargo test` (với (b)); phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng `pnpm --filter desktop typecheck`, `pnpm --filter desktop test` và `cargo test` phải xanh; license-system chạy `pnpm lint && pnpm typecheck && pnpm test`.
- Kiểm tra thêm (risk high): kiểm thử đột biến: bỏ điều kiện giờ máy nhỏ hơn `lastServerTime` − 5 phút, bỏ so `offlineValidUntil`, hoặc cho nhánh `EXPIRED` vào app chính, thì test phải đỏ; ghi kết quả vào Dev Notes.
- Kiểm thử thủ công cho người dùng (không chặn build; architecture mục 13 hàng "Thủ công", Done when của epic, Story 7.5 TCCN 3): với app thật và API dev, tắt Wi-Fi khi đang dùng rồi mở lại app khi vẫn mất mạng, chỉnh giờ hệ thống lùi 1 giờ, khóa tài khoản trên web admin và đợi tối đa một chu kỳ heartbeat; ghi kết quả.
- Từ Story 4.1 (review): kiểm 'cùng lần chạy' của 8.3 dùng abs(); đồng hồ đơn điệu không tính thời gian ngủ (performance.now(), mach_absolute_time, Instant/CLOCK_UPTIME_RAW trên macOS) sẽ báo CLOCK_TAMPERED nhầm khi gập máy > 5 phút rồi mở lại lúc mất mạng: app dùng đồng hồ đơn điệu có tính thời gian ngủ (mach_continuous_time / CLOCK_MONOTONIC trên macOS) hoặc nhờ Winston chốt kiểm một chiều (chỉ giờ lùi), xem deferred của plan Story 4.1.
