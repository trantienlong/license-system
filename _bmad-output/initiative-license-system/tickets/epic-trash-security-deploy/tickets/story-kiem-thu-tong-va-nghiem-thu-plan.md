---
title: 'Story 7.4: Kiểm thử tổng và nghiệm thu'
type: feature
ticket: '4'
created: '2026-12-14'
status: built
baseline_revision: 'c972e5471144e48b6579987b94656f81f49cf606'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/tickets/story-kiem-thu-tong-va-nghiem-thu.md'
  - '{project-root}/AGENTS.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Chưa có bằng chứng toàn trình H1–H3 (PRD mục 4) chạy với API thật và client tham chiếu của Story 4.1, chưa có bảng truy vết PRD mục 7, chỉ số thành công và danh sách lỗi còn mở để nghiệm thu phần không gồm màn hình phần mềm.

**Approach:** Thêm một e2e Jest trong `apps/api/test` dựng app Nest thật với `FakeClock`, `listen` cổng ngẫu nhiên và điều khiển `LicenseClient` (nạp nguồn ESM qua transform của Jest) bằng `fetch` thật, chạy trong `pnpm --filter api test:e2e`. Viết `docs/NGHIEM-THU.md` từ hai bản nháp đã rà, rồi chạy lại mọi test được trỏ tới và đối chiếu bằng báo cáo JSON.

## Boundaries & Constraints

**Always:**
- Kịch bản chỉ đi qua endpoint thật: admin qua supertest với token lấy từ `POST /api/admin/auth/login` thật, client qua `LicenseClient` + `fetch` thật. Admin đầu tiên tạo bằng `createAdminUser` (DB e2e trống). Mọi thay đổi hạn và trạng thái đi qua API, không sửa DB trực tiếp (quy tắc 3).
- Đồng hồ server là `FakeClock` và chỉ tiến. `now` và `monotonicNow` của client cùng đọc đồng hồ đó, nên client không bị coi là chỉnh giờ.
- Hạn kỳ vọng ghi bằng chuỗi ISO viết tay (oracle độc lập), đồng thời phải bằng `computeNewExpiry`. Test chạy đúng với `TZ=UTC`.
- Tài liệu và Dev Notes viết tiếng Việt; tên test viết tiếng Anh như các e2e khác.
- Mỗi tham chiếu test trong `docs/NGHIEM-THU.md` phải là test có thật và xanh ở lần chạy cuối.
- Lỗi tìm thấy khi nghiệm thu:
  - P0 / P1 gọn trong một module: sửa kèm test hồi quy.
  - P0 / P1 lớn hơn: HALT `blocked`.
  - P2 / P3: ghi vào "Lỗi còn mở" và Dev Notes, kèm đề xuất PO tạo ticket bug. Build không tự tạo file ticket.

**Never:**
- Không đổi hành vi endpoint, envelope hay `client-sdk/PROTOCOL.md`. Không sửa `client-sdk/reference-ts/src`, trừ sửa lỗi có test. Không thêm endpoint, migration hay thư viện ngoài.
- Không sửa `docs/planning/*`: sai khác tài liệu ghi vào "Lỗi còn mở". Không sửa file ticket (`story-*.md`, `tickets.toml`).
- Không đụng `../src_code`, `../src_code-license`, `.claude/worktrees/`. Màn hình phần mềm thuộc Story 7.5.
- Không làm VPS hay Docker production (Story 7.3); số đo trên VPS ghi "chưa có".
- Không chạy `test:load` hay seed dữ liệu lớn. Không dùng Postgres dev 5432.
- Không xóa `.github/modernize/`.
- Không ghi kết quả cho bước thủ công chưa làm: ghi "Chưa làm, chờ người dùng".

## I/O & Edge-Case Matrix

`NOW` = `2027-03-10T03:00:00.000Z` (10:00 ngày 10/03 giờ VN). Gói "1 tháng": `MONTH` 1, 300 000 đ, `maxDevices` 1, `isDefaultRenewal`.

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Tạo khách chờ thanh toán | STAFF (đã đổi mật khẩu bắt buộc) gọi `POST /customers` với `activation: 'PENDING'`, `order.planId` | 201, `status` `PENDING_PAYMENT`, `expiresAt` null; đơn `NEW` `PENDING`, `transferCode` khớp `^LIC`, `amountDue` 300000 | — |
| QR của đơn | `GET /orders/:id/qr.png`, `GET /orders/:id/payment-info` | PNG hợp lệ (chữ ký PNG, `image/png`). `decodeQrPng` cho payload bằng `VietQrService.buildPayload(...)`. Tag 54 = `amountDue`, tag 62 › 08 = `transferCode`, CRC khớp `crc16CcittFalse` | — |
| Xác nhận đã thu | `POST /orders/:id/confirm` `{ amountReceived: 300000, paymentMethod: 'BANK_TRANSFER' }` | `COMPLETED`, `newExpiresAt` = `2027-04-10T16:59:59.000Z` = `computeNewExpiry(null, NOW, 1, 'MONTH')` | — |
| Đăng nhập và gate | `client.login(username, password)`, rồi `client.gate()` | `open` `ACTIVE`, `offline` false, `expiresAt` như trên. Envelope ghi được từ `fetch` xác minh bằng `k1` qua `node:crypto` | — |
| Khóa, rồi heartbeat | ADMIN `POST /customers/:id/lock` `{ reason }`, đồng hồ +300 s, bắn đúng một heartbeat | Lượt đó phát `locked` `LOCKED` kèm `reason`; không còn hẹn heartbeat | — |
| Mở khóa, rồi gate | `POST /customers/:id/unlock`, rồi `gate()` | `open` `ACTIVE` | — |
| Hết hạn | Đồng hồ tới `2027-04-12T18:30:00.000Z` (01:30 ngày 13/04 giờ VN); bắn một heartbeat, rồi `gate()` | Cả hai phát `expired` `EXPIRED`. `getRenewalInfo()` có `defaultPlanId` là id gói | Token admin hết hạn theo `FakeClock`: đăng nhập lại |
| Gia hạn | STAFF `POST /orders` `{ customerId, planId }`, rồi confirm, rồi `gate()` | Đơn `RENEWAL`, `newExpiresAt` = `2027-05-13T16:59:59.000Z` (hôm nay giờ VN + 1 tháng). Client `open` `ACTIVE` với hạn mới | Nếu dùng ngày UTC (12/04) thì ra 12/05: test phải trượt |
| Nhật ký | ADMIN `GET /audit-logs?pageSize=100` | Đủ, theo thứ tự: `SETTINGS_UPDATE`, `PLAN_CREATE`, `STAFF_CREATE` (admin), `PASSWORD_CHANGE`, `CUSTOMER_CREATE`, `ORDER_CREATE`, `ORDER_CONFIRM` (staff), `CUSTOMER_LOCK`, `CUSTOMER_UNLOCK` (admin), `ORDER_CREATE`, `ORDER_CONFIRM` (staff); `entityId` đúng | — |

</intent-contract>

## Code Map

**Nạp client tham chiếu trong Jest (đã thử nghiệm lúc lập plan, xanh).**
- `client-sdk/reference-ts` là package ESM. File nguồn import nhau bằng đuôi `./x.ts`. Hai gói `@noble/ed25519` 3.3.0 và `@noble/hashes` 2.5.0 chỉ có bản ESM.
- Cấu hình Jest e2e hiện có báo "Must use import to load ES Module" khi gặp `@noble`.
- Cách sửa đã thử: thêm transform `"^.+/@noble/.+\\.js$"` dùng ts-jest với `{ module: commonjs, moduleResolution: bundler, allowJs: true }`, cộng `"transformIgnorePatterns": ["/node_modules/(?!(\\.pnpm|@noble)/)"]`.
- `tsc` theo cấu hình của api báo TS5097 với import đuôi `.ts`. Sửa bằng `allowImportingTsExtensions: true`; TS 6 với `nodenext` cho phép CJS require ESM.

**Hạ tầng test api.**
- `apps/api/test/jest-e2e.json`, `apps/api/tsconfig.json`, `apps/api/tsconfig.build.json`: bản build kế thừa `tsconfig.json` với `noEmit: false`, nên phải tắt lại cờ ở đó.
- `apps/api/test/support/create-test-app.ts`: `createTestApp({ clock })`. Sau đó `app.listen(0, '127.0.0.1')`, lấy cổng từ `app.getHttpServer().address()`. `FakeClock` (`support/fake-clock.ts`) chỉ có `advance(ms)`.
- `support/admin-users.ts`: `createAdminUser`, `TEST_PASSWORD`.
- `support/client-sessions.ts`: `nextClientIp`, `DEFAULT_APP_VERSION` `'1.2.0'`.
- `support/scope-actors.ts`: `nextIp`.
- `support/license-envelope.ts`: `verifyEnvelope(envelope, publicKeys)` và `decodeLicense`, dùng `node:crypto`, độc lập với noble.
- `support/qr-image.ts`: `decodeQrPng`.
- Khóa và mã VietQR:
  - `app.get(LicenseSigner).publicKey()` trả `{ kid: 'k1', publicKey }` (global-setup sinh khóa tạm).
  - `src/modules/vietqr/vietqr.service.ts`: `buildPayload({ bin, accountNo, amount, content })` ở :72, `crc16CcittFalse` ở :43.
- `src/common/time/vnTime.ts`: `computeNewExpiry(current, now, value, unit)` ở :24.
- Mẫu tham khảo:
  - `orders-qr.e2e-spec.ts:98-168`: giải QR.
  - `orders-confirm.e2e-spec.ts:51-55`: `FakeClock`, hạn ISO viết tay.
  - `customers.e2e-spec.ts:379-460`: khách `PENDING`.
  - `license-check.e2e-spec.ts:284`: khóa / mở khóa.
  - `client-account.e2e-spec.ts:474`: `renewal-info`.
  - `staff.e2e-spec.ts:75-84`: đăng nhập thật kèm `X-Forwarded-For`.

**API cho kịch bản** (đều có tiền tố `/api/admin`, `Authorization: Bearer`):
- `POST auth/login` `{ username, password }` trả `{ accessToken }`. JWT kiểm hạn theo `FakeClock` (TTL 15 phút), nên phải đăng nhập lại sau mỗi lần tua đồng hồ.
- STAFF mới có `mustChangePassword: true`: mọi route trả 403 cho tới khi gọi `POST auth/change-password` `{ currentPassword, newPassword }`.
- `PUT settings/bank` `{ bin: '970436', accountNo: '0123456789', accountName: 'CONG TY ABC' }`.
- `POST plans` `{ name, durationValue, durationUnit, price, maxDevices, isDefaultRenewal }`.
- `POST staff` `{ fullName, username, password }`.
- `POST customers` (nhận JSON) `{ fullName, username, password, activation: 'PENDING', order: { planId } }`:
  - Khách mới không bị buộc đổi mật khẩu, nên client đăng nhập bằng `password` do STAFF đặt.
  - `requireReceiptImage` mặc định false.
- `POST orders/:id/confirm` (nhận JSON), `POST customers/:id/lock` `{ reason }`, `POST customers/:id/unlock`.
- `POST orders` `{ customerId, planId }` trả đơn `RENEWAL`.
- `GET audit-logs` (chỉ ADMIN) trả `{ items }` sắp `createdAt desc`. `createdAt` theo giờ DB thật, không theo `FakeClock`.

**Client tham chiếu (`client-sdk/reference-ts/src/license-client.ts`, `index.ts`).**
- `new LicenseClient({ apiUrl: '<origin>/api/client', publicKeys, store: new MemoryStore(), machineId, appSalt, appVersion, deviceName, os, fetch, now, monotonicNow, timers })`.
- `login()` trả `{ state, mustChangePassword }`. Các phương thức khác: `gate()`, `startHeartbeat()`, `stopHeartbeat()`, `getRenewalInfo()`, `onStateChange(listener)` (trả hàm hủy).
- Đồng hồ chỉ được kiểm trong `#offlineState` (lỗi mạng, 429, 5xx); phản hồi 200 không kiểm.
- Hẹn giờ:
  - Heartbeat được hẹn qua `timers.setTimeout(cb, heartbeatSec*1000)`. Thời gian chờ request (15 000 ms) cũng đi qua `timers`. Vì vậy chỉ giữ lại các hẹn từ 60 000 ms trở lên; hẹn ngắn hơn chuyển cho `setTimeout` thật.
  - Sau trạng thái khác `open`, heartbeat tự tắt và không hẹn lượt mới. `gate()` hủy hẹn đang chờ.
- Trạng thái phát ra:
  - `LOCKED` / `DELETED` → `{ type: 'locked', status, reason }`.
  - `EXPIRED` / `PENDING_PAYMENT` → `{ type: 'expired', status, expiresAt }`.
- Hai giới hạn tốc độ:
  - Check / heartbeat: 30 lượt mỗi 60 giây mỗi phiên, đo theo `FakeClock`. Kịch bản dùng ít hơn 10 lượt.
  - 300 lượt mỗi phút mỗi IP, đo theo giờ thật. Thêm `X-Forwarded-For` (`trust proxy` 1).

**Bản nháp cho tài liệu (đã rà lúc lập plan; trước khi dùng, kiểm lại từng tham chiếu).**
- `/private/tmp/claude-501/s/848949623874/scratchpad/7-4-traceability-draft.md`:
  - Bảng 35 mục, cộng B9, D2, D3. 231 tên test đã khớp tĩnh với code. Phía phần mềm của A1, A2, A3, D4–D7 ghi Story 7.5.
  - Mục "Mục thiếu hoặc yếu".
  - Mục "Chỉ số thành công": số p95 của Story 3.3 là 46,59 ms và 49,88 ms; test 6.2 `dashboard-page.test.tsx` cho thấy 0 cú bấm.
- `/private/tmp/claude-501/s/848949623874/scratchpad/7-4-open-issues-draft.md`:
  - 41 mục: P0 0, P1 0, P2 3, P3 38.
  - Hai mục P2 ở repo app: `CLOCK_TAMPERED` báo nhầm khi máy ngủ lúc offline; `backend-ready` mang token engine. Cả hai có cách tránh, chưa có Decision, nên đề xuất PO / Winston quyết.
  - `deferred-work.md` mục 1 đã xong ở Story 2.2, mục 3 đã xong ở Story 5.1, nhưng file chưa có dòng `resolved:`.
  - Có danh sách kiểm thử thủ công còn chờ.
- Ticket bug: không có thư mục `backlog/`, không file nào có `type: bug`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/test/jest-e2e.json` -- thêm transform `@noble` và `transformIgnorePatterns` như Code Map, giữ nguyên mọi mục khác -- để nạp client ESM trong lệnh e2e của dự án.
- [x] `apps/api/tsconfig.json`, `apps/api/tsconfig.build.json` -- đặt `allowImportingTsExtensions: true` ở `tsconfig.json` và `false` ở bản build; kiểm `pnpm --filter api build` vẫn xanh -- để `pnpm typecheck` nhận e2e import nguồn `.ts` của client.
- [x] `apps/api/test/support/reference-client.ts` -- factory dựng `LicenseClient` (import tương đối tới `client-sdk/reference-ts/src/index.ts`) với các phần sau:
  - `MemoryStore`, `machineId` cố định, `appVersion` = `DEFAULT_APP_VERSION`.
  - `now` = `monotonicNow` = `clock.now().getTime()`.
  - Hẹn giờ thủ công: `pendingHeartbeats()`, `fireHeartbeat()` (đăng ký listener trước, chờ trạng thái phát ra).
  - `fetch` ghi lại (thêm `X-Forwarded-For`, lưu `{ path, status, body }` từ `response.clone()`).
  - `lastEnvelope()`, `states`.
  - Lý do: giữ spec dễ đọc và không chạm thư viện.
- [x] `apps/api/test/acceptance-journey.e2e-spec.ts` -- một `describe` gồm các bước `it` theo đúng thứ tự của I/O Matrix, dùng chung trạng thái. Các phần cần có:
  - Trước mọi bước: ADMIN cấu hình ngân hàng, tạo gói mặc định gia hạn, tạo STAFF; STAFF đăng nhập và đổi mật khẩu.
  - Các khẳng định ghi trong I/O Matrix.
  - Kiểm `kid === 'k1'`. Envelope xác minh bằng `verifyEnvelope` của `node:crypto`, payload `expiresAt` khớp hạn.
  - `afterAll`: `stopHeartbeat` và `app.close()`.
  - Lý do: TCCN 1.
- [x] `docs/NGHIEM-THU.md` -- tiếng Việt, gồm các mục sau:
  - Phạm vi: Story 7.4; Story 7.5 ghi tiếp vào file này.
  - Kịch bản toàn trình: file, tên test, lệnh, kết quả từng bước.
  - Bảng truy vết, cột: Mục | Yêu cầu (FR) | Bằng chứng (file › tên test, hoặc bước thủ công) | Kết quả | Ngày | Người hoặc build.
    - Đủ 35 mục; B9, D2, D3 ghi "Đã loại".
    - A1, A2, A3, D4–D7 ghi "Phía phần mềm: Story 7.5". A5, B1, B7, B10 ghi kèm phần hiển thị ở Story 7.5.
    - D9 trỏ tới test Story 7.1; các dòng B trỏ tới test Story 7.2.
    - Thêm dòng cho kịch bản mới ở A2, A4, A5, B6, B7, C5, C6.
  - Chỉ số thành công: bốn chỉ số, cộng p95 trỏ tới Story 3.3 (máy dev) và Story 7.3 ("chưa có").
  - Lỗi còn mở: mọi mục, có mức và nơi theo dõi. Kết luận: 0 P0 / P1, không mục hoãn nghiêm trọng nào thiếu Decision. Ghi các sai khác tài liệu trong Notes của story.
  - Kiểm thử thủ công còn chờ.
  - Lần chạy cuối: ngày giờ, lệnh, số test.
  - Lý do: TCCN 2, 3, 4.
- [x] `_bmad-output/initiative-license-system/deferred-work.md` -- thêm dòng `resolved:` cho mục 1 (Story 2.2) và mục 3 (Story 5.1), sau khi kiểm lại bằng chứng trong code -- để danh sách mục hoãn khớp thực tế.
- [x] Lần chạy cuối, ghi vào `## Implementation Notes` (Dev Notes) và `docs/NGHIEM-THU.md`:
  - Chạy đủ các lệnh ở Verification.
  - Đối chiếu mọi tham chiếu `file › tên test` trong `docs/NGHIEM-THU.md` với báo cáo JSON của Jest / Vitest bằng script tạm trong scratchpad (script không commit): 0 tham chiếu không tìm thấy, 0 test không xanh. Tên dạng `it.each` khớp theo mẫu.
  - Chạy e2e đầy đủ 3 lần liên tiếp, ghi số lần trượt ngẫu nhiên.
  - Lý do: TCCN 2 "chạy xanh trong lần chạy cuối", Notes Story 1.4.

**Acceptance Criteria:**
- Given Docker `postgres-test` và DB e2e trống, when chạy `pnpm --filter api test:e2e` (`TZ=UTC`), then `acceptance-journey.e2e-spec.ts` xanh và mọi dòng của I/O Matrix được khẳng định; spec không import gì từ `../src_code` hay Story 4.2–4.6.
- Given `docs/NGHIEM-THU.md`, when mở, then:
  - Có đủ A1–A9, B1–B8, B10, C1–C10, D1, D4–D9, mỗi mục có ít nhất một `file › tên test` có thật hoặc bước thủ công kèm kết quả, ngày, người làm.
  - Phía phần mềm của A1, A2, A3, D4–D7 ghi "Story 7.5".
  - B9, D2, D3 ghi "Đã loại".
- Given báo cáo JSON của lần chạy cuối, when đối chiếu mọi tham chiếu test trong `docs/NGHIEM-THU.md`, then 0 không tìm thấy, 0 không xanh, và tài liệu ghi ngày giờ chạy cùng lệnh.
- Given mục "Chỉ số thành công", when đọc, then mỗi chỉ số trong bốn chỉ số trỏ tới đúng bằng chứng của TCCN 3: kịch bản TCCN 1, `dashboard-page.test.tsx`, Story 7.5, và "chưa đo" cho phép đo ≤ 30 giây. p95 trỏ tới số đo Story 3.3 và ghi Story 7.3 "chưa có".
- Given mục "Lỗi còn mở", when đọc, then mỗi lỗi và mục hoãn còn lại có mức và nơi theo dõi; không có P0 / P1 mở; không mục hoãn nghiêm trọng nào thiếu Decision.
- Given toàn bộ thay đổi, when chạy cổng hoàn thành, then mọi lệnh xanh: eslint và prettier (bỏ `.github/**`), `pnpm typecheck`, `pnpm test`, `pnpm --filter api build`, e2e đầy đủ 3 lần.

## Implementation Notes

### Dev Notes (build 2026-12-14)

**Nơi chạy kịch bản (phương án a của Notes).** `apps/api/test/acceptance-journey.e2e-spec.ts`, chạy trong lệnh e2e của dự án: `pnpm --filter api test:e2e` (cần Docker `postgres-test`). Chạy riêng: `cd apps/api && TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand test/acceptance-journey.e2e-spec.ts`. 10 bước `it` theo đúng thứ tự I/O Matrix, xanh ngay lần chạy đầu; không import gì từ `../src_code` hay Story 4.2–4.6.

**Nạp client ESM trong Jest.** Đúng như Code Map: `jest-e2e.json` thêm transform `^.+/@noble/.+\.js$` (ts-jest, `allowJs`, `module: commonjs`) và `transformIgnorePatterns`; `apps/api/tsconfig.json` bật `allowImportingTsExtensions`, `tsconfig.build.json` đặt lại `false` (bản build emit). Unit Jest của api dùng cùng `tsconfig.json` vẫn xanh; `pnpm --filter api build` xanh. Không thêm thư viện, không sửa `client-sdk/reference-ts/src`.

**Quyết định nhỏ.**
- `support/reference-client.ts`: mỗi client một IP cố định (`nextClientIp()` một lần); hẹn giờ ≥ 60 000 ms giữ lại, ngắn hơn chạy bằng `setTimeout` thật. `fireHeartbeat({ at })` thêm tùy chọn `at` (Design Notes chỉ tua đúng thời gian hẹn) để đặt đồng hồ đúng `2027-04-12T18:30:00.000Z`; đồng hồ phải tiến ít nhất bằng thời gian hẹn, không lùi.
- Bước chuẩn bị (ngân hàng, gói, nhân viên, đổi mật khẩu bắt buộc) là `it` đầu tiên, không nằm trong `beforeAll`, để có khẳng định (403 `MUST_CHANGE_PASSWORD` trước khi đổi) và làm bằng chứng cho A7. `beforeAll` chỉ dựng app, client và Admin đầu tiên (`createAdminUser`).
- Sau mở khóa gọi lại `startHeartbeat()` (heartbeat tự tắt ở trạng thái `locked`), như app thật, để bước hết hạn có heartbeat để bắn.
- Kiểm thêm: token web admin cũ bị 401 sau khi tua đồng hồ (rồi đăng nhập lại), chuỗi trạng thái client `open, open, locked, open, expired, expired, open`, `renewal-info` chỉ có gói vừa tạo và có ngân hàng.
- `nextIp` của `support/scope-actors.ts` không export; supertest dùng `nextClientIp` của `support/client-sessions.ts`.
- Kiểm chứng đột biến (không commit): sửa tạm `computeNewExpiry` cho khách hết hạn cộng từ ngày UTC → bước gia hạn trượt (hạn ra 12/05); đã hoàn lại, `git diff` của `vnTime.ts` trống.

**Tài liệu `docs/NGHIEM-THU.md`.**
- Viết từ hai bản nháp đã rà; mỗi ô giữ vài bằng chứng mạnh nhất, ưu tiên e2e, không thêm tên chưa kiểm. Dòng kịch bản mới ở A2, A4, A5, B6, B7, C5, C6 như plan, thêm A7 (bước 1), B8 (bước nhật ký), D5 (bước hết hạn có `renewal-info`).
- Các dòng B trỏ tới test Story 7.2 khi có (`scope-matrix`, `security-logs`, `security-auth`, `security-input`, `security-production`); B4, B5 ghi "Story 7.2 không có test riêng (logic nằm ở client)".
- Tên `gate-vectors.test.ts`: Vitest cắt tên vector chèn vào `describe` ở 40 ký tự và thêm "…", nên 7 tên đầy đủ của bản nháp không khớp báo cáo. Tài liệu ghi đúng tên Vitest báo, kèm tên đầy đủ của vector trong ngoặc.
- Bỏ tham chiếu `caddy.caddy-spec.ts` (D1 đủ bằng chứng khác) nên không chạy `pnpm check:caddy`; ghi ở mục 3.1 số 8 của tài liệu.
- Lỗi còn mở: 40 mục (P0 0, P1 0, P2 3, P3 37). Mục 34 của bản nháp (thiếu dòng `resolved:` trong `deferred-work.md`) đã xử lý trong story này nên chuyển sang "Đã xử lý". Hai mục P2 thuộc loại nghiêm trọng (`CLOCK_TAMPERED` khi máy ngủ lúc offline; `backend-ready` mang token engine) có cách tránh, chưa có Decision: đề xuất PO / Winston quyết (mục 5.2 của tài liệu). Kết luận TCCN 3: 0 P0 / P1, không mục hoãn mức P0 / P1 nào thiếu Decision.
- Sai khác tài liệu của Notes (architecture 6.1, 6.3, mục 4, AGENTS.md quy tắc 7) ghi ở mục 5.1 số 34–37; không sửa `docs/planning`.
- Độ lệch so với Notes của ticket: Notes đề nghị ghi ticket bug ở `backlog/` cho P2 / P3; workflow build cấm ghi file ticket, nên tài liệu chỉ liệt kê và ghi "đề xuất PO tạo ticket bug" cho ba mục P2 (và P3 nếu PO muốn).
- Kiểm thử thủ công: build không làm bước nào; mục 6 của tài liệu ghi "Chưa làm, chờ người dùng" (M1 quét VietQR, M2 in phiếu thu, M3 đo ≤ 30 giây, M4–M9 trình duyệt thật của Story 1.4–1.6, 1.8, 1.10, 2.3–2.6).

**`deferred-work.md`.** Thêm `resolved:` cho mục 1 (Story 2.2: `StaffService.remove` / `stats` dùng `this.scope.customerWhere`, ma trận có `/api/admin/staff*`) và mục 3 (Story 5.1: `TokenCleanupCron`, `token-cleanup.e2e-spec.ts`) sau khi kiểm lại trong code.

**Lỗi tìm thấy khi nghiệm thu.** Không có lỗi mới; không sửa code sản phẩm.

**Kết quả kiểm thử (2026-12-14, giờ UTC).**
- E2E đầy đủ 3 lần liên tiếp (13:24, 13:26, 13:28): mỗi lần 73 file, 1730 / 1730 xanh. Trượt ngẫu nhiên: 0.
- Unit (JSON từng package): api 72 file / 1610 test, api giờ VN 8 / 225, shared 30 / 849, client tham chiếu 9 / 132, admin 67 / 744; tất cả xanh (admin không cần chạy lại với `--no-file-parallelism`).
- Cổng hoàn thành: `npx eslint . --ignore-pattern '.github/**' && npx prettier --check . '!.github/**' && pnpm typecheck && pnpm --filter api build && pnpm test`: xanh. `pnpm lint` nguyên bản đỏ vì đúng 4 lỗi trong `.github/modernize/` (đã kiểm), nên thay bằng lệnh trên.
- Đối chiếu tham chiếu bằng script tạm trong scratchpad (không commit): 181 lần trỏ, 166 tham chiếu khác nhau (12 mẫu `it.each`), 0 không tìm thấy, 0 không xanh ở lần chạy cuối; tham chiếu e2e cũng xanh ở lần 1, 2.
- Không chạy `test:load`, `check:caddy`; không dùng Postgres dev 5432.

**Kiểm lại ở phiên chính (bước Verify, 2026-12-14).** Sửa câu sai ở `docs/NGHIEM-THU.md` mục 5: `tickets.py status` chạy được qua `uv run` (52 ticket đều là `story`, không có `backlog`), không phải "thiếu PyYAML". Chạy lại: eslint và prettier (bỏ `.github/**`), `pnpm typecheck`, `pnpm --filter api build` sạch; `pnpm test` xanh (shared 849, client tham chiếu 132, api 1610, admin 744, vn-tz 225); e2e đầy đủ 73 file / 1730 test xanh (lần thứ tư liên tiếp, 0 trượt); đối chiếu tham chiếu trên báo cáo e2e mới: 166 tham chiếu, 0 không tìm thấy, 0 không xanh; 10 bước của `acceptance-journey.e2e-spec.ts` đều `passed`.

**Sau review (2026-12-14, áp ở phiên chính).** Các bản sửa đều nhỏ. Tiếp tục subagent cài đặt qua `SendMessage` sẽ chạy tách nền, mà chế độ không người giám sát không chờ được, nên áp trực tiếp:
- Đổi tên hai bước cho đúng PRD mục 4: đăng nhập thành `H1, H3: the reference client logs in…`, gia hạn thành `H2: the staff renews…`. Sửa theo cột "Hành trình" và mọi tham chiếu trong `docs/NGHIEM-THU.md`.
- `fireHeartbeat` kiểm `pending[0]` trước rồi mới `shift`, nên `at` sai không còn làm mất hẹn giờ.
- `docs/NGHIEM-THU.md`:
  - Bỏ câu "dùng được với `-t`", thay bằng cách dùng đúng.
  - Thêm số đo p95 123,02 ms ở bước Verify của Story 3.3, sửa khoảng ở mục 5.1 số 23.
  - Dashboard: test Vitest không đếm 10 dòng; 10 khách do e2e API khẳng định.
  - Mục 7 ghi lần chạy cuối thật, sau bản sửa.
- Kiểm lại:
  - Bước kịch bản: 10/10 xanh.
  - Cổng: eslint và prettier (bỏ `.github/**`), `pnpm typecheck`, `pnpm --filter api build` sạch (13:51:40 UTC).
  - Unit có báo cáo JSON, xanh: api 1610, vn-tz 225, shared 849, client tham chiếu 132, admin 744 (13:52:03).
  - E2E đầy đủ 73 file / 1730 test xanh (13:53:51), là lần thứ năm, 0 trượt.
  - Đối chiếu tham chiếu: 166 tham chiếu, 0 không tìm thấy, 0 không xanh.

## Plan Change Log

## Review Triage Log

### 2026-12-14 — Review pass
- verdicts: 8 findings — high 0, medium 0, low 6, false 1, maybe-false 0
- findings:
  - `[false]` `[reject]` TCCN 4 chỉ đạt vì build tự hạ hai mục (`CLOCK_TAMPERED` khi máy ngủ lúc offline; `backend-ready` mang token engine) xuống P2 — Notes của story định nghĩa "mức nghiêm trọng" là P0 / P1, với P1 = "chức năng chính hỏng, không có cách tránh". Mục 1 có cách tránh: mở lại app khi vẫn offline thì mốc đồng hồ trong bộ nhớ mất và offline grace mở lại; có mạng thì tự thử mỗi 60 giây. Mục 2 chỉ khai thác được khi cố tình sửa bundle JS. Lý do xếp mức có bằng chứng ở mục 5.1 / 5.2 của tài liệu. Hai mục được nêu cho PO / Winston quyết. Decision 2026-12-10 của epic cho Assumption của Notes làm mặc định khi build không người giám sát.
  - `[low]` `[patch]` Nhãn hành trình bị đảo: bước đăng nhập ghi H2, bước gia hạn ghi H3, trái PRD mục 4 (H2 = gia hạn, H3 = khách dùng phần mềm) — đổi tên test thành `H1, H3: …` và `H2: …`; sửa cột "Hành trình" và mọi tham chiếu trong `docs/NGHIEM-THU.md`.
  - `[low]` `[patch]` `docs/NGHIEM-THU.md` ghi tên test "dùng được với `-t`", nhưng `-t` là regex so với tên nối bằng dấu cách — thay bằng hướng dẫn đúng (thay ` › ` bằng dấu cách, thoát ký tự đặc biệt).
  - `[low]` `[reject]` `recordingFetch` gọi `JSON.parse` không bắt lỗi, nên body không phải JSON bị đổi thành lỗi mạng — mọi phản hồi trong kịch bản đều là JSON. Nếu server lỡ trả body không phải JSON, client vào nhánh offline, và các khẳng định `offline: false` / trạng thái chính xác của kịch bản sẽ trượt, nên không có lần qua giả. Sửa thì phải thêm nhánh bắt lỗi cho trường hợp chưa gặp.
  - `[low]` `[patch]` `fireHeartbeat` gỡ hẹn giờ trước khi kiểm `at`, nên `at` sai làm mất heartbeat — kiểm trên `pending[0]` rồi mới `shift`.
  - `[low]` `[patch]` Mục 7 của tài liệu ghi lần e2e thứ ba là "lần chạy cuối", dù sau đó còn chạy lại — viết lại mục 7 theo lần chạy cuối thật sau bản sửa (13:51–13:54 UTC; 5 lần e2e đầy đủ, 0 trượt).
  - `[low]` `[patch]` Số p95 bị chọn lọc: bỏ sót lần đo 123,02 ms ở bước Verify của Story 3.3 — thêm dòng số đo đó và sửa khoảng ở mục 5.1 số 23 (46,59–123,02 ms).
  - `[low]` `[patch]` Tài liệu nói test dashboard cho thấy bảng "Sắp hết hạn" 10 dòng, nhưng test không đếm dòng — sửa câu: Vitest chỉ khẳng định bảng có dòng khách; con số 10 thuộc e2e API `stats-dashboard`.

## Design Notes

- **Vì sao chạy e2e Jest trong api (phương án a của Notes).** Phương án này có đồng hồ server điều khiển được đúng như TCCN 1 (hết hạn bằng cách tua `FakeClock`, không đặt hạn lùi) và tự chạy trong lệnh e2e của dự án. Phương án b cần build api, tiến trình con và một lệnh riêng.
- **Chọn thời điểm để bắt lỗi múi giờ.** Bước hết hạn đặt đồng hồ ở 18:30 UTC, khi ngày VN đã sang hôm sau. Nếu code dùng ngày UTC, hạn gia hạn lệch một ngày và test trượt.
- **Hẹn giờ thủ công của client**, khoảng 10 dòng:
  ```ts
  const pending: { cb: () => void; ms: number }[] = [];
  const timers: Timers = {
    setTimeout: (cb, ms) => (ms >= 60_000 ? (pending.push({ cb, ms }), pending.at(-1)) : setTimeout(cb, ms)),
    clearTimeout: (h) => { const i = pending.indexOf(h as never); if (i >= 0) pending.splice(i, 1); else clearTimeout(h as never); },
  };
  async function fireHeartbeat(): Promise<LicenseState> {
    const next = new Promise<LicenseState>((r) => { const off = client.onStateChange((s) => { off(); r(s); }); });
    clock.advance(pending[0]!.ms); pending.shift()!.cb(); return next;
  }
  ```
- **Không thêm dòng ma trận phạm vi.** Story không thêm endpoint. `scope-matrix` vẫn báo 0 route thiếu.
- **Tài liệu.**
  - Bảng dài nên giữ mỗi ô một đến ba tham chiếu mạnh nhất, ưu tiên e2e. Phần thừa của bản nháp lược bớt, không thêm tên mới chưa kiểm.
  - Nếu trỏ tới `caddy.caddy-spec.ts` thì lần chạy cuối phải chạy `pnpm check:caddy`. Nếu Docker không chạy được Caddy thì bỏ tham chiếu đó, ghi Dev Notes.
  - Không trỏ tới `test:load`. p95 lấy số đo đã ghi của Story 3.3.
- **Ticket bug.** Story Notes đề nghị ghi ticket bug cho lỗi P2 / P3. Workflow build cấm ghi file ticket, nên chỉ liệt kê ở "Lỗi còn mở" kèm "đề xuất PO tạo ticket", và ghi độ lệch này ở Dev Notes.

## Verification

Môi trường:
- E2e dùng `TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test` (cổng 5433, RAM disk, không seed dữ liệu lớn).
- `pnpm lint` hỏng vì `.github/modernize/` chưa track. Thay bằng eslint và prettier bỏ `.github/**`, và ghi rõ việc thay này.
- Admin Vitest chỉ lỗi timeout thì chạy lại `cd apps/admin && TZ=UTC npx vitest run --no-file-parallelism`.
- Jest ẩn tên test khi có `AI_AGENT` / `CLAUDECODE`: bỏ hai biến và thêm `--verbose` khi cần xem.
- Lệnh chạy quá 10 phút thì chạy nền, ghi ra file log, chờ bằng Monitor tới khi kết thúc. Không để tiến trình nào còn chạy khi bàn giao.

**Commands:**
- `cd apps/api && TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand test/acceptance-journey.e2e-spec.ts` -- expected: xanh.
- `npx eslint . --ignore-pattern '.github/**' && npx prettier --check . '!.github/**' && pnpm typecheck && pnpm --filter api build` -- expected: sạch.
- `pnpm test` -- expected: xanh (shared, api, admin, client tham chiếu, vn-tz). Lấy báo cáo JSON cho phép đối chiếu bằng `npx jest --json --outputFile=…` và `npx vitest run --reporter=default --reporter=json --outputFile=…` trong từng package.
- `cd apps/api && TEST_DATABASE_URL=…/license_test TZ=UTC npx jest --config ./test/jest-e2e.json --runInBand --json --outputFile=<scratchpad>/e2e-run-N.json` (chạy 3 lần) -- expected: xanh cả 3 lần, hoặc ghi rõ lần trượt ngẫu nhiên.
- `TEST_DATABASE_URL=…/license_test pnpm check:caddy` -- expected: xanh (chỉ khi tài liệu trỏ tới test Caddy).
- Chạy script đối chiếu tạm trên các file JSON -- expected: 0 tham chiếu thiếu, 0 không xanh.

**Manual checks (if no CLI):**
- Người dùng làm sau (build không chờ; ghi ở "Kiểm thử thủ công còn chờ"):
  - Quét VietQR bằng app ngân hàng thật (C6).
  - In phiếu thu PDF (C10).
  - Các bước kiểm trên trình duyệt của Story 1.5, 1.6, 1.8, 2.3–2.6.
  - Đo thời gian kích hoạt một khách (≤ 30 giây).

## Auto Run Result

Status: built

**Tóm tắt:**
- Kịch bản toàn trình H1–H3 chạy với API thật và client tham chiếu của Story 4.1. File `apps/api/test/acceptance-journey.e2e-spec.ts` có 10 bước, nằm trong `pnpm --filter api test:e2e`. App Nest chạy với `FakeClock` và `listen` cổng ngẫu nhiên; `LicenseClient` gọi bằng `fetch` thật. Kịch bản đi qua: tạo nhân viên → khách chờ thanh toán → QR → xác nhận → client đăng nhập và qua gate → khóa thì heartbeat chặn → mở khóa → hết hạn (tua đồng hồ server) → `EXPIRED` → gia hạn → `ACTIVE`. Kịch bản cũng kiểm nhật ký và bắt lỗi múi giờ.
- `docs/NGHIEM-THU.md` gồm:
  - Bảng truy vết PRD mục 7 đủ 35 mục. Phía phần mềm ghi Story 7.5; B9, D2, D3 ghi "Đã loại".
  - Chỉ số thành công.
  - Lỗi còn mở: 40 mục, P0 0, P1 0, P2 3.
  - Kiểm thử thủ công còn chờ.
  - Lần chạy cuối.

**File đổi:**
- `apps/api/test/acceptance-journey.e2e-spec.ts` -- kịch bản TCCN 1.
- `apps/api/test/support/reference-client.ts` -- dựng `LicenseClient`: đồng hồ `FakeClock`, `fetch` có ghi lại, heartbeat bắn bằng tay.
- `apps/api/test/jest-e2e.json` -- transform `@noble` (ESM) bằng ts-jest `allowJs`, `transformIgnorePatterns`.
- `apps/api/tsconfig.json`, `apps/api/tsconfig.build.json` -- `allowImportingTsExtensions` bật khi typecheck, tắt khi build.
- `docs/NGHIEM-THU.md` -- tài liệu nghiệm thu (TCCN 2, 3, 4).
- `_bmad-output/initiative-license-system/deferred-work.md` -- dòng `resolved:` cho mục 1 (Story 2.2) và mục 3 (Story 5.1).

**Review (quick, 8 phát hiện):**
- Patch 6 (đều low): đổi nhãn H1 / H2 / H3 cho đúng PRD; câu `-t`; `fireHeartbeat` kiểm trước khi gỡ hẹn giờ; mục 7 ghi đúng lần chạy cuối; thêm số đo p95 123,02 ms; câu về test dashboard.
- Reject 2:
  - false: TCCN 4 "tự hạ mức". Theo Notes, mức nghiêm trọng = P0 / P1; hai mục có cách tránh hoặc cần cố tình sửa bundle, có bằng chứng, và đã nêu cho PO / Winston.
  - low: `recordingFetch` với body không phải JSON. Chưa gặp; nếu gặp thì khẳng định của kịch bản cũng trượt.
- Không defer.

**Đề xuất review tiếp:** `false` (patch: high 0, medium 0, low 6).

**Kiểm tra (lần chạy cuối, 2026-12-14 13:51–13:54 UTC):**
- Eslint và prettier (bỏ `.github/**`, vì `pnpm lint` chỉ đỏ do `.github/modernize/` chưa track), `pnpm typecheck`, `pnpm --filter api build`: sạch.
- Unit xanh: api 1610, vn-tz 225, shared 849, client tham chiếu 132, admin 744.
- E2E đầy đủ (`license_test`) 73 file / 1730 test xanh. Đã chạy đầy đủ 5 lần, 0 trượt ngẫu nhiên.
- Đối chiếu 166 tham chiếu của tài liệu với báo cáo JSON: 0 không tìm thấy, 0 không xanh.
- Không chạy `test:load`, `check:caddy`.

**Rủi ro còn lại:**
- Hai mục P2 chưa có Decision, đề xuất PO / Winston quyết:
  - App báo `CLOCK_TAMPERED` nhầm khi máy ngủ lúc offline (cũng có trong thiết kế architecture 8.3 và client tham chiếu).
  - `backend-ready` đưa token engine tới webview bất kể gate (repo app).
- Notes đề nghị ghi ticket bug cho P2 / P3, nhưng workflow cấm ghi file ticket. Tài liệu ghi "đề xuất PO tạo ticket bug".
- Bước thủ công chưa làm (mục 6 của tài liệu): quét VietQR bằng app ngân hàng, in phiếu thu PDF, đo kích hoạt ≤ 30 giây, kiểm trên trình duyệt thật.
- Số đo p95 trên VPS: Story 7.3.
- Phía phần mềm (A1, A2, A3, D4–D7, thử offline và chỉnh giờ trên app thật): Story 7.5.
