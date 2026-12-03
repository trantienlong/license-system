---
title: 'Story 1.1: Khởi tạo monorepo'
type: feature
ticket: '1'
created: '2026-12-03'
status: built
baseline_revision: '81bd7cabc228b26d9a5bc192fcb251d6d26513a7'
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
  - '{project-root}/docs/planning/architecture.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Repo mới chỉ có tài liệu, chưa có mã chạy được. Các story sau cần một monorepo pnpm đã chốt định dạng module và phiên bản thư viện, để chỉ việc thêm module.

**Approach:** Dựng `apps/api` (NestJS 11, CommonJS, Prisma 7 client CJS), `apps/admin` (React 19 + Vite 8, ESM), `packages/shared` (build CJS + điều kiện export `source` cho phía dùng mã nguồn TS), PostgreSQL dev/test bằng `docker-compose.dev.yml`, lint/format/strict dùng chung, khung e2e Jest tuần tự trên `postgres-test`. Ghi định dạng module và bảng phiên bản vào architecture mục 3.

## Boundaries & Constraints

**Always:**
- Ghim chính xác (không `^`/`~`) mọi phiên bản trong `package.json` theo bảng ở Design Notes. Gói phụ không có trong bảng (ví dụ `@types/luxon`) thì lấy bản mới nhất tương thích, ghim chính xác.
- TypeScript `strict` ở cả ba package. Khai báo tường minh `module`, `moduleResolution`, `target`, `rootDir`, `outDir`, `types`, vì TS 6 đổi giá trị mặc định (ví dụ `types` mặc định là `[]`).
- Script test của mọi package ép `TZ=UTC`.
- E2E chỉ chạm DB qua `TEST_DATABASE_URL`. Từ chối chạy khi thiếu biến này hoặc khi nó trùng `DATABASE_URL`.
- Chuỗi giao diện bằng tiếng Việt. Không commit `.env`, `dist/`, client Prisma sinh ra.

**Never:**
- Không làm model, migration, seed hay CLI của Prisma (Story 1.2).
- Không làm validate env bằng Zod, pino, filter lỗi, helmet/CORS/trust proxy (Story 1.3), và không nạp `.env` lúc api chạy.
- `/api/health` không kiểm tra DB (Story 7.3). Không làm router, layout, đăng nhập, ConfigProvider `vi_VN`, dayjs (Story 1.5).
- Không làm Dockerfile hay Caddy (Story 7.3), không làm `client-sdk/PROTOCOL.md` (Story 3.1/4.1).
- Không cài thư viện của story sau (TanStack Query, React Router, axios, argon2, …).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Health trực tiếp | `GET :3000/api/health`, DB tắt hay bật đều được | 200 `{"status":"ok"}` | No error expected |
| Health qua proxy | `GET :5173/api/health` khi `pnpm dev` | 200 `{"status":"ok"}` | No error expected |
| Clone mới, chưa có `.env` | `pnpm install && pnpm dev` | Client Prisma được sinh, api và admin chạy | No error expected |
| E2E thiếu biến | Không có `TEST_DATABASE_URL` trong env, `.env`, `.env.example` | globalSetup dừng trước khi chạm DB | Thông báo nêu tên biến và cách sửa |
| E2E trỏ nhầm DB dev | `TEST_DATABASE_URL` == `DATABASE_URL` | Dừng, không drop schema | Thông báo nêu lý do |

</intent-contract>

## Code Map

Repo trống (baseline chỉ có `docs/`, `_bmad*`, `AGENTS.md`, `CLAUDE.md`, `.gitignore`). Mọi file dưới đây là file mới, trừ `.gitignore` và `docs/planning/architecture.md`.

- `docs/planning/architecture.md` -- mục 3: thay đoạn "Định dạng module" bằng quyết định đã chốt, rồi thêm "Bảng phiên bản" ở cuối mục. Mục 5: thêm `moduleFormat`/`importFileExtension` vào khối `generator client`. Mục 12: thêm dòng `TEST_DATABASE_URL` (chỉ dùng cho e2e khi dev). Không sửa mục khác.
- `.gitignore` -- giữ các dòng hiện có, thêm `dist/`, `coverage/`, `*.tsbuildinfo`, `apps/api/src/generated/`.
- Bằng chứng thăm dò (scratchpad, Prisma 7.10.1):
  - generator `prisma-client` sinh được client khi schema chưa có model.
  - Mặc định client import đuôi `.ts`, bản biên dịch CJS sẽ hỏng. Cần `importFileExtension = ""`.
  - `moduleFormat = "cjs"` chạy được trên Node 24 và trong Jest 30 + ts-jest (ts-jest cảnh báo TS151002 nếu thiếu `isolatedModules: true`).
  - `env('DATABASE_URL')` trong `prisma.config.ts` làm `prisma generate` lỗi khi chưa có `.env`. Phải đọc `process.env.DATABASE_URL`.

## Tasks & Acceptance

**Execution:**
- [x] Gốc: `package.json` (`private`, `packageManager: pnpm@10.34.9`, `engines.node >=24`, script `dev`, `build`, `lint`, `typecheck`, `test`, `format`, `db:up`, `db:down`), `pnpm-workspace.yaml` (`apps/*`, `packages/*`, chỉ cho phép build script cần cho Prisma), `.nvmrc` (24), `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.env.example`, `.gitignore` -- khung workspace và công cụ dùng chung.
- [x] `docker-compose.dev.yml` -- service `postgres` (5432, volume) và `postgres-test` (5433, tmpfs), image `postgres:18-alpine`, user/password `license`, có healthcheck. PG 18 trở lên mount dữ liệu tại `/var/lib/postgresql`.
- [x] `client-sdk/README.md`, `docker/README.md` -- giữ chỗ thư mục theo architecture mục 4, mỗi file 1–2 câu tiếng Việt nêu story sẽ lấp đầy.
- [x] `packages/shared/` -- `package.json` (`@license-system/shared`, `type: commonjs`, exports như Design Notes, `zod`), `tsconfig.json`, `tsconfig.build.json`, `src/enums.ts` (`AdminRole`), `src/index.ts`, `src/enums.spec.ts` (Vitest).
- [x] `apps/api/` -- `package.json` (tên `api`, script `postinstall: prisma generate`, `build`, `dev`, `start`, `typecheck`, `test`, `test:e2e`, cấu hình Jest unit), `nest-cli.json`, `tsconfig.json`, `tsconfig.build.json`, `prisma.config.ts`, `prisma/schema.prisma` (chỉ generator + datasource).
- [x] `apps/api/src/` -- `main.ts`, `app.setup.ts` (`configureApp`: global prefix `api`; dùng chung cho `main.ts` và e2e), `app.module.ts`, `modules/health/health.module.ts`, `health.controller.ts`, `health.controller.spec.ts`, `prisma/prisma.module.ts` (`@Global`), `prisma/prisma.service.ts` (adapter `PrismaPg`, kết nối lười, `$disconnect` khi đóng), `shared-import.spec.ts` (import `AdminRole`).
- [x] `apps/api/test/` -- `jest-e2e.json`, `setup/global-setup.ts`, `setup/reset-db.ts`, `health.e2e-spec.ts`, `db-reset-a.e2e-spec.ts`, `db-reset-b.e2e-spec.ts` -- khung e2e theo Design Notes.
- [x] `apps/api/test/setup/test-db-url.ts`, `apps/api/test/setup/test-db-url.spec.ts` -- tách hàm thuần nhận env và trả `TEST_DATABASE_URL` hoặc ném lỗi (thiếu biến; trùng `DATABASE_URL`). `global-setup.ts` dùng hàm này. Spec phủ hai dòng lỗi của Matrix và chạy trong `pnpm --filter api test` (Jest unit `roots` gồm `src` và `test/setup`; file `*.e2e-spec.ts` không khớp `\.spec\.ts$`).
- [x] `apps/admin/` -- `package.json` (tên `admin`), `index.html` (`lang="vi"`), `vite.config.ts` (cổng 5173 `strictPort`, proxy `/api` và `/ws` có `ws: true` sang `http://localhost:3000`, `resolve.conditions` có `source`, cấu hình Vitest jsdom), tsconfig, `src/main.tsx`, `src/App.tsx` (trang giữ chỗ bằng antd `Typography`, tiếng Việt), `src/App.test.tsx`, `src/shared-import.test.ts`, file setup jest-dom.
- [x] `docs/planning/architecture.md` -- sửa như Code Map.
- [x] `pnpm-lock.yaml` -- sinh bằng `pnpm install`, commit cùng.

**Acceptance Criteria:**
- Given repo vừa clone, Docker đang chạy và chưa có `.env`, when chạy `pnpm install && pnpm dev`, then `curl localhost:3000/api/health` và `curl localhost:5173/api/health` đều trả `{"status":"ok"}`, và `vite.config.ts` khai báo proxy `/ws`.
- Given repo sau story, when liệt kê thư mục gốc, then có `apps/api`, `apps/admin`, `packages/shared`, `client-sdk`, `docker`.
- Given Docker đang chạy, when `pnpm db:up`, then cả `postgres` và `postgres-test` healthy, và kết nối được bằng `DATABASE_URL` và `TEST_DATABASE_URL` trong `.env.example`.
- Given repo sau story, when chạy `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` ở gốc, then cả bốn lệnh xanh và phủ cả ba package. Ba package dùng chung một cấu hình ESLint + Prettier và đều bật `strict`.
- Given `AdminRole` trong `packages/shared`, when api (Jest) và admin (Vitest) import nó rồi chạy `build` và `test`, then đều xanh, và `require('@license-system/shared')` từ `apps/api` sau `pnpm build` trả về `AdminRole`.
- Given story hoàn tất, when đối chiếu `package.json` với architecture mục 3, then bảng phiên bản khớp từng dòng, và mục 3 cùng Implementation Notes ghi định dạng module của api, admin, shared và Prisma client.
- Given `postgres-test` đang chạy, when `pnpm --filter api test:e2e`, then Jest chạy `--runInBand`, ba file e2e xanh, và hai file `db-reset-*` (cùng ghi bảng `e2e_probe`, mỗi file khẳng định chỉ thấy đúng 1 dòng) chứng minh DB được reset giữa hai file.

## Implementation Notes

**Định dạng module đã chốt** (đã ghi vào architecture mục 3):
- api: CommonJS (`"type": "commonjs"`, `module`/`moduleResolution` `nodenext`, `isolatedModules: true`), NestJS 11. Build bằng `nest build` với `tsconfig.build.json` (`rootDir: "src"`, `customConditions: []`), chạy `node dist/main.js`.
- Prisma client: `prisma-client`, `moduleFormat = "cjs"`, `importFileExtension = ""`, output `apps/api/src/generated/prisma` (gitignore), sinh bằng `postinstall: prisma generate`. `prisma.config.ts` đọc `process.env.DATABASE_URL`.
- shared: CommonJS, `tsc` ra `dist/` + `.d.ts`, `exports` có `source` → `types` → `default`. `require('@license-system/shared')` từ `apps/api` sau build trả `{ ADMIN: 'ADMIN', STAFF: 'STAFF' }`.
- admin: ESM (`"type": "module"`), Vite 8 `resolve.conditions: ['source', ...defaultClientConditions]`, tsconfig `customConditions: ["source"]`.

**Quyết định nhỏ:**
- **Jest của api ghi đè `module: commonjs`, `moduleResolution: bundler` cho ts-jest** (cả `package.json#jest` lẫn `test/jest-e2e.json`). Client Prisma 7 nạp runtime bằng `import()` động (`internal/class.ts`). Với `nodenext`, TS giữ nguyên `import()` trong file CJS, và truy vấn đầu tiên trong Jest lỗi `A dynamic import callback was invoked without --experimental-vm-modules`. Bằng chứng thăm dò trước đó chỉ tạo client chứ chưa chạy truy vấn trong Jest nên không bắt được lỗi này. Ghi đè chỉ áp dụng cho Jest. Bản build vẫn dùng `nodenext` và Node chạy `import()` bình thường. Không dùng cờ `--experimental-vm-modules`.
- Cài sẵn `zod`, `nestjs-zod`, `luxon` (+ `@types/luxon` 3.7.6) vào api theo bảng phiên bản, dù chưa dùng. Story 1.3 và các story sau chỉ việc import. `@types/supertest` 7.2.1 là gói phụ ngoài bảng.
- `packages/shared` có thêm devDependency `vite` 8.4.1, vì Vitest 5 khai báo `vite` là peer dependency.
- `pnpm-workspace.yaml`: `onlyBuiltDependencies` chỉ có `@prisma/engines` và `prisma`. `@parcel/watcher` (phụ thuộc tùy chọn của `jest-haste-map`, có sẵn bản build) nằm trong `ignoredBuiltDependencies` để pnpm không cảnh báo.
- Healthcheck Postgres dùng `pg_isready -h 127.0.0.1`, để không báo healthy sớm khi entrypoint còn chạy server tạm chỉ nghe qua unix socket.
- `resolveTestDatabaseUrl` so hai URL theo host:port/db (coi `localhost`, `127.0.0.1`, `::1` là một, cổng mặc định 5432), không chỉ so chuỗi, để bắt cả trường hợp viết khác nhưng cùng DB.
- `pnpm build` của admin chỉ chạy `vite build`. Kiểm tra kiểu nằm ở `pnpm typecheck` (`tsconfig.json` cho `src`, `tsconfig.node.json` cho `vite.config.ts`).
- tsconfig typecheck của api và admin đặt `rootDir: "../.."`, vì chương trình gồm cả `packages/shared/src` qua điều kiện `source`.
- `/api/health` dùng lại `configureApp` trong e2e. Có thêm case `GET /health` trả 404 để khẳng định global prefix.

**Kết quả kiểm thử (2026-12-03, Node 24.9.0, pnpm 10.34.9, Docker 29.8.0):**
- Cài sạch (`rm -rf node_modules … packages/shared/dist && pnpm install`): thành công, sinh `apps/api/src/generated/prisma/client.ts`, không còn cảnh báo build script bị bỏ qua.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm build`: xanh cả ba package. Test chạy khi chưa có `packages/shared/dist`, chứng minh api (Jest) và admin (Vitest) dùng mã nguồn qua điều kiện `source`. shared 2 test, api 9 test (3 suite), admin 2 test.
- `cd apps/api && node -e "console.log(require('@license-system/shared').AdminRole)"` → `{ ADMIN: 'ADMIN', STAFF: 'STAFF' }`.
- `DATABASE_URL=postgresql://x:y@127.0.0.1:1/none node apps/api/dist/main.js` → `GET /api/health` trả `{"status":"ok"}`.
- `pnpm db:up` → `postgres` và `postgres-test` đều healthy.
- `pnpm --filter api test:e2e` (có `--runInBand`): 3 suite, 4 test xanh. Chạy lần hai vẫn xanh. Kiểm ngược: bỏ `setupFilesAfterEnv` thì `db-reset-b` đỏ (thấy 2 dòng), tức cặp `db-reset-*` bắt được khi thiếu reset.
- Hai dòng lỗi của Matrix chạy thật qua globalSetup: `TEST_DATABASE_URL=` → dừng với thông báo nêu tên biến và cách sửa. `DATABASE_URL=…5433/license_test` → dừng, thông báo "trỏ cùng DB", không drop schema.
- `DATABASE_URL=postgresql://license:license@localhost:5432/license pnpm --filter api exec prisma migrate status` kết nối được DB dev (`PostgreSQL database "license" … at "localhost:5432"`). Lệnh thoát mã 1 vì "The current database is not managed by Prisma Migrate": chưa có migration, Story 1.2 sẽ tạo.
- `pnpm dev` khi không có `.env`: `curl localhost:3000/api/health` và `curl localhost:5173/api/health` đều trả `{"status":"ok"}`, `localhost:5173/` trả `index.html` có `lang="vi"`. Request nâng cấp WebSocket tới `localhost:5173/ws/` được proxy sang api (api trả 404 vì chưa có gateway, Story 5.1 làm).

**Sửa theo review:** (1) đổi điều kiện export `source` thành `@license-system/source` ở mọi nơi (exports của shared, Vite `resolve.conditions`, tsconfig `customConditions`, Jest `customExportConditions`, architecture mục 3), vì `scroll-into-view-if-needed` / `compute-scroll-into-view` của antd cũng khai báo `source`; (2) `loadRepoEnv` trong `global-setup.ts` nạp cả `.env` rồi `.env.example` (không ghi đè biến đã có), để `.env` thiếu biến vẫn được bổ sung và phép kiểm tra trùng DB luôn chạy; (3) `docker-compose.dev.yml` chỉ mở cổng 5432 và 5433 trên `127.0.0.1`.

## Plan Change Log

- 2026-12-03: Design Notes nói `moduleFormat = "cjs"` chạy được trong Jest 30 + ts-jest. Thực tế chỉ đúng khi ts-jest biên dịch với `module: commonjs`, nên cấu hình Jest của api thêm phần ghi đè này (xem Implementation Notes). Không đổi định dạng module của mã chạy thật.

## Review Triage Log

### 2026-12-03 — Review pass
- verdicts: 6 findings — high 0, medium 2, low 2, false 2, maybe-false 0
- findings:
  - `[false]` `[reject]` Nhánh `dist` của `@license-system/shared` (build api qua `types` → `dist/index.d.ts` và build admin) chưa từng được build hay test vì chỉ file test import shared. — Đã thử bằng file tạm (đã khôi phục). File không phải spec trong `apps/api/src` import shared qua được `tsc --noEmit -p tsconfig.build.json`, phân giải tới `packages/shared/dist/index.d.ts`. `vite build` với `main.tsx` có import shared đóng gói được `AdminRole`. `require('@license-system/shared')` từ `apps/api` sau build trả `AdminRole`. Không có lỗi ẩn nào.
  - `[medium]` `[patch]` Tên điều kiện export `source` quá chung. `scroll-into-view-if-needed` và `compute-scroll-into-view` (phụ thuộc của antd) cũng khai báo `source` trỏ tới `src/index.ts`, nên Vite và Jest sẽ lấy mã TS gốc của gói bên thứ ba. — Đã kiểm `exports` trong `node_modules/.pnpm`. Đã sửa: đổi thành `@license-system/source` ở exports của shared, Vite, tsconfig của api và admin, Jest unit và e2e, architecture mục 3. Kiểm lại: không còn điều kiện `source` trần, gate xanh khi chưa có `dist` của shared. Design Notes của plan vẫn ghi `source` (bản cũ). Mã và architecture mục 3 là nguồn đúng.
  - `[medium]` `[patch]` `loadRepoEnv` dừng ở file đầu tiên. Khi `.env` chỉ có `TEST_DATABASE_URL` gõ nhầm sang DB dev và không có `DATABASE_URL`, lớp chặn trùng DB bị bỏ qua và schema dev bị xóa. Hàm cũng lệch dòng Matrix "thiếu trong env, `.env`, `.env.example`". — Đã sửa: nạp `.env` rồi `.env.example`, không ghi đè biến đã có. Kiểm lại bằng `.env` tạm chỉ chứa `TEST_DATABASE_URL=…localhost:5432/license` và môi trường không có `DATABASE_URL`: globalSetup dừng với thông báo "trỏ cùng DB", không xóa schema. Đã xóa `.env` tạm.
  - `[low]` `[reject]` Module health thiếu `health.service.ts` và `dto/` theo quy ước module của AGENTS.md. — Lỗi có thật nhưng module chỉ trả hằng `{status:'ok'}`. Sửa thì phải thêm service rỗng và thư mục `dto`, tức thêm cấu trúc không dùng. Kiểm tra DB (lúc service có việc thật) thuộc Story 7.3. Dùng hằng ngày không gặp.
  - `[low]` `[patch]` `docker-compose.dev.yml` mở cổng Postgres dev và test (user/password `license`) trên mọi interface. — Đã sửa: bind `127.0.0.1:5432` và `127.0.0.1:5433`. Kiểm lại: `docker compose ps` chỉ hiện `127.0.0.1`. E2E và `prisma migrate status` qua `localhost` vẫn kết nối được.
  - `[false]` `[reject]` Chưa có kiểm tra nào chạy truy vấn DB qua client Prisma đúng định dạng module chạy thật (`nodenext`, `dist`). — Đã thử: `node -e` nạp `apps/api/dist/prisma/prisma.service.js`, `$queryRawUnsafe('SELECT 1 AS one')` vào DB dev trả `[{"one":1}]`. Runtime Prisma trong bản build CJS chạy đúng.

## Design Notes

**Định dạng module:**
- api: CommonJS. `package.json` đặt `"type": "commonjs"`, `module`/`moduleResolution` là `nodenext`, `isolatedModules: true`. Không theo NestJS 12 vì Nest 12 là ESM-only và `nestjs-zod` 5.6.0 chỉ nhận `@nestjs/common` ^10 hoặc ^11.
- Prisma client: `provider = "prisma-client"`, `output = "../src/generated/prisma"`, `moduleFormat = "cjs"`, `importFileExtension = ""`. Import qua `./generated/prisma/client`.
- shared: tsc build ra CJS + `.d.ts` vào `dist/`. Exports đặt `source` trước:
  ```json
  "exports": { ".": { "source": "./src/index.ts", "types": "./dist/index.d.ts", "default": "./dist/index.js" } }
  ```
- Phía dùng mã nguồn (điều kiện `source`, không cần build shared):
  - admin: Vite `resolve.conditions: ['source', ...defaultClientConditions]` và tsconfig `customConditions: ["source"]`.
  - api: `tsconfig.json` (typecheck, IDE) và Jest (`testEnvironmentOptions.customExportConditions` có `source`).
- `prisma.config.ts` đặt `datasource.url: process.env.DATABASE_URL` (không dùng `env()`) và không tự nạp `.env`.
- Phía dùng `dist`: `tsconfig.build.json` của api đặt `customConditions: []` và `rootDir: "src"`, nên `nest build` và lúc chạy dùng `dist`. Vì vậy `pnpm build` chạy `pnpm -r build` (thứ tự topo), còn `pnpm dev` chạy `db:up`, build shared, rồi `pnpm -r --parallel dev`.
- `AdminRole` viết kiểu `const` object + union type (cùng dạng Prisma sinh ra, gán qua lại được, an toàn với `isolatedModules`):
  ```ts
  export const AdminRole = { ADMIN: 'ADMIN', STAFF: 'STAFF' } as const;
  export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];
  ```

**Bảng phiên bản (ghim chính xác):**

| Thành phần | Phiên bản | Lý do khi không dùng bản mới nhất |
|---|---|---|
| Node.js / pnpm | 24 LTS (máy 24.9.0) / 10.34.9 | pnpm 12 và Node 26 chưa cài trên máy dev |
| TypeScript | 6.0.3 | TS 7: ts-jest cần `<7`, typescript-eslint cần `<6.1` |
| NestJS core/common/platform-express/testing · CLI | 11.2.12 · 11.0.24 | Xem mục định dạng module |
| prisma · @prisma/client · @prisma/adapter-pg | 7.10.1 | Tag `latest` trên npm là 8.0.0-rc.39 (bản RC) |
| zod · nestjs-zod · luxon | 4.6.7 · 5.6.0 · 3.7.2 | – |
| react, react-dom · antd | 19.3.1 · 6.7.2 | – |
| vite · @vitejs/plugin-react · vitest | 8.4.1 · 6.3.1 · 5.1.2 | – |
| jest · ts-jest · @types/jest · supertest | 30.5.2 · 29.4.15 · 30.0.0 · 7.3.2 | – |
| @testing-library/react · dom · jest-dom · jsdom | 16.3.3 · 10.4.2 · 8.0.0 · 31.0.1 | – |
| eslint · @eslint/js · typescript-eslint · prettier | 10.16.0 · 10.0.1 · 8.74.0 · 3.10.2 | – |
| eslint-config-prettier · react-hooks · react-refresh · globals | 10.1.9 · 7.1.1 · 0.5.8 · 17.15.0 | – |
| @types/node · @types/react · @types/react-dom · @types/express | 24.19.4 · 19.3.3 · 19.3.0 · 5.0.6 | @types/node theo Node 24 |
| reflect-metadata · rxjs | 0.2.2 · 7.8.2 | – |
| PostgreSQL (image) | `postgres:18-alpine` | Bản 19.0 vừa ra, chưa xác minh Prisma 7.10 hỗ trợ |

**Khung e2e:**
- `global-setup.ts` nạp `.env` ở gốc repo nếu có, không thì `.env.example` (dùng `process.loadEnvFile`, không ghi đè biến sẵn có). Sau đó kiểm tra `TEST_DATABASE_URL` và gán `DATABASE_URL = TEST_DATABASE_URL` cho worker.
- Tiếp theo `DROP SCHEMA public CASCADE; CREATE SCHEMA public` trên DB test, rồi chạy `prisma migrate deploy`. Hiện chưa có migration nên bước này không làm gì, Story 1.2 sẽ dùng.
- `reset-db.ts` (`setupFilesAfterEnv`, `beforeAll`) truncate mọi bảng của schema `public` trừ `_prisma_migrations` bằng một khối `DO $$ … EXECUTE format('TRUNCATE TABLE %I RESTART IDENTITY CASCADE', …) $$` qua `$executeRaw`, không nối chuỗi ở JS.
- Hai file `db-reset-*` tự `CREATE TABLE IF NOT EXISTS e2e_probe`, chèn một dòng, rồi khẳng định `count = 1`. Mọi truy vấn đi qua `PrismaService` lấy từ module test của Nest.

**Lint:** lint chạy ở gốc (`eslint . && prettier --check .`) với một `eslint.config.mjs` duy nhất: typescript-eslint `recommended` (không type-aware), react-hooks và react-refresh chỉ cho `apps/admin`, `eslint-config-prettier` đặt cuối. Bỏ qua `dist`, `generated`, `_bmad*`, `.claude`, `docs` và file `.md` ở gốc. File vào của admin giữ tên `main.tsx` và `App.tsx` theo architecture mục 4.

## Verification

**Commands:**
- Docker daemon phải chạy. Nếu tắt: `open -a Docker`, rồi chờ `docker info` thành công -- expected: daemon sẵn sàng.
- `rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/api/src/generated packages/shared/dist && pnpm install` -- expected: thành công và sinh `apps/api/src/generated/prisma/client.ts`.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm build` -- expected: tất cả xanh, có output của cả ba package.
- `cd apps/api && node -e "console.log(require('@license-system/shared').AdminRole)"` -- expected: `{ ADMIN: 'ADMIN', STAFF: 'STAFF' }`.
- `DATABASE_URL=postgresql://x:y@127.0.0.1:1/none node apps/api/dist/main.js` chạy nền, rồi `curl -s localhost:3000/api/health` -- expected: `{"status":"ok"}` dù DB không kết nối được. Dừng tiến trình sau khi kiểm.
- `pnpm db:up && docker compose -f docker-compose.dev.yml ps` -- expected: hai service `healthy`.
- `pnpm --filter api test:e2e` -- expected: 3 suite xanh và lệnh có `--runInBand`. Chạy thêm lần nữa vẫn xanh.
- `DATABASE_URL=<giá trị trong .env.example> pnpm --filter api exec prisma migrate status` -- expected: kết nối được DB dev.
- Chạy nền `pnpm dev`, rồi `curl -s localhost:3000/api/health` và `curl -s localhost:5173/api/health` -- expected: cả hai `{"status":"ok"}`. Dừng tiến trình dev sau khi kiểm.

## Auto Run Result

Status: built

**Tóm tắt:** Dựng monorepo pnpm cho Story 1.1.
- `apps/api` (NestJS 11, CommonJS) có `/api/health` và `PrismaService` dùng client Prisma 7 CJS.
- `apps/admin` (React 19 + Vite 8, ESM) có trang giữ chỗ tiếng Việt và proxy `/api`, `/ws`.
- `packages/shared` (CJS + điều kiện `@license-system/source`) có `AdminRole`.
- PostgreSQL dev và test qua `docker-compose.dev.yml`. ESLint, Prettier và TS `strict` dùng chung. Khung e2e Jest `--runInBand` có reset DB giữa các file.
- Định dạng module và bảng phiên bản đã ghi vào architecture mục 3.

**File thay đổi:**
- Gốc:
  - `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`: workspace, script gốc, phiên bản ghim, giới hạn build script.
  - `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`: `strict`, lint và format dùng chung.
  - `.env.example`, `.nvmrc`, `.gitignore`: biến dev và test, Node 24, bỏ qua `dist` và client Prisma sinh ra.
- `docker-compose.dev.yml`: `postgres` (5432, volume) và `postgres-test` (5433, tmpfs), chỉ trên `127.0.0.1`, có healthcheck.
- `client-sdk/README.md`, `docker/README.md`: giữ chỗ thư mục.
- `packages/shared/`: `AdminRole`, build CJS, exports có `@license-system/source`, test Vitest.
- `apps/api/`:
  - Cấu hình: `package.json` (Jest unit), `nest-cli.json`, tsconfig, `prisma.config.ts`, `prisma/schema.prisma` (chỉ generator và datasource).
  - `src/`: `main.ts`, `app.setup.ts`, `app.module.ts`, module health, `PrismaService` kèm `PrismaModule`, unit test.
  - `test/`: `jest-e2e.json`, `global-setup.ts`, `reset-db.ts`, `test-db-url.ts` kèm spec, 3 file e2e.
- `apps/admin/`: `index.html`, `vite.config.ts`, tsconfig, `main.tsx`, `App.tsx`, test Vitest.
- `docs/planning/architecture.md`:
  - Mục 3: định dạng module đã chốt và bảng phiên bản.
  - Mục 5: `moduleFormat` và `importFileExtension` của generator.
  - Mục 12: dòng `TEST_DATABASE_URL`.

**Review (Quick, 1 vòng):** 6 phát hiện.
- 3 vá: điều kiện `@license-system/source` (medium), `loadRepoEnv` nạp cả `.env` và `.env.example` (medium), bind cổng Postgres vào `127.0.0.1` (low).
- 0 hoãn.
- 3 bỏ qua:
  - Nhánh `dist` chưa được kiểm (false): đã thử build và chạy được.
  - Prisma chưa chạy truy vấn từ `dist` (false): `SELECT 1` từ `dist` thành công.
  - Module health thiếu service và `dto/` (low): sửa phải thêm cấu trúc không dùng, Story 7.3 sẽ thêm service.

**Có nên review thêm vòng nữa:** `false`. Đã vá: high 0, medium 2, low 1. Cả hai bản vá medium đã kiểm lại bằng tình huống thật (gate xanh khi chưa có `dist` của shared; `.env` gõ nhầm bị chặn), nên không còn rủi ro cụ thể nào chưa kiểm.

**Kiểm chứng (sau bản vá):**
- Cài sạch `pnpm install` sinh client Prisma.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm build` xanh: shared 2 test, api 9 test, admin 2 test.
- `require('@license-system/shared')` từ `apps/api` trả `AdminRole`.
- Chạy `dist` khi DB không kết nối được: `/api/health` vẫn trả `{"status":"ok"}`.
- `pnpm db:up`: hai service healthy trên `127.0.0.1`.
- `pnpm --filter api test:e2e` (`--runInBand`): 3 suite, 4 test, xanh hai lần liên tiếp.
- `prisma migrate status` kết nối được DB dev bằng chuỗi trong `.env.example` (thoát mã 1 vì chưa có migration, đúng như dự kiến).
- `pnpm dev` khi chưa có `.env`: cổng 3000 và 5173 đều trả `{"status":"ok"}`.

**Rủi ro còn lại:**
- Khi `pnpm dev`, api không tự khởi động lại khi `packages/shared` đổi: `nest --watch` không theo dõi `dist` của shared.
- Proxy `/ws` mới kiểm tới mức request đến được api (404, gateway làm ở Story 5.1).
- `main.ts` đọc `PORT` (mặc định 3000), biến này chưa có trong `.env.example`.
- `zod`, `nestjs-zod`, `luxon` đã cài sẵn cho api theo bảng phiên bản dù chưa dùng.
- Design Notes của plan còn ghi điều kiện `source`. Tên đúng là `@license-system/source` theo mã và architecture mục 3.
