---
documentType: epics-and-stories
project: license-system
language: vi
date: 2026-12-03
inputDocuments:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
---

# Epics & Stories: Hệ thống License & Web Admin

## Tổng quan

| Epic | Mục tiêu | Phụ thuộc |
|---|---|---|
| **1. Nền tảng & quản trị người dùng admin** | Dự án chạy được, Admin đăng nhập, quản lý nhân viên, cấu hình, nhật ký | – |
| **2. Khách hàng, gói, đơn hàng & kích hoạt** | Tạo khách, bán gói, VietQR, xác nhận thu tiền, gia hạn, phiếu thu | 1 |
| **3. License API cho phần mềm** | Đăng nhập, kiểm tra hạn, heartbeat, thiết bị, phiên, ký số, phiên bản, thông báo app | 2 |
| **4. Tích hợp vào phần mềm** | Màn hình đăng nhập, license gate, thông tin tài khoản, hết hạn, cập nhật | 3 + **đã chốt nền tảng phần mềm** |
| **5. Thông báo trên web** | Cảnh báo trước `warn_days` ngày (mặc định 2), chuông realtime, hộp thoại khi đăng nhập | 2 |
| **6. Thống kê & báo cáo** | Dashboard, doanh thu, sử dụng, đăng nhập, theo tài khoản, lịch hết hạn, hoa hồng, Excel | 2, 3 |
| **7. Thùng rác, bảo mật & triển khai** | Thùng rác, gia cố bảo mật, Docker production, sao lưu, nghiệm thu | 1–3, 5, 6 và Story 4.1 (Story 7.5 cần Epic 4) |

Quy ước cho mọi story:
- **Định nghĩa hoàn thành (DoD):** đạt mọi tiêu chí chấp nhận · có test theo `architecture.md` mục 13 · lint và typecheck sạch · `pnpm test` xanh, và nếu story có endpoint thì `pnpm --filter api test:e2e` cũng xanh (cần Docker đang chạy `postgres-test`) · mọi thao tác thay đổi dữ liệu có ghi audit · endpoint dính tới khách đều đi qua `CustomerScopeService` · chuỗi giao diện bằng tiếng Việt · cập nhật `.env.example` nếu thêm biến.
- Story có cả backend và frontend thì làm backend và test trước, frontend sau, trong cùng story.

---

## Epic 1: Nền tảng & quản trị người dùng admin

### Story 1.1: Khởi tạo monorepo
Là **nhà phát triển**, tôi muốn có khung dự án chuẩn để các story sau chỉ việc thêm module.

**Tiêu chí chấp nhận:**
1. **Given** repo trống, **when** chạy `pnpm install && pnpm dev`, **then** API NestJS chạy ở cổng 3000 với `GET /api/health → {status:"ok"}`, admin Vite chạy ở cổng 5173 và proxy `/api`, `/ws` sang API.
2. Có cấu trúc thư mục đúng `architecture.md` mục 4: `apps/api`, `apps/admin`, `packages/shared`, `client-sdk`, `docker`.
3. `docker-compose.dev.yml` chạy PostgreSQL (dev) và `postgres-test` (test).
4. ESLint + Prettier + TypeScript strict cho cả ba package. Script gốc: `dev`, `build`, `lint`, `typecheck`, `test`.
5. `packages/shared` được import từ cả api và admin (có ví dụ enum `AdminRole`).
6. Chốt định dạng module (CJS / ESM) cho api, admin, `packages/shared` và Prisma client theo `architecture.md` mục 3. `build` và `test` chạy được ở cả ba package. Ghi quyết định vào Dev Notes và architecture mục 3.
7. Chốt phiên bản các thư viện chính trong `package.json` và ghi bảng phiên bản vào `architecture.md` mục 3.
8. Script `pnpm --filter api test:e2e` chạy Jest `--runInBand` trên `postgres-test`, reset DB giữa các file test.

### Story 1.2: Schema DB, migration, seed, CLI
Là **nhà phát triển**, tôi muốn có toàn bộ schema Prisma để các module dùng chung một mô hình dữ liệu.

**Tiêu chí chấp nhận:**
1. `schema.prisma` đúng `architecture.md` mục 5: mọi trường `DateTime` có `@db.Timestamptz(3)` (trừ `UsageDaily.date` là `@db.Date`). Migration đầu tiên tạo đủ bảng, enum, index, `customer_code_seq` và unique index một phần `WHERE "deletedAt" IS NULL` cho `AdminUser.username`, `Customer.username`, `DiscountCode.code`.
2. `pnpm --filter api cli seed-admin` tạo Admin từ `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` (và `SEED_ADMIN_EMAIL` nếu có) nếu chưa có (chạy lại không lỗi, không tạo trùng).
3. `pnpm --filter api cli reset-admin-password <username>` in mật khẩu tạm và bật `mustChangePassword`.
4. `settings/defaults.ts` chứa giá trị mặc định của mọi khóa Setting. `SettingsService.get(group)` trả mặc định khi DB chưa có.

### Story 1.3: Cấu hình, log, chuẩn lỗi
**Tiêu chí chấp nhận:**
1. Biến môi trường được validate bằng Zod khi khởi động. Thiếu biến bắt buộc thì dừng với thông báo rõ ràng.
2. Log JSON bằng `nestjs-pino`, có `requestId`, không log body chứa `password` / `token`.
3. Mọi lỗi trả về định dạng `{ error: { code, message, details } }`. Lỗi validate Zod thành `VALIDATION_ERROR` kèm danh sách trường.
4. `helmet`, `cookie-parser`, CORS theo `ADMIN_ORIGIN` được bật.
5. `app.set('trust proxy', 1)`; tracker của throttler dùng `req.ips[0]`. Test: hai request có `X-Forwarded-For` khác nhau được đếm riêng.

### Story 1.4: Đăng nhập web admin (backend)
Là **Admin / Nhân viên**, tôi muốn đăng nhập an toàn để làm việc. *(FR-01, 02, 05, 06)*

**Tiêu chí chấp nhận:**
1. `POST /api/admin/auth/login` đúng thông tin → access token 15 phút (body) + refresh token 7 ngày (cookie httpOnly, Secure, SameSite=Strict).
2. `POST /auth/refresh` xoay vòng refresh token. Dùng lại token đã thu hồi thì thu hồi cả họ (`familyId`) và trả 401.
3. Sai 5 lần liên tiếp trong 15 phút (username + IP) → `423 ACCOUNT_TEMP_LOCKED` trong 15 phút. Bộ đếm theo khóa `username + IP` (`architecture.md` mục 11), không lưu trên `AdminUser`: sai từ IP khác không khóa được tài khoản.
4. Tài khoản `isActive=false` hoặc đã xóa → `403 ACCOUNT_DISABLED`. Khi Admin khóa nhân viên, các request tiếp theo bằng access token cũ bị từ chối trong ≤ 30 giây.
5. `GET /auth/me` trả `{id, username, fullName, role, mustChangePassword}`. `POST /auth/logout` thu hồi refresh token.
6. Guard `JwtAdminGuard`, `RolesGuard` và decorator `@Roles('ADMIN')`, `@CurrentUser()` có test.
7. Hai request refresh gần như cùng lúc (nhiều tab, tải lại trang) bằng cùng một token trong vòng 10 giây sau khi xoay không bị coi là dùng lại và không làm đăng xuất (có test). Quá 10 giây thì xử lý như TCCN 2.

### Story 1.5: Khung web admin và đăng nhập (frontend)
*(FR-01, UX 2, 3.1)*

**Tiêu chí chấp nhận:**
1. Trang `/login` đúng UX 3.1, hiện đủ các thông điệp lỗi.
2. Axios interceptor: gặp 401 thì gọi refresh một lần (gom các request đồng thời), thất bại thì về `/login`.
3. `AdminLayout` có sidebar theo UX mục 2. Nhóm menu "Admin" chỉ hiện với ADMIN. `RequireRole` chặn truy cập trực tiếp bằng URL.
4. Ant Design `ConfigProvider` locale `vi_VN`, dayjs timezone `Asia/Ho_Chi_Minh`. Có các component dùng chung `Money`, `DateTimeText`, `StatusTag`, `DaysLeftTag` (màu theo UX mục 1, nguyên tắc 2).

### Story 1.6: Đổi mật khẩu và buộc đổi mật khẩu
*(FR-03, FR-11)*

**Tiêu chí chấp nhận:**
1. `POST /auth/change-password` yêu cầu mật khẩu cũ đúng. Mật khẩu mới ≥ 8 ký tự và khác mật khẩu cũ. Đổi xong thì thu hồi mọi refresh token khác.
2. Người dùng có `mustChangePassword=true` bị chuyển tới `/change-password` và không vào được trang khác (cả frontend và backend: các endpoint khác trả `403 MUST_CHANGE_PASSWORD`).

### Story 1.7: Quên mật khẩu web admin
*(FR-04, FR-133)*

**Tiêu chí chấp nhận:**
1. Đã cấu hình SMTP: `POST /auth/forgot-password {username}` luôn trả 204 (không lộ tài khoản có tồn tại). Nếu có email thì gửi link `/reset-password?token=…` hết hạn sau 30 phút, chỉ dùng một lần.
2. `POST /auth/reset-password {token, newPassword}` đặt mật khẩu mới và thu hồi mọi phiên.
3. Chưa cấu hình SMTP: trang đăng nhập ẩn link và hiện "Liên hệ Admin để đặt lại mật khẩu".
4. `POST /settings/smtp/test` gửi email thử tới địa chỉ Admin nhập.

### Story 1.8: Nhật ký thao tác
*(FR-120, 121, 122)*

**Tiêu chí chấp nhận:**
1. `AuditService.log({action, entityType, entityId, customerId?, before?, after?})` tự lấy actor, IP, user agent từ request context và loại bỏ trường nhạy cảm.
2. Hằng số tên hành động đặt ở `packages/shared/audit-actions.ts`.
3. `GET /api/admin/audit-logs` (ADMIN) lọc theo actor, action, entityType, khoảng ngày, phân trang. Xuất Excel (`format=xlsx`) làm ở Story 6.1.
4. Trang Nhật ký hiện bảng chỉ đọc. Mở rộng dòng để xem diff trước / sau.
5. Không có endpoint sửa hoặc xóa nhật ký.

### Story 1.9: Cấu hình hệ thống
*(FR-130, 131, 132, 134)*

**Tiêu chí chấp nhận:**
1. `GET/PUT /settings/:group` cho `company`, `bank`, `license`, `smtp` (ADMIN). Nhóm `app` do Story 3.4 xử lý (`PUT /settings/app`). Mỗi nhóm có schema Zod. Mật khẩu SMTP mã hóa khi lưu (AES-256-GCM theo `architecture.md` mục 5) và không bao giờ trả về (thay bằng `"••••"`).
2. `GET /settings/public` (mọi người đã đăng nhập) trả `company`, `license.warnDays`.
3. `GET /banks` trả danh sách ngân hàng (BIN, tên viết tắt, tên đầy đủ) từ `banks.json`. Story này tạo `vietqr/banks.json`; Story 2.8 dùng lại.
4. Trang Cấu hình đúng UX 3.12, có xem trước QR mẫu khi chọn ngân hàng (dùng được sau Story 2.8; trước đó ẩn khối xem trước).
5. Ô khóa công khai hiện nội dung từ `GET /settings/public-key` (khi Story 3.1 xong).
6. Mọi thay đổi ghi audit `SETTINGS_UPDATE`.
7. `POST /settings/company/logo` (ADMIN) nhận PNG / JPEG ≤ 1 MB (kiểm tra magic bytes), lưu qua `FileStorage` (Story này tạo bản local; Story 2.9 dùng lại) và ghi `company.logoKey`. Card Công ty có ô tải và xem trước logo.

### Story 1.10: Quản lý nhân viên
Là **Admin**, tôi muốn tạo và kích hoạt nhân viên để họ bán hàng. *(FR-10 đến FR-14)*

**Tiêu chí chấp nhận:**
1. CRUD `/staff` chỉ ADMIN. Tạo với mật khẩu tạm thì `mustChangePassword=true`. Username duy nhất trong các nhân viên chưa xóa (`409 USERNAME_TAKEN`), lưu chữ thường.
2. Bật / tắt `isActive` (Switch trên bảng). Tắt thì nhân viên bị đăng xuất trong ≤ 30 giây.
3. Reset mật khẩu nhân viên → mật khẩu tạm hiện **một lần** trong modal (có nút sao chép).
4. Bảng hiện số khách phụ trách, số đơn và doanh thu tháng này. Khi chưa có Epic 2, test bằng dữ liệu seed (`Customer`, `Order` tạo thẳng qua Prisma).
5. Xóa nhân viên còn khách phụ trách → `409 STAFF_HAS_CUSTOMERS` kèm số khách. Không còn khách thì xóa mềm.
6. Mọi thao tác ghi audit.
7. Form nhân viên có ô Email (tùy chọn, kiểm tra định dạng) để nhận link quên mật khẩu (Story 1.7).
8. Số đơn hoàn tất và doanh thu trong tháng này (tháng theo giờ VN) ở TCCN 4 tính theo `Order.creditedToId` (PRD mục 5.10, `architecture.md` mục 10), không theo người phụ trách hiện tại. Story này thêm migration cột `Order.creditedToId` và index `(creditedToId, paidAt)` (`architecture.md` mục 5). Test bằng dữ liệu seed: chuyển khách sang nhân viên khác thì số liệu của người được tính không đổi. Bảng có cột Số đơn tháng (UX 3.12).

---

## Epic 2: Khách hàng, gói, đơn hàng & kích hoạt

### Story 2.1: Thư viện thời gian và trạng thái khách
*(FR-23, FR-46)*

**Tiêu chí chấp nhận:**
1. `vnTime.ts` có `computeNewExpiry`, `daysLeft`, `vnDate`, `vnStartOfDay` đúng `architecture.md` 6.1. `customerStatus` đúng 6.2.
2. Unit test phủ: còn hạn + 1 tháng; hết hạn + 1 tháng; 31/01 + 1 tháng → 28/02 (29/02 năm nhuận); 29/02 + 1 năm; + N ngày; ranh giới 23:59:59; tiến trình chạy với `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh` cho kết quả như nhau.
3. Giao diện hiện "Hết hạn dự kiến" theo `newExpiresAt` của `POST /orders/quote` (Story 2.7). Chỉ viết hàm dayjs tương đương khi cần hiện tức thì; nếu viết thì dùng chung bộ test vector với backend (đặt trong `packages/shared`).
4. `vnTime.ts` có thêm `endOfVnDay` (6.1). Unit test: khách dùng thử còn ≤ `warnDays` ngày → `EXPIRING_SOON`, còn nhiều hơn → `TRIAL`; 31/01 + 1 tháng = 28/02 rồi + 1 tháng = 28/03 (hệ quả đã chấp nhận ở PRD FR-46).

### Story 2.2: Phạm vi dữ liệu theo vai trò
*(PRD mục 3, A6)*

**Tiêu chí chấp nhận:**
1. `CustomerScopeService` có `customerWhere` (kèm tùy chọn `{ includeDeleted: true }` cho thùng rác, `architecture.md` 6.3), `orderWhere`, `findCustomerOrThrow`, `findOrderOrThrow`, `assertCanManage`. Ngoài phạm vi thì trả **404 NOT_FOUND**.
2. Có tiện ích test e2e `asStaff(a)`, `asStaff(b)`, `asAdmin()` và mẫu "ma trận phạm vi". Mọi story về sau thêm endpoint thì phải thêm dòng vào ma trận này.

### Story 2.3: Gói dịch vụ và bảng giá
*(FR-30, 31, 32)*

**Tiêu chí chấp nhận:**
1. `GET /plans` (mọi người đã đăng nhập; nhân viên chỉ thấy gói đang bán). CRUD và `POST /plans/reorder` chỉ ADMIN.
2. Chỉ một gói được `isDefaultRenewal=true`. Đặt gói khác làm mặc định thì gói cũ tự bỏ.
3. Gói đã có đơn thì DELETE là xóa mềm. Ngừng bán không ảnh hưởng đơn cũ.
4. Trang Gói & giá: bảng kéo thả thứ tự, Switch "Đang bán", form tạo / sửa (số lượng + đơn vị NGÀY / THÁNG / NĂM, giá, số máy).

### Story 2.4: Tạo khách và danh sách khách
*(FR-20, 22, 23)*

**Tiêu chí chấp nhận:**
1. `POST /customers` tạo khách với `code` từ sequence (`KH000001`), `createdById = ownerId = người tạo`, mật khẩu băm Argon2id, username chữ thường, duy nhất trong các khách chưa xóa (`409 USERNAME_TAKEN`).
2. Story này chỉ tạo khách chưa kích hoạt (`expiresAt = null`). Các lựa chọn kích hoạt khi tạo khách được nối vào ở các story sau: "Chờ thanh toán" ở 2.7, "Kích hoạt ngay" ở 2.9, "Dùng thử" ở 2.10. Thiết kế body với trường `activation` tùy chọn để mở rộng không phá vỡ API.
3. `GET /customers` hỗ trợ tìm kiếm, lọc trạng thái (bằng điều kiện SQL), gói, `ownerId` (chỉ ADMIN), khoảng ngày hết hạn, sắp xếp, phân trang. Mỗi dòng có `status`, `daysLeft`, `activeDevices`, `createdBy{id,fullName}`, `owner{id,fullName}`. Với STAFF thì không trả `createdBy` / `owner`.
4. Trả kèm số đếm cho từng thẻ lọc nhanh (trong phạm vi).
5. Trang Danh sách khách đúng UX 3.3. Drawer Tạo khách đúng UX 3.4 phần 1 (thông tin). Phần 2 (kích hoạt) được thêm ở 2.7, 2.9, 2.10.
6. Ma trận phạm vi: nhân viên B không thấy khách của A trong danh sách, số đếm hay tìm kiếm.

### Story 2.5: Chi tiết khách, sửa, khóa, reset mật khẩu, xóa
*(FR-24, 25, 26, 27)*

**Tiêu chí chấp nhận:**
1. Trang chi tiết đúng UX 3.5 với tab Thông tin và khung các tab còn lại (nội dung sẽ được bổ sung ở các story sau).
2. `PATCH /customers/:id` sửa thông tin (không sửa được `code`, `createdById`, `ownerId`, `expiresAt` qua endpoint này).
3. `POST /lock {reason}` đặt `locked` kèm lý do, không kết thúc phiên: lần check / heartbeat kế tiếp của phần mềm nhận envelope `LOCKED` kèm lý do (Story 3.3). `POST /unlock` bỏ khóa.
4. `POST /reset-password` sinh mật khẩu tạm (hiện một lần), bật `mustChangePassword`, kết thúc mọi phiên với lý do `PASSWORD_RESET`.
5. `DELETE /customers/:id` xóa mềm, không kết thúc phiên: lần check / heartbeat kế tiếp nhận envelope `DELETED` (Story 3.3).
6. Có audit cho từng thao tác. Có ma trận phạm vi.
7. `GET /customers/:id/audit` (ADMIN, STAFF trong phạm vi) trả nhật ký có `customerId` của khách, phân trang. Tab Nhật ký trong chi tiết khách hiện bảng chỉ đọc (UX 3.5). Có ma trận phạm vi.

### Story 2.6: Mã giảm giá
*(FR-50)*

**Tiêu chí chấp nhận:**
1. CRUD `/discount-codes` chỉ ADMIN. Mã lưu chữ hoa, duy nhất trong các mã chưa xóa (`409 DISCOUNT_CODE_TAKEN`). PERCENT có giá trị 1–100, FIXED > 0.
2. `POST /discount-codes/validate {code, planId?, listPrice}` → `{valid, discountAmount, reason?}` với các lý do `NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `EXHAUSTED`, `PLAN_NOT_APPLICABLE`.
3. Hàm `calcDiscount(listPrice, code)` làm tròn xuống tới đồng, không âm, có unit test.
4. Trang Mã giảm giá đúng UX 3.12.
5. Mã có giới hạn gói (`planIds` không rỗng) mà không có `planId` (đơn tự nhập thời hạn) → `PLAN_NOT_APPLICABLE`.

### Story 2.7: Tạo đơn, báo giá, mã chuyển khoản, hủy đơn
*(FR-40, 41, 43)*

**Tiêu chí chấp nhận:**
1. `POST /orders/quote` trả `listPrice, discountAmount, amountDue, prevExpiresAt, newExpiresAt` (chưa ghi DB).
2. `POST /orders` tạo đơn `PENDING` với `transferCode` duy nhất theo `architecture.md` 6.4 (có test không chứa ký tự 0, O, 1, I, L). Đơn tự nhập thời hạn thì bắt buộc nhập giá.
3. Loại đơn tự xác định: khách chưa từng có `firstActivatedAt` thì `NEW`, ngược lại là `RENEWAL`.
4. `POST /orders/:id/cancel` chỉ với `PENDING` → `CANCELLED`.
5. Drawer Tạo khách có thêm phần 2 với lựa chọn "Chờ thanh toán": `POST /customers` với `activation: "PENDING"` tạo khách và đơn trong một transaction, trả về đơn để frontend mở QR (sau Story 2.8).
6. `POST /orders` kiểm tra đủ hiệu lực mã giảm giá (thời gian, bật / tắt, gói, còn lượt) và chốt `discountCodeId`, `discountAmount` vào đơn (`architecture.md` 6.4). Test: tắt mã hoặc mã hết hạn sau khi tạo đơn thì đơn vẫn giữ số tiền đã giảm.

### Story 2.8: VietQR
*(FR-42, ADR-11)*

**Tiêu chí chấp nhận:**
1. `VietQrService.buildPayload({bin, accountNo, amount, content})` đúng bảng ở `architecture.md` 6.5. CRC-16/CCITT-FALSE có unit test với vector đã biết.
2. `GET /orders/:id/qr.png` trả ảnh PNG. Khi chưa cấu hình ngân hàng thì trả `409 BANK_NOT_CONFIGURED`.
3. `QrModal` đúng UX 3.7 (sao chép số tài khoản, số tiền, nội dung; tải ảnh).
4. **Kiểm thử thủ công bắt buộc:** quét bằng ít nhất 2 app ngân hàng, đúng người nhận, đúng số tiền, đúng nội dung. Ghi kết quả vào phần Dev Notes của story.

### Story 2.9: Xác nhận đã thu & kích hoạt / gia hạn
Là **Nhân viên**, tôi muốn bấm một nút sau khi thấy tiền về để khách dùng được ngay. *(FR-44, 45, 46, 49, C4, NFR-11)*

**Tiêu chí chấp nhận:**
1. `POST /orders/:id/confirm` (multipart: `amountReceived`, `paidAt`, `paymentMethod`, `receiptImage?`) chạy đúng 9 bước ở `architecture.md` 6.4 trong một transaction có khóa dòng.
2. Bật `requireReceiptImage` mà thiếu ảnh → `422 RECEIPT_REQUIRED`. Ảnh chỉ nhận jpeg / png / webp ≤ 5 MB, kiểm tra magic bytes.
3. Hai request xác nhận song song cho cùng đơn: chỉ một thành công, request còn lại nhận `409 ORDER_NOT_PENDING` (có e2e test).
4. Hai đơn gia hạn của cùng khách được xác nhận song song: hạn cuối cộng dồn đúng (không mất một lần gia hạn).
5. Tạo khách chế độ `ACTIVATE_NOW` và nút "Gia hạn nhanh" ở chi tiết khách dùng chung luồng tạo + xác nhận trong một request (`POST /orders?confirm=true`).
6. `RenewModal` đúng UX 3.6: hiện tóm tắt hạn hiện tại → hạn mới, nút ghi số tiền, chống bấm hai lần.
7. Không có job nào tự gia hạn. Hết hạn mà chưa xác nhận thì License API trả `EXPIRED` (kiểm tra ở Epic 3).
8. Nhân viên xác nhận đơn thì ghi trực tiếp bản ghi `Notification` `ORDER_COMPLETED_BY_STAFF` cho mọi Admin đang hoạt động (bảng có từ Story 1.2). Phát realtime do Story 5.1 bổ sung.
9. Lúc xác nhận, đơn lưu `prevState` (ảnh chụp khách để void khôi phục) và `creditedToId`, `commissionRate` (tỉ lệ hiện tại của người được tính doanh số), theo `architecture.md` 6.4.
10. Xác nhận lỗi (transaction rollback) thì không để lại file ảnh biên lai (có test).
11. Đơn có gói: `maxDevices = max(giá trị hiện tại, plan.maxDevices)`. Test: khách đã được sửa tay lên 5 máy, gia hạn gói 2 máy thì vẫn 5; gia hạn gói 10 máy thì thành 10.
12. Lúc xác nhận chỉ kiểm tra lượt của mã giảm giá: mã đã tắt hoặc hết hạn sau khi tạo đơn vẫn xác nhận được; hết lượt thì lỗi `DISCOUNT_EXHAUSTED`.
13. Nhân viên xác nhận thì `creditedToId` là nhân viên đó; Admin xác nhận thì `creditedToId` là người tạo đơn (có test cả hai trường hợp).

### Story 2.10: Dùng thử
*(FR-21c, 55, 57)*

**Tiêu chí chấp nhận:**
1. Tạo khách chế độ `TRIAL` → `isTrial=true`, `expiresAt = hôm nay + trialDays` lúc 23:59:59 giờ VN, không tạo đơn.
2. Xác nhận đơn đầu tiên cho khách đang dùng thử → `isTrial=false`, hạn cộng nối tiếp nếu còn hạn thử.
3. Danh sách và chi tiết hiện Tag "Dùng thử" màu xanh dương.
4. (Phần chặn dùng thử lặp trên cùng máy nằm ở Story 3.2.)
5. Khách dùng thử còn ≤ `warnDays` ngày hiện Tag "Sắp hết hạn" (cam) kèm Tag "Dùng thử", và được đếm ở cả thẻ / bộ lọc "Sắp hết hạn" lẫn "Dùng thử" trong danh sách khách và dashboard (PRD FR-23, UX mục 1, 3.3, `architecture.md` 6.2).

### Story 2.11: Công cụ Admin: đặt hạn tùy chỉnh, hủy giao dịch, chuyển người phụ trách
*(FR-13, 47, 48)*

**Tiêu chí chấp nhận:**
1. `POST /customers/:id/set-expiry {expiryDate, reason}` chỉ ADMIN, bắt buộc lý do, ghi audit kèm trước / sau.
2. `POST /orders/:id/void {reason}` chỉ ADMIN, chỉ áp dụng cho đơn hoàn tất mới nhất (`newExpiresAt == customer.expiresAt`). Ngược lại trả `409 VOID_NOT_LATEST`. Khôi phục khách nguyên trạng từ `prevState` của đơn (`expiresAt`, `isTrial`, `currentPlanId`, `maxDevices`, `firstActivatedAt`), giảm `usedCount` của mã giảm giá, giữ `receiptNo` trên đơn đã void.
3. `POST /customers/transfer-owner {customerIds, toStaffId}` chỉ ADMIN. Nhân viên đích phải đang hoạt động. `createdById` giữ nguyên. Ghi audit cho từng khách.
4. Giao diện: menu ⋯ ở chi tiết khách, thao tác hàng loạt ở danh sách (chỉ Admin).
5. Đặt hạn tùy chỉnh theo `architecture.md` 6.4 (`setExpiry`): `expiryDate` là ngày `YYYY-MM-DD`, hạn mới = 23:59:59 giờ VN của ngày đó (`endOfVnDay`). Test: ngày trong quá khứ thì khách thành `EXPIRED` ngay; khách chờ thanh toán không được đặt `firstActivatedAt`; khách dùng thử giữ `isTrial`. Modal đúng UX 3.5.

### Story 2.12: Lịch sử giao dịch và danh sách đơn
*(FR-51, 53, C3)*

**Tiêu chí chấp nhận:**
1. `GET /customers/:id/orders` và tab Giao dịch hiện đủ các cột FR-51, nút theo trạng thái (QR, Xác nhận, Hủy, Phiếu thu, Void, Xem ảnh biên lai).
2. `GET /orders` lọc theo trạng thái, khoảng ngày (theo `createdAt` hoặc `paidAt`), gói, người tạo (ADMIN). Trang Đơn hàng đúng UX 3.8.
3. `GET /orders/:id/receipt-image` chỉ trả ảnh khi đơn trong phạm vi.

### Story 2.13: Phiếu thu PDF
*(FR-52, C10)*

**Tiêu chí chấp nhận:**
1. `GET /orders/:id/receipt.pdf` cho đơn `COMPLETED` → PDF A5 đúng nội dung FR-52, tiếng Việt có dấu hiển thị đúng (font nhúng).
2. `toVietnameseWords` có unit test (0; 15; 21; 105; 1.000.005; 2.500.000; 1.000.000.000).
3. Đơn `VOIDED` vẫn in được nhưng có dấu "ĐÃ HỦY".

---

## Epic 3: License API cho phần mềm

### Story 3.1: Ký số license
*(FR-68, FR-134, ADR-7)*

**Tiêu chí chấp nhận:**
1. `cli generate-keys` sinh cặp Ed25519, ghi PEM khóa bí mật (quyền 600) và in khóa công khai base64 (32 byte).
2. `LicenseSigner.sign(payload) → {kid, license, sig}` đúng `architecture.md` 8.1. Có test xác minh bằng `crypto.verify` và một test "sửa 1 byte thì xác minh thất bại".
3. `GET /api/admin/settings/public-key` trả `{kid, publicKey}`.
4. Thiếu file khóa thì API không khởi động (fail fast).
5. `cli generate-keys` sinh được cặp khóa dự phòng `k2`; khóa công khai `k2` được nhúng sẵn cùng `k1` trong `PUBLIC_KEYS` của phần mềm (`architecture.md` 8.2, 8.3).

### Story 3.2: Đăng nhập phần mềm, thiết bị, phiên, dùng thử theo máy
*(FR-60, 56, 63, 64, 75, 76)*

**Tiêu chí chấp nhận:**
1. `POST /api/client/auth/login` đúng 7 bước ở `architecture.md` 7.3, trả `sessionToken` + envelope.
2. Giới hạn máy: máy thứ `maxDevices + 1` nhận `403 DEVICE_LIMIT` kèm danh sách máy. Máy cũ đăng nhập lại không tốn suất.
3. `KICK_OLD`: đăng nhập máy 2 thì phiên máy 1 nhận `401 SESSION_REVOKED` ở lần check kế tiếp. `REJECT_NEW`: máy 2 nhận `409 SESSION_ACTIVE_ELSEWHERE` khi máy 1 còn heartbeat.
4. Khách dùng thử đăng nhập trên máy đã từng dùng thử bằng tài khoản khác → `403 TRIAL_USED_ON_DEVICE`.
5. Mọi lần đăng nhập ghi `LoginEvent` (kết quả, lý do, IP, thiết bị, phiên bản). Sai 5 lần / 15 phút → `429 RATE_LIMITED`.
6. `mustChangePassword` → đăng nhập thành công với `mustChangePassword: true`. Mọi endpoint client khác ngoài change-password và logout trả `403 MUST_CHANGE_PASSWORD`.
7. E2E test cho từng ca trên.
8. Lỗi trả theo định dạng `{ error: { code, message, details } }`. `LOCKED`, `DELETED`, `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE` kèm envelope ký trong `details.envelope` (bảng mã `architecture.md` 8.5).
9. Kiểm tra hết bước 1–5 rồi mới ghi, toàn bộ trong một transaction khóa dòng khách (`architecture.md` 7.3). Đăng nhập bị từ chối không tạo hay bỏ thu hồi thiết bị, không ghi `TrialDeviceUsage`, không kết thúc phiên cũ; chỉ ghi `LoginEvent` FAILED (có e2e).
10. `fingerprint` phải là hex chữ thường 64 ký tự (sai thì `400 VALIDATION_ERROR`). Server lưu nguyên chuỗi, không băm lại; envelope trả lại đúng chuỗi đó.

### Story 3.3: Kiểm tra license và heartbeat
*(FR-61, 62, 66 phần server, 67 phần server, A2)*

**Tiêu chí chấp nhận:**
1. `POST /license/check {nonce}` và `POST /license/heartbeat {nonce}` qua `ClientSessionGuard`, trả envelope đã ký có `serverTime`, `nonce` lặp lại, `offlineValidUntil` theo 8.1, `daysLeft`, `warn`.
2. Thứ tự ưu tiên trạng thái đúng 8.1. Khách hết hạn (dù mới 1 giây) nhận `EXPIRED`. Khách bị khóa nhận `LOCKED` kèm `reason`, khách đã xóa mềm nhận `DELETED` (khóa và xóa mềm không kết thúc phiên).
3. Heartbeat cộng phút vào `UsageDaily` theo ngày giờ VN, với `delta` bị chặn ở `2 × interval`. Cập nhật `lastHeartbeatAt` và `customer.lastSeenAt`.
4. Phiên đã kết thúc → `401` với mã tương ứng lý do (`SESSION_REVOKED`, `DEVICE_REVOKED`, `PASSWORD_RESET`; bảng mã `architecture.md` 8.5).
5. Fingerprint header khác thiết bị của phiên → `401 SESSION_REVOKED`.
6. Rate limit 30 request / phút / phiên. p95 < 300 ms trong test tải nhẹ (k6 hoặc autocannon, 50 rps).
7. Check đặt `lastHeartbeatAt = now` mà không cộng phút: heartbeat đầu tiên sau khi mở lại app không cộng dư thời gian app đã tắt (có test).

### Story 3.4: Phiên bản phần mềm và bắt buộc cập nhật
*(FR-71, FR-115, D6)*

**Tiêu chí chấp nhận:**
1. CRUD `/app-versions` và `PUT /settings/app {latestVersion, minSupportedVersion}` (ADMIN). Phiên bản phải là semver hợp lệ và đã tồn tại trong danh sách.
2. Envelope có khối `update` theo 8.1. `appVersion < min` (so sánh semver) → `status = UPDATE_REQUIRED` (trừ khi đang LOCKED / EXPIRED / PENDING).
3. Trang Phiên bản app đúng UX 3.12.

### Story 3.5: Thông báo từ admin xuống phần mềm
*(FR-72, 110, 111, D7)*

**Tiêu chí chấp nhận:**
1. CRUD `/announcements`. ADMIN chọn được ALL / PLAN / OWNER. STAFF chỉ tạo được OWNER (dữ liệu khác bị từ chối `403`) và chỉ thấy / sửa thông báo của mình.
2. Envelope chứa thông báo đang hiệu lực (`isActive`, trong khoảng thời gian, chưa xóa) phù hợp khách: ALL; PLAN trùng `currentPlanId`; OWNER có `createdById == customer.ownerId`.
3. Trang Thông báo app có xem trước giống trong phần mềm.

### Story 3.6: Tài khoản, gia hạn, meta, đổi mật khẩu, đăng xuất (client)
*(FR-69, 70, 73, 74)*

**Tiêu chí chấp nhận:**
1. `GET /account` trả đủ trường FR-69 (5 đơn hoàn tất gần nhất, người phụ trách gồm tên, SĐT, Zalo).
2. `GET /renewal-info` trả bảng giá đang bán, ngân hàng, `transferContent = "GH " + customer.code`, QR (PNG base64 + payload) theo gói mặc định, người phụ trách.
3. `GET /meta` công khai, trả liên hệ hỗ trợ từ `company` và `logoUrl` (`null` khi chưa có logo). `GET /logo` công khai trả ảnh logo.
4. `POST /auth/change-password`: bình thường cần mật khẩu hiện tại. Khi `mustChangePassword` thì không cần. Đổi xong tắt cờ.
5. `POST /auth/logout` kết thúc phiên (`LOGOUT`).

### Story 3.7: Quản lý thiết bị và phiên trên web admin
*(FR-65, FR-24, B3)*

**Tiêu chí chấp nhận:**
1. `GET /customers/:id/devices`, `DELETE …/devices/:deviceId` (đặt `revokedAt`, kết thúc phiên trên máy đó với lý do `DEVICE_REVOKED`).
2. `GET /customers/:id/sessions`, `DELETE …/sessions/:sessionId` (`REVOKED_BY_ADMIN`).
3. Tab Thiết bị và tab Phiên đăng nhập trong chi tiết khách đúng UX 3.5. Số "máy đang dùng / tối đa" cập nhật ngay sau thao tác.
4. Audit và ma trận phạm vi.

---

## Epic 4: Tích hợp vào phần mềm

> ⚠ **Chặn bởi câu hỏi mở:** nền tảng và ngôn ngữ của phần mềm (PRD mục 8, câu 1). Story 4.1 làm được ngay (thư viện tham chiếu TypeScript). Story 4.2 đến 4.6: khi đã chốt nền tảng, nhờ John (PM, `bmad-agent-pm`) hoặc sửa tay để thay "phần mềm" bằng công nghệ cụ thể (ngôn ngữ, cách lấy dấu vân tay, kho lưu token), rồi mới chia story chi tiết.

### Story 4.1: Thư viện client tham chiếu (`client-sdk/reference-ts`)
*(FR-61, 66, 67, 68)*

**Tiêu chí chấp nhận:**
1. `LicenseClient` hiện thực đúng giả mã `architecture.md` 8.3: `login`, `gate`, `startHeartbeat`, `stopHeartbeat`, `getAccount`, `getRenewalInfo`, `changePassword`, `logout`, sự kiện `onStateChange(state)`.
2. Xác minh Ed25519 bằng `@noble/ed25519` (hoặc `node:crypto`), kiểm tra nonce và fingerprint.
3. Lưu trữ trừu tượng qua interface `SecureStore` (có bản `MemoryStore` cho test và `FileStore` cho Node).
4. Test với server giả: offline trong grace thì mở được; quá grace thì chặn; chỉnh giờ lùi thì chặn; chữ ký sai thì chặn; envelope EXPIRED đã lưu không bị vượt qua khi offline.
5. `client-sdk/PROTOCOL.md` là bản sao mục 8 kiến trúc, kèm bảng mã trạng thái và thông điệp tiếng Việt (mục 8.5).

### Story 4.2: Màn hình đăng nhập trong phần mềm
*(FR-80, 87, A1, UX 4.2)*

**Tiêu chí chấp nhận:**
1. Đúng UX 4.2, thông điệp lỗi theo mã trạng thái.
2. "Ghi nhớ đăng nhập" lưu token phiên bằng kho an toàn của nền tảng (`architecture.md` 8.4).
3. "Quên mật khẩu?" hiện liên hệ từ `GET /meta`.
4. `mustChangePassword` → chuyển màn hình đổi mật khẩu bắt buộc (UX 4.8).

### Story 4.3: License gate, splash và heartbeat
*(FR-61, 62, 81, A2)*

**Tiêu chí chấp nhận:**
1. Mở app luôn qua màn hình "Đang kiểm tra bản quyền…" và luồng UX 4.1. **Không đường nào vào chức năng chính mà không qua gate.**
2. Heartbeat theo `heartbeatSec`. Trạng thái không hợp lệ thì khóa chức năng chính ngay (≤ 1 chu kỳ heartbeat sau khi Admin khóa hoặc hết hạn).
3. Offline hiện nhãn "Đang offline (còn X giờ)" và thử kết nối lại mỗi 60 giây.

### Story 4.4: Banner sắp hết hạn, Thông tin tài khoản, Đổi mật khẩu
*(FR-82, 83, 73, A3, D4)*

**Tiêu chí chấp nhận:**
1. `warn=true` → banner UX 4.3, đóng được, hiện lại ở lần mở sau.
2. Màn hình Thông tin tài khoản đúng UX 4.4 với dữ liệu từ `GET /account`.
3. Đổi mật khẩu đúng UX 4.8.

### Story 4.5: Màn hình Đã hết hạn / Bị khóa
*(FR-84, D5, A5)*

**Tiêu chí chấp nhận:**
1. Đúng UX 4.5, dữ liệu từ `GET /renewal-info` (QR, ngân hàng, nội dung `GH KH…`, bảng giá, người hỗ trợ).
2. "Tôi đã chuyển khoản, kiểm tra lại" gọi lại gate. Khi nhân viên đã xác nhận thì vào app ngay.
3. Không có lối vào chức năng chính. Bị khóa thì ẩn khối thanh toán.

### Story 4.6: Bắt buộc cập nhật và hộp thông báo
*(FR-85, 86, D6, D7)*

**Tiêu chí chấp nhận:**
1. `UPDATE_REQUIRED` → màn hình UX 4.6, không bỏ qua được. `update.available` (không bắt buộc) → gợi ý nhẹ.
2. Thông báo chưa xem hiện lần lượt (UX 4.7). Id đã xem được lưu cục bộ.

---

## Epic 5: Thông báo trên web

### Story 5.1: Tạo thông báo định kỳ
*(FR-90, 91, 94, A8)*

**Tiêu chí chấp nhận:**
1. `NotificationsCron` chạy mỗi giờ và khi khởi động, có `pg_try_advisory_lock`, đúng `architecture.md` mục 9.
2. Khách còn ≤ `warnDays` (mặc định 2) ngày tạo `EXPIRING_SOON` cho người phụ trách và mọi Admin. Không tạo trùng khi cron chạy lại. Gia hạn xong (đổi `expiresAt`) rồi lại sắp hết hạn thì tạo thông báo mới.
3. `EXPIRED`, `ORDER_PENDING_LONG`, `ORDER_COMPLETED_BY_STAFF` (bản ghi do Story 2.9 ghi trực tiếp; story này bổ sung phát realtime) hoạt động đúng người nhận.
4. Test: nhân viên B không bao giờ nhận thông báo về khách của A.
5. `ORDER_PENDING_LONG` gửi người phụ trách hiện tại của khách và mọi Admin, chống trùng theo `orderId`. Test: sau khi chuyển người phụ trách, người tạo đơn cũ không nhận.
6. Khách dùng thử còn ≤ `warnDays` ngày cũng nhận `EXPIRING_SOON` (có test), để số trong hộp thoại (Story 5.3) khớp với thẻ và bộ lọc "Sắp hết hạn".

### Story 5.2: Chuông thông báo realtime và toast
*(FR-92, D1)*

**Tiêu chí chấp nhận:**
1. Gateway Socket.IO `path: '/ws'` (namespace mặc định, cùng `path` ở `socket.io-client`, `architecture.md` 7.1) xác thực bằng access token, cho socket vào phòng `user:{id}`, phát `notification:new` và `notification:count`.
2. API `GET /notifications`, `unread-count`, `:id/read`, `read-all`.
3. `NotificationBell` đúng UX 3.11. Thông báo mới **bật toast** góc phải trên ngay khi đang mở web. Bấm vào mở chi tiết khách và đánh dấu đã đọc.
4. Mất kết nối WebSocket thì tự kết nối lại (kèm làm mới token). Khi kết nối lại thì tải lại số chưa đọc.
5. Admin tắt hoặc xóa nhân viên (Story 1.10) thì server ngắt ngay mọi socket trong phòng `user:{id}`; kết nối lại bị từ chối.

### Story 5.3: Hộp thoại tóm tắt khi đăng nhập và trang Tất cả thông báo
*(FR-93, 95)*

**Tiêu chí chấp nhận:**
1. `GET /notifications/login-summary` → `{expiringSoon, expired}` trong phạm vi. `expired` dùng cùng điều kiện với cron `EXPIRED` (hết hạn trong 7 ngày qua, chưa gia hạn).
2. Sau khi đăng nhập (một lần mỗi phiên đăng nhập), nếu có số > 0 thì hiện Modal đúng UX 3.1. [Xem danh sách] tạm mở Danh sách khách với bộ lọc tương ứng (Sắp hết hạn / Hết hạn); Story 6.4 đổi đích sang Lịch hết hạn tab tương ứng.
3. Trang `/notifications`: lọc loại, đã đọc / chưa đọc, phân trang.

---

## Epic 6: Thống kê & báo cáo

### Story 6.1: Hạ tầng xuất Excel
*(C9, FR-28, 53)*

**Tiêu chí chấp nhận:**
1. `ExportService.stream(res, {sheetName, columns, rowsIterator})` dùng `exceljs` streaming writer. Tên file dạng `khach-hang_2026-12-03.xlsx`.
2. Mọi endpoint danh sách / thống kê nhận `format=xlsx` với cùng bộ lọc và phạm vi. Tối đa 50.000 dòng, vượt thì `413 EXPORT_TOO_LARGE`.
3. `ExportButton` trên frontend tải file với bộ lọc hiện tại. Áp dụng cho Khách, Đơn, Nhật ký.
4. Cột tiền định dạng số `#,##0`, ngày theo giờ VN.

### Story 6.2: Dashboard
*(FR-100, D8)*

**Tiêu chí chấp nhận:**
1. `GET /stats/dashboard?staffId=` trả đủ thẻ số, chuỗi biểu đồ và hai danh sách nhanh ở FR-100 (trong phạm vi). Cache 60 giây theo khóa `ADMIN:{staffId|all}` hoặc `STAFF:{user.id}`.
2. Trang Dashboard đúng UX 3.2. Thẻ "Sắp hết hạn" và "Đã hết hạn" bấm được để chuyển trang.
3. Admin có bộ chọn nhân viên. Nhân viên không thấy biểu đồ top nhân viên.
4. Ma trận phạm vi cho dashboard: nhân viên B gọi ngay sau nhân viên A (cache còn hiệu lực) vẫn chỉ thấy số liệu của mình.
5. Doanh thu, số đơn và top 5 nhân viên tính theo `creditedToId` (kể cả khi Admin lọc theo nhân viên); các thẻ về khách theo người phụ trách (PRD mục 5.10).

### Story 6.3: Doanh thu và số lượng bán
*(FR-104, 107, A9)*

**Tiêu chí chấp nhận:**
1. `GET /stats/revenue?from&to&groupBy&planId&staffId` theo SQL tham chiếu ở `architecture.md` mục 10. Đơn `VOIDED` không tính.
2. Component `DateRangeFilter` dùng chung cho mọi trang thống kê với các mốc FR-107 (Hôm nay · 7 ngày · Tháng này · Tháng trước · Năm nay · Tùy chọn).
3. Trang đúng UX 3.10 (thẻ tổng, biểu đồ cột chồng theo gói, bảng). Xuất Excel.
4. Test số liệu với dữ liệu mẫu cố định (gồm đơn ở ranh giới 00:00 giờ VN). Test chạy SQL thật trên cột `timestamptz` với `TZ=UTC`: đơn trả lúc 23:30 và 00:30 giờ VN hôm sau rơi vào hai ngày khác nhau.
5. `staffId` (và phạm vi STAFF) lọc doanh thu theo `o."creditedToId"`, không theo người phụ trách (`architecture.md` 6.3, mục 10). Cột và index có từ Story 1.10.

### Story 6.4: Lịch hết hạn
*(FR-105, A9)*

**Tiêu chí chấp nhận:**
1. `GET /stats/expiry-calendar?month=YYYY-MM` → số khách hết hạn theo từng ngày. `GET /stats/expiring?range=today|warn|7d|30d|expired` (`warn` = còn ≤ `warnDays` ngày) → danh sách có phân trang.
2. Trang Lịch hết hạn đúng UX 3.9: các tab nhanh, chế độ lịch tháng có badge màu, bấm ngày hiện danh sách, mỗi dòng có nút Gia hạn (mở `RenewModal`).
3. Xuất Excel cho danh sách.
4. Đổi đích nút [Xem danh sách] của hộp thoại tóm tắt khi đăng nhập (Story 5.3 TCCN 2) sang trang Lịch hết hạn, tab tương ứng.

### Story 6.5: Thống kê sử dụng
*(FR-101, A9)*

**Tiêu chí chấp nhận:**
1. `GET /stats/usage` trả DAU theo ngày, tổng phút theo ngày / tháng, thời lượng trung bình mỗi phiên, top 20 khách theo phút, phân bố phiên bản và hệ điều hành (từ phiên trong khoảng).
2. `GET /customers/:id/usage?days=30|90` và tab Sử dụng (biểu đồ cột phút / ngày, tổng giờ, số phiên).
3. Trang Thống kê sử dụng đúng UX 3.10.

### Story 6.6: Thống kê đăng nhập
*(FR-102, A9)*

**Tiêu chí chấp nhận:**
1. `GET /stats/logins` → chuỗi thành công / thất bại theo ngày + bảng chi tiết có lọc (khách, kết quả, lý do, khoảng ngày), phân trang, xuất Excel.
2. Tab Lịch sử đăng nhập trong chi tiết khách (`GET /customers/:id/logins`).
3. Lần đăng nhập thất bại không xác định được khách (sai username) chỉ Admin thấy.

### Story 6.7: Thống kê theo tài khoản
*(FR-103, A9)*

**Tiêu chí chấp nhận:**
1. `GET /stats/accounts` → mỗi khách một dòng: tổng đã trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online. Sắp xếp theo mọi cột, phân trang, xuất Excel.
2. Truy vấn dùng tổng hợp có sẵn (`UsageDaily`, aggregate theo `Order`), chạy < 1 giây với 50.000 khách (có index phù hợp, kiểm tra bằng `EXPLAIN`).

### Story 6.8: Doanh số và hoa hồng nhân viên
*(FR-106, C8)*

**Tiêu chí chấp nhận:**
1. `GET /stats/commission?from&to` nhóm theo người được tính doanh số (`creditedToId`): số đơn, thực thu, tỉ lệ (lấy `Order.commissionRate` đã chốt lúc xác nhận, đổi tỉ lệ không làm thay đổi các tháng cũ), tiền hoa hồng (tính bằng `Prisma.Decimal` hoặc `numeric`, không dùng float, làm tròn xuống tới đồng). Có dòng tổng.
2. Nhân viên chỉ thấy dòng của mình. Admin thấy tất cả, kể cả dòng của Admin (đơn Admin tạo và Admin xác nhận; tỉ lệ mặc định 0).
3. Trang Hoa hồng đúng UX 3.10, xuất Excel.

---

## Epic 7: Thùng rác, bảo mật & triển khai

### Story 7.1: Thùng rác
*(FR-125, 126, D9)*

**Tiêu chí chấp nhận:**
1. `GET /trash?type=` liệt kê bản ghi `deletedAt != null` theo loại (khách, nhân viên, gói, mã giảm giá, thông báo app). Nhân viên chỉ thấy khách của mình.
2. `POST /trash/:type/:id/restore`: khôi phục nguyên trạng. Khách khôi phục giữ hạn và thiết bị, không khôi phục phiên (mọi phiên cũ được kết thúc với lý do `ACCOUNT_DELETED`, phần mềm phải đăng nhập lại). Username (khách, nhân viên) hoặc mã giảm giá đã bị bản ghi chưa xóa khác dùng thì `409 USERNAME_TAKEN` / `409 DISCOUNT_CODE_TAKEN`.
3. `DELETE /trash/:type/:id` (ADMIN): xóa vĩnh viễn. Khách có đơn thì xóa kèm đơn, thiết bị, phiên, sự kiện đăng nhập, sử dụng (trong transaction). Nhật ký vẫn giữ.
4. Trang Thùng rác đúng UX 3.12. Audit cho khôi phục và xóa vĩnh viễn.

### Story 7.2: Gia cố bảo mật
*(NFR-01, 11)*

**Tiêu chí chấp nhận:**
1. Rà soát và bổ sung: throttler mặc định, giới hạn kích thước body, kiểm tra Zod ở mọi endpoint, không lộ stack trace ở production, CSP của Caddy cho trang admin.
2. Test bảo mật tự động: SQL injection cơ bản ở ô tìm kiếm, IDOR (ma trận phạm vi hoàn chỉnh cho mọi endpoint), upload file sai loại, refresh token tái sử dụng.
3. Kiểm tra log không chứa mật khẩu / token (test chụp log).
4. Chạy `pnpm audit` và xử lý lỗ hổng mức high trở lên.
5. Kiểm tra sau Caddy thật: rate limit và khóa đăng nhập tính theo IP của client, không theo IP của Caddy (`trust proxy`, `architecture.md` mục 11).

### Story 7.3: Đóng gói và triển khai production
*(NFR-03, 10)*

**Tiêu chí chấp nhận:**
1. `docker/api.Dockerfile`, `docker/admin.Dockerfile` build nhiều tầng. `docker-compose.yml` đúng `architecture.md` mục 12. `docker compose up -d` trên VPS mới chạy được toàn hệ thống với HTTPS.
2. API tự chạy `prisma migrate deploy` khi khởi động. Khóa Ed25519 mount chỉ đọc.
3. Container `backup` sao lưu DB và volume `uploads` (ảnh biên lai) 02:00 hằng ngày, giữ 14 bản. `docs/VAN-HANH.md` hướng dẫn cài đặt, sao lưu, khôi phục, xoay khóa, cập nhật phiên bản, và quy trình cất khóa bí mật Ed25519 (`k1`, `k2` dự phòng) ngoại tuyến.
4. Endpoint `/api/health` kiểm tra kết nối DB.

### Story 7.4: Kiểm thử tổng và nghiệm thu
**Tiêu chí chấp nhận:**
1. Kịch bản e2e đầy đủ: Admin tạo nhân viên → nhân viên tạo khách chờ thanh toán → quét QR → xác nhận → client tham chiếu đăng nhập và qua gate → Admin khóa → client bị chặn ở heartbeat → mở khóa → để hết hạn (giả lập thời gian) → client nhận EXPIRED → nhân viên gia hạn → client dùng lại được.
2. Bảng truy vết PRD mục 7: mỗi mục có ít nhất một test hoặc bước nghiệm thu thủ công đã ghi kết quả, trừ phần màn hình phần mềm (A1, A2, A3, D4–D7 phía phần mềm) chuyển sang Story 7.5.
3. Không còn lỗi mức nghiêm trọng mở.
4. Story này không gồm màn hình phần mềm: dùng client tham chiếu của Story 4.1, không cần Story 4.2–4.6.

### Story 7.5: Nghiệm thu màn hình phần mềm
*(PRD mục 7: A1, A2, A3, D4–D7; làm sau Epic 4)*

**Tiêu chí chấp nhận:**
1. Kịch bản của Story 7.4 TCCN 1 chạy lại trên phần mềm thật (thay client tham chiếu), đi qua đủ các màn hình UX mục 4.
2. Các mục của bảng truy vết PRD mục 7 cần màn hình phần mềm (A1, A2, A3, D4, D5, D6, D7) có test hoặc bước nghiệm thu thủ công đã ghi kết quả.
3. Thử offline và chỉnh giờ trên phần mềm thật đã ghi kết quả (`architecture.md` mục 13, hàng "Thủ công").

---

## Bảng phủ yêu cầu (FR → Story)

| FR | Story | FR | Story |
|---|---|---|---|
| 01, 02, 05, 06 | 1.4, 1.5, 5.2 | 60, 56, 63, 64, 75, 76 | 3.2 |
| 03 | 1.6 | 61, 62 | 3.3, 4.3 |
| 04, 133 | 1.7 | 65 | 3.7 |
| 10–14 | 1.10, 2.11 | 66, 67 | 3.3, 4.1 |
| 20, 22, 23 | 2.1, 2.4, 2.10 | 68, 134 | 3.1, 1.9 |
| 21 | 2.4, 2.7, 2.9, 2.10 | 69, 70, 73, 74 | 3.6, 4.4, 4.5 |
| 24 | 2.5, 2.12, 3.7, 6.5, 6.6 | 71, 115 | 3.4, 4.6 |
| 25, 26, 27 | 2.5, 3.3 | 72, 110, 111 | 3.5, 4.6 |
| 28, 53 | 6.1, 2.12 | 80, 87 | 4.2 |
| 30–32 | 2.3 | 81 | 4.3 |
| 40, 41, 43 | 2.7 | 82, 83 | 4.4 |
| 42 | 2.8 | 84 | 4.5 |
| 44, 45, 46, 49 | 2.1, 2.9 | 85, 86 | 4.6 |
| 47, 48 | 2.11 | 90, 91, 94 | 5.1, 2.9 |
| 50 | 2.6, 2.7, 2.9 | 92 | 5.2 |
| 51 | 2.12 | 93, 95 | 5.3, 6.4 |
| 52 | 2.13 | 100 | 6.2 |
| 55, 57 | 2.10 | 101–107 | 6.3–6.8 |
| 120–122 | 1.8, 6.1 | 125, 126 | 7.1 |
| 130–132 | 1.9, 3.6 | NFR | 7.2, 7.3, 7.4, 7.5 |
