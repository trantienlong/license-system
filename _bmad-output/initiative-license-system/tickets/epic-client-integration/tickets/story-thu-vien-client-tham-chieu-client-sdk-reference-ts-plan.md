---
title: 'Story 4.1: Thư viện client tham chiếu (client-sdk/reference-ts)'
type: feature
ticket: '1'
created: '2026-12-13'
status: built
baseline_revision: 'e654ed4fb7cb98be4d8c38253ccc4956f496d70a'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-thu-vien-client-tham-chieu-client-sdk-reference-ts.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred:
  - summary: >-
      Kiểm "cùng lần chạy" của 8.3 (abs của lệch giữa giờ hệ thống và đồng hồ đơn điệu) báo CLOCK_TAMPERED nhầm sau khi máy ngủ hơn 5 phút rồi mở lại lúc mất mạng.
    evidence: |-
      `#offlineState` làm đúng giả mã architecture 8.3 (`abs((now - lastServerTime) - elapsed) > 5min`) và TCCN 8 của Story 4.1. Đồng hồ đơn điệu mặc định `performance.now()` (Node: uv_hrtime → mach_absolute_time trên macOS; WKWebView tương tự; Rust Instant dùng CLOCK_UPTIME_RAW) không chạy khi máy ngủ, nên sau khi gập máy hơn 5 phút, wallElapsed − monoElapsed ≈ thời gian ngủ > 5 phút → CLOCK_TAMPERED thay vì offline grace (FR-66, NFR-03). Architecture 8.4 vừa gợi ý `SystemClock.elapsedRealtime()` (có tính ngủ) vừa `ProcessInfo.systemUptime` / `performance.now()` (không tính). Chưa đo trên máy thật. Cần Winston chốt: app dùng đồng hồ đơn điệu tính thời gian ngủ (mach_continuous_time / CLOCK_MONOTONIC trên macOS, truyền qua `monotonicNow`) hoặc đổi 8.3 thành kiểm một chiều (chỉ giờ lùi so với đồng hồ đơn điệu). Đã ghi note cho Story 4.3.
    location: >-
      client-sdk/reference-ts/src/license-client.ts (#offlineState, mặc định monotonicNow); docs/planning/architecture.md 8.3, 8.4
    severity: medium
---

<intent-contract>

## Intent

**Problem:** Chưa có client tham chiếu hiện thực giao thức license (architecture 8.3) để Story 4.2, 4.3 port vào app "AI Video Factory" và Story 7.4 nghiệm thu; `client-sdk/` mới có README giữ chỗ, chưa có `PROTOCOL.md`.

**Approach:** Package ESM TypeScript `@license-system/client-reference` ở `client-sdk/reference-ts` (thêm vào workspace): `LicenseClient` (login, gate, heartbeat, account, renewal-info, meta, change-password, logout, `onStateChange`), xác minh Ed25519 bằng `@noble/ed25519` + `@noble/hashes`, `SecureStore` (`MemoryStore`, `FileStore`). Test bằng Vitest với server giả và đồng hồ giả; kịch bản TCCN 5–10 là vector JSON sinh bằng script ở `client-sdk/test-vectors/`. `client-sdk/PROTOCOL.md` chép nguyên architecture 7.2 và 8, test so văn bản giữ đồng bộ.

## Boundaries & Constraints

**Always:**
- Hằng số giao thức: offline retry 60 000 ms; dung sai đồng hồ 5 phút (`now < lastServerTime − 5min` → `CLOCK_TAMPERED`; cùng instance: `|(now − anchor.serverTime) − (mono − anchor.mono)| > 5min` → `CLOCK_TAMPERED`); `now > offlineValidUntil` → `OFFLINE_EXPIRED` (bằng thì còn mở). Thứ tự kiểm offline như giả mã 8.3: envelope → xác minh → trạng thái từ chối thì `route(p)` → giờ lùi → cùng lần chạy → hết grace.
- Xác minh: `kid` là khóa riêng (own property) của `publicKeys`; khóa công khai base64 chuẩn 32 byte; `sig` base64url 64 byte; `ed.verify(sig, utf8(license), pub, { zip215: false })` (RFC 8032 strict, giống OpenSSL của api), mọi exception = thất bại; payload JSON, `v === 1`, `nonce` đúng nonce request (offline: bỏ qua so nonce), `fingerprint` đúng máy, `status` thuộc tập của endpoint, `serverTime`/`offlineValidUntil`/`heartbeatSec` đúng kiểu. Chưa xác minh thì không tin trường nào.
- Lõi (`src/` trừ `file-store.ts`) chỉ dùng API chuẩn web (`fetch`, `crypto.getRandomValues`, `TextEncoder`/`TextDecoder`, `atob`/`btoa`, `AbortController`), không `Buffer`, không `node:*`, không import `packages/shared` hay `apps/api` lúc chạy.
- Đồng hồ hệ thống `now()`, đồng hồ đơn điệu `monotonicNow()`, `timers`, `fetch`, `randomBytes`, nguồn ID máy, `appSalt` truyền qua constructor (mặc định `Date.now`, `performance.now`, `globalThis.setTimeout`, `globalThis.fetch`, `crypto.getRandomValues`).
- Nonce: 16 byte ngẫu nhiên base64url không padding (22 ký tự) mỗi request. Dấu vân tay: `sha256(utf8(appSalt + rawId))` hex chữ thường 64 ký tự, tính một lần rồi giữ trong bộ nhớ; không log hay gửi `rawId`.
- Mốc đồng hồ đơn điệu chỉ trong bộ nhớ instance; store chỉ có 3 khóa chuỗi `sessionToken`, `envelope` (JSON), `lastServerTime` (ISO).
- Thư viện mới ghim chính xác: `@noble/ed25519` 3.3.0, `@noble/hashes` 2.5.0 (bản mới nhất ngày 2026-12-13); ghi dòng vào bảng phiên bản architecture mục 3 và Implementation Notes.
- Không commit khóa bí mật nào; script sinh vector chỉ ghi khóa công khai và envelope đã ký; test kiểm file vector không có trường khóa bí mật.

**Never:**
- Không sửa `apps/api`, `packages/shared`, `docs/planning/` (trừ một dòng bảng phiên bản mục 3), repo `../src_code`; không thêm endpoint.
- Không đưa phản hồi không xác minh được, `400`, `404` hay `403` khác `MUST_CHANGE_PASSWORD` vào offline grace; không ghi đè envelope đã lưu bằng phản hồi chưa xác minh.
- Không làm màn hình, Keychain, port sang app: Story 4.2 (login, mô-đun license), 4.3 (gate, heartbeat, offline trong app), 4.4–4.6 (màn hình). Không làm kịch bản nghiệm thu toàn trình (Story 7.4).
- Không dùng `node:crypto` trong lõi, không thêm CLI chạy TS (`tsx`, `ts-node`): script chạy bằng `node` 24 (strip types).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Login OK | 200, envelope ký `k1` đúng nonce, fingerprint | lưu token, envelope, `lastServerTime`; trả `{ state, mustChangePassword }` | – |
| Login từ chối có envelope | 403 `LOCKED`/`DELETED`/`DEVICE_LIMIT`/`TRIAL_USED_ON_DEVICE` | ném `LicenseClientError` đúng `code`; `reason`/`devices` chỉ khi `details.envelope` xác minh được và `status === code` | envelope sai/thiếu → `code: 'INVALID_RESPONSE'`, không `reason`/`devices`; không lưu gì |
| Gate 200 | envelope hợp lệ, mỗi `status` | `open`/`updateRequired`/`expired`/`locked`; lưu envelope; `lastServerTime = max` | – |
| Gate 401 / 403 MCP | `SESSION_REVOKED`… / `MUST_CHANGE_PASSWORD` | xóa 3 khóa + `loginRequired{code}` / `mustChangePassword`, giữ token | – |
| Gate lỗi mạng | fetch ném, hết giờ chờ, 5xx, 429 | offline gate | xem TCCN 6–9 |
| Gate phản hồi sai | 200 không xác minh được, 400, 404, 3xx, 403 khác, body hỏng | `noConnection INVALID_RESPONSE` | không offline, không ghi store |
| Offline không envelope / envelope hỏng | token có, envelope null hoặc sửa 1 byte | `noConnection NETWORK` | không mở app |
| Kết quả cũ sau logout | heartbeat đang bay khi `logout()` | bỏ kết quả (không ghi store, không phát) | – |
| Lỗi API khác | `{ error: { code, message } }` | `LicenseClientError` có `code`, `message`, `status` | body không đọc được: 5xx → `NETWORK`, còn lại → `INVALID_RESPONSE` |

</intent-contract>

## Code Map

- `apps/api/src/modules/license/license-signer.ts` -- chỉ đọc: `license = base64url(JSON)`, `sig = base64url(Ed25519(utf8(license)))`, `{ kid, license, sig }`.
- `apps/api/src/modules/license/license-key.ts` -- chỉ đọc: khóa công khai nhúng = base64 chuẩn của 32 byte thô.
- `packages/shared/src/license-status.ts` -- chỉ đọc: `LicensePayloadV1`, `LicenseUpdateInfo`, `LicenseAnnouncement`, `LicenseEnvelope`, `LICENSE_PAYLOAD_KEYS` (server giả dựng payload đúng thứ tự này).
- `packages/shared/src/schemas/client-license.ts`, `client-auth.ts`, `client-account.ts` -- chỉ đọc: `CLIENT_HEADER`, `CLIENT_NONCE_PATTERN` (`/^[A-Za-z0-9_-]{21}[AQgw]$/`), `FINGERPRINT_PATTERN`, body login, `ClientLoginResponse`, `ClientDeviceSummary`, `ClientAccount`, `ClientRenewalInfo`, `ClientMeta`.
- `apps/api/src/common/auth/client-session.guard.ts` -- chỉ đọc: thứ tự 401 → 400 header → 401 fingerprint → 403 `MUST_CHANGE_PASSWORD`; change-password, logout được miễn 403.
- `apps/api/src/modules/client-auth/client-auth.service.ts` (`reject`, ~dòng 493) -- chỉ đọc: 403 có `details: { envelope, devices? }`; lý do khóa nằm ở `payload.reason`, không ở `details`.
- Route thật: tiền tố `/api/client` + `/auth/login|logout|change-password`, `/license/check|heartbeat`, `/account`, `/renewal-info`, `/meta`, `/logo`.
- `packages/shared/package.json`, `packages/shared/tsconfig.json` -- mẫu cấu hình package Vitest (`TZ=UTC vitest run`, `vitest` 5.1.2, `vite` 8.4.1).
- `apps/admin/tsconfig.json` -- mẫu `customConditions: ["@license-system/source"]` để `import type` từ shared không cần build.
- `packages/shared/src/expiry-vectors.ts` -- mẫu bộ vector dùng chung (Story 2.1).
- `pnpm-workspace.yaml`, `.prettierignore`, `eslint.config.mjs` (đã phủ `**/*.ts` với globals node), `package.json` gốc (`pnpm -r test|typecheck` tự chạy package mới).
- `client-sdk/README.md` -- sửa "Story 3.1 và 4.1" thành Story 4.1, thêm cách chạy.
- `docs/planning/architecture.md` -- mục 3 (bảng phiên bản, thêm 1 dòng), 7.2 và 8 (nguồn chép `PROTOCOL.md`, không sửa).

## Tasks & Acceptance

**Execution:**
- [x] `pnpm-workspace.yaml`, `client-sdk/reference-ts/package.json`, `client-sdk/reference-ts/tsconfig.json`, `pnpm-lock.yaml` -- thêm `client-sdk/*` vào packages; package `@license-system/client-reference` (`private`, `type: module`, `exports` `.` → `./src/index.ts`, `./file-store` → `./src/file-store.ts`; scripts `typecheck` `tsc --noEmit -p tsconfig.json`, `test` `TZ=UTC vitest run`, `vectors` `node scripts/generate-test-vectors.ts`, `smoke` `node scripts/dev-smoke.ts`); deps `@noble/ed25519` 3.3.0, `@noble/hashes` 2.5.0; devDeps `@license-system/shared` `workspace:*`, `@types/node` 24.19.4, `typescript` 6.0.3, `vite` 8.4.1, `vitest` 5.1.2; tsconfig extends base, `module`/`moduleResolution` `nodenext`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noEmit`, `types: ["node"]`, `customConditions: ["@license-system/source"]`, include `src`, `test`, `scripts`; `pnpm install` -- package chạy trong `pnpm lint|typecheck|test` gốc.
- [x] `client-sdk/reference-ts/src/encoding.ts`, `crypto.ts`, `envelope.ts`, `types.ts`, `errors.ts` -- base64url/base64 nghiêm ngặt, `randomNonce`, `fingerprintOf`, `verifyEnvelope(envelope, { publicKeys, fingerprint, expectedNonce, allowedStatuses })` trả payload hoặc `null`; kiểu payload/state/API; `LicenseClientError { code, message, status, devices?, reason?, details }` -- theo Always.
- [x] `client-sdk/reference-ts/src/store.ts`, `src/file-store.ts` -- `SecureStore { get(key): Promise<string|null>; set(key, value): Promise<void>; delete(key): Promise<void> }`, `MemoryStore`; `FileStore(path)`: JSON object, ghi file tạm cùng thư mục quyền 0o600 rồi `rename`, `chmod 600` sau rename, ENOENT → null, ghi tuần tự trong instance -- TCCN 13.
- [x] `client-sdk/reference-ts/src/license-client.ts`, `src/index.ts` -- `LicenseClient` theo Design Notes -- TCCN 1–12.
- [x] `client-sdk/reference-ts/test/support/` (`fake-server.ts`, `fake-clock.ts`, `envelope-factory.ts`) -- khóa `k1`, `k2` sinh trong bộ nhớ mỗi lần chạy test; server giả là `fetch` ghi lại request (method, path, headers, body JSON) và trả phản hồi lập trình được; payload dựng đúng thứ tự `LICENSE_PAYLOAD_KEYS`, nonce/fingerprint lấy từ request; `FakeClock` gộp wall, monotonic, timers (`advance(ms)` chạy timer đến hạn rồi chờ microtask, `setWall(ms)` lệch riêng đồng hồ hệ thống) -- nền cho mọi test.
- [x] `client-sdk/reference-ts/test/*.test.ts` (`login`, `gate`, `session`, `heartbeat`, `account`, `store`, `envelope`) -- một test cho mỗi TCCN 1–4, 11–13 và các dòng I/O matrix không nằm trong vector (logout giữa heartbeat, hết giờ chờ thật qua `AbortController` + `FakeClock`, header của mọi request, 429 login là `RATE_LIMITED`) -- story chưa có test thì chưa xong.
- [x] `client-sdk/reference-ts/test/api-compat.types.ts` -- `import type` từ `@license-system/shared`, khẳng định bằng kiểu (`Equal<A, B>`) payload, update, announcement, envelope, `ClientAccount`, `ClientRenewalInfo`, `ClientMeta`, `ClientDeviceSummary` của thư viện bằng đúng kiểu shared -- server giả và thư viện khớp API thật khi `pnpm typecheck`.
- [x] `client-sdk/reference-ts/scripts/generate-test-vectors.ts`, `client-sdk/test-vectors/gate-vectors.json`, `client-sdk/reference-ts/test/gate-vectors.test.ts` -- script dùng `envelope-factory` sinh cặp khóa mới, chỉ ghi khóa công khai và envelope; mỗi ca TCCN 5–10 (đủ mọi biến thể nêu trong TCCN, gồm 6 kiểu sai của TCCN 5, 7 lỗi mạng + 400/404 của TCCN 10, `EXPIRED` và `LOCKED` của TCCN 9 kể cả giờ lùi trước `expiresAt` và sửa 1 byte) là một case với `store` ban đầu và `steps`; test chạy từng case qua `LicenseClient` + `MemoryStore` + `FakeClock`, và kiểm file không có khóa tên `privateKey`/`secretKey`/`seed` -- Story 4.3 chạy lại cùng vector.
- [x] `client-sdk/PROTOCOL.md`, `client-sdk/reference-ts/test/protocol-sync.test.ts`, `.prettierignore` -- PROTOCOL.md: lời dẫn ngắn (bản sao, tiền tố `/api/client`, sửa architecture rồi chép lại), khối `<!-- BEGIN architecture.md 7.2 -->…<!-- END architecture.md 7.2 -->` và `<!-- BEGIN architecture.md 8 -->…<!-- END architecture.md 8 -->` chép nguyên văn; test cắt 7.2 (từ `### 7.2` đến trước `### 7.3`) và 8 (từ `## 8.` đến trước `## 9.`) của architecture, so chính xác (bỏ khoảng trắng đầu/cuối) với khối tương ứng; thêm `client-sdk/PROTOCOL.md` và `client-sdk/test-vectors/*.json` (file sinh) vào `.prettierignore` -- TCCN 14.
- [x] `client-sdk/reference-ts/scripts/dev-smoke.ts`, `client-sdk/README.md` -- script đọc env `LICENSE_API_URL`, `LICENSE_KID`, `LICENSE_PUBLIC_KEY`, `LICENSE_USERNAME`, `LICENSE_PASSWORD`, `LICENSE_NEW_PASSWORD`, `LICENSE_STORE_PATH`: login → (nếu `mustChangePassword`: gate phát `mustChangePassword` → `changePassword({ newPassword })`) → gate → một heartbeat (timers truyền vào rút chu kỳ còn 1 s) → `getAccount` → `getRenewalInfo` → `getMeta` → logout, in từng trạng thái, không in token/mật khẩu; README: Story 4.1, cách chạy test, sinh vector, smoke, thử offline/chỉnh giờ thủ công.
- [x] `docs/planning/architecture.md` -- chỉ thêm dòng bảng phiên bản mục 3: `@noble/ed25519 · @noble/hashes (Story 4.1, client-sdk/reference-ts; ngoài danh sách: xác minh Ed25519, SHA-512 và SHA-256 của dấu vân tay chạy được cả ngoài Node)` `3.3.0 · 2.5.0`, rồi kiểm test so văn bản vẫn xanh.
- [x] Kiểm tra đột biến (sửa tạm, hoàn lại, `git diff` sạch): (1) bỏ so `nonce` ở gate online; (2) cho `INVALID_RESPONSE` rơi về offline grace; (3) bỏ kiểm giờ lùi 5 phút; (4) bỏ kiểm `status` envelope offline (cho `EXPIRED` mở app). Mỗi đột biến phải làm đỏ ít nhất một test; ghi kết quả vào Implementation Notes.
- [x] Kiểm tra với API thật (Implementation Notes ghi kết quả): `pnpm --filter api build`; `prisma migrate deploy` lên `postgresql://license:license@localhost:5433/license_test_w2`; khóa dev sinh vào scratchpad (`cli generate-keys --out <scratchpad>/k1.pem`); chạy `node apps/api/dist/main.js` với env đặt trên dòng lệnh (DB `_w2`, `PORT=3141`, `ADMIN_ORIGIN`, `JWT_ACCESS_SECRET`, `SETTINGS_ENC_KEY` giá trị dev của `.env.example`, `LICENSE_PRIVATE_KEY_PATH`), `cli seed-admin`, tạo khách `TRIAL` qua `/api/admin/customers`, chạy `pnpm --filter @license-system/client-reference smoke`, dừng api. Khác định dạng thì sửa server giả theo API thật. Không dùng DB khác `_w2`, không tạo `.env`. Docker/DB không chạy được thì ghi "chưa chạy" kèm lý do và để lại cho người dùng.

**Acceptance Criteria:** (đủ 14 TCCN của story; vector phủ 5–10)
- Given server giả ký `k1`, client `{k1,k2}` + `MemoryStore`, app `1.0.0`, when `login` đúng, then request có đủ 7 trường body (fingerprint = `sha256(appSalt+rawId)`, nonce mới khớp `CLIENT_NONCE_PATTERN`), store có token, envelope, `lastServerTime`, kết quả có trạng thái theo envelope và `mustChangePassword`.
- Given lần lượt `401 INVALID_CREDENTIALS`, `429`, `409`, `403 DEVICE_LIMIT` (envelope đúng), `403 LOCKED` (envelope đúng), `403 LOCKED` (envelope sửa 1 byte), when `login`, then lỗi đúng `code`, `devices`/`reason` chỉ khi envelope xác minh được, ca sửa byte là `INVALID_RESPONSE` không lý do, store luôn rỗng.
- Given token, when check trả lần lượt 7 trạng thái của TCCN 3, then `onStateChange` phát `open`(warn, daysLeft, expiresAt, announcements, update), `open`, `updateRequired`(update), `expired`, `expired`, `locked`(reason), `locked`; store giữ envelope mới nhất và `lastServerTime` = max; không token thì `loginRequired` và 0 request.
- Given token, when check trả 401 ×3 mã / 403 `MUST_CHANGE_PASSWORD`, then 3 khóa bị xóa + `loginRequired{code}` / `mustChangePassword` giữ token, và sau `changePassword({ newPassword })` gate phát `open`.
- Given các ca vector TCCN 5–10, when chạy `gate-vectors.test.ts`, then mọi trạng thái phát ra và store sau mỗi bước khớp vector (k2 nhận; 6 kiểu sai → `INVALID_RESPONSE` không đổi store; offline T+2h còn 22h, retry 60 s rồi online; `OFFLINE_EXPIRED`; `NETWORK`; `CLOCK_TAMPERED` ×2 và mở ở T−4 phút; envelope từ chối không vượt; 7 lỗi mạng → offline, 400/404 → `INVALID_RESPONSE`).
- Given `open` với `heartbeatSec` 300, when `startHeartbeat()` và tua 300 s ×3 với `ACTIVE`, `ACTIVE`+120, `LOCKED`, then mỗi chu kỳ đúng 1 `POST /license/heartbeat` nonce mới, chu kỳ sau dài 120 s, `LOCKED` phát `locked` và dừng; lỗi mạng giữ `open` offline khi grace hợp lệ, ngược lại `noConnection`; sau `stopHeartbeat()` 0 request khi tua tiếp.
- Given token, when `getAccount`, `getRenewalInfo`, `changePassword`, `logout` (kể cả mất mạng), then request có `Authorization`, `X-App-Version`, `X-Device-Fingerprint` (login, meta không có `Authorization`), trả đúng dữ liệu, lỗi API thành `LicenseClientError.code`, logout xóa 3 khóa và phát `loginRequired`.
- Given `FileStore` file tạm, when login, client mới cùng file, gate, logout, then file quyền 600, client mới gate được bằng dữ liệu đã lưu, sau logout file không còn 3 khóa.
- Given `PROTOCOL.md`, when `pnpm test`, then test so văn bản xanh; sửa 1 ký tự trong khối 8 của PROTOCOL.md thì test đỏ.

## Implementation Notes

**File đã thêm / sửa**
- Mới: `client-sdk/reference-ts/` (package `@license-system/client-reference`: `src/` encoding, crypto, envelope, types, errors, store, file-store, license-client, index; `test/` 9 file test + `api-compat.types.ts` + `support/` fake-server, fake-clock, envelope-factory, harness; `scripts/` generate-test-vectors, dev-smoke; `tsconfig.json`, `tsconfig.compat.json`), `client-sdk/PROTOCOL.md`, `client-sdk/test-vectors/gate-vectors.json` (30 ca, file sinh).
- Sửa: `pnpm-workspace.yaml` (thêm `client-sdk/*`), `pnpm-lock.yaml`, `.prettierignore` (PROTOCOL.md, `test-vectors/*.json`), `client-sdk/README.md` (Story 4.1, cách chạy test, vector, smoke, thử offline / chỉnh giờ), `docs/planning/architecture.md` (chỉ thêm một dòng bảng phiên bản mục 3). Không đụng `apps/api`, `packages/shared`, `../src_code`.

**Thư viện thêm** (ghim chính xác, bản mới nhất ngày 2026-12-13, đã ghi bảng phiên bản architecture mục 3): `@noble/ed25519` 3.3.0, `@noble/hashes` 2.5.0. Lý do: xác minh Ed25519 (RFC 8032 nghiêm ngặt, `zip215: false`), SHA-512 cho `ed.verify` đồng bộ và SHA-256 của dấu vân tay chạy được cả ngoài Node (webview nếu Story 4.2 chọn TypeScript), không dùng `node:crypto` trong lõi. Hệ quả ở lockfile: peer tùy chọn `@noble/hashes` của `@exodus/bytes` (jsdom của admin) nay giải về 2.5.0 thay cho 1.8.0 (khoảng cho phép `^1.8.0 || ^2.0.0`); test admin vẫn xanh. Dev deps theo bảng có sẵn: `typescript` 6.0.3, `vite` 8.4.1, `vitest` 5.1.2, `@types/node` 24.19.4, `@license-system/shared` `workspace:*` (chỉ `import type`).

**Quyết định nhỏ**
- `tsconfig.compat.json`: bật `verbatimModuleSyntax` (để script chạy bằng Node 24 strip types an toàn) làm TypeScript báo lỗi TS1287 / TS1295 trên mã nguồn CommonJS của `packages/shared` khi kéo vào chương trình. Vì vậy `tsconfig.json` loại `test/api-compat.types.ts`, còn `tsconfig.compat.json` (kế thừa, tắt `verbatimModuleSyntax`, `customConditions` trỏ mã nguồn shared) chỉ kiểm file đó; script `typecheck` chạy cả hai. Đã thử: đổi `level` của `LicenseAnnouncement` trong `src/types.ts` thì typecheck đỏ.
- `api-compat.types.ts` khẳng định `Equal` cho `LicenseStatus`, `LicenseLoginRejectionStatus`, envelope, update, announcement, payload v1, `ClientDeviceSummary`, `ClientLoginResponse`, `ClientAccount`, `ClientRenewalInfo`, `ClientMeta`, thứ tự khóa payload của server giả (`PAYLOAD_KEYS` = `typeof LICENSE_PAYLOAD_KEYS`) và `CHECK_STATUSES` = mọi trạng thái trừ `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`.
- `envelope-factory` ký bằng `node:crypto` (OpenSSL, giống `license-signer.ts` của api), không bằng noble: chữ ký sinh độc lập với bộ xác minh. Thêm `test/support/harness.ts` (dựng client + store + server giả + đồng hồ giả dùng chung).
- Mã lỗi do thư viện sinh: `NETWORK`, `INVALID_RESPONSE`, `NOT_LOGGED_IN` (gọi `getAccount` / `getRenewalInfo` / `changePassword` khi store chưa có token: không gửi request), thông điệp tiếng Việt ở `CLIENT_ERROR_MESSAGE`. `INVALID_RESPONSE` giữ mã HTTP trong `status`, `details` rỗng (không lộ dữ liệu chưa xác minh).
- `verifyEnvelope` kiểm kiểu mọi trường thư viện dùng: thời gian theo dạng ISO UTC (`toISOString`, mili giây tùy chọn), `heartbeatSec` nguyên dương, `daysLeft` nguyên hoặc null, khối `update`, `announcements` (level `INFO` / `WARNING`). Offline: `lastServerTime` = max(giá trị trong store, `serverTime` của envelope đã lưu); `ACTIVE` / `TRIAL` mà `offlineValidUntil` null thì `OFFLINE_EXPIRED`.
- `fetch` gọi với `redirect: 'manual'`: 3xx là phản hồi lạ (`INVALID_RESPONSE`), không gửi token theo chuyển hướng. Body đọc bằng `text()` trong cùng thời gian chờ.
- Đăng nhập thành công bắt đầu phiên cục bộ mới (tăng thế hệ, hủy hẹn giờ, tắt heartbeat, xóa mốc) trước khi lưu, để kết quả đang bay của phiên cũ không ghi đè (ví dụ một 401 muộn của token cũ). App gọi `startHeartbeat()` sau khi vào `open`.
- `startHeartbeat()` trả `Promise` (chờ đọc envelope đã lưu); `stopHeartbeat()` còn tăng "epoch" hẹn giờ để đánh giá đang bay không hẹn tiếp. Ghi store của client chạy qua một hàng đợi (xóa dữ liệu luôn chạy sau các lần ghi đã xếp trước).
- `logout()`: đọc token, `clearLocal()` và phát `loginRequired` trước, rồi mới gửi `POST /auth/logout` (bỏ qua mọi lỗi), nên giao diện không phải chờ request khi mất mạng.
- `login` `429` không đọc được body thì `INVALID_RESPONSE` (đúng quy tắc chung của I/O matrix); `429` có body như api thật thì `RATE_LIMITED`.
- `FileStore`: nội dung không phải JSON object đọc như rỗng (tương đương đã đăng xuất); file tạm tạo với cờ `wx`, quyền 600, xóa khi ghi lỗi.
- Vector: 30 ca (TCCN 5: 7, TCCN 6: 1 ca 3 bước, TCCN 7: 3, TCCN 8: 4, TCCN 9: 6, TCCN 10: 9), thêm vài ca biên ngoài TCCN: đúng `offlineValidUntil` thì còn mở (còn 0 ms), T − 5 phút vẫn mở, cùng lần chạy lệch 4 phút vẫn mở, lệch 10 phút theo cả hai chiều là `CLOCK_TAMPERED`. Nonce mỗi bước xác định (sha256 của tên ca và số bước); giá trị mong đợi viết tay trong script, không tính bằng `LicenseClient`. Runner còn kiểm sau `open` offline có đúng một hẹn giờ 60 000 ms, sau trạng thái khác không có hẹn giờ.

**Kết quả kiểm thử**
- `pnpm --filter @license-system/client-reference test`: 9 file, 122 test xanh (`TZ=UTC`).
- `pnpm --filter @license-system/client-reference vectors` rồi so cấu trúc với bản trước: 78 khác biệt, chỉ ở `publicKeys.k1`, `publicKeys.k2` và `sig` (chuỗi `license` giữ nguyên vì payload xác định); test vẫn xanh sau khi sinh lại. (File vector chưa được track nên `git diff --stat` không áp dụng; so bằng script.)
- `pnpm lint && pnpm typecheck && pnpm test` ở gốc: xanh. `pnpm test`: shared 595, client-reference 122, api 1106 (51 suite), admin 434 (35 file), api `test:vn-tz` 107. Story không thêm endpoint nên không chạy `test:e2e`.
- `git grep --untracked -nE "PRIVATE KEY|secretKey|privateKey" -- client-sdk ':!…/test' ':!…/scripts' ':!…/node_modules'`: chỉ một dòng `client-sdk/PROTOCOL.md:52`, là công thức `sig = Ed25519.sign(privateKey, utf8Bytes(license))` chép nguyên văn từ architecture 8.1 (tên biến, không phải khóa). Test vector kiểm file không có khóa `privateKey`, `secretKey`, `seed`, `private`, `secret`, `d` và không có chuỗi `PRIVATE KEY`.
- `protocol-sync`: sửa tạm 1 ký tự (`heartbeatSec` → `heartbeatSeC`) trong khối 8 của PROTOCOL.md thì test đỏ, hoàn lại thì xanh.

**Kiểm tra đột biến** (sửa tạm `src/license-client.ts`, chạy cả bộ test, hoàn lại từ bản sao và so sha256 khớp)
1. Bỏ so `nonce` ở gate online (`expectedNonce: null` trong `#evaluate`): 2 test đỏ (vector "TCCN 5: nonce khác nonce vừa gửi", heartbeat "phản hồi không tin được").
2. Cho `INVALID_RESPONSE` rơi về offline grace: 16 test đỏ (6 vector TCCN 5, vector TCCN 10 400 / 404, 7 test I/O matrix của `gate.test.ts`, 1 test heartbeat).
3. Bỏ kiểm giờ lùi 5 phút: 1 test đỏ (vector "TCCN 8: giờ hệ thống T − 6 phút").
4. Bỏ kiểm `status` envelope offline: (a) chỉ bỏ nhánh `route(p)`: 4 vector TCCN 9 đỏ (EXPIRED, LOCKED, kể cả giờ lùi); (b) bỏ nhánh và cho envelope từ chối mở app offline như `ACTIVE`: cùng 4 vector đỏ.

**Kiểm tra với API thật** (DB `license_test_w2`, không tạo `.env`)
- `pnpm --filter @license-system/shared build`, `pnpm --filter api build`; `prisma migrate deploy` lên `_w2`: "No pending migrations to apply"; khóa dev sinh vào scratchpad bằng `cli generate-keys --kid k1 --out <scratchpad>/k1.pem` (quyền 600, không nằm trong worktree); chạy `node apps/api/dist/main.js` với env trên dòng lệnh (`PORT=3141`, `ADMIN_ORIGIN`, `JWT_ACCESS_SECRET`, `SETTINGS_ENC_KEY` giá trị dev của `.env.example`, `LICENSE_PRIVATE_KEY_PATH`, thêm `UPLOAD_DIR` trong scratchpad vì api bắt buộc biến này); `cli seed-admin`; tạo khách `TRIAL` `smoke01` (KH000001) qua `POST /api/admin/customers`.
- `pnpm --filter @license-system/client-reference smoke` lần 1: login 200 (khách mới tạo không bị buộc đổi mật khẩu) → gate `open TRIAL` → heartbeat 200 `open` → account (`TRIAL`, 1/1 máy) → renewal-info (0 gói, bank null, `GH KH000001`) → meta → logout 204, `Smoke OK`, file store quyền 600, sau logout `{}`.
- Lần 2, sau `POST /customers/:id/reset-password` (mật khẩu tạm): login phát `mustChangePassword` → gate 403 `mustChangePassword` → change-password 204 → gate `open` → heartbeat → account → renewal-info → meta → logout, `Smoke OK`.
- Kiểm thêm bằng script tạm ngoài repo: khóa khách → gate 200 phát `locked` kèm lý do; login máy B khi khóa → `LOCKED` 403 có `reason` (envelope `details.envelope` xác minh được); sau khi mở khóa, `maxDevices` 2 đã đầy → `DEVICE_LIMIT` 403 có `devices` (2 máy); sai mật khẩu → `INVALID_CREDENTIALS` 401; máy B không tạo file store. Dừng api rồi gate máy A bằng `FileStore`: `open` offline, còn khoảng 24 giờ; cùng lúc giả lập giờ hệ thống lùi 6 phút (`now` truyền vào): `noConnection CLOCK_TAMPERED`. Định dạng api thật khớp server giả, không phải sửa gì. Đã dừng api; log api không có dòng lỗi.

**Chưa làm / để người dùng** (không chặn build): kiểm thử thủ công với `pnpm dev` thật, tắt api để thử offline và chỉnh giờ hệ thống lùi bằng quyền quản trị máy (README mục "Thử offline và chỉnh giờ thủ công"), ghi kết quả vào đây.

**Sửa sau review (2026-12-13)**
- Lần chạy nền (heartbeat, thử lại offline) bị lỗi, ví dụ `store.get` ném (FileStore EACCES, Keychain): trước đây lỗi bị nuốt, app giữ `open` mãi trong lần chạy đó (fail-open). Nay callback của timer chụp thế hệ, epoch và số thứ tự đánh giá; khi lỗi mà chưa bị thay thế hay đăng xuất thì phát `noConnection NETWORK` qua `#finish` (tắt heartbeat, không hẹn tiếp). Test mới trong `heartbeat.test.ts`.
- Hai lần đánh giá cùng thế hệ chạy chồng nhau: mỗi `#evaluate` nhận số thứ tự lúc bắt đầu; kết quả của lần cũ hơn (đã có lần mới bắt đầu sau nó) bị bỏ: không ghi store trong commit tuần tự, không phát, không hẹn, trả trạng thái hiện hành. Test mới: heartbeat đang bay, `gate()` trả LOCKED trước, heartbeat trả ACTIVE sau, kết quả vẫn `locked` và store giữ envelope LOCKED.
- Lỗi đăng nhập mã `LOCKED` / `DELETED` / `DEVICE_LIMIT` / `TRIAL_USED_ON_DEVICE` phải có `details.envelope` xác minh được với mọi mã HTTP (trước đây chỉ kiểm khi 403); không xác minh được thì `INVALID_RESPONSE`. Test mới trong `login.test.ts` (409 `LOCKED`, 401 `DEVICE_LIMIT` không envelope).
- `heartbeat.test.ts` kiểm thêm mọi `POST /license/heartbeat` có `Authorization: Bearer <token>`, `X-App-Version`, `X-Device-Fingerprint`.
- Đã thử bỏ từng sửa đổi thì test mới tương ứng đỏ, hoàn lại thì xanh. Chạy lại 7 file test có dùng `LicenseClient`: 96 test xanh; eslint, prettier và typecheck của package xanh.

**Sửa sau review lần 2 (follow-up, 2026-12-13)**
- 401 của check / heartbeat, 401 của `getAccount` / `getRenewalInfo` / `changePassword` và `logout()`: xóa store lỗi (FileStore ENOSPC / EACCES, Keychain khóa) vẫn phát `loginRequired` (`try … finally`), rồi mới ném lỗi xóa; `logout()` vẫn gửi `POST /auth/logout`. Trước đây `#resetSession()` đã tăng thế hệ nên nhánh bắt lỗi của lần chạy nền không phát gì, app giữ `open`.
- `gate()` và lần chạy nền cùng đi qua `#run(path)`: cấp số thứ tự, lỗi store / nguồn ID máy mà chưa bị thay thế thì phát `noConnection NETWORK` (tắt heartbeat, không hẹn) rồi ném lại. Trước đây `gate()` lỗi để `open` mà không còn timer heartbeat.
- Lần đánh giá bị thay thế: `#evaluate` / `#finish` trả `null`, `#run` đổi thành kết quả của lần mới nhất (`#latest`), không có lần mới hơn thì trạng thái đã phát gần nhất. Trước đây `gate()` bị thay thế trước lần phát đầu tiên trả `loginRequired` khởi tạo chưa từng phát. `login()` bị thay thế (logout giữa lúc lưu) trả `{ state: <trạng thái đã phát gần nhất>, mustChangePassword: false }` thay vì báo thành công. JSDoc lớp và Design Notes sửa cho khớp.
- Test mới: 5 ca "lỗi store không để app mở" và 1 ca `gate()` bị thay thế trong `heartbeat.test.ts`, 1 ca login bị thay thế trong `login.test.ts`. Chạy 7 ca này trên `license-client.ts` của commit trước: cả 7 đỏ; bản sửa: xanh.

## Plan Change Log

- 2026-12-13: Thêm `client-sdk/reference-ts/tsconfig.compat.json` và đổi script `typecheck` thành `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.compat.json`; `tsconfig.json` loại `test/api-compat.types.ts`. Lý do: `verbatimModuleSyntax` không kiểm được mã nguồn CommonJS của `packages/shared` (TS1287 / TS1295). Ý định của plan giữ nguyên: `pnpm typecheck` vẫn khẳng định kiểu khớp shared.
- 2026-12-13: Thêm `test/support/harness.ts` ngoài ba file support của plan (dựng client dùng chung cho các test).
- 2026-12-13: `startHeartbeat()` hẹn 60 giây (thay cho `heartbeatSec`) khi trạng thái hiện hành là `open` offline, để vẫn "thử lại mỗi 60 giây" của 8.3 khi app bật heartbeat lúc đang offline.

## Review Triage Log

### 2026-12-13 — Review pass
- verdicts: 5 findings — high 0, medium 3, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Lần chạy nền (heartbeat / thử lại offline) ném lỗi (ví dụ `store.get` của FileStore EACCES) bị `.catch(() => {})` nuốt: không phát, không hẹn lại, `#current` giữ `open` mãi (fail-open, offline grace không bao giờ hết) — đã xác minh ở callback `#schedule`. Đã sửa: callback chụp thế hệ, epoch, số thứ tự; lỗi mà chưa bị thay thế thì phát `noConnection NETWORK` qua `#finish` (tắt heartbeat, không hẹn); test mới trong `heartbeat.test.ts`.
  - `[medium]` `[patch]` Hai lần đánh giá cùng thế hệ chạy chồng: `gate()` chỉ hủy timer, heartbeat cũ đang bay về sau vẫn ghi đè envelope mới hơn (LOCKED → ACTIVE) và phát `open` không còn heartbeat — đã xác minh (`#commit` chỉ so thế hệ). Đã sửa: mỗi `#evaluate` có số thứ tự lúc bắt đầu, kết quả cũ hơn bị bỏ (không ghi store, không phát, không hẹn); test race mới.
  - `[medium]` `[defer]` Kiểm "cùng lần chạy" dùng `abs()` với đồng hồ đơn điệu không tính thời gian ngủ (`performance.now()`; trên macOS `mach_absolute_time`) báo `CLOCK_TAMPERED` nhầm khi gập máy hơn 5 phút rồi mở lại lúc mất mạng — mã làm đúng giả mã 8.3 và TCCN 8 ("lệch"), lỗi nằm ở thiết kế architecture (8.3 dùng `abs`, 8.4 trộn đồng hồ có/không tính ngủ); cần Winston chốt (đồng hồ tính thời gian ngủ như `mach_continuous_time` hoặc kiểm một chiều). Ghi `deferred` và note cho Story 4.3 (`tickets.py note`).
  - `[low]` `[patch]` `#loginError` tin mã `LOCKED`/`DELETED`/`DEVICE_LIMIT`/`TRIAL_USED_ON_DEVICE` không cần envelope khi HTTP khác 403 (trái 8.5) — đã xác minh điều kiện `status !== 403 || …`. Đã sửa: bỏ điều kiện HTTP, mọi mã đó phải có envelope xác minh được, không thì `INVALID_RESPONSE`; test 409 `LOCKED`, 401 `DEVICE_LIMIT`.
  - `[low]` `[patch]` Thiếu khẳng định header (`Authorization`, `X-App-Version`, `X-Device-Fingerprint`) của `POST /license/heartbeat` cho TCCN 12 — đã xác minh `heartbeat.test.ts` chỉ kiểm method, path, nonce. Đã sửa: test heartbeat đầu tiên kiểm cả ba header trên mọi request heartbeat.

### 2026-12-13 — Review pass (follow-up)
- verdicts: 4 findings — high 0, medium 2, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Bản sửa fail-closed không phủ nhánh 401: `#clearLocal()` tăng thế hệ trước khi xóa store, `store.delete` ném (FileStore `delete` gọi `#write`, ENOSPC / EACCES) thì `#evaluate` reject trước `#emit(loginRequired)`, nhánh bắt lỗi của timer thấy thế hệ đổi nên không phát; app giữ `open` sau `SESSION_REVOKED` / `DEVICE_REVOKED`, không timer, không heartbeat. Cùng gốc ở `#sessionRequest` 401 và `logout()` (không phát, không gửi `POST /auth/logout`) — đã xác minh ở `#clearLocal` / `#resetSession` và callback `#schedule`. Đã sửa: `try { clearLocal } finally { emit loginRequired }` ở cả ba chỗ, `logout()` gửi `POST /auth/logout` trong `finally`; 4 test mới (heartbeat 401, gate 401, getAccount 401, logout) đỏ trên mã cũ, xanh trên bản sửa.
  - `[medium]` `[patch]` `gate()` lỗi (store / nguồn ID máy) sau `#cancelTimer()`: không phát, không hẹn, `#current` vẫn `open`, heartbeat và thử lại offline dừng hẳn — đã xác minh (`gate()` gọi thẳng `#evaluate`, chỉ timer có nhánh fail-closed). Đã sửa: `gate()` và timer cùng qua `#run(path)` (lỗi chưa bị thay thế → `noConnection NETWORK` qua `#finish`, rồi ném lại); test mới "gate() lỗi store khi đang mở có heartbeat".
  - `[low]` `[reject]` `stopHeartbeat()` rồi `startHeartbeat()` khi một heartbeat đang bay: epoch lệch nên `#finish` bỏ `#scheduleAfter`, timer 300 s của `startHeartbeat()` còn sống (một heartbeat thừa từ màn hình khóa, hoặc thử lại offline sau 300 s thay vì 60 s) — có thật nhưng cần app dừng/bật heartbeat đúng trong lúc một request heartbeat (≈ dưới 1 s mỗi 5 phút) đang bay, hậu quả tự hết sau một chu kỳ (heartbeat kế tiếp trả `LOCKED` thì tắt; offline thì chu kỳ sau về 60 s), còn bản sửa phải thêm điều kiện mới vào cơ chế epoch.
  - `[low]` `[patch]` `gate()` bị thay thế trả `this.#current`, trước lần phát đầu tiên là `loginRequired` khởi tạo chưa từng phát (hai `gate()` chồng nhau lúc mở app, ví dụ effect chạy hai lần ở React StrictMode); `login()` bị thay thế vẫn báo thành công dù không lưu, không phát; JSDoc lớp ghi "mọi lần đánh giá phát đúng một trạng thái" — đã xác minh. Đã sửa: `#evaluate` / `#finish` trả `null` khi bị thay thế, `#run` đổi thành kết quả của lần mới nhất (`#latest`) hoặc trạng thái đã phát gần nhất; `login()` bị thay thế trả trạng thái đã phát gần nhất với `mustChangePassword: false`; JSDoc lớp, JSDoc `login` và Design Notes sửa cho khớp; 2 test mới (gate bị thay thế, login bị logout giữa chừng).

## Design Notes

**API công khai** (`src/index.ts`): `LicenseClient`, `MemoryStore`, `LicenseClientError`, kiểu. `new LicenseClient({ apiUrl /* …/api/client */, publicKeys, store, machineId: () => string | Promise<string>, appSalt, appVersion, deviceName, os, fetch?, now?, monotonicNow?, timers?, randomBytes?, requestTimeoutMs? /* 15000 */ })`. Phương thức: `login(username, password) → { state, mustChangePassword }` (phát `mustChangePassword` nếu cờ bật, không thì `state`), `gate() → LicenseState`, `startHeartbeat()`, `stopHeartbeat()` (hủy mọi timer: heartbeat và retry), `getAccount()`, `getRenewalInfo()`, `getMeta()`, `changePassword({ currentPassword?, newPassword })`, `logout()`, `onStateChange(fn) → unsubscribe`. Mỗi lần đánh giá còn hiện hành đều phát (hai `open` liên tiếp vẫn phát hai lần); lần bị thay thế giữa chừng (lần mới hơn đã bắt đầu, phiên đổi) không phát, `gate()` của nó trả kết quả của lần mới nhất (không có lần mới hơn thì trạng thái đã phát gần nhất). Lỗi store / nguồn ID máy trong `gate()` hay lần chạy nền phát `noConnection NETWORK`; 401 và `logout()` vẫn phát `loginRequired` khi xóa store lỗi.

```ts
type LicenseState =
  | { type: 'loginRequired'; code: string | null }
  | { type: 'mustChangePassword' }
  | { type: 'open'; status: 'ACTIVE' | 'TRIAL'; offline: boolean; remainingMs: number | null;
      warn: boolean; daysLeft: number | null; expiresAt: string | null; heartbeatSec: number;
      update: LicenseUpdateInfo; announcements: LicenseAnnouncement[] }
  | { type: 'updateRequired'; update: LicenseUpdateInfo }
  | { type: 'expired'; status: 'EXPIRED' | 'PENDING_PAYMENT'; expiresAt: string | null }
  | { type: 'locked'; status: 'LOCKED' | 'DELETED'; reason: string | null }
  | { type: 'noConnection'; reason: 'NETWORK' | 'OFFLINE_EXPIRED' | 'CLOCK_TAMPERED' | 'INVALID_RESPONSE' };
```

**Phân loại phản hồi check/heartbeat** (một hàm `#evaluate(path)` dùng chung): fetch ném / hết giờ (`AbortController`, timer từ `timers`) / `500–599` / `429` → offline gate. `401` → `clearLocal()` + `loginRequired{code: error.code ?? null}`. `403` + `MUST_CHANGE_PASSWORD` → `mustChangePassword`. `200` → xác minh (trạng thái cho phép: 7 trạng thái của check); hỏng → `INVALID_RESPONSE`. Còn lại → `INVALID_RESPONSE`. Thành công: `lastServerTime = max(cũ, serverTime)`, mốc `{ serverTimeMs: lastServerTime, mono: monotonicNow() }` trong bộ nhớ, lưu envelope, `route(p)`. Login thành công cũng lưu như vậy và đặt mốc.

**Lập lịch** (một timer duy nhất, `#heartbeatOn`): sau mỗi đánh giá — `open` offline → hẹn 60 s (heartbeat nếu `#heartbeatOn`, không thì check); `open` online và `#heartbeatOn` → hẹn heartbeat sau `heartbeatSec`; trạng thái khác → tắt heartbeat, không hẹn. `startHeartbeat()` bật cờ và hẹn theo `heartbeatSec` của envelope đã lưu (mặc định 300). `gate()` hủy timer đang chờ trước khi gọi.

**Thế hệ:** `#generation` tăng ở `clearLocal()` (401, logout); mỗi đánh giá chụp thế hệ lúc bắt đầu và bỏ kết quả (không ghi store, không phát, không hẹn) nếu thế hệ đã đổi. `clearLocal()` cũng hủy timer, tắt heartbeat, xóa mốc.

**Request khác:** mọi request có `X-App-Version`, `X-Device-Fingerprint`; trừ login, meta thêm `Authorization: Bearer`. Lỗi `{ error: { code, message } }` → `LicenseClientError`; `401` ở `getAccount`/`getRenewalInfo`/`changePassword` cũng `clearLocal()` + `loginRequired{code}` rồi ném; `logout()` gọi `POST /auth/logout`, bỏ qua mọi lỗi, luôn `clearLocal()` + `loginRequired{code: null}`.

**Vector** (`gate-vectors.json`): `{ version: 1, note, publicKeys, appSalt, rawId, fingerprint, appVersion, cases: [{ name, criterion, store: { sessionToken, envelope, lastServerTime }, steps: [{ action: 'gate' | 'retry', now, monotonicMs, nonce | null, response: { kind: 'networkError' | 'timeout' | 'none' } | { kind: 'http', status, body }, expect: <LicenseState rút gọn>, expectStore }] }] }`. `retry` = kiểm có timer chờ đúng 60 000 ms rồi cho nó chạy; `nonce` là base64url 16 byte mà `randomBytes` giả trả cho request của bước; `timeout` = fetch ném `DOMException` `TimeoutError`.

## Verification

**Commands:**
- `pnpm --filter @license-system/client-reference test` -- expected: mọi test xanh với `TZ=UTC`.
- `pnpm --filter @license-system/client-reference vectors && git diff --stat client-sdk/test-vectors` -- expected: script chạy được, file chỉ đổi khóa công khai/envelope; test vector vẫn xanh sau khi sinh lại.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: cả monorepo xanh (admin Vitest chỉ lỗi `Test timed out in 5000ms` thì chạy lại `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism`).
- `git grep -nE "PRIVATE KEY|secretKey|privateKey" -- client-sdk ':!client-sdk/reference-ts/test' ':!client-sdk/reference-ts/scripts'` -- expected: không có khóa bí mật trong file commit (chỉ tên biến trong test/script được phép).

**Manual checks (if no CLI):**
- Người dùng (không chặn build): chạy `smoke` với API dev thật, tắt API để thử offline, chỉnh giờ hệ thống lùi; ghi kết quả vào Implementation Notes.

## Auto Run Result

Status: built

- **Tóm tắt:** Package `@license-system/client-reference` (`client-sdk/reference-ts`, ESM TypeScript, trong workspace) hiện thực giả mã architecture 8.3: `LicenseClient` (login, gate, start/stopHeartbeat, getAccount, getRenewalInfo, getMeta, changePassword, logout, `onStateChange`), xác minh Ed25519 nghiêm ngặt theo `kid` (`k1`, `k2`), nonce, dấu vân tay, `v === 1`; offline grace, chống chỉnh giờ (giờ lùi > 5 phút, lệch đồng hồ đơn điệu trong cùng lần chạy), envelope từ chối không bị vượt khi offline; `SecureStore` với `MemoryStore` và `FileStore` (quyền 600, ghi file tạm rồi đổi tên). Lỗi mạng / hết giờ / 5xx / 429 vào offline grace, phản hồi không xác minh được / 400 / 404 / 403 khác thì `INVALID_RESPONSE`. Kết quả đang bay bị bỏ khi phiên đổi hoặc có lần kiểm mới hơn (lần bị thay thế trả kết quả của lần mới nhất). Lỗi store không bao giờ để app mở: `gate()` và lần chạy nền phát `noConnection NETWORK`, 401 / `logout()` vẫn phát `loginRequired`. `client-sdk/PROTOCOL.md` chép nguyên văn architecture 7.2 và 8, test so văn bản giữ đồng bộ. Vector TCCN 5–10 (30 ca) ở `client-sdk/test-vectors/gate-vectors.json` cho Story 4.3 chạy lại.
- **File thay đổi:**
  - `client-sdk/reference-ts/src/*` — lõi thư viện (encoding, crypto, envelope, types, errors, store, file-store, license-client, index).
  - `client-sdk/reference-ts/test/*` — 9 file test (132 test), `api-compat.types.ts` (kiểu khớp `packages/shared`), `support/` (server giả, đồng hồ giả, envelope-factory ký bằng `node:crypto`, harness).
  - `client-sdk/reference-ts/scripts/generate-test-vectors.ts`, `dev-smoke.ts` — sinh vector (chỉ khóa công khai + envelope), smoke với API thật.
  - `client-sdk/reference-ts/package.json`, `tsconfig.json`, `tsconfig.compat.json` — package, typecheck hai lượt.
  - `client-sdk/PROTOCOL.md` — bản sao 7.2 và 8; `client-sdk/test-vectors/gate-vectors.json` — vector sinh.
  - `client-sdk/README.md` — Story 4.1, cách dùng, chạy test, vector, smoke, kiểm thử thủ công.
  - `pnpm-workspace.yaml` (`client-sdk/*`), `pnpm-lock.yaml`, `.prettierignore` (PROTOCOL.md, vector JSON), `docs/planning/architecture.md` (một dòng bảng phiên bản mục 3: `@noble/ed25519` 3.3.0, `@noble/hashes` 2.5.0).
  - `_bmad-output/.../story-license-gate-splash-va-heartbeat.md` — note cho Story 4.3 về đồng hồ đơn điệu khi máy ngủ (`tickets.py note`, lần chạy trước).
  - Lần review follow-up này chỉ sửa `client-sdk/reference-ts/src/license-client.ts`, `test/heartbeat.test.ts`, `test/login.test.ts` và plan.
- **Review lần 1 (quick, 5 phát hiện):** patch 4 (medium 2, low 2), defer 1 (medium: kiểm "cùng lần chạy" báo `CLOCK_TAMPERED` nhầm sau khi máy ngủ — lỗi thiết kế 8.3 / 8.4, cần Winston).
- **Review follow-up (quick, 4 phát hiện):** patch 3 (medium 2: 401 / logout khi xóa store lỗi vẫn phát `loginRequired`; `gate()` lỗi store phát `noConnection NETWORK` thay vì để `open` không heartbeat — low 1: lần bị thay thế trả kết quả của lần mới nhất, `login()` bị thay thế không báo thành công, JSDoc). Reject 1 (low: `stopHeartbeat()` + `startHeartbeat()` đúng lúc một heartbeat đang bay làm lệch epoch; cửa sổ dưới 1 s mỗi 5 phút, tự hết sau một chu kỳ, bản sửa phải thêm điều kiện vào cơ chế epoch). Không defer mới.
- **Đề xuất review tiếp:** `false` — lượt follow-up không patch mục `high` nào (patch: high 0, medium 2, low 1); công việc đã hội tụ.
- **Kiểm tra:** `pnpm --filter @license-system/client-reference test` 132 xanh (`TZ=UTC`); 7 test mới chạy trên `license-client.ts` của commit trước đều đỏ, trên bản sửa xanh; `vectors` sinh lại chỉ đổi `publicKeys.k1`, `k2` và `sig`, test vẫn xanh (đã hoàn file vector về bản commit để không đổi vô ích); `pnpm lint` xanh; `pnpm typecheck` xanh (gồm `tsconfig.compat.json`); `pnpm test` xanh (shared 595, client-reference 132, api 1106, admin 434, api vn-tz 107); grep khóa bí mật chỉ khớp công thức `Ed25519.sign(privateKey, …)` chép nguyên văn ở `PROTOCOL.md:52`. Story không thêm endpoint nên không chạy e2e. Smoke với API thật đã chạy ở lần trước (2 lần `Smoke OK`); bản sửa không đổi định dạng request / phản hồi.
- **Rủi ro còn lại:** mục defer về đồng hồ đơn điệu khi máy ngủ (Story 4.3 phải chọn đồng hồ tính thời gian ngủ hoặc chờ Winston chốt); kiểm thử thủ công cho người dùng chưa làm (`pnpm dev` thật, tắt API, chỉnh giờ hệ thống lùi); 401 mà xóa store lỗi thì token / envelope còn trên đĩa (lần chạy sau online gặp 401 lại, nhưng mất mạng thì envelope cũ còn hạn có thể mở offline — chỉ xảy ra khi store hỏng kéo dài); race epoch đã reject ở trên; lockfile: peer tùy chọn `@noble/hashes` của `@exodus/bytes` (jsdom của admin) nay giải về 2.5.0.
