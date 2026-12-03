---
type: epic
title: "Nền tảng & quản trị người dùng admin"
parent: initiative-license-system
covers: [R1]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: medium
---

# Nền tảng & quản trị người dùng admin

## Description

Epic 1 của `docs/planning/epics.md` (Story 1.1–1.10), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Dự án chạy được, Admin đăng nhập, quản lý nhân viên, cấu hình, nhật ký (epics.md › Tổng quan).

## Done when

- Story 1.1–1.10 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- `pnpm lint && pnpm typecheck && pnpm test` xanh (AGENTS.md › Kiểm thử).
- Admin seed đăng nhập web admin và tạo nhân viên; khi bị tắt, nhân viên bị chặn trong ≤ 30 giây (Story 1.4 TCCN 4, Story 1.10 TCCN 2).

## Boundaries

- Xem trước QR mẫu ở trang Cấu hình chỉ bật sau Story 2.8; ô khóa công khai chỉ có nội dung sau Story 3.1 (Story 1.9 TCCN 4, 5).
- Hạ tầng xuất Excel (`ExportService`) thuộc Story 6.1 (epic-stats-reports).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 1
- architecture — docs/planning/architecture.md mục 3, 4, 5, 7.1, 11, 12
- design — docs/planning/ux-design.md mục 2, 3.1, 3.12
- rules — AGENTS.md

## Notes

- Source conflict: Story 1.8 TCCN 3 yêu cầu `GET /audit-logs?format=xlsx`, nhưng `ExportService` chỉ có ở Story 6.1, làm sau Epic 1.
- Decision (2026-12-03): Đã bỏ `format=xlsx` khỏi Story 1.8 TCCN 3; xuất Excel nhật ký làm ở Story 6.1 (TCCN 3). Bảng phủ FR-120–122 thêm 6.1. (architect-review mục 1.12)
