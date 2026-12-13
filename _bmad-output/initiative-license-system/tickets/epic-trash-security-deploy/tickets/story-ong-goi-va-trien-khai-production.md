---
id: 3
type: story
title: "Đóng gói và triển khai production"
parent: epic-trash-security-deploy
covers: [R3]
after: [2, '3.1', '4.1']
refined: true
hitl: true
risk: high
---

# Đóng gói và triển khai production

## Description

Hệ thống chạy production bằng Docker Compose đúng architecture mục 12: image api và admin build nhiều tầng, Caddy (dùng `docker/Caddyfile` của Story 7.2) cấp HTTPS và proxy `/api`, `/ws`, api tự chạy `prisma migrate deploy` khi khởi động, khóa Ed25519 mount chỉ đọc, container `backup` sao lưu DB và `uploads` lúc 02:00 hằng ngày giữ 14 bản, `/api/health` kiểm tra DB và `docs/VAN-HANH.md` hướng dẫn vận hành (NFR-03, NFR-10). Agent build làm và kiểm mọi thứ ở máy dev (TCCN 1–6). **Một người** làm TCCN 7, 8 trên VPS thật: trỏ domain, chạy `docker compose up -d` với HTTPS Let's Encrypt, chờ một lượt sao lưu, khôi phục thử và đo tải, vì cần VPS và domain chưa chốt (PRD mục 8 câu 4) nên không agent nào làm hay kiểm được.

## Requirements

1. **Image và compose** (R3; TCCN 1; C4, C5)
   **Given** máy có Docker và bản checkout sạch (không có `.env`, thư mục khóa, `node_modules`)
   **When** chạy `docker compose build` với `docker-compose.yml` ở gốc repo, dùng `docker/api.Dockerfile` và `docker/admin.Dockerfile`
   **Then** cả hai image build nhiều tầng thành công; image api chỉ có bản build chạy thật (`dist` của api và shared, Prisma client đã sinh, Prisma CLI và `prisma.config.ts` để migrate khi khởi động, `banks.json`, font tiếng Việt `apps/api/assets/fonts` dùng cho phiếu thu PDF theo architecture 6.6, migration, dependency production) và không có mã test, `.env`, khóa; image admin là Caddy kèm bản build tĩnh của web và `docker/Caddyfile`
   **And** `docker-compose.yml` có các service `postgres` (volume `pgdata`, không mở cổng ra ngoài), `api` (volume `uploads`, thư mục khóa chỉ đọc), `admin` (Caddy, cổng 80 và 443), `backup`; mọi image ghim tag

2. **Chạy toàn hệ thống cục bộ với HTTPS** (R3; TCCN 1, 2; NFR-01, NFR-10)
   **Given** `.env` tạo từ `.env.example` với giá trị cục bộ (domain `localhost`), khóa Ed25519 sinh bằng `cli generate-keys` vào thư mục khóa, DB trống
   **When** chạy `docker compose up -d` rồi tạo Admin đầu tiên bằng lệnh CLI trong container theo `docs/VAN-HANH.md`
   **Then** api tự chạy `prisma migrate deploy` trước khi nhận request; `https://localhost` mở web admin (chứng chỉ nội bộ của Caddy) và đăng nhập được; `/api/admin/*`, `/api/client/*`, `/ws` đi qua Caddy; `http://` chuyển sang `https://`
   **And** migration lỗi thì container api dừng với mã khác 0 và log nêu lỗi, không chạy với schema cũ; api không ghi được vào thư mục khóa; với `NODE_ENV=production` mà `JWT_ACCESS_SECRET` hoặc `SETTINGS_ENC_KEY` là giá trị mẫu thì api dừng

3. **`/api/health` kiểm tra DB** (R3; TCCN 4; NFR-09)
   **Given** hệ thống đang chạy
   **When** gọi `GET /api/health`; dừng `postgres` rồi gọi lại; chạy lại `postgres` rồi gọi lần ba
   **Then** lần đầu và lần ba trả `200` báo api và DB đều ổn; lần hai trả `503` theo định dạng lỗi chuẩn, không lộ chuỗi kết nối hay lỗi gốc của driver
   **And** healthcheck của service api trong compose dùng endpoint này; e2e có ca DB không trả lời (giả lập), không cần đăng nhập

4. **Sao lưu hằng ngày giữ 14 bản** (R3; TCCN 3; NFR-03; C4)
   **Given** container `backup` với lịch 02:00 giờ VN; DB có dữ liệu mẫu và `uploads` có ảnh biên lai, logo
   **When** chạy lượt sao lưu bằng tay (lệnh ghi trong `docs/VAN-HANH.md`) 16 lần với ngày giả lập khác nhau
   **Then** mỗi lượt tạo một file dump DB và một file nén `uploads` mang ngày giờ VN trong tên; chỉ 14 bộ mới nhất còn lại
   **And** bản sao lưu không chứa khóa bí mật Ed25519 hay `.env`; thư mục sao lưu nằm ngoài repo hoặc trong `.gitignore`

5. **Khôi phục từ bản sao lưu** (R3; TCCN 3; NFR-03)
   **Given** một bộ sao lưu của TCCN 4 và một stack mới với DB và volume trống
   **When** chạy quy trình khôi phục trong `docs/VAN-HANH.md`
   **Then** DB và `uploads` về đúng lúc sao lưu: số khách, đơn, dòng nhật ký và file trong `uploads` khớp; đăng nhập web admin được; ảnh biên lai, logo và phiếu thu PDF của một đơn mở được
   **And** bước này đã chạy thật ở máy dev, kết quả ghi vào Dev Notes

6. **`docs/VAN-HANH.md`** (R3; TCCN 3; architecture 8.2, 12)
   **Given** tài liệu `docs/VAN-HANH.md` bằng tiếng Việt
   **When** người vận hành làm theo từ đầu trên một máy có Docker
   **Then** tài liệu có đủ: cài đặt trên VPS mới (DNS, cổng 80 và 443, tạo `.env`, sinh khóa, `docker compose up -d`, tạo Admin đầu tiên), từng biến môi trường bắt buộc và cách sinh, sao lưu, khôi phục, xoay khóa Ed25519 (`k1` sang `k2` bằng `LICENSE_ACTIVE_KID`), cập nhật phiên bản (lấy mã mới, build, migrate, quay lui), cất khóa bí mật `k1`, `k2` và `SETTINGS_ENC_KEY` ngoại tuyến, đặt lại mật khẩu Admin bằng CLI
   **And** mọi lệnh trong tài liệu đã chạy thử ở máy dev, trừ phần cần domain thật

7. **Triển khai trên VPS thật (người làm)** (R3; TCCN 1; NFR-01; hitl)
   **Given** VPS mới (2 vCPU / 4 GB) có Docker; domain trỏ về VPS
   **When** người vận hành làm theo `docs/VAN-HANH.md` và chạy `docker compose up -d`
   **Then** `https://<domain>` có chứng chỉ Let's Encrypt hợp lệ; web admin đăng nhập được; client tham chiếu (Story 4.1) đăng nhập và check qua HTTPS; `http` chuyển sang `https`; header của Story 7.2 có mặt
   **And** kết quả (ngày, domain, phiên bản, người làm) ghi vào Dev Notes

8. **Sao lưu, khôi phục và đo tải trên VPS (người làm)** (R3; TCCN 3; NFR-02, NFR-03; hitl)
   **Given** hệ thống chạy trên VPS của TCCN 7
   **When** chờ qua một lượt sao lưu 02:00; khôi phục bản đó vào một stack thử; chạy lại test tải check / heartbeat của Story 3.3 (50 request / giây, ít nhất 60 giây) từ máy ngoài VPS qua HTTPS
   **Then** có bộ sao lưu đúng giờ; khôi phục thành công như TCCN 5; p95 < 300 ms, không có phản hồi 5xx và không có `429`
   **And** giới hạn tần suất giữ nguyên như production (không nới để đo); số đo, số IP nguồn, số phiên và kết quả ghi vào Dev Notes

## Boundaries

- `docker/Caddyfile` (proxy, CSP, header bảo mật) do Story 7.2 tạo; story này chỉ thêm phần production (site theo domain, TLS tự động, HSTS, chuyển `http` sang `https`) mà không bỏ header nào của Story 7.2.
- `docker-compose.dev.yml` (postgres, postgres-test) giữ nguyên cho dev và e2e.
- Một instance api (architecture mục 1); không CI/CD, không sao lưu tự động ra ngoài VPS (Open question ở Notes).
- Must not change: lệnh dev và test hiện có (`pnpm dev`, `pnpm test`, `pnpm --filter api test:e2e`); `cli generate-keys` không ghi đè khóa đã có (Story 3.1); không có endpoint nào trả khóa bí mật (architecture 11).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/epic-trash-security-deploy.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 7, Story 7.3 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 1 (một instance), 3 (bảng phiên bản, định dạng module), 6.6 (phiếu thu PDF, font), 8.2 (quản lý khóa), 11, 12 (triển khai, biến môi trường, lệnh vận hành)
- prd — docs/planning/PRD.md mục 5.7 (FR-76), 6 (NFR-01, NFR-02, NFR-03, NFR-09, NFR-10), 8 (câu 4)
- story — _bmad-output/initiative-license-system/tickets/epic-license-api/tickets/story-kiem-tra-license-va-heartbeat.md (test tải, giới hạn theo phiên); _bmad-output/initiative-license-system/tickets/epic-client-integration/tickets/story-thu-vien-client-tham-chieu-client-sdk-reference-ts.md (client tham chiếu, Story 4.1)
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 3.1, 3.8 (sao lưu `uploads` và khóa)
- rules — AGENTS.md quy tắc 9

## Notes

- Vì sao `hitl`: TCCN 1 của epics.md đòi `docker compose up -d` trên VPS mới với HTTPS; việc này cần VPS, domain (PRD mục 8 câu 4, chưa chốt), DNS và chứng chỉ Let's Encrypt thật, nên chỉ người làm và kiểm được (TCCN 7, 8). Agent build làm TCCN 1–6 ở máy dev rồi dừng chờ người. Build không người giám sát bỏ qua ticket này; người dùng chạy `bmad-build` khi có VPS.
- Vì sao `after` có `4.1`: TCCN 7 chạy client tham chiếu của Story 4.1 qua HTTPS. Agent build làm TCCN 1–6 không cần 4.1, nhưng ticket chỉ xong khi người làm TCCN 7 với client đó.
- Open question (PRD mục 8 câu 4): domain và VPS nào. Build dùng biến môi trường `DOMAIN` (cùng tên Story 7.2 dùng trong `docker/Caddyfile`; thêm vào `.env.example`, và vào schema env nếu api cần đọc) với mặc định `localhost`; người làm TCCN 7 đặt giá trị thật. `ADMIN_ORIGIN` phải là `https://<domain>` đúng từng ký tự, không có `/` cuối (nó cũng là gốc của link đặt lại mật khẩu).
- Open question: bản sao lưu chỉ nằm trên chính VPS (architecture 12) thì mất VPS là mất cả bản sao lưu. Phương án: (a) giữ trong volume trên VPS, `docs/VAN-HANH.md` hướng dẫn chép ra ngoài định kỳ bằng tay; (b) container `backup` tự đẩy lên kho ngoài (S3, rclone), cần thêm thông tin đăng nhập. Build không người giám sát làm theo (a).
- Assumption: 02:00 là giờ VN (ngày nghiệp vụ theo giờ VN, AGENTS.md quy tắc 5); container khác vẫn `TZ=UTC`. Sao lưu DB bằng `pg_dump` dạng custom, `uploads` nén `tar.gz`, tên file theo ngày giờ VN, giữ 14 bộ theo số lượng (không theo tuổi). Image `backup` dựa trên `postgres:18-alpine` (cùng bản `pg_dump` với DB) kèm cron.
- Assumption: migrate chạy ở lệnh khởi động của container api (`prisma migrate deploy` rồi `node dist/main.js`), nên image api phải có Prisma CLI và `prisma.config.ts` (đọc `process.env.DATABASE_URL`, không tự nạp `.env`). Không bao giờ dùng `prisma db push`. Hai migration hiện có: `20261204142715_init` (có sequence và index một phần viết tay), `20261208120000_order_credited_to`; Epic 3–7 có thể thêm.
- Build image: `pnpm -r build` (shared trước api, api dùng `dist` của shared khi chạy); Prisma client sinh bằng `postinstall: prisma generate` vào `apps/api/src/generated/prisma` (không commit); `argon2` là module native (build trên cùng nền với image chạy); `dist/modules/vietqr/banks.json` phải có trong image; CLI chạy `dist/cli/main.js` và in cảnh báo vô hại khi không có `.env` (`--env-file-if-exists`).
- Biến production (architecture 12, plan Story 1.3, 1.4, 1.9): `NODE_ENV=production`, `TZ=UTC`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`, `ADMIN_ORIGIN`, `JWT_ACCESS_SECRET` (≥ 32 ký tự, production từ chối giá trị mẫu), `JWT_ACCESS_TTL`, `REFRESH_TTL_DAYS`, `LICENSE_PRIVATE_KEY_PATH=/run/keys/license_ed25519.pem`, `LICENSE_ACTIVE_KID`, `SETTINGS_ENC_KEY` (32 byte base64, production từ chối giá trị mẫu; đổi khóa thì mật khẩu SMTP đã lưu không đọc được), `UPLOAD_DIR=/data/uploads`, `SEED_ADMIN_*`. Mất `SETTINGS_ENC_KEY` thì bản sao lưu DB vẫn dùng được nhưng phải nhập lại mật khẩu SMTP: `docs/VAN-HANH.md` nói ai giữ khóa này.
- Postgres: chép từ `docker-compose.dev.yml` image `postgres:18-alpine`, dữ liệu ở `/var/lib/postgresql` (không phải `/var/lib/postgresql/data`), healthcheck `pg_isready -h 127.0.0.1`. Caddy là proxy duy nhất trước api (`trust proxy` = 1, Story 7.2); đặt CDN hay proxy khác phía trước thì phải đổi `trust proxy`, ghi vào tài liệu.
- Health: module `health` hiện chỉ trả hằng `{ status: 'ok' }` và chưa có service, `dto/` (plan Story 1.1 để việc này cho Story 7.3); thêm service kiểm DB theo quy ước module (AGENTS.md). Route công khai này đã có trong danh sách route ngoài phạm vi của Story 7.2.
- Khóa: thư mục khóa trên VPS quyền 600, mount chỉ đọc vào `/run/keys`; khóa không nằm trong image, không trong bản sao lưu tự động (architecture 12), cất ngoại tuyến theo `docs/VAN-HANH.md`; `k2` sinh sẵn và khóa công khai `k2` đã nhúng vào phần mềm (architecture 8.2, Story 3.1). `.gitignore` phải che `.env`, thư mục khóa, thư mục sao lưu, `uploads` (AGENTS.md quy tắc 9).
- Đo tải TCCN 8 mà không nới giới hạn: giới hạn chung 300 lượt / phút / IP và 30 lượt / phút / phiên cho check, heartbeat (FR-76, Story 3.3) vẫn bật. 50 request / giây trong 60 giây là 3.000 lượt / phút, nên phải chạy từ ít nhất 11 IP nguồn thật (mỗi IP dưới 300 lượt / phút) với ít nhất 100 phiên (mỗi phiên dưới 30 lượt / phút; nên dùng khoảng 120 để có dư). Sau Caddy, `X-Forwarded-For` giả không còn tác dụng (Story 7.2), nên không dùng mẹo của test tải ở máy dev được; cần nhiều máy hoặc nhiều địa chỉ nguồn. Có `429` nghĩa là bố trí đo sai, không phải hệ thống chậm: sửa cách đo, không nới giới hạn.
- Story 7.3 và 7.4 có thể cùng sửa `package.json`, `pnpm-lock.yaml` và `apps/api/test/jest-e2e.json` (script build, script e2e); build sau gộp với thay đổi của build trước, không ghi đè.
- Kiểm tra thêm (risk high): sau TCCN 5, so tổng số dòng của mọi bảng giữa DB gốc và DB khôi phục bằng một truy vấn đếm, và mở thử một ảnh biên lai cũ qua `GET /orders/:id/receipt-image`; ghi kết quả vào Dev Notes.
- Bước người làm (TCCN 7, 8), ghi kết quả vào Dev Notes: mua hoặc chọn domain, trỏ bản ghi A về VPS, mở cổng 80 và 443, cài Docker, lấy mã, tạo `.env` với bí mật thật, sinh khóa (hoặc chép khóa sinh ngoại tuyến), `docker compose up -d`, tạo Admin đầu tiên, kiểm HTTPS, chạy client tham chiếu tới domain, chờ lượt sao lưu đầu, khôi phục thử, đo tải bằng script của Story 3.3. Không commit `.env`, khóa, bản sao lưu.
- Story 6.7 (2026-12-13, quyết định của người dùng): đo NFR-02 của GET /api/admin/stats/accounts trên VPS thật (50.000 khách sinh bằng generate_series, mỗi khách 2 đơn hoàn tất + 1 đơn VOIDED + 30 dòng UsageDaily, 5 nhân viên; page=1&pageSize=20, ADMIN và một nhân viên, đủ 18 sort sau một lượt làm nóng, mọi lượt < 1 giây; ghi bảng ms và EXPLAIN (ANALYZE, BUFFERS) cho totalPaid:desc, lastSeenAt:desc). Dùng lại apps/api/test/load/stats-accounts.load-spec.ts (TEST_DATABASE_URL trỏ DB đo riêng trên đĩa, global setup xóa schema của DB đó; không chạy trên postgres-test tmpfs 985 MB). Vượt 1 giây thì thêm index bằng migration và nêu lý do.
- Story 6.7: load spec stats-accounts chỉ chạy khi bật STATS_ACCOUNTS_LOAD=1 (pnpm --filter api test:load mặc định bỏ qua nó): cd apps/api && STATS_ACCOUNTS_LOAD=1 TEST_DATABASE_URL=<DB đo riêng trên đĩa> TZ=UTC npx jest --config ./test/jest-load.json --runInBand stats-accounts.
