---
id: 4
type: story
title: "Kiểm thử tổng và nghiệm thu"
parent: epic-trash-security-deploy
covers: [R4]
after: [1, 2, '4.1']
refined: true
hitl: false
risk: medium
---

# Kiểm thử tổng và nghiệm thu

## Description

Một kịch bản e2e toàn trình chạy API thật với client tham chiếu `LicenseClient` của Story 4.1 (không dùng màn hình phần mềm), đi qua hành trình H1, H2, H3 của PRD mục 4: Admin tạo nhân viên, nhân viên bán và xác nhận thu tiền, phần mềm đăng nhập, bị khóa, mở khóa, hết hạn và được gia hạn. Bảng truy vết PRD mục 7 được lập trong `docs/NGHIEM-THU.md`, mỗi mục trỏ tới test có thật hoặc bước nghiệm thu thủ công đã ghi kết quả, trừ phần phía phần mềm của A1, A2, A3, D4–D7 mà Story 7.5 ghi tiếp; mục D9 (thùng rác) và các dòng B (bảo mật, phạm vi) dẫn lại test của Story 7.1 và 7.2 thay vì viết lại. Story kết thúc khi không còn lỗi mức nghiêm trọng mở. Story không chờ Story 7.3 (triển khai VPS).

## Requirements

1. **Kịch bản toàn trình với client tham chiếu** (R4; TCCN 1, 4; C6)
   **Given** DB e2e trống có Admin đầu tiên, cấu hình ngân hàng, một gói mặc định khi gia hạn và khóa Ed25519 dev; `LicenseClient` (Story 4.1) dùng `MemoryStore`, dấu vân tay cố định và khóa công khai `k1`; đồng hồ của server điều khiển được
   **When** chạy lần lượt: Admin tạo nhân viên → nhân viên đăng nhập, tạo khách chờ thanh toán kèm đơn → lấy QR của đơn → nhân viên xác nhận đã thu → client đăng nhập và gọi gate → Admin khóa khách → client gửi heartbeat → Admin mở khóa → client gọi gate → đồng hồ server qua hạn của khách → client gọi gate → nhân viên tạo và xác nhận đơn gia hạn → client gọi gate
   **Then** sau xác nhận, gate cho `ACTIVE` với envelope xác minh được và `expiresAt` đúng `computeNewExpiry`; sau khóa, heartbeat cho `LOCKED` và client chuyển sang trạng thái chặn chức năng chính ngay ở lượt đó; sau mở khóa, gate lại `ACTIVE`; sau hết hạn, client nhận `EXPIRED` và chặn; sau gia hạn, client `ACTIVE` với hạn mới = hôm nay (giờ VN) + thời hạn gói, hết hạn 23:59:59 giờ VN
   **And** QR là PNG hợp lệ của đơn có payload VietQR chứa đúng số tiền và mã chuyển khoản; nhật ký có đủ các thao tác của Admin và nhân viên; kịch bản chạy đúng với `TZ=UTC`, không phụ thuộc Story 4.2–4.6 hay `../src_code`, và chạy trong lệnh e2e của dự án (lệnh ghi vào Dev Notes)

2. **Bảng truy vết PRD mục 7** (R4; TCCN 2)
   **Given** mọi mục của bảng PRD mục 7 (A1–A9, B1–B8, B10, C1–C10, D1, D4–D9)
   **When** mở `docs/NGHIEM-THU.md`
   **Then** mỗi mục có ít nhất một test có thật (đường dẫn file và tên test) hoặc một bước nghiệm thu thủ công kèm kết quả, ngày và người làm; phần phía phần mềm của A1, A2, A3, D4, D5, D6, D7 ghi "Story 7.5", phần phía server của các mục đó vẫn trỏ tới test
   **And** mọi test được trỏ tới đều chạy xanh trong lần chạy cuối của story (ghi ngày giờ chạy và lệnh); mục B9, D2, D3 ghi "Đã loại" theo PRD mục 7

3. **Chỉ số thành công** (R4; product-brief mục 6; initiative Done when)
   **Given** bốn chỉ số của product-brief mục 6
   **When** mở mục "Chỉ số thành công" của `docs/NGHIEM-THU.md`
   **Then** mỗi chỉ số trỏ tới bằng chứng: khách hết hạn hoặc bị khóa bị chặn trong một chu kỳ heartbeat (kịch bản TCCN 1), Admin xem doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm (test của Story 6.2), mọi lượt mở phần mềm qua cổng license (Story 7.5), kích hoạt hoặc gia hạn ≤ 30 giây (bước đo thủ công cho người dùng, ghi "chưa đo" nếu chưa làm)
   **And** check / heartbeat p95 < 300 ms trỏ tới số đo của Story 3.3 (máy dev) và Story 7.3 (VPS, khi có)

4. **Không còn lỗi mức nghiêm trọng mở** (R4; TCCN 3)
   **Given** bug ticket trong cây ticket (`tickets.py status` của initiative và `backlog`), `deferred-work.md`, các mục `deferred` và rủi ro còn lại trong plan của các story đã build
   **When** story kết thúc
   **Then** không có bug P0 hay P1 nào mở và không mục hoãn nào ở mức nghiêm trọng (lộ dữ liệu ngoài phạm vi, mất dữ liệu, khách còn hạn bị chặn, khách hết hạn hoặc bị khóa vẫn dùng được) chưa có Decision
   **And** mục "Lỗi còn mở" của `docs/NGHIEM-THU.md` liệt kê mọi lỗi và mục hoãn còn lại kèm mức và nơi theo dõi

## Boundaries

- Không gồm màn hình phần mềm (TCCN 4): A1, A2, A3, D4–D7 phía phần mềm là Story 7.5. Không cần Story 4.2–4.6 hay `../src_code`.
- Không triển khai lên VPS (Story 7.3); số đo trên VPS chỉ được trỏ tới khi đã có.
- Story không đổi hành vi của endpoint nào để kịch bản chạy được; lỗi tìm thấy xử lý theo Notes.
- Must not change: envelope và `client-sdk/PROTOCOL.md` (AGENTS.md quy tắc 8); thư viện client tham chiếu của Story 4.1, trừ sửa lỗi có test.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-trash-security-deploy/epic-trash-security-deploy.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 7, Story 7.4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- prd — docs/planning/PRD.md mục 4 (H1–H3), 7 (bảng truy vết, mục đã loại)
- architecture — docs/planning/architecture.md mục 6.1 (`computeNewExpiry`), 6.4, 6.5, 7.2, 8.1, 8.3, 13, 14
- brief — docs/planning/product-brief.md mục 6
- design — docs/planning/ux-design.md mục 3.2 (Dashboard, cho chỉ số ≤ 2 cú bấm)
- rules — AGENTS.md quy tắc 5, 8

## Notes

- Assumption: bảng truy vết đặt ở `docs/NGHIEM-THU.md` (tiếng Việt), cột: Mục (A1…D9), Yêu cầu (FR), Bằng chứng (file › tên test, hoặc bước thủ công), Kết quả, Ngày, Người hoặc build; thêm mục "Chỉ số thành công", "Lỗi còn mở", "Kiểm thử thủ công còn chờ". Story 7.5 ghi tiếp vào cùng file.
- Assumption: "lỗi mức nghiêm trọng" là bug P0, P1 theo thang `severity` của ticket bug (P0: sập, mất dữ liệu, lộ dữ liệu; P1: chức năng chính hỏng, không có cách tránh) và mục hoãn cùng mức. Lỗi P0, P1 tìm thấy khi nghiệm thu: sửa trong story này kèm test hồi quy nếu gọn trong một module; lớn hơn thì ghi thành ticket bug ở `backlog/` và story dừng `blocked` với lý do đó. Lỗi P2, P3 ghi ticket bug, không chặn.
- Assumption: nơi chạy kịch bản do build chọn và ghi vào Dev Notes. Lưu ý: `client-sdk/reference-ts` là package ESM (Story 4.1, kiểm bằng Vitest) và `@noble/ed25519` chỉ có bản ESM, còn e2e của api chạy Jest CommonJS. Hai cách: (a) Jest e2e trong `apps/api/test` dựng app Nest với đồng hồ giả (`apps/api/test/support/fake-clock.ts`), `listen` cổng ngẫu nhiên, client gọi bằng `fetch`, cấu hình Jest biến đổi các gói ESM; (b) Vitest ở package riêng chạy api đã build như tiến trình con với DB `postgres-test`, giả lập hết hạn bằng `POST /customers/:id/set-expiry` của ADMIN (Story 2.11, dùng `endOfVnDay()`) với một ngày đã qua (architecture 6.4 cho phép, khách thành `EXPIRED` ngay), không sửa thẳng DB (AGENTS.md quy tắc 3). Đồng hồ của client tham chiếu đặt theo `serverTime` để không bị coi là chỉnh giờ.
- Story 7.3 và 7.4 có thể cùng sửa `package.json`, `pnpm-lock.yaml` và `apps/api/test/jest-e2e.json` (script e2e, biến đổi ESM); build sau gộp với thay đổi của build trước, không ghi đè.
- Bước "quét QR" trong kịch bản tự động là kiểm PNG và payload VietQR (Story 2.8); quét bằng app ngân hàng thật là kiểm tra thủ công.
- Plan Story 1.4 ghi test race của e2e dựa vào độ trễ giả 100 ms / 30 ms, có thể không bắt được lỗi trên máy chậm: chạy toàn bộ `pnpm --filter api test:e2e` ít nhất 3 lần liên tiếp và ghi số lần trượt ngẫu nhiên vào Dev Notes.
- Sai khác tài liệu do plan để lại cho PO / architect, ghi vào mục "Lỗi còn mở" (không phải lỗi nghiêm trọng, không sửa `docs/planning` trong story này): architecture 6.1 (`VN` và `VN_ZONE`, `endOfVnDay` chặt), 6.3 (ví dụ phẳng khác `{ AND: [scope, extra] }` thật), mục 4 (`AuthProvider`, `AdminLayout.tsx` không có), AGENTS.md quy tắc 7 (đường ghi nhật ký của CLI).
- Kiểm thử thủ công cho người dùng (build không chờ; ghi vào mục "Kiểm thử thủ công còn chờ" của `docs/NGHIEM-THU.md`): quét VietQR bằng app ngân hàng thật (C6); in phiếu thu PDF tiếng Việt (C10); trên trình duyệt thật: đăng nhập, đăng xuất rồi đăng nhập người khác, cookie `Secure` trên Safari, buộc đổi mật khẩu, trang Nhật ký, Nhân viên, Khách hàng, kéo thả thứ tự gói trên Chrome và Firefox, trang Mã giảm giá (các plan Story 1.5, 1.6, 1.8, 2.3–2.6 để lại); đo thời gian kích hoạt một khách (≤ 30 giây).
