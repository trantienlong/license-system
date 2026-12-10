---
type: epic
title: "Thùng rác, bảo mật & triển khai"
parent: initiative-license-system
covers: [R7]
sources:
  - docs/planning/epics.md
  - docs/planning/product-brief.md
  - _bmad-output/initiative-license-system/deferred-work.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Thùng rác, bảo mật & triển khai

## Description

Epic 7 của `docs/planning/epics.md` (Story 7.1–7.5), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Admin và nhân viên khôi phục hoặc (Admin) xóa hẳn dữ liệu đã xóa mềm, hệ thống được gia cố và kiểm thử bảo mật, chạy production bằng Docker Compose có HTTPS và sao lưu hằng ngày, và được nghiệm thu toàn trình theo bảng truy vết PRD mục 7 (epics.md › Tổng quan; PRD NFR-01, NFR-03).

## Requirements

- R1 (parent R7; epics.md › Story 7.1; FR-125, FR-126, D9; architecture 6.3, 7.1): Thùng rác theo loại (khách, nhân viên, gói, mã giảm giá, thông báo app), nhân viên chỉ thấy khách của mình; khôi phục nguyên trạng (khách giữ hạn và thiết bị, phiên cũ kết thúc với `ACCOUNT_DELETED`; trùng username hoặc mã thì 409); chỉ Admin xóa vĩnh viễn, khách xóa kèm đơn, thiết bị, phiên, sự kiện đăng nhập, sử dụng trong một transaction, nhật ký giữ lại; trang UX 3.12, audit, `format=xlsx`. Đạt khi Story 7.1 đạt tiêu chí chấp nhận.
- R2 (parent R7; epics.md › Story 7.2; NFR-01, NFR-09 phần log không lộ dữ liệu nhạy cảm, NFR-11 phần rà soát; architecture 11; deferred-work mục 2, 4): Rà soát và bổ sung throttler, giới hạn body, Zod ở mọi endpoint, không lộ stack trace ở production, CSP của Caddy; test bảo mật tự động (SQL injection, IDOR với ma trận phạm vi phủ mọi route của Epic 1–7, upload sai loại, refresh token tái sử dụng), log không chứa bí mật, `pnpm audit` không còn lỗ hổng high trở lên, rate limit và khóa đăng nhập theo IP client sau Caddy thật; xử lý ba việc bảo mật còn treo. Đạt khi Story 7.2 đạt tiêu chí chấp nhận.
- R3 (parent R7; epics.md › Story 7.3; NFR-01 chỉ HTTPS, NFR-02 phần đo trên VPS, NFR-03, NFR-09 phần `/health`, NFR-10 phần Docker Compose và migrate khi deploy; architecture 8.2, 12): Dockerfile nhiều tầng cho api và admin, `docker-compose.yml` theo architecture mục 12, `docker compose up -d` trên VPS mới chạy toàn hệ thống với HTTPS; api tự chạy `prisma migrate deploy`, khóa Ed25519 mount chỉ đọc; container `backup` sao lưu DB và `uploads` 02:00 hằng ngày, giữ 14 bản; `docs/VAN-HANH.md`; `/api/health` kiểm tra DB. Đạt khi Story 7.3 đạt tiêu chí chấp nhận.
- R4 (parent R7; epics.md › Story 7.4; PRD mục 7; product-brief mục 6): Kịch bản e2e toàn trình với client tham chiếu của Story 4.1 xanh; bảng truy vết PRD mục 7 có test hoặc bước nghiệm thu đã ghi kết quả cho mọi mục, trừ phần màn hình phần mềm; không còn lỗi mức nghiêm trọng mở. Đạt khi Story 7.4 đạt tiêu chí chấp nhận.
- R5 (parent R7; epics.md › Story 7.5; PRD mục 7 A1, A2, A3, D4–D7; architecture 13 hàng "Thủ công"): Kịch bản của Story 7.4 chạy lại trên app "AI Video Factory" thật qua đủ màn hình UX mục 4; A1, A2, A3, D4–D7 có kết quả nghiệm thu; thử offline và chỉnh giờ trên app thật đã ghi kết quả. Đạt khi Story 7.5 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C1; AGENTS.md quy tắc 1; PRD mục 3; architecture 6.3, 7.1): thùng rác khách đi qua `CustomerScopeService` với `includeDeleted`, nhân viên chỉ thấy và khôi phục khách có `ownerId` = mình, ngoài phạm vi trả 404; khôi phục: ADMIN và STAFF (khách của mình), xóa vĩnh viễn: chỉ ADMIN; mỗi endpoint mới, kể cả biến thể `format=xlsx`, có dòng ma trận phạm vi.
- C2 (parent C3; AGENTS.md quy tắc 3): khôi phục khách không đổi `expiresAt`; thùng rác không phải đường đổi hạn dùng.
- C3 (parent C7; AGENTS.md quy tắc 7; PRD FR-120, FR-122): khôi phục và xóa vĩnh viễn ghi audit bằng hằng số mới ở `packages/shared/src/audit-actions.ts`; xóa vĩnh viễn không xóa `AuditLog`; không ghi mật khẩu, token, khóa.
- C4 (parent C9; AGENTS.md quy tắc 9; architecture 8.2, 12): không commit `.env`, khóa bí mật Ed25519, ảnh biên lai, bản sao lưu; khóa bí mật không nằm trong bản sao lưu tự động và chỉ mount chỉ đọc vào api.
- C5 (parent C10, C11; architecture 3, 7): lỗi theo định dạng chuẩn, mã mới ở `packages/shared` với `message` tiếng Việt; thư viện hoặc image Docker ngoài architecture mục 3 ghi lý do vào Dev Notes, ghim phiên bản (image ghim tag) và thêm dòng bảng phiên bản.
- C6 (parent C5, C8; AGENTS.md quy tắc 5, 8): kiểm thử và nghiệm thu chạy đúng với `TZ=UTC`; không đổi định dạng envelope; nghiệm thu dùng client tham chiếu của Story 4.1 và `client-sdk/PROTOCOL.md`.

## Done when

- Story 7.1–7.5 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Ma trận phạm vi e2e phủ mọi route của API (test liệt kê route báo 0 route thiếu), bộ test bảo mật của Story 7.2 xanh, `pnpm audit` không còn lỗ hổng high trở lên chưa xử lý (Story 7.2 TCCN 2, 4).
- `docker compose up -d` trên VPS mới chạy toàn hệ thống với HTTPS; khôi phục thử từ một bản sao lưu thành công; check / heartbeat p95 < 300 ms đo trên VPS (Story 7.3 TCCN 1, 3; PRD NFR-02, NFR-03).
- Kịch bản e2e toàn trình của Story 7.4 xanh với client tham chiếu của Story 4.1 (Story 7.4 TCCN 1, 4).
- Bảng truy vết PRD mục 7 đủ trong `docs/NGHIEM-THU.md`: phần không gồm màn hình phần mềm ở Story 7.4 (TCCN 2), A1, A2, A3, D4–D7 ở Story 7.5 (TCCN 2); kịch bản chạy lại và thử offline, chỉnh giờ trên app thật đã ghi kết quả (Story 7.5 TCCN 1, 3).
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).

## Boundaries

- Story 7.4 dùng client tham chiếu của Story 4.1 (epic-client-integration), không gồm màn hình phần mềm (Story 7.4 TCCN 4). Story 7.5 cần màn hình của Story 4.2–4.6 nên làm sau Epic 4; Story 7.1–7.4 không chờ Story 7.5.
- Story 7.2 tạo `docker/Caddyfile` (proxy `/api`, `/ws`, phục vụ bản build admin, CSP và header bảo mật) và cách chạy Caddy thật ở máy dev; Story 7.3 dùng lại file đó cho production (Decision 2026-12-10 ở Notes).
- Story 7.3 cần domain và VPS (PRD mục 8 câu 4): phần trên VPS do người làm (`hitl`). Story 7.4 không chờ Story 7.3.
- Ghi dữ liệu xóa mềm (khách, nhân viên, gói, mã giảm giá, thông báo app) là của Story 2.5, 1.10, 2.3, 2.6, 3.5; Epic 7 chỉ khôi phục và xóa vĩnh viễn. Phiên bản app (`AppVersion`) không có `deletedAt` nên không vào thùng rác (PRD FR-125).
- Ngoài phạm vi: tự xóa vĩnh viễn sau 90 ngày (PRD FR-125 "tắt theo mặc định"; Open question ở Story 7.1), chạy nhiều instance api hay Redis (ADR-10, architecture mục 1), sao lưu tự động ra ngoài VPS (Open question ở Story 7.3), CI/CD.
- Must not change: định dạng envelope (AGENTS.md quy tắc 8); khóa và xóa mềm khách không kết thúc phiên (Story 2.5); hành vi đã chốt của Epic 1–6, trừ ba việc bảo mật giao cho Story 7.2 (Decision 2026-12-10 ở Notes).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 7
- prd — docs/planning/PRD.md mục 3, 5.1 (FR-04), 5.14, 5.15 (FR-133), 6, 7, 8 (câu 4)
- architecture — docs/planning/architecture.md mục 1, 3, 5, 6.3, 7, 7.1 (Thùng rác), 7.4, 8.2, 8.5, 9, 11, 12, 13
- design — docs/planning/ux-design.md mục 2, 3.12, 4, 5
- brief — docs/planning/product-brief.md mục 6
- deferred — _bmad-output/initiative-license-system/deferred-work.md (mục 2, 4)
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 1.7, 2.11, 3.1, 3.8
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): epics.md › Tổng quan ghi Epic 7 phụ thuộc Epic 1–6, nhưng thứ tự đã chốt làm Epic 7 trước Epic 4. Story 7.4 cần ít nhất Story 4.1, và bảng truy vết PRD mục 7 (A1, A2, D4–D7) cần màn hình của Story 4.2–4.6.
- Decision (2026-12-03): Story 7.4 chỉ nghiệm thu phần không gồm màn hình phần mềm, dùng client tham chiếu Story 4.1 (TCCN 2, 4). Phần màn hình phần mềm (A1, A2, A3, D4–D7) tách thành Story 7.5 mới, làm sau Epic 4. epics.md › Tổng quan: Epic 7 phụ thuộc "1–3, 5, 6 và Story 4.1 (Story 7.5 cần Epic 4)". (architect-review mục 1.12)
- Decision (2026-12-10): Không cần `prd-epic`, `ux-epic`, `arch-epic`: epics.md › Epic 7 cùng PRD mục 3, 5.14, 6, 7, architecture mục 6.3, 7.1, 8.2, 11, 12, 13 và ux-design mục 2, 3.12, 4, 5 (References) đã chốt phạm vi, quyền, cách triển khai và bố cục. Câu chưa chốt ghi Open question ở Notes của story, kèm lựa chọn cho build không người giám sát.
- Decision (2026-12-10): Chia đúng 5 story của epics.md › Epic 7, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `7.2` là Story 7.2).
- Decision (2026-12-10): Thứ tự build 7.1 → 7.2 → 7.3 → 7.4 → 7.5 như epics.md. Story 7.2 sau 7.1 vì phải rà soát cả route thùng rác; Story 7.2 là story đầu tiên cần Caddy (CSP, kiểm tra sau Caddy thật, TCCN 1, 5) nên tạo `docker/Caddyfile`, Story 7.3 dùng lại file đó cho production; Story 7.4 không chờ Story 7.3 vì nghiệm thu chức năng chạy trên DB e2e; Story 7.5 sau Story 7.4 (cùng kịch bản và cùng file `docs/NGHIEM-THU.md`) và sau Story 4.2–4.6.
- Decision (2026-12-10): `after` ghim mức story. 7.1 sau 1.10 (xóa mềm nhân viên), 2.2 (`includeDeleted`, ma trận phạm vi), 2.3 (xóa mềm gói, khóa `lockPlans`), 2.5 (xóa mềm khách), 2.6 (xóa mềm mã giảm giá), 2.9 (đơn hoàn tất, ảnh biên lai), 3.2 (thiết bị, phiên, `LoginEvent`), 3.3 (`ClientSessionGuard` trả 401 cho phiên đã kết thúc), 3.5 (xóa mềm thông báo app), 5.2 (quan hệ `Notification.customer` xóa theo khách), 6.1 (`ExportService`). 7.2 sau 7.1 và trọn epic 1, 2, 3, 5, 6 (rà soát mọi endpoint). 7.3 sau 7.2 (`docker/Caddyfile`), 3.1 (`cli generate-keys`, `LICENSE_PRIVATE_KEY_PATH`), 4.1 (client tham chiếu chạy qua HTTPS ở bước trên VPS). 7.4 sau 7.1, 7.2, 4.1. 7.5 sau 7.4, 4.2–4.6. Initiative: epic 7 thêm `after` epic 1, 2, 3 cho đúng epics.md › Tổng quan.
- Decision (2026-12-10): `hitl` cho Story 7.3 (VPS, domain chưa chốt, HTTPS Let's Encrypt, khôi phục thử, đo tải trên VPS) và Story 7.5 (chạy app desktop thật trên macOS, chỉnh giờ hệ thống, offline thật; Tauri không có WebDriver trên macOS). Story 7.1, 7.2, 7.4 không `hitl`: kiểm tra thủ công ghi ở Notes của story để người dùng làm sau, build không chờ. Build không người giám sát bỏ qua hai ticket `hitl`, nên Story 7.4 không `after` Story 7.3.
- Decision (2026-12-10): Không đặt `plan_checkpoint`, `done_checkpoint`: người dùng yêu cầu build mọi epic không người giám sát, ticket nối tiếp không dừng.
- Decision (2026-12-10): `deferred-work.md` mục 2 (mật khẩu SMTP lộ khi đổi máy chủ), mục 4 (link đặt lại mật khẩu cũ vẫn dùng được) và mục hoãn trong plan Story 1.7 (ADMIN nhận link đặt lại qua email, PRD FR-04) giao Story 7.2, mỗi việc là một Open question kèm lựa chọn ở Notes của Story 7.2; ba việc này được đổi hành vi đã chốt của Story 1.6, 1.7, 1.9, 1.10. Mục 1 đã do Story 2.2 nhận, mục 3 do Story 5.1. Ghi chú của Epic 6 (thùng rác tự thêm `format=xlsx`) giao Story 7.1.
- Decision (2026-12-10): các dòng Assumption và lựa chọn của Open question ở Notes của story là mặc định cho build không người giám sát, chưa được người dùng xác nhận. Người dùng đổi ý thì sửa story trước khi build, hoặc ghi lại làm việc tiếp theo nếu story đã xong.
- Open question (initiative, PRD mục 8 câu 4): domain và VPS. Chỉ chặn bước trên VPS của Story 7.3; phần build chạy với domain đặt bằng biến môi trường.
- Waits on epic-platform-admin-users because: Story 7.1 khôi phục nhân viên đã xóa mềm (Story 1.10); Story 7.2 rà soát mọi endpoint auth, cấu hình, nhật ký (Story 1.4–1.10).
- Waits on epic-customers-orders-activation because: Story 7.1 cần xóa mềm khách, gói, mã giảm giá, `includeDeleted` và ảnh biên lai (Story 2.2, 2.3, 2.5, 2.6, 2.9); Story 7.2 rà soát mọi endpoint khách, đơn, gói, mã giảm giá.
- Waits on epic-license-api because: Story 7.1 kết thúc phiên phần mềm khi khôi phục khách và khôi phục thông báo app (Story 3.2, 3.3, 3.5); Story 7.2 rà soát mọi endpoint Client API; Story 7.3 mount khóa sinh bằng `cli generate-keys` (Story 3.1).
- Waits on epic-web-notifications because: Story 7.1 xóa thông báo web của khách bị xóa vĩnh viễn (Story 5.2); Story 7.2 rà soát mọi endpoint thông báo và WebSocket.
- Waits on epic-stats-reports because: Story 7.1 dùng `ExportService` (Story 6.1); Story 7.2 rà soát mọi endpoint thống kê và xuất Excel.
- Waits on epic-client-integration because: Story 7.3 (bước trên VPS) và Story 7.4 cần client tham chiếu (Story 4.1, không bị chặn); Story 7.5 cần Story 4.2–4.6. Epic 7 vẫn xếp trước Epic 4 (Decision 2026-12-03 ở initiative).
