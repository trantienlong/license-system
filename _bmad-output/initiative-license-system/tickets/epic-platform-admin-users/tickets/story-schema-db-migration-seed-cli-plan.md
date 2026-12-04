---
title: 'Story 1.2: Schema DB, migration, seed, CLI'
type: feature
ticket: '2'
created: '2026-12-04'
status: built
baseline_revision: '3681f87fe7f921700d20d816a54c8b519fc65629'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Hiện `schema.prisma` mới có generator và datasource: chưa có model, chưa có migration, chưa có cách tạo Admin đầu tiên, chưa có giá trị mặc định cho Setting. Story 1.4 cần Admin seed để đăng nhập, và mọi module sau dùng chung mô hình dữ liệu của architecture mục 5.

**Approach:** Đưa nguyên khối Prisma của architecture mục 5 vào `schema.prisma`. Tạo migration đầu tiên do Prisma sinh, rồi thêm tay sequence `customer_code_seq` và ba unique index một phần. Thêm CLI `seed-admin` / `reset-admin-password` (Argon2id). Thêm `SettingsService.get(group)` trả giá trị mặc định từ `settings/defaults.ts`. Mỗi tiêu chí chấp nhận có e2e chạy trên `postgres-test`.

## Boundaries & Constraints

**Always:**
- Schema giống hệt architecture mục 5 (mọi `DateTime` là `@db.Timestamptz(3)`, riêng `UsageDaily.date` là `@db.Date`). Không khai báo `@unique` cho `AdminUser.username`, `Customer.username`, `DiscountCode.code`. Ba trường này dùng unique index một phần viết bằng SQL trong migration, đúng tên ở mục 5: `AdminUser_username_active_key`, `Customer_username_active_key`, `DiscountCode_code_active_key`.
- Mật khẩu băm bằng Argon2id, `memoryCost` 19456 (19 MiB), `timeCost` 2, `parallelism` 1 (architecture mục 11). Username trim và đổi về chữ thường trước khi lưu hoặc tìm.
- Không in và không log mật khẩu, trừ mật khẩu tạm mà `reset-admin-password` phải in theo tiêu chí chấp nhận. `seed-admin` không bao giờ in mật khẩu.
- Thông báo của CLI bằng tiếng Việt; tên lệnh, mã và định danh bằng tiếng Anh. Thời gian lưu UTC; test chạy với `TZ=UTC`.
- Thêm biến môi trường thì cập nhật `.env.example` (DoD trong epics.md).

**Never:**
- Không làm `AuditService`, `audit-actions.ts`, hay ghi `AuditLog` (Story 1.8). Hai lệnh CLI chưa ghi audit; để lại ghi chú cho Story 1.8 (xem Tasks).
- Không làm API `/settings/:group`, schema Zod cho Setting, mã hóa `smtp.pass` (Story 1.9). Không làm config hoặc validate env bằng Zod (Story 1.3), đăng nhập hoặc guard (Story 1.4), `cli generate-keys` (Story 3.1).
- Không tạo dữ liệu mẫu khách hoặc đơn, không tạo `prisma/seed.ts`.
- Không dùng `prisma db push`. Không sửa `global-setup.ts`, `reset-db.ts`, `db-reset-*.e2e-spec.ts` của Story 1.1.
- Không thêm thư viện nào ngoài `argon2` (không ts-node, tsx hay nest-commander).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| seed lần đầu | Chưa có `AdminUser` role ADMIN chưa xóa; `SEED_ADMIN_USERNAME=" Admin "`, `SEED_ADMIN_PASSWORD` ≥ 8 ký tự, `SEED_ADMIN_EMAIL=a@x.vn` | Tạo 1 AdminUser: username `admin`, role ADMIN, hash `$argon2id$v=19$m=19456,t=2,p=1$…`, email `a@x.vn`, fullName `Quản trị viên`, `mustChangePassword=false`. In "Đã tạo Admin admin". Mã thoát 0 | – |
| seed chạy lại | Đã có ADMIN chưa xóa (bất kể username) | Không ghi DB; in "Đã có tài khoản Admin, bỏ qua"; mã thoát 0 | – |
| seed không có email | `SEED_ADMIN_EMAIL` không đặt hoặc rỗng | `email = null` | – |
| seed thiếu biến | `SEED_ADMIN_USERNAME` hoặc `SEED_ADMIN_PASSWORD` không đặt hoặc rỗng sau trim | Không ghi DB | stderr nêu tên biến thiếu, mã thoát 1 |
| seed mật khẩu ngắn | `SEED_ADMIN_PASSWORD` < 8 ký tự | Không ghi DB | stderr "… phải có ít nhất 8 ký tự", mã thoát 1 |
| seed trùng username nhân viên | Chưa có ADMIN, nhưng có STAFF chưa xóa cùng username | Không tạo | Bắt lỗi unique (P2002), stderr "Username … đã được dùng", mã thoát 1 |
| reset Admin | ADMIN `admin` chưa xóa, mật khẩu P, có refresh token chưa thu hồi | In mật khẩu tạm 12 ký tự; hash mới khớp mật khẩu tạm, P không còn khớp; `mustChangePassword=true`; mọi refresh token chưa thu hồi của Admin này được đặt `revokedAt`. Mã thoát 0 | – |
| reset không tìm thấy | Username không tồn tại, là STAFF, hoặc ADMIN đã xóa mềm | Không đổi DB | stderr "Không tìm thấy Admin …", mã thoát 1 |
| reset thiếu đối số | `reset-admin-password` không kèm username | Không đổi DB | stderr in cách dùng, mã thoát 1 |
| lệnh lạ | Không có lệnh, hoặc lệnh không có trong danh sách | – | stderr in cách dùng (danh sách lệnh), mã thoát 1 |
| thiếu DATABASE_URL | `main.ts` chạy khi `DATABASE_URL` không đặt | – | stderr nêu tên biến, mã thoát 1, không kết nối DB |
| Setting rỗng | Bảng `Setting` trống | `get(g)` bằng `SETTING_DEFAULTS[g]` với cả 5 nhóm | – |
| Setting có một phần | Bản ghi `license` = `{ "warnDays": 5 }` | `get('license')` = mặc định của `license` với `warnDays: 5` | – |

</intent-contract>

## Code Map

- `docs/planning/architecture.md` -- dòng 171–532 là khối Prisma cần chép nguyên vào schema. Mục 5, cuối mục: tên các index một phần và sequence. Mục 5 "Khóa Setting": danh sách khóa và mặc định của `license`. Mục 11: tham số Argon2id. Mục 12: lệnh vận hành và biến `SEED_ADMIN_*`.
- `apps/api/prisma/schema.prisma` -- hiện chỉ có `generator client` và `datasource db`, đã khớp mục 5. Thay bằng khối mục 5, bỏ dòng chú thích "Model và migration làm ở Story 1.2."
- `apps/api/prisma.config.ts` -- đã trỏ `migrations.path: 'prisma/migrations'`, đọc `process.env.DATABASE_URL`. Không sửa.
- `apps/api/src/prisma/prisma.service.ts` -- `PrismaService extends PrismaClient`, adapter `PrismaPg`, kết nối lười. CLI tạo bằng `new PrismaService()` như `test/setup/reset-db.ts`. Không sửa.
- `apps/api/src/generated/prisma/` -- client sinh ra (gitignore). Sau khi sửa schema chạy `pnpm --filter api exec prisma generate`. Import qua `../generated/prisma/client` (enum `AdminRole` lấy từ đây).
- `apps/api/test/setup/global-setup.ts` -- đã drop / tạo lại schema `public` rồi chạy `prisma migrate deploy` trên `TEST_DATABASE_URL`. Migration mới tự được áp cho e2e. `reset-db.ts` TRUNCATE mọi bảng trước mỗi file.
- `apps/api/test/db-reset-a|b.e2e-spec.ts` -- tạo bảng `e2e_probe` (cột `serial`) trong DB test. Kiểm tra schema phải bỏ qua bảng này và sequence của nó.
- `apps/api/package.json` -- scripts hiện có: `build`, `dev`, `start`, `typecheck`, `test` (`TZ=UTC jest`), `test:e2e`. Jest unit có `roots` gồm `src` và `test/setup`.
- `pnpm-workspace.yaml` -- `onlyBuiltDependencies: ['@prisma/engines', 'prisma']`.
- `apps/api/src/app.module.ts` -- imports `PrismaModule`, `HealthModule`.
- `.env.example` -- hiện có `DATABASE_URL`, `TEST_DATABASE_URL`.
- Thăm dò (2026-12-04, Prisma 7.10.1, Postgres 18): khối mục 5 sinh ra 18 `CREATE TABLE` và 11 `CREATE TYPE`. Sau khi áp migration có thêm ba index một phần và sequence: `migrate diff --from-config-datasource --to-schema … --exit-code` thoát 0 ("empty migration"); `migrate dev --create-only` chỉ sinh file rỗng `-- This is an empty migration.` Kết luận: Prisma không đòi xóa index một phần. `migrate diff --from-migrations` cần `shadowDatabaseUrl`, nên không dùng. `pnpm --filter api prisma …` hiện lỗi `ERR_PNPM_RECURSIVE_RUN_NO_SCRIPT`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/api/package.json`, `pnpm-workspace.yaml` -- thêm dependency `argon2` `0.45.2` (ghim chính xác); thêm `argon2` vào `onlyBuiltDependencies`; thêm script `"prisma": "prisma"` (để `pnpm --filter api prisma migrate deploy` ở mục 12 chạy được) và `"cli": "node --env-file-if-exists=../../.env dist/cli/main.js"`; chạy `pnpm install`. -- Lệnh vận hành ở mục 12; argon2 là thư viện native nên cần build script.
- [x] `apps/api/prisma/schema.prisma` -- chép khối mục 5; `pnpm --filter api exec prisma generate`. -- Nguồn mô hình dữ liệu.
- [x] `apps/api/prisma/migrations/<timestamp>_init/migration.sql`, `apps/api/prisma/migrations/migration_lock.toml` -- sinh bằng `prisma migrate dev --create-only --name init` trên DB dev (`pnpm db:up`), rồi thêm ở cuối file một khối chú thích `-- Thêm tay (architecture mục 5)` gồm `CREATE SEQUENCE customer_code_seq;` và ba `CREATE UNIQUE INDEX … WHERE "deletedAt" IS NULL`. -- TCCN 1, 2.
- [x] `apps/api/src/common/auth/password.ts` (+ `password.spec.ts`) -- `hashPassword(plain)`, `verifyPassword(hash, plain)`, `generateTempPassword()`: 12 ký tự, sinh bằng `crypto.randomInt` từ bảng chữ bỏ ký tự dễ nhầm (`ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789`). Unit test: chuỗi hash có `$argon2id$v=19$m=19456,t=2,p=1$`, verify đúng / sai, mật khẩu tạm đúng độ dài và bảng chữ, hai lần gọi khác nhau. -- Story 1.4, 1.6, 1.10 dùng lại.
- [x] `apps/api/src/cli/seed-admin.ts`, `apps/api/src/cli/reset-admin-password.ts`, `apps/api/src/cli/run-cli.ts`, `apps/api/src/cli/main.ts` -- hành vi theo Matrix và Design Notes. `run-cli.spec.ts` (unit): lệnh lạ, không có lệnh, thiếu username → mã 1 kèm cách dùng, không chạm DB. -- TCCN 3, 4.
- [x] `apps/api/src/modules/settings/defaults.ts`, `settings.service.ts`, `settings.module.ts`; `apps/api/src/app.module.ts` thêm `SettingsModule` -- `SettingGroup`, kiểu từng nhóm, `SETTING_DEFAULTS`; `get(group)` theo Design Notes. -- TCCN 5; Story 1.9 thêm controller.
- [x] `apps/api/test/schema.e2e-spec.ts` -- trên DB test đã migrate:
  - tập bảng trong `public` (bỏ `_prisma_migrations`, `e2e_probe`) đúng bằng 18 model;
  - tập enum (`pg_type.typtype = 'e'`) đúng bằng 11 enum;
  - có đủ index từ `@unique`, `@@unique`, `@@index` của mục 5 (lấy tên trong `migration.sql`);
  - có ba index một phần, `indexdef` chứa `WHERE ("deletedAt" IS NULL)`;
  - có sequence `customer_code_seq`;
  - `information_schema.columns` không có cột `timestamp without time zone`;
  - mọi cột `timestamp with time zone` có `datetime_precision = 3`;
  - `UsageDaily.date` có kiểu `date`. -- TCCN 1.
- [x] `apps/api/test/partial-unique.e2e-spec.ts` -- với từng cặp `AdminUser.username`, `Customer.username`, `DiscountCode.code`: tạo bản ghi đã xóa mềm giá trị `an`, tạo bản ghi chưa xóa `an` (thành công), tạo bản ghi chưa xóa thứ hai `an` (bị từ chối, mong đợi `code: 'P2002'`; nếu adapter trả mã khác thì ghi vào Implementation Notes). `Customer` cần AdminUser làm `createdBy` / `owner` và `code` khác nhau. -- TCCN 2.
- [x] `apps/api/test/cli.e2e-spec.ts` -- gọi `runCli` trong tiến trình với `env` và `out` giả, phủ mọi dòng CLI của Matrix: seed hai lần, không email, thiếu biến, mật khẩu ngắn, trùng username nhân viên, reset thành công (kèm refresh token bị thu hồi), reset không tìm thấy (3 trường hợp). Xóa dữ liệu giữa các case nếu cần. -- TCCN 3, 4.
- [x] `apps/api/test/settings.e2e-spec.ts` -- `Test.createTestingModule({ imports: [PrismaModule, SettingsModule] })`: Setting rỗng thì `get` của cả 5 nhóm bằng `SETTING_DEFAULTS`, kèm kiểm tra cụ thể `license.warnDays === 2`, `license.sessionPolicy === 'KICK_OLD'`; dòng "Setting có một phần" của Matrix; sửa object trả về không làm đổi lần `get` sau. -- TCCN 5.
- [x] `.env.example` -- thêm `SEED_ADMIN_USERNAME=admin`, `SEED_ADMIN_PASSWORD=` (để trống: người vận hành tự đặt), `SEED_ADMIN_EMAIL=`. Sửa chú thích đầu file: CLI tự nạp `.env` ở gốc repo nếu có, còn api thì chưa. -- DoD.
- [x] `docs/planning/architecture.md` -- mục 3: thêm dòng `argon2` `0.45.2` vào bảng phiên bản. Mục 12: thêm một câu "`cli` chạy bản build (`dist/cli/main.js`, cần `pnpm build` trước) và nạp `.env` ở gốc repo nếu có". -- Giữ tài liệu khớp code.
- [x] Ghi chú cho Story 1.8: `uv run _bmad/method/scripts/tickets.py --project-root . note epic-platform-admin-users 8 "CLI seed-admin và reset-admin-password (Story 1.2) chưa ghi audit vì chưa có AuditService; Story 1.8 bổ sung (actor null, không có request)"`. Ghi lại vào Implementation Notes. -- Quy tắc audit (AGENTS quy tắc 7).

**Acceptance Criteria:**
- Given DB `postgres-test` rỗng, when chạy `pnpm --filter api test:e2e` (globalSetup áp migration), then `schema.e2e-spec.ts` xanh: đủ 18 bảng, 11 enum, các index, `customer_code_seq`, ba index một phần; không có cột `timestamp without time zone`; `UsageDaily.date` là `date`.
- Given DB test vừa `prisma migrate reset --force`, when chạy `pnpm --filter api prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`, then mã thoát 0. Chạy `prisma migrate dev --create-only --name drift_check` chỉ sinh migration rỗng (xóa file đó ngay sau khi kiểm tra).
- Given AdminUser `an` đã xóa mềm (tương tự `Customer.username`, `DiscountCode.code`), when tạo hai bản ghi chưa xóa cùng giá trị `an`, then bản thứ nhất được tạo, bản thứ hai bị DB từ chối.
- Given DB test đã migrate, chưa có Admin, và đã đặt `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_EMAIL`, when chạy `pnpm --filter api cli seed-admin` hai lần (sau `pnpm build`), then cả hai lần thoát 0 và DB có đúng một AdminUser role ADMIN, hash Argon2id, email đúng biến. Không đặt `SEED_ADMIN_EMAIL` thì email là NULL.
- Given Admin `admin` có mật khẩu P, when chạy `pnpm --filter api cli reset-admin-password admin`, then lệnh in mật khẩu tạm, P không còn khớp hash, `mustChangePassword = true`. Chạy với username không tồn tại thì lệnh báo lỗi và thoát mã khác 0.
- Given bảng Setting rỗng, when gọi `SettingsService.get(group)` cho `company`, `bank`, `license`, `smtp`, `app`, then nhận đúng giá trị trong `settings/defaults.ts` (`license.warnDays = 2`, `license.sessionPolicy = "KICK_OLD"`).

## Implementation Notes

- Migration `20261204142715_init` sinh bằng `prisma migrate dev --create-only --name init` trên DB dev (đang trống), giữ nguyên SQL Prisma sinh (18 `CREATE TABLE`, 11 `CREATE TYPE`, 24 index), nối khối `-- Thêm tay (architecture mục 5)` gồm `customer_code_seq` và ba unique index một phần.
- Adapter `@prisma/adapter-pg` trả đúng `code: 'P2002'` khi vi phạm index một phần (`partial-unique.e2e-spec.ts` xanh). Riêng `DiscountCode.code` test dùng `AN` vì mã giảm giá lưu chữ hoa.
- `prisma migrate reset --force` bị Prisma 7 chặn khi do AI agent chạy (đòi người dùng đồng ý qua `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`). Không lách cơ chế này. Thay vào đó kiểm tra trên DB tạm `license_drift` tạo mới trong container `postgres-test` (tương đương DB vừa reset): `migrate deploy` → `migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` thoát 0 ("No difference detected") → `migrate dev --create-only --name drift_check` chỉ sinh `-- This is an empty migration.` (đã xóa thư mục ngay) → sau `pnpm build`: `cli seed-admin` ×2, `cli reset-admin-password admin`, `cli reset-admin-password khong-co` thoát 0, 0, 0, 1; psql: đúng 1 ADMIN, `email = a@x.vn`, `mustChangePassword = t`, hash `$argon2id$v=19$m=19456,t=2,p=1$…`. Cuối cùng `DROP DATABASE license_drift`.
- Ngoài danh sách file: thêm `src/cli/main.spec.ts` để phủ dòng Matrix "thiếu DATABASE_URL". `main()` được export và chỉ tự chạy khi `require.main === module`; test xác nhận không tạo Prisma client và luôn `$disconnect`.
- `seed-admin` kiểm tra biến môi trường trước khi đọc DB: thiếu biến hoặc mật khẩu ngắn thì luôn thoát 1, kể cả khi đã có Admin. Mật khẩu không trim khi băm, chỉ trim để xét "rỗng".
- `runCli` chặt đối số: `seed-admin` không nhận đối số, `reset-admin-password` cần đúng một. Lỗi ngoài dự kiến (ví dụ mất DB) thành mã 1, dòng đầu in mã lỗi (`ECONNREFUSED`: Prisma để message rỗng khi không kết nối được).
- `verifyPassword` trả `false` (không ném) khi chuỗi hash hỏng.
- `SettingsService.get`: giá trị đã lưu không phải object phẳng (mảng, kiểu nguyên thủy) thì bỏ qua, trả bản sao mặc định. `SETTING_DEFAULTS` được `Object.freeze`.
- Khi không có `.env` ở gốc repo, Node in `../../.env not found. Continuing without it.` ra stderr (hành vi của `--env-file-if-exists`), không ảnh hưởng mã thoát.
- `main()` kết nối đúng `DATABASE_URL` lấy từ tham số `env` (mặc định tạo `PrismaClient` với `PrismaPg` từ URL đã kiểm tra), không dùng `PrismaService` vốn đọc `process.env`.
- Sửa thêm `docs/planning/architecture.md` mục 4: bỏ dòng `seed.ts` khỏi cây thư mục `apps/api/prisma/` (seed Admin là `src/cli/seed-admin`, story này không tạo `prisma/seed.ts`), `migrations/` thành nhánh cuối `└──`.
- Ghi chú cho Story 1.8 đã thêm bằng `tickets.py note epic-platform-admin-users 8 …` vào `story-nhat-ky-thao-tac.md` (mục `## Notes`). Hai file CLI có `TODO(Story 1.8)`.
- Kết quả: `pnpm lint`, `pnpm typecheck` xanh; `pnpm test` xanh (api 32 test / 6 suite, gồm `password.spec.ts`, `run-cli.spec.ts`, `main.spec.ts`; shared 2; admin 2); `pnpm --filter api test:e2e` xanh hai lần liên tiếp (49 test / 7 suite, gồm `schema`, `partial-unique`, `cli`, `settings`).

## Plan Change Log

## Review Triage Log

### 2026-12-04 — Review pass
- verdicts: 6 findings — high 0, medium 0, low 6, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` Kiểm tra lệch giữa migration và schema (`migrate diff`, `migrate dev --create-only`) không có e2e, và chạy trên DB tạm thay vì DB test sau `migrate reset --force`. Lý do bỏ qua:
    - Kiểm tra đã chạy và có ghi lại: diff thoát 0, migration sinh ra rỗng; phiên chính chạy lại sau khi vá cũng vậy.
    - DB tạm được tạo mới rồi áp migration, tức cùng trạng thái với DB vừa reset. Prisma 7 chặn `migrate reset --force` khi AI agent chạy.
    - Hậu quả thật (migration sau xóa index một phần) đã có `partial-unique.e2e-spec` và `schema.e2e-spec` bắt.
    - Muốn tự động hóa phải dựng DB riêng trong e2e, vì bảng `e2e_probe` sẽ lọt vào diff. Việc đó vượt quá một sửa trực tiếp.
  - `[low]` `[reject]` Đường chạy thật `pnpm --filter api cli …` (khối `require.main`, `--env-file-if-exists`, `dist/cli/main.js`) không có test tự động. Lý do bỏ qua:
    - Đã chạy thật hai lần (subagent và phiên chính, cả sau khi vá): mã thoát 0, 0, 0, 1; psql xác nhận đúng 1 ADMIN.
    - `main()` đã có `main.spec.ts`.
    - Muốn tự động hóa phải build trong e2e, vượt quá một sửa trực tiếp.
  - `[low]` `[reject]` Thiếu `DATABASE_URL` thì `cli`, `cli --help` hay lệnh lạ chỉ in lỗi `DATABASE_URL`, không in cách dùng. Lý do bỏ qua:
    - Chỉ xảy ra khi thiếu biến; khi đó thông báo vẫn rõ và thoát mã 1.
    - Khi dev, `.env` cấp biến này; trên production, môi trường container cấp. Người dùng hiếm khi gặp.
    - Sửa phải đổi thứ tự kiểm tra đối số và tạo client.
  - `[low]` `[patch]` `main()` kiểm tra `env.DATABASE_URL` nhưng client mặc định (`PrismaService`) kết nối bằng `process.env.DATABASE_URL`. Đã sửa: `createPrisma(url)` mặc định tạo `PrismaClient` + `PrismaPg` từ URL đã kiểm tra; `main.spec.ts` kiểm tra URL (đã trim) được truyền vào.
  - `[low]` `[reject]` Module `settings` chưa có `*.spec.ts` (AGENTS "Quy ước code"). Lý do bỏ qua:
    - Đây là quy ước, không thuộc nhóm "Quy tắc bắt buộc".
    - `SettingsService.get` đã được `settings.e2e-spec.ts` phủ trên DB thật.
    - Story 1.9 hoàn thiện module (controller, dto, spec). Thêm unit spec trùng lặp lúc này vượt quá một sửa trực tiếp.
  - `[low]` `[patch]` architecture mục 4 vẫn liệt kê `apps/api/prisma/seed.ts`, mâu thuẫn với code (seed nằm ở `src/cli/seed-admin`). Đã xóa dòng đó và đổi `migrations/` thành nhánh cuối `└──`.

## Design Notes

**CLI:** không có trình chạy TS trong stack, và Nest cần `emitDecoratorMetadata`, nên CLI là mã nguồn thường trong `src/cli/`, được `nest build` biên dịch ra `dist/cli/main.js`. Script `cli` chạy bản build (giống trong container production). `--env-file-if-exists=../../.env` nạp `.env` ở gốc repo khi chạy bằng pnpm (cwd là `apps/api`). Biến đã có trong môi trường được ưu tiên hơn biến trong file, và không có file thì bỏ qua. Logic tách khỏi `process` để e2e gọi trong tiến trình:

```ts
// run-cli.ts
export interface CliDeps { prisma: PrismaClient; env: NodeJS.ProcessEnv; out: Pick<Console, 'log' | 'error'> }
export async function runCli(args: string[], deps: CliDeps): Promise<number> { /* dispatch, trả mã thoát */ }
// main.ts: kiểm tra DATABASE_URL → new PrismaService() → process.exitCode = await runCli(process.argv.slice(2), …) → $disconnect trong finally
```

**seed-admin:** đây là lệnh tạo "Admin đầu tiên" (NFR-10, epic R2). Có bất kỳ ADMIN chưa xóa nào thì bỏ qua, kể cả khi `SEED_ADMIN_USERNAME` đã đổi. `isActive` mặc định true, `mustChangePassword` false, vì mật khẩu do người vận hành tự đặt qua biến môi trường. Không cần khóa chống chạy đồng thời: đây là lệnh vận hành thủ công, và hai lần chạy song song cùng username sẽ bị index một phần chặn.

**reset-admin-password:** chỉ áp dụng cho ADMIN chưa xóa. Theo FR-04, nhân viên do Admin đặt lại mật khẩu trên web, còn Admin quên mật khẩu thì dùng CLI. Không đổi `isActive`. Ghi hash mới, bật `mustChangePassword` và thu hồi refresh token trong cùng một `$transaction`, giống Story 1.7 "đặt lại mật khẩu thì thu hồi mọi phiên". Định dạng in: `Mật khẩu tạm của admin: <mk>` và một dòng nhắc phải đổi mật khẩu khi đăng nhập.

**Setting:** khóa DB là tên nhóm (`company`, `bank`, `license`, `smtp`, `app`). `get(group)` trả `{ ...SETTING_DEFAULTS[group], ...storedValue }` (gộp nông; các nhóm đều phẳng), hoặc một bản sao của mặc định khi chưa có dòng. Luôn trả object mới. Mặc định:
- `license` theo FR-132.
- Chuỗi của `company`, `bank`, `smtp` là `''`; `company.logoKey` là `null`; `smtp.port` là `587`.
- `app.latestVersion` và `app.minSupportedVersion` là `null` (chưa đặt thì không ép cập nhật).
- `smtp.pass` để nguyên giá trị đã lưu; giải mã thuộc Story 1.9.

**Migration:** giữ nguyên SQL Prisma sinh, chỉ nối thêm khối viết tay. Migration không có lệnh xóa index một phần, và thăm dò ở Code Map cho thấy Prisma không đòi xóa chúng.

## Verification

**Commands:**
- `pnpm install && pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh cả ba package, có `password.spec.ts` và `run-cli.spec.ts`.
- `pnpm db:up && pnpm --filter api test:e2e` -- expected: xanh, gồm `schema`, `partial-unique`, `cli`, `settings` và các suite cũ. Chạy hai lần liên tiếp vẫn xanh.
- `export DATABASE_URL=postgresql://license:license@localhost:5433/license_test; pnpm --filter api prisma migrate reset --force && pnpm --filter api prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` -- expected: mã thoát 0.
- Cùng `DATABASE_URL` đó: `pnpm --filter api prisma migrate dev --create-only --name drift_check` -- expected: migration mới chỉ chứa `-- This is an empty migration.`; xóa thư mục đó ngay.
- Cùng `DATABASE_URL` đó, sau `pnpm build`: `SEED_ADMIN_USERNAME=admin SEED_ADMIN_PASSWORD=<≥8 ký tự> SEED_ADMIN_EMAIL=a@x.vn pnpm --filter api cli seed-admin` hai lần, rồi `pnpm --filter api cli reset-admin-password admin`, rồi `pnpm --filter api cli reset-admin-password khong-co` -- expected: mã thoát 0, 0, 0, khác 0. Dùng `psql` trên container `postgres-test` xác nhận đúng 1 ADMIN, `mustChangePassword = t`.

**Manual checks (if no CLI):**
- `git status` không có `.env`, không có `apps/api/src/generated/`, không có thư mục `drift_check`.

## Auto Run Result

Status: built

**Tóm tắt:**
- Schema Prisma đủ 18 model, 11 enum theo architecture mục 5.
- Migration đầu tiên `20261204142715_init`: phần Prisma sinh, cộng thêm tay `customer_code_seq` và ba unique index một phần `WHERE "deletedAt" IS NULL`.
- CLI `seed-admin` / `reset-admin-password` (Argon2id; mật khẩu tạm 12 ký tự; reset thu hồi refresh token).
- `SettingsService.get(group)` trả mặc định từ `settings/defaults.ts`, gộp với giá trị đã lưu.
- Mỗi tiêu chí chấp nhận có e2e trên `postgres-test`.

**File thay đổi:**
- `apps/api/prisma/schema.prisma`: khối Prisma của architecture mục 5.
- `apps/api/prisma/migrations/20261204142715_init/migration.sql`, `migration_lock.toml`: migration đầu tiên.
- `apps/api/src/common/auth/password.ts` (+ spec): `hashPassword`, `verifyPassword`, `generateTempPassword` (dùng lại ở Story 1.4, 1.6, 1.10).
- `apps/api/src/cli/{main,run-cli,seed-admin,reset-admin-password}.ts` (+ `main.spec.ts`, `run-cli.spec.ts`): CLI vận hành.
- `apps/api/src/modules/settings/{defaults,settings.service,settings.module}.ts`, `apps/api/src/app.module.ts`: module Setting.
- `apps/api/test/{schema,partial-unique,cli,settings}.e2e-spec.ts`: e2e cho TCCN 1–5.
- `apps/api/package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`: `argon2` 0.45.2, script `cli` và `prisma`.
- `.env.example`: `SEED_ADMIN_*` và chú thích về việc CLI nạp `.env`.
- `docs/planning/architecture.md`: mục 3 thêm dòng argon2; mục 4 bỏ `prisma/seed.ts`; mục 12 thêm câu về `cli`.
- `story-nhat-ky-thao-tac.md` (ticket 1.8): ghi chú audit cho hai lệnh CLI, thêm bằng `tickets.py note`.

**Review (quick, 1 lượt):** 6 phát hiện, đều `low`.
- Đã vá 2:
  - `main()` kết nối bằng URL trong `env`.
  - Bỏ `seed.ts` khỏi architecture mục 4.
- Hoãn 0.
- Bỏ qua 4 (lý do chi tiết ở Review Triage Log):
  - Kiểm tra drift không có e2e: đã chạy tay; e2e index một phần bắt được hậu quả thật.
  - Đường `pnpm … cli` thật không có test tự động: đã chạy tay 0, 0, 0, 1.
  - Thiếu `DATABASE_URL` thì không in cách dùng: hiếm gặp, thông báo vẫn rõ.
  - Module settings chưa có unit spec: đã có e2e; Story 1.9 hoàn thiện module.

**Follow-up review:** `false`. Lượt này chỉ vá 2 mục `low`, không vá `high` hay `medium` nào.

**Kiểm chứng** (phiên chính, sau khi vá; Node 24.9.0, Postgres 18):
- `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (api 32, shared 2, admin 2).
- `pnpm --filter api test:e2e`: xanh hai lần liên tiếp (7 suite, 49 test).
- Kiểm tra drift trên DB mới `license_verify` vừa áp migration:
  - `migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → "No difference detected", mã thoát 0.
  - `migrate dev --create-only --name drift_check` chỉ sinh `-- This is an empty migration.` (đã xóa).
- CLI thật sau `pnpm build`:
  - `cli seed-admin` ×2, `cli reset-admin-password admin`, `cli reset-admin-password khong-co` → mã thoát 0, 0, 0, 1.
  - psql: đúng 1 ADMIN `admin`, email `a@x.vn`, `mustChangePassword = t`.
  - Đã xóa DB tạm.
- Mỗi dòng của Matrix có test đã chạy và đạt (`--json`: e2e 49 passed, unit 32 passed, 0 pending).

**Rủi ro còn lại:**
- Hai lệnh CLI chưa ghi audit. Story 1.8 bổ sung (đã ghi chú ở ticket 1.8, có `TODO(Story 1.8)` trong code).
- `pnpm --filter api cli` cần build trước (`pnpm build`). Khi không có `.env` ở gốc repo, Node in thêm dòng `../../.env not found. Continuing without it.`
- TCCN về `migrate reset --force` được kiểm tra bằng một DB mới tương đương, vì Prisma 7 chặn lệnh reset khi AI agent chạy. Muốn chạy đúng nguyên văn thì người dùng tự chạy lệnh đó.
