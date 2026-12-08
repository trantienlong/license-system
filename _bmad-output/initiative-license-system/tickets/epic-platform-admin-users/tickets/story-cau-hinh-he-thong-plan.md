---
title: 'Cấu hình hệ thống'
type: feature
ticket: '9'
created: '2026-12-08'
status: built
baseline_revision: '1c16ed3ad4166d2160e42ab39391ce8ac7a41949'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Admin chưa xem, chưa sửa được cấu hình công ty (kèm logo), ngân hàng, license, SMTP. Mật khẩu SMTP chưa được mã hóa. Web admin chưa có nguồn `warnDays` thật, trang `/settings` vẫn là trang giữ chỗ. Story 1.7, 2.8, 2.9, 3.6 cần `FileStorage`, `banks.json` và SMTP đã mã hóa từ story này.

**Approach:**
- API `/api/admin/settings/*` đọc / ghi từng nhóm bằng schema Zod trong shared. Mỗi lần ghi khóa dòng `Setting` và ghi audit `SETTINGS_UPDATE` trong cùng transaction.
- `smtp.pass` mã hóa AES-256-GCM bằng `SETTINGS_ENC_KEY` và không bao giờ trả về.
- Logo lưu qua `FileStorage` bản local (`UPLOAD_DIR`).
- `GET /api/admin/banks` đọc `vietqr/banks.json`.
- Trang Cấu hình có 5 Card. Hook `useWarnDays` lấy `warnDays` từ `GET /settings/public`.

## Boundaries & Constraints

**Always:**
- Nhóm sửa được: `company`, `bank`, `license`, `smtp`. Route tĩnh từng nhóm, nên nhóm khác (kể cả `app`) không có route và trả 404 `NOT_FOUND`.
- Quyền:
  - `GET /settings/public`: mọi người đã đăng nhập.
  - Mọi route khác (gồm `/banks`, logo): `@Roles(ADMIN)`.
  - Guard là `JwtAdminGuard, RolesGuard`.
- `smtp.pass`:
  - Lưu dạng `iv:tag:ciphertext` base64 (IV 12 byte ngẫu nhiên mỗi lần lưu, tag 16 byte). Chưa đặt thì lưu `''`.
  - API trả `'••••'` (`SMTP_PASSWORD_MASK`) khi đã có mật khẩu, `''` khi chưa có.
  - PUT gửi `'••••'` thì giữ nguyên bản đã lưu, gửi `''` thì xóa, gửi chuỗi khác thì mã hóa.
  - Không giải mã khi GET, không bao giờ trả ciphertext.
- Ghi (PUT, logo) đi qua một hàm `update` chung: transaction, khóa dòng `Setting` (`FOR UPDATE`), ghi `updatedById`, `AuditService.log(..., tx)`. Audit có `action: SETTINGS_UPDATE`, `entityType: Setting`, `entityId` = tên nhóm, `before` / `after` = cả nhóm dạng lưu.
- `company.logoKey` chỉ đổi qua endpoint logo. PUT company bỏ qua `logoKey` trong body. Bank: server lấy `bankName` từ `banks.json` theo `bin`.
- Kiểm tra logo bằng magic bytes (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`). Không tin `mimetype` hay đuôi file.
- Schema dùng chung cho API và form. Thông điệp lỗi tiếng Việt viết sẵn trong schema shared.
- UI: Skeleton khi tải, lỗi lưu báo bằng `message.error` (UX mục 5). Nút bắt đầu bằng động từ.

**Never:**
- Không thêm thư viện (không `@types/multer`, `file-type`, `nodemailer`). Multer đã có trong `@nestjs/platform-express`. Không sửa schema Prisma, không sửa `navigation.ts`.
- Không làm phần của story khác:
  - `POST /settings/smtp/test` và gửi mail (1.7);
  - nhóm `app` (3.4);
  - xem trước QR (2.8): khối này không render;
  - `GET /settings/public-key` (3.1): ô khóa công khai để trống, không gọi API;
  - `GET /api/client/logo`, `/meta` (3.6);
  - nhận webp và ảnh biên lai (2.9).
- Không đi qua `CustomerScopeService`: cấu hình không dính tới khách. Ma trận phạm vi có từ Story 2.2.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Đọc khi DB rỗng | ADMIN `GET /settings/{company,bank,license,smtp}` | 200, giá trị mặc định (`SETTING_DEFAULTS`); `smtp.pass` là `''` | — |
| Ghi rồi đọc | ADMIN `PUT /settings/license` hợp lệ, rồi GET | 200 trả giá trị mới, GET trả đúng giá trị đó; dòng `Setting.updatedById` = admin | — |
| Sai schema | `warnDays: -1`, thiếu trường, `sessionPolicy: 'X'`, company `name: ''`, smtp `port: 0` | 400, `details.fields[].field` chỉ đúng trường | `VALIDATION_ERROR` |
| Nhóm lạ | GET/PUT `/settings/app`, `/settings/foo` | 404 | `NOT_FOUND` |
| Quyền | STAFF gọi GET/PUT nhóm, logo, `/banks`; không token gọi mọi route (kể cả public) | 403 / 401 | `FORBIDDEN` / `UNAUTHORIZED` |
| Mật khẩu SMTP mới | PUT smtp `pass: 'Smtp-Secret-1'` | Phản hồi và GET có `pass: '••••'`. DB lưu `iv:tag:ct` (IV 12 B, tag 16 B), giải mã ra `'Smtp-Secret-1'`. Hai lần lưu cùng mật khẩu cho hai ciphertext khác nhau | — |
| Giữ / xóa mật khẩu | PUT `pass: '••••'`, rồi PUT `pass: ''` | Lần đầu: chuỗi trong DB không đổi. Lần sau: DB lưu `''`, GET trả `''` | — |
| Cấu hình công khai | STAFF hoặc ADMIN `GET /settings/public` | Đúng `{ company: {name,address,phone,zalo,logoKey}, license: {warnDays} }`, không thêm khóa nào | — |
| Ngân hàng | ADMIN `GET /banks` | 200, mảng `{bin, shortName, name}` đúng nội dung `banks.json` | — |
| BIN lạ | PUT bank `bin: '999999'` | 400, field `bin` | `VALIDATION_ERROR` |
| BIN đúng | PUT bank `bin: '970436'` kèm `bankName: 'X'` | `bankName: 'Vietcombank'` (lấy từ danh sách) | — |
| Company giữ logo | PUT company kèm `logoKey: 'hack'` | `logoKey` không đổi | — |
| Tải logo | `POST /settings/company/logo` multipart field `file`: PNG, JPEG, hoặc PNG đúng 1 048 576 byte | 200 trả `CompanySettings`. `logoKey` = `logos/<uuid>.png` hoặc `.jpg`; file trong `UPLOAD_DIR` giống hệt bytes gửi lên. `GET /settings/company/logo` trả lại đúng bytes kèm `Content-Type` đúng. Logo cũ bị xóa khỏi đĩa | — |
| Logo bị từ chối | 1 048 577 byte; text hoặc GIF đặt tên `logo.png` với type `image/png`; không có file | 413; 400 field `file`; 400 field `file`. `logoKey` không đổi, `UPLOAD_DIR` không có file mới | `PAYLOAD_TOO_LARGE`; `VALIDATION_ERROR` |
| Ghi DB lỗi sau khi lưu file | Transaction ném lỗi | File vừa ghi bị xóa, lỗi đi tiếp (unit test) | — |
| Chưa có logo | `GET /settings/company/logo` khi `logoKey` null, hoặc file đã mất | 404 | `NOT_FOUND` |
| Audit | Mỗi PUT và mỗi lần tải logo | Đúng 1 dòng `SETTINGS_UPDATE` / `Setting` / `<nhóm>`, `before` / `after` là cả nhóm. Dòng smtp có `pass: '[REDACTED]'`; JSON của dòng không chứa mật khẩu thật hay ciphertext | — |
| Env sai | Thiếu `SETTINGS_ENC_KEY`, không phải 32 byte base64, dùng giá trị mẫu khi production; thiếu `UPLOAD_DIR` | api không khởi động, lỗi nêu tên biến | `EnvValidationError` |

</intent-contract>

## Code Map

- `apps/api/src/modules/settings/{defaults.ts,settings.service.ts,settings.module.ts}`
  - `SETTING_DEFAULTS`, `SettingValues`, `get(group)`: gộp nông dữ liệu đã lưu lên mặc định. `get` giữ nguyên hành vi (dạng lưu, `pass` là ciphertext).
  - Module đã đăng ký trong `app.module.ts`, chưa có controller.
- `apps/api/test/settings.e2e-spec.ts`: e2e của `get`. Đang dựng module bằng `[PrismaModule, SettingsModule]`. Phải sửa vì `SettingsModule` sẽ cần `ENV` và `AuditService` (`createTestApp()` + `app.get(SettingsService)`, hoặc thêm `ConfigModule`, `AuditModule`).
- Bảng `Setting` (migration init): `"key" TEXT PK`, `"value" JSONB`, `"updatedAt" TIMESTAMPTZ(3) NOT NULL` (Prisma `@updatedAt`, SQL thô phải tự đặt), `"updatedById" UUID`.
- Mẫu controller: `apps/api/src/modules/audit-logs/audit-logs.controller.ts` (guard và `@Roles` ở class), `dto/*.dto.ts` (`createZodDto` của schema shared). `@CurrentUser()` lấy `AdminMe`.
- `apps/api/src/common/auth/roles.guard.ts`: `getAllAndOverride(handler, class)`, nên `@Roles(ADMIN, STAFF)` ở method ghi đè `@Roles(ADMIN)` ở class.
- `apps/api/src/common/errors/app.exception.ts`: `new AppException(400, ErrorCode.VALIDATION_ERROR, { fields: [{ field, message }] })` cho lỗi tự kiểm tra (BIN, file).
- `apps/api/src/common/filters/all-exceptions.filter.ts`: `PayloadTooLargeException` của multer → 413 `PAYLOAD_TOO_LARGE`, có sẵn.
- `apps/api/src/common/audit/audit.service.ts`: `log(entry, tx)`. `audit-record.ts` đã che khóa `pass` ở mọi độ sâu.
- `apps/api/src/config/env.ts`, `env.spec.ts`, `src/main.spec.ts` (`VALID_ENV`), `.env.example` ở gốc repo:
  - Mẫu biến bắt buộc kèm giá trị mẫu bị từ chối ở production: `JWT_ACCESS_SECRET` / `SAMPLE_JWT_ACCESS_SECRET`.
  - `env.spec.ts` có test so `.env.example` với hằng số mẫu.
  - `test/setup/global-setup.ts` nạp `.env` rồi `.env.example`, nên e2e tự có biến mới.
- `packages/shared/src/{index.ts,enums.ts,audit-actions.ts(+spec),error-codes.ts}`: mẫu export, hằng số, nhãn audit.
- `apps/admin/src/`:
  - `router.tsx`: `PAGE_COMPONENTS`, thêm `'/settings'`;
  - `api/audit-logs.ts`: mẫu hook;
  - `utils/api-error.ts`: `apiErrorMessage`;
  - `test-utils.tsx`: `renderApp`, `mockApi`, `apiError`, `ADMIN_ME`, `STAFF_ME`;
  - `pages/change-password/change-password-page.tsx`: mẫu form và rule dùng schema shared, `App.useApp().message`;
  - `pages/audit/audit-page.tsx`: mẫu Skeleton và Alert.
- Dữ liệu ngân hàng đã chuẩn bị: `/private/tmp/claude-501/s/959768160222/scratchpad/banks.json`.
  - Lấy từ `https://api.vietqr.io/v2/banks` ngày 2026-12-08: 77 mục `{bin, shortName, name}`.
  - Đã bỏ mục thứ hai của BIN trùng `971022` (ViCasso) và gom khoảng trắng thừa trong tên.
  - Chép nguyên file vào `apps/api/src/modules/vietqr/banks.json`. Nếu file đã mất thì tải lại và xử lý như trên.

## Tasks & Acceptance

**Execution:**

*Shared:*
- [x] `packages/shared/src/enums.ts` (+spec) -- thêm `SessionPolicy` (`KICK_OLD`, `REJECT_NEW`), cùng dạng `AdminRole`.
- [x] `packages/shared/src/schemas/settings.ts` (+`settings.spec.ts`), `index.ts` -- schema đầu vào PUT và type cho bốn nhóm (Design Notes); `PublicSettings`, `Bank`; hằng số `SMTP_PASSWORD_MASK`, `LOGO_MAX_BYTES` (1 048 576), `DEFAULT_WARN_DAYS` (2). Spec phủ biên hợp lệ / không hợp lệ, trim, viết hoa tiền tố.
- [x] `packages/shared/src/audit-actions.ts` (+spec) -- `SETTINGS_UPDATE` "Sửa cấu hình", entity `SETTING: 'Setting'` "Cấu hình".

*API:*
- [x] `apps/api/src/config/env.ts`, `env.spec.ts`, `src/main.spec.ts`, `.env.example` -- thêm `SETTINGS_ENC_KEY` và `UPLOAD_DIR` (Design Notes).
- [x] `apps/api/src/modules/files/` (+spec):
  - `file-storage.ts`: interface `FileStorage { put(key, data), get(key): Buffer|null, delete(key) }` và token `FILE_STORAGE`;
  - `local-file-storage.ts`: ghi dưới `UPLOAD_DIR`, tự tạo thư mục; key sau `resolve` nằm ngoài root thì ném lỗi; `get` file thiếu trả null; `delete` file thiếu không lỗi;
  - `image-type.ts`: `detectImageType(buf)` trả `'image/png' | 'image/jpeg' | null`;
  - `files.module.ts`: provider theo `ENV`, export.
- [x] `apps/api/src/modules/vietqr/` (+`banks.spec.ts`), `app.module.ts`:
  - `banks.json`;
  - `banks.ts`: `BANKS` (readonly, import JSON), `findBank(bin)`;
  - `banks.controller.ts`: `GET admin/banks`, ADMIN;
  - `vietqr.module.ts`;
  - spec: mỗi mục có BIN 6 chữ số, BIN không trùng, có VCB 970436.
- [x] `apps/api/src/modules/settings/secret-box.ts` (+spec) -- `encryptSecret(plain, key)`, `decryptSecret(stored, key)` (AES-256-GCM). Spec: mã hóa rồi giải mã ra lại; hai lần mã hóa khác nhau; sửa tag hoặc ciphertext thì ném lỗi; sai định dạng thì ném lỗi.
- [x] `apps/api/src/modules/settings/defaults.ts` -- các interface nhóm lấy từ shared, `warnDays: DEFAULT_WARN_DAYS`; giữ `AppSettings`, `SETTING_DEFAULTS`.
- [x] `apps/api/src/modules/settings/settings.service.ts` (+`settings.service.spec.ts`):
  - `view(group)` (che `pass`), `getPublic()`, `getSmtpWithPassword()` (giải mã, cho Story 1.7);
  - `updateCompany`, `updateBank`, `updateLicense`, `updateSmtp`, `setCompanyLogo`, `readCompanyLogo`;
  - spec: file mới bị xóa khi transaction lỗi; logo cũ bị xóa sau khi commit, xóa lỗi thì chỉ log.
- [x] `apps/api/src/modules/settings/{settings.controller.ts,dto/*.ts,settings.module.ts}` -- route ở Design Notes. Module import `FilesModule`.
- [x] `apps/api/test/settings.e2e-spec.ts` (sửa cách dựng module), `apps/api/test/settings-api.e2e-spec.ts` (mới) -- phủ mọi dòng của Matrix trừ dòng "Ghi DB lỗi" (đã có unit test) và dòng "Env" (`env.spec.ts`). `UPLOAD_DIR` trỏ tới `mkdtemp` (đặt `process.env` trước `createTestApp`), xóa sau khi xong.

*Admin:*
- [x] `apps/admin/src/utils/api-error.ts` (+test) -- `apiFieldErrors(err): ValidationFieldError[]` (rỗng khi không có).
- [x] `apps/admin/src/utils/zod-rule.ts` (+test) -- `zodRule(schema)` trả `FormRule`: ô sai thì reject với `issues[0].message`.
- [x] `apps/admin/src/api/settings.ts` -- `useSettings(group)`, `useUpdateSettings(group)`, `usePublicSettings()`, `useBanks()`, `useUploadCompanyLogo()`, `useCompanyLogo(logoKey)` (Design Notes).
- [x] `apps/admin/src/hooks/use-warn-days.ts` (+test) -- `useWarnDays(): number` lấy `warnDays` từ `/settings/public`; chưa tải xong hoặc lỗi thì trả `DEFAULT_WARN_DAYS`.
- [x] `apps/admin/src/pages/settings/` -- `settings-page.tsx`, `company-card.tsx`, `bank-card.tsx`, `license-card.tsx`, `smtp-card.tsx`, `public-key-card.tsx`, `settings-page.test.tsx` (theo UX 3.12 và Design Notes).
- [x] `apps/admin/src/router.tsx` -- `'/settings': SettingsPage`.

*Tài liệu:*
- [x] `docs/planning/architecture.md`:
  - §4: `files/` là "FileStorage (local; S3 sau)"; `vietqr/` có `banks.json`.
  - §7.1, dòng Cấu hình: thêm `GET /settings/company/logo` (ADMIN), ghi rõ `GET /settings/public`.
  - §12: luật kiểm tra `SETTINGS_ENC_KEY` (32 byte base64, giá trị mẫu bị từ chối ở production) và `UPLOAD_DIR` (đường dẫn tương đối tính từ thư mục chạy api).

**Acceptance Criteria:**
- Given ADMIN mở `/settings`, when trang tải xong, then:
  - có 5 Card: "Công ty", "Ngân hàng", "License", "SMTP", "Khóa công khai";
  - không có khối xem trước QR;
  - ô khóa công khai rỗng, nút "Sao chép" bị tắt;
  - không có request nào tới `/settings/public-key`.
- Given Card License, when đổi "Cảnh báo trước hạn (ngày)" thành 5 rồi bấm "Lưu", then gửi `PUT /settings/license` có `warnDays: 5` và hiện "Đã lưu cấu hình.". When nhập 31, then ô báo lỗi theo schema shared và không gửi request.
- Given Card SMTP với `pass: '••••'`, when bấm "Lưu" mà không sửa ô mật khẩu, then body gửi đi có `pass: '••••'`.
- Given Card Ngân hàng, when mở Select, then thấy các ngân hàng từ `GET /banks`. Lưu thì body gồm `bin`, `accountNo`, `accountName`.
- Given Card Công ty, when chọn một file PNG hợp lệ, then gửi `POST /settings/company/logo` dạng `FormData` có field `file`, và Card hiện ảnh `alt="Logo công ty"` lấy từ `GET /settings/company/logo`. When file > 1 MB hoặc không phải PNG / JPEG, then hiện lỗi và không gửi request.
- Given STAFF mở `/settings`, when trang render, then thấy trang 403 và không có request nào tới `/settings/*` hay `/banks`.
- Given `GET /settings/public` trả `warnDays: 5`, when một component dùng `useWarnDays()`, then nhận 5. Trước khi tải xong thì nhận 2.
- Given mã sau thay đổi, when chạy `pnpm --filter admin build` và `pnpm --filter api build`, then cả hai build được, và `dist` của api có `modules/vietqr/banks.json`.

## Implementation Notes

- Kiểm tra cục bộ (2026-12-08):
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: shared 144, api 298 (25 suite), admin 209 (18 file), đều xanh.
  - `pnpm --filter api test:e2e`: 18 suite, 248 test xanh (có `settings-api`, `settings`).
  - `pnpm build`: xanh, có `apps/api/dist/modules/vietqr/banks.json`. Cảnh báo chunk > 500 kB của Vite không phải lỗi.
- Kiểm thử thủ công: api bản build chạy trên `postgres-test` (cổng 3999, biến môi trường truyền qua shell, `SETTINGS_ENC_KEY` sinh ngẫu nhiên, `UPLOAD_DIR` là thư mục tạm, không tạo `.env`). Admin tạo bằng `cli seed-admin`.
  - Login ADMIN: có access token.
  - `PUT /settings/smtp` có `pass`: phản hồi `pass: "••••"`. `GET`: `"••••"`. DB lưu `iv:tag:ct` (IV 16 ký tự base64 = 12 byte, tag 24 ký tự = 16 byte).
  - `POST` logo PNG 300 byte: 200, `logoKey = logos/<uuid>.png`. `GET` logo: 200, `Content-Type: image/png`, `Cache-Control: no-store`, bytes giống hệt (`cmp`).
  - `GET /settings/public`: đúng hai khóa. `GET /banks`: 77 mục.
  - File 1 048 577 byte: 413 `PAYLOAD_TOO_LARGE`. Text "GIF89a…" đặt tên `logo.png`: 400 field `file`. `GET /settings/app`: 404. Thư mục upload vẫn chỉ có 1 file.
  - Nhật ký: `SETTINGS_UPDATE / Setting / smtp` (`pass: [REDACTED]`) và `... / company`.
  - Đã dừng api, xóa thư mục tạm, xóa dữ liệu thử trong `postgres-test`.
- Kiểm thử trên trình duyệt thật (2026-12-08, sau commit 443fe6e): api bản build (cổng 3000) và Vite dev (cổng 5173) trên `postgres-test`, biến môi trường truyền qua shell, `UPLOAD_DIR` tạm, không tạo `.env`. Chrome headless điều khiển bằng `playwright-core`.
  - Đăng nhập ADMIN, bấm menu "Cấu hình": tới `/settings`, mục menu được chọn. 5 Card đúng thứ tự: Công ty, Ngân hàng, License, SMTP, Khóa công khai.
  - License: đổi "Số ngày dùng thử" 3 → 5, Lưu: PUT 200, toast "Đã lưu cấu hình.".
  - SMTP: nhập máy chủ, cổng, tên đăng nhập, mật khẩu, email, Lưu: PUT 200. Ô mật khẩu chuyển thành `••••`. DB lưu `iv:tag:ct`. Lưu lại với `••••` thì chuỗi mã hóa trong DB không đổi.
  - Ngân hàng: gõ "Vietcombank" trong ô chọn, chọn, Lưu: PUT 200, `bin = 970436`.
  - Logo: chọn file PNG 96x48: POST 200, ảnh xem trước hiện đúng 96x48, toast "Đã cập nhật logo.".
  - Tải lại trang: mật khẩu vẫn `••••`, máy chủ SMTP, số ngày dùng thử 5, ngân hàng Vietcombank, logo đều còn.
  - Nhật ký: 5 dòng `SETTINGS_UPDATE`, mật khẩu là `[REDACTED]`, không dòng nào chứa mật khẩu thật.
  - Không có phản hồi `/api` lỗi. Lỗi console duy nhất: `/favicon.ico` 404, do web admin chưa có favicon (có từ trước, ngoài phạm vi 1.9).
  - Đã dừng api và Vite, xóa thư mục tạm, xóa ADMIN thử, cấu hình, nhật ký, refresh token trong `postgres-test`.
- Lưu ý vận hành: `.env` đã có từ trước cần thêm `SETTINGS_ENC_KEY` và `UPLOAD_DIR` (lấy từ `.env.example`), nếu không api không khởi động và báo tên biến. E2E tự lấy từ `.env.example`.
- Không thêm thư viện. Không sửa schema Prisma, `navigation.ts`.
- Khác plan (ghi khi làm, chưa qua review):
  - `banks.json`: 7 tên ngân hàng từ VietQR dùng dấu tổ hợp (NFD, ví dụ `970436`). Đã chuẩn hóa NFC để ô tìm ngân hàng khớp chữ gõ bằng bộ gõ tiếng Việt. Ngoài ra giữ nguyên file đã chuẩn bị. `banks.spec.ts` kiểm tra tên ở dạng NFC.
  - Jest của api (`package.json`, `test/jest-e2e.json`): `moduleFileExtensions` đổi thành `ts, js, json`. Thứ tự cũ (`json` trước `ts`) làm Jest phân giải `./banks` thành `banks.json` thay vì `banks.ts`. Bản build không bị ảnh hưởng (Node ưu tiên `.js`).
  - Thêm file nhỏ ngoài danh sách để không lặp code giữa các Card: `pages/settings/settings-query-body.tsx` (Skeleton / Alert / form), `use-settings-form.ts` (lưu, `setFieldsValue`, `setFields`, `message`), `save-button.tsx`.
  - Shared export thêm `EDITABLE_SETTING_GROUPS`, `EditableSettings`, `EditableSettingsInput`, `EDITABLE_SETTINGS_SCHEMAS` (cho hook `useSettings(group)` / `useUpdateSettings(group)`), `LOGO_CONTENT_TYPES`, và các thông điệp `LOGO_REQUIRED_MESSAGE`, `LOGO_TYPE_MESSAGE`, `LOGO_TOO_LARGE_MESSAGE`, `UNKNOWN_BANK_MESSAGE` (API và form dùng chung).
  - `from` của SMTP được trim trước khi kiểm tra email (bảng Design Notes chỉ ghi "`''` hoặc email").
  - Hook `usePublicSettings` có `staleTime` 60 giây để nhiều component dùng `useWarnDays()` không gọi lại API liên tục; lưu cấu hình vẫn làm mới ngay.
- Sửa sau review: `settings-query-body.tsx` chỉ dựng form khi `query.isFetchedAfterMount`. Mở lại `/settings` mà cache còn dữ liệu thì Card hiện Skeleton tới khi tải xong. Tải lỗi vẫn hiện Alert, vì TanStack đếm cả lần lỗi vào `isFetchedAfterMount`. Có test "builds the form from fresh data, not from an old cached group". Bỏ điều kiện này thì test đó đỏ.
- **Ghi cho Story 1.7** (không ghi được bằng `tickets.py note`: ticket 1.7 đã có plan, công cụ từ chối):
  - `PUT /settings/smtp` gửi `pass: '••••'` thì giữ mật khẩu đã lưu, kể cả khi đổi `host` hoặc `user` (Decision 2026-12-03 của ticket 1.9).
  - Trước khi gửi mail bằng `SettingsService.getSmtpWithPassword()` (`POST /settings/smtp/test`, quên mật khẩu), cần chốt có bắt nhập lại mật khẩu khi `host` hoặc `user` đổi không. Nếu không bắt, phiên ADMIN bị chiếm có thể trỏ `host` sang máy chủ khác để lấy mật khẩu SMTP lúc AUTH.

## Plan Change Log

## Review Triage Log

### 2026-12-08 — Review pass
- verdicts: 3 findings — high 0, medium 1, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Form của các Card dựng từ cache cũ rồi ghi đè cấu hình mới hơn, kể cả xóa mật khẩu SMTP. Đã kiểm tra:
    - `useSettings` có `staleTime` 0, `gcTime` mặc định 5 phút (`query-client.ts` chỉ tắt retry và refetch khi focus).
    - Quay lại `/settings` thì `isPending` false, `SettingsQueryBody` dựng form ngay với dữ liệu cũ. antd `Form` không áp lại `initialValues`, và PUT thay cả nhóm.
    - Đã sửa: `SettingsQueryBody` chỉ dựng form sau lần tải sau khi mount (`isFetchedAfterMount`), có test cache cũ rồi API trả nhóm mới. Kiểm tra lại toàn bộ xanh.
  - `[low]` `[reject]` Multipart gửi sai tên field hoặc nhiều file thì trả 400 `BAD_REQUEST` (`details: {}`), không phải 400 `VALIDATION_ERROR` field `file`. Đã kiểm tra: `transformException` của multer đổi `LIMIT_UNEXPECTED_FILE` / `LIMIT_FILE_COUNT` thành `BadRequestException`. Không sửa:
    - request vẫn bị từ chối 400 và không đổi dữ liệu;
    - web admin luôn gửi đúng một file ở field `file`, chỉ request tự dựng mới gặp;
    - sửa phải thêm lớp bắt lỗi multer, không phải sửa trực tiếp.
  - `[low]` `[reject]` Gửi `'••••'` khi đổi `host` vẫn giữ mật khẩu cũ, nên sau này có thể lấy mật khẩu bằng cách trỏ `host` sang máy chủ khác. Đã kiểm tra: `nextSmtpPass` giữ ciphertext khi nhận mặt nạ, đúng Decision 2026-12-03 của ticket. Không sửa ở 1.9:
    - trong mã hiện tại chưa có đường nào giải mã rồi gửi mật khẩu đi (chưa có gửi mail), nên chưa gây hại;
    - chỉ gặp khi phiên ADMIN bị chiếm;
    - sửa phải thêm nhánh và đổi hành vi đã chốt.
    - Đã ghi cho Story 1.7 ở Implementation Notes (story này dùng `getSmtpWithPassword()` để gửi mail).

## Design Notes

**Route** (`@Controller('admin/settings')`, class có `@UseGuards(JwtAdminGuard, RolesGuard) @Roles(ADMIN)`):
- `GET public`: `@Roles(ADMIN, STAFF)`.
- `GET|PUT company`, `bank`, `license`, `smtp`.
- `POST company/logo`: `FileInterceptor('file', { limits: { fileSize: LOGO_MAX_BYTES, files: 1 } })`, `@HttpCode(200)`.
- `GET company/logo`: `StreamableFile` với `type` theo đuôi key, header `Cache-Control: no-store`.

Route tĩnh nên không đụng `GET /settings/public-key` (3.1), `PUT /settings/app` (3.4), `POST /settings/smtp/test` (1.7). Kiểu tham số file khai báo cục bộ (`{ buffer: Buffer; size: number }`), không cần `@types/multer`. Không có file thì báo 400, field `file`, "Chọn file ảnh logo.".

**Schema shared** (thông điệp tiếng Việt viết trong schema):

| Nhóm | Trường PUT | Ràng buộc |
|---|---|---|
| company | name, address, phone, zalo | trim; name 1–200; address ≤ 500; phone ≤ 30, chỉ `[0-9+().\s-]`; zalo ≤ 100 |
| bank | bin, accountNo, accountName | bin `^\d{6}$`; accountNo `^[0-9A-Za-z]{1,19}$`; accountName trim 1–100 |
| license | 8 trường FR-132 | số nguyên: warnDays 0–30, trialDays 1–90, offlineGraceHours 0–720, heartbeatIntervalMinutes 1–10 (architecture §10: "đang online" = heartbeat trong 10 phút), defaultMaxDevices 1–100; sessionPolicy enum; requireReceiptImage boolean; transferCodePrefix trim, viết hoa, `^[A-Z0-9]{2,10}$` |
| smtp | host, port, user, pass, from | host trim ≤ 255, không khoảng trắng; port 1–65535; user ≤ 255; pass ≤ 256; from `''` hoặc email |

Type đọc ra: `CompanySettings` (thêm `logoKey: string | null`), `BankSettings` (thêm `bankName`), `LicenseSettings`, `SmtpSettings`. Mọi khóa đều bắt buộc (PUT thay cả nhóm). Khóa thừa bị bỏ (mặc định của `z.object`).

**Ghi một nhóm** (`SettingsService`, mọi lần ghi đi qua đây):
```ts
private update<G>(group: G, actorId: string, next: (current: SettingValues[G]) => SettingValues[G]) {
  return this.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "Setting" ("key","value","updatedAt") VALUES (${group}, '{}'::jsonb, now()) ON CONFLICT ("key") DO NOTHING`;
    const [row] = await tx.$queryRaw<{ value: unknown }[]>`SELECT "value" FROM "Setting" WHERE "key" = ${group} FOR UPDATE`;
    const before = merge(group, row.value); const after = next(before);
    await tx.setting.update({ where: { key: group }, data: { value: after, updatedById: actorId } });
    await this.audit.log({ action: SETTINGS_UPDATE, entityType: SETTING, entityId: group, before, after }, tx);
    return after;
  });
}
```
Khóa dòng để PUT company không ghi đè `logoKey` vừa tải lên, và `'••••'` giữ đúng mật khẩu mới nhất. Không cộng mặc định khi `INSERT` (ghi `{}`): `merge` đã làm việc đó.

**Logo**:
1. `detectImageType`; không phải PNG / JPEG thì 400.
2. `storage.put('logos/<uuid>.<png|jpg>')`.
3. `update('company', …logoKey)`. Lỗi thì `storage.delete(key mới)` rồi ném tiếp.
4. Sau commit: `storage.delete(logo cũ)`. Lỗi ở bước này chỉ log warn (`Logger` của Nest).

**Env**:
- `SETTINGS_ENC_KEY`: bắt buộc, khớp `^[A-Za-z0-9+/]{43}=$` (32 byte base64). Thông điệp: "phải là khóa 32 byte mã hóa base64 (44 ký tự)".
  - `SAMPLE_SETTINGS_ENC_KEY` là base64 của chuỗi 32 ký tự `dev-only-settings-enc-key-32byte`. Đặt vào `.env.example`, kèm lệnh sinh khóa `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
  - Production từ chối giá trị mẫu, cùng cách với JWT, thông điệp không chứa khóa.
  - Env giữ chuỗi. Service tự `Buffer.from(…, 'base64')`.
- `UPLOAD_DIR`: bắt buộc, `path.resolve` thành đường dẫn tuyệt đối. `.env.example` đặt `UPLOAD_DIR=./uploads`: api chạy ở `apps/api`, và `.gitignore` đã có `uploads/`.

**Admin**:
- Query key `['settings', group]`, `['settings','public']`, `['banks']` (`staleTime: Infinity`), `['settings','company-logo', logoKey]`.
- Lưu thành công: `setQueryData` nhóm đó và `invalidate` `['settings','public']`. Tải logo dùng `FormData` qua `http`.
- `useCompanyLogo` tải `responseType: 'blob'` rồi đổi sang data URL bằng `FileReader`. Không dùng `createObjectURL`, nên không cần revoke và không phải `setState` trong effect.
- Mỗi Card có `Form` riêng:
  - render khi đã có dữ liệu, với `initialValues`; đang tải thì `Skeleton`; tải lỗi thì `Alert`;
  - nút "Lưu";
  - thành công thì `form.setFieldsValue(phản hồi)` và `message.success('Đã lưu cấu hình.')`;
  - lỗi thì `form.setFields` theo `apiFieldErrors`, kèm `message.error(apiErrorMessage)`.
- Rule ô: `zodRule(schema.shape.x)`.
- Card Ngân hàng: Select `showSearch`, nhãn `shortName - name`, giá trị `bin`.
- Card SMTP: `Input.Password`, `extra` "Để nguyên •••• nếu không đổi mật khẩu.".
- Card Công ty:
  - `Upload` có `beforeUpload` kiểm tra loại và kích thước rồi trả `false`, sau đó tự gọi mutation;
  - lỗi tải lên hiện `apiFieldErrors[0]?.message ?? apiErrorMessage`;
  - có logo thì hiện `<img alt="Logo công ty">`.
- Card Khóa công khai: `Input.TextArea` readOnly, rỗng, placeholder "Chưa có khóa công khai."; nút "Sao chép" bị tắt khi rỗng.

**Quyết định khi tài liệu chưa nói rõ:**
- `GET /banks` chỉ cho ADMIN, theo bảng architecture §7.1 và TCCN 4. Epic R9 ghi "người đã đăng nhập", nhưng story và architecture thắng.
- Thêm `GET /settings/company/logo` để Card xem trước được logo đã lưu (UX 3.12), cùng cách Story 1.8 đã thêm `/audit-logs/actors`.
- POST logo trả 200, vì đây là cập nhật cấu hình, không tạo tài nguyên mới.

## Verification

**Commands:**
- `pnpm --filter @license-system/shared test && pnpm --filter api test && pnpm --filter admin test` -- expected: xanh, có test mới.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `pnpm --filter api test:e2e` (Docker chạy `postgres-test`, `pnpm db:up`) -- expected: xanh, gồm `settings-api` và `settings`.
- `pnpm build` -- expected: build được; có `apps/api/dist/modules/vietqr/banks.json`.

**Manual checks:**
- Chạy api bản build trên DB `postgres-test` (biến môi trường truyền qua shell, không tạo `.env`), `UPLOAD_DIR` trỏ tới thư mục tạm. Dùng curl lần lượt: login ADMIN, `PUT /settings/smtp` có `pass`, `GET` (thấy `••••`), `POST` logo PNG, `GET` logo. Ghi kết quả vào Implementation Notes. Dừng tiến trình và dọn dẹp khi xong.

## Auto Run Result

Status: built

**Tóm tắt:**
- API cấu hình `/api/admin/settings`:
  - đọc / ghi nhóm `company`, `bank`, `license`, `smtp` (ADMIN), schema Zod dùng chung trong shared; nhóm `app` và nhóm lạ trả 404;
  - `GET /settings/public` cho mọi người đã đăng nhập: công ty và `warnDays`.
- Mỗi lần ghi chạy trong transaction có `FOR UPDATE` trên dòng `Setting`, ghi `updatedById` và một dòng audit `SETTINGS_UPDATE` (trước / sau cả nhóm).
- Mật khẩu SMTP:
  - mã hóa AES-256-GCM bằng `SETTINGS_ENC_KEY`, lưu dạng `iv:tag:ciphertext`;
  - API chỉ trả `'••••'` (hoặc `''` khi chưa có); gửi lại `'••••'` thì giữ mật khẩu cũ;
  - `getSmtpWithPassword()` giải mã cho Story 1.7.
- Logo công ty:
  - nhận PNG / JPEG ≤ 1 MB, kiểm tra magic bytes;
  - lưu qua `FileStorage` bản local (`UPLOAD_DIR`), logo cũ bị xóa sau khi commit;
  - `GET /settings/company/logo` để xem trước.
- `GET /api/admin/banks` (ADMIN): đọc `vietqr/banks.json` (77 ngân hàng VietQR, tên chuẩn NFC).
- Trang `/settings`:
  - 5 Card: Công ty (có tải và xem trước logo), Ngân hàng (Select theo BIN), License, SMTP, Khóa công khai (ô rỗng, nút sao chép tắt);
  - chưa có khối xem trước QR.
- Hook `useWarnDays()` lấy `warnDays` thật từ `/settings/public`, mặc định 2 khi chưa tải xong.

**File thay đổi:**
- `packages/shared/src/schemas/settings.ts` (+spec): schema PUT bốn nhóm, type đọc ra, `PublicSettings`, `Bank`, hằng số và thông điệp dùng chung.
- `packages/shared/src/{enums,audit-actions,index}.ts` (+spec): `SessionPolicy`, `SETTINGS_UPDATE` / `Setting`.
- `apps/api/src/config/env.ts` (+spec), `src/main.spec.ts`, `.env.example`: `SETTINGS_ENC_KEY`, `UPLOAD_DIR`.
- `apps/api/src/modules/files/*` (+spec): `FileStorage`, `LocalFileStorage`, `detectImageType`, `FilesModule`.
- `apps/api/src/modules/vietqr/*` (+spec): `banks.json`, `banks.ts`, `BanksController`, `VietqrModule`. `app.module.ts`: đăng ký.
- `apps/api/src/modules/settings/{secret-box,settings.service,settings.controller,settings.module,defaults}.ts`, `dto/` (+spec): mã hóa, đọc / ghi, route.
- `apps/api/package.json`, `test/jest-e2e.json`: thứ tự `moduleFileExtensions` (`ts` trước `json`).
- `apps/api/test/settings-api.e2e-spec.ts` (mới), `test/settings.e2e-spec.ts`: e2e.
- `apps/admin/src/api/settings.ts`, `hooks/use-warn-days.ts` (+test), `utils/{zod-rule,api-error}.ts` (+test): hook và helper.
- `apps/admin/src/pages/settings/*` (+test): trang Cấu hình. `router.tsx`: `/settings` mở trang thật.
- `docs/planning/architecture.md`:
  - §4: `files/`, `vietqr/banks.json`.
  - §7.1: `GET /settings/company/logo`, `GET /settings/public`.
  - §12: luật kiểm tra `SETTINGS_ENC_KEY`, `UPLOAD_DIR`.

**Review (quick, 1 lượt, 3 phát hiện):**
- Patch 1 (medium): form dựng từ cache cũ có thể ghi đè cấu hình mới hơn và xóa mật khẩu SMTP. Đã sửa bằng `isFetchedAfterMount`, có test.
- Bác 2 (low):
  - Multipart sai field hoặc nhiều file trả 400 `BAD_REQUEST` thay vì `VALIDATION_ERROR` field `file`: vẫn bị từ chối, web admin không gặp, sửa phải thêm lớp bắt lỗi multer.
  - `'••••'` giữ mật khẩu khi đổi `host`: đúng Decision của ticket, chưa có đường gửi mật khẩu đi. Đã ghi cho Story 1.7 ở Implementation Notes.
- Deferred: không có.
- Follow-up review recommended: `false`. Lượt đầu chỉ patch 1 medium, không có high (ngưỡng là 1 high hoặc 2 medium).

**Kiểm thử (sau patch):**
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh. shared 144, api 298 (25 suite), admin 210 (18 file).
- `pnpm --filter api test:e2e`: xanh, 248 test / 18 suite (gồm `settings-api`, `settings`).
- `pnpm build`: xanh, có `apps/api/dist/modules/vietqr/banks.json`. Cảnh báo chunk > 500 kB của Vite đã có từ trước.
- Ma trận I/O: cả 18 dòng có test đã chạy và xanh. Dòng "Ghi DB lỗi" kiểm bằng unit test, dòng "Env sai" bằng `env.spec.ts`.
- Kiểm thử thủ công bằng curl trên api bản build và DB `postgres-test`: xem Implementation Notes.

**Rủi ro còn lại:**
- `.env` có sẵn từ trước phải thêm `SETTINGS_ENC_KEY` và `UPLOAD_DIR` (lấy từ `.env.example`), nếu không api không khởi động (có báo tên biến).
- Đổi `SETTINGS_ENC_KEY` thì mật khẩu SMTP đã lưu không giải mã được, phải nhập lại.
- Hai admin cùng mở form một lúc: người lưu sau vẫn ghi đè người lưu trước (PUT thay cả nhóm, không có kiểm tra phiên bản).
- Chưa thử trang Cấu hình bằng trình duyệt thật, chỉ có test Vitest và jsdom.
- Ô khóa công khai rỗng, không gọi API. Story 3.1 phải nối `GET /settings/public-key` vào `PublicKeyCard` (prop `publicKey`).
- Cảnh báo cho Story 1.7 về `'••••'` khi đổi `host` nằm ở Implementation Notes, vì không ghi được note vào ticket 1.7.
