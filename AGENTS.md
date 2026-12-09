# AGENTS.md: Quy tắc cho AI agent làm việc trên license-system

Đọc file này trước mọi tác vụ. Tài liệu nguồn nằm trong `docs/planning/`:
`product-brief.md` → `PRD.md` → `ux-design.md` → `architecture.md` → `epics.md`.
Khi có mâu thuẫn: **PRD quyết định "làm gì", architecture quyết định "làm thế nào"**. Thấy mâu thuẫn thì dừng lại và hỏi, không tự đoán.

## Ngôn ngữ
- Trao đổi với người dùng và viết tài liệu: **tiếng Việt**.
- Mã nguồn, tên biến, tên bảng, tên API, commit message: **tiếng Anh**.
- Mọi chuỗi hiển thị trên giao diện: tiếng Việt, câu ngắn, sentence case, nút bắt đầu bằng động từ.

## Công nghệ (đã chốt, không tự đổi)
- Monorepo **pnpm workspaces**: `apps/api` (NestJS + Prisma + PostgreSQL), `apps/admin` (React + Vite + TypeScript + Ant Design + TanStack Query), `packages/shared` (enum, schema Zod, type, thông điệp).
- Validation bằng **Zod** từ `packages/shared` (`nestjs-zod` ở backend, cùng schema cho form ở frontend).
- Thời gian bằng **Luxon** (backend) và **dayjs + timezone** (frontend). Zone nghiệp vụ: `Asia/Ho_Chi_Minh`.
- Muốn thêm thư viện ngoài danh sách trong `architecture.md` mục 3 thì phải ghi lý do vào Dev Notes của story.

## Quy tắc bắt buộc (vi phạm là lỗi chặn review)
1. **Phạm vi dữ liệu:** mọi truy vấn hoặc thao tác dính tới khách, đơn, thiết bị, phiên, đăng nhập, sử dụng, thống kê, thông báo app **phải** đi qua `CustomerScopeService`. Nhân viên chỉ thấy khách có `ownerId = chính mình`. Ngoài phạm vi thì trả **404**. Mỗi endpoint mới phải thêm dòng vào e2e "ma trận phạm vi". Ngoại lệ duy nhất: doanh thu, số đơn, hoa hồng theo nhân viên lọc theo người được tính doanh số của đơn (`creditedToId`) và chỉ trả số tổng hợp (`architecture.md` 6.3, mục 10).
2. **Không lưu cột trạng thái khách.** Dùng `customerStatus()` và điều kiện SQL tương đương.
3. **Hạn dùng** chỉ được thay đổi qua: `OrdersService.confirm`, `OrdersService.void`, `CustomersService.setExpiry` (Admin), tạo khách dùng thử. Luôn dùng `computeNewExpiry()` (riêng `setExpiry` dùng `endOfVnDay()`, `architecture.md` 6.1). Không cộng ngày bằng tay.
4. Xác nhận đơn chạy trong **một transaction có `SELECT … FOR UPDATE`** trên đơn và khách.
5. **Thời gian:** DB lưu UTC (`timestamptz`). Ngày nghiệp vụ (hết hạn 23:59:59, nhóm thống kê theo ngày) tính theo giờ VN. Test phải chạy đúng với `TZ=UTC`.
6. **Tiền:** số nguyên VND (`Int`). Không dùng float. Hiển thị bằng `formatVnd()`.
7. **Audit:** mọi thao tác thay đổi dữ liệu gọi `AuditService.log` với hằng số trong `packages/shared/audit-actions.ts`. Không bao giờ ghi mật khẩu, token, khóa.
8. **License API:** mọi phản hồi check / heartbeat / login thành công, và các lỗi được đánh dấu có envelope trong bảng mã `architecture.md` mục 8.5, trả **envelope ký Ed25519** đúng `architecture.md` mục 8. Không đổi định dạng payload khi chưa tăng `v` và cập nhật `client-sdk/PROTOCOL.md`.
9. Khóa bí mật Ed25519, file `.env`, ảnh biên lai **không bao giờ** được commit.
10. Lỗi API theo định dạng `{ error: { code, message, details } }`. `code` là hằng số UPPER_SNAKE trong `packages/shared`. `message` tiếng Việt.

## Quy ước code
- Backend: mỗi module có `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/` (re-export schema từ shared), `*.spec.ts`. Controller mỏng, logic ở service. SQL thô chỉ dùng cho thống kê, khóa dòng (`SELECT … FOR UPDATE`), cập nhật nguyên tử, sequence và advisory lock; luôn `$queryRaw` / `$executeRaw` có tham số, không nối chuỗi.
- Frontend: một thư mục mỗi trang trong `pages/`. Gọi API qua hook TanStack Query trong `api/` (`useCustomers`, `useConfirmOrder`, …). Component dùng chung trong `components/`. Không gọi axios trực tiếp trong component.
- Đặt tên: `camelCase` cho biến và hàm, `PascalCase` cho component, class và model Prisma, `kebab-case` cho tên file frontend, `UPPER_SNAKE` cho hằng số và mã lỗi.
- Phân trang trả `{ items, total, page, pageSize }`.

## Kiểm thử
- Backend: Jest. E2E dùng PostgreSQL thật (`postgres-test` trong `docker-compose.dev.yml`), reset DB giữa các file test, chạy tuần tự (`--runInBand`) vì các file dùng chung một DB.
- Frontend: Vitest + Testing Library.
- Story chưa có test cho các tiêu chí chấp nhận thì **chưa xong**.
- Lệnh: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter api test:e2e`.
- Story có endpoint thì cổng hoàn thành gồm cả `pnpm --filter api test:e2e` (cần Docker đang chạy `postgres-test`).

## Cách làm một story
1. Đọc story trong `docs/planning/epics.md` (hoặc file story do BMad sinh ra) và các mục tài liệu được dẫn chiếu.
2. Làm backend + test trước, rồi frontend.
3. Chạy lint, typecheck, test (và `pnpm --filter api test:e2e` nếu story có endpoint). Tất cả phải xanh.
4. Ghi Dev Notes: quyết định nhỏ, thư viện thêm vào, kết quả kiểm thử thủ công (ví dụ quét VietQR).
5. Không sửa phạm vi của story khác. Phát hiện thiếu sót thì ghi lại để PO hoặc PM xử lý.

## Câu hỏi còn mở (đừng tự quyết)
- Nền tảng phần mềm khách hàng đã chốt ngày 2026-12-09: app desktop Tauri "AI Video Factory" (`../src_code`, React 19 + TypeScript + Vite, lõi Rust, `ai-engine` Python) cho macOS Apple Silicon; ngôn ngữ SDK (TypeScript trong webview hay Rust trong lõi Tauri) vẫn mở, chốt khi chia Epic 4.
