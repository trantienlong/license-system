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

> Agent dev: dùng **bản ổn định mới nhất** tại thời điểm cài đặt và chốt phiên bản trong `package.json`. Kiểm tra changelog nếu API khác với tài liệu này.

**Backend (`apps/api`):** Node.js LTS hiện hành, NestJS, Prisma, PostgreSQL 16 trở lên, `nestjs-zod`, `argon2`, `@nestjs/jwt`, `@nestjs/throttler`, `@nestjs/schedule`, `@nestjs/websockets` + `@nestjs/platform-socket.io`, `luxon`, `exceljs`, `pdfmake` (nhúng font có tiếng Việt, ví dụ Roboto hoặc Be Vietnam Pro), `qrcode`, `multer`, `helmet`, `cookie-parser`, `nestjs-pino`. Test: Jest + Supertest.

**Admin (`apps/admin`):** React, Vite, TypeScript, React Router, TanStack Query, axios, Ant Design (ConfigProvider `vi_VN`), dayjs (plugin `utc`, `timezone`), Recharts, `socket.io-client`, zustand (lưu thông tin người dùng đang đăng nhập). Test: Vitest + Testing Library.

**Shared (`packages/shared`):** enum, mã trạng thái license, schema Zod, type DTO, thông điệp lỗi tiếng Việt, hàm định dạng tiền.

## 4. Cấu trúc thư mục

```
license-system/
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── config/                  # đọc & validate env bằng zod
│   │   │   ├── prisma/                  # PrismaService
│   │   │   ├── common/
│   │   │   │   ├── auth/                # JwtAdminGuard, RolesGuard, @Roles, @CurrentUser, ClientSessionGuard
│   │   │   │   ├── scope/               # CustomerScopeService (phạm vi dữ liệu)
│   │   │   │   ├── time/                # vnTime.ts: computeNewExpiry, daysLeft, vnDate
│   │   │   │   ├── money/               # toVietnameseWords, formatVnd
│   │   │   │   ├── audit/               # AuditService + @Audit interceptor
│   │   │   │   ├── filters/             # chuẩn hóa lỗi
│   │   │   │   └── pagination/
│   │   │   ├── modules/
│   │   │   │   ├── admin-auth/          # login, refresh, logout, change/forgot/reset password
│   │   │   │   ├── staff/
│   │   │   │   ├── customers/           # CRUD, lock, reset pw, transfer owner, set expiry, devices, sessions
│   │   │   │   ├── plans/
│   │   │   │   ├── discounts/
│   │   │   │   ├── orders/              # quote, create, confirm, cancel, void
│   │   │   │   ├── vietqr/              # build payload + PNG, danh sách ngân hàng (BIN)
│   │   │   │   ├── receipts/            # PDF phiếu thu
│   │   │   │   ├── files/               # FileStorage (local / S3)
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
│   ├── enums.ts, license-status.ts, messages.vi.ts, schemas/*.ts, money.ts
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
  provider = "prisma-client"
  output   = "../src/generated/prisma"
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
  ACCOUNT_LOCKED
  ACCOUNT_DELETED
  PASSWORD_RESET
}

model AdminUser {
  id                 String    @id @default(uuid()) @db.Uuid
  username           String    @unique            // lưu chữ thường
  passwordHash       String
  fullName           String
  phone              String?
  zalo               String?
  email              String?
  role               AdminRole
  isActive           Boolean   @default(true)
  commissionRate     Decimal   @default(0) @db.Decimal(5, 2)   // %
  mustChangePassword Boolean   @default(false)
  failedLoginCount   Int       @default(0)
  lockedUntil        DateTime?
  createdById        String?   @db.Uuid
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt
  deletedAt          DateTime?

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
  expiresAt    DateTime
  revokedAt    DateTime?
  createdAt    DateTime  @default(now())
  ip           String?
  userAgent    String?
  adminUser    AdminUser @relation(fields: [adminUserId], references: [id])
}

model PasswordResetToken {
  id          String    @id @default(uuid()) @db.Uuid
  adminUserId String    @db.Uuid
  tokenHash   String    @unique
  expiresAt   DateTime
  usedAt      DateTime?
  createdAt   DateTime  @default(now())
}

model Customer {
  id                 String    @id @default(uuid()) @db.Uuid
  code               String    @unique              // KH000123 (sinh từ sequence customer_code_seq)
  username           String    @unique              // chữ thường
  passwordHash       String
  fullName           String
  phone              String?
  email              String?
  note               String?
  maxDevices         Int       @default(1)
  expiresAt          DateTime?                      // null = chưa kích hoạt
  firstActivatedAt   DateTime?
  isTrial            Boolean   @default(false)
  currentPlanId      String?   @db.Uuid
  locked             Boolean   @default(false)
  lockedReason       String?
  lockedAt           DateTime?
  mustChangePassword Boolean   @default(false)
  createdById        String    @db.Uuid
  ownerId            String    @db.Uuid
  lastLoginAt        DateTime?
  lastSeenAt         DateTime?
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt
  deletedAt          DateTime?

  createdBy  AdminUser @relation("CustomerCreatedBy", fields: [createdById], references: [id])
  owner      AdminUser @relation("CustomerOwner", fields: [ownerId], references: [id])
  plan       Plan?     @relation(fields: [currentPlanId], references: [id])
  orders     Order[]
  devices    Device[]
  sessions   ClientSession[]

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
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt
  deletedAt        DateTime?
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
  paidAt           DateTime?
  receiptImageKey  String?
  receiptNo        String?        @unique             // PT-202612-0001
  status           OrderStatus    @default(PENDING)
  prevExpiresAt    DateTime?
  newExpiresAt     DateTime?
  note             String?
  createdById      String         @db.Uuid            // người bán (tính hoa hồng)
  confirmedById    String?        @db.Uuid
  cancelledById    String?        @db.Uuid
  cancelledAt      DateTime?
  voidedById       String?        @db.Uuid
  voidedAt         DateTime?
  voidReason       String?
  createdAt        DateTime       @default(now())
  updatedAt        DateTime       @updatedAt

  customer     Customer      @relation(fields: [customerId], references: [id])
  plan         Plan?         @relation(fields: [planId], references: [id])
  discountCode DiscountCode? @relation(fields: [discountCodeId], references: [id])

  @@index([customerId, createdAt])
  @@index([status, paidAt])
  @@index([createdById, paidAt])
}

model DiscountCode {
  id        String       @id @default(uuid()) @db.Uuid
  code      String       @unique                     // chữ hoa
  type      DiscountType
  value     Int                                      // % (1–100) hoặc VND
  startsAt  DateTime?
  endsAt    DateTime?
  maxUses   Int?
  usedCount Int          @default(0)
  planIds   String[]     @db.Uuid                    // rỗng = mọi gói
  isActive  Boolean      @default(true)
  createdAt DateTime     @default(now())
  updatedAt DateTime     @updatedAt
  deletedAt DateTime?
  orders    Order[]
}

model Device {
  id              String    @id @default(uuid()) @db.Uuid
  customerId      String    @db.Uuid
  fingerprintHash String
  name            String
  os              String?
  appVersion      String?
  firstSeenAt     DateTime  @default(now())
  lastSeenAt      DateTime  @default(now())
  revokedAt       DateTime?
  revokedById     String?   @db.Uuid
  customer        Customer  @relation(fields: [customerId], references: [id])
  sessions        ClientSession[]
  @@unique([customerId, fingerprintHash])
}

model TrialDeviceUsage {
  fingerprintHash String   @id
  customerId      String   @db.Uuid
  firstUsedAt     DateTime @default(now())
}

model ClientSession {
  id              String            @id @default(uuid()) @db.Uuid
  customerId      String            @db.Uuid
  deviceId        String            @db.Uuid
  tokenHash       String            @unique          // sha256(token)
  startedAt       DateTime          @default(now())
  lastHeartbeatAt DateTime          @default(now())
  endedAt         DateTime?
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
  createdAt         DateTime    @default(now())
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
  readAt      DateTime?
  createdAt   DateTime         @default(now())
  recipient   AdminUser        @relation(fields: [recipientId], references: [id])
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
  startsAt    DateTime           @default(now())
  endsAt      DateTime?
  isActive    Boolean            @default(true)
  createdAt   DateTime           @default(now())
  updatedAt   DateTime           @updatedAt
  deletedAt   DateTime?
}

model AppVersion {
  id           String   @id @default(uuid()) @db.Uuid
  version      String   @unique                       // semver
  releasedAt   DateTime @default(now())
  downloadUrl  String
  releaseNotes String?
  createdAt    DateTime @default(now())
}

model Setting {
  key         String   @id
  value       Json
  updatedAt   DateTime @updatedAt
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
  createdAt  DateTime  @default(now())
  @@index([createdAt])
  @@index([entityType, entityId])
  @@index([customerId, createdAt])
  @@index([actorId, createdAt])
}

model Counter {                                         // số phiếu thu theo tháng: key = "receipt:202612"
  key   String @id
  value Int    @default(0)
}
```

Schema trên đã được kiểm tra hợp lệ bằng trình validate của Prisma 7. Nếu dùng Prisma 6 thì đổi generator về `prisma-client-js` và thêm `url = env("DATABASE_URL")` vào `datasource`.

Migration bổ sung bằng SQL thuần: `CREATE SEQUENCE customer_code_seq;` (mã khách = `'KH' || lpad(nextval, 6, '0')`).

**Khóa Setting** (giá trị mặc định nằm trong `settings/defaults.ts`): `company` {name, address, phone, zalo, logoKey}, `bank` {bin, bankName, accountNo, accountName}, `license` {warnDays: 2, trialDays: 3, offlineGraceHours: 24, heartbeatIntervalMinutes: 5, sessionPolicy: "KICK_OLD", defaultMaxDevices: 1, requireReceiptImage: false, transferCodePrefix: "LIC"}, `app` {latestVersion, minSupportedVersion}, `smtp` {host, port, user, pass, from} (mật khẩu SMTP mã hóa bằng `SETTINGS_ENC_KEY`).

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
  if (c.isTrial) return 'TRIAL';
  return daysLeft(c.expiresAt, now) <= warnDays ? 'EXPIRING_SOON' : 'ACTIVE';
}
```
Lọc theo trạng thái trong danh sách dùng điều kiện SQL tương đương (`expires_at <= now()`, ...), không lọc trong bộ nhớ.

### 6.3 Phạm vi dữ liệu (`common/scope/customer-scope.service.ts`)

```ts
customerWhere(user: AuthUser, extra: Prisma.CustomerWhereInput = {}): Prisma.CustomerWhereInput {
  return { deletedAt: null, ...(user.role === 'STAFF' ? { ownerId: user.id } : {}), ...extra };
}
orderWhere(user)  → { customer: this.customerWhere(user) }
async findCustomerOrThrow(user, id) → findFirst({ where: customerWhere(user, { id }) }) ?? throw NotFound
```
- **Mọi** service đụng tới khách, đơn, thiết bị, phiên, đăng nhập, sử dụng, thống kê, thông báo app đều phải đi qua `CustomerScopeService`. Ngoài phạm vi thì trả **404** (không trả 403, để không lộ dữ liệu có tồn tại).
- Thống kê SQL thô: thêm `AND c.owner_id = $staffId` khi là STAFF. Admin lọc theo nhân viên cũng dùng tham số này.
- Có e2e test "nhân viên B không đọc / sửa / gia hạn / xuất được khách của nhân viên A" cho từng nhóm endpoint.

### 6.4 Báo giá và xác nhận đơn (`orders/orders.service.ts`)

`quote(input)` → `{ listPrice, discountAmount, amountDue, prevExpiresAt, newExpiresAt }` (giao diện gọi để hiện trước).

`confirm(orderId, payload, user)` chạy trong `prisma.$transaction` (isolation `ReadCommitted`):
1. `SELECT … FROM "Order" WHERE id = $1 FOR UPDATE`. Đơn phải là `PENDING` và nằm trong phạm vi của `user`.
2. `SELECT … FROM "Customer" WHERE id = $2 FOR UPDATE`.
3. Nếu `requireReceiptImage` thì bắt buộc có file.
4. Kiểm tra lại mã giảm giá (còn hiệu lực, còn lượt): `UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1 WHERE id = $ AND ("maxUses" IS NULL OR "usedCount" < "maxUses")`. Ảnh hưởng 0 dòng thì lỗi `DISCOUNT_EXHAUSTED`.
5. `newExpiresAt = computeNewExpiry(customer.expiresAt, now, durationValue, durationUnit)`.
6. Cập nhật khách: `expiresAt`, `firstActivatedAt ??= now`, `isTrial = false`, `currentPlanId`, `maxDevices = plan.maxDevices` (nếu có gói).
7. Cấp `receiptNo` bằng `Counter` (`UPDATE … SET value = value + 1 RETURNING value`, khóa `receipt:YYYYMM`).
8. Cập nhật đơn: `COMPLETED`, `amountReceived`, `paidAt`, `paymentMethod`, `receiptImageKey`, `prevExpiresAt`, `newExpiresAt`, `confirmedById`.
9. Ghi audit `ORDER_CONFIRM`. Nếu `user` là STAFF thì tạo thông báo `ORDER_COMPLETED_BY_STAFF` cho mọi Admin.

`void(orderId, reason)` (Admin): đơn phải `COMPLETED` **và** là đơn hoàn tất mới nhất của khách (`newExpiresAt` bằng `customer.expiresAt`). Đặt `customer.expiresAt = prevExpiresAt`, đơn thành `VOIDED`, giảm `usedCount` của mã giảm giá, ghi audit.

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

## 7. API

Tiền tố: `/api/admin` (JWT admin) và `/api/client` (token phiên phần mềm). Lỗi chuẩn hóa:
```json
{ "error": { "code": "DISCOUNT_EXHAUSTED", "message": "Mã giảm giá đã hết lượt", "details": {} } }
```
Phân trang: `?page=1&pageSize=20&sort=expiresAt:asc` → `{ items, total, page, pageSize }`. Mọi endpoint danh sách hoặc thống kê hỗ trợ `?format=xlsx` để tải Excel với cùng bộ lọc (giới hạn 50.000 dòng, ghi theo stream).

### 7.1 Admin API

| Nhóm | Endpoint | Quyền |
|---|---|---|
| Auth | `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` · `POST /auth/forgot-password` · `POST /auth/reset-password` | Công khai / đã đăng nhập |
| Nhân viên | `GET/POST /staff` · `GET/PATCH/DELETE /staff/:id` · `POST /staff/:id/reset-password` | ADMIN |
| Khách | `GET/POST /customers` · `GET/PATCH/DELETE /customers/:id` | ADMIN, STAFF (phạm vi) |
| | `POST /customers/:id/lock` · `/unlock` · `/reset-password` | ADMIN, STAFF (phạm vi) |
| | `POST /customers/:id/set-expiry` {expiresAt, reason} | ADMIN |
| | `POST /customers/transfer-owner` {customerIds[], toStaffId} | ADMIN |
| | `GET /customers/:id/devices` · `DELETE /customers/:id/devices/:deviceId` | ADMIN, STAFF (phạm vi) |
| | `GET /customers/:id/sessions` · `DELETE /customers/:id/sessions/:sessionId` | ADMIN, STAFF (phạm vi) |
| | `GET /customers/:id/logins` · `/usage?days=30` · `/audit` · `/orders` | ADMIN, STAFF (phạm vi) |
| Đơn | `POST /orders/quote` · `GET/POST /orders` · `GET /orders/:id` | ADMIN, STAFF (phạm vi) |
| | `GET /orders/:id/qr.png` · `POST /orders/:id/confirm` (multipart) · `POST /orders/:id/cancel` | ADMIN, STAFF (phạm vi) |
| | `POST /orders/:id/void` {reason} | ADMIN |
| | `GET /orders/:id/receipt.pdf` · `GET /orders/:id/receipt-image` | ADMIN, STAFF (phạm vi) |
| Gói | `GET /plans` (mọi người) · `POST/PATCH/DELETE /plans/:id` · `POST /plans/reorder` | ADMIN để sửa |
| Giảm giá | `POST /discount-codes/validate` {code, planId, listPrice} | ADMIN, STAFF |
| | CRUD `/discount-codes` | ADMIN |
| Thống kê | `GET /stats/dashboard` · `/stats/revenue?from&to&groupBy=day\|month\|year&planId&staffId` · `/stats/usage` · `/stats/logins` · `/stats/accounts` · `/stats/expiry-calendar?month=2026-12` · `/stats/expiring?range=today\|2d\|7d\|30d\|expired` · `/stats/commission` | ADMIN, STAFF (phạm vi; `staffId` bị bỏ qua với STAFF) |
| Thông báo web | `GET /notifications` · `GET /notifications/unread-count` · `GET /notifications/login-summary` · `POST /notifications/:id/read` · `POST /notifications/read-all` | Đã đăng nhập (của chính mình) |
| Thông báo app | CRUD `/announcements` | ADMIN (mọi đối tượng), STAFF (chỉ `OWNER` của mình) |
| Phiên bản | CRUD `/app-versions` · `PUT /settings/app` | ADMIN |
| Nhật ký | `GET /audit-logs` | ADMIN |
| Thùng rác | `GET /trash?type=customer\|staff\|plan\|discount\|announcement` · `POST /trash/:type/:id/restore` · `DELETE /trash/:type/:id` | Khôi phục: ADMIN, STAFF (khách của mình) · Xóa vĩnh viễn: ADMIN |
| Cấu hình | `GET/PUT /settings/:group` · `GET /settings/public-key` · `GET /banks` · `POST /settings/smtp/test` | ADMIN (`GET /settings/public` cho mọi người đã đăng nhập: company, warnDays) |

**WebSocket** `/ws` (Socket.IO). Client gửi access token trong `auth.token` khi kết nối. Server cho socket vào phòng `user:{id}`. Sự kiện: `notification:new` {notification}, `notification:count` {unread}. Khi access token hết hạn, client làm mới token rồi kết nối lại.

### 7.2 Client API (phần mềm của khách)

Mọi request gửi header `X-App-Version`, `X-Device-Fingerprint` (đã băm), và `Authorization: Bearer <sessionToken>` (trừ login và meta).

| Endpoint | Body | Trả về |
|---|---|---|
| `GET /meta` | – | `{ supportPhone, supportZalo, companyName }` (công khai) |
| `POST /auth/login` | `{ username, password, fingerprint, deviceName, os, appVersion, nonce }` | `200 { sessionToken, mustChangePassword, envelope }` · `401 INVALID_CREDENTIALS` · `429 RATE_LIMITED` · `403 { code, envelope? }` |
| `POST /auth/logout` | – | `204` |
| `POST /auth/change-password` | `{ currentPassword?, newPassword }` | `204` |
| `POST /license/check` | `{ nonce }` | `200 { envelope }` (mọi trạng thái, kể cả EXPIRED) · `401 SESSION_REVOKED / DEVICE_REVOKED` |
| `POST /license/heartbeat` | `{ nonce }` | giống check, đồng thời cộng thời gian sử dụng |
| `GET /account` | – | thông tin FR-69 |
| `GET /renewal-info` | – | `{ plans[], bank{bankName, accountNo, accountName}, transferContent: "GH KH000123", defaultPlanId, qrPngBase64, qrPayload, support{name, phone, zalo} }` |

### 7.3 Luồng xử lý `POST /auth/login`

1. Kiểm tra rate limit (username + IP). Tìm khách theo username (chữ thường). Không thấy hoặc sai mật khẩu → `INVALID_CREDENTIALS`, ghi `LoginEvent` FAILED.
2. `deletedAt` → `DELETED`. `locked` → `LOCKED` (kèm lý do).
3. Tìm thiết bị `(customerId, fingerprintHash)`:
   - Có nhưng `revokedAt` → tạo lại (bỏ thu hồi) **chỉ khi** còn suất. Không thì `DEVICE_LIMIT`.
   - Chưa có: đếm thiết bị chưa thu hồi, nếu ≥ `maxDevices` → `DEVICE_LIMIT` (trả `devices: [{name, lastSeenAt}]`).
4. Nếu khách `isTrial`: `TrialDeviceUsage[fingerprint]` đã thuộc khách khác → `TRIAL_USED_ON_DEVICE`. Chưa có thì ghi lại.
5. Chính sách phiên: `KICK_OLD` → kết thúc mọi phiên đang mở (`KICKED_BY_NEW_LOGIN`). `REJECT_NEW` → nếu có phiên mở có heartbeat trong `2 × interval` thì trả `SESSION_ACTIVE_ELSEWHERE`.
6. Tạo `ClientSession` (token = 32 byte ngẫu nhiên, base64url, lưu `sha256`). Cập nhật `lastLoginAt`. `UsageDaily.sessions += 1`. Ghi `LoginEvent` SUCCESS.
7. Trả `sessionToken` và `envelope` (có thể mang trạng thái EXPIRED hoặc PENDING_PAYMENT: đăng nhập vẫn thành công nhưng app sẽ hiện màn hình hết hạn).

### 7.4 Luồng `check` / `heartbeat`

`ClientSessionGuard`: băm token, tìm phiên. `endedAt != null` → `401 { code: SESSION_REVOKED | DEVICE_REVOKED | ACCOUNT_LOCKED, reason }`. Thiết bị bị thu hồi → `DEVICE_REVOKED`. Fingerprint trong header khác với thiết bị của phiên → `401 SESSION_REVOKED`.

Service: tải khách → tính trạng thái → xây payload → ký → trả về. Heartbeat thêm: `delta = min(now - lastHeartbeatAt, 2 × interval)`, upsert `UsageDaily(customerId, vnDate(now)).minutes += round(delta / 60s)`, cập nhật `lastHeartbeatAt`, `customer.lastSeenAt`.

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
- `status` ∈ `ACTIVE | TRIAL | EXPIRED | PENDING_PAYMENT | LOCKED | UPDATE_REQUIRED`. Thứ tự ưu tiên: `LOCKED` > `EXPIRED` / `PENDING_PAYMENT` > `UPDATE_REQUIRED` (khi `appVersion < min`) > `TRIAL` / `ACTIVE`. Như vậy khách hết hạn luôn thấy màn hình gia hạn trước.
- `offlineValidUntil = min(serverTime + offlineGraceHours, expiresAt)`. Chỉ có với `ACTIVE` hoặc `TRIAL`. Các trạng thái khác thì là `null`.
- `warn = daysLeft <= warnDays`.

### 8.2 Quản lý khóa

- `pnpm --filter api cli generate-keys` sinh cặp Ed25519, ghi khóa bí mật PEM ra đường dẫn `LICENSE_PRIVATE_KEY_PATH` (quyền 600, **không commit**), in khóa công khai (base64 raw 32 byte) để nhúng vào phần mềm.
- `kid` cho phép xoay khóa: phần mềm nhúng danh sách `{kid: publicKey}`. Server ký bằng khóa hiện hành `LICENSE_ACTIVE_KID`.

### 8.3 Thuật toán license gate phía phần mềm (giả mã)

```text
const PUBLIC_KEYS = { "k1": "<base64 32 bytes>" }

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
    if res.status == 401: clearLocal(); return showLogin(reason=res.code)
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
        LOCKED                   -> showLockedScreen(p.reason)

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

Gửi `fingerprint = sha256(appSalt + rawId)` dạng hex. Không gửi ID thô.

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

## 9. Thông báo và tác vụ định kỳ

- `NotificationsCron` chạy `@Cron('0 * * * *')` và một lần sau khi khởi động:
  - **EXPIRING_SOON:** khách chưa xóa, chưa khóa, `now < expiresAt` và `daysLeft ≤ warnDays`. `dedupeKey = EXPIRING_SOON:{customerId}:{expiresAt ISO}`.
  - **EXPIRED:** `now - 7 ngày < expiresAt ≤ now`. `dedupeKey = EXPIRED:{customerId}:{expiresAt ISO}`.
  - **ORDER_PENDING_LONG:** đơn `PENDING` tạo hơn 3 ngày. Người nhận là người tạo đơn. `dedupeKey = ORDER_PENDING_LONG:{orderId}`.
  - Người nhận EXPIRING_SOON và EXPIRED: `owner` của khách + mọi ADMIN đang hoạt động (gộp trùng nếu owner là admin).
  - Ghi bằng `createMany({ skipDuplicates: true })`. Với các bản ghi thật sự mới tạo, đẩy `notification:new` vào phòng `user:{recipientId}`.
- Dùng khóa `pg_try_advisory_lock` để cron không chạy chồng (an toàn khi sau này chạy nhiều instance).
- `GET /notifications/login-summary` trả số khách sắp hết hạn / vừa hết hạn trong phạm vi, để web hiện hộp thoại khi đăng nhập.
- Cron dọn dẹp hằng ngày: xóa `RefreshToken` và `PasswordResetToken` hết hạn. Đóng `ClientSession` không có heartbeat quá 24 giờ.

## 10. Thống kê (SQL tham chiếu)

```sql
-- Doanh thu theo ngày (giờ VN), phạm vi nhân viên tùy chọn
SELECT date_trunc('day', o."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh') AS bucket,
       count(*) AS orders, sum(o."amountReceived") AS revenue, sum(o."discountAmount") AS discount,
       count(*) FILTER (WHERE o.type = 'NEW') AS new_customers,
       count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals
FROM "Order" o JOIN "Customer" c ON c.id = o."customerId"
WHERE o.status = 'COMPLETED' AND o."paidAt" >= $from AND o."paidAt" < $to
  AND ($staffId::uuid IS NULL OR c."ownerId" = $staffId)
GROUP BY 1 ORDER BY 1;

-- Lịch hết hạn trong tháng
SELECT (c."expiresAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day, count(*)
FROM "Customer" c
WHERE c."deletedAt" IS NULL AND c."expiresAt" >= $monthStart AND c."expiresAt" < $nextMonthStart
  AND ($staffId::uuid IS NULL OR c."ownerId" = $staffId)
GROUP BY 1;
```
- Doanh số và hoa hồng nhóm theo `o."createdById"` (người bán), không theo `ownerId`. Nhân viên chỉ xem dòng của mình.
- "Đang online" = phiên chưa kết thúc có `lastHeartbeatAt > now() - interval '10 minutes'`.
- Dashboard cache trong bộ nhớ 60 giây theo khóa (role, staffId).

## 11. Bảo mật

- Argon2id (`memoryCost` 19 MiB, `timeCost` 2) cho mọi mật khẩu.
- `@nestjs/throttler`: admin login 5 lần / 15 phút theo username + IP (kèm `failedLoginCount` / `lockedUntil`). Client login giống vậy. Check và heartbeat 30 lần / phút / phiên. Mặc định 300 request / phút / IP.
- `helmet`, CORS chỉ cho `ADMIN_ORIGIN`, cookie refresh `Secure; HttpOnly; SameSite=Strict; Path=/api/admin/auth`.
- Refresh token xoay vòng có `familyId`: dùng lại token đã thu hồi thì thu hồi cả họ và buộc đăng nhập lại.
- Nhân viên bị khóa: `JwtAdminGuard` kiểm tra `isActive` và `deletedAt` (cache 30 giây) để vô hiệu access token còn hạn.
- Upload: chỉ chấp nhận `image/jpeg|png|webp`, tối đa 5 MB, đổi tên bằng UUID, kiểm tra magic bytes, phục vụ qua endpoint có kiểm tra phạm vi.
- Audit interceptor tự loại bỏ các trường `password`, `passwordHash`, `token`, `smtp.pass`.
- Không có endpoint nào trả khóa bí mật Ed25519.

## 12. Triển khai

`docker-compose.yml` gồm: `postgres` (volume `pgdata`), `api` (volume `uploads`, `keys` chỉ đọc), `admin` (bản build tĩnh phục vụ bởi Caddy, Caddy reverse proxy `/api` và `/ws` sang `api`, tự cấp TLS Let's Encrypt), `backup` (cron `pg_dump` 02:00 hằng ngày, giữ 14 bản).

**Biến môi trường (`.env.example`):**
```
NODE_ENV=production
TZ=UTC
DATABASE_URL=postgresql://license:***@postgres:5432/license
JWT_ACCESS_SECRET=***
JWT_ACCESS_TTL=15m
REFRESH_TTL_DAYS=7
ADMIN_ORIGIN=https://admin.example.com
LICENSE_PRIVATE_KEY_PATH=/run/keys/license_ed25519.pem
LICENSE_ACTIVE_KID=k1
FINGERPRINT_SALT_NOTE=salt nằm ở phía app, server chỉ nhận hash
SETTINGS_ENC_KEY=***32-byte-base64***
UPLOAD_DIR=/data/uploads
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=***
```

Lệnh vận hành: `pnpm --filter api prisma migrate deploy` (tự chạy khi container khởi động), `pnpm --filter api cli seed-admin`, `pnpm --filter api cli reset-admin-password <username>`, `pnpm --filter api cli generate-keys`.

## 13. Chiến lược kiểm thử

| Lớp | Công cụ | Bắt buộc |
|---|---|---|
| Unit (domain) | Jest | `computeNewExpiry`, `daysLeft`, `customerStatus`, tính giảm giá, sinh mã chuyển khoản, VietQR CRC, `toVietnameseWords`, ký và xác minh envelope, chống trùng thông báo |
| Integration / e2e API | Jest + Supertest + PostgreSQL thật (docker compose `postgres-test`) | Luồng login → check → heartbeat. Giới hạn máy. Một phiên (KICK_OLD và REJECT_NEW). Khóa tài khoản thì phiên bị chặn. Xác nhận đơn đồng thời (2 request song song chỉ 1 thành công). Void. **Ma trận phạm vi nhân viên** |
| Admin UI | Vitest + Testing Library | Các component tiền / ngày / trạng thái, RenewModal hiện đúng hạn trước → sau, RequireRole |
| Thủ công | – | Quét VietQR bằng app ngân hàng thật. In phiếu thu tiếng Việt. Thử offline và chỉnh giờ trên client tham chiếu |

## 14. Mã mẫu client tham chiếu

`client-sdk/reference-ts/` là thư viện TypeScript nhỏ (chạy được trên Node / Electron) hiện thực đúng mục 8: `LicenseClient` với `login()`, `gate()`, `startHeartbeat()`, `getAccount()`, `getRenewalInfo()`, `logout()`, kèm bộ test giả lập server. Đội phần mềm port sang ngôn ngữ thật của mình khi đã chốt nền tảng (PRD mục 8, câu hỏi 1).
