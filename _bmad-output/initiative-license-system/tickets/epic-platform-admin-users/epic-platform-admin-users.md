---
type: epic
title: "Nền tảng & quản trị người dùng admin"
parent: initiative-license-system
covers: [R1]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Nền tảng & quản trị người dùng admin

## Description

Epic 1 của `docs/planning/epics.md` (Story 1.1–1.10), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Dự án chạy được, Admin đăng nhập, quản lý nhân viên, cấu hình, nhật ký (epics.md › Tổng quan).

## Requirements

- R1 (parent R1; epics.md › Story 1.1): Khung monorepo chạy được bằng `pnpm dev`; `lint`, `typecheck`, `test`, `test:e2e` chạy ở cả ba package; định dạng module và bảng phiên bản thư viện được chốt và ghi lại. Đạt khi Story 1.1 đạt tiêu chí chấp nhận.
- R2 (parent R1; epics.md › Story 1.2; FR-04 phần CLI, NFR-10): Schema DB đủ theo architecture mục 5 qua migration đầu tiên; Admin đầu tiên được tạo và đặt lại mật khẩu bằng CLI; Setting có giá trị mặc định. Đạt khi Story 1.2 đạt tiêu chí chấp nhận.
- R3 (parent R1; epics.md › Story 1.3; NFR-01): API dừng khi thiếu biến môi trường, log JSON không lộ bí mật, lỗi trả đúng định dạng chuẩn, IP thật của client được dùng sau proxy. Đạt khi Story 1.3 đạt tiêu chí chấp nhận.
- R4 (parent R1; epics.md › Story 1.4; FR-01, 02, 05, 06): Admin và nhân viên đăng nhập web admin (backend) với access token ngắn hạn và refresh token xoay vòng; sai nhiều lần bị khóa tạm theo username + IP; tài khoản tắt hoặc xóa bị chặn trong ≤ 30 giây. Đạt khi Story 1.4 đạt tiêu chí chấp nhận.
- R5 (parent R1; epics.md › Story 1.5; FR-01; UX mục 1, 2, 3.1): Người dùng đăng nhập ở `/login`, vào khung web admin có menu theo vai trò, phiên tự làm mới; giao diện `vi_VN`, giờ VN, có component hiển thị dùng chung. Đạt khi Story 1.5 đạt tiêu chí chấp nhận.
- R6 (parent R1; epics.md › Story 1.6; FR-03, FR-11): Người dùng đổi được mật khẩu khi đã đăng nhập; người bị buộc đổi mật khẩu không dùng được trang hay endpoint nào khác. Đạt khi Story 1.6 đạt tiêu chí chấp nhận.
- R7 (parent R1; epics.md › Story 1.7; FR-04, FR-133): Người dùng web admin quên mật khẩu đặt lại được qua link email khi đã cấu hình SMTP; chưa cấu hình thì được hướng dẫn liên hệ Admin. Đạt khi Story 1.7 đạt tiêu chí chấp nhận.
- R8 (parent R1; epics.md › Story 1.8; FR-120, 121, 122): Mọi thao tác thay đổi dữ liệu được ghi nhật ký không chứa bí mật; Admin lọc và xem diff trên trang Nhật ký chỉ đọc. Xuất Excel nhật ký thuộc Story 6.1. Đạt khi Story 1.8 đạt tiêu chí chấp nhận.
- R9 (parent R1; epics.md › Story 1.9; FR-130, 131, 132, 134): Admin xem và sửa cấu hình công ty (kèm logo), ngân hàng, license, SMTP; mật khẩu SMTP được mã hóa và không bao giờ trả về; người đã đăng nhập đọc được cấu hình công khai và danh sách ngân hàng. Đạt khi Story 1.9 đạt tiêu chí chấp nhận.
- R10 (parent R1; epics.md › Story 1.10; FR-10, 11, 12, 14): Admin tạo, sửa, bật / tắt, reset mật khẩu và xóa mềm nhân viên; bảng nhân viên hiện số khách, số đơn, doanh thu tháng này. FR-13 thuộc Story 2.11. Đạt khi Story 1.10 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C7; AGENTS.md quy tắc 7; architecture mục 11): mọi thao tác thay đổi dữ liệu của epic gọi `AuditService.log`, kể cả đổi / đặt lại mật khẩu, cấu hình, nhân viên; không ghi `password`, `passwordHash`, `token`, `smtp.pass`.
- C2 (parent C10): lỗi theo định dạng `{ error: { code, message, details } }`, `code` UPPER_SNAKE trong `packages/shared`, `message` tiếng Việt.
- C3 (parent C5): lưu UTC (`timestamptz`); test chạy đúng với `TZ=UTC`.
- C4 (parent C9): không commit `.env`, khóa bí mật, file tải lên.
- C5 (parent C11; architecture mục 3): công nghệ đã chốt; Story 1.1 ghi bảng phiên bản, các story sau dùng đúng bảng đó.
- C6 (architecture mục 11): Argon2id cho mọi mật khẩu; cookie refresh `Secure; HttpOnly; SameSite=Strict; Path=/api/admin/auth`.

## Done when

- Story 1.1–1.10 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).
- Admin seed đăng nhập web admin và tạo nhân viên; khi bị tắt, nhân viên bị chặn trong ≤ 30 giây (Story 1.4 TCCN 4, Story 1.10 TCCN 2).
- Nhân viên mới đăng nhập bằng mật khẩu tạm bị buộc đổi mật khẩu trước khi vào trang khác (Story 1.6 TCCN 2, Story 1.10 TCCN 1).
- Thao tác thay đổi dữ liệu của epic hiện trên trang Nhật ký, không có mật khẩu hay token (Story 1.8 TCCN 1, 4).

## Boundaries

- Xem trước QR mẫu ở trang Cấu hình chỉ bật sau Story 2.8; ô khóa công khai chỉ có nội dung sau Story 3.1 (Story 1.9 TCCN 4, 5).
- Hạ tầng xuất Excel (`ExportService`), kể cả xuất Excel nhật ký, thuộc Story 6.1 (epic-stats-reports; Story 1.8 TCCN 3).
- Nhóm cấu hình `app` thuộc Story 3.4 (`PUT /settings/app`; Story 1.9 TCCN 1).
- Ngắt socket khi tắt / xóa nhân viên thuộc Story 5.2 (TCCN 5).
- Chuyển khách giữa nhân viên (FR-13) thuộc Story 2.11.
- Touch point: `FileStorage` (bản local) và `vietqr/banks.json` do Story 1.9 tạo; Story 2.8, 2.9 dùng lại.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 1
- prd — docs/planning/PRD.md mục 5.1, 5.2, 5.13, 5.15, 6
- architecture — docs/planning/architecture.md mục 3, 4, 5, 7, 7.1, 11, 12, 13
- design — docs/planning/ux-design.md mục 1, 2, 3.1, 3.12, 5
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): Story 1.8 TCCN 3 yêu cầu `GET /audit-logs?format=xlsx`, nhưng `ExportService` chỉ có ở Story 6.1, làm sau Epic 1.
- Decision (2026-12-03): Đã bỏ `format=xlsx` khỏi Story 1.8 TCCN 3; xuất Excel nhật ký làm ở Story 6.1 (TCCN 3). Bảng phủ FR-120–122 thêm 6.1. (architect-review mục 1.12)
- Decision (2026-12-03): Không cần `prd-epic`: epics.md › Epic 1 cùng PRD, architecture và ux-design (References) đã chốt cách dùng, quy tắc và đường lỗi.
- Decision (2026-12-03): Chia đúng 10 story của epics.md › Epic 1, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `1.6` là Story 1.6). Không gộp thành vài story lớn (theo Decision cùng ngày của initiative).
- Decision (2026-12-03): Thứ tự build 1.1 → 1.2 → 1.3 → 1.4 → 1.5 → 1.8 → 1.6 → 1.9 → 1.7 → 1.10. Story 1.6, 1.7, 1.9, 1.10 phải ghi audit (C1) nên cần `AuditService` của Story 1.8; Story 1.7 đọc cấu hình SMTP đã mã hóa và dùng `POST /settings/smtp/test` cạnh nhóm `smtp` của Story 1.9.
- Open question (đã giải quyết bằng Decision ngay dưới): Story 1.10 TCCN 4 (doanh thu tháng này của nhân viên, FR-12) chờ architect-review mục 2.9: tính theo người tạo đơn hay người phụ trách hiện tại (Notes của initiative). Entry 1.10 có `unknown` tới khi có Decision.
- Decision (2026-12-05): số đơn hoàn tất và doanh thu trong tháng này (giờ VN) của nhân viên tính theo `Order.creditedToId` (nhân viên xác nhận thu tiền, hoặc người tạo đơn khi Admin xác nhận thay), không theo người phụ trách. Story 1.10 thêm migration cột `creditedToId` và index (TCCN 8); UX 3.12 có cột Số đơn tháng. PRD mục 5.10, FR-12. Hết `unknown` của entry 1.10. (architect-review mục 2.9)
