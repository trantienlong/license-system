---
type: epic
title: "Thùng rác, bảo mật & triển khai"
parent: initiative-license-system
covers: [R7]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: medium
---

# Thùng rác, bảo mật & triển khai

## Description

Epic 7 của `docs/planning/epics.md` (Story 7.1–7.5), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây. Khi lập kế hoạch story, Sofia giữ đúng danh sách đó.

## Outcome

Thùng rác, gia cố bảo mật, Docker production, sao lưu, nghiệm thu (epics.md › Tổng quan).

## Done when

- Story 7.1–7.5 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- `docker compose up -d` trên VPS mới chạy toàn hệ thống với HTTPS (Story 7.3 TCCN 1).
- Kịch bản e2e toàn trình của Story 7.4 xanh với client tham chiếu của Story 4.1 (Story 7.4 TCCN 1, 4).
- Bảng truy vết PRD mục 7 đủ: phần không gồm màn hình phần mềm ở Story 7.4 (TCCN 2), phần A1, A2, A3, D4–D7 ở Story 7.5 (TCCN 2).
- Kịch bản Story 7.4 chạy lại trên phần mềm thật; thử offline và chỉnh giờ trên phần mềm thật đã ghi kết quả (Story 7.5 TCCN 1, 3).

## Boundaries

- Story 7.4 dùng client tham chiếu của Story 4.1 (epic-client-integration), không gồm màn hình phần mềm (Story 7.4 TCCN 4).
- Story 7.5 cần màn hình của Story 4.2–4.6 (epic-client-integration), nên làm sau Epic 4; Story 7.1–7.4 không chờ Story 7.5.
- Story 7.3 cần domain và VPS (PRD mục 8 câu 4).

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 7
- prd — docs/planning/PRD.md mục 5.14, 6, 7
- architecture — docs/planning/architecture.md mục 11, 12, 13
- design — docs/planning/ux-design.md mục 3.12, 4 (Story 7.5)
- rules — AGENTS.md

## Notes

- Source conflict (đã giải quyết bằng Decision ngay dưới): epics.md › Tổng quan ghi Epic 7 phụ thuộc Epic 1–6, nhưng thứ tự đã chốt làm Epic 7 trước Epic 4. Story 7.4 cần ít nhất Story 4.1, và bảng truy vết PRD mục 7 (A1, A2, D4–D7) cần màn hình của Story 4.2–4.6.
- Decision (2026-12-03): Story 7.4 chỉ nghiệm thu phần không gồm màn hình phần mềm, dùng client tham chiếu Story 4.1 (TCCN 2, 4). Phần màn hình phần mềm (A1, A2, A3, D4–D7) tách thành Story 7.5 mới, làm sau Epic 4. epics.md › Tổng quan: Epic 7 phụ thuộc "1–3, 5, 6 và Story 4.1 (Story 7.5 cần Epic 4)". (architect-review mục 1.12)
- Waits on epic-client-integration because: Story 7.4 cần client tham chiếu (Story 4.1, không bị chặn); Story 7.5 cần Story 4.2–4.6. Epic 7 vẫn xếp trước Epic 4 (Decision 2026-12-03 ở initiative).
