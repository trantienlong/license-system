---
title: 'Story 3.1: Ký số license'
type: feature
ticket: '1'
created: '2026-12-12'
status: built
baseline_revision: 'c8d42bf11ea2d962f3bc557d1a91c0eeb791ad19'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-ky-so-license.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Server chưa có khóa Ed25519 nào: không ký được envelope license (Story 3.3, 3.2 cần), không có `cli generate-keys` (cả khóa dự phòng `k2`), trang Cấu hình có card "Khóa công khai" trống, và API vẫn khởi động khi thiếu khóa (FR-68, FR-134, ADR-7).

**Approach:** Thêm `LICENSE_PRIVATE_KEY_PATH`, `LICENSE_ACTIVE_KID` vào env; `main()` nạp và kiểm tra file khóa trước khi tạo Nest (sai thì dừng, nêu tên biến); `LicenseSigner` (`node:crypto`) ký `{kid, license, sig}` theo architecture 8.1; `cli generate-keys [--kid] [--out]` ghi PEM PKCS#8 quyền 600 và in khóa công khai base64 32 byte; `GET /api/admin/settings/public-key` (ADMIN) trả `{kid, publicKey}` và card Khóa công khai hiện chuỗi đó kèm nút Sao chép.

## Boundaries & Constraints

**Always:**
- Chỉ `node:crypto` (ADR-7, C8): không thêm dependency. Ký `crypto.sign(null, Buffer.from(license, 'utf8'), privateKey)`; `license = base64url(UTF-8 JSON.stringify(payload))`, `sig` base64url 64 byte, không padding.
- Khóa công khai = 32 byte thô dạng base64 chuẩn (44 ký tự), lấy từ JWK `x` của `createPublicKey(privateKey)`; đây là chuỗi phần mềm nhúng (8.2, 8.3), không phải PEM.
- Mọi lỗi khóa khi khởi động là `EnvValidationError` một dòng `- LICENSE_PRIVATE_KEY_PATH: …` (được phép nêu đường dẫn); không bao giờ chứa nội dung file, PEM hay byte khóa; không stack trace; `createApp` không được gọi.
- Đường dẫn khóa tương đối tính từ thư mục chạy api (như `UPLOAD_DIR`), cả ở env và `--out`.
- `generate-keys` không cần DB (chạy khi chưa có `DATABASE_URL`, không tạo Prisma), không ghi đè file đã có (kể cả race: `flag: 'wx'`), không in khóa bí mật, không audit.
- Khóa bí mật không vào git, log, audit, phản hồi API. Khóa test sinh vào thư mục tạm, không bao giờ trong repo.

**Never:**
- Không dựng payload envelope (trạng thái, nonce, `offlineValidUntil`), check, heartbeat, login: Story 3.3, 3.2. Không tạo `client-sdk/PROTOCOL.md`, không nhúng `PUBLIC_KEYS` (Story 4.1, Epic 4). Không viết `docs/VAN-HANH.md` (Story 7.3).
- Không đổi hành vi `seed-admin`, `reset-admin-password`, các route `/settings/*` khác, `GET /settings/public`.
- Không thêm mã lỗi, audit action, bảng hay migration. Không chạm checkout chính hay `.env`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Sinh `k1` (TCCN 1) | chưa có file ở `LICENSE_PRIVATE_KEY_PATH` (thư mục cha chưa có); `generate-keys` | PEM `BEGIN PRIVATE KEY` (PKCS#8, Ed25519), quyền `0o600`; stdout có `kid: k1` và `publicKey: <44 ký tự>` khớp file; stdout/stderr không có PEM | exit 0 |
| Sinh `k2` (TCCN 5) | `--kid k2 --out <đường dẫn khác>` | file mới; stdout `kid: k2` | exit 0 |
| Không có DB | `generate-keys` với env `{}` + `--out` | chạy, không gọi `createPrisma` | exit 0 |
| Ghi đè | file đã có | file giữ nguyên byte | exit 1, nêu đường dẫn và bảo chọn `--out` khác |
| Thiếu đích | không `--out`, không `LICENSE_PRIVATE_KEY_PATH` | không ghi gì | exit 1, nêu `LICENSE_PRIVATE_KEY_PATH` |
| Đối số sai | cờ lạ; `--kid`/`--out` thiếu giá trị; kid `k 1` | không ghi gì | exit 1 + cách dùng |
| Ký (TCCN 2) | `sign({ v: 1, … })` (có chữ tiếng Việt) | `{kid, license, sig}` đúng ba khóa; decode `license` ra đúng payload; `crypto.verify` bằng khóa từ base64 thô → true | — |
| Sửa 1 byte (TCCN 2) | đổi 1 byte của `license` hoặc của `sig` | verify → false | — |
| Khóa công khai (TCCN 3) | ADMIN `GET /api/admin/settings/public-key` | 200 đúng `{kid:'k1', publicKey}` của file khóa đang dùng; không có trường khác | — |
| Phân quyền (TCCN 6) | STAFF; không token | — | 403 `FORBIDDEN`; 401 `UNAUTHORIZED` |
| Thiếu biến (TCCN 4) | `LICENSE_PRIVATE_KEY_PATH` không đặt / rỗng | không tạo Nest, không listen | exit 1, `- LICENSE_PRIVATE_KEY_PATH: thiếu` |
| Thiếu file (TCCN 4) | đường dẫn không tồn tại | như trên | exit 1, nêu biến, đường dẫn và lệnh `generate-keys` |
| File sai | rác; PEM RSA; PEM khóa công khai; thư mục | như trên | exit 1, nêu biến, không chứa nội dung file |
| Kid sai | `LICENSE_ACTIVE_KID='k 1'` | như trên | exit 1, `- LICENSE_ACTIVE_KID: …` |
| Xoay khóa (TCCN 5) | API chạy với `LICENSE_ACTIVE_KID=k2` + file `k2` | public-key trả `k2`; envelope `kid` `k2` xác minh được bằng `{k1, k2}`; envelope `k1` ký trước đó vẫn xác minh được; đổi `kid` sai khóa → false | — |

</intent-contract>

## Code Map

- `apps/api/src/config/env.ts` -- `envSchema` (thứ tự khóa = thứ tự dòng lỗi), helper `invalid()`, `UPLOAD_DIR` mẫu `transform(resolve)`; `EnvValidationError(issues)`; `loadEnv` thuần (không IO, giữ như vậy). Thêm hai biến sau `UPLOAD_DIR`.
- `apps/api/src/config/env.spec.ts` -- `VALID`, hai test `toEqual` đủ khóa (dòng 42–80), "reports every invalid variable" (liệt kê theo thứ tự schema), `readEnvExample()`; mẫu describe theo biến (`UPLOAD_DIR` dòng 266).
- `apps/api/src/main.ts` -- `main(rawEnv, out, createApp)`: `loadEnv` rồi tạo Nest; bắt `EnvValidationError` → `out.error(message)`, trả 1. `main.spec.ts` -- `VALID_ENV`, `fakeApp()`, mẫu test "exits 1 naming … without creating Nest".
- `apps/api/src/cli/main.ts` -- kiểm `DATABASE_URL` trước mọi lệnh rồi `runCli`. `cli/run-cli.ts` -- `CLI_USAGE`, `usageError`, switch lệnh, `describeFailure`. `run-cli.spec.ts:39` đang coi `generate-keys` là lệnh lạ (phải bỏ); `untouchablePrisma()` chứng minh không chạm DB. `cli/main.spec.ts` mẫu `createPrisma` mock.
- `apps/api/src/modules/settings/settings.controller.ts` -- `@Controller('admin/settings')`, `@Roles(ADMIN)` cấp class; thêm `@Get('public-key')`. `settings.module.ts` imports `FilesModule`; thêm module ký. Không có spec controller dựng tay.
- `apps/api/src/config/config.module.ts` -- token `ENV` (global) để inject `Env` vào factory.
- `apps/api/test/setup/global-setup.ts` -- nạp `.env` rồi `.env.example` (không ghi đè), đặt `process.env.DATABASE_URL`; biến đặt ở đây tới mọi file e2e. `test/support/create-test-app.ts` (ConfigModule đọc `process.env` lúc compile), `support/scope-actors.ts`, `support/admin-users.ts`; mẫu e2e: `test/settings-api.e2e-spec.ts`.
- `apps/api/test/scope-matrix.e2e-spec.ts:263` -- cuối `ROWS`; mẫu dòng chỉ ADMIN `{ staffA: 403, staffB: 403, admin: 200 }`.
- `scripts/ensure-env.mjs` -- `pnpm dev` chạy sau `db:up`, tạo `.env` từ `.env.example`; mở rộng để sinh khóa dev.
- `.env.example`, `.gitignore` (đã có `*.pem`, `keys/`) -- `env.spec` đọc `.env.example`.
- `packages/shared/src/schemas/settings.ts` -- kiểu response cấu hình (`PublicSettings` dòng 176); thêm `LicensePublicKey`.
- `apps/admin/src/api/settings.ts` -- `SETTINGS_KEY`, mẫu `fetchX` + `useX`. `pages/settings/public-key-card.tsx` (đang nhận prop rỗng, chú thích "PEM" sai), `settings-page.tsx` (docstring nhắc Story 3.1), `settings-query-body.tsx` (Skeleton / Alert; cần refetch khi mount nên không đặt `staleTime: Infinity`), `components/qr-modal.tsx:31` (mẫu chặn `navigator.clipboard` không có).
- `apps/admin/src/pages/settings/settings-page.test.tsx` -- `settingsApi` (switch `"<method> <url>"`), `card(title)`, `renderLoaded`; test đầu (dòng 164) khẳng định KHÔNG gọi `/settings/public-key`: đổi. Mock clipboard: `qr-modal.test.tsx:56`.
- `docs/planning/architecture.md` mục 12 -- khối biến đã có hai biến; thêm đoạn mô tả và tùy chọn `generate-keys`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/src/config/env.ts`, `env.spec.ts` -- `LICENSE_PRIVATE_KEY_PATH` bắt buộc, `transform(resolve)` (message "phải là đường dẫn file khóa bí mật Ed25519 (PEM)"); `LICENSE_ACTIVE_KID` mặc định `'k1'`, export `LICENSE_KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/` (message "phải gồm 1–32 ký tự chữ, số, - hoặc _, ví dụ k1"). Spec: cập nhật `VALID` và các `toEqual`, dòng thiếu trong "every invalid variable"; thiếu / rỗng; đường dẫn tương đối; kid mặc định, `k2`, sai; `.env.example` có `./keys/license_ed25519.pem` -- TCCN 4.
- [x] `apps/api/src/modules/license/license-key.ts`, `license-key.spec.ts` -- `loadLicenseSigningKey(path, kid)` (Design Notes) và `rawPublicKeyBase64(key)`. Spec: mọi dòng "File sai" / "Thiếu file" của I/O Matrix, message không chứa nội dung file -- TCCN 4.
- [x] `apps/api/src/modules/license/license-signer.ts`, `license-signer.module.ts`, `license-signer.spec.ts` -- `LicenseSigner` (`sign`, `publicKey`), `SignedEnvelope`; module provider factory từ `ENV`, export `LicenseSigner`. Spec: dòng Ký, Sửa 1 byte (nhiều vị trí, cả `license` và `sig`), `publicKey()` 44 ký tự / 32 byte khớp khóa, xoay `k1`/`k2` với bản đồ `{kid: base64}` -- TCCN 2, 5.
- [x] `apps/api/src/main.ts`, `main.spec.ts` -- sau `loadEnv`, gọi `loadLicenseSigningKey` trong cùng `try` trước `createApp`. Spec: `VALID_ENV` trỏ khóa tạm sinh ở `beforeAll`; các dòng TCCN 4 của I/O Matrix (thiếu biến, thiếu file, RSA PEM, rác, kid sai), `createApp` không gọi, stderr không chứa PEM -- TCCN 4.
- [x] `apps/api/src/cli/generate-keys.ts`, `generate-keys.spec.ts` -- `generateKeys(args, { env, out }): number` (Design Notes). Spec: mọi dòng `generate-keys` của I/O Matrix; quyền `statSync().mode & 0o777 === 0o600`; publicKey in ra = `rawPublicKeyBase64` của file -- TCCN 1, 5.
- [x] `apps/api/src/cli/run-cli.ts`, `run-cli.spec.ts`, `cli/main.ts`, `cli/main.spec.ts` -- `CLI_USAGE` thêm dòng `generate-keys [--kid <kid>] [--out <đường dẫn>]`; `runCli` có `case 'generate-keys'`; `main` chuyển `generate-keys` sang `generateKeys(argv.slice(1), { env, out })` trước khi kiểm `DATABASE_URL`. Spec: bỏ `generate-keys` khỏi danh sách lệnh lạ; `runCli` chạy được với `untouchablePrisma`; `main` với env `{}` exit 0, `createPrisma` không gọi -- TCCN 1.
- [x] `packages/shared/src/schemas/settings.ts` -- `export interface LicensePublicKey { kid: string; publicKey: string }` (`GET /settings/public-key`, base64 32 byte thô).
- [x] `apps/api/src/modules/settings/settings.controller.ts`, `settings.module.ts` -- inject `LicenseSigner`; `@Get('public-key') getPublicKey(): LicensePublicKey` (ADMIN theo class); module import `LicenseSignerModule` -- TCCN 3, 6.
- [x] `apps/api/test/setup/global-setup.ts` -- sau `loadRepoEnv()`: sinh khóa Ed25519 vào `mkdtempSync(join(tmpdir(), 'license-e2e-keys-'))`, quyền 600; đặt đè `LICENSE_PRIVATE_KEY_PATH` và `LICENSE_ACTIVE_KID='k1'`.
- [x] `apps/api/test/support/license-envelope.ts` -- `verifyEnvelope(envelope, publicKeys: Record<string, string>): boolean` (chọn khóa theo `kid`, khóa từ base64 thô qua JWK `{kty:'OKP', crv:'Ed25519', x}`; kid lạ → false), `decodeLicense(envelope)`; dùng lại cho e2e Story 3.2, 3.3.
- [x] `apps/api/test/license-keys.e2e-spec.ts` -- ADMIN 200 đúng thân (so với khóa tính từ file `process.env.LICENSE_PRIVATE_KEY_PATH`; JSON phản hồi không chứa `PRIVATE`, không chứa JWK `d`); STAFF 403 thân `FORBIDDEN`; không token 401; số dòng `AuditLog` không đổi. Xoay khóa: `generateKeys(['--kid','k2','--out', <tmp>])`, đặt tạm `process.env` rồi `createTestApp()` app thứ hai (khôi phục env trong `finally`): public-key trả `k2` + chuỗi CLI in; `app2.get(LicenseSigner).sign(...)` và envelope `k1` của app đầu đều xác minh bằng `{k1, k2}`; envelope `k2` đổi `kid` thành `k1` → false -- TCCN 3, 5, 6.
- [x] `apps/api/test/scope-matrix.e2e-spec.ts` -- `...rows('GET', '/api/admin/settings/public-key', { staffA: 403, staffB: 403, admin: 200 })` kèm chú thích Story 3.1 -- TCCN 6.
- [x] `scripts/ensure-env.mjs` -- sau khi bảo đảm `.env`: lấy `LICENSE_PRIVATE_KEY_PATH` (process.env trước, rồi `.env` qua `util.parseEnv`); có giá trị và file chưa có thì sinh khóa Ed25519 ở `resolve(root, 'apps/api', path)` (thư mục `0o700`, file `0o600`, `flag: 'wx'`, bỏ qua `EEXIST`), in "Đã tạo khóa ký license cho dev ở <đường dẫn tương đối>". Không có biến thì bỏ qua.
- [x] `.env.example` -- khối `LICENSE_PRIVATE_KEY_PATH=./keys/license_ed25519.pem` (chú thích: bắt buộc, tương đối từ `apps/api`, đã gitignore, `pnpm dev` tự sinh khóa dev, production sinh bằng `generate-keys` và cất ngoại tuyến; `.env` tạo trước Story 3.1 thiếu biến này thì thêm dòng này vào `.env`) và `# LICENSE_ACTIVE_KID=k1` (mặc định k1, đổi sang k2 khi xoay khóa).
- [x] `apps/admin/src/api/settings.ts` -- `fetchLicensePublicKey()` (`GET /settings/public-key`) và `useLicensePublicKey()` (key `[SETTINGS_KEY, 'public-key']`, staleTime mặc định).
- [x] `apps/admin/src/pages/settings/public-key-card.tsx`, `settings-page.tsx` -- card tự gọi hook, thân bọc `SettingsQueryBody`; có dữ liệu: dòng phụ "Mã khóa (kid): k1", TextArea chỉ đọc `aria-label="Khóa công khai"` monospace chứa `publicKey`, nút "Sao chép" (thiếu `navigator.clipboard` hoặc lỗi → `message.error` như hiện có; thành công → "Đã sao chép khóa công khai."). Sửa chú thích "PEM" thành base64 32 byte; bỏ câu "chưa có … khóa công khai (Story 3.1)" trong docstring trang -- TCCN 3.
- [x] `apps/admin/src/pages/settings/settings-page.test.tsx` -- handler mặc định `get /settings/public-key` → `{ kid: 'k1', publicKey: PUBLIC_KEY }`; đổi test đầu: ô có đúng chuỗi, `readonly`, có "Mã khóa (kid): k1", nút Sao chép bật, đúng một `GET /settings/public-key`; test mới: bấm Sao chép → `writeText(PUBLIC_KEY)` và "Đã sao chép khóa công khai."; public-key 500 → Alert `ERROR_MESSAGES.INTERNAL_ERROR` trong card, không có nút Sao chép -- TCCN 3.
- [x] `docs/planning/architecture.md` mục 12 -- đoạn sau đoạn `UPLOAD_DIR`: `LICENSE_PRIVATE_KEY_PATH` bắt buộc (PEM PKCS#8 Ed25519, tương đối từ thư mục chạy api, thiếu biến / file / sai loại khóa thì api dừng, thông điệp không in khóa; `pnpm dev` tự sinh khóa dev), `LICENSE_ACTIVE_KID` mặc định `k1`, 1–32 ký tự `[A-Za-z0-9_-]`; dòng lệnh vận hành: `generate-keys [--kid <kid>] [--out <đường dẫn>]` (mặc định `LICENSE_ACTIVE_KID`, `LICENSE_PRIVATE_KEY_PATH`; không ghi đè; không cần DB).
- [x] Kiểm tra độc lập (risk high) -- ký một envelope bằng `LicenseSigner` (khóa do `generate-keys` bản build sinh, ngoài repo, trong scratchpad), xác minh bằng công cụ không dùng `node:crypto` (OpenSSL 3 `pkeyutl -verify -rawin`, hoặc Python `cryptography`/`PyNaCl` qua `uv run --with`, hoặc `@noble/ed25519` cài ngoài repo) dùng khóa công khai base64 CLI in ra; thêm kiểm tra âm (sửa 1 byte → thất bại). Ghi công cụ, lệnh và kết quả vào Implementation Notes. Không thêm dependency.
- [x] Kiểm tra đột biến (risk high, tạm, hoàn lại sau) -- lần lượt: ký trên `JSON` thay vì chuỗi `license`; bỏ kiểm loại khóa `ed25519`; bỏ `flag: 'wx'`/kiểm tồn tại; bỏ `mode`. Mỗi lần ít nhất một spec phải đỏ; ghi kết quả vào Implementation Notes.
- [x] Sau khi xong -- `uv run _bmad/method/scripts/tickets.py --project-root . note epic-license-api 3 "…"` và cùng lệnh cho id 2, mỗi note một dòng nêu: ký bằng `LicenseSigner` (`modules/license/license-signer.ts`, import `LicenseSignerModule`), e2e có khóa `k1` tạm từ global setup và helper `test/support/license-envelope.ts` (`verifyEnvelope`, `decodeLicense`). Ghi vào Implementation Notes.

**Acceptance Criteria:**
- Given repo đã `pnpm --filter api build`, when chạy `pnpm --filter api cli generate-keys --out "$D/k1.pem"` (với `D=$(mktemp -d)`) không có `.env` và không có `DATABASE_URL`, then exit 0, file quyền 600, stdout có `kid: k1` và khóa công khai 44 ký tự; chạy lại cùng lệnh thì exit 1 và file không đổi.
- Given bản build (`apps/api/dist/main.js`) và đủ biến khác hợp lệ (giá trị như `.env.example`, `PORT=3999`), when chạy `node dist/main.js` trong `apps/api` lần lượt với `LICENSE_PRIVATE_KEY_PATH` bỏ trống, trỏ file không tồn tại, trỏ một file không phải khóa Ed25519, then mỗi lần tiến trình thoát mã 1, stderr có dòng `- LICENSE_PRIVATE_KEY_PATH: …`, không có nội dung file, và không có gì lắng nghe cổng 3999.
- Given ADMIN mở trang Cấu hình, when `GET /settings/public-key` trả `{kid:'k1', publicKey}`, then card "Khóa công khai" hiện đúng chuỗi trong ô chỉ đọc, "Mã khóa (kid): k1", và bấm "Sao chép" ghi đúng chuỗi vào clipboard.
- Given `pnpm lint && pnpm typecheck && pnpm test` và `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e`, when chạy, then tất cả xanh, gồm dòng ma trận phạm vi mới (STAFF 403, ADMIN 200).
- Given cây git sau khi build, when `git status --porcelain --ignored` và `git ls-files`, then không có file `.pem`/`keys/` nào được theo dõi; `git check-ignore apps/api/keys/license_ed25519.pem` khớp.

## Implementation Notes

- **Thư viện:** không thêm dependency. Ký, nạp khóa, sinh khóa chỉ dùng `node:crypto`; kiểm tra độc lập chạy ngoài repo (OpenSSL của Homebrew, PyNaCl qua `uv run --no-project --with pynacl`).
- **Quyết định nhỏ:**
  - `LicenseSigner` giữ `kid`, khóa bí mật, khóa công khai trong trường private `#…`: `JSON.stringify(signer)` là `{}`, không hàm nào trả khóa bí mật (có test).
  - `rawPublicKeyBase64` nhận cả khóa bí mật lẫn khóa công khai và ném `TypeError` nếu khóa không phải Ed25519 (lớp chặn thứ hai sau kiểm loại khóa trong `loadLicenseSigningKey`).
  - `generate-keys`: lỗi `mkdirSync` báo riêng (`Không ghi được khóa vào … (mã lỗi …)`), vì `mkdir` đệ quy trả `EEXIST` khi một thư mục cha là file; chỉ `EEXIST` của `writeFileSync` (`flag: 'wx'`) mới là "đã có file, không ghi đè". Cú pháp lệnh (`GENERATE_KEYS_SYNOPSIS`) đặt trong `generate-keys.ts` và `run-cli.ts` import nó (tránh import vòng giá trị). `--kid=k2` dạng gộp bị coi là đối số lạ.
  - Thiếu đích (không `--out`, không `LICENSE_PRIVATE_KEY_PATH`): chỉ in thông điệp nêu `LICENSE_PRIVATE_KEY_PATH` và `--out`, không in cả khối cách dùng.
  - Global setup e2e xóa thư mục khóa tạm bằng `process.once('exit', …)` (jest-e2e không có `globalTeardown`); sau khi chạy không còn `license-e2e-keys-*` trong `$TMPDIR`.
  - Card Khóa công khai: bỏ placeholder "Chưa có khóa công khai." và trạng thái nút bị tắt (giờ luôn có dữ liệu hoặc Skeleton / Alert của `SettingsQueryBody`); thiếu `navigator.clipboard` thì báo lỗi như `QrModal`. Docstring `settings-page.tsx` bỏ luôn câu cũ về Story 2.8 (đã xong) cùng câu về Story 3.1.
- **Kiểm tra độc lập (risk high):** `D=scratchpad/keys.6Qpmui`. Khóa sinh bằng bản build: `env -u DATABASE_URL pnpm --filter api cli generate-keys --out "$D/k1.pem"` → exit 0, quyền `600`, in `kid: k1`, `publicKey: J34KN7xsSpmNPhhvfnVLfXCi6sERyoWwCWwUHxiHDVs=`. Envelope ký bằng `LicenseSigner` của `apps/api/dist` (payload có tiếng Việt). Khóa công khai CLI in ra được dựng thành SPKI DER bằng shell (`printf` tiền tố `302a300506032b6570032100` + `base64 -d`), không qua node.
  - OpenSSL 3.6.0: `openssl pkeyutl -verify -pubin -inkey pub.der -keyform DER -rawin -in license.txt -sigfile sig.bin` → `Signature Verified Successfully` (exit 0). Sửa byte 5 của `license` → `Signature Verification Failure` (exit 1). Sửa byte 40 của `sig` → `Signature Verification Failure` (exit 1). Python (base64url → JSON) giải ra đúng payload.
  - PyNaCl (libsodium) `VerifyKey(base64.b64decode(publicKey)).verify(utf8(license), sig)`: hợp lệ → verified; sửa byte cuối `license` → `BadSignatureError`; sửa byte 0 của `sig` → `BadSignatureError`.
- **Kiểm tra đột biến (tạm, đã hoàn lại; hash file trùng bản sao lưu):** chạy `jest src/modules/license src/cli src/main.spec.ts`.
  - Ký trên `JSON.stringify(payload)` thay vì chuỗi `license` → 2 đỏ (`signs the UTF-8 bytes of the license string…`, `key rotation … verifies envelopes of both kids…`).
  - Bỏ kiểm `asymmetricKeyType !== 'ed25519'` → 4 đỏ (RSA, X25519, EC P-256 ở `license-key.spec`; RSA ở `main.spec`).
  - Bỏ `flag: 'wx'` → 3 đỏ (`refuses to overwrite an existing file…`, `…a non-key file too`, `cli main › runs generate-keys without DATABASE_URL…`).
  - Bỏ `mode` (giữ `chmodSync`): lần đầu **không** đỏ vì `chmodSync` vẫn đặt 600 ngay sau khi ghi. Đã thêm spec `creates the key file with mode 600 from the start, not only after chmod (umask 022)` (`jest.mock('node:fs')` chỉ ghi lại quyền ngay sau `writeFileSync`, umask cố định 022); chạy lại đột biến → 1 đỏ. Bỏ cả `mode` và `chmodSync` → 5 đỏ.
- **Kiểm thử thủ công bản build:** `pnpm --filter @license-system/shared build && pnpm --filter api build`.
  - `generate-keys --kid k2 --out "$D/k2.pem"` → exit 0, `600`, `kid: k2` + 44 ký tự; chạy lại → exit 1, file giữ nguyên (`shasum -c` OK); `--kid 'k 1'` → exit 1 kèm cách dùng.
  - `node dist/main.js` (trong `apps/api`, `env -i`, giá trị như `.env.example`, `PORT=3999`) với `LICENSE_PRIVATE_KEY_PATH` rỗng / `/nonexistent/k.pem` / PEM RSA / file rác / một thư mục: mỗi lần exit 1, stderr đúng dòng `- LICENSE_PRIVATE_KEY_PATH: …`, không có `BEGIN` hay nội dung file, stdout rỗng, `lsof -iTCP:3999 -sTCP:LISTEN` rỗng.
  - Khởi động bản build với khóa hợp lệ (DB `license_test_w2`): `/api/health` 200, `GET /api/admin/settings/public-key` không token 401; đã dừng tiến trình, cổng 3999 trống.
  - `scripts/ensure-env.mjs` chạy trên bản sao bố cục repo trong scratchpad: tạo `.env`, tạo `apps/api/keys/license_ed25519.pem` (thư mục 700, file 600, Ed25519); chạy lại không in gì, khóa giữ nguyên; `LICENSE_PRIVATE_KEY_PATH` trong môi trường thắng `.env`; `.env` cũ không có biến → bỏ qua.
  - `git ls-files | grep -E '\.pem$|(^|/)keys/'` rỗng; `git check-ignore -v apps/api/keys/license_ed25519.pem` → `.gitignore:8:keys/`.
- **Cổng hoàn thành:** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm test` xanh (shared 398, api 758, admin 354, vn-tz 107); `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (30 file, 579 test, gồm `license-keys.e2e-spec.ts` 5 test và 3 dòng ma trận `GET /api/admin/settings/public-key`).
- **Ghi chú cho Story 3.3 và 3.2:** đã chạy `tickets.py note epic-license-api 3 …` và `… 2 …` (ghi vào `## Notes` của `story-kiem-tra-license-va-heartbeat.md` và `story-ang-nhap-phan-mem-thiet-bi-phien-dung-thu-theo-may.md`): ký bằng `LicenseSigner.sign` (`modules/license/license-signer.ts`, import `LicenseSignerModule`), e2e có khóa `k1` tạm từ global setup và helper `test/support/license-envelope.ts` (`verifyEnvelope`, `decodeLicense`).
- **Lưu ý cho người dùng:** `.env` tạo trước story này (máy dev khác, worktree khác) thiếu `LICENSE_PRIVATE_KEY_PATH` nên api dừng với `- LICENSE_PRIVATE_KEY_PATH: thiếu`; `ensure-env.mjs` không sửa `.env` có sẵn, phải thêm dòng `LICENSE_PRIVATE_KEY_PATH=./keys/license_ed25519.pem` (đã ghi trong `.env.example`) rồi chạy lại `pnpm dev` để khóa dev được sinh.

## Plan Change Log

- Thêm một spec ngoài danh sách Tasks (`generate-keys.spec.ts`: quyền 600 ngay sau khi ghi, trước `chmod`) để đột biến "bỏ `mode`" làm spec đỏ như bước Kiểm tra đột biến yêu cầu; không đổi hành vi.

## Review Triage Log

### 2026-12-12 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Dán cả PEM vào `LICENSE_PRIVATE_KEY_PATH` thì `resolve()` biến nó thành "đường dẫn" và lỗi khởi động `không có file khóa ở <cwd>/-----BEGIN PRIVATE KEY-----…` in khóa bí mật ra stderr; `generate-keys` và `ensure-env.mjs` tạo thư mục mang mảnh khóa và in chúng — đã xác minh `env.ts` chỉ `resolve` rồi `license-key.ts` chèn đường dẫn vào thông điệp. Đã sửa: `looksLikeKeyContent` (xuống dòng hoặc `-----BEGIN`) + `KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE` trong `env.ts` (refine trước `resolve`), cùng kiểm ở `generate-keys.ts` (exit 1, nêu `--out`/`LICENSE_PRIVATE_KEY_PATH`, không in giá trị) và bản sao trong `ensure-env.mjs` (bỏ qua sinh khóa, một dòng không in giá trị); spec ở `env.spec.ts`, `main.spec.ts`, `generate-keys.spec.ts`; bản build `node dist/main.js` với PEM dán vào biến → exit 1, không có `BEGIN`.
  - `[low]` `[reject]` `generate-keys`: `chmodSync` lỗi (EPERM trên vài ổ mount) sau khi `writeFileSync` `wx` đã ghi thì báo "Không ghi được khóa", file còn lại, khóa công khai không in, chạy lại bị từ chối ghi đè; `ensure-env.mjs` ném stack trace — có thật nhưng hiếm gặp khi dùng hằng ngày (đích là ổ cục bộ / volume `keys`), và cách sửa là thêm nhánh bắt lỗi riêng cho `chmod` hoặc bỏ `chmod` trái với Design Notes; file đã có quyền ≤ 600 từ `mode`, người vận hành xóa file rồi chạy lại.

## Design Notes

**Nạp khóa** (`license-key.ts`), dùng ở `main()` (kiểm trước Nest) và ở factory của module (đọc lại lúc tạo app; hai lần đọc lúc khởi động là chấp nhận được, giữ `loadEnv` thuần):

```ts
export function loadLicenseSigningKey(path: string, kid: string): LicenseSigningKey {
  let pem: Buffer;
  try { pem = readFileSync(path); }
  catch (err) { throw keyError(isEnoent(err) ? `không có file khóa ở ${path}. Sinh khóa: pnpm --filter api cli generate-keys` : `không đọc được file khóa ở ${path}`); }
  let privateKey: KeyObject;
  try { privateKey = createPrivateKey(pem); } catch { throw keyError(NOT_ED25519(path)); }
  if (privateKey.asymmetricKeyType !== 'ed25519') throw keyError(NOT_ED25519(path));
  return { kid, privateKey, publicKey: rawPublicKeyBase64(privateKey) };
}
// keyError(m) = new EnvValidationError([{ variable: 'LICENSE_PRIVATE_KEY_PATH', message: m }])
```

**Ký:** `sign<T extends { v: number }>(payload: T): SignedEnvelope` — `license = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')`, `sig = sign(null, Buffer.from(license, 'utf8'), key).toString('base64url')`, trả `{ kid, license, sig }` đúng thứ tự đó. `publicKey()` trả `{ kid, publicKey }` (tính một lần khi tạo).

**Module riêng `LicenseSignerModule`** (không nhét vào `SettingsModule`, không `@Global`): Story 3.3 sẽ có `LicenseModule` đọc `SettingsService` (cấu hình license), nếu signer nằm trong `LicenseModule` thì `SettingsModule` ↔ `LicenseModule` thành import vòng. `LicenseSignerModule` chỉ phụ thuộc `ENV`.

**CLI:** `generateKeys` tự phân tích `--kid <v>` / `--out <v>` (mỗi cờ tối đa một lần); kid = `--kid` ?? `env.LICENSE_ACTIVE_KID` (trim, rỗng coi như không đặt) ?? `'k1'`, kiểm `LICENSE_KID_PATTERN`; đích = `resolve(--out ?? env.LICENSE_PRIVATE_KEY_PATH)`. `mkdirSync(dirname, { recursive: true, mode: 0o700 })`, `writeFileSync(path, pem, { mode: 0o600, flag: 'wx' })`, rồi `chmodSync(path, 0o600)` (umask). Lỗi ghi khác → exit 1 với mã lỗi (như `describeFailure`), không ném. Định dạng stdout:

```
Đã ghi khóa bí mật Ed25519 vào <đường dẫn tuyệt đối> (quyền 600). Không commit file này; cất một bản sao ngoại tuyến.
kid: k1
publicKey: <base64 chuẩn của 32 byte thô, 44 ký tự, kết thúc bằng '='>
```

`main` CLI và `runCli` cùng gọi `generateKeys`: `main` cần rẽ trước bước kiểm `DATABASE_URL`, `runCli` giữ là nơi liệt kê đủ lệnh (khớp `CLI_USAGE`).

## Verification

**Commands:**
- `pnpm --filter api exec jest src/config src/main.spec.ts src/cli src/modules/license` -- expected: xanh.
- `pnpm --filter admin exec vitest run src/pages/settings` -- expected: xanh (máy bận: chỉ `Test timed out in 5000ms` thì chạy lại riêng).
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh (nếu admin chỉ timeout: `pnpm -r --workspace-concurrency=1 test`).
- `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test_w2 pnpm --filter api test:e2e` -- expected: xanh, gồm `license-keys.e2e-spec.ts` và dòng `GET /api/admin/settings/public-key` của ma trận. Không dùng `license_test`.
- `D=$(mktemp -d) && pnpm --filter api build && pnpm --filter api cli generate-keys --kid k2 --out "$D/k2.pem"; stat -f %Lp "$D/k2.pem"` -- expected: exit 0, `600`, in `kid: k2` + 44 ký tự; chạy lại exit 1.
- Khởi động bản build với khóa thiếu / sai như AC thứ hai (`cd apps/api && env -i PATH="$PATH" DATABASE_URL=… ADMIN_ORIGIN=http://localhost:5173 JWT_ACCESS_SECRET=… SETTINGS_ENC_KEY=… UPLOAD_DIR=./uploads PORT=3999 LICENSE_PRIVATE_KEY_PATH=/nonexistent/k.pem node dist/main.js; echo $?`, giá trị lấy từ `.env.example`) -- expected: `1`, dòng lỗi nêu biến; `lsof -i :3999` rỗng.
- `git ls-files | grep -E '\.pem$|(^|/)keys/'` -- expected: rỗng.

**Manual checks (if no CLI):**
- Kiểm tra độc lập ở Tasks: envelope xác minh được bằng công cụ ngoài `node:crypto`, bản sửa 1 byte thì không.

## Auto Run Result

Status: built

- **Tóm tắt:** Server có khóa Ed25519 ký license: biến `LICENSE_PRIVATE_KEY_PATH` (bắt buộc), `LICENSE_ACTIVE_KID` (mặc định `k1`); api kiểm file khóa trước khi tạo Nest (thiếu biến / file / sai loại khóa / dán nội dung khóa → exit 1, nêu biến, không in khóa); `LicenseSigner` ký `{kid, license, sig}` theo 8.1 (`LicenseSignerModule` riêng); `cli generate-keys [--kid] [--out]` ghi PEM PKCS#8 quyền 600, không ghi đè, không cần DB, in `kid` + khóa công khai base64 32 byte; `GET /api/admin/settings/public-key` (ADMIN) và card Khóa công khai có nút Sao chép; `pnpm dev` tự sinh khóa dev; e2e dùng khóa `k1` tạm.
- **File:**
  - `apps/api/src/config/env.ts`, `env.spec.ts` — hai biến mới, `LICENSE_KID_PATTERN`, `looksLikeKeyContent`.
  - `apps/api/src/modules/license/license-key.ts`, `license-signer.ts`, `license-signer.module.ts` (+ spec) — nạp khóa, ký, khóa công khai.
  - `apps/api/src/main.ts`, `main.spec.ts` — kiểm khóa trước Nest.
  - `apps/api/src/cli/generate-keys.ts` (+ spec), `run-cli.ts`, `main.ts` (+ spec) — lệnh `generate-keys`.
  - `apps/api/src/modules/settings/settings.controller.ts`, `settings.module.ts` — route public-key.
  - `packages/shared/src/schemas/settings.ts` — `LicensePublicKey`.
  - `apps/api/test/setup/global-setup.ts`, `test/support/license-envelope.ts`, `test/license-keys.e2e-spec.ts`, `test/scope-matrix.e2e-spec.ts` — khóa tạm, helper xác minh, e2e, dòng ma trận.
  - `apps/admin/src/api/settings.ts`, `pages/settings/public-key-card.tsx`, `settings-page.tsx`, `settings-page.test.tsx` — card Khóa công khai.
  - `scripts/ensure-env.mjs`, `.env.example`, `docs/planning/architecture.md` (mục 12) — khóa dev, biến, tài liệu.
  - Ticket 3.3, 3.2 (`## Notes`) — ghi chú dùng `LicenseSigner` và helper e2e.
- **Review (quick):** 2 phát hiện — 1 patch (medium: dán PEM vào biến đường dẫn làm lộ khóa trong log, đã sửa), 1 reject (low: `chmod` lỗi sau khi ghi, hiếm gặp, sửa cần thêm nhánh hoặc trái Design Notes). Không defer.
- **Follow-up review:** `false` — patch 0 high, 1 medium.
- **Kiểm chứng (sau patch):** `pnpm lint` xanh; `pnpm typecheck` xanh; `pnpm -r --workspace-concurrency=1 test` xanh (shared 398, admin 354, api 765) và `test:vn-tz` 107 xanh; `TEST_DATABASE_URL=…/license_test_w2 pnpm --filter api test:e2e` xanh (30 file, 579 test). Bản build: `generate-keys --kid k2 --out` exit 0, quyền 600, in `kid: k2` + 44 ký tự, chạy lại exit 1; `node dist/main.js` với biến rỗng / file không có / file rác / PEM dán vào biến → exit 1, đúng dòng lỗi, không có `BEGIN`, cổng 3999 trống. `git ls-files` không có `.pem`/`keys/`; `git check-ignore apps/api/keys/license_ed25519.pem` khớp. Kiểm tra độc lập (OpenSSL 3, PyNaCl) và đột biến: xem Implementation Notes.
- **Rủi ro còn lại:** thân khóa base64 dán thành một dòng không có `-----BEGIN` vẫn qua `looksLikeKeyContent` và có thể hiện trong thông điệp "không có file khóa ở …" (cần quy tắc đường dẫn chặt hơn); `.env` tạo trước Story 3.1 thiếu `LICENSE_PRIVATE_KEY_PATH` nên api dừng tới khi thêm dòng trong `.env.example`; `chmod` lỗi sau khi ghi ở `generate-keys` (finding low bị reject).
