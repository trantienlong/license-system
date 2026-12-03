---
type: epic
title: "License API cho phần mềm"
parent: initiative-license-system
covers: [R3]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: high
---

# License API cho phần mềm

## Description

Epic 3 của `docs/planning/epics.md` (Story 3.1–3.7), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Đăng nhập, kiểm tra hạn, heartbeat, thiết bị, phiên, ký số, phiên bản, thông báo app (epics.md › Tổng quan).

## Done when

- Story 3.1–3.7 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- E2E login → check → heartbeat, giới hạn máy, KICK_OLD / REJECT_NEW, khóa tài khoản thì phiên bị chặn đều xanh (architecture mục 13).
- Check / heartbeat p95 < 300 ms ở 50 rps (Story 3.3 TCCN 6; PRD NFR-02).

## Boundaries

- Phần client của offline grace và chống chỉnh giờ (FR-66, FR-67) thuộc Story 4.1.
- Màn hình trong phần mềm thuộc Epic 4.
- Khóa và xóa mềm khách (Story 2.5) không kết thúc phiên; Story 3.3 trả envelope `LOCKED` / `DELETED` (Story 3.3 TCCN 2).
- Logo và `FileStorage` do Story 1.9 tạo; Story 3.6 chỉ đọc (Story 3.6 TCCN 3).
- Must not change: định dạng envelope khi chưa tăng `v` (AGENTS.md quy tắc 8).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R3)
- epics — docs/planning/epics.md › Epic 3
- prd — docs/planning/PRD.md mục 5.7, 5.11, 5.12
- architecture — docs/planning/architecture.md mục 7.2–7.4, 8.1–8.3, 8.5 (bảng mã trạng thái), 11
- design — docs/planning/ux-design.md mục 3.5, 3.12
- rules — AGENTS.md
