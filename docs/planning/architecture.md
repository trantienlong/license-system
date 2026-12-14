---
documentType: architecture
project: license-system
language: vi
date: 2026-12-03
inputDocuments:
  - docs/planning/product-brief.md
  - docs/planning/PRD.md
  - docs/planning/ux-design.md
---

# Architecture: Hệ thống License & Web Admin

## 1. Tổng quan

```
┌────────────────────┐        HTTPS /api/client/*        ┌──────────────────────────────┐
│ Phần mềm của khách │ ────────────────────────────────► │                              │
│ (module tích hợp)  │ ◄── license đã ký Ed25519 ─────── │   API (NestJS)               │
└────────────────────┘                                   │  ├─ Client API (license)     │
                                                         │  ├─ Admin API (REST)         │      ┌──────────────┐
┌────────────────────┐   HTTPS /api/admin/* + WS /ws     │  ├─ WebSocket (thông báo)    │ ───► │ PostgreSQL   │
│ Web Admin          │ ────────────────────────────────► │  ├─ Cron (hết hạn, dọn dẹp)  │      └──────────────┘
│ (React + Vite)     │ ◄──────────────────────────────── │  └─ Files (ảnh biên lai)     │ ───► /data/uploads
└────────────────────┘                                   └──────────────────────────────┘
```

Một backend duy nhất phục vụ hai nhóm API. **PostgreSQL** là nguồn sự thật. Chưa cần Redis hay hàng đợi ở quy mô hiện tại.

Giả định chạy **một instance API**: throttler, cache dashboard, cache của guard và Socket.IO đều giữ trạng thái trong bộ nhớ. Muốn chạy nhiều instance thì phải chuyển các trạng thái này sang Redis trước.

## 2. Quyết định kiến trúc (ADR tóm tắt)

| # | Quyết định | Lý do |
|---|---|---|
| ADR-1 | Backend **NestJS + TypeScript** | Cùng ngôn ngữ với React admin. Có sẵn module cho JWT, cron, WebSocket, throttling, kiến trúc module rõ ràng giúp agent AI làm từng story độc lập |
| ADR-2 | **PostgreSQL + Prisma ORM** | Transaction và khóa dòng cho thao tác gia hạn. `date_trunc` theo múi giờ cho thống kê. Prisma có migration và type-safe |
| ADR-3 | **Monorepo pnpm workspaces** (`apps/api`, `apps/admin`, `packages/shared`) | Dùng chung type, enum, schema Zod và mã trạng thái license giữa backend và frontend |
| ADR-4 | Validation bằng **Zod** (`nestjs-zod`) đặt ở `packages/shared` | Một schema dùng cho cả form admin và DTO backend |
| ADR-5 | Token phiên của **phần mềm khách là token ngẫu nhiên (opaque)**, lưu dạng băm trong DB | Cần thu hồi tức thì (một phiên, đá phiên, khóa tài khoản). Mỗi lần check đều phải đọc DB nên JWT không có lợi |
| ADR-6 | Admin dùng **JWT access 15 phút (giữ trong bộ nhớ) + refresh token xoay vòng 7 ngày (cookie httpOnly, SameSite=Strict)** | Cân bằng giữa bảo mật và trải nghiệm |
| ADR-7 | Phản hồi license **ký Ed25519** bằng `node:crypto` | Nhanh, chữ ký ngắn, có thư viện xác minh trên mọi nền tảng client |
| ADR-8 | **Trạng thái khách được tính,** không lưu cột status | Tránh lệch dữ liệu. Hết hạn là sự thật thời gian, không cần job cập nhật |
| ADR-9 | Thời gian lưu UTC. Logic ngày dùng **Luxon** với zone `Asia/Ho_Chi_Minh` | Luxon cộng tháng có tự kẹp về ngày cuối tháng, đúng với FR-46 |
| ADR-10 | Realtime bằng **Socket.IO** (một instance) | Đơn giản. Khi chạy nhiều instance thì thêm Redis adapter |
| ADR-11 | VietQR tự sinh payload EMVCo (NAPAS 247) ở backend và render PNG bằng thư viện `qrcode` | Không phụ thuộc dịch vụ ngoài, chạy được cả khi offline nội bộ |
| ADR-12 | Ảnh biên lai lưu ở volume cục bộ `/data/uploads`, chỉ phục vụ qua endpoint có xác thực | Đơn giản. Có interface `FileStorage` để đổi sang S3 sau |
| ADR-13 | Admin UI dùng **Ant Design + TanStack Query + React Router + Recharts** | Có sẵn bảng, form, lịch, locale tiếng Việt. TanStack Query quản lý cache và refetch |

## 3. Công nghệ

> Agent dev: dùng **bản ổn định mới nhất** tại thời điểm cài đặt và chốt phiên bản trong `package.json`. Kiểm tra changelog nếu API khác với tài liệu này. Story 1.1 ghi bảng phiên bản đã chốt (Node, NestJS, Prisma, Zod, `nestjs-zod`, React, Ant Design, Luxon, …) vào cuối mục này; các story sau dùng đúng bảng đó, muốn nâng major thì ghi lý do vào Dev Notes.

**Backend (`apps/api`):** Node.js LTS hiện hành, NestJS, Prisma, PostgreSQL 16 trở lên, `nestjs-zod`, `argon2`, `@nestjs/jwt`, `@nestjs/throttler`, `@nestjs/schedule`, `@nestjs/websockets` + `@nestjs/platform-socket.io`, `luxon`, `exceljs`, `pdfmake` (nhúng font có tiếng Việt, ví dụ Roboto hoặc Be Vietnam Pro), `qrcode`, `multer`, `helmet`, `cookie-parser`, `nestjs-pino`. Test: Jest + Supertest.

**Admin (`apps/admin`):** React, Vite, TypeScript, React Router, TanStack Query, axios, Ant Design (ConfigProvider `vi_VN`), dayjs (plugin `utc`, `timezone`), Recharts, `socket.io-client`, zustand (lưu thông tin người dùng đang đăng nhập). Test: Vitest + Testing Library.

**Shared (`packages/shared`):** enum, mã trạng thái license, schema Zod, type DTO, thông điệp lỗi tiếng Việt, hàm định dạng tiền.

**Định dạng module (CJS / ESM), chốt ở Story 1.1:**
- `apps/api`: **CommonJS**. `package.json` đặt `"type": "commonjs"`, tsconfig `module` / `moduleResolution` là `nodenext`, `isolatedModules: true`. Giữ NestJS 11 vì Nest 12 chỉ chạy ESM, còn `nestjs-zod` 5.6.0 chỉ nhận `@nestjs/common` ^10 hoặc ^11.
- Prisma client: generator `prisma-client` với `moduleFormat = "cjs"`, `importFileExtension = ""` (mặc định là `.ts`, làm hỏng bản biên dịch CJS), sinh vào `apps/api/src/generated/prisma`. Thư mục này không commit, được sinh lại bằng `postinstall: prisma generate`. Import qua `./generated/prisma/client`. `prisma.config.ts` đọc `process.env.DATABASE_URL` (không dùng `env()`, vì `env()` làm `prisma generate` lỗi khi chưa có biến) và không tự nạp `.env`.
- `packages/shared`: **CommonJS**, `tsc` build ra `dist/` (JS + `.d.ts`). `exports` đặt điều kiện `@license-system/source` (trỏ `./src/index.ts`) đầu tiên, trước `types` và `default`, để phía dùng mã nguồn TS không cần build shared. Tên điều kiện riêng của dự án, không dùng `source` chung chung: một số gói bên thứ ba (ví dụ `scroll-into-view-if-needed`, `compute-scroll-into-view` mà antd dùng) cũng khai báo `source` trỏ vào mã TS thô, nếu bật `source` thì Vite / Jest sẽ lấy nhầm mã nguồn của chúng.
- `apps/admin`: **ESM** (`"type": "module"`), Vite. Dùng mã nguồn shared qua `resolve.conditions: ['@license-system/source', ...defaultClientConditions]` và tsconfig `customConditions: ["@license-system/source"]`.
- api dùng mã nguồn shared khi typecheck (`tsconfig.json` có `customConditions: ["@license-system/source"]`) và khi test (Jest `testEnvironmentOptions.customExportConditions` có `@license-system/source`). Khi build và chạy, `tsconfig.build.json` đặt `customConditions: []` và `rootDir: "src"`, nên `nest build` và Node dùng `dist` của shared. Vì vậy `pnpm build` chạy `pnpm -r build` (thứ tự topo: shared trước), còn `pnpm dev` chạy `db:up`, build shared, rồi `pnpm -r --parallel dev` (shared chạy `tsc --watch`).
- Jest của api (ts-jest) ghi đè `module: commonjs`, `moduleResolution: bundler` khi biên dịch test. Lý do: client Prisma nạp runtime bằng `import()` động; với `nodenext`, TypeScript giữ nguyên `import()` trong file CJS, và Jest không chạy được `import()` nếu thiếu `--experimental-vm-modules`. Với `commonjs`, `import()` thành `require()`. Bản build thật vẫn dùng `nodenext`.

**Bảng phiên bản (Story 1.1, ghim chính xác trong `package.json`, không dùng `^` / `~`):**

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
| argon2 (Story 1.2) | 0.45.2 | – |
| @nestjs/throttler · nestjs-pino · pino · pino-http (Story 1.3) | 6.8.0 · 5.3.2 · 10.4.0 · 11.0.0 | – |
| helmet · cookie-parser (Story 1.3) | 8.3.0 · 1.4.7 | – |
| @nestjs/jwt (Story 1.4) | 11.0.2 | 12.x chỉ chạy ESM, api là CommonJS |
| @nestjs/schedule (Story 5.1) | 6.1.3 | 12.x chỉ chạy ESM, api là CommonJS |
| react-router · @tanstack/react-query · axios · dayjs · zustand (Story 1.5) | 8.5.3 · 5.108.6 · 1.22.0 · 1.11.23 · 5.1.0 | dayjs ghim trùng bản antd đang dùng để chỉ có một bản |
| nodemailer (Story 1.7) | 10.6.5 | – |
| qrcode · @types/qrcode (Story 2.8) | 1.5.4 · 1.5.6 | – |
| jsqr · pngjs · @types/pngjs (Story 2.8, devDependency của api; ngoài danh sách mục này: giải mã ảnh QR PNG trong test để so với chuỗi EMVCo) | 1.4.0 · 7.0.0 · 6.0.5 | – |
| pdfmake · @types/pdfmake (Story 2.13) · pdf-parse (Story 2.13, devDependency của api; ngoài danh sách mục này: trích chữ PDF trong test, chạy ở tiến trình Node riêng vì pdfjs bên trong nạp worker bằng `import()` động mà Jest không chạy được). Story 2.13 cũng chuyển `pngjs` (bản ở dòng trên) sang dependencies của api: giải mã logo PNG rồi viết lại thành RGB không interlace trước khi nhúng vào phiếu thu, vì pdfkit giải nén PNG có alpha hoặc interlace bất đồng bộ và lỗi zlib ở đó làm sập tiến trình | 0.2.23 · 0.2.13 · 2.4.5 | pdfmake 0.3.16 kéo `fontkit` 3 chỉ có ESM, Jest (CommonJS) của api không nạp được |
| autocannon · @types/autocannon (Story 3.3, devDependency của api; ngoài danh sách: đo tải check / heartbeat NFR-02, chạy bằng `pnpm --filter api test:load`, không nằm trong `pnpm test`) | 9.0.0 · 7.12.7 | – |
| semver · @types/semver (Story 3.4, api; ngoài danh sách: so sánh semver cho UPDATE_REQUIRED, FR-71) | 7.8.6 · 7.8.0 | – |
| @nestjs/websockets · @nestjs/platform-socket.io (Story 5.2) | 11.2.12 · 11.2.12 | Cùng bản NestJS core (xem mục định dạng module) |
| socket.io (Story 5.2, api; ngoài danh sách: import kiểu `Server` / `Socket` cho gateway và `AdminIoAdapter`) | 4.8.3 | Ghim đúng bản `@nestjs/platform-socket.io` 11.2.12 kéo về để chỉ có một bản |
| socket.io-client (Story 5.2: admin; devDependency của api để e2e kết nối gateway như web admin) | 4.8.4 | – |
| @ant-design/icons (Story 5.2, admin; ngoài danh sách: icon chuông và icon theo loại thông báo, UX 3.11) | 6.3.4 | Ghim đúng bản antd 6.7.2 đang kéo về để chỉ có một bản |
| exceljs (Story 6.1) | 4.4.0 | – |
| recharts (Story 6.3, admin) · react-is (peer bắt buộc của recharts) | 3.11.3 · 19.3.1 | react-is ghim trùng bản React đang dùng |
| @noble/ed25519 · @noble/hashes (Story 4.1, `client-sdk/reference-ts`; ngoài danh sách: xác minh Ed25519, SHA-512 và SHA-256 của dấu vân tay chạy được cả ngoài Node) | 3.3.0 · 2.5.0 | – |
| PostgreSQL (image) | `postgres:18-alpine` | Bản 19.0 vừa ra, chưa xác minh Prisma 7.10 hỗ trợ |
| Caddy (image, Story 7.2: `docker/Caddyfile`, kiểm tra `pnpm check:caddy`) | `caddy:2.11.9-alpine` | – |
| curl (image, Story 7.2: hai client ở hai IP trong `pnpm check:caddy`, chỉ dùng khi kiểm tra) | `curlimages/curl:8.24.0` | – |

Gói phụ ngoài bảng (bản mới nhất tương thích, ghim chính xác): `@types/luxon` 3.7.6, `@types/supertest` 7.2.1, `@types/cookie-parser` 1.4.10 (Story 1.3).

**`overrides` ở `pnpm-workspace.yaml` (Story 7.2, vá lỗ hổng high của `pnpm audit`, không thêm thư viện):** `effect` `^3.22.1` (`prisma` › `@prisma/config`, GHSA-7589-6fvf-x4pw; khóa ở 3.22.6, cùng major), `unzipper` `^0.12.5` (`exceljs` › `unzipper`, GHSA-2756-j7rr-9464; khóa ở 0.12.5). `unzipper` 0.10 → 0.12 là nâng major theo semver 0.x: bản vá chỉ có ở 0.12.5, `exceljs` chỉ dùng `unzipper` khi đọc xlsx (api chỉ ghi file), các test đọc file xuất vẫn xanh. Bỏ override khi bản mới của `prisma` / `exceljs` tự kéo bản đã vá.

## 4. Cấu trúc thư mục

```
license-system/
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── migrations/
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── config/                  # đọc & validate env bằng zod
│   │   │   ├── prisma/                  # PrismaService
│   │   │   ├── common/
│   │   │   │   ├── auth/                # JwtAdminGuard, RolesGuard, @Roles, @CurrentUser, ClientSessionGuard
│   │   │   │   ├── scope/               # CustomerScopeService (phạm vi dữ liệu)
│   │   │   │   ├── time/                # vnTime.ts: computeNewExpiry, daysLeft, vnDate
│   │   │   │   ├── audit/               # AuditService + request context (AsyncLocalStorage)
│   │   │   │   ├── filters/             # chuẩn hóa lỗi
│   │   │   │   └── pagination/
│   │   │   ├── modules/
│   │   │   │   ├── admin-auth/          # login, refresh, logout, change/forgot/reset password
│   │   │   │   ├── staff/
│   │   │   │   ├── customers/           # CRUD, lock, reset pw, transfer owner, set expiry, devices, sessions
│   │   │   │   ├── plans/
│   │   │   │   ├── discounts/
│   │   │   │   ├── orders/              # quote, create, confirm, cancel, void
│   │   │   │   ├── vietqr/              # build payload + PNG, danh sách ngân hàng (banks.json: BIN, tên)
│   │   │   │   ├── receipts/            # PDF phiếu thu
│   │   │   │   ├── files/               # FileStorage (local; S3 sau)
│   │   │   │   ├── client-auth/         # login/logout/change-password của phần mềm
│   │   │   │   ├── license/             # check, heartbeat, signer, device & session policy
│   │   │   │   ├── notifications/       # cron, service, gateway (Socket.IO)
│   │   │   │   ├── announcements/
│   │   │   │   ├── app-versions/
│   │   │   │   ├── stats/
│   │   │   │   ├── exports/             # Excel
│   │   │   │   ├── audit-logs/          # API đọc nhật ký
│   │   │   │   ├── trash/
│   │   │   │   └── settings/
│   │   │   └── cli/                     # seed-admin, reset-admin-password, generate-keys
│   │   └── test/                        # e2e
│   └── admin/
│       ├── index.html
│       ├── vite.config.ts               # proxy /api và /ws khi dev
│       └── src/
│           ├── main.tsx, App.tsx, router.tsx
│           ├── api/                     # http.ts (axios + refresh), hooks theo tài nguyên
│           ├── auth/                    # AuthProvider, RequireAuth, RequireRole
│           ├── layouts/AdminLayout.tsx
│           ├── components/              # StatusTag, DaysLeftTag, Money, QrModal, RenewModal,
│           │                            # NotificationBell, DateRangeFilter, ExportButton, StaffSelect
│           ├── pages/                   # login, dashboard, customers, orders, expiry, stats/*,
│           │                            # staff, plans, discounts, announcements, app-versions,
│           │                            # audit, trash, settings, notifications, change-password
│           ├── hooks/                   # useSocket, useMe, useSettings
│           └── utils/
├── packages/shared/src/
│   ├── enums.ts, license-status.ts, messages.vi.ts, schemas/*.ts, money.ts (formatVnd, toVietnameseWords)
├── client-sdk/
│   ├── PROTOCOL.md                      # bản sao mục 8 dành cho đội làm phần mềm
│   └── reference-ts/                    # mã mẫu tham chiếu (TypeScript) để port sang nền tảng thật
├── docker/
│   ├── api.Dockerfile
│   ├── admin.Dockerfile
│   └── Caddyfile
├── docker-compose.yml
├── docs/
│   ├── planning/                        # brief, PRD, UX, architecture, epics (tài liệu này)
│   └── VAN-HANH.md                      # hướng dẫn vận hành (Story 7.3)
├── .env.example
├── pnpm-workspace.yaml
├── AGENTS.md                            # quy tắc code cho mọi AI agent
└── CLAUDE.md                            # import AGENTS.md cho Claude Code
```

## 5. Mô hình dữ liệu (Prisma)

```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/generated/prisma"
  moduleFormat        = "cjs"   // api là CommonJS (mục 3)
  importFileExtension = ""      // mặc định ".ts" làm hỏng bản biên dịch CJS
}

datasource db {
  provider = "postgresql"
  // Prisma 7: URL kết nối đặt trong prisma.config.ts (đọc DATABASE_URL), PrismaClient dùng adapter @prisma/adapter-pg
}

enum AdminRole {
  ADMIN
  STAFF
}
enum DurationUnit {
  DAY
  MONTH
  YEAR
}
enum OrderType {
  NEW
  RENEWAL
}
enum OrderStatus {
  PENDING
  COMPLETED
  CANCELLED
  VOIDED
}
enum PaymentMethod {
  BANK_TRANSFER
  CASH
}
enum DiscountType {
  PERCENT
  FIXED
}
enum NotificationType {
  EXPIRING_SOON
  EXPIRED
  ORDER_COMPLETED_BY_STAFF
  ORDER_PENDING_LONG
  SYSTEM
}
enum AnnouncementLevel {
  INFO
  WARNING
}
enum AnnouncementTarget {
  ALL
  PLAN
  OWNER
}
enum LoginResult {
  SUCCESS
  FAILED
}
enum SessionEndReason {
  LOGOUT
  KICKED_BY_NEW_LOGIN
  REVOKED_BY_ADMIN
  DEVICE_REVOKED
  ACCOUNT_DELETED                                       // khi khôi phục khách từ thùng rác (khóa / xóa mềm không kết thúc phiên)
  PASSWORD_RESET
}

model AdminUser {
  id                 String    @id @default(uuid()) @db.Uuid
  username           String                       // lưu chữ thường; duy nhất trong bản ghi chưa xóa (index một phần, xem dưới)
  passwordHash       String
  fullName           String
  phone              String?
  zalo               String?
  email              String?
  role               AdminRole
  isActive           Boolean   @default(true)
  commissionRate     Decimal   @default(0) @db.Decimal(5, 2)   // %
  mustChangePassword Boolean   @default(false)
  createdById        String?   @db.Uuid
  createdAt          DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt          DateTime  @updatedAt @db.Timestamptz(3)
  deletedAt          DateTime? @db.Timestamptz(3)

  createdCustomers   Customer[] @relation("CustomerCreatedBy")
  ownedCustomers     Customer[] @relation("CustomerOwner")
  refreshTokens      RefreshToken[]
  notifications      Notification[]
}

model RefreshToken {
  id           String    @id @default(uuid()) @db.Uuid
  adminUserId  String    @db.Uuid
  tokenHash    String    @unique
  familyId     String    @db.Uuid            // phát hiện tái sử dụng → thu hồi cả họ
  expiresAt    DateTime @db.Timestamptz(3)
  revokedAt    DateTime? @db.Timestamptz(3)
  createdAt    DateTime  @default(now()) @db.Timestamptz(3)
  ip           String?
  userAgent    String?
  adminUser    AdminUser @relation(fields: [adminUserId], references: [id])
}

model PasswordResetToken {
  id          String    @id @default(uuid()) @db.Uuid
  adminUserId String    @db.Uuid
  tokenHash   String    @unique
  expiresAt   DateTime @db.Timestamptz(3)
  usedAt      DateTime? @db.Timestamptz(3)
  createdAt   DateTime  @default(now()) @db.Timestamptz(3)
}

model Customer {
  id                 String    @id @default(uuid()) @db.Uuid
  code               String    @unique              // KH000123 (sinh từ sequence customer_code_seq)
  username           String                         // chữ thường; duy nhất trong bản ghi chưa xóa (index một phần)
  passwordHash       String
  fullName           String
  phone              String?
  email              String?
  note               String?
  maxDevices         Int       @default(1)
  expiresAt          DateTime? @db.Timestamptz(3)   // null = chưa kích hoạt
  firstActivatedAt   DateTime? @db.Timestamptz(3)
  isTrial            Boolean   @default(false)
  currentPlanId      String?   @db.Uuid
  locked             Boolean   @default(false)
  lockedReason       String?
  lockedAt           DateTime? @db.Timestamptz(3)
  mustChangePassword Boolean   @default(false)
  createdById        String    @db.Uuid
  ownerId            String    @db.Uuid
  lastLoginAt        DateTime? @db.Timestamptz(3)
  lastSeenAt         DateTime? @db.Timestamptz(3)
  createdAt          DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt          DateTime  @updatedAt @db.Timestamptz(3)
  deletedAt          DateTime? @db.Timestamptz(3)

  createdBy  AdminUser @relation("CustomerCreatedBy", fields: [createdById], references: [id])
  owner      AdminUser @relation("CustomerOwner", fields: [ownerId], references: [id])
  plan       Plan?     @relation(fields: [currentPlanId], references: [id])
  orders     Order[]
  devices    Device[]
  sessions   ClientSession[]
  notifications Notification[]

  @@index([ownerId, deletedAt])
  @@index([expiresAt])
}

model Plan {
  id               String       @id @default(uuid()) @db.Uuid
  name             String
  description      String?
  durationValue    Int
  durationUnit     DurationUnit
  price            Int                                // VND
  maxDevices       Int          @default(1)
  sortOrder        Int          @default(0)
  isActive         Boolean      @default(true)
  isDefaultRenewal Boolean      @default(false)       // tối đa 1 gói = true
  createdAt        DateTime     @default(now()) @db.Timestamptz(3)
  updatedAt        DateTime     @updatedAt @db.Timestamptz(3)
  deletedAt        DateTime? @db.Timestamptz(3)
  customers        Customer[]
  orders           Order[]
}

model Order {
  id               String         @id @default(uuid()) @db.Uuid
  transferCode     String         @unique
  customerId       String         @db.Uuid
  type             OrderType
  planId           String?        @db.Uuid
  durationValue    Int
  durationUnit     DurationUnit
  listPrice        Int
  discountCodeId   String?        @db.Uuid
  discountAmount   Int            @default(0)
  amountDue        Int
  amountReceived   Int?
  paymentMethod    PaymentMethod?
  paidAt           DateTime? @db.Timestamptz(3)
  receiptImageKey  String?
  receiptNo        String?        @unique             // PT-202612-0001
  status           OrderStatus    @default(PENDING)
  prevExpiresAt    DateTime? @db.Timestamptz(3)
  newExpiresAt     DateTime? @db.Timestamptz(3)
  prevState        Json?                              // ảnh chụp khách trước khi xác nhận (để void khôi phục), xem 6.4
  commissionRate   Decimal?       @db.Decimal(5, 2)   // % hoa hồng của người được tính doanh số, chốt lúc xác nhận
  note             String?
  createdById      String         @db.Uuid            // người tạo đơn
  confirmedById    String?        @db.Uuid            // người xác nhận thu tiền
  creditedToId     String?        @db.Uuid            // người được tính doanh số, hoa hồng, chốt lúc xác nhận (6.4 bước 8, mục 10)
  cancelledById    String?        @db.Uuid
  cancelledAt      DateTime? @db.Timestamptz(3)
  voidedById       String?        @db.Uuid
  voidedAt         DateTime? @db.Timestamptz(3)
  voidReason       String?
  createdAt        DateTime       @default(now()) @db.Timestamptz(3)
  updatedAt        DateTime       @updatedAt @db.Timestamptz(3)

  customer     Customer      @relation(fields: [customerId], references: [id])
  plan         Plan?         @relation(fields: [planId], references: [id])
  discountCode DiscountCode? @relation(fields: [discountCodeId], references: [id])

  @@index([customerId, createdAt])
  @@index([status, paidAt])
  @@index([createdById, paidAt])
  @@index([creditedToId, paidAt])   // cột và index thêm bằng migration ở Story 1.10
}

model DiscountCode {
  id        String       @id @default(uuid()) @db.Uuid
  code      String                                   // chữ hoa; duy nhất trong bản ghi chưa xóa (index một phần)
  type      DiscountType
  value     Int                                      // % (1–100) hoặc VND
  startsAt  DateTime? @db.Timestamptz(3)
  endsAt    DateTime? @db.Timestamptz(3)
  maxUses   Int?
  usedCount Int          @default(0)
  planIds   String[]     @db.Uuid                    // rỗng = mọi gói
  isActive  Boolean      @default(true)
  createdAt DateTime     @default(now()) @db.Timestamptz(3)
  updatedAt DateTime     @updatedAt @db.Timestamptz(3)
  deletedAt DateTime? @db.Timestamptz(3)
  orders    Order[]
}

model Device {
  id              String    @id @default(uuid()) @db.Uuid
  customerId      String    @db.Uuid
  fingerprintHash String                              // đúng chuỗi client gửi (hex 64 ký tự), server không băm lại
  name            String
  os              String?
  appVersion      String?
  firstSeenAt     DateTime  @default(now()) @db.Timestamptz(3)
  lastSeenAt      DateTime  @default(now()) @db.Timestamptz(3)
  revokedAt       DateTime? @db.Timestamptz(3)
  revokedById     String?   @db.Uuid
  customer        Customer  @relation(fields: [customerId], references: [id])
  sessions        ClientSession[]
  @@unique([customerId, fingerprintHash])
}

model TrialDeviceUsage {
  fingerprintHash String   @id
  customerId      String   @db.Uuid
  firstUsedAt     DateTime @default(now()) @db.Timestamptz(3)
}

model ClientSession {
  id              String            @id @default(uuid()) @db.Uuid
  customerId      String            @db.Uuid
  deviceId        String            @db.Uuid
  tokenHash       String            @unique          // sha256(token)
  startedAt       DateTime          @default(now()) @db.Timestamptz(3)
  lastHeartbeatAt DateTime          @default(now()) @db.Timestamptz(3)
  endedAt         DateTime? @db.Timestamptz(3)
  endReason       SessionEndReason?
  ip              String?
  appVersion      String?
  customer        Customer          @relation(fields: [customerId], references: [id])
  device          Device            @relation(fields: [deviceId], references: [id])
  @@index([customerId, endedAt])
  @@index([lastHeartbeatAt])
}

model LoginEvent {
  id                BigInt      @id @default(autoincrement())
  customerId        String?     @db.Uuid
  usernameAttempted String
  result            LoginResult
  reason            String?                           // mã trạng thái license khi thất bại
  ip                String?
  deviceName        String?
  fingerprintHash   String?
  os                String?
  appVersion        String?
  createdAt         DateTime    @default(now()) @db.Timestamptz(3)
  @@index([createdAt])
  @@index([customerId, createdAt])
}

model UsageDaily {
  customerId String   @db.Uuid
  date       DateTime @db.Date                        // ngày theo giờ Việt Nam
  minutes    Int      @default(0)
  sessions   Int      @default(0)
  @@id([customerId, date])
  @@index([date])
}

model Notification {
  id          String           @id @default(uuid()) @db.Uuid
  recipientId String           @db.Uuid
  type        NotificationType
  customerId  String?          @db.Uuid
  orderId     String?          @db.Uuid
  title       String
  body        String
  dedupeKey   String
  readAt      DateTime? @db.Timestamptz(3)
  createdAt   DateTime         @default(now()) @db.Timestamptz(3)
  recipient   AdminUser        @relation(fields: [recipientId], references: [id])
  // Story 5.2: lọc theo phạm vi khách của người nhận và trả `customer` qua quan hệ; xóa vĩnh viễn khách
  // (Story 7.1) thì thông báo của khách đi theo.
  customer    Customer?        @relation(fields: [customerId], references: [id], onDelete: Cascade)
  @@unique([recipientId, dedupeKey])
  @@index([recipientId, readAt, createdAt])
}

model Announcement {
  id          String             @id @default(uuid()) @db.Uuid
  title       String
  content     String
  level       AnnouncementLevel  @default(INFO)
  target      AnnouncementTarget @default(ALL)
  planId      String?            @db.Uuid             // khi target = PLAN
  createdById String             @db.Uuid             // khi target = OWNER: khách có ownerId = createdById
  startsAt    DateTime           @default(now()) @db.Timestamptz(3)
  endsAt      DateTime? @db.Timestamptz(3)
  isActive    Boolean            @default(true)
  createdAt   DateTime           @default(now()) @db.Timestamptz(3)
  updatedAt   DateTime           @updatedAt @db.Timestamptz(3)
  deletedAt   DateTime? @db.Timestamptz(3)
}

model AppVersion {
  id           String   @id @default(uuid()) @db.Uuid
  version      String   @unique                       // semver
  releasedAt   DateTime @default(now()) @db.Timestamptz(3)
  downloadUrl  String
  releaseNotes String?
  createdAt    DateTime @default(now()) @db.Timestamptz(3)
}

model Setting {
  key         String   @id
  value       Json
  updatedAt   DateTime @updatedAt @db.Timestamptz(3)
  updatedById String?  @db.Uuid
}

model AuditLog {
  id         BigInt    @id @default(autoincrement())
  actorId    String?   @db.Uuid
  actorRole  AdminRole?
  action     String                                   // ví dụ ORDER_CONFIRM, CUSTOMER_LOCK
  entityType String                                   // Customer, Order, AdminUser, ...
  entityId   String
  customerId String?   @db.Uuid                       // để lọc nhật ký theo khách
  before     Json?
  after      Json?
  ip         String?
  userAgent  String?
  createdAt  DateTime  @default(now()) @db.Timestamptz(3)
  @@index([createdAt])
  @@index([entityType, entityId])
  @@index([customerId, createdAt])
  @@index([actorId, createdAt])
}

model Counter {                                         // số phiếu thu theo tháng (giờ VN lúc xác nhận): key = "receipt:202612"
  key   String @id
  value Int    @default(0)
}
```

Schema trên đã được kiểm tra hợp lệ bằng trình validate của Prisma 7. Nếu dùng Prisma 6 thì đổi generator về `prisma-client-js` và thêm `url = env("DATABASE_URL")` vào `datasource`.

Mọi trường `DateTime` là `timestamptz` (`@db.Timestamptz(3)`), trừ `UsageDaily.date` (`@db.Date`). Không có cột `timestamp` không múi giờ, để SQL `… AT TIME ZONE 'Asia/Ho_Chi_Minh'` ở mục 10 đổi đúng sang giờ VN.

Migration bổ sung bằng SQL thuần: `CREATE SEQUENCE customer_code_seq;` (mã khách = `'KH' || lpad(nextval, 6, '0')`). Username và mã giảm giá chỉ duy nhất trong các bản ghi chưa xóa, bằng unique index một phần: `CREATE UNIQUE INDEX "AdminUser_username_active_key" ON "AdminUser"("username") WHERE "deletedAt" IS NULL;`, tương tự cho `"Customer"("username")` và `"DiscountCode"("code")`. Schema không khai báo `@unique` cho ba trường này, nên tìm theo username / mã dùng `findFirst({ where: { …, deletedAt: null } })`, vi phạm index thì trả `409` (`USERNAME_TAKEN`, `DISCOUNT_CODE_TAKEN`). Story 1.2 kiểm tra `prisma migrate dev` không sinh lệnh xóa các index này.

**Khóa Setting** (giá trị mặc định nằm trong `settings/defaults.ts`): `company` {name, address, phone, zalo, logoKey}, `bank` {bin, bankName, accountNo, accountName}, `license` {warnDays: 2, trialDays: 3, offlineGraceHours: 24, heartbeatIntervalMinutes: 5, sessionPolicy: "KICK_OLD", defaultMaxDevices: 1, requireReceiptImage: false, transferCodePrefix: "LIC"}, `app` {latestVersion, minSupportedVersion}, `smtp` {host, port, user, pass, from} (mật khẩu SMTP mã hóa AES-256-GCM bằng `SETTINGS_ENC_KEY`, IV 12 byte ngẫu nhiên mỗi lần lưu, lưu dạng `iv:tag:ciphertext` base64).

## 6. Quy tắc nghiệp vụ cốt lõi (mã tham chiếu)

### 6.1 Thời gian (`common/time/vnTime.ts`)

```ts
import { DateTime } from 'luxon';
export const VN = 'Asia/Ho_Chi_Minh';

export function computeNewExpiry(current: Date | null, now: Date, value: number, unit: 'DAY'|'MONTH'|'YEAR'): Date {
  const active = current !== null && current.getTime() > now.getTime();
  const base = (active ? DateTime.fromJSDate(current!, { zone: VN }) : DateTime.fromJSDate(now, { zone: VN })).startOf('day');
  const end = base.plus(unit === 'DAY' ? { days: value } : unit === 'MONTH' ? { months: value } : { years: value });
  return end.endOf('day').set({ millisecond: 0 }).toJSDate();      // 23:59:59 giờ VN
}

/** 23:59:59 giờ VN của ngày 'YYYY-MM-DD'. Chỉ dùng cho setExpiry (6.4). */
export function endOfVnDay(date: string): Date {
  return DateTime.fromISO(date, { zone: VN }).endOf('day').set({ millisecond: 0 }).toJSDate();
}

/** Số ngày lịch còn lại theo giờ VN. 0 = hết hạn trong hôm nay, âm = đã qua ngày hết hạn.
 *  Quyết định còn hạn hay không luôn dùng so sánh expiresAt > now, không dùng daysLeft. */
export function daysLeft(expiresAt: Date, now: Date): number {
  const e = DateTime.fromJSDate(expiresAt, { zone: VN }).startOf('day');
  const n = DateTime.fromJSDate(now, { zone: VN }).startOf('day');
  return Math.round(e.diff(n, 'days').days);
}
```
Unit test bắt buộc: cộng tháng từ 31/01 → 28/02 (hoặc 29/02 năm nhuận), gia hạn khi còn hạn, gia hạn khi đã hết hạn, 29/02 + 1 năm, ranh giới 23:59:59 / 00:00:00, server chạy ở múi giờ UTC.

### 6.2 Trạng thái khách (`customers/customer-status.ts`)

```ts
export function customerStatus(c, now, warnDays) {
  if (c.deletedAt) return 'DELETED';
  if (c.locked) return 'LOCKED';
  if (!c.expiresAt) return 'PENDING_PAYMENT';
  if (c.expiresAt <= now) return 'EXPIRED';
  if (daysLeft(c.expiresAt, now) <= warnDays) return 'EXPIRING_SOON';   // kể cả khách dùng thử (PRD FR-23)
  return c.isTrial ? 'TRIAL' : 'ACTIVE';
}
```
Khách dùng thử còn ≤ `warnDays` ngày là `EXPIRING_SOON` ở mọi nơi: thẻ và bộ lọc "Sắp hết hạn", hộp thoại khi đăng nhập, cron `EXPIRING_SOON` (mục 9). Giao diện hiện thêm Tag "Dùng thử" theo `isTrial`. Thẻ và bộ lọc "Dùng thử" là `isTrial AND expiresAt > now` (chưa khóa, chưa xóa), gồm cả khách thử đang sắp hết hạn, nên các thẻ không loại trừ nhau. Envelope của License API không dùng hàm này để đặt `status` (mục 8.1).
Lọc theo trạng thái trong danh sách dùng điều kiện SQL tương đương (`expires_at <= now()`, ...), không lọc trong bộ nhớ.

### 6.3 Phạm vi dữ liệu (`common/scope/customer-scope.service.ts`)

```ts
customerWhere(user: AuthUser, extra: Prisma.CustomerWhereInput = {}, opts: { includeDeleted?: boolean } = {}): Prisma.CustomerWhereInput {
  return { ...(opts.includeDeleted ? {} : { deletedAt: null }), ...(user.role === 'STAFF' ? { ownerId: user.id } : {}), ...extra };
}
orderWhere(user)  → { customer: this.customerWhere(user) }
async findCustomerOrThrow(user, id) → findFirst({ where: customerWhere(user, { id }) }) ?? throw NotFound
```
- **Mọi** service đụng tới khách, đơn, thiết bị, phiên, đăng nhập, sử dụng, thống kê, thông báo app đều phải đi qua `CustomerScopeService`. Ngoài phạm vi thì trả **404** (không trả 403, để không lộ dữ liệu có tồn tại).
- `includeDeleted: true` chỉ dùng cho thùng rác (Story 7.1), để nhân viên tìm được khách đã xóa của mình mà vẫn giữ phạm vi.
- Thống kê SQL thô: thêm `AND c.owner_id = $staffId` khi là STAFF. Admin lọc theo nhân viên cũng dùng tham số này. Ngoại lệ: số liệu tính từ đơn hoàn tất (doanh thu, số đơn, hoa hồng) lọc `o."creditedToId" = $staffId` thay cho người phụ trách (PRD mục 5.10, mục 10) và chỉ trả số tổng hợp, không trả danh sách khách hay đơn.
- Có e2e test "nhân viên B không đọc / sửa / gia hạn / xuất được khách của nhân viên A" cho từng nhóm endpoint.

### 6.4 Báo giá và xác nhận đơn (`orders/orders.service.ts`)

`quote(input)` → `{ listPrice, discountAmount, amountDue, prevExpiresAt, newExpiresAt }` (giao diện gọi để hiện trước). Giao diện luôn hiện hạn mới theo kết quả này; hàm dayjs phía frontend (nếu có) chỉ để hiện tức thì và phải qua cùng bộ test vector với `computeNewExpiry`.

Mã giảm giá lúc tạo đơn (`POST /orders`): kiểm tra đủ hiệu lực (thời gian, bật / tắt, gói áp dụng, còn lượt) rồi chốt `discountCodeId` và `discountAmount` vào đơn. Mã có `planIds` không rỗng không áp cho đơn tự nhập thời hạn (`planId = null`) → `PLAN_NOT_APPLICABLE`. Sau đó mã hết hạn hoặc bị tắt thì đơn đã tạo vẫn giữ giảm giá.

`confirm(orderId, payload, user)` chạy trong `prisma.$transaction` (isolation `ReadCommitted`):
1. `SELECT … FROM "Order" WHERE id = $1 FOR UPDATE`. Đơn phải là `PENDING` và nằm trong phạm vi của `user`.
2. `SELECT … FROM "Customer" WHERE id = $2 FOR UPDATE`.
3. Nếu `requireReceiptImage` thì bắt buộc có file.
4. Kiểm tra lại mã giảm giá, chỉ kiểm tra còn lượt (hiệu lực đã chốt lúc tạo đơn, xem trên): `UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1 WHERE id = $ AND ("maxUses" IS NULL OR "usedCount" < "maxUses")`. Ảnh hưởng 0 dòng thì lỗi `DISCOUNT_EXHAUSTED`.
5. `newExpiresAt = computeNewExpiry(customer.expiresAt, now, durationValue, durationUnit)`.
6. Cập nhật khách: `expiresAt`, `firstActivatedAt ??= now`, `isTrial = false`, `currentPlanId`, `maxDevices = max(customer.maxDevices, plan.maxDevices)` (nếu có gói; không tự giảm, giữ giá trị đã sửa tay). Trước khi cập nhật, chụp `prevState = { expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt }` của khách.
7. Cấp `receiptNo` bằng `Counter` (`UPDATE … SET value = value + 1 RETURNING value`, khóa `receipt:YYYYMM`, tháng theo giờ VN của thời điểm xác nhận).
8. Cập nhật đơn: `COMPLETED`, `amountReceived`, `paidAt`, `paymentMethod`, `receiptImageKey`, `prevExpiresAt`, `newExpiresAt`, `prevState`, `creditedToId` (`user.id` nếu `user` là STAFF, ngược lại `order.createdById`), `commissionRate` (tỉ lệ hiện tại của `creditedToId`), `confirmedById`.
9. Ghi audit `ORDER_CONFIRM`. Nếu `user` là STAFF thì ghi trực tiếp bản ghi `Notification` `ORDER_COMPLETED_BY_STAFF` cho mọi Admin (bảng có từ Story 1.2). Phát realtime do Story 5.1 bổ sung.

Ảnh biên lai được ghi qua `FileStorage` trước khi mở transaction. Transaction lỗi thì xóa file vừa ghi, không để lại file mồ côi.

`void(orderId, reason)` (Admin): đơn phải `COMPLETED` **và** là đơn hoàn tất mới nhất của khách (`newExpiresAt` bằng `customer.expiresAt`). Khôi phục khách nguyên trạng từ `prevState` (`expiresAt`, `isTrial`, `currentPlanId`, `maxDevices`, `firstActivatedAt`), đơn thành `VOIDED`, giảm `usedCount` của mã giảm giá, ghi audit. `receiptNo` giữ nguyên trên đơn đã void (không cấp lại số).

`setExpiry(customerId, expiryDate, reason)` (Admin, `CustomersService`): `expiryDate` là ngày `YYYY-MM-DD`, `expiresAt = endOfVnDay(expiryDate)` (6.1). Cho phép ngày trong quá khứ (khách thành `EXPIRED` ngay). Không đổi `firstActivatedAt`, `isTrial`. Khóa `Customer`, ghi audit trước / sau kèm lý do.

**Thứ tự khóa dòng** (chống deadlock): mọi thao tác cần khóa nhiều bảng đều khóa theo thứ tự `Order` → `Customer` → `DiscountCode` → `Counter`, như `confirm` ở trên. `void` khóa đơn rồi khách; thao tác chỉ đụng khách (`setExpiry`, `transfer-owner`, khóa khách) chỉ khóa `Customer`; thao tác cần khóa mọi đơn của khách (ví dụ xóa vĩnh viễn) khóa các đơn trước rồi mới khóa khách.

Mã chuyển khoản: `prefix + 6 ký tự` từ bảng chữ `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, sinh bằng `crypto.randomInt`, thử lại khi trùng (ràng buộc unique).

### 6.5 VietQR (`vietqr/vietqr.service.ts`)

Sinh chuỗi EMVCo theo đặc tả VietQR của NAPAS (mỗi trường là `ID(2) + LEN(2) + VALUE`):

| ID | Nội dung |
|---|---|
| 00 | `01` (payload format) |
| 01 | `12` (QR động, dùng một lần cho một số tiền) |
| 38 | Thông tin người nhận: `00` = `A000000727` (GUID NAPAS) · `01` = { `00` = BIN ngân hàng, `01` = số tài khoản } · `02` = `QRIBFTTA` (chuyển nhanh tới tài khoản) |
| 53 | `704` (VND) |
| 54 | Số tiền (số nguyên) |
| 58 | `VN` |
| 62 | `08` = nội dung chuyển khoản (mã chuyển khoản) |
| 63 | CRC-16/CCITT-FALSE (poly `0x1021`, init `0xFFFF`) tính trên toàn chuỗi kèm `6304`, viết 4 ký tự hex HOA |

Render PNG bằng `qrcode.toBuffer(payload, { width: 560, margin: 2 })`. Endpoint trả `image/png`. **Story phải có bước kiểm thử quét bằng ít nhất 2 app ngân hàng thật** và so sánh với một thư viện VietQR có sẵn trước khi đóng story. Danh sách ngân hàng (BIN, tên) để trong `vietqr/banks.json`.

### 6.6 Phiếu thu PDF

`pdfmake` với font tiếng Việt nhúng trong `apps/api/assets/fonts`. Hàm `toVietnameseWords(450000)` → "Bốn trăm năm mươi nghìn đồng" (có unit test cho 0, 1.000.005, 1.000.000.000, các trường hợp "lẻ", "mốt", "lăm", "tư").

Chốt ở Story 2.13 (`apps/api/src/modules/receipts/`, route nằm ở `OrdersController`):
- Font: Roboto 3.016 (Regular, Medium), giấy phép SIL OFL 1.1 (`apps/api/assets/fonts/OFL.txt`). Thường và nghiêng dùng Regular, đậm dùng Medium. Đường dẫn font tính từ `__dirname` (`../../../assets/fonts`), đúng cả khi chạy test (`src/`) lẫn bản build (`dist/`). Không dùng font chuẩn của PDF. Roboto không có glyph `→`, nên phiếu không dùng ký tự này.
- `toVietnameseWords` ở `packages/shared/src/money.ts`: chia nhóm 3 chữ số từ phải sang (đơn vị `nghìn`, `triệu`, `tỷ`, `nghìn tỷ`, `triệu tỷ`), bỏ nhóm bằng 0. Nhóm cao nhất đọc không có số 0 đứng đầu; mọi nhóm sau đọc đủ hàng trăm, kể cả "không trăm": 1.000.005 → "Một triệu không trăm lẻ năm đồng", 1.005.000 → "Một triệu không trăm lẻ năm nghìn đồng". Dùng "lẻ" (không "linh"), "nghìn" (không "ngàn"). Số âm hoặc không phải số nguyên an toàn: `RangeError`.
- Nội dung (FR-52): công ty (tên, địa chỉ, điện thoại, Zalo, logo PNG / JPEG nếu có; trường trống thì bỏ dòng), số phiếu, khách (tên, mã), gói hoặc thời hạn tự nhập, thời hạn áp dụng "Từ … đến …", giá, giảm giá, thực thu bằng số và bằng chữ, phương thức, người thu (người xác nhận đơn), ngày thu (ngày VN của `paidAt`). Ngày dạng `DD/MM/YYYY` giờ VN.
- Ngày "từ" = `prevExpiresAt` nếu nó sau `paidAt`, ngược lại `paidAt` (đơn không lưu thời điểm xác nhận). Ngày "đến" = `newExpiresAt`.
- Một trang A5 dọc, kể cả khi mọi trường dài tối đa: lề 20 pt, chữ 9 pt, không chữ nào nhỏ hơn 8 pt. Đơn `VOIDED` in dấu chìm "ĐÃ HỦY" và dòng đỏ "ĐÃ HỦY ngày … Lý do: …", giữ số phiếu cũ.
- Chuỗi người dùng nhập chỉ đặt vào node `text` của pdfmake (pdfmake 0.2 đọc file local khi gặp đường dẫn ở `image`), và được gộp mọi khoảng trắng, xuống dòng (kể cả U+0085) thành một dấu cách (pdfmake coi mỗi `\n` là một lần xuống dòng bắt buộc). Logo chỉ truyền dạng data URL dựng từ byte đã kiểm magic bytes. JPEG giữ nguyên byte. PNG tối đa 2048 × 2048 điểm ảnh (đọc ở IHDR, trước khi giải mã), luồng zlib của IDAT phải giải nén trọn bằng `zlib.inflateSync` của Node, rồi được `pngjs` giải mã và viết lại thành RGB 8 bit không interlace trên nền trắng: pdfkit nhúng thẳng loại PNG này, không giải nén bất đồng bộ qua png-js (png-js ném lỗi trong callback của zlib, không bắt được, làm sập tiến trình). File logo mất, sai loại, hỏng hoặc quá lớn thì in phiếu không có logo.

## 7. API

Tiền tố: `/api/admin` (JWT admin) và `/api/client` (token phiên phần mềm). Lỗi chuẩn hóa:
```json
{ "error": { "code": "DISCOUNT_EXHAUSTED", "message": "Mã giảm giá đã hết lượt", "details": {} } }
```
Phân trang: `?page=1&pageSize=20&sort=expiresAt:asc` → `{ items, total, page, pageSize }`. Mọi endpoint danh sách hoặc thống kê hỗ trợ `?format=xlsx` để tải Excel với cùng bộ lọc (giới hạn 50.000 dòng, ghi theo stream).

### 7.1 Admin API

| Nhóm | Endpoint | Quyền |
|---|---|---|
| Auth | `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` · `GET /auth/forgot-password/status` · `POST /auth/forgot-password` · `POST /auth/reset-password` | Công khai / đã đăng nhập. `GET /auth/forgot-password/status` công khai, trả đúng `{ enabled }` (`true` khi SMTP đã lưu máy chủ và email người gửi), để trang đăng nhập hiện link "Quên mật khẩu?" (Story 1.7) |
| Nhân viên | `GET/POST /staff` · `GET/PATCH/DELETE /staff/:id` · `POST /staff/:id/reset-password` (chỉ tài khoản STAFF; Admin tạo bằng CLI) | ADMIN |
| Khách | `GET/POST /customers` (`POST` nhận `activation` `PENDING` / `ACTIVATE_NOW` / `TRIAL`; `TRIAL` không gửi `order`, `payment`) · `GET /customers/trial-days` (trả đúng `{ trialDays }` cho nhãn "Dùng thử N ngày" của Drawer Tạo khách; `/settings/public` giữ nguyên) · `GET/PATCH/DELETE /customers/:id` | ADMIN, STAFF (phạm vi) |
| | `POST /customers/:id/lock` · `/unlock` · `/reset-password` | ADMIN, STAFF (phạm vi) |
| | `POST /customers/:id/set-expiry` {expiryDate (`YYYY-MM-DD`), reason} (hạn mới 23:59:59 giờ VN của ngày đó, được chọn ngày đã qua; trả 200 `CustomerDetail`) | ADMIN |
| | `POST /customers/transfer-owner` {customerIds[] (1 đến 100, id lặp được gộp), toStaffId} (nhân viên nhận phải là STAFF đang hoạt động, chưa xóa, khác thì 400 ở `toStaffId`; một khách không có hoặc đã xóa: 404, không khách nào đổi; chỉ đổi người phụ trách, người tạo giữ nguyên; trả 200 `{ transferred }`, không tính khách đã thuộc nhân viên nhận) | ADMIN |
| | `GET /customers/:id/devices` · `DELETE /customers/:id/devices/:deviceId` | ADMIN, STAFF (phạm vi) |
| | `GET /customers/:id/sessions` · `DELETE /customers/:id/sessions/:sessionId` | ADMIN, STAFF (phạm vi) |
| | `GET /customers/:id/logins` · `/usage?days=30` · `/audit` · `/orders` (Story 2.12: lịch sử giao dịch của khách, mới nhất trước (`createdAt` rồi `id` giảm dần), query `page`, `pageSize`; dòng như `GET /orders`) | ADMIN, STAFF (phạm vi) |
| Đơn | `POST /orders/quote` · `GET/POST /orders` · `POST /orders?confirm=true` (Gia hạn nhanh: tạo và xác nhận đã thu trong một transaction; body thêm `payment` {`amountReceived`, `paidAt?`, `paymentMethod`}, JSON hoặc multipart `payment[amountReceived]`… + `receiptImage?`; trả 201 đơn `COMPLETED`) · `GET /orders/:id` | ADMIN, STAFF (phạm vi) |
| | `GET /orders` (Story 2.12, FR-53): query `status?`, `dateField` (`createdAt` mặc định \| `paidAt`) + `from?` / `to?` (`YYYY-MM-DD`, ngày giờ VN tính cả hai đầu; đơn chưa thu không khớp khi lọc theo `paidAt`), `planId?`, `createdById?` (bỏ qua với STAFF, không lỗi), `page`, `pageSize` (≤ 100); mới nhất trước (`createdAt` rồi `id` giảm dần). `GET /orders`, `GET /orders/:id`, `GET /customers/:id/orders` trả dòng `OrderListItem` = `OrderItem` + `customer` {id, code, fullName}, `planName`, `createdBy` / `confirmedBy` {id, fullName} (giữ tên người đã xóa mềm), `hasReceiptImage` (không trả khóa ảnh); STAFF không nhận khóa `creditedToId`, `commissionRate` của đơn tính doanh số cho người khác (FR-106). Chỉ đọc, không ghi audit | ADMIN, STAFF (phạm vi) |
| | `GET /orders/:id/qr.png` · `GET /orders/:id/payment-info` (ngân hàng nhận, số phải trả, mã chuyển khoản cho Modal QR; đơn không chờ: 409 `ORDER_NOT_PENDING`, chưa cấu hình ngân hàng: 409 `BANK_NOT_CONFIGURED`, cả hai route) · `GET /orders/:id/confirm-preview` (khách, gói, tiền, `prevExpiresAt` → `newExpiresAt` nếu xác nhận ngay; chỉ đọc; đơn không chờ: 409 `ORDER_NOT_PENDING`) · `POST /orders/:id/confirm` (JSON hoặc multipart phẳng `amountReceived`, `paidAt?`, `paymentMethod`, `receiptImage?` JPEG / PNG / WebP ≤ 5 MB; trả 200 đơn `COMPLETED`) · `POST /orders/:id/cancel` | ADMIN, STAFF (phạm vi) |
| | `POST /orders/:id/void` {reason} (chỉ đơn `COMPLETED` có `newExpiresAt` bằng hạn hiện tại của khách, khác thì 409 `VOID_NOT_LATEST`; trả 200 `OrderItem` `VOIDED` có `voidedById`, `voidedAt`, `voidReason`, giữ `receiptNo`) | ADMIN |
| | `GET /orders/:id/receipt.pdf` (Story 2.13: đơn `COMPLETED`, hoặc `VOIDED` kèm dấu "ĐÃ HỦY"; đơn khác 409 `ORDER_NOT_COMPLETED`; trả `application/pdf` một trang A5, `Content-Disposition: inline; filename="PT-….pdf"`, không cache; chỉ đọc, không ghi audit) · `GET /orders/:id/receipt-image` (Story 2.12: đúng byte đã lưu, `Content-Type` theo magic bytes `image/png` / `image/jpeg` / `image/webp`, `Cache-Control: private, no-store`; đơn không có ảnh, file đã mất hoặc không phải ảnh: 404 `NOT_FOUND` như id không tồn tại; chỉ đọc, không ghi audit) | ADMIN, STAFF (phạm vi) |
| Gói | `GET /plans` (mọi người) · `POST /plans` · `PATCH/DELETE /plans/:id` · `POST /plans/reorder` | ADMIN để sửa |
| Giảm giá | `POST /discount-codes/validate` {code, planId, listPrice} | ADMIN, STAFF |
| | CRUD `/discount-codes` | ADMIN |
| Thống kê | `GET /stats/dashboard` · `/stats/revenue?from&to&groupBy=day\|month\|year&planId&staffId` · `/stats/usage` · `/stats/logins` · `/stats/accounts` · `/stats/expiry-calendar?month=2026-12` · `/stats/expiring?range=today\|warn\|7d\|30d\|expired` (`warn` = còn ≤ `warnDays` ngày) · `/stats/commission` | ADMIN, STAFF (phạm vi; `staffId` bị bỏ qua với STAFF) |
| Thông báo web | `GET /notifications?type&read&page&pageSize` (`type` là một `NotificationType`, `read` là `true` / `false`; sai thì 400 `VALIDATION_ERROR`; Story 5.3) · `GET /notifications/unread-count` · `GET /notifications/login-summary` (trả `{ expiringSoon, expired }`, số khách trong phạm vi) · `POST /notifications/:id/read` · `POST /notifications/read-all` | Đã đăng nhập (của chính mình) |
| Thông báo app | CRUD `/announcements` | ADMIN (mọi đối tượng), STAFF (chỉ `OWNER` của mình) |
| Phiên bản | CRUD `/app-versions` · `GET/PUT /settings/app` (Story 3.4) | ADMIN |
| Nhật ký | `GET /audit-logs` · `GET /audit-logs/actors` | ADMIN |
| Thùng rác | `GET /trash?type=customer\|staff\|plan\|discount\|announcement` (Story 7.1: `type` bắt buộc, thiếu hoặc sai thì 400 `VALIDATION_ERROR`; `page`, `pageSize`; bản ghi đã xóa mềm, xóa sau đứng trước (`deletedAt` rồi `id` giảm dần); khách theo phạm vi, STAFF gọi loại khác `customer` nhận 403; `format=xlsx`: file `thung-rac`) · `POST /trash/:type/:id/restore` (204; trùng username / mã với bản ghi chưa xóa: 409 `USERNAME_TAKEN` / `DISCOUNT_CODE_TAKEN`; khôi phục khách kết thúc phiên đang mở với `ACCOUNT_DELETED`; gói về cuối thứ tự) · `DELETE /trash/:type/:id` (204; nhân viên còn bị khách, đơn hoặc thông báo app trỏ tới: 409 `STAFF_IN_USE` kèm `details.references`; gói đã có đơn hoặc là gói hiện tại của khách: 409 `PLAN_HAS_ORDERS`; mã đã có đơn: 409 `DISCOUNT_CODE_HAS_ORDERS`). Ngoài phạm vi, chưa xóa, không có, id sai dạng: 404 | Xem, khôi phục: ADMIN, STAFF (chỉ khách của mình; loại khác 403) · Xóa vĩnh viễn: ADMIN |
| Cấu hình | `GET/PUT /settings/:group` (`company`, `bank`, `license`, `smtp`; nhóm `app` chỉ qua `GET/PUT /settings/app` ở dòng Phiên bản) · `POST /settings/company/logo` (PNG / JPEG ≤ 1 MB, lưu qua `FileStorage`) · `GET /settings/company/logo` (ảnh logo đang dùng, để trang Cấu hình xem trước) · `GET /settings/public-key` · `GET /banks` · `POST /settings/smtp/test` · `GET /vietqr/preview.png?bin&accountNo` (QR mẫu 10.000 ₫, nội dung `QR MAU`, tới ngân hàng và số tài khoản đang nhập; không lưu, Story 2.8) | ADMIN. Riêng `GET /settings/public` cho mọi người đã đăng nhập, trả đúng `{ company: { name, address, phone, zalo, logoKey }, license: { warnDays } }` |

**WebSocket** `/ws` (Socket.IO): đặt `path: '/ws'` ở cả gateway (`@WebSocketGateway({ path: '/ws' })`) lẫn `socket.io-client` (`io({ path: '/ws' })`), dùng namespace mặc định `/`, để proxy `/ws` ở Vite và Caddy bắt được. Client gửi access token trong `auth.token` khi kết nối. Server cho socket vào phòng `user:{id}`. Sự kiện: `notification:new` {notification}, `notification:count` {unread}. Khi access token hết hạn, client làm mới token rồi kết nối lại.

### 7.2 Client API (phần mềm của khách)

Mọi request gửi header `X-App-Version`, `X-Device-Fingerprint` (đã băm), và `Authorization: Bearer <sessionToken>` (trừ login, meta và logo).

Dấu vân tay (`fingerprint` trong body login và header `X-Device-Fingerprint`) là chuỗi client đã băm theo mục 8.4. Server kiểm tra đúng định dạng hex chữ thường 64 ký tự (sai thì `400 VALIDATION_ERROR`), lưu nguyên chuỗi vào `fingerprintHash`, không băm lại, và envelope trả lại đúng chuỗi đó trong `fingerprint`.

Lỗi dùng định dạng chung của mục 7: `{ error: { code, message, details: { reason?, devices?, envelope? } } }`. Mã nào bắt buộc kèm envelope ký trong `details.envelope`: xem bảng mã ở mục 8.5.

| Endpoint | Body | Trả về |
|---|---|---|
| `GET /meta` | – | `{ supportPhone, supportZalo, companyName, logoUrl }` (công khai; SĐT, Zalo, tên công ty như đã lưu ở Setting `company`; `logoUrl` là đường dẫn tương đối `/api/client/logo` khi đã có logo, `null` khi chưa có) |
| `GET /logo` | – | ảnh logo công ty (công khai, `Cache-Control: no-store`), `404 NOT_FOUND` khi chưa có |
| `POST /auth/login` | `{ username, password, fingerprint, deviceName, os, appVersion, nonce }` | `200 { sessionToken, mustChangePassword, envelope }` · `401 INVALID_CREDENTIALS` · `429 RATE_LIMITED` · `403 LOCKED / DELETED / DEVICE_LIMIT / TRIAL_USED_ON_DEVICE` (có `details.envelope`) · `409 SESSION_ACTIVE_ELSEWHERE` |
| `POST /auth/logout` | – | `204` (kết thúc phiên của request: `endReason` `LOGOUT`; không ghi nhật ký). Khách bị buộc đổi mật khẩu vẫn gọi được |
| `POST /auth/change-password` | `{ currentPassword?, newPassword }` | `204` (ghi nhật ký `CUSTOMER_PASSWORD_CHANGE`, phiên hiện tại giữ nguyên) · `400 VALIDATION_ERROR` (body sai; `newPassword` theo `customerPasswordSchema`; thiếu hoặc rỗng `currentPassword` khi không bị buộc đổi, lỗi ở trường `currentPassword`; `newPassword` trùng mật khẩu đang dùng, kể cả mật khẩu tạm khi bị buộc đổi, lỗi ở trường `newPassword`) · `400 INVALID_CURRENT_PASSWORD` · `409 CONFLICT` (mật khẩu vừa bị đổi bởi request khác). Khách bị buộc đổi (`mustChangePassword`) thì `currentPassword` bị bỏ qua; route không chịu chặn `MUST_CHANGE_PASSWORD` |
| `POST /license/check` | `{ nonce }` | `200 { envelope }` (mọi trạng thái, kể cả EXPIRED, LOCKED, DELETED) · `401 SESSION_REVOKED / DEVICE_REVOKED / PASSWORD_RESET` · `403 MUST_CHANGE_PASSWORD` |
| `POST /license/heartbeat` | `{ nonce }` | giống check, đồng thời cộng thời gian sử dụng |
| `GET /account` | – | thông tin FR-69: `{ fullName, code, username, planName, firstActivatedAt, expiresAt, daysLeft, status, devices{used, max, currentName}, renewals[{paidAt, planName, durationValue, durationUnit, amount, newExpiresAt}], support{name, phone, zalo} }` (`ClientAccount` của `packages/shared`). `status` tính như envelope (8.1) nhưng không xét phiên bản app (không bao giờ `UPDATE_REQUIRED`); `expiresAt`, `daysLeft` là `null` khi chưa kích hoạt (`PENDING_PAYMENT`); `firstActivatedAt` là `null` khi chưa có đơn trả phí nào được xác nhận, kể cả khách dùng thử (có `expiresAt`); `renewals` là tối đa 5 đơn `COMPLETED` mới nhất theo `paidAt`; `support` là người phụ trách |
| `GET /renewal-info` | – | `{ plans[], bank{bankName, accountNo, accountName}, transferContent: "GH KH000123", defaultPlanId, qrPngBase64, qrPayload, support{name, phone, zalo} }`. Luôn `200`: `plans` là gói đang bán theo thứ tự sắp xếp; `bank` là `null` khi chưa cấu hình ngân hàng (BIN hoặc số tài khoản rỗng); `defaultPlanId`, `qrPngBase64`, `qrPayload` là `null` khi chưa cấu hình ngân hàng hoặc không có gói mặc định khi gia hạn đang bán (gói mặc định ngừng bán / xóa mềm coi như không có). `qrPayload` là chuỗi VietQR (6.5) với số tiền là giá gói mặc định và nội dung `transferContent`; `qrPngBase64` là base64 thuần của ảnh PNG |

### 7.3 Luồng xử lý `POST /auth/login`

Chạy trong **một transaction**, khóa dòng khách (`SELECT … FOR UPDATE`). Bước 1–5 chỉ kiểm tra, chưa ghi gì: các thao tác ghi nêu ở bước 3–5 (bỏ thu hồi hoặc tạo thiết bị, ghi `TrialDeviceUsage`, kết thúc phiên cũ) chỉ thực hiện ở bước 6, sau khi mọi kiểm tra đã qua. Bị từ chối thì không thiết bị nào chiếm suất; `LoginEvent` FAILED ghi ngoài transaction.

1. Kiểm tra rate limit (username + IP). Tìm khách theo username (chữ thường), ưu tiên khách chưa xóa (username của khách đã xóa có thể đã thuộc khách khác, mục 5). Không thấy hoặc sai mật khẩu → `INVALID_CREDENTIALS`, ghi `LoginEvent` FAILED.
2. `deletedAt` → `DELETED`. `locked` → `LOCKED` (kèm lý do). Cả hai trả `403` kèm envelope ký (mục 8.5).
3. Tìm thiết bị `(customerId, fingerprintHash)`:
   - Có nhưng `revokedAt` → tạo lại (bỏ thu hồi) **chỉ khi** còn suất. Không thì `DEVICE_LIMIT`.
   - Chưa có: đếm thiết bị chưa thu hồi, nếu ≥ `maxDevices` → `DEVICE_LIMIT` (trả `devices: [{name, lastSeenAt}]`).
4. Nếu khách `isTrial`: `TrialDeviceUsage[fingerprint]` đã thuộc khách khác → `TRIAL_USED_ON_DEVICE`. Chưa có thì ghi lại.
5. Chính sách phiên: `KICK_OLD` → kết thúc mọi phiên đang mở (`KICKED_BY_NEW_LOGIN`). `REJECT_NEW` → nếu có phiên mở có heartbeat trong `2 × interval` thì trả `SESSION_ACTIVE_ELSEWHERE`.
6. Tạo `ClientSession` (token = 32 byte ngẫu nhiên, base64url, lưu `sha256`). Cập nhật `lastLoginAt`. `UsageDaily.sessions += 1`. Ghi `LoginEvent` SUCCESS.
7. Trả `sessionToken` và `envelope` (có thể mang trạng thái EXPIRED hoặc PENDING_PAYMENT: đăng nhập vẫn thành công nhưng app sẽ hiện màn hình hết hạn).

### 7.4 Luồng `check` / `heartbeat`

`ClientSessionGuard`: băm token, tìm phiên. `endedAt != null` → `401`, `error.code` theo `endReason`: `DEVICE_REVOKED` → `DEVICE_REVOKED`, `PASSWORD_RESET` → `PASSWORD_RESET`, còn lại → `SESSION_REVOKED`. Thiết bị bị thu hồi → `DEVICE_REVOKED`. Fingerprint trong header khác với thiết bị của phiên → `401 SESSION_REVOKED`. Khóa hoặc xóa mềm khách **không** kết thúc phiên: guard cho qua, service trả envelope `LOCKED` (kèm `reason`) hoặc `DELETED` để phần mềm vào thẳng màn hình UX 4.5.

Service: tải khách (kể cả đã xóa mềm) → tính trạng thái → xây payload → ký → trả về. Check đặt `lastHeartbeatAt = now` mà không cộng phút, để heartbeat đầu tiên sau khi mở lại app không tính khoảng thời gian app đã tắt. Heartbeat thêm: `delta = min(now - lastHeartbeatAt, 2 × interval)`, upsert `UsageDaily(customerId, vnDate(now)).minutes += round(delta / 60s)`, cập nhật `lastHeartbeatAt`, `customer.lastSeenAt`.

## 8. Giao thức license (dành cho phần mềm)

### 8.1 Envelope đã ký

```json
{
  "kid": "k1",
  "license": "eyJ2IjoxLCJzdGF0dXMiOiJBQ1RJVkUiLC4uLn0",
  "sig": "q8Zb…(base64url, 64 byte)"
}
```
`sig = Ed25519.sign(privateKey, utf8Bytes(license))`. `license` là base64url của JSON payload:

```json
{
  "v": 1,
  "status": "ACTIVE",
  "reason": null,
  "customerId": "6f1c…",
  "customerCode": "KH000123",
  "deviceId": "a3b9…",
  "fingerprint": "9f86d0…",
  "sessionId": "c0de…",
  "expiresAt": "2027-01-03T16:59:59Z",
  "daysLeft": 31,
  "warn": false,
  "serverTime": "2026-12-03T14:00:00Z",
  "offlineValidUntil": "2026-12-04T14:00:00Z",
  "heartbeatSec": 300,
  "nonce": "b64url-16-bytes-from-client",
  "update": { "required": false, "available": true, "latest": "1.4.0", "min": "1.2.0", "url": "https://…", "notes": "…" },
  "announcements": [ { "id": "…", "title": "…", "content": "…", "level": "INFO" } ]
}
```
- `status` ∈ `ACTIVE | TRIAL | EXPIRED | PENDING_PAYMENT | LOCKED | DELETED | UPDATE_REQUIRED`. Thứ tự ưu tiên: `DELETED` > `LOCKED` > `EXPIRED` / `PENDING_PAYMENT` > `UPDATE_REQUIRED` (khi `appVersion < min`) > `TRIAL` / `ACTIVE`. Như vậy khách hết hạn luôn thấy màn hình gia hạn trước. Envelope kèm lỗi đăng nhập (mục 8.5) có thêm `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE`.
- `offlineValidUntil = min(serverTime + offlineGraceHours, expiresAt)`. Chỉ có với `ACTIVE` hoặc `TRIAL`. Các trạng thái khác thì là `null`.
- `warn = daysLeft <= warnDays`.
- Envelope không có trạng thái `EXPIRING_SOON` của web admin (6.2): khách còn hạn nhận `TRIAL` nếu `isTrial`, ngược lại `ACTIVE`; sắp hết hạn chỉ thể hiện qua `warn`.

### 8.2 Quản lý khóa

- `pnpm --filter api cli generate-keys` sinh cặp Ed25519, ghi khóa bí mật PEM ra đường dẫn `LICENSE_PRIVATE_KEY_PATH` (quyền 600, **không commit**), in khóa công khai (base64 raw 32 byte) để nhúng vào phần mềm.
- `kid` cho phép xoay khóa: phần mềm nhúng danh sách `{kid: publicKey}`. Server ký bằng khóa hiện hành `LICENSE_ACTIVE_KID`.
- Sinh sẵn cặp khóa dự phòng `k2` và nhúng khóa công khai `k2` vào phần mềm ngay từ bản đầu. Khóa bí mật `k1`, `k2` cất ngoại tuyến theo `docs/VAN-HANH.md`. Mất hoặc lộ `k1` thì chuyển `LICENSE_ACTIVE_KID=k2` mà không phải phát hành lại app.

### 8.3 Thuật toán license gate phía phần mềm (giả mã)

```text
const PUBLIC_KEYS = { "k1": "<base64 32 bytes>", "k2": "<khóa dự phòng, mục 8.2>" }

function verify(envelope, expectedNonce):
    key = PUBLIC_KEYS[envelope.kid] or fail
    ok = ed25519_verify(key, utf8(envelope.license), b64url_decode(envelope.sig)) or fail
    p = json(b64url_decode(envelope.license))
    p.nonce == expectedNonce or fail
    p.fingerprint == localFingerprintHash() or fail
    return p

function licenseGate():
    if no stored sessionToken: return showLogin()
    nonce = random16()
    try:
        res = POST /license/check {nonce}
    catch NetworkError:
        return offlineGate()
    if res.status == 401: clearLocal(); return showLogin(reason=res.error.code)
    if res.status == 403 and res.error.code == MUST_CHANGE_PASSWORD: return showForceChangePassword()   # UX 4.8
    p = verify(res.envelope, nonce)
    store.lastServerTime = max(store.lastServerTime, p.serverTime)
    store.lastServerTimeMonotonic = monotonicNow()
    store.envelope = res.envelope                      # lưu cả trạng thái từ chối để offline không vượt qua được
    return route(p)

function route(p):
    switch p.status:
        UPDATE_REQUIRED          -> showForceUpdate(p.update)
        ACTIVE, TRIAL            -> showAnnouncements(p); openMainApp(); if p.warn: showBanner(p.daysLeft, p.expiresAt)
                                    startHeartbeat(p.heartbeatSec)
        EXPIRED, PENDING_PAYMENT -> showExpiredScreen()      # gọi /renewal-info
        LOCKED, DELETED          -> showLockedScreen(p.status, p.reason)   # UX 4.5, ẩn khối thanh toán

function offlineGate():
    env = store.envelope or return showNoConnection()
    p = verify(env, env_payload_nonce)                 # nonce cũ đã lưu cùng envelope
    if p.status not in (ACTIVE, TRIAL): return route(p)
    now = systemClock()
    if now < store.lastServerTime - 5min: return showNoConnection("Phát hiện giờ hệ thống bất thường")
    elapsed = monotonicNow() - store.lastServerTimeMonotonic   # chỉ tin được trong cùng một lần chạy
    if sameProcessRun and abs((now - store.lastServerTime) - elapsed) > 5min: return showNoConnection(...)
    if now > p.offlineValidUntil: return showNoConnection("Cần kết nối mạng để xác minh bản quyền")
    openMainApp(offline=true, remaining=p.offlineValidUntil - now)
    retry online every 60s

heartbeat loop: giống licenseGate nhưng khi đang ở app chính:
    - envelope không hợp lệ hoặc trạng thái không phải ACTIVE/TRIAL -> khóa app chính ngay, route(p)
    - lỗi mạng -> tiếp tục nếu offlineGate() còn hợp lệ, ngược lại khóa
```

### 8.4 Dấu vân tay thiết bị (gợi ý theo nền tảng)

Gửi `fingerprint = sha256(appSalt + rawId)` dạng hex chữ thường (64 ký tự). Không gửi ID thô. Server lưu nguyên chuỗi này, không băm lại (mục 7.2).

| Nền tảng | rawId gợi ý | Lưu token an toàn |
|---|---|---|
| Windows (.NET / C++) | `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid` + serial ổ hệ thống | DPAPI (`ProtectedData`) |
| macOS | `IOPlatformUUID` | Keychain |
| Linux | `/etc/machine-id` | File quyền 600 hoặc Secret Service |
| Electron | `node-machine-id` | `safeStorage` |
| Android | `Settings.Secure.ANDROID_ID` | EncryptedSharedPreferences / Keystore |
| iOS | `identifierForVendor` (lưu vào Keychain để giữ qua lần cài lại) | Keychain |
| Web | UUID sinh lần đầu lưu `localStorage` (yếu, chấp nhận) | `localStorage` |

Đồng hồ đơn điệu: `Stopwatch` (.NET), `performance.now()` / `process.hrtime` (JS), `SystemClock.elapsedRealtime()` (Android), `ProcessInfo.systemUptime` (iOS / macOS).

### 8.5 Bảng mã trạng thái

Bảng duy nhất cho mọi mã của Client API (PRD mục 5.7 trỏ về đây; chép nguyên sang `client-sdk/PROTOCOL.md`; thông điệp đặt ở `packages/shared/messages.vi.ts`, khớp UX 4.2). Lỗi trả theo định dạng chung `{ error: { code, message, details } }`. Cột "Envelope ký" là "Có" thì envelope nằm ở `details.envelope` (với lỗi) hoặc `envelope` (với 200), và phần mềm phải xác minh như mục 8.3 trước khi tin `status` và `reason`.

| Mã | HTTP | Envelope ký | Thông điệp tiếng Việt / màn hình (UX) |
|---|---|---|---|
| `ACTIVE`, `TRIAL` | 200 | Có | Vào app chính; `warn` thì hiện banner (4.3) |
| `EXPIRED` | 200 | Có | Màn hình "Tài khoản đã hết hạn" (4.5) |
| `PENDING_PAYMENT` | 200 | Có | Màn hình "Tài khoản chưa được kích hoạt" (4.5) |
| `UPDATE_REQUIRED` | 200 | Có | Màn hình Bắt buộc cập nhật (4.6) |
| `LOCKED` | 200 (check, heartbeat) · 403 (login) | Có, kèm `reason` | "Tài khoản đã bị khóa: {lý do}. Liên hệ người bán." (4.2, 4.5) |
| `DELETED` | 200 (check, heartbeat) · 403 (login) | Có | "Tài khoản không còn tồn tại." (4.2, 4.5) |
| `DEVICE_LIMIT` | 403 (login) | Có; danh sách máy ở `details.devices` | "Tài khoản đang dùng trên tối đa {n} máy: {danh sách}. Liên hệ người bán để gỡ bớt máy." |
| `TRIAL_USED_ON_DEVICE` | 403 (login) | Có | "Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục." |
| `SESSION_ACTIVE_ELSEWHERE` | 409 (login, chính sách `REJECT_NEW`) | Không | "Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại." |
| `INVALID_CREDENTIALS` | 401 (login) | Không | "Sai tên đăng nhập hoặc mật khẩu." |
| `RATE_LIMITED` | 429 | Không | Login: "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút." |
| `SESSION_REVOKED` | 401 (mọi endpoint cần phiên) | Không | "Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại." |
| `DEVICE_REVOKED` | 401 (mọi endpoint cần phiên) | Không | "Máy này đã bị gỡ khỏi tài khoản. Đăng nhập lại hoặc liên hệ người bán." |
| `PASSWORD_RESET` | 401 (mọi endpoint cần phiên) | Không | "Mật khẩu đã được đặt lại. Đăng nhập bằng mật khẩu mới từ người bán." |
| `MUST_CHANGE_PASSWORD` | 403 (mọi endpoint cần phiên, trừ change-password và logout) | Không | Màn hình Đổi mật khẩu bắt buộc (4.8) |
| `INVALID_CURRENT_PASSWORD` | 400 (change-password) | Không | "Mật khẩu hiện tại không đúng." (4.8) |
| `VALIDATION_ERROR` | 400 (body hoặc header sai; change-password: thiếu `currentPassword` khi không bị buộc đổi, `newPassword` ngắn hoặc trùng mật khẩu đang dùng) | Không | Thông điệp của từng trường ở `details.fields[]` (4.8) |
| `CONFLICT` | 409 (change-password: mật khẩu vừa bị đổi bởi request khác) | Không | "Dữ liệu bị trùng hoặc đã thay đổi." Thử lại |
| `NOT_FOUND` | 404 (`GET /logo` khi chưa có logo) | Không | Màn hình đăng nhập không hiện logo (4.2) |

Envelope kèm lỗi đăng nhập có payload như mục 8.1 với `status` bằng mã lỗi, `sessionId`, `deviceId`, `offlineValidUntil` bằng `null`, `fingerprint` và `nonce` lấy từ request. Phần mềm không lưu envelope này.

## 9. Thông báo và tác vụ định kỳ

- `NotificationsCron` chạy `@Cron('0 * * * *')` và một lần sau khi khởi động:
  - **EXPIRING_SOON:** khách chưa xóa, chưa khóa, `now < expiresAt` và `daysLeft ≤ warnDays`, kể cả khách dùng thử (cùng điều kiện với 6.2). `dedupeKey = EXPIRING_SOON:{customerId}:{expiresAt ISO}`.
  - **EXPIRED:** khách chưa xóa, chưa khóa, `now - 7 ngày < expiresAt ≤ now` (`recentlyExpiredWhere(now)` ở `customers/customer-status.ts`, cron thêm `deletedAt: null`). `dedupeKey = EXPIRED:{customerId}:{expiresAt ISO}`.
  - **ORDER_PENDING_LONG:** đơn `PENDING` tạo hơn 3 ngày. Người nhận là người phụ trách hiện tại của khách (`customer.ownerId`) + mọi ADMIN đang hoạt động (gộp trùng), không phải người tạo đơn, vì sau khi chuyển người phụ trách thì người tạo không còn phạm vi với khách. `dedupeKey = ORDER_PENDING_LONG:{orderId}`.
  - Người nhận EXPIRING_SOON và EXPIRED: `owner` của khách + mọi ADMIN đang hoạt động (gộp trùng nếu owner là admin).
  - Ghi bằng `NotificationsService.create` (`createManyAndReturn({ skipDuplicates: true })`, trả đúng các bản ghi thật sự vừa chèn). Sau khi transaction commit, `NotificationsService.publish` đẩy `notification:new` cho từng bản ghi đó vào phòng `user:{recipientId}`.
- Dùng khóa `pg_try_advisory_lock` để cron không chạy chồng (an toàn khi sau này chạy nhiều instance). Bản cài đặt (Story 5.1) dùng `pg_try_advisory_xact_lock` (không gian khóa riêng "CRON") trong một transaction tương tác cho cả lượt chạy, vì khóa theo phiên trên pool của Prisma có thể bị khóa và nhả ở hai kết nối khác nhau, còn khóa giao dịch tự nhả khi commit / rollback.
- `GET /notifications/login-summary` trả số khách sắp hết hạn / vừa hết hạn trong phạm vi, để web hiện hộp thoại khi đăng nhập. "Vừa hết hạn" dùng cùng điều kiện với cron `EXPIRED` (`recentlyExpiredWhere(now)`: chưa khóa, `now - 7 ngày < expiresAt ≤ now`, tức hết hạn trong 7 ngày qua và chưa gia hạn; khách đã xóa bị loại qua phạm vi).
- Cron dọn dẹp hằng ngày: xóa `RefreshToken` và `PasswordResetToken` hết hạn. **Không** kết thúc `ClientSession` vì lâu không có heartbeat, để giữ "Ghi nhớ đăng nhập" (khách tắt app qua cuối tuần vẫn vào lại được). Phiên lâu không heartbeat chỉ được coi là "không online" trong thống kê, dựa trên `lastHeartbeatAt` (mục 10).

## 10. Thống kê (SQL tham chiếu)

```sql
-- Doanh thu theo ngày (giờ VN), lọc theo người được tính doanh số tùy chọn (6.3)
SELECT date_trunc('day', o."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS bucket,
       count(*) AS orders, sum(o."amountReceived") AS revenue, sum(o."discountAmount") AS discount,
       count(*) FILTER (WHERE o.type = 'NEW') AS new_customers,
       count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals
FROM "Order" o JOIN "Customer" c ON c.id = o."customerId"
WHERE o.status = 'COMPLETED' AND o."paidAt" >= $from AND o."paidAt" < $to
  AND ($staffId::uuid IS NULL OR o."creditedToId" = $staffId)
GROUP BY 1 ORDER BY 1;

-- Lịch hết hạn trong tháng
SELECT (c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day, count(*)
FROM "Customer" c
WHERE c."deletedAt" IS NULL AND c."expiresAt" >= $monthStart AND c."expiresAt" < $nextMonthStart
  AND ($staffId::uuid IS NULL OR c."ownerId" = $staffId)
GROUP BY 1;
```
- Doanh thu, doanh số và hoa hồng theo nhân viên (PRD FR-12, FR-100, FR-104, FR-106) nhóm theo `o."creditedToId"` (người được tính doanh số, chốt lúc xác nhận: nhân viên xác nhận, hoặc người tạo đơn khi Admin xác nhận thay), không theo `ownerId`. Nhân viên chỉ xem dòng của mình. Hoa hồng dùng `o."commissionRate"` đã chốt lúc xác nhận (đổi tỉ lệ của nhân viên không làm thay đổi các tháng cũ): tiền hoa hồng = Σ(`amountReceived` × `commissionRate`) / 100, tính bằng `numeric` trong SQL hoặc `Prisma.Decimal` (không dùng float), làm tròn xuống tới đồng.
- "Đang online" = phiên chưa kết thúc có `lastHeartbeatAt > now() - interval '10 minutes'`.
- Dashboard cache trong bộ nhớ 60 giây theo khóa `ADMIN:{staffId|all}` hoặc `STAFF:{user.id}`. Không bao giờ dùng chung một khóa cho mọi nhân viên.

## 11. Bảo mật

- Argon2id (`memoryCost` 19 MiB, `timeCost` 2) cho mọi mật khẩu.
- Admin login: sai 5 lần / 15 phút theo username + IP thì khóa tạm 15 phút. Số lần sai đếm theo khóa `username + IP` bằng bộ đếm trong bộ nhớ của api (`LoginAttemptsService`), chỉ đếm lần sai, đăng nhập đúng thì xóa, không lưu trên `AdminUser`, để người khác không khóa được tài khoản Admin từ IP bất kỳ. Không dùng storage của `@nestjs/throttler` cho bộ đếm này vì storage đó chỉ tăng được, không đọc hay xóa được bộ đếm. Client login giống vậy. Check và heartbeat 30 lần / phút / phiên. Mặc định 300 request / phút / IP.
- API chạy sau Caddy (mục 12): bật `app.set('trust proxy', 1)` và tracker của throttler dùng `req.ips[0]` (IP thật của client từ `X-Forwarded-For`), có test. Nếu không, mọi request mang IP của Caddy, cả hệ thống bị giới hạn chung 300 request / phút và khóa đăng nhập theo IP mất tác dụng.
- `helmet`, CORS chỉ cho `ADMIN_ORIGIN`, cookie refresh `Secure; HttpOnly; SameSite=Strict; Path=/api/admin/auth`.
- Refresh token xoay vòng có `familyId`: dùng lại token đã thu hồi thì thu hồi cả họ và buộc đăng nhập lại. Ngoại lệ: token vừa bị xoay trong vòng 10 giây (nhiều tab hoặc tải lại trang gọi refresh gần như cùng lúc) vẫn được chấp nhận và cấp token mới cùng họ, không bị coi là dùng lại. Có test.
- Nhân viên bị khóa: `JwtAdminGuard` kiểm tra `isActive` và `deletedAt` (cache 30 giây) để vô hiệu access token còn hạn. Tắt hoặc xóa nhân viên thì ngắt ngay mọi socket trong phòng `user:{id}`; gateway cũng kiểm tra `isActive` và `deletedAt` khi kết nối.
- Buộc đổi mật khẩu (FR-11): cờ `mustChangePassword` chặn ở `JwtAdminGuard` (sau kiểm tra `isActive` / `deletedAt`, trước `RolesGuard`), trả `403 MUST_CHANGE_PASSWORD`. Ngoại lệ duy nhất là route gắn `@AllowMustChangePassword()` (`/auth/me`, `/auth/change-password`); `/auth/refresh`, `/auth/logout` vốn công khai. Đổi mật khẩu (`POST /auth/change-password`) giữ họ refresh token của cookie trong request, thu hồi mọi họ khác của user trong cùng transaction có `lockUserTokens`, rồi `AdminUserCache.invalidate` để cờ có hiệu lực ngay.
- Upload: chỉ chấp nhận `image/jpeg|png|webp`, tối đa 5 MB, đổi tên bằng UUID, kiểm tra magic bytes, phục vụ qua endpoint có kiểm tra phạm vi. Logo công ty chỉ PNG / JPEG, tối đa 1 MB. Mọi upload multipart chịu thêm giới hạn chung `MULTIPART_LIMITS` (`common/validation/multipart.ts`, Story 7.2): tối đa 30 trường chữ, mỗi trường 100 KB, 32 phần, đúng 1 file; vượt thì 400, file quá cỡ 413.
- Body JSON và urlencoded tối đa 100 KB (vượt: 413 `PAYLOAD_TOO_LARGE`). Body parser của Nest tắt khi tạo app (`bodyParser: false`) và gắn lại ở `LoggingModule` (sau pino-http), nên request bị body parser từ chối (JSON hỏng, quá lớn) vẫn có `X-Request-Id` và dòng log (Story 7.2). Log request ghi IP client (`clientIp`) ở `req.remoteAddress`, không ghi cổng.
- Id ở path (`/:id`) kiểm bằng `entityIdSchema` của `packages/shared` (`parseUuid`), sai dạng trả 404 như id không tồn tại. Ngày `YYYY-MM-DD` và mốc ISO 8601 chỉ nhận năm từ 1000 (`MIN_YEAR`; năm 0000 / 0001 làm adapter-pg sinh năm âm, 500).
- Đăng nhập web admin giữ chỗ lượt (`LoginAttemptsService.begin` / `end`, Story 7.2): lượt đang kiểm mật khẩu tính như một lần sai khi xét khóa, nên đăng nhập sai song song không vượt 5 lượt trả 401. Refresh token của lần đăng nhập cấp trong transaction có `lockUserTokens`, đọc lại hash và trạng thái user: hash vừa đổi thì 401 `INVALID_CREDENTIALS`, vừa tắt / xóa thì 403.
- Quên mật khẩu (FR-04): chỉ STAFF đang hoạt động, có email nhận link; ADMIN dùng CLI `reset-admin-password` (Story 7.2). Mọi link đặt lại chưa dùng của user bị vô hiệu (`invalidateResetTokensIn`, trong transaction có `lockUserTokens`) khi user tự đổi mật khẩu, Admin reset mật khẩu, đổi email, tắt, xóa mềm nhân viên, và khi chạy CLI `reset-admin-password`.
- Mật khẩu SMTP: đã lưu mật khẩu mà đổi `host` hoặc `user` vẫn gửi `"••••"` thì 400 `VALIDATION_ERROR` ở `pass` (`SMTP_PASSWORD_REENTER_MESSAGE`, Story 7.2); chỉ đổi cổng hoặc email người gửi thì giữ mật khẩu cũ.
- CSP của trang admin đặt ở Caddy (`docker/Caddyfile`, chỉ nhánh phục vụ file admin): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, kèm `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, bỏ header `Server` và `Via`. API giữ CSP mặc định của `helmet()`. `style-src 'unsafe-inline'` vì Ant Design chèn thẻ `<style>`.
- `AuditService` (`common/audit`) là nơi che trường nhạy cảm trước khi ghi nhật ký: giá trị của các khóa `password`, `passwordHash`, `newPassword`, `currentPassword`, `tempPassword`, `token`, `tokenHash`, `accessToken`, `refreshToken`, `sessionToken`, `pass` (gồm `smtp.pass`), `privateKey` ở mọi độ sâu thành `'[REDACTED]'`, khóa giữ nguyên. CLI ghi nhật ký qua cùng hàm `buildAuditLogData`.
- Không có endpoint nào trả khóa bí mật Ed25519.

## 12. Triển khai

`docker-compose.yml` gồm: `postgres` (volume `pgdata`), `api` (volume `uploads`, `keys` chỉ đọc), `admin` (bản build tĩnh phục vụ bởi Caddy, Caddy reverse proxy `/api` và `/ws` sang `api`, tự cấp TLS Let's Encrypt), `backup` (cron 02:00 hằng ngày: `pg_dump` và nén volume `uploads` chứa ảnh biên lai, cùng giữ 14 bản). Khóa bí mật Ed25519 không nằm trong bản sao lưu tự động: cất ngoại tuyến theo quy trình trong `docs/VAN-HANH.md` (mục 8.2).

**Biến môi trường (`.env.example`):**
```
NODE_ENV=production
TZ=UTC
PORT=3000
LOG_LEVEL=info
DATABASE_URL=postgresql://license:***@postgres:5432/license
TEST_DATABASE_URL=postgresql://license:***@localhost:5433/license_test   # chỉ dùng cho e2e khi dev (service postgres-test), không đặt ở production
JWT_ACCESS_SECRET=***
JWT_ACCESS_TTL=15m
REFRESH_TTL_DAYS=7
ADMIN_ORIGIN=https://admin.example.com
LICENSE_PRIVATE_KEY_PATH=/run/keys/license_ed25519.pem
LICENSE_ACTIVE_KID=k1
# salt của dấu vân tay nằm ở phía app, server chỉ nhận hash (không có biến môi trường)
SETTINGS_ENC_KEY=***32-byte-base64***
UPLOAD_DIR=/data/uploads
CRON_ENABLED=true
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=***
SEED_ADMIN_EMAIL=
```
`SEED_ADMIN_EMAIL` tùy chọn: có thì ghi vào `email` của Admin đầu tiên. Từ Story 7.2 Admin không nhận link quên mật khẩu (FR-04: Admin dùng CLI `reset-admin-password`), email của Admin chỉ để liên hệ.

**Caddy (`docker/Caddyfile`, Story 7.2):** site `{$DOMAIN:localhost}`; `handle /api/*` và `handle /ws*` → `reverse_proxy {$API_UPSTREAM:api:3000}` (giữ nguyên đường dẫn); còn lại `root * /srv/admin`, `try_files {path} /index.html`, `file_server` với CSP và header bảo mật (mục 11). Biến `DOMAIN` (mặc định `localhost`; máy dev / test dùng `:80`; Story 7.3 đặt domain thật) và `API_UPSTREAM` (mặc định `api:3000`) là biến môi trường của container Caddy, không phải của api. Không khai báo `trusted_proxies`: Caddy thay `X-Forwarded-For` client gửi bằng IP client, api đặt `trust proxy` 1 nên Caddy phải là proxy duy nhất trước api (thêm CDN / proxy khác thì phải đổi cả hai). Cách chạy ở máy dev và lệnh kiểm tra `pnpm check:caddy` (Docker, DB `postgres-test`): `docker/README.md`.

`JWT_ACCESS_SECRET` bắt buộc, ít nhất 32 ký tự. Giá trị trong `.env.example` chỉ dùng khi dev: khi `NODE_ENV=production`, api từ chối giá trị mẫu này và dừng. `JWT_ACCESS_TTL` là số nguyên dương kèm đơn vị `s`, `m`, `h`, `d` (mặc định `15m`). `REFRESH_TTL_DAYS` là số nguyên 1–365 (mặc định 7).

`SETTINGS_ENC_KEY` bắt buộc: đúng 32 byte mã hóa base64 chuẩn (44 ký tự, khớp `^[A-Za-z0-9+/]{43}=$`). Giá trị trong `.env.example` chỉ dùng khi dev: khi `NODE_ENV=production`, api từ chối giá trị mẫu này và dừng (thông điệp không in khóa). Sinh khóa: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Đổi khóa thì mật khẩu SMTP đã lưu không giải mã được nữa, phải nhập lại. `UPLOAD_DIR` bắt buộc: thư mục của `FileStorage` bản local; đường dẫn tương đối tính từ thư mục chạy api (khi dev là `apps/api`, `.env.example` đặt `./uploads`), api đổi sang đường dẫn tuyệt đối khi khởi động.

`LICENSE_PRIVATE_KEY_PATH` bắt buộc: file PEM PKCS#8 khóa bí mật Ed25519 ký envelope license (mục 8.1, 8.2). Đường dẫn tương đối tính từ thư mục chạy api (khi dev là `apps/api`, `.env.example` đặt `./keys/license_ed25519.pem`; `keys/` và `*.pem` đã có trong `.gitignore`). Thiếu biến, không có file, không đọc được file hoặc file không phải khóa bí mật Ed25519 thì api dừng ngay khi khởi động, trước khi tạo Nest và lắng nghe cổng; thông điệp nêu tên biến và đường dẫn, không bao giờ in nội dung file hay khóa. `pnpm dev` (`scripts/ensure-env.mjs`) tự sinh khóa dev ở đường dẫn này khi chưa có file. `LICENSE_ACTIVE_KID` tùy chọn, mặc định `k1`: `kid` của khóa đang ký, 1–32 ký tự `[A-Za-z0-9_-]`; xoay khóa thì đổi sang `k2` và trỏ `LICENSE_PRIVATE_KEY_PATH` tới file khóa `k2`.

`CRON_ENABLED` tùy chọn, chỉ nhận `true` hoặc `false`, mặc định `true`: bật tác vụ định kỳ (mục 9: thông báo mỗi giờ và một lượt khi khởi động, dọn token hết hạn 03:00 giờ VN). E2E đặt `false` (`test/setup/global-setup.ts`) để kết quả xác định; test gọi thẳng lượt chạy, test cần cron bật dùng `createTestApp({ cronEnabled: true })`.

api validate env bằng schema Zod trong `src/config/env.ts`; story dùng biến mới thì thêm vào schema đó.

Lệnh vận hành: `pnpm --filter api prisma migrate deploy` (tự chạy khi container khởi động), `pnpm --filter api cli seed-admin`, `pnpm --filter api cli reset-admin-password <username>`, `pnpm --filter api cli generate-keys [--kid <kid>] [--out <đường dẫn>]`. `generate-keys` sinh cặp Ed25519, ghi khóa bí mật PEM PKCS#8 (quyền 600) ra `--out` (mặc định `LICENSE_PRIVATE_KEY_PATH`, tương đối tính từ thư mục chạy) và in `kid` (mặc định `LICENSE_ACTIVE_KID`, rồi `k1`) cùng khóa công khai base64 32 byte thô; không ghi đè file đã có, không cần DB (chạy được khi chưa có `DATABASE_URL`), không in khóa bí mật. `cli` chạy bản build (`dist/cli/main.js`, cần `pnpm build` trước) và nạp `.env` ở gốc repo nếu có.

## 13. Chiến lược kiểm thử

| Lớp | Công cụ | Bắt buộc |
|---|---|---|
| Unit (domain) | Jest | `computeNewExpiry`, `daysLeft`, `customerStatus`, tính giảm giá, sinh mã chuyển khoản, VietQR CRC, `toVietnameseWords`, ký và xác minh envelope, chống trùng thông báo |
| Integration / e2e API | Jest + Supertest + PostgreSQL thật (docker compose `postgres-test`), chạy tuần tự `--runInBand` vì các file dùng chung một DB | Luồng login → check → heartbeat. Giới hạn máy. Một phiên (KICK_OLD và REJECT_NEW). Khóa tài khoản thì phiên bị chặn. Xác nhận đơn đồng thời (2 request song song chỉ 1 thành công). Void. **Ma trận phạm vi nhân viên** |
| Admin UI | Vitest + Testing Library | Các component tiền / ngày / trạng thái, RenewModal hiện đúng hạn trước → sau, RequireRole |
| Thủ công | – | Quét VietQR bằng app ngân hàng thật. In phiếu thu tiếng Việt. Thử offline và chỉnh giờ trên client tham chiếu |

## 14. Mã mẫu client tham chiếu

`client-sdk/reference-ts/` là thư viện TypeScript nhỏ (chạy được trên Node / Electron) hiện thực đúng mục 8: `LicenseClient` với `login()`, `gate()`, `startHeartbeat()`, `getAccount()`, `getRenewalInfo()`, `logout()`, kèm bộ test giả lập server. Đội phần mềm port sang ngôn ngữ thật của mình khi đã chốt nền tảng (PRD mục 8, câu hỏi 1).
