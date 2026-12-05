---
type: epic
title: "Khách hàng, gói, đơn hàng & kích hoạt"
parent: initiative-license-system
covers: [R2]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: high
---

# Khách hàng, gói, đơn hàng & kích hoạt

## Description

Epic 2 của `docs/planning/epics.md` (Story 2.1–2.13), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Tạo khách, bán gói, VietQR, xác nhận thu tiền, gia hạn, phiếu thu (epics.md › Tổng quan).

## Done when

- Story 2.1–2.13 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Ma trận phạm vi e2e xanh cho mọi endpoint của epic (Story 2.2 TCCN 2).
- Luồng H1 "Bán mới" chạy trên web admin tới bước xác nhận đã thu (PRD mục 4 H1); hai lần xác nhận song song chỉ một thành công (Story 2.9 TCCN 3, 4).
- Kiểm thử thủ công VietQR với ít nhất 2 app ngân hàng đã ghi vào Dev Notes (Story 2.8 TCCN 4).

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
- Open question: các mục architect-review chờ PM chạm Epic 2 (1.10, 1.13, 2.4, 2.5, 3.13) ghi ở Notes của initiative; story liên quan để `refined: false` tới khi có Decision.
- Decision (2026-12-05): đã chốt cả năm mục, chi tiết ở Notes của initiative. 1.10: khách dùng thử tính vào "sắp hết hạn" ở mọi nơi và vẫn được đếm ở "Dùng thử" (Story 2.1 TCCN 4, 2.10 TCCN 5). 1.13: `maxDevices = max(hiện tại, gói)` (Story 2.9 TCCN 11). 2.4: đặt hạn theo ngày, 23:59:59 giờ VN, cho phép quá khứ, không đổi `firstActivatedAt` / `isTrial` (Story 2.11 TCCN 1, 5). 2.5: hiệu lực mã chốt lúc tạo đơn, xác nhận chỉ kiểm tra lượt (Story 2.6 TCCN 5, 2.7 TCCN 6, 2.9 TCCN 12). 3.13: chấp nhận (Story 2.1 TCCN 4). Thêm 2.9: lúc xác nhận ghi `creditedToId` (nhân viên xác nhận, hoặc người tạo đơn khi Admin xác nhận) và `commissionRate` của người đó (Story 2.9 TCCN 9, 13; cột do Story 1.10 thêm).
