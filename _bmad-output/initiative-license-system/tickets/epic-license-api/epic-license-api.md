---
type: epic
title: "License API cho phần mềm"
parent: initiative-license-system
covers: [R3]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# License API cho phần mềm

## Description

Epic 3 của `docs/planning/epics.md` (Story 3.1–3.7), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Đăng nhập, kiểm tra hạn, heartbeat, thiết bị, phiên, ký số, phiên bản, thông báo app (epics.md › Tổng quan).

## Requirements

- R1 (parent R3; epics.md › Story 3.1; FR-68, FR-134, ADR-7): Server ký phản hồi license bằng Ed25519 đúng envelope 8.1; `cli generate-keys` sinh cặp khóa `k1` và khóa dự phòng `k2`; Admin xem khóa công khai hiện hành; thiếu file khóa thì API không khởi động. Đạt khi Story 3.1 đạt tiêu chí chấp nhận.
- R2 (parent R3; epics.md › Story 3.2; FR-56, 60, 63, 64, FR-75 và FR-76 phần đăng nhập; architecture 7.3): Phần mềm đăng nhập nhận token phiên và envelope ký; giới hạn số máy, một phiên cùng lúc (`KICK_OLD` / `REJECT_NEW`), mỗi máy dùng thử một lần, `LoginEvent` cho mọi lần đăng nhập, khóa tạm khi sai 5 lần / 15 phút, cờ buộc đổi mật khẩu; bị từ chối thì chỉ ghi `LoginEvent` FAILED. Đạt khi Story 3.2 đạt tiêu chí chấp nhận.
- R3 (parent R3; epics.md › Story 3.3; FR-61, 62, FR-66 và 67 phần server, FR-25, 27 phần envelope `LOCKED` / `DELETED`, FR-76 phần check / heartbeat, FR-75 phần check bị từ chối (Open question ở Story 3.3); NFR-02): Check và heartbeat qua `ClientSessionGuard` trả envelope ký đúng thứ tự trạng thái 8.1, cộng phút sử dụng theo ngày VN, chặn phiên đã kết thúc theo lý do, 30 lần / phút / phiên, p95 < 300 ms ở 50 rps. Đạt khi Story 3.3 đạt tiêu chí chấp nhận.
- R4 (parent R3; epics.md › Story 3.4; FR-71, FR-115, D6): Admin quản lý phiên bản app và cặp phiên bản mới nhất / tối thiểu; envelope có khối `update`; app cũ hơn bản tối thiểu nhận `UPDATE_REQUIRED` trừ khi đang `DELETED`, `LOCKED`, `EXPIRED`, `PENDING_PAYMENT`; trang Phiên bản app. Đạt khi Story 3.4 đạt tiêu chí chấp nhận.
- R5 (parent R3; epics.md › Story 3.5; FR-72, 110, 111, D7): Admin và nhân viên quản lý thông báo app theo đối tượng (nhân viên chỉ "Khách của tôi", chỉ thấy thông báo của mình); envelope chứa thông báo đang hiệu lực phù hợp khách; trang Thông báo app có xem trước. Đạt khi Story 3.5 đạt tiêu chí chấp nhận.
- R6 (parent R3; epics.md › Story 3.6; FR-69, 70, 73, 74, FR-130–132 phần đọc cho phần mềm): Phần mềm đọc thông tin tài khoản, thông tin gia hạn kèm VietQR gói mặc định nội dung "GH " + mã khách, liên hệ hỗ trợ và logo công khai; đổi mật khẩu (kể cả khi bắt buộc) và đăng xuất. Đạt khi Story 3.6 đạt tiêu chí chấp nhận.
- R7 (parent R3; epics.md › Story 3.7; FR-65, FR-24 tab Thiết bị và Phiên đăng nhập, B3): Người dùng web admin trong phạm vi xem, gỡ thiết bị và đá phiên của khách ở trang chi tiết; thiết bị bị gỡ nhận `DEVICE_REVOKED` và trả lại một suất; có audit và ma trận phạm vi. Đạt khi Story 3.7 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C8; AGENTS.md quy tắc 8; architecture 8.1, 8.5): login, check, heartbeat thành công và các lỗi có cột "Envelope ký" = Có trả envelope Ed25519 đúng 8.1; mã, HTTP, thông điệp theo bảng 8.5; đổi payload phải tăng `v` và cập nhật `client-sdk/PROTOCOL.md`.
- C2 (parent C1; AGENTS.md quy tắc 1; architecture 6.3): endpoint `/api/admin/*` của epic đi qua `CustomerScopeService` (khách, thiết bị, phiên, thông báo app), ngoài phạm vi 404, có dòng ma trận phạm vi; endpoint chỉ ADMIN thì STAFF nhận 403.
- C3 (parent C2; architecture 6.2, 8.1): `status` của envelope tính theo thứ tự ưu tiên 8.1, không dùng `customerStatus`; không lưu cột trạng thái khách.
- C4 (parent C5): lưu UTC; `daysLeft` và `UsageDaily.date` theo ngày giờ VN (`vnTime`); hết hạn khi `expiresAt <= now`; test chạy đúng với `TZ=UTC`.
- C5 (parent C7, C9; architecture 8.2, 11): audit mọi thao tác thay đổi dữ liệu; không ghi mật khẩu, token phiên, khóa bí mật vào audit hay log; khóa bí mật Ed25519 không commit, không endpoint nào trả khóa bí mật.
- C6 (parent C10): lỗi theo định dạng chung; mã mới thêm vào `packages/shared` kèm thông điệp khớp bảng 8.5 và UX 4.2.
- C7 (architecture 7.3, 7.4, 11; FR-76; NFR-11): login chạy trong một transaction khóa dòng khách, kiểm tra hết rồi mới ghi; sai 5 lần / 15 phút theo username + IP; check và heartbeat 30 lần / phút / phiên; IP thật lấy sau proxy.
- C8 (parent C11; architecture 2 ADR-7, 3): ký bằng `node:crypto`; thư viện ngoài danh sách (công cụ đo tải, so sánh semver) ghi lý do vào Dev Notes và bảng phiên bản.

## Done when

- Story 3.1–3.7 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- E2E login → check → heartbeat, giới hạn máy, KICK_OLD / REJECT_NEW, khóa tài khoản thì phiên bị chặn đều xanh (architecture mục 13).
- Check / heartbeat p95 < 300 ms ở 50 rps (Story 3.3 TCCN 6; PRD NFR-02), kết quả đo ghi vào Dev Notes.
- Unit test ký và xác minh envelope, kể cả "sửa 1 byte thì xác minh thất bại", xanh (Story 3.1 TCCN 2; architecture mục 13).
- Ma trận phạm vi e2e xanh cho mọi endpoint `/api/admin/*` của epic (Story 3.7 TCCN 4; AGENTS.md quy tắc 1).
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).

## Boundaries

- Phần client của offline grace và chống chỉnh giờ (FR-66, FR-67) thuộc Story 4.1.
- Màn hình trong phần mềm thuộc Epic 4.
- Khóa và xóa mềm khách (Story 2.5) không kết thúc phiên; Story 3.3 trả envelope `LOCKED` / `DELETED` (Story 3.3 TCCN 2).
- Logo và `FileStorage` do Story 1.9 tạo; Story 3.6 chỉ đọc (Story 3.6 TCCN 3).
- `client-sdk/PROTOCOL.md` và client tham chiếu: Story 4.1 (TCCN 5). Nhúng `PUBLIC_KEYS` vào phần mềm thật: Epic 4.
- Đọc `UsageDaily`, `LoginEvent`, `ClientSession` cho thống kê, tab Lịch sử đăng nhập, tab Sử dụng: Epic 6 (Story 6.5, 6.6, 6.7).
- Thùng rác thông báo app, kết thúc phiên `ACCOUNT_DELETED` khi khôi phục khách: Story 7.1. Đo tải trên VPS thật và sao lưu khóa bí mật ngoại tuyến: Story 7.3.
- Must not change: định dạng envelope khi chưa tăng `v` (AGENTS.md quy tắc 8); cron dọn dẹp không kết thúc `ClientSession` vì lâu không heartbeat (architecture mục 9).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 3
- prd — docs/planning/PRD.md mục 5.7, 5.11, 5.12, 5.15 (FR-130–134), 6 (NFR-02)
- architecture — docs/planning/architecture.md mục 5, 6.1–6.3, 6.5, 7.1, 7.2–7.4, 8.1–8.5, 9, 11, 12, 13
- design — docs/planning/ux-design.md mục 3.5, 3.12, 4.1–4.8
- rules — AGENTS.md

## Notes

- Open question: Client API (`/api/client/*`) không có người dùng web admin nên không gọi được `CustomerScopeService` và không vào được ma trận `asStaff` / `asAdmin`, trong khi AGENTS.md quy tắc 1 đòi mọi endpoint mới có dòng ma trận. Phương án: (a) phạm vi của Client API là khách của phiên (`ClientSessionGuard`); mỗi story client có e2e chứng minh phiên của khách K không đọc hay ghi được dữ liệu khách khác và token admin bị 401; ma trận chỉ nhận `/api/admin/*`; (b) thêm dòng ma trận cho endpoint client với ba actor admin nhận 401; (c) mở rộng `CustomerScopeService` cho "người dùng" là khách. Build không người giám sát làm theo (a). Liên quan Story 3.2, 3.3, 3.6.
- Assumption: đăng nhập, check, heartbeat, đăng xuất của phần mềm không ghi `AuditLog`; `LoginEvent` và `ClientSession` (kèm `endReason`) là bản ghi, giống đăng nhập web admin ở Story 1.4. Đổi mật khẩu của khách (Story 3.6) và mọi thao tác trên web admin vẫn ghi audit. Liên quan Story 3.2, 3.3, 3.6.
- Decision (2026-12-10): Không cần `prd-epic`, `ux-epic`, `arch-epic`: epics.md › Epic 3 cùng PRD, architecture và ux-design (References) đã chốt hợp đồng API, envelope, bảng mã và màn hình. Câu chưa chốt ghi Open question ở Notes của story, kèm lựa chọn cho build không người giám sát.
- Decision (2026-12-10): Chia đúng 7 story của epics.md › Epic 3, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `3.2` là Story 3.2).
- Decision (2026-12-10): Thứ tự build 3.1 → 3.3 → 3.2 → 3.4 → 3.5 → 3.6 → 3.7. Story 3.3 làm trước 3.2 vì TCCN 3 và 6 của 3.2 kiểm "lần check kế tiếp" và "mọi endpoint client khác" bằng check của 3.3; Story 3.3 kiểm bằng phiên và thiết bị tạo thẳng qua Prisma (như Story 2.5).
- Decision (2026-12-10): Envelope v1: Story 3.3 dựng bộ xây payload đủ mọi khóa của architecture 8.1 (`update` không bắt buộc, `announcements` rỗng); Story 3.2 dùng lại cho envelope đăng nhập và envelope kèm lỗi; Story 3.4 điền `update`, Story 3.5 điền `announcements`. Không story nào thêm hay bỏ khóa (AGENTS.md quy tắc 8).
- Decision (2026-12-10): `403 MUST_CHANGE_PASSWORD` ở `ClientSessionGuard` thuộc Story 3.2 (TCCN 6); ngoại lệ cho change-password và logout thuộc Story 3.6, nơi tạo hai endpoint này.
- Decision (2026-12-10): `after` theo làn sửa chung code: 3.2 sau 3.3 (guard, bộ xây envelope); 3.4 sau 3.2, 3.3 (bộ xây dùng chung cho login và check); 3.5 sau 3.4 (cùng sửa bộ xây); 3.6 sau 3.2, 3.3 (module `client-auth`, guard) và sau 3.4 (dùng chung bộ tính trạng thái); 3.7 sau 3.2, 3.3 (trả suất và `DEVICE_REVOKED` kiểm bằng login và check) và sau 2.12 (cùng sửa trang chi tiết khách); 3.1 sau 2.8 (cùng sửa trang Cấu hình và `settings-page.test.tsx`: 2.8 bật xem trước QR, 3.1 nối card Khóa công khai). Ghim chéo epic: 1.9 (3.1, 3.3, 3.4, 3.6), 2.1 (3.3), 2.5 (3.3, 3.7), 2.4 và 2.10 (3.2), 2.3 (3.5, 3.6), 2.8 và 2.9 (3.6). File đăng ký chỉ thêm dòng (`error-codes.ts`, `messages.vi.ts`, `audit-actions.ts`, `router.tsx`, `navigation.ts`, `apps/api/src/app.module.ts`, e2e ma trận phạm vi) không tính là va chạm.
- Decision (2026-12-10): Story 3.1 TCCN 5: phần "khóa công khai `k2` được nhúng sẵn cùng `k1` trong `PUBLIC_KEYS` của phần mềm" chỉ kiểm được khi có phần mềm (Story 4.1, Epic 4). Story 3.1 kiểm phần server: sinh được `k2`; với `LICENSE_ACTIVE_KID=k2` envelope mang `kid` `k2` và xác minh được bằng danh sách khóa công khai `{k1, k2}`.
- Decision (2026-12-10): `client-sdk/PROTOCOL.md` thuộc Story 4.1 TCCN 5. `client-sdk/README.md` ghi "Story 3.1 và 4.1"; epics.md thắng, Epic 3 không tạo file này.
- Decision (2026-12-10): Không ticket nào `hitl`. Đo p95 trên VPS thật (Story 7.3, 7.4), quét QR gia hạn bằng app ngân hàng (Story 3.6) và so xem trước thông báo với phần mềm thật (Story 7.5) ghi ở Notes của story để người dùng làm sau; build không chờ.
- Decision (2026-12-10): Không đặt `plan_checkpoint`, `done_checkpoint`: người dùng yêu cầu build mọi epic không người giám sát, ticket nối tiếp không dừng.
- Decision (2026-12-10): Endpoint chỉ ADMIN của epic (khóa công khai, phiên bản app, `/settings/app`) có dòng ma trận phạm vi với STAFF nhận 403. `deferred-work.md` không có mục nào thuộc Epic 3.
