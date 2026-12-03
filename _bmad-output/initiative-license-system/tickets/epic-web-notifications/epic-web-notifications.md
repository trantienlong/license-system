---
type: epic
title: "Thông báo trên web"
parent: initiative-license-system
covers: [R5]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: medium
---

# Thông báo trên web

## Description

Epic 5 của `docs/planning/epics.md` (Story 5.1–5.3), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Cảnh báo trước 2 ngày, chuông realtime, hộp thoại khi đăng nhập (epics.md › Tổng quan).

## Done when

- Story 5.1–5.3 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Nhân viên B không bao giờ nhận thông báo về khách của A (Story 5.1 TCCN 4).
- Cron chạy lại không tạo trùng thông báo (Story 5.1 TCCN 2).

## Boundaries

- Nút [Xem danh sách] ở Story 5.3 tạm mở Danh sách khách với bộ lọc tương ứng; đổi đích sang Lịch hết hạn thuộc Story 6.4 (TCCN 4).
- Bản ghi `ORDER_COMPLETED_BY_STAFF` do Story 2.9 ghi; Story 5.1 chỉ bổ sung phát realtime (Story 5.1 TCCN 3).
- Tắt / xóa nhân viên thuộc Story 1.10; Story 5.2 chỉ ngắt socket của họ (Story 5.2 TCCN 5).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 5
- prd — docs/planning/PRD.md mục 5.9
- architecture — docs/planning/architecture.md mục 7.1 (WebSocket), 9
- design — docs/planning/ux-design.md mục 3.1, 3.11
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): Story 5.3 TCCN 2 mở trang Lịch hết hạn, nhưng trang này chỉ có ở Story 6.4 (Epic 6, làm sau Epic 5).
- Decision (2026-12-03): Story 5.3 TCCN 2 tạm mở Danh sách khách với bộ lọc tương ứng; Story 6.4 TCCN 4 đổi đích sang Lịch hết hạn, tab tương ứng. (architect-review mục 1.12)
