# Hướng dẫn chạy dự án bằng BMad + Claude Code trong VS Code

Bộ tài liệu này đã làm xong **phần lập kế hoạch** của BMad: brief, PRD, UX, kiến trúc và epics. Bạn chỉ cần cài BMad, đưa tài liệu vào, rồi để các agent làm từng story.

> BMad cập nhật rất nhanh, tên lệnh có thể đổi giữa các phiên bản. Hướng dẫn này viết theo tài liệu chính thức tại thời điểm soạn (BMad v6.12). **Bất cứ lúc nào không chắc, gõ `/bmad` rồi hỏi bằng tiếng Việt "bước tiếp theo là gì?"**. Agent sẽ trả lời đúng theo phiên bản bạn đã cài.

---

## 1. Chuẩn bị máy

| Cần có | Ghi chú |
|---|---|
| VS Code + extension **Claude Code** (của Anthropic) | Đăng nhập tài khoản Claude |
| Node.js 22 trở lên, npm, Git | `node -v` để kiểm tra |
| `uv` (Python) | BMad yêu cầu |
| pnpm | `npm i -g pnpm` |
| Docker Desktop | Chạy PostgreSQL khi dev |

Dùng Windows: tài liệu BMad chỉ hướng dẫn cho macOS / Linux. Nên dùng **WSL2** (mở VS Code bằng `code .` từ trong WSL) để tránh lỗi đường dẫn và script.

## 2. Tạo dự án và đưa tài liệu vào

```bash
mkdir license-system && cd license-system
# giải nén bộ tài liệu vào đây, được: AGENTS.md, CLAUDE.md, HUONG-DAN-BMAD.md, docs/planning/*
git init && git add . && git commit -m "docs: planning artifacts"
code .
```

## 3. Cài BMad

Chọn **một** trong hai cách.

**Cách A: trình cài đặt chính thức** (trong terminal của VS Code, tại thư mục dự án)
```bash
npx bmad-method
```
Khi được hỏi công cụ AI, chọn **Claude Code**.

**Cách B: plugin của Claude Code** (không cần Node). Mở khung chat Claude Code trong VS Code rồi gõ:
```
/plugin marketplace add bmad-code-org/bmad-plugins
/plugin install bmad-core-tools@bmad
/plugin install bmad-method@bmad
```

Sau đó, trong khung chat Claude Code:
```
/bmad setup
```
(Nếu cài bằng plugin, lệnh là `/bmad-core-tools:bmad setup`.) Chọn **single repo**. Nếu không thấy hỏi ngôn ngữ, gõ thêm:
```
/bmad Đặt ngôn ngữ giao tiếp và ngôn ngữ viết tài liệu của dự án là tiếng Việt.
```

Cài xong sẽ có thư mục `_bmad/` (cấu hình) và `_bmad-output/` (tài liệu, ticket do BMad quản lý). Commit lại.

## 4. Cho BMad nhận bộ tài liệu có sẵn

Mở **chat mới**, gõ:
```
/bmad Dự án đã có sẵn tài liệu kế hoạch hoàn chỉnh trong docs/planning/:
product-brief.md, PRD.md, ux-design.md, architecture.md, epics.md.
Hãy tạo initiative "license-system" dựa trên đúng các tài liệu này (không viết lại,
chỉ liên kết hoặc sao chép vào đúng chỗ BMad cần). Quy tắc code nằm trong AGENTS.md.
Sau đó cho tôi biết bước tiếp theo.
```

**Tùy chọn, nên làm:** nhờ kiến trúc sư rà soát một lượt trước khi code:
```
/bmad-agent-architect Rà soát docs/planning/PRD.md và architecture.md, liệt kê chỗ mâu thuẫn,
thiếu sót hoặc rủi ro. Chưa sửa gì, chỉ báo cáo.
```

## 5. Chia story cho từng epic (Sofia, Product Owner)

Chat mới:
```
/bmad-agent-po Lập kế hoạch story cho Epic 1 theo docs/planning/epics.md.
Giữ nguyên ranh giới và tiêu chí chấp nhận của các story 1.1 đến 1.10, chỉ bổ sung chi tiết kỹ thuật.
```
Sofia tạo danh sách ticket và từng file story. Hỏi `what's next?` (hoặc "story tiếp theo là gì?") để biết story nào sẵn sàng.

Làm lần lượt từng epic: **1 → 2 → 3 → 5 → 6 → 7**. Epic 4 làm sau Epic 3 và **chỉ khi đã chốt nền tảng phần mềm** (riêng Story 4.1 làm được ngay).

## 6. Làm từng story (Amelia, Developer)

**Mỗi story một chat mới.** Có hai chế độ:

- `/bmad-build`: tương tác, agent hỏi lại, trình kế hoạch cho bạn duyệt rồi mới code. **Dùng cho story nền móng hoặc rủi ro cao:** 1.1, 1.2, 1.4, 2.1, 2.2, 2.9, 3.1, 3.2, 3.3, 5.1, 7.3.
- `/bmad-build-auto`: tự chạy hết, không hỏi giữa chừng. Dùng cho story đã rõ hành vi (các trang CRUD, thống kê).

Ví dụ:
```
/bmad-build Làm story 1.1 "Khởi tạo monorepo" theo file story của Epic 1.
Tuân thủ AGENTS.md. Xong thì chạy pnpm lint, typecheck, test và báo kết quả.
```

Story có bước thủ công (2.8 quét VietQR bằng app ngân hàng, 2.13 in phiếu thu, 4.x thử trên phần mềm thật) thì **bạn** tự kiểm tra rồi báo lại cho agent ghi vào Dev Notes.

## 7. Review code

Chat mới (lý tưởng là dùng model khác với model đã viết code):
```
/bmad-review Review thay đổi của story 2.9. Kiểm tra đặc biệt: transaction và khóa dòng,
phạm vi dữ liệu nhân viên, test cho xác nhận song song.
```
Sửa xong thì commit: `git commit -m "feat(orders): story 2.9 confirm payment and renew"`.

## 8. Kết thúc mỗi epic

```
/bmad Kết thúc Epic 1: tổng kết, rút kinh nghiệm, cập nhật tài liệu nếu có thay đổi.
```

## 9. Chạy thử hệ thống (sau Story 1.1–1.2)

```bash
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL
pnpm install
pnpm --filter api prisma migrate dev
pnpm --filter api cli seed-admin
pnpm --filter api cli generate-keys              # sau Story 3.1
pnpm dev                                         # API :3000, Admin :5173
```

## 10. Khi đã chốt nền tảng phần mềm

```
/bmad-agent-pm Phần mềm khách hàng là <ví dụ: ứng dụng desktop Windows viết bằng C# WinForms>.
Cập nhật PRD mục 8, architecture mục 8.4 và Epic 4 (story 4.2–4.6) cho đúng nền tảng này:
cách lấy dấu vân tay máy, nơi lưu token an toàn, thư viện Ed25519, cấu trúc màn hình.
```
Sau đó cho Sofia chia lại story Epic 4 và làm như mục 6.

## 11. Nếu bạn đang dùng BMad bản cũ (v6.0 đến v6.10)

Các bản này dùng tên lệnh khác:
- Chép tài liệu vào `_bmad-output/planning-artifacts/` với tên `PRD.md`, `architecture.md`, `ux-design.md`, `epics.md`.
- Chạy theo thứ tự: `/bmad-help` → `/bmad-bmm-sprint-planning` → mỗi story: `/bmad-bmm-create-story` → `/bmad-bmm-dev-story` → `/bmad-bmm-code-review` → hết epic: `/bmad-bmm-retrospective`.

## 12. Mẹo

- **Chat mới cho mỗi story.** Ngữ cảnh gọn thì agent làm tốt hơn.
- **Commit sau mỗi story** để dễ quay lại khi agent làm sai.
- Agent đề xuất đổi công nghệ hoặc đổi phạm vi thì yêu cầu nó ghi vào tài liệu và hỏi bạn trước.
- Thứ tự ưu tiên khi đọc: story → AGENTS.md → architecture.md → PRD.md.
- Muốn xem tiến độ: `/bmad-agent-po what's next?` hoặc `/bmad status`.

## Tham khảo
- Tài liệu BMad: https://docs.bmad-method.org
- Cài đặt: https://docs.bmad-method.org/start/install-bmad/
- Chia story cho epic: https://docs.bmad-method.org/plan/plan-an-epics-stories/
- Mã nguồn: https://github.com/bmad-code-org/BMAD-METHOD
