---
id: 5
type: story
title: "Thông báo từ admin xuống phần mềm"
parent: epic-license-api
covers: [R5]
after: [2, 3, 4, '2.3']
refined: true
hitl: false
risk: medium
---

# Thông báo từ admin xuống phần mềm

## Description

Admin và nhân viên soạn thông báo cho phần mềm trên trang Thông báo app (tiêu đề, nội dung, mức độ, đối tượng, thời gian hiệu lực, bật / tắt) và xem trước giống trong phần mềm; Admin chọn được Tất cả khách, Theo gói, Khách của tôi, nhân viên chỉ "Khách của tôi" và chỉ thấy thông báo của mình. Envelope của login, check, heartbeat mang các thông báo đang hiệu lực phù hợp từng khách, điền khối `announcements` mà Story 3.3 để rỗng; phần mềm hiện chúng ở Story 4.6.

## Requirements

1. **Admin quản lý thông báo** (R5; TCCN 1; FR-110, FR-111)
   **Given** ADMIN đăng nhập, có gói G
   **When** tạo thông báo đối tượng ALL, PLAN (gói G), OWNER; sửa nội dung một thông báo; tắt một thông báo; xóa một thông báo
   **Then** `GET /api/admin/announcements` trả các thông báo chưa xóa với đúng tiêu đề, nội dung (giữ xuống dòng), mức độ, đối tượng, gói, người tạo, thời gian hiệu lực, trạng thái bật
   **And** thông báo đã xóa có `deletedAt` và không còn trong danh sách; PLAN thiếu gói hoặc gói không tồn tại, `endsAt` không sau `startsAt` nhận `400 VALIDATION_ERROR`

2. **Nhân viên chỉ "Khách của tôi"** (R5; TCCN 1; FR-110)
   **Given** nhân viên A, nhân viên B, mỗi người có một thông báo OWNER; ADMIN có một thông báo ALL
   **When** A tạo thông báo ALL hoặc PLAN; A sửa thông báo OWNER của mình thành ALL; A xem danh sách; A xem, sửa, xóa thông báo của B và của ADMIN
   **Then** tạo và sửa sang ALL / PLAN nhận `403`, không có gì đổi
   **And** danh sách của A chỉ có thông báo của A; mọi thao tác trên thông báo của B và ADMIN nhận `404`

3. **Envelope chứa thông báo phù hợp** (R5; TCCN 2; FR-72; architecture 8.1)
   **Given** thông báo đang bật, trong thời gian hiệu lực: ALL, PLAN của gói G, OWNER do A tạo, OWNER do B tạo
   **When** khách K1 (người phụ trách A, `currentPlanId` G) và khách K2 (người phụ trách B, gói khác) gọi check
   **Then** envelope của K1 có `announcements` gồm ALL, PLAN G, OWNER của A; envelope của K2 gồm ALL, OWNER của B
   **And** mỗi phần tử chỉ có `id`, `title`, `content`, `level`; login và heartbeat trả cùng danh sách

4. **Thông báo hết hiệu lực** (R5; TCCN 2)
   **Given** thông báo đã tắt, thông báo có `startsAt` sau `now`, thông báo có `endsAt` trước `now`, thông báo đã xóa mềm, tất cả đối tượng ALL
   **When** khách bất kỳ gọi check
   **Then** không thông báo nào trong số đó có trong envelope
   **And** sau khi bật lại thông báo đã tắt, check kế tiếp có thông báo đó

5. **Trang Thông báo app có xem trước** (R5; TCCN 3; UX 3.12, 4.7)
   **Given** ADMIN hoặc nhân viên mở menu "Thông báo app"
   **When** xem bảng, mở form tạo / sửa và nhập tiêu đề, nội dung nhiều dòng, chọn mức độ
   **Then** form có đủ trường FR-110; nhân viên chỉ thấy lựa chọn "Khách của tôi"; ADMIN chọn "Theo gói" thì phải chọn gói
   **And** khung xem trước hiện như hộp thông báo trong phần mềm (UX 4.7): tiêu đề, nội dung giữ xuống dòng, màu xanh cho Thông tin, cam cho Cảnh báo, nút [Đã hiểu]; bảng có trạng thái rỗng, đang tải, lỗi theo UX mục 5

6. **Ma trận và nhật ký** (R5; C2, C5)
   **Given** nhân viên A, B, ADMIN và các thông báo ở tiêu chí 2
   **When** chạy ma trận phạm vi cho mọi route `/api/admin/announcements*`
   **Then** ma trận có dòng cho từng route theo kết quả ở tiêu chí 1, 2
   **And** mỗi lần tạo, sửa, bật / tắt, xóa có một bản ghi audit với hằng số mới trong `audit-actions.ts` (loại đối tượng `Announcement`)

## Boundaries

- Hộp thông báo trong phần mềm và lưu id đã xem: Story 4.6.
- Khôi phục, xóa vĩnh viễn thông báo từ thùng rác: Story 7.1.
- Thông báo trên web admin (chuông, hộp thoại): Epic 5, không dùng bảng `Announcement`.
- Must not change: menu "Thông báo app" hiện cho cả ADMIN và STAFF (Story 1.5); khối `update` của envelope (Story 3.4).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R5)
- epics — docs/planning/epics.md › Epic 3, Story 3.5 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Thông báo app), 4.7, 5
- architecture — docs/planning/architecture.md mục 5 (`Announcement`), 6.3, 7.1 (Thông báo app), 8.1
- prd — docs/planning/PRD.md mục 3, 5.7 (FR-72), 5.11 (FR-110, FR-111), 5.13 (FR-120)

## Notes

- Phạm vi: AGENTS.md quy tắc 1 và architecture 6.3 đưa "thông báo app" vào `CustomerScopeService`. Thêm điều kiện phạm vi cho thông báo vào service đó (STAFF: `createdById` = chính mình; ADMIN: mọi thông báo chưa xóa), ngoài phạm vi trả 404. Dữ liệu sai quyền (STAFF chọn ALL / PLAN) trả 403 theo TCCN 1.
- OWNER khớp khách khi `createdById` của thông báo bằng `ownerId` hiện tại của khách (TCCN 2): chuyển người phụ trách (Story 2.11) thì khách nhận thông báo của người phụ trách mới. Thông báo OWNER do ADMIN tạo đến khách ADMIN đó phụ trách.
- Assumption: envelope có thông báo phù hợp ở mọi trạng thái khách; phần mềm chỉ hiện khi `ACTIVE` / `TRIAL` (architecture 8.3). Thứ tự theo `startsAt` rồi `createdAt` tăng dần, không giới hạn số lượng.
- Assumption: `startsAt` mặc định là thời điểm tạo, `endsAt` để trống là không hết hạn; form chọn ngày giờ theo giờ VN (dayjs timezone), API nhận và trả ISO UTC.
- Assumption: ADMIN sửa được thông báo của nhân viên, kể cả đổi đối tượng; xóa là xóa mềm (`deletedAt`), danh sách không có bộ lọc thùng rác.
- Menu "Thông báo app" (`/announcements`) đã có trong `apps/admin/src/navigation.ts`, nhóm "Chính", không `adminOnly`; thay trang giữ chỗ trong `PAGE_COMPONENTS` (`router.tsx`), không đổi path. Gọi API qua hook TanStack Query trong `apps/admin/src/api/`.
- Bộ lọc thông báo đang hiệu lực chạy mỗi lần check / heartbeat: dùng truy vấn có điều kiện ở DB (không tải hết rồi lọc), giữ p95 của Story 3.3.
- Kiểm thử thủ công cho người dùng (không chặn build): so khung xem trước với hộp thông báo trên phần mềm thật khi Epic 4 xong (Story 7.5).
- Story 3.3: buildLicensePayload (apps/api/src/modules/license/license-payload.ts) đang trả announcements: []; Story 3.5 điền danh sách (kiểu LicenseAnnouncement trong packages/shared/src/license-status.ts), đọc trong LicenseService.touch nơi đã có dòng khách khóa (currentPlanId, ownerId cần thêm vào SELECT).
- Story 3.4: buildLicensePayload (apps/api/src/modules/license/license-payload.ts) nhận thêm trường bắt buộc update: LicenseUpdateInfo, tính bằng licenseUpdate(appVersion, await AppVersionsService.updateConfig()); LicensePayloadV1.update luôn là object. announcements vẫn [] để Story 3.5 điền, không đổi khối update.
