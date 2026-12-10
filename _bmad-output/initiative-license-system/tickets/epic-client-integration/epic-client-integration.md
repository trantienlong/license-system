---
type: epic
title: "Tích hợp vào phần mềm"
parent: initiative-license-system
covers: [R4]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Tích hợp vào phần mềm

## Description

Epic 4 của `docs/planning/epics.md` (Story 4.1–4.6), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Story 4.1 (thư viện client tham chiếu TypeScript) làm trong repo này. Story 4.2–4.6 tích hợp vào app desktop Tauri "AI Video Factory" trên macOS (nền tảng đã chốt 2026-12-09, xem Notes), làm trong repo src_code; ngôn ngữ SDK vẫn mở, ghi Open question ở Story 4.2 kèm phương án build giả định.

## Outcome

Màn hình đăng nhập, license gate, thông tin tài khoản, hết hạn, cập nhật (epics.md › Tổng quan).

## Requirements

- R1 (parent R4; epics.md › Story 4.1; FR-61, FR-66, FR-67, FR-68 phần client; architecture 8.3, 14): Thư viện TypeScript `LicenseClient` trong `client-sdk/reference-ts` hiện thực giả mã 8.3 (đăng nhập, gate, heartbeat, tài khoản, gia hạn, đổi mật khẩu, đăng xuất, sự kiện trạng thái), xác minh Ed25519, nonce, dấu vân tay, lưu qua `SecureStore`, chịu offline grace và chống chỉnh giờ; `client-sdk/PROTOCOL.md` chép mục 8 kèm bảng mã 8.5. Đạt khi Story 4.1 đạt tiêu chí chấp nhận.
- R2 (parent R4; epics.md › Story 4.2; FR-60 phần client, FR-80, FR-87, FR-73 phần đổi bắt buộc; A1, B10; UX 4.2, 4.8): App "AI Video Factory" có màn hình Đăng nhập đúng UX 4.2 với thông điệp lỗi theo mã, ghi nhớ đăng nhập bằng kho an toàn của macOS (Keychain), "Quên mật khẩu?" hiện liên hệ từ `GET /meta`, và `mustChangePassword` chuyển sang đổi mật khẩu bắt buộc. Đạt khi Story 4.2 đạt tiêu chí chấp nhận.
- R3 (parent R4; epics.md › Story 4.3; FR-61, FR-62, FR-81, FR-66 và FR-67 phần app; A2, B4, B5; UX 4.1): Mỗi lần mở app qua splash "Đang kiểm tra bản quyền…" và luồng UX 4.1, không đường nào vào chức năng chính mà không qua gate; heartbeat theo `heartbeatSec` khóa app chính trong ≤ 1 chu kỳ khi trạng thái không còn hợp lệ; offline hiện nhãn "Đang offline (còn X giờ)" và thử lại mỗi 60 giây. Đạt khi Story 4.3 đạt tiêu chí chấp nhận.
- R4 (parent R4; epics.md › Story 4.4; FR-82, FR-83, FR-73 phần đổi thường, FR-69 phần app, FR-74 nút Đăng xuất dùng lại của Story 4.5; A3, D4; UX 4.3, 4.4, 4.8): Banner sắp hết hạn khi `warn`, đóng được và hiện lại lần mở sau; màn hình Thông tin tài khoản từ `GET /account`; đổi mật khẩu thường. Đạt khi Story 4.4 đạt tiêu chí chấp nhận.
- R5 (parent R4; epics.md › Story 4.5; FR-84, FR-70 phần app, FR-74 phần app (dựng đăng xuất); D5, A5; UX 4.5): Màn hình Đã hết hạn / Bị khóa toàn cửa sổ từ `GET /renewal-info` (QR, ngân hàng, nội dung `GH KH…`, bảng giá, người hỗ trợ); "Tôi đã chuyển khoản, kiểm tra lại" chạy lại gate và vào app ngay khi đã gia hạn; bị khóa thì ẩn khối thanh toán; không lối vào chức năng chính. Đạt khi Story 4.5 đạt tiêu chí chấp nhận.
- R6 (parent R4; epics.md › Story 4.6; FR-85, FR-86, FR-71 và FR-72 phần app; D6, D7; UX 4.6, 4.7): `UPDATE_REQUIRED` hiện màn hình Bắt buộc cập nhật không bỏ qua được; `update.available` hiện gợi ý nhẹ; thông báo admin chưa xem hiện lần lượt, id đã xem lưu cục bộ. Đạt khi Story 4.6 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C8; AGENTS.md quy tắc 8; architecture 8.1, 8.3, 8.5): phần mềm chỉ tin `status`, `reason` và mọi trường payload sau khi xác minh chữ ký Ed25519 theo `kid`, `nonce` của chính request và `fingerprint` của máy; envelope kèm lỗi đăng nhập cũng xác minh rồi mới hiện lý do, và không lưu; không đổi định dạng envelope, payload `v` 1.
- C2 (architecture 8.2, 8.3; Story 3.1 TCCN 5): `PUBLIC_KEYS` nhúng cả `k1` và `k2` từ bản đầu; không khóa bí mật nào nằm trong client, `client-sdk` hay repo src_code.
- C3 (parent C9; architecture 7.2, 8.4, 11; NFR-01): dấu vân tay là `sha256(appSalt + rawId)` hex chữ thường 64 ký tự, không gửi hay log ID thô; trong app "AI Video Factory", token phiên chỉ nằm trong kho an toàn của nền tảng (macOS Keychain), không vào log, localStorage hay file thường (client tham chiếu của Story 4.1 dùng `FileStore` quyền 600 theo TCCN 3 và dòng Linux của architecture 8.4); mật khẩu không bị log hay lưu.
- C4 (FR-66, FR-67; architecture 8.3): chỉ khi không gọi được server mới vào offline; phản hồi từ chối không bao giờ mở app; envelope từ chối đã lưu không bị vượt khi offline; offline chỉ khi chữ ký hợp lệ, đúng máy, `now <= offlineValidUntil`, giờ máy không nhỏ hơn `lastServerTime` quá 5 phút và không mâu thuẫn đồng hồ đơn điệu.
- C5 (AGENTS.md Ngôn ngữ; NFR-04, NFR-05; UX mục 4; architecture 8.5): ở giao diện tiếng Việt (mặc định của app), chuỗi màn hình license đúng câu chữ UX mục 4 và bảng 8.5 (khi người dùng chọn English: Open question ở Story 4.2); ngày giờ hiện theo giờ VN `dd/MM/yyyy` (`HH:mm`) bất kể múi giờ máy; tiền dạng `1.250.000 ₫`.
- C6 (parent C11; AGENTS.md Công nghệ): `client-sdk/reference-ts` dùng công cụ chung của monorepo (pnpm, TypeScript, lint, typecheck, test); thư viện thêm vào `client-sdk` hay src_code ghi lý do vào Dev Notes của story; không đổi công nghệ đã có của src_code (Tauri 2, React 19, Vite, Tailwind, TanStack Query, vitest).
- C7 (Decision 2026-12-09; repo src_code): Story 4.2–4.6 không làm đỏ test có sẵn của src_code (`scripts/test_all.sh`: ruff, pytest, tsc, vitest), không đổi hành vi của engine `apps/ai-engine` và vòng đời engine (ADR 0008 của src_code).

## Done when

- Story 4.1–4.6 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Luồng khởi động UX 4.1 chạy trên phần mềm thật; không đường nào vào chức năng chính mà không qua gate (Story 4.3 TCCN 1).
- Khách bị khóa, hết hạn hoặc bị đá phiên bị chặn ngay khi mở app và trong tối đa một chu kỳ heartbeat (mặc định 5 phút) khi đang dùng (product-brief mục 6; Story 4.3 TCCN 2).
- `client-sdk/PROTOCOL.md` khớp architecture mục 8 và test so văn bản xanh (Story 4.1 TCCN 5).
- license-system: `pnpm lint && pnpm typecheck && pnpm test` xanh; src_code: `scripts/test_all.sh` và `cargo test` (trong `apps/desktop/src-tauri`) xanh, test có sẵn không đỏ; phần Python không chạy được vì môi trường thì ghi Dev Notes, nhưng typecheck, test của desktop và `cargo test` phải xanh.
- Kiểm tra của chủ sở hữu, không chặn build: thử offline và chỉnh giờ trên app thật đã ghi kết quả (architecture mục 13, hàng "Thủ công"; bước ở Notes của Story 4.1, 4.3; nghiệm thu ở Story 7.5 TCCN 3).

## Boundaries

- Cập nhật PRD mục 8 câu 1, khối ⚠ epics.md › Epic 4 (John, `bmad-agent-pm`), architecture 8.4, 14 và chốt ngôn ngữ SDK (Winston, `bmad-agent-architect`): ngoài epic này, chưa làm (Decision 2026-12-10 ở Notes).
- Must not change: định dạng envelope (AGENTS.md quy tắc 8); `client-sdk/PROTOCOL.md` là bản sao architecture mục 8, kèm bảng mã 8.5.
- Nghiệm thu toàn trình thuộc epic-trash-security-deploy: Story 7.4 dùng client tham chiếu của Story 4.1; Story 7.5 nghiệm thu màn hình của Story 4.2–4.6.
- Client API, envelope, bảng mã và mọi thay đổi server: Epic 3 (Story 3.1–3.6). Epic này không sửa `apps/api` (với phương án SDK build giả định).
- Engine `apps/ai-engine` tự kiểm tra license; ký, notarize app macOS, phát hành bản cài và tự cập nhật trong app; bản Windows, Linux: ngoài phạm vi.
- Touch point: repo src_code (app "AI Video Factory", repo git riêng) — Story 4.2–4.6 sửa webview `apps/desktop/src` và lõi Rust `apps/desktop/src-tauri`; owner: epic-client-integration.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 4
- prd — docs/planning/PRD.md mục 5.7, 5.8, 6, 7 (A1–A3, A5, B4–B6, D4–D7), 8
- architecture — docs/planning/architecture.md mục 7.2–7.4, 8.1–8.5, 11, 13, 14
- design — docs/planning/ux-design.md mục 1, 4.1–4.8, 5
- rules — AGENTS.md
- client — ../src_code (repo git riêng của app "AI Video Factory"): `README.md`, `apps/desktop/package.json`, `apps/desktop/src-tauri/`, `apps/ai-engine/`

## Notes

- Open question (đã giải quyết bằng Decision ngay dưới): nền tảng và ngôn ngữ của phần mềm khách hàng (PRD mục 8 câu 1). Chặn Story 4.2–4.6.
- Decision (2026-12-09): phần mềm khách hàng là app desktop "AI Video Factory" ở `../src_code` (repo git riêng). Ứng dụng Tauri 2: giao diện React 19 + TypeScript + Vite (`apps/desktop`), lõi Rust (`apps/desktop/src-tauri`), kèm `ai-engine` Python (FastAPI, `apps/ai-engine`); chỉ build cho macOS trên Apple Silicon. Đã đối chiếu `README.md` và các `package.json` của repo đó. Hết chặn Story 4.2–4.6; thứ tự epic trong `tickets.toml` giữ nguyên. Ghi cùng ngày ở Notes của initiative.
- Open question: SDK license viết bằng TypeScript chạy trong webview hay Rust trong lõi Tauri; câu trả lời quyết định chỗ xác minh Ed25519, lấy dấu vân tay, lưu token và chặn engine (architecture 8.4, 14). Người dùng (2026-12-09): không tự quyết, Winston (`bmad-agent-architect`) chốt. Hai phương án và đánh đổi ghi ở Notes của Story 4.2 (story đầu tiên cần câu trả lời); build không người giám sát làm theo (b) Rust trong lõi Tauri.
- Open question: engine `apps/ai-engine` không tự kiểm tra license, và bản light của src_code mang mã nguồn engine, nên người cố tình có thể chạy engine trực tiếp mà không qua gate. PRD không có yêu cầu chống can thiệp ngoài FR-66–68. Phương án: (a) ngoài phạm vi Epic 4, ghi rủi ro cho Winston khi chốt ngôn ngữ SDK; (b) engine kiểm tra license qua lõi Tauri (cần sửa engine, trái C7). Build không người giám sát làm theo (a). Không chặn build.
- Decision (2026-12-10): Không cần `prd-epic`, `ux-epic`: epics.md › Epic 4, PRD 5.7–5.8, architecture 7.2–8.5 và ux-design mục 4 đã chốt hợp đồng API, luồng UX 4.1 và nội dung từng màn hình; màn hình dựng theo giao diện sẵn có của app (UX 4: "Thiết kế theo nền tảng của phần mềm, nhưng giữ đúng nội dung và luồng"). `arch-epic` và việc cập nhật PRD mục 8 câu 1, khối ⚠ của epics.md, architecture 8.4, 14 (Boundaries) chưa làm: người dùng yêu cầu chia và build mọi epic không người giám sát, nên chia ngay; câu chưa chốt ghi Open question ở Notes của story kèm phương án build giả định. Đề xuất Winston và John ở chat mới.
- Decision (2026-12-10): Chia đúng 6 story của epics.md › Epic 4, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `4.2` là Story 4.2).
- Decision (2026-12-10): Thứ tự build 4.1 → 4.2 → 4.3 → 4.5 → 4.4 → 4.6. Story 4.5 lên trước 4.4 vì 4.5 dựng khối thanh toán từ `/renewal-info` và đăng xuất mà nút Gia hạn, Đăng xuất của 4.4 dùng lại, và vì 4.5 là đường chặn nên làm sớm; 4.6 sau 4.4 vì cùng sửa vùng trên cùng của app chính (banner, dòng gợi ý cập nhật).
- Decision (2026-12-10): Phần dùng chung: Story 4.2 dựng mô-đun license trong app (địa chỉ API, `PUBLIC_KEYS` `k1` và `k2`, dấu vân tay, Keychain, gọi API, xác minh envelope, login) và màn hình Đổi mật khẩu chế độ bắt buộc, kèm màn hình chặn tạm tối thiểu cho kết quả đăng nhập; Story 4.3 thêm check, heartbeat, offline grace, chống chỉnh giờ, splash và mở rộng màn hình chặn tạm đó thành bộ định tuyến UX 4.1 cho `EXPIRED`, `PENDING_PAYMENT`, `LOCKED`, `DELETED`, `UPDATE_REQUIRED`; Story 4.5 thay màn hình tạm hết hạn / khóa, dựng khối thanh toán và đăng xuất; Story 4.4 banner, Thông tin tài khoản, đổi mật khẩu chế độ thường; Story 4.6 thay màn hình tạm `UPDATE_REQUIRED`, dòng gợi ý cập nhật, hộp thông báo.
- Decision (2026-12-10): `after`: 4.1 sau 3.1, 3.2, 3.3, 3.6 (server giả theo đúng API thật, kiểm tra thêm với API dev); 4.2 sau 4.1, 3.1 (khóa `k1`, `k2`), 3.2 (login), 3.6 (`/meta`, logo, change-password); 4.3 sau 4.1, 4.2, 3.3; 4.5 sau 4.3, 3.6; 4.4 sau 4.2, 4.3, 4.5, 3.6; 4.6 sau 4.3, 4.4, 3.4, 3.5. Chỉ ghim chéo sang Epic 3: epic này chỉ khai báo chờ epic 3, phần Epic 1, 2 đã nằm trong `after` của các story Epic 3.
- Decision (2026-12-10): Không ticket nào `hitl`, không đặt `plan_checkpoint`, `done_checkpoint` (người dùng yêu cầu build mọi epic không người giám sát). Mọi tiêu chí kiểm được bằng test tự động (server giả, đồng hồ giả, mock lệnh Tauri, test Keychain tự dọn). Chạy app thật, quyền Keychain của bản dev không ký, chỉnh giờ hệ thống thật, quét QR bằng app ngân hàng ghi ở Notes của story để người dùng làm sau; Story 7.5 nghiệm thu trên app thật.
- Decision (2026-12-10): Nơi làm: Story 4.1 trong repo license-system (`client-sdk/`). Story 4.2–4.6 trong repo src_code, commit trên một nhánh riêng của Epic 4 ở worktree riêng của src_code; ticket và plan vẫn ở `_bmad-output` của license-system.
- Assumption: nhánh của Epic 4 trong src_code tạo từ đầu nhánh đang phát triển `phase3/tts-quality-core` (`master` chậm hơn 31 commit), ở một git worktree riêng, vì bản checkout chính của src_code đang có thay đổi chưa commit của người khác; gộp nhánh do người dùng quyết.
- Decision (2026-12-10): `deferred-work.md` không có mục nào thuộc Epic 4. Nhận từ Epic 3: `PUBLIC_KEYS` `k1` và `k2` phía phần mềm (Story 3.1 TCCN 5) cho Story 4.1, 4.2; `PROTOCOL.md` cho 4.1; offline và chống chỉnh giờ phía phần mềm (Boundaries của Story 3.3) cho 4.1, 4.3; `/renewal-info` thiếu ngân hàng hoặc gói mặc định (Open question của Story 3.6, phương án (a)) cho 4.5; màn hình cập nhật (Story 3.4) và hộp thông báo (Story 3.5) cho 4.6.
- Decision (2026-12-10): Requirements R4 của initiative chưa liệt kê FR-62, FR-71, FR-72, FR-74 phần client dù bảng phủ epics.md gán chúng cho Story 4.3–4.6; R3–R6 của epic này đã ghi. Không sửa file initiative trên nhánh này vì nhánh Epic 6 chạy song song cũng sửa file và memlog của initiative; bổ sung khi gộp nhánh.
- Source conflict (xử lý theo Decision 2026-12-09 và 2026-12-10 ở trên): PRD mục 8 câu 1, khối ⚠ của epics.md › Epic 4 và architecture 14 ("port sang ngôn ngữ thật của mình khi đã chốt nền tảng") vẫn coi nền tảng phần mềm là chưa chốt, architecture 8.4 chỉ có bảng gợi ý cho mọi nền tảng, trái Decision 2026-12-09. Ticket theo Decision 2026-12-09; cập nhật tài liệu nằm ngoài epic này (Boundaries).
- Source conflict (đã giải quyết bằng Decision 2026-12-09 ở trên): `docs/COMMERCIAL_DISTRIBUTION_ROADMAP.md` của src_code ghi "No paid licensing, activation servers or user accounts are in scope". Quyết định của người dùng sau đó thắng; Story 4.3 sửa câu đó trong src_code.
