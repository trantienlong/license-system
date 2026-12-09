---
type: epic
title: "Khách hàng, gói, đơn hàng & kích hoạt"
parent: initiative-license-system
covers: [R2]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Khách hàng, gói, đơn hàng & kích hoạt

## Description

Epic 2 của `docs/planning/epics.md` (Story 2.1–2.13), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Tạo khách, bán gói, VietQR, xác nhận thu tiền, gia hạn, phiếu thu (epics.md › Tổng quan).

## Requirements

- R1 (parent R2; epics.md › Story 2.1; FR-23, FR-46): Bộ hàm thời gian giờ VN (`computeNewExpiry`, `daysLeft`, `vnDate`, `vnStartOfDay`, `endOfVnDay`) và `customerStatus` cho kết quả như nhau ở mọi múi giờ máy chủ; khách thử còn ≤ `warnDays` ngày là `EXPIRING_SOON`. Đạt khi Story 2.1 đạt tiêu chí chấp nhận.
- R2 (parent R2; epics.md › Story 2.2; PRD mục 3, A6): `CustomerScopeService` là cổng duy nhất cho truy vấn khách và đơn; nhân viên chỉ thấy khách mình phụ trách, ngoài phạm vi 404; e2e có ma trận phạm vi; nhận việc hoãn của Story 1.10 (`StaffService`, `/staff*` vào ma trận). Đạt khi Story 2.2 đạt tiêu chí chấp nhận.
- R3 (parent R2; epics.md › Story 2.3; FR-30, 31, 32): Admin quản lý gói và thứ tự, một gói mặc định khi gia hạn; nhân viên chỉ đọc gói đang bán; ngừng bán hay xóa không ảnh hưởng đơn cũ. Bảng giá cho phần mềm thuộc Story 3.6. Đạt khi Story 2.3 đạt tiêu chí chấp nhận.
- R4 (parent R2; epics.md › Story 2.4; FR-20, 22, 23): Tạo khách chưa kích hoạt và danh sách khách trong phạm vi có tìm, lọc, số đếm thẻ, trạng thái và số ngày còn lại do server tính. Xuất Excel thuộc Story 6.1. Đạt khi Story 2.4 đạt tiêu chí chấp nhận.
- R5 (parent R2; epics.md › Story 2.5; FR-24 tab Thông tin và Nhật ký, FR-25, 26, 27): Chi tiết khách, sửa, khóa / mở khóa có lý do, reset mật khẩu kết thúc mọi phiên, xóa mềm, nhật ký của khách; các tab khác thuộc Story 2.12, 3.7, 6.5, 6.6. Đạt khi Story 2.5 đạt tiêu chí chấp nhận.
- R6 (parent R2; epics.md › Story 2.6; FR-50): Admin quản lý mã giảm giá; kiểm tra mã trả số tiền giảm hoặc lý do; `calcDiscount` làm tròn xuống, không âm. Đạt khi Story 2.6 đạt tiêu chí chấp nhận.
- R7 (parent R2; epics.md › Story 2.7; FR-21a, 40, 41, 43, FR-50 phần tạo đơn): Báo giá không ghi DB, đơn chờ có mã chuyển khoản duy nhất, tạo khách Chờ thanh toán trong một transaction, hủy đơn chờ, hiệu lực mã giảm giá chốt lúc tạo đơn. Đạt khi Story 2.7 đạt tiêu chí chấp nhận.
- R8 (parent R2; epics.md › Story 2.8; FR-42, ADR-11): Ảnh VietQR đúng chuẩn NAPAS và Modal QR; quét bằng ít nhất 2 app ngân hàng thật là kiểm thử thủ công trước khi đóng epic; bật xem trước QR mẫu ở trang Cấu hình (Story 1.9 TCCN 4). Đạt khi Story 2.8 đạt tiêu chí chấp nhận.
- R9 (parent R2; epics.md › Story 2.9; FR-21b, 44, 45, 46, 49, FR-50 phần xác nhận, FR-94 phần ghi bản ghi; C4; NFR-11): Xác nhận đã thu áp hạn mới trong một transaction khóa dòng, an toàn khi song song; ảnh biên lai, `creditedToId` và `commissionRate`, thông báo `ORDER_COMPLETED_BY_STAFF`; kích hoạt ngay và gia hạn nhanh dùng chung luồng. Đạt khi Story 2.9 đạt tiêu chí chấp nhận.
- R10 (parent R2; epics.md › Story 2.10; FR-21c, 55, 57): Tạo khách dùng thử không tạo đơn, Tag Dùng thử, đơn đầu tiên chuyển sang trả phí cộng nối tiếp hạn thử. Chặn dùng thử lặp thuộc Story 3.2. Đạt khi Story 2.10 đạt tiêu chí chấp nhận.
- R11 (parent R2; epics.md › Story 2.11; FR-13, 47, 48): Admin đặt hạn tùy chỉnh theo ngày kèm lý do, void đơn hoàn tất mới nhất khôi phục khách từ `prevState`, chuyển người phụ trách một hay nhiều khách. Đạt khi Story 2.11 đạt tiêu chí chấp nhận.
- R12 (parent R2; epics.md › Story 2.12; FR-24 tab Giao dịch, FR-51, 53, C3): Lịch sử giao dịch của khách và danh sách đơn trong phạm vi có lọc, nút theo trạng thái, ảnh biên lai chỉ trả trong phạm vi. Xuất Excel đơn thuộc Story 6.1. Đạt khi Story 2.12 đạt tiêu chí chấp nhận.
- R13 (parent R2; epics.md › Story 2.13; FR-52, C10): Phiếu thu PDF A5 tiếng Việt có dấu cho đơn hoàn tất, số tiền bằng chữ, đơn `VOIDED` có dấu "ĐÃ HỦY". Đạt khi Story 2.13 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C1; AGENTS.md quy tắc 1; architecture 6.3): mọi truy vấn, thao tác về khách và đơn qua `CustomerScopeService`, ngoài phạm vi 404; mỗi endpoint mới thêm dòng vào ma trận phạm vi, kể cả endpoint chỉ ADMIN (STAFF nhận 403).
- C2 (parent C2; architecture 6.2): không lưu cột trạng thái khách; dùng `customerStatus()` và điều kiện SQL tương đương.
- C3 (parent C3; architecture 6.1, 6.4): hạn dùng chỉ đổi qua `OrdersService.confirm`, `OrdersService.void`, `CustomersService.setExpiry`, tạo khách dùng thử; luôn dùng `computeNewExpiry()`, riêng `setExpiry` dùng `endOfVnDay()`.
- C4 (parent C4; architecture 6.4): xác nhận đơn trong một transaction có `SELECT … FOR UPDATE`; khóa theo thứ tự `Order` → `Customer` → `DiscountCode` → `Counter`.
- C5 (parent C5, C6): lưu UTC, ngày nghiệp vụ theo giờ VN, test đúng với `TZ=UTC`; tiền là số nguyên VND, hiển thị bằng `formatVnd()` / `Money`.
- C6 (parent C7): mọi thao tác thay đổi dữ liệu gọi `AuditService.log` với hằng số ở `packages/shared/src/audit-actions.ts`, đặt `customerId` khi thao tác về một khách hoặc đơn của khách; không ghi mật khẩu, mật khẩu tạm, hash.
- C7 (parent C9, C10): không commit ảnh biên lai, `.env`; lỗi theo định dạng chuẩn, mã mới thêm vào `packages/shared`.
- C8 (parent C11; architecture mục 3): `qrcode`, `pdfmake`, `multer` có trong danh sách; thư viện khác ghi lý do vào Dev Notes và dòng bảng phiên bản.

## Done when

- Story 2.1–2.13 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Ma trận phạm vi e2e xanh cho mọi endpoint của epic (Story 2.2 TCCN 2).
- Luồng H1 "Bán mới" chạy trên web admin tới bước xác nhận đã thu (PRD mục 4 H1); hai lần xác nhận song song chỉ một thành công (Story 2.9 TCCN 3, 4).
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).
- Kiểm thử thủ công VietQR với ít nhất 2 app ngân hàng đã ghi vào Dev Notes (Story 2.8 TCCN 4). Người dùng làm sau khi build xong (xem Notes); build không chờ bước này.

## Boundaries

- Chặn dùng thử lặp trên cùng máy thuộc Story 3.2 (Story 2.10 TCCN 4).
- License API trả `EXPIRED` khi hết hạn mà chưa xác nhận: kiểm tra ở Epic 3 (Story 2.9 TCCN 7).
- Story 2.9 ghi trực tiếp bản ghi `Notification` `ORDER_COMPLETED_BY_STAFF` (Story 2.9 TCCN 8); phát realtime thuộc Story 5.1 (TCCN 3).
- Khóa và xóa mềm khách không kết thúc phiên; phần mềm nhận envelope `LOCKED` / `DELETED` ở lần check / heartbeat kế tiếp: kiểm tra ở Story 3.3 (Story 2.5 TCCN 3, 5).
- `FileStorage` (bản local) và `vietqr/banks.json` do Story 1.9 tạo; Story 2.8, 2.9 dùng lại (Story 1.9 TCCN 3, 7).
- Báo cáo hoa hồng thuộc Story 6.8; Story 2.9 chỉ chốt `commissionRate` vào đơn lúc xác nhận (Story 2.9 TCCN 9).
- Xuất Excel khách và đơn thuộc Story 6.1.
- Must not change: hạn dùng chỉ đổi qua các đường ở AGENTS.md quy tắc 3.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R2)
- epics — docs/planning/epics.md › Epic 2
- prd — docs/planning/PRD.md mục 3, 4 (H1, H2), 5.3–5.6
- architecture — docs/planning/architecture.md mục 5, 6.1–6.6, 7.1
- design — docs/planning/ux-design.md mục 1, 3.3–3.8, 3.12
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): architecture 6.4 bước 9 tạo thông báo `ORDER_COMPLETED_BY_STAFF` trong Story 2.9, nhưng module thông báo (Story 5.1) làm sau Epic 2.
- Decision (2026-12-03): Story 2.9 ghi trực tiếp bản ghi `Notification` `ORDER_COMPLETED_BY_STAFF` (bảng có từ Story 1.2; Story 2.9 TCCN 8, architecture 6.4 bước 9); Story 5.1 chỉ bổ sung phát realtime (Story 5.1 TCCN 3). (architect-review mục 1.12)
- Open question (đã giải quyết bằng Decision ngay dưới): các mục architect-review chờ PM chạm Epic 2 (1.10, 1.13, 2.4, 2.5, 3.13) ghi ở Notes của initiative; story liên quan để `refined: false` tới khi có Decision.
- Decision (2026-12-05): đã chốt cả năm mục, chi tiết ở Notes của initiative. 1.10: khách dùng thử tính vào "sắp hết hạn" ở mọi nơi và vẫn được đếm ở "Dùng thử" (Story 2.1 TCCN 4, 2.10 TCCN 5). 1.13: `maxDevices = max(hiện tại, gói)` (Story 2.9 TCCN 11). 2.4: đặt hạn theo ngày, 23:59:59 giờ VN, cho phép quá khứ, không đổi `firstActivatedAt` / `isTrial` (Story 2.11 TCCN 1, 5). 2.5: hiệu lực mã chốt lúc tạo đơn, xác nhận chỉ kiểm tra lượt (Story 2.6 TCCN 5, 2.7 TCCN 6, 2.9 TCCN 12). 3.13: chấp nhận (Story 2.1 TCCN 4). Thêm 2.9: lúc xác nhận ghi `creditedToId` (nhân viên xác nhận, hoặc người tạo đơn khi Admin xác nhận) và `commissionRate` của người đó (Story 2.9 TCCN 9, 13; cột do Story 1.10 thêm).

- Decision (2026-12-09): Không cần `prd-epic`, `ux-epic`, `arch-epic`: epics.md › Epic 2 cùng PRD, architecture và ux-design (References) đã chốt cách dùng, quy tắc và đường lỗi. Câu chưa chốt ghi Open question ở Notes của story, kèm lựa chọn cho build không người giám sát.
- Decision (2026-12-09): Chia đúng 13 story của epics.md › Epic 2, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `2.6` là Story 2.6).
- Decision (2026-12-09): Thứ tự build 2.1 → 2.2 → … → 2.11 → 2.13 → 2.12. Story 2.13 làm trước 2.12 vì tab Giao dịch (Story 2.12 TCCN 1) cần nút Phiếu thu PDF.
- Decision (2026-12-09): `after` theo làn sửa chung file: 2.2 sau 2.1 (2.1 được chuyển `vnMonthRange` khỏi `apps/api/src/modules/staff/staff-month.ts`, 2.2 sửa `StaffService`), 2.7 sau 2.5 và 2.11 sau 2.10 (cùng sửa `CustomersService` và trang khách), 2.13 sau 2.11 (test đơn `VOIDED`). File đăng ký chỉ thêm dòng (`audit-actions.ts`, `error-codes.ts`, `messages.vi.ts`, `router.tsx`, e2e ma trận phạm vi) không tính là va chạm.
- Decision (2026-12-09): Không ticket nào `hitl`. Quét VietQR bằng app ngân hàng (Story 2.8) và in thử phiếu thu A5 (Story 2.13) ghi ở Notes của story để người dùng làm sau; build không chờ.
- Decision (2026-12-09): Không đặt `plan_checkpoint`, `done_checkpoint`: người dùng yêu cầu build mọi epic không người giám sát, ticket nối tiếp không dừng.
- Decision (2026-12-09): Story 2.2 nhận việc hoãn số 1 của `deferred-work.md` (hai truy vấn khách của `StaffService` qua `CustomerScopeService`, `/staff*` vào ma trận). Story 2.8 bật xem trước QR mẫu ở trang Cấu hình (Story 1.9 TCCN 4).
- Decision (2026-12-09): Endpoint chỉ ADMIN của epic (gói, mã giảm giá, đặt hạn, void, chuyển người phụ trách) có dòng trong ma trận phạm vi với STAFF nhận 403.
