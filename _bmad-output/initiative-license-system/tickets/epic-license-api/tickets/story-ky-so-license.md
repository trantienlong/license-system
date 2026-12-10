---
id: 1
type: story
title: "Ký số license"
parent: epic-license-api
covers: [R1]
after: ['1.9', '2.8']
refined: true
hitl: false
risk: high
---

# Ký số license

## Description

Server có cặp khóa Ed25519 sinh bằng `cli generate-keys` (kể cả khóa dự phòng `k2`), ký mọi envelope license bằng `LicenseSigner`, và Admin xem, sao chép khóa công khai hiện hành ở trang Cấu hình để nhúng vào phần mềm. Story 3.3 và 3.2 ký envelope bằng `LicenseSigner` của story này; thiếu khóa thì API dừng ngay khi khởi động thay vì chạy mà không ký được.

## Requirements

1. **Sinh cặp khóa** (R1; TCCN 1; architecture 8.2)
   **Given** đường dẫn khóa bí mật chưa có file
   **When** chạy `pnpm --filter api cli generate-keys`
   **Then** file PEM khóa bí mật Ed25519 được ghi ra đường dẫn đó với quyền 600
   **And** CLI in khóa công khai dạng base64 của 32 byte thô (44 ký tự) kèm `kid`, không in khóa bí mật

2. **Ký và xác minh** (R1; TCCN 2; architecture 8.1, 13)
   **Given** một payload JSON có `v: 1`
   **When** gọi `LicenseSigner.sign(payload)`
   **Then** kết quả là `{kid, license, sig}`: `license` là base64url của JSON payload, `sig` là base64url của chữ ký 64 byte trên các byte UTF-8 của `license`
   **And** `crypto.verify` với khóa công khai xác minh đúng; sửa 1 byte của `license` hoặc `sig` thì xác minh thất bại (unit test)

3. **Xem khóa công khai** (R1; TCCN 3; FR-134; UX 3.12)
   **Given** API chạy với khóa `k1`
   **When** ADMIN gọi `GET /api/admin/settings/public-key`, rồi mở trang Cấu hình
   **Then** API trả `{kid: "k1", publicKey}` đúng khóa công khai của file khóa đang dùng
   **And** card "Khóa công khai" hiện chuỗi đó trong ô chỉ đọc và nút "Sao chép" dùng được

4. **Thiếu khóa thì không khởi động** (R1; TCCN 4)
   **Given** `LICENSE_PRIVATE_KEY_PATH` trỏ tới file không tồn tại, hoặc biến không được đặt
   **When** khởi động API
   **Then** API dừng với thông báo nêu biến `LICENSE_PRIVATE_KEY_PATH`, không lắng nghe cổng nào
   **And** thông báo không chứa nội dung khóa

5. **Khóa dự phòng `k2`** (R1; TCCN 5; architecture 8.2, 8.3)
   **Given** đã có `k1`
   **When** chạy `generate-keys` cho `kid` `k2` ra một đường dẫn khác, rồi khởi động API với `LICENSE_ACTIVE_KID=k2` và khóa `k2`
   **Then** envelope ký ra có `kid` `k2` và xác minh được bằng danh sách khóa công khai `{k1, k2}`
   **And** envelope ký bằng `k1` trước đó vẫn xác minh được bằng cùng danh sách

6. **Phân quyền và bí mật** (R1; C2, C5; architecture 11)
   **Given** STAFF đăng nhập
   **When** gọi `GET /api/admin/settings/public-key`, và chạy ma trận phạm vi
   **Then** STAFF nhận 403; ma trận có dòng cho route này (STAFF 403, ADMIN 200)
   **And** không endpoint nào trả khóa bí mật; khóa bí mật không có trong log, audit hay git

## Boundaries

- Envelope cụ thể (trạng thái, nonce, `offlineValidUntil`) của check, heartbeat: Story 3.3; của login: Story 3.2.
- Nhúng `PUBLIC_KEYS = {k1, k2}` vào phần mềm (phần cuối TCCN 5): Story 4.1 và Epic 4. `client-sdk/PROTOCOL.md`: Story 4.1 (TCCN 5).
- Sinh khóa production và cất ngoại tuyến (`docs/VAN-HANH.md`): Story 7.3.
- Must not change: repo vừa clone vẫn chạy được bằng `pnpm install && pnpm dev` (Story 1.1); các lệnh CLI có sẵn (`seed-admin`, `reset-admin-password`) giữ nguyên hành vi.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 3, Story 3.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 2 (ADR-7), 8.1, 8.2, 8.3, 11, 12 (biến môi trường, lệnh vận hành), 13
- design — docs/planning/ux-design.md mục 3.12 (Cấu hình, Khóa công khai)
- prd — docs/planning/PRD.md mục 5.7 (FR-68), 5.15 (FR-134)
- decision — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Notes (Decision 2026-12-10 về TCCN 5 và `PROTOCOL.md`)

## Notes

- Biến mới `LICENSE_PRIVATE_KEY_PATH`, `LICENSE_ACTIVE_KID` (mặc định `k1`) thêm vào `envSchema` (`apps/api/src/config/env.ts`), `.env.example` và architecture mục 12; cập nhật fixture `VALID_ENV` của `apps/api/src/main.spec.ts` và kiểm tra `.env.example` của `env.spec.ts`. `.env` cũ thiếu biến bắt buộc mới sẽ làm API không khởi động: ghi rõ trong `.env.example`.
- Assumption: `pnpm dev` tự sinh khóa dev ở đường dẫn của `.env.example` (ví dụ `./keys/license_ed25519.pem`, `keys/` và `*.pem` đã có trong `.gitignore`) khi chưa có file, giống `scripts/ensure-env.mjs` tạo `.env`; e2e sinh khóa tạm trong global setup và đặt biến cho mọi file test. Không commit khóa (AGENTS.md quy tắc 9).
- Assumption: `generate-keys` nhận `--kid <kid>` (mặc định `LICENSE_ACTIVE_KID`) và `--out <path>` (mặc định `LICENSE_PRIVATE_KEY_PATH`), từ chối ghi đè file đã có (mất `k1` làm mọi bản phần mềm đã phát hành hỏng xác minh), PEM PKCS#8.
- CLI hiện kiểm `DATABASE_URL` trước khi chạy lệnh (`apps/api/src/cli/main.ts`, `runCli` ở `run-cli.ts`): `generate-keys` không cần DB nên phải chạy được khi chưa có `DATABASE_URL`; thêm lệnh vào `CLI_USAGE`.
- Assumption: file khóa không đọc được hoặc không phải khóa Ed25519 cũng làm API dừng như TCCN 4.
- `PublicKeyCard` (`apps/admin/src/pages/settings/public-key-card.tsx`) đang để trống và không gọi API; test Story 1.9 ở `settings-page.test.tsx` khẳng định không gọi `/settings/public-key`: story này đổi test đó. Story 2.8 sửa cùng trang và cùng file test (khối xem trước QR ở Card Ngân hàng), nên story này làm sau 2.8. Chú thích của card ghi "PEM", nhưng khóa công khai hiện ra là base64 32 byte thô (architecture 8.2, 8.3), đúng chuỗi phần mềm nhúng.
- Controller cấu hình là `@Controller('admin/settings')` với `@Roles(ADMIN)` ở cấp class; route tĩnh `public-key` chưa bị chiếm (Story 1.9).
- Không audit `generate-keys` (không ghi DB). Đọc khóa công khai không thay đổi dữ liệu nên không audit.
- Kiểm tra thêm (risk high): xác minh một envelope do server ký bằng một công cụ độc lập với `node:crypto` (ví dụ `@noble/ed25519` chạy một lần ngoài repo, không thêm vào dependency, hoặc OpenSSL 3), dùng khóa công khai base64 do CLI in ra; ghi kết quả vào Dev Notes.
