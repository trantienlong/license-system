# CLAUDE.md

@AGENTS.md

## Ghi chú riêng cho Claude Code
- Luôn trả lời người dùng bằng tiếng Việt.
- Dự án dùng phương pháp **BMad**. Nếu chưa rõ bước tiếp theo, gọi skill `bmad` (gõ `/bmad`) để hỏi.
- Tài liệu kế hoạch đã có sẵn trong `docs/planning/`. Không tạo lại PRD hay kiến trúc từ đầu. Nếu cần sửa thì sửa trực tiếp file đó và nói rõ đã sửa gì.
- Mỗi story nên làm trong một cuộc chat mới để tránh tràn ngữ cảnh.
- Trước khi kết thúc một story: chạy `pnpm lint && pnpm typecheck && pnpm test` (story có endpoint thì chạy thêm `pnpm --filter api test:e2e`, cần Docker đang chạy `postgres-test`) và báo kết quả.
