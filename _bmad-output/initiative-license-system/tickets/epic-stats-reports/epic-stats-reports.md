---
type: epic
title: "Thống kê & báo cáo"
parent: initiative-license-system
covers: [R6]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: medium
---

# Thống kê & báo cáo

## Description

Epic 6 của `docs/planning/epics.md` (Story 6.1–6.8), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Dashboard, doanh thu, sử dụng, đăng nhập, theo tài khoản, lịch hết hạn, hoa hồng, Excel (epics.md › Tổng quan).

## Done when

- Story 6.1–6.8 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Mọi thống kê đúng phạm vi vai trò và xuất được Excel (PRD mục 5.10).
- Số liệu doanh thu đúng với dữ liệu mẫu cố định, kể cả đơn ở ranh giới 00:00 giờ VN (Story 6.3 TCCN 4).

## Boundaries

- Hoa hồng tính cho người tạo đơn là mặc định, câu hỏi còn mở (PRD mục 8 câu 3; AGENTS.md: không tự quyết). Tỉ lệ lấy `Order.commissionRate` do Story 2.9 chốt (Story 6.8 TCCN 1).
- Xuất Excel nhật ký (bỏ khỏi Story 1.8) làm ở Story 6.1 (TCCN 3).
- Story 6.4 đổi đích nút [Xem danh sách] của hộp thoại tóm tắt ở Story 5.3 (Story 6.4 TCCN 4).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 6
- prd — docs/planning/PRD.md mục 5.10
- architecture — docs/planning/architecture.md mục 7 (phân trang, `format=xlsx`), 10
- design — docs/planning/ux-design.md mục 3.2, 3.9, 3.10
- rules — AGENTS.md

## Notes

- Open question: architect-review mục 2.9 (chờ PM), doanh thu "theo nhân viên" tính theo người tạo đơn hay người phụ trách hiện tại; ghi ở Notes của initiative. Liên quan Story 6.2, 6.3.
- Decision (2026-12-05): doanh thu, số đơn và hoa hồng theo nhân viên tính theo `Order.creditedToId` (nhân viên xác nhận thu tiền, hoặc người tạo đơn khi Admin xác nhận thay; chốt lúc xác nhận), thay cho mặc định "người tạo đơn" ghi ở Boundaries; số liệu về khách vẫn theo người phụ trách. Cột và index có từ Story 1.10. PRD mục 5.10, FR-106; architecture 6.3, mục 10; Story 6.2 TCCN 5, 6.3 TCCN 5, 6.8 TCCN 1–2. (architect-review mục 2.9)
