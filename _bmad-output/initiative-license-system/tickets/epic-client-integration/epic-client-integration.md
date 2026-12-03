---
type: epic
title: "Tích hợp vào phần mềm"
parent: initiative-license-system
covers: [R4]
sources:
  - docs/planning/epics.md
companions: []
refined: false
risk: high
---

# Tích hợp vào phần mềm

## Description

Epic 4 của `docs/planning/epics.md` (Story 4.1–4.6), lấy nguyên. Story 4.1 (thư viện client tham chiếu TypeScript) làm được ngay sau Epic 3. Story 4.2–4.6 bị chặn cho tới khi chốt nền tảng phần mềm khách hàng (PRD mục 8 câu 1).

## Outcome

Màn hình đăng nhập, license gate, thông tin tài khoản, hết hạn, cập nhật (epics.md › Tổng quan).

## Done when

- Story 4.1–4.6 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Luồng khởi động UX 4.1 chạy trên phần mềm thật; không đường nào vào chức năng chính mà không qua gate (Story 4.3 TCCN 1).
- Thử offline và chỉnh giờ trên client đã ghi kết quả (architecture mục 13, hàng "Thủ công").

## Boundaries

- Story 4.2–4.6 chờ PRD mục 8 câu 1; khi chốt, John (`bmad-agent-pm`) cập nhật PRD mục 8, architecture 8.4 và Epic 4 trước khi chia story.
- Must not change: định dạng envelope (AGENTS.md quy tắc 8); `client-sdk/PROTOCOL.md` là bản sao architecture mục 8, kèm bảng mã 8.5.
- Nghiệm thu toàn trình thuộc epic-trash-security-deploy: Story 7.4 dùng client tham chiếu của Story 4.1; Story 7.5 nghiệm thu màn hình của Story 4.2–4.6.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 4
- prd — docs/planning/PRD.md mục 5.7, 5.8, 8
- architecture — docs/planning/architecture.md mục 8, 14
- design — docs/planning/ux-design.md mục 4
- rules — AGENTS.md

## Notes

- Open question: nền tảng và ngôn ngữ của phần mềm khách hàng (PRD mục 8 câu 1). Chặn Story 4.2–4.6.
