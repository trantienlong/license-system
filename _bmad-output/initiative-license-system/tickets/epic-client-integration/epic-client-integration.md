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

Epic 4 của `docs/planning/epics.md` (Story 4.1–4.6), lấy nguyên. Story 4.1 (thư viện client tham chiếu TypeScript) làm được ngay sau Epic 3. Story 4.2–4.6 tích hợp vào app desktop Tauri "AI Video Factory" trên macOS (nền tảng đã chốt 2026-12-09, xem Notes); ngôn ngữ SDK chốt khi chia epic.

## Outcome

Màn hình đăng nhập, license gate, thông tin tài khoản, hết hạn, cập nhật (epics.md › Tổng quan).

## Done when

- Story 4.1–4.6 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Luồng khởi động UX 4.1 chạy trên phần mềm thật; không đường nào vào chức năng chính mà không qua gate (Story 4.3 TCCN 1).
- Thử offline và chỉnh giờ trên client đã ghi kết quả (architecture mục 13, hàng "Thủ công").

## Boundaries

- Trước khi chia Story 4.2–4.6: John (`bmad-agent-pm`) ghi nền tảng đã chốt vào PRD mục 8 câu 1 và thay "phần mềm" trong epics.md › Epic 4 (khối ⚠) bằng công nghệ cụ thể; Winston (`bmad-agent-architect`) chốt ngôn ngữ SDK và cập nhật architecture 8.4, 14 theo nền tảng đó.- Must not change: định dạng envelope (AGENTS.md quy tắc 8); `client-sdk/PROTOCOL.md` là bản sao architecture mục 8, kèm bảng mã 8.5.
- Nghiệm thu toàn trình thuộc epic-trash-security-deploy: Story 7.4 dùng client tham chiếu của Story 4.1; Story 7.5 nghiệm thu màn hình của Story 4.2–4.6.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 4
- prd — docs/planning/PRD.md mục 5.7, 5.8, 8
- architecture — docs/planning/architecture.md mục 8, 14
- design — docs/planning/ux-design.md mục 4
- rules — AGENTS.md
- client — ../src_code (repo git riêng của app "AI Video Factory"): `README.md`, `apps/desktop/package.json`, `apps/desktop/src-tauri/`, `apps/ai-engine/`

## Notes

- Open question (đã giải quyết bằng Decision ngay dưới): nền tảng và ngôn ngữ của phần mềm khách hàng (PRD mục 8 câu 1). Chặn Story 4.2–4.6.
- Decision (2026-12-09): phần mềm khách hàng là app desktop "AI Video Factory" ở `../src_code` (repo git riêng). Ứng dụng Tauri 2: giao diện React 19 + TypeScript + Vite (`apps/desktop`), lõi Rust (`apps/desktop/src-tauri`), kèm `ai-engine` Python (FastAPI, `apps/ai-engine`); chỉ build cho macOS trên Apple Silicon. Đã đối chiếu `README.md` và các `package.json` của repo đó. Hết chặn Story 4.2–4.6; thứ tự epic trong `tickets.toml` giữ nguyên. Ghi cùng ngày ở Notes của initiative.
- Open question: SDK license viết bằng TypeScript chạy trong webview hay Rust trong lõi Tauri. Câu trả lời quyết định chỗ xác minh Ed25519, lấy dấu vân tay và lưu token (architecture 8.4, 14). Chốt khi chia và làm kiến trúc Epic 4 (Winston, `bmad-agent-architect`), không tự quyết (người dùng, 2026-12-09).
